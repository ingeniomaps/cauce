'use strict'

// Caso 682: `ops metrics` lee la hora que `claim`, `review` y `done` escribieron en el árbol. Ana construye en m1 y
// beto revisa en m2, sobre el mismo bare. La hora de cada paso es la del reloj de quien lo da, fijada con un reloj
// quieto; la del commit que lo publica se fija aparte, para ver que no la toma.

const { run, tempRoot } = require('../support/environment')
const { WHO, ok, write, sync, commitAll, machines } = require('../support/tasks-bench')
const { fakeClock } = require('../support/fakes')
const { people } = require('../../engine/cli/metrics')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const REVIEWER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const PR = 'https://forge.example.com/acme/api/pull/7'
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'
// El reloj y el commit se fijan a la misma hora, salvo que `published` diga otra.
const CLOCK = `${process.env.NODE_OPTIONS || ''} ${fakeClock(tempRoot('cauce-metrics-reloj-'))}`
const said = (result) => `${result.stdout}\n${result.stderr}`
const step = (who, at, published = at) => ({ ...WHO, ...who, NODE_OPTIONS: CLOCK, FAKE_NOW: at,
  GIT_COMMITTER_DATE: published })
const as = (who, at, ops, args, published) => {
  const result = run(args, ops, step(who, at, published))
  assert.equal(result.status, 0, said(result))
  return result
}
const read = (at, planning, who) => JSON.parse(run(['metrics', planning, 'ana.cobros', '--json'], at,
  { ...WHO, ...who }).stdout).tasks

