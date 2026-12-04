'use strict'

// Caso 592: `ops claim` reclama hitos de equipo y globales del árbol de tareas y lo publica en el momento, y
// `ops release <hito>` lo suelta. Banco de dos máquinas fuera del temporal (`tasks-bench.js`), con ana en la primera
// y beto en la segunda, y el CLI real.

const { run, outsideTempRoot } = require('../support/environment')
const { WHO, git, ok, rev, status, write, sync, commitAll, machines, publishedAfterFirstFetch } = require(
  '../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const milestoneText = (id, tasks, owner = 'ana') => `---\norder: 1\n${owner ? `owner: ${owner}\n` : ''}---\n\n`
  + `## Hito ${id} — ${id}\n\n${tasks.map((one) => `- [ ] **${one}** [lite] — Hace ${one}. _Aceptación: anda._ `
    + '(service: api)\n').join('')}`
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'

// Dos máquinas con los hitos del caso ya publicados: uno personal de ana, dos de su equipo y uno global.
function bench(label, mode = 'sidecar', extra = {}) {
  const at = machines(label, mode, { people: TEAM })
  const seed = { 'people/ana/backlog/propio.md': milestoneText('propio', ['sumar'], ''),
    'teams/pagos/backlog/ana.cobros.md': milestoneText('ana.cobros', ['cobrar', 'reembolsar']),
    'teams/pagos/backlog/ana.envios.md': milestoneText('ana.envios', ['enviar']),
    'global/backlog/ana.release.md': milestoneText('ana.release', ['etiquetar']), ...extra }
  for (const [rel, text] of Object.entries(seed)) write(at.a, rel, text)
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, OTHER).status, 0)
  return { ...at, p1: path.join(at.one, 'planning'), p2: path.join(at.two, 'planning') }
}
const as = (who, ops, args, extra = {}) => run(args, ops, { ...WHO, ...who, ...extra })
const shown = (dir, ref, rel) => git(dir, 'show', `${ref}:${rel}`)
const subjects = (remote) => git(remote, 'log', '--format=%s', 'tasks').stdout.trim().split('\n')
const NOT_YET = /todavía no lo hace/

test('tomar una tarea de un hito libre reclama el hito y reserva la tarea, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`claims-tree-task-${mode}`, mode)
    const taken = as(ANA, at.one, ['claim', at.p1, 'cobrar'])
    assert.equal(taken.status, 0, `${mode}: ${taken.stderr}`)
    assert.match(taken.stdout, /^✓ cobrar tomada por ana$/m, mode)
    assert.match(taken.stdout, /hito ana\.cobros reclamado entero y publicado en el árbol de tareas \([0-9a-f]{8}\)/)
    const claim = fs.readFileSync(path.join(at.a, 'claims', 'ana.cobros.md'), 'utf8')
    assert.match(claim, /^milestone: ana\.cobros\nowner: ana\nstarted: \d{4}-\d{2}-\d{2}\nmachine: [0-9a-f]{12}\n---/m,
      mode)
    assert.match(fs.readFileSync(path.join(at.a, 'people/ana/claims/cobrar.md'), 'utf8'), /^runner: r1$/m, mode)
    assert.equal(subjects(at.remote)[0], 'claim ana.cobros (ana)', mode)
    assert.equal(shown(at.remote, 'tasks', 'claims/ana.cobros.md').stdout, claim, `${mode}: salió el reclamo`)
    assert.equal(shown(at.remote, 'tasks', 'people/ana/claims/cobrar.md').status, 0, `${mode}: y la reserva con él`)
    assert.doesNotMatch(taken.stdout, /cierre del día/, `${mode}: la reserva ya salió`)
    assert.deepEqual(status(at.a), [], mode)
    assert.doesNotMatch(taken.stdout + taken.stderr, NOT_YET, mode)
  }
})

