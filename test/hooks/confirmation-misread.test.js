'use strict'

// Caso 631. Un sí que trae un «no» o una pregunta sobre otra cosa no aprueba lo frenado, y eso no cambia: ninguna
// lectura por posición lo separa de un no de verdad (medido en el caso). Lo que cambia es que el bloqueo siguiente
// lo dice, en vez de repetir que un sí pasa.
//
// Los `rm` sólo se le muestran al guard, que no los corre: la carpeta de afuera es un nombre que no existe, como en
// `removal-boundary.test.js`.

const { tempRoot } = require('../support/environment')
const { chatSession, messageOf } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { execute } = require('../../engine/hooks/run')
const { refuses } = require('../../engine/hooks/chat')
const AP = require('../../engine/hooks/approval')

const OUT = path.join(os.homedir(), 'fuera-de-las-raices')
const MISREAD = /ya contestó este bloqueo, pero el guard no tomó su respuesta como un sí/

function project(name) {
  const root = path.join(tempRoot(name), 'repo')
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.mkdirSync(path.join(root, 'service'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ workspaceRoots: [{ name: 'service', path: 'service' }] }))
  return (command) => ({ cwd: root, tool_input: { command } })
}

// Lo frenado queda pendiente, y la respuesta es la del mensaje que se pasa.
function answered(name, reply) {
  const shell = project(name)
  const chat = chatSession()
  const rm = shell(`rm -rf ${OUT}/cache`)
  const first = messageOf('shell-boundary', chat.says('liberá espacio en disco')(rm))
  return { chat, rm, shell, first, retry: chat.says(reply) }
}

test('un sí con una negación sobre otra cosa no aprueba, y el reintento dice por qué', () => {
  const { chat, rm, first, retry } = answered('ops-631-negacion-', 'dale, borralo y no te olvides del log')
  try {
    assert.doesNotMatch(first, MISREAD, 'el primer bloqueo no tiene respuesta que explicar')
    const message = messageOf('shell-boundary', retry(rm))
    assert.match(message, MISREAD)
    assert.match(message, /leyó la negación «no»/)
    assert.match(message, /si dudaba o se negaba, no reintentes/)
    // Un subagente no habla con ella: el aviso va para que lo pase a quien lo lanzó, no para que le pregunte.
    const delegated = messageOf('shell-boundary', { ...retry(rm), agent_id: 'sub' })
    assert.match(delegated, MISREAD)
    assert.match(delegated, /Pasáselo así a quien te lanzó/)
    assert.doesNotMatch(delegated, /decíselo y que lo confirme/)
    // Lo pendiente sigue ahí: un sí sin negación lo aprueba, como siempre.
    assert.doesNotThrow(() => execute('shell-boundary', chat.says('sí')(rm)))
  } finally { chat.close() }
})

test('en lo que el agente corrige solo, el aviso dice qué leyó y no le manda preguntar', () => {
  const chat = chatSession()
  try {
    AP.HOW(null, ['x'], chat.says('hacé lo tuyo')({}), ['x'], { fixable: true })
    const reply = chat.says('dale, y no te olvides del log')
    for (const input of [reply({}), { ...reply({}), agent_id: 'sub' }]) {
      const message = AP.HOW(null, ['x'], input, ['x'], { fixable: true })
      assert.match(message, MISREAD)
      assert.match(message, /Esto lo corregís vos/)
      assert.doesNotMatch(message, /decíselo y que lo confirme|Pasáselo así/)
    }
  } finally { chat.close() }
})

test('con el diálogo de Claude Code no hay aviso: lo frenado se lo pregunta el diálogo, no el chat', () => {
  const chat = chatSession()
  try {
    // El bloqueo del subagente no abre diálogo, así que deja el ítem pendiente para el chat.
    AP.HOW(null, ['x'], { ...chat.says('hacé lo tuyo')({}), agent_id: 'sub' }, ['x'])
    const reply = chat.says('dale, y no te olvides del log')({})
    const message = AP.HOW(null, ['x'], { ...reply, hook_event_name: 'PreToolUse', permission_mode: 'default' }, ['x'])
    assert.match(message, /diálogo de confirmación/)
    assert.doesNotMatch(message, MISREAD)
  } finally { chat.close() }
})

