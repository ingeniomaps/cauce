'use strict'

// Cuántas vueltas da `ops work` en un encendido: `work.rounds` de `ops.config.json`, o el número de siempre. Lo leen
// quien lo valida, quien lo corre y el guard que pregunta si un agente lo sube.

// Cada vuelta lanza un runner, y una cola que no se vacía por un defecto no debería gastar el día entero antes de que
// alguien lo mire. Se puede cambiar y no apagar (caso 778): sin tope de tokens ni de corridas por día, nada más
// corta un ida y vuelta entre construcción y revisión.
const ROUNDS = 20

const validRounds = (value) => Number.isInteger(value) && value > 0
const roundsOf = (work) => (work.rounds === undefined ? ROUNDS : work.rounds)

module.exports = { roundsOf, validRounds }
