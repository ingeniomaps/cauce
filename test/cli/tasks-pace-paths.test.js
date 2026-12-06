'use strict'

// Caso 613: el aviso de más de 3 commits sale por cada comando que publica, no sólo por `done` y `--now`. Ana llega a
// 3 con `--now` y después reclama, suelta y pasa a otra máquina un hito, o consolida uno: cada commit dice su número.

const { WHO, write, sync, commitAll, ok, machines } = require('../support/tasks-bench')
const CB = require('../support/consolidate-bench')
const { run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const ANA2 = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r2' }
const WARN = /⚠ es tu (\d+)\.º commit del día en el árbol de tareas \(([^)]*)\): no frena nada/
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const said = (result) => `${result.stdout}\n${result.stderr}`
const warned = (result, label) => {
  assert.equal(result.status, 0, `${label}: ${said(result)}`)
  assert.match(said(result), WARN, label)
  return said(result).match(WARN).slice(1)
}

// Tres `--now` de ana, cada uno con una nota distinta.
function threeNow(ops, tree) {
  for (let i = 1; i <= 3; i += 1) {
    write(tree, 'people/ana/notes/n.md', `nota ${i}\n`)
    const done = as(ANA, ops, ['tasks', 'sync', '--now', ops])
    assert.equal(done.status, 0, said(done))
    assert.doesNotMatch(said(done), WARN, `el ${i}.º no avisa`)
  }
}

test('reclamar, soltar y pasar de máquina un hito, desde el cuarto commit, dicen su número', () => {
  const at = machines('613-paths-claims', 'sidecar', { people: TEAM })
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', '---\norder: 1\nowner: ana\n---\n\n## Hito ana.cobros — cobros\n\n'
    + '- [ ] **cobrar** [lite] — Hace cobrar. _Aceptación: anda._ (service: api)\n')
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const p1 = path.join(at.one, 'planning')
  threeNow(at.one, at.a)
  assert.deepEqual(warned(as(ANA, at.one, ['claim', p1, 'ana.cobros']), 'claim <hito>'), ['4', '1 reclamo, 3 a pedido'])
  assert.deepEqual(warned(as(ANA, at.one, ['release', p1, 'ana.cobros']), 'release <hito>'),
    ['5', '1 reclamo, 4 a pedido'])
  assert.deepEqual(warned(as(ANA, at.one, ['claim', p1, 'ana.cobros']), 'claim otra vez'),
    ['6', '2 reclamos, 4 a pedido'])
  assert.equal(sync(at.two, ANA2).status, 0)
  assert.deepEqual(warned(as(ANA2, at.two, ['claim', path.join(at.two, 'planning'), 'ana.cobros', '--here']),
    '--here desde la otra máquina'), ['7', '3 reclamos, 4 a pedido'])
})

test('consolidar un hito, desde el cuarto commit, dice su número', () => {
  const at = CB.bench('613-paths-consolidate')
  threeNow(at.one, at.a)
  at.close('sumar')
  at.close('contar')
  assert.deepEqual(warned(CB.consolidate(at), 'consolidate'), ['4', '4 a pedido'])
})
