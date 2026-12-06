'use strict'

// La instancia liviana de las pruebas del guard de límites en modo de tareas: el molde copiado, la clave `tasks` y el
// árbol montado al lado, sin `ops init` ni remoto. Va fuera del temporal del sistema: ahí el guard exime todo y la
// prueba no mediría nada. `sidecar` la arma con la raíz `..` que siembra `init --mode sidecar` (caso 596).

const { outsideTempRoot, opsConfig, mountTaskTree } = require('./environment')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }

function instance(label, { tasks = true } = {}) {
  const root = outsideTempRoot(label)
  const ops = path.join(root, 'acme-ops')
  fs.cpSync(path.join(TEMPLATE, 'planning'), path.join(ops, 'planning'), { recursive: true })
  fs.cpSync(path.join(TEMPLATE, 'integrations'), path.join(ops, 'integrations'), { recursive: true })
  const key = tasks ? { tasks: { repo: 'https://example.com/ops.git', branch: 'tasks' } } : {}
  const config = { ...opsConfig(), ...key }
  write(path.join(ops, 'ops.config.json'), JSON.stringify(config))
  write(path.join(ops, 'organization', 'people.json'),
    JSON.stringify({ people: { ana: { ids: ['ana@example.com'] }, beto: { ids: ['beto@example.com'] } } }))
  write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../acme-ops-tasks' }))
  write(path.join(root, 'acme-ops-tasks', 'people', 'ana', 'backlog', 'propio.md'), '---\norder: 1\n---\n\n'
    + '## Hito propio — Lo mío\n\n- [ ] **ordenar** [lite] — Ordena. _Aceptación: queda en orden._ (service: api)\n')
  mountTaskTree(path.join(root, 'acme-ops-tasks'), 'https://example.com/ops.git')
  return { root, ops }
}

// La raíz `..` que siembra `init`; `mounted` deja montar el árbol con otro nombre para llegar a él por un enlace.
function sidecar(tasks, label = `tree-sidecar-${tasks ? 'on' : 'off'}`, mounted = 'acme-ops-tasks') {
  const made = instance(label, { tasks })
  const config = JSON.parse(fs.readFileSync(path.join(made.ops, 'ops.config.json'), 'utf8'))
  write(path.join(made.ops, 'ops.config.json'), JSON.stringify({ ...config, mode: 'sidecar',
    workspaceRoots: [{ name: 'app', path: '..' }] }))
  const git = (dir, ...args) => spawnSync('git', ['-C', dir, '-c', 'user.email=t@e', '-c', 'user.name=t', ...args],
    { encoding: 'utf8' })
  const tree = path.join(made.root, mounted)
  const kept = path.join(made.root, 'guardado')
  fs.renameSync(path.join(made.root, 'acme-ops-tasks'), kept)
  git(made.ops, 'init', '-q', '-b', 'main')
  git(made.ops, 'commit', '-q', '--allow-empty', '-m', 'inicio')
  assert.equal(git(made.ops, 'worktree', 'add', '-q', '--orphan', '-b', 'tasks', tree).status, 0)
  fs.cpSync(kept, tree, { recursive: true, filter: (from) => path.basename(from) !== '.git' })
  return made
}

const withOwner = (owner, fn) => {
  const before = process.env.CAUCE_OWNER
  process.env.CAUCE_OWNER = owner
  try { return fn() } finally {
    if (before === undefined) delete process.env.CAUCE_OWNER
    else process.env.CAUCE_OWNER = before
  }
}
const at = (ops, file) => ({ cwd: ops, tool_input: { file_path: file } })

module.exports = { write, instance, sidecar, withOwner, at }
