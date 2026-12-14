'use strict'

// `check` sobre el árbol de tareas (caso 589): recorre el árbol entero y reparte por dueño. Lo propio roto frena con
// `✗` y exit 1; lo de otra persona sale como un aviso por dueño y no frena, ni a `check` ni a `planning-drift`. Va
// fuera del temporal del sistema, como `tree-boundary.test.js`, con el árbol montado como repositorio en su rama.

const { outsideTempRoot, opsConfig, run, linkEngine, mountTaskTree, discard } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execute } = require('../../engine/hooks/run')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
const ANA = { CAUCE_OWNER: 'ana@example.com' }
const OTHER = { CAUCE_OWNER: 'beto@example.com' }
const BROKEN = (slug) => `- [ ] **${slug}** [lite] — Sin aceptación. (service: api)\n`
const GOOD = (slug) => `- [ ] **${slug}** [lite] — Hace. _Aceptación: anda._ (service: api)\n`
const milestone = (slug, body, owner = '') => `---\norder: 10\n${owner ? `owner: ${owner}\n` : ''}---\n\n`
  + `## Hito ${slug} — ${slug}\n\n${body}`
const done = (slug, owner) => `- [x] **${slug}** — ${slug}\n  acept: anda.\n  fecha: 2026-11-27\n  lane: express\n`
  + '  done: hecho\n  qa: se miró\n  tests: n/a — prueba sin repositorio\n  commit: n/a — prueba sin repositorio\n'
  + `${owner ? `  owner: ${owner}\n` : ''}`

function instance(label) {
  const root = outsideTempRoot(label)
  const ops = path.join(root, 'acme-ops')
  const planning = path.join(ops, 'planning')
  for (const dir of ['planning', 'integrations', 'organization']) {
    fs.cpSync(path.join(TEMPLATE, dir), path.join(ops, dir), { recursive: true })
  }
  write(path.join(ops, 'ops.config.json'),
    JSON.stringify({ ...opsConfig(), tasks: { repo: 'https://example.com/acme-ops.git', branch: 'tasks' } }))
  write(path.join(ops, 'organization', 'people.json'), JSON.stringify({ people: {
    ana: { ids: ['ana@example.com'], teams: ['pagos'] }, beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }))
  write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../acme-ops-tasks' }))
  const tree = path.join(root, 'acme-ops-tasks')
  write(path.join(tree, 'people', 'ana', 'backlog', 'propio.md'), milestone('propio', GOOD('ordenar')))
  mountTaskTree(tree, 'https://example.com/acme-ops.git')
  return { ops, planning, tree }
}

const check = (planning, who) => {
  const result = run(['check', planning], undefined, who)
  return { status: result.status, said: `${result.stdout}${result.stderr}` }
}
const lines = (said, mark) => said.split('\n').filter((one) => one.startsWith(mark))

test('el hito roto de otra persona avisa con su dueño y no frena; el mismo, para su dueño, frena', () => {
  const { planning, tree } = instance('tree-check-foreign')
  assert.equal(check(planning, ANA).status, 0, 'la base pasa')
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.cobros.md'),
    milestone('beto.cobros', BROKEN('cobrar'), 'beto'))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.deepEqual(lines(ana.said, '⚠ beto'), ['⚠ beto: teams/pagos/backlog/beto.cobros.md — BACKLOG cobrar: falta '
    + 'aceptación explícita o criterio heredado'])
  assert.deepEqual(lines(ana.said, '✗'), [])
  const other = check(planning, OTHER)
  assert.equal(other.status, 1, other.said)
  assert.deepEqual(lines(other.said, '✗'), ['✗ teams/pagos/backlog/beto.cobros.md — BACKLOG cobrar: falta aceptación '
    + 'explícita o criterio heredado'])
})

test('el hito propio roto frena a su dueño y es aviso para el resto', () => {
  const { planning, tree } = instance('tree-check-own')
  write(path.join(tree, 'people', 'ana', 'backlog', 'roto.md'), milestone('roto', BROKEN('pulir'), 'ana'))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 1, ana.said)
  assert.match(ana.said, /✗ people\/ana\/backlog\/roto\.md — BACKLOG pulir: falta aceptación explícita/)
  const other = check(planning, OTHER)
  assert.equal(other.status, 0, other.said)
  assert.match(other.said, /⚠ ana: people\/ana\/backlog\/roto\.md — BACKLOG pulir/)
})

