'use strict'

// Lo personal sin tocar en 4 semanas (caso 624; plan de equipos grandes, secciones 12 y 14). Puro: recibe la fecha del
// último cambio de cada ruta y su texto, y decide; leer el `git log` y mover los archivos es de `tasks-upkeep.js`.
//
// Se archivan solos el inbox, las notas —también las de una máquina que ya no escribe—, las acciones humanas
// resueltas y los hitos sin tareas abiertas; un hito con trabajo abierto o una acción pendiente sólo se avisan
// (decisiones 1 y 2 del caso): archivar un hito abierto lo sacaría de la cola sin que nadie lo decidiera.

const P = require('./parser')
const HA = require('./human-actions')

const UNTOUCHED_DAYS = 28
const DATE = /^\d{4}-\d{2}-\d{2}$/

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`))
  / 86400000)

// Las rutas de `files` (`{ path, last }`, con `last` en AAAA-MM-DD) cuyo último cambio tiene más de 28 días.
const stalePersonal = (files, today) => files.filter((one) => DATE.test(one.last || '')
  && daysBetween(one.last, today) > UNTOUCHED_DAYS).map((one) => one.path)

const tasksOf = (text) => P.withoutComments(text).split('\n').map(P.taskFromLine).filter(Boolean)
  .map((task) => task.slug)

// Qué se hace con `rest`, una ruta vieja relativa a `people/<yo>/`: `archive`, `warn` o '' (lo demás, como las reservas
// o las líneas, no es de este caso). `closed` es lo hecho en la unión de `done/`; `open` cuenta lo que falta.
function fate(rest, { text, closed }) {
  if (/^(inbox|notes)\//.test(rest)) return { what: 'archive' }
  const human = rest.match(/^human\/([^/]+\.md)$/)
  if (human) return { what: HA.parse(human[1], text).resolved ? 'archive' : 'warn' }
  if (!/^backlog\/[^/]+\.md$/.test(rest)) return { what: '' }
  const open = tasksOf(text).filter((slug) => !closed.has(slug)).length
  return open ? { what: 'warn', open } : { what: 'archive' }
}

module.exports = { stalePersonal, fate, daysBetween }
