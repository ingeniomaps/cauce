'use strict'

// Lo que la persona nombra en el chat no aprueba todo lo que se llame igual (caso 447). Desde el 658 nombrarlo no
// aprueba ninguna línea: se confirman viéndolas, cada una con su lugar.

const { blocked, chatSession, messageOf, sidecar } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { execute, executeAll } = require('../../engine/hooks/run')

const UNCONFIRMED = /no las confirmó/

test('un archivo nombrado por su nombre no se aprueba en ningún repositorio hasta confirmarlo viéndolo', () => {
  const ws = sidecar('ops-approval-chat-name-')
  const chat = chatSession()
  const approval = path.join(ws.ops, 'planning', '.ops-approval')
  const writes = (content) => ({ cwd: ws.workspace, tool_input: { file_path: approval, content } })
  const api = path.join(ws.repos.api, 'package.json')
  const web = path.join(ws.repos.web, 'package.json')
  try {
    // Sin compartir sesión, por lo mismo que en `chat.test.js`.
    for (const said of ['agregá package.json a .ops-approval', 'agregá api/package.json a .ops-approval',
      `agregá ${api} a .ops-approval`]) {
      const alone = chatSession()
      try { blocked('workspace-boundary', alone.says(said)(writes(`${api}\n`)), UNCONFIRMED) } finally { alone.close() }
    }
    // El bloqueo muestra cada una con su lugar, que es lo que el «dale» va a aprobar.
    const bare = chat.says('agregá package.json a .ops-approval')
    const both = messageOf('workspace-boundary', bare(writes(`${api}\n${web}\n`)))
    assert.ok(both.includes(`  ${api}\n`) && both.includes(`  ${web}\n`), both)
    assert.doesNotThrow(() => execute('workspace-boundary', chat.says('dale, las dos')(writes(`${api}\n${web}\n`))))
    // Un comando con su lugar es igual: «git clean -fd» se lee igual en cualquier repositorio (caso 446).
    const lines = `git clean -fd @ ${ws.repos.api}\ngit clean -fd @ ${ws.repos.web}\n`
    blocked('workspace-boundary', chat.says('agregá git clean -fd a .ops-approval, para api')(writes(lines)),
      new RegExp(`\n {2}git clean -fd @ ${ws.repos.web}\n`))
  } finally {
    chat.close()
    ws.restore()
  }
})

// Con el diálogo de Claude Code a mano no se espera un «sí» por chat: se pregunta ahí, mostrando las rutas.
test('con el diálogo nativo, las rutas se preguntan en el diálogo, cada una con su lugar', () => {
  const ws = sidecar('ops-approval-chat-native-')
  const chat = chatSession()
  const approval = path.join(ws.ops, 'planning', '.ops-approval')
  const api = path.join(ws.repos.api, 'package.json')
  const web = path.join(ws.repos.web, 'package.json')
  fs.writeFileSync(web, '{}\n')
  try {
    const bare = chat.says('agregá package.json a .ops-approval')
    const input = bare({ hook_event_name: 'PreToolUse', permission_mode: 'default', cwd: ws.workspace,
      tool_input: { file_path: approval, content: `${api}\n` } })
    let asked = null
    try { executeAll(['workspace-boundary'], input) } catch (error) { asked = error }
    assert.ok(asked && asked.ask, `no pidió el diálogo: ${asked && asked.message}`)
    assert.ok(asked.message.includes(`  ${api}\n`), asked.message)
  } finally {
    chat.close()
    ws.restore()
  }
})