test('un hito reclamado por beto: ana no recibe cobrar de context y claim cobrar dice que lo tiene beto', () => {
  const at = bench('claims-tree-other')
  assert.equal(as(OTHER, at.two, ['claim', at.p2, 'ana.cobros']).status, 0)
  assert.equal(sync(at.one, ANA).status, 0)
  const offered = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json', '--hito', 'ana.cobros']).stdout)
  assert.equal(offered.task, null)
  assert.deepEqual(offered.taken.map((one) => `${one.slug} ${one.owner}`), ['cobrar beto', 'reembolsar beto'])
  const text = as(ANA, at.one, ['context', at.p1, '--hito', 'ana.cobros']).stdout
  assert.match(text, /^TAKEN {2}cobrar \(beto, hito ana\.cobros\)$/m)
  for (const args of [['claim', at.p1, 'cobrar'], ['worktree', at.p1, 'cobrar'],
    ['done', at.p1, 'cobrar', '--fields', '/dev/null']]) {
    const refused = as(ANA, at.one, args)
    assert.equal(refused.status, 1, `${args[0]}: ${refused.stderr}`)
    assert.match(refused.stderr, /cobrar es del hito ana\.cobros \(teams\/pagos\), que tiene beto desde \d{4}-/,
      args[0])
  }
  const milestone = as(ANA, at.one, ['claim', at.p1, 'ana.cobros'])
  assert.equal(milestone.status, 1)
  assert.match(milestone.stderr, /^ana\.cobros lo tiene beto desde \d{4}-\d{2}-\d{2}: sus tareas las toma quien /m)
  assert.equal(as(ANA, at.one, ['release', at.p1, 'ana.cobros']).status, 1, 'soltar lo de otro no es de ana')
  const task = as(ANA, at.one, ['release', at.p1, 'cobrar'])
  assert.equal(task.status, 1, task.stderr)
  assert.match(task.stderr, /^cobrar la tiene beto con el hito ana\.cobros: la suelta beto\.$/m)
  assert.deepEqual(offered.taken.map((one) => one.milestone), ['ana.cobros', 'ana.cobros'], 'context dice de qué hito')
  assert.equal(fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')), false)
})

test('si beto lo publica después de que ana integró, ana lo pierde al publicar y no queda nada suyo', () => {
  const at = bench('claims-tree-lost')
  const head = publishedAfterFirstFetch(at, [at.a, at.one],
    () => assert.equal(as(OTHER, at.two, ['claim', at.p2, 'ana.cobros']).status, 0))
  const lost = as(ANA, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(lost.status, 1, lost.stdout)
  assert.match(lost.stderr, /ana\.cobros ya lo tenía beto al integrar: no quedó ni el reclamo ni la reserva de cobrar/)
  assert.match(fs.readFileSync(path.join(at.a, 'claims', 'ana.cobros.md'), 'utf8'), /^owner: beto$/m,
    'queda el de quien lo ganó')
  assert.equal(fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')), false)
  assert.equal(rev(at.remote, 'tasks'), head, 'ana no publicó nada')
  assert.deepEqual(status(at.a), [])
})

test('si otra máquina lo suelta después de que release integró, release dice que ya estaba soltado', () => {
  const at = bench('claims-tree-released-late')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  const head = publishedAfterFirstFetch(at, [at.a, at.one], () => {
    ok(at.b, 'pull', '-q', 'origin', 'tasks')
    ok(at.b, 'rm', '-q', 'claims/ana.cobros.md')
    ok(at.b, 'commit', '-q', '-m', 'soltado desde la otra máquina')
    ok(at.b, 'push', '-q', 'origin', 'tasks')
  })
  const released = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 0, released.stderr)
  assert.match(released.stdout, /^= ana\.cobros ya estaba soltado en el árbol integrado: no había nada que publicar$/m)
  assert.equal(rev(at.remote, 'tasks'), head, 'ana no publicó nada')
  assert.deepEqual(status(at.a), [])
})

test('varios hitos salen en un solo commit, con los dos archivos; con 3 no avisa y con 4 sí', () => {
  const extra = { 'teams/pagos/backlog/ana.extra.md': milestoneText('ana.extra', ['sobrar']) }
  const at = bench('claims-tree-many', 'sidecar', extra)
  const before = rev(at.remote, 'tasks')
  const two = as(ANA, at.one, ['claim', at.p1, 'ana.cobros', 'ana.release', 'ana.cobros'])
  assert.equal(two.status, 0, two.stderr)
  assert.match(two.stdout, /^✓ hitos ana\.cobros, ana\.release reclamados enteros y publicados/m)
  assert.equal(git(at.remote, 'rev-list', '--count', `${before}..tasks`).stdout.trim(), '1')
  assert.equal(subjects(at.remote)[0], 'claim ana.cobros ana.release (ana)')
  assert.deepEqual(git(at.remote, 'show', '--name-only', '--format=', 'tasks').stdout.trim().split('\n'),
    ['claims/ana.cobros.md', 'claims/ana.release.md'])
  const third = as(ANA, at.one, ['claim', at.p1, 'ana.envios', 'ana.cobros'])
  assert.equal(third.status, 0, third.stderr)
  assert.match(third.stdout, /^= ana\.cobros ya era tuyo desde /m)
  assert.equal(third.stderr, '', 'con 3 no avisa')
  const fourth = as(ANA, at.one, ['claim', at.p1, 'ana.extra'])
  assert.equal(fourth.status, 0, fourth.stderr)
  assert.match(fourth.stderr, /⚠ tenés 4 hitos reclamados a la vez: reclamar es comprometerse, no reservar/)
})

test('dos runners de una persona no reciben la misma tarea de un hito reclamado', () => {
  const at = bench('claims-tree-runners')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  const R2 = { ...ANA, CAUCE_RUNNER: 'r2' }
  const offered = JSON.parse(as(R2, at.one, ['context', at.p1, '--json', '--hito', 'ana.cobros']).stdout)
  assert.equal(offered.task.slug, 'reembolsar', 'cobrar la tiene r1')
  assert.deepEqual(offered.taken.map((one) => `${one.slug} ${one.runner}`), ['cobrar r1'])
  const again = as(R2, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(again.status, 1)
  assert.match(again.stderr, /cobrar la tenés vos, tomada el .* desde el runner r1/)
  const second = as(R2, at.one, ['claim', at.p1, 'reembolsar'])
  assert.equal(second.status, 0, second.stderr)
  assert.doesNotMatch(second.stdout, /reclamado entero/, 'el hito ya era suyo: no se vuelve a publicar')
  assert.match(second.stdout, new RegExp('reservada en tu carpeta del árbol de tareas: la ven tus runners de esta '
    + 'máquina, y sale con tu cierre del día —el primer ops tasks sync desde las 23:59, que lanzan el fin de sesión y, '
    + 'como mucho cada 30 minutos, el de turno \\(Codex sólo tiene el de sesión, y Antigravity sólo el de turno\\)— o '
    + 'con lo próximo que publiques \\(ops tasks sync --now lo adelanta\\)$', 'm'))
})

test('un reclamo de hito no es una reserva: runners no lo lista y check no lo da por abandonado', () => {
  const at = bench('claims-tree-absent')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'ana.cobros']).status, 0)
  const file = path.join(at.a, 'claims', 'ana.cobros.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^started: .*$/m, 'started: 2026-01-05'))
  assert.deepEqual(JSON.parse(as(ANA, at.one, ['runners', at.p1, '--json']).stdout), [])
  const checked = as(ANA, at.one, ['check', at.p1])
  assert.equal(checked.status, 0, checked.stderr)
  assert.doesNotMatch(checked.stdout + checked.stderr, /ana\.cobros sin avanzar|no hay commits de la tarea/)
  const context = as(ANA, at.one, ['context', at.p1]).stdout
  assert.doesNotMatch(context, /^CLAIM {2}.*ana\.cobros/m)
})

test('con CAUCE_DELEGATED=1 el reclamo llega a la rama tasks del bare', () => {
  const at = bench('claims-tree-delegated')
  const taken = as(ANA, at.one, ['claim', at.p1, 'cobrar'], { CAUCE_DELEGATED: '1' })
  assert.equal(taken.status, 0, taken.stderr)
  assert.equal(shown(at.remote, 'tasks', 'claims/ana.cobros.md').status, 0)
  assert.doesNotMatch(taken.stdout, /reservada en tu carpeta/, 'el consejo sigue callado')
})

test('sin red, claim sale con 1 y no quedan claims/<hito>.md ni la reserva', () => {
  const at = bench('claims-tree-offline')
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  try {
    for (const args of [['claim', at.p1, 'cobrar'], ['claim', at.p1, 'ana.cobros', 'ana.release']]) {
      const refused = as(ANA, at.one, args)
      assert.equal(refused.status, 1, refused.stdout)
      assert.match(refused.stderr, /^sin red, el reclamo de ana\.cobros.* no salió .*: un hito no se toma hasta /m)
      assert.deepEqual(fs.readdirSync(path.join(at.a, 'claims')), [], args.join(' '))
      assert.equal(fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')), false)
      assert.deepEqual(status(at.a), [], 'ni en disco ni en el índice')
    }
  } finally { fs.renameSync(away, at.remote) }
  const later = as(ANA, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(later.status, 0, later.stderr)
})

test('soltar un hito propio lo saca de la rama tasks del bare; sin red sigue reclamado', () => {
  const at = bench('claims-tree-release')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  const busy = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(busy.status, 1)
  assert.match(busy.stderr, /ana\.cobros tiene cobrar tomada\(s\) por vos: soltalas o cerralas antes/)
  assert.equal(as(ANA, at.one, ['release', at.p1, 'cobrar']).status, 0)
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  try {
    const offline = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
    assert.equal(offline.status, 1)
    assert.match(offline.stderr, /^sin red, soltar ana\.cobros no salió .*: sigue reclamado a tu nombre/m)
    assert.match(fs.readFileSync(path.join(at.a, 'claims', 'ana.cobros.md'), 'utf8'), /^owner: ana$/m)
  } finally { fs.renameSync(away, at.remote) }
  const released = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 0, released.stderr)
  assert.match(released.stdout, /^✓ ana\.cobros soltado y publicado en el árbol de tareas \([0-9a-f]{8}\)/m)
  assert.equal(shown(at.remote, 'tasks', 'claims/ana.cobros.md').status, 128)
  assert.equal(subjects(at.remote)[0], 'publish ana: 1 claim, 1 reservation')
  assert.equal(sync(at.two, OTHER).status, 0)
  assert.equal(as(OTHER, at.two, ['claim', at.p2, 'ana.cobros']).status, 0, 'beto ya lo puede tomar')
  const free = as(ANA, at.one, ['release', at.p1, 'ana.envios'])
  assert.equal(free.status, 2)
  assert.match(free.stderr, /ana\.envios no está reclamado por nadie/)
})

test('cerrar una tarea de un hito reclamado escribe su entrada en la raíz del árbol a nombre de quien lo tiene', () => {
  const at = bench('claims-tree-done')
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  const free = as(ANA, at.one, ['done', at.p1, 'cobrar', '--fields', fields])
  assert.equal(free.status, 1)
  assert.match(free.stderr, /cobrar es del hito compartido ana\.cobros \(teams\/pagos\), que no reclamó nadie: se /)
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'cobrar']).status, 0)
  const queued = fs.readFileSync(path.join(at.a, 'teams/pagos/backlog/ana.cobros.md'), 'utf8')
  const closed = as(ANA, at.one, ['done', at.p1, 'cobrar', '--fields', fields])
  assert.equal(closed.status, 0, `${closed.stdout}\n${closed.stderr}`)
  assert.match(fs.readFileSync(path.join(at.a, 'done', 'cobrar.md'), 'utf8'), /^ {2}owner: ana$/m)
  assert.equal(fs.readFileSync(path.join(at.a, 'teams/pagos/backlog/ana.cobros.md'), 'utf8'), queued, 'el hito igual')
  assert.equal(fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')), false, 'la reserva se suelta')
})

