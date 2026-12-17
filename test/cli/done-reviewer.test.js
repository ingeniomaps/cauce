'use strict'

// Caso 601: ana pasa a Review lo que construyó con `ops review`, y beto, desde otra máquina, lo cierra con
// `ops done --reviewer`. Lo que se mira: a nombre de quién queda la entrada, que salga al bare en el momento, que la
// reserva de ana siga, y que sin la clave `tasks` nada cambie. Ana trabaja en m1 y beto en m2, sobre el mismo bare.

const { run } = require('../support/environment')
const { WHO, git, ok, write, sync, commitAll, machines, publishedAfterFirstFetch } = require('../support/tasks-bench')
const { publishable } = require('../../engine/planning/publishable')
const { TRANSIENT } = require('../../engine/cli/done-review')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] }, carla: { ids: ['carla@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const REVIEWER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const PR = 'https://forge.example.com/acme/api/pull/7'
const line = (slug) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ (service: api)\n`
const milestoneText = (id, tasks, owner = '') => `---\norder: 1\n${owner ? `owner: ${owner}\n` : ''}---\n\n`
  + `## Hito ${id} — ${id}\n\n${tasks.map(line).join('')}`
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'
const said = (result) => `${result.stdout}\n${result.stderr}`
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const subject = (at) => git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim()

// Ana reserva `dividir` de su hito personal y `cobrar` del de equipo, que reclama; `review` las pasa a Review salvo
// que se pida que no. Beto trae todo a m2.
function bench(label, { mode = 'sidecar', review = ['dividir', 'cobrar'], heading = 'propio' } = {}) {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'people/ana/backlog/propio.md', milestoneText(heading, ['dividir', 'restar']))
  write(at.a, 'people/beto/backlog/suyo.md', milestoneText('suyo', ['facturar']))
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', milestoneText('ana.cobros', ['cobrar'], 'ana'))
  write(at.a, 'teams/pagos/backlog/ana.libre.md', milestoneText('ana.libre', ['suelta'], 'ana'))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const p1 = path.join(at.one, 'planning')
  assert.equal(as(ANA, at.one, ['claim', p1, 'dividir']).status, 0)
  assert.equal(as({ ...ANA, CAUCE_RUNNER: 'r2' }, at.one, ['claim', p1, 'cobrar']).status, 0)
  for (const slug of review) {
    const moved = as(ANA, at.one, ['review', p1, slug, '--pr', PR])
    assert.equal(moved.status, 0, said(moved))
  }
  assert.equal(sync(at.two, REVIEWER).status, 0)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, fields, p1, p2: path.join(at.two, 'planning') }
}
const close = (at, slug, extra = ['--reviewer'], fields = at.fields) => as(REVIEWER, at.two, ['done', at.p2, slug,
  '--fields', fields, ...extra])
const entry = (at, slug) => fs.readFileSync(path.join(at.b, 'done', `${slug}.md`), 'utf8')

test('ops review publica en el momento la reserva en Review, con la rama y el PR, y beto la recibe', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`601-review-${mode}`, { mode, review: [] })
    const moved = as(ANA, at.one, ['review', at.p1, 'dividir', '--pr', PR])
    assert.equal(moved.status, 0, `${mode}: ${said(moved)}`)
    assert.match(moved.stdout, /^✓ dividir publicada en Review: tu reserva dice rama task\/dividir y PR https:/m, mode)
    assert.match(moved.stdout, /--reviewer/, `${mode}: dice cómo la cierra quien revisa`)
    const shown = git(at.remote, 'show', 'tasks:people/ana/claims/dividir.md').stdout
    for (const one of ['phase: review', 'branch: task/dividir', `pr: ${PR}`, 'owner: ana']) {
      assert.match(shown, new RegExp(`^${one.replace(/[.?/]/g, '\\$&')}$`, 'm'), `${mode}: ${one}`)
    }
    assert.equal(subject(at), 'publish ana: 1 reservation (someone waits)', mode)
    const again = as(ANA, at.one, ['review', at.p1, 'dividir', '--pr', PR])
    assert.match(again.stdout, /^= dividir ya estaba publicada en Review/m, `${mode}: repetirlo no publica`)
    assert.equal(sync(at.two, REVIEWER).status, 0)
    assert.match(fs.readFileSync(path.join(at.b, 'people/ana/claims/dividir.md'), 'utf8'), /^phase: review$/m, mode)
  }
})

