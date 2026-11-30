'use strict'

// Caso 590: `ops tasks sync` integra el árbol de tareas sin pisar lo que esta máquina escribe. Qué hace y en qué orden,
// en `engine/cli/tasks-sync.js`; lo que hace con los archivos, en `tasks-disk.test.js`.

const { outsideTempRoot, run } = require('../support/environment')
const { fakeCommand } = require('../support/fakes')
const {
  WHO, git, ok, rev, status, write, sync, commitAll, machines, publish, snapshot,
} = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const S = require('../../engine/cli/tasks-sync')

test('lo que publicó otra máquina llega al disco y al índice, y git status queda vacío, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const bench = machines(`tasks-sync-arrives-${mode}`, mode)
    // La misma edición en las dos máquinas: llega al índice y el archivo ya estaba.
    publish(bench.b, { 'people/beto/b1': 'B1\n', 'people/beto/b3': 'nueva\n', 'people/ana/a2': 'igual\n' })
    write(bench.a, 'people/ana/a2', 'igual\n')
    write(bench.two, 'nota.md', 'x\n')
    commitAll(bench.two, 'ops avanza')
    ok(bench.two, 'push', '-q', 'origin', 'main')
    const opsHead = rev(bench.one, 'HEAD')
    const done = sync(bench.one)
    assert.equal(done.status, 0, `${mode}: ${done.stderr}`)
    assert.match(done.stdout, /árbol de tareas integrado: .*4 ruta\(s\) al día/, mode)
    assert.deepEqual(status(bench.a), [], mode)
    assert.equal(fs.readFileSync(path.join(bench.a, 'people/beto/b1'), 'utf8'), 'B1\n', mode)
    assert.equal(fs.readFileSync(path.join(bench.a, 'people/beto/b3'), 'utf8'), 'nueva\n', mode)
    assert.equal(fs.existsSync(path.join(bench.a, 'people/beto/b2')), false, `${mode}: el borrado llegó`)
    assert.equal(rev(bench.a, 'HEAD'), rev(bench.b, 'HEAD'), mode)
    assert.match(done.stdout, /el main local de ops está 1 commit\(s\) atrás de origin\/main/, mode)
    assert.equal(rev(bench.one, 'HEAD'), opsHead, `${mode}: el checkout de ops no se movió`)
    assert.deepEqual(status(bench.one), [], mode)
    assert.match(sync(bench.one).stdout, /ya estaba al día/, mode)
  }
})

test('una ruta modificada en local que también llegó queda con el contenido local, nombrada', () => {
  const bench = machines('tasks-sync-local')
  publish(bench.b, { 'people/ana/a1': 'otra máquina\n' }, [])
  write(bench.a, 'people/ana/a1', 'local\n')
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(status(bench.a), [' M people/ana/a1'])
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/ana/a1'), 'utf8'), 'local\n')
  assert.equal(git(bench.a, 'show', ':people/ana/a1').stdout, 'otra máquina\n', 'el índice tiene lo publicado')
  assert.match(done.stdout, /people\/ana\/a1 \(modificada en esta máquina\)/)
})

test('los commits locales se rebasan sin tocar lo que no llegó, y un choque deja lo local en disco', () => {
  const bench = machines('tasks-sync-rebase')
  write(bench.a, 'people/ana/a2', 'mío 1\n')
  commitAll(bench.a, 'local 1')
  write(bench.a, 'people/ana/a1', 'mío 2\n')
  write(bench.a, 'people/ana/a3', 'mío 2\n')
  commitAll(bench.a, 'local 2')
  // Sólo choca: rebasado queda vacío, y su cambio sigue en disco.
  write(bench.a, 'people/ana/a1', 'mío 3\n')
  commitAll(bench.a, 'local 3')
  publish(bench.b, { 'people/ana/a1': 'de la otra\n', 'people/beto/b1': 'B1\n' }, [])
  const before = snapshot(bench.a)
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  const after = snapshot(bench.a)
  const touched = Object.keys({ ...before, ...after }).filter((rel) => before[rel] !== after[rel])
  assert.deepEqual(touched, ['people/beto/b1'], 'sólo cambió en disco lo que llegó')
  assert.deepEqual(git(bench.a, 'log', '--format=%s', 'origin/tasks..HEAD').stdout.trim().split('\n'),
    ['local 2', 'local 1'])
  assert.equal(git(bench.a, 'show', 'HEAD:people/ana/a1').stdout, 'de la otra\n', 'el commit lleva lo publicado')
  assert.equal(git(bench.a, 'show', 'HEAD:people/ana/a2').stdout, 'mío 1\n')
  assert.deepEqual(status(bench.a), [' M people/ana/a1'])
  assert.match(done.stdout, /2 commit\(s\) local\(es\) sin empujar/)
  assert.match(done.stdout, /1 commit\(s\) local\(es\) quedaron vacíos/)
  assert.match(done.stdout, /chocó con lo publicado \(tocaba people\/ana\/a1\)/)
})

