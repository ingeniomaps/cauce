'use strict'

// La espera de medianoche (caso 702): dónde empieza y termina la franja, que ninguna prueba vuelva a saltearse por la
// hora, y que todo archivo que fija una hora de cierre en el borde del día cargue la espera.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { sourceFiles } = require('../support/environment')
const { nearMidnight } = require('../support/midnight')

const ROOT = path.resolve(__dirname, '..', '..')
const at = (hours, minutes, seconds = 0) => new Date(2026, 11, 10, hours, minutes, seconds)
const testFiles = () => sourceFiles().filter((file) => file.startsWith(path.join(ROOT, 'test')) && file.endsWith('.js'))

test('la franja va de las 23:58 a las 00:01, en hora local', () => {
  assert.equal(nearMidnight(at(23, 57, 59)), false)
  assert.equal(nearMidnight(at(23, 58, 0)), true)
  assert.equal(nearMidnight(at(0, 0, 59)), true)
  assert.equal(nearMidnight(at(0, 1, 0)), false)
  assert.equal(nearMidnight(at(12, 0)), false)
})

test('ninguna prueba se saltea por la hora del día', () => {
  const skipping = testFiles().filter((file) => /\bt\.skip\([^)]*(medianoche|hora de cierre|pasadas las)/
    .test(fs.readFileSync(file, 'utf8')))
  assert.deepEqual(skipping.map((file) => path.relative(ROOT, file)), [])
})

// Cargarla es ser una prueba del banco de tareas: `tasks-bench.js` la trae, y los otros bancos lo cargan a él.
test('todo archivo que fija el cierre en el borde del día carga la espera', () => {
  const BENCH = /require\('\.\.\/support\/(tasks|consolidate|review)-bench'\)/
  const loose = testFiles().filter((file) => file.endsWith('.test.js'))
    .filter((file) => /'(23:59|00:00)'/.test(fs.readFileSync(file, 'utf8')))
    .filter((file) => !BENCH.test(fs.readFileSync(file, 'utf8')))
  assert.deepEqual(loose.map((file) => path.relative(ROOT, file)), [])
  assert.match(fs.readFileSync(path.join(ROOT, 'test', 'support', 'tasks-bench.js'), 'utf8'),
    /^require\('\.\/midnight'\)$/m)
})

// El reloj corrido va en el proceso hijo, que es donde vive la espera, y en UTC: en un huso que cambia de hora a la
// medianoche, ese día las 00:00 no existen.
test('una prueba que arranca dentro de la franja espera a salir de ella', () => {
  const { fakeClock } = require('../support/fakes')
  const { tempRoot } = require('../support/environment')
  const dir = tempRoot('cauce-medianoche-')
  const file = path.join(dir, 'espera.test.js')
  fs.writeFileSync(file, `require(${JSON.stringify(path.join(ROOT, 'test', 'support', 'tasks-bench.js'))})
const loaded = new Date()
require('node:test')('marca', () => {
  const d = new Date()
  console.log('ARRANCA', d.getHours(), d.getMinutes(), 'ESPERÓ', d - loaded)
})
`)
  const target = new Date()
  target.setUTCHours(0, 0, 58, 500)
  const env = { ...process.env, TZ: 'UTC', NODE_OPTIONS: fakeClock(dir), FAKE_SHIFT: String(target - Date.now()) }
  delete env.NODE_TEST_CONTEXT
  delete env.NODE_V8_COVERAGE
  const done = require('node:child_process').spawnSync(process.execPath, ['--test', file], { env, encoding: 'utf8' })
  assert.equal(done.status, 0, done.stdout + done.stderr)
  assert.match(done.stdout, /ARRANCA 0 1 /, done.stdout)
  assert.ok(Number(done.stdout.match(/ESPERÓ (\d+)/)[1]) >= 500, 'esperó dentro del hijo, no llegó tarde por arrancar')
})
