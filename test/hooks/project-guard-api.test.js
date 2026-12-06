'use strict'

// Caso 575: un guard del proyecto escrito tal como lo enseña el encabezado de `engine/hooks/project-guards.js` frena, y
// el «sí» de la persona lo destraba. Dos veces el texto prometió una aprobación que el motor no daba; esto la corre.

const { installedProject } = require('../support/environment')
const { chatSession } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { executeAll } = require('../../engine/hooks/run')

// El guard de la documentación, en ESM y cargando el motor como dice el encabezado.
const GUARD = `import fs from 'node:fs'
const input = JSON.parse(fs.readFileSync(0, 'utf8'))
const A = (await import('@ingeniomaps/cauce/engine/hooks/approval.js')).default
const C = (await import('@ingeniomaps/cauce/engine/hooks/chat.js')).default
if (!C.unauthorizedNow(input, ['ls']).length) process.exit(0)
process.stderr.write(A.HOW(null, ['ls'], input, [], { turn: true, unpasteable: 'este guard lo aprueba por el chat.' }))
process.exit(2)
`

test('un guard escrito como dice el contrato frena y lo destraba el «sí» de la persona', () => {
  const { target } = installedProject('cauce-guard-api-')
  fs.mkdirSync(path.join(target, 'guards'))
  fs.writeFileSync(path.join(target, 'guards', 'g.mjs'), GUARD)
  fs.writeFileSync(path.join(target, 'guards', 'g.sh'), '#!/usr/bin/env bash\nexec node "$OPS_ROOT/guards/g.mjs"\n',
    { mode: 0o755 })
  const config = path.join(target, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')),
    guards: { 'pre-shell': ['guards/g.sh'] } }))
  const chat = chatSession()
  const call = (said) => ({ hook_event_name: 'PreToolUse', permission_mode: 'auto',
    ...chat.says(said)({ cwd: target, tool_input: { command: 'ls' } }) })
  process.env.OPS_ROOT = target
  try {
    let message = ''
    try { executeAll(['pre-shell'], call('revisá el repo')) } catch (error) { message = String(error.message) }
    assert.match(message, /\[guards\/g\.sh\]/, 'el primer intento frena')
    assert.doesNotMatch(message, /\.ops-approval/, 'no ofrece una salida que este guard no lee')
    assert.match(message, /vale para este turno/, '`unauthorizedNow` no hereda, y el texto lo dice')
    assert.doesNotMatch(message, /expansión del shell/, 'la razón es la del guard')
    assert.doesNotThrow(() => executeAll(['pre-shell'], call('dale')))
    assert.throws(() => executeAll(['pre-shell'], call('seguí con lo otro')), /\[guards\/g\.sh\]/,
      'en el mensaje siguiente vuelve a preguntar')
  } finally {
    chat.close()
    delete process.env.OPS_ROOT
  }
})
