'use strict'

// Caso 613: desde el cuarto commit del día en el árbol de tareas, `ops` avisa a quien publicó y no frena nada; quien
// lidera lo ve en su `context`. Se cuenta por la clave que dice el mensaje (caso 612), no por el autor de git: en este
// banco todos los commits tienen el mismo autor (`WHO`), así que contar por autor sumaría los de beto a los de ana.

const { run } = require('../support/environment')
const { WHO, git, ok, write, sync, commitAll, machines } = require('../support/tasks-bench')
const { spawnSync } = require('node:child_process')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { classify } = require('../../engine/cli/tasks-pace')

// Carla lidera pagos y eva toda la organización; dani es de otro equipo.
const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] }, carla: { ids: ['carla@example.com'], teams: ['pagos'] },
  dani: { ids: ['dani@example.com'], teams: ['ventas'] }, eva: { ids: ['eva@example.com'] } },
leads: { pagos: ['carla'], global: ['eva'] } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const LEAD = { CAUCE_OWNER: 'carla@example.com', CAUCE_RUNNER: 'c1' }
const ALL = { CAUCE_OWNER: 'eva@example.com', CAUCE_RUNNER: 'e1' }
const line = ([slug, dep]) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ `
  + `${dep ? `(depende: ${dep}) ` : ''}(service: api)\n`
const milestoneText = (id, tasks, owner = '') => `---\norder: 1\n${owner ? `owner: ${owner}\n` : ''}---\n\n`
  + `## Hito ${id} — ${id}\n\n${tasks.map(line).join('')}`
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'
const WARN = /⚠ es tu (\d+)\.º commit del día en el árbol de tareas \(([^)]*)\): no frena nada/
// El número del commit y el desglose del aviso; sin aviso, la prueba falla diciendo qué salió.
const warned = (text, label) => {
  assert.match(text, WARN, label)
  return text.match(WARN).slice(1)
}
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const said = (result) => `${result.stdout}\n${result.stderr}`
const dayOf = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part) => String(part).padStart(2, '0')).join('-')

function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'people/ana/backlog/propio.md', milestoneText('propio', [['sumar']]))
  write(at.a, 'people/beto/backlog/suyo.md', milestoneText('suyo', [['facturar', 'sumar']]))
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', milestoneText('ana.cobros', [['cobrar']], 'ana'))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, OTHER).status, 0)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, fields, p1: path.join(at.one, 'planning'), p2: path.join(at.two, 'planning') }
}
// Un `--now` con una nota cambiada: un commit más del día.
let notes = 0
function now(at, who = ANA, ops = at.one, tree = at.a) {
  notes += 1
  write(tree, `people/${who === OTHER ? 'beto' : 'ana'}/notes/n.md`, `nota ${notes}\n`)
  const done = as(who, ops, ['tasks', 'sync', '--now', ops])
  assert.equal(done.status, 0, said(done))
  return done
}

test('el cuarto commit del día avisa y el tercero no, con el desglose por clase, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`613-fourth-${mode}`, mode)
    assert.equal(as(ANA, at.one, ['claim', at.p1, 'sumar']).status, 0)
    const closed = as(ANA, at.one, ['done', at.p1, 'sumar', '--fields', at.fields])
    assert.equal(closed.status, 0, `${mode}: ${said(closed)}`)
    assert.doesNotMatch(said(closed), WARN, `${mode}: el primero no avisa`)
    now(at)
    const third = now(at)
    assert.doesNotMatch(said(third), WARN, `${mode}: el tercero no avisa`)
    const fourth = now(at)
    assert.deepEqual(warned(fourth.stdout, `${mode}: el cuarto avisa`), ['4', '1 que alguien esperaba, 3 a pedido'])
    // Un reclamo también cuenta y también avisa, por el camino de `claim`.
    const claimed = as(ANA, at.one, ['claim', at.p1, 'cobrar'])
    assert.equal(claimed.status, 0, `${mode}: ${said(claimed)}`)
    assert.deepEqual(warned(claimed.stderr, mode), ['5', '1 reclamo, 1 que alguien esperaba, 3 a pedido'])
  }
})

test('los commits de beto no cuentan para ana, y los de ana desde dos máquinas suman', () => {
  const at = bench('613-who')
  for (let i = 0; i < 3; i += 1) now(at, OTHER, at.two, at.b)
  assert.doesNotMatch(said(now(at)), WARN, 'los tres de beto no son de ana')
  now(at)
  // La segunda máquina de ana: la misma clave desde otro worktree.
  assert.equal(sync(at.two, ANA).status, 0)
  const third = now(at, ANA, at.two, at.b)
  assert.doesNotMatch(said(third), WARN)
  assert.equal(sync(at.one, ANA).status, 0)
  assert.deepEqual(warned(now(at).stdout, 'el de la otra máquina suma'), ['4', '4 a pedido'])
})

