'use strict'

// Días y esperas que el motor repite, sin depender de ningún otro módulo suyo.

// Días enteros entre dos fechas AAAA-MM-DD, contados en UTC para que un cambio de horario no corra uno.
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`))
  / 86400000)

// El día local de `date`, AAAA-MM-DD: el cierre del día es a la hora local de cada máquina (plan de equipos grandes,
// sección 8).
const dayOf = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part) => String(part).padStart(2, '0')).join('-')

// Una espera sincrónica, para reintentar sin volver al bucle de eventos.
const pause = (millis) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, millis)

module.exports = { daysBetween, dayOf, pause }