test('ops review comprueba --pr sin red y sólo pasa a Review lo que reservé yo', () => {
  const at = bench('601-review-checks', { review: [] })
  const asked = (who, slug, ...extra) => as(who, who === REVIEWER ? at.two : at.one,
    ['review', who === REVIEWER ? at.p2 : at.p1, slug, ...extra])
  for (const [pr, why] of [[null, /Falta --pr/], ['no-es-url', /no es una URL/], ['ftp://x/y', /enlace web/],
    ['https://ana:clave@forge.example.com/pull/7', /usuario, clave/], ['https://forge.example.com/', /la ruta/],
    [`${PR}?token=s3cr3tvalue123`, /query/], [`${PR}#discusion`, /fragmento/], [`${PR}?`, /query/],
    [`${PR}\n---\nowner: beto`, /saltos de línea/],
    ['https://forge.example.com/pull/7 x', /espacios/]]) {
    const result = asked(ANA, 'dividir', ...(pr === null ? [] : ['--pr', pr]))
    assert.equal(result.status, 2, `${pr}: ${said(result)}`)
    assert.match(said(result), why, String(pr))
  }
  const other = asked(REVIEWER, 'dividir', '--pr', PR)
  assert.equal(other.status, 1, said(other))
  assert.match(said(other), /no tiene una reserva tuya en el árbol de tareas/)
  // Ningún rechazo de --pr escribe nada, ni repite el valor, que puede traer justo lo que no tiene que salir.
  assert.doesNotMatch(said(asked(ANA, 'dividir', '--pr', `${PR}?token=s3cr3tvalue123`)), /s3cr3tvalue123/)
  const badBranch = asked(ANA, 'dividir', '--pr', PR, '--branch', 'no..vale')
  assert.equal(badBranch.status, 2, said(badBranch))
  assert.match(said(badBranch), /no es un nombre de rama/)
  // Una tarea de ops no se revisa entre personas: el mensaje lo dice, en vez de «no está reservada».
  write(at.one, 'planning/claims/local.md', '---\ntask: local\nowner: ana@example.com\nrunner: r1\nstarted: '
    + '2026-11-28\n---\n')
  const opsTask = asked(ANA, 'local', '--pr', PR)
  assert.equal(opsTask.status, 1, said(opsTask))
  assert.match(said(opsTask), /es una tarea de ops .*la revisión entre personas es del árbol de tareas/s)
  const unclaimed = asked(ANA, 'restar', '--pr', PR)
  assert.equal(unclaimed.status, 1, said(unclaimed))
  assert.doesNotMatch(fs.readFileSync(path.join(at.a, 'people/ana/claims/dividir.md'), 'utf8'), /phase:/)
  // Sin poder empujar no sale, y lo dice: quien revisa no la ve. Queda en Review en esta máquina.
  fs.chmodSync(path.join(at.remote, 'refs', 'heads'), 0o555)
  try {
    const stuck = asked(ANA, 'dividir', '--pr', PR)
    assert.equal(stuck.status, 1, said(stuck))
    assert.match(said(stuck), /quedó en Review en esta máquina y no se publicó/)
  } finally { fs.chmodSync(path.join(at.remote, 'refs', 'heads'), 0o755) }
})

test('beto ve la tarea del hito personal de ana para cerrarla, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`601-sees-${mode}`, { mode })
    const closed = close(at, 'dividir')
    assert.equal(closed.status, 0, `${mode}: ${said(closed)}`)
    assert.doesNotMatch(said(closed), /no está en la cola ni en done/, mode)
  }
})

test('beto cierra la tarea de ana: la entrada dice owner: ana y reviewer: beto', () => {
  const at = bench('601-entry')
  // El WIP de beto con el que revisó queda en IDLE, como en cualquier cierre.
  const wip = path.join(at.p2, 'wip', 'b1.md')
  fs.writeFileSync(wip, '---\ntask: dividir\nphase: Review\nstatus: ACTIVE\nstarted: 2026-11-28\n---\n')
  assert.equal(close(at, 'dividir').status, 0)
  assert.match(fs.readFileSync(wip, 'utf8'), /^status: IDLE$/m)
  assert.match(entry(at, 'dividir'), /^ {2}owner: ana$/m)
  assert.match(entry(at, 'dividir'), /^ {2}reviewer: beto$/m)
})

