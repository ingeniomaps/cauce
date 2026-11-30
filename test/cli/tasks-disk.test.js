'use strict'

// Caso 590: lo que `ops tasks sync` hace con los archivos del árbol —`engine/cli/tasks-disk.js`—, sobre el banco de dos
// máquinas: no pisa lo local, no escribe afuera del árbol ni a través de un symlink, y lo que no pudo dejar como llegó
// lo nombra.

const { outsideTempRoot } = require('../support/environment')
const { WHO, git, ok, rev, status, write, sync, commitAll, machines, publish } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const S = require('../../engine/cli/tasks-sync')
const D = require('../../engine/cli/tasks-disk')

test('lo que otra sesión escribe en una ruta que está por llegar no se pisa, y se dice', () => {
  const bench = machines('tasks-sync-race')
  publish(bench.b)
  const result = S.integrate(bench.one, { beforeWrite: () => write(bench.a, 'people/beto/b1', 'otra sesión\n') })
  assert.equal(result.outcome, 'integrated', result.reason)
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/beto/b1'), 'utf8'), 'otra sesión\n')
  assert.deepEqual(result.kept,
    [{ path: 'people/beto/b1', code: 'raced', why: 'cambió en disco mientras se integraba' }])
})

// Otra sesión que escribe justo antes de que sync aparte o borre el archivo, o lo crea antes de que sync lo escriba:
// se mete en `fs` porque es la única forma de caer en ese instante, y se saca al terminar.
function interleave(target, act) {
  const saved = { renameSync: fs.renameSync, rmSync: fs.rmSync, mkdirSync: fs.mkdirSync }
  let done = false
  const hit = (where) => { if (!done && where === target) { done = true; act() } }
  fs.renameSync = (from, ...rest) => { hit(from); return saved.renameSync(from, ...rest) }
  fs.rmSync = (where, ...rest) => { hit(where); return saved.rmSync(where, ...rest) }
  fs.mkdirSync = (where, ...rest) => { hit(where); return saved.mkdirSync(where, ...rest) }
  return () => Object.assign(fs, saved)
}

test('lo que otra sesión escribe en el instante de apartar el archivo, o de crearlo, no se pierde', () => {
  const bench = machines('tasks-sync-window')
  publish(bench.b)
  const b1 = path.join(bench.a, 'people/beto/b1')
  let restore = interleave(b1, () => fs.writeFileSync(b1, 'otra sesión\n'))
  let result
  try { result = S.integrate(bench.one) } finally { restore() }
  assert.equal(result.outcome, 'integrated', result.reason)
  assert.equal(fs.readFileSync(b1, 'utf8'), 'otra sesión\n')
  assert.deepEqual(result.kept.map((one) => [one.path, one.code]), [['people/beto/b1', 'raced']])
  assert.deepEqual(fs.readdirSync(path.dirname(b1)).filter((one) => one.startsWith('.cauce-sync')), [])
  publish(bench.b, { 'people/ana/nueva/n': 'publicada\n' }, [])
  const created = path.join(bench.a, 'people/ana/nueva/n')
  restore = interleave(path.dirname(created), () => write(bench.a, 'people/ana/nueva/n', 'otra sesión\n'))
  try { result = S.integrate(bench.one) } finally { restore() }
  assert.equal(fs.readFileSync(created, 'utf8'), 'otra sesión\n')
  assert.deepEqual(result.kept.map((one) => [one.path, one.code]), [['people/ana/nueva/n', 'raced']])
})

// Un commit armado con mktree sobre el árbol publicado: git no revisa al recibirlo lo que mktree deja armar.
function forged(b, entries) {
  const make = (args, input) => spawnSync('git', ['-C', b, ...args], { encoding: 'utf8', input,
    env: { ...process.env, ...WHO } }).stdout.trim()
  const blob = make(['hash-object', '-w', '--stdin'], 'x\n')
  const sub = make(['mktree'], `100644 blob ${blob}\tpwn\n`)
  const root = make(['mktree'], `${make(['ls-tree', 'HEAD'])}\n${entries.map((name) => `040000 tree ${sub}\t${name}`)
    .join('\n')}\n`)
  ok(b, 'push', '-q', 'origin', `${make(['commit-tree', root, '-p', 'HEAD', '-m', 'forjado'])}:refs/heads/tasks`)
}

