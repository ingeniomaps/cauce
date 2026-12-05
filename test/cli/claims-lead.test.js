'use strict'

// Caso 618: un reclamo de hito envejece, quien lidera lo ve en `ops context` y lo suelta con `ops release`, y el cierre
// del día renueva `seen:` en las reservas que una sesión trabajó. Banco de dos máquinas fuera del temporal
// (`tasks-bench.js`), con el CLI real: ana en la primera; carla, que lidera pagos, beto, dani (lidera envíos) y eva
// (lidera lo global) en la segunda. Un reclamo viejo se arma reescribiendo su `started` en lo publicado: es lo que deja
// el paso del tiempo, y la edad sale del contenido. Lo que depende del día de la semana está en `claim-age.test.js`.

const { run } = require('../support/environment')
const { WHO, git, ok, write, commitAll, machines, publishedAfterFirstFetch } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const PEOPLE = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] }, carla: { ids: ['carla@example.com'], teams: ['pagos'] },
  dani: { ids: ['dani@example.com'], teams: ['envios'] }, eva: { ids: ['eva@example.com'] } },
leads: { pagos: ['carla'], envios: ['dani'], global: ['eva'] } }
const who = (key, runner) => ({ CAUCE_OWNER: `${key}@example.com`, CAUCE_RUNNER: runner })
const ANA = who('ana', 'r1')
const PLAIN = who('beto', 'b1')
const LEAD = who('carla', 'c1')
const as = (person, ops, args) => run(args, ops, { ...WHO, ...person })
const said = (result) => `${result.stdout}\n${result.stderr}`
const milestone = (id, tasks) => `---\norder: 1\nowner: ana\n---\n\n## Hito ${id} — ${id}\n\n${tasks
  .map((one) => `- [ ] **${one}** [lite] — Hace ${one}. _Aceptación: anda._ (service: api)\n`).join('')}`
const subject = (at) => git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim()
const shown = (at, rel) => git(at.remote, 'show', `tasks:${rel}`)
const midnight = () => { const now = new Date(); return now.getHours() * 60 + now.getMinutes() === 0 }

// El banco del caso: ana reclama ana.cobros tomando cobrar; con `old`, el reclamo y la reserva publicados dicen que
// son de enero.
function bench(label, { old = true, mode = 'sidecar' } = {}) {
  const at = machines(label, mode, { people: PEOPLE })
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', milestone('ana.cobros', ['cobrar', 'reembolsar']))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const p1 = path.join(at.one, 'planning')
  const p2 = path.join(at.two, 'planning')
  assert.equal(as(ANA, at.one, ['claim', p1, 'cobrar']).status, 0)
  if (old) {
    for (const rel of ['claims/ana.cobros.md', 'people/ana/claims/cobrar.md']) {
      const file = path.join(at.a, rel)
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^started: .*$/m, 'started: 2026-01-05'))
    }
    commitAll(at.a, 'pasaron semanas')
    ok(at.a, 'push', '-q', 'origin', 'tasks')
  }
  assert.equal(as(LEAD, at.two, ['tasks', 'sync', at.two]).status, 0)
  return { ...at, p1, p2 }
}

test('carla ve STALE ana.cobros; beto no; ana ve cuándo envejeció', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`lead-context-${mode}`, { mode })
    const led = as(LEAD, at.two, ['context', at.p2])
    assert.match(led.stdout, new RegExp('^STALE {2}ana\\.cobros de ana: sin publicar nada de sus tareas desde '
      + '2026-01-05 \\(\\d+ días laborales\\); lo podés soltar con ops release <planning> ana\\.cobros$', 'm'), mode)
    const json = JSON.parse(as(LEAD, at.two, ['context', at.p2, '--json']).stdout)
    assert.deepEqual(json.staleClaims.map((one) => `${one.milestone} ${one.owner} ${one.since}`),
      ['ana.cobros ana 2026-01-05'], mode)
    assert.doesNotMatch(as(PLAIN, at.two, ['context', at.p2]).stdout, /^STALE/m, `${mode}: beto no lidera`)
    assert.match(as(ANA, at.one, ['context', at.p1]).stdout,
      /^AGE {4}tu reclamo de ana\.cobros envejeció el 2026-01-13: quien lidera lo puede soltar$/m, mode)
  }
})

