'use strict'

// Caso 756, del lado del motor: `ops done` no escribe una entrada cuyo commit no está en su repositorio, y sí la
// escribe con el commit real. El porqué está en `absentCommits`.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args],
  { cwd, encoding: 'utf8' })
const FIELDS = (commit) => 'done: hecho; npm test → exit 0\nqa: observado por el camino real\n'
  + `tests: n/a — sin superficie\ncommit: ${commit}\nreview: n/a — sin revisor\ncritique: n/a — lite\n`

function instance(name) {
  const base = tempRoot(name)
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const api = path.join(base, 'api')
  fs.mkdirSync(api)
  git(api, 'init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(api, 'archivo.txt'), 'x\n')
  git(api, 'add', 'archivo.txt')
  git(api, 'commit', '-qm', 'base')
  fs.writeFileSync(path.join(target, 'planning', 'BACKLOG.md'), '# Backlog promovido\n\n## Hito uno — Uno\n\n'
    + '- [ ] **alta** [lite] — Alta. _Aceptación: anda._ (service: api)\n')
  return { target, planning: path.join(target, 'planning'), sha: git(api, 'rev-parse', '--short', 'HEAD').stdout.trim(),
    fields: path.join(base, 'campos.txt') }
}

test('ops done no escribe una entrada que cita un commit que su repositorio no tiene', () => {
  const at = instance('cauce-done-commit-')
  fs.writeFileSync(at.fields, FIELDS('deadbee feat: alta (api@main)'))
  const refused = run(['done', at.planning, 'alta', '--fields', at.fields])
  assert.equal(refused.status, 1, refused.stdout + refused.stderr)
  assert.match(refused.stderr, /el commit deadbee no está en su repositorio/)
  assert.equal(fs.existsSync(path.join(at.planning, 'done', 'alta.md')), false)
  fs.writeFileSync(at.fields, FIELDS(`${at.sha} feat: alta (api@main)`))
  const closed = run(['done', at.planning, 'alta', '--fields', at.fields])
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  assert.ok(fs.existsSync(path.join(at.planning, 'done', 'alta.md')))
})

// Lo que no se puede mirar no frena: el repositorio que nombra no está en esta máquina.
test('ops done escribe la entrada cuyo commit no se puede comprobar acá', () => {
  const at = instance('cauce-done-commit-ajeno-')
  fs.writeFileSync(at.fields, FIELDS('1234567 feat: alta (web@main)'))
  const closed = run(['done', at.planning, 'alta', '--fields', at.fields])
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
})
