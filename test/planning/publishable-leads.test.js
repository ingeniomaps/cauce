'use strict'

// Las dos escrituras de quien lidera sobre lo ajeno que llegan con la fase 1c, sin disco ni git: soltar el reclamo
// viejo de otra persona (caso 618) y la baja de una persona que se fue (caso 619). `today` va inyectado.

const test = require('node:test')
const assert = require('node:assert/strict')
const { publishable, classify } = require('../../engine/planning/publishable')
const CA = require('../../engine/planning/claim-age')

const person = (key, teams, leads = []) => ({ key, teams, leads, roles: [] })
const LEAD = person('carla', ['pagos'], ['pagos'])
const OTHER_LEAD = person('dani', ['envios'], ['envios'])
const GLOBAL_LEAD = person('eva', [], ['global'])
const PLAIN = person('beto', ['pagos'])
const claim = (started) => `---\nmilestone: ana.cobros\nowner: ana\nstarted: ${started}\n---\n`
const files = (started) => ({ 'claims/ana.cobros.md': claim(started),
  'teams/pagos/backlog/ana.cobros.md': '- [ ] **cobrar** [lite] — C. _Aceptación: a._ (service: api)\n' })
const treeOf = (started, today = '2026-12-01') => {
  const all = files(started)
  return { claims: new Map(), holders: new Map(), reviews: new Set(), today,
    activity: CA.fromFiles(Object.keys(all), (rel) => all[rel]) }
}
const release = (me, started, today) => publishable('claims/ana.cobros.md', { me, before: claim(started),
  tree: treeOf(started, today) })

test('quien lidera pagos suelta el reclamo viejo de ana; el de 2 días, no', () => {
  assert.equal(release(LEAD, '2026-11-02'), 'exception:claim-lead-stale')
  assert.equal(release(LEAD, '2026-11-27'), 'foreign', 'viernes a martes: 2 días laborales')
})

test('quien lidera otro equipo no suelta el reclamo, ni quien no lidera nada', () => {
  assert.equal(release(OTHER_LEAD, '2026-11-02'), 'foreign')
  assert.equal(release(PLAIN, '2026-11-02'), 'foreign')
})

test('quien lidera lo global suelta el reclamo viejo de pagos', () => {
  assert.equal(release(GLOBAL_LEAD, '2026-11-02'), 'exception:claim-lead-stale')
})

test('soltar es borrar: editar el reclamo viejo ajeno sigue siendo foreign, y sin la edad leída también', () => {
  assert.equal(publishable('claims/ana.cobros.md', { me: LEAD, before: claim('2026-11-02'),
    after: claim('2026-11-02').replace('ana\nstarted', 'carla\nstarted'), tree: treeOf('2026-11-02') }), 'foreign')
  assert.equal(publishable('claims/ana.cobros.md', { me: LEAD, before: claim('2026-11-02') }), 'foreign')
})

const LEFT = new Map([['ana', ['pagos']]])
const tree = (departed = LEFT) => ({ claims: new Map(), holders: new Map(), reviews: new Set(), departed })
const action = (to, urgent = false) => `---\ntask: pedir\nstatus: pendiente\nfor: ${to}\n${urgent ? 'urgent: true\n'
  : ''}---\nPedir.\n`

test('la baja: lo de quien se fue lo mueve quien lidera uno de sus equipos o lo global', () => {
  for (const rel of ['people/ana/backlog/propio.md', 'claims/ana.cobros.md', 'teams/pagos/human/ana.x.md',
    'archive/2026-12-01/people/ana/notes/m1.md']) {
    const before = rel.startsWith('claims/') ? claim('2026-11-30') : 'x'
    assert.equal(publishable(rel, { me: LEAD, before, tree: tree() }), 'exception:offboard', rel)
    assert.equal(publishable(rel, { me: GLOBAL_LEAD, before, tree: tree() }), 'exception:offboard', `${rel}, global`)
    assert.equal(publishable(rel, { me: OTHER_LEAD, before, tree: tree() }), 'foreign', `${rel}, otro equipo`)
    assert.equal(publishable(rel, { me: PLAIN, before, tree: tree() }), 'foreign', `${rel}, sin liderar`)
  }
})

