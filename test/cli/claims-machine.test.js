'use strict'

// Caso 602: un hito compartido se trabaja desde una sola máquina a la vez. Su reclamo dice desde cuál (`machine`, el id
// que esta máquina guarda en `ops.config.local.json`), reservar una de sus tareas desde otra se niega, y
// `ops claim <hito> --here` lo pasa a la actual. Dos máquinas de ana sobre el mismo remoto, cada una con su archivo
// local: con una sola, «la mía» y «la primera» dan lo mismo.

const { run, outsideTempRoot, tempRoot } = require('../support/environment')
const { spawn } = require('node:child_process')
const { WHO, git, rev, status, write, sync, commitAll, ok, machines, publishedAfterFirstFetch } = require(
  '../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { machine } = require('../../engine/config/machine')
const { localConfigWarnings } = require('../../engine/config/validate')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA1 = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const ANA2 = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r2' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const ID = /^[0-9a-f]{12}$/
const milestoneText = (id, tasks) => `---\norder: 1\nowner: ana\n---\n\n## Hito ${id} — ${id}\n\n${tasks.map((one) =>
  `- [ ] **${one}** [lite] — Hace ${one}. _Aceptación: anda._ (service: api)\n`).join('')}`

// Las dos máquinas de ana (m1 y m2) con un hito de su equipo ya integrado en las dos.
function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', milestoneText('ana.cobros', ['cobrar', 'reembolsar', 'anular']))
  write(at.a, 'teams/pagos/backlog/ana.envios.md', milestoneText('ana.envios', ['enviar']))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, ANA2).status, 0)
  return { ...at, p1: path.join(at.one, 'planning'), p2: path.join(at.two, 'planning') }
}
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const idOf = (ops) => JSON.parse(fs.readFileSync(path.join(ops, 'ops.config.local.json'), 'utf8')).machine
const claimOf = (tree) => fs.readFileSync(path.join(tree, 'claims', 'ana.cobros.md'), 'utf8')
const remoteClaim = (remote) => git(remote, 'show', 'tasks:claims/ana.cobros.md').stdout

test('reservar una tarea de un hito reclamado desde otra máquina se niega, y con --here se toma', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`machine-here-${mode}`, mode)
    const first = as(ANA1, at.one, ['claim', at.p1, 'cobrar'])
    assert.equal(first.status, 0, `${mode}: ${first.stderr}`)
    const m1 = idOf(at.one)
    assert.match(m1, ID, `${mode}: m1 genera su id al reclamar`)
    assert.notEqual(m1, os.hostname().toLowerCase())
    assert.match(claimOf(at.a), new RegExp(`^started: \\d{4}-\\d{2}-\\d{2}\\nmachine: ${m1}\\n---$`, 'm'), mode)
    assert.match(remoteClaim(at.remote), new RegExp(`^machine: ${m1}$`, 'm'), `${mode}: sale con la máquina`)
    assert.equal(sync(at.two, ANA2).status, 0)
    const refused = as(ANA2, at.two, ['claim', at.p2, 'reembolsar'])
    assert.equal(refused.status, 1, `${mode}: ${refused.stdout}`)
    assert.match(refused.stderr, new RegExp('^reembolsar es del hito ana\\.cobros, que reclamaste desde la máquina '
      + `${m1}: un hito se trabaja desde una máquina a la vez\\. Si ahora lo trabajás desde ésta, pasalo con ops claim `
      + '<planning> ana\\.cobros --here\\.$', 'm'), mode)
    assert.equal(fs.existsSync(path.join(at.b, 'people/ana/claims/reembolsar.md')), false, `${mode}: no reservó`)
    const here = as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here'])
    assert.equal(here.status, 0, `${mode}: ${here.stderr}`)
    const m2 = idOf(at.two)
    assert.match(m2, ID)
    assert.notEqual(m2, m1, `${mode}: dos máquinas, dos ids`)
    assert.match(here.stdout, new RegExp(`^✓ ana\\.cobros pasa a esta máquina \\(${m2}\\) y se publicó en el árbol `
      + 'de tareas \\([0-9a-f]{8}\\): sus tareas se toman desde acá$', 'm'), mode)
    const taken = as(ANA2, at.two, ['claim', at.p2, 'reembolsar'])
    assert.equal(taken.status, 0, `${mode}: ${taken.stderr}`)
    assert.equal(sync(at.one, ANA1).status, 0)
    assert.equal(as(ANA1, at.one, ['release', at.p1, 'cobrar']).status, 0)
    const back = as(ANA1, at.one, ['claim', at.p1, 'anular'])
    assert.equal(back.status, 1, `${mode}: m1 ya no es la máquina del hito`)
    assert.match(back.stderr, new RegExp(`que reclamaste desde la máquina ${m2}: `), mode)
  }
})

