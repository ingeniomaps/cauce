'use strict'

// Caso 588: `ops tasks init` crea el árbol de tareas o lo monta, según el modo y lo que ya tenga el remoto. Desde el
// caso 643 publica su commit inicial. Qué hace, en `engine/cli/tasks.js`.

const { outsideTempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const WHO = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e' }
const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args],
  { encoding: 'utf8', env: { ...process.env, ...WHO } })
const ok = (dir, ...args) => assert.equal(git(dir, ...args).status, 0, args.join(' '))

// Una instancia en el modo dado, con su repositorio empujado a un remoto bare y la clave `tasks` apuntando a `remote`.
function instance(label, mode, remote = (root) => path.join(root, 'ops.git')) {
  const root = outsideTempRoot(label)
  const ops = path.join(root, 'acme-ops')
  assert.equal(run(['init', ops, '--name', 'acme', '--mode', mode, '--no-install']).status, 0)
  const file = path.join(ops, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { repo: remote(root), branch: 'tasks' } }, null, 2))
  ok(root, 'init', '-q', '--bare', '-b', 'main', path.join(root, 'ops.git'))
  ok(ops, 'init', '-q', '-b', 'main')
  ok(ops, 'add', '-A')
  ok(ops, 'commit', '-q', '-m', 'inicio')
  ok(ops, 'remote', 'add', 'origin', path.join(root, 'ops.git'))
  ok(ops, 'push', '-q', 'origin', 'main')
  return { root, ops, tree: path.join(root, 'acme-ops-tasks'), init: (at = ops) => run(['tasks', 'init', at], at, WHO) }
}
const refs = (dir) => git(dir, 'for-each-ref', '--format=%(refname)').stdout.trim().split('\n')
const worktrees = (dir) => git(dir, 'worktree', 'list', '--porcelain').stdout.match(/^worktree /gm).length

test('en sidecar crea la rama huérfana con su .gitignore y nada más, y no la vuelve a crear', () => {
  const { ops, tree, init } = instance('tasks-init-sidecar', 'sidecar')
  const made = init()
  assert.equal(made.status, 0, made.stderr)
  assert.match(made.stdout, /árbol de tareas creado en .*acme-ops-tasks \(rama tasks\) y publicado en .*ops\.git con /)
  assert.deepEqual(git(tree, 'ls-tree', '-r', '--name-only', 'HEAD').stdout.trim().split('\n'), ['.gitignore'])
  assert.equal(git(tree, 'rev-list', '--count', 'HEAD').stdout.trim(), '1')
  assert.equal(git(ops, 'merge-base', 'main', 'tasks').status, 1, 'sin historia común con main')
  // El commit inicial sale en el momento (caso 643): la máquina siguiente lo encuentra.
  assert.equal(git(ops, 'ls-remote', '--heads', 'origin', 'tasks').stdout.split('\t')[0],
    git(tree, 'rev-parse', 'HEAD').stdout.trim(), 'publica su commit inicial')
  const again = init()
  assert.equal(again.status, 1)
  assert.match(again.stderr, /ya está montado/)
})

test('con una rama tasks/* en el remoto, en el seguimiento o local, se niega sin dejar nada', () => {
  for (const [shape, prepare] of [
    ['remoto', ({ root }) => {
      const other = path.join(root, 'otro')
      ok(root, 'clone', '-q', path.join(root, 'ops.git'), other)
      ok(other, 'push', '-q', 'origin', 'main:tasks/x')
    }],
    ['seguimiento', ({ ops }) => ok(ops, 'update-ref', 'refs/remotes/origin/tasks/x', 'HEAD')],
    ['local', ({ ops }) => ok(ops, 'branch', 'tasks/x')],
  ]) {
    const bench = instance(`tasks-init-x-${shape}`, 'sidecar')
    prepare(bench)
    const before = { refs: refs(bench.ops), trees: worktrees(bench.ops) }
    const refused = bench.init()
    assert.equal(refused.status, 1, shape)
    assert.match(refused.stderr, /hay ramas que chocan con tasks.*tasks\/x/, shape)
    assert.equal(fs.existsSync(bench.tree), false, `${shape}: sin carpeta`)
    assert.deepEqual({ refs: refs(bench.ops), trees: worktrees(bench.ops) }, before, `${shape}: sin rama ni worktree`)
  }
})