test('un hito personal no se reclama; hitos y tareas mezclados, o dos tareas, no; lo que no existe tampoco', () => {
  const at = bench('claims-tree-refused')
  const cases = [
    [['propio'], 1, /^propio es un hito personal: no se reclama/m],
    [['ana.cobros', 'cobrar'], 2, /mezcla hitos y tareas/],
    [['cobrar', 'enviar'], 2, /^cobrar enviar son 2 tareas, y un runner lleva una a la vez/m],
    [['cobrar', 'potenciar'], 2, /^potenciar no está en BACKLOG/m],
  ]
  for (const [names, code, said] of cases) {
    const refused = as(ANA, at.one, ['claim', at.p1, ...names])
    assert.equal(refused.status, code, `${names}: ${refused.stderr}`)
    assert.match(refused.stderr, said, names.join(' '))
  }
  assert.equal(fs.existsSync(path.join(at.a, 'claims')), false, 'nada se escribió')
  assert.deepEqual(subjects(at.remote).slice(0, 1), ['hitos'])
  const personal = as(ANA, at.one, ['release', at.p1, 'propio'])
  assert.equal(personal.status, 1, 'una negativa, como en claim')
  assert.match(personal.stderr, /propio es un hito personal: no se reclama, así que no hay qué soltar/)
})

