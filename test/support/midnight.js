'use strict'

// Las pruebas del cierre del día fijan la hora de cierre en `23:59` («todavía no llegó») o `00:00` («ya pasó») y
// calculan «hoy» y «hace N días» con el reloj real. Cerca de la medianoche las dos cosas se dan vuelta a mitad de una
// prueba (caso 702), así que antes de cada una se espera a salir de esa franja. Saltearlas bajaba la cobertura por
// debajo de su piso cuando un shard caía en ese minuto.

const { beforeEach } = require('node:test')

// Minutos del día, en hora local. Empieza dos minutos antes para que una prueba que arranca justo antes no cruce: la
// más larga de estos archivos tardó 22 s en la puerta, y ninguna de la suite pasó de 34 s (2026-12-10).
const FROM = 23 * 60 + 58
const TO = 1

function nearMidnight(date = new Date()) {
  const minute = date.getHours() * 60 + date.getMinutes()
  return minute >= FROM || minute < TO
}

async function awayFromMidnight() {
  while (nearMidnight()) await new Promise((resolve) => setTimeout(resolve, 1000))
}

beforeEach(awayFromMidnight)

module.exports = { nearMidnight }
