'use strict'

// La vista compuesta (el plan de equipos grandes, sección 6): con la clave `tasks`, la cola, lo hecho, las acciones
// humanas y las reservas salen de ops y del árbol de tareas —lo propio, cada equipo, lo global, `done/` y lo
// archivado—; sin la clave, cada lector devuelve exactamente lo de siempre.

const { tempRoot, run, discard, mountTaskTree } = require('../support/environment')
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

// Un hito compartido lleva en `owner` la clave de su prefijo, que `check` exige (caso 589).
const owner = (slug) => (slug.includes('.') ? `owner: ${slug.split('.')[0]}\n` : '')
const milestone = (slug, tasks, order = 1) => `---\norder: ${order}\n${owner(slug)}---\n\n## Hito ${slug} — ${slug}\n\n`
  + tasks.map((one) => `- [ ] **${one}** [lite] — ${one}. _Aceptación: anda._ (service: app)`).join('\n') + '\n'
const doneEntry = (slug) => `- [x] **${slug}** — ${slug}\n  acept: anda.\n  fecha: 2026-11-20\n  lane: express\n`
  + '  done: hecho\n  qa: se miró\n  tests: n/a — prueba sin repositorio\n  commit: n/a — prueba sin repositorio\n'
  + '  owner: ana\n'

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
  mountTaskTree(tree, 'https://example.com/acme-ops.git')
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
  // Desde el caso 618 una reserva de un hito compartido ocupa sólo si su hito es de quien la hizo, desde esta máquina.
  const here = require('../../engine/config/machine').machine(path.resolve(planning, '..'), { create: true }).id
  write(path.join(tree, 'claims', 'ana.cobros.md'),
    `---\nmilestone: ana.cobros\nowner: ana\nstarted: 2026-11-24\nmachine: ${here}\n---\n`)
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

test('la clave work pide launch, una lista no vacía con el programa y sus argumentos', () => {
  const { validateOpsConfig } = require('../../engine/config/validate')
  const base = { project: 'x', mode: 'sidecar', workspaceRoots: [{ name: 'app', path: '../app' }] }
  const errors = (work) => validateOpsConfig({ ...base, work }).filter((one) => one.includes('work'))
  assert.deepEqual(errors({ launch: ['claude', '-p', '--output-format', 'json'] }), [])
  assert.deepEqual(errors('claude -p'), ['ops.config.json: work debe ser un objeto con launch'])
  assert.deepEqual(errors({ launch: 'claude -p', shell: true }), [
    'ops.config.json: work.shell no está permitido',
    'ops.config.json: work.launch debe ser una lista no vacía con el programa y sus argumentos',
  ])
  assert.equal(errors({ launch: [] }).length, 1)
  // Las vueltas por encendido (caso 778): un entero, sin forma de decir «sin límite».
  assert.deepEqual(errors({ launch: ['claude'], rounds: 40 }), [])
  for (const rounds of [0, -1, 2.5, '40', null]) {
    assert.deepEqual(errors({ launch: ['claude'], rounds }),
      ['ops.config.json: work.rounds debe ser un entero mayor que 0'], JSON.stringify(rounds))
  }
  // El marcador del pedido (caso 760): uno, y no en lugar del programa.
  assert.deepEqual(errors({ launch: ['claude', '-p', '{prompt}', '--allowedTools', 'Read'] }), [])
  const once = ['ops.config.json: work.launch lleva {prompt} a lo sumo una vez y nunca como programa']
  assert.deepEqual(errors({ launch: ['claude', '{prompt}', '{prompt}'] }), once)
  assert.deepEqual(errors({ launch: ['{prompt}', 'claude'] }), once)
})

