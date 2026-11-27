'use strict'

// Lo que `claim`, `release`, `runners`, `done` y `worktree` escriben y leen cuando la tarea es de un hito propio del
// árbol de tareas (caso 568). Los hitos compartidos siguen sin tomarse.

const { tempRoot, run, opsConfig, mountTaskTree } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }

const EPIC = `---
epic: 001
title: Sumas
status: active
service: api
---

# Épica 001 — Sumas

## Resultado

Se puede sumar.

## Criterios

- **C1** — Cuando se llama a sum con 2 y 3, la API devuelve 5.

## Contexto relevante

- api/sum.js es el único punto.

## Historias

- [ ] **sumar** (→ C1) — Exportar sum. _Aceptación: sum(2, 3) da 5._ (service: api)

## Riesgos y decisiones humanas

- Ninguno
`
const OWN_MILESTONE = '---\norder: 1\n---\n\n## Hito propio — Sumas\n\n'
  + '- [ ] **sumar** [lite] — Exportar sum. _Aceptación: sum(2, 3) da 5._ (epic: 001) (service: api)\n'
const FIELDS = `done: api/sum.js exporta sum; npm test → exit 0, 1 passed
qa: sum(2, 3) devolvió 5 por el camino del consumidor
tests: C1 → api/sum.test.js › «suma dos números» — 2 + 3
commit: n/a — prueba sin repositorio
review: n/a — prueba sin revisor
critique: n/a — lite no corre crítica
`

function instance(label) {
  const root = tempRoot(label)
  const ops = path.join(root, 'acme-ops')
  const planning = path.join(ops, 'planning')
  fs.cpSync(path.join(TEMPLATE, 'planning'), planning, { recursive: true })
  fs.cpSync(path.join(TEMPLATE, 'integrations'), path.join(ops, 'integrations'), { recursive: true })
  fs.cpSync(path.join(TEMPLATE, 'organization'), path.join(ops, 'organization'), { recursive: true })
  write(path.join(ops, 'ops.config.json'),
    JSON.stringify({ ...opsConfig(), tasks: { repo: 'https://example.com/acme-ops.git', branch: 'tasks' } }))
  write(path.join(ops, 'organization', 'people.json'),
    JSON.stringify({ people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] } } }))
  write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../acme-ops-tasks' }))
  write(path.join(planning, 'roadmap', 'epic-001-sumas.md'), EPIC)
  const tree = path.join(root, 'acme-ops-tasks')
  write(path.join(tree, 'people', 'ana', 'backlog', 'propio.md'), OWN_MILESTONE)
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'ana.cobros.md'), '---\norder: 1\nowner: ana\n---\n\n'
    + '## Hito ana.cobros — Cobros\n\n- [ ] **cobrar** [lite] — Cobra. _Aceptación: devuelve 200._ (service: api)\n')
  mountTaskTree(tree, 'https://example.com/acme-ops.git')
  const fields = path.join(root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { planning, tree, fields }
}

const files = (dir) => (fs.existsSync(dir)
  ? fs.readdirSync(dir).filter((one) => one.endsWith('.md') && one !== 'README.md') : [])

test('la tarea de un hito propio se reserva en la carpeta de la persona, se lista y se suelta de ahí', () => {
  const { planning, tree } = instance('tree-claim')
  const offered = JSON.parse(run(['context', planning, '--json'], undefined, ANA).stdout)
  assert.equal(offered.task.slug, 'sumar', 'el hito propio se ofrece')
  assert.deepEqual(offered.shared, ['cobrar'], 'el compartido se cuenta')

  const claimed = run(['claim', planning, 'sumar'], undefined, ANA)
  assert.equal(claimed.status, 0, claimed.stderr)
  assert.match(claimed.stdout, /reservada en tu carpeta del árbol de tareas/)
  const reservation = path.join(tree, 'people', 'ana', 'claims', 'sumar.md')
  assert.match(fs.readFileSync(reservation, 'utf8'), /^owner: ana$/m, 'el dueño es la clave de la persona')
  assert.deepEqual(files(path.join(planning, 'claims')), [], 'en ops no se escribe')

  // Los guards abren el árbol de una tarea reclamada: la reserva del árbol cuenta igual que la de ops.
  const before = process.env.CAUCE_OWNER
  process.env.CAUCE_OWNER = ANA.CAUCE_OWNER
  try { assert.deepEqual(require('../../engine/core/task-trees').claimed(planning), ['sumar']) } finally {
    if (before === undefined) delete process.env.CAUCE_OWNER
    else process.env.CAUCE_OWNER = before
  }
  const seen = JSON.parse(run(['context', planning, '--json'], undefined, { ...ANA, CAUCE_RUNNER: 'r2' }).stdout)
  assert.deepEqual(seen.taken.map((one) => one.owner), ['ana'])
  const text = run(['context', planning], undefined, { ...ANA, CAUCE_RUNNER: 'r2' }).stdout
  assert.match(text, /TAKEN {2}sumar \(ana — vos, desde otro runner\)/, 'la clave también es «vos»')

  const listed = JSON.parse(run(['runners', planning, '--json'], undefined, ANA).stdout)
  assert.deepEqual(listed.map((one) => `${one.runner} ${one.task} ${one.owner}`), ['r1 sumar ana'])
  const other = run(['claim', planning, 'sumar'], undefined, { ...ANA, CAUCE_RUNNER: 'r2' })
  assert.equal(other.status, 1)
  assert.match(other.stderr, /sumar la tenés vos, tomada el .* desde el runner r1/)

  const fromOther = run(['release', planning, 'sumar'], undefined, { ...ANA, CAUCE_RUNNER: 'r2' })
  assert.equal(fromOther.status, 1)
  assert.match(fromOther.stderr, /sumar la tenés vos, tomada el .* desde el runner r1/, 'la clave también es tuya')

  const released = run(['release', planning, 'sumar'], undefined, ANA)
  assert.equal(released.status, 0, released.stderr)
  assert.equal(fs.existsSync(reservation), false)
})

