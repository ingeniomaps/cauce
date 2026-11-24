'use strict'

// La vista compuesta (el plan de equipos grandes, sección 6): con la clave `tasks`, la cola, lo hecho, las acciones
// humanas y las reservas salen de ops y del árbol de tareas —lo propio, cada equipo, lo global, `done/` y lo
// archivado—; sin la clave, cada lector devuelve exactamente lo de siempre.

const { tempRoot, run, discard } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const V = require('../../engine/planning/view')
const ST = require('../../engine/planning/state')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')
const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }

const REGISTRY = {
  people: {
    ana: { ids: ['ana@example.com'], teams: ['pagos'] },
    beto: { ids: ['beto@example.com'], teams: ['envios'] },
  },
  leads: { global: ['beto'] },
}

const milestone = (slug, tasks, order = 1) => `---\norder: ${order}\n---\n\n## Hito ${slug} — ${slug}\n\n`
  + tasks.map((one) => `- [ ] **${one}** [lite] — ${one}. _Aceptación: anda._ (service: app)`).join('\n') + '\n'
const doneEntry = (slug) => `## ${slug}\n\n- [x] **${slug}**\n  - fecha: 2026-11-20\n  - done: hecho\n`

// Una instancia sidecar en git, con el árbol montado al lado como dice la convención (`<repo>-tasks`).
function instance(label, { tasks = true } = {}) {
  const base = tempRoot(label)
  const ops = path.join(base, 'acme-ops')
  for (const dir of ['planning', 'organization', 'integrations']) {
    fs.cpSync(path.join(TEMPLATE, dir), path.join(ops, dir), { recursive: true })
  }
  const config = JSON.parse(fs.readFileSync(path.join(TEMPLATE, 'ops.config.json'), 'utf8'))
  if (tasks) config.tasks = { repo: 'https://example.com/acme-ops.git', branch: 'tasks' }
  fs.writeFileSync(path.join(ops, 'ops.config.json'), JSON.stringify(config, null, 2))
  write(path.join(ops, 'organization', 'people.json'), JSON.stringify(REGISTRY))
  write(path.join(ops, 'planning', 'backlog', 'de-ops.md'), milestone('de-ops', ['tarea-ops']))
  git(ops, 'init', '-q', '-b', 'main')
  const tree = `${ops}-tasks`
  write(path.join(tree, 'people', 'ana', 'backlog', 'propio.md'), milestone('propio', ['tarea-ana', 'tarea-ana-2']))
  write(path.join(tree, 'people', 'beto', 'backlog', 'ajeno.md'), milestone('ajeno', ['tarea-beto']))
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'ana.cobros.md'), milestone('ana.cobros', ['tarea-pagos']))
  write(path.join(tree, 'teams', 'envios', 'backlog', 'beto.rutas.md'), milestone('beto.rutas', ['tarea-envios']))
  write(path.join(tree, 'global', 'backlog', 'beto.plataforma.md'), milestone('beto.plataforma', ['tarea-global']))
  write(path.join(tree, 'done', 'tarea-ana.md'), doneEntry('tarea-ana'))
  write(path.join(tree, 'archive', '2026-11-01', 'done', 'tarea-global.md'), doneEntry('tarea-global'))
  write(path.join(tree, 'people', 'ana', 'human', 'cuenta.md'),
    '---\ntask: tarea-ana-2\nstatus: pendiente\norigin: Ready\n---\n\nAbrir la cuenta.\n')
  return { ops, planning: path.join(ops, 'planning'), tree }
}

