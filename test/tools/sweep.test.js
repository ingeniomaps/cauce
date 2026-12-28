'use strict'

// Sujeto: `test/tools/sweep.js`, que borra los temporales de una corrida cortada de la suite (caso 770).

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { tempRoot } = require('../support/environment')
const { kept, sweep } = require('./sweep')

const TWO_HOURS = 2 * 3600000
// Un pid que existió y ya no: el de un proceso que se esperó hasta el final.
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid

function leftover(base, name, hours = 2) {
  const dir = path.join(base, name)
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'x'), '')
  const when = new Date(Date.now() - hours * 3600000)
  fs.utimesSync(dir, when, when)
  return dir
}

test('barre los temporales de una corrida muerta, y deja lo que no puede asegurar que lo sea', () => {
  const base = tempRoot('barrido-')
  const dead = deadPid()
  const gone = [leftover(base, `cauce-test-${dead}-a`), leftover(base, `cauce-suite-${dead}-b`)]
  const stay = [
    leftover(base, `cauce-test-${process.pid}-vivo`),
    leftover(base, `cauce-test-${dead}-reciente`, 0.5),
    leftover(base, `cauce-copy-${dead}-c`),
    leftover(base, 'cauce-test-sinpid'),
    leftover(base, 'ajena'),
  ]
  const file = path.join(base, `cauce-test-${dead}-archivo`)
  fs.writeFileSync(file, '')
  fs.utimesSync(file, new Date(0), new Date(0))
  const link = path.join(base, `cauce-test-${dead}-enlace`)
  fs.symlinkSync(stay[4], link, 'junction')

  assert.deepEqual(sweep([base, base]).sort(), gone.sort())
  for (const one of gone) assert.equal(fs.existsSync(one), false, one)
  for (const one of [...stay, file, link]) assert.ok(fs.existsSync(one), one)
})

test('lo que no cuelga de la base, o no es de la suite, se queda y dice por qué', () => {
  const base = tempRoot('barrido-decide-')
  const nested = path.join(base, 'otra')
  fs.mkdirSync(nested)
  const inside = leftover(nested, `cauce-test-${deadPid()}-a`)
  assert.match(kept(inside, base), /no es una carpeta cauce-test-\*/)
  assert.match(kept('/', base), /no es de una corrida de la suite/)
  assert.equal(kept(inside, nested), '')
  assert.match(kept(inside, nested, Date.now() - TWO_HOURS), /menos de una hora/)
})

test('no barre en una base que no es desechable', () => {
  const repo = tempRoot('barrido-repo-')
  fs.mkdirSync(path.join(repo, '.git'))
  const one = leftover(repo, `cauce-test-${deadPid()}-a`)
  const said = []
  assert.deepEqual(sweep([repo], { warn: (line) => said.push(line) }), [])
  assert.equal(said.length, 1)
  assert.ok(fs.existsSync(one))
})

test('una base que no existe no frena, lo que otro ya borró se calla, y lo que no se pudo borrar se dice', () => {
  const base = tempRoot('barrido-falla-')
  leftover(base, `cauce-test-${deadPid()}-a`)
  const failing = (code) => () => { throw Object.assign(new Error(code), { code }) }
  const said = []
  const warn = (line) => said.push(line)
  assert.deepEqual(sweep([path.join(base, 'no-está'), base], { remove: failing('ENOENT'), warn }), [])
  assert.deepEqual(said, [])
  assert.deepEqual(sweep([base], { remove: failing('EACCES'), warn }), [])
  assert.match(said.join(), /no se pudo barrer .*EACCES/)
})
