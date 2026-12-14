'use strict'

// Caso 619: `ops offboard` pasa lo de una persona que se fue a otra, suelta sus reclamos, reasigna las `for:` y
// archiva su carpeta, en un commit que sale en el momento, y arma la rama que lleva a ops lo que dejó cerrado. Con el
// banco de `tasks-bench.js`: ana dejó todo en la primera máquina; carla, que lidera pagos, y beto corren en la segunda.
// La baja se declara en el registro de la máquina de carla, como la deja el PR.

const { run } = require('../support/environment')
const { WHO, git, ok, write, commitAll, machines, status } = require('../support/tasks-bench')
const { FIELDS } = require('../support/consolidate-bench')
const PE = require('../../engine/planning/people')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const PEOPLE = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] }, carla: { ids: ['carla@example.com'], teams: ['pagos'] } },
leads: { pagos: ['carla'] } }
const PLAIN = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const LEAD = { CAUCE_OWNER: 'carla@example.com', CAUCE_RUNNER: 'c1' }
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const said = (result) => `${result.stdout}\n${result.stderr}`
const milestone = (id, tasks) => `---\norder: 1\n---\n\n## Hito ${id} — ${id}\n\n${tasks
  .map((one) => `- [ ] **${one}** [lite] — Hace ${one}. _Aceptación: anda._ (service: api)\n`).join('')}`
const action = (task, to, urgent = false) => `---\ntask: ${task}\nstatus: pendiente\norigin: manual\nfor: ${to}\n`
  + `${urgent ? 'urgent: true\n' : ''}---\nHacer ${task}.\n`
const SEED = {
  'people/ana/backlog/propio.md': milestone('propio', ['sumar', 'restar']).replace('order: 1', 'order: 1\nowner: ana'),
  'people/ana/inbox/ideas/idea.md': '- **idea** — Una idea.\n',
  'people/ana/notes/0123456789ab.md': 'nota\n',
  'teams/pagos/inbox/ideas/ana.idea-equipo.md': '- **idea-equipo** — Otra.\n',
  'teams/pagos/human/ana.pedido.md': action('pedir', 'beto', true),
  'teams/pagos/human/beto.revisar.md': action('revisar', 'ana'),
  'teams/pagos/backlog/ana.cobros.md': milestone('cobros', ['cobrar']),
  'claims/ana.cobros.md': '---\nmilestone: ana.cobros\nowner: ana\nstarted: 2026-11-20\n---\n\nReclamado.\n',
  'done/hecha.md': '- [x] **hecha** — Hecha.\n  fecha: 2026-11-20\n  owner: ana\n',
}

function bench(label, { mode = 'sidecar', left = true, extra = {} } = {}) {
  const at = machines(label, mode, { people: PEOPLE })
  for (const [rel, text] of Object.entries({ ...SEED, ...extra })) write(at.a, rel, text)
  commitAll(at.a, 'lo de ana')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  if (left) {
    const file = path.join(at.two, 'organization', 'people.json')
    const registry = JSON.parse(fs.readFileSync(file, 'utf8'))
    registry.people.ana.left = '2026-11-30'
    fs.writeFileSync(file, JSON.stringify(registry, null, 2))
    ok(at.two, 'commit', '-q', '-am', 'ana se fue')
  }
  assert.equal(as(LEAD, at.two, ['tasks', 'sync', at.two]).status, 0)
  return at
}
const head = (at) => git(at.remote, 'rev-parse', 'tasks').stdout.trim()
const shown = (at, rel) => git(at.remote, 'show', `tasks:${rel}`)
const onOrigin = (at) => git(at.remote, 'ls-tree', '-r', '--name-only', 'tasks').stdout.trim().split('\n')

test('sin left en el registro, offboard se niega y no escribe nada', () => {
  const at = bench('offboard-no-left', { left: false })
  const before = head(at)
  const refused = as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /no dice people\.ana\.left: la baja se declara ahí, por PR en ops/)
  assert.equal(head(at), before)
  assert.deepEqual(status(at.b), [])
})