test('después de --here, el reclamo con la máquina nueva está en la rama tasks del bare', () => {
  const at = bench('machine-here-remote')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  const before = remoteClaim(at.remote)
  assert.equal(sync(at.two, ANA2).status, 0)
  const head = rev(at.remote, 'tasks')
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here']).status, 0)
  const after = remoteClaim(at.remote)
  assert.equal(after, before.replace(/^machine: .*$/m, `machine: ${idOf(at.two)}`), 'sólo cambió la máquina')
  assert.equal(git(at.remote, 'rev-list', '--count', `${head}..tasks`).stdout.trim(), '1')
  assert.equal(git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim(), 'claim ana.cobros (ana)')
  assert.deepEqual(git(at.remote, 'show', '--name-only', '--format=', 'tasks').stdout.trim().split('\n'),
    ['claims/ana.cobros.md'])
  assert.deepEqual(status(at.b), [], 'nada quedó sin publicar')
})

test('la cola de la otra máquina no ofrece el hito: context lo da por tomado y manda a --here', () => {
  const at = bench('machine-queue')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  const m1 = idOf(at.one)
  assert.equal(sync(at.two, ANA2).status, 0)
  const json = JSON.parse(as(ANA2, at.two, ['context', at.p2, '--json', '--hito', 'ana.cobros']).stdout)
  assert.equal(json.task, null)
  assert.deepEqual(json.taken.map((one) => [one.slug, one.milestone, one.away, one.machine]),
    [['cobrar', 'ana.cobros', true, m1], ['reembolsar', 'ana.cobros', true, m1], ['anular', 'ana.cobros', true, m1]])
  const text = as(ANA2, at.two, ['context', at.p2, '--hito', 'ana.cobros']).stdout
  assert.match(text, new RegExp(`^TAKEN {2}cobrar \\(ana — vos, hito ana\\.cobros desde la máquina ${m1}: ops claim `
    + '<planning> ana\\.cobros --here\\)$', 'm'))
  const again = as(ANA2, at.two, ['claim', at.p2, 'ana.cobros'])
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, new RegExp(`^= ana\\.cobros ya era tuyo desde .*, reclamado desde la máquina ${m1}: si lo `
    + 'trabajás desde ésta, ops claim <planning> ana\\.cobros --here$', 'm'), 'reclamarlo otra vez dice dónde está')
  const own = JSON.parse(as(ANA1, at.one, ['context', at.p1, '--json', '--hito', 'ana.cobros']).stdout)
  assert.equal(own.task.slug, 'cobrar', 'en la máquina del reclamo se ofrece como siempre')
  assert.deepEqual(own.taken, [])
})

test('con una sola máquina nada cambia: dos runners siguen reservando y --here no publica nada', () => {
  const at = bench('machine-single')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  const id = idOf(at.one)
  const second = as(ANA2, at.one, ['claim', at.p1, 'reembolsar'])
  assert.equal(second.status, 0, second.stderr)
  assert.match(second.stdout, /reservada en tu carpeta del árbol de tareas/)
  const offered = JSON.parse(as({ ...ANA1, CAUCE_RUNNER: 'r3' }, at.one, ['context', at.p1, '--json']).stdout)
  assert.equal(offered.task.slug, 'anular')
  const head = rev(at.remote, 'tasks')
  const here = as(ANA1, at.one, ['claim', at.p1, 'ana.cobros', '--here'])
  assert.equal(here.status, 0, here.stderr)
  assert.equal(here.stdout, `= ana.cobros ya se trabaja desde esta máquina (${id})\n`)
  assert.equal(rev(at.remote, 'tasks'), head, 'no publicó nada')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.envios']).status, 0)
  assert.equal(idOf(at.one), id, 'el id no se regenera')
  assert.match(claimOf(at.a), new RegExp(`^machine: ${id}$`, 'm'))
})