// La vista de ana no lee `people/beto/`: un validador que recorriera la vista no lo vería.
test('lo roto en la carpeta de otra persona, que la vista no lee, también sale como su aviso', () => {
  const { planning, tree } = instance('tree-check-unseen')
  write(path.join(tree, 'people', 'beto', 'backlog', 'roto.md'), milestone('roto', BROKEN('pulir')))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.match(ana.said, /⚠ beto: people\/beto\/backlog\/roto\.md — BACKLOG pulir: falta aceptación/)
  assert.equal(check(planning, OTHER).status, 1)
})

test('un archivo por hito con su nombre, owner y la clave adelante en lo compartido', () => {
  const { planning, tree } = instance('tree-check-shape')
  const backlog = (scope, name) => path.join(tree, scope, 'backlog', name)
  write(backlog('people/ana', 'nombre-mal.md'), milestone('otro', GOOD('otra')))
  write(backlog('people/ana', 'ajeno.md'), milestone('ajeno', GOOD('mia'), 'beto'))
  write(backlog('teams/pagos', 'ana.sin-owner.md'), milestone('ana.sin-owner', GOOD('sin-owner')))
  write(backlog('teams/pagos', 'ana.otro-owner.md'), milestone('ana.otro-owner', GOOD('otro-owner'), 'beto'))
  write(backlog('teams/pagos', 'dos.md'), `${milestone('uno', GOOD('t-uno'))}\n## Hito dos — Dos\n\n${GOOD('t-dos')}`)
  write(backlog('people/ana', 'punto.md'), milestone('ana.punto', GOOD('t-punto')))
  for (const [who, status] of [[ANA, 1], [OTHER, 1]]) {
    const { status: got, said } = check(planning, who)
    assert.equal(got, status, said)
    // Sin la clave adelante no tiene dueño: es error para cualquiera que corra `check`.
    assert.match(said, /✗ teams\/pagos\/backlog\/dos\.md: en un alcance compartido el nombre lleva adelante la clave/)
    assert.match(said, /✗ teams\/pagos\/backlog\/dos\.md: tiene que tener un solo hito, ## Hito dos — <Título>/)
  }
  const ana = check(planning, ANA).said
  assert.match(ana, /✗ people\/ana\/backlog\/nombre-mal\.md: tiene que tener un solo hito, ## Hito nombre-mal/)
  assert.match(ana, /✗ people\/ana\/backlog\/ajeno\.md: owner «beto» no es ana, la carpeta donde vive/)
  assert.match(ana, /✗ teams\/pagos\/backlog\/ana\.sin-owner\.md: falta owner en el frontmatter/)
  assert.match(ana, /✗ teams\/pagos\/backlog\/ana\.otro-owner\.md: owner «beto» no es ana, la clave del nombre/)
  // El id con la clave adelante vale sólo en lo compartido.
  assert.match(ana, /✗ people\/ana\/backlog\/punto\.md — hito con slug inválido: ana\.punto/)
  assert.doesNotMatch(ana, /hito con slug inválido: ana\.(sin|otro)/)
  // Sin owner en su carpeta no es error (decisión 1): `propio.md` de la base tampoco lo trae.
  assert.doesNotMatch(ana, /nombre-mal\.md: (falta )?owner/)
  const other = check(planning, OTHER).said
  assert.equal(lines(other, '⚠ ana').length, 1, other)
  assert.match(other, /⚠ ana: .* \(y \d+ más suyo\(s\) en el árbol de tareas\)/)
})

test('el árbol no lleva agregados; sin la clave en ops siguen valiendo', () => {
  const { planning, tree } = instance('tree-check-aggregates')
  write(path.join(tree, 'INBOX.md'), '# Inbox\n')
  write(path.join(tree, 'teams', 'pagos', 'HUMAN_ACTIONS.md'), '# Acciones\n')
  write(path.join(tree, 'people', 'ana', 'BACKLOG.md'), '# Backlog\n')
  const ana = check(planning, ANA)
  assert.equal(ana.status, 1)
  assert.match(ana.said, /✗ INBOX\.md: el árbol de tareas no lleva INBOX\.md; ese agregado se genera al leer/)
  assert.match(ana.said, /✗ teams\/pagos\/HUMAN_ACTIONS\.md: el árbol de tareas no lleva HUMAN_ACTIONS\.md/)
  assert.match(ana.said, /✗ people\/ana\/BACKLOG\.md: el árbol de tareas no lleva BACKLOG\.md/)
  const other = check(planning, OTHER)
  assert.match(other.said, /✗ INBOX\.md: el árbol/)
  assert.match(other.said, /⚠ ana: people\/ana\/BACKLOG\.md/)
  // Los de ops son los de siempre: el molde los trae y `check` los exige.
  for (const one of ['INBOX.md', 'HUMAN_ACTIONS.md', 'BACKLOG.md']) assert.ok(fs.existsSync(path.join(planning, one)))
  assert.doesNotMatch(ana.said, /planning\/(INBOX|HUMAN_ACTIONS|BACKLOG)\.md/)
  // Sin la clave el árbol no se lee: lo mismo en disco no dice nada.
  write(path.join(planning, '..', 'ops.config.json'), JSON.stringify(opsConfig()))
  const off = check(planning, ANA)
  assert.equal(off.status, 0, off.said)
  assert.doesNotMatch(off.said, /árbol de tareas/)
})

test('inbox, human, claims y done: una cosa por archivo, con dueño y el formato de ops', () => {
  const { planning, tree } = instance('tree-check-entries')
  write(path.join(tree, 'teams', 'pagos', 'inbox', 'ideas', 'ana.algo.md'), '- **algo** — una idea.\n')
  write(path.join(tree, 'teams', 'pagos', 'inbox', 'ideas', 'ana.dos.md'), '- **dos** — una.\n- **tres** — otra.\n')
  write(path.join(tree, 'people', 'ana', 'inbox', 'ideas', 'otra.md'), '- **distinta** — no se llama así.\n')
  write(path.join(tree, 'teams', 'pagos', 'human', 'ana.cuenta.md'), '---\ntask: ordenar\nstatus: pendiente\n'
    + 'status: resuelta\norigin: Ready\n---\n\nAbrir la cuenta.\n')
  write(path.join(tree, 'claims', 'beto.cobros.md'), '---\nmilestone: beto.cobros\nstarted: 2026-11-20\nmachine: m1\n'
    + '---\n')
  write(path.join(tree, 'done', 'suelta.md'), done('suelta', ''))
  write(path.join(tree, 'done', 'ordenar.md'), `${done('ordenar', 'ana')}${done('otra-mas', 'ana')}`)
  const ana = check(planning, ANA)
  assert.equal(ana.status, 1)
  // El prefijo de lo compartido no pide renombrar; en la carpeta propia el nombre sigue siendo el de la entrada.
  assert.doesNotMatch(ana.said, /ana\.algo\.md: la entrada se llama/)
  assert.match(ana.said, /⚠ people\/ana\/inbox\/ideas\/otra\.md: la entrada se llama \*\*distinta\*\*; renombrá/)
  assert.match(ana.said, /✗ teams\/pagos\/inbox\/ideas\/ana\.dos\.md: tiene 2 entradas; va una por archivo/)
  assert.match(ana.said, /✗ teams\/pagos\/human\/ana\.cuenta\.md: `status` está dos veces; dejá uno/)
  assert.match(ana.said, /✗ claims\/beto\.cobros\.md: falta owner, la clave de quien lo tomó/)
  assert.match(ana.said, /✗ done\/suelta\.md: falta owner, la clave de quien tiene el hito/)
  assert.match(ana.said, /✗ done\/ordenar\.md: tiene 2 entradas; va una por archivo/)
  assert.doesNotMatch(ana.said, /✗ done\/suelta\.md suelta: falta/, 'el formato de la entrada es el de ops')
  const other = check(planning, OTHER)
  assert.match(other.said, /⚠ ana: /)
  assert.match(other.said, /✗ done\/suelta\.md: falta owner/, 'lo de nadie es error para cualquiera')
})

test('una clave que el registro no conoce es aviso, también si lo suyo está sano', () => {
  const { planning, tree } = instance('tree-check-unknown')
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'zoe.x.md'), milestone('zoe.x', GOOD('equis'), 'zoe'))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.deepEqual(lines(ana.said, '⚠ zoe'), ['⚠ zoe: no está en organization/people.json, y el árbol tiene archivos '
    + 'suyos'])
})

