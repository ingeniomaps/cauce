'use strict'

// El cierre del día (caso 610; plan de equipos grandes, sección 8): `ops tasks sync` sin `--now` integra y, si `due`
// lo pide, publica lo propio con `reason: 'closing'`, que es lo que deja ` (day close)` en el mensaje. Con
// `--background`, que pone el lanzador de fin de sesión (caso 615), antes espera al azar: la ráfaga que se reparte es
// la de los fines de sesión, que llegan juntos; un sync a mano es una persona sola y publica en el momento
// (decisión 1). Una acción humana que bloquea a otra persona (caso 611) sale en cualquier sync, sin la espera y con
// `reason: 'waits'`: lo que se reparte es la ráfaga de la hora de cierre, y ésta no espera a esa hora.
//
// La espera va antes del candado del worktree, porque con el candado tomado las demás sesiones de la máquina
// quedarían en `busy`. Queda escrita en `waiting`, que es lo que `ops context` lee para decir cuándo sale. Y lo que
// devolvió el sync despegado queda en `cauce-sync.background`: nadie mira su salida (caso 615).

const fs = require('node:fs')
const path = require('node:path')
const PE = require('../planning/people')
const V = require('../planning/view')
const PACE = require('./tasks-pace')
const S = require('./tasks-sync')
const ST = require('./tasks-state')
const TP = require('./tasks-publish')

const pause = (millis) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, millis)

const peopleOf = (instance) => {
  const read = PE.read(instance)
  const people = read && read.registry && read.registry.people
  return people && typeof people === 'object' ? Object.keys(people).length : 0
}

// Integra y, si toca, publica el cierre: `{ integrated, cause, published, skipped }`. `now`, `random` y `sleep` son
// opciones y no variables de entorno: sólo una prueba en el mismo proceso las cambia, así que ninguna sirve para
// adelantar el cierre ni para apagar la espera.
function closing(instance, options = {}) {
  const closed = decide(instance, options)
  if (!options.background) return closed
  const { tree } = V.of(path.join(instance, 'planning'))
  if (tree && tree.mounted) {
    const treeDir = fs.realpathSync(tree.dir)
    ST.settleBackground(treeDir, closed, PACE.warning(closed.published && closed.published.pace))
    ST.pruneTried(treeDir, ST.urgentWaiting(treeDir, tree.me))
  }
  return closed
}

function decide(instance, { background = false, now = new Date(), random = Math.random, sleep = pause } = {}) {
  let state = null
  let treeDir = ''
  let blocked = false
  let urgent = false
  let error = ''
  const integrated = S.integrate(instance, { announce: false, then: (result) => {
    // Lo que falle acá no puede dejar a `sync` con una traza: la integración ya salió.
    try {
      const found = TP.outgoing(instance, result)
      if (!found) return
      treeDir = found.treeDir
      blocked = found.blocked
      urgent = found.urgent
      state = ST.read(treeDir)
      ST.refresh(state, found.paths, ST.dayOf(now))
      ST.write(state)
    } catch (failure) { error = failure.message; state = null }
  } })
  if (error) return { integrated, error }
  if (!state || blocked || !['current', 'integrated'].includes(integrated.outcome)) return { integrated }
  const hour = ST.closingOf(S.settings(instance).tasks)
  const cause = ST.due({ now, closing: hour, closedOn: state.closedOn, pendingSince: ST.oldest(state.pending),
    urgent })
  if (!cause) return { integrated }
  if (background && cause !== 'urgent') {
    const ms = ST.jitter({ people: peopleOf(instance), random })
    ST.write({ ...ST.read(treeDir), waiting: new Date(now.getTime() + ms).toISOString() })
    sleep(ms)
    // Mientras esperaba, otro sync de esta máquina pudo hacer el cierre de hoy.
    if (cause === 'hour' && ST.read(treeDir).closedOn === ST.dayOf(now)) {
      return { integrated, cause, skipped: true }
    }
  }
  // Lo de un día anterior que sale antes de la hora no es el cierre de hoy: el de la tarde sale igual.
  const closes = ST.passed(now, hour) ? ST.dayOf(now) : ''
  const reason = cause === 'urgent' ? 'waits' : 'closing'
  return { integrated, cause, published: TP.publishOwn(instance, { reason, closes }) }
}

const what = (cause) => (cause === 'urgent' ? 'lo que otra persona espera' : 'el cierre del día')
const WHY = { earlier: 'hay algo propio sin publicar de un día anterior', hour: 'pasó la hora de cierre',
  urgent: 'una acción humana urgente para otra persona' }

// Lo que `sync` imprime: lo integrado (`integrated`, ya en texto) y el cierre, si tocaba; si no salió, por stderr.
function print({ cause, published, error }, integrated) {
  if (error) {
    console.log(integrated)
    return console.warn(`⚠ no se pudo ver qué publicaría el cierre del día (${error}); lo propio queda en esta máquina`)
  }
  if (!published || published.outcome === 'published') {
    const head = cause === 'urgent' ? what(cause) : 'cierre del día'
    return console.log(published ? `${integrated}\n· ${head} (${WHY[cause]}):\n${TP.report(published)}` : integrated)
  }
  console.log(integrated)
  const kept = published.commit ? `; el commit ${published.commit.slice(0, 8)} queda local y lo lleva el sync `
    + 'siguiente' : ''
  return console.warn(`⚠ ${what(cause)} no salió: ${published.outcome === 'offline' ? 'sin red: ' : ''}`
    + `${published.reason}${kept}`)
}

// Cuándo sale lo que la integración marcó (caso 617): si el cierre acaba de publicar, ya salió con él.
const marked = ({ cause, published }) => (published && published.outcome === 'published' && (published.commit
  || published.pushed) ? `: salieron con ${what(cause)}` : undefined)

module.exports = { closing, print, marked }