test('con el origin del árbol distinto de la clave, se niega sin traer nada', () => {
  const bench = machines('tasks-sync-foreign')
  const other = path.join(bench.root, 'otro.git')
  ok(bench.root, 'clone', '-q', '--bare', bench.remote, other)
  publish(bench.b)
  ok(bench.one, 'remote', 'set-url', 'origin', other)
  ok(bench.b, 'push', '-q', other, 'tasks')
  const tracked = rev(bench.a, 'refs/remotes/origin/tasks')
  const refused = sync(bench.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /el origin del árbol \(.*otro\.git, rama tasks\) no es el de la clave tasks /)
  assert.match(refused.stderr, /no es el de la clave tasks \(.*ops\.git, rama tasks\)/)
  assert.equal(rev(bench.a, 'refs/remotes/origin/tasks'), tracked)
})

test('con la clave del disco distinta de la de HEAD, nombra las dos, dice que falta el commit y no hace fetch', () => {
  const bench = machines('tasks-sync-uncommitted')
  publish(bench.b)
  const file = path.join(bench.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, repo: '/otro/lado.git' } }, null, 2))
  const tracked = rev(bench.a, 'refs/remotes/origin/tasks')
  const refused = sync(bench.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr,
    /en disco \(\{"branch":"tasks","closing":"23:59","repo":"\/otro\/lado\.git"\}\) no es la de HEAD /)
  assert.match(refused.stderr, /\(\{"branch":"tasks","closing":"23:59","repo":".*ops\.git"\}\): falta commitearla/)
  assert.equal(rev(bench.a, 'refs/remotes/origin/tasks'), tracked, 'sin fetch')
})

test('con MOVED.md en la raíz del árbol publicado, se niega nombrando su to: y la rama no se mueve', () => {
  const bench = machines('tasks-sync-moved')
  publish(bench.b, { 'MOVED.md': 'to: git@example.com:acme/tareas-2.git\n' }, [])
  const head = rev(bench.a, 'HEAD')
  const refused = sync(bench.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /se movió: su MOVED\.md dice to: git@example\.com:acme\/tareas-2\.git/)
  assert.equal(rev(bench.a, 'HEAD'), head)
  assert.equal(fs.existsSync(path.join(bench.a, 'MOVED.md')), false)
})

test('con el candado de un proceso vivo sale por tope sin fetch; con el de uno muerto, lo toma y lo suelta', () => {
  const bench = machines('tasks-sync-lock')
  publish(bench.b)
  const lock = git(bench.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.lock').stdout.trim()
  fs.writeFileSync(lock, String(process.pid))
  const tracked = rev(bench.a, 'refs/remotes/origin/tasks')
  const busy = sync(bench.one, { CAUCE_SYNC_WAIT_MS: '700' })
  assert.equal(busy.status, 1)
  assert.match(busy.stderr, new RegExp(`otro ops tasks sync corre en este árbol \\(pid ${process.pid}\\)`))
  assert.equal(rev(bench.a, 'refs/remotes/origin/tasks'), tracked, 'sin fetch')
  const dead = spawnSync('true').pid
  fs.writeFileSync(lock, String(dead))
  const taken = sync(bench.one, { CAUCE_SYNC_WAIT_MS: '700' })
  assert.equal(taken.status, 0, taken.stderr)
  assert.equal(fs.existsSync(lock), false, 'lo soltó')
})

test('un fetch colgado se corta por el tope y suelta el candado', () => {
  const bench = machines('tasks-sync-hung', 'embedded')
  const url = 'ssh://tareas.example/acme/tareas.git'
  const file = path.join(bench.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, repo: url } }, null, 2))
  commitAll(bench.one, 'la clave apunta por ssh')
  ok(bench.a, 'remote', 'set-url', 'origin', url)
  // Un transporte que no contesta nunca: es lo que un sync sin red tiene que cortar sin quedarse con el candado.
  const ssh = fakeCommand(path.join(bench.root, 'bin'), 'ssh-colgado', '#!/bin/sh\nexec sleep 4\n')
  const lock = git(bench.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.lock').stdout.trim()
  const extra = { GIT_SSH_COMMAND: ssh, CAUCE_SYNC_NETWORK_MS: '1000' }
  const started = Date.now()
  const hung = sync(bench.one, extra)
  assert.equal(hung.status, 1)
  assert.match(hung.stderr, /sin red: no se pudo traer tasks de origin: no respondió en 1 s/)
  assert.ok(Date.now() - started < 3500, 'cortó por el tope')
  assert.equal(fs.existsSync(lock), false, 'soltó el candado')
  assert.match(sync(bench.one, extra).stderr, /sin red/, 'el segundo llega a la red')
})