test('tres archivos rotos de otra persona dan una sola línea, con el conteo', () => {
  const { planning, tree } = instance('tree-check-one-line')
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.a.md'), milestone('beto.a', BROKEN('xa'), 'beto'))
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.b.md'), milestone('beto.b', BROKEN('xb'), 'beto'))
  write(path.join(tree, 'people', 'beto', 'backlog', 'c.md'), milestone('c', BROKEN('xc')))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.equal(lines(ana.said, '⚠ beto').length, 1, ana.said)
  assert.match(ana.said, /⚠ beto: .* \(y 2 más suyo\(s\) en el árbol de tareas\)/)
  assert.equal(lines(check(planning, OTHER).said, '✗').length, 3)
})

// Decisión 2 del caso: la tarea propia que depende de una ajena rota no vuelve error lo ajeno.
test('lo ajeno roto del que depende algo propio sigue siendo aviso', () => {
  const { planning, tree } = instance('tree-check-depends')
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.cobros.md'),
    milestone('beto.cobros', BROKEN('cobrar'), 'beto'))
  write(path.join(tree, 'people', 'ana', 'backlog', 'propio.md'), milestone('propio',
    '- [ ] **ordenar** [lite] — Ordena. _Aceptación: anda._ (depende: cobrar) (service: api)\n'))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.match(ana.said, /⚠ beto: teams\/pagos\/backlog\/beto\.cobros\.md — BACKLOG cobrar/)
})

