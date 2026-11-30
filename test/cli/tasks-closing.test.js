'use strict'

// Caso 610: `ops tasks sync` sin `--now` publica el cierre del día. Pasada la hora de cierre, el primer sync que tiene
// algo propio pendiente lo publica con `(day close)`, y lo de un día anterior sale en el primer sync siguiente. La
// espera al azar es sólo del sync despegado (`--background`) y va antes del candado. Las horas del banco son `00:00`
// (siempre pasada) y `23:59` (siempre futura); dentro del minuto de medianoche esas pruebas se saltean.

const { run } = require('../support/environment')
const { WHO, git, ok, rev, write, machines } = require('../support/tasks-bench')
const { fakeSecrets } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const line = ([slug, dep]) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ `
  + `${dep ? `(depende: ${dep}) ` : ''}(service: api)\n`
const milestone = (id, tasks, owner = '') => `---\norder: 1\n${owner ? `owner: ${owner}\n` : ''}---\n\n`
  + `## Hito ${id} — ${id}\n\n${tasks.map(line).join('')}`
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'

// El banco de dos máquinas con los hitos publicados y la hora de cierre commiteada en la máquina de ana: sync la lee
// de `HEAD` (caso 586).
function bench(label, hour, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'people/ana/backlog/propio.md', milestone('propio', [['sumar'], ['restar']]))
  write(at.a, 'people/beto/backlog/suyo.md', milestone('suyo', [['facturar', 'sumar']]))
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', milestone('ana.cobros', [['cobrar']], 'ana'))
  ok(at.a, 'add', '-A')
  ok(at.a, 'commit', '-q', '-m', 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: hour } }, null, 2))
  ok(at.one, 'commit', '-q', '--allow-empty', '-am', 'hora de cierre')
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, fields, p1: path.join(at.one, 'planning') }
}
const as = (who, ops, args, extra = {}) => run(args, ops, { ...WHO, ...who, ...extra })
const sync = (at, extra = {}) => as(ANA, at.one, ['tasks', 'sync', at.one], extra)
const said = (result) => `${result.stdout}\n${result.stderr}`
const subjects = (at) => git(at.remote, 'log', '--format=%s', 'tasks').stdout.trim().split('\n')
const stateFile = (at) => git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.pending')
  .stdout.trim()
const state = (at) => JSON.parse(fs.readFileSync(stateFile(at), 'utf8'))
const dayOf = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part) => String(part).padStart(2, '0')).join('-')
const daysAgo = (n) => { const date = new Date(); date.setDate(date.getDate() - n); return date }
// Dentro del minuto de medianoche `00:00` y `23:59` dejan de ser «siempre pasada» y «siempre futura».
const midnight = () => { const now = new Date(); return now.getHours() * 60 + now.getMinutes() === 0
  || now.getHours() * 60 + now.getMinutes() === 23 * 60 + 59 }

// `closing` corre en este proceso, con la identidad del entorno, como el CLI.
function inProcess(who, fn) {
  const names = Object.keys({ ...WHO, ...who })
  Object.assign(process.env, WHO, who)
  try { return fn() } finally { for (const name of names) delete process.env[name] }
}

test('due: decide con la hora de cierre, lo de un día anterior y si esta máquina ya cerró hoy', () => {
  const ST = require('../../engine/cli/tasks-state')
  const at = (hours, minutes) => new Date(2026, 10, 29, hours, minutes)
  const base = { closing: '17:00', closedOn: '', pendingSince: '2026-11-29' }
  assert.equal(ST.due({ ...base, now: at(16, 59) }), '', 'antes del cierre y sin nada de ayer')
  assert.equal(ST.due({ ...base, now: at(17, 0) }), 'hour', 'a la hora de cierre')
  assert.equal(ST.due({ ...base, now: at(18, 0), closedOn: '2026-11-29' }), '', 'ya cerró hoy')
  assert.equal(ST.due({ ...base, now: at(18, 0), closedOn: '2026-11-28' }), 'hour', 'cerró ayer, no hoy')
  assert.equal(ST.due({ ...base, now: at(9, 0), pendingSince: '2026-11-28' }), 'earlier', 'algo de ayer')
  assert.equal(ST.due({ ...base, now: at(18, 0), closedOn: '2026-11-29', pendingSince: '2026-11-27' }), 'earlier',
    'lo de un día anterior sale aunque hoy ya se haya cerrado')
  assert.equal(ST.due({ ...base, now: at(18, 0), pendingSince: '' }), '', 'sin nada propio pendiente, nada')
  assert.equal(ST.closingOf({ repo: 'x', branch: 'tasks' }), '17:00', 'sin la clave closing, 17:00')
})

