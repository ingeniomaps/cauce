'use strict'

// Caso 624: el cierre del día archiva lo personal sin tocar en 4 semanas, avisa lo que no se archiva solo, y `ops` deja
// de leer lo archivado. Banco de dos máquinas fuera del temporal (`tasks-bench.js`), con la hora de cierre `00:00` en
// la de ana, y el CLI real. Lo viejo es lo de un commit con fecha de hace meses: el último cambio sale del `git log`.

const { run } = require('../support/environment')
const { WHO, git, ok, write, machines } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const as = (ops, args) => run(args, ops, { ...WHO, ...ANA })
const said = (result) => `${result.stdout}\n${result.stderr}`
const milestone = (id, tasks) => `---\norder: 1\n---\n\n## Hito ${id} — ${id}\n\n${tasks
  .map((one) => `- [ ] **${one}** [lite] — Hace ${one}. _Aceptación: anda._ (service: api)\n`).join('')}`
const human = (status) => `---\ntask: firmar\nstatus: ${status}\norigin: manual\n---\nFirmar.\n`
const midnight = () => { const now = new Date(); return now.getHours() * 60 + now.getMinutes() === 0 }
const OLD = {
  'people/ana/backlog/viejo.md': milestone('viejo', ['olvidada']),
  'people/ana/backlog/cerrado.md': milestone('cerrado', ['hecha']),
  'done/hecha.md': '- [x] **hecha** — Hecha.\n  fecha: 2026-01-05\n  owner: ana\n',
  'people/ana/inbox/ideas/idea-vieja.md': '- **idea-vieja** — Una idea.\n',
  'people/ana/notes/0123456789ab.md': 'nota de una máquina que ya no está\n',
  'people/ana/human/firma.md': human('resuelta'),
  'people/ana/human/pendiente.md': human('pendiente'),
  'people/beto/inbox/ideas/de-beto.md': '- **de-beto** — Otra.\n',
}
const FRESH = { 'people/ana/inbox/ideas/reciente.md': '- **reciente** — De hace 10 días.\n' }

function commitAt(dir, files, date, message) {
  for (const [rel, text] of Object.entries(files)) write(dir, rel, text)
  ok(dir, 'add', '-A')
  const made = spawnSync('git', ['-C', dir, 'commit', '-q', '-m', message], { encoding: 'utf8',
    env: { ...process.env, ...WHO, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } })
  assert.equal(made.status, 0, made.stderr)
}

function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  commitAt(at.a, OLD, '2026-01-05T12:00:00Z', 'de enero')
  commitAt(at.a, FRESH, new Date(Date.now() - 10 * 86400000).toISOString(), 'de hace 10 días')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: '00:00' } }, null, 2))
  ok(at.one, 'commit', '-q', '-am', 'hora de cierre')
  return { ...at, p1: path.join(at.one, 'planning') }
}
const onOrigin = (at) => git(at.remote, 'ls-tree', '-r', '--name-only', 'tasks').stdout.trim().split('\n')

test('un --now no archiva nada; el cierre del día sí, sólo lo de ana y sólo lo que se archiva solo', (t) => {
  if (midnight()) return t.skip('dentro del minuto de medianoche')
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`upkeep-${mode}`, mode)
    const now = as(at.one, ['tasks', 'sync', at.one, '--now'])
    assert.equal(now.status, 0, `${mode}: ${said(now)}`)
    assert.ok(!fs.existsSync(path.join(at.a, 'archive')), `${mode}: --now no archiva`)
    // Lo viejo se checkeó hoy: su `mtime` es de hoy y el commit de enero, y lo que cuenta es el commit.
    assert.ok(Date.now() - fs.statSync(path.join(at.a, 'people/ana/inbox/ideas/idea-vieja.md')).mtimeMs < 3600000)
    const synced = as(at.one, ['tasks', 'sync', at.one])
    assert.equal(synced.status, 0, `${mode}: ${said(synced)}`)
    assert.match(synced.stdout, /4 ruta\(s\) tuyas sin tocar en 4 semanas, archivadas/, mode)
    assert.match(git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim(), /^publish ana: .*\(day close\)$/,
      mode)
    const there = onOrigin(at)
    const archived = there.filter((rel) => rel.startsWith('archive/')).map((rel) => rel.replace(/^archive\/[^/]+\//,
      ''))
    assert.deepEqual(archived.sort(), ['people/ana/backlog/cerrado.md', 'people/ana/human/firma.md',
      'people/ana/inbox/ideas/idea-vieja.md', 'people/ana/notes/0123456789ab.md'], mode)
    assert.equal(new Set(there.filter((rel) => rel.startsWith('archive/')).map((rel) => rel.split('/')[1])).size, 1)
    for (const rel of archived) assert.ok(!there.includes(rel), `${mode}: ${rel} ya no está activo`)
    for (const rel of ['people/ana/backlog/viejo.md', 'people/ana/human/pendiente.md', 'done/hecha.md',
      'people/ana/inbox/ideas/reciente.md', 'people/beto/inbox/ideas/de-beto.md']) {
      assert.ok(there.includes(rel), `${mode}: ${rel} queda`)
      assert.ok(fs.existsSync(path.join(at.a, rel)), `${mode}: ${rel} queda en disco`)
    }
  }
})