// Commits hechos a mano en la otra máquina con la fecha que se pide, con el mensaje que escribe el motor; se empujan
// salvo que se pida lo contrario.
function backdated(at, days, count, { who = 'ana', push = true } = {}) {
  const date = new Date(Date.now() - days * 86400000).toISOString()
  for (let i = 0; i < count; i += 1) {
    notes += 1
    write(at.b, `people/${who}/notes/viejo.md`, `nota ${notes}\n`)
    ok(at.b, 'add', `people/${who}/notes/viejo.md`)
    const made = spawnSync('git', ['-C', at.b, 'commit', '-q', '-m', `publish ${who}: 1 note`],
      { encoding: 'utf8', env: { ...process.env, ...WHO, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } })
    assert.equal(made.status, 0, made.stderr)
  }
  if (push) ok(at.b, 'push', '-q', 'origin', 'tasks')
  return dayOf(new Date(Date.now() - days * 86400000))
}

test('carla, que lidera pagos, ve que ana pasó de 3 en un día de la semana; beto no lo ve', () => {
  const at = bench('613-lead')
  backdated(at, 8, 4)
  const day = backdated(at, 3, 5)
  backdated(at, 2, 3)
  const other = backdated(at, 1, 4, { who: 'dani' })
  assert.equal(sync(at.two, LEAD).status, 0)
  // Lo que carla tiene en su máquina sin publicar no cuenta: se cuenta lo publicado.
  backdated(at, 0, 4, { who: 'carla', push: false })
  const seen = as(LEAD, at.two, ['context', at.p2])
  assert.equal(seen.status, 0, said(seen))
  const pace = seen.stdout.split('\n').filter((one) => one.startsWith('PACE'))
  assert.deepEqual(pace, [`PACE   ana: 5 commits en el árbol de tareas el ${day} (5 a pedido): pasó de 3`],
    'sólo el día que pasó de 3 dentro de los últimos 7, y sólo lo publicado')
  const json = JSON.parse(as(LEAD, at.two, ['context', at.p2, '--json']).stdout)
  assert.deepEqual(json.pace, [{ day, person: 'ana', count: 5, kinds: { now: 5 } }])
  // Eva lidera `global`: ve también a dani, de ventas, que carla no ve.
  const everyone = as(ALL, at.two, ['context', at.p2]).stdout.split('\n').filter((one) => one.startsWith('PACE'))
  assert.deepEqual(everyone, [`PACE   dani: 4 commits en el árbol de tareas el ${other} (4 a pedido): pasó de 3`,
    `PACE   ana: 5 commits en el árbol de tareas el ${day} (5 a pedido): pasó de 3`])
  const notLead = as(OTHER, at.two, ['context', at.p2])
  assert.doesNotMatch(notLead.stdout, /^PACE/m, 'beto no lidera')
  assert.equal('pace' in JSON.parse(as(OTHER, at.two, ['context', at.p2, '--json']).stdout), false)
})

// Un commit con la fecha de committer atrasada (una máquina con el reloj atrás, un commit hecho a mano) en el medio
// de los de hoy: los que quedan detrás también se cuentan.
test('un commit con fecha atrasada no esconde los de hoy que quedan detrás', () => {
  const at = bench('613-skew')
  backdated(at, 0, 2)
  backdated(at, 3, 1)
  assert.equal(sync(at.one, ANA).status, 0)
  assert.doesNotMatch(said(now(at)), WARN, 'el tercero de hoy no avisa')
  assert.deepEqual(warned(now(at).stdout, 'el cuarto de hoy avisa'), ['4', '4 a pedido'])
})

test('de quién es cada mensaje y de qué clase sale de su forma, no del autor', () => {
  const cases = [
    ['publish ana: 1 done (someone waits)', { person: 'ana', kind: 'waits' }],
    ['publish ana: 3 notes, 1 done (day close)', { person: 'ana', kind: 'closing' }],
    ['publish ana: 1 note', { person: 'ana', kind: 'now' }],
    ['claim ana.cobros ana.otro (ana)', { person: 'ana', kind: 'claim' }],
    // Los dos que el motor escribe hoy fuera de las formas del 612: soltar un hito y la rama de ops del 616.
    ['publish carla: 1 claim', { person: 'carla', kind: 'now' }],
    ['consolidate cobros (ana)', { person: 'ana', kind: 'other' }],
    ['seed', null], ['tasks: init', null], ['de la otra máquina', null],
  ]
  for (const [subject, expected] of cases) assert.deepEqual(classify(subject), expected, subject)
})