test('la espera al azar: uniforme hasta 5 s por persona, con tope de 600 s', () => {
  const ST = require('../../engine/cli/tasks-state')
  assert.equal(ST.jitter({ people: 200, random: () => 0.999999 }) <= 600000, true)
  assert.equal(ST.jitter({ people: 200, random: () => 0.999999 }) > 599000, true, 'llega cerca del tope')
  assert.equal(ST.jitter({ people: 3, random: () => 0.999999 }) <= 15000, true)
  assert.equal(ST.jitter({ people: 3, random: () => 0.5 }), 7500)
  assert.equal(ST.jitter({ people: 3, random: () => 0 }), 0)
  assert.equal(ST.jitter({ people: 0, random: () => 0.5 }), 2500, 'sin registro cuenta una persona')
})

test('antes del cierre y sin nada de un día anterior, sync no publica, y anota desde cuándo está pendiente', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-before', '23:59')
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  const before = rev(at.remote, 'tasks')
  const synced = sync(at)
  assert.equal(synced.status, 0, said(synced))
  assert.equal(rev(at.remote, 'tasks'), before, 'el bare no se movió')
  assert.deepEqual(state(at).pending, { 'people/ana/notes/m1.md': dayOf(new Date()) })
  return undefined
})

test('pasado el cierre, el primer sync publica lo pendiente con (day close) y el segundo del mismo día no', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`closing-after-${mode}`, '00:00', mode)
    write(at.a, 'people/ana/notes/m1.md', 'nota\n')
    write(at.a, 'people/ana/inbox/ideas/una.md', '- **una** — idea\n')
    const first = sync(at)
    assert.equal(first.status, 0, `${mode}: ${said(first)}`)
    assert.match(first.stdout, /^✓ publicado en el árbol de tareas: [0-9a-f]{8}, 2 ruta\(s\)$/m, mode)
    assert.equal(subjects(at)[0], 'publish ana: 1 inbox entry, 1 note (day close)', mode)
    assert.equal(state(at).closedOn, dayOf(new Date()), mode)
    assert.deepEqual(state(at).pending, {}, `${mode}: lo publicado deja de estar pendiente`)
    write(at.a, 'people/ana/notes/m2.md', 'otra\n')
    const after = rev(at.remote, 'tasks')
    const second = sync(at)
    assert.equal(second.status, 0, `${mode}: ${said(second)}`)
    assert.equal(rev(at.remote, 'tasks'), after, `${mode}: el segundo sync del día no publica`)
  }
  return undefined
})

test('pasado el cierre y sin nada, el bare no se mueve, y lo que se escribe después sale en el sync siguiente', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-empty', '00:00')
  const before = rev(at.remote, 'tasks')
  const empty = sync(at)
  assert.equal(empty.status, 0, said(empty))
  assert.equal(rev(at.remote, 'tasks'), before, 'sin nada propio no hay commit')
  assert.notEqual(fs.existsSync(stateFile(at)) && state(at).closedOn, dayOf(new Date()), 'no se marcó el cierre')
  write(at.a, 'people/ana/notes/tarde.md', 'escrita después\n')
  const later = sync(at)
  assert.equal(later.status, 0, said(later))
  assert.equal(subjects(at)[0], 'publish ana: 1 note (day close)')
  return undefined
})

test('publishOwn con closing y nada propio no commitea', () => {
  const { publishOwn } = require('../../engine/cli/tasks-publish')
  const at = bench('closing-nothing', '00:00')
  const before = rev(at.remote, 'tasks')
  const head = rev(at.a, 'tasks')
  const result = inProcess(ANA, () => publishOwn(at.one, { reason: 'closing' }))
  assert.equal(result.outcome, 'published', JSON.stringify(result))
  assert.equal(result.commit, null)
  assert.equal(rev(at.a, 'tasks'), head, 'la rama local no se movió')
  assert.equal(rev(at.remote, 'tasks'), before)
})