test('--here: sin reclamo, de otra persona, personal o sin red se niega; si no sale, queda la máquina de antes', () => {
  const at = bench('machine-here-refused')
  write(at.b, 'people/ana/backlog/propio.md', milestoneText('propio', ['sumar']).replace('owner: ana\n', ''))
  const cases = [[['ana.envios'], 2, /^ana\.envios no está reclamado: se reclama con ops claim <planning> ana\.env/m],
    [['propio'], 1, /^propio es un hito personal: no se reclama, así que no tiene máquina que mover\.$/m],
    [['cobrar'], 2, /^--here mueve hitos reclamados, y cobrar no es un hito del árbol/m]]
  for (const [names, code, said] of cases) {
    const refused = as(ANA2, at.two, ['claim', at.p2, ...names, '--here'])
    assert.equal(refused.status, code, `${names}: ${refused.stderr}`)
    assert.match(refused.stderr, said, names.join(' '))
  }
  assert.equal(as(OTHER, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  const otherId = idOf(at.one)
  assert.equal(sync(at.two, ANA2).status, 0)
  const other = as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here'])
  assert.equal(other.status, 1)
  assert.match(other.stderr, new RegExp(`^ana\\.cobros lo tiene beto desde \\d{4}-\\d{2}-\\d{2}: sus tareas las toma `
    + `quien lo reclamó, y lo trabaja desde la máquina ${otherId}\\.$`, 'm'), 'la negativa del 592 suma la máquina')
  const task = as(ANA2, at.two, ['claim', at.p2, 'cobrar'])
  assert.match(task.stderr, new RegExp(`que tiene beto desde .*: sus tareas las toma quien lo reclamó, y lo trabaja `
    + `desde la máquina ${otherId}\\.$`, 'm'))
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.envios']).status, 0)
  assert.equal(sync(at.two, ANA2).status, 0)
  const was = fs.readFileSync(path.join(at.b, 'claims', 'ana.envios.md'), 'utf8')
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  try {
    const offline = as(ANA2, at.two, ['claim', at.p2, 'ana.envios', '--here'])
    assert.equal(offline.status, 1)
    assert.match(offline.stderr, /^sin red, --here no pudo integrar el árbol de tareas \(.*\): sin el reclamo /m)
    assert.match(offline.stderr, /no se sabe desde qué máquina está, y no se movió nada\. Volvé a correrlo\.$/m)
    assert.equal(fs.readFileSync(path.join(at.b, 'claims', 'ana.envios.md'), 'utf8'), was)
    assert.deepEqual(status(at.b), ['?? people/ana/backlog/'], 'sólo el hito personal de la prueba, sin publicar')
  } finally { fs.renameSync(away, at.remote) }
})

test('un reclamo sin machine, de antes del 602, no deja reservar desde ninguna máquina hasta --here', () => {
  const at = bench('machine-legacy')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  fs.writeFileSync(path.join(at.a, 'claims', 'ana.cobros.md'), claimOf(at.a).replace(/^machine: .*\n/m, ''))
  commitAll(at.a, 'reclamo del 592')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const refused = as(ANA1, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(refused.status, 1, refused.stdout)
  assert.match(refused.stderr, /^cobrar es del hito ana\.cobros, que reclamaste antes de que el reclamo dijera desde /m)
  assert.match(refused.stderr, /pasalo con ops claim <planning> ana\.cobros --here\.$/m)
  const again = as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).stdout
  assert.match(again, /^= ana\.cobros ya era tuyo desde .*, reclamado desde otra máquina: si lo trabajás desde ésta/m,
    'reclamarlo otra vez no inventa una máquina')
  const here = as(ANA1, at.one, ['claim', at.p1, 'ana.cobros', '--here'])
  assert.equal(here.status, 0, here.stderr)
  assert.match(remoteClaim(at.remote), new RegExp(`^started: .*\\nmachine: ${idOf(at.one)}\\n---$`, 'm'))
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
})

test('si la otra máquina no había integrado el reclamo, pedir una tarea lo integra y dice desde qué máquina es', () => {
  const at = bench('machine-unsynced')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  const lost = as(ANA2, at.two, ['claim', at.p2, 'reembolsar'])
  assert.equal(lost.status, 1, lost.stdout)
  // `claim` integra antes de decidir (caso 641): la negativa es la de siempre, no la de la carrera perdida.
  assert.match(lost.stderr, new RegExp('^reembolsar es del hito ana\\.cobros, que reclamaste desde la máquina '
    + `${idOf(at.one)}: un hito se trabaja desde una máquina a la vez\\. Si ahora lo trabajás desde ésta, pasalo `
    + 'con ops claim <planning> ana\\.cobros --here\\.$', 'm'))
  assert.equal(fs.existsSync(path.join(at.b, 'people/ana/claims/reembolsar.md')), false)
  assert.match(claimOf(at.b), new RegExp(`^machine: ${idOf(at.one)}$`, 'm'), 'queda el reclamo integrado')
})

test('sin la clave tasks, --here sale con 2 y claim no escribe ningún id de máquina', () => {
  const dir = path.join(tempRoot('machine-no-tasks'), 'planning')
  fs.cpSync(path.resolve(__dirname, '..', '..', 'template', 'planning'), dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), '# Backlog promovido\n\n## Hito uno — Uno\n\n'
    + '- [ ] **dashboard** [lite] — Grilla. _Aceptación: filtra._ (service: web)\n')
  const here = as(ANA1, dir, ['claim', dir, 'dashboard', '--here'])
  assert.equal(here.status, 2)
  assert.equal(here.stderr, '--here es del modo de tareas: mueve el reclamo de un hito compartido, y sin la clave '
    + 'tasks no hay ninguno.\n')
  const taken = as(ANA1, dir, ['claim', dir, 'dashboard'])
  assert.equal(taken.status, 0, taken.stderr)
  assert.match(taken.stdout, /^✓ dashboard tomada por ana@example\.com\n/)
  assert.doesNotMatch(taken.stdout + fs.readFileSync(path.join(dir, 'claims', 'dashboard.md'), 'utf8'), /machine/)
  assert.equal(fs.existsSync(path.join(dir, '..', 'ops.config.local.json')), false)
})

test('el id de máquina se genera una vez, no pisa lo que el archivo local ya declara, y check lo acepta', () => {
  const dir = outsideTempRoot('machine-id')
  assert.deepEqual(machine(dir), { id: '' }, 'leer no crea')
  assert.equal(fs.existsSync(path.join(dir, 'ops.config.local.json')), false)
  fs.writeFileSync(path.join(dir, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../t' }))
  const made = machine(dir, { create: true })
  assert.match(made.id, ID)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'ops.config.local.json'), 'utf8')),
    { tasksPath: '../t', machine: made.id })
  assert.equal(made.created, true)
  assert.deepEqual(machine(dir, { create: true }), { id: made.id }, 'la segunda vez lee el mismo, sin crearlo')
  assert.deepEqual(localConfigWarnings(dir), [])
  for (const [text, said] of [['{mal', /^ops\.config\.local\.json no se puede leer .*: sin él no se sabe qué máquina/],
    [JSON.stringify({ machine: 'Mi Portátil' }), /^ops\.config\.local\.json: machine tiene que ser un id de /]]) {
    fs.writeFileSync(path.join(dir, 'ops.config.local.json'), text)
    const refused = machine(dir, { create: true })
    assert.equal(refused.id, '')
    assert.match(refused.error, said)
    assert.equal(fs.readFileSync(path.join(dir, 'ops.config.local.json'), 'utf8'), text, 'no se reescribió')
  }
  assert.deepEqual(localConfigWarnings(dir), ['ops.config.local.json: machine debe ser un id de minúsculas, dígitos y '
    + 'guiones'])
})