test('cerrar una tarea propia escribe la entrada en el árbol y no toca el hito ni la épica', () => {
  const { planning, tree, fields } = instance('tree-done')
  assert.equal(run(['claim', planning, 'sumar'], undefined, ANA).status, 0)
  const queued = path.join(tree, 'people', 'ana', 'backlog', 'propio.md')
  const epic = path.join(planning, 'roadmap', 'epic-001-sumas.md')
  const before = { queued: fs.readFileSync(queued, 'utf8'), epic: fs.readFileSync(epic, 'utf8') }

  const closed = run(['done', planning, 'sumar', '--fields', fields], path.dirname(planning), ANA)
  assert.equal(closed.status, 0, `${closed.stdout}\n${closed.stderr}`)
  assert.match(closed.stdout, /Queda en el árbol de tareas de esta máquina/)
  assert.match(closed.stdout, /^✓ \.\.\/acme-ops-tasks\/done\/sumar\.md$/m, 'nombra dónde quedó, no done/ de ops')
  const entry = fs.readFileSync(path.join(tree, 'done', 'sumar.md'), 'utf8')
  assert.match(entry, /^- \[x\] \*\*sumar\*\* \(epic: 001\)/)
  assert.match(entry, /^ {2}owner: ana$/m)
  const [read] = require('../../engine/planning/parser').readDone(tree).entries
  assert.deepEqual([read.owner, read.critique], ['ana', 'n/a — lite no corre crítica'], 'el dueño es un campo propio')
  // Las dos quitas: sin modo de tareas, `done` saca la tarea del hito y cierra la épica (done-command.test.js).
  assert.equal(fs.readFileSync(queued, 'utf8'), before.queued, 'el hito queda igual')
  assert.equal(fs.readFileSync(epic, 'utf8'), before.epic, 'la épica queda abierta')
  assert.deepEqual(files(path.join(planning, 'done')), [], 'nada en el done/ de ops')
  assert.equal(fs.existsSync(path.join(tree, 'people', 'ana', 'claims', 'sumar.md')), false, 'la reserva se suelta')

  const next = JSON.parse(run(['context', planning, '--json'], undefined, ANA).stdout)
  assert.equal(next.task, null, 'cerrada, deja de ofrecerse aunque siga en su hito')
  assert.equal(next.queued, 0, 'ni se cuenta en la cola')
  for (const command of ['claim', 'worktree']) {
    const again = run([command, planning, 'sumar'], undefined, ANA)
    assert.equal(again.status, 1, `${command}: ${again.stderr}`)
    assert.match(again.stderr, /sumar ya está cerrada en el árbol de tareas/)
  }
  assert.equal(fs.existsSync(path.join(tree, 'people', 'ana', 'claims', 'sumar.md')), false, 'y no se reserva')
})

