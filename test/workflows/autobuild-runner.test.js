'use strict'

// Caso 606: cada agente de `autobuild` corre en un shell propio, así que el id de runner viaja en el comando. Se mide
// sobre el prompt: cada comando de `ops` dictado después de la primera lectura de planning lleva `--runner-id` con el
// id que esa lectura devolvió, en todas las fases y en los dos roles. Y sobre el fuente, para los caminos que el
// guion no recorre.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { KEY, NO_TASK, baseScript, ranToEnd, runFlow } = require('../support/autobuild-harness')
const { tempRoot, run } = require('../support/environment')
const { spawnSync } = require('node:child_process')

const SOURCE = path.resolve(__dirname, '..', '..', 'automatization', 'workflows', 'autobuild.js')

const ID = '/var/tmp/m1/ops'
const base = (runner = ID) => ({ ...baseScript()[KEY.context], runner })
// Los que no leen el id: el contrato corre antes de conocerlo, y el catálogo y la reinstalación no tocan estado.
const WITHOUT_RUNNER = new Set(['contract', 'agents', 'automation'])
// Cada comando dictado, con lo que lleva hasta que se cierra la cita o empieza «desde».
const commands = (prompt) => [...prompt.matchAll(/node tools\/ops\.js ([a-z-]+)((?:(?!"| desde ).)*)/g)]
  .map(([whole, name]) => ({ name, whole }))

// Lo que el recorrido le dictó a sus agentes, sin la primera lectura de planning: ésa es la que da el id.
function dictated(run) {
  const first = run.prompts.findIndex((one) => one.key.endsWith('|planning-context'))
  assert.ok(first >= 0, 'leyó planning')
  assert.doesNotMatch(run.prompts[first].prompt, /--runner-id/, 'la primera lectura no tiene id que dictar')
  assert.match(run.prompts[first].prompt, / --runner-root \S+ --json"/, 'y dicta de dónde deducirlo (caso 608)')
  return run.prompts.slice(first + 1).flatMap((one) => commands(one.prompt).map((cmd) => ({ ...cmd, key: one.key })))
    .filter((cmd) => !WITHOUT_RUNNER.has(cmd.name))
}
// Un comando con el id dictado no lleva además la raíz (caso 608).
const missing = (cmds, word = ID) => cmds
  .filter((cmd) => !cmd.whole.includes(` --runner-id ${word}`) || cmd.whole.includes('--runner-root'))
  .map((cmd) => `${cmd.key}: ${cmd.whole}`)

const FOUND = {
  'Build (reanudado)|commit-found': { committed: true, hash: 'abc123', branch: 'task/T-1' },
  'Build (reanudado)|build-evidence': { completed: true, closedTask: false, summary: 'construida en otra sesión',
    redFirst: [{ id: 'r1', test: 'TestAltaDuplicada', failure: 'want error, got nil' }], discovered: [] },
}
const inPhase = (phase) => ({ ...base(), claimed: true, wipActive: true, wip: { phase, complete: 1, pending: 0 } })

test('cada comando de ops que el recorrido dicta lleva el id de la primera lectura, en cada fase y rol', async () => {
  const runs = {
    entera: await runFlow({}, { contexts: [base(), { ...base(), hasTask: false, queued: 0 }] }),
    build: await runFlow({}, { args: '--role build', contexts: [base(), inPhase('Review')] }),
    review: await runFlow(FOUND, { args: '--role review', contexts: [inPhase('Review'), NO_TASK] }),
  }
  const seen = new Set()
  for (const [name, run] of Object.entries(runs)) {
    if (name !== 'build') ranToEnd(run.result)
    const cmds = dictated(run)
    assert.deepEqual(missing(cmds), [], name)
    for (const cmd of cmds) seen.add(cmd.name)
  }
  // Que la medición no sea vacía: los comandos que leen o escriben la reserva y el plan, desde Triage hasta el cierre.
  for (const name of ['context', 'claim', 'done', 'check', 'lessons']) {
    assert.ok(seen.has(name), `${name}: ${[...seen]}`)
  }
  assert.match(runs.entera.prompts.find((one) => one.key === 'Done|done').prompt,
    new RegExp(`node tools/ops\\.js done \\S+ T-1 --fields <ruta de [^>]+> --runner-id ${ID}"`))
})

test('en una línea el id va junto a --line, también al armar el árbol de la tarea', async () => {
  const line = `${ID}#line/admin`
  const run = await runFlow({
    [KEY.context]: { ...base(line), line: 'admin' },
    'Worktree|worktree:T-1': { ok: true, path: '/l/api-T-1', work: '/l/api-T-1', branch: 'task/T-1', repo: '/api' },
    [KEY.commit]: { committed: true, hash: 'abc123', branch: 'feat/T-1', live: false },
  }, { args: '--line admin', contexts: [{ ...base(line), line: 'admin' }] })
  const cmds = dictated(run)
  assert.ok(cmds.some((cmd) => cmd.name === 'worktree'), cmds.map((cmd) => cmd.name).join(', '))
  assert.deepEqual(missing(cmds, line), [])
  const lined = cmds.filter((cmd) => cmd.whole.includes('--line admin'))
  assert.ok(lined.length > 2, 'los comandos de la sesión llevan su línea')
  assert.deepEqual(lined.filter((cmd) => !cmd.whole.includes(`--line admin --runner-id ${line}`)), [])
})

test('el id se fija una vez, se cita si hace falta, y sin id no se inventa', async () => {
  // Una relectura que trajera otro id no lo cambia: el dictado lo fija la primera.
  const moved = await runFlow({}, { contexts: [base(), { ...base('/otro'), hasTask: false, queued: 0 }] })
  assert.deepEqual(missing(dictated(moved)), [])
  assert.ok(!moved.prompts.some((one) => one.prompt.includes('--runner-id /otro')))

  const spaced = await runFlow({}, { contexts: [base("/var/tmp/la 'caja'/ops"), NO_TASK] })
  assert.deepEqual(missing(dictated(spaced), "'/var/tmp/la '\\''caja'\\''/ops'"), [])

  // Transcripto con sus comillas (caso 083), el id es el mismo.
  const wrapped = await runFlow({}, { contexts: [base(`"${ID}"`), NO_TASK] })
  assert.deepEqual(missing(dictated(wrapped)), [])

  // Un `runner` vacío no hace dictar un id vacío: los comandos siguen deduciéndolo de la raíz (caso 608).
  const none = await runFlow({}, { contexts: [base(''), NO_TASK] })
  ranToEnd(none.result)
  assert.ok(!none.prompts.some((one) => one.prompt.includes('--runner-id')))
  const rootless = dictated(none).filter((cmd) => !cmd.whole.includes(' --runner-root '))
  assert.deepEqual(rootless.map((cmd) => cmd.whole), [])

  // Y la primera lectura fija el id aunque venga vacío: una relectura posterior, que pudo correr desde otra carpeta,
  // no lo pone a mitad de corrida.
  for (const first of ['', '""', 'a\nb']) {
    const late = await runFlow({}, { contexts: [base(first), base('/otro/cwd'), { ...base('/otro/cwd'), queued: 0,
      hasTask: false }] })
    assert.ok(!late.prompts.some((one) => one.prompt.includes('--runner-id')), JSON.stringify(first))
  }
})

test('la lectura de planning exige runner y wipFile: sin ellos, el esquema no se da por completo', async () => {
  const run = await runFlow({}, { contexts: [base(), NO_TASK] })
  const read = run.prompts.find((one) => one.key.endsWith('|planning-context'))
  for (const field of ['runner', 'wipFile']) assert.ok(read.schema.required.includes(field), field)
})

// Las paradas, los rechazos y las relecturas que el guion no recorre: cerrado por defecto (R27), así que un comando
// nuevo sin el id nace en rojo. Los trozos de un prompt se unen antes de buscar, porque un comando se parte en dos.
// Exento, además de los que no leen el id, lo que una parada le dice a la persona: lo corre en su propio shell.
const TOLD_TO_PERSON = ['"node tools/ops.js human ${P}" las lista']
test('en el fuente, todo comando de ops que se le dicta a un agente lleva el id', () => {
  let source = fs.readFileSync(SOURCE, 'utf8').replace(/`\s*\+\s*`/g, '')
  for (const told of TOLD_TO_PERSON) {
    assert.ok(source.includes(told), told)
    source = source.split(told).join('')
  }
  const found = commands(source).filter((cmd) => !WITHOUT_RUNNER.has(cmd.name))
  assert.ok(found.length > 15, `encontró ${found.length}`)
  assert.deepEqual(found.filter((cmd) => !cmd.whole.includes('${runnerFlag()}')).map((cmd) => cmd.whole), [])
})

// Caso 608: build y review en dos sesiones, sin `CAUCE_RUNNER`, cuando el agente de una corre la primera lectura desde
// la carpeta de afuera y el de la otra desde la instancia. El comando que el recorrido dicta se ejecuta de verdad.
test('la primera lectura de dos sesiones da el mismo id aunque cada una la corra desde otra carpeta', async () => {
  const outer = fs.realpathSync(tempRoot('cauce-608-'))
  const ops = path.join(outer, 'ops')
  assert.equal(run(['init', ops, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  assert.equal(spawnSync('git', ['-C', ops, 'init', '-q']).status, 0)
  const firstRead = async (args) => {
    const flow = await runFlow({}, { root: ops, args, contexts: [NO_TASK] })
    const read = flow.prompts.find((one) => one.key.endsWith('|planning-context')).prompt
    const [, argv] = read.match(/"node tools\/ops\.js (context [^"]+)"/)
    return argv.split(' ')
  }
  const idFrom = (cwd, argv) => {
    const out = run(argv, cwd, { CAUCE_RUNNER: '' })
    assert.equal(out.status, 0, out.stderr)
    return JSON.parse(out.stdout).runner
  }
  const build = idFrom(outer, await firstRead('--role build'))
  const review = idFrom(ops, await firstRead('--role review'))
  assert.equal(build, review)
  assert.equal(build, idFrom(ops, ['context', path.join(ops, 'planning'), '--json']), 'el id del cd a la raíz')
})
