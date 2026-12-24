'use strict'

// Cuánto dura un «sí» que todavía no se usó (caso 763), y a qué turno pertenece un mensaje que entra por la cola
// (caso 764).

const { blocked, chatSession, pushRoot } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { execute } = require('../../engine/hooks/run')
const { DIR } = require('../../engine/hooks/chat')

// La llamada que hace el agente bajo un mensaje: el mismo push a una rama de trabajo, sin `allowPush`.
const pushes = (root) => (said) => said({ cwd: root, tool_input: { command: 'git push origin feat/x' } })
const passes = (input) => assert.doesNotThrow(() => execute('destructive', input))

test('el sí que el agente no llegó a usar vale también en el mensaje siguiente, y sólo en ése', () => {
  const root = pushRoot('ops-chat-arrastre-')
  const push = pushes(root)
  const chat = chatSession()
  try {
    blocked('destructive', push(chat.says('subí la rama')), /publica cambios/)
    chat.says('dale')
    // La persona corrige su sí antes de que el agente reintente: el reintento va bajo el segundo mensaje.
    passes(push(chat.says('dale, subila')))
    // Un aviso del runner en texto plano entra como mensaje de ella, y tampoco se lleva el sí.
    blocked('destructive', push(chat.says('ahora la otra')), /publica cambios/)
    chat.says('si')
    passes(push(chat.says('Your claude.ai usage limit has reset. Continue the task')))
    // Una notificación de una tarea de fondo en el medio no la escribe ella y no cuenta como su mensaje siguiente.
    blocked('destructive', push(chat.says('y la tercera')), /publica cambios/)
    chat.says('dale')
    chat.says('<task-notification>\nterminó\n</task-notification>')
    passes(push(chat.says('dale, subila')))
    // Un mensaje y nada más: sin usarse, al segundo mensaje ya no está.
    blocked('destructive', push(chat.says('subila de nuevo')), /publica cambios/)
    chat.says('dale')
    chat.says('ok')
    blocked('destructive', push(chat.says('listo, seguí')), /publica cambios/)
  } finally { chat.close() }
})

test('el sí ya usado no pasa al mensaje siguiente, y el que lo niega o frena se lo lleva', () => {
  const root = pushRoot('ops-chat-arrastre-usado-')
  const push = pushes(root)
  const chat = chatSession()
  try {
    blocked('destructive', push(chat.says('subí la rama')), /publica cambios/)
    passes(push(chat.says('dale')))
    // Publicar se confirma cada vez (R10): el sí que ya pasó no vuelve a pasar en el mensaje que sigue.
    blocked('destructive', push(chat.says('gracias, ahora mirá los logs')), /publica cambios/)
    // Tampoco si una notificación se mete entre el uso y el mensaje siguiente.
    assert.doesNotThrow(() => execute('destructive', push(chat.says('dale'))))
    chat.says('<task-notification>\nterminó\n</task-notification>')
    blocked('destructive', push(chat.says('seguí')), /publica cambios/)
    for (const second of ['no, mejor no', 'pará', '¿seguro?']) {
      chat.says('dale')
      blocked('destructive', push(chat.says(second)), /publica cambios/, second)
    }
    // Lo que gasta un subagente lo cubre `line-scope.test.js`: un subagente no publica con ningún permiso.
  } finally { chat.close() }
  // Lo que pasó por orden también se gasta, aunque el mismo mensaje contestara el bloqueo.
  const ordered = chatSession()
  try {
    blocked('destructive', push(ordered.says('subí la rama')), /publica cambios/)
    passes(push(ordered.says('dale, subí feat/x a origin')))
    blocked('destructive', push(ordered.says('ok gracias')), /publica cambios/)
  } finally { ordered.close() }
})

// Una sesión donde la prueba elige el id de cada mensaje: así se escribe uno que entra por la cola.
function queueSession(name) {
  const session = `prueba-${name}-${process.pid}`
  const ci = process.env.CI
  delete process.env.CI
  return {
    says(prompt_id, prompt) {
      execute('chat', { session_id: session, prompt_id, prompt })
      return (extra) => ({ session_id: session, prompt_id, ...extra })
    },
    turn: (prompt_id) => (extra) => ({ session_id: session, prompt_id, ...extra }),
    close() {
      fs.rmSync(path.join(DIR, `${session}.json`), { force: true })
      if (ci !== undefined) process.env.CI = ci
    },
  }
}

test('un mensaje que entra por la cola con el id del turno anterior vale para el turno que lo contesta', () => {
  const push = pushes(pushRoot('ops-chat-cola-'))
  const { says, turn, close } = queueSession('cola')
  try {
    blocked('destructive', push(says('m1', 'subí la rama')), /publica cambios/)
    // El sí se escribió mientras el turno m1 cerraba: Claude Code lo anota con m1 y lo contesta bajo m2.
    says('m1', 'dale')
    passes(push(turn('m2')))
    // Dos seguidos en la cola, también.
    blocked('destructive', push(says('m3', 'subí la otra')), /publica cambios/)
    says('m3', 'si')
    says('m3', 'si, dale')
    passes(push(turn('m4')))
    // El turno viejo no lo lee como suyo: un pedido que entra por la cola no le ordena nada a m5.
    blocked('destructive', push(says('m5', 'mirá los logs')), /publica cambios/)
    says('m5', `subí feat/x a origin`)
    blocked('destructive', push(turn('m5')), /publica cambios/)
    // El primer turno que lo lee se lo queda: un turno posterior sin mensaje nuevo no lo toma como suyo.
    passes(push(turn('m8')))
    blocked('destructive', push(turn('m9')), /publica cambios/)
    // El mismo mensaje anotado dos veces no es un mensaje en cola, y sigue atado a su turno.
    says('m6', `subí feat/x a origin`)
    says('m6', `subí feat/x a origin`)
    passes(push(turn('m6')))
    blocked('destructive', push(turn('m7')), /publica cambios/)
  } finally { close() }
})

// Lo que pasó deja de esperar respuesta: si no, el mensaje siguiente lo volvía a aprobar (184) y salían dos pushes.
test('un push que pasó por el arrastre no queda esperando para el mensaje siguiente', () => {
  const push = pushes(pushRoot('ops-chat-cola-doble-'))
  const { says, turn, close } = queueSession('cola-doble')
  try {
    blocked('destructive', push(says('m1', 'subí la rama')), /publica cambios/)
    says('m2', 'dale')
    says('m2', 'dale, subila')
    blocked('destructive', push(turn('m2')), /publica cambios/)
    passes(push(turn('m3')))
    blocked('destructive', push(says('m4', 'gracias, nada más')), /publica cambios/)
  } finally { close() }
})
