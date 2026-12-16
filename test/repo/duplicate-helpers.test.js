'use strict'

// Una función escrita igual en más de un archivo del motor o de la automatización es lo que ya existía y se volvió a
// escribir: la de una línea desde el caso 723, la de varias desde el 751. Es un trinquete: lo que había quedó contado
// en `duplicate-helpers-baseline.json`, una copia o una definición repetida nueva falla, y juntarlas baja su conteo
// ahí.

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

// Una función de varias líneas en la columna 0, desde su firma —también partida en varias líneas— hasta su `}` en la
// columna 0 (caso 751). Las anidadas y las flechas de varias líneas no se delimitan sin leer el código; la de una
// línea, que cierra su llave en la firma, se compara como una línea.
const BLOCK = /^(async )?function [A-Za-z0-9_$]+\(/
const BLOCK_LINES = 40
const normal = (raw) => raw.trim().replace(/\s+/g, ' ')

// Cuántos archivos definen cada línea o cada función, normalizadas en sus espacios y sin sus comentarios de línea;
// sólo las que viven en más de uno.
function repeated(files) {
  const where = new Map()
  const add = (key, file) => {
    if (!where.has(key)) where.set(key, new Set())
    where.get(key).add(file)
  }
  for (const file of files) {
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    lines.forEach((raw, at) => {
      if (ONE_LINER.test(normal(raw))) add(normal(raw), file)
      if (!BLOCK.test(raw)) return
      if (raw.trimEnd().endsWith('}')) return add(normal(raw), file)
      const end = lines.indexOf('}', at)
      if (end - at < 2 || end - at > BLOCK_LINES) return
      add(lines.slice(at, end + 1).map(normal).filter((one) => one && !one.startsWith('//')).join('\n'), file)
    })
  }
  return Object.fromEntries([...where].filter(([, at]) => at.size > 1).map(([line, at]) => [line, at.size]))
}

function sources() {
  const listed = spawnSync('git', ['-C', ROOT, 'ls-files', '-co', '--exclude-standard', '--', 'engine',
    'automatization'], { encoding: 'utf8' }).stdout.split('\n')
  return listed.filter((one) => one.endsWith('.js') && fs.existsSync(path.join(ROOT, one)))
    .map((one) => path.join(ROOT, one))
}

test('ninguna función se copia en un archivo más que los que ya la tenían', { skip: !inRepo() }, () => {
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

test('la detección ve una función de varias líneas escrita igual en dos archivos, aunque cambien los espacios', () => {
  const dir = tempRoot('cauce-duplicate-blocks-')
  const block = [
    'function git(dir, args) {',
    "  const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })",
    "  return result.status === 0 ? result.stdout.trim() : ''",
    '}',
  ]
  fs.writeFileSync(path.join(dir, 'a.js'), `${block.join('\n')}\n`)
  const spaced = block.map((line) => line.replace(' = ', '  =  ')).join('\n')
  fs.writeFileSync(path.join(dir, 'b.js'), `${spaced.replace('{\n', '{\n  // Lectura local.\n')}\n`)
  fs.writeFileSync(path.join(dir, 'c.js'), 'function git(dir, args) {\n  return null\n}\n')
  const found = repeated(['a.js', 'b.js', 'c.js'].map((one) => path.join(dir, one)))
  assert.deepEqual(Object.values(found), [2])
  assert.match(Object.keys(found)[0], /^function git\(dir, args\) \{\nconst result/)
})

test('una función con la firma partida entra entera, y una de una línea se compara sola', () => {
  const dir = tempRoot('cauce-duplicate-signatures-')
  const split = 'function decide(input,\n  { strict } = {}) {\n  return strict ? input.trim() : input\n}\n'
  const oneLine = 'function month(at) { return at.slice(0, 7) }\n'
  const after = 'function after(value) {\n  return String(value).padStart(2, "0")\n}\n'
  fs.writeFileSync(path.join(dir, 'a.js'), `${split}${oneLine}${after}`)
  fs.writeFileSync(path.join(dir, 'b.js'), `${split}${oneLine}`)
  const found = Object.keys(repeated(['a.js', 'b.js'].map((one) => path.join(dir, one))))
  assert.equal(found.length, 2, found.join('\n---\n'))
  assert.ok(found.includes(oneLine.trim()))
  assert.ok(found.some((one) => one.startsWith('function decide(input,\n{ strict } = {}) {')))
})
