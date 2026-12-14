'use strict'

// El banco de `ops tasks sync` (caso 590): un remoto bare y dos máquinas de una instancia en modo de tareas, fuera del
// temporal, y lo que las pruebas de `tasks-sync` y `tasks-disk` hacen sobre él.

const { outsideTempRoot, run } = require('./environment')
const { fakeCommand } = require('./fakes')
// La espera de medianoche (caso 702).
require('./midnight')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const WHO = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e' }
const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args],
  { encoding: 'utf8', env: { ...process.env, ...WHO } })
// Un paso del banco que falla dice qué imprimió: con el código de salida solo, una caída que no se repite no se lee.
const said = (done) => `${done.stdout || ''}${done.stderr || ''}${done.error || ''}`.trim()
const ok = (dir, ...args) => {
  const done = git(dir, ...args)
  assert.equal(done.status, 0, `git ${args.join(' ')}: ${said(done)}`)
}
const cli = (args, cwd, extra) => {
  const done = run(args, cwd, extra)
  assert.equal(done.status, 0, `ops ${args.join(' ')}: ${said(done)}`)
}
const rev = (dir, ref) => git(dir, 'rev-parse', ref).stdout.trim()
const status = (dir) => git(dir, 'status', '--porcelain').stdout.split('\n').filter(Boolean)
const write = (dir, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), text)
}
// La firma de una prueba, con el programa que la simula. `gpg.format` va fijo porque `gpg.program` rige sólo el formato
// openpgp: con la firma por SSH en la configuración global, git firmaba con la clave real de quien corría la suite,
// nunca llamaba al programa falso, y la prueba de la firma rota salía roja en esa máquina y verde en el CI (caso 733).
const signWith = (dir, program) => {
  ok(dir, 'config', 'commit.gpgsign', 'true')
  ok(dir, 'config', 'gpg.format', 'openpgp')
  ok(dir, 'config', 'gpg.program', program)
}
const sync = (ops, extra = {}) => run(['tasks', 'sync', ops], ops, { ...WHO, ...extra })
const commitAll = (dir, message) => { ok(dir, 'add', '-A'); ok(dir, 'commit', '-q', '-m', message) }

// Dos máquinas de una instancia en modo de tareas: la primera crea el árbol con dos carpetas y lo publica, la segunda
// lo monta. En embebido el árbol es un repositorio propio. `people`, si viene, es el registro que se commitea en ops.
// La hora de cierre es `23:59` y no la de por defecto: con `17:00`, cada sync con algo propio pendiente publicaba el
// cierre del día (caso 610) según la hora a la que corriera la suite. Una prueba del cierre fija la suya.
function machines(label, mode = 'sidecar', { people = null } = {}) {
  const root = outsideTempRoot(label)
  const remote = path.join(root, mode === 'sidecar' ? 'ops.git' : 'tareas.git')
  ok(root, 'init', '-q', '--bare', '-b', 'main', path.join(root, 'ops.git'))
  if (mode !== 'sidecar') ok(root, 'init', '-q', '--bare', '-b', 'tasks', remote)
  const one = path.join(root, 'm1', 'acme-ops')
  fs.mkdirSync(path.dirname(one))
  cli(['init', one, '--name', 'acme', '--mode', mode, '--no-install'])
  const file = path.join(one, 'ops.config.json')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')),
    tasks: { repo: remote, branch: 'tasks', closing: '23:59' } }, null, 2))
  if (people) fs.writeFileSync(path.join(one, 'organization', 'people.json'), JSON.stringify(people, null, 2))
  ok(one, 'init', '-q', '-b', 'main')
  commitAll(one, 'inicio')
  ok(one, 'remote', 'add', 'origin', path.join(root, 'ops.git'))
  ok(one, 'push', '-q', 'origin', 'main')
  cli(['tasks', 'init', one], one, WHO)
  const a = path.join(root, 'm1', 'acme-ops-tasks')
  for (const rel of ['people/ana/a1', 'people/ana/a2', 'people/beto/b1', 'people/beto/b2']) write(a, rel, 'base\n')
  commitAll(a, 'seed')
  ok(a, 'push', '-q', '-u', 'origin', 'tasks')
  const two = path.join(root, 'm2', 'acme-ops')
  fs.mkdirSync(path.dirname(two))
  ok(root, 'clone', '-q', path.join(root, 'ops.git'), two)
  cli(['tasks', 'init', two], two, WHO)
  return { root, remote, one, a, two, b: path.join(root, 'm2', 'acme-ops-tasks') }
}
// Lo que publica la otra máquina: una ruta cambiada, una nueva y una borrada.
function publish(b, changes = { 'people/beto/b1': 'B1\n', 'people/beto/b3': 'nueva\n' }, gone = ['people/beto/b2']) {
  for (const [rel, text] of Object.entries(changes)) write(b, rel, text)
  for (const rel of gone) ok(b, 'rm', '-q', rel)
  commitAll(b, 'de la otra máquina')
  ok(b, 'push', '-q', 'origin', 'tasks')
}
// El hash y la fecha de cada archivo del árbol, sin `.git`.
function snapshot(dir) {
  const files = {}
  const walk = (at) => {
    for (const one of fs.readdirSync(at, { withFileTypes: true })) {
      const full = path.join(at, one.name)
      if (one.name === '.git') continue
      const hash = () => git(dir, 'hash-object', full).stdout.trim()
      if (one.isDirectory()) walk(full)
      else files[path.relative(dir, full)] = `${hash()} ${fs.statSync(full).mtimeMs}`
    }
  }
  walk(dir)
  return files
}

// Deja colgado el remoto de las dos raíces de la máquina 1: un upload-pack que acepta y no contesta en 30 s. Es la red
// de verdad colgada, que un remoto que falla rápido no muestra (caso 622, revisión 1).
function hang(at) {
  const pack = fakeCommand(path.join(at.root, 'bin'), 'upload-pack', '#!/bin/sh\nsleep 30\nexec git upload-pack "$@"\n')
  for (const dir of [at.a, at.one]) ok(dir, 'config', 'remote.origin.uploadpack', pack)
}

// Lo que otra persona publica entre que un comando integra (caso 641) y que publica lo suyo. `publish` publica; el
// remoto vuelve atrás y recibe ese commit apenas contesta la primera bajada de `dirs`. El doble es el `upload-pack`
// porque esa ventana no se abre de otro modo sin tocar el motor. Devuelve el commit publicado.
function publishedAfterFirstFetch(at, dirs, publish) {
  const before = rev(at.remote, 'tasks')
  publish()
  const won = rev(at.remote, 'tasks')
  ok(at.remote, 'update-ref', 'refs/heads/tasks', before)
  const mark = path.join(at.root, 'primera-bajada')
  fs.writeFileSync(mark, '')
  const pack = fakeCommand(path.join(at.root, 'bin'), 'upload-pack', `#!/bin/sh\ngit upload-pack "$@"\ncode=$?\n`
    + `if [ -f "${mark}" ]; then rm "${mark}"; git -C "${at.remote}" update-ref refs/heads/tasks ${won}; fi\n`
    + 'exit $code\n')
  for (const dir of dirs) ok(dir, 'config', 'remote.origin.uploadpack', pack)
  return won
}

module.exports = { WHO, git, ok, signWith, rev, status, write, sync, commitAll, machines, publish, snapshot, hang,
  publishedAfterFirstFetch }
