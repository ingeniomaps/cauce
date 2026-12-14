'use strict'

// Caso 616, hitos compartidos: quien tiene el hito lleva todas sus entradas cerradas, también las de quien lo tuvo
// antes (decisión del 2026-11-29), y nada más. Sobre el banco de `consolidate-bench.js`.

const { git, ok, write, sync, commitAll } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { TODAY } = require('../../engine/cli/io')
const { ANA, OTHER, THIRD, task, milestone, said, as, consolidate, branchOf, bench } =
  require('../support/consolidate-bench')

const plain = (slug) => task(slug, '001').replace('(epic: 001) ', '')
const SHARED = 'global/backlog/ana.caja.md'
const D1 = /done\/uno\.md: es de carla, que nunca tuvo el hito ana\.caja/
const D2 = /done\/uno\.md: es de carla, y uno está en este hito y en suyo \(people\/carla\): renombrá el duplicado/

// Un hito global de ana con `uno` y `dos`, y el hito personal de carla con otra `uno`, ya publicados.
function collision(label) {
  const at = bench(label)
  write(at.a, SHARED, milestone('ana.caja', [plain('uno'), plain('dos')], 'ana'))
  write(at.a, 'people/carla/backlog/suyo.md', milestone('suyo', [plain('uno')]))
  commitAll(at.a, 'hitos que chocan')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, THIRD).status, 0)
  const step = (who, ops, args) => {
    const result = as(who, ops, args)
    assert.equal(result.status, 0, `${args.join(' ')}: ${said(result)}`)
  }
  const third = (...args) => step(THIRD, at.two, args)
  const ana = (...args) => step(ANA, at.one, args)
  return { at, third, ana }
}
// Desde el caso 719 `sync` no publica la `uno` de carla, porque la cerraría también en ana.caja: el estado que estas
// defensas cuidan llega por una carrera o un árbol de antes, y se arma empujándola a mano.
const closeOwnTask = (at, third) => {
  third('claim', at.p2, 'uno')
  third('done', at.p2, 'uno', '--fields', at.fields)
  const kept = as(THIRD, at.two, ['tasks', 'sync', at.two, '--now'])
  assert.ok(kept.status === 0 && kept.stdout.includes('    done/uno.md (uno está en un hito compartido que nadie '
    + 'reclamó: esta entrada la cerraría también ahí. Si es otra tarea'), said(kept))
  commitAll(at.b, 'la uno de carla, a mano')
  ok(at.b, 'push', '-q', 'origin', 'tasks')
}
const takeShared = (at, ana) => {
  assert.equal(sync(at.one, ANA).status, 0)
  ana('claim', at.p1, 'ana.caja')
  ana('done', at.p1, 'dos', '--fields', at.fields)
}

// Decisión del 2026-11-29 (punto 3 de la revisión): quien tiene el hito compartido lleva todas sus entradas cerradas.
test('un hito compartido que pasó de beto a ana lo consolida ana, con la entrada de beto a su nombre', () => {
  const at = bench('consolidate-handover')
  const plain = (slug) => task(slug, '001').replace('(epic: 001) ', '')
  write(at.a, 'teams/pagos/backlog/ana.caja.md', milestone('ana.caja', [plain('uno'), plain('dos')], 'ana'))
  commitAll(at.a, 'hito compartido')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, OTHER).status, 0)
  for (const args of [['claim', at.p2, 'ana.caja'], ['done', at.p2, 'uno', '--fields', at.fields],
    ['tasks', 'sync', at.two, '--now'], ['release', at.p2, 'ana.caja']]) {
    const step = as(OTHER, at.two, args)
    assert.equal(step.status, 0, `${args[0]}: ${said(step)}`)
  }
  assert.equal(sync(at.one, ANA).status, 0)
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'ana.caja']).status, 0)
  assert.equal(as(ANA, at.one, ['done', at.p1, 'dos', '--fields', at.fields]).status, 0)
  const done = consolidate(at, ANA, 'ana.caja')
  assert.equal(done.status, 0, said(done))
  const branch = 'consolidate/ana/ana.caja'
  assert.match(git(at.one, 'show', `${branch}:planning/done/uno.md`).stdout, /^ {2}owner: beto$/m)
  assert.match(git(at.one, 'show', `${branch}:planning/done/dos.md`).stdout, /^ {2}owner: ana$/m)
  // Lo ajeno sigue negado: beto ya no lo tiene, y el último reclamo publicado es de ana.
  assert.equal(sync(at.two, OTHER).status, 0)
  const theirs = consolidate(at, OTHER, 'ana.caja', at.two)
  assert.equal(theirs.status, 1, said(theirs))
  assert.match(theirs.stderr, /el hito ana\.caja lo tenía ana/)
})

// Revisión 2: `done/` del árbol es plano, y la `uno` de carla no es la de ana.caja.
test('en un hito global no viaja otra tarea con el mismo slug: carla no lo tuvo, y uno está en suyo', () => {
  const { at, third, ana } = collision('consolidate-collision')
  closeOwnTask(at, third)
  takeShared(at, ana)
  const refused = consolidate(at, ANA, 'ana.caja')
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, D1)
  assert.match(refused.stderr, D2)
  assert.equal(branchOf(at.one, 'refs/heads/consolidate/ana/ana.caja').status, 1, 'sin rama')
})