test('--here integra antes de contestar: m1 sin sync después del --here de m2 lo recupera de verdad', () => {
  const at = bench('machine-here-stale')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  const m1 = idOf(at.one)
  assert.equal(sync(at.two, ANA2).status, 0)
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here']).status, 0)
  assert.match(claimOf(at.a), new RegExp(`^machine: ${m1}$`, 'm'), 'm1 todavía no integró el --here de m2')
  const back = as(ANA1, at.one, ['claim', at.p1, 'ana.cobros', '--here'])
  assert.equal(back.status, 0, back.stderr)
  assert.doesNotMatch(back.stdout, /ya se trabaja desde esta máquina/, 'contra el remoto, el hito estaba en m2')
  assert.match(back.stdout, new RegExp(`^✓ ana\\.cobros pasa a esta máquina \\(${m1}\\) y se publicó`, 'm'))
  assert.match(remoteClaim(at.remote), new RegExp(`^machine: ${m1}$`, 'm'))
  assert.deepEqual(status(at.a), [])
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  try {
    const offline = as(ANA1, at.one, ['claim', at.p1, 'ana.cobros', '--here'])
    assert.equal(offline.status, 1, 'sin integrar no afirma nada de la máquina')
    assert.doesNotMatch(offline.stdout + offline.stderr, /ya se trabaja desde esta máquina/)
  } finally { fs.renameSync(away, at.remote) }
})