test('la pregunta sobre otra cosa también se nombra', () => {
  const { chat, rm, retry } = answered('ops-631-pregunta-', 'borralo. ¿Y el log?')
  try {
    assert.match(messageOf('shell-boundary', retry(rm)), /leyó una pregunta/)
  } finally { chat.close() }
})

test('un no de verdad sigue diciendo que no se reintente, sin el aviso', () => {
  const { chat, rm, retry } = answered('ops-631-no-', 'no lo borres')
  try {
    const message = messageOf('shell-boundary', retry(rm))
    assert.match(message, /no quedó esperando su confirmación/)
    assert.doesNotMatch(message, MISREAD)
  } finally { chat.close() }
})

test('el aviso es de lo que estaba pendiente y dura hasta el próximo mensaje de la persona', () => {
  const { chat, rm, shell, retry } = answered('ops-631-alcance-', 'dale, y no te olvides del log')
  try {
    assert.doesNotMatch(messageOf('shell-boundary', retry(shell(`rm -rf ${OUT}/otra`))), MISREAD,
      'otra ruta no estaba esperando esa respuesta')
    // Un aviso del runner en el medio no se lo lleva: lo leyó la persona, no el aviso.
    const relayed = chat.says('<task-notification>terminó</task-notification>')
    assert.match(messageOf('shell-boundary', relayed(rm)), MISREAD)
    // Y el mensaje siguiente de ella sí: lo que se lee es su respuesta nueva, que esta vez aprueba.
    const yes = chat.says('mirá el log primero')
    assert.doesNotThrow(() => execute('shell-boundary', yes(rm)))
    const fresh = messageOf('shell-boundary', yes(shell(`rm -rf ${OUT}/nueva`)))
    assert.match(fresh, /fuera de las raíces/)
    assert.doesNotMatch(fresh, MISREAD)
    // El mismo ítem en un turno nuevo vuelve a frenar —la confirmación de este guard vale el turno—, y ella todavía
    // no contestó ese bloqueo: el aviso de antes ya no es cierto.
    const later = messageOf('shell-boundary', chat.says('ahora otra cosa')(rm))
    assert.match(later, /fuera de las raíces/)
    assert.doesNotMatch(later, MISREAD)
  } finally { chat.close() }
})

test('la lectura de la negativa no se afloja: lo que niega o duda sigue sin aprobar', () => {
  for (const message of ['no lo abras', 'mejor no', 'dale, mejor no', 'sí, no, mejor no', 'listo, ¿o mejor no?',
    'dale. No, esperá', '¿para qué sirve eso?', 'ok pero todavía no', 'abrilo... no, mejor no',
    'dale. ¿Seguro que está bien?', 'borralo. Y el log?', 'pará', 'esperá, dale']) {
    assert.ok(refuses(message), message)
  }
  assert.ok(!refuses('dale'))
  assert.ok(!refuses('listo, borralo'))
})

// Caso 658. Una lectura de credencial queda esperando como lectura, y el aviso tiene que reconocerla igual.
test('el aviso sale también en una lectura de credencial frenada', () => {
  const root = path.join(tempRoot('ops-631-lectura-'), 'repo')
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ workspaceRoots: [{ name: 'r', path: '.' }] }))
  const read = { cwd: root, tool_input: { file_path: path.join(root, '.npmrc') } }
  const chat = chatSession()
  try {
    messageOf('secrets-read', chat.says('revisá el registro')(read))
    assert.match(messageOf('secrets-read', chat.says('¿para qué lo necesitás?')(read)), MISREAD)
  } finally { chat.close() }
})
