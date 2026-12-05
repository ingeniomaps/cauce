'use strict'

// Caso 593: `ops done` en el árbol de tareas publica en el momento el cierre que otra persona espera, buscado en todo
// el árbol, y el que nadie espera no; `context` le dice a quien espera a quién preguntar. Ana cierra en una máquina y
// beto espera en la otra, sobre el mismo bare.

const { run } = require('../support/environment')
const { WHO, git, ok, rev, status, write, sync, commitAll, machines } = require('../support/tasks-bench')
const { fakeSecrets } = require('../support/fakes')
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
const milestoneText = (id, tasks, owner = '') => `---\norder: 1\n${owner ? `owner: ${owner}\n` : ''}---\n\n`
  + `## Hito ${id} — ${id}\n\n${tasks.map(line).join('')}`
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'
const OTHER_MILESTONE = milestoneText('suyo', [['facturar', 'sumar']])
const OLD = /publicarlo todavía no se puede/

// Dos máquinas con los hitos ya publicados: el personal de ana, el de beto con `facturar` que espera a `sumar`, y uno
// del equipo con tareas que esperan a `restar` y a `dividir`.
function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  const seed = { 'people/ana/backlog/propio.md': milestoneText('propio', [['sumar'], ['restar'], ['dividir']]),
    'people/beto/backlog/suyo.md': OTHER_MILESTONE,
    'teams/pagos/backlog/ana.cobros.md': milestoneText('ana.cobros', [['cobrar', 'restar'],
      ['reembolsar', 'dividir']], 'ana') }
  for (const [rel, text] of Object.entries(seed)) write(at.a, rel, text)
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, OTHER).status, 0)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, fields, p1: path.join(at.one, 'planning'), p2: path.join(at.two, 'planning') }
}
const as = (who, ops, args, extra = {}) => run(args, ops, { ...WHO, ...who, ...extra })
const close = (at, slug, extra = {}) => {
  assert.equal(as(ANA, at.one, ['claim', at.p1, slug], extra).status, 0, `claim ${slug}`)
  return as(ANA, at.one, ['done', at.p1, slug, '--fields', at.fields], extra)
}
const said = (result) => `${result.stdout}\n${result.stderr}`
const onBare = (at, rel) => git(at.remote, 'show', `tasks:${rel}`)
const subject = (at) => git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim()

test('un cierre que beto espera en su hito personal sale en el momento y beto lo recibe, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`done-waits-${mode}`, mode)
    const closed = close(at, 'sumar')
    assert.equal(closed.status, 0, `${mode}: ${said(closed)}`)
    assert.match(closed.stdout, /^✓ facturar \(beto\) espera sumar: se publicó en el momento$/m, mode)
    assert.match(closed.stdout, /^✓ publicado en el árbol de tareas: [0-9a-f]{8}, 1 ruta\(s\)$/m, mode)
    assert.doesNotMatch(said(closed), OLD, `${mode}: el aviso de antes se fue`)
    assert.equal(onBare(at, 'done/sumar.md').status, 0, `${mode}: la entrada llegó al bare`)
    assert.equal(subject(at), 'publish ana: 1 done (someone waits)', mode)
    assert.deepEqual(status(at.a), [], `${mode}: nada queda sin publicar`)
    assert.equal(sync(at.two, OTHER).status, 0)
    const seen = JSON.parse(as(OTHER, at.two, ['context', at.p2, '--json', '--hito', 'suyo']).stdout)
    assert.equal(seen.task && seen.task.slug, 'facturar', `${mode}: beto ya la puede tomar`)
  }
})

test('quien espera ve a quién preguntar: el dueño del hito de la dependencia', () => {
  const at = bench('done-waits-ask')
  const text = as(OTHER, at.two, ['context', at.p2, '--hito', 'suyo']).stdout
  assert.match(text, /^WAIT {3}facturar: espera a sumar \(ana\)$/m)
  const json = JSON.parse(as(OTHER, at.two, ['context', at.p2, '--json', '--hito', 'suyo']).stdout)
  assert.deepEqual(json.waiting, [{ slug: 'facturar', dep: 'sumar', owner: 'ana' }])
  // Una dependencia de un hito propio no tiene a quién preguntar: queda sin dueño, como antes.
  write(at.b, 'people/beto/backlog/otro.md', milestoneText('otro', [['base'], ['usa', 'base']]))
  const own = JSON.parse(as(OTHER, at.two, ['context', at.p2, '--json', '--hito', 'otro']).stdout)
  assert.deepEqual(own.waiting, [{ slug: 'usa', dep: 'base', owner: '' }])
})

