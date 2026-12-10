'use strict'

// El único archivo de prueba que corre `coverage.sh --merge`. Con `--experimental-test-coverage`, Node junta al
// final la cobertura cruda que cada proceso de prueba dejó en su directorio, y de ahí salen el resumen, los umbrales y
// el lcov. Copiar ahí la de los shards hace que Node las junte con su propio algoritmo, igual que a los procesos de una
// corrida entera (caso 700). Unir los lcov no alcanzaba: Node numera las ramas por proceso, y la unión daba casi el
// doble de ramas.
//
// No termina en `.test.js` a propósito: la suite no la tiene que encontrar.

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

// La forma que Node lee, `coverage-<pid>-<milisegundos>-<n>.json`: otro nombre lo saltea sin avisar.
const SHAPE = /^(coverage-)(\d+-\d{13}-\d+\.json)$/

test('la cobertura de cada shard llega a la mezcla', () => {
  const into = process.env.NODE_V8_COVERAGE
  assert.ok(into, 'sin --experimental-test-coverage no hay dónde dejar la cobertura')
  const parts = (process.env.CAUCE_COVERAGE_PARTS || '').split(path.delimiter).filter(Boolean)
  assert.ok(parts.length, 'CAUCE_COVERAGE_PARTS no nombra ningún shard')
  for (const [at, dir] of parts.entries()) {
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => SHAPE.test(name)) : []
    assert.ok(files.length, `${dir} no trae cobertura: ese shard no llegó a correr`)
    // El número del shard va delante del pid, para que dos runners con el mismo pid y el mismo milisegundo no se
    // pisen sin salirse de la forma que Node lee.
    for (const name of files) {
      fs.copyFileSync(path.join(dir, name), path.join(into, name.replace(SHAPE, `$1${at + 1}$2`)))
    }
  }
})