// El hito de ana con tres tareas: `cobrar` se construye, pasa a Review y la cierra beto; `pagar` queda en
// construcción; `anular` nadie la toma.
function bench(label) {
  const at = machines(label, 'sidecar', { people: TEAM })
  const line = (slug) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ (service: api)\n`
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', '---\norder: 1\nowner: ana\n---\n\n## Hito ana.cobros — cobros\n\n'
    + ['cobrar', 'pagar', 'anular'].map(line).join(''))
  commitAll(at.a, 'hito')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const p1 = path.join(at.one, 'planning')
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, p1, p2: path.join(at.two, 'planning'), fields }
}

function reviewed(at) {
  as(ANA, '2026-12-01T09:00:00Z', at.one, ['claim', at.p1, 'cobrar'])
  as(ANA, '2026-12-01T13:30:00Z', at.one, ['review', at.p1, 'cobrar', '--pr', PR])
  as({ ...ANA, CAUCE_RUNNER: 'r2' }, '2026-12-01T14:00:00Z', at.one, ['claim', at.p1, 'pagar'])
  // La segunda reserva de un hito propio no sale sola: sale con el sync de las 18:00, y su hora sigue siendo las 14:00.
  as(ANA, '2026-12-01T18:00:00Z', at.one, ['tasks', 'sync', at.one, '--now'])
  assert.equal(sync(at.two, REVIEWER).status, 0)
  as(REVIEWER, '2026-12-02T10:00:00Z', at.two, ['done', at.p2, 'cobrar', '--fields', at.fields, '--reviewer'])
}

test('ops metrics da por tarea y por persona las horas de construcción, de espera de revisión y punta a punta', () => {
  const at = bench('682-metrics')
  reviewed(at)
  // Lo que ana todavía no trajo con un sync no está en su copia: lee lo publicado hasta ahí.
  const mine = run(['metrics', at.p1, 'ana.cobros'], at.one, { ...WHO, ...ANA })
  assert.match(mine.stdout, /^ {2}cobrar {2}ana: en Review hace \d+\.\d h$/m)
  // La dueña suelta la reserva después del cierre, como dice el molde: la tarea sigue cerrada, con sus horas.
  assert.equal(sync(at.one, ANA).status, 0)
  as(ANA, '2026-12-02T11:00:00Z', at.one, ['release', at.p1, 'cobrar'])
  as(ANA, '2026-12-02T11:00:00Z', at.one, ['tasks', 'sync', at.one, '--now'])
  assert.equal(sync(at.two, REVIEWER).status, 0)
  const shown = run(['metrics', at.p2, 'ana.cobros'], at.two, { ...WHO, ...REVIEWER, NODE_OPTIONS: CLOCK,
    FAKE_NOW: '2026-12-02T16:00:00Z' })
  assert.equal(shown.status, 0, said(shown))
  const lines = shown.stdout.split('\n')
  assert.match(lines[0], /^Hito ana\.cobros: 3 tarea\(s\), 1 cerrada\(s\)\./)
  assert.ok(lines.includes('  cobrar  ana → beto: construcción 4.5 h · espera de revisión 20.5 h · punta a punta '
    + '25.0 h'), shown.stdout)
  assert.ok(lines.includes('  pagar  ana: en construcción hace 26.0 h'), shown.stdout)
  assert.ok(lines.includes('  anular  sin reservar'))
  assert.ok(lines.includes('Por persona'))
  assert.ok(lines.includes('  ana: 1 cerrada(s), mediana de punta a punta 25.0 h'))
  assert.ok(lines.includes('  beto: 1 revisada(s), mediana de espera 20.5 h'))
  assert.match(shown.stdout, /^Vueltas de Review: el árbol no las registra/m)
  assert.doesNotMatch(shown.stdout, /sin hora/i)

  const tasks = read(at.two, at.p2, REVIEWER)
  assert.deepEqual(tasks.find((task) => task.slug === 'cobrar'), { slug: 'cobrar', owner: 'ana', reviewer: 'beto',
    reserved: '2026-12-01T09:00:00.000Z', review: '2026-12-01T13:30:00.000Z', closed: '2026-12-02T10:00:00.000Z',
    open: false, untimed: false, reviewUntimed: false, closeUntimed: false, build: 4.5, wait: 20.5, total: 25 })
  const json = JSON.parse(run(['metrics', at.p2, 'ana.cobros', '--json'], at.two, { ...WHO, ...REVIEWER }).stdout)
  assert.equal(json.rounds, null)
})

test('soltada queda sin reservar; la nueva reserva cuenta desde cero; y el primer paso a Review no se mueve', () => {
  const at = bench('682-again')
  as(ANA, '2026-12-01T08:00:00Z', at.one, ['claim', at.p1, 'cobrar'])
  const held = run(['metrics', at.p1, 'ana.cobros'], at.one, { ...WHO, ...ANA })
  assert.match(held.stdout, /^ {2}cobrar {2}ana: en construcción hace \d+\.\d h$/m)
  as(ANA, '2026-12-01T08:30:00Z', at.one, ['release', at.p1, 'cobrar'])
  as(ANA, '2026-12-01T08:30:00Z', at.one, ['tasks', 'sync', at.one, '--now'])
  const released = run(['metrics', at.p1, 'ana.cobros'], at.one, { ...WHO, ...ANA })
  assert.ok(released.stdout.split('\n').includes('  cobrar  sin reservar'), released.stdout)
  as(ANA, '2026-12-01T09:00:00Z', at.one, ['claim', at.p1, 'cobrar'])
  as(ANA, '2026-12-01T13:30:00Z', at.one, ['review', at.p1, 'cobrar', '--pr', PR])
  // Otra vuelta con otro PR, después de que pidieron cambios: Review empezó la primera vez.
  as(ANA, '2026-12-01T15:00:00Z', at.one, ['review', at.p1, 'cobrar', '--pr', `${PR}0`])
  assert.equal(sync(at.two, REVIEWER).status, 0)
  as(REVIEWER, '2026-12-02T10:00:00Z', at.two, ['done', at.p2, 'cobrar', '--fields', at.fields, '--reviewer'])
  const task = read(at.two, at.p2, REVIEWER).find((one) => one.slug === 'cobrar')
  assert.deepEqual([task.reserved, task.review, task.closed, task.build, task.wait, task.total],
    ['2026-12-01T09:00:00.000Z', '2026-12-01T13:30:00.000Z', '2026-12-02T10:00:00.000Z', 4.5, 20.5, 25])
})

test('sin el modo de tareas, sin el árbol, sin nada publicado o con un hito que no está, no hay qué contestar', () => {
  const plain = tempRoot('cauce-metrics-sin-arbol-')
  assert.equal(run(['init', plain, '--no-install', '--force']).status, 0)
  const without = run(['metrics', path.join(plain, 'planning'), 'algo'], plain)
  assert.equal(without.status, 2)
  assert.match(said(without), /es del modo de tareas/)
  const at = bench('682-missing')
  const missing = run(['metrics', at.p1, 'otro'], at.one, { ...WHO, ...ANA })
  assert.equal(missing.status, 2)
  assert.match(said(missing), /el hito otro no está en la cola/)
  ok(at.a, 'update-ref', '-d', 'refs/remotes/origin/tasks')
  const unpublished = run(['metrics', at.p1, 'ana.cobros'], at.one, { ...WHO, ...ANA })
  assert.equal(unpublished.status, 2)
  assert.match(said(unpublished), /todavía no tiene nada publicado en origin\/tasks/)
  fs.renameSync(at.b, `${at.b}-fuera`)
  const unmounted = run(['metrics', at.p2, 'ana.cobros'], at.two, { ...WHO, ...REVIEWER })
  assert.equal(unmounted.status, 2)
  assert.match(said(unmounted), /el árbol no está en /)
})

test('el cierre de la dueña que viaja con lo que publica otro paso conserva su hora', () => {
  const at = bench('682-own')
  as(ANA, '2026-12-01T09:00:00Z', at.one, ['claim', at.p1, 'cobrar'])
  as({ ...ANA, CAUCE_RUNNER: 'r2' }, '2026-12-01T10:00:00Z', at.one, ['claim', at.p1, 'anular'])
  // Las horas las escribe el motor: traídas en `--fields`, la entrada no se escribe.
  const forged = path.join(at.root, 'forjado.txt')
  fs.writeFileSync(forged, `${FIELDS}taken: 2026-12-01T09:55:00Z\nsubmitted: 2026-12-01T10:00:00Z\n`
    + 'closed: 2026-12-01T10:05:00Z\n')
  const refused = run(['done', at.p1, 'anular', '--fields', forged], at.one, step({ ...ANA, CAUCE_RUNNER: 'r2' },
    '2026-12-01T10:30:00Z'))
  assert.equal(refused.status, 1, said(refused))
  assert.match(said(refused), /campos que no se pasan: taken, submitted, closed\./)
  as({ ...ANA, CAUCE_RUNNER: 'r2' }, '2026-12-01T11:00:00Z', at.one, ['done', at.p1, 'anular', '--fields', at.fields])
  // Nadie esperaba `anular`: su cierre viaja con el paso a Review de `cobrar` a las 15:00, que sí sale en el momento.
  as(ANA, '2026-12-01T15:00:00Z', at.one, ['review', at.p1, 'cobrar', '--pr', PR])
  const shown = run(['metrics', at.p1, 'ana.cobros'], at.one, { ...WHO, ...ANA })
  assert.ok(shown.stdout.split('\n').includes('  anular  ana sin revisor: construcción — · espera de revisión — · '
    + 'punta a punta 1.0 h'), shown.stdout)
  // Sin revisor no hubo Review que medir: nada queda «sin hora».
  assert.doesNotMatch(shown.stdout, /sin hora/i)
  const task = read(at.one, at.p1, ANA).find((one) => one.slug === 'anular')
  assert.deepEqual([task.owner, task.reviewer, task.reserved, task.closed, task.total],
    ['ana', '', '2026-12-01T10:00:00.000Z', '2026-12-01T11:00:00.000Z', 1])
})

test('la reserva que viaja en el reclamo de otro hito o con --here conserva su hora', () => {
  const at = bench('682-ride')
  write(at.a, 'teams/pagos/backlog/ana.otro.md', '---\norder: 2\nowner: ana\n---\n\n## Hito ana.otro — otro\n\n'
    + '- [ ] **otra** [lite] — Hace otra. _Aceptación: anda._ (service: api)\n')
  commitAll(at.a, 'otro hito')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const away = { ...ANA, CAUCE_RUNNER: 'r9' }
  as(ANA, '2026-12-01T09:00:00Z', at.one, ['claim', at.p1, 'cobrar'])
  as({ ...ANA, CAUCE_RUNNER: 'r2' }, '2026-12-01T10:00:00Z', at.one, ['claim', at.p1, 'pagar'])
  as({ ...ANA, CAUCE_RUNNER: 'r3' }, '2026-12-01T14:00:00Z', at.one, ['claim', at.p1, 'otra'])
  assert.equal(sync(at.two, away).status, 0)
  as(away, '2026-12-01T16:00:00Z', at.two, ['claim', at.p2, 'ana.cobros', '--here'])
  as(ANA, '2026-12-01T17:00:00Z', at.one, ['claim', at.p1, 'ana.cobros', '--here'])
  const task = read(at.one, at.p1, ANA).find((one) => one.slug === 'pagar')
  assert.deepEqual([task.reserved, task.untimed], ['2026-12-01T10:00:00.000Z', false])
})

// Sin el bare, lo que se publica en el momento no sale y queda para el próximo sync, como sin red.
function offline(at, step) {
  fs.renameSync(at.remote, `${at.remote}-fuera`)
  try { return step() } finally { fs.renameSync(`${at.remote}-fuera`, at.remote) }
}

test('el paso a Review o el cierre que no pudo publicarse en el momento conserva su hora', () => {
  const at = bench('682-offline')
  as(ANA, '2026-12-01T09:00:00Z', at.one, ['claim', at.p1, 'cobrar'])
  // El review falla sin red a las 10:00, y ana lo reintenta a las 15:00 como pide el aviso.
  const failed = offline(at, () => run(['review', at.p1, 'cobrar', '--pr', PR], at.one,
    step(ANA, '2026-12-01T10:00:00Z')))
  assert.notEqual(failed.status, 0, said(failed))
  as(ANA, '2026-12-01T15:00:00Z', at.one, ['review', at.p1, 'cobrar', '--pr', PR])
  assert.equal(sync(at.two, REVIEWER).status, 0)
  offline(at, () => run(['done', at.p2, 'cobrar', '--fields', at.fields, '--reviewer'], at.two,
    step(REVIEWER, '2026-12-01T16:00:00Z')))
  as(REVIEWER, '2026-12-02T09:00:00Z', at.two, ['tasks', 'sync', at.two, '--now'])
  const task = read(at.two, at.p2, REVIEWER).find((one) => one.slug === 'cobrar')
  assert.deepEqual([task.reviewer, task.review, task.closed, task.wait, task.total],
    ['beto', '2026-12-01T10:00:00.000Z', '2026-12-01T16:00:00.000Z', 6, 7])
})

test('la reserva y la entrada de antes de las horas dicen sin hora', () => {
  const at = bench('682-old')
  reviewed(at)
  // Lo que escribió un motor anterior no trae `taken`, `submitted` ni `closed`.
  ok(at.a, 'pull', '-q', 'origin', 'tasks')
  for (const rel of ['done/cobrar.md', 'people/ana/claims/pagar.md']) {
    const file = path.join(at.a, rel)
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^\s*(taken|submitted|closed):.*\n/gm, ''))
  }
  commitAll(at.a, 'motor anterior')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, REVIEWER).status, 0)
  const shown = run(['metrics', at.p2, 'ana.cobros'], at.two, { ...WHO, ...REVIEWER })
  const lines = shown.stdout.split('\n')
  assert.ok(lines.includes('  cobrar  ana → beto: construcción — · sin hora de cierre'), shown.stdout)
  assert.ok(lines.includes('  pagar  ana: en construcción, sin hora de reserva'), shown.stdout)
  assert.match(shown.stdout, /^Sin hora: .* guardaran la hora de su paso, o la tarea se cerró sin reservarla\.$/m)
  const task = read(at.two, at.p2, REVIEWER).find((one) => one.slug === 'cobrar')
  assert.deepEqual([task.open, task.closed, task.closeUntimed, task.total], [false, null, true, null])
})

test('una reserva en Review de antes de las horas queda sin hora de Review, abierta y cerrada', () => {
  const at = bench('682-old-review')
  as(ANA, '2026-12-01T09:00:00Z', at.one, ['claim', at.p1, 'cobrar'])
  as(ANA, '2026-12-01T10:00:00Z', at.one, ['review', at.p1, 'cobrar', '--pr', PR])
  ok(at.a, 'pull', '-q', 'origin', 'tasks')
  const file = path.join(at.a, 'people/ana/claims/cobrar.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^submitted:.*\n/m, ''))
  commitAll(at.a, 'motor anterior')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.one, ANA).status, 0)
  const shown = run(['metrics', at.p1, 'ana.cobros'], at.one, { ...WHO, ...ANA })
  assert.ok(shown.stdout.split('\n').includes('  cobrar  ana: en Review, sin hora'), shown.stdout)
  // Otra vuelta con otro PR, ya con el motor nuevo: Review empezó antes, así que no toma la hora de esta vuelta.
  as(ANA, '2026-12-03T10:00:00Z', at.one, ['review', at.p1, 'cobrar', '--pr', `${PR}0`])
  const again = run(['metrics', at.p1, 'ana.cobros'], at.one, { ...WHO, ...ANA })
  assert.ok(again.stdout.split('\n').includes('  cobrar  ana: en Review, sin hora'), again.stdout)
  // Cerrada por quien revisa, sigue sin hora de Review, y el pie lo explica.
  assert.equal(sync(at.two, REVIEWER).status, 0)
  as(REVIEWER, '2026-12-03T11:00:00Z', at.two, ['done', at.p2, 'cobrar', '--fields', at.fields, '--reviewer'])
  const closed = run(['metrics', at.p2, 'ana.cobros'], at.two, { ...WHO, ...REVIEWER })
  assert.ok(closed.stdout.split('\n').includes('  cobrar  ana → beto: construcción — · espera de revisión — · '
    + 'punta a punta 50.0 h'), closed.stdout)
  assert.match(closed.stdout, /^Sin hora: /m)
  const task = read(at.two, at.p2, REVIEWER).find((one) => one.slug === 'cobrar')
  assert.deepEqual([task.review, task.reviewUntimed], [null, true])
})

test('borrar la reserva vieja de quien tenía la tarea no suelta la de quien la tiene ahora', () => {
  const at = machines('682-stale', 'sidecar', { people: { ...TEAM, leads: { pagos: ['beto'] } } })
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', '---\norder: 1\nowner: ana\n---\n\n## Hito ana.cobros — cobros\n\n'
    + '- [ ] **cobrar** [lite] — Hace cobrar. _Aceptación: anda._ (service: api)\n'
    + '- [ ] **pagar** [lite] — Hace pagar. _Aceptación: anda._ (service: api)\n')
  commitAll(at.a, 'hito')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const p1 = path.join(at.one, 'planning')
  const p2 = path.join(at.two, 'planning')
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  as(ANA, '2026-11-02T09:00:00Z', at.one, ['claim', p1, 'cobrar'])
  // `pagar` la cerró ana antes de que el hito pasara a beto: sigue siendo suya.
  as({ ...ANA, CAUCE_RUNNER: 'r2' }, '2026-11-02T10:00:00Z', at.one, ['claim', p1, 'pagar'])
  as({ ...ANA, CAUCE_RUNNER: 'r2' }, '2026-11-02T11:00:00Z', at.one, ['done', p1, 'pagar', '--fields', fields])
  as(ANA, '2026-11-02T11:00:00Z', at.one, ['tasks', 'sync', at.one, '--now'])
  // Con el reloj de cada paso, el reclamo de ana tiene un mes cuando beto lo mira: lo puede soltar quien lidera.
  as(REVIEWER, '2026-12-07T09:00:00Z', at.two, ['tasks', 'sync', at.two, '--now'])
  as(REVIEWER, '2026-12-07T09:10:00Z', at.two, ['release', p2, 'ana.cobros'])
  as(REVIEWER, '2026-12-07T10:00:00Z', at.two, ['claim', p2, 'cobrar'])
  as(ANA, '2026-12-07T11:00:00Z', at.one, ['tasks', 'sync', at.one, '--now'])
  // Ana todavía puede pasar a Review su reserva vieja: no es la tarea de beto la que pasa.
  as(ANA, '2026-12-07T11:20:00Z', at.one, ['review', p1, 'cobrar', '--pr', PR])
  as(ANA, '2026-12-07T11:30:00Z', at.one, ['release', p1, 'cobrar'])
  as(ANA, '2026-12-07T11:40:00Z', at.one, ['tasks', 'sync', at.one, '--now'])
  as(REVIEWER, '2026-12-07T12:00:00Z', at.two, ['tasks', 'sync', at.two, '--now'])
  const tasks = read(at.two, p2, REVIEWER)
  const task = tasks.find((one) => one.slug === 'cobrar')
  assert.deepEqual([task.owner, task.reserved, task.review], ['beto', '2026-12-07T10:00:00.000Z', null])
  const closed = tasks.find((one) => one.slug === 'pagar')
  assert.deepEqual([closed.owner, closed.open, closed.total], ['ana', false, 1])
})

test('en un hito personal la reserva es de su dueña, y la tarea cerrada sin reservar no tiene inicio', () => {
  const at = machines('682-personal', 'sidecar', { people: TEAM })
  write(at.a, 'people/ana/backlog/cobros.md', '---\norder: 1\nowner: ana\n---\n\n## Hito cobros — cobros\n\n'
    + ['cobrar', 'pagar'].map((slug) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ (service: api)\n`)
      .join(''))
  commitAll(at.a, 'hito')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const p1 = path.join(at.one, 'planning')
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  as(ANA, '2026-12-01T09:00:00Z', at.one, ['claim', p1, 'cobrar'])
  as({ ...ANA, CAUCE_RUNNER: 'r2' }, '2026-12-01T10:00:00Z', at.one, ['done', p1, 'pagar', '--fields', fields])
  as(ANA, '2026-12-01T12:00:00Z', at.one, ['tasks', 'sync', at.one, '--now'])
  const shown = run(['metrics', p1, 'cobros'], at.one, { ...WHO, ...ANA, NODE_OPTIONS: CLOCK,
    FAKE_NOW: '2026-12-01T13:00:00Z' })
  const lines = shown.stdout.split('\n')
  assert.ok(lines.includes('  cobrar  ana: en construcción hace 4.0 h'), shown.stdout)
  assert.ok(lines.includes('  pagar  ana sin revisor: construcción — · espera de revisión — · punta a punta —'),
    shown.stdout)
  assert.match(shown.stdout, /^Sin hora: .* o la tarea se cerró sin reservarla\.$/m)
})

test('la mediana de tres es la del medio y la de dos, su promedio', () => {
  const task = (owner, reviewer, total, wait) => ({ owner, reviewer, total, wait, open: false })
  assert.deepEqual(people([task('ana', 'beto', 1, 4), task('ana', 'beto', 5, 6), task('ana', '', 2, null)]), [
    { person: 'ana', closed: 3, total: 2, reviewed: 0, wait: null },
    { person: 'beto', closed: 0, total: null, reviewed: 2, wait: 5 }])
})
