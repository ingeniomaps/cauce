'use strict'

// El alcance que el CI le da a un cambio: cuándo alcanza con una parte de las pruebas y cuándo corre todo.

const { tempRoot } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { fakeCommand } = require('../support/fakes')

const ROOT = path.resolve(__dirname, '..', '..')
const SCRIPT = path.join(ROOT, '.github', 'scripts', 'ci-scope.js')
const { scopeOf, versionOnly, CLASSES } = require(SCRIPT)
const { strays } = require('../tools/read-scope')
const CASE = 'docs/issues/645-un-caso.md'
const REPORT = 'agents/roles/system/qa-engineer/learning/reports/2026-12-01.md'
const WORKFLOW = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
const stepOf = (name) => WORKFLOW.split(/\n      - /).find((one) => one.startsWith(`name: ${name}\n`)) || ''
const jobOf = (name) => WORKFLOW.split(/\n  (?=[a-z-]+:\n)/).find((one) => one.startsWith(`${name}:\n`)) || ''
// El `run: |` de un paso, sin su sangría. Termina donde la sangría baja, que puede ser el job siguiente.
const scriptOf = (name) => {
  const lines = stepOf(name).split('        run: |\n')[1].split('\n')
  const end = lines.findIndex((line) => line && !line.startsWith(' '.repeat(10)))
  return lines.slice(0, end === -1 ? lines.length : end).join('\n').replace(/^ {10}/gm, '')
}
const DATA = [REPORT, 'agents/roles/system/qa-engineer/learning/proposals/2026-12.md',
  'flows/system/intake/learning/HISTORY.md', 'flows/system/intake/evaluations/results/2026-12-01.md']

test('sólo casos corre las puertas de documentos, y sólo datos de cargos las de catálogo', () => {
  assert.equal(scopeOf({ files: [CASE, 'docs/issues/README.md'] }), 'docs')
  for (const read of ['README.md', 'CONTRIBUTING.md', 'AGENTS.md', 'LICENSE', 'docs/plans/large-teams.md',
    'docs/public-api.md', 'docs/issues/645-un-caso/contrato.md', 'test/README.md', '.github/CODEOWNERS',
    '.github/ISSUE_TEMPLATE/built-with-cauce.yml']) {
    assert.equal(scopeOf({ files: [read] }), 'docs', read)
  }
  assert.equal(scopeOf({ files: DATA }), 'data')
})

test('casos y datos juntos corren el alcance más amplio de los dos', () => {
  assert.equal(scopeOf({ files: [CASE, REPORT] }), 'data')
  assert.equal(scopeOf({ files: [REPORT, CASE] }), 'data')
  for (const { tests } of CLASSES.slice(1)) assert.ok(CLASSES[0].tests.every((dir) => tests.includes(dir)))
})

test('una sola ruta fuera de las clases corre la suite entera', () => {
  for (const other of ['engine/cli/ops.js', 'CHANGELOG.md', 'docs/plans/large-teams.txt', 'docs/issues/fixture/a.js',
    'template/README.md', 'automatization/README.md', 'integrations/README.md', 'README.md.js', 'docs.md',
    '.github/ISSUE_TEMPLATE/a.js', '.github/ISSUE_TEMPLATE/a/b.yml', '.github/dependabot.yml.sh', 'test/a/README.md',
    'template/docs/issues/645-un-caso.md', '.github/workflows/ci.yml', 'docs/issues/645-un-caso.md.js', 'package.json',
    'agents/roles/system/qa-engineer/SKILL.md', 'agents/roles/system/qa-engineer/learning/sources.yaml',
    'agents/roles/system/qa-engineer/evaluations/cases/01-caso.md', 'learning/reports/2026-12-01.md',
    'agents/roles/system/qa-engineer/learning/reports/a.js', 'template/agents/x/learning/reports/a.md']) {
    assert.equal(scopeOf({ files: [CASE, other] }), 'full', other)
    assert.equal(scopeOf({ files: [REPORT, other] }), 'full', other)
  }
})

// El markdown que corre la suite entera es el que viaja como producto, o el que una prueba lee como fixture. Uno nuevo
// en otro lugar falla acá hasta que se decide: entra a una clase de `ci-scope.js`, o su carpeta se suma a esta lista.
const PRODUCT = ['template/', 'automatization/', 'agents/', 'flows/', 'integrations/', 'CHANGELOG.md',
  'test/support/fixtures/']