test('context ofrece la tarea de un hito compartido libre, y la de uno que reclamó otra persona sale tomada', () => {
  const { planning, tree } = instance('view-context')
  const offered = JSON.parse(run(['context', planning, '--json'], undefined, ANA).stdout)
  assert.equal(offered.task.slug, 'tarea-ops')
  assert.equal(offered.shared, undefined, 'las compartidas ya no se apartan')
  write(path.join(planning, 'done', 'tarea-ops.md'), doneEntry('tarea-ops'))
  const next = JSON.parse(run(['context', planning, '--json'], undefined, ANA).stdout)
  assert.deepEqual(next.blockedTasks, ['tarea-ana-2'], 'la propia se ofrece, y la frena su acción humana')
  assert.equal(next.task.slug, 'tarea-pagos')
  assert.equal(next.task.claimsMilestone, 'ana.cobros', 'tomarla reclama el hito')
  write(path.join(tree, 'claims', 'ana.cobros.md'),
    '---\nmilestone: ana.cobros\nowner: beto\nstarted: 2026-11-20\n---\n')
  const held = JSON.parse(run(['context', planning, '--json', '--hito', 'ana.cobros'], undefined, ANA).stdout)
  assert.equal(held.task, null)
  assert.deepEqual(held.taken.map((one) => `${one.slug} ${one.owner}`), ['tarea-pagos beto'])
  const mounted = run(['worktree', planning, 'tarea-pagos'], undefined, ANA)
  assert.equal(mounted.status, 1)
  assert.match(mounted.stderr, /tarea-pagos es del hito ana\.cobros \(teams\/pagos\), que tiene beto desde 2026-11-20/)
  const off = instance('view-context-off', { tasks: false })
  assert.equal(JSON.parse(run(['context', off.planning, '--json'], undefined, ANA).stdout).shared, undefined)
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

// La salida sin la clave, tomada con el motor de `32656791`, antes del caso 623.
const HUMAN_BEFORE = '| Tarea | Estado | Origen | Acción concreta y condición de desbloqueo | Dónde |\n'
  + '|---|---|---|---|---|\n'
  + '| tarea-ops | pendiente | Ready | Una acción en ops. | human/de-ops.md |\n'
const HUMAN_JSON_BEFORE = '[{"task":"tarea-ops","state":"pendiente","origin":"Ready","action":"Una acción en ops.",'
  + '"file":"human/de-ops.md"}]\n'
const INBOX_BEFORE = 'Deuda (0)\nIdeas (1)\n  - **de-ops** — Una idea en ops.\n    inbox/ideas/de-ops.md\n'
  + 'Propuestas (0)\nLecciones (0)\n'
const INBOX_JSON_BEFORE = '{"deuda":[],"ideas":[{"name":"de-ops","text":"**de-ops** — Una idea en ops.",'
  + '"file":"inbox/ideas/de-ops.md"}],"propuestas":[],"lecciones":[],"skipped":0}\n'
const CONTEXT_INBOX_BEFORE = '{"deuda":[],"ideas":["de-ops"],"propuestas":[],"lecciones":[]}'

// Lo que el caso 623 agrega a la vista de `instance`: una acción de un equipo propio, una idea propia, la misma
// idea por nombre en global, y lo de beto, que ana no lee.
function seeded(label, options) {
  const made = instance(label, options)
  write(path.join(made.planning, 'human', 'de-ops.md'),
    '---\ntask: tarea-ops\nstatus: pendiente\norigin: Ready\n---\n\nUna acción en ops.\n')
  write(path.join(made.planning, 'inbox', 'ideas', 'de-ops.md'), '- **de-ops** — Una idea en ops.\n')
  write(path.join(made.tree, 'teams', 'pagos', 'human', 'ana.permiso.md'),
    '---\ntask: cobrar\nstatus: pendiente\norigin: Ready\n---\n\nDarle a ana acceso a la cuenta de pagos.\n')
  write(path.join(made.tree, 'people', 'beto', 'human', 'suya.md'),
    '---\ntask: tarea-beto\nstatus: pendiente\norigin: Ready\n---\n\nDe beto.\n')
  write(path.join(made.tree, 'people', 'ana', 'inbox', 'ideas', 'de-arbol.md'),
    '- **de-arbol** — Una idea del árbol.\n')
  write(path.join(made.tree, 'global', 'inbox', 'ideas', 'ana.de-ops.md'), '- **de-ops** — La misma, en global.\n')
  write(path.join(made.tree, 'people', 'beto', 'inbox', 'ideas', 'ajena.md'), '- **ajena** — De beto.\n')
  return made
}

test('ops human lista la acción de teams/pagos/human/ con su alcance, la de ops sigue y la de beto no', () => {
  const { planning } = seeded('view-human')
  const listed = JSON.parse(run(['human', planning, '--json'], undefined, ANA).stdout)
  assert.deepEqual(listed.map((one) => `${one.scope} ${one.task} ${one.file}`), [
    'ops tarea-ops human/de-ops.md',
    'people/ana tarea-ana-2 people/ana/human/cuenta.md',
    'teams/pagos cobrar teams/pagos/human/ana.permiso.md',
  ])
  const table = run(['human', planning], undefined, ANA).stdout
  assert.match(table, /\| Dónde \| Alcance \|\n\|---\|---\|---\|---\|---\|---\|\n/)
  const teamRow = /\| cobrar \| pendiente \| Ready \| .* \| teams\/pagos\/human\/ana\.permiso\.md \| teams\/pagos \|$/m
  assert.match(table, teamRow)
  assert.doesNotMatch(table, /tarea-beto/)
})

test('ops inbox lista la idea del árbol con su alcance, y la de otra persona no', () => {
  const { planning } = seeded('view-inbox')
  const listed = JSON.parse(run(['inbox', planning, '--json'], undefined, ANA).stdout)
  assert.deepEqual(listed.ideas.map((one) => `${one.scope} ${one.name} ${one.file}`), [
    'ops de-ops inbox/ideas/de-ops.md',
    'people/ana de-arbol people/ana/inbox/ideas/de-arbol.md',
    'global de-ops global/inbox/ideas/ana.de-ops.md',
  ])
  assert.equal(listed.skipped, 0)
  const shown = run(['inbox', planning], undefined, ANA).stdout
  assert.match(shown, /^Ideas \(3\)\n/m)
  assert.match(shown, / {4}people\/ana\/inbox\/ideas\/de-arbol\.md \(people\/ana\)\n/)
  assert.doesNotMatch(shown, /ajena/)
})

test('el inbox de context --json trae la idea del árbol, una vez por nombre', () => {
  const { planning } = seeded('view-context-inbox')
  const { inbox } = JSON.parse(run(['context', planning, '--json'], undefined, ANA).stdout)
  assert.deepEqual(inbox, { deuda: [], ideas: ['de-ops', 'de-arbol'], propuestas: [], lecciones: [] })
})

test('sin la clave tasks, human, inbox y el inbox de context salen como antes del caso 623', () => {
  const { planning } = seeded('view-listings-off', { tasks: false })
  const out = (...args) => run([...args.slice(0, 1), planning, ...args.slice(1)], undefined, ANA).stdout
  for (const command of ['human', 'inbox']) assert.equal(run([command, planning], undefined, ANA).stderr, '', command)
  assert.equal(out('human'), HUMAN_BEFORE)
  assert.equal(out('human', '--json'), HUMAN_JSON_BEFORE)
  assert.equal(out('inbox'), INBOX_BEFORE)
  assert.equal(out('inbox', '--json'), INBOX_JSON_BEFORE)
  assert.equal(JSON.stringify(JSON.parse(out('context', '--json')).inbox), CONTEXT_INBOX_BEFORE)
})

test('con la clave y el árbol sin leer, human e inbox avisan por stderr que sólo se leyó ops', () => {
  const { planning, tree } = seeded('view-unread')
  const stranger = { CAUCE_OWNER: 'zoe@example.com' }
  for (const command of ['human', 'inbox']) {
    const shown = run([command, planning], undefined, stranger)
    assert.match(shown.stderr, /«zoe@example\.com» no está en organization\/people\.json/, command)
    assert.match(shown.stderr, /sólo se leyó ops: lo del árbol no está en esta lista/, command)
  }
  discard(tree)
  fs.rmSync(path.join(planning, 'human', 'de-ops.md'))
  fs.rmSync(path.join(planning, 'inbox', 'ideas', 'de-ops.md'))
  const human = run(['human', planning], undefined, ANA)
  assert.match(human.stdout, /^= no hay acciones humanas registradas/)
  assert.match(human.stderr, /el árbol no está en .*\n! sólo se leyó ops/)
  const inbox = run(['inbox', planning, '--json'], undefined, ANA)
  assert.match(inbox.stderr, /sólo se leyó ops/)
  assert.equal(JSON.parse(inbox.stdout).tree, undefined, 'sin árbol leído no hay raíz que nombrar')
})

test('con el árbol leído, inbox y human nombran su raíz una vez', () => {
  const { planning } = seeded('view-tree-root')
  const dir = withEnv(ANA, () => V.of(planning).tree.dir)
  const line = `Las rutas que no son de ops son relativas a la raíz del árbol, ${dir}`
  for (const command of ['inbox', 'human']) {
    const shown = run([command, planning], undefined, ANA)
    assert.equal(shown.stdout.split(line).length - 1, 1, command)
    assert.equal(shown.stderr, '', command)
  }
  assert.equal(JSON.parse(run(['inbox', planning, '--json'], undefined, ANA).stdout).tree, dir)
})
