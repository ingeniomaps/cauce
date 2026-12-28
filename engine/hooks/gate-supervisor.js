'use strict'

// Quién cuida un gate mientras corre (caso 771). `verify` espera adentro de `spawnSync`, que no lo deja atender una
// señal, y a SIGKILL no lo atiende nadie: muerto él, el gate seguía sin tope, su copia quedaba en el temporal y el
// `verify` siguiente tomaba el candado y corría otra suite encima. Este proceso lanza el gate y mira si quien lo lanzó
// a él sigue siendo su padre; si no, mata el gate con todo su grupo y borra la copia. Cuida mientras el gate vive: a un
// nieto que lo sobrevive y retiene la salida, con quien lanzó esperándolo, ya no lo cuida nadie.
//
// El gate es líder de su propio grupo, no del de acá: un script que hace `kill 0` o `kill -- -$$` tiene que encontrar
// lo mismo que sin supervisor. Cómo terminó va por el descriptor 3 y no por el código de salida, que no sabe decir
// «lo mató una señal»; el pid va apenas arranca, para que `run` corte al grupo aunque a este proceso lo maten.
//
// Uso: gate-supervisor.js <pid de quien lanza> <copia a borrar, o vacío> <programa> [argumentos…]

const fs = require('node:fs')
const os = require('node:os')
const { spawn } = require('node:child_process')
const { refusal } = require('../cli/copy-sweep')

const REPORT = 3
const POLL_MS = 250
// Lo que tiene un gate cortado por tope para salir antes de que se lo mate. No es una promesa de limpieza: `npm run`
// muere enseguida sin avisarle a su script, y el que escriba algo muere igual, porque `spawnSync` ya cerró los tubos.
const GRACE_MS = 5000

const [launcher, copy, program, ...args] = process.argv.slice(2)
const orphaned = () => process.ppid !== Number(launcher)
// Sin lector el tubo está roto, y eso ya lo dice `orphaned`.
const tell = (fact) => { try { fs.writeSync(REPORT, `${JSON.stringify(fact)}\n`) } catch { /* murió quien leía */ } }

function removeCopy() {
  if (!copy || refusal(copy, os.tmpdir(), 'ops-verify-')) return
  // Con reintentos: lo que se acaba de matar puede estar terminando una escritura.
  const options = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }
  try { fs.rmSync(copy, options) } catch { /* queda como antes */ }
}

// Se atiende desde antes de lanzar: una señal entre las dos cosas dejaría al gate sin quien lo cuide. Es también el
// corte por tope o por búfer de `spawnSync`, que ya no lee el informe: ahí la señal se dice muriendo de ella.
let cut = null
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  process.on(signal, () => {
    if (cut) return
    cut = signal
    gate.kill(signal)
    setTimeout(killGroup, GRACE_MS)
  })
}

const gate = spawn(program, args, { stdio: ['inherit', 'inherit', 'inherit'], detached: true })
const killGroup = () => { try { process.kill(-gate.pid, 'SIGKILL') } catch { /* ya no está */ } }

function finish(status, signal) {
  if (orphaned()) {
    killGroup()
    removeCopy()
  } else if (!cut) tell({ status, signal })
  if (!cut) process.exit(0)
  killGroup()
  process.removeAllListeners(cut)
  process.kill(process.pid, cut)
}

// Un runner que corta un hook no mata sólo a `verify`: Claude Code le manda la señal a todo lo que cuelga de él, y
// puede llegar acá, o al gate, antes que a quien lanzó. Por eso un final que no es verde espera una vuelta antes de
// decidir si quedó huérfano.
const ended = (status, signal) => (cut || status !== 0
  ? setTimeout(finish, POLL_MS, status, signal) : finish(status, signal))

if (gate.pid) tell({ pid: gate.pid })
gate.on('error', () => ended(null, null))
gate.on('exit', ended)
setInterval(() => { if (orphaned()) killGroup() }, POLL_MS)