test('«está en BACKLOG y DONE»: error para el hito de ops, aviso para el del árbol', () => {
  const { planning, tree } = instance('tree-check-closed')
  write(path.join(tree, 'done', 'ordenar.md'), done('ordenar', 'ana'))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.deepEqual(lines(ana.said, '⚠ people'), ['⚠ people/ana/backlog/propio.md: ordenar está en su hito y en '
    + 'done/ordenar.md: cerrada, pendiente de archivar'])
  assert.doesNotMatch(ana.said, /ordenar: está en BACKLOG y DONE/)
  assert.match(check(planning, OTHER).said, /⚠ ana: people\/ana\/backlog\/propio\.md: ordenar está en su hito/)
  // También lo archivado cuenta como cerrado en el árbol.
  fs.rmSync(path.join(tree, 'done', 'ordenar.md'))
  write(path.join(tree, 'archive', '2026-11-20', 'done', 'ordenar.md'), done('ordenar', 'ana'))
  assert.match(check(planning, ANA).said, /ordenar está en su hito y en done\/ordenar\.md: cerrada, pendiente/)
  write(path.join(planning, 'backlog', 'de-ops.md'), milestone('de-ops', GOOD('cerrada')))
  write(path.join(planning, 'done', 'cerrada.md'), done('cerrada', ''))
  const both = check(planning, ANA)
  assert.equal(both.status, 1)
  assert.deepEqual(lines(both.said, '✗'), ['✗ cerrada: está en BACKLOG y DONE'])
})