test('viejo, con olvidada abierta, queda en backlog/ y context lo avisa; lo archivado ya no se lee', (t) => {
  if (midnight()) return t.skip('dentro del minuto de medianoche')
  const at = bench('upkeep-context')
  assert.ok(as(at.one, ['inbox', at.p1]).stdout.includes('idea-vieja'), 'antes del cierre, la idea se lista')
  assert.match(as(at.one, ['tree', at.p1, '--no-color']).stdout, /Hito cerrado/)
  assert.equal(as(at.one, ['tasks', 'sync', at.one]).status, 0)
  const context = as(at.one, ['context', at.p1])
  assert.match(context.stdout, new RegExp('^HITO {3}viejo: sin tocar desde 2026-01-05 \\(\\d+ días\\), con 1 tarea '
    + 'abierta: archivalo o retomalo$', 'm'))
  assert.match(context.stdout, /^OLD {4}people\/ana\/human\/pendiente\.md: pendiente y sin tocar desde 2026-01-05/m)
  assert.match(context.stdout, /^TASK {3}olvidada /m, 'lo abierto se sigue ofreciendo')
  const json = JSON.parse(as(at.one, ['context', at.p1, '--json']).stdout)
  assert.deepEqual(json.untouched.map((one) => one.path), ['people/ana/backlog/viejo.md',
    'people/ana/human/pendiente.md'])
  assert.ok(!as(at.one, ['inbox', at.p1]).stdout.includes('idea-vieja'), 'ops inbox no lista la idea archivada')
  assert.doesNotMatch(as(at.one, ['tree', at.p1, '--no-color']).stdout, /Hito cerrado/)
  assert.ok(as(at.one, ['inbox', at.p1]).stdout.includes('reciente'), 'lo de hace 10 días sigue')
  const again = as(at.one, ['tasks', 'sync', at.one])
  assert.doesNotMatch(said(again), /archivadas/, 'una vez por día')
})

test('un archivo creado hoy con el nombre de uno borrado hace meses no se archiva', (t) => {
  if (midnight()) return t.skip('dentro del minuto de medianoche')
  const at = bench('upkeep-recreated')
  commitAt(at.a, { 'people/ana/notes/todo.md': 'de enero\n' }, '2026-01-06T12:00:00Z', 'nota de enero')
  ok(at.a, 'rm', '-q', 'people/ana/notes/todo.md')
  const date = '2026-02-02T12:00:00Z'
  const gone = spawnSync('git', ['-C', at.a, 'commit', '-q', '-m', 'se borra en febrero'], { encoding: 'utf8',
    env: { ...process.env, ...WHO, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } })
  assert.equal(gone.status, 0, gone.stderr)
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  write(at.a, 'people/ana/notes/todo.md', 'nueva de hoy\n')
  const synced = as(at.one, ['tasks', 'sync', at.one])
  assert.equal(synced.status, 0, said(synced))
  assert.equal(fs.readFileSync(path.join(at.a, 'people/ana/notes/todo.md'), 'utf8'), 'nueva de hoy\n')
  assert.ok(!onOrigin(at).some((rel) => /^archive\/[^/]+\/people\/ana\/notes\/todo\.md$/.test(rel)))
})

test('una ruta vieja modificada en disco y sin commitear no se archiva: se tocó', (t) => {
  if (midnight()) return t.skip('dentro del minuto de medianoche')
  const at = bench('upkeep-dirty')
  const file = path.join(at.a, 'people/ana/inbox/ideas/idea-vieja.md')
  fs.writeFileSync(file, '- **idea-vieja** — Retomada hoy.\n')
  const synced = as(at.one, ['tasks', 'sync', at.one])
  assert.equal(synced.status, 0, said(synced))
  assert.equal(fs.readFileSync(file, 'utf8'), '- **idea-vieja** — Retomada hoy.\n')
  const there = onOrigin(at)
  assert.ok(!there.some((rel) => /^archive\/[^/]+\/people\/ana\/inbox\/ideas\/idea-vieja\.md$/.test(rel)))
  assert.ok(there.some((rel) => /^archive\/[^/]+\/people\/ana\/notes\/0123456789ab\.md$/.test(rel)),
    'el resto de lo viejo sí se archivó en el mismo cierre')
})
