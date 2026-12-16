'use strict'

// Qué lanza `ops work` y cuándo para (caso 744), sobre una instancia de `init` en esta máquina y con un lanzador falso.

const { tempRoot, run, linkEngine } = require('../support/environment')
const { fakeCommand } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const MACHINE = 'maq-ana-01'
const RUNNER = `work-${MACHINE}`
const ENGINE = path.resolve(__dirname, '..', '..', 'engine')
const write = (dir, file, value) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), typeof value === 'string' ? value : JSON.stringify(value))
}
const BACKLOG = '# Backlog promovido\n\n## Hito cobros — Lo que cobra\n\n'
  + '- [ ] **cobrar** [lite] — Cobrar una factura. _Aceptación: la factura queda paga._ (service: app)\n'

// Hace de `autobuild`, que cuesta USD 8 por corrida: sigue un guion de `fake-plan.json`, una acción por lanzamiento,
// y escribe en el planning lo que dejaría la corrida real. Anota en `fake-calls.log` con qué rol la lanzaron y cuántos
// pasos tildados encontró, que es lo que dice si retomó o empezó de cero.
const LAUNCHER = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const CL = require(${JSON.stringify(path.join(ENGINE, 'planning', 'claims'))})
const P = require(${JSON.stringify(path.join(ENGINE, 'planning', 'parser'))})
const root = fs.existsSync('ops.config.json') ? process.cwd() : path.join(process.cwd(), 'demo-ops')
const planning = path.join(root, 'planning')
const runner = process.env.CAUCE_RUNNER
const wip = path.join(planning, 'wip', P.wipName(runner) + '.md')
const plan = JSON.parse(fs.readFileSync(path.join(root, 'fake-plan.json'), 'utf8'))
const action = plan.shift()
fs.writeFileSync(path.join(root, 'fake-plan.json'), JSON.stringify(plan))
const role = process.argv[process.argv.length - 1]
const before = fs.existsSync(wip) ? (fs.readFileSync(wip, 'utf8').match(/\\[x\\]/g) || []).length : 0
fs.appendFileSync(path.join(root, 'fake-calls.log'), role + ' ' + before + ' ' + runner + ' ' + process.cwd() + '\\n')
const plan2 = (phase, steps) => '---\\ntask: cobrar\\nphase: ' + phase + '\\nservice: app\\nlane: lite\\n---\\n\\n'
  + '## Plan aprobado\\n'
  + steps.map((done, i) => (i + 1) + '. [' + (done ? 'x' : ' ') + '] Paso ' + (i + 1)).join('\\n') + '\\n'
