'use strict'

// Qué reserva, qué rechaza y qué anota `ops runs` (caso 743), sobre una instancia de `init` en esta máquina.

const { tempRoot, run, linkEngine } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const MACHINE = 'maq-ana-01'
const write = (dir, file, value) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), typeof value === 'string' ? value : JSON.stringify(value))
}

// Una instancia en esta máquina, con una cuenta de `daily` tokens de los que las funciones pueden usar la mitad.
function instance(name, { daily = 1000, reserve = 300, runsPerDay = 10 } = {}) {
  const root = path.join(tempRoot(name), 'demo-ops')
  const made = run(['init', root, '--name', 'Demo', '--mode', 'sidecar', '--no-install'])
  assert.equal(made.status, 0, made.stderr)
  linkEngine(root)
  write(root, 'ops.config.local.json', { machine: MACHINE })
  write(root, 'organization/people.json', { people: { ana: {} } })
  write(root, `organization/machines/${MACHINE}.json`, { mode: 'intermittent', account: 'ana-plan', owner: 'ana' })
  write(root, 'organization/accounts/ana-plan.json',
    { runner: 'claude', kind: 'plan', dailyTokens: daily, share: 0.5, owner: 'ana' })
  write(root, 'organization/functions/revisor.json', { role: 'software-architect', level: 2, takes: 'Review',
    leaves: ['QA'], machine: MACHINE, limit: { runsPerDay, reserveTokens: reserve } })
  return root
}

// La forma que devolvió Claude Code 2.1.348 el 2026-12-15, reducida a lo que se lee.
function usage(root, tokens) {
  const file = path.join(root, `usage-${tokens}.json`)
  write(root, path.basename(file), { subtype: 'success', total_cost_usd: 0.1, num_turns: 3, usage: {
    input_tokens: tokens - 30, output_tokens: 10, cache_read_input_tokens: 10, cache_creation_input_tokens: 10 } })
  return file
}
const log = (root) => fs.readFileSync(path.join(root, 'planning', '.run-log'), 'utf8').trim().split('\n')
  .map((line) => JSON.parse(line))
const start = (root, ...extra) => run(['runs', 'start', root, '--function', 'revisor', ...extra])

test('con un tope bajo, la primera corrida se lanza y la segunda queda rechazada con limit-reached', () => {
  const root = instance('cauce-runs-limit-')
  const first = start(root, '--task', 'cobrar')
  assert.equal(first.status, 0, first.stderr)
  const id = first.stdout.trim()
  assert.match(id, /^[a-z0-9-]+$/)
  assert.equal(run(['runs', 'finish', root, id, '--exit', '0', '--phase', 'QA', '--usage', usage(root, 400)]).status, 0)

  // Gastó 400 de los 500 que tienen las funciones; la mediana pide otros 400, que no caben.
  const second = start(root, '--task', 'facturar')
  assert.equal(second.status, 1)
  assert.match(second.stderr, /limit-reached: la cuenta ana-plan gastó 400 de 500 tokens hoy, y revisor reserva 400/)
  const events = log(root)
  assert.deepEqual(events.map((one) => one.event), ['started', 'finished', 'limit-reached'])
  assert.equal(events[1].tokens, 400)
  assert.equal(events[1].phase, 'QA')
  assert.deepEqual([events[2].function, events[2].task, events[2].account], ['revisor', 'facturar', 'ana-plan'])
})

test('sin corridas terminadas reserva reserveTokens, y una corrida en curso cuenta con su reserva', () => {
  const root = instance('cauce-runs-reserve-', { daily: 1000, reserve: 300 })
  assert.equal(start(root).status, 0)
  // 300 en curso más otros 300 no caben en 500.
  const second = start(root)
  assert.equal(second.status, 1)
  assert.match(second.stderr, /gastó 300 de 500 tokens hoy, y revisor reserva 300/)
})

