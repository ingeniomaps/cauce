'use strict'

// Caso 620: después de un `--here`, la máquina de antes ya no trabaja el hito. `done`, `worktree` y `release <hito>`
// se niegan desde ella, `context` no le ofrece su reserva y le dice qué hacer, y lo único que puede es soltarla.
// `--here` lista las reservas publicadas que quedaron en la otra máquina. Dos máquinas de ana sobre el mismo remoto.

const { run } = require('../support/environment')
const { WHO, git, rev, write, sync, commitAll, ok, machines } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA1 = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const ANA2 = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r2' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'
const milestoneText = (id, tasks) => `---\norder: 1\nowner: ana\n---\n\n## Hito ${id} — ${id}\n\n${tasks.map((one) =>
  `- [ ] **${one}** [lite] — Hace ${one}. _Aceptación: anda._ (service: api)\n`).join('')}`

function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', milestoneText('ana.cobros', ['cobrar', 'reembolsar', 'anular']))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, ANA2).status, 0)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, fields, p1: path.join(at.one, 'planning'), p2: path.join(at.two, 'planning') }
}
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const idOf = (ops) => JSON.parse(fs.readFileSync(path.join(ops, 'ops.config.local.json'), 'utf8')).machine
const AWAY = (slug, id) => new RegExp(`^${slug} es del hito ana\\.cobros, que reclamaste desde la máquina ${id}: un `
  + 'hito se trabaja desde una máquina a la vez\\. Si ahora lo trabajás desde ésta, pasalo con ops claim <planning> '
  + 'ana\\.cobros --here\\.$', 'm')

test('tras el --here de m2, m1 no cierra, no arma árbol ni suelta el hito; sólo suelta su reserva', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`away-${mode}`, mode)
    assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
    const m1 = idOf(at.one)
    const reserved = fs.readFileSync(path.join(at.a, 'people/ana/claims/cobrar.md'), 'utf8')
    assert.match(reserved, new RegExp(`^machine: ${m1}$`, 'm'), `${mode}: la reserva dice su máquina`)
    assert.equal(sync(at.two, ANA2).status, 0)
    const here = as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here'])
    assert.equal(here.status, 0, `${mode}: ${here.stderr}`)
    const m2 = idOf(at.two)
    assert.match(here.stdout, new RegExp(`^⚠ quedan reservadas desde otra máquina: cobrar \\(r1, máquina ${m1}\\)\\. `
      + 'Se sueltan desde allá con ops release <planning> <tarea>, o pasá el hito de vuelta con --here\\. La lista es '
      + 'de lo publicado: lo que esa máquina reservó y no publicó no aparece\\.$', 'm'), mode)
    assert.equal(sync(at.one, ANA1).status, 0)

    const json = JSON.parse(as(ANA1, at.one, ['context', at.p1, '--json']).stdout)
    assert.equal(json.task, null, `${mode}: m1 no recibe TASK cobrar`)
    assert.equal(json.claimed, false)
    assert.deepEqual(json.taken.map((one) => [one.slug, Boolean(one.reserved), one.machine]),
      [['cobrar', true, m2], ['reembolsar', false, m2], ['anular', false, m2]], mode)
    const text = as(ANA1, at.one, ['context', at.p1]).stdout
    assert.doesNotMatch(text, /^TASK {3}cobrar/m, mode)
    assert.match(text, new RegExp(`^TAKEN {2}cobrar \\(ana — vos, hito ana\\.cobros desde la máquina ${m2}: tu reserva `
      + 'quedó en esta máquina: soltala con ops release <planning> cobrar, o pasá el hito con ops claim <planning> '
      + 'ana\\.cobros --here\\)$', 'm'), mode)

    const worktree = as(ANA1, at.one, ['worktree', at.p1, 'cobrar'])
    assert.equal(worktree.status, 1, `${mode}: ${worktree.stdout}`)
    assert.match(worktree.stderr, AWAY('cobrar', m2), mode)
    const closed = as(ANA1, at.one, ['done', at.p1, 'cobrar', '--fields', at.fields])
    assert.equal(closed.status, 1, `${mode}: ${closed.stdout}`)
    assert.match(closed.stderr, AWAY('cobrar', m2), mode)
    assert.equal(fs.existsSync(path.join(at.a, 'done/cobrar.md')), false, `${mode}: no escribió la entrada`)
    const head = rev(at.remote, 'tasks')
    const review = as(ANA1, at.one, ['review', at.p1, 'cobrar', '--pr', 'https://example.com/pr/1'])
    assert.equal(review.status, 1, `${mode}: ${review.stdout}`)
    assert.match(review.stderr, AWAY('cobrar', m2), mode)
    assert.doesNotMatch(fs.readFileSync(path.join(at.a, 'people/ana/claims/cobrar.md'), 'utf8'), /^phase: review$/m)
    const released = as(ANA1, at.one, ['release', at.p1, 'ana.cobros'])
    assert.equal(released.status, 1, `${mode}: ${released.stdout}`)
    assert.match(released.stderr, new RegExp(`^ana\\.cobros lo trabaja la máquina ${m2}: soltarlo desde ésta dejaría `
      + 'sin hito a la que lo trabaja\\. Soltalo desde allá, o pasalo a ésta con ops claim <planning> ana\\.cobros '
      + '--here y soltalo después\\.$', 'm'), mode)
    assert.equal(rev(at.remote, 'tasks'), head, `${mode}: el bare no se movió`)
    assert.equal(git(at.remote, 'show', 'tasks:claims/ana.cobros.md').status, 0, `${mode}: sigue reclamado`)

    const freed = as(ANA1, at.one, ['release', at.p1, 'cobrar'])
    assert.equal(freed.status, 0, `${mode}: m1 suelta su reserva de cobrar: ${freed.stderr}`)
    assert.equal(fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')), false, mode)
    assert.equal(JSON.parse(as(ANA1, at.one, ['context', at.p1, '--json']).stdout).task, null,
      `${mode}: soltada, el hito sigue en la otra máquina`)
  }
})

