'use strict'

// La cobertura de la suite partida en shards (caso 700): lo que el CI juzga al juntarlos tiene que ser lo mismo que
// habría medido la suite entera, ramas incluidas.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { tempRoot, discard } = require('../support/environment')

const TOOLS = path.resolve(__dirname, '..', 'tools')

// Un proyecto mínimo: una carpeta medida con ramas que cada prueba recorre a medias, y otra que no se mide.
function bench() {
  const root = tempRoot('cauce-700-')
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }
  write('engine/sign.js', [
    'module.exports = (x) => {',
    '  if (x > 0) return \'pos\'',
    '  if (x < 0) return \'neg\'',
    '  return x === 0 ? \'zero\' : \'nan\'',
    '}',
    '',
  ].join('\n'))
  write('other/noise.js', 'module.exports = 1\n')
  const probe = (name, call) => write(`t/${name}.test.js`, [
    'const test = require(\'node:test\')',
    'const sign = require(\'../engine/sign.js\')',
    'require(\'../other/noise.js\')',
    `test('${name}', () => { ${call} })`,
    '',
  ].join('\n'))
  probe('a', 'sign(1)')
  probe('b', 'sign(-1); sign(0)')
  // Sin `NODE_TEST_CONTEXT`, porque con él el `node --test` de adentro corre como parte de esta suite y no junta su
  // cobertura. Y sin `NODE_V8_COVERAGE`, que Node toma como puesta aunque esté vacía.
  const { NODE_TEST_CONTEXT, NODE_V8_COVERAGE, ...outside } = process.env
  const node = (args, env = {}) => spawnSync(process.execPath, args, {
    cwd: root, encoding: 'utf8', env: { ...outside, NODE_OPTIONS: '', ...env },
  })
  // Lo que `coverage.sh` le pasa a Node al juzgar, con un lcov como salida.
  const judged = (lcov, files, env) => node(['--test', '--experimental-test-coverage',
    '--test-coverage-include=engine/**/*.js', '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=lcov', `--test-reporter-destination=${lcov}`, ...files], env)
  return { root, node, judged }
}

test('juntar los shards da el mismo lcov que la corrida entera', { skip: process.platform === 'win32' }, () => {
  const { root, node, judged } = bench()
  for (const name of ['a', 'b']) {
    // Node no lo crea: en `coverage.sh` sale de `mktemp -d`.
    const raw = path.join(root, `raw-${name}`)
    fs.mkdirSync(raw)
    const shard = node(['--test', '--experimental-test-coverage', `t/${name}.test.js`], { NODE_V8_COVERAGE: raw })
    assert.equal(shard.status, 0, shard.stdout)
    const filtered = node([path.join(TOOLS, 'coverage-slim.js'), raw, path.join(root, `part-${name}`), 'engine'])
    assert.equal(filtered.status, 0, filtered.stderr)
    // El filtro deja sólo lo medido: ni los módulos de Node ni la carpeta que no se mide viajan.
    const part = path.join(root, `part-${name}`)
    for (const file of fs.readdirSync(part)) {
      const urls = JSON.parse(fs.readFileSync(path.join(part, file), 'utf8')).result.map((one) => one.url)
      assert.deepEqual(urls.filter((url) => !url.includes('/engine/')), [], file)
    }
  }
  const whole = judged('whole.info', ['t/a.test.js', 't/b.test.js'])
  assert.equal(whole.status, 0, whole.stdout)
  const gather = (lcov, ...names) => judged(lcov, [path.join(TOOLS, 'coverage-gather.js')],
    { CAUCE_COVERAGE_PARTS: names.map((name) => path.join(root, `part-${name}`)).join(path.delimiter) })
  const lcov = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/^TN:.*\n/gm, '')
  const merged = gather('merged.info', 'a', 'b')
  assert.equal(merged.status, 0, merged.stdout)
  assert.match(lcov('whole.info'), /\nBRH:3\n/)
  assert.equal(lcov('merged.info'), lcov('whole.info'))
  // Un shard solo no llega a esas ramas: la igualdad de arriba sale de juntar los dos, no de que alcance con uno.
  assert.equal(gather('alone.info', 'a').status, 0)
  assert.doesNotMatch(lcov('alone.info'), /\nBRH:3\n/)
  discard(root)
})

test('un shard que no dejó cobertura frena la mezcla', { skip: process.platform === 'win32' }, () => {
  const { root, node, judged } = bench()
  fs.mkdirSync(path.join(root, 'empty'))
  const merged = judged('merged.info', [path.join(TOOLS, 'coverage-gather.js')],
    { CAUCE_COVERAGE_PARTS: path.join(root, 'empty') })
  assert.notEqual(merged.status, 0)
  // Y el filtro frena antes, en el shard, si no hay nada medido que mandar.
  const filtered = node([path.join(TOOLS, 'coverage-slim.js'), path.join(root, 'empty'), path.join(root, 'out'),
    'engine'])
  assert.equal(filtered.status, 1)
  assert.match(filtered.stderr, /no trae cobertura de engine/)
  discard(root)
})