test('el tope de corridas por día de la función frena aunque la cuenta tenga lugar', () => {
  const root = instance('cauce-runs-perday-', { daily: 1000000, runsPerDay: 1 })
  const first = start(root)
  run(['runs', 'finish', root, first.stdout.trim(), '--exit', '0', '--usage', usage(root, 100)])
  const second = start(root)
  assert.equal(second.status, 1)
  assert.match(second.stderr, /limit-reached: revisor ya corrió 1 de 1 veces hoy/)
})

test('una corrida que sale con error queda como interrupted, con sus tokens y su parada', () => {
  const root = instance('cauce-runs-interrupted-', { daily: 1000000 })
  const id = start(root).stdout.trim()
  const finished = run(['runs', 'finish', root, id, '--exit', '3', '--stop', 'build-blocked', '--usage',
    usage(root, 120)])
  assert.equal(finished.status, 0, finished.stderr)
  const last = log(root).at(-1)
  assert.deepEqual([last.event, last.exit, last.stop, last.tokens], ['interrupted', 3, 'build-blocked', 120])
})

test('finish se niega con un id que no empezó, con una parada fuera del vocabulario y con un usage ilegible', () => {
  const root = instance('cauce-runs-finish-', { daily: 1000000 })
  assert.match(run(['runs', 'finish', root, 'nada', '--exit', '0', '--usage', usage(root, 50)]).stderr,
    /no hay una corrida «nada» empezada/)
  const id = start(root).stdout.trim()
  assert.match(run(['runs', 'finish', root, id, '--exit', '1', '--stop', 'se-cansó', '--usage', usage(root, 50)])
    .stderr, /--stop «se-cansó» no es una parada de PROTOCOL\.md/)
  write(root, 'roto.json', '{')
  assert.match(run(['runs', 'finish', root, id, '--exit', '0', '--usage', path.join(root, 'roto.json')]).stderr,
    /--usage .*roto\.json no es el JSON de una corrida/)
  assert.deepEqual(log(root).map((one) => one.event), ['started'], 'lo que se negó no escribió nada')
  assert.equal(run(['runs', 'finish', root, id, '--exit', '0', '--usage', usage(root, 50)]).status, 0)
  assert.match(run(['runs', 'finish', root, id, '--exit', '0', '--usage', usage(root, 50)]).stderr,
    /ya terminó/)
})

test('una función de otra máquina no se lanza desde ésta', () => {
  const root = instance('cauce-runs-machine-')
  write(root, 'ops.config.local.json', { machine: 'maq-beto-01' })
  const refused = start(root)
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /revisor corre en maq-ana-01, y ésta es maq-beto-01/)
  assert.ok(!fs.existsSync(path.join(root, 'planning', '.run-log')))
})

test('una función que no está declarada, o una declaración rota, no se lanza', () => {
  const root = instance('cauce-runs-unknown-')
  for (const name of ['nadie', 'constructor', 'toString']) {
    const refused = run(['runs', 'start', root, '--function', name])
    assert.equal(refused.status, 2, `${name}: ${refused.stderr}`)
    assert.match(refused.stderr, new RegExp(`no hay una función «${name}»`))
  }
  write(root, `organization/machines/${MACHINE}.json`, { mode: 'intermittent', account: 'otra', owner: 'ana' })
  const broken = start(root)
  assert.equal(broken.status, 2)
  assert.match(broken.stderr, /account «otra» no está declarada/)
})

test('el listado muestra lo gastado hoy por cuenta y por función contra su tope', () => {
  const root = instance('cauce-runs-list-', { daily: 1000 })
  run(['runs', 'finish', root, start(root).stdout.trim(), '--exit', '0', '--usage', usage(root, 400)])
  start(root)
  const listed = run(['runs', root, '--json'])
  assert.equal(listed.status, 0, listed.stderr)
  const report = JSON.parse(listed.stdout)
  assert.deepEqual(report.accounts['ana-plan'], { used: 400, budget: 500 })
  assert.deepEqual(report.functions.revisor, { runs: 1, runsPerDay: 10, tokens: 400, reserve: 400, never: '' })
  assert.equal(report.stops.at(-1).event, 'limit-reached')
  assert.match(run(['runs', root]).stdout, /ana-plan {2}400 de 500 tokens/)
})

