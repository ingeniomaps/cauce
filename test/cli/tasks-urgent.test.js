'use strict'

// Caso 611: una acción humana para otra persona con `urgent: true` sale en el momento, sin esperar la hora de cierre
// ni la espera al azar; `check` la acepta sólo si bloquea a otra persona o rol desde un alcance compartido; quien la
// recibe la ve marcada, y `ops context` cuenta cuántas puso cada persona en la semana. El disparo del fin de turno se
// prueba en `tasks-launch.test.js`.

const { run, outsideTempRoot } = require('../support/environment')
const { WHO, git, ok, rev, write, machines } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] }, carla: { ids: ['carla@example.com'], teams: ['pagos'] } },
roles: { aprueba: ['beto'] } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'r2' }
const action = ({ task = 'cobrar', to = 'beto', urgent = true } = {}) => `---\ntask: ${task}\nstatus: pendiente\n`
  + `origin: manual\n${to ? `for: ${to}\n` : ''}${urgent ? 'urgent: true\n' : ''}---\nDarle acceso a ${task}.\n`
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const said = (result) => `${result.stdout}\n${result.stderr}`
const subjects = (at) => git(at.remote, 'log', '--format=%s', 'tasks').stdout.trim().split('\n')
const stateFile = (at) => git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.pending')
  .stdout.trim()
const bench = (label, mode = 'sidecar') => machines(label, mode, { people: TEAM })

// La identidad de `tasks-closing.test.js`, puesta en el entorno de este proceso mientras corre `fn`.
function inProcess(who, fn) {
  const names = Object.keys({ ...WHO, ...who })
  Object.assign(process.env, WHO, who)
  try { return fn() } finally { for (const name of names) delete process.env[name] }
}

test('due: una urgent pendiente publica antes de la hora de cierre, y sin nada pendiente no', () => {
  const ST = require('../../engine/cli/tasks-state')
  const base = { now: new Date(2026, 10, 30, 9, 0), closing: '17:00', closedOn: '', pendingSince: '2026-11-30' }
  assert.equal(ST.due(base), '', 'sin urgent, a las 9 no toca')
  assert.equal(ST.due({ ...base, urgent: true }), 'urgent')
  assert.equal(ST.due({ ...base, urgent: true, closedOn: '2026-11-30' }), 'urgent', 'aunque hoy ya se haya cerrado')
  assert.equal(ST.due({ ...base, urgent: true, pendingSince: '' }), '', 'sin nada pendiente, nada')
})

test('un ops tasks sync a mano antes del cierre publica la urgent pendiente', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`urgent-sync-${mode}`, mode)
    // Para otra persona y sin urgent: espera al cierre del día.
    write(at.a, 'teams/pagos/human/ana.aviso.md', action({ task: 'avisar', urgent: false }))
    const before = rev(at.remote, 'tasks')
    const calm = as(ANA, at.one, ['tasks', 'sync', at.one])
    assert.equal(calm.status, 0, `${mode}: ${said(calm)}`)
    assert.equal(rev(at.remote, 'tasks'), before, `${mode}: sin urgent no sale antes de la hora`)
    write(at.a, 'teams/pagos/human/ana.permiso.md', action())
    const synced = as(ANA, at.one, ['tasks', 'sync', at.one])
    assert.equal(synced.status, 0, `${mode}: ${said(synced)}`)
    assert.match(synced.stdout, /^· lo que otra persona espera \(una acción humana urgente para otra persona\):$/m)
    // Lleva todo lo propio pendiente, también la que no era urgente.
    assert.equal(subjects(at)[0], 'publish ana: 2 human actions (someone waits)', mode)
    assert.deepEqual(JSON.parse(fs.readFileSync(stateFile(at), 'utf8')).pending, {}, mode)
  }
  return undefined
})