test('un árbol publicado con rutas .git o .. se niega antes de mover la rama, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const bench = machines(`tasks-sync-dotgit-${mode}`, mode)
    forged(bench.b, ['.git', '..'])
    const head = rev(bench.a, 'HEAD')
    const refused = sync(bench.one)
    assert.equal(refused.status, 1, mode)
    assert.match(refused.stderr, /trae rutas que no se pueden escribir en el árbol: \.\.\/pwn, \.git\/pwn/, mode)
    assert.equal(rev(bench.a, 'HEAD'), head, mode)
    assert.deepEqual(status(bench.a), [], `${mode}: nada en stage`)
    assert.equal(fs.existsSync(path.join(path.dirname(bench.a), 'pwn')), false, mode)
  }
})

test('un commit local que choca con un archivo vuelto carpeta no pierde lo local', () => {
  const bench = machines('tasks-sync-df-local')
  write(bench.a, 'people/ana/a1', 'mío\n')
  commitAll(bench.a, 'local')
  ok(bench.b, 'rm', '-q', 'people/ana/a1')
  write(bench.b, 'people/ana/a1/x', 'carpeta\n')
  commitAll(bench.b, 'archivo a carpeta')
  ok(bench.b, 'push', '-q', 'origin', 'tasks')
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/ana/a1'), 'utf8'), 'mío\n')
  const result = S.integrate(bench.one)
  assert.equal(result.outcome, 'current')
  assert.match(done.stdout, /people\/ana\/a1 \(.*\)/)
  assert.match(done.stdout, /people\/ana\/a1\/x \(.*no es una carpeta/)
})

test('un rename de los dos lados deja lo local en disco y trae lo publicado', () => {
  const bench = machines('tasks-sync-rename')
  ok(bench.a, 'mv', 'people/ana/a1', 'people/ana/mio')
  commitAll(bench.a, 'renombro')
  ok(bench.b, 'mv', 'people/ana/a1', 'people/ana/suyo')
  commitAll(bench.b, 'renombra')
  ok(bench.b, 'push', '-q', 'origin', 'tasks')
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/ana/mio'), 'utf8'), 'base\n')
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/ana/suyo'), 'utf8'), 'base\n')
})

test('un archivo vuelto carpeta con el archivo modificado en local no corta a la mitad', () => {
  const bench = machines('tasks-sync-df')
  ok(bench.b, 'rm', '-q', 'people/ana/a1')
  write(bench.b, 'people/ana/a1/x', 'carpeta\n')
  commitAll(bench.b, 'archivo a carpeta')
  ok(bench.b, 'push', '-q', 'origin', 'tasks')
  write(bench.a, 'people/ana/a1', 'local\n')
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/ana/a1'), 'utf8'), 'local\n')
  assert.match(done.stdout, /people\/ana\/a1\/x \(people\/ana\/a1 no es una carpeta\)/)
})

test('una carpeta vuelta archivo llega, y el modo de un archivo también', () => {
  const bench = machines('tasks-sync-fd')
  ok(bench.b, 'rm', '-q', '-r', 'people/beto')
  write(bench.b, 'people/beto', 'ahora archivo\n')
  fs.chmodSync(path.join(bench.b, 'people/ana/a2'), 0o755)
  commitAll(bench.b, 'carpeta a archivo')
  ok(bench.b, 'push', '-q', 'origin', 'tasks')
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/beto'), 'utf8'), 'ahora archivo\n')
  assert.deepEqual(status(bench.a), [])
  fs.chmodSync(path.join(bench.b, 'people/ana/a2'), 0o644)
  commitAll(bench.b, 'sin ejecutable')
  ok(bench.b, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(bench.one).status, 0)
  assert.equal(fs.statSync(path.join(bench.a, 'people/ana/a2')).mode & 0o111, 0)
  assert.deepEqual(status(bench.a), [])
})

test('nada se escribe a través de un symlink, ni publicado ni local', () => {
  const bench = machines('tasks-sync-symlink')
  const away = path.join(bench.root, 'afuera')
  fs.mkdirSync(away)
  fs.symlinkSync('../ana', path.join(bench.b, 'people/beto/link'))
  commitAll(bench.b, 'link')
  ok(bench.b, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(bench.one).status, 0)
  assert.equal(fs.readlinkSync(path.join(bench.a, 'people/beto/link')), '../ana', 'un symlink interno llega')
  fs.rmSync(path.join(bench.b, 'people/beto/link'))
  write(bench.b, 'people/beto/link/pwn', 'adentro\n')
  // La misma ruta que afuera ya tiene, a través de un symlink local que git no sigue.
  fs.writeFileSync(path.join(away, 'igual'), 'igual\n')
  fs.symlinkSync(away, path.join(bench.a, 'people/ana/local'))
  write(bench.b, 'people/ana/local/igual', 'igual\n')
  write(bench.b, 'people/ana/local/nuevo', 'nuevo\n')
  commitAll(bench.b, 'link a carpeta')
  ok(bench.b, 'push', '-q', 'origin', 'tasks')
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(fs.readdirSync(away).sort(), ['igual'], 'nada escrito afuera')
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/beto/link/pwn'), 'utf8'), 'adentro\n')
  assert.deepEqual(fs.readdirSync(path.join(bench.a, 'people/ana')).sort(), ['a1', 'a2', 'local'], 'no entró a ana')
  assert.match(done.stdout, /people\/ana\/local\/igual \(people\/ana\/local es un symlink\)/)
  assert.match(done.stdout, /people\/ana\/local\/nuevo \(people\/ana\/local es un symlink\)/)
})

test('dos symlinks publicados que encadenados salen del árbol se niegan', () => {
  const bench = machines('tasks-sync-symlink-chain')
  fs.symlinkSync('..', path.join(bench.b, 'people/a'))
  fs.symlinkSync('a/../../x', path.join(bench.b, 'people/l'))
  commitAll(bench.b, 'cadena')
  ok(bench.b, 'push', '-q', 'origin', 'tasks')
  const head = rev(bench.a, 'HEAD')
  const refused = sync(bench.one)
  assert.equal(refused.status, 1)
  assert.ok(refused.stderr.includes('symlinks que apuntan afuera del árbol: people/l → a/../../x'), refused.stderr)
  assert.equal(rev(bench.a, 'HEAD'), head)
  assert.equal(fs.existsSync(path.join(bench.a, 'people/l')), false)
})

test('lo que quedó apartado de un sync que murió se lista, sin borrarlo', () => {
  const bench = machines('tasks-sync-leftover')
  publish(bench.b)
  write(bench.a, 'people/ana/.cauce-sync-999-1', 'lo apartado\n')
  write(bench.a, '.cauce-sync-999-2', 'en la raíz\n')
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout,
    /quedaron apartados de un sync anterior: \.cauce-sync-999-2, people\/ana\/\.cauce-sync-999-1/)
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/ana/.cauce-sync-999-1'), 'utf8'), 'lo apartado\n')
  assert.deepEqual(S.integrate(bench.one).leftovers, ['.cauce-sync-999-2', 'people/ana/.cauce-sync-999-1'])
})