test('lo de ayer no cuenta para el tope de hoy', () => {
  const root = instance('cauce-runs-yesterday-', { daily: 1000 })
  write(root, 'planning/.run-log', `${JSON.stringify({ at: '2020-01-01T10:00:00Z', day: '2020-01-01',
    event: 'finished', run: 'viejo', function: 'revisor', account: 'ana-plan', tokens: 400 })}\n`)
  // La mediana sí la usa: reserva 400. Contado como de hoy, 400 + 400 no cabría en 500.
  const started = start(root, '--json')
  assert.equal(started.status, 0, started.stderr)
  assert.deepEqual([JSON.parse(started.stdout).reserve, JSON.parse(started.stdout).used], [400, 0])
})

test('el registro local no viaja: el .gitignore del molde lo excluye', () => {
  const ignored = fs.readFileSync(path.resolve(__dirname, '..', '..', 'template', 'gitignore'), 'utf8')
  assert.match(ignored, /^planning\/\.run-log$/m)
})

test('un runner que murió sin JSON se cierra con su reserva, y deja de pesar como corrida abierta', () => {
  const root = instance('cauce-runs-killed-', { daily: 2000, reserve: 300 })
  const id = start(root).stdout.trim()
  const closed = run(['runs', 'finish', root, id, '--exit', '137'])
  assert.equal(closed.status, 0, closed.stderr)
  const last = log(root).at(-1)
  assert.deepEqual([last.event, last.tokens, last.estimated], ['interrupted', 300, true])
  // Con exit 0 el usage sigue siendo obligatorio: una corrida que terminó bien devolvió su JSON.
  const other = start(root).stdout.trim()
  assert.match(run(['runs', 'finish', root, other, '--exit', '0']).stderr, /--usage \(falta\)/)
})

test('un usage sin entrada ni salida no vale 0: se rechaza', () => {
  const root = instance('cauce-runs-empty-', { daily: 1000000 })
  const id = start(root).stdout.trim()
  write(root, 'vacio.json', { usage: {} })
  const refused = run(['runs', 'finish', root, id, '--exit', '0', '--usage', path.join(root, 'vacio.json')])
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /no es el JSON de una corrida/)
})

test('un tokens que no es número en el registro vale 0, no se concatena', () => {
  const root = instance('cauce-runs-text-', { daily: 1000, reserve: 100 })
  const today = JSON.parse(start(root, '--json').stdout).run.slice(0, 10)
  write(root, 'planning/.run-log', `${JSON.stringify({ day: today, event: 'finished', run: 'a', function: 'otra',
    account: 'ana-plan', tokens: '450' })}\n`)
  const started = start(root, '--json')
  assert.equal(started.status, 0, started.stderr)
  assert.equal(JSON.parse(started.stdout).used, 0)
  assert.match(run(['runs', root]).stdout, /ana-plan {2}100 de 500 tokens/)
})

test('el listado se niega con una declaración rota, en vez de imprimir NaN', () => {
  const root = instance('cauce-runs-list-broken-')
  write(root, 'organization/accounts/ana-plan.json', { runner: 'claude', dailyTokens: 'mil', share: 0.5 })
  const listed = run(['runs', root])
  assert.equal(listed.status, 2)
  assert.match(listed.stderr, /dailyTokens tiene que ser/)
  assert.doesNotMatch(listed.stdout, /NaN/)
})