test('pasada la hora de cierre, la urgent se lleva todo, cierra el día, y el sync siguiente de hoy no publica', () => {
  const C = require('../../engine/cli/tasks-closing')
  const at = bench('urgent-after-closing')
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: '17:00' } }, null, 2))
  ok(at.one, 'commit', '-q', '-am', 'hora de cierre')
  // Las 18:00 de hoy: pasada la hora, sea cual sea la hora real de la corrida.
  const now = new Date()
  now.setHours(18, 0, 0, 0)
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  write(at.a, 'teams/pagos/human/ana.permiso.md', action())
  const first = inProcess(ANA, () => C.closing(at.one, { now }))
  assert.equal(first.cause, 'urgent', JSON.stringify(first).slice(0, 300))
  assert.equal(subjects(at)[0], 'publish ana: 1 human action, 1 note (someone waits)')
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((one) => String(one).padStart(2, '0'))
    .join('-')
  assert.equal(JSON.parse(fs.readFileSync(stateFile(at), 'utf8')).closedOn, day, 'el día quedó cerrado')
  write(at.a, 'people/ana/notes/m2.md', 'después\n')
  const before = rev(at.remote, 'tasks')
  const second = inProcess(ANA, () => C.closing(at.one, { now }))
  assert.equal(second.cause, undefined, JSON.stringify(second).slice(0, 300))
  assert.equal(rev(at.remote, 'tasks'), before, 'no salió otro cierre hoy')
})

test('el sync despegado no espera al azar cuando la causa es una urgent', () => {
  const C = require('../../engine/cli/tasks-closing')
  const at = bench('urgent-background')
  write(at.a, 'teams/pagos/human/ana.permiso.md', action())
  const waits = []
  const closed = inProcess(ANA, () => C.closing(at.one, { background: true, random: () => 1,
    sleep: (ms) => waits.push(ms) }))
  assert.equal(closed.cause, 'urgent', JSON.stringify(closed).slice(0, 300))
  assert.deepEqual(waits, [], 'salió antes de la espera: con el registro de tres, hasta 15 s')
  assert.equal(closed.published.outcome, 'published')
  assert.equal(subjects(at)[0], 'publish ana: 1 human action (someone waits)')
  assert.equal(JSON.parse(fs.readFileSync(stateFile(at), 'utf8')).waiting, '', 'no anunció una espera')
  return undefined
})

test('una urgent despegada que no salió se nombra en context como lo que otra persona espera, no como el cierre',
  () => {
    const C = require('../../engine/cli/tasks-closing')
    const at = bench('urgent-refused')
    write(at.a, 'teams/pagos/human/ana.permiso.md', action())
    const hook = path.join(at.remote, 'hooks', 'pre-receive')
    fs.writeFileSync(hook, '#!/bin/sh\necho no >&2\nexit 1\n')
    fs.chmodSync(hook, 0o755)
    const closed = inProcess(ANA, () => C.closing(at.one, { background: true, sleep: () => {} }))
    assert.equal(closed.published.outcome, 'refused', JSON.stringify(closed).slice(0, 300))
    const seen = as(ANA, at.one, ['context', path.join(at.one, 'planning')]).stdout
    assert.match(seen, /^SYNC {3}lo que otra persona espera de las \d{2}:\d{2} no se publicó: origin rechazó el push/m)
    assert.doesNotMatch(seen, /SYNC {3}el cierre/)
    return undefined
  })

// Caso 712: antes de la hora de cierre, para que no sea el cierre perdido del caso 642 el que habla.
test('sin red, una urgent despegada que no salió se dice en context, y deja de decirse cuando ya no espera', () => {
  const C = require('../../engine/cli/tasks-closing')
  const at = bench('urgent-offline')
  const file = path.join(at.a, 'teams/pagos/human/ana.permiso.md')
  write(at.a, 'teams/pagos/human/ana.permiso.md', action())
  const morning = new Date()
  morning.setHours(9, 0, 0, 0)
  const settle = () => inProcess(ANA, () => C.closing(at.one, { background: true, now: morning, sleep: () => {} }))
  const lines = () => as(ANA, at.one, ['context', path.join(at.one, 'planning')]).stdout
    .split('\n').filter((one) => /^SYNC/.test(one)).join('\n')
  fs.renameSync(at.remote, `${at.remote}.off`)
  try {
    const closed = settle()
    assert.equal(closed.integrated.outcome, 'offline', JSON.stringify(closed).slice(0, 300))
    assert.equal(closed.missed, false, 'antes de la hora de cierre')
    assert.match(lines(), /^SYNC {3}lo que otra persona espera de las \d{2}:\d{2} no se publicó: sin red/)
    assert.doesNotMatch(lines(), /SYNC {3}el cierre/)
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('status: pendiente', 'status: resuelta 2026-12-11'))
    settle()
    assert.equal(lines(), '', 'ya no espera ninguna: el aviso de antes se fue')
  } finally { fs.renameSync(`${at.remote}.off`, at.remote) }
  return undefined
})

