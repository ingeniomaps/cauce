'use strict'

// Caso 638: la migración lleva al árbol también el inbox y las acciones humanas de ops, por la CLI.

const { run } = require('../support/environment')
const { WHO, git, write, commitAll, machines } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const said = (result) => `${result.stdout}\n${result.stderr}`
const as = (ops, args) => run(args, ops, { ...WHO, ...ANA })
const INBOX = '# Inbox sin promover\n\nLa prosa de la instancia se queda.\n\n## Deuda\n\n'
  + '- **tope** — El reintento no tiene tope.\n  Se ve en el log de cobros.\n- una viñeta sin nombre\n\n## Ideas\n'
const PENDING = '---\ntask: cobrar\nstatus: pendiente\n---\n\nPedir la clave del proveedor.\n'
const RESOLVED = '---\ntask: cobrar\nstatus: resuelta 2026-11-30\n---\n\nYa se pidió.\n'

function bench(label) {
  const at = machines(label, 'sidecar', { people: TEAM })
  const planning = path.join(at.one, 'planning')
  fs.writeFileSync(path.join(planning, 'BACKLOG.md'), '# Backlog\n')
  fs.writeFileSync(path.join(planning, 'INBOX.md'), INBOX)
  write(planning, 'inbox/deuda/reintento.md', '- **reintento** — El cobro se reintenta sin tope.\n')
  write(planning, 'human/clave.md', PENDING)
  write(planning, 'human/vieja.md', RESOLVED)
  write(planning, 'human/beto.md', PENDING.replace('status:', 'for: beto\nstatus:'))
  commitAll(at.one, 'inbox y acciones de antes')
  return { ...at, planning }
}
const migrate = (at, ...args) => as(at.one, ['tasks', 'migrate', at.one, ...args])
const published = (at, rel) => git(at.remote, 'show', `tasks:${rel}`)
const inOps = (at, rel) => fs.existsSync(path.join(at.planning, rel))