test('lo gastado cae en el día en que la corrida terminó, no en el que empezó', () => {
  const root = instance('cauce-runs-midnight-', { daily: 1000000 })
  write(root, 'planning/.run-log', `${JSON.stringify({ at: '2020-01-01T23:59:00Z', day: '2020-01-01', event: 'started',
    run: 'anoche', function: 'revisor', machine: MACHINE, account: 'ana-plan', task: '', reserve: 100 })}\n`)
  assert.equal(run(['runs', 'finish', root, 'anoche', '--exit', '0', '--usage', usage(root, 200)]).status, 0)
  const finished = log(root).at(-1)
  assert.notEqual(finished.day, '2020-01-01')
  assert.deepEqual(JSON.parse(run(['runs', root, '--json']).stdout).accounts['ana-plan'].used, 200)
})

// Copiado de una corrida real con un subagente (Claude Code 2.1.348, 2026-12-16): ahí `usage` traía sólo la sesión
// principal y `modelUsage` sumaba también al subagente.
test('con modelUsage, lo gastado suma a los subagentes de todos los modelos, no sólo la sesión principal', () => {
  const root = instance('cauce-runs-models-')
  const id = start(root).stdout.trim()
  write(root, 'usage-models.json', { subtype: 'success', total_cost_usd: 0.28,
    usage: { input_tokens: 4, output_tokens: 203, cache_read_input_tokens: 43084, cache_creation_input_tokens: 19669 },
    modelUsage: {
      'claude-opus-5-5': { inputTokens: 6, outputTokens: 206, cacheReadInputTokens: 43084,
        cacheCreationInputTokens: 42060, costUSD: 0.28 },
      'claude-haiku-5-5': { inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
    } })
  const done = run(['runs', 'finish', root, id, '--exit', '0', '--usage', path.join(root, 'usage-models.json')])
  assert.equal(done.status, 0, done.stderr)
  assert.equal(log(root).at(-1).tokens, 6 + 206 + 43084 + 42060 + 10 + 20)
})

// Caso 777.
test('una reserva más grande que el tope entero dice que no cabe ningún día, y cuánto hace falta', () => {
  const root = instance('cauce-runs-never-', { reserve: 300 })
  const id = start(root).stdout.trim()
  assert.equal(run(['runs', 'finish', root, id, '--exit', '0', '--usage', usage(root, 700)]).status, 0)
  // Con lo gastado ayer: hoy la cuenta está en cero y aun así no entra.
  write(root, 'planning/.run-log',
    log(root).map((one) => `${JSON.stringify({ ...one, day: '2026-01-01' })}\n`).join(''))
  const refused = start(root)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /gastó 0 de 500 tokens hoy, y revisor reserva 700; no cabe ningún día: dailyTokens/)
  assert.equal(log(root).at(-1).event, 'limit-reached')
  assert.match(run(['runs', root]).stdout, /revisor: 0 de 10 corridas, 0 tokens; reserva 700 y no cabe ningún día/)
  const listed = JSON.parse(run(['runs', root, '--json']).stdout).functions.revisor
  assert.equal(listed.reserve, 700)
  assert.match(listed.never, /tiene que llegar a 700/)
})

test('una reserva que hoy no cabe pero mañana sí no dice que no cabe ningún día', () => {
  const root = instance('cauce-runs-today-', { reserve: 300 })
  start(root)
  const refused = start(root)
  assert.match(refused.stderr, /reserva 300\. No se lanza/)
  assert.doesNotMatch(refused.stderr + run(['runs', root]).stdout, /ningún día/)
  assert.equal(JSON.parse(run(['runs', root, '--json']).stdout).functions.revisor.never, '')
})

test('una reserva igual al tope entero cabe en un día sin gasto, y un tope en 0 no pide subirlo', () => {
  const root = instance('cauce-runs-exact-', { reserve: 500 })
  assert.equal(JSON.parse(run(['runs', root, '--json']).stdout).functions.revisor.never, '')
  assert.equal(start(root).status, 0)
  write(root, 'organization/accounts/ana-plan.json', { runner: 'claude', kind: 'plan', dailyTokens: 1000, share: 0 })
  assert.doesNotMatch(run(['runs', root]).stdout + start(root).stderr, /ningún día/)
})