test('context ofrece la tarea de un hito libre y dice que tomarla lo reclama, sin el freno de antes', () => {
  const at = bench('claims-tree-context', 'sidecar', { 'people/ana/backlog/propio.md': '' })
  const text = as(ANA, at.one, ['context', at.p1]).stdout
  assert.match(text, /^TASK {3}cobrar \[lite\]/m)
  assert.match(text, /^CLAIM {2}libre — tomala con `ops claim <planning> cobrar`: reclama el hito ana\.cobros entero$/m)
  assert.doesNotMatch(text, NOT_YET)
  assert.doesNotMatch(text, /^TREE /m)
  const json = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
  assert.equal(json.task.claimsMilestone, 'ana.cobros')
  // El archivo de la tarea es relativo a la carpeta del hito, también antes de reclamarlo: así lo lee Classify.
  assert.equal(path.join(json.task.base, json.task.file), path.join(at.a, 'teams/pagos/backlog/ana.cobros.md'))
  assert.equal(json.task.doneFile, path.join(at.a, 'done', 'cobrar.md'))
  assert.equal(json.shared, undefined)
  const named = as(ANA, at.one, ['context', at.p1, '--hito', 'ana.release'])
  assert.equal(named.status, 0, named.stderr)
  assert.match(named.stdout, /^TASK {3}etiquetar/m)
})