test('un symlink publicado que apunta afuera del árbol se niega antes de mover la rama', () => {
  for (const target of ['/etc', '../../../afuera', '../../.git/hooks']) {
    const bench = machines('tasks-sync-symlink-out')
    fs.symlinkSync(target, path.join(bench.b, 'people/beto/link'))
    commitAll(bench.b, 'link afuera')
    ok(bench.b, 'push', '-q', 'origin', 'tasks')
    const head = rev(bench.a, 'HEAD')
    const refused = sync(bench.one)
    assert.equal(refused.status, 1, target)
    const named = `symlinks que apuntan afuera del árbol: people/beto/link → ${target}`
    assert.ok(refused.stderr.includes(named), `${target}: ${refused.stderr}`)
    assert.equal(rev(bench.a, 'HEAD'), head, target)
    assert.equal(fs.existsSync(path.join(bench.a, 'people/beto/link')), false, target)
  }
})

test('un commit local que borra lo que el remoto modificó deja el borrado pendiente', () => {
  const bench = machines('tasks-sync-local-delete')
  ok(bench.a, 'rm', '-q', 'people/ana/a1')
  ok(bench.a, 'commit', '-q', '-m', 'borro a1')
  publish(bench.b, { 'people/ana/a1': 'remoto\n' }, [])
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.equal(fs.existsSync(path.join(bench.a, 'people/ana/a1')), false, 'el borrado se mantiene en disco')
  assert.deepEqual(status(bench.a), [' D people/ana/a1'])
  assert.match(done.stdout, /people\/ana\/a1 \(chocó al rebasar un commit local\)/)
})

