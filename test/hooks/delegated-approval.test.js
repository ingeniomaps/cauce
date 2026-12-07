'use strict'

// Caso 660. Una sesión lanzada por otra (`CAUCE_DELEGATED=1`) no tiene a quién preguntarle, y su bloqueo mandaba a la
// persona a pegar líneas a mano, también lo que el agente corrige solo. Lo que se mide: que le diga a quien la lanzó
// qué agregar, que lo corregible no ofrezca pegar como si hiciera falta una persona, y que del lado de quien la lanzó,
// con diálogo, agregar esas líneas se le pregunte a la persona con un clic.

const { tempRoot } = require('../support/environment')
const { chatSession } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { executeAll } = require('../../engine/hooks/run')
const AP = require('../../engine/hooks/approval')

function instance(prefix) {
  const root = fs.realpathSync(tempRoot(prefix))
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ mode: 'embedded', workspaceRoots: [{ name: 'main', path: '.' }] }))
  return root
}

function delegated(body) {
  const saved = process.env.CAUCE_DELEGATED
  process.env.CAUCE_DELEGATED = '1'
  try { return body() } finally {
    if (saved === undefined) delete process.env.CAUCE_DELEGATED
    else process.env.CAUCE_DELEGATED = saved
  }
}

const PASTED_BY_PERSON = /Esto lo aprueba una persona: que pegue ella/

test('una sesión delegada devuelve el bloqueo a quien la lanzó, con las líneas que ése agrega', () => {
  const root = instance('cauce-660-rol-')
  const file = path.join(root, 'lines', 'pagos', 'app', '.env')
  const approval = path.join(root, 'planning', '.ops-approval')
  const chat = chatSession()
  try {
    // El pedido con que la lanzan entra como un mensaje, y con la variable no cuenta como de la persona.
    const call = chat.says('Sos quien programa la línea pagos.')({ cwd: root, hook_event_name: 'PreToolUse',
      permission_mode: 'acceptEdits' })
    const message = delegated(() => AP.HOW('OPS_SECRETS_READ_OVERRIDE', [file], call))
    assert.match(message, /devolvele el bloqueo a quien te lanzó/)
    assert.ok(message.includes(`tal cual en ${approval} estas líneas:\n  ${file}\n`), message)
    assert.match(message, /herramienta de edición[^]*clic/)
    assert.match(message, /Vos no las escribas/)
    assert.doesNotMatch(message, PASTED_BY_PERSON, 'no manda a la persona a editar un archivo a mano')

    // Lo que el agente corrige solo no se le pasa a una persona como si hiciera falta: la línea queda como salida
    // para cuando no haya otra forma.
    const fixable = delegated(() => AP.HOW('OPS_PLAN_FIRST_OVERRIDE', [file], call, undefined, { fixable: true }))
    assert.match(fixable, /^Esto lo corregís vos[^]*Si no hay forma de hacerlo así, devolvele el bloqueo/)
    assert.doesNotMatch(fixable, PASTED_BY_PERSON)
  } finally { chat.close() }
})

test('sin nadie en la sesión y sin quien la haya lanzado, sigue la línea para la persona', () => {
  const root = instance('cauce-660-solo-')
  const file = path.join(root, 'src', 'x.js')
  assert.match(AP.HOW(null, [file], { cwd: root }), PASTED_BY_PERSON)
  // Y lo corregible no se contradice: primero la corrección, la línea sólo si no hay otra forma.
  const fixable = AP.HOW(null, [file], { cwd: root }, undefined, { fixable: true })
  assert.match(fixable, /^Esto lo corregís vos[^]*Si no hay forma de hacerlo así, lo aprueba una persona: que pegue/)
})

test('quien lanzó la sesión agrega las líneas y, con diálogo, la persona lo aprueba con un clic', () => {
  const root = instance('cauce-660-coord-')
  const file = path.join(root, 'lines', 'pagos', 'app', '.env')
  const approval = path.join(root, 'planning', '.ops-approval')
  const chat = chatSession()
  try {
    const turn = chat.says('coordiná la línea pagos')
    const write = turn({ cwd: root, hook_event_name: 'PreToolUse', permission_mode: 'default', tool_name: 'Edit',
      tool_input: { file_path: approval, old_string: '', new_string: `${file}\n` } })
    assert.throws(() => executeAll(['pre-files'], write),
      (error) => error.ask === true && error.message.includes(`estas líneas:\n  ${file}\n`), 'pregunta con un clic')
  } finally { chat.close() }
})

test('un subagente sin chat también lo devuelve, y lo que la persona negó no se le devuelve a quien lo lanzó', () => {
  const root = instance('cauce-660-sub-')
  const file = path.join(root, 'lines', 'pagos', 'app', '.env')
  const approval = path.join(root, 'planning', '.ops-approval')
  const sub = { cwd: root, hook_event_name: 'PreToolUse', permission_mode: 'default', agent_id: 'a1' }
  const message = AP.HOW(null, [file], sub)
  assert.ok(message.includes(`devolvele el bloqueo a quien te lanzó, que agrega tal cual en ${approval}`), message)

  const chat = chatSession()
  try {
    const denied = AP.HOW(null, [file], chat.says(`no leas ${file}`)({ ...sub }))
    assert.match(denied, /no quedó esperando su confirmación/)
    assert.doesNotMatch(denied, /que agrega tal cual en|acá no hay quien conteste/, 'no le abre otro camino')
  } finally { chat.close() }
})
