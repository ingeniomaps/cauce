'use strict'

// Caso 624: qué se archiva solo de lo personal sin tocar, sin disco ni git, con `today` inyectado.

const test = require('node:test')
const assert = require('node:assert/strict')
const PA = require('../../engine/planning/personal-age')

const files = [{ path: 'people/ana/notes/m1.md', last: '2026-11-21' }, { path: 'people/ana/inbox/ideas/a.md',
  last: '2026-11-02' }, { path: 'people/ana/inbox/ideas/b.md', last: '2026-11-03' }, { path: 'x', last: 'nunca' }]

test('lo tocado hace 10 días no se archiva; lo de más de 28, sí', () => {
  assert.deepEqual(PA.stalePersonal(files, '2026-12-01'), ['people/ana/inbox/ideas/a.md'], '29 días, y 28 no')
  assert.deepEqual(PA.stalePersonal(files.slice(0, 1), '2026-12-01'), [], '10 días')
})

test('se archivan el inbox, las notas, lo resuelto y el hito sin tareas abiertas; lo abierto sólo se avisa', () => {
  const closed = new Set(['hecha'])
  const human = (status) => `---\ntask: x\nstatus: ${status}\n---\nAlgo.\n`
  const milestone = (...slugs) => slugs.map((one) => `- [ ] **${one}** [lite] — X. _Aceptación: a._ (service: api)\n`)
    .join('')
  assert.deepEqual(PA.fate('inbox/ideas/a.md', { text: 'x', closed }), { what: 'archive' })
  assert.deepEqual(PA.fate('notes/otra-maquina.md', { text: 'x', closed }), { what: 'archive' })
  assert.deepEqual(PA.fate('human/firma.md', { text: human('resuelta'), closed }), { what: 'archive' })
  assert.deepEqual(PA.fate('human/firma.md', { text: human('pendiente'), closed }), { what: 'warn' })
  assert.deepEqual(PA.fate('backlog/cerrado.md', { text: milestone('hecha'), closed }), { what: 'archive' })
  assert.deepEqual(PA.fate('backlog/viejo.md', { text: milestone('hecha', 'olvidada'), closed }),
    { what: 'warn', open: 1 })
  for (const rest of ['claims/cobrar.md', 'lines/web.json']) {
    assert.deepEqual(PA.fate(rest, { text: 'x', closed }), { what: '' }, rest)
  }
})
