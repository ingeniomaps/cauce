'use strict'

// En Antigravity la persona confirma o pide en el chat, como en Gemini: el puente registra su mensaje desde
// `PreInvocation` (caso 706). Qué cuenta como mensaje nuevo, en `recordMessage` de `hook.js`.

const { installedProject } = require('../support/environment')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const CHAT = require('../../engine/hooks/chat')
const bridge = require('../../automatization/runners/antigravity/hook')

// Lo que `agy` 1.5.29 le mandó al hook de una sonda el 2026-12-11 (`PreInvocation` y `PreToolUse` de `run_command`),
// con la conversación, las rutas y el texto reemplazados: es la forma que el puente tiene que leer, no la documentada.
const SHAPE = require('../support/fixtures/agy-1.5.29-hooks.json')

let conversations = 0
const conversation = () => `agy-706-${process.pid}-${conversations += 1}`

function payload(event, workspace, conv, text, { command = '', root = conv, invocation = 0 } = {}) {
  const shape = structuredClone(SHAPE[event])
  const call = { ...shape, conversationId: conv, rootConversationId: root, cwd: workspace, workspacePaths: [workspace],
    lastUserInput: text }
  if (event === 'PreInvocation') return { ...call, invocationNum: invocation }
  return { ...call, toolCall: { ...shape.toolCall, args: { ...shape.toolCall.args, CommandLine: command } } }
}

// El puente instalado, lanzado como lo lanza `agy`.
function agy(workspace, env) {
  const hook = path.join(workspace, '.agents', 'plugins', 'cauce', 'hook.js')
  const run = (event, input) => spawnSync(process.execPath, [hook, event],
    { cwd: workspace, encoding: 'utf8', env, input: JSON.stringify(input) }).stdout.trim()
  return {
    says: (conv, text, options) => run('pre-invocation', payload('PreInvocation', workspace, conv, text, options)),
    runs: (conv, text, command, options) => JSON.parse(run('pre-shell',
      payload('PreToolUse', workspace, conv, text, { ...options, command }))),
  }
}

function installed(prefix) {
  const project = installedProject(prefix, 'antigravity')
  const env = { ...project.env }
  delete env.CI
  return { ...project, agent: agy(project.workspace, env) }
}

const PUSH = 'git push origin feat/x'

test('en Antigravity lo que la persona pide o confirma en el chat pasa', () => {
  const { agent } = installed('cauce-agy-chat-')

  const ordered = conversation()
  agent.says(ordered, 'subí feat/x a origin')
  assert.deepEqual(agent.runs(ordered, 'subí feat/x a origin', PUSH), { decision: 'allow' })

  // La reproducción del caso: frena, ella contesta y ese freno se va. Lo que sigue frenando es otro guard: `git clean`
  // borraría lo que Cauce entregó, como en el control de Gemini.
  const cleaned = conversation()
  const CLEAN = /'git clean -f' borra archivos sin seguimiento/
  agent.says(cleaned, 'dale con git clean -fd')
  const stopped = agent.runs(cleaned, 'dale con git clean -fd', 'git clean -fd')
  assert.equal(stopped.decision, 'deny')
  assert.match(stopped.reason, CLEAN)
  assert.match(stopped.reason, /pedile que lo confirme con sus palabras/)
  agent.says(cleaned, 'dale')
  assert.doesNotMatch(agent.runs(cleaned, 'dale', 'git clean -fd').reason, CLEAN)

  // Dos mensajes iguales seguidos son dos: el segundo «dale» confirma lo que el primero no pidió.
  const twice = conversation()
  agent.says(twice, 'dale')
  assert.equal(agent.runs(twice, 'dale', PUSH).decision, 'deny')
  agent.says(twice, 'dale')
  assert.deepEqual(agent.runs(twice, 'dale', PUSH), { decision: 'allow' })
})