test('todo markdown del repositorio tiene decidido qué corre', () => {
  const listed = spawnSync('git', ['ls-files', '--', '*.md'], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(listed.status, 0, listed.stderr)
  const files = listed.stdout.split('\n').filter(Boolean)
  assert.ok(files.includes('README.md'))
  const open = files.filter((file) => scopeOf({ files: [file] }) === 'full'
    && !PRODUCT.some((prefix) => file.startsWith(prefix)))
  assert.deepEqual(open, [])
})

test('sin archivos cambiados, o sin poder leer el cambio, corre la suite entera', () => {
  assert.equal(scopeOf({ files: [] }), 'full')
  const run = (...args) => spawnSync('node', [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' }).stdout
  assert.equal(run('un-commit-que-no-existe', 'HEAD'), 'full\n')
  assert.equal(run('HEAD'), 'full\n')
  assert.equal(run('HEAD', 'HEAD'), 'full\n')
})

test('package.json pasa sólo cuando lo único que cambió es el número de versión', () => {
  const bump = '--- a/package.json\n+++ b/package.json\n@@ -3 +3 @@\n'
    + '-  "version": "0.124.0",\n+  "version": "0.125.0",\n'
  assert.equal(versionOnly(bump), true)
  assert.equal(scopeOf({ files: ['package.json'], versionOnly: true }), 'docs')
  assert.equal(scopeOf({ files: ['package.json', REPORT], versionOnly: true }), 'data')
  assert.equal(scopeOf({ files: ['package.json', 'engine/cli/ops.js'], versionOnly: true }), 'full')
  for (const patch of [`${bump}@@ -37 +37 @@\n-    "ci": "npm run check",\n+    "ci": "true",\n`,
    bump.replace('+  "version": "0.125.0",', '+  "version": "0.125.0", "scripts": {},'),
    '@@ -37 +37 @@\n-    "ci": "npm run check",\n+    "ci": "true",\n',
    '@@ -3 +3 @@\n-  "version": "0.124.0",\n', '']) {
    assert.equal(versionOnly(patch), false, patch)
  }
})

// El paso se ejecuta tal como está escrito, sobre un repositorio de juguete con la forma que le da Actions: en un PR,
// el commit de merge de la rama contra su base; en `main`, el commit empujado. `gh` es un falso que contesta cómo
// terminó el job en el push anterior: la respuesta real es de la API de GitHub y acá no hay red.
function bench() {
  const repo = tempRoot('cauce-ci-scope-')
  const git = (...args) => {
    const done = spawnSync('git', ['-c', 'user.name=prueba', '-c', 'user.email=prueba@example.com', ...args],
      { cwd: repo, encoding: 'utf8' })
    assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`)
    return done.stdout.trim()
  }
  const commit = (files, message = 'cambio') => {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
      fs.writeFileSync(path.join(repo, file), text)
    }
    git('add', '--', ...Object.keys(files))
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  const base = commit({
    '.github/scripts/ci-scope.js': fs.readFileSync(SCRIPT, 'utf8'),
    'package.json': '{\n  "name": "banco",\n  "version": "0.124.0",\n  "scripts": {}\n}\n',
    'engine/a.js': '1\n', [CASE]: 'caso\n', [REPORT]: 'informe\n',
  })
  const body = scriptOf('Decide what this change needs')
  // El PATH lleva delante el `gh` falso. Contesta lo mismo por cada versión de Node, salvo la 24 si trae `FAKE_24`.
  const bin = path.join(repo, '..', `${path.basename(repo)}-bin`)
  fakeCommand(bin, 'gh', [
    '#!/bin/sh',
    'answer="$FAKE_PREVIOUS"',
    'case "$*" in *"ci (24)"*) answer="${FAKE_24:-$FAKE_PREVIOUS}" ;; esac',
    '[ -n "$answer" ] || exit 1',
    'echo "$answer"',
    '',
  ].join('\n'))
  const step = (env) => {
    const output = path.join(bin, 'output')
    fs.writeFileSync(output, '')
    const done = spawnSync('bash', ['-e', '-c', body], { cwd: repo, encoding: 'utf8', env: {
      ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, GITHUB_OUTPUT: output,
      GITHUB_REPOSITORY: 'una/otra', EVENT: '', ACTION: '', BEFORE: '', HEAD_SHA: '', FAKE_PREVIOUS: '', FAKE_24: '',
      NODES: '24 current', ...env,
    } })
    assert.equal(done.status, 0, done.stderr)
    return fs.readFileSync(output, 'utf8').trim()
  }
  // Una rama con esos commits y, encima de la base, el merge que Actions deja en el checkout de un PR.
  const pull = (...changes) => {
    git('checkout', '-q', '-B', 'rama', base)
    const heads = changes.map(commit)
    git('checkout', '-q', '-B', 'merge', base)
    git('merge', '-q', '--no-ff', '-m', 'merge', 'rama')
    return heads
  }
  return { git, commit, base, step, pull }
}

test('un PR corre el alcance de todo lo que trae contra su base, también recién abierto', () => {
  const { step, pull } = bench()
  const opened = (...changes) => step({ EVENT: 'pull_request', ACTION: 'opened', HEAD_SHA: pull(...changes).pop() })
  assert.equal(opened({ [REPORT]: 'otro\n' }), 'scope=data')
  assert.equal(opened({ [CASE]: 'otro\n' }), 'scope=docs')
  assert.equal(opened({ [CASE]: 'otro\n' }, { [REPORT]: 'otro\n' }), 'scope=data')
  assert.equal(opened({ 'package.json': '{\n  "name": "banco",\n  "version": "0.125.0",\n  "scripts": {}\n}\n' }),
    'scope=docs')
  assert.equal(opened({ 'package.json': '{\n  "name": "banco",\n  "version": "0.125.0",\n  "scripts": {"a": 1}\n}\n' }),
    'scope=full')
  assert.equal(opened({ 'engine/a.js': '2\n' }, { [CASE]: 'otro\n' }), 'scope=full')
})

test('un PR con código corre menos por un push de casos sólo si el push anterior terminó en verde', () => {
  const { step, pull, git, commit, base } = bench()
  const [before, head] = pull({ 'engine/a.js': '2\n' }, { [CASE]: 'otro\n' })
  const pushed = (env) => step({ EVENT: 'pull_request', ACTION: 'synchronize', BEFORE: before, HEAD_SHA: head, ...env })
  assert.equal(pushed({ FAKE_PREVIOUS: 'success' }), 'scope=docs')
  for (const previous of ['cancelled', 'failure', 'null', '']) {
    assert.equal(pushed({ FAKE_PREVIOUS: previous }), 'scope=full', previous)
  }
  // El verde que se hereda es el de las dos versiones: con una en rojo, o sin versiones que mirar, corre todo.
  assert.equal(pushed({ FAKE_PREVIOUS: 'success', FAKE_24: 'failure' }), 'scope=full')
  assert.equal(pushed({ FAKE_PREVIOUS: 'failure', FAKE_24: 'success' }), 'scope=full')
  assert.equal(pushed({ FAKE_PREVIOUS: 'success', NODES: '' }), 'scope=full')
  assert.equal(pushed({ FAKE_PREVIOUS: 'success', ACTION: 'opened' }), 'scope=full')
  assert.equal(pushed({ FAKE_PREVIOUS: 'success', BEFORE: '0'.repeat(40) }), 'scope=full')
  // Un push forzado: el anterior no es ancestro de lo que hay.
  // Trae el mismo código, así que contra él sólo cambia el caso.
  git('checkout', '-q', '-B', 'aparte', base)
  const rewritten = commit({ 'engine/a.js': '2\n' }, 'el mismo cambio, reescrito')
  git('checkout', '-q', 'merge')
  assert.equal(pushed({ FAKE_PREVIOUS: 'success', BEFORE: rewritten }), 'scope=full')
  // El checkout no es el merge de ese commit: su primer padre no es la base del PR.
  git('checkout', '-q', 'rama')
  assert.equal(pushed({ FAKE_PREVIOUS: 'success', ACTION: 'opened' }), 'scope=full')
})

test('un push a main corre el alcance de lo que entró, y una corrida a mano corre todo', () => {
  const { step, commit, git, base } = bench()
  const pushed = (files, env) => {
    git('checkout', '-q', '-B', 'main', base)
    const head = commit(files)
    return step({ EVENT: 'push', BEFORE: base, GITHUB_SHA: head, ...env })
  }
  assert.equal(pushed({ [REPORT]: 'otro\n' }), 'scope=data')
  assert.equal(pushed({ [CASE]: 'otro\n' }), 'scope=docs')
  assert.equal(pushed({ 'engine/a.js': '2\n' }), 'scope=full')
  assert.equal(pushed({ [REPORT]: 'otro\n' }, { BEFORE: '0'.repeat(40) }), 'scope=full')
  // Un push forzado sobre main: contra lo que había sólo cambia un informe, pero no es su ancestro.
  git('checkout', '-q', '-B', 'aparte', base)
  const replaced = commit({ [REPORT]: 'el que estaba\n' })
  assert.equal(pushed({ [REPORT]: 'otro\n' }, { BEFORE: replaced }), 'scope=full')
  assert.equal(pushed({ [REPORT]: 'otro\n' }, { EVENT: 'workflow_dispatch' }), 'scope=full')
  assert.equal(pushed({ [REPORT]: 'otro\n' }, { EVENT: '' }), 'scope=full')
})

test('el workflow corre todo salvo que el alcance sea uno de los menores, y cada uno corre sus carpetas', () => {
  const full = "needs\\.scope\\.outputs\\.scope != 'docs' && needs\\.scope\\.outputs\\.scope != 'data'"
  assert.match(jobOf('suite'), new RegExp(`\\n    if: ${full}\\n`))
  assert.match(stepOf('Download the shards'), new RegExp(`^name: Download the shards\\n\\s+if: ${full}\\n`))
  assert.match(stepOf('Validate and test'), new RegExp(`if: ${full}\\n[^]*\\n\\s+run: npm run ci:merge$`))
  // El rastreo de lecturas se apaga sólo fuera de Node 24, que tiene que seguir en la matriz: en el shard que lo
  // anota y en la compuerta que lo juzga.
  const off = /\n\s+CAUCE_SKIP_READ_TRACE: \$\{\{ matrix\.node != '24' && '1' \|\| '' \}\}\n/
  assert.match(stepOf('Run this shard of the suite'), off)
  assert.match(stepOf('Validate and test'), off)
  assert.equal(WORKFLOW.match(/CAUCE_SKIP_READ_TRACE/g).length, 2)
  for (const name of ['suite', 'ci']) assert.match(jobOf(name), /\n\s+node: \["24", current\]\n/, name)
  assert.match(jobOf('suite'), /\n\s+shard: \[1, 2, 3\]\n/)
  // Un shard sin salida frena en vez de subir nada, y uno que se repite vuelve a subir la suya.
  assert.match(jobOf('suite'), /\n\s+if-no-files-found: error\n[^]*\n\s+overwrite: true\n/)
  assert.match(stepOf('Run this shard of the suite'),
    /\n\s+run: bash test\/tools\/coverage\.sh --shard "\$SHARD\/3" part(\n|$)/)
  assert.match(stepOf('Validate the documents only'),
    /if: needs\.scope\.outputs\.scope == 'docs'\n\s+run: npm run ci:docs$/)
  assert.match(stepOf('Validate the catalog data only'),
    /if: needs\.scope\.outputs\.scope == 'data'\n\s+run: npm run ci:data\n/)
  const scripts = require(path.join(ROOT, 'package.json')).scripts
  const merge = 'bash test/tools/coverage.sh --merge parts/*'
  assert.equal(scripts['ci:merge'], scripts.ci.replace('npm run coverage', merge))
  for (const { scope, tests } of CLASSES) {
    const suite = `node --test ${tests.map((dir) => `"${dir}/*.test.js"`).join(' ')}`
    assert.equal(scripts[`ci:${scope}`], scripts.ci.replace('npm run coverage', suite), scope)
  }
})

// El ruleset exige `ci (24)` y `ci (current)` por nombre, y un check salteado no frena un merge: la compuerta
// tiene que correr aunque falle un shard y quedar en rojo si el alcance o algún shard no salió bien. Se ejecuta el
// paso que lo decide.
test('la compuerta corre aunque falle un shard, y frena si el alcance o un shard no salió bien', () => {
  assert.match(jobOf('ci'), /\n    needs: \[scope, suite\]\n    if: \$\{\{ !cancelled\(\) \}\}\n/)
  assert.match(jobOf('ci'), /\n      - name: Stop if the scope or a shard failed\n/)
  const body = scriptOf('Stop if the scope or a shard failed')
  const stop = (DECIDED, SCOPE, SUITE) => spawnSync('bash', ['-e', '-c', body], {
    encoding: 'utf8', env: { ...process.env, DECIDED, SCOPE, SUITE },
  }).status
  assert.equal(stop('success', 'full', 'success'), 0)
  for (const suite of ['failure', 'cancelled', 'skipped', '']) assert.equal(stop('success', 'full', suite), 1, suite)
  assert.equal(stop('success', '', 'failure'), 1, 'un alcance vacío es la suite entera')
  for (const scope of ['docs', 'data']) assert.equal(stop('success', scope, 'skipped'), 0, scope)
  for (const decided of ['failure', 'cancelled', '']) assert.equal(stop(decided, 'docs', 'skipped'), 1, decided)
})

// Las clases valen mientras cada zona la lean sólo las carpetas que su alcance corre. Eso lo mide la corrida de
// cobertura, que es la que ve qué abre cada prueba; acá se prueba que el juez de esa medición frena.
test('una prueba de otra carpeta que lee una zona pone la puerta en rojo', () => {
  const inside = 'test/repo/a.test.js\tdocs\ntest/agents/a.test.js\tdata\ntest/instance/a.test.js\tdocs\n'
  assert.deepEqual(strays(inside), [])
  assert.deepEqual(strays('test/agents/a.test.js\tdocs\n').map((one) => one.owner), ['test/agents/a.test.js'])
  assert.deepEqual(strays('test/hooks/a.test.js\tdata\ntest/repository/a.test.js\tdocs\n').length, 2)
  const coverage = fs.readFileSync(path.join(ROOT, 'test', 'tools', 'coverage.sh'), 'utf8')
  assert.match(coverage, /\npreload="--require \\"\$PWD\/test\/support\/read-trace\.js\\""\n/)
  assert.match(coverage, /NODE_OPTIONS="\$\{NODE_OPTIONS:-\} \$preload" node --test/)
  const empty = path.join(tempRoot('cauce-ci-scope-'), 'reads')
  fs.writeFileSync(empty, '')
  const judged = spawnSync('node', [path.join(ROOT, 'test', 'tools', 'read-scope.js'), empty], { encoding: 'utf8' })
  assert.equal(judged.status, 1)
  assert.match(judged.stderr, /el rastreo .* no corrió/)
})

// Por la entrada real: un proceso que abre algo de una zona lo anota con el dueño que trae el entorno.
test('el rastreo anota qué zona abre un proceso y a nombre de qué prueba', () => {
  const reads = path.join(tempRoot('cauce-ci-scope-'), 'reads')
  const probe = (code) => spawnSync('node', ['-e', code], { cwd: ROOT, encoding: 'utf8', env: {
    ...process.env, CAUCE_READ_TRACE: reads, CAUCE_READ_OWNER: 'test/x/a.test.js',
    NODE_OPTIONS: `--require "${path.join(ROOT, 'test', 'support', 'read-trace.js')}"`,
  } })
  const read = () => fs.readFileSync(reads, 'utf8')
  fs.writeFileSync(reads, '')
  const outside = "require('node:fs').readFileSync('package.json'); require('node:fs').readdirSync('engine')"
  assert.equal(probe(outside).status, 0)
  assert.equal(read(), '')
  probe("require('node:fs').readdirSync('docs/issues')")
  assert.equal(read(), 'test/x/a.test.js\tdocs\n')
  fs.writeFileSync(reads, '')
  probe("require('node:fs').existsSync('agents/roles/system/qa-engineer/learning/HISTORY.md')")
  assert.equal(read(), 'test/x/a.test.js\tdata\n')
  fs.writeFileSync(reads, '')
  probe("require('node:fs').readdirSync('docs', { recursive: true })")
  assert.equal(read(), 'test/x/a.test.js\tdocs\n')
  fs.writeFileSync(reads, '')
  probe("require('node:fs').cpSync('flows/system/intake', require('node:os').devNull, "
    + '{ recursive: true, filter: () => false })')
  assert.equal(read(), 'test/x/a.test.js\tdata\n')
  fs.writeFileSync(reads, '')
  probe("require('node:child_process').execFileSync('node', "
    + "['-e', \"require('node:fs').readdirSync('docs/issues')\"])")
  assert.equal(read(), 'test/x/a.test.js\tdocs\n')
})
