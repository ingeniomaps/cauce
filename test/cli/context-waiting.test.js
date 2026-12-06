'use strict'

// Caso 635: `ops context` resume, al final, lo que espera sin reclamar en cada equipo de la persona y en lo global, y
// nombra lo que más tiempo lleva esperando. Desde cuándo espera un hito es la fecha del commit que creó su archivo en
// el árbol (decisión 1), así que el banco fecha esos commits con `GIT_COMMITTER_DATE`.

const { run } = require('../support/environment')
const { WHO, ok, write, machines } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const PEOPLE = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const PLAIN = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const as = (person, ops, args) => run(args, ops, { ...WHO, ...person })
const milestone = (id, tasks) => `---\norder: 1\nowner: beto\n---\n\n## Hito ${id} — ${id}\n\n${tasks
  .map((one) => `- [ ] **${one}** [lite] — Hace ${one}. _Aceptación: anda._ (service: api)\n`).join('')}`

// Cada hito en su propio commit, con la fecha que se le pide: es la que `context` lee como «desde cuándo espera».
function publish(at, rel, text, date) {
  write(at.a, rel, text)
  ok(at.a, 'add', '--', rel)
  const committed = spawnSync('git', ['-C', at.a, 'commit', '-q', '-m', `hito ${rel}`], { encoding: 'utf8',
    env: { ...process.env, ...WHO, GIT_AUTHOR_DATE: `${date}T10:00:00`, GIT_COMMITTER_DATE: `${date}T10:00:00` } })
  assert.equal(committed.status, 0, committed.stderr)
}

function bench(label, mode) {
  const at = machines(label, mode, { people: PEOPLE })
  publish(at, 'teams/pagos/backlog/beto.cobros.md', milestone('beto.cobros', ['cobrar', 'reembolsar']), '2026-11-20')
  publish(at, 'teams/pagos/backlog/beto.viejo.md', milestone('beto.viejo', ['migrar']), '2026-11-01')
  publish(at, 'global/backlog/beto.release.md', milestone('beto.release', ['etiquetar']), '2026-11-15')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  for (const [ops, who] of [[at.one, ANA], [at.two, PLAIN]]) {
    assert.equal(as(who, ops, ['tasks', 'sync', ops]).status, 0)
  }
  return { ...at, p1: path.join(at.one, 'planning'), p2: path.join(at.two, 'planning') }
}

test('context resume lo que espera en el equipo y en lo global, con el que más tiempo lleva', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`waiting-${mode}`, mode)
    const shown = as(ANA, at.one, ['context', at.p1])
    assert.equal(shown.status, 0, shown.stderr)
    assert.match(shown.stdout, new RegExp('^WAITING teams/pagos: 2 hitos, 3 tareas sin reclamar — el que más espera, '
      + 'beto\\.viejo, desde 2026-11-01$', 'm'), mode)
    assert.match(shown.stdout, new RegExp('^WAITING global: 1 hito, 1 tarea sin reclamar — el que más espera, '
      + 'beto\\.release, desde 2026-11-15$', 'm'), mode)
    const json = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
    assert.deepEqual(json.waitingScopes, [
      { scope: 'teams/pagos', milestones: 2, tasks: 3, oldest: { id: 'beto.viejo', since: '2026-11-01' } },
      { scope: 'global', milestones: 1, tasks: 1, oldest: { id: 'beto.release', since: '2026-11-15' } },
    ], mode)
  }
})

test('un hito reclamado no espera, y su alcance sin nada más que esperar no se nombra', () => {
  const at = bench('waiting-claimed', 'sidecar')
  assert.equal(as(PLAIN, at.two, ['claim', at.p2, 'beto.viejo']).status, 0)
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0)
  const json = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
  assert.deepEqual(json.waitingScopes.find((one) => one.scope === 'teams/pagos'),
    { scope: 'teams/pagos', milestones: 1, tasks: 2, oldest: { id: 'beto.cobros', since: '2026-11-20' } })
  assert.equal(as(PLAIN, at.two, ['claim', at.p2, 'beto.cobros']).status, 0)
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0)
  const after = as(ANA, at.one, ['context', at.p1])
  assert.doesNotMatch(after.stdout, /^WAITING teams\/pagos/m)
  assert.match(after.stdout, /^WAITING global:/m)
})

// Un hito con un nombre fuera de ASCII también tiene fecha: git cita esas rutas si no se le pide lo contrario.
test('el hito con una ñ en el nombre cuenta con su fecha', () => {
  const at = bench('waiting-ascii', 'sidecar')
  publish(at, 'teams/pagos/backlog/beto.diseño.md', milestone('beto.diseño', ['dibujar']), '2026-10-20')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0)
  const json = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
  assert.deepEqual(json.waitingScopes.find((one) => one.scope === 'teams/pagos').oldest,
    { id: 'beto.diseño', since: '2026-10-20' })
})

// Un hito con todas sus tareas cerradas no espera nada, aunque nadie lo haya reclamado.
test('un hito sin tareas pendientes no espera', () => {
  const at = bench('waiting-closed', 'sidecar')
  const entry = '- [x] **migrar** — Hace migrar.\n  acept: migra.\n  fecha: 2026-11-25\n  owner: beto\n'
  publish(at, 'done/migrar.md', entry, '2026-11-25')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0)
  const json = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
  assert.deepEqual(json.waitingScopes.find((one) => one.scope === 'teams/pagos'),
    { scope: 'teams/pagos', milestones: 1, tasks: 2, oldest: { id: 'beto.cobros', since: '2026-11-20' } })
})
