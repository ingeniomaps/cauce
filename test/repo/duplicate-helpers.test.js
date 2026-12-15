'use strict'

// Una función de una línea escrita igual en más de un archivo del motor o de la automatización es lo que ya existía y
// se volvió a escribir (caso 723). Es un trinquete: lo que había el 2026-12-15 quedó contado en
// `duplicate-helpers-baseline.json`, una copia o una definición repetida nueva falla, y juntarlas baja su conteo ahí.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { tempRoot } = require('../support/environment')

const ROOT = path.resolve(__dirname, '..', '..')
const BASELINE = path.join(__dirname, 'duplicate-helpers-baseline.json')
const inRepo = () => spawnSync('git', ['-C', ROOT, 'rev-parse', '--git-dir']).status === 0
// Una flecha de una línea con diez caracteres de cuerpo o más: `(a) => a` no es una pieza que reusar.
const ONE_LINER = /^const [A-Za-z0-9_$]+ = (\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*) => .{10,}$/

// Cuántos archivos definen cada línea, normalizada en sus espacios; sólo las que viven en más de uno.
function repeated(files) {
  const where = new Map()
  for (const file of files) {
    for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
      const line = raw.trim().replace(/\s+/g, ' ')
      if (!ONE_LINER.test(line)) continue
      if (!where.has(line)) where.set(line, new Set())
      where.get(line).add(file)
    }
  }
  return Object.fromEntries([...where].filter(([, at]) => at.size > 1).map(([line, at]) => [line, at.size]))
}

function sources() {
  const listed = spawnSync('git', ['-C', ROOT, 'ls-files', '-co', '--exclude-standard', '--', 'engine',
    'automatization'], { encoding: 'utf8' }).stdout.split('\n')
  return listed.filter((one) => one.endsWith('.js') && fs.existsSync(path.join(ROOT, one)))
    .map((one) => path.join(ROOT, one))
}

test('ninguna función de una línea se copia en un archivo más que los que ya la tenían', { skip: !inRepo() }, () => {
  const now = repeated(sources())
  const known = JSON.parse(fs.readFileSync(BASELINE, 'utf8'))
  const grown = Object.entries(now).filter(([line, count]) => count > (known[line] || 0))
    .map(([line, count]) => `${count} archivos (antes ${known[line] || 0}): ${line}`)
  assert.deepEqual(grown, [], 'importala del archivo que ya la tiene, o juntala en uno compartido')
  const shrunk = Object.entries(known).filter(([line, count]) => (now[line] || 0) < count)
    .map(([line, count]) => `${now[line] || 0} archivos (registro ${count}): ${line}`)
  assert.deepEqual(shrunk, [], 'bajó: actualizá duplicate-helpers-baseline.json para que no vuelva a subir')
})

test('la detección ve la misma línea en dos archivos y deja pasar la que vive en uno', () => {
  const dir = tempRoot('cauce-duplicate-helpers-')
  const body = "const isObject = (value) => Boolean(value) && typeof value === 'object'\n"
  fs.writeFileSync(path.join(dir, 'a.js'), body)
  fs.writeFileSync(path.join(dir, 'b.js'), `  ${body.replace(' => ', '  =>  ')}`)
  fs.writeFileSync(path.join(dir, 'c.js'), 'const short = (a) => a\nconst only = (a) => a.trim().toLowerCase()\n')
  const found = repeated(['a.js', 'b.js', 'c.js'].map((one) => path.join(dir, one)))
  assert.deepEqual(found, { [body.trim()]: 2 })
})