// La sección 11 del plan: la sesión con un archivo ajeno roto no frena; con uno propio, sí.
test('planning-drift frena por lo propio y no por lo ajeno, y el consejo de done/ es sólo para lo propio', () => {
  const { ops, tree } = instance('tree-check-drift')
  write(path.join(ops, 'tools', 'ops.js'), fs.readFileSync(path.join(TEMPLATE, 'tools', 'ops.js'), 'utf8'))
  linkEngine(ops)
  const before = { OPS_ROOT: process.env.OPS_ROOT, CAUCE_OWNER: process.env.CAUCE_OWNER }
  const stop = (owner) => {
    process.env.CAUCE_OWNER = owner
    const session = `tree-check-${process.pid}-${Math.random().toString(36).slice(2)}`
    try { execute('planning-drift', { cwd: ops, session_id: session }); return '' } catch (error) {
      return error.message
    } finally { fs.rmSync(path.join(os.tmpdir(), `cauce-drift-${session}`), { force: true }) }
  }
  process.env.OPS_ROOT = ops
  try {
    write(path.join(tree, 'people', 'beto', 'backlog', 'roto.md'), milestone('roto', BROKEN('pulir')))
    write(path.join(tree, 'done', 'de-beto.md'), '- [x] **de-beto** — Sin campos\n  owner: beto\n')
    assert.equal(stop('ana@example.com'), '', 'lo ajeno roto no frena')
    assert.match(stop('beto@example.com'), /quedaron desalineados:[^]*✗ done\/de-beto\.md[^]*se repara sólo/)
    write(path.join(tree, 'people', 'ana', 'backlog', 'roto.md'), milestone('roto-ana', BROKEN('pulir-ana')))
    const ana = stop('ana@example.com')
    assert.match(ana, /quedaron desalineados:[^]*✗ people\/ana\/backlog\/roto\.md/)
    assert.match(ana, /⚠ beto: /)
    assert.doesNotMatch(ana, /se repara sólo/, 'la entrada ajena de done/ no le pide reparar nada')
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

// Caso 604: los nombres son únicos en todo el árbol y contra el `done/` de ops.
test('un slug repetido entre dos personas es aviso para las dos, y no frena a ninguna', () => {
  const { planning, tree } = instance('tree-check-unique')
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.cobros.md'),
    milestone('beto.cobros', GOOD('ordenar'), 'beto'))
  const where = '(people/ana/backlog/propio.md, teams/pagos/backlog/beto.cobros.md)'
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.deepEqual(lines(ana.said, '⚠ people/ana'),
    [`⚠ people/ana/backlog/propio.md — BACKLOG ordenar: repetida en la cola ${where}`])
  assert.deepEqual(lines(ana.said, '⚠ beto'),
    [`⚠ beto: teams/pagos/backlog/beto.cobros.md — BACKLOG ordenar: repetida en la cola ${where}`])
  const other = check(planning, OTHER)
  assert.equal(other.status, 0, other.said)
  assert.deepEqual(lines(other.said, '⚠ teams'),
    [`⚠ teams/pagos/backlog/beto.cobros.md — BACKLOG ordenar: repetida en la cola ${where}`])
  // Un hito con el id de una tarea también choca: el plan (sección 5) hace que `ops claim` reciba los dos.
  discard(path.join(tree, 'teams'))
  write(path.join(tree, 'people', 'beto', 'backlog', 'ordenar.md'), milestone('ordenar', GOOD('acomodar')))
  assert.deepEqual(lines(check(planning, OTHER).said, '⚠ people/beto'), ['⚠ people/beto/backlog/ordenar.md — hito '
    + 'ordenar: repetido en la cola (people/ana/backlog/propio.md, people/beto/backlog/ordenar.md (hito))'])
})

test('un slug repetido entre dos hitos de la misma persona es error suyo y aviso para el resto', () => {
  const { planning, tree } = instance('tree-check-unique-own')
  write(path.join(tree, 'people', 'ana', 'backlog', 'otro.md'), milestone('otro', GOOD('ordenar')))
  const where = '(people/ana/backlog/otro.md, people/ana/backlog/propio.md)'
  const ana = check(planning, ANA)
  assert.equal(ana.status, 1, ana.said)
  assert.deepEqual(lines(ana.said, '✗'), ['otro', 'propio']
    .map((one) => `✗ people/ana/backlog/${one}.md — BACKLOG ordenar: repetida en la cola ${where}`))
  const other = check(planning, OTHER)
  assert.equal(other.status, 0, other.said)
  assert.match(other.said, /⚠ ana: people\/ana\/backlog\/otro\.md — BACKLOG ordenar: repetida en la cola/)
})

// La vista de ana no lee `people/beto/`: una regla que recorriera la vista no vería el repetido.
test('el repetido en la carpeta de otra persona, que la vista no lee, sale en el check propio', () => {
  const { planning, tree } = instance('tree-check-unique-unseen')
  write(path.join(tree, 'people', 'beto', 'backlog', 'otro.md'), milestone('otro', GOOD('ordenar')))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.deepEqual(lines(ana.said, '⚠ beto'), ['⚠ beto: people/beto/backlog/otro.md — BACKLOG ordenar: repetida en la '
    + 'cola (people/ana/backlog/propio.md, people/beto/backlog/otro.md)'])
})

const REUSED = '✗ people/ana/backlog/propio.md — BACKLOG ordenar: ya está cerrada en ops '
  + '(planning/done/ordenar.md) y con ese nombre nace hecha; renombrala'
const PENDING = /⚠ people\/ana\/backlog\/propio\.md: ordenar está en su hito y en done\//

test('el slug consolidado en ops es error para el dueño de la tarea: con él nace hecha', () => {
  const { planning, tree } = instance('tree-check-unique-ops')
  write(path.join(planning, 'done', 'ordenar.md'), done('ordenar', ''))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 1, ana.said)
  assert.deepEqual(lines(ana.said, '✗'), [REUSED])
  assert.match(check(planning, OTHER).said, /⚠ ana: people\/ana\/backlog\/propio\.md — BACKLOG ordenar: ya está /)
  // La entrada del árbol de otra persona es otra tarea, archivada o no: la de ana reusa el nombre y no está pendiente.
  for (const at of [['archive', '2026-11-01', 'done'], ['done']]) {
    write(path.join(tree, ...at, 'ordenar.md'), done('ordenar', 'beto'))
    const other = check(planning, ANA)
    assert.deepEqual(lines(other.said, '✗'), [REUSED], at.join('/'))
    assert.doesNotMatch(other.said, /pendiente de archivar/)
    discard(path.join(tree, at[0]))
  }
  // La de ana, todavía activa en el `done/` del árbol, es la misma tarea consolidada: queda el aviso del 589, sólo.
  write(path.join(tree, 'done', 'ordenar.md'), done('ordenar', 'ana'))
  const active = check(planning, ANA)
  assert.equal(active.status, 0, active.said)
  assert.match(active.said, PENDING)
})

// Caso 616, decisión 4: una máquina del dueño que bajó el `main` de ops antes que su propia entrada del árbol.
test('la consolidada en ops con owner de quien tiene el hito es aviso con las dos salidas; con otro, error', () => {
  const { planning } = instance('tree-check-unique-ops-owner')
  write(path.join(planning, 'done', 'ordenar.md'), done('ordenar', 'ana'))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.deepEqual(lines(ana.said, '⚠ people/ana'), ['⚠ people/ana/backlog/propio.md — BACKLOG ordenar: cerrada en '
    + 'ops por ana: integrá el árbol (ops tasks sync); si es otra tarea, renombrala'])
  assert.doesNotMatch(ana.said, /nace hecha/)
  write(path.join(planning, 'done', 'ordenar.md'), done('ordenar', 'beto'))
  const other = check(planning, ANA)
  assert.equal(other.status, 1, other.said)
  assert.deepEqual(lines(other.said, '✗'), [REUSED])
})

// La entrada se archiva antes que el hito: sigue siendo la misma tarea, cerrada, y no un nombre reusado.
test('la tarea consolidada cuya entrada ya se archivó en el árbol no es un reuso', () => {
  const { planning, tree } = instance('tree-check-unique-archived')
  write(path.join(planning, 'done', 'ordenar.md'), done('ordenar', ''))
  write(path.join(tree, 'archive', '2026-11-01', 'done', 'ordenar.md'), done('ordenar', 'ana'))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.match(ana.said, PENDING)
})

// Caso 708: la baja deja `from: <quien se fue>` en el hito que pasa; lo que esa persona cerró es la misma tarea.
test('la consolidada de quien tuvo el hito antes de una baja no es un reuso; la de otra persona, sí', () => {
  const { planning, tree } = instance('tree-check-unique-from')
  write(path.join(planning, 'done', 'ordenar.md'), done('ordenar', 'beto'))
  write(path.join(tree, 'archive', '2026-11-01', 'done', 'ordenar.md'), done('ordenar', 'beto'))
  const file = path.join(tree, 'people', 'ana', 'backlog', 'propio.md')
  for (const from of ['beto', 'carla, beto']) {
    write(file, milestone('propio', GOOD('ordenar')).replace('order: 10\n', `order: 10\nfrom: ${from}\n`))
    const ana = check(planning, ANA)
    assert.equal(ana.status, 0, `${from}: ${ana.said}`)
    assert.match(ana.said, PENDING, from)
    assert.doesNotMatch(ana.said, /renombrala/, from)
  }
  write(file, milestone('propio', GOOD('ordenar')).replace('order: 10\n', 'order: 10\nfrom: carla\n'))
  assert.deepEqual(lines(check(planning, ANA).said, '✗'), [REUSED], 'from de otra persona: sigue siendo un reuso')
})

// La baja mueve sólo hitos personales: un `from` en uno compartido no cuenta, como en `consolidate`.
test('el from de un hito compartido no cuenta como dueña anterior', () => {
  const { planning, tree } = instance('tree-check-unique-from-shared')
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.cobros.md'),
    milestone('beto.cobros', GOOD('cobrar'), 'beto').replace('order: 10\n', 'order: 10\nfrom: ana\n'))
  write(path.join(tree, 'claims', 'beto.cobros.md'), '---\nmilestone: beto.cobros\nowner: beto\nstarted: 2026-11-20\n'
    + 'machine: m1\n---\n')
  write(path.join(planning, 'done', 'cobrar.md'), done('cobrar', ''))
  write(path.join(tree, 'done', 'cobrar.md'), done('cobrar', 'ana'))
  assert.match(check(planning, OTHER).said, /✗ teams\/pagos\/backlog\/beto\.cobros\.md — BACKLOG cobrar: ya está /)
})