test('dos --here a la vez: el que pierde nombra la máquina que ganó y deja en disco el reclamo integrado', () => {
  const at = bench('machine-here-race')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  fs.writeFileSync(path.join(at.a, 'claims', 'ana.cobros.md'), claimOf(at.a).replace(/^machine: .*\n/m, ''))
  commitAll(at.a, 'reclamo sin máquina')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, ANA2).status, 0)
  const before = rev(at.remote, 'tasks')
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here']).status, 0)
  const m2 = idOf(at.two)
  const won = rev(at.remote, 'tasks')
  ok(at.remote, 'update-ref', 'refs/heads/tasks', before)
  // El --here de m2 entra mientras el push de m1 está adentro, como en la carrera del 592.
  const hook = path.join(at.remote, 'hooks', 'pre-receive')
  fs.writeFileSync(hook, `#!/bin/sh\nenv -u GIT_QUARANTINE_PATH git update-ref refs/heads/tasks ${won}\nrm -- "$0"\n`)
  fs.chmodSync(hook, 0o755)
  const lost = as(ANA1, at.one, ['claim', at.p1, 'ana.cobros', '--here'])
  assert.equal(lost.status, 1, lost.stdout)
  assert.match(lost.stderr, new RegExp(`^mientras lo pasabas, ana\\.cobros lo pasó a la máquina ${m2}: quedó allá y `
    + 'esta no publicó nada\\. Si es ésta la que lo trabaja, volvé a correr ops claim <planning> ana\\.cobros '
    + '--here\\.$', 'm'))
  assert.doesNotMatch(lost.stderr, /juntalas a mano/)
  assert.equal(rev(at.remote, 'tasks'), won)
  assert.equal(claimOf(at.a), remoteClaim(at.remote), 'en disco queda el integrado, no el de antes')
  assert.deepEqual(status(at.a), [], 'nada que el sync siguiente publique como un revert')
})