test('con algo de ayer en el registro, el sync de la mañana publica', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-yesterday', '23:59')
  write(at.a, 'people/ana/notes/ayer.md', 'de ayer\n')
  fs.writeFileSync(stateFile(at), JSON.stringify({ pending: { 'people/ana/notes/ayer.md': dayOf(daysAgo(1)) },
    closedOn: '', waiting: '' }))
  const synced = sync(at)
  assert.equal(synced.status, 0, said(synced))
  assert.equal(subjects(at)[0], 'publish ana: 1 note (day close)')
  return undefined
})

test('lo escrito ayer sin ningún sync que lo viera sale a la mañana', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-mtime', '23:59')
  write(at.a, 'people/ana/notes/ayer.md', 'de ayer\n')
  fs.utimesSync(path.join(at.a, 'people/ana/notes/ayer.md'), daysAgo(1), daysAgo(1))
  assert.equal(fs.existsSync(stateFile(at)), false, 'ningún sync lo vio')
  const synced = sync(at)
  assert.equal(synced.status, 0, said(synced))
  assert.equal(subjects(at)[0], 'publish ana: 1 note (day close)')
  return undefined
})

test('un commit local sin empujar cuenta con su fecha', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-commit', '23:59')
  write(at.a, 'people/ana/notes/c.md', 'commiteada ayer\n')
  ok(at.a, 'add', 'people/ana/notes/c.md')
  const date = daysAgo(1).toISOString()
  const made = require('node:child_process').spawnSync('git', ['-C', at.a, 'commit', '-q', '-m', 'nota local'],
    { encoding: 'utf8', env: { ...process.env, ...WHO, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } })
  assert.equal(made.status, 0, made.stderr)
  const synced = sync(at)
  assert.equal(synced.status, 0, said(synced))
  assert.equal(git(at.remote, 'show', 'tasks:people/ana/notes/c.md').status, 0, 'el commit local salió')
  return undefined
})

test('lo que un secreto deja afuera no dispara el cierre (decisión 4)', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-secret', '23:59')
  const [token] = fakeSecrets().github
  write(at.a, 'people/ana/notes/s.md', `con ${token}\n`)
  fs.utimesSync(path.join(at.a, 'people/ana/notes/s.md'), daysAgo(3), daysAgo(3))
  const before = rev(at.remote, 'tasks')
  const synced = sync(at)
  assert.equal(synced.status, 0, said(synced))
  assert.equal(rev(at.remote, 'tasks'), before)
  assert.doesNotMatch(said(synced), /cierre del día/, 'no hubo intento que fallara')
  return undefined
})

test('un ops tasks sync a mano pasado el cierre publica sin esperar', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-manual', '00:00')
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  const synced = sync(at)
  assert.equal(synced.status, 0, said(synced))
  assert.equal(subjects(at)[0], 'publish ana: 1 note (day close)')
  assert.equal(state(at).waiting || '', '', 'no esperó: no quedó ninguna espera escrita')
  return undefined
})

test('un reclamo y un cierre que otro espera no esperan aunque sea pasado el cierre', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-immediate', '00:00')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'sumar']).status, 0)
  const closed = as(ANA, at.one, ['done', at.p1, 'sumar', '--fields', at.fields])
  assert.equal(closed.status, 0, said(closed))
  assert.match(subjects(at)[0], /^publish ana: .*\(someone waits\)$/)
  const claimed = as(ANA, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(claimed.status, 0, said(claimed))
  assert.equal(subjects(at)[0], 'claim ana.cobros (ana)')
  assert.equal(fs.existsSync(stateFile(at)) ? state(at).waiting || '' : '', '', 'ninguno escribió una espera')
  return undefined
})

test('con --background el cierre espera fuera del candado, lo dice en context, y otro sync integra mientras', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const C = require('../../engine/cli/tasks-closing')
  const at = bench('closing-background', '00:00')
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  const seen = {}
  const closed = inProcess(ANA, () => C.closing(at.one, { background: true, random: () => 0.5, sleep: (ms) => {
    seen.ms = ms
    seen.context = as(ANA, at.one, ['context', at.p1])
    seen.sync = sync(at, { CAUCE_SYNC_WAIT_MS: '500' })
  } }))
  assert.equal(seen.ms, 5000, 'la mitad del tope de dos personas')
  assert.match(seen.context.stdout, /^LOCAL {2}el cierre del día sale a las \d{2}:\d{2}:\d{2}$/m, said(seen.context))
  assert.equal(seen.sync.status, 0, `el otro sync no quedó en busy: ${said(seen.sync)}`)
  assert.equal(closed.integrated.outcome === 'current' || closed.integrated.outcome === 'integrated', true)
  assert.equal(subjects(at).filter((one) => one.endsWith('(day close)')).length, 1, 'un solo cierre del día')
  return undefined
})