// Fija que el aviso salga por cada nombre de `from` sin `left`, y por ninguno con `left`.
test('check avisa un from que no es una persona con left en el registro', () => {
  const { ops, planning, tree } = instance('tree-check-from-left')
  write(path.join(ops, 'organization', 'people.json'), JSON.stringify({ people: {
    ana: { ids: ['ana@example.com'], teams: ['pagos'] }, beto: { ids: ['beto@example.com'], teams: ['pagos'] },
    carla: { ids: ['carla@example.com'], teams: ['pagos'], left: '2026-11-30' } } }))
  const file = path.join(tree, 'people', 'ana', 'backlog', 'propio.md')
  const warned = (from) => {
    write(file, milestone('propio', GOOD('ordenar')).replace('order: 10\n', `order: 10\nfrom: ${from}\n`))
    const ana = check(planning, ANA)
    assert.equal(ana.status, 0, ana.said)
    return lines(ana.said, '⚠ people/ana').filter((one) => / from «/.test(one))
  }
  assert.deepEqual(warned('carla'), [])
  assert.deepEqual(warned('carla, beto, zoe'), ['beto', 'zoe'].map((name) => `⚠ people/ana/backlog/propio.md: from `
    + `«${name}» no es una persona de organization/people.json con left; lo que cerró cuenta como de este hito: `
    + 'corregilo o sacalo'))
})