test('quien lidera no suelta un reclamo de 2 días: la negativa de siempre, y el árbol no se mueve', () => {
  const at = bench('lead-fresh', { old: false })
  const before = git(at.remote, 'rev-parse', 'tasks').stdout
  const refused = as(LEAD, at.two, ['release', at.p2, 'ana.cobros'])
  assert.equal(refused.status, 1)
  const day = '\\d{4}-\\d{2}-\\d{2}'
  assert.match(refused.stderr, new RegExp(`^ana\\.cobros lo tiene ana desde ${day}: lo suelta quien lo reclamó; vos, `
    + `que liderás su alcance, lo podés soltar desde el ${day} si sigue sin publicar nada\\.$`, 'm'))
  assert.equal(git(at.remote, 'rev-parse', 'tasks').stdout, before)
  assert.ok(fs.existsSync(path.join(at.b, 'claims/ana.cobros.md')))
  assert.doesNotMatch(as(LEAD, at.two, ['context', at.p2]).stdout, /^STALE/m)
  assert.match(as(ANA, at.one, ['context', at.p1]).stdout, /^AGE {4}tu reclamo de ana\.cobros envejece el \d{4}-/m)
})

// Ana dejó el equipo pagos en el registro de su máquina: la vista ya no lee el hito, y el reclamo sigue a su nombre.
function leaveTeam(at) {
  const file = path.join(at.one, 'organization', 'people.json')
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'))
  registry.people.ana.teams = []
  fs.writeFileSync(file, JSON.stringify(registry, null, 2))
}

test('ana suelta su propio reclamo sin machine, de antes del 602, aunque su vista ya no lea el hito', () => {
  const at = bench('lead-own-unseen-legacy', { old: false })
  const file = path.join(at.a, 'claims/ana.cobros.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^machine: .*\n/m, ''))
  commitAll(at.a, 'un reclamo de antes del 602')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  leaveTeam(at)
  const released = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 0, said(released))
  assert.notEqual(shown(at, 'claims/ana.cobros.md').status, 0)
})

test('un reclamo propio que la vista ya no lee, hecho desde otra máquina, se suelta desde allá', () => {
  const at = bench('lead-own-unseen-elsewhere', { old: false })
  const file = path.join(at.a, 'claims/ana.cobros.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^machine: .*$/m, 'machine: otra'))
  commitAll(at.a, 'reclamado desde otra máquina')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  leaveTeam(at)
  const refused = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /^ana\.cobros lo reclamaste desde la máquina otra: soltalo desde allá\.$/m)
  assert.equal(shown(at, 'claims/ana.cobros.md').status, 0)
})

test('si otra máquina de ana ya lo soltó, release no dice que sigue reclamado', () => {
  const at = bench('lead-own-unseen-gone', { old: false })
  // La otra máquina lo suelta y lo publica; ésta todavía no integró.
  ok(at.b, 'pull', '-q', 'origin', 'tasks')
  ok(at.b, 'rm', '-q', 'claims/ana.cobros.md')
  ok(at.b, 'commit', '-q', '-m', 'soltado desde la otra máquina')
  ok(at.b, 'push', '-q', 'origin', 'tasks')
  leaveTeam(at)
  // `release` integra antes de decidir (caso 641): ve que ya no está reclamado.
  const released = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 2, said(released))
  assert.match(released.stderr, /^ana\.cobros no está tomada por nadie\.$/m)
  assert.doesNotMatch(said(released), /sigue reclamado/)
})

test('si la otra máquina de ana lo suelta después de que release integró, dice que ya estaba soltado', () => {
  const at = bench('lead-own-unseen-late', { old: false })
  publishedAfterFirstFetch(at, [at.a, at.one], () => {
    ok(at.b, 'pull', '-q', 'origin', 'tasks')
    ok(at.b, 'rm', '-q', 'claims/ana.cobros.md')
    ok(at.b, 'commit', '-q', '-m', 'soltado desde la otra máquina')
    ok(at.b, 'push', '-q', 'origin', 'tasks')
  })
  leaveTeam(at)
  const released = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 0, said(released))
  assert.match(released.stdout, /^= ana\.cobros ya estaba soltado en el árbol integrado/m)
  assert.doesNotMatch(said(released), /sigue reclamado/)
})