test('beto, que no lidera, no puede; y --to tiene que ser otra persona que siga', () => {
  const at = bench('offboard-not-lead')
  const before = head(at)
  const refused = as(PLAIN, at.two, ['offboard', at.two, 'ana', '--to', 'beto'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /la corre quien lidera uno de sus equipos \(pagos\) o lo global, y beto no/)
  for (const to of ['ana', 'nadie']) {
    assert.match(as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', to]).stderr, /--to .* tiene que ser otra/)
  }
  assert.equal(head(at), before)
  assert.deepEqual(status(at.b), [])
})

test('con un cambio local sin publicar en lo que toca, se niega y no lo pisa', () => {
  const at = bench('offboard-dirty')
  const file = path.join(at.b, 'teams/pagos/human/beto.revisar.md')
  fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}Con una nota local.\n`)
  const refused = as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /cambios sin publicar en lo que la baja toca \(teams\/pagos\/human\/beto\.revisar\.md\)/)
  assert.match(fs.readFileSync(file, 'utf8'), /Con una nota local\.\n$/)
})

test('si el push se rechaza, la baja deja el disco como estaba y ningún commit local', () => {
  const at = bench('offboard-rejected')
  const before = head(at)
  const disk = fs.readFileSync(path.join(at.b, 'people/ana/backlog/propio.md'), 'utf8')
  // El remoto rechaza todo push: la integración sale bien y la publicación no.
  const hook = path.join(at.remote, 'hooks', 'pre-receive')
  fs.writeFileSync(hook, '#!/bin/sh\necho rechazado >&2\nexit 1\n', { mode: 0o755 })
  const refused = as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto'])
  fs.rmSync(hook)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /la baja no se publicó y el árbol quedó como estaba/)
  assert.equal(head(at), before)
  assert.equal(git(at.b, 'rev-parse', 'HEAD').stdout.trim(), before, 'sin commit local')
  assert.deepEqual(status(at.b), [])
  assert.equal(fs.readFileSync(path.join(at.b, 'people/ana/backlog/propio.md'), 'utf8'), disk)
  assert.ok(!fs.existsSync(path.join(at.b, 'people/beto/backlog/propio.md')))
})

test('con people/beto/backlog/propio.md ya existente, se niega y lo nombra', () => {
  const at = bench('offboard-collision', { extra: { 'people/beto/backlog/propio.md': milestone('propio', ['otra']) } })
  const before = head(at)
  const refused = as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /beto ya tiene people\/beto\/backlog\/propio\.md: renombrá uno de los dos/)
  assert.equal(head(at), before)
  assert.deepEqual(status(at.b), [])
})

test('la baja: lo de ana pasa a beto con los mismos slugs, las for: se reasignan y people/ana/ se archiva', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`offboard-${mode}`, { mode })
    const done = as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto'])
    assert.equal(done.status, 0, `${mode}: ${said(done)}`)
    assert.equal(git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim(), 'offboard ana → beto (carla)')
    const there = onOrigin(at)
    assert.ok(!there.some((rel) => rel.startsWith('people/ana/')), `${mode}: people/ana/ ya no está`)
    assert.ok(!fs.existsSync(path.join(at.b, 'people/ana')), `${mode}: tampoco en disco`)
    const day = (there.find((rel) => rel.startsWith('archive/')) || '').split('/')[1]
    assert.match(day, /^\d{4}-\d{2}-\d{2}$/, mode)
    assert.ok(there.includes(`archive/${day}/people/ana/notes/0123456789ab.md`), mode)
    for (const rel of ['people/beto/backlog/propio.md', 'people/beto/inbox/ideas/idea.md',
      'teams/pagos/inbox/ideas/beto.idea-equipo.md', 'teams/pagos/human/beto.pedido.md']) {
      assert.ok(there.includes(rel), `${mode}: ${rel}`)
    }
    assert.ok(!there.includes('claims/ana.cobros.md'), `${mode}: el reclamo de ana se soltó`)
    assert.match(shown(at, 'people/beto/backlog/propio.md').stdout, /^owner: beto$/m, `${mode}: el hito dice su dueño`)
    assert.match(shown(at, 'teams/pagos/human/beto.revisar.md').stdout, /^for: beto$/m, mode)
    const moved = shown(at, 'teams/pagos/human/beto.pedido.md').stdout
    assert.match(moved, /^for: beto$/m, mode)
    assert.doesNotMatch(moved, /^urgent:/m, `${mode}: una urgente para uno mismo no bloquea a nadie`)
    assert.equal(as(PLAIN, at.two, ['tasks', 'sync', at.two]).status, 0, mode)
    const offered = JSON.parse(as(PLAIN, at.two, ['context', path.join(at.two, 'planning'), '--json', '--hito',
      'propio']).stdout)
    assert.equal(offered.task.slug, 'sumar', mode)
    const check = as(PLAIN, at.two, ['check', path.join(at.two, 'planning')])
    assert.equal(check.status, 0, `${mode}: ${said(check)}`)
    assert.match(done.stdout, /rama consolidate\/carla\/offboard-ana armada sobre origin\/main/, mode)
    assert.equal(git(at.two, 'show', 'consolidate/carla/offboard-ana:planning/done/hecha.md').stdout,
      SEED['done/hecha.md'], mode)
    const again = as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto'])
    assert.equal(again.status, 0, `${mode}: ${said(again)}`)
    assert.match(again.stdout, /^= no quedaba nada de ana en el árbol de tareas que mover$/m, mode)
    assert.match(again.stdout, /ya estaba armada así/, mode)
  }
})

test('después del merge en ops, quien lidera marca consolidated lo de ana, con left, y deja de listarse', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`offboard-mark-${mode}`, { mode })
    assert.equal(as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto']).status, 0, mode)
    // Lo que hace el merge del PR: la rama de la baja pasa a ser el main de ops.
    ok(at.two, 'push', '-q', 'origin', 'consolidate/carla/offboard-ana:main')
    const synced = as(LEAD, at.two, ['tasks', 'sync', at.two, '--now'])
    assert.equal(synced.status, 0, `${mode}: ${said(synced)}`)
    const there = onOrigin(at)
    assert.ok(!there.includes('done/hecha.md'), `${mode}: ya no está en done/`)
    const archived = there.find((rel) => /^archive\/[^/]+\/done\/hecha\.md$/.test(rel))
    assert.ok(archived, mode)
    assert.match(shown(at, archived).stdout, /^ {2}status: consolidated$/m, mode)
  }
})

test('quien lidera no marca lo de alguien sin left, aunque ops ya lo tenga', () => {
  const at = bench('offboard-mark-not-left', { extra: { 'done/de-beto.md': '- [x] **de-beto** — Hecha.\n  fecha: '
    + '2026-11-20\n  owner: beto\n' } })
  assert.equal(as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto']).status, 0)
  // El main de ops ya tiene la entrada de beto, con su owner: si quien lidera la marcara, escribiría done/ ajeno sin
  // baja.
  write(at.two, 'planning/done/de-beto.md', SEED['done/hecha.md'].replace(/hecha/g, 'de-beto').replace('ana', 'beto'))
  commitAll(at.two, 'de beto en ops')
  ok(at.two, 'push', '-q', 'origin', 'HEAD:main')
  assert.equal(as(LEAD, at.two, ['tasks', 'sync', at.two, '--now']).status, 0)
  assert.ok(onOrigin(at).includes('done/de-beto.md'))
  assert.doesNotMatch(shown(at, 'done/de-beto.md').stdout, /status:/)
  // Y en disco tampoco: publishable la dejaría afuera, pero quedaría movida en esta máquina, a nombre de nadie.
  assert.doesNotMatch(fs.readFileSync(path.join(at.b, 'done/de-beto.md'), 'utf8'), /status:/)
  assert.deepEqual(status(at.b), [])
})

test('people.<clave>.left es una fecha AAAA-MM-DD, y sin left el registro se lee como siempre', () => {
  const registry = (left) => ({ people: { ana: { teams: ['pagos'], ...(left === undefined ? {} : { left }) } } })
  assert.deepEqual(PE.errors(registry()), [])
  assert.deepEqual(PE.errors(registry('2026-11-30')), [])
  assert.deepEqual(PE.errors(registry('ayer')), ['organization/people.json: people.ana.left tiene que ser una fecha '
    + 'AAAA-MM-DD'])
  assert.deepEqual([...PE.departed(registry('2026-11-30'))], [['ana', ['pagos']]])
  assert.deepEqual([...PE.departed(registry())], [])
})

// Caso 708: quien recibe el hito queda con lo que cerró quien se fue en su hito. Después del merge de la baja, `check`
// lo ve cerrado, pendiente de archivar, y `consolidate` lo saltea porque ops ya lo tiene a nombre de quien lo cerró.
const entry = (slug) => `- [x] **${slug}** — ${slug}\n  acept: anda.\n  fecha: 2026-11-20\n  lane: express\n`
  + '  done: hecho\n  qa: se miró\n  tests: n/a — prueba sin repositorio\n  commit: n/a — prueba sin repositorio\n'
  + '  owner: ana\n'
const heir = (label) => bench(label, { extra: { 'done/hecha.md': entry('hecha'), 'done/sumar.md': entry('sumar') } })
const closeSecond = (at) => {
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  assert.equal(as(PLAIN, at.two, ['claim', path.join(at.two, 'planning'), 'restar']).status, 0)
  const closed = as(PLAIN, at.two, ['done', path.join(at.two, 'planning'), 'restar', '--fields', fields])
  assert.equal(closed.status, 0, said(closed))
}

test('después del merge de la baja, quien recibe el hito pasa check y lo consolida', () => {
  const at = heir('offboard-heir')
  const off = as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto'])
  assert.equal(off.status, 0, said(off))
  assert.match(shown(at, 'people/beto/backlog/propio.md').stdout, /^from: ana$/m, 'el hito dice de quién venía')
  ok(at.two, 'push', '-q', 'origin', 'consolidate/carla/offboard-ana:main')
  ok(at.two, 'merge', '-q', '--no-ff', '-m', 'merge', 'consolidate/carla/offboard-ana')
  assert.equal(as(LEAD, at.two, ['tasks', 'sync', at.two, '--now']).status, 0)
  const planning = path.join(at.two, 'planning')
  const checked = as(PLAIN, at.two, ['check', planning])
  assert.equal(checked.status, 0, said(checked))
  assert.match(said(checked), /propio\.md: sumar está en su hito y en done\/sumar\.md: cerrada, pendiente de archivar/)
  assert.doesNotMatch(said(checked), /renombrala|nace hecha/)
  closeSecond(at)
  const done = as(PLAIN, at.two, ['tasks', 'consolidate', at.two, 'propio'])
  assert.equal(done.status, 0, said(done))
  assert.match(done.stdout, /rama consolidate\/beto\/propio armada sobre origin\/main .*: 1 entrada de done\//)
})

// Si el PR de la baja todavía no se mergeó, o no se mergea, quien recibe el hito lleva también lo que cerró quien se
// fue, con su `owner`, como en un hito compartido que cambió de manos.
test('antes del merge de la baja, quien recibe el hito lo consolida con lo que cerró quien se fue', () => {
  const at = heir('offboard-heir-early')
  assert.equal(as(LEAD, at.two, ['offboard', at.two, 'ana', '--to', 'beto']).status, 0)
  closeSecond(at)
  const done = as(PLAIN, at.two, ['tasks', 'consolidate', at.two, 'propio'])
  assert.equal(done.status, 0, said(done))
  assert.match(done.stdout, /rama consolidate\/beto\/propio armada sobre origin\/main .*: 2 entradas de done\//)
  assert.match(git(at.two, 'show', 'consolidate/beto/propio:planning/done/sumar.md').stdout, /^ {2}owner: ana$/m)
})
