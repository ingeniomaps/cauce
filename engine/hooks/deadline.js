'use strict'

// Cuánto le queda a `verify` antes de que el runner corte el hook (caso 772). Un hook que llega a su tope no frena: el
// runner lo cancela y corre la herramienta igual —medido en Claude Code, Gemini y Antigravity—, así que el commit
// entraba sin que ningún gate hubiera terminado. `verify` frena antes, y para eso necesita saber cuándo lo van a
// cortar.
//
// El número lo declara cada adaptador dos veces en la misma entrada: como tope del hook, que lee el runner, y como
// argumento del comando, que llega acá en `CAUCE_HOOK_TIMEOUT`. El runner no le cuenta su tope al hook.

const path = require('node:path')
const { holdMachine } = require('./machine-lock')
const { run } = require('./shell')

// Lo que declaran los adaptadores, en segundos. Holgado: lo que limita a un gate es `gateTimeoutMinutes`, y esto tiene
// que dar para la espera del candado y las cuatro puertas de una raíz con el tope por defecto.
const HOOK_SECONDS = 7200
// Lo que se guarda para lo que corre después de los gates: los cinco segundos del supervisor al cortar uno, los guards
// del proyecto, que tienen veinte, y el resto del grupo.
const MARGIN_MS = 30_000
// Con una configuración instalada antes de que el adaptador lo pasara corre el de antes: Gemini (`BeforeTool`) corta al
// minuto, Claude Code y Codex a los diez, y al puente de Antigravity se le declaraban dos minutos.
const RUNNER_SECONDS = { BeforeTool: 60 }
const RUNNER_DEFAULT = 600
const BRIDGE_SECONDS = 120

function undeclaredSeconds(event, program) {
  if (event) return RUNNER_SECONDS[event] || RUNNER_DEFAULT
  return path.basename(program || '') === 'hook.js' ? BRIDGE_SECONDS : Infinity
}

// `left()` es lo que queda, en milisegundos. Sin runner —el guard corrido a mano o desde un hook de git— nadie lo
// corta, y no hay plazo.
function hookDeadline(input, program = process.argv[1]) {
  const told = Number(process.env.CAUCE_HOOK_TIMEOUT)
  const declared = told > 0
  const seconds = declared ? told : undeclaredSeconds(input && input.hook_event_name, program)
  const margin = Math.min(MARGIN_MS, seconds * 500)
  return { seconds, declared, left: () => seconds * 1000 - margin - process.uptime() * 1000 }
}

// Espera el candado hasta `waitMs` o hasta donde dé el plazo; si lo que faltó fue plazo, el bloqueo lo dice con `why`.
function holdInTime(waitMs, deadline, why = outOfTime(deadline)) {
  const left = Math.max(0, deadline.left())
  return left < waitMs ? holdMachine(left, undefined, `\n${why}`) : holdMachine(waitMs)
}

// Un gate con su tope o con lo que queda del plazo, lo que sea menos; `late` es que lo que faltó fue plazo.
function runInTime(program, args, root, env, { timeoutMs, copy, deadline }) {
  const left = deadline.left()
  if (left <= 0) return { late: true, ms: 0 }
  const result = run(program, args, root, env, { timeoutMs: Math.floor(Math.min(timeoutMs, left)) || 1, copy })
  return { ...result, late: result.timedOut && left < timeoutMs }
}

const lateFailure = (gate, { timedOut, ms }) => ({ gate, ms, late: true,
  status: timedOut ? 'cortado' : 'sin correr', line: 'se acabó el plazo de verify' })

// Sin código ni señal, el programa no arrancó: `exit null` se leía como una prueba en rojo.
const notStarted = (gate, program, { status, signal, timedOut, overflowed, late, ms }) => (
  status !== null || signal || timedOut || overflowed || late ? null : { gate, ms, status: 'sin correr',
    line: `no se pudo lanzar \`${program}\`: fijate que esté instalado en esta máquina y en el PATH` })

// Qué pasó y qué se hace, para el bloqueo. Con el tope del adaptador no hay llave que subir: lo que sobra es trabajo.
function outOfTime({ seconds, declared }) {
  return `${declared ? 'El' : 'Con el adaptador sin actualizar, verify supone que el'} runner corta este hook a los `
    + `${Number((seconds / 60).toFixed(1))} min, y un hook cortado deja pasar el `
    + 'commit sin verificar: por eso verify frenó antes. El plazo cuenta la espera de otro verify y los gates de todas '
    + 'las raíces que el commit toca. '
    + (declared ? 'Commiteá menos raíces por vez. Si una sola no entra, una puerta más corta en '
      + 'workspaceRoots[].verify de ops.config.json la decide la persona: preguntale.'
      : `Reinstalá el adaptador con «ops automation install <ops-root> <runner>»: le da al hook `
        + `${HOOK_SECONDS / 60} min.`)
}

// Lo que se suma al bloqueo, y si el agente lo corrige solo: un rojo de verdad sí, y acortar una puerta lo decide una
// persona.
function lateNote(failures, deadline) {
  if (!failures.some((one) => one.late)) return { note: '', fixable: true }
  return { note: `${outOfTime(deadline)}\n`, fixable: !deadline.declared || failures.some((one) => !one.late) }
}

module.exports = { HOOK_SECONDS, MARGIN_MS, holdInTime, hookDeadline, lateFailure, lateNote, notStarted, runInTime }
