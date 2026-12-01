'use strict'

// El lanzador de `ops tasks sync` (caso 615; plan de equipos grandes, sección 8, «Cómo se dispara»). Lo llama
// `automatization/hooks/tasks-sync.sh` al fin de sesión y al fin de turno de cada runner. No es un guard: no frena, no
// pregunta y sale con 0 pase lo que pase —un `Stop` de Claude Code que sale con 2 obliga al agente a seguir—; si algo
// falla antes de lanzar, lo dice por stderr.
//
// Despega el sync y vuelve: Claude Code cancela un hook de fin de sesión a los 1.500 ms y Gemini no deja salir mientras
// corre (plan, sección 2, punto 5). El hijo queda líder de su propia sesión (`detached`), así que el corte del grupo
// del runner no lo alcanza. Lo que devuelve el sync lo escribe él en `cauce-sync.background` (`tasks-closing.js`), y
// su salida va a `cauce-sync.log`, los dos en el git-dir del árbol.

const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')

const EVENTS = ['session-end', 'turn-end']
// El intervalo inicial del fin de turno (plan, sección 14, «Intervalos iniciales»).
const TURN_EVERY_MS = 30 * 60000
// Pasado este tamaño el log se vacía al lanzar: guarda las últimas corridas, no la historia.
const LOG_LIMIT = 256 * 1024

// Lanza `ops tasks sync <root> --background` despegado y devuelve qué hizo: `{ launched: pid }`, o `{ skipped }` con
// el porqué. El fin de turno no lanza si el lanzamiento anterior, de cualquier evento, fue hace menos de 30 minutos,
// salvo que haya una acción humana propia que bloquea a otra persona sin publicar y que ningún lanzamiento intentó
// todavía en ese contenido (caso 611). Lo intentado se recuerda por ruta y blob, no por `mtime`: una `urgent` que no
// puede salir —sin red, un commit retenido, un push rechazado, `check`— seguiría sin salir en cada turno y anularía
// los 30 minutos; una nueva o editada trae otro blob y vuelve a saltearlos, y `mtime` lo mueve también integrar. Lo
// intentado que ya salió se olvida en el turno que saltea y al terminar el sync despegado (`pruneTried`).
function launch(root, event) {
  if (!EVENTS.includes(event)) return { skipped: 'event' }
  const now = Date.now()
  // Sin la clave `tasks`, `of` no pasa de leer `ops.config.json`: ni git ni un archivo, y el runner ve lo de siempre.
  const { tree } = require('../planning/view').of(path.join(root, 'planning'))
  if (!tree || !tree.mounted) return { skipped: 'off' }
  const treeDir = fs.realpathSync(tree.dir)
  const ST = require('../cli/tasks-state')
  const last = ST.backgroundOf(treeDir)
  const urgent = ST.urgentWaiting(treeDir, tree.me)
  const fresh = urgent.some((one) => !last.urgentTried.includes(one))
  if (event === 'turn-end' && now - last.launched < TURN_EVERY_MS && !fresh) {
    ST.pruneTried(treeDir, urgent)
    return { skipped: 'recent' }
  }
  const log = ST.gitPath(treeDir, 'cauce-sync.log')
  try { if (fs.statSync(log).size > LOG_LIMIT) fs.truncateSync(log) } catch { /* todavía no hay log */ }
  const fd = fs.openSync(log, 'a')
  try {
    fs.writeSync(fd, `— ${new Date(now).toISOString()} ${event}\n`)
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'cli', 'ops.js'), 'tasks', 'sync', root,
      '--background'], { cwd: root, detached: true, stdio: ['ignore', fd, fd] })
    child.unref()
    ST.noteBackground(treeDir, { launched: now, event, pid: child.pid, urgentTried: urgent })
    return { launched: child.pid }
  } finally { fs.closeSync(fd) }
}

if (require.main === module) {
  try { launch(path.resolve(process.argv[3] || process.env.OPS_ROOT || '.'), process.argv[2]) } catch (error) {
    process.stderr.write(`Aviso [tasks-sync]: no se lanzó ops tasks sync (${String(error.message).split('\n')[0]})\n`)
  }
  process.exit(0)
}

module.exports = { launch }