test('una urgent sin for ajeno es error y no dispara nada', () => {
  const ST = require('../../engine/cli/tasks-state')
  const at = bench('urgent-self')
  const wrong = { 'teams/pagos/human/ana.yo.md': action({ to: 'ana' }),
    'global/human/ana.nadie.md': action({ to: '' }), 'people/ana/human/propia.md': action() }
  for (const [rel, text] of Object.entries(wrong)) write(at.a, rel, text)
  write(at.a, 'teams/pagos/human/ana.raro.md', action({ to: 'nadie', urgent: false }).replace('---\nDar',
    'urgent: si\n---\nDar'))
  const checked = as(ANA, at.one, ['check', path.join(at.one, 'planning')])
  assert.equal(checked.status, 1, said(checked))
  for (const rel of ['teams/pagos/human/ana.yo.md', 'global/human/ana.nadie.md']) {
    assert.match(checked.stderr, new RegExp(`✗ ${rel}: urgent: true sin un for de otra persona, rol o equipo`), rel)
  }
  assert.match(checked.stderr, /✗ people\/ana\/human\/propia\.md: urgent: true en una carpeta personal/)
  // Caso 713: el equipo es el de quien la recibe; «de su equipo» se leía también como el de quien la escribe.
  assert.match(checked.stderr, /va en el human\/ de un equipo de quien la recibe o en global\/human\/, con for/)
  assert.match(checked.stderr, /✗ teams\/pagos\/human\/ana\.raro\.md: urgent «si» no es true ni false/)
  assert.match(said(checked), /⚠ teams\/pagos\/human\/ana\.raro\.md: for «nadie» no es una persona/)
  // El fin de turno no la ve como pendiente, y un sync antes de la hora no publica.
  assert.deepEqual(ST.urgentWaiting(fs.realpathSync(at.a), { key: 'ana', roles: [] }), [])
  const before = rev(at.remote, 'tasks')
  const synced = as(ANA, at.one, ['tasks', 'sync', at.one])
  assert.equal(synced.status, 0, said(synced))
  assert.equal(rev(at.remote, 'tasks'), before, 'no salió nada')
  return undefined
})

test('beto ve (para vos, urgente), también por su rol, y ana no la ve como suya', () => {
  const at = bench('urgent-shown')
  write(at.a, 'teams/pagos/human/ana.permiso.md', action())
  write(at.a, 'teams/pagos/human/ana.firma.md', action({ task: 'firmar', to: 'aprueba' }))
  write(at.a, 'teams/pagos/human/ana.aviso.md', action({ task: 'avisar', urgent: false }))
  const now = as(ANA, at.one, ['tasks', 'sync', at.one, '--now'])
  assert.equal(now.status, 0, said(now))
  assert.equal(as(OTHER, at.two, ['tasks', 'sync', at.two]).status, 0)
  const seen = as(OTHER, at.two, ['context', path.join(at.two, 'planning')])
  assert.equal(seen.status, 0, said(seen))
  assert.match(seen.stdout, /^HUMAN {2}cobrar: Darle acceso a cobrar\. \(para vos, urgente\)$/m)
  assert.match(seen.stdout, /^HUMAN {2}firmar: Darle acceso a firmar\. \(para vos, como aprueba, urgente\)$/m)
  assert.match(seen.stdout, /^HUMAN {2}avisar: Darle acceso a avisar\. \(para vos\)$/m)
  const json = JSON.parse(as(OTHER, at.two, ['context', path.join(at.two, 'planning'), '--json']).stdout)
  assert.deepEqual(json.humanActions.find((one) => one.task === 'cobrar'),
    { task: 'cobrar', state: 'pendiente', action: 'Darle acceso a cobrar.', for: 'beto', urgent: true })
  const own = as(ANA, at.one, ['context', path.join(at.one, 'planning')])
  assert.match(own.stdout, /^HUMAN {2}cobrar: Darle acceso a cobrar\.$/m, 'para ana no es suya')
})