test('con la reserva de m2 sin publicar, release <hito> desde m1 se niega y beto no puede tomar la tarea', () => {
  const at = bench('away-default')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  assert.equal(sync(at.two, ANA2).status, 0)
  const here = as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here'])
  assert.equal(here.status, 0, here.stderr)
  assert.match(here.stdout, /^= ninguna reserva publicada de ana\.cobros quedó en otra máquina; lo que se haya /m)
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'reembolsar']).status, 0)
  assert.equal(sync(at.one, ANA1).status, 0)
  const head = rev(at.remote, 'tasks')
  const released = as(ANA1, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 1, released.stdout)
  assert.equal(rev(at.remote, 'tasks'), head, 'el bare no se movió')
  assert.equal(sync(at.two, ANA2).status, 0)
  assert.equal(fs.existsSync(path.join(at.b, 'claims/ana.cobros.md')), true, 'm2 conserva su reclamo')
  const theirs = as(OTHER, at.one, ['claim', at.p1, 'ana.cobros'])
  assert.equal(theirs.status, 1, theirs.stdout)
  assert.match(theirs.stderr, /^ana\.cobros lo tiene ana desde /m)
})

test('con una sola máquina, done, worktree y release del hito siguen como antes', () => {
  const at = bench('away-single')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  const offered = JSON.parse(as(ANA1, at.one, ['context', at.p1, '--json']).stdout)
  assert.deepEqual([offered.task.slug, offered.claimed, offered.taken], ['cobrar', true, []])
  const worktree = as(ANA1, at.one, ['worktree', at.p1, 'cobrar'])
  assert.equal(worktree.status, 2, 'llega a buscar el repositorio, como antes')
  assert.match(worktree.stderr, /^no encontré el repositorio de api/m)
  const closed = as(ANA1, at.one, ['done', at.p1, 'cobrar', '--fields', at.fields])
  assert.equal(closed.status, 0, closed.stderr)
  const released = as(ANA1, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 0, released.stderr)
  assert.match(released.stdout, /^✓ ana\.cobros soltado y publicado en el árbol de tareas/m)
})

test('con el plan de m1 en vuelo sobre cobrar, tras el --here de m2 context tampoco la ofrece ni da otra', () => {
  const at = bench('away-wip')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  fs.writeFileSync(path.join(at.p1, 'wip', 'r1.md'), '---\ntask: cobrar\nphase: Build\nstatus: ACTIVE\n'
    + 'started: 2026-11-29\n---\n\n## Plan\n1. [ ] Paso\n')
  assert.equal(as(ANA1, at.one, ['release', at.p1, 'cobrar']).status, 0, 'el plan queda, la reserva no')
  assert.equal(JSON.parse(as(ANA1, at.one, ['context', at.p1, '--json']).stdout).task.slug, 'cobrar')
  assert.equal(sync(at.two, ANA2).status, 0)
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here']).status, 0)
  assert.equal(sync(at.one, ANA1).status, 0)
  const m2 = idOf(at.two)
  const json = JSON.parse(as(ANA1, at.one, ['context', at.p1, '--json']).stdout)
  assert.equal(json.task, null, 'el WIP no la ofrece desde la máquina de antes')
  assert.equal(json.wip, null, 'ni lo cuenta activo: autobuild recibiría un plan en vuelo sin tarea')
  assert.deepEqual(json.strandedWip, { file: 'wip/r1.md', task: 'cobrar', milestone: 'ana.cobros', machine: m2 })
  assert.deepEqual(json.taken.map((one) => one.slug), ['cobrar', 'reembolsar', 'anular'])
  const text = as(ANA1, at.one, ['context', at.p1]).stdout
  assert.match(text, new RegExp(`^WIP {4}wip/r1\\.md apunta a cobrar, del hito ana\\.cobros, que se trabaja desde la `
    + `máquina ${m2}: pasá el hito a ésta con ops claim <planning> ana\\.cobros --here, o escribí status: IDLE en ese `
    + 'plan para tomar otra tarea$', 'm'))
  // La segunda salida que nombra: con el plan en IDLE, el runner vuelve a tener cola.
  fs.writeFileSync(path.join(at.p1, 'wip', 'r1.md'), '---\ntask: cobrar\nphase: Build\nstatus: IDLE\n---\n')
  write(at.a, 'teams/pagos/backlog/ana.envios.md', milestoneText('ana.envios', ['enviar']).replace('order: 1',
    'order: 2'))
  const freed = JSON.parse(as(ANA1, at.one, ['context', at.p1, '--json']).stdout)
  assert.deepEqual([freed.task && freed.task.slug, freed.strandedWip], ['enviar', undefined])
})

