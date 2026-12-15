'use strict'

// Caso 633: en modo de tareas una línea es de una persona. Se declara en `people/<yo>/lines/<línea>.json` del árbol, su
// rama es `line/<yo>-<línea>`, y declararla se niega si esa rama ya la usa otra declaración o una rama del remoto. Las
// `lines` de `ops.config.json` no declaran nada ahí, y `check` lo dice (decisión 1). Sin la clave `tasks`, todo como
// antes: eso lo cuidan `lines.test.js` y `line-trees.test.js`.

const { ANA, REVIEWER, as, said, reviewBench } = require('../support/review-bench')
const { git, ok, write, commitAll } = require('../support/tasks-bench')
const LT = require('../../engine/core/line-trees')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const treeOf = (ops) => path.join(path.dirname(ops), 'acme-ops-tasks')
const lineTree = (ops, line = 'pagos') => path.join(path.dirname(ops), 'lines', line, 'api')
const configOf = (ops) => fs.readFileSync(path.join(ops, 'ops.config.json'), 'utf8')

test('con árbol, la línea se declara en people/<yo>/lines y ops.config.json no cambia', () => {
  const at = reviewBench('633-declare', 'sidecar', { review: false })
  const before = configOf(at.one)
  const made = as(ANA, at.one, ['line', at.one, 'pagos', 'api'])
  assert.equal(made.status, 0, said(made))
  assert.equal(configOf(at.one), before, 'ops.config.json no cambia')
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(treeOf(at.one), 'people/ana/lines/pagos.json'), 'utf8')),
    { repos: ['api'] })
  assert.equal(git(lineTree(at.one), 'branch', '--show-current').stdout.trim(), 'line/ana-pagos')
  assert.match(made.stdout, /people\/ana\/lines\/pagos\.json declara la línea: sale con el cierre del día/)
  assert.doesNotMatch(made.stdout, /commitealo/)
  // La sesión de la línea la lee del árbol: context --line la acepta.
  assert.equal(as(ANA, at.one, ['context', at.p1, '--line', 'pagos', '--json']).status, 0)
})

test('con árbol, dos personas en la misma línea empujan a ramas distintas, y la de otra no es mía', () => {
  const at = reviewBench('633-two', 'sidecar', { review: false })
  for (const [who, ops] of [[ANA, at.one], [REVIEWER, at.two]]) {
    const made = as(who, ops, ['line', ops, 'pagos', 'api'])
    assert.equal(made.status, 0, said(made))
  }
  for (const [name, ops, branch] of [['ana', at.one, 'line/ana-pagos'], ['beto', at.two, 'line/beto-pagos']]) {
    const tree = lineTree(ops)
    assert.equal(git(tree, 'branch', '--show-current').stdout.trim(), branch)
    write(tree, `${name}.js`, `${name}\n`)
    ok(tree, 'add', '--', `${name}.js`)
    ok(tree, 'commit', '-q', '-m', `${name} en pagos`)
    const pushed = git(tree, 'push', '-q', 'origin', 'HEAD')
    assert.equal(pushed.status, 0, pushed.stderr)
  }
  // Beto publica su declaración; ana la ve en el árbol y aun así no lleva la línea `otra` de beto.
  assert.equal(as(REVIEWER, at.two, ['line', at.two, 'otra']).status, 0)
  ok(treeOf(at.two), 'add', '--', 'people/beto/lines')
  ok(treeOf(at.two), 'commit', '-q', '-m', 'líneas de beto')
  ok(treeOf(at.two), 'push', '-q', 'origin', 'tasks')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one]).status, 0)
  assert.ok(fs.existsSync(path.join(treeOf(at.one), 'people/beto/lines/otra.json')))
  const foreign = as(ANA, at.one, ['context', at.p1, '--line', 'otra'])
  assert.equal(foreign.status, 2, said(foreign))
  assert.match(said(foreign), /la línea otra no está declarada en people\/ana\/lines\//)
})