test('en otra máquina monta la rama que ya existe, sin commit nuevo', () => {
  const first = instance('tasks-init-first', 'sidecar')
  assert.equal(first.init().status, 0)
  ok(first.tree, 'push', '-q', 'origin', 'tasks')
  const head = git(first.tree, 'rev-parse', 'HEAD').stdout.trim()
  const machine = path.join(first.root, 'maquina-2')
  fs.mkdirSync(machine)
  const ops = path.join(machine, 'acme-ops')
  ok(machine, 'clone', '-q', path.join(first.root, 'ops.git'), ops)
  const mounted = run(['tasks', 'init', ops], ops, WHO)
  assert.equal(mounted.status, 0, mounted.stderr)
  assert.match(mounted.stdout, /árbol de tareas montado en .*maquina-2\/acme-ops-tasks/)
  assert.equal(git(path.join(machine, 'acme-ops-tasks'), 'rev-parse', 'HEAD').stdout.trim(), head)
})

// Caso 779. Se mira que el proceso no se lance, y no el cruce, que pide frenar a git en el medio.
test('montar la rama que ya existe no deja a git podando mientras crea el worktree', () => {
  const first = instance('779-init', 'sidecar')
  assert.equal(first.init().status, 0)
  const ops = path.join(first.root, 'maquina-2')
  ok(first.root, 'clone', '-q', path.join(first.root, 'ops.git'), ops)
  const trace = path.join(first.root, 'trace')
  const mounted = run(['tasks', 'init', ops], ops, { ...WHO, GIT_TRACE: trace })
  assert.equal(mounted.status, 0, mounted.stderr)
  const text = fs.readFileSync(trace, 'utf8')
  assert.match(text, /git .*fetch .*refs\/heads\/tasks/, 'la traza vio el fetch')
  assert.doesNotMatch(text, /git maintenance run/)
})

test('en embebido crea un repositorio propio al lado, con su commit inicial', () => {
  const { root, tree, init } = instance('tasks-init-embedded', 'embedded', (base) => path.join(base, 'tareas.git'))
  ok(root, 'init', '-q', '--bare', '-b', 'tasks', path.join(root, 'tareas.git'))
  const made = init()
  assert.equal(made.status, 0, made.stderr)
  assert.equal(git(tree, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim(), 'tasks')
  assert.equal(git(tree, 'config', '--get', 'remote.origin.url').stdout.trim(), path.join(root, 'tareas.git'))
  assert.equal(git(tree, 'rev-list', '--count', 'HEAD').stdout.trim(), '1')
})

test('un remoto que no se puede leer no se toma por vacío, y sin la clave no hace nada', () => {
  const { ops, tree, init } = instance('tasks-init-unreadable', 'embedded', (base) => path.join(base, 'no-esta.git'))
  const refused = init()
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /no se pudo leer el remoto .*no-esta\.git/)
  assert.equal(fs.existsSync(tree), false)
  assert.equal(refs(ops).includes('refs/heads/tasks'), false, 'sin la rama')
  const file = path.join(ops, 'ops.config.json')
  const { tasks, ...rest } = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.ok(tasks)
  fs.writeFileSync(file, JSON.stringify(rest, null, 2))
  const off = init()
  assert.equal(off.status, 1)
  assert.match(off.stderr, /el modo de tareas no está prendido/)
})