// Las dos defensas no son la misma: acá carla tuvo el hito, y sólo la segunda la frena.
test('si carla tuvo el hito pero su uno es la de suyo, se niega por el otro hito', () => {
  const { at, third, ana } = collision('consolidate-collision-held')
  third('claim', at.p2, 'ana.caja')
  third('release', at.p2, 'ana.caja')
  closeOwnTask(at, third)
  takeShared(at, ana)
  const refused = consolidate(at, ANA, 'ana.caja')
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, D2)
  assert.doesNotMatch(refused.stderr, D1)
})

// Y acá suyo ya se archivó, así que su uno no está en ningún hito vivo: sólo la primera la frena.
test('si el hito de carla ya se archivó, se niega porque carla nunca tuvo ana.caja', () => {
  const { at, third, ana } = collision('consolidate-collision-archived')
  closeOwnTask(at, third)
  third('tasks', 'consolidate', at.two, 'suyo')
  takeShared(at, ana)
  const refused = consolidate(at, ANA, 'ana.caja')
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, D1)
  assert.doesNotMatch(refused.stderr, D2)
})

// Revisión 2: quién tenía un hito compartido archivado sale del último `claims/<id>.md` publicado, no del sujeto del
// commit: archivado a mano y publicado con el reclamo de otro hito, el sujeto es `claim …`.
test('el archivado publicado con el commit de otro reclamo lo consolida quien tenía el hito', () => {
  const at = bench('consolidate-claim-subject')
  write(at.a, 'teams/pagos/backlog/ana.caja.md', milestone('ana.caja', [plain('uno')], 'ana'))
  write(at.a, 'teams/pagos/backlog/ana.otro.md', milestone('ana.otro', [plain('tres')], 'ana'))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'ana.caja']).status, 0)
  assert.equal(as(ANA, at.one, ['done', at.p1, 'uno', '--fields', at.fields]).status, 0)
  const from = path.join(at.a, 'teams/pagos/backlog/ana.caja.md')
  write(at.a, `archive/${TODAY()}/teams/pagos/backlog/ana.caja.md`, fs.readFileSync(from, 'utf8'))
  fs.rmSync(from)
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'ana.otro']).status, 0)
  assert.match(git(at.a, 'log', '-1', '--format=%s').stdout, /^claim ana\.otro/)
  const done = consolidate(at, ANA, 'ana.caja')
  assert.equal(done.status, 0, said(done))
  assert.equal(git(at.one, 'show', 'consolidate/ana/ana.caja:planning/done/uno.md').status, 0)
})

// Revisión 3: beto creó `beto.caja` y lo archivó sin reclamarlo nunca.
test('archivado sin reclamo: lo consolida quien lo creó, y a otra persona se le dice quién', () => {
  const at = bench('consolidate-no-claim')
  const entry = '- [x] **uno** — Hace uno\n  acept: anda.\n  fecha: 2026-11-27\n  lane: lite\n  owner: beto\n'
  write(at.a, `archive/${TODAY()}/teams/pagos/backlog/beto.caja.md`, milestone('beto.caja', [plain('uno')], 'beto'))
  write(at.a, 'done/uno.md', entry)
  commitAll(at.a, 'archivado sin reclamo')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const bare = git(at.remote, 'rev-parse', 'tasks').stdout
  const refused = consolidate(at, ANA, 'beto.caja')
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /el hito beto\.caja lo creó beto y nunca se reclamó: lo consolida beto/)
  assert.doesNotMatch(refused.stderr, /Devolvé|reclamalo/)
  assert.equal(branchOf(at.one, 'refs/heads/consolidate/ana/beto.caja').status, 1, 'sin rama')
  assert.equal(git(at.remote, 'rev-parse', 'tasks').stdout, bare, 'nada publicado')
  assert.equal(sync(at.two, OTHER).status, 0)
  const done = consolidate(at, OTHER, 'beto.caja', at.two)
  assert.equal(done.status, 0, said(done))
  assert.match(git(at.two, 'show', 'consolidate/beto/beto.caja:planning/done/uno.md').stdout, /^ {2}owner: beto$/m)
})

// Y si el id no lleva prefijo de persona, la negativa dice a quién pedírselo.
test('archivado sin reclamo ni prefijo: se le pide a quien lidera el alcance', () => {
  const at = bench('consolidate-no-owner')
  write(at.a, `archive/${TODAY()}/teams/pagos/backlog/caja.md`, milestone('caja', [plain('uno')]))
  write(at.a, 'done/uno.md', '- [x] **uno** — Hace uno\n  owner: ana\n')
  commitAll(at.a, 'archivado sin dueño')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const refused = consolidate(at, ANA, 'caja')
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /no se sabe quién lo tenía\. Pedíselo a quien lidera teams\/pagos/)
})