test('soltar el hito mientras otra máquina lo pasa: no sale, y en disco queda el reclamo integrado', () => {
  const at = bench('machine-release-race')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  assert.equal(sync(at.two, ANA2).status, 0)
  const before = rev(at.remote, 'tasks')
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here']).status, 0)
  const won = rev(at.remote, 'tasks')
  ok(at.remote, 'update-ref', 'refs/heads/tasks', before)
  const hook = path.join(at.remote, 'hooks', 'pre-receive')
  fs.writeFileSync(hook, `#!/bin/sh\nenv -u GIT_QUARANTINE_PATH git update-ref refs/heads/tasks ${won}\nrm -- "$0"\n`)
  fs.chmodSync(hook, 0o755)
  const released = as(ANA1, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 1, released.stdout)
  assert.match(released.stderr, /^soltar ana\.cobros no salió .*: sigue reclamado a tu nombre/m)
  assert.equal(claimOf(at.a), remoteClaim(at.remote), 'el de la otra máquina, no el de antes de soltarlo')
  assert.deepEqual(status(at.a), [])
})

test('si el reclamo de la otra máquina sale después de que ésta integró, pedir una tarea lo pierde al publicar', () => {
  const at = bench('machine-unsynced-late')
  publishedAfterFirstFetch(at, [at.b, at.two],
    () => assert.equal(as(ANA1, at.one, ['claim', at.p1, 'cobrar']).status, 0))
  const lost = as(ANA2, at.two, ['claim', at.p2, 'reembolsar'])
  assert.equal(lost.status, 1, lost.stdout)
  assert.match(lost.stderr, new RegExp(`^ana\\.cobros ya lo tenías reclamado desde la máquina ${idOf(at.one)}, y llegó `
    + 'al integrar: no quedó ni el reclamo ni la reserva de reembolsar\\. Si ahora lo trabajás desde ésta, pasalo con '
    + 'ops claim <planning> ana\\.cobros --here\\.$', 'm'))
  assert.equal(fs.existsSync(path.join(at.b, 'people/ana/claims/reembolsar.md')), false)
  assert.match(claimOf(at.b), new RegExp(`^machine: ${idOf(at.one)}$`, 'm'), 'queda el reclamo integrado')
})

// La máquina 2 lo pasa a ella antes de soltarlo: desde la que no lo trabaja, soltarlo se niega (caso 620).
test('soltar desde m1 un hito que m2 ya soltó dice que no está reclamado, no que sigue reclamado', () => {
  const at = bench('machine-release-twice')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  assert.equal(sync(at.two, ANA2).status, 0)
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here']).status, 0)
  assert.equal(as(ANA2, at.two, ['release', at.p2, 'ana.cobros']).status, 0)
  const again = as(ANA1, at.one, ['release', at.p1, 'ana.cobros'])
  // `release` integra antes de decidir (caso 641): m1 ya ve que m2 lo soltó.
  assert.equal(again.status, 2, again.stdout)
  assert.equal(again.stderr, 'ana.cobros no está reclamado por nadie.\n')
  assert.doesNotMatch(again.stdout + again.stderr, /sigue reclamado a tu nombre/)
  assert.equal(fs.existsSync(path.join(at.a, 'claims', 'ana.cobros.md')), false)
  assert.deepEqual(status(at.a), [])
  // Y si después de soltarlo lo reclamó otra persona, lo dice con su nombre.
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.envios']).status, 0)
  assert.equal(sync(at.two, ANA2).status, 0)
  assert.equal(as(ANA2, at.two, ['claim', at.p2, 'ana.envios', '--here']).status, 0)
  assert.equal(as(ANA2, at.two, ['release', at.p2, 'ana.envios']).status, 0)
  assert.equal(as(OTHER, at.two, ['claim', at.p2, 'ana.envios']).status, 0)
  const taken = as(ANA1, at.one, ['release', at.p1, 'ana.envios'])
  assert.equal(taken.status, 1, taken.stdout)
  assert.match(taken.stderr, /^ana\.envios lo tiene beto desde \d{4}-\d{2}-\d{2}: lo suelta quien lo reclamó\.$/m)
  const kept = fs.readFileSync(path.join(at.a, 'claims', 'ana.envios.md'), 'utf8')
  assert.match(kept, /^owner: beto$/m, 'queda el de beto')
})