// Caso 592: el reclamo de un hito se valida con el suyo, y se reparte por dueño como el resto (caso 589).
test('un reclamo de hito sin milestone o con started ilegible es error para su dueño y aviso para los demás', () => {
  const { planning, tree } = instance('tree-check-milestone-claim')
  const claim = path.join(tree, 'claims', 'ana.cobros.md')
  write(claim, '---\nmilestone: ana.cobros\nowner: ana\nstarted: 2026-11-28\n---\n')
  assert.equal(check(planning, ANA).status, 0, 'el bien escrito pasa')
  write(claim, '---\nowner: ana\nstarted: ayer\n---\n')
  const ana = check(planning, ANA)
  assert.equal(ana.status, 1)
  assert.match(ana.said, /✗ claims\/ana\.cobros\.md: declara milestone "" y el archivo reclama ana\.cobros/)
  assert.match(ana.said, /✗ claims\/ana\.cobros\.md: started debe ser AAAA-MM-DD/)
  const other = check(planning, OTHER)
  assert.equal(other.status, 0, other.said)
  assert.match(other.said, /⚠ ana: claims\/ana\.cobros\.md: declara milestone "" y el archivo reclama ana\.cobros /)
  assert.match(other.said, /\(y 1 más suyo\(s\) en el árbol de tareas\)/)
})