test('una ruta que no se puede escribir queda en la lista con su porqué, y el resto llega', () => {
  const bench = machines('tasks-sync-eacces')
  publish(bench.b, { 'people/ana/nueva': 'x\n', 'people/beto/b1': 'B1\n' }, [])
  fs.chmodSync(path.join(bench.a, 'people/ana'), 0o555)
  let done
  try { done = sync(bench.one) } finally { fs.chmodSync(path.join(bench.a, 'people/ana'), 0o755) }
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /people\/ana\/nueva \(no se pudo escribir: EACCES\)/)
  assert.equal(fs.readFileSync(path.join(bench.a, 'people/beto/b1'), 'utf8'), 'B1\n')
})

test('un cambio en stage que el índice deja de tener se dice, con su blob', () => {
  const bench = machines('tasks-sync-staged')
  publish(bench.b, { 'people/ana/a1': 'remoto\n' }, [])
  write(bench.a, 'people/ana/a1', 'en stage\n')
  ok(bench.a, 'add', 'people/ana/a1')
  const blob = rev(bench.a, ':people/ana/a1')
  write(bench.a, 'people/ana/a1', 'en disco\n')
  const done = sync(bench.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, new RegExp(`people/ana/a1 estaba en stage .*git cat-file -p ${blob.slice(0, 8)}`))
})

test('align decide el archivo por lo que hay en disco, y las rutas y sus padres se juzgan sin tocar el disco', () => {
  const table = [
    [{ before: 'a', after: 'b', disk: 'a' }, 'update'],
    [{ before: 'a', after: null, disk: 'a' }, 'remove'],
    [{ before: 'a', after: 'b', disk: 'b' }, 'index-only'],
    [{ before: 'a', after: null, disk: null }, 'index-only'],
    [{ before: 'a', after: 'b', disk: 'c' }, 'keep-local'],
    [{ before: 'a', after: null, disk: 'c' }, 'keep-local'],
    [{ before: null, after: 'b', disk: 'c' }, 'keep-local'],
    [{ before: null, after: 'b', disk: null }, 'update'],
    [{ before: 'a', after: 'b', disk: 'a', conflicted: true }, 'keep-local'],
    [{ before: null, after: 'b', disk: null, conflicted: true }, 'update'],
    [{ before: 'a', after: 'a', disk: 'a' }, 'update'],
    [{ before: 'a', after: 'a', disk: 'c' }, 'keep-local'],
  ]
  for (const [input, expected] of table) assert.equal(D.align(input), expected, JSON.stringify(input))
  assert.equal(D.invalid('people/ana/a1'), false)
  for (const rel of ['../fuera', '/etc/passwd', '', '.git/config', 'x/.GIT/HEAD', 'a/./b', 'a//b', 'x/..']) {
    assert.equal(D.invalid(rel), true, rel)
  }
  for (const [rel, target, expected] of [['p/l', '../ana', false], ['p/l', 'x/y', false], ['p/l', '/etc', true],
    ['p/l', '../../afuera', true], ['p/l', '../.git/hooks', true], ['p/q/l', '../../p', false],
    // Dos symlinks encadenados: `a` lleva a la raíz y `l` sube desde ahí, aunque normalizado parezca adentro.
    ['people/a', '..', false], ['people/l', 'a/../../x', true], ['p/l', 'x/../y', true]]) {
    assert.equal(D.escapes(rel, target), expected, `${rel} → ${target}`)
  }
  assert.equal(D.parentProblem([{ rel: 'a', kind: 'dir' }, { rel: 'a/b', kind: null }]), '')
  assert.equal(D.parentProblem([{ rel: 'a', kind: 'symlink' }]), 'a es un symlink')
  assert.equal(D.parentProblem([{ rel: 'a', kind: 'dir' }, { rel: 'a/b', kind: 'file' }]), 'a/b no es una carpeta')
})

