'use strict'

// El piso de Node que el paquete promete en `engines`, comprobado al arrancar. npm sólo avisa cuando el Node no
// cumple, y el aviso se pierde en la salida de la instalación; sin esto, Cauce fallaba después, en la mitad de un
// comando y con un error que no nombraba la causa.
//
// El número vive en `package.json` y en ningún otro lado: subir el piso es cambiar `engines`, y este control lo sigue.

const fs = require('node:fs')
const path = require('node:path')

const RANGE = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)/

// Devuelve el piso como `{ text, parts }`, o null si el rango no es de la forma `>=N[.N[.N]]`.
function floorOf(range) {
  const match = RANGE.exec(String(range || '').trim())
  if (!match) return null
  const given = match.slice(1).filter((part) => part !== undefined)
  return { text: given.join('.'), parts: [0, 1, 2].map((i) => Number(given[i] || 0)) }
}

// El mensaje que detiene el arranque, o '' si la versión cumple o no hay un piso que se pueda leer.
function belowFloor(version, range) {
  const floor = floorOf(range)
  const match = VERSION.exec(String(version))
  if (!floor || !match) return ''
  const parts = match.slice(1).map(Number)
  const index = parts.findIndex((part, i) => part !== floor.parts[i])
  if (index === -1 || parts[index] > floor.parts[index]) return ''
  return `Cauce necesita Node ${floor.text} o más, y este es ${version}. Actualizá Node y volvé a correr el comando.`
}

// El mensaje para el Node que corre, contra el `engines` del paquete. Quien lo usa decide cómo salir: el CLI con 1, un
// guard según pueda frenar o no.
function floorMessage() {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'))
  return belowFloor(process.version, manifest.engines.node)
}

// Con `writeSync` y no con `console.error`: corre antes de `blockingOutput` (`cli/io.js`), y en macOS un error escrito
// asíncrono a un pipe se pierde con el `process.exit`.
function stop(line, code) {
  fs.writeSync(2, `${line}\n`)
  process.exit(code)
}

function enforceNodeFloor() {
  const message = floorMessage()
  if (message) stop(message, 1)
}

module.exports = { belowFloor, enforceNodeFloor, floorMessage, floorOf, stop }