test('si algo mueve la rama entre el fetch y la escritura, vuelve a empezar y no lo pisa', () => {
  const bench = machines('tasks-sync-cas')
  publish(bench.b)
  Object.assign(process.env, WHO)
  let moved = ''
  try {
    const result = S.integrate(bench.one, { beforeWrite: () => {
      write(bench.a, 'people/ana/a2', 'entre medio\n')
      commitAll(bench.a, 'entre medio')
      moved = rev(bench.a, 'HEAD')
    } })
    assert.equal(result.outcome, 'integrated', result.reason)
    assert.equal(result.attempts, 2)
  } finally { for (const name of Object.keys(WHO)) delete process.env[name] }
  assert.equal(git(bench.a, 'log', '-1', '--format=%s').stdout.trim(), 'entre medio')
  assert.notEqual(rev(bench.a, 'HEAD'), moved, 'se rebasó, no se descartó')
  assert.equal(git(bench.a, 'merge-base', '--is-ancestor', 'origin/tasks', 'HEAD').status, 0)
  assert.deepEqual(status(bench.a), [])
})

test('un commit local con commit.gpgsign se rehace firmado, y si la firma falla no se mueve nada', () => {
  const bench = machines('tasks-sync-sign')
  write(bench.a, 'people/ana/a2', 'mío\n')
  commitAll(bench.a, 'local')
  publish(bench.b)
  const bin = path.join(bench.root, 'bin')
  // Un gpg que firma sin claves: lo que se mide es que `commit-tree` lo llame, no la criptografía. Lee lo que git le
  // manda antes de salir: si no, git puede escribir en un pipe cerrado y dar la firma por fallida.
  const signs = fakeCommand(bin, 'gpg-firma', '#!/bin/sh\ncat >/dev/null\n'
    + 'echo "[GNUPG:] SIG_CREATED D 1 8 00 0 0 0" >&2\n'
    + "printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nfalsa\\n-----END PGP SIGNATURE-----\\n'\n")
  // Uno que falla siempre: sin firma no se publica, así que el rebase tampoco cae a un commit sin firmar.
  const fails = fakeCommand(bin, 'gpg-falla', '#!/bin/sh\nexit 1\n')
  ok(bench.a, 'config', 'commit.gpgsign', 'true')
  ok(bench.a, 'config', 'gpg.program', fails)
  const head = rev(bench.a, 'HEAD')
  const refused = sync(bench.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /no se pudo rehacer .* firmado/)
  assert.equal(rev(bench.a, 'HEAD'), head)
  ok(bench.a, 'config', 'gpg.program', signs)
  const signed = sync(bench.one)
  assert.equal(signed.status, 0, signed.stderr)
  assert.match(git(bench.a, 'cat-file', 'commit', 'HEAD').stdout, /^gpgsig -----BEGIN PGP SIGNATURE-----/m)
})

test('sin la clave se niega, y sin la rama en origin no hay nada que traer', () => {
  const bench = machines('tasks-sync-edges')
  const fresh = path.join(bench.root, 'nuevo.git')
  ok(bench.root, 'init', '-q', '--bare', '-b', 'main', fresh)
  ok(bench.one, 'remote', 'set-url', 'origin', fresh)
  const file = path.join(bench.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, repo: fresh } }, null, 2))
  commitAll(bench.one, 'otro remoto')
  const empty = sync(bench.one)
  assert.equal(empty.status, 0, empty.stderr)
  assert.match(empty.stdout, /origin todavía no tiene la rama del árbol/)
  const { tasks, ...rest } = config
  assert.ok(tasks)
  fs.writeFileSync(file, JSON.stringify(rest, null, 2))
  const off = sync(bench.one)
  assert.equal(off.status, 1)
  assert.match(off.stderr, /el modo de tareas no está prendido/)
  assert.equal(run(['tasks', 'sync', outsideTempRoot('tasks-sync-none')]).status, 2)
})

test('con held, integrate no toma el candado que ya tiene quien lo llama', () => {
  const bench = machines('tasks-sync-held')
  publish(bench.b)
  const lock = git(bench.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.lock').stdout.trim()
  fs.writeFileSync(lock, String(process.pid))
  process.env.CAUCE_SYNC_WAIT_MS = '300'
  try {
    assert.equal(S.integrate(bench.one).outcome, 'busy')
    assert.equal(S.integrate(bench.one, { held: true }).outcome, 'integrated')
  } finally { delete process.env.CAUCE_SYNC_WAIT_MS }
  assert.equal(fs.readFileSync(lock, 'utf8'), String(process.pid), 'el candado sigue siendo de quien llamó')
})