// Caso 600.
test('cerrar en el árbol no cierra la épica, aunque sus historias ya estén hechas en ops', () => {
  const indented = FIELDS.replace(/^/gm, '  ').trimEnd()
  const consolidated = (planning) => write(path.join(planning, 'done', 'sumar.md'), '- [x] **sumar** (epic: 001) — '
    + `Exportar sum\n  acept: sum(2, 3) da 5.\n  fecha: 2026-11-27\n  lane: lite\n${indented}\n`)
  const citing = instance('tree-done-epic-cite')
  consolidated(citing.planning)
  const milestone = path.join(citing.tree, 'people', 'ana', 'backlog', 'propio.md')
  write(milestone, `${OWN_MILESTONE}- [ ] **restar** [lite] — Exportar sub. _Aceptación: sub(3, 2) da 1._ (epic: 001) `
    + '(service: api)\n')
  const again = instance('tree-done-epic-again')
  consolidated(again.planning)
  for (const [{ planning, fields }, slug] of [[citing, 'restar'], [again, 'sumar']]) {
    const epic = path.join(planning, 'roadmap', 'epic-001-sumas.md')
    const before = fs.readFileSync(epic, 'utf8')
    const closed = run(['done', planning, slug, '--fields', fields], path.dirname(planning), ANA)
    const said = `${closed.stdout}\n${closed.stderr}`
    assert.doesNotMatch(said, /roadmap\/.*\(cerrada\)/, slug)
    assert.equal(fs.readFileSync(epic, 'utf8'), before, `${slug}: la épica queda igual`)
    // El `check` del final queda en rojo, como ya estaba antes: la épica espera su PR de consolidación.
    assert.equal(closed.status, 1, said)
    assert.match(said, /✗ roadmap\/epic-001-sumas\.md: active sin historias pendientes; debe cerrar/)
  }
  const fromOps = instance('tree-done-epic-ops')
  write(path.join(fromOps.planning, 'BACKLOG.md'), '# Backlog\n\n## Hito de-ops — De ops\n\n'
    + '- [ ] **pulir** [lite] — Pule. _Aceptación: queda pulido._ (epic: 001) (service: api)\n')
  write(path.join(fromOps.tree, 'done', 'sumar.md'), '- [x] **sumar** (epic: 001) — Exportar sum\n'
    + `  acept: sum(2, 3) da 5.\n  fecha: 2026-11-27\n  lane: lite\n${indented}\n`)
  const epic = path.join(fromOps.planning, 'roadmap', 'epic-001-sumas.md')
  const before = fs.readFileSync(epic, 'utf8')
  const closed = run(['done', fromOps.planning, 'pulir', '--fields', fromOps.fields], path.dirname(fromOps.planning),
    ANA)
  assert.doesNotMatch(`${closed.stdout}\n${closed.stderr}`, /roadmap\/.*\(cerrada\)/)
  assert.equal(fs.readFileSync(epic, 'utf8'), before, 'la épica sigue abierta')
})

test('un runner lleva una tarea a la vez, aunque una reserva esté en ops y la otra en el árbol', () => {
  const { planning } = instance('tree-one-runner')
  write(path.join(planning, 'BACKLOG.md'), '# Backlog\n\n## Hito de-ops — De ops\n\n'
    + '- [ ] **en-ops** [lite] — En ops. _Aceptación: anda._ (service: api)\n')
  assert.equal(run(['claim', planning, 'en-ops'], undefined, ANA).status, 0)
  const second = run(['claim', planning, 'sumar'], undefined, ANA)
  assert.equal(second.status, 1)
  assert.match(second.stderr, /este runner ya tiene en-ops/)
})

test('una reserva ajena en la carpeta propia se nombra con su ruta del árbol', () => {
  const { planning, tree } = instance('tree-foreign')
  // Sólo pasa editándola a mano: la carpeta es de la persona, y el motor escribe ahí con su clave.
  const reservation = path.join(tree, 'people', 'ana', 'claims', 'sumar.md')
  write(reservation, '---\ntask: sumar\nowner: beto\nrunner: r9\nstarted: 2026-11-20\nservice: api\n---\n')
  const where = path.relative(path.dirname(path.dirname(planning)), reservation)
  for (const command of ['claim', 'release']) {
    const refused = run([command, planning, 'sumar'], path.dirname(path.dirname(planning)), ANA)
    assert.equal(refused.status, 1, `${command}: ${refused.stderr}`)
    assert.ok(refused.stderr.includes(`borrá ${where} a mano`), `${command}: ${refused.stderr}`)
  }
})

test('una tarea de un hito compartido sigue sin tomarse, prepararse ni cerrarse', () => {
  const { planning, fields } = instance('tree-shared')
  for (const args of [['claim', planning, 'cobrar'], ['worktree', planning, 'cobrar'],
    ['done', planning, 'cobrar', '--fields', fields], ['context', planning, '--hito', 'ana.cobros']]) {
    const refused = run(args, undefined, ANA)
    assert.equal(refused.status, 1, `${args[0]}: ${refused.stderr}`)
    assert.match(refused.stderr, /es de un hito compartido del árbol de tareas \(teams\/pagos\): tomarla, /)
  }
  const text = run(['context', planning], undefined, ANA).stdout
  assert.match(text, /TREE {3}1 tarea\(s\) de hitos compartidos del árbol: se toman reclamando el hito/)
})