test('ana suelta su propio reclamo aunque su vista ya no lea el hito', () => {
  const at = bench('lead-own-unseen', { old: false })
  leaveTeam(at)
  const released = as(ANA, at.one, ['release', at.p1, 'ana.cobros'])
  assert.equal(released.status, 0, said(released))
  assert.match(released.stdout, /^✓ ana\.cobros soltado y publicado en el árbol de tareas/m)
  assert.notEqual(shown(at, 'claims/ana.cobros.md').status, 0)
})

test('quien lidera otro equipo no suelta el reclamo viejo de pagos, ni lo ve', () => {
  const at = bench('lead-other')
  const refused = as(who('dani', 'd1'), at.two, ['release', at.p2, 'ana.cobros'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /lo suelta quien lo reclamó/)
  assert.equal(shown(at, 'claims/ana.cobros.md').status, 0)
})

test('quien lidera lo global suelta el reclamo viejo de pagos, y el mensaje dice de quién y quién', () => {
  const at = bench('lead-global')
  const globalLead = who('eva', 'e1')
  assert.match(as(globalLead, at.two, ['context', at.p2]).stdout, /^STALE {2}ana\.cobros de ana/m)
  const released = as(globalLead, at.two, ['release', at.p2, 'ana.cobros'])
  assert.equal(released.status, 0, said(released))
  assert.match(released.stdout, /^✓ ana\.cobros de ana, viejo, soltado y publicado en el árbol de tareas/m)
  assert.equal(subject(at), 'release ana.cobros of ana (eva)')
  assert.notEqual(shown(at, 'claims/ana.cobros.md').status, 0)
  assert.equal(shown(at, 'people/ana/claims/cobrar.md').status, 0, 'la reserva de ana queda en su carpeta')
})

test('si ana lo suelta después de que quien lidera integró, release dice que ya estaba soltado', () => {
  const at = bench('lead-released-late')
  publishedAfterFirstFetch(at, [at.b, at.two], () => {
    ok(at.a, 'rm', '-q', 'claims/ana.cobros.md')
    ok(at.a, 'commit', '-q', '-m', 'soltado por ana')
    ok(at.a, 'push', '-q', 'origin', 'tasks')
  })
  const released = as(LEAD, at.two, ['release', at.p2, 'ana.cobros'])
  assert.equal(released.status, 0, said(released))
  assert.match(released.stdout, /^= ana\.cobros ya estaba soltado en el árbol integrado/m)
  assert.equal(subject(at), 'soltado por ana', 'quien lidera no publicó nada')
})

test('sin red, soltar no sale y el reclamo sigue: el viejo de otra persona y el propio que la vista ya no lee', () => {
  const offline = (at, who, ops, planning) => {
    const away = `${at.remote}-fuera`
    fs.renameSync(at.remote, away)
    try { return as(who, ops, ['release', planning, 'ana.cobros']) } finally { fs.renameSync(away, at.remote) }
  }
  const led = bench('lead-offline')
  const refused = offline(led, LEAD, led.two, led.p2)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /^sin red, soltar ana\.cobros de ana no salió \(.+\): sigue reclamado a su nombre\.$/m)
  assert.equal(fs.existsSync(path.join(led.b, 'claims/ana.cobros.md')), true)
  const own = bench('lead-own-unseen-offline', { old: false })
  leaveTeam(own)
  const kept = offline(own, ANA, own.one, own.p1)
  assert.equal(kept.status, 1, said(kept))
  assert.match(kept.stderr, /^sin red, soltar ana\.cobros no salió \(.+\): sigue reclamado a tu nombre\. Volvé a /m)
  assert.equal(fs.existsSync(path.join(own.a, 'claims/ana.cobros.md')), true)
})

