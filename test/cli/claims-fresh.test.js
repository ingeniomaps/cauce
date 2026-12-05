'use strict'

// Caso 641: los comandos que deciden sobre un reclamo integran el árbol antes de leerlo. Sin eso, la máquina de antes
// que no corrió `sync` después de un `--here` seguía reservando y cerrando tareas del hito. Dos máquinas de ana y una
// de beto sobre el mismo remoto.

const { run } = require('../support/environment')
const { WHO, git, write, sync, commitAll, ok, machines } = require('../support/tasks-bench')
const ST = require('../../engine/cli/tasks-state')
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
const task = (slug, rest = '') => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ ${rest}(service: api)\n`
const milestoneText = (id, owner, tasks) => `---\norder: 1\nowner: ${owner}\n---\n\n## Hito ${id} — ${id}\n\n`
  + tasks.join('')

function bench(label) {
  const at = machines(label, 'sidecar', { people: TEAM })
  write(at.a, 'teams/pagos/backlog/ana.cobros.md',
    milestoneText('ana.cobros', 'ana', [task('cobrar'), task('reembolsar'), task('anular')]))
  write(at.a, 'teams/pagos/backlog/beto.envios.md',
    milestoneText('beto.envios', 'beto', [task('enviar', '(depende: cobrar) ')]))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, ANA2).status, 0)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, fields, p1: path.join(at.one, 'planning'), p2: path.join(at.two, 'planning') }
}
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const idOf = (ops) => JSON.parse(fs.readFileSync(path.join(ops, 'ops.config.local.json'), 'utf8')).machine
const AWAY = (slug, id) => new RegExp(`^${slug} es del hito ana\\.cobros, que reclamaste desde la máquina ${id}: `)
const remoteHas = (remote, rel) => git(remote, 'cat-file', '-e', `tasks:${rel}`).status === 0

// La máquina de antes reservó `cobrar`, la otra se llevó el hito con `--here`, y la de antes no corrió `sync`.
function moved(label) {
  const at = bench(label)
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  assert.equal(sync(at.two, ANA2).status, 0)
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here']).status, 0)
  // Su árbol local todavía dice que el hito es de ella.
  assert.match(fs.readFileSync(path.join(at.a, 'claims/ana.cobros.md'), 'utf8'), new RegExp(`machine: ${idOf(at.one)}`))
  return { ...at, m2: idOf(at.two) }
}

// Cada comando en su banco: el primero que integra dejaría al día el árbol de los que siguen.
test('después de un --here, la máquina de antes no reserva, no cierra ni prepara la rama sin correr sync', () => {
  const claimed = moved('fresh-away-claim')
  const reserved = as({ ...ANA1, CAUCE_RUNNER: 'r3' }, claimed.one, ['claim', claimed.p1, 'reembolsar'])
  assert.equal(reserved.status, 1, reserved.stdout)
  assert.match(reserved.stderr, AWAY('reembolsar', claimed.m2))
  assert.equal(fs.existsSync(path.join(claimed.a, 'people/ana/claims/reembolsar.md')), false, 'no reservó')

  const done = moved('fresh-away-done')
  const closed = as(ANA1, done.one, ['done', done.p1, 'cobrar', '--fields', done.fields])
  assert.equal(closed.status, 1, closed.stdout)
  assert.match(closed.stderr, AWAY('cobrar', done.m2))
  assert.equal(fs.existsSync(path.join(done.a, 'done/cobrar.md')), false, 'no cerró')
  assert.equal(sync(done.one, ANA1).status, 0)
  assert.equal(remoteHas(done.remote, 'done/cobrar.md'), false, 'nada de la máquina de antes llegó al remoto')

  const tree = moved('fresh-away-worktree')
  const prepared = as(ANA1, tree.one, ['worktree', tree.p1, 'cobrar'])
  assert.equal(prepared.status, 1, prepared.stdout)
  assert.match(prepared.stderr, AWAY('cobrar', tree.m2))
})

test('claim ve la dependencia que otra persona acaba de cerrar, sin un sync previo', () => {
  const at = bench('fresh-dependency')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  assert.equal(as(OTHER, at.two, ['claim', at.p2, 'beto.envios']).status, 0)
  const early = as(OTHER, at.two, ['claim', at.p2, 'enviar'])
  assert.equal(early.status, 1, early.stdout)
  assert.match(early.stderr, /^enviar depende de cobrar, que todavía no está en DONE\.$/m)
  // Ana cierra y sale en el momento, porque beto espera. Beto no integra a mano.
  const closed = as(ANA1, at.one, ['done', at.p1, 'cobrar', '--fields', at.fields])
  assert.equal(closed.status, 0, closed.stderr)
  assert.equal(remoteHas(at.remote, 'done/cobrar.md'), true)
  const taken = as(OTHER, at.two, ['claim', at.p2, 'enviar'])
  assert.equal(taken.status, 0, taken.stderr)
  assert.match(taken.stdout, /^✓ enviar tomada por beto$/m)
})

