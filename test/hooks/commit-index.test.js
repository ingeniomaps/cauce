'use strict'

// Caso 766: un `git commit` con rutas graba lo que esas rutas tienen en disco, y los guards de commit juzgaban el
// índice del repositorio. Lo que se mide acá es la igualdad de los dos: el árbol que el guard lee es el que git graba
// después con el mismo comando.

const { tempRoot } = require('../support/environment')
const { blocked, git, initRepo } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { execute } = require('../../engine/hooks/run')
const I = require('../../engine/hooks/input')

function repo(prefix) {
  const root = tempRoot(prefix)
  initRepo(root)
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), `${text}\n`)
  }
  put('a.js', 'v1')
  put('b.js', 'v1')
  put('d.md', 'd1')
  put('sub/c.js', 'v1')
  git(['add', '.'], root)
  git(['commit', '-qm', 'init'], root)
  const read = (args, env = {}) => spawnSync('git', args,
    { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } })
  return { root, put, read }
}

function restore(previous) {
  for (const [key, name] of [['project', 'CLAUDE_PROJECT_DIR'], ['ops', 'OPS_ROOT']]) {
    if (previous[key] === undefined) delete process.env[name]
    else process.env[name] = previous[key]
  }
}

// El árbol que el guard juzga contra el que git grabó con el mismo comando, corrido en un shell como el del agente.
function sameTree(prefix, prepare, command, cwd = '') {
  const one = repo(prefix)
  prepare(one)
  const at = path.join(one.root, cwd)
  const judged = I.stagedForCommit(command, at)
  const tree = one.read(['write-tree'], judged.index).stdout.trim()
  const done = spawnSync('sh', ['-c', command], { cwd: at, encoding: 'utf8' })
  assert.equal(done.status, 0, `${command}: ${done.stderr}`)
  assert.equal(tree, one.read(['rev-parse', 'HEAD^{tree}']).stdout.trim(), command)
  return judged.staged
}

