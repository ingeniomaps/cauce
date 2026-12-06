'use strict'

// Caso 622: `ops context` integra el árbol de tareas antes de listar, a lo sumo una vez por intervalo (60 s, o el de
// `--sync-every` que dicta `autobuild`), con una espera corta del candado; sin red o con el candado tomado lista lo
// local y dice desde cuándo; y nombra lo que le falta al `main` local de ops. `check` no integra.

const { run } = require('../support/environment')
const { WHO, git, ok, write, machines, hang } = require('../support/tasks-bench')
const { fakeCommand } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const line = (slug, extra = '') => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ ${extra}`
  + '(service: api)\n'
const milestone = (id, lines, owner = '') => `---\norder: 1\n${owner ? `owner: ${owner}\n` : ''}---\n\n`
  + `## Hito ${id} — ${id}\n\n${lines.join('')}`

function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'people/ana/backlog/propio.md', milestone('propio', [line('sumar')]))
  ok(at.a, 'add', '-A')
  ok(at.a, 'commit', '-q', '-m', 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(run(['tasks', 'sync', at.two], at.two, { ...WHO, ...OTHER }).status, 0)
  return { ...at, p1: path.join(at.one, 'planning') }
}
const as = (who, ops, args, extra = {}) => run(args, ops, { ...WHO, ...who, ...extra })
const said = (result) => `${result.stdout}\n${result.stderr}`
const milestones = (at) => JSON.parse(as(ANA, at.one, ['tree', at.p1, '--json']).stdout).backlog
  .map((one) => one.slug)

// Cuántas veces esta máquina le pidió algo al remoto: un upload-pack que anota cada pedido y hace el de verdad. Es la
// única forma de ver un `fetch` que no trajo nada nuevo.
function countFetches(at) {
  const log = path.join(at.root, 'fetches.log')
  const pack = fakeCommand(path.join(at.root, 'bin'), 'upload-pack', `#!/bin/sh\necho x >> ${log}\n`
    + 'exec git upload-pack "$@"\n')
  for (const dir of [at.a, at.one]) ok(dir, 'config', 'remote.origin.uploadpack', pack)
  return () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0)
}

test('context integra antes de listar: ana ve el hito que beto acaba de publicar, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`context-sync-${mode}`, mode)
    write(at.b, 'teams/pagos/backlog/beto.nuevo.md', milestone('beto.nuevo', [line('nueva')], 'beto'))
    assert.equal(as(OTHER, at.two, ['tasks', 'sync', '--now', at.two]).status, 0)
    assert.equal(milestones(at).includes('beto.nuevo'), false, `${mode}: tree no integra`)
    const seen = as(ANA, at.one, ['context', at.p1, '--json'])
    assert.equal(seen.status, 0, `${mode}: ${said(seen)}`)
    assert.equal(JSON.parse(seen.stdout).treeSync.outcome, 'integrated', mode)
    assert.equal(milestones(at).includes('beto.nuevo'), true, `${mode}: context lo trajo`)
  }
})

test('dos context seguidos hacen un solo fetch, también bajo autobuild con --sync-every 10m', () => {
  const at = bench('context-sync-once')
  const fetches = countFetches(at)
  assert.equal(as(ANA, at.one, ['context', at.p1]).status, 0)
  const first = fetches()
  assert.ok(first > 0, 'el primero integró')
  assert.equal(as(ANA, at.one, ['context', at.p1]).status, 0)
  assert.equal(fetches(), first, 'el segundo, dentro de los 60 s, no')
  const json = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json', '--sync-every', '10m']).stdout)
  assert.equal(fetches(), first, 'bajo autobuild tampoco')
  assert.equal(json.treeSync.outcome, 'recent')
  assert.equal(as(ANA, at.one, ['context', at.p1, '--sync-every', '0s']).status, 0)
  assert.ok(fetches() > first, 'con 0s integra siempre')
})

test('--sync-every acepta segundos o minutos hasta 10m, y otra cosa es un error de uso', () => {
  const F = require('../../engine/cli/tasks-fresh')
  assert.equal(F.interval(''), 60000)
  assert.equal(F.interval('10m'), 600000)
  assert.equal(F.interval('45s'), 45000)
  assert.equal(F.interval('0s'), 0)
  for (const bad of ['11m', '601s', 'diez', '10', '1h']) assert.equal(F.interval(bad), null, bad)
  const at = bench('context-sync-flag')
  const refused = as(ANA, at.one, ['context', at.p1, '--sync-every', '1h'])
  assert.equal(refused.status, 2, said(refused))
  assert.match(refused.stderr, /--sync-every/)
})