// Acá el commit falla por falta de identidad de git.
test('un commit inicial que falla deja todo como estaba, en sidecar y en embebido', () => {
  const lonely = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: '', GIT_AUTHOR_EMAIL: '',
    GIT_COMMITTER_NAME: '', GIT_COMMITTER_EMAIL: '', EMAIL: '' }
  for (const mode of ['sidecar', 'embedded']) {
    const bench = instance(`tasks-init-nocommit-${mode}`, mode, (base) => path.join(base, 'ops.git'))
    const before = { refs: refs(bench.ops), trees: worktrees(bench.ops) }
    const failed = run(['tasks', 'init', bench.ops], bench.ops, lonely)
    assert.equal(failed.status, 1, mode)
    assert.match(failed.stderr, /no se pudo hacer el commit inicial del árbol: .*no quedó nada creado/, mode)
    assert.equal(fs.existsSync(bench.tree), false, `${mode}: sin carpeta`)
    assert.deepEqual({ refs: refs(bench.ops), trees: worktrees(bench.ops) }, before, `${mode}: sin rama ni worktree`)
  }
})

test('en embebido, una segunda máquina clona el árbol que ya existe', () => {
  const first = instance('tasks-init-embedded-2', 'embedded', (base) => path.join(base, 'tareas.git'))
  ok(first.root, 'init', '-q', '--bare', '-b', 'tasks', path.join(first.root, 'tareas.git'))
  assert.equal(first.init().status, 0)
  ok(first.tree, 'push', '-q', 'origin', 'tasks')
  const machine = path.join(first.root, 'maquina-2')
  fs.mkdirSync(machine)
  const ops = path.join(machine, 'acme-ops')
  ok(machine, 'clone', '-q', path.join(first.root, 'ops.git'), ops)
  const cloned = run(['tasks', 'init', ops], ops, WHO)
  assert.equal(cloned.status, 0, cloned.stderr)
  assert.equal(git(path.join(machine, 'acme-ops-tasks'), 'rev-parse', 'HEAD').stdout.trim(),
    git(first.tree, 'rev-parse', 'HEAD').stdout.trim())
})

test('un subcomando que no existe o una raíz sin instancia no llegan a la pregunta', () => {
  assert.equal(run(['tasks', 'otro', '.']).status, 2)
  const empty = outsideTempRoot('tasks-init-empty')
  const refused = run(['tasks', 'init', empty])
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /no tiene un ops.config.json que se pueda leer/)
})

test('no pisa una rama tasks local ni crea el árbol en un repositorio que la clave no nombra', () => {
  const first = instance('tasks-init-local-branch', 'sidecar')
  assert.equal(first.init().status, 0)
  ok(first.tree, 'push', '-q', 'origin', 'tasks')
  const machine = path.join(first.root, 'maquina-2')
  fs.mkdirSync(machine)
  const ops = path.join(machine, 'acme-ops')
  ok(machine, 'clone', '-q', path.join(first.root, 'ops.git'), ops)
  ok(ops, 'branch', 'tasks', 'main')
  const mine = git(ops, 'rev-parse', 'tasks').stdout.trim()
  const refused = run(['tasks', 'init', ops], ops, WHO)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /ya hay una rama tasks local/)
  assert.equal(git(ops, 'rev-parse', 'tasks').stdout.trim(), mine, 'la rama local queda como estaba')
  // En sidecar, una clave que nombra otro repositorio no se usa para preguntar por la rama.
  const other = instance('tasks-init-other-repo', 'sidecar', (base) => path.join(base, 'otro.git'))
  ok(other.root, 'init', '-q', '--bare', '-b', 'main', path.join(other.root, 'otro.git'))
  const foreign = other.init()
  assert.equal(foreign.status, 1)
  assert.match(foreign.stderr, /otro\.git no es el origin de la instancia \(.*ops\.git\)/)
  assert.equal(fs.existsSync(other.tree), false)
  // Tampoco si es otro remoto de la instancia: `sync` empuja a origin, y el árbol no publicaría nunca (caso 643).
  ok(other.ops, 'remote', 'add', 'mirror', path.join(other.root, 'otro.git'))
  const mirrored = other.init()
  assert.equal(mirrored.status, 1, mirrored.stdout)
  assert.match(mirrored.stderr, /otro\.git no es el origin de la instancia/)
  assert.equal(fs.existsSync(other.tree), false)
  assert.equal(git(other.ops, 'rev-parse', '-q', '--verify', 'refs/heads/tasks').status, 1, 'sin rama creada')
})