test('un cierre que nadie espera no llega al bare y lo dice', () => {
  const at = bench('done-waits-nobody')
  const before = rev(at.remote, 'tasks')
  const closed = close(at, 'restar')
  assert.equal(closed.status, 0, said(closed))
  assert.match(closed.stdout, new RegExp('^Queda en el árbol de tareas de esta máquina: nadie la espera, y sale con '
    + 'tu cierre del día —el primer ops tasks sync desde las 23:59, que lanzan el fin de sesión y, como mucho cada 30 '
    + 'minutos, el de turno \\(Codex sólo tiene el de sesión, y Antigravity sólo el de turno\\)— o con lo próximo que '
    + 'publiques \\(ops tasks sync --now lo adelanta\\)\\.$', 'm'))
  assert.doesNotMatch(said(closed), OLD)
  assert.equal(rev(at.remote, 'tasks'), before, 'la rama tasks del bare no se movió')
  assert.equal(onBare(at, 'done/restar.md').status, 128)
})

test('una tarea de un hito compartido sin reclamar no espera; reclamado por beto, sí', () => {
  const at = bench('done-waits-shared')
  const before = rev(at.remote, 'tasks')
  const unclaimed = close(at, 'restar')
  assert.equal(unclaimed.status, 0, said(unclaimed))
  assert.match(unclaimed.stdout, /nadie la espera/)
  assert.equal(rev(at.remote, 'tasks'), before, 'cobrar no es de nadie todavía')
  assert.equal(as(OTHER, at.two, ['claim', at.p2, 'ana.cobros']).status, 0)
  assert.equal(sync(at.one, ANA).status, 0)
  const claimed = close(at, 'dividir')
  assert.equal(claimed.status, 0, said(claimed))
  assert.match(claimed.stdout, /^✓ reembolsar \(beto\) espera dividir: se publicó en el momento$/m)
  assert.equal(onBare(at, 'done/dividir.md').status, 0)
  assert.equal(onBare(at, 'done/restar.md').status, 0, 'lo propio pendiente sale en el mismo commit')
  assert.equal(subject(at), 'publish ana: 2 done (someone waits)')
})

test('el commit de un cierre lleva sólo lo propio', () => {
  const at = bench('done-waits-own')
  write(at.a, 'people/beto/backlog/suyo.md', `${OTHER_MILESTONE}${line(['ajena'])}`)
  const closed = close(at, 'sumar')
  assert.equal(closed.status, 0, said(closed))
  assert.equal(onBare(at, 'done/sumar.md').status, 0)
  assert.equal(onBare(at, 'people/beto/backlog/suyo.md').stdout, OTHER_MILESTONE, 'el cambio de beto no salió')
  assert.match(closed.stdout, /^ {4}people\/beto\/backlog\/suyo\.md \(es de beto: no se publica desde esta máquina\)$/m)
})

test('con CAUCE_DELEGATED=1 el cierre que otro espera llega al bare', () => {
  const at = bench('done-waits-delegated')
  const closed = close(at, 'sumar', { CAUCE_DELEGATED: '1' })
  assert.equal(closed.status, 0, said(closed))
  assert.equal(onBare(at, 'done/sumar.md').status, 0)
})

test('sin red el cierre esperado queda como commit local, lo dice, y sale en el cierre del día o antes', () => {
  const at = bench('done-waits-offline')
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  let closed
  try { closed = close(at, 'sumar') } finally { fs.renameSync(away, at.remote) }
  assert.equal(closed.status, 0, said(closed))
  assert.match(closed.stderr, /^⚠ facturar \(beto\) espera sumar y no se publicó: sin red, .*: el commit [0-9a-f]{8} /m)
  assert.match(closed.stderr, /queda local y sale con tu cierre del día —el primer ops tasks sync desde las 23:59, /)
  assert.match(closed.stderr, /sólo el de turno\)— o /)
  assert.match(closed.stderr, /con lo próximo que publiques \(ops tasks sync --now lo adelanta\)$/m)
  assert.equal(fs.existsSync(path.join(at.a, 'done', 'sumar.md')), true, 'la entrada vale en esta máquina')
  assert.equal(onBare(at, 'done/sumar.md').status, 128)
  const later = as(ANA, at.one, ['tasks', 'sync', at.one, '--now'])
  assert.equal(later.status, 0, said(later))
  assert.equal(onBare(at, 'done/sumar.md').status, 0, 'el sync siguiente lo lleva')
})

const LATER = /cierre del día|con lo próximo que publiques|queda local/

test('si un secreto frena la entrada, lo demás sale, se dice qué quedó afuera y no se promete que sale después', () => {
  const at = bench('done-waits-secret')
  write(at.a, 'people/ana/notes/n.md', 'nota propia\n')
  const [token] = fakeSecrets().github
  const fields = path.join(at.root, 'campos-secreto.txt')
  fs.writeFileSync(fields, FIELDS.replace('qa: se miró', `qa: con ${token} se miró`))
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'sumar']).status, 0)
  const closed = as(ANA, at.one, ['done', at.p1, 'sumar', '--fields', fields])
  assert.match(closed.stdout, /^✓ publicado en el árbol de tareas: [0-9a-f]{8}, 1 ruta\(s\)$/m, said(closed))
  assert.match(closed.stdout, /^ {4}done\/sumar\.md \(.*token de GitHub/m, 'lo que quedó afuera, con su razón')
  assert.match(closed.stderr, /^⚠ facturar \(beto\) espera sumar y su entrada no salió: done\/sumar\.md quedó afuera /m)
  assert.doesNotMatch(said(closed), LATER)
  assert.doesNotMatch(closed.stdout, /se publicó en el momento/)
  assert.equal(onBare(at, 'people/ana/notes/n.md').status, 0, 'lo demás salió')
  assert.equal(onBare(at, 'done/sumar.md').status, 128)
})