test('después de soltar, beto reclama el hito y toma cobrar, y la reserva de ana deja de ocuparla', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`lead-after-${mode}`, { mode })
    const released = as(LEAD, at.two, ['release', at.p2, 'ana.cobros'])
    assert.equal(released.status, 0, `${mode}: ${said(released)}`)
    assert.equal(subject(at), 'release ana.cobros of ana (carla)', mode)
    assert.equal(as(PLAIN, at.two, ['claim', at.p2, 'ana.cobros']).status, 0, mode)
    const took = as(PLAIN, at.two, ['claim', at.p2, 'cobrar'])
    assert.equal(took.status, 0, `${mode}: ${said(took)}`)
    assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0, mode)
    const ana = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
    assert.equal(ana.task, null, `${mode}: a ana no se le ofrece cobrar como suya`)
    assert.deepEqual(ana.taken.map((one) => `${one.slug} ${one.owner}`), ['cobrar beto', 'reembolsar beto'], mode)
    const check = as(ANA, at.one, ['check', at.p1])
    assert.match(said(check), /people\/ana\/claims\/cobrar\.md: tu reserva de cobrar es de ana\.cobros, un hito /,
      mode)
    assert.match(said(check), /un hito que ya no tenés: soltala con `ops release`/, mode)
    const dropped = as(ANA, at.one, ['release', at.p1, 'cobrar'])
    assert.equal(dropped.status, 0, `${mode}: ${said(dropped)}`)
    assert.ok(!fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')), mode)
  }
})

test('si nadie lo reclamó, ana vuelve a tomar cobrar y su reserva vieja sirve otra vez', () => {
  const at = bench('lead-retake')
  assert.equal(as(LEAD, at.two, ['release', at.p2, 'ana.cobros']).status, 0)
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0)
  const ana = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
  assert.equal(ana.task.slug, 'cobrar')
  assert.equal(ana.claimed, false, 'libre: el hito ya no es suyo')
  const again = as(ANA, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(again.status, 0, said(again))
  assert.equal(subject(at), 'claim ana.cobros (ana)')
  assert.ok(fs.existsSync(path.join(at.a, 'people/ana/claims/cobrar.md')))
})

// La hora de cierre `00:00` en la máquina de ana: el cierre del día corre en cada sync.
function closingNow(at) {
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: '00:00' } }, null, 2))
  ok(at.one, 'commit', '-q', '-am', 'hora de cierre')
}
const plan = (at) => {
  const file = path.join(at.p1, 'wip', 'r1.md')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '---\ntask: cobrar\nphase: Build\n---\n\nEn curso.\n')
  return fs.statSync(file).mtime.toISOString().slice(0, 10)
}

test('una tarea trabajada hoy sale con seen: <hoy> en el cierre, aunque no haya otra cosa que publicar', (t) => {
  if (midnight()) return t.skip('dentro del minuto de medianoche')
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`lead-seen-${mode}`, { mode })
    closingNow(at)
    assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0, mode)
    assert.doesNotMatch(shown(at, 'people/ana/claims/cobrar.md').stdout, /^seen:/m, `${mode}: sin plan, nada`)
    const day = plan(at)
    const synced = as(ANA, at.one, ['tasks', 'sync', at.one])
    assert.equal(synced.status, 0, `${mode}: ${said(synced)}`)
    assert.match(synced.stdout, /1 reserva\(s\) con seen: renovado/, mode)
    assert.match(shown(at, 'people/ana/claims/cobrar.md').stdout, new RegExp(`^seen: ${day}$`, 'm'), mode)
    assert.equal(subject(at), 'publish ana: 1 reservation (day close)', mode)
    assert.equal(as(LEAD, at.two, ['tasks', 'sync', at.two]).status, 0, mode)
    assert.doesNotMatch(as(LEAD, at.two, ['context', at.p2]).stdout, /^STALE/m, `${mode}: ya no está viejo`)
  }
})

test('una urgent pasada la hora sale con waits y lleva igual la reserva renovada', (t) => {
  if (midnight()) return t.skip('dentro del minuto de medianoche')
  const at = bench('lead-seen-urgent')
  closingNow(at)
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0)
  const day = plan(at)
  write(at.a, 'teams/pagos/human/ana.permiso.md', '---\ntask: cobrar\nstatus: pendiente\norigin: manual\nfor: beto\n'
    + 'urgent: true\n---\nDarle acceso.\n')
  const synced = as(ANA, at.one, ['tasks', 'sync', at.one])
  assert.equal(synced.status, 0, said(synced))
  assert.match(subject(at), /^publish ana: .*\(someone waits\)$/)
  assert.match(shown(at, 'people/ana/claims/cobrar.md').stdout, new RegExp(`^seen: ${day}$`, 'm'))
})