test('--here no acepta banderas que no usa, y sin nada que mover no crea el id', () => {
  const at = bench('machine-here-flags')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  assert.equal(sync(at.two, ANA2).status, 0)
  for (const extra of [['--line', 'pagos'], ['--json']]) {
    const refused = as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', '--here', ...extra])
    assert.equal(refused.status, 2, extra.join(' '))
    assert.match(refused.stderr, /^--here mueve el reclamo del hito entero y no lleva --line ni --json\.$/m)
  }
  assert.equal(fs.existsSync(path.join(at.two, 'ops.config.local.json')), false, 'la negativa no crea el id')
  fs.renameSync(path.join(at.one, 'ops.config.local.json'), path.join(at.root, 'local-m1.json'))
  const fresh = as(ANA1, at.one, ['claim', at.p1, 'ana.envios', '--here'])
  assert.equal(fresh.status, 2)
  assert.equal(fs.existsSync(path.join(at.one, 'ops.config.local.json')), false, 'nada que mover: no crea el id')
})

test('crear el id espera a la otra sesión y usa el que dejó; un error de escritura sale como mensaje', async () => {
  const dir = outsideTempRoot('machine-id-lock')
  const lock = path.join(dir, 'ops.config.local.json.lock')
  fs.writeFileSync(lock, 'otra sesión\n')
  const child = spawn(process.execPath, ['-e', `const { machine } = require(${JSON.stringify(require.resolve(
    '../../engine/config/machine'))}); console.log(JSON.stringify(machine(${JSON.stringify(dir)}, { create: true })))`])
  let out = ''
  child.stdout.on('data', (chunk) => { out += chunk })
  const exited = new Promise((resolve) => child.on('close', resolve))
  await new Promise((resolve) => setTimeout(resolve, 300))
  fs.writeFileSync(path.join(dir, 'ops.config.local.json'), JSON.stringify({ machine: 'aaaaaaaaaaaa' }))
  fs.rmSync(lock)
  await exited
  assert.deepEqual(JSON.parse(out), { id: 'aaaaaaaaaaaa' }, 'el de la otra sesión, no uno propio')
  const locked = outsideTempRoot('machine-id-ro')
  fs.chmodSync(locked, 0o555)
  try {
    const failed = machine(locked, { create: true })
    assert.equal(failed.id, '')
    assert.match(failed.error, /^no se pudo guardar el id de esta máquina en ops\.config\.local\.json \(/)
  } finally { fs.chmodSync(locked, 0o755) }
})

test('--here mueve varios hitos en un commit, y un archivo local roto frena el reclamo y el --here diciéndolo', () => {
  const at = bench('machine-here-many')
  assert.equal(as(ANA1, at.one, ['claim', at.p1, 'ana.cobros', 'ana.envios']).status, 0)
  assert.equal(sync(at.two, ANA2).status, 0)
  const both = as(ANA2, at.two, ['claim', at.p2, 'ana.cobros', 'ana.envios', '--here'])
  assert.equal(both.status, 0, both.stderr)
  assert.match(both.stdout, new RegExp(`^✓ ana\\.cobros, ana\\.envios pasan a esta máquina \\(${idOf(at.two)}\\)`, 'm'))
  assert.deepEqual(git(at.remote, 'show', '--name-only', '--format=', 'tasks').stdout.trim().split('\n'),
    ['claims/ana.cobros.md', 'claims/ana.envios.md'])
  write(at.a, 'teams/pagos/backlog/ana.otro.md', milestoneText('ana.otro', ['sobrar']))
  fs.writeFileSync(path.join(at.one, 'ops.config.local.json'), '{mal')
  for (const args of [['claim', at.p1, 'ana.otro'], ['claim', at.p1, 'ana.cobros', '--here']]) {
    const broken = as(ANA1, at.one, args)
    assert.equal(broken.status, 2, args.join(' '))
    assert.match(broken.stderr, /^ops\.config\.local\.json no se puede leer .*: sin él no se sabe qué máquina es ésta/m)
  }
  assert.equal(fs.readFileSync(path.join(at.one, 'ops.config.local.json'), 'utf8'), '{mal', 'no lo reescribió')
})