fs.mkdirSync(path.dirname(wip), { recursive: true })
fs.mkdirSync(path.join(planning, 'claims'), { recursive: true })
const claim = path.join(planning, 'claims', 'cobrar.md')
if (action === 'die') {
  fs.writeFileSync(claim, CL.content({ task: 'cobrar', owner: 'ana@example.com', runner, started: '2026-12-16',
    service: 'app' }))
  fs.writeFileSync(wip, plan2('Build', [true, false]))
  process.exit(137)
}
if (action === 'build') {
  if (!fs.existsSync(claim)) {
    fs.writeFileSync(claim, CL.content({ task: 'cobrar', owner: 'ana@example.com', runner, started: '2026-12-16',
      service: 'app' }))
  }
  const written = fs.existsSync(wip) ? fs.readFileSync(wip, 'utf8') : ''
  const steps = Math.max(2, (written.match(/^\\d+\\. \\[/gm) || []).length)
  fs.writeFileSync(wip, plan2('Review', Array(steps).fill(true)))
}
if (action === 'return') fs.writeFileSync(wip, plan2('Build', [true, true, false]))
if (action === 'approve') {
  fs.mkdirSync(path.join(planning, 'done'), { recursive: true })
  fs.writeFileSync(path.join(planning, 'done', 'cobrar.md'), '- [x] **cobrar** — la factura queda paga\\n')
  fs.writeFileSync(wip, '---\\nstatus: IDLE\\n---\\n')
  fs.rmSync(claim)
}
console.log(JSON.stringify({ subtype: 'success', usage: { input_tokens: 40, output_tokens: 10 } }))
`

// Una instancia con quien construye y quien revisa en esta máquina, y una tarea en cola.
function instance(name, { reserve = 100, daily = 1000000, launch = true, functions = {} } = {}) {
  const root = path.join(tempRoot(name), 'demo-ops')
  const made = run(['init', root, '--name', 'Demo', '--mode', 'sidecar', '--no-install'])
  assert.equal(made.status, 0, made.stderr)
  linkEngine(root)
  write(root, 'ops.config.local.json', { machine: MACHINE })
  write(root, 'organization/people.json', { people: { ana: {} } })
  write(root, `organization/machines/${MACHINE}.json`, { mode: 'intermittent', account: 'ana-plan', owner: 'ana' })
  write(root, 'organization/accounts/ana-plan.json',
    { runner: 'claude', kind: 'plan', dailyTokens: daily, share: 0.5, owner: 'ana' })
  const roles = { constructor: { role: 'backend-engineer', takes: 'Ready', leaves: ['Review'] },
    revisor: { role: 'software-architect', takes: 'Review', leaves: ['QA'] }, ...functions }
  for (const [fn, one] of Object.entries(roles)) {
    write(root, `organization/functions/${fn}.json`,
      { level: 2, machine: MACHINE, limit: { reserveTokens: reserve }, ...one })
  }
  write(root, 'planning/BACKLOG.md', BACKLOG)
  if (launch) {
    // El lanzador que hace de autobuild: una corrida real cuesta USD 8 y no es reproducible.
    const file = fakeCommand(path.join(root, '..', 'bin'), 'launch.js', LAUNCHER)
    const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
    write(root, 'ops.config.json', { ...config, work: { launch: [process.execPath, file] } })
  }
  return root
}

const work = (root, plan) => {
  if (plan) write(root, 'fake-plan.json', plan)
  return run(['work', root, '--json'])
}
const calls = (root) => {
  try { return fs.readFileSync(path.join(root, 'fake-calls.log'), 'utf8').trim().split('\n') } catch { return [] }
}
const log = (root) => fs.readFileSync(path.join(root, 'planning', '.run-log'), 'utf8').trim().split('\n')
  .map((line) => JSON.parse(line))

test('una tarea devuelta por quien revisa despierta a quien construye en el mismo encendido', () => {
  const root = instance('cauce-work-returned-')
  const done = work(root, ['build', 'return', 'build', 'approve'])
  assert.equal(done.status, 0, done.stderr)
  const out = JSON.parse(done.stdout)
  assert.deepEqual(out.rounds.map((one) => `${one.function} ${one.role} ${one.phase}`),
    ['constructor build Review', 'revisor review Build', 'constructor build Review', 'revisor review '])
  assert.equal(out.stop, 'la cola está vacía')
  // El mismo id para las dos: es el que deja a quien revisa tomar el WIP en Review.
  assert.deepEqual(calls(root).map((line) => line.split(' ')[2]), ['build', 'review', 'build', 'review'])
  // En sidecar, desde donde está instalado el runner: la carpeta de arriba de la raíz ops.
  assert.ok(calls(root).every((line) => line.endsWith(` ${RUNNER} ${path.dirname(root)}`)), calls(root).join('\n'))
  const events = log(root)
  assert.deepEqual(events.filter((one) => one.event === 'returned').map((one) => [one.function, one.task]),
    [['revisor', 'cobrar']])
  assert.equal(events.filter((one) => one.event === 'finished').length, 4)
  assert.equal(events.find((one) => one.event === 'returned').machine, MACHINE)
})

test('una función sin returned en wakeOn no retoma lo devuelto', () => {
  const root = instance('cauce-work-wake-', { functions: { constructor: { role: 'backend-engineer', takes: 'Ready',
    leaves: ['Review'], wakeOn: ['task'] } } })
  const out = JSON.parse(work(root, ['build', 'return']).stdout)
  assert.equal(out.rounds.length, 2)
  assert.equal(out.stop, 'constructor no despierta con returned (wakeOn)')
})

test('apagar a mitad de una tarea y volver a prender la retoma sin empezar de cero', () => {
  const root = instance('cauce-work-resume-')
  // El encendido anterior: lanzó, el runner dejó un paso tildado y la máquina se apagó con la corrida abierta.
  const first = run(['runs', 'start', root, '--function', 'constructor', '--task', 'cobrar', '--json'])
  assert.equal(first.status, 0, first.stderr)
  const orphan = JSON.parse(first.stdout).run
  write(root, 'fake-plan.json', ['die'])
  const launcher = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8')).work.launch
  require('node:child_process').spawnSync(launcher[0], [...launcher.slice(1), '/autobuild --role build'],
    { cwd: path.dirname(root), env: { ...process.env, CAUCE_RUNNER: RUNNER } })

  const done = work(root, ['build', 'approve'])
  assert.equal(done.status, 0, done.stderr)
  const out = JSON.parse(done.stdout)
  assert.deepEqual(out.closed, [orphan])
  const closed = log(root).find((one) => one.run === orphan && one.event === 'interrupted')
  assert.equal(closed.estimated, true)
  // El primer lanzamiento de este encendido encontró el paso que ya estaba hecho: retomó.
  assert.equal(calls(root)[1], `/autobuild --role build 1 ${RUNNER} ${path.dirname(root)}`)
  assert.deepEqual(out.rounds.map((one) => one.role), ['build', 'review'])
})

test('sin lugar en el tope para con limit-reached y no lanza', () => {
  const root = instance('cauce-work-limit-', { reserve: 600, daily: 1000 })
  const out = JSON.parse(work(root, ['build']).stdout)
  assert.equal(out.reason, 'limit-reached')
  assert.match(out.stop, /la cuenta ana-plan gastó 0 de 500 tokens hoy, y constructor reserva 600/)
  assert.deepEqual(out.rounds, [])
  assert.deepEqual(calls(root), [])
})

test('una vuelta que no mueve la tarea anota blocked y para', () => {
  const root = instance('cauce-work-stuck-')
  const out = JSON.parse(work(root, ['build', 'noop']).stdout)
  assert.equal(out.rounds.length, 2)
  assert.equal(out.stop, 'cobrar no avanzó en la última vuelta: queda para una persona')
  assert.deepEqual(log(root).filter((one) => one.event === 'blocked').map((one) => one.function), ['revisor'])
})

test('sin work.launch dice qué falta y no lanza nada', () => {
  const root = instance('cauce-work-nolaunch-', { launch: false })
  const done = work(root)
  assert.equal(done.status, 2)
  assert.match(done.stderr, /falta `work\.launch` en ops\.config\.json/)
  assert.equal(fs.existsSync(path.join(root, 'planning', '.run-log')), false)
})

test('un candado de un encendido vivo frena; el de uno muerto, no', () => {
  const root = instance('cauce-work-lock-')
  write(root, 'planning/.work-lock', { status: 'running', pid: process.pid, at: 'antes' })
  const held = work(root, ['build', 'approve'])
  assert.equal(held.status, 1)
  assert.match(held.stderr, /ops work ya corre en esta máquina/)
  assert.deepEqual(calls(root), [])
  // Un pid que no existe: la máquina se apagó con el candado puesto.
  write(root, 'planning/.work-lock', { status: 'running', pid: 2 ** 22 + 7, at: 'antes' })
  const free = work(root)
  assert.equal(free.status, 0, free.stderr)
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'planning', '.work-lock'), 'utf8')).status, 'idle')
})

test('una función que toma otra fase se saltea diciendo por qué', () => {
  const qa = { role: 'qa-engineer', takes: 'QA', leaves: ['Done'] }
  const root = instance('cauce-work-skip-', { functions: { qa } })
  const out = JSON.parse(work(root, ['build', 'approve']).stdout)
  assert.deepEqual(out.skipped, ['qa toma QA: ops work lanza por ahora sólo Ready y Review'])
  assert.equal(out.stop, 'la cola está vacía')
})