test('finish con --undelivered cierra la corrida como interrupted, con sus tokens reales', () => {
  const root = instance('cauce-runs-undelivered-')
  const id = start(root).stdout.trim()
  assert.equal(run(['runs', 'finish', root, id, '--exit', '0', '--undelivered', '--usage', usage(root, 200)]).status, 0)
  const closed = log(root).at(-1)
  assert.deepEqual([closed.event, closed.exit, closed.tokens, closed.estimated], ['interrupted', 0, 200, undefined])
})

// Una cuenta sin `dailyTokens` ni `share` (caso 778), y una función con el límite que se le pase.
function uncapped(name, limit) {
  const root = instance(name)
  write(root, 'organization/accounts/ana-plan.json', { runner: 'claude', kind: 'plan', owner: 'ana' })
  write(root, 'organization/functions/revisor.json', { role: 'software-architect', level: 2, takes: 'Review',
    leaves: ['QA'], machine: MACHINE, limit })
  return root
}
const finish = (root, id, ...extra) => run(['runs', 'finish', root, id, ...extra])

test('una cuenta sin tope lanza sin reserva, anota lo gastado y lo dice', () => {
  const root = uncapped('cauce-runs-uncapped-', undefined)
  const first = start(root, '--json')
  assert.equal(first.status, 0, first.stderr)
  const { run: id, ...rest } = JSON.parse(first.stdout)
  assert.deepEqual(rest, { reserve: null, used: 0, budget: null })
  assert.equal(finish(root, id, '--exit', '0', '--usage', usage(root, 9000)).status, 0)
  assert.equal(start(root).status, 0, 'lo gastado no frena la siguiente')
  const listed = run(['runs', root]).stdout
  assert.match(listed, /ana-plan {2}18000 tokens, sin tope\n/, 'lo gastado y la reserva de la que sigue abierta')
  assert.doesNotMatch(listed, /null|NaN|no cabe/)
  assert.equal(JSON.parse(run(['runs', root, '--json']).stdout).accounts['ana-plan'].budget, null)
})

test('sin tope, runsPerDay sigue frenando', () => {
  const root = uncapped('cauce-runs-uncapped-perday-', { runsPerDay: 1 })
  assert.equal(start(root).status, 0)
  const second = start(root)
  assert.equal(second.status, 1)
  assert.match(second.stderr, /limit-reached: revisor ya corrió 1 de 1 veces hoy/)
})

test('una corrida que muere sin reserva no baja la mediana: al poner un tope, la función sigue reservando', () => {
  const root = uncapped('cauce-runs-uncapped-dead-', undefined)
  assert.equal(finish(root, start(root).stdout.trim(), '--exit', '0', '--usage', usage(root, 400)).status, 0)
  // Sin reserva, como la primera de una función: se quita la que ya dio la mediana.
  const dead = log(root).filter((one) => one.event === 'finished')[0]
  for (const id of ['a', 'b', 'c']) {
    fs.appendFileSync(path.join(root, 'planning', '.run-log'), `${JSON.stringify({ ...dead, event: 'started', run: id,
      reserve: null, tokens: undefined })}\n`)
    assert.equal(finish(root, id, '--exit', '137').status, 0)
  }
  const last = log(root).at(-1)
  assert.deepEqual([last.event, last.tokens, last.estimated], ['interrupted', null, true])
  write(root, 'organization/accounts/ana-plan.json', { runner: 'claude', dailyTokens: 1000, share: 0.5 })
  const capped = start(root)
  assert.equal(capped.status, 1)
  assert.match(capped.stderr, /gastó 400 de 500 tokens hoy, y revisor reserva 400/)
})