test('quien lidera sin integrar ve el reclamo que otra persona publicó, y la negativa lo nombra', () => {
  const at = bench('fresh-release')
  assert.equal(as(OTHER, at.two, ['claim', at.p2, 'ana.cobros']).status, 0)
  // La máquina de ana no integró: en su disco el hito está libre.
  assert.equal(fs.existsSync(path.join(at.a, 'claims/ana.cobros.md')), false)
  const refused = as(ANA1, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(refused.status, 1, refused.stdout + refused.stderr)
  assert.match(refused.stderr, /^ana\.cobros lo tiene beto desde \d{4}-\d{2}-\d{2}: /m)
  assert.doesNotMatch(refused.stderr, /no está reclamado por nadie/)
})

test('sin red deciden con el árbol local y lo dicen, una sola vez', () => {
  const at = bench('fresh-offline')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  try {
    const offline = as(ANA1, at.one, ['claim', at.p1, 'cobrar'])
    assert.equal(offline.status, 0, offline.stderr)
    assert.match(offline.stderr, /^⚠ no se pudo integrar \(.+\): se decide con el árbol de tareas de esta máquina$/m)
    assert.equal(fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')), true)
    const closed = as(ANA1, at.one, ['done', at.p1, 'cobrar', '--fields', at.fields])
    assert.equal(closed.status, 0, closed.stderr)
    assert.equal((closed.stderr.match(/no se pudo integrar/g) || []).length, 1, 'el aviso sale una vez')
  } finally { fs.renameSync(away, at.remote) }
})

// Caso 644: `ops evidence` lee la misma vista que `context`, así que encuentra el cierre que vive en el árbol.
test('ops evidence encuentra la entrada cerrada en el árbol de tareas, y dice la que no existe', () => {
  const at = bench('fresh-evidence')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  assert.equal(as(ANA1, at.one, ['done', at.p1, 'cobrar', '--fields', at.fields]).status, 0)
  assert.equal(fs.existsSync(path.join(at.a, 'done/cobrar.md')), true)
  assert.equal(fs.existsSync(path.join(at.p1, 'done/cobrar.md')), false, 'no está en el done/ de ops')
  const seen = as(ANA1, at.one, ['evidence', at.p1, '--task', 'cobrar'])
  assert.equal(seen.status, 0, seen.stderr)
  assert.match(seen.stdout, /^TAREA {2}cobrar$/m)
  const latest = as(ANA1, at.one, ['evidence', at.p1])
  assert.equal(latest.status, 0, latest.stderr)
  assert.match(latest.stdout, /^TAREA {2}cobrar$/m)
  const missing = as(ANA1, at.one, ['evidence', at.p1, '--task', 'anular'])
  assert.equal(missing.status, 2)
  assert.match(missing.stderr, /^DONE no tiene la entrada anular$/m)
})

// Caso 640: lo menor que dejó la prueba de punta a punta del modo de tareas.
const config = (ops, change) => {
  const file = path.join(ops, 'ops.config.json')
  fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8'))), null, 2))
  ok(ops, 'commit', '-q', '-am', 'configuración')
}

test('una hora de cierre que no es HH:MM la dice sync, y el cierre queda a las 17:00', () => {
  const at = bench('fresh-bad-closing')
  config(at.one, (one) => ({ ...one, tasks: { ...one.tasks, closing: '25:99' } }))
  const synced = as(ANA1, at.one, ['tasks', 'sync', at.one])
  assert.equal(synced.status, 0, synced.stderr)
  assert.match(synced.stderr, /^⚠ tasks\.closing de ops\.config\.json no es una hora HH:MM: el cierre del día es a /m)
  assert.match(synced.stderr, /el cierre del día es a las 17:00$/m)
  assert.equal(ST.closingOf({ closing: '25:99' }), '17:00', 'la hora que vale es la de siempre')
  assert.equal(ST.closingOf({ closing: '09:30' }), '09:30')
  config(at.one, (one) => ({ ...one, tasks: { ...one.tasks, closing: '09:30' } }))
  assert.doesNotMatch(as(ANA1, at.one, ['tasks', 'sync', at.one]).stderr, /tasks\.closing/)
})

test('una clave tasks que no es un objeto no se lee como que falta', () => {
  const at = bench('fresh-bad-key')
  config(at.one, (one) => ({ ...one, tasks: 'x' }))
  for (const verb of ['sync', 'init']) {
    const refused = as(ANA1, at.one, ['tasks', verb, at.one])
    assert.equal(refused.status, 1, verb)
    assert.match(refused.stderr, /la clave tasks de ops\.config\.json no es un objeto con repo y branch$/m, verb)
    assert.doesNotMatch(refused.stderr, /falta la clave/, verb)
  }
})

test('sin saber quién sos, claim dice por qué no leyó el árbol, y check no repite el error del registro', () => {
  const at = bench('fresh-nobody')
  const nobody = { CAUCE_OWNER: 'zoe@example.com', CAUCE_RUNNER: 'z1' }
  const refused = as(nobody, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(refused.status, 2, refused.stdout)
  assert.match(refused.stderr, /^cobrar no está en BACKLOG: sólo se toma trabajo ya promovido\. El árbol de tareas no /)
  assert.match(refused.stderr, / El árbol de tareas no se leyó: /)
  assert.match(refused.stderr, /zoe@example\.com/)
  fs.writeFileSync(path.join(at.one, 'organization', 'people.json'), '{ roto')
  const checked = as(ANA1, at.one, ['check', at.p1])
  assert.notEqual(checked.status, 0)
  const lines = (checked.stdout + checked.stderr).split('\n').filter((line) => /people\.json/.test(line))
  assert.equal(new Set(lines).size, lines.length, lines.join('\n'))
  assert.ok(lines.length >= 1)
})
