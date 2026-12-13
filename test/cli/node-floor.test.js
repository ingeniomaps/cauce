'use strict'

// El piso de Node que promete `engines`, comprobado al arrancar el CLI.

const { tempRoot } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { belowFloor, floorOf } = require('../../engine/core/node-floor')

const ROOT = path.resolve(__dirname, '..', '..')
const OPS = path.join(ROOT, 'engine', 'cli', 'ops.js')
const ENGINES = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).engines.node

// Con un `engines` que no entiende, el control no compara nada y deja pasar todo, así que esta prueba es la que
// impide que el piso se escriba en otra forma sin que nadie lo note.
test('el `engines` del paquete tiene la forma que el control lee', () => {
  assert.ok(floorOf(ENGINES), `engines.node tiene que ser ">=N", ">=N.N" o ">=N.N.N", y es "${ENGINES}"`)
})

test('una versión debajo del piso se nombra junto al piso, y el piso o más pasa', () => {
  assert.match(belowFloor('v22.16.0', '>=24'), /Node 24 o más.*v22\.16\.0/)
  assert.match(belowFloor('v24.0.0', '>=24.1'), /Node 24\.1 o más/)
  assert.match(belowFloor('v24.1.9', '>=24.2.0'), /Node 24\.2\.0 o más/)
  for (const version of ['v24.0.0', 'v24.11.1', 'v26.15.0', 'v100.0.0']) {
    assert.equal(belowFloor(version, '>=24'), '', `${version} cumple >=24`)
  }
  assert.equal(belowFloor('v24.2.0', '>=24.2.0'), '', 'el piso exacto cumple')
})

// Lo que no sabe leer no lo compara: un rango de otra forma o una versión rara no detienen a nadie. Que el rango del
// paquete sea legible lo cuida la primera prueba.
test('un rango o una versión que no se entienden no detienen el arranque', () => {
  for (const range of ['^24', '24.x', '>=24 <27', '', undefined]) {
    assert.equal(floorOf(range), null, `no es un piso: ${range}`)
    assert.equal(belowFloor('v1.0.0', range), '', `sin piso legible no compara: ${range}`)
  }
  assert.equal(belowFloor('nightly', '>=24'), '', 'sin versión legible no compara')
})

// El arranque se mide con el CLI de verdad y una versión puesta antes de que cargue: lo que importa es que se detenga
// antes de cualquier comando, y eso sólo se ve corriéndolo. Un Node viejo de verdad no está en ningún runner.
function runAs(version, args) {
  const preload = path.join(tempRoot('cauce-node-floor-'), 'version.js')
  fs.writeFileSync(preload, `Object.defineProperty(process, 'version', { value: ${JSON.stringify(version)} })\n`)
  return spawnSync(process.execPath, ['--require', preload, OPS, ...args], { cwd: ROOT, encoding: 'utf8' })
}

test('el CLI con un Node debajo del piso se detiene antes de cualquier comando y dice qué hacer', () => {
  const done = runAs('v22.16.0', ['help'])
  assert.equal(done.status, 1, `tiene que salir con 1: ${done.stderr}`)
  assert.match(done.stderr, /Cauce necesita Node \d+ o más, y este es v22\.16\.0\. Actualizá Node/)
  assert.equal(done.stdout, '', 'no corre el comando')
})

test('el CLI con el Node que corre esta suite arranca igual que antes', () => {
  const done = runAs(process.version, ['help'])
  assert.equal(done.status, 0, done.stderr)
  assert.doesNotMatch(done.stderr, /Cauce necesita Node/)
})