// Caso 617: `relocate` mueve la entrada marcada al archivo sin escribir a través de un symlink ni pisar nada.
test('relocate no mueve si el destino existe o aparece, si cambió en disco, si no puede escribir o si un padre es un '
  + 'symlink, y deja el original', () => {
  const root = path.join(outsideTempRoot('tasks-disk-relocate'), 'arbol')
  const was = Buffer.from('- [x] **a** — a\n  owner: ana\n')
  write(root, 'done/a.md', was.toString())
  const intact = () => assert.equal(fs.readFileSync(path.join(root, 'done/a.md'), 'utf8'), was.toString())
  write(root, 'archive/d1/done/a.md', 'otra\n')
  assert.equal(D.relocate(root, 'done/a.md', 'archive/d1/done/a.md', was, 'x').code, 'exists')
  intact()
  assert.equal(fs.readFileSync(path.join(root, 'archive/d1/done/a.md'), 'utf8'), 'otra\n')
  assert.equal(D.relocate(root, 'done/a.md', 'archive/d2/done/a.md', Buffer.from('antes\n'), 'x').code, 'raced')
  intact()
  const outside = path.join(path.dirname(root), 'afuera')
  fs.mkdirSync(outside)
  fs.symlinkSync(outside, path.join(root, 'archive', 'd3'))
  assert.equal(D.relocate(root, 'done/a.md', 'archive/d3/done/a.md', was, 'x').code, 'unsafe-parent')
  intact()
  assert.deepEqual(fs.readdirSync(outside), [])
  assert.deepEqual(fs.readdirSync(path.join(root, 'done')), ['a.md'], 'sin restos apartados')
  assert.equal(D.relocate(root, 'done/b.md', 'archive/d4/done/b.md', was, 'x').code, 'raced', 'sin el original')
  // Otra sesión que crea el destino y vuelve a escribir el original en el instante de crear la carpeta.
  const file = path.join(root, 'done/a.md')
  let restore = interleave(path.join(root, 'archive/d5/done'), () => {
    write(root, 'archive/d5/done/a.md', 'suya\n')
    fs.writeFileSync(file, 'otra sesión\n')
  })
  let kept
  try { kept = D.relocate(root, 'done/a.md', 'archive/d5/done/a.md', was, 'x') } finally { restore() }
  assert.equal(kept.code, 'exists')
  assert.match(kept.why, /; lo tuyo quedó en .+\.cauce-sync-/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'otra sesión\n')
  const aside = fs.readdirSync(path.join(root, 'done')).find((one) => one.startsWith('.cauce-sync-'))
  fs.rmSync(file)
  fs.renameSync(path.join(root, 'done', aside), file)
  intact()
  restore = interleave(path.join(root, 'archive/d6/done'), () => fs.mkdirSync(path.join(root, 'archive/d6'),
    { mode: 0o500 }))
  try { kept = D.relocate(root, 'done/a.md', 'archive/d6/done/a.md', was, 'x') } finally { restore() }
  assert.equal(kept.code, 'write-failed', JSON.stringify(kept))
  intact()
  assert.equal(D.relocate(root, 'done/a.md', 'archive/d4/done/a.md', was, 'marcada\n'), null)
  assert.equal(fs.existsSync(path.join(root, 'done/a.md')), false)
  assert.equal(fs.readFileSync(path.join(root, 'archive/d4/done/a.md'), 'utf8'), 'marcada\n')
})
