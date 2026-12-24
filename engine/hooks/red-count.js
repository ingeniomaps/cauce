'use strict'

// Cuántas pruebas quedaron en rojo, para que el freno no muestre sólo la primera: así se leyeron cinco rojas como una
// sola (caso 767). Se cuentan hojas, no grupos: el total de node suma también el `test()` padre de un `t.test()` rojo,
// así que de node se cuenta lo que lo distingue —en spec, las `test at` de «failing tests», que lista sólo hojas; en
// TAP, los `failureType` que no son `subtestsFailed`—. Spec va primero y TAP pide su cabecera: el mensaje de una prueba
// puede traer pegada una salida TAP. De otro runner, la suma de sus resúmenes, y sin resumen, las
// líneas distintas, con un subtest de go bajo su prueba y un número de mocha una sola vez: quedarse corto deja el
// mensaje como antes, pasarse lo contradice.
function redCount(lines, failed) {
  const listing = lines.indexOf('✖ failing tests:')
  if (listing >= 0) return lines.slice(listing).filter((one) => one.startsWith('test at ')).length
  const types = lines.filter((one) => one.startsWith('failureType: '))
  if (lines.includes('TAP version 13')) return types.filter((one) => !one.includes("'subtestsFailed'")).length
  const summaries = lines.map((one) => /^(?:ℹ|#) fail (\d+)$/.exec(one)).filter(Boolean)
  if (summaries.length) return summaries.reduce((total, one) => total + Number(one[1]), 0)
  const key = (one) => (/^(\d+)\) /.exec(one) || /^--- FAIL: ([^\s/]+)/.exec(one) || [one, one])[1]
  return new Set(failed.map(key)).size
}

module.exports = { redCount }