const ANA = { CAUCE_OWNER: 'ana@example.com' }
const withEnv = (values, fn) => {
  const before = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]))
  Object.assign(process.env, values)
  try { return fn() } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('con árbol, la cola es ops, lo propio, los equipos propios y lo global; lo ajeno no se ve', () => {
  const { planning } = instance('view-queue')
  withEnv(ANA, () => {
    const view = V.of(planning)
    assert.deepEqual(V.errors(view), [])
    assert.deepEqual(view.tree.me.teams, ['pagos'])
    const state = ST.snapshot(planning)
    assert.deepEqual(state.milestones.map((one) => `${one.scope}:${one.slug}`),
      ['ops:de-ops', 'people/ana:propio', 'teams/pagos:ana.cobros', 'global:beto.plataforma'])
    assert.ok(!state.queued.has('tarea-beto') && !state.queued.has('tarea-envios'), 'lo de otra persona y otro equipo')
    // Lo hecho es la unión: el `done/` del árbol y el archivado cuentan igual que el de ops.
    assert.ok(state.done.set.has('tarea-ana') && state.done.set.has('tarea-global'))
    assert.deepEqual(state.done.duplicates, [])
    const next = ST.currentTask(state, ST.pendingHumanActions(planning), 'r1')
    assert.equal(next.task.slug, 'tarea-ops', 'ops primero, en el orden de siempre')
    assert.deepEqual(next.skipped, ['tarea-ana-2'], 'la acción humana del árbol bloquea su tarea')
  })
})

test('la reserva de una tarea vive en la carpeta de la persona y la cola la lee como propia', () => {
  const { planning, tree } = instance('view-claims')
  write(path.join(tree, 'people', 'ana', 'claims', 'tarea-pagos.md'),
    '---\ntask: tarea-pagos\nowner: ana\nrunner: r1\nstarted: 2026-11-24\nservice: app\n---\n')
  withEnv(ANA, () => {
    const state = ST.snapshot(planning)
    assert.deepEqual(state.claims.map((one) => `${one.scope}:${one.slug}`), ['people/ana:tarea-pagos'])
    const next = ST.currentTask(state, [], 'r1')
    assert.equal(next.task.slug, 'tarea-pagos', 'lo reservado va antes que lo libre')
    assert.equal(next.claimed, true)
    assert.equal(ST.currentTask(state, [], 'r2').task.slug, 'tarea-ops', 'otro runner no la recibe')
  })
})

test('la clave tasks pide repo y rama, y una hora de cierre con forma de hora', () => {
  const { validateOpsConfig } = require('../../engine/config/validate')
  const base = { project: 'x', mode: 'sidecar', workspaceRoots: [{ name: 'app', path: '../app' }] }
  const errors = (tasks) => validateOpsConfig({ ...base, tasks }).filter((one) => one.includes('tasks'))
  assert.deepEqual(errors({ repo: 'r', branch: 'tasks', closing: '18:30' }), [])
  assert.deepEqual(errors('tasks'), ['ops.config.json: tasks debe ser un objeto con repo y branch'])
  assert.deepEqual(errors({ repo: 'r', closing: '25:00', path: '/x' }), [
    'ops.config.json: tasks.path no está permitido',
    'ops.config.json: tasks.branch debe ser un string no vacío',
    'ops.config.json: tasks.closing debe ser una hora HH:MM',
  ])
})

test('reclamar o cerrar una tarea del árbol se niega sin escribir nada en ops', () => {
  const { planning } = instance('view-writes')
  const before = fs.readdirSync(path.join(planning, 'done')).sort()
  for (const args of [['claim', planning, 'tarea-pagos'], ['done', planning, 'tarea-ana-2']]) {
    const refused = run(args, undefined, ANA)
    assert.equal(refused.status, 1, `${args[0]}: ${refused.stderr}`)
    assert.match(refused.stderr, /es del árbol de tareas \((teams\/pagos|people\/ana)\), y esta versión sólo lo lee/)
  }
  assert.deepEqual(fs.readdirSync(path.join(planning, 'done')).sort(), before)
  assert.deepEqual(fs.readdirSync(path.join(planning, 'claims')).filter((one) => one !== 'README.md'), [])
})

