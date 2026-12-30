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
fs.appendFileSync(path.join(root, 'fake-ceiling.log'), process.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS + '\\n')
fs.appendFileSync(path.join(root, 'fake-calls.log'), role + ' ' + before + ' ' + runner + ' ' + process.cwd() + '\\n')
const plan2 = (phase, steps) => '---\\ntask: cobrar\\nphase: ' + phase + '\\nservice: app\\nlane: lite\\n---\\n\\n'
  + '## Plan aprobado\\n'
  + steps.map((done, i) => (i + 1) + '. [' + (done ? 'x' : ' ') + '] Paso ' + (i + 1)).join('\\n') + '\\n'
fs.mkdirSync(path.dirname(wip), { recursive: true })
fs.mkdirSync(path.join(planning, 'claims'), { recursive: true })
const claim = path.join(planning, 'claims', 'cobrar.md')
if (action === 'crash') process.exit(3)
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
// El corte de Claude a mitad de la construcción: el WIP queda en Build y la salida es la de una corrida entera.
if (action === 'cut') {
  if (!fs.existsSync(claim)) {
    fs.writeFileSync(claim, CL.content({ task: 'cobrar', owner: 'ana@example.com', runner, started: '2026-12-16',
      service: 'app' }))
  }
  fs.writeFileSync(wip, plan2('Build', before ? [true, true, true, false] : [true, false]))
}
if (action === 'return') fs.writeFileSync(wip, plan2('Build', [true, true, false]))
if (action === 'approve') {
  fs.mkdirSync(path.join(planning, 'done'), { recursive: true })
  fs.writeFileSync(path.join(planning, 'done', 'cobrar.md'), '- [x] **cobrar** — la factura queda paga\\n')
  fs.writeFileSync(wip, '---\\nstatus: IDLE\\n---\\n')
  fs.rmSync(claim)
}
if (action === 'self-finish') {
  const own = path.join(root, 'own-usage.json')
  fs.writeFileSync(own, JSON.stringify({ usage: { input_tokens: 7, output_tokens: 3 } }))
  require('node:child_process').spawnSync(process.execPath, [${JSON.stringify(path.join(ENGINE, 'cli', 'ops.js'))},
    'runs', 'finish', root, process.env.CAUCE_RUN, '--exit', '0', '--usage', own])
}
if (action === 'empty-usage') console.log(JSON.stringify({ usage: {} }))
else if (action === 'model-only') {
  console.log(JSON.stringify({ modelUsage: { m: { inputTokens: 5000, outputTokens: 1 } } }))
}
else console.log(JSON.stringify({ subtype: 'success', usage: { input_tokens: 40, output_tokens: 10 } }))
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
    // El lanzador de arriba, que hace de autobuild.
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

