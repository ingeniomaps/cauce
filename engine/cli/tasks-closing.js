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
const UK = require('./tasks-upkeep')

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
  closed.badClosing = ST.badClosing(S.settings(instance).tasks)
  if (!options.background) return closed
  const { tree } = V.of(path.join(instance, 'planning'))
  if (tree && tree.mounted) {
    const treeDir = fs.realpathSync(tree.dir)
    // Sin integrar no se sabe qué saldría; sí si la hora del cierre de hoy ya pasó sin que saliera (caso 642).
    const now = options.now || new Date()
    closed.missed = !closed.error && !['current', 'integrated'].includes(closed.integrated.outcome)
      && ST.passed(now, ST.closingOf(S.settings(instance).tasks)) && ST.read(treeDir).closedOn !== ST.dayOf(now)
    // Lo que el remoto todavía no tiene se sabe sin red: una `urgent` que no salió se dice antes de la hora (caso 712).
    const waiting = ST.urgentWaiting(treeDir, tree.me)
    closed.urgentWaiting = waiting.length
    ST.settleBackground(treeDir, closed, PACE.warning(closed.published && closed.published.pace))
    ST.pruneTried(treeDir, waiting)
  }
  return closed
}

function decide(instance, { background = false, now = new Date(), random = Math.random, sleep = pause } = {}) {
  let state = null
  let treeDir = ''
  let blocked = false
  let urgent = false
  let error = ''
  let upkept = null
  const hour = ST.closingOf(S.settings(instance).tasks)
  const integrated = S.integrate(instance, { announce: false, then: (result) => {
    // Lo que falle acá no puede dejar a `sync` con una traza: la integración ya salió.
    try {
      // Antes de ver qué se publica, para que lo renovado y lo archivado salgan con lo que salga (casos 618 y 624).
      try { upkept = UK.upkeep(instance, { now, closing: hour }) } catch (fault) { upkept = { error: fault.message } }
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
  if (error) return { integrated, error, upkept }
  if (!state || blocked || !['current', 'integrated'].includes(integrated.outcome)) return { integrated, upkept }
  const cause = ST.due({ now, closing: hour, closedOn: state.closedOn, pendingSince: ST.oldest(state.pending),
    urgent })
  if (!cause) return { integrated, upkept }
  if (background && cause !== 'urgent') {
    const ms = ST.jitter({ people: peopleOf(instance), random })
    ST.write({ ...ST.read(treeDir), waiting: new Date(now.getTime() + ms).toISOString() })
    sleep(ms)
    // Mientras esperaba, otro sync de esta máquina pudo hacer el cierre de hoy.
    if (cause === 'hour' && ST.read(treeDir).closedOn === ST.dayOf(now)) {
      return { integrated, cause, skipped: true, upkept }
    }
  }
  // Lo de un día anterior que sale antes de la hora no es el cierre de hoy: el de la tarde sale igual.
  const closes = ST.passed(now, hour) ? ST.dayOf(now) : ''
  const reason = cause === 'urgent' ? 'waits' : 'closing'
  return { integrated, cause, published: TP.publishOwn(instance, { reason, closes }), upkept }
}

const what = (cause) => (cause === 'urgent' ? 'lo que otra persona espera' : 'el cierre del día')
const WHY = { earlier: 'hay algo propio sin publicar de un día anterior', hour: 'pasó la hora de cierre',
  urgent: 'una acción humana urgente para otra persona' }

// Lo que `sync` imprime: lo integrado (`integrated`, ya en texto), lo que renovó o archivó el cierre (casos 618 y 624)
// y el cierre, si tocaba; si no salió, por stderr.
function print({ cause, published, error, upkept, badClosing }, done) {
  if (badClosing) console.warn(`⚠ tasks.closing de ops.config.json no es una hora HH:MM: el cierre del día es a las ${
    ST.closingOf(null)}`)
  if (upkept && upkept.error) console.warn(`⚠ no se pudo renovar ni archivar lo propio del día (${upkept.error})`)
  const integrated = [done, ...UK.report(upkept && !upkept.error ? upkept : null)].join('\n')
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
