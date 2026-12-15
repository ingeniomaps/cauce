'use strict'

// Caso 615: cada adaptador instala el disparo de `ops tasks sync` en sus eventos —Claude Code y Gemini en el fin de
// sesión y el de turno, Codex sólo en el de sesión, Antigravity en su `Stop` por el puente—, y lo que instala lanza de
// verdad. Se corre el comando tal como quedó escrito en la configuración instalada, no el del fuente.

const { linkEngine, run } = require('../support/environment')
const { WHO, git, ok, machines } = require('../support/tasks-bench')
const { fakeCommand } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

// Espera el sync lanzado hasta 60 s y, si sigue vivo, lo mata (el porqué, en `tasks-launch.test.js`).
function settle(pid) {
  const until = Date.now() + 60000
  while (pid && alive(pid) && Date.now() < until) pause(100)
  if (pid && alive(pid)) process.kill(pid, 'SIGKILL')
}

const commands = (events, name) => (events[name] || []).flatMap((group) => group.hooks || [group])
  .map((hook) => hook.command).filter((one) => /tasks-sync\.sh/.test(one))

test('cada adaptador instala el disparo en sus eventos, y el comando instalado lanza el sync', () => {
  // Con registro: el install de Antigravity prueba el puente con `stop`, y su guard pide el registro del modo de
  // tareas.
  const at = machines('launch-adapters', 'sidecar', { people: { people: { ana: { ids: ['ana@example.com'] } } } })
  linkEngine(at.one)
  // Un remoto que tarda 3 s: el comando instalado tiene que volver antes que el sync que lanza, también el puente.
  const pack = fakeCommand(path.join(at.root, 'bin'), 'upload-pack', '#!/bin/sh\nsleep 3\nexec git upload-pack "$@"\n')
  for (const dir of [at.a, at.one]) ok(dir, 'config', 'remote.origin.uploadpack', pack)
  const workspace = path.dirname(at.one)
  const record = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.background').stdout.trim()
  const env = { ...process.env, ...WHO, ...ANA, CLAUDE_PROJECT_DIR: workspace, GEMINI_PROJECT_DIR: workspace }
  for (const name of ['NODE_TEST_CONTEXT', 'OPS_ROOT']) delete env[name]
  // Corre `command` como lo corre el runner y devuelve qué lanzó.
  const fire = (command, cwd = workspace, input = '{}') => {
    fs.rmSync(record, { force: true })
    const started = Date.now()
    const seen = spawnSync('bash', ['-c', command], { cwd, encoding: 'utf8', env, input })
    const back = Date.now() - started
    let launched = {}
    try { launched = JSON.parse(fs.readFileSync(record, 'utf8')) } catch { /* no lanzó */ }
    settle(launched.pid)
    return { status: seen.status, event: launched.event || '', fast: back < 1500 }
  }
  const read = (rel) => JSON.parse(fs.readFileSync(path.join(workspace, rel), 'utf8'))
  const expected = {
    claude: { file: '.claude/settings.json', at: (one) => one.hooks, events: { SessionEnd: 'session-end',
      Stop: 'turn-end' } },
    gemini: { file: '.gemini/settings.json', at: (one) => one.hooks, events: { SessionEnd: 'session-end',
      AfterAgent: 'turn-end' } },
    codex: { file: '.codex/hooks.json', at: (one) => one.hooks, events: { SessionEnd: 'session-end',
      Stop: 'turn-end' } },
  }
  for (const [runner, { file, at: hooksOf, events }] of Object.entries(expected)) {
    const installed = run(['automation', 'install', at.one, runner], workspace, env)
    assert.equal(installed.status, 0, `${runner}: ${installed.stdout}${installed.stderr}`)
    const hooks = hooksOf(read(file))
    const found = Object.keys(hooks).filter((event) => commands(hooks, event).length)
    assert.deepEqual(found.sort(), Object.keys(events).sort(), `${runner}: los eventos con el disparo`)
    for (const [event, launches] of Object.entries(events)) {
      const [command] = commands(hooks, event)
      assert.deepEqual(fire(command), { status: 0, event: launches, fast: true }, `${runner} ${event}: ${command}`)
    }
  }
  const agy = run(['automation', 'install', at.one, 'antigravity'], workspace, env)
  assert.equal(agy.status, 0, agy.stdout + agy.stderr)
  const plugin = path.join(workspace, '.agents', 'plugins', 'cauce')
  const stop = JSON.parse(fs.readFileSync(path.join(plugin, 'hooks.json'), 'utf8')).cauce.Stop
  assert.deepEqual(stop.map((one) => one.command), ['node hook.js stop'])
  const turn = JSON.stringify({ conversationId: 'c1', workspacePaths: [workspace] })
  assert.deepEqual(fire(stop[0].command, plugin, turn), { status: 0, event: 'turn-end', fast: true },
    'el Stop de Antigravity es el fin de turno')
  // La sonda de `doctor` llama a `stop` con la entrada vacía, y eso no es un turno: no lanza nada.
  assert.deepEqual(fire(stop[0].command, plugin), { status: 0, event: '', fast: true })
})