test('el reclamo de un hito se lee como se escribe, con machine si viene, y su validador mira el archivo', () => {
  const CL = require('../../engine/planning/claims')
  const dir = outsideTempRoot('claims-tree-format')
  const one = { milestone: 'ana.cobros', owner: 'ana', started: '2026-11-27' }
  write(dir, 'claims/ana.cobros.md', CL.milestoneContent(one))
  write(dir, 'claims/ana.release.md', CL.milestoneContent({ milestone: 'ana.otro', owner: '', started: 'ayer',
    machine: 'm-1' }))
  write(dir, 'claims/README.md', 'no es un reclamo\n')
  const read = CL.readMilestones(dir)
  assert.deepEqual(read.map((claim) => [claim.milestone, claim.owner, claim.started, claim.machine]),
    [['ana.cobros', 'ana', '2026-11-27', ''], ['ana.release', '', 'ayer', 'm-1']])
  const at = 'claims/ana.release.md'
  assert.deepEqual(CL.validateMilestones(read), [`${at}: declara milestone "ana.otro" y el archivo reclama ana.release`,
    `${at}: falta owner, la clave de quien lo tomó`, `${at}: started debe ser AAAA-MM-DD`])
  assert.deepEqual(CL.readMilestones(path.join(dir, 'nada')), [])
})

