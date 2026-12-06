'use strict'

// El escaneo de credenciales sobre lo trackeado de este repositorio da cero (caso 591): es el piso contra el falso
// positivo que una regla nueva traiga, sobre casos, cargos y fixtures llenos de texto de ejemplo. Lee sólo lo que
// lista `git ls-files`: lo sin trackear puede ser un `.env` de verdad.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const SS = require('../../engine/core/secret-scan')

const ROOT = path.resolve(__dirname, '..', '..')

test('lo trackeado de este repositorio no tiene nada que el escaneo marque', () => {
  const listed = spawnSync('git', ['-C', ROOT, 'ls-files', '-z'], { encoding: 'utf8' })
  assert.equal(listed.status, 0, listed.stderr)
  // Un `.env` no se trackea, y si alguna vez lo estuviera, esta prueba no es quien lo lee.
  const tracked = listed.stdout.split('\0').filter((one) => one && !/(^|\/)\.env/.test(one))
  const found = []
  let read = 0
  for (const rel of tracked) {
    const file = path.join(ROOT, rel)
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!stat || !stat.isFile()) continue
    read += 1
    for (const one of SS.scan(fs.readFileSync(file, 'utf8'))) found.push(`${rel}:${one.line} ${one.rule}`)
  }
  assert.ok(read > 1000, `sólo se leyeron ${read} archivos`)
  assert.deepEqual(found, [])
})