test('--background no se combina con --now ni con --resolve', () => {
  const at = bench('closing-flags', '23:59')
  for (const extra of [['--now'], ['--resolve', 'x']]) {
    const refused = as(ANA, at.one, ['tasks', 'sync', at.one, '--background', ...extra])
    assert.equal(refused.status, 2, said(refused))
    assert.match(refused.stderr, /--background/)
  }
})

test('con algo de hace dos días, context dice LOCAL con la fecha y los días', () => {
  const at = bench('closing-local', '23:59')
  write(at.a, 'people/ana/notes/vieja.md', 'vieja\n')
  write(at.a, 'people/ana/notes/otra.md', 'otra\n')
  const since = dayOf(daysAgo(2))
  fs.writeFileSync(stateFile(at), JSON.stringify({ pending: { 'people/ana/notes/vieja.md': since,
    'people/ana/notes/otra.md': dayOf(new Date()) }, closedOn: '', waiting: '' }))
  const seen = as(ANA, at.one, ['context', at.p1])
  assert.equal(seen.status, 0, said(seen))
  assert.match(seen.stdout, new RegExp(`^LOCAL {2}2 ruta\\(s\\) sin publicar desde ${since} \\(2 días\\)$`, 'm'))
  const json = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
  assert.deepEqual(json.local, { paths: 2, since, days: 2, waiting: '' })
  fs.writeFileSync(stateFile(at), JSON.stringify({ pending: { 'people/ana/notes/vieja.md': dayOf(daysAgo(1)) },
    closedOn: '', waiting: '' }))
  assert.doesNotMatch(as(ANA, at.one, ['context', at.p1]).stdout, /^LOCAL/m, 'un día no avisa')
})

test('el aviso de más de 3 commits manda lo que nadie espera al cierre del día', () => {
  const PACE = require('../../engine/cli/tasks-pace')
  const said = PACE.warning({ count: 4, kinds: { now: 4 } })
  assert.match(said, /el primer ops tasks sync desde la hora de cierre, que lanzan el fin de sesión y el de turno— o /)
  assert.match(said, /sync --now$/)
  assert.doesNotMatch(said, /con lo próximo que se publique/)
  assert.match(PACE.warning({ count: 4, kinds: { closing: 4 }, closedToday: true }),
    /cierre del día —el primer ops tasks sync desde mañana a la hora de cierre, que lanzan el fin de sesión /)
})

test('si hoy ya salió el cierre, done y claim dicen que lo que queda sale mañana', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-tomorrow', '00:00')
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  assert.equal(sync(at).status, 0)
  assert.equal(state(at).closedOn, dayOf(new Date()), 'hoy ya cerró')
  const claimed = as(ANA, at.one, ['claim', at.p1, 'restar'])
  assert.match(claimed.stdout, /sale con tu cierre del día —el primer ops tasks sync desde mañana a las 00:00, que /)
  const closed = as(ANA, at.one, ['done', at.p1, 'restar', '--fields', at.fields])
  assert.equal(closed.status, 0, said(closed))
  assert.match(closed.stdout, /nadie la espera, y sale con tu cierre del día —el primer ops tasks sync desde mañana a /)
  return undefined
})

test('si el cierre tocaba y no salió, sync lo dice por stderr con el commit que queda local', () => {
  const C = require('../../engine/cli/tasks-closing')
  const said = { log: [], warn: [] }
  const { log, warn } = console
  Object.assign(console, { log: (text) => said.log.push(text), warn: (text) => said.warn.push(text) })
  try {
    const offline = { outcome: 'offline', reason: 'no se pudo empujar: x', commit: 'a'.repeat(40) }
    C.print({ cause: 'hour', published: offline }, '✓ el árbol de tareas ya estaba al día')
    C.print({ cause: 'earlier', published: { outcome: 'refused', reason: 'origin rechazó el push' } }, 'integrado')
  } finally { Object.assign(console, { log, warn }) }
  assert.deepEqual(said.log, ['✓ el árbol de tareas ya estaba al día', 'integrado'])
  assert.deepEqual(said.warn, ['⚠ el cierre del día no salió: sin red: no se pudo empujar: x; el commit aaaaaaaa queda '
    + 'local y lo lleva el sync siguiente', '⚠ el cierre del día no salió: origin rechazó el push'])
})

