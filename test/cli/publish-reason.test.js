'use strict'

// Caso 612: el mensaje del commit dice por qué salió en ese momento. Lo que otra persona espera lleva
// ` (someone waits)`, el cierre del día ` (day close)` y lo pedido a mano nada. Banco de dos máquinas de
// `tasks-bench.js`: ana publica desde m1 y `facturar`, de beto, depende de `sumar`, de ana.

const { run } = require('../support/environment')
const { WHO, git, ok, write, sync, commitAll, machines } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { publishOwn } = require('../../engine/cli/tasks-publish')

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
const PR = 'https://forge.example.com/acme/api/pull/7'
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const said = (result) => `${result.stdout}\n${result.stderr}`
const subject = (at) => git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim()

// El hito personal de ana con `sumar`, que `facturar` de beto espera, y `dividir`, que nadie espera; y uno del equipo
// sin reclamar.
function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'people/ana/backlog/propio.md', milestoneText('propio', [['sumar'], ['dividir']]))
  write(at.a, 'people/beto/backlog/suyo.md', milestoneText('suyo', [['facturar', 'sumar']]))
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', milestoneText('ana.cobros', [['cobrar']], 'ana'))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, OTHER).status, 0)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return { ...at, fields, p1: path.join(at.one, 'planning') }
}

test('un cierre que beto espera sale con (someone waits), y el paso a Review también, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`612-waits-${mode}`, mode)
    assert.equal(as(ANA, at.one, ['claim', at.p1, 'sumar']).status, 0)
    const closed = as(ANA, at.one, ['done', at.p1, 'sumar', '--fields', at.fields])
    assert.equal(closed.status, 0, `${mode}: ${said(closed)}`)
    assert.match(closed.stdout, /^✓ facturar \(beto\) espera sumar: se publicó en el momento$/m, mode)
    assert.equal(subject(at), 'publish ana: 1 done (someone waits)', mode)
    assert.equal(as(ANA, at.one, ['claim', at.p1, 'dividir']).status, 0)
    const moved = as(ANA, at.one, ['review', at.p1, 'dividir', '--pr', PR])
    assert.equal(moved.status, 0, `${mode}: ${said(moved)}`)
    assert.equal(subject(at), 'publish ana: 1 reservation (someone waits)', mode)
  }
})

test('un --now a pedido sale sin sufijo, y un reclamo sigue diciendo de quién es', () => {
  const at = bench('612-now')
  write(at.a, 'people/ana/notes/n.md', 'una nota\n')
  const done = as(ANA, at.one, ['tasks', 'sync', '--now', at.one])
  assert.equal(done.status, 0, said(done))
  assert.equal(subject(at), 'publish ana: 1 note')
  const claimed = as(ANA, at.one, ['claim', at.p1, 'cobrar'])
  assert.equal(claimed.status, 0, said(claimed))
  assert.equal(subject(at), 'claim ana.cobros (ana)')
})

// El cierre del día lo dispara el caso 610, que todavía no está construido: lo que se prueba hoy es que
// `publishOwn` ya lo acepta y lo escribe en el mensaje.
test('el cierre del día sale con (day close)', () => {
  const at = bench('612-closing')
  write(at.a, 'people/ana/notes/n.md', 'una nota\n')
  write(at.a, 'people/ana/notes/m.md', 'otra nota\n')
  Object.assign(process.env, WHO, ANA)
  let result
  try { result = publishOwn(at.one, { reason: 'closing' }) } finally {
    for (const name of Object.keys({ ...WHO, ...ANA })) delete process.env[name]
  }
  assert.equal(result.outcome, 'published', result.reason)
  assert.equal(subject(at), 'publish ana: 2 notes (day close)')
})