test('con rutas, el guard juzga el árbol que git graba, y no el índice del repositorio', () => {
  assert.deepEqual(sameTree('ops-ci-sin-stagear-', (r) => r.put('a.js', 'v2'), 'git commit -qm x -- a.js'), ['a.js'])
  assert.deepEqual(sameTree('ops-ci-otra-version-', (r) => {
    r.put('a.js', 'v2'); git(['add', 'a.js'], r.root); r.put('a.js', 'v3')
  }, 'git commit -qm x a.js'), ['a.js'])
  assert.deepEqual(sameTree('ops-ci-ajeno-', (r) => {
    r.put('a.js', 'v2'); r.put('d.md', 'd2'); git(['add', 'a.js', 'd.md'], r.root)
  }, 'git commit -qm x -- d.md'), ['d.md'])
  // Con `-i` se suma a lo stageado; un glob lo resuelve git; desde una subcarpeta la ruta es relativa a ella.
  assert.deepEqual(sameTree('ops-ci-incluye-', (r) => {
    r.put('a.js', 'v2'); r.put('b.js', 'v2'); git(['add', 'b.js'], r.root)
  }, 'git commit -qi -m x -- a.js'), ['a.js', 'b.js'])
  assert.deepEqual(sameTree('ops-ci-glob-', (r) => {
    r.put('a.js', 'v2'); r.put('d.md', 'd2'); r.put('nuevo.js', 'n')
  }, "git commit -qm x -- '*.js'"), ['a.js'])
  assert.deepEqual(sameTree('ops-ci-sub-', (r) => { r.put('sub/c.js', 'v2'); r.put('a.js', 'v2') },
    'git commit -qm x -- c.js', 'sub'), ['sub/c.js'])
  // Un borrado entra, y `--amend` parte de HEAD: conserva lo que HEAD ya cambiaba.
  assert.deepEqual(sameTree('ops-ci-borrado-', (r) => fs.rmSync(path.join(r.root, 'b.js')),
    'git commit -qm x -- b.js'), ['b.js'])
  assert.deepEqual(sameTree('ops-ci-amend-', (r) => {
    r.put('b.js', 'v2'); git(['commit', '-qam', 'b'], r.root); r.put('a.js', 'v2')
  }, 'git commit -q --amend -m x -- a.js'), ['a.js'])
  // Lo que se sacó del índice sigue siendo de HEAD, y lo marcado `skip-worktree` git no lo toca.
  assert.deepEqual(sameTree('ops-ci-sin-indice-', (r) => {
    git(['rm', '-q', '--cached', 'b.js'], r.root); r.put('b.js', 'v2')
  }, 'git commit -qm x -- b.js'), ['b.js'])
  assert.deepEqual(sameTree('ops-ci-skip-', (r) => {
    git(['update-index', '--skip-worktree', 'b.js'], r.root); fs.rmSync(path.join(r.root, 'b.js')); r.put('a.js', 'v2')
  }, "git commit -qm x -- '*.js'"), ['a.js'])
  // Un mensaje por heredoc o con `$(…)` no tiene rutas, y una redirección al final tampoco.
  assert.deepEqual(sameTree('ops-ci-heredoc-', (r) => { r.put('a.js', 'v2'); git(['add', 'a.js'], r.root) },
    "git commit -q -F - <<'EOF'\nfeat: x -- b.js\nEOF"), ['a.js'])
  assert.deepEqual(sameTree('ops-ci-mensaje-', (r) => { r.put('a.js', 'v2'); r.put('b.js', 'v2') },
    'git commit -q -m "$(printf \'x -- b.js\')" -- a.js 2>&1'), ['a.js'])
  assert.deepEqual(sameTree('ops-ci-valor-largo-', (r) => { r.put('a.js', 'v2'); r.put('b.js', 'v2') },
    'git commit -q --message b.js -- a.js'), ['a.js'])
  assert.deepEqual(sameTree('ops-ci-redirige-', (r) => { r.put('a.js', 'v2'); r.put('b.js', 'v2') },
    'git commit -qm x -- a.js 2>> b.js'), ['a.js'])
  // Una redirección en medio no corta las rutas que siguen, y un paréntesis que cierra un subshell no es de la ruta.
  assert.deepEqual(sameTree('ops-ci-redirige-medio-', (r) => { r.put('a.js', 'v2'); r.put('b.js', 'v2') },
    'git commit -qm x 2> /dev/null -- a.js'), ['a.js'])
  assert.deepEqual(sameTree('ops-ci-subshell-', (r) => { r.put('a.js', 'v2'); r.put('b.js', 'v2') },
    '(git commit -q --allow-empty -m x -- a.js)'), ['a.js'])
})

test('una ruta que git no conoce no se juzga: git rechaza el commit solo', () => {
  const one = repo('ops-ci-desconocida-')
  one.put('n.js', 'n')
  assert.deepEqual(I.stagedForCommit('git commit -m x -- n.js', one.root).staged, [])
  assert.notEqual(spawnSync('git', ['commit', '-qm', 'x', '--', 'n.js'], { cwd: one.root }).status, 0)
})

test('lo que no se puede leer con certeza frena y pide commitear sin rutas', () => {
  const one = repo('ops-ci-ilegible-')
  const at = (command) => () => I.stagedForCommit(command, one.root)
  for (const command of ['git commit -m x -- $F', 'git commit -m x -- "$F"', 'git commit -m x `ls`',
    'git commit -m x ~/a.js', 'git commit -m x {a,b}.js', 'git commit -m x -- *.js', 'git commit -p -m x -- a.js',
    'git commit --interactive -m x a.js', 'git commit -m x --pathspec-from-file=l', 'git commit --frobnicate x a.js',
    'git commit -m x -- a.js; git commit -m y -- b.js', 'git commit -m x && git commit -m y -- b.js',
    'bash -c "git commit -m x -- a.js"']) {
    assert.throws(at(command), /No se puede saber qué graba este commit[\s\S]*commiteá sin ellas/, command)
  }
  // Lo literal entre comillas simples no lo expande el shell, y una opción abreviada que git acepta se reconoce. Un
  // commit escrito como dato para otro programa no es un commit de este comando.
  assert.doesNotThrow(at(`node -e 'console.log("git commit -m x -- $F")'`))
  assert.doesNotThrow(at(`echo "git commit -m x -- a.js; git commit -m y -- b.js"`))
  assert.doesNotThrow(at("git commit -m x -- '$F.js'"))
  assert.doesNotThrow(at('git commit --mess x --no-verify -- a.js'))
  assert.doesNotThrow(at("git commit --allow-empty-message -m '' -- a.js"))
  assert.throws(at('git commit -m x && git commit -m y -- b.js'),
    /más de un commit en el mismo comando, y uno trae rutas/)
})

