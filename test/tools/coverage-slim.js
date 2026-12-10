'use strict'

// Deja, de la cobertura cruda que V8 escribió en un shard, sólo los scripts de las carpetas que la puerta mide. Cada
// proceso anota además los módulos internos de Node que cargó, que son la mitad de los ~900 MB de un shard, y todo
// eso tiene que viajar como artifact hasta el job que mezcla (caso 700). El filtro fino —qué se incluye y qué
// se excluye— lo aplica Node al mezclar, así que acá alcanza con no tirar nada de lo que podría medir.
//
//     node test/tools/coverage-slim.js <cruda> <salida> <carpeta...>

const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const [raw, out, ...zones] = process.argv.slice(2)
if (!raw || !out || !zones.length) {
  console.error('uso: node test/tools/coverage-slim.js <cruda> <salida> <carpeta...>')
  process.exit(2)
}

// Los scripts se anotan por URL absoluta, así que la mezcla tiene que correr en la misma ruta que el shard: en el CI
// es el mismo checkout en todos los runners.
const prefixes = zones.map((zone) => `${pathToFileURL(path.resolve(zone)).href}/`)
fs.mkdirSync(out, { recursive: true })
let kept = 0
for (const name of fs.existsSync(raw) ? fs.readdirSync(raw) : []) {
  if (!name.startsWith('coverage-')) continue
  const data = JSON.parse(fs.readFileSync(path.join(raw, name), 'utf8'))
  data.result = data.result.filter((script) => prefixes.some((prefix) => script.url.startsWith(prefix)))
  if (!data.result.length) continue
  fs.writeFileSync(path.join(out, name), JSON.stringify(data))
  kept++
}
if (!kept) {
  console.error(`✗ ${raw} no trae cobertura de ${zones.join(', ')}: el shard no llegó a correr la suite.`)
  process.exit(1)
}
console.log(`cobertura del shard: ${kept} archivo(s) en ${out}`)