test('en Antigravity no cuenta como mensaje lo que ella no escribió en ese momento', () => {
  const { agent, target } = installed('cauce-agy-chat-no-')

  // Una continuación del mismo turno (invocationNum 1, o la que pide `Stop`) repite su último mensaje.
  const continued = conversation()
  agent.says(continued, 'corré el push de la rama')
  assert.equal(agent.runs(continued, 'corré el push de la rama', PUSH).decision, 'deny')
  agent.says(continued, 'corré el push de la rama', { invocation: 1 })
  assert.equal(agent.runs(continued, 'corré el push de la rama', PUSH).decision, 'deny')

  // Una conversación que no es la raíz la abrió el agente.
  const sub = conversation()
  agent.says(sub, 'subí feat/x a origin', { root: conversation() })
  assert.equal(agent.runs(sub, 'subí feat/x a origin', PUSH, { root: 'otra' }).decision, 'deny')

  // El `lastUserInput` de una herramienta no registra: sin `PreInvocation` no hay a quién preguntarle, y el freno no
  // ofrece el chat.
  const unheard = conversation()
  const alone = agent.runs(unheard, 'subí feat/x a origin', PUSH)
  assert.equal(alone.decision, 'deny')
  assert.doesNotMatch(alone.reason, /Lo destraba una persona en el chat/)
  assert.match(alone.reason, /No hay una persona en esta sesión que lo conteste/)
  assert.match(alone.reason, /Lo aprueba una persona: que pegue ella tal cual/)

  // Con la línea pegada, la raíz publica y la hija no: va como un subagente, que no publica con ningún permiso (R10).
  const line = alone.reason.match(/estas líneas:\n {2}(push [^\n]+)\n/)[1]
  fs.writeFileSync(path.join(target, 'planning', '.ops-approval'), `${line}\n`)
  assert.deepEqual(agent.runs(conversation(), 'seguí', PUSH), { decision: 'allow' })
  const child = agent.runs(conversation(), 'seguí', PUSH, { root: 'otra' })
  assert.equal(child.decision, 'deny')
  assert.match(child.reason, /'git push' desde un subagente no se publica, con ningún permiso/)
})

test('recordMessage registra sólo el primer PreInvocation de la conversación raíz y en su proyecto', () => {
  const { workspace, target } = installedProject('cauce-agy-record-', 'antigravity')
  const marks = { dir: 'ops/', root: target, plugin: path.join(workspace, 'no-existe') }
  const ci = process.env.CI
  const ops = process.env.OPS_ROOT
  delete process.env.CI
  try {
    const recorded = (input) => {
      bridge.recordMessage(input, marks)
      try { return JSON.parse(fs.readFileSync(CHAT.recordPath(input.conversationId), 'utf8')) } catch { return null }
    }
    const conv = conversation()
    assert.equal(recorded(payload('PreInvocation', workspace, conv, 'hola', { invocation: 1 })), null)
    assert.equal(recorded(payload('PreInvocation', workspace, conv, 'hola', { root: 'otra' })), null)
    // Sin `rootConversationId` no se sabe si es la raíz, y no registra: agy 1.5.29 lo manda siempre.
    const rootless = { ...payload('PreInvocation', workspace, conv, 'hola'), rootConversationId: undefined }
    assert.equal(recorded(rootless), null)
    assert.equal(recorded(payload('PreInvocation', path.dirname(workspace), conv, 'hola')), null)
    assert.equal(recorded({ ...payload('PreInvocation', workspace, conv, ''), lastUserInput: undefined }), null)
    // En sidecar la raíz no sale de `cwd`: la pone el puente.
    const { text, root } = recorded(payload('PreInvocation', workspace, conv, 'hola'))
    assert.deepEqual({ text, root }, { text: 'hola', root: target })
  } finally {
    if (ci === undefined) delete process.env.CI
    else process.env.CI = ci
    if (ops === undefined) delete process.env.OPS_ROOT
    else process.env.OPS_ROOT = ops
  }
})

// Una conversación hija nunca registra mensaje: sin `agent_id`, cada freno le pedía a la persona abrir sesión nueva.
test('la llamada de una conversación hija va como la de un subagente', () => {
  const { target } = installedProject('cauce-agy-child-', 'antigravity')
  const { unrecordedNote } = require('../../engine/hooks/unrecorded')
  const ci = process.env.CI
  delete process.env.CI
  try {
    const call = (root) => bridge.normalize({ conversationId: conversation(), rootConversationId: root,
      toolCall: { args: { CommandLine: 'ls' } } }, target)
    const child = call('otra')
    assert.equal(child.agent_id, child.session_id)
    assert.equal(unrecordedNote(child), '')
    const own = call(undefined)
    assert.equal('agent_id' in own, false)
    assert.notEqual(unrecordedNote(own), '')
  } finally {
    if (ci === undefined) delete process.env.CI
    else process.env.CI = ci
  }
})