test('una rama del remoto con el mismo nombre frena la declaración, y la propia no', () => {
  const at = reviewBench('633-remote', 'sidecar', { review: false })
  ok(at.api1, 'push', '-q', 'origin', 'main:refs/heads/line/beto-pagos')
  const refused = as(REVIEWER, at.two, ['line', at.two, 'pagos', 'api'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(said(refused), /line\/beto-pagos ya existe en el remoto de api/)
  assert.ok(!fs.existsSync(path.join(treeOf(at.two), 'people/beto/lines/pagos.json')), 'no declara nada')
  // La que ya es de esta declaración no frena: sumar la línea otra vez reusa su rama.
  assert.equal(as(ANA, at.one, ['line', at.one, 'cobros', 'api']).status, 0)
  ok(lineTree(at.one, 'cobros'), 'push', '-q', 'origin', 'HEAD')
  const again = as(ANA, at.one, ['line', at.one, 'cobros', 'api'])
  assert.equal(again.status, 0, said(again))
})

test('dos declaraciones que dan la misma rama chocan: ana-b con x y ana con b-x', () => {
  const declarations = [{ person: 'ana', line: 'b-x', repos: [] }, { person: 'beto', line: 'x', repos: [] }]
  assert.deepEqual(LT.clash(declarations, 'ana-b', 'x'), { person: 'ana', line: 'b-x', repos: [] })
  assert.equal(LT.clash(declarations, 'ana', 'b-x'), null, 'la propia no choca')
  assert.equal(LT.clash(declarations, 'carla', 'x'), null)
})

test('ops line se niega a la línea que daría la rama de otra declaración del árbol', () => {
  const at = reviewBench('633-clash', 'sidecar', { review: false })
  const file = path.join(at.one, 'organization', 'people.json')
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'))
  registry.people['ana-b'] = { ids: ['anab@example.com'], teams: ['pagos'] }
  fs.writeFileSync(file, JSON.stringify(registry, null, 2))
  write(treeOf(at.one), 'people/ana/lines/b-x.json', '{ "repos": [] }\n')
  const refused = as({ CAUCE_OWNER: 'anab@example.com', CAUCE_RUNNER: 'ab1' }, at.one, ['line', at.one, 'x'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(said(refused), /la línea x daría la rama line\/ana-b-x, que ya es de people\/ana\/lines\/b-x\.json/)
  assert.ok(!fs.existsSync(path.join(treeOf(at.one), 'people/ana-b/lines/x.json')), 'no declara nada')
})

test('ops worktree --line suma el repositorio a la declaración del árbol y no pide commitear ops.config.json', () => {
  const at = reviewBench('633-worktree', 'sidecar', { review: false })
  assert.equal(as(ANA, at.one, ['line', at.one, 'piloto']).status, 0)
  write(treeOf(at.one), 'people/ana/backlog/hl.md', '---\norder: 10\nline: piloto\n---\n\n'
    + '## Hito hl — De la línea\n\n- [ ] **cobro** [lite] — Cobrar. _Aceptación: cobra._ (service: api)\n')
  const before = configOf(at.one)
  const built = as(ANA, at.one, ['worktree', at.p1, 'cobro', '--line', 'piloto'])
  assert.equal(built.status, 0, said(built))
  assert.equal(configOf(at.one), before)
  assert.doesNotMatch(said(built), /ops\.config\.json|commitealo/)
  assert.match(built.stdout,
    /api se sumó a la línea piloto: people\/ana\/lines\/piloto\.json la declara con él, sale con el cierre del día/)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(treeOf(at.one), 'people/ana/lines/piloto.json'), 'utf8')),
    { repos: ['api'] })
})

test('ops lines lista la línea de ana con la rama de su declaración', () => {
  const at = reviewBench('633-status', 'sidecar', { review: false })
  assert.equal(as(ANA, at.one, ['line', at.one, 'pagos', 'api']).status, 0)
  const shown = JSON.parse(as(ANA, at.one, ['lines', at.one, '--json']).stdout)
  const pagos = shown.declared.find((one) => one.name === 'pagos')
  assert.equal(pagos.repos[0].branch, 'line/ana-pagos')
})

test('con árbol, las lines de ops.config.json son error en check y no declaran nada', () => {
  const at = reviewBench('633-config', 'sidecar', { review: false })
  const file = path.join(at.one, 'ops.config.json')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(configOf(at.one)), lines: { pagos: ['api'] } }, null, 2))
  commitAll(at.one, 'línea vieja')
  const checked = as(ANA, at.one, ['check', at.p1])
  assert.notEqual(checked.status, 0)
  assert.match(said(checked), /en modo de tareas las líneas son por persona.*ops line <ops-root> pagos api/s)
  const asked = as(ANA, at.one, ['context', at.p1, '--line', 'pagos'])
  assert.equal(asked.status, 2, said(asked))
})

test('retirar una línea en modo de tareas borra su declaración del árbol', () => {
  const at = reviewBench('633-retire', 'sidecar', { review: false })
  assert.equal(as(ANA, at.one, ['line', at.one, 'pagos']).status, 0)
  const file = path.join(treeOf(at.one), 'people/ana/lines/pagos.json')
  assert.ok(fs.existsSync(file))
  const retired = as(ANA, at.one, ['lines', 'join', at.one, 'pagos', '--apply'])
  assert.equal(retired.status, 0, said(retired))
  assert.ok(!fs.existsSync(file), 'la declaración se fue')
  assert.equal(configOf(at.one).includes('"lines"'), false)
})