test('un hito de una línea se reclama desde ella, y el que otro escribió después de leer no se pisa', () => {
  const lined = milestoneText('ana.envios', ['enviar']).replace('order: 1\n', 'order: 1\nline: pagos\n')
  const at = bench('claims-tree-line', 'sidecar', { 'teams/pagos/backlog/ana.envios.md': lined })
  const refused = as(ANA, at.one, ['claim', at.p1, 'ana.envios'])
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /^ana\.envios es de la línea pagos: se toma con --line pagos/m)
  // La vista no lo veía reclamado y el archivo ya está: con `wx` gana el que estaba, y lo propio no se rehace.
  const CT = require('../../engine/cli/claims-tree')
  const view = { tree: { dir: at.a } }
  const stale = { file: 'backlog/ana.cobros.md', scope: 'teams/pagos' }
  write(at.a, 'claims/ana.cobros.md', '---\nmilestone: ana.cobros\nowner: beto\nstarted: 2026-11-20\n---\n')
  assert.deepEqual(CT.writeClaims([{ file: 'backlog/ana.release.md' }, stale], 'ana', view), { created: [],
    refuse: 'ana.cobros lo tiene beto desde 2026-11-20: sus tareas las toma quien lo reclamó.' })
  assert.equal(fs.existsSync(path.join(at.a, 'claims', 'ana.release.md')), false, 'lo creado antes se deshizo')
  write(at.a, 'claims/ana.cobros.md', '---\nmilestone: ana.cobros\nowner: ana\nstarted: 2026-11-20\n---\n')
  assert.deepEqual(CT.writeClaims([stale], 'ana', view), { created: [] })
})

test('si el push de ana choca con el de beto en el mismo instante, vuelve a integrar y lo pierde con su nombre', () => {
  const at = bench('claims-tree-race')
  const before = rev(at.remote, 'tasks')
  assert.equal(as(OTHER, at.two, ['claim', at.p2, 'ana.cobros']).status, 0)
  const won = rev(at.remote, 'tasks')
  ok(at.remote, 'update-ref', 'refs/heads/tasks', before)
  // Beto entra mientras el push de ana está adentro: el remoto lo rechaza con «incorrect old value provided».
  const hook = path.join(at.remote, 'hooks', 'pre-receive')
  fs.writeFileSync(hook, `#!/bin/sh\nenv -u GIT_QUARANTINE_PATH git update-ref refs/heads/tasks ${won}\nrm -- "$0"\n`)
  fs.chmodSync(hook, 0o755)
  const lost = as(ANA, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(lost.status, 1, lost.stdout)
  assert.match(lost.stderr, /^ana\.cobros ya lo tenía beto al integrar: no quedó ni el reclamo ni la reserva de /m)
  assert.doesNotMatch(lost.stderr, /incorrect old value/)
  assert.equal(rev(at.remote, 'tasks'), won)
  assert.equal(fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')), false)
})

test('de dos hitos que salen juntos, perder uno deja sin reclamar los dos, y el mensaje lo dice', () => {
  const at = bench('claims-tree-lost-two')
  publishedAfterFirstFetch(at, [at.a, at.one],
    () => assert.equal(as(OTHER, at.two, ['claim', at.p2, 'ana.release']).status, 0))
  const lost = as(ANA, at.one, ['claim', at.p1, 'ana.cobros', 'ana.release'])
  assert.equal(lost.status, 1, lost.stdout)
  assert.match(lost.stderr, /^ana\.release ya lo tenía beto al integrar: no quedó el reclamo; tampoco el de /m)
  assert.match(lost.stderr, /tampoco el de ana\.cobros, porque los reclamos salen juntos o no sale ninguno/)
  assert.equal(fs.existsSync(path.join(at.a, 'claims', 'ana.cobros.md')), false)
  assert.deepEqual(status(at.a), [])
})