// Caso 755: el hito de la entrada es el del encabezado, el que `context` da y la revisión del hito busca, aunque el
// archivo se llame distinto.
test('la entrada que escribe quien revisa lleva el hito de su encabezado, no el nombre del archivo', () => {
  const at = bench('755-hito', { heading: 'encabezado' })
  assert.equal(close(at, 'dividir').status, 0)
  assert.match(entry(at, 'dividir'), /^ {2}hito: encabezado$/m)
})

test('en un hito compartido, owner es quien lo reclamó', () => {
  const at = bench('601-shared')
  const closed = close(at, 'cobrar')
  assert.equal(closed.status, 0, said(closed))
  assert.match(entry(at, 'cobrar'), /^ {2}owner: ana$/m)
  assert.match(entry(at, 'cobrar'), /^ {2}reviewer: beto$/m)
})

test('la reserva de ana sigue después del cierre de beto (aserción de presencia)', () => {
  const at = bench('601-keeps')
  assert.equal(close(at, 'dividir').status, 0)
  assert.ok(fs.existsSync(path.join(at.b, 'people/ana/claims/dividir.md')))
  assert.equal(git(at.remote, 'show', 'tasks:people/ana/claims/dividir.md').status, 0)
})

test('el cierre de quien revisa sale en el momento y lleva sólo la entrada', () => {
  const at = bench('601-publishes')
  const closed = close(at, 'dividir')
  assert.equal(closed.status, 0, said(closed))
  assert.match(closed.stdout, /^✓ dividir cerrada como revisión de la tarea de ana: se publicó en el momento$/m)
  assert.equal(git(at.remote, 'show', 'tasks:done/dividir.md').status, 0, 'la entrada llegó al bare')
  assert.match(subject(at), /^publish beto: 1 done/)
  const files = git(at.remote, 'show', '--name-only', '--format=', 'tasks').stdout.trim().split('\n')
  assert.deepEqual(files, ['done/dividir.md'])
})

test('sin --reviewer, una tarea ajena se niega diciendo de quién es, y no escribe nada', () => {
  const at = bench('601-refuses')
  const refused = close(at, 'dividir', [])
  assert.equal(refused.status, 1, said(refused))
  assert.match(said(refused), /dividir es de ana/)
  assert.match(said(refused), /--reviewer/)
  const shared = close(at, 'cobrar', [])
  assert.equal(shared.status, 1, said(shared))
  assert.match(said(shared), /que tiene ana .*--reviewer/s)
  assert.equal(fs.existsSync(path.join(at.b, 'done', 'dividir.md')), false)
})

