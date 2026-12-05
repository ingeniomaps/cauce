'use strict'

// Falla si una prueba abrió una zona de `.github/scripts/ci-scope.js` sin estar entre las carpetas que esa clase
// corre: en un cambio de esa clase quedaría sin correr, en verde. Lee lo que anotó `test/support/read-trace.js`.

const fs = require('node:fs')
const path = require('node:path')
const { CLASSES } = require(path.resolve(__dirname, '..', '..', '.github', 'scripts', 'ci-scope.js'))

function strays(trace) {
  const found = []
  for (const line of new Set(trace.split('\n').filter(Boolean))) {
    const [owner, scope] = line.split('\t')
    const one = CLASSES.find((each) => each.scope === scope)
    if (!one.tests.some((dir) => owner.startsWith(`${dir}/`))) found.push({ owner, scope, tests: one.tests })
  }
  return found
}

if (require.main === module) {
  const trace = fs.readFileSync(process.argv[2], 'utf8')
  // Las pruebas de `test/repo` leen las dos zonas en cada corrida: sin ninguna anotación, el rastreo no estuvo puesto.
  if (!trace.trim()) {
    console.error('✗ ninguna prueba anotó una lectura: el rastreo de test/support/read-trace.js no corrió.')
    process.exit(1)
  }
  const found = strays(trace)
  for (const { owner, scope, tests } of found) {
    console.error(`✗ ${owner} lee lo que el alcance «${scope}» del CI deja pasar, y ese alcance corre sólo `
      + `${tests.join(', ')}. Se suma su carpeta a la clase en .github/scripts/ci-scope.js, o deja de leerlo.`)
  }
  process.exit(found.length ? 1 : 0)
}

module.exports = { strays }