test('governance, dependencies y comments frenan un commit por ruta de lo que no estaba stageado', () => {
  const one = repo('ops-ci-guards-')
  fs.mkdirSync(path.join(one.root, 'planning', 'rules', 'project'), { recursive: true })
  one.put('planning/rules/project/x.md', 'r1')
  one.put('package.json', '{"name":"b"}')
  one.put('package-lock.json', '{}')
  one.put('ops.config.json',
    JSON.stringify({ version: 1, name: 't', comments: {}, workspaceRoots: [{ name: 'b', path: '.' }] }))
  git(['add', '.'], one.root)
  git(['commit', '-qm', 'base'], one.root)
  const previous = { project: process.env.CLAUDE_PROJECT_DIR, ops: process.env.OPS_ROOT }
  process.env.CLAUDE_PROJECT_DIR = one.root
  process.env.OPS_ROOT = one.root
  const at = (command) => ({ cwd: one.root, tool_input: { command } })
  try {
    one.put('planning/rules/project/x.md', 'r2')
    blocked('governance', at('git commit -m x -- planning/rules/project/x.md'), /gobernanza protegida/)
    one.put('package.json', '{"name":"b","dependencies":{"z":"1"}}')
    blocked('dependencies', at('git commit -m x -- package.json'), /sin actualizar su lockfile/)
    one.put('a.js', 'v1\n// Un comentario nuevo que la pasada tiene que listar.')
    blocked('comments', at('git commit -m x -- a.js'), /Este commit agrega comentarios/)
    // Lo que el commit no lleva no se juzga: la regla cambiada en disco no entra en un commit de `a.js`.
    assert.doesNotThrow(() => execute('governance', at('git commit -m x -- a.js')))
  } finally { restore(previous) }
})

test('verify corre el gate sobre lo que el commit graba, también con rutas', () => {
  const one = repo('ops-ci-verify-')
  const runs = path.join(one.root, '.git', 'runs')
  one.put('package.json', JSON.stringify({ name: 'b', scripts: { test: `cat a.js >> ${runs}` } }))
  one.put('ops.config.json', JSON.stringify({ version: 1, name: 't', workspaceRoots: [{ name: 'b', path: '.' }] }))
  fs.mkdirSync(path.join(one.root, 'planning'), { recursive: true })
  git(['add', 'package.json', 'ops.config.json'], one.root)
  git(['commit', '-qm', 'gate'], one.root)
  const previous = { project: process.env.CLAUDE_PROJECT_DIR, ops: process.env.OPS_ROOT }
  process.env.CLAUDE_PROJECT_DIR = one.root
  process.env.OPS_ROOT = one.root
  const measured = (command) => {
    fs.writeFileSync(runs, '')
    execute('verify', { cwd: one.root, tool_input: { command } })
    return fs.readFileSync(runs, 'utf8').trim() || 'nada'
  }
  try {
    one.put('a.js', 'v2')
    assert.equal(measured('git commit -m x -- a.js'), 'v2', 'sin stagear')
    git(['add', 'a.js'], one.root)
    one.put('a.js', 'v3')
    assert.equal(measured('git commit -m x -- a.js'), 'v3', 'otra versión stageada')
    one.put('d.md', 'd2')
    assert.equal(measured('git commit -m x -- d.md'), 'nada', 'documentación, con código ajeno stageado')
    assert.equal(measured('git commit -m x'), 'v2', 'sin rutas, el índice')
    // El único delta es un cambio sin stagear, y es la primera línea de `git status`.
    git(['add', 'd.md'], one.root)
    git(['commit', '-qm', 'a'], one.root)
    fs.appendFileSync(path.join(one.root, '.git', 'info', 'exclude'), 'planning/\n')
    one.put('a.js', 'v9')
    one.put('b.js', 'v2')
    git(['add', 'b.js'], one.root)
    assert.equal(measured('git commit -m x'), 'v2', 'lo de disco que no se commitea')
    git(['commit', '-qm', 'b'], one.root)
    // El árbol que anota es el que el commit graba: con rutas, el de lo que está en disco.
    assert.equal(measured('git commit -qm x -- a.js'), 'v9')
    git(['commit', '-qm', 'x', '--', 'a.js'], one.root)
    const { runs: recorded } = require('../../engine/core/evidence')
    assert.equal(recorded(one.root).at(-1).tree, one.read(['rev-parse', 'HEAD^{tree}']).stdout.trim())
  } finally { restore(previous) }
})