test('la consolidada de un hito compartido es de quien lo reclamó, y no es un reuso', () => {
  const { planning, tree } = instance('tree-check-unique-claimed')
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.cobros.md'),
    milestone('beto.cobros', GOOD('cobrar'), 'beto'))
  const claim = (owner) => `---\nmilestone: beto.cobros\nowner: ${owner}\nstarted: 2026-11-20\nmachine: m1\n---\n`
  write(path.join(tree, 'claims', 'beto.cobros.md'), claim('ana'))
  write(path.join(planning, 'done', 'cobrar.md'), done('cobrar', ''))
  write(path.join(tree, 'done', 'cobrar.md'), done('cobrar', 'ana'))
  const other = check(planning, OTHER)
  assert.equal(other.status, 0, other.said)
  assert.doesNotMatch(other.said, /ya está cerrada en ops/)
  write(path.join(tree, 'claims', 'beto.cobros.md'), claim('beto'))
  assert.match(check(planning, OTHER).said, /✗ teams\/pagos\/backlog\/beto\.cobros\.md — BACKLOG cobrar: ya está /)
})

// Sin la clave el árbol no se lee, y la regla de repetidos de ops sigue mirando sólo `planning/`: lo de antes.
test('sin la clave, el repetido y el consolidado del árbol no dicen nada', () => {
  const { planning, tree } = instance('tree-check-unique-off')
  write(path.join(tree, 'people', 'beto', 'backlog', 'otro.md'), milestone('otro', GOOD('ordenar')))
  write(path.join(planning, 'done', 'ordenar.md'), done('ordenar', ''))
  assert.equal(check(planning, ANA).status, 1, 'con la clave, frena')
  write(path.join(planning, '..', 'ops.config.json'), JSON.stringify(opsConfig()))
  const off = check(planning, ANA)
  assert.equal(off.status, 0, off.said)
  assert.doesNotMatch(off.said, /repetid|ya está cerrada en ops|people\//)
  // Lo mismo que con el árbol vacío: sin la clave, lo que el árbol tenga no cambia la salida.
  discard(path.join(tree, 'people'))
  assert.equal(check(planning, ANA).said, off.said)
})

// Caso 678. Con árbol la cola vive acá, así que el aviso de la tarea full sin superficie también.
test('una tarea full sin superficie en el árbol avisa y no frena', () => {
  const { planning, tree } = instance('tree-check-full')
  write(path.join(tree, 'people', 'ana', 'backlog', 'propio.md'),
    milestone('propio', '- [ ] **migrar** [full] — Migra. _Aceptación: anda._ (service: api)\n'))
  const ana = check(planning, ANA)
  assert.equal(ana.status, 0, ana.said)
  assert.deepEqual(lines(ana.said, '⚠ people/ana'),
    [lines(ana.said, '⚠ ').find((one) => /BACKLOG migrar: es full y no dice qué cruza/.test(one))])
  // De otra persona, lo que la frena encabeza su línea aunque el aviso se lea antes.
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.a.md'),
    milestone('beto.a', '- [ ] **ajena** [full] — Hace. _Aceptación: anda._ (service: api)\n', 'beto'))
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'beto.b.md'), milestone('beto.b', BROKEN('rota'), 'beto'))
  const again = check(planning, ANA)
  assert.equal(again.status, 0, again.said)
  assert.deepEqual(lines(again.said, '⚠ beto'), ['⚠ beto: teams/pagos/backlog/beto.b.md — BACKLOG rota: falta '
    + 'aceptación explícita o criterio heredado (y 1 más suyo(s) en el árbol de tareas)'])
})