test('sin red, context lista lo local, dice desde cuándo y sale con 0', () => {
  const at = bench('context-sync-offline')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0)
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  let seen
  let again
  try {
    seen = as(ANA, at.one, ['context', at.p1, '--sync-every', '0s'])
    again = as(ANA, at.one, ['context', at.p1])
  } finally { fs.renameSync(away, at.remote) }
  assert.equal(seen.status, 0, said(seen))
  const local = /^ÁRBOL {2}local, integrado por última vez a las \d{2}:\d{2} \(sin red\)$/m
  assert.match(seen.stdout, local)
  assert.match(seen.stdout, /^TASK {3}sumar/m, 'lista lo local')
  assert.match(again.stdout, local, 'dentro del intervalo no reintenta, y lo sigue diciendo')
})

test('con el candado tomado, context vuelve en menos de 5 s y lo dice', () => {
  const at = bench('context-sync-busy')
  const lock = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.lock').stdout.trim()
  fs.writeFileSync(lock, String(process.pid))
  const started = Date.now()
  const seen = as(ANA, at.one, ['context', at.p1])
  const took = Date.now() - started
  fs.rmSync(lock)
  assert.equal(seen.status, 0, said(seen))
  assert.ok(took < 5000, `tardó ${took} ms`)
  assert.match(seen.stdout, /^ÁRBOL {2}local, sin integrar todavía en esta máquina \(otro ops tasks sync tiene el /m)
})

test('check no hace fetch', () => {
  const at = bench('context-sync-check')
  const fetches = countFetches(at)
  as(ANA, at.one, ['check', at.p1])
  assert.equal(fetches(), 0)
})

test('lo que le falta al main local de ops se nombra: la épica que citan las tareas y lo consolidado', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`context-sync-ops-${mode}`, mode)
    write(at.two, 'planning/roadmap/epic-007-cobros.md', '---\nstatus: open\n---\n\n# epic-007 — Cobros\n')
    write(at.two, 'planning/done/viejo.md', '- [x] **viejo** — viejo\n')
    ok(at.two, 'add', '-A')
    ok(at.two, 'commit', '-q', '-m', 'epica y consolidado')
    ok(at.two, 'push', '-q', 'origin', 'main')
    write(at.a, 'people/ana/backlog/propio.md', milestone('propio', [line('sumar', '(epic: 007) '),
      line('restar', '(epic: 007) ')]))
    const seen = as(ANA, at.one, ['context', at.p1])
    assert.equal(seen.status, 0, `${mode}: ${said(seen)}`)
    assert.match(seen.stdout, /^OPS {4}tu main de ops no tiene epic-007 \(la citan 2 tareas\): traelo$/m, mode)
    assert.match(seen.stdout, /^OPS {4}tu main de ops no tiene 1 entrada\(s\) de done\/ consolidada\(s\): traelas$/m,
      mode)
    const json = JSON.parse(as(ANA, at.one, ['context', at.p1, '--json']).stdout)
    assert.deepEqual(json.opsMissing, { branch: 'main', epics: [{ epic: '007', tasks: 2 }], done: 1 }, mode)
  }
})

test('autobuild dicta --sync-every 10m en cada context que manda correr', () => {
  const file = path.join(__dirname, '..', '..', 'automatization', 'workflows', 'autobuild.js')
  const source = fs.readFileSync(file, 'utf8')
  assert.match(source, /^const SYNC_EVERY = ' --sync-every 10m'$/m)
  const dictated = [...source.matchAll(/ops\.js context [^"]*/g)].map((one) => one[0])
  assert.equal(dictated.length, 4)
  assert.deepEqual(dictated.filter((one) => !one.includes('${SYNC_EVERY}')), [])
})

test('con el remoto colgado, context sale antes del tope de red de lectura y lo dice', () => {
  const at = bench('context-sync-hung')
  hang(at)
  const started = Date.now()
  const seen = as(ANA, at.one, ['context', at.p1])
  const took = Date.now() - started
  assert.equal(seen.status, 0, said(seen))
  assert.ok(took < 25000, `tardó ${took} ms`)
  assert.match(seen.stdout, /^ÁRBOL {2}local, sin integrar todavía en esta máquina \(no respondió en 15 s\)$/m)
})
