'use strict'

// Un parche de Codex llega a cada guard del proyecto una vez por archivo (caso 584). Qué garantiza y por qué, en
// `callsOf` de `engine/hooks/project-guards.js`.

const { installedProject } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { executeAll } = require('../../engine/hooks/run')

// Anota cada llamada y frena la que nombra `c.md` en `file_path`; el parche entero también lo nombra, en `command`.
const GUARD = `const fs = require('node:fs')
const input = JSON.parse(fs.readFileSync(0, 'utf8'))
const fields = input.tool_input || {}
fs.appendFileSync(process.env.OPS_ROOT + '/seen', JSON.stringify(fields) + '\\n')
if (String(fields.file_path || '').endsWith('notes/c.md')) { process.stderr.write('c.md no se toca'); process.exit(2) }
`

function withGuard(fn, declared = { 'pre-files': ['guards/g.sh'] }) {
  const { target } = installedProject('cauce-guard-patch-')
  fs.mkdirSync(path.join(target, 'guards'))
  fs.writeFileSync(path.join(target, 'guards', 'g.cjs'), GUARD)
  fs.writeFileSync(path.join(target, 'guards', 'g.sh'), '#!/usr/bin/env bash\nexec node "$OPS_ROOT/guards/g.cjs"\n',
    { mode: 0o755 })
  const config = path.join(target, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')),
    guards: declared }))
  process.env.OPS_ROOT = target
  try {
    const seen = () => (fs.existsSync(path.join(target, 'seen'))
      ? fs.readFileSync(path.join(target, 'seen'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [])
    return fn(target, seen)
  } finally { delete process.env.OPS_ROOT }
}

// La forma que manda Codex 0.169.0, medida en el caso 584.
const patch = (root, ...names) => ['*** Begin Patch',
  ...names.flatMap((name) => [`*** Update File: ${path.join(root, 'notes', name)}`, '@@', '-uno', '+dos']),
  '*** End Patch'].join('\n')
const codex = (root, command) => ({ hook_event_name: 'PreToolUse', permission_mode: 'default', cwd: root,
  tool_name: 'apply_patch', tool_input: { command } })

test('un parche de Codex llega al guard una vez por archivo, con su file_path y el parche entero', () => {
  withGuard((root, seen) => {
    const three = patch(root, 'a.md', 'b.md', 'c.md')
    assert.throws(() => executeAll(['pre-files'], codex(root, three)), /\[guards\/g\.sh\] c\.md no se toca/,
      'el tercer archivo del parche frena')
    assert.deepEqual(seen().map((one) => one.file_path), ['a.md', 'b.md', 'c.md'].map((name) => path.join(root,
      'notes', name)))
    assert.ok(seen().every((one) => one.command === three), 'cada llamada trae el parche entero')
  })
})

test('un parche de un archivo y una edición de Claude se juzgan una sola vez, como antes', () => {
  withGuard((root, seen) => {
    assert.doesNotThrow(() => executeAll(['pre-files'], codex(root, patch(root, 'a.md'))))
    const file = path.join(root, 'notes', 'b.md')
    assert.doesNotThrow(() => executeAll(['pre-files'], { hook_event_name: 'PreToolUse', permission_mode: 'default',
      cwd: root, tool_name: 'Edit', tool_input: { file_path: file, old_string: 'uno', new_string: 'dos' } }))
    assert.deepEqual(seen().map((one) => one.file_path), [path.join(root, 'notes', 'a.md'), file])
    assert.equal(seen()[1].command, undefined, 'a una edición que ya trae file_path no se le agrega nada')
    // Un parche sin encabezados: una llamada, sin `file_path`.
    assert.doesNotThrow(() => executeAll(['pre-files'], codex(root, '*** Begin Patch\n*** End Patch')))
    assert.equal(seen().length, 3)
    assert.equal(seen()[2].file_path, undefined)
  })
})

test('lo que no es un parche llega como llegó, aunque nombre una ruta', () => {
  const all = { 'pre-read': ['guards/g.sh'], 'pre-mcp': ['guards/g.sh'], 'pre-shell': ['guards/g.sh'] }
  withGuard((root, seen) => {
    const call = (extra) => ({ hook_event_name: 'PreToolUse', permission_mode: 'default', cwd: root, ...extra })
    const search = { tool_name: 'Grep', tool_input: { pattern: 'x', path: path.join(root, 'notes') } }
    // Un MCP con `input` tampoco es un parche, aunque el texto parezca uno.
    const mcp = { tool_name: 'mcp__s__get_item',
      tool_input: { input: '*** Update File: one.md', path: '/x/notes/a.md' } }
    const bash = { tool_name: 'Bash', tool_input: { command: 'ls' } }
    executeAll(['pre-read'], call(search))
    executeAll(['pre-mcp'], call(mcp))
    process.env.OPS_HOOK_FILE = path.join(root, 'notes', 'c.md')
    try { executeAll(['pre-shell'], call(bash)) } finally { delete process.env.OPS_HOOK_FILE }
    assert.deepEqual(seen(), [search.tool_input, mcp.tool_input, bash.tool_input])
  }, all)
})

test('una ruta relativa del parche llega resuelta, y el mismo aviso se dice una vez', () => {
  const NOTICE = `const fs = require('node:fs')
const fields = JSON.parse(fs.readFileSync(0, 'utf8')).tool_input || {}
fs.appendFileSync(process.env.OPS_ROOT + '/seen', JSON.stringify(fields) + '\\n')
process.stderr.write('ojo con las notas')
`
  withGuard((root, seen) => {
    fs.writeFileSync(path.join(root, 'guards', 'g.cjs'), NOTICE)
    const relative = ['*** Begin Patch', '*** Update File: notes/a.md', '@@', '-uno', '+dos',
      '*** Add File: notes/b.md', '+hola', '*** End Patch'].join('\n')
    const notices = executeAll(['pre-files'], codex(root, relative))
    assert.deepEqual(seen().map((one) => one.file_path), ['a.md', 'b.md'].map((name) => path.join(root, 'notes', name)))
    assert.equal(String(notices).split('ojo con las notas').length - 1, 1, 'dos archivos no son dos avisos')
  })
})