test('--reviewer exige la reserva publicada en Review, y no cierra lo propio', () => {
  const at = bench('601-not-in-review', { review: ['cobrar'] })
  const refused = close(at, 'dividir')
  assert.equal(refused.status, 1, said(refused))
  assert.match(said(refused), /dividir no está en Review: .*no dice phase: review/s)
  // Una entrada escrita a mano tampoco sale: publish exige la reserva en Review de su dueño, no sólo el CLI.
  const manual = path.join(at.b, 'done', 'dividir.md')
  fs.mkdirSync(path.dirname(manual), { recursive: true })
  fs.writeFileSync(manual, '- [x] **dividir** — x\n  acept: anda.\n  owner: ana\n  reviewer: beto\n')
  const attempt = run(['tasks', 'sync', at.two, '--now'], at.two, { ...WHO, ...REVIEWER })
  assert.match(said(attempt), /done\/dividir\.md \(la reserva de ana .* no está en Review/)
  assert.notEqual(git(at.remote, 'show', 'tasks:done/dividir.md').status, 0)
  fs.rmSync(manual)
  // Escribirla en la copia de beto no la publica, ni en disco ni con un commit local: lo que vale es lo publicado.
  const local = path.join(at.b, 'people/ana/claims/dividir.md')
  fs.writeFileSync(local, fs.readFileSync(local, 'utf8').replace(/^---\n/, '---\nphase: review\n'))
  assert.equal(close(at, 'dividir').status, 1)
  ok(at.b, '-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '-m', 'forjado', '--', local)
  const forged = close(at, 'dividir')
  assert.equal(forged.status, 1, said(forged))
  assert.match(said(forged), /no está en Review/)
  assert.equal(fs.existsSync(path.join(at.b, 'done', 'dividir.md')), false)
  const own = close(at, 'facturar')
  assert.equal(own.status, 2, said(own))
  assert.match(said(own), /es tuya/)
  const unclaimed = close(at, 'suelta')
  assert.equal(unclaimed.status, 1, said(unclaimed))
  assert.match(said(unclaimed), /no reclamó nadie/)
})

test('si otra persona la cerró antes, la entrada de quien llega segunda no sale y el archivo queda publicado', () => {
  const at = bench('601-two')
  const fields = path.join(at.root, 'campos.txt')
  // Carla publica su cierre justo después de que el de beto integró (caso 641): beto lo pierde al publicar.
  publishedAfterFirstFetch(at, [at.b, at.two], () => {
    const first = as({ CAUCE_OWNER: 'carla@example.com', CAUCE_RUNNER: 'c1' }, at.one, ['done', at.p1, 'dividir',
      '--fields', fields, '--reviewer'])
    assert.equal(first.status, 0, said(first))
  })
  const second = close(at, 'dividir')
  assert.equal(second.status, 1, said(second))
  assert.match(said(second), /ya la cerró carla, y su entrada se publicó antes que la tuya: la tuya no sale/)
  assert.doesNotMatch(said(second), /lo reintenta/)
  assert.match(entry(at, 'dividir'), /^ {2}reviewer: carla$/m)
  assert.deepEqual(git(at.b, 'status', '--porcelain', '--', 'done').stdout.trim(), '')
})

test('sin red, el cierre de quien revisa queda en la máquina, lo dice, y sale con la publicación siguiente', () => {
  const at = bench('601-offline')
  const away = `${at.remote}.lejos`
  fs.renameSync(at.remote, away)
  let closed
  try { closed = close(at, 'dividir') } finally { fs.renameSync(away, at.remote) }
  assert.equal(closed.status, 0, said(closed))
  assert.match(said(closed), /la entrada quedó en esta máquina y no se publicó: .*ops tasks sync --now lo reintenta/s)
  assert.notEqual(git(at.remote, 'show', 'tasks:done/dividir.md').status, 0)
  assert.equal(run(['tasks', 'sync', at.two, '--now'], at.two, { ...WHO, ...REVIEWER }).status, 0)
  assert.equal(git(at.remote, 'show', 'tasks:done/dividir.md').status, 0, 'salió con la publicación siguiente')
})

test('si ana suelta la reserva antes de que salga el cierre de beto, el motivo dice que ya no está en Review', () => {
  const at = bench('601-withdrawn')
  const away = `${at.remote}.lejos`
  fs.renameSync(at.remote, away)
  try { assert.equal(close(at, 'dividir').status, 0) } finally { fs.renameSync(away, at.remote) }
  assert.equal(as(ANA, at.one, ['release', at.p1, 'dividir']).status, 0)
  assert.equal(run(['tasks', 'sync', at.one, '--now'], at.one, { ...WHO, ...ANA }).status, 0)
  const retry = run(['tasks', 'sync', at.two, '--now'], at.two, { ...WHO, ...REVIEWER })
  assert.match(said(retry),
    /done\/dividir\.md \(la reserva de ana \(people\/ana\/claims\/dividir\.md\) no está en Review/)
  assert.doesNotMatch(said(retry), /done\/dividir\.md \(es de ana/)
})

test('un cierre que no salió promete reintentar sólo si eso lo arregla, mirando la ruta que quedó afuera', () => {
  assert.equal(TRANSIENT({ outcome: 'refused' }, { code: 'raced' }), true, 'cambió mientras se publicaba')
  assert.equal(TRANSIENT({ outcome: 'offline' }, { code: 'foreign' }), false, 'sin red, pero la entrada no sale igual')
  assert.equal(TRANSIENT({ outcome: 'offline' }), true)
  assert.equal(TRANSIENT({ outcome: 'busy' }), true)
  assert.equal(TRANSIENT({ outcome: 'refused', race: true }), true)
  assert.equal(TRANSIENT({ outcome: 'refused' }), false)
})

test('si lo que frena la publicación no se arregla reintentando, no se promete el reintento', () => {
  const at = bench('601-blocked')
  // Un commit local que toca lo ajeno frena todo push de esta máquina hasta que se deshaga.
  write(at.b, 'people/ana/notes/m2.md', 'ajeno\n')
  ok(at.b, '-c', 'user.email=t@e', '-c', 'user.name=t', 'add', 'people/ana/notes/m2.md')
  ok(at.b, '-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '-m', 'ajeno')
  const closed = close(at, 'dividir')
  assert.equal(closed.status, 1, said(closed))
  assert.match(said(closed), /no se publicó: no se empuja: .*Reintentar no lo cambia/s)
  assert.doesNotMatch(said(closed), /lo reintenta/)
})

test('ops review con --branch publica la rama que se empujó', () => {
  const at = bench('601-branch', { review: [] })
  const moved = as(ANA, at.one, ['review', at.p1, 'dividir', '--pr', PR, '--branch', 'line/pagos/dividir'])
  assert.equal(moved.status, 0, said(moved))
  assert.match(moved.stdout, /tu reserva dice rama line\/pagos\/dividir y PR/)
  assert.match(git(at.remote, 'show', 'tasks:people/ana/claims/dividir.md').stdout, /^branch: line\/pagos\/dividir$/m)
})

test('reviewer lo escribe sólo el motor: en --fields se rechaza', () => {
  const at = bench('601-fields')
  const forged = path.join(at.root, 'forjado.txt')
  fs.writeFileSync(forged, `${FIELDS}reviewer: carla\n`)
  const refused = close(at, 'dividir', ['--reviewer'], forged)
  assert.equal(refused.status, 1, said(refused))
  assert.match(said(refused), /campos que no se pasan: reviewer/)
})

test('ana ve que beto la cerró: context lo dice, check avisa la reserva, y la suelta con ops release', () => {
  const at = bench('601-builder')
  const wip = path.join(at.p1, 'wip', 'r1.md')
  fs.writeFileSync(wip, '---\ntask: dividir\nphase: Review\nstatus: ACTIVE\nstarted: 2026-11-28\n---\n\n## Plan\n'
    + '1. [x] Hecho\n')
  // Un WIP sobre una tarea del árbol no es «una tarea que no existe», ni antes ni después del cierre.
  assert.doesNotMatch(said(as(ANA, at.one, ['check', at.p1])), /no existe en BACKLOG ni DONE/)
  assert.equal(close(at, 'dividir').status, 0)
  assert.equal(sync(at.one, ANA).status, 0)
  const context = as(ANA, at.one, ['context', at.p1])
  assert.match(context.stdout,
    /^STALE .*dividir.* La cerró beto, que la revisó: no quedó nada a medias\. .* Tu reserva people\/ana\/claims\//m)
  assert.doesNotMatch(context.stdout, /quedó a medias: dejá/)
  assert.equal(JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout).wip, null)
  const checked = as(ANA, at.one, ['check', at.p1])
  assert.match(said(checked), /people\/ana\/claims\/dividir\.md: dividir ya está en done\/; soltala con `ops release`/)
  assert.match(said(checked), /wip\/r1\.md: dividir ya está en done\/\. La cerró beto, que la revisó: no quedó nada/)
  assert.doesNotMatch(said(checked), /quedó a medias: dejá/)
  assert.doesNotMatch(said(checked), /no existe en BACKLOG ni DONE/)
  const released = as(ANA, at.one, ['release', at.p1, 'dividir'])
  assert.equal(released.status, 0, said(released))
  assert.doesNotMatch(said(as(ANA, at.one, ['check', at.p1])), /claims\/dividir\.md: dividir ya está/)
})

test('publishable: el cierre de quien revisa es una excepción estrecha, y ser owner no vuelve propia una tarea', () => {
  const me = { key: 'beto', teams: ['pagos'], leads: [], roles: [] }
  const tree = { claims: new Map(), holders: new Map([['dividir', ['ana']], ['suya', ['beto']]]),
    reviews: new Set(['ana/dividir']) }
  const text = (slug, fields) => `- [x] **${slug}** — x\n  acept: a\n${fields}`
  const judge = (after, before = null, slug = 'dividir') => publishable(`done/${slug}.md`, { me, before, after, tree })
  assert.equal(judge(text('dividir', '  owner: ana\n  reviewer: beto\n')), 'exception:done-reviewer')
  assert.equal(judge(text('dividir', '  owner: ana\n  reviewer: carla\n')), 'foreign')
  assert.equal(judge(text('dividir', '  owner: ana\n')), 'foreign')
  assert.equal(judge(text('dividir', '  owner: beto\n')), 'foreign')
  assert.equal(judge(text('suya', '  owner: beto\n'), null, 'suya'), 'own')
  assert.equal(judge(text('vieja', '  owner: beto\n'), null, 'vieja'), 'own', 'una tarea que ya no está en un hito')
  // Lo publicado lo sigue editando su owner aunque el hito haya cambiado de manos (status: consolidated).
  const was = text('dividir', '  owner: beto\n')
  assert.equal(judge(`${was}  status: consolidated\n`, was), 'own')
})

test('sin la clave tasks, --reviewer y ops review se niegan con exit 2, y ops done sigue igual', () => {
  const at = machines('601-nokey', 'sidecar', { people: TEAM })
  const config = path.join(at.one, 'ops.config.json')
  const parsed = JSON.parse(fs.readFileSync(config, 'utf8'))
  delete parsed.tasks
  fs.writeFileSync(config, JSON.stringify(parsed, null, 2))
  fs.appendFileSync(path.join(at.one, 'planning', 'BACKLOG.md'), `\n## Hito 1 — Uno\n\n${line('dividir')}`)
  const p1 = path.join(at.one, 'planning')
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  assert.equal(as(ANA, at.one, ['claim', p1, 'dividir']).status, 0)
  const moved = as(ANA, at.one, ['review', p1, 'dividir', '--pr', PR])
  assert.equal(moved.status, 2, said(moved))
  assert.match(said(moved), /ops review es del modo de tareas/)
  const asked = as(REVIEWER, at.one, ['done', p1, 'dividir', '--fields', fields, '--reviewer'])
  assert.equal(asked.status, 2, said(asked))
  assert.match(said(asked), /--reviewer es del modo de tareas/)
  assert.doesNotMatch(said(asked), /bandera desconocida/)
  const closed = as(REVIEWER, at.one, ['done', p1, 'dividir', '--fields', fields])
  assert.equal(closed.status, 0, said(closed))
  assert.doesNotMatch(fs.readFileSync(path.join(p1, 'done', 'dividir.md'), 'utf8'), /owner:|reviewer:/)
})

// Caso 758: quien revisa y pierde la carrera recibe `null` de `writeEntry` —la escritura la prueba
// `done-command.test.js`, con dos cierres a la vez—, y sale sin publicar. En otro proceso, como la de «escrita en el
// medio» de ese archivo.
test('el cierre de quien revisa que pierde la carrera sale sin tocar nada', () => {
  const at = bench('758-revisor-pierde')
  const engine = path.resolve(__dirname, '..', '..', 'engine', 'cli')
  const script = `const { closeReviewed } = require(${JSON.stringify(path.join(engine, 'done-review'))})
const cli = { value: (flag) => (flag === '--fields' ? ${JSON.stringify(at.fields)} : undefined),
  has: (flag) => flag === '--reviewer' }
closeReviewed(${JSON.stringify(at.p2)}, 'dividir', cli, { writeEntry: () => null, laneOf: () => 'lite' })`
  const before = git(at.remote, 'rev-parse', 'tasks').stdout
  const lost = spawnSync(process.execPath, ['-e', script], { cwd: at.two, encoding: 'utf8',
    env: { ...process.env, ...WHO, ...REVIEWER } })
  assert.equal(lost.status, 0, said(lost))
  assert.doesNotMatch(lost.stdout, /✓/, 'no anunció nada como hecho')
  assert.match(lost.stdout, /dividir ya tiene su entrada .* pasalo a status: IDLE a mano/, 'dice qué hacer con su WIP')
  assert.doesNotMatch(lost.stdout, /volvé a correr ops done/, 'no manda a un comando que se niega')
  assert.equal(git(at.remote, 'rev-parse', 'tasks').stdout, before, 'no publicó')
})
