'use strict'

// Un bucle que espera a otro proceso con `pgrep -f` no termina nunca (caso 649). El runner le pasa el comando
// entero a un shell como argumento, así que el patrón está en la línea de comando del propio shell que espera y
// `pgrep -f` lo encuentra siempre. Medido el 2026-12-06 en Claude Code con procps-ng 4.0.4: un `pgrep -f` con un
// patrón que no corre en ningún lado devuelve 0.
//
// Pasa lo que sí espera: `pgrep` sin `-f`, que mira el nombre del proceso, y el patrón que no coincide con su
// propio texto —una clase entre corchetes, `[n]pm run ci`; un ancla, `^node`; el exacto de `-x`; una variable, que
// en la línea de comando va sin expandir—. Medido con los cuatro: devuelven 1. No mira el cuerpo del bucle.

const { block, commandOf } = require('./input')

// Un `while` o `until` en posición de comando, con su condición hasta el `do`. La posición es lo que deja
// pasar el texto que sólo nombra el bucle: un `grep`, un mensaje, una fila de un documento.
const LOOP = /(?:^|[;&|(\n]\s*|\b(?:do|then|else)\s+)(?:while|until)\b((?:(?!\bdo\b)[\s\S])*?)\bdo\b/g
const CALLS = /\bpgrep\b([^;&|\n]*)/g
const FULL = /(?:^|\s)(?:-[a-zA-Z]*f[a-zA-Z]*|--full)(?=\s|$)/
const SKIPS_SELF = /[[^$]|(?:^|\s)(?:-[a-zA-Z]*x[a-zA-Z]*|--exact)(?=\s|$)/

function waitsOnItself(command) {
  for (const loop of command.matchAll(LOOP)) {
    for (const call of loop[1].matchAll(CALLS)) {
      if (FULL.test(call[1]) && !SKIPS_SELF.test(call[1])) return true
    }
  }
  return false
}

function waitLoop(input) {
  if (!waitsOnItself(commandOf(input))) return
  block('Este bucle espera con `pgrep -f`, y el patrón está en la línea de comando del shell que lo corre: '
    + '`pgrep -f` se encuentra a sí mismo y el bucle no termina nunca.\n'
    + 'Esperá de una forma que sí termina: lanzá el trabajo en segundo plano con el mecanismo del runner, que '
    + 'avisa al terminar; o por PID, `while kill -0 <pid> 2>/dev/null; do sleep 20; done`; o escribí el patrón '
    + 'con una clase entre corchetes, `pgrep -f "[n]pm run ci"`, o anclado, que no coinciden con su propio texto.')
}

module.exports = { waitLoop }
