'use strict'

// Caso 614: la tarea de beto que espera a `sumar` salió después de que ana integrara, y aun así el cierre de ana sale
// en el momento. Sin red o con el candado tomado, ana cierra igual y el aviso nombra qué no pudo traer.

const { run } = require('../support/environment')
const { WHO, git, ok, rev, write, machines, hang } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const line = ([slug, dep]) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ `
  + `${dep ? `(depende: ${dep}) ` : ''}(service: api)\n`
const milestone = (id, tasks) => `---\norder: 1\n---\n\n## Hito ${id} — ${id}\n\n${tasks.map(line).join('')}`
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'

// Ana integró antes de que beto publicara `facturar`, que espera a `sumar`. `before` corre justo antes de que beto
// publique.
function bench(label, mode = 'sidecar', before = () => {}) {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'people/ana/backlog/propio.md', milestone('propio', [['sumar'], ['restar']]))
  ok(at.a, 'add', '-A')
  ok(at.a, 'commit', '-q', '-m', 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(run(['tasks', 'sync', at.two], at.two, { ...WHO, ...OTHER }).status, 0)
  before({ ...at, p1: path.join(at.one, 'planning') })
  write(at.b, 'people/beto/backlog/suyo.md', milestone('suyo', [['facturar', 'sumar']]))
  assert.equal(run(['tasks', 'sync', '--now', at.two], at.two, { ...WHO, ...OTHER }).status, 0)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, fields, p1: path.join(at.one, 'planning'), p2: path.join(at.two, 'planning') }
}
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const said = (result) => `${result.stdout}\n${result.stderr}`
const close = (at, slug) => {
  assert.equal(as(ANA, at.one, ['claim', at.p1, slug]).status, 0, `claim ${slug}`)
  return as(ANA, at.one, ['done', at.p1, slug, '--fields', at.fields])
}
const onBare = (at, rel) => git(at.remote, 'show', `tasks:${rel}`)
const LOCAL = /no se pudo integrar \((.*)\): se buscó quién espera en el árbol de esta máquina/

test('una dependencia publicada desde la otra máquina, sin integrar, hace publicar el cierre, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`done-fresh-${mode}`, mode)
    const closed = close(at, 'sumar')
    assert.equal(closed.status, 0, `${mode}: ${said(closed)}`)
    assert.match(closed.stdout, /^✓ facturar \(beto\) espera sumar: se publicó en el momento$/m, mode)
    assert.doesNotMatch(said(closed), /nadie la espera/, mode)
    assert.doesNotMatch(said(closed), LOCAL, mode)
    assert.equal(onBare(at, 'done/sumar.md').status, 0, `${mode}: la entrada llegó al bare`)
    assert.equal(git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim(),
      'publish ana: 1 done (someone waits)', mode)
    assert.equal(as(OTHER, at.two, ['tasks', 'sync', at.two]).status, 0)
    const seen = JSON.parse(as(OTHER, at.two, ['context', at.p2, '--json', '--hito', 'suyo']).stdout)
    assert.equal(seen.task && seen.task.slug, 'facturar', `${mode}: beto ya la puede tomar`)
  }
})

test('sin red, done decide sobre lo local, lo dice, deja la entrada y sale con 0', () => {
  const at = bench('done-fresh-offline')
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  let closed
  try { closed = close(at, 'sumar') } finally { fs.renameSync(away, at.remote) }
  assert.equal(closed.status, 0, said(closed))
  assert.equal(said(closed).match(LOCAL)[1], 'sin red')
  assert.match(closed.stdout, /nadie la espera/, 'en lo local facturar todavía no está')
  assert.equal(fs.existsSync(path.join(at.a, 'done', 'sumar.md')), true)
  assert.equal(onBare(at, 'done/sumar.md').status, 128)
})

test('con el candado tomado, done no espera el minuto: decide sobre lo local y lo dice', () => {
  const at = bench('done-fresh-busy')
  const before = rev(at.remote, 'tasks')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'restar']).status, 0)
  const lock = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.lock').stdout.trim()
  fs.writeFileSync(lock, String(process.pid))
  const started = Date.now()
  let closed
  try { closed = as(ANA, at.one, ['done', at.p1, 'restar', '--fields', at.fields]) } finally { fs.rmSync(lock) }
  assert.ok(Date.now() - started < 10000, 'no esperó el tope de sync')
  assert.equal(closed.status, 0, said(closed))
  assert.match(said(closed).match(LOCAL)[1], /^otro ops tasks sync tiene el candado/)
  assert.equal(rev(at.remote, 'tasks'), before)
})

test('con el remoto colgado, done decide sobre lo local antes del tope de red de lectura', () => {
  const at = bench('done-fresh-hung')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'restar']).status, 0)
  hang(at)
  const started = Date.now()
  const closed = as(ANA, at.one, ['done', at.p1, 'restar', '--fields', at.fields])
  assert.ok(Date.now() - started < 25000, `tardó ${Date.now() - started} ms`)
  assert.equal(closed.status, 0, said(closed))
  assert.equal(said(closed).match(LOCAL)[1], 'no respondió en 15 s')
})

test('done integra aunque context haya integrado hace menos de 10 minutos: no hereda el intervalo', () => {
  const at = bench('done-fresh-interval', 'sidecar', (early) => {
    assert.equal(as(ANA, early.one, ['context', early.p1, '--sync-every', '10m']).status, 0)
  })
  const closed = close(at, 'sumar')
  assert.equal(closed.status, 0, said(closed))
  assert.match(closed.stdout, /^✓ facturar \(beto\) espera sumar: se publicó en el momento$/m)
})
