'use strict'

// El banco del caso 605: sobre las dos máquinas de `machines`, el repositorio del producto. Ana construye `dividir` en
// su máquina, la empuja a origin en `task/dividir` y la pasa a Review; beto la revisa desde la otra. En sidecar el
// producto es un bare `api.git` con un clon por máquina, declarado como raíz propia para que el árbol de la revisión
// quede fuera de toda raíz y sólo lo abra lo que el caso agrega. En embebido es el repositorio de la instancia.

const { run } = require('./environment')
const { WHO, git, ok, write, sync, commitAll, machines } = require('./tasks-bench')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const REVIEWER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const PR = 'https://forge.example.com/acme/api/pull/7'
const line = (slug) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ (service: api)\n`
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const said = (result) => `${result.stdout}\n${result.stderr}`

function roots(ops, list) {
  const file = path.join(ops, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, workspaceRoots: list }, null, 2))
}

// Un commit de ana con el trailer de la tarea, en su rama; `push` lo deja también en origin.
function built(api, rel, { push = true, branch = 'task/dividir' } = {}) {
  ok(api, 'checkout', '-q', '-B', branch)
  write(api, rel, `module.exports = (a, b) => a / b // ${Date.now()}\n`)
  ok(api, 'add', '--', rel)
  ok(api, 'commit', '-q', '-m', 'feat: dividir\n\nTask: dividir')
  if (push) ok(api, 'push', '-q', '-f', 'origin', branch)
  const sha = git(api, 'rev-parse', 'HEAD').stdout.trim()
  ok(api, 'checkout', '-q', 'main')
  return sha
}

function reviewBench(label, mode = 'sidecar', { review = true, push = true } = {}) {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, 'people/ana/backlog/propio.md', `---\norder: 1\n---\n\n## Hito propio — propio\n\n${line('dividir')}`
    + line('restar'))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  let api1 = at.one
  let api2 = at.two
  if (mode === 'sidecar') {
    const bare = path.join(at.root, 'api.git')
    ok(at.root, 'init', '-q', '--bare', '-b', 'main', bare)
    api1 = path.join(at.root, 'm1', 'api')
    ok(at.root, 'clone', '-q', bare, api1)
    write(api1, 'README.md', 'api\n')
    commitAll(api1, 'inicio')
    ok(api1, 'push', '-q', 'origin', 'main')
    api2 = path.join(at.root, 'm2', 'api')
    ok(at.root, 'clone', '-q', bare, api2)
    for (const ops of [at.one, at.two]) roots(ops, [{ name: 'api', path: '../api' }])
  } else {
    write(api1, 'api/README.md', 'api\n')
    ok(api1, 'add', '--', 'api/README.md')
    ok(api1, 'commit', '-q', '-m', 'api')
    ok(api1, 'push', '-q', 'origin', 'main')
    ok(api2, 'pull', '-q', 'origin', 'main')
  }
  const p1 = path.join(at.one, 'planning')
  const p2 = path.join(at.two, 'planning')
  const rel = mode === 'sidecar' ? 'dividir.js' : 'api/dividir.js'
  assert.equal(as(ANA, at.one, ['claim', p1, 'dividir']).status, 0)
  const commit = built(api1, rel, { push })
  if (review) {
    const moved = as(ANA, at.one, ['review', p1, 'dividir', '--pr', PR])
    assert.equal(moved.status, 0, said(moved))
  }
  assert.equal(sync(at.two, REVIEWER).status, 0)
  // Donde ops review-take arma el árbol de la revisión: al lado del repositorio del servicio.
  const tree = `${fs.realpathSync(api2)}-dividir`
  return { ...at, mode, api1, api2, p1, p2, rel, commit, tree }
}

module.exports = { TEAM, ANA, REVIEWER, PR, as, said, built, roots, reviewBench }
