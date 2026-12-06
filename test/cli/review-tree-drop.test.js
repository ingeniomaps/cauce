'use strict'

// Caso 636: el retiro del árbol de la revisión al cerrarla y el aviso de `check`, por la CLI.

const { git } = require('../support/tasks-bench')
const { REVIEWER, as, said, reviewBench } = require('../support/review-bench')
const RT = require('../../engine/core/review-trees')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'
const listed = (repo) => git(repo, 'worktree', 'list', '--porcelain').stdout
const close = (at) => {
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  return as(REVIEWER, at.two, ['done', at.p2, 'dividir', '--fields', fields, '--reviewer'])
}
const taken = (label, mode = 'sidecar') => {
  const at = reviewBench(label, mode)
  const take = as(REVIEWER, at.two, ['review-take', at.p2, 'dividir'])
  assert.equal(take.status, 0, said(take))
  assert.ok(fs.existsSync(at.tree), 'review-take armó el árbol')
  return at
}

test('ops done --reviewer retira el árbol limpio de la revisión, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = taken(`636-drop-${mode}`, mode)
    const closed = close(at)
    assert.equal(closed.status, 0, `${mode}: ${said(closed)}`)
    assert.ok(!fs.existsSync(at.tree), `${mode}: el árbol sigue en disco`)
    assert.doesNotMatch(listed(at.api2), new RegExp(`${path.basename(at.tree)}\\n`), `${mode}: sigue registrado`)
    assert.match(closed.stdout, /árbol de la revisión retirado: /, mode)
  }
})

test('un árbol con cambios o que se movió del commit revisado se queda, y el cierre dice cómo retirarlo', () => {
  const dirty = taken('636-dirty')
  fs.writeFileSync(path.join(dirty.tree, 'nota.txt'), 'trabajo de quien revisa\n')
  const one = close(dirty)
  assert.equal(one.status, 0, said(one))
  assert.ok(fs.existsSync(path.join(dirty.tree, 'nota.txt')), 'borró trabajo sin commitear')
  assert.match(said(one), /el árbol de la revisión queda en .*: tiene cambios sin commitear/)
  assert.match(said(one), /git -C \S+ worktree remove \S+/)

  const moved = taken('636-moved')
  fs.writeFileSync(path.join(moved.tree, 'nota.txt'), 'x\n')
  for (const args of [['add', '--', 'nota.txt'], ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'x']]) {
    assert.equal(git(moved.tree, ...args).status, 0)
  }
  const two = close(moved)
  assert.equal(two.status, 0, said(two))
  assert.ok(fs.existsSync(moved.tree), 'borró un árbol con un commit que ningún ref alcanza')
  assert.match(said(two), /el árbol de la revisión queda en .*: no está en el commit revisado/)
})

test('lo que cerró otra persona lo avisa check, con el comando, y deja de avisarlo al retirarlo', () => {
  const at = taken('636-third')
  assert.doesNotMatch(said(as(REVIEWER, at.two, ['check', at.p2])), /el árbol de la revisión de dividir sigue/,
    'avisa con la revisión abierta')
  const done = path.join(at.b, 'done', 'dividir.md')
  fs.mkdirSync(path.dirname(done), { recursive: true })
  fs.writeFileSync(done, '- [x] **dividir** — Hace dividir.\n  owner: ana\n  reviewer: zoe\n')
  // En una rama es el árbol de una tarea de esta máquina, no una revisión: no se avisa.
  assert.equal(git(at.tree, 'switch', '-q', '-c', 'trabajo').status, 0)
  assert.doesNotMatch(said(as(REVIEWER, at.two, ['check', at.p2])), /el árbol de la revisión de dividir sigue/)
  assert.equal(git(at.tree, 'switch', '-q', '--detach', 'HEAD').status, 0)
  const checked = as(REVIEWER, at.two, ['check', at.p2])
  const quoted = at.tree.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  assert.match(said(checked),
    new RegExp(`el árbol de la revisión de dividir sigue en ${quoted}, y la tarea ya cerró: retiralo con git -C \\S+ `
      + 'worktree remove'))
  assert.equal(git(at.api2, 'worktree', 'remove', at.tree).status, 0)
  assert.doesNotMatch(said(as(REVIEWER, at.two, ['check', at.p2])), /el árbol de la revisión de dividir sigue/)
})

test('la decisión no borra nada y se niega con el checkout principal, el home, la raíz y lo que no es el árbol', () => {
  const at = taken('636-decide')
  const commit = git(at.tree, 'rev-parse', 'HEAD').stdout.trim()
  const ask = (target) => RT.keepReason({ repo: at.api2, slug: 'dividir', commit, target })
  assert.equal(ask(at.tree), '')
  const targets = [at.api2, os.homedir(), path.parse(at.root).root, path.join(at.root, 'otra'), `${at.api2}-otra`]
  for (const target of targets) {
    assert.notEqual(ask(target), '', target)
  }
  const loose = `${at.api2}-suelto`
  assert.equal(git(at.api2, 'worktree', 'add', '-q', '--detach', loose, commit).status, 0)
  assert.match(ask(loose), /no es el árbol de la revisión de dividir/)
  assert.ok(fs.existsSync(at.tree) && fs.existsSync(at.api2) && fs.existsSync(loose), 'decidir borró algo')
  assert.match(RT.keepReason({ repo: at.api2, slug: 'dividir', commit: 'f'.repeat(40), target: at.tree }),
    /no está en el commit revisado/)
})

test('la decisión se queda con el árbol en una rama, sin ref, sin registrar o enlazado, y no borra nada', () => {
  const at = taken('636-reasons')
  const commit = git(at.tree, 'rev-parse', 'HEAD').stdout.trim()
  const ask = (head = commit) => RT.keepReason({ repo: at.api2, slug: 'dividir', commit: head, target: at.tree })
  const id = ['-c', 'user.email=t@t', '-c', 'user.name=t']
  assert.equal(git(at.tree, ...id, 'commit', '-q', '--allow-empty', '-m', 'suelto').status, 0)
  assert.match(ask(git(at.tree, 'rev-parse', 'HEAD').stdout.trim()), /su commit no lo alcanza ningún ref/)
  assert.equal(git(at.tree, 'switch', '-q', '-c', 'revision', commit).status, 0)
  assert.match(ask(), /está en una rama/)
  assert.equal(git(at.api2, 'worktree', 'remove', '--force', at.tree).status, 0)
  fs.mkdirSync(at.tree)
  assert.match(ask(), /no es un árbol de/)
  fs.rmdirSync(at.tree)
  fs.symlinkSync(at.api2, at.tree)
  assert.match(ask(), /es un enlace/)
  assert.ok(fs.existsSync(path.join(at.api2, '.git')), 'decidir tocó el repositorio')
})