test('de lo de quien se fue, quien lidera sólo borra o mueve: crear, editar o tocar un hito es foreign', () => {
  const held = { ...tree(), claims: new Map([['ana.cobros', 'beto']]) }
  const done = (owner) => `- [x] **t1** — T.\n  fecha: 2026-11-30\n  owner: ${owner}\n`
  const rows = {
    'edita el hito que beto tiene reclamado': ['teams/pagos/backlog/ana.cobros.md', 'hito', 'otro hito'],
    'borra el hito que beto tiene reclamado': ['teams/pagos/backlog/ana.cobros.md', 'hito', null],
    'crea un hito ana.*': ['teams/pagos/backlog/ana.nuevo.md', null, 'hito'],
    'crea un reclamo a nombre de ana': ['claims/otro.md', null, claim('2026-11-30')],
    'pasa el reclamo de ana a beto': ['claims/ana.cobros.md', claim('2026-11-30'),
      claim('2026-11-30').replace('owner: ana', 'owner: beto')],
    'crea un done/ con owner ana': ['done/t1.md', null, done('ana')],
    'reescribe un done/ de ana con owner beto': ['done/t1.md', done('ana'), done('beto')],
    'crea un archivo en people/ana/': ['people/ana/notes/m9.md', null, 'nota'],
    'edita el cuerpo de una acción de ana': ['global/human/ana.x.md', action('beto'), action('beto')
      .replace('Pedir', 'Otra')],
  }
  for (const [what, [rel, before, after]] of Object.entries(rows)) {
    assert.equal(publishable(rel, { me: LEAD, before, after, tree: held }), 'foreign', what)
  }
})

test('marcar consolidated lo de quien se fue pasa por el borrado y la copia a archive/', () => {
  const entry = '- [x] **t1** — T.\n  fecha: 2026-11-30\n  owner: ana\n'
  const rows = [{ path: 'done/t1.md', before: entry, after: null },
    { path: 'archive/2026-12-01/done/t1.md', before: null, after: `${entry}  status: consolidated\n` }]
  assert.deepEqual([...classify(rows, { me: LEAD, tree: tree() }).values()], ['exception:offboard',
    'exception:offboard'])
})

test('la excepción de la baja no abre lo de alguien sin left', () => {
  for (const rel of ['people/beto/backlog/propio.md', 'teams/pagos/human/beto.x.md']) {
    assert.equal(publishable(rel, { me: LEAD, before: 'x', tree: tree() }), 'foreign', rel)
    assert.equal(publishable(rel, { me: LEAD, before: 'x', tree: tree(new Map()) }), 'foreign', `${rel}, sin bajas`)
  }
})

test('una acción de otra persona para quien se fue pasa a otra cambiando sólo for y urgent', () => {
  const rel = 'teams/pagos/human/beto.revisar.md'
  assert.equal(publishable(rel, { me: LEAD, before: action('ana', true), after: action('beto'), tree: tree() }),
    'exception:offboard')
  assert.equal(publishable(rel, { me: LEAD, before: action('ana'), after: action('beto').replace('Pedir', 'Otra'),
    tree: tree() }), 'foreign', 'cambia algo más')
  assert.equal(publishable(rel, { me: LEAD, before: action('dani'), after: action('beto'), tree: tree() }),
    'foreign', 'no era para quien se fue')
})

test('la copia que llega a otra persona vale lo que vale mover el original de quien se fue', () => {
  const rows = [{ path: 'people/ana/backlog/propio.md', before: 'hito', after: null },
    { path: 'people/beto/backlog/propio.md', before: null, after: 'hito' },
    { path: 'teams/pagos/human/ana.pedido.md', before: action('beto', true), after: null },
    { path: 'teams/pagos/human/beto.pedido.md', before: null, after: action('beto') },
    { path: 'people/beto/backlog/otro.md', before: null, after: 'hito' }]
  const verdict = classify(rows, { me: LEAD, tree: tree() })
  assert.deepEqual([...verdict.values()], ['exception:offboard', 'exception:offboard', 'exception:offboard',
    'exception:offboard', 'foreign'])
  assert.equal(classify(rows, { me: PLAIN, tree: tree() }).get('people/beto/backlog/propio.md'), 'own',
    'para beto su carpeta sigue siendo suya')
  assert.equal(classify(rows.map((one) => (one.after === 'hito' ? { ...one, after: 'otro' } : one)),
    { me: LEAD, tree: tree() }).get('people/beto/backlog/propio.md'), 'foreign', 'con otro contenido no es la copia')
})

// Caso 708: el hito que pasa lleva `from` con quien se fue, y sólo con quien se fue: otro nombre ahí haría contar como
// del hito lo que cerró una persona que nunca lo tuvo.
test('la copia del hito vale con el from que escribe la baja, y no con otro', () => {
  const plain = '---\norder: 1\n---\n\n## Hito propio\n'
  const moved = (after) => classify([{ path: 'people/ana/backlog/propio.md', before: plain, after: null },
    { path: 'people/beto/backlog/propio.md', before: null, after }], { me: LEAD, tree: tree() })
    .get('people/beto/backlog/propio.md')
  assert.equal(moved(plain.replace('order: 1\n', 'order: 1\nfrom: ana\n')), 'exception:offboard')
  assert.equal(moved(plain.replace('order: 1\n', 'order: 1\nfrom: carla\n')), 'foreign', 'otro dueño anterior')
  assert.equal(moved(plain.replace('order: 1\n', 'order: 1\nfrom: carla, ana\n')), 'foreign', 'uno de más')
})
