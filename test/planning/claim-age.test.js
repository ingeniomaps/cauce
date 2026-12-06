'use strict'

// Caso 618: la edad de un reclamo de hito, sin disco ni git. `today` va inyectado: ninguna de estas pruebas depende del
// día en que se corra. 2026-11-20 es viernes.

const test = require('node:test')
const assert = require('node:assert/strict')
const CA = require('../../engine/planning/claim-age')

const claim = (started = '2026-11-20') => ({ milestone: 'ana.cobros', owner: 'ana', started })
const tree = ({ done = [], reservations = [] } = {}) => ({ claims: [], scopes: new Map([['ana.cobros', 'teams/pagos']]),
  tasks: new Map([['ana.cobros', ['cobrar', 'reembolsar']]]), done, reservations })

test('días laborales: de lunes a viernes, sin contar el día de partida', () => {
  assert.equal(CA.workdays('2026-11-20', '2026-11-27'), 5, 'de viernes a viernes')
  assert.equal(CA.workdays('2026-11-20', '2026-11-26'), 4, 'de viernes a jueves')
  assert.equal(CA.workdays('2026-11-21', '2026-11-23'), 1, 'de sábado a lunes')
  assert.equal(CA.workdays('2026-11-20', '2026-11-20'), 0)
  assert.equal(CA.workdays('2026-11-27', '2026-11-20'), 0, 'hacia atrás no cuenta')
  assert.equal(CA.workdays('2026-11-02', '2026-12-01'), 21, 'semanas enteras y un resto')
})

test('un reclamo del viernes no está viejo el jueves siguiente, y sí el lunes de la otra semana', () => {
  assert.equal(CA.stale(claim(), tree(), '2026-11-26'), false, '4 laborales, 6 corridos')
  assert.equal(CA.stale(claim(), tree(), '2026-11-27'), false, '5 laborales: el umbral es más de 5')
  assert.equal(CA.stale(claim(), tree(), '2026-11-30'), true, '6 laborales')
  assert.equal(CA.agesOn(claim(), tree()), '2026-11-30')
})

test('una reserva con seen: de ayer mantiene vivo el hito; la de otra persona o de otra tarea, no', () => {
  const seen = (owner, slug, day) => ({ owner, slug, seen: day, started: '2026-11-02' })
  assert.equal(CA.stale(claim('2026-11-02'), tree({ reservations: [seen('ana', 'cobrar', '2026-11-30')] }),
    '2026-12-01'), false)
  assert.equal(CA.lastActivity(claim('2026-11-02'), tree({ reservations: [seen('ana', 'cobrar', '2026-11-30')] })),
    '2026-11-30')
  assert.equal(CA.stale(claim('2026-11-02'), tree({ reservations: [seen('beto', 'cobrar', '2026-11-30'),
    seen('ana', 'otra', '2026-11-30')] }), '2026-12-01'), true)
  assert.equal(CA.lastActivity(claim('2026-11-02'), tree({ reservations: [{ owner: 'ana', slug: 'cobrar', seen: '',
    started: '2026-11-25' }] })), '2026-11-25', 'sin seen cuenta su started')
})

test('un cierre de hace dos días mantiene vivo el hito; uno de otra persona, no', () => {
  const entry = (owner) => ({ slug: 'reembolsar', owner, fecha: '2026-11-27' })
  assert.equal(CA.stale(claim('2026-11-02'), tree({ done: [entry('ana')] }), '2026-12-01'), false)
  assert.equal(CA.stale(claim('2026-11-02'), tree({ done: [entry('beto')] }), '2026-12-01'), true)
})

test('sin ninguna fecha legible no se juzga', () => {
  assert.equal(CA.stale(claim('ayer'), tree(), '2026-12-01'), false)
  assert.equal(CA.agesOn(claim('2026-13-45'), tree()), '')
})

test('fromFiles lee reclamos, hitos compartidos, reservas por carpeta y entradas de done/ activas y archivadas', () => {
  const files = {
    'claims/ana.cobros.md': '---\nmilestone: ana.cobros\nowner: ana\nstarted: 2026-11-02\n---\n',
    'teams/pagos/backlog/ana.cobros.md': '## Hito\n\n- [ ] **cobrar** [lite] — C. _Aceptación: a._ (service: api)\n',
    'people/ana/backlog/propio.md': '- [ ] **sumar** [lite] — S. _Aceptación: a._ (service: api)\n',
    'people/ana/claims/cobrar.md': '---\ntask: cobrar\nowner: otra\nstarted: 2026-11-02\nseen: 2026-11-28\n---\n',
    'archive/2026-11-10/done/cobrar.md': '- [x] **cobrar** — C.\n  fecha: 2026-11-09\n  owner: ana\n',
  }
  const read = CA.fromFiles(Object.keys(files), (rel) => files[rel] ?? null)
  assert.deepEqual(read.claims, [{ milestone: 'ana.cobros', owner: 'ana', started: '2026-11-02' }])
  assert.deepEqual([...read.scopes], [['ana.cobros', 'teams/pagos']], 'lo personal no se reclama')
  assert.deepEqual(read.tasks.get('ana.cobros'), ['cobrar'])
  assert.deepEqual(read.reservations, [{ owner: 'ana', slug: 'cobrar', seen: '2026-11-28', started: '2026-11-02' }])
  assert.deepEqual(read.done, [{ slug: 'cobrar', owner: 'ana', fecha: '2026-11-09' }])
  assert.deepEqual(CA.fromFiles(Object.keys(files), (rel) => files[rel], [{ slug: 'x' }]).done, [{ slug: 'x' }])
})
