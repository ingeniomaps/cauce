'use strict'

// Caso 634: la sesión que revisa dentro de una línea (`/autobuild <línea> --role review --task <t>`) lleva la línea,
// así que su guard la alcanza: no escribe en el checkout principal. Y el árbol que armó `ops review-take --line` para
// esa revisión es suyo; el de la revisión de otro runner, no.

const { REVIEWER, as, reviewBench } = require('../support/review-bench')
const { blocked } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { execute, executeAll } = require('../../engine/hooks/run')
const LS = require('../../engine/hooks/line-scope')
const CHAT = require('../../engine/hooks/chat')

const sessions = []
test.after(() => {
  for (const id of sessions) {
    for (const dir of [LS.DIR, CHAT.DIR]) fs.rmSync(path.join(dir, `${id}.json`), { force: true })
  }
})

// La raíz por `OPS_ROOT`, como el shim instalado, y quien revisa con el id con que corrió `review-take`: el guard y los
// comandos de la sesión comparten entorno. El id no trae línea, así que la línea sale de lo que la sesión dijo. Sin
// `CI`, que apaga el chat.
function asSession(ops, body) {
  const names = ['OPS_ROOT', 'CAUCE_OWNER', 'CAUCE_RUNNER', 'CI']
  const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]))
  Object.assign(process.env, { OPS_ROOT: ops, CAUCE_OWNER: REVIEWER.CAUCE_OWNER, CAUCE_RUNNER: REVIEWER.CAUCE_RUNNER })
  delete process.env.CI
  try { body() } finally {
    for (const name of names) {
      if (saved[name] === undefined) delete process.env[name]
      else process.env[name] = saved[name]
    }
  }
}

function reviewing(label, takeArgs) {
  const at = reviewBench(label, 'sidecar')
  assert.equal(as(REVIEWER, at.two, ['line', at.two, 'pagos', 'api']).status, 0)
  const taken = as(REVIEWER, at.two, ['review-take', at.p2, 'dividir', ...takeArgs])
  assert.equal(taken.status, 0, taken.stderr)
  const id = `revline-${process.pid}-${sessions.length}`
  sessions.push(id)
  const base = path.dirname(at.two)
  const said = () => executeAll(['prompt'], { session_id: id, cwd: base,
    prompt: '/autobuild pagos --role review --task dividir' })
  const write = (file) => ({ session_id: id, cwd: base, agent_id: 'qa', tool_input: { file_path: file } })
  const shell = (cwd, command) => ({ session_id: id, cwd, agent_id: 'qa', tool_input: { command } })
  return { at, said, write, shell }
}

test('la revisión de una línea lleva la línea y escribe en el árbol de su revisión', () => {
  const { at, said, write, shell } = reviewing('634-guard-own', ['--line', 'pagos'])
  asSession(at.two, () => {
    said()
    blocked('workspace-boundary', write(path.join(at.api2, 'x.js')), /esta sesión lleva la línea pagos/)
    assert.doesNotThrow(() => execute('workspace-boundary', write(path.join(at.tree, at.rel))))
    assert.doesNotThrow(() => execute('shell-boundary', shell(at.tree, `echo y >> ${at.rel}`)))
    fs.symlinkSync(at.api2, path.join(at.tree, 'escape'))
    blocked('workspace-boundary', write(path.join(at.tree, 'escape', 'x.js')), /esta sesión lleva la línea pagos/)
  })
})

test('un tree: del WIP que apunta a otro árbol al lado del repositorio no lo abre', () => {
  const { at, said, write } = reviewing('634-guard-forged', ['--line', 'pagos'])
  // Con la carpeta de sesión como raíz, la forma de casi toda instancia sidecar, quien decide es el guard de la línea.
  const config = path.join(at.two, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')),
    workspaceRoots: [{ name: 'main', path: '..' }] }, null, 2))
  const other = path.join(path.dirname(at.api2), 'api-otra')
  fs.mkdirSync(other)
  const wip = path.join(at.p2, 'wip', 'b1-line-pagos.md')
  fs.writeFileSync(wip, fs.readFileSync(wip, 'utf8').replace(/^tree: .*$/m, `tree: ${other}`))
  asSession(at.two, () => {
    said()
    blocked('workspace-boundary', write(path.join(other, 'x.js')), /no es de la línea/)
    assert.doesNotThrow(() => execute('workspace-boundary', write(path.join(at.tree, at.rel))))
  })
})

test('el árbol de la revisión que se fue del commit revisado deja de ser de la línea', () => {
  const { at, said, write } = reviewing('634-guard-moved', ['--line', 'pagos'])
  const config = path.join(at.two, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')),
    workspaceRoots: [{ name: 'main', path: '..' }] }, null, 2))
  fs.writeFileSync(path.join(at.tree, 'nota.js'), 'x\n')
  const identity = ['-c', 'user.email=t@t', '-c', 'user.name=t']
  for (const args of [['add', '--', 'nota.js'], [...identity, 'commit', '-qm', 'nota']]) {
    assert.equal(spawnSync('git', ['-C', at.tree, ...args]).status, 0)
  }
  asSession(at.two, () => {
    said()
    blocked('workspace-boundary', write(path.join(at.tree, at.rel)), /no es de la línea/)
  })
})

test('el árbol de la revisión de otro runner no es de la línea', () => {
  const { at, said, write } = reviewing('634-guard-other', [])
  asSession(at.two, () => {
    said()
    blocked('workspace-boundary', write(path.join(at.tree, at.rel)), /no es de la línea/)
  })
})
