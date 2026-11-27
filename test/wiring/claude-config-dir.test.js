'use strict'

// Caso 572: con `CLAUDE_CONFIG_DIR`, Claude Code guarda transcripciones, planes y el `CLAUDE.md` del usuario en esa
// carpeta y no en `~/.claude`. Cada prueba pone lo de Claude sólo bajo la variable, con un `HOME` que no lo tiene.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { outsideTempRoot, tempRoot, run } = require('../support/environment')
const { blocked } = require('../support/hooks-harness')
const { execute } = require('../../engine/hooks/run')
const SL = require('../../engine/automation/session-load')

const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }

function withConfigDir(dir, body) {
  const before = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = dir
  try { return body() } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = before
  }
}

test('review-read encuentra la transcripción bajo CLAUDE_CONFIG_DIR', () => {
  const base = tempRoot('cauce-config-dir-review-')
  const repo = path.join(base, 'repo')
  write(path.join(repo, 'a.ts'), 'x\n')
  const config = path.join(base, 'config')
  const flow = path.join(config, 'projects', '-repo', 's1', 'subagents', 'workflows', 'wf1')
  write(path.join(flow, 'journal.jsonl'), '{"label":"review","agentId":"r1"}\n')
  const use = { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: path.join(repo, 'a.ts') } }
  write(path.join(flow, 'agent-r1.jsonl'), `${JSON.stringify({ message: { content: [use] } })}\n`
    + `${JSON.stringify({ message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x' }] } })}\n`)
  const empty = path.join(base, 'home')
  fs.mkdirSync(empty)
  const result = run(['review-read', repo, '--files', 'a.ts', '--session', 's1'], undefined,
    { HOME: empty, CLAUDE_CONFIG_DIR: config })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).read, { 'a.ts': 'read' })
})

test('el plan del modo plan bajo CLAUDE_CONFIG_DIR no es una escritura fuera de las raíces', () => {
  const root = outsideTempRoot('cauce-config-dir-plan-')
  fs.mkdirSync(path.join(root, 'planning'))
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ workspaceRoots: [{ name: 'main', path: '.' }] }))
  const config = path.join(outsideTempRoot('cauce-config-dir-'), 'perfil')
  const write = (file) => ({ cwd: root, tool_input: { file_path: file } })
  withConfigDir(config, () => {
    assert.doesNotThrow(() => execute('workspace-boundary', write(path.join(config, 'plans', 'un-plan.md'))))
    blocked('workspace-boundary', write(path.join(config, 'settings.json')), /fuera de las raíces/)
  })
})

test('la carga de una sesión cuenta el CLAUDE.md del usuario bajo CLAUDE_CONFIG_DIR como suyo', () => {
  const base = tempRoot('cauce-config-dir-load-')
  const home = path.join(base, 'home')
  const config = path.join(base, 'perfil')
  write(path.join(config, 'CLAUDE.md'), `REGLAS-DEL-USUARIO ${'u'.repeat(40)}\n`)
  write(path.join(config, 'rules', 'una.md'), '# Una\n')
  const dir = path.join(base, 'proyecto')
  fs.mkdirSync(dir, { recursive: true })
  const files = withConfigDir(config, () => SL.loadedFiles(dir, { home }))
  const user = files.filter((one) => one.user).map((one) => path.relative(base, one.file)).sort()
  assert.deepEqual(user, [path.join('perfil', 'CLAUDE.md'), path.join('perfil', 'rules', 'una.md')])
})

// Como en la única máquina conocida que usa la variable: el `CLAUDE.md` del perfil es un enlace al de `~/.claude`.
test('con CLAUDE_CONFIG_DIR, un CLAUDE.md enlazado al de ~/.claude sigue siendo del usuario', () => {
  const base = tempRoot('cauce-config-dir-link-')
  const home = path.join(base, 'home')
  write(path.join(home, '.claude', 'CLAUDE.md'), `REGLAS-DEL-USUARIO ${'u'.repeat(40)}\n`)
  fs.mkdirSync(path.join(base, 'perfil'))
  fs.symlinkSync(path.join(home, '.claude', 'CLAUDE.md'), path.join(base, 'perfil', 'CLAUDE.md'))
  const dir = path.join(base, 'proyecto')
  fs.mkdirSync(dir)
  const files = withConfigDir(path.join(base, 'perfil'), () => SL.loadedFiles(dir, { home }))
  const user = files.filter((one) => one.user).map((one) => path.relative(base, one.file))
  assert.deepEqual(user, [path.join('home', '.claude', 'CLAUDE.md')])
})

// Y la carpeta del perfil entera puede ser un enlace: su ruta real es la que llega a clasificarse.
test('con CLAUDE_CONFIG_DIR por un enlace a la carpeta, el CLAUDE.md sigue siendo del usuario', () => {
  const base = tempRoot('cauce-config-dir-dirlink-')
  write(path.join(base, 'real', 'CLAUDE.md'), `REGLAS-DEL-USUARIO ${'u'.repeat(40)}\n`)
  fs.symlinkSync(path.join(base, 'real'), path.join(base, 'perfil'))
  const dir = path.join(base, 'proyecto')
  fs.mkdirSync(dir)
  const files = withConfigDir(path.join(base, 'perfil'), () => SL.loadedFiles(dir, { home: path.join(base, 'home') }))
  const user = files.filter((one) => one.user).map((one) => path.relative(base, one.file))
  assert.deepEqual(user, [path.join('real', 'CLAUDE.md')])
})
