'use strict'

// Caso 755, del lado del motor: `ops done` escribe el hito en la entrada, y `ops evidence --hito` devuelve los commits
// de lo cerrado de ese hito con el repositorio donde está cada uno.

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
const line = (slug) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ (service: api)\n`

function instance(name) {
  const base = tempRoot(name)
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const api = path.join(base, 'api')
  fs.mkdirSync(api)
  git(api, 'init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(target, 'planning', 'BACKLOG.md'), `# Backlog promovido\n\n## Hito uno — Uno\n\n`
    + `${line('alta')}${line('baja')}\n## Hito dos — Dos\n\n${line('otra')}`)
  return { api, planning: path.join(target, 'planning'), fields: path.join(base, 'campos.txt') }
}
const commitIn = (api, slug) => {
  fs.writeFileSync(path.join(api, `${slug}.txt`), `${slug}\n`)
  git(api, 'add', `${slug}.txt`)
  git(api, 'commit', '-qm', `feat: ${slug}`)
  return git(api, 'rev-parse', '--short', 'HEAD').stdout.trim()
}
const close = (at, slug) => {
  const sha = commitIn(at.api, slug)
  fs.writeFileSync(at.fields, FIELDS(`${sha} feat: ${slug} (api@main)`))
  const closed = run(['done', at.planning, slug, '--fields', at.fields])
  assert.equal(closed.status, 0, closed.stdout + closed.stderr)
  return sha
}

test('la entrada de done/ dice su hito, y evidence --hito devuelve los commits de lo cerrado de ese hito', () => {
  const at = instance('cauce-done-hito-')
  const first = close(at, 'alta')
  const second = close(at, 'baja')
  close(at, 'otra')
  assert.match(fs.readFileSync(path.join(at.planning, 'done', 'alta.md'), 'utf8'), /^ {2}hito: uno$/m)
  const listed = run(['evidence', at.planning, '--hito', 'uno', '--json'])
  assert.equal(listed.status, 0, listed.stderr)
  const real = fs.realpathSync(at.api)
  assert.deepEqual(JSON.parse(listed.stdout), { hito: 'uno', tasks: [
    { slug: 'alta', commits: [{ sha: first, repo: real }] },
    { slug: 'baja', commits: [{ sha: second, repo: real }] }] })
})

test('el hito lo escribe el motor: pasado en --fields se rechaza', () => {
  const at = instance('cauce-done-hito-campo-')
  const sha = commitIn(at.api, 'alta')
  fs.writeFileSync(at.fields, `${FIELDS(`${sha} feat: alta (api@main)`)}hito: dos\n`)
  const refused = run(['done', at.planning, 'alta', '--fields', at.fields])
  assert.equal(refused.status, 1, refused.stdout + refused.stderr)
  assert.match(refused.stderr, /campos que no se pasan: hito/)
})
