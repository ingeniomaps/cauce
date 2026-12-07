'use strict'

// En `PostToolUse`: una credencial que `secrets-read` o `secrets-shell` frenan y que igual se leyó fue aprobada —el
// diálogo del runner no le avisa al guard—, así que leerla queda concedido el resto de la sesión y no se vuelve a
// preguntar en cada lectura (caso 658). Escribirla no: eso no lo mostró el diálogo. No frena nada.

const AP = require('./approval')
const CHAT = require('./chat')
const { credentialsOpened } = require('./files')
const { credentialsRead } = require('./secrets-shell')

function secretsGranted(input) {
  if (process.env.OPS_SECRETS_READ_OVERRIDE === '1') return
  const command = (input.tool_input || {}).command
  const items = typeof command === 'string' ? credentialsRead(input).files
    : credentialsOpened(input).map((file) => AP.at(input, file))
  if (items.length) CHAT.grantRan(input, items.map(CHAT.readOf), 'corrió')
}

module.exports = { secretsGranted }