test('dos máquinas que montan una detrás de la otra comparten la raíz, sin que la primera publique nada más', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const where = mode === 'sidecar' ? undefined : (base) => path.join(base, 'tareas.git')
    const first = instance(`tasks-init-roots-${mode}`, mode, where)
    if (mode === 'embedded') ok(first.root, 'init', '-q', '--bare', '-b', 'tasks', path.join(first.root, 'tareas.git'))
    assert.equal(first.init().status, 0)
    const machine = path.join(first.root, 'maquina-2')
    fs.mkdirSync(machine)
    const ops = path.join(machine, 'acme-ops')
    ok(machine, 'clone', '-q', path.join(first.root, 'ops.git'), ops)
    const second = run(['tasks', 'init', ops], ops, WHO)
    assert.equal(second.status, 0, `${mode}: ${second.stderr}`)
    assert.match(second.stdout, /árbol de tareas montado en /, mode)
    assert.equal(git(path.join(machine, 'acme-ops-tasks'), 'rev-parse', 'HEAD').stdout.trim(),
      git(first.tree, 'rev-parse', 'HEAD').stdout.trim(), `${mode}: la misma raíz`)
    const synced = run(['tasks', 'sync', ops], ops, { ...WHO, CAUCE_OWNER: 't@e' })
    assert.doesNotMatch(synced.stdout + synced.stderr, /no tienen historia común/, mode)
  }
})

test('con un pushurl distinto en origin, el commit inicial sale igual al repositorio de la clave', () => {
  const { root, ops, tree, init } = instance('tasks-init-pushurl', 'sidecar')
  ok(root, 'init', '-q', '--bare', '-b', 'main', path.join(root, 'otro.git'))
  ok(ops, 'config', 'remote.origin.pushurl', path.join(root, 'otro.git'))
  assert.equal(init().status, 0)
  const head = git(tree, 'rev-parse', 'HEAD').stdout.trim()
  assert.equal(git(path.join(root, 'ops.git'), 'rev-parse', 'refs/heads/tasks').stdout.trim(), head)
  assert.notEqual(git(path.join(root, 'otro.git'), 'rev-parse', '-q', '--verify', 'refs/heads/tasks').status, 0)
})

test('si el commit inicial no se puede publicar no queda nada creado, y si otra máquina ganó se monta el suyo', () => {
  const lost = instance('tasks-init-push-fails', 'sidecar')
  const hook = path.join(lost.root, 'ops.git', 'hooks', 'pre-receive')
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const refused = lost.init()
  assert.equal(refused.status, 1, refused.stdout)
  assert.match(refused.stderr, /^no se pudo publicar el commit inicial del árbol en .*ops\.git: .+\. No quedó nada /)
  assert.match(refused.stderr, /pre-receive hook declined/, 'con el motivo del remoto')
  assert.equal(fs.existsSync(lost.tree), false)
  assert.equal(git(lost.ops, 'rev-parse', '-q', '--verify', 'refs/heads/tasks').status, 1, 'sin rama local')
  assert.equal(worktrees(lost.ops), 1)
  // La otra máquina crea la rama justo antes de este push: el remoto lo rechaza y la rama ya está.
  const main = git(lost.ops, 'rev-parse', 'main').stdout.trim()
  fs.writeFileSync(hook, '#!/bin/sh\nenv -u GIT_QUARANTINE_PATH -u GIT_OBJECT_DIRECTORY '
    + `-u GIT_ALTERNATE_OBJECT_DIRECTORIES git update-ref refs/heads/tasks ${main}\nexit 1\n`, { mode: 0o755 })
  // El remoto también lanza su limpieza al recibir, y su traza se mezcla con la del motor.
  ok(path.join(lost.root, 'ops.git'), 'config', 'receive.autogc', 'false')
  const trace = path.join(lost.root, 'trace')
  const raced = run(['tasks', 'init', lost.ops], lost.ops, { ...WHO, GIT_TRACE: trace })
  assert.equal(raced.status, 0, raced.stderr)
  assert.doesNotMatch(fs.readFileSync(trace, 'utf8'), /git maintenance run/, 'vuelve a montar enseguida (caso 779)')
  assert.match(raced.stdout, /árbol de tareas montado en .*\n {2}la rama ya estaba en el remoto al publicar el commit /)
  assert.equal(git(lost.tree, 'rev-parse', 'HEAD').stdout.trim(), main, 'el árbol es el del remoto')
  // En embebido lo que se deshace es el repositorio entero del árbol.
  const own = instance('tasks-init-push-fails-embedded', 'embedded', (base) => path.join(base, 'tareas.git'))
  ok(own.root, 'init', '-q', '--bare', '-b', 'tasks', path.join(own.root, 'tareas.git'))
  const declines = path.join(own.root, 'tareas.git', 'hooks', 'pre-receive')
  fs.writeFileSync(declines, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const kept = own.init()
  assert.equal(kept.status, 1, kept.stdout)
  assert.match(kept.stderr, /pre-receive hook declined\)\. No quedó nada creado/)
  assert.equal(fs.existsSync(own.tree), false)
})