test('un cierre earlier de la mañana no impide el de la tarde', () => {
  const C = require('../../engine/cli/tasks-closing')
  const at = bench('closing-morning', '17:00')
  const today = (hours) => { const date = new Date(); date.setHours(hours, 0, 0, 0); return date }
  write(at.a, 'people/ana/notes/ayer.md', 'de ayer\n')
  fs.utimesSync(path.join(at.a, 'people/ana/notes/ayer.md'), daysAgo(1), daysAgo(1))
  const first = inProcess(ANA, () => C.closing(at.one, { now: today(9) }))
  assert.equal(first.cause, 'earlier')
  assert.equal(first.published.outcome, 'published')
  assert.notEqual(state(at).closedOn, dayOf(new Date()), 'lo de ayer no es el cierre de hoy')
  write(at.a, 'people/ana/notes/hoy.md', 'de hoy\n')
  const second = inProcess(ANA, () => C.closing(at.one, { now: today(18) }))
  assert.equal(second.cause, 'hour')
  assert.equal(git(at.remote, 'show', 'tasks:people/ana/notes/hoy.md').status, 0, 'lo de hoy salió a la tarde')
  assert.equal(state(at).closedOn, dayOf(new Date()))
  assert.equal(subjects(at).filter((one) => one.endsWith('(day close)')).length, 2)
})

test('con un commit local que no puede salir, el cierre no se intenta y context igual dice LOCAL', (t) => {
  if (midnight()) return t.skip('minuto de medianoche')
  const at = bench('closing-blocked', '00:00')
  write(at.a, 'people/beto/backlog/suyo.md', milestone('suyo', [['facturar', 'sumar'], ['ajena']]))
  ok(at.a, 'add', 'people/beto/backlog/suyo.md')
  ok(at.a, 'commit', '-q', '-m', 'ajeno local')
  write(at.a, 'people/ana/notes/vieja.md', 'vieja\n')
  fs.utimesSync(path.join(at.a, 'people/ana/notes/vieja.md'), daysAgo(3), daysAgo(3))
  const before = rev(at.remote, 'tasks')
  const synced = sync(at)
  assert.equal(synced.status, 0, said(synced))
  assert.equal(rev(at.remote, 'tasks'), before)
  assert.doesNotMatch(synced.stderr, /cierre del día/, 'no hubo intento que fallara')
  assert.deepEqual(state(at).pending, { 'people/ana/notes/vieja.md': dayOf(daysAgo(3)) }, 'lo ajeno no cuenta')
  assert.match(as(ANA, at.one, ['context', at.p1]).stdout,
    new RegExp(`^LOCAL {2}1 ruta\\(s\\) sin publicar desde ${dayOf(daysAgo(3))} \\(3 días\\)$`, 'm'))
  return undefined
})

test('si no se puede ver qué publicaría el cierre, sync lo dice sin traza y sale con 0', () => {
  const C = require('../../engine/cli/tasks-closing')
  const TP = require('../../engine/cli/tasks-publish')
  const at = bench('closing-throws', '00:00')
  // Un `outgoing` que revienta, como lo haría un catálogo ilegible: es la falla que `closing` tiene que contener.
  const real = TP.outgoing
  TP.outgoing = () => { throw new Error('catálogo ilegible') }
  const said = { log: [], warn: [] }
  const { log, warn } = console
  let closed
  try {
    closed = inProcess(ANA, () => C.closing(at.one, {}))
    Object.assign(console, { log: (text) => said.log.push(text), warn: (text) => said.warn.push(text) })
    C.print(closed, 'integrado')
  } finally {
    TP.outgoing = real
    Object.assign(console, { log, warn })
  }
  assert.equal(closed.integrated.outcome === 'current' || closed.integrated.outcome === 'integrated', true)
  assert.deepEqual(said.log, ['integrado'])
  assert.deepEqual(said.warn, ['⚠ no se pudo ver qué publicaría el cierre del día (catálogo ilegible); lo propio '
    + 'queda en esta máquina'])
})