test('con --apply el inbox y las acciones pendientes salen al alcance con prefijo, y se van de ops', () => {
  const at = bench('638-apply')
  const before = as(at.one, ['inbox', at.planning]).stdout
  const moved = migrate(at, '--to', 'teams/pagos', '--apply')
  assert.equal(moved.status, 0, said(moved))
  assert.match(moved.stdout, /inbox\/deuda\/reintento\.md → teams\/pagos\/inbox\/deuda\/ana\.reintento\.md/)
  assert.match(moved.stdout, /INBOX\.md «tope» → teams\/pagos\/inbox\/deuda\/ana\.tope\.md/)
  assert.match(moved.stdout, /human\/clave\.md → teams\/pagos\/human\/ana\.clave\.md, con for: ana \(no decía/)
  assert.match(moved.stdout, /1 viñeta\(s\) sin nombre quedan en INBOX\.md/)
  assert.match(moved.stdout, /1 acción\(es\) resuelta\(s\) quedan en ops/)
  assert.equal(published(at, 'teams/pagos/inbox/deuda/ana.reintento.md').stdout,
    '- **reintento** — El cobro se reintenta sin tope.\n')
  assert.equal(published(at, 'teams/pagos/inbox/deuda/ana.tope.md').stdout,
    '- **tope** — El reintento no tiene tope.\n  Se ve en el log de cobros.\n')
  assert.match(published(at, 'teams/pagos/human/ana.clave.md').stdout, /^for: ana$/m)
  assert.match(published(at, 'teams/pagos/human/ana.beto.md').stdout, /^for: beto$/m)
  assert.notEqual(published(at, 'teams/pagos/human/ana.vieja.md').status, 0, 'migró una resuelta')
  const queue = fs.readFileSync(path.join(at.planning, 'INBOX.md'), 'utf8')
  assert.doesNotMatch(queue, /\*\*tope\*\*|Se ve en el log/, 'la viñeta sigue en INBOX.md')
  assert.match(queue, /La prosa de la instancia se queda\.\n/)
  assert.match(queue, /^## Deuda\n\n- una viñeta sin nombre\n\n## Ideas$/m)
  assert.ok(!inOps(at, 'inbox/deuda/reintento.md') && !inOps(at, 'human/clave.md') && !inOps(at, 'human/beto.md'))
  assert.ok(inOps(at, 'human/vieja.md'), 'la resuelta salió de ops')
  assert.match(moved.stdout, /\(planning\/INBOX\.md, planning\/inbox\/deuda\/reintento\.md.*planning\/human\/clave\.md/)
  // Lo mismo se lee después que antes, ahora desde el alcance del equipo (R29).
  const after = as(at.one, ['inbox', at.planning]).stdout
  const entries = (listed) => listed.split('\n').filter((line) => /^ {2}- \*\*/.test(line)).sort()
  assert.deepEqual(entries(after), entries(before))
  assert.equal(entries(after).length, 2)
  assert.match(as(at.one, ['human', at.planning]).stdout, /teams\/pagos\/human\/ana\.clave\.md/)
  // Y desde la otra máquina, quien es del equipo las ve en el alcance compartido.
  const teammate = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
  const other = path.join(at.two, 'planning')
  assert.equal(run(['tasks', 'sync', at.two], at.two, { ...WHO, ...teammate }).status, 0)
  assert.deepEqual(entries(run(['inbox', other], at.two, { ...WHO, ...teammate }).stdout), entries(after))
  assert.match(run(['human', other], at.two, { ...WHO, ...teammate }).stdout,
    /\| cobrar \| pendiente \|.*teams\/pagos\/human\/ana\.clave\.md \| teams\/pagos \|/)
  assert.doesNotMatch(said(as(at.one, ['check', at.planning])), /el planning\/ de ops tiene/)
})

test('a people/<yo> van sin prefijo, y sin hitos en cola igual hay algo que migrar', () => {
  const at = bench('638-own')
  const moved = migrate(at, '--to', 'people/ana', '--apply')
  assert.equal(moved.status, 0, said(moved))
  assert.doesNotMatch(moved.stdout, /no hay nada que migrar/)
  assert.equal(published(at, 'people/ana/inbox/deuda/reintento.md').status, 0)
  assert.match(published(at, 'people/ana/human/clave.md').stdout, /^for: ana$/m)
})

test('sin --apply lista inbox y acciones y no escribe nada; check junta hitos, inbox y acciones', () => {
  const at = bench('638-dry')
  write(at.planning, 'backlog/envios.md', '## Hito envios — Envíos\n\n- [ ] **enviar** [lite] — x. '
    + '_Aceptación: y._\n')
  const before = git(at.one, 'status', '--porcelain').stdout
  const listed = migrate(at, '--to', 'teams/pagos')
  assert.equal(listed.status, 0, said(listed))
  assert.match(listed.stdout, /^5 elemento\(s\) del planning\/ de ops irían al árbol:$/m)
  assert.match(listed.stdout, /human\/clave\.md → teams\/pagos\/human\/ana\.clave\.md/)
  assert.equal(git(at.one, 'status', '--porcelain').stdout, before)
  assert.match(as(at.one, ['--help']).stdout, /^ {2}ops tasks migrate <ops-root> --to <alcance> \[--apply\]$/m)
  const checked = said(as(at.one, ['check', at.planning]))
  assert.match(checked, /de ops tiene 1 hito\(s\) en cola, 2 entrada\(s\) de inbox y 2 /)
})

test('CRLF y BOM no cambian lo que se lleva, y lo que no se puede nombrar se queda', () => {
  const at = bench('638-crlf')
  fs.writeFileSync(path.join(at.planning, 'INBOX.md'), `\uFEFF${INBOX.replace(/\n/g, '\r\n')}`)
  write(at.planning, 'human/clave.md', `\uFEFF${PENDING}`)
  write(at.planning, 'human/ana.md', PENDING)
  write(at.planning, 'human/beto.md', PENDING.replace('status:', 'for: beto\nstatus:'))
  write(at.planning, 'inbox/ideas/suelta.md', '- una idea sin nombre\n')
  const moved = migrate(at, '--to', 'people/ana', '--apply')
  assert.equal(moved.status, 0, said(moved))
  assert.match(published(at, 'people/ana/inbox/deuda/tope.md').stdout, /^- \*\*tope\*\*/)
  assert.match(published(at, 'people/ana/human/clave.md').stdout, /^---\nfor: ana\n/)
  assert.match(moved.stdout, /human\/beto\.md → people\/ana\/human\/beto\.md, con for: beto, que no lee tu carpeta/)
  assert.match(moved.stdout, /1 archivo\(s\) de inbox\/ sin una entrada con nombre quedan en ops/)
  assert.ok(inOps(at, 'inbox/ideas/suelta.md'))
  const kept = INBOX.replace(/- \*\*tope\*\*.*\n.*\n/, '').replace(/\n/g, '\r\n')
  assert.equal(fs.readFileSync(path.join(at.planning, 'INBOX.md'), 'utf8'), `\uFEFF${kept}`)
  assert.doesNotMatch(said(as(at.one, ['check', at.planning])), /el planning\/ de ops tiene/)
  const team = bench('638-self')
  write(team.planning, 'human/ana.md', PENDING)
  assert.equal(migrate(team, '--to', 'teams/pagos', '--apply').status, 0)
  assert.equal(published(team, 'teams/pagos/human/ana.ana.md').status, 0)
})

test('check avisa del inbox y las acciones de ops con el modo prendido', () => {
  const at = bench('638-check')
  assert.match(said(as(at.one, ['check', at.planning])), new RegExp('el planning/ de ops tiene 2 '
    + 'entrada\\(s\\) de inbox y 2 acción\\(es\\) humana\\(s\\) pendiente\\(s\\) con el modo de tareas prendido: '
    + '.*ops tasks migrate'))
  fs.writeFileSync(path.join(at.planning, 'INBOX.md'), '# Inbox\n\n## Deuda e ideas\n\n- **doble** — x.\n')
  assert.match(said(as(at.one, ['check', at.planning])), /de ops tiene 2 entrada\(s\) de inbox y 2 acción/)
  const why = () => said(as(at.one, ['check', at.planning])).match(/prendido: (.*?)\. Llevalos/)[1]
  const actions = ['clave.md', 'beto.md']
  for (const file of actions) fs.renameSync(path.join(at.planning, 'human', file), path.join(at.one, file))
  assert.equal(why(), 'el inbox no está en ningún alcance del árbol')
  for (const file of actions) fs.renameSync(path.join(at.one, file), path.join(at.planning, 'human', file))
  fs.writeFileSync(path.join(at.planning, 'INBOX.md'), '# Inbox\n\n## Deuda\n')
  fs.rmSync(path.join(at.planning, 'inbox/deuda/reintento.md'))
  assert.equal(why(), 'las acciones humanas no están en ningún alcance del árbol')
})

test('se niega con una entrada doble, una acción sin estado o un nombre repetido, y no escribe nada', () => {
  for (const [label, rel, text, why] of [
    ['double', 'inbox/ideas/dos.md', '- **dos** — Una.\n- **otra** — Dos.\n',
      /inbox\/ideas\/dos\.md tiene 2 entradas con nombre: partilo/],
    ['state', 'human/rota.md', '---\ntask: cobrar\nstatus: hecha\n---\n\nX.\n', /human\/rota\.md: el status «hecha»/],
    ['twice', 'inbox/deuda/tope.md', '- **tope** — Otra vez.\n',
      /INBOX\.md «tope» y inbox\/deuda\/tope\.md van los dos/],
  ]) {
    const at = bench(`638-refuse-${label}`)
    write(at.planning, rel, text)
    const refused = migrate(at, '--to', 'teams/pagos', '--apply')
    assert.equal(refused.status, 1, `${label}: ${said(refused)}`)
    assert.match(said(refused), why, label)
    assert.ok(inOps(at, 'human/clave.md') && inOps(at, 'inbox/deuda/reintento.md'), label)
    assert.notEqual(published(at, 'teams/pagos/human/ana.clave.md').status, 0, `${label}: publicó`)
  }
})

test('el plan: el nombre del archivo sale de la entrada, sin doble prefijo, y una entrada sin nombre se niega', () => {
  const MG = require('../../engine/planning/migrate')
  const plan = (scope, extra) => MG.plan({ scope, me: 'ana', queue: '# B\n', files: [], busy: new Set(),
    has: () => false, inbox: '', entries: [], human: [], ...extra })
  const accented = plan('teams/pagos', { entries: [{ file: 'inbox/ideas/x.md', section: 'ideas',
    text: '- **Migración rápida** — x.\n' }] })
  assert.deepEqual(accented.moves.map((one) => one.rel), ['teams/pagos/inbox/ideas/ana.migracion-rapida.md'])
  const own = plan('teams/pagos', { human: [{ file: 'human/ana.clave.md', text: PENDING }] })
  assert.deepEqual(own.moves.map((one) => one.rel), ['teams/pagos/human/ana.clave.md'])
  const blank = plan('people/ana', { entries: [{ file: 'inbox/ideas/x.md', section: 'ideas',
    text: '- **!!** — x.\n' }] })
  assert.match(blank.errors[0], /inbox\/ideas\/x\.md: la entrada «!!» no da un nombre de archivo/)
  const outside = plan('people/ana', { inbox: '# Inbox\n\n- **slug-del-item** — El ejemplo del molde.\n\n## Deuda\n' })
  assert.deepEqual([outside.moves, outside.inbox], [[], null], 'llevó una viñeta que no está en una sección')
  const both = plan('teams/pagos', { human: [{ file: 'human/clave.md', text: PENDING },
    { file: 'human/ana.clave.md', text: PENDING }] })
  assert.match(both.errors.join('\n'), /human\/ana\.clave\.md y human\/clave\.md van los dos a teams\/pagos\/human/)
  const there = plan('people/ana', { has: () => true, human: [{ file: 'human/clave.md', text: PENDING }] })
  assert.match(there.errors[0], /people\/ana\/human\/clave\.md ya está en el árbol: renombrá una de las dos acciones/)
  const twoNames = plan('people/ana', { inbox: '## Deuda e ideas\n\n- **doble** — x.\n' })
  assert.deepEqual(twoNames.moves.map((one) => one.rel), ['people/ana/inbox/deuda/doble.md'])
  const kept = plan('people/ana', { human: [{ file: 'human/c.md', text: '---\nstatus: pendiente\nfor: beto\n---\n' }] })
  assert.equal(kept.moves[0].text, '---\nstatus: pendiente\nfor: beto\n---\n')
})

// Caso 715: en las tres salidas, la vista previa, el --apply y la que ya no tiene nada que mover.
test('migrate nombra las filas pendientes de HUMAN_ACTIONS.md que se quedan en ops, sin afirmar que no hay', () => {
  const at = bench('715-table')
  const table = path.join(at.planning, 'HUMAN_ACTIONS.md')
  fs.appendFileSync(table, '| cobrar | pendiente | Ready | Abrir la cuenta del proveedor. |\n'
    + '| cobrar | resuelta | Ready | Ya se abrió. |\n')
  commitAll(at.one, 'una fila pendiente y una resuelta en la tabla')
  const stays = new RegExp('^1 fila\\(s\\) pendiente\\(s\\) de HUMAN_ACTIONS\\.md quedan en ops: siguen bloqueando '
    + 'y se resuelven ahí, por PR$', 'm')
  const preview = migrate(at, '--to', 'people/ana')
  assert.equal(preview.status, 0, said(preview))
  assert.match(preview.stdout, stays, 'la vista previa')
  const applied = migrate(at, '--to', 'people/ana', '--apply')
  assert.equal(applied.status, 0, said(applied))
  assert.match(applied.stdout, stays, 'el --apply')
  commitAll(at.one, 'migrado')
  const after = migrate(at, '--to', 'people/ana')
  assert.equal(after.status, 0, said(after))
  assert.match(after.stdout, stays, 'sin nada que mover')
  assert.doesNotMatch(after.stdout, /ni acciones humanas pendientes/, 'no afirma lo que no miró')
  assert.match(fs.readFileSync(table, 'utf8'), /\| cobrar \| pendiente \| Ready \| Abrir la cuenta/,
    'la fila no se mueve')
})

// Revisión del 715: una fila con un estado fuera del vocabulario también bloquea (`pendingHumanActions`), y se cuenta.
test('migrate cuenta también la fila de HUMAN_ACTIONS.md con un estado fuera del vocabulario', () => {
  const at = bench('715-table-unknown')
  fs.appendFileSync(path.join(at.planning, 'HUMAN_ACTIONS.md'), '| cobrar | pendiente | Ready | Abrir la cuenta. |\n'
    + '| pagar | en espera | Ready | Firmar el contrato. |\n| cerrar | resuelta | Ready | Ya se cerró. |\n')
  commitAll(at.one, 'tres filas en la tabla')
  const preview = migrate(at, '--to', 'people/ana')
  assert.equal(preview.status, 0, said(preview))
  assert.match(preview.stdout, /^2 fila\(s\) pendiente\(s\) de HUMAN_ACTIONS\.md quedan en ops/m, preview.stdout)
})