test('el árbol que crea se lee como montado, también con GIT_DIR heredado de un hook', () => {
  const V = require('../../engine/planning/view')
  for (const [mode, remote] of [['sidecar', undefined], ['embedded', (base) => path.join(base, 'tareas.git')]]) {
    const bench = instance(`tasks-init-mounted-${mode}`, mode, remote)
    if (remote) ok(bench.root, 'init', '-q', '--bare', '-b', 'tasks', remote(bench.root))
    const made = run(['tasks', 'init', bench.ops], bench.ops, { ...WHO, GIT_DIR: path.join(bench.root, 'ops.git') })
    assert.equal(made.status, 0, `${mode}: ${made.stderr}`)
    assert.equal(V.of(path.join(bench.ops, 'planning')).tree.mounted, true, mode)
  }
})

test('en sidecar, un montaje que falla no deja la rama bajada, y un origin caído no crea la huérfana', () => {
  const first = instance('tasks-init-mount-fails', 'sidecar')
  assert.equal(first.init().status, 0)
  ok(first.tree, 'push', '-q', 'origin', 'tasks')
  const machine = path.join(first.root, 'maquina-2')
  fs.mkdirSync(machine)
  const ops = path.join(machine, 'acme-ops')
  ok(machine, 'clone', '-q', path.join(first.root, 'ops.git'), ops)
  fs.chmodSync(machine, 0o555)
  try {
    const failed = run(['tasks', 'init', ops], ops, WHO)
    assert.equal(failed.status, 1)
    assert.match(failed.stderr, /no se pudo montar tasks .*la rama que se bajó se borró/)
    assert.equal(refs(ops).includes('refs/heads/tasks'), false)
  } finally {
    fs.chmodSync(machine, 0o755)
  }
  const down = instance('tasks-init-origin-down', 'sidecar', (base) => path.join(base, 'caido.git'))
  ok(down.ops, 'remote', 'set-url', 'origin', path.join(down.root, 'caido.git'))
  const refused = down.init()
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /no se pudo leer el remoto .*caido\.git/)
  assert.equal(refs(down.ops).includes('refs/heads/tasks'), false, 'sin la huérfana')
})

test('respeta la tasksPath de esta máquina, y no escribe en una carpeta que ya existe', () => {
  const bench = instance('tasks-init-path', 'sidecar')
  fs.writeFileSync(path.join(bench.ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../arbol' }))
  const made = bench.init()
  assert.equal(made.status, 0, made.stderr)
  assert.match(made.stdout, /creado en .*\/arbol \(rama tasks/)
  assert.equal(fs.existsSync(path.join(bench.root, 'arbol', '.gitignore')), true)
  const taken = instance('tasks-init-taken', 'sidecar')
  fs.mkdirSync(taken.tree)
  fs.writeFileSync(path.join(taken.tree, 'algo.txt'), 'de otro\n')
  const refused = taken.init()
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /ya existe y no es el árbol/)
  assert.deepEqual(fs.readdirSync(taken.tree), ['algo.txt'], 'lo de adentro queda como estaba')
})