test('un rechazo que se repite dice su razón y no promete que sale con lo próximo', () => {
  const at = bench('done-waits-blocked')
  write(at.a, 'people/beto/backlog/suyo.md', `${OTHER_MILESTONE}${line(['ajena'])}`)
  ok(at.a, 'add', 'people/beto/backlog/suyo.md')
  ok(at.a, 'commit', '-q', '-m', 'ajeno local')
  const closed = close(at, 'sumar')
  assert.equal(closed.status, 0, said(closed))
  assert.match(closed.stderr, /^⚠ facturar \(beto\) espera sumar y no se publicó: no se empuja: el commit /m)
  assert.match(closed.stderr, /trae people\/beto\/backlog\/suyo\.md \(es de beto/)
  assert.doesNotMatch(said(closed), LATER)
  assert.equal(onBare(at, 'done/sumar.md').status, 128)
})

test('el lector no sigue un symlink en ningún nivel', () => {
  const DP = require('../../engine/planning/dependents')
  const at = bench('done-waits-links')
  const outside = path.join(at.root, 'afuera')
  write(outside, 'backlog/x.md', milestoneText('x', [['espia', 'sumar']]))
  fs.symlinkSync(outside, path.join(at.a, 'people', 'carla'))
  fs.mkdirSync(path.join(at.a, 'people', 'dani'))
  fs.symlinkSync(path.join(outside, 'backlog'), path.join(at.a, 'people', 'dani', 'backlog'))
  fs.mkdirSync(path.join(at.a, 'teams', 'zeta'))
  fs.symlinkSync(path.join(outside, 'backlog'), path.join(at.a, 'teams', 'zeta', 'backlog'))
  fs.symlinkSync(outside, path.join(at.a, 'global'))
  const seen = DP.treeTasks({ tree: { dir: at.a, mounted: true } }).map((one) => one.slug)
  assert.equal(seen.includes('espia'), false, seen.join(', '))
  assert.equal(seen.includes('facturar'), true, 'lo real se sigue leyendo')
  const team = path.join(at.root, 'equipos')
  fs.renameSync(path.join(at.a, 'teams'), team)
  fs.symlinkSync(team, path.join(at.a, 'teams'))
  const linked = DP.treeTasks({ tree: { dir: at.a, mounted: true } }).map((one) => one.slug)
  assert.equal(linked.includes('cobrar'), false, 'teams/ mismo, si es un symlink, tampoco')
})

test('el lector mira todo el árbol: carpetas de otras personas y equipos, no archive/ ni lo cerrado', () => {
  const DP = require('../../engine/planning/dependents')
  const view = (dir) => ({ tree: { dir, mounted: true } })
  const at = bench('done-waits-reader')
  write(at.a, 'archive/2026-11-01/people/carla/backlog/viejo.md', milestoneText('viejo', [['archivar', 'sumar']]))
  write(at.a, 'teams/otros/backlog/ana.mios.md', milestoneText('ana.mios', [['propia', 'sumar']], 'ana'))
  write(at.a, 'claims/ana.mios.md', '---\nmilestone: ana.mios\nowner: ana\nstarted: 2026-11-28\n---\n')
  write(at.a, 'global/backlog/ana.rel.md', milestoneText('ana.rel', [['etiquetar', 'sumar']], 'ana'))
  write(at.a, 'claims/ana.rel.md', '---\nmilestone: ana.rel\nowner: beto\nstarted: 2026-11-28\n---\n')
  const tasks = DP.treeTasks(view(at.a))
  assert.deepEqual(tasks.map((one) => `${one.scope}:${one.slug}:${one.owner}`).sort(), ['global:etiquetar:beto',
    'people/ana:dividir:ana', 'people/ana:restar:ana', 'people/ana:sumar:ana', 'people/beto:facturar:beto',
    'teams/otros:propia:ana', 'teams/pagos:cobrar:', 'teams/pagos:reembolsar:'])
  assert.deepEqual(DP.waitersOf(tasks, 'sumar', 'ana', new Set()).map((one) => one.slug), ['facturar', 'etiquetar'],
    'lo global reclamado por beto sí; ni lo de un hito compartido mío, ni lo archivado')
  assert.deepEqual(DP.waitersOf(tasks, 'sumar', 'ana', new Set(['facturar', 'etiquetar'])), [],
    'una tarea cerrada no espera')
  assert.deepEqual(DP.treeTasks({ tree: null }), [])
})
