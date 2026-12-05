'use strict'

// El alcance que el CI le da a un push: cuándo alcanza con las puertas de documentos y cuándo corre todo.

require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..', '..')
const SCRIPT = path.join(ROOT, '.github', 'scripts', 'ci-scope.js')
const { scopeOf, LIGHT } = require(SCRIPT)
const CASE = 'docs/issues/645-un-caso.md'

test('sólo casos, sobre un push anterior en verde, corre las puertas de documentos', () => {
  assert.equal(scopeOf({ files: [CASE, 'docs/issues/README.md'], previous: 'success' }), 'docs')
})

test('una sola ruta fuera de la lista corre la suite entera', () => {
  for (const other of ['engine/cli/ops.js', 'CHANGELOG.md', 'docs/plans/large-teams.md', 'docs/issues/fixture/a.js',
    'template/docs/issues/645-un-caso.md', '.github/workflows/ci.yml', 'docs/issues/645-un-caso.md.js']) {
    assert.equal(scopeOf({ files: [CASE, other], previous: 'success' }), 'full', other)
  }
})

test('sin un push anterior en verde corre la suite entera, aunque sólo cambien casos', () => {
  for (const previous of ['cancelled', 'failure', 'null', 'unknown', '', undefined]) {
    assert.equal(scopeOf({ files: [CASE], previous }), 'full', String(previous))
  }
})

test('sin archivos cambiados corre la suite entera', () => {
  assert.equal(scopeOf({ files: [], previous: 'success' }), 'full')
})

test('por la entrada real lee las rutas de stdin y el anterior de --previous', () => {
  const run = (input, args) => spawnSync('node', [SCRIPT, ...args], { input, encoding: 'utf8' }).stdout.trim()
  assert.equal(run(`${CASE}\n`, ['--previous', 'success']), 'docs')
  assert.equal(run(`${CASE}\nengine/cli/ops.js\n`, ['--previous', 'success']), 'full')
  assert.equal(run(`${CASE}\n`, []), 'full')
})

// La lista vale mientras lo que nombra lo lean sólo las pruebas que `ci:docs` corre. Una prueba de otra carpeta que
// empiece a leer `docs/issues` quedaría sin correr en un push de casos, en verde.
test('lo que la lista deja pasar lo leen sólo las pruebas de test/repo', () => {
  // Nombra la carpeta para dejarla afuera de lo que recorre: no la lee.
  const EXEMPT = ['test/instance/delivery.test.js']
  const readers = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const at = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(at)
      else if (at.endsWith('.js') && fs.readFileSync(path.join(ROOT, at), 'utf8').includes('docs/issues')) {
        readers.push(at)
      }
    }
  }
  for (const dir of ['test', 'engine', 'automatization']) walk(dir)
  assert.deepEqual(readers.filter((at) => !at.startsWith('test/repo/') && !EXEMPT.includes(at)), [])
  assert.deepEqual(LIGHT.map(String), [String(/^docs\/issues\/[^/]+\.md$/)],
    'una ruta nueva en la lista pide mirar quién la lee')
})

test('el workflow corre todo salvo que el alcance diga docs, y ci:docs corre las puertas de repositorio', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
  const step = (name) => workflow.split(/\n      - /).find((one) => one.startsWith(`name: ${name}\n`)) || ''
  assert.match(step('Validate and test'), /if: steps\.scope\.outputs\.scope != 'docs'\n\s+run: npm run ci$/)
  assert.match(step('Validate the documents only'),
    /if: steps\.scope\.outputs\.scope == 'docs'\n\s+run: npm run ci:docs\n/)
  assert.match(step('Decide what this push needs'), /\n {10}scope=full\n/)
  const docs = require(path.join(ROOT, 'package.json')).scripts['ci:docs']
  const full = require(path.join(ROOT, 'package.json')).scripts.ci
  assert.equal(docs, full.replace('npm run coverage', 'node --test "test/repo/*.test.js"'))
})