test('dos urgent de ana y una de carla dan dos líneas, sin las viejas ni las que no son urgent', () => {
  const at = bench('urgent-week')
  // Publicadas con git directo: la de carla no la publicaría la máquina de ana.
  write(at.a, 'teams/pagos/human/ana.vieja.md', action({ task: 'vieja' }))
  ok(at.a, 'add', '-A')
  const old = new Date(Date.now() - 10 * 86400000).toISOString()
  assert.equal(spawnSync('git', ['-C', at.a, 'commit', '-q', '-m', 'vieja'], { env: { ...process.env, ...WHO,
    GIT_AUTHOR_DATE: old, GIT_COMMITTER_DATE: old } }).status, 0)
  write(at.a, 'teams/pagos/human/ana.uno.md', action({ task: 'uno' }))
  write(at.a, 'global/human/ana.dos.md', action({ task: 'dos' }))
  write(at.a, 'teams/pagos/human/ana.tres.md', action({ task: 'tres', urgent: false }))
  write(at.a, 'teams/pagos/human/carla.cuatro.md', action({ task: 'cuatro' }))
  write(at.a, 'people/ana/human/propia.md', action({ task: 'propia', to: '' }))
  ok(at.a, 'add', '-A')
  ok(at.a, 'commit', '-q', '-m', 'nuevas')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const seen = as(ANA, at.one, ['context', path.join(at.one, 'planning')])
  assert.equal(seen.status, 0, said(seen))
  assert.deepEqual(seen.stdout.split('\n').filter((line) => line.startsWith('URGENT')), [
    'URGENT ana: 2 acciones humanas urgentes en el árbol de tareas en los últimos 7 días',
    'URGENT carla: 1 acción humana urgente en el árbol de tareas en los últimos 7 días',
  ])
  const json = JSON.parse(as(ANA, at.one, ['context', path.join(at.one, 'planning'), '--json']).stdout)
  assert.deepEqual(json.urgent, [{ person: 'ana', count: 2 }, { person: 'carla', count: 1 }])
})

// El tope de 2000 es de commits de la rama, no de acciones humanas: una urgent de hoy detrás de 2000 no cuenta.
test('el conteo recorre sólo los últimos 2000 commits de la rama', () => {
  const PACE = require('../../engine/cli/tasks-pace')
  const dir = path.join(outsideTempRoot('urgent-range'), 'tree')
  assert.equal(spawnSync('git', ['init', '-q', '-b', 'tasks', dir]).status, 0)
  const now = Math.floor(Date.now() / 1000)
  const blob = action()
  const commit = (i, extra = '') => `commit refs/heads/tasks\ncommitter t <t@e> ${now} +0000\ndata 2\nc\n${extra}`
    + `M 100644 inline people/ana/f\ndata ${String(i).length + 1}\n${i}\n\n`
  let stream = commit(0, `M 100644 inline teams/pagos/human/ana.lejos.md\ndata ${blob.length}\n${blob}\n`)
  for (let i = 1; i <= 2000; i += 1) stream += commit(i)
  assert.equal(spawnSync('git', ['-C', dir, 'fast-import', '--quiet'], { input: stream }).status, 0)
  ok(dir, 'update-ref', 'refs/remotes/origin/tasks', 'refs/heads/tasks')
  assert.deepEqual(PACE.urgent(dir, 'tasks'), [], 'quedó detrás de los 2000')
  ok(dir, 'update-ref', 'refs/remotes/origin/tasks', 'refs/heads/tasks~1')
  assert.deepEqual(PACE.urgent(dir, 'tasks'), [{ person: 'ana', count: 1 }], 'con 1999 delante, cuenta')
})

test('sin la clave tasks, ni context ni check miran for ni urgent', () => {
  const ops = path.join(outsideTempRoot('urgent-off'), 'acme-ops')
  assert.equal(run(['init', ops, '--name', 'acme', '--mode', 'sidecar', '--no-install']).status, 0)
  write(ops, 'planning/human/pagar.md', action({ to: 'ana' }))
  const json = JSON.parse(as(ANA, ops, ['context', path.join(ops, 'planning'), '--json']).stdout)
  assert.deepEqual(json.humanActions, [{ task: 'cobrar', state: 'pendiente', action: 'Darle acceso a cobrar.' }])
  assert.equal(json.urgent, undefined)
  const checked = as(ANA, ops, ['check', path.join(ops, 'planning')])
  assert.equal(checked.status, 0, said(checked))
  assert.doesNotMatch(said(checked), /urgent|for «/)
  const text = as(ANA, ops, ['context', path.join(ops, 'planning')]).stdout
  assert.match(text, /^HUMAN {2}cobrar: Darle acceso a cobrar\.$/m)
})
