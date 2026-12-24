'use strict'

// Por qué `install` no escribe un destino suyo que ya tiene otro contenido. Son dos casos con salidas distintas: un
// archivo de Cauce que se editó, y uno sin entrada en el registro, que casi siempre es del proyecto y ocupa su destino.
// A ése, `--force` le borra el comando a la persona, así que su salida es renombrarlo (caso 768). La excepción es una
// instalación anterior al registro o que lo perdió: ahí el mensaje lo llama del proyecto, y `--force` sigue nombrado.
function occupiedError(edited, delivered) {
  const list = (items) => items.map((resolved) => `- ${resolved.item.target}`).join('\n')
  const ours = edited.filter((resolved) => delivered(resolved.item.target))
  const theirs = edited.filter((resolved) => !delivered(resolved.item.target))
  const parts = []
  if (ours.length) {
    parts.push(`${ours.length} archivo(s) que mantiene Cauce fueron editados y se perderían:\n${list(ours)}\n\n`
      + 'Son del toolkit: en vez de editarlos, agregá lo tuyo al lado y registralo en la\n'
      + 'configuración de tu runner. Si el cambio ya no te sirve, repetí con --force.')
  }
  if (theirs.length) {
    parts.push(`${theirs.length} archivo(s) del proyecto ocupan un destino de Cauce:\n${list(theirs)}\n\n`
      + 'Renombrá el tuyo y reinstalá: con --force se reemplaza por el de Cauce y el tuyo se pierde.')
  }
  return new Error(parts.join('\n\n'))
}

module.exports = { occupiedError }