// En proceso, para los bordes que la CLI no alcanza: sin registro, una persona que el registro no conoce y una
// declaración con mala forma. Sin árbol, `branchOf` y `home` son los de siempre.
test('line-trees en modo de tareas: sin saber quién soy no hay líneas, y lo mal formado no cuenta', () => {
  const at = reviewBench('633-unit', 'sidecar', { review: false })
  const saved = process.env.CAUCE_OWNER
  try {
    process.env.CAUCE_OWNER = 'ana@example.com'
    write(treeOf(at.one), 'people/ana/lines/pagos.json', '{ "repos": ["api", "../afuera"] }\n')
    write(treeOf(at.one), 'people/ana/lines/rota.json', '{ "repos": "api" }\n')
    write(treeOf(at.one), 'people/ana/lines/Mal.json', '{ "repos": [] }\n')
    write(treeOf(at.one), 'people/ana/lines/ilegible.json', '{ repos\n')
    assert.deepEqual(LT.declared(at.one), { pagos: ['api'] })
    assert.equal(LT.branchOf(at.one, 'pagos'), 'line/ana-pagos')
    assert.equal(LT.home(at.one), 'people/ana/lines/')
    process.env.CAUCE_OWNER = 'nadie@example.com'
    assert.deepEqual(LT.declared(at.one), {})
    assert.equal(LT.branchOf(at.one, 'pagos'), '')
    assert.equal(LT.home(at.one), 'people/<vos>/lines/ del árbol')
    const plain = { mode: 'sidecar', lines: { pagos: ['api'] } }
    assert.equal(LT.branchOf(at.one, 'pagos', plain), 'line/pagos')
    assert.equal(LT.home(at.one, plain), 'ops.config.json')
    delete process.env.CAUCE_OWNER
    assert.equal(LT.ownTree(at.one), LT.ownTree(at.one))
    const registry = path.join(at.one, 'organization', 'people.json')
    fs.writeFileSync(registry, '{ roto')
    process.env.CAUCE_OWNER = 'ana@example.com '
    assert.equal(LT.ownTree(at.one), null)
    const bare = fs.mkdtempSync(path.join(path.dirname(at.one), 'sin-arbol-'))
    fs.writeFileSync(path.join(bare, 'ops.config.json'), configOf(at.one))
    assert.equal(LT.ownTree(bare), null)
    const plainRoot = fs.mkdtempSync(path.join(path.dirname(at.one), 'sin-tasks-'))
    fs.writeFileSync(path.join(plainRoot, 'ops.config.json'), JSON.stringify({ mode: 'sidecar' }))
    assert.equal(LT.ownTree(plainRoot), null)
  } finally {
    if (saved === undefined) delete process.env.CAUCE_OWNER
    else process.env.CAUCE_OWNER = saved
  }
})

// Caso 739: el cierre de quien revisa desde su línea deja pasar lo de la principal como aviso; sin línea, frena.
function halfClosed(label) {
  const at = reviewBench(label, 'sidecar')
  const made = as(REVIEWER, at.two, ['line', at.two, 'revisa', 'api'])
  assert.equal(made.status, 0, said(made))
  write(at.two, 'planning/roadmap/epic-009-cobros.md', '---\nepic: 009\ntitle: Cobros\nstatus: active\n'
    + 'service: api\n---\n\n# Épica 009 — Cobros\n\n## Resultado\n\nSe cobra.\n\n## Criterios\n\n'
    + '- **C1** — Cuando se cobra 10, la api devuelve 200.\n\n## Contexto relevante\n\n- api/cobrar.js.\n\n'
    + '## Historias\n\n- [ ] **cobrar** (→ C1) — Cobrar. _Aceptación: devuelve 200._ (service: api)\n\n'
    + '## Hitos\n\n- **h-z** — Cobros\n  - cobrar\n')
  write(at.two, 'planning/done/cobrar.md', '- [x] **cobrar** (epic: 009) — Cobrar\n  acept: devuelve 200.\n'
    + '  fecha: 2026-12-14\n  done: cobra\n  qa: a mano\n  tests: C1 → api/test.js › «cobra» — 10\n'
    + '  commit: n/a — prueba\n  lane: lite\n  review: n/a — prueba\n  critique: n/a — lite\n  owner: beto\n')
  const fields = path.join(at.root, 'campos-739.txt')
  fs.writeFileSync(fields, 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
    + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
    + 'critique: n/a — lite no corre crítica\n')
  return (...extra) => as(REVIEWER, at.two, ['done', at.p2, 'dividir', '--fields', fields, '--reviewer', ...extra])
}

test('done --reviewer desde una línea deja como aviso lo de la principal, y sin línea frena', () => {
  const fromLine = halfClosed('739-reviewer-line')('--line', 'revisa')
  assert.equal(fromLine.status, 0, said(fromLine))
  assert.match(said(fromLine), /⚠ de la principal, frena sólo a su sesión: roadmap\/epic-009-cobros\.md: /)
  assert.doesNotMatch(said(fromLine), /✗/)
  const principal = halfClosed('739-reviewer-principal')()
  assert.equal(principal.status, 1, said(principal))
  assert.match(said(principal), /✗ roadmap\/epic-009-cobros\.md: /)
})
