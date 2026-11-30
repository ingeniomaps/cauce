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

// La acción humana urgente propia, que no espera los 30 minutos, la suma el caso 611; hasta entonces no hay ninguna.
const urgentPending = () => false

// Lanza `ops tasks sync <root> --background` despegado y devuelve qué hizo: `{ launched: pid }`, o `{ skipped }` con
// el porqué. El fin de turno no lanza si el lanzamiento anterior, de cualquier evento, fue hace menos de 30 minutos.
function launch(root, event) {
  if (!EVENTS.includes(event)) return { skipped: 'event' }
  const now = Date.now()
  // Sin la clave `tasks`, `of` no pasa de leer `ops.config.json`: ni git ni un archivo, y el runner ve lo de siempre.
  const { tree } = require('../planning/view').of(path.join(root, 'planning'))
  if (!tree || !tree.mounted) return { skipped: 'off' }
  const treeDir = fs.realpathSync(tree.dir)
  const ST = require('../cli/tasks-state')
  const last = ST.backgroundOf(treeDir)
  if (event === 'turn-end' && now - last.launched < TURN_EVERY_MS && !urgentPending(root)) return { skipped: 'recent' }
  const log = ST.gitPath(treeDir, 'cauce-sync.log')
  try { if (fs.statSync(log).size > LOG_LIMIT) fs.truncateSync(log) } catch { /* todavía no hay log */ }
  const fd = fs.openSync(log, 'a')
  try {
    fs.writeSync(fd, `— ${new Date(now).toISOString()} ${event}\n`)
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'cli', 'ops.js'), 'tasks', 'sync', root,
      '--background'], { cwd: root, detached: true, stdio: ['ignore', fd, fd] })
    child.unref()
    ST.noteBackground(treeDir, { launched: now, event, pid: child.pid })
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