// Anota los argumentos con que lo lanzaron, para ver dónde quedó el pedido (caso 760).
const ARGV_LAUNCHER = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const root = fs.existsSync('ops.config.json') ? process.cwd() : path.join(process.cwd(), 'demo-ops')
fs.appendFileSync(path.join(root, 'fake-argv.log'), JSON.stringify(process.argv.slice(2)) + '\\n')
console.log(JSON.stringify({ usage: { input_tokens: 1, output_tokens: 1 } }))
`
const launchWith = (root, args) => {
  // Hace de runner para ver sólo sus argumentos: el de arriba lee el rol del último y aquí el pedido puede ir en medio.
  const file = fakeCommand(path.join(root, '..', 'bin'), 'argv.js', ARGV_LAUNCHER)
  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  write(root, 'ops.config.json', { ...config, work: { launch: [process.execPath, file, ...args] } })
  run(['work', root, '--json'])
  return JSON.parse(fs.readFileSync(path.join(root, 'fake-argv.log'), 'utf8').trim().split('\n')[0])
}

// Antes de las banderas que aceptan varios valores: puesto detrás de `--allowedTools Read`, claude 2.1.353 también lo
// lee como una herramienta más.
test('con {prompt} en work.launch el pedido va ahí y no al final', () => {
  const root = instance('cauce-work-marker-')
  const tail = ['--allowedTools', 'Read', '--disallowedTools', 'Bash(git push:*)']
  assert.deepEqual(launchWith(root, ['-p', '{prompt}', ...tail]), ['-p', '/autobuild --role build', ...tail])
})

test('un {prompt} repetido frena antes de lanzar, aunque nadie haya corrido check', () => {
  const root = instance('cauce-work-twomarks-')
  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  write(root, 'ops.config.json', { ...config, work: { launch: [process.execPath, '{prompt}', '{prompt}'] } })
  const done = work(root)
  assert.equal(done.status, 2)
  assert.match(done.stderr, /\{prompt\} a lo sumo una vez/)
  assert.equal(fs.existsSync(path.join(root, 'planning', '.run-log')), false)
})

test('un {prompt} en lugar del programa frena antes de lanzar', () => {
  const root = instance('cauce-work-markprogram-')
  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  write(root, 'ops.config.json', { ...config, work: { launch: ['{prompt}', '-p'] } })
  const done = work(root)
  assert.equal(done.status, 2)
  assert.match(done.stderr, /nunca como programa/)
  assert.equal(fs.existsSync(path.join(root, 'planning', '.run-log')), false)
})

test('sin {prompt} el pedido sigue yendo al final, como antes', () => {
  const root = instance('cauce-work-nomarker-')
  assert.deepEqual(launchWith(root, ['--output-format', 'json']),
    ['--output-format', 'json', '/autobuild --role build'])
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

test('lo vencido de RECURRING.md se muestra y no se promueve', () => {
  const root = instance('cauce-work-recurring-')
  const file = path.join(root, 'planning', 'RECURRING.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\|---\|---\|---\|---\|---\|\n/,
    '|---|---|---|---|---|\n| deps | mensual | 2026-01-01 | Actualizar. _Aceptación: verde._ (service: .) | |\n'))
  const out = JSON.parse(work(root, ['build', 'approve']).stdout)
  assert.ok(out.due.some((one) => /RECURRING\.md: deps vencida hace \d+ día\(s\) \(/.test(one)), out.due.join('\n'))
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'planning', 'BACKLOG.md'), 'utf8'), /deps/)
})

test('una corrida que runs start rechaza por otra razón para, suelta el candado e informa', () => {
  const root = instance('cauce-work-noreserve-', { functions: { constructor: { role: 'backend-engineer', takes: 'Ready',
    leaves: ['Review'], limit: {} } } })
  const done = work(root, ['build'])
  assert.equal(done.status, 1)
  const out = JSON.parse(done.stdout)
  assert.match(out.stop, /^ops runs start falló: .*reserveTokens/)
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'planning', '.work-lock'), 'utf8')).status, 'idle')
  assert.deepEqual(calls(root), [])
})

test('un lanzador que no arranca se dice como tal, no como una tarea trabada', () => {
  const root = instance('cauce-work-enoent-')
  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  write(root, 'ops.config.json', { ...config, work: { launch: [path.join(root, 'no-existe')] } })
  const done = work(root)
  assert.equal(done.status, 1)
  assert.match(JSON.parse(done.stdout).stop, /^el lanzador no arrancó: .*ENOENT/)
  const events = log(root)
  assert.deepEqual(events.map((one) => one.event), ['started', 'interrupted'])
  assert.equal(events[1].estimated, true)
})

test('un usage que finish rechazaría no deja la corrida abierta, y uno con sólo modelUsage cuenta sus tokens', () => {
  const empty = instance('cauce-work-emptyusage-')
  const out = JSON.parse(work(empty, ['empty-usage']).stdout)
  assert.match(out.stop, /salió con 0 sin dejar en su salida el JSON con usage/)
  assert.deepEqual(log(empty).map((one) => one.event), ['started', 'interrupted'])

  const counted = instance('cauce-work-modelonly-')
  work(counted, ['model-only'])
  assert.equal(log(counted).find((one) => one.event === 'interrupted').tokens, 5001)
})

test('lo que quien revisa devolvió en un encendido anterior despierta a una función con wakeOn returned', () => {
  const only = (wakeOn) => ({ constructor: { role: 'backend-engineer', takes: 'Ready', leaves: ['Review'], wakeOn } })
  const root = instance('cauce-work-returned-later-', { functions: only(['task']) })
  const first = JSON.parse(work(root, ['build', 'return']).stdout)
  assert.equal(first.stop, 'constructor no despierta con returned (wakeOn)')
  write(root, 'organization/functions/constructor.json', { level: 2, machine: MACHINE, limit: { reserveTokens: 100 },
    ...only(['returned']).constructor })
  const out = JSON.parse(work(root, ['build', 'approve']).stdout)
  assert.deepEqual(out.rounds.map((one) => one.role), ['build', 'review'])
})

test('un candado de antes de reiniciar no frena aunque su pid exista, y una vuelta trabada sale con 1', () => {
  const root = instance('cauce-work-boot-')
  write(root, 'planning/.work-lock', { status: 'running', pid: process.pid, boot: 'otro-arranque', at: 'antes' })
  const done = work(root, ['build', 'noop'])
  assert.equal(done.status, 1, done.stderr)
  assert.match(JSON.parse(done.stdout).stop, /no avanzó/)
})

// El lanzador propio de una instancia puede seguir el contrato de 742 y cerrar él mismo su corrida.
test('un lanzador que ya cerró su corrida no se cuenta dos veces: ops work lo dice y para', () => {
  const root = instance('cauce-work-selffinish-')
  const done = work(root, ['self-finish'])
  assert.equal(done.status, 1)
  assert.match(JSON.parse(done.stdout).stop, /^ops runs finish falló: .*ya terminó/)
  assert.deepEqual(log(root).filter((one) => one.event === 'finished').map((one) => one.tokens), [10])
})

test('un retrabajo cortado no consume la devolución: el encendido siguiente la retoma por returned', () => {
  const only = (wakeOn) => ({ constructor: { role: 'backend-engineer', takes: 'Ready', leaves: ['Review'], wakeOn } })
  const root = instance('cauce-work-returned-cut-', { functions: only(['task']) })
  work(root, ['build', 'return'])
  // El retrabajo arrancó y la máquina se apagó: el encendido siguiente lo cierra como huérfano.
  run(['runs', 'start', root, '--function', 'constructor', '--task', 'cobrar', '--json'])
  write(root, 'organization/functions/constructor.json', { level: 2, machine: MACHINE, limit: { reserveTokens: 100 },
    ...only(['returned']).constructor })
  const out = JSON.parse(work(root, ['build', 'approve']).stdout)
  assert.equal(out.closed.length, 1)
  assert.deepEqual(out.rounds.map((one) => one.role), ['build', 'review'])
})

test('un retrabajo terminado sí consume la devolución: lo que queda ya no despierta por returned', () => {
  const root = instance('cauce-work-returned-used-')
  // Devuelta, y el retrabajo terminó sin moverla: para trabada.
  assert.match(JSON.parse(work(root, ['build', 'return', 'noop']).stdout).stop, /no avanzó/)
  write(root, 'organization/functions/constructor.json', { level: 2, machine: MACHINE, limit: { reserveTokens: 100 },
    role: 'backend-engineer', takes: 'Ready', leaves: ['Review'], wakeOn: ['returned'] })
  assert.equal(JSON.parse(work(root, ['build']).stdout).stop, 'constructor no despierta con task (wakeOn)')
})

// Caso 776.
test('una construcción que sale con 0 sin entregar queda interrupted, y la que entrega, finished', () => {
  const root = instance('cauce-work-cut-')
  const done = work(root, ['cut', 'build', 'approve'])
  assert.equal(done.status, 0, done.stderr)
  const closed = log(root).filter((one) => ['finished', 'interrupted'].includes(one.event))
  assert.deepEqual(closed.map((one) => [one.function, one.event, one.exit, one.tokens, one.phase]), [
    ['constructor', 'interrupted', 0, 50, 'Build'], ['constructor', 'finished', 0, 50, 'Review'],
    ['revisor', 'finished', 0, 50, '']])
})

test('una construcción cortada antes de escribir el WIP también queda interrupted', () => {
  const root = instance('cauce-work-cut-early-')
  assert.equal(work(root, ['noop']).status, 1)
  assert.deepEqual(log(root).map((one) => one.event), ['started', 'interrupted', 'blocked'])
})

test('un retrabajo que el runner cortó con exit 0 no consume la devolución', () => {
  const root = instance('cauce-work-returned-ceiling-')
  work(root, ['build', 'return', 'cut', 'noop'])
  const events = log(root).filter((one) => one.event !== 'blocked')
  // Sin el `blocked` de la vuelta trabada: es lo que queda si la máquina se apaga después del corte.
  write(root, 'planning/.run-log', events.map((one) => `${JSON.stringify(one)}\n`).join(''))
  write(root, 'organization/functions/constructor.json', { level: 2, machine: MACHINE, limit: { reserveTokens: 100 },
    role: 'backend-engineer', takes: 'Ready', leaves: ['Review'], wakeOn: ['returned'] })
  const out = JSON.parse(work(root, ['build', 'approve']).stdout)
  assert.deepEqual(out.rounds.map((one) => one.role), ['build', 'review'])
})

test('un retrabajo que falló sin arrancar no consume la devolución, aunque haya parado trabado', () => {
  const root = instance('cauce-work-returned-failed-')
  const first = JSON.parse(work(root, ['build', 'return', 'crash']).stdout)
  assert.match(first.stop, /no avanzó/)
  assert.deepEqual(log(root).slice(-2).map((one) => [one.event, one.exit]),
    [['interrupted', 3], ['blocked', undefined]])
  write(root, 'organization/functions/constructor.json', { level: 2, machine: MACHINE, limit: { reserveTokens: 100 },
    role: 'backend-engineer', takes: 'Ready', leaves: ['Review'], wakeOn: ['returned'] })
  const out = JSON.parse(work(root, ['build', 'approve']).stdout)
  assert.deepEqual(out.rounds.map((one) => one.role), ['build', 'review'])
})

test('el lanzador recibe dos horas de espera de fondo, salvo que la persona haya puesto otra', () => {
  const ceilings = (extra) => {
    const root = instance('cauce-work-ceiling-')
    write(root, 'fake-plan.json', ['build', 'approve'])
    const env = { CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: undefined, ...extra }
    assert.equal(run(['work', root, '--json'], undefined, env).status, 0)
    return fs.readFileSync(path.join(root, 'fake-ceiling.log'), 'utf8').trim().split('\n')
  }
  assert.deepEqual(ceilings({}), ['7200000', '7200000'])
  assert.deepEqual(ceilings({ CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '0' }), ['0', '0'])
})

test('una cola que nunca se vacía para a las 20 vueltas', () => {
  const root = instance('cauce-work-rounds-')
  const out = JSON.parse(work(root, Array.from({ length: 24 }, (_, i) => (i % 2 ? 'return' : 'build'))).stdout)
  assert.equal(out.rounds.length, 20)
  assert.equal(out.stop, '20 vueltas en un encendido: se para para que alguien mire la cola')
  assert.equal(out.trouble, true)
})

test('work.rounds cambia las vueltas de un encendido, y un valor que no es un entero positivo no lanza', () => {
  const root = instance('cauce-work-rounds-own-')
  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  const rounds = (value) => write(root, 'ops.config.json', { ...config, work: { ...config.work, rounds: value } })
  rounds(0)
  const refused = work(root, ['build'])
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /work\.rounds tiene que ser un entero mayor que 0/)
  assert.deepEqual(calls(root), [])
  rounds(3)
  const out = JSON.parse(work(root, ['build', 'return', 'build', 'return', 'build']).stdout)
  assert.equal(out.rounds.length, 3)
  assert.equal(out.stop, '3 vueltas en un encendido: se para para que alguien mire la cola')
  rounds(1)
  assert.match(JSON.parse(work(root, ['return']).stdout).stop, /^1 vuelta en un encendido/)
})

test('sin tope en la cuenta, un encendido trabaja hasta vaciar la cola y cierra la corrida que quedó abierta', () => {
  const root = instance('cauce-work-uncapped-', { reserve: undefined })
  write(root, 'organization/accounts/ana-plan.json', { runner: 'claude', kind: 'plan', owner: 'ana' })
  for (const fn of ['constructor', 'revisor']) {
    const file = path.join(root, `organization/functions/${fn}.json`)
    write(root, `organization/functions/${fn}.json`, { ...JSON.parse(fs.readFileSync(file, 'utf8')), limit: undefined })
  }
  assert.equal(run(['runs', 'start', root, '--function', 'constructor']).status, 0)
  const done = work(root, ['build', 'approve'])
  assert.equal(done.status, 0, done.stderr)
  const out = JSON.parse(done.stdout)
  assert.equal(out.stop, 'la cola está vacía')
  assert.equal(out.closed.length, 1)
  assert.equal(log(root).find((one) => one.run === out.closed[0] && one.event === 'interrupted').tokens, null)
})