// Los generados se deciden con lo que el commit graba: una especificación que lo es sólo en disco frena, y una config
// de sqlc stageada aparte no hace de un commit de consultas uno de sqlc.
test('verify decide los generados por el índice del commit', () => {
  const one = repo('ops-ci-generados-')
  one.put('openapi.yaml', 'a: 1\n')
  one.put('db/queries/x.sql', 'select 1;\n')
  git(['add', 'openapi.yaml', 'db/queries/x.sql'], one.root)
  git(['commit', '-qm', 'base'], one.root)
  one.put('openapi.yaml', 'openapi: 3.0.0\ninfo:\n  title: x\n')
  blocked('verify', { cwd: one.root, tool_input: { command: 'git commit -m x -- openapi.yaml' } }, /OpenAPI\/Swagger/)
  git(['checkout', '--', 'openapi.yaml'], one.root)
  one.put('sqlc.yaml', 'version: "2"\n')
  git(['add', 'sqlc.yaml'], one.root)
  one.put('db/queries/x.sql', 'select 2;\n')
  assert.doesNotThrow(() => execute('verify', { cwd: one.root,
    tool_input: { command: 'git commit -m x -- db/queries/x.sql' } }))
  blocked('verify', { cwd: one.root, tool_input: { command: 'git commit -m x -- db/queries/x.sql sqlc.yaml' } }, /sqlc/)
})

// Lo que sólo está en el índice del repositorio no es del commit por ruta: un lockfile stageado y borrado de disco no
// le pide lock al manifiesto, y un archivo marcado `assume-unchanged` no saca el gate del árbol.
test('con rutas, un lockfile o una marca que sólo están en el índice del repositorio no cuentan', () => {
  const one = repo('ops-ci-solo-indice-')
  const runs = path.join(one.root, '.git', 'runs')
  one.put('package.json', JSON.stringify({ name: 'b', scripts: { test: `pwd >> ${runs}` } }))
  one.put('ops.config.json', JSON.stringify({ version: 1, name: 't', workspaceRoots: [{ name: 'b', path: '.' }] }))
  fs.mkdirSync(path.join(one.root, 'planning'), { recursive: true })
  fs.appendFileSync(path.join(one.root, '.git', 'info', 'exclude'), 'planning/\n')
  git(['add', 'package.json', 'ops.config.json'], one.root)
  git(['commit', '-qm', 'base'], one.root)
  const previous = { project: process.env.CLAUDE_PROJECT_DIR, ops: process.env.OPS_ROOT }
  process.env.CLAUDE_PROJECT_DIR = one.root
  process.env.OPS_ROOT = one.root
  const at = (command) => ({ cwd: one.root, tool_input: { command } })
  try {
    one.put('yarn.lock', '# lock')
    git(['add', 'yarn.lock'], one.root)
    fs.rmSync(path.join(one.root, 'yarn.lock'))
    one.put('package.json', JSON.stringify({ name: 'b', dependencies: { z: '1' }, scripts: { test: 'true' } }))
    assert.doesNotThrow(() => execute('dependencies', at('git commit -m x -- package.json')))
    git(['reset', '-q', '--', 'yarn.lock'], one.root)
    git(['checkout', '--', 'package.json'], one.root)
    one.put('a.js', 'v2')
    git(['add', 'a.js'], one.root)
    git(['update-index', '--assume-unchanged', 'a.js'], one.root)
    one.put('a.js', 'v1')
    one.put('b.js', 'v2')
    fs.writeFileSync(runs, '')
    execute('verify', at('git commit -m x -- b.js'))
    assert.equal(fs.realpathSync(fs.readFileSync(runs, 'utf8').trim()), fs.realpathSync(one.root))
  } finally { restore(previous) }
})
