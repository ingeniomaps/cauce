'use strict'

// Qué corre el CI por un push a un PR: `docs` —las puertas que leen documentos— o `full`, la suite entera. Es `docs`
// sólo si todo lo que cambió desde el push anterior está en `LIGHT` y ese push terminó en verde: así el verde de un
// commit sigue diciendo que la suite entera pasó sobre ese código, aunque no haya corrido en él. Todo lo demás —una
// ruta fuera de la lista, ningún archivo, un anterior cortado o sin corrida— es `full` (R27).

// Lo que sólo leen las pruebas de `test/repo/`; `test/repo/ci-scope.test.js` falla si otra prueba empieza a leerlo.
const LIGHT = [/^docs\/issues\/[^/]+\.md$/]

function scopeOf({ files, previous }) {
  if (previous !== 'success' || !files.length) return 'full'
  return files.every((file) => LIGHT.some((one) => one.test(file))) ? 'docs' : 'full'
}

if (require.main === module) {
  const at = process.argv.indexOf('--previous')
  const files = require('node:fs').readFileSync(0, 'utf8').split('\n').filter(Boolean)
  process.stdout.write(`${scopeOf({ files, previous: at < 0 ? '' : process.argv[at + 1] })}\n`)
}

module.exports = { scopeOf, LIGHT }