test('--here nombra lo que no puede ubicar y no lista lo propio ni lo ya cerrado', () => {
  const at = bench('away-left')
  // Una reserva publicada sin machine, como las de antes del caso.
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  const file = path.join(at.a, 'people/ana/claims/cobrar.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^machine: .*\n/m, ''))
  commitAll(at.a, 'reserva sin machine')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, ANA2).status, 0)
  const here = as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here'])
  assert.equal(here.status, 0, here.stderr)
  assert.doesNotMatch(here.stdout, /ninguna reserva/)
  assert.match(here.stdout, /^⚠ hay reservas publicadas de ana\.cobros que no se pueden ubicar\. La lista es de lo /m)
  assert.match(here.stdout, / cobrar \(r1\) no dice desde qué máquina se reservó, porque es de antes de que la /)

  // La propia de esta máquina, después de un ida y vuelta, no es «de otra máquina».
  const back = bench('away-roundtrip')
  assert.equal(as(ANA1, back.one, ['claim', back.p1, 'cobrar']).status, 0)
  assert.equal(sync(back.two, ANA2).status, 0)
  assert.equal(as(ANA2, back.two, ['claim', back.p2, 'ana.cobros', '--here']).status, 0)
  const home = as(ANA1, back.one, ['claim', back.p1, 'ana.cobros', '--here'])
  assert.equal(home.status, 0, home.stderr)
  assert.match(home.stdout, /^= ninguna reserva publicada de ana\.cobros quedó en otra máquina/m, 'la suya no se lista')

  // La que cerró quien revisa (caso 601) ya no reserva nada, aunque el archivo siga.
  const reviewed = bench('away-reviewed')
  assert.equal(as(ANA1, reviewed.one, ['claim', reviewed.p1, 'cobrar']).status, 0)
  const sent = as(ANA1, reviewed.one, ['review', reviewed.p1, 'cobrar', '--pr', 'https://example.com/pr/1'])
  assert.equal(sent.status, 0, sent.stderr)
  assert.equal(sync(reviewed.two, OTHER).status, 0)
  const closed = as(OTHER, reviewed.two, ['done', reviewed.p2, 'cobrar', '--fields', reviewed.fields, '--reviewer'])
  assert.equal(closed.status, 0, closed.stderr)
  assert.equal(git(reviewed.remote, 'show', 'tasks:done/cobrar.md').status, 0, 'el cierre salió')
  assert.equal(sync(reviewed.two, ANA2).status, 0)
  assert.equal(fs.existsSync(path.join(reviewed.b, 'people/ana/claims/cobrar.md')), true, 'la reserva sigue')
  const moved = as(ANA2, reviewed.two, ['claim', reviewed.p2, 'ana.cobros', '--here'])
  assert.equal(moved.status, 0, moved.stderr)
  assert.match(moved.stdout, /^= ninguna reserva publicada de ana\.cobros quedó en otra máquina/m, 'la cerrada no')
  // Y en m1 esa reserva cerrada no la deja varada: context le ofrece otra tarea libre.
  assert.equal(sync(reviewed.one, ANA1).status, 0)
  assert.equal(fs.existsSync(path.join(reviewed.a, 'people/ana/claims/cobrar.md')), true, 'la reserva sigue en m1')
  write(reviewed.a, 'teams/pagos/backlog/ana.envios.md', milestoneText('ana.envios', ['enviar']).replace('order: 1',
    'order: 2'))
  const offered = as(ANA1, reviewed.one, ['context', reviewed.p1]).stdout
  assert.match(offered, /^TASK {3}enviar /m, 'la cerrada no deja a m1 sin cola')
})

test('con un reclamo sin machine, la línea WIP no inventa que es de otra máquina', () => {
  const at = bench('away-wip-legacy')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  const claim = path.join(at.a, 'claims', 'ana.cobros.md')
  fs.writeFileSync(claim, fs.readFileSync(claim, 'utf8').replace(/^machine: .*\n/m, ''))
  commitAll(at.a, 'reclamo del 592')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  fs.writeFileSync(path.join(at.p1, 'wip', 'r1.md'), '---\ntask: cobrar\nphase: Build\nstatus: ACTIVE\n'
    + 'started: 2026-11-29\n---\n\n## Plan\n1. [ ] Paso\n')
  const text = as(ANA1, at.one, ['context', at.p1]).stdout
  assert.match(text, /^WIP {4}wip\/r1\.md apunta a cobrar, del hito ana\.cobros, que se trabaja desde una máquina /m)
  assert.match(text, /desde una máquina que el reclamo no dice: pasá el hito a ésta/)
  assert.doesNotMatch(text, /se trabaja desde otra máquina/)
})
