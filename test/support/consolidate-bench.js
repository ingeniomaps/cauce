'use strict'

// El banco de `ops tasks consolidate` (caso 616): ana, beto y carla sobre `machines()` de `tasks-bench.js`, con dos
// épicas en ops y los hitos personales de ana y beto ya publicados.

const { run } = require('./environment')
const { WHO, git, ok, write, sync, commitAll, machines } = require('./tasks-bench')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] }, carla: { ids: ['carla@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const THIRD = { CAUCE_OWNER: 'carla@example.com', CAUCE_RUNNER: 'c1' }
const epic = (num, slug, stories) => `---\nepic: ${num}\ntitle: ${slug}\nstatus: active\nservice: api\n---\n\n`
  + `# Épica ${num} — ${slug}\n\n## Resultado\n\nAnda.\n\n## Criterios\n\n- **C1** — Cuando se llama, devuelve 5.\n\n`
  + `## Contexto relevante\n\n- api.\n\n## Historias\n\n${stories.map((one) => `- [ ] **${one}** (→ C1) — Hace `
    + `${one}. _Aceptación: anda._ (service: api)\n`).join('')}\n## Riesgos y decisiones humanas\n\n- Ninguno\n`
const task = (slug, num) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ (epic: ${num}) `
  + '(service: api)\n'
const milestone = (id, tasks, owner = '') => `---\norder: 1\n${owner ? `owner: ${owner}\n` : ''}---\n\n`
  + `## Hito ${id} — ${id}\n\n${tasks.join('')}`
const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'
const MILESTONE = 'people/ana/backlog/cobros.md'
const said = (result) => `${result.stdout}\n${result.stderr}`
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const consolidate = (at, who = ANA, id = 'cobros', ops = at.one) => as(who, ops, ['tasks', 'consolidate', ops, id])
const onBare = (bare, ref, rel) => git(bare, 'show', `${ref}:${rel}`)
const branchOf = (dir, ref) => git(dir, 'rev-parse', '--verify', '--quiet', ref)

// La épica 001 tiene una sola historia, del hito de ana; la 002, una de ana y otra del hito personal de beto.
function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  write(at.one, 'planning/roadmap/epic-001-sumas.md', epic('001', 'sumas', ['sumar']))
  write(at.one, 'planning/roadmap/epic-002-cuentas.md', epic('002', 'cuentas', ['contar', 'restar']))
  commitAll(at.one, 'épicas')
  ok(at.one, 'push', '-q', 'origin', 'main')
  ok(at.two, 'pull', '-q')
  write(at.a, MILESTONE, milestone('cobros', [task('sumar', '001'), task('contar', '002')]))
  write(at.a, 'people/beto/backlog/pagos.md', milestone('pagos', [task('restar', '002')]))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, OTHER).status, 0)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  const p1 = path.join(at.one, 'planning')
  const close = (slug) => {
    assert.equal(as(ANA, at.one, ['claim', p1, slug]).status, 0, `claim ${slug}`)
    assert.equal(as(ANA, at.one, ['done', p1, slug, '--fields', fields]).status, 0, `done ${slug}`)
  }
  return { ...at, ops: path.join(at.root, 'ops.git'), fields, p1, p2: path.join(at.two, 'planning'), close }
}

// Un checkout temporal de `ref`, como un worktree del repositorio de ops de la máquina 1, con el árbol de esa máquina.
function checkoutOf(at, ref, label) {
  const dir = path.join(at.root, label)
  ok(at.one, 'worktree', 'add', '-q', '--detach', dir, ref)
  fs.writeFileSync(path.join(dir, 'ops.config.local.json'), JSON.stringify({ tasksPath: at.a }))
  return dir
}

module.exports = { TEAM, ANA, OTHER, THIRD, epic, task, milestone, FIELDS, MILESTONE, said, as, consolidate, onBare,
  branchOf, bench, checkoutOf }