test('context no ofrece lo que claim no puede tomar: las tareas del árbol se cuentan y no se dan', () => {
  const { planning } = instance('view-context')
  const offered = JSON.parse(run(['context', planning, '--json'], undefined, ANA).stdout)
  assert.equal(offered.task.slug, 'tarea-ops')
  assert.deepEqual(offered.fromTree, ['tarea-ana-2', 'tarea-pagos'], 'sólo lo pendiente')
  write(path.join(planning, 'done', 'tarea-ops.md'), doneEntry('tarea-ops'))
  const empty = run(['context', planning], undefined, ANA)
  assert.match(empty.stdout, /TASK {3}\(sin tarea disponible\)/)
  assert.match(empty.stdout, /TREE {3}2 tarea\(s\) del árbol de tareas: esta versión las lee y no las ofrece/)
  const named = run(['context', planning, '--hito', 'propio'], undefined, ANA)
  assert.equal(named.status, 1)
  assert.match(named.stderr, /propio es del árbol de tareas \(people\/ana\)/)
  const mounted = run(['worktree', planning, 'tarea-pagos'], undefined, ANA)
  assert.equal(mounted.status, 1)
  assert.match(mounted.stderr, /tarea-pagos es del árbol de tareas \(teams\/pagos\)/)
  const off = instance('view-context-off', { tasks: false })
  assert.equal(JSON.parse(run(['context', off.planning, '--json'], undefined, ANA).stdout).fromTree, undefined)
})

test('una entrada consolidada, en ops y en el árbol, cuenta una vez', () => {
  const { planning } = instance('view-consolidated')
  write(path.join(planning, 'done', 'tarea-ana.md'), doneEntry('tarea-ana'))
  withEnv(ANA, () => {
    const done = V.done(V.of(planning))
    assert.deepEqual(done.entries.filter((one) => one.slug === 'tarea-ana').map((one) => one.scope), ['ops'])
  })
})

test('sin la clave tasks, cada lector devuelve lo de siempre y el árbol no se lee', () => {
  const { planning } = instance('view-off', { tasks: false })
  withEnv(ANA, () => {
    const view = V.of(planning)
    assert.equal(view.tree, null)
    const P = require('../../engine/planning/parser')
    const C = require('../../engine/planning/claims')
    const HA = require('../../engine/planning/human-actions')
    assert.deepEqual(V.claims(view), C.read(planning))
    assert.deepEqual(V.inbox(view), P.readInbox(planning))
    assert.deepEqual(V.human(view), HA.read(planning))
    assert.deepEqual(V.done(view), P.readDone(planning))
    assert.equal(ST.hasTasks(planning), true, 'la cola de ops sola')
    const state = ST.snapshot(planning)
    assert.deepEqual(state.milestones.map((one) => one.slug), ['de-ops'])
    assert.ok(state.milestones.every((one) => !('base' in one) && !('scope' in one)), 'sin campos nuevos')
    assert.equal(state.done.entries.length, 0)
  })
})

test('check frena lo que impide leer el árbol, y ops lines no lo lista como línea', () => {
  const { ops, planning, tree } = instance('view-check')
  const ok = run(['check', planning], undefined, ANA)
  assert.equal(ok.status, 0, ok.stderr)

  const stranger = run(['check', planning], undefined, { CAUCE_OWNER: 'zoe@example.com' })
  assert.equal(stranger.status, 1)
  assert.match(stranger.stderr, /✗ modo de tareas: «zoe@example\.com» no está en organization\/people\.json/)

  fs.rmSync(path.join(ops, 'organization', 'people.json'))
  const unregistered = run(['check', planning], undefined, ANA)
  assert.match(unregistered.stderr, /✗ modo de tareas sin organization\/people\.json/)
  write(path.join(ops, 'organization', 'people.json'), JSON.stringify(REGISTRY))

  // Montado como worktree de ops, con la rama huérfana: `ops lines` lo dejaría como una línea sin planning.
  discard(tree)
  git(ops, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init')
  const added = git(ops, 'worktree', 'add', '-q', '--orphan', '-b', 'tasks', tree)
  assert.equal(added.status, 0, added.stderr)
  const listed = JSON.parse(run(['lines', ops, '--json'], undefined, ANA).stdout)
  assert.deepEqual(listed.trees.map((one) => one.branch), ['main'])
  const LN = require('../../engine/planning/lines')
  for (const from of [ops, planning]) {
    assert.deepEqual(LN.worktrees(from).map((one) => one.branch), ['main'], `desde ${path.basename(from)}`)
  }

  fs.writeFileSync(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../otro-lado' }))
  const moved = run(['check', planning], undefined, ANA)
  assert.match(moved.stderr, /✗ modo de tareas: el árbol no está en .*otro-lado \(ops\.config\.local\.json\)/)
  assert.doesNotMatch(moved.stderr, /tasksPath no rige/)
})
