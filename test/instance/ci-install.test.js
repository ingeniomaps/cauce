'use strict'

// Caso 782: el CI de una instancia y su ciclo mensual instalan con el gestor del proyecto. El guion elige sin el motor,
// que todavía no está instalado, así que lo que elige se compara con `core/package-manager.js`.

const { tempRoot, workflowStep } = require('../support/environment')
const { fakeCommand } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const PM = require('../../engine/core/package-manager')

const ROOT = path.resolve(__dirname, '..', '..')
const ci = fs.readFileSync(path.join(ROOT, 'template', '.github', 'workflows', 'ci.yml'), 'utf8')
const learning = fs.readFileSync(path.join(ROOT, 'automatization', 'github', 'cauce-learning.yml'), 'utf8')
const script = workflowStep(ci, '- name: Dependencias\n')

test('los dos workflows llevan el mismo guion y ninguno supone npm', () => {
  const block = learning.slice(learning.indexOf('  INSTALL: |\n') + 13)
  const lines = block.split('\n')
  const own = lines.slice(0, lines.findIndex((line) => line && !line.startsWith('    '))).map((line) => line.slice(4))
  assert.equal(own.join('\n').trim(), script.trim())
  assert.equal(learning.match(/run: bash -c "\$INSTALL"/g).length, 4)
  // `cache: npm` falla si no hay `package-lock.json`, antes de instalar nada.
  for (const text of [ci, learning]) assert.doesNotMatch(text, /cache: npm|run: npm ci/)
})

test('el guion corre la instalación congelada del gestor del proyecto', () => {
  const at = (files, manifest = {}, broken = '') => {
    const root = tempRoot('cauce-ci-install-')
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest))
    for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(root, file), text)
    const bin = path.join(root, 'bin')
    fs.mkdirSync(bin)
    // Gestores falsos que sólo anotan: los verdaderos bajarían paquetes de la red.
    for (const name of ['npm', 'pnpm', 'yarn', 'bun']) {
      fakeCommand(bin, name, `#!/usr/bin/env bash\necho "${name} $*" >> '${path.join(root, 'calls')}'\n`
        + (name === broken ? 'exit 7\n' : ''))
    }
    const done = spawnSync('bash', ['-e', '-c', script], { cwd: root, encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } })
    const calls = path.join(root, 'calls')
    return { root, status: done.status, stderr: done.stderr,
      calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [] }
  }
  for (const [files, manifest, expected] of [
    [{}, {}, ['npm ci']],
    [{ 'package-lock.json': '{}', 'pnpm-lock.yaml': '' }, {}, ['npm ci']],
    [{ 'pnpm-lock.yaml': '' }, {}, ['npm install -g pnpm', 'pnpm install --frozen-lockfile']],
    [{ 'pnpm-lock.yaml': '' }, { packageManager: 'pnpm@10.30.2+sha512.ab' },
      ['npm install -g pnpm@10.30.2', 'pnpm install --frozen-lockfile']],
    [{ 'bun.lock': '' }, {}, ['npm install -g bun', 'bun install --frozen-lockfile']],
    [{ 'bun.lockb': '' }, {}, ['npm install -g bun', 'bun install --frozen-lockfile']],
    [{ 'yarn.lock': '# yarn lockfile v1\n' }, {}, ['npm install -g yarn', 'yarn install --frozen-lockfile']],
    // Qué yarn escribe cada formato se midió de la 2.4.2 a la 4.19.0. Uno que no se conoce va con la última.
    ...[['6', '3'], ['8', '4.13'], ['9', '4.14'], ['10', '4'], ['11', '4']].map(([format, version]) => [
      { 'yarn.lock': `__metadata:\n  version: ${format}\n  cacheKey: 10c0\n\n"a@npm:1":\n  version: 7\n` }, {},
      [`npm install -g @yarnpkg/cli-dist@${version}`, 'yarn install --immutable']]),
    [{ 'yarn.lock': '__metadata:\r\n  version: 8\r\n\r\n"a@npm:1":\r\n  version: 7\r\n' }, {},
      ['npm install -g @yarnpkg/cli-dist@4.13', 'yarn install --immutable']],
    [{ 'yarn.lock': '' }, { packageManager: 'yarn@4.19.0' },
      ['npm install -g @yarnpkg/cli-dist@4.19.0', 'yarn install --immutable']],
  ]) {
    const done = at(files, manifest)
    assert.equal(done.status, 0, done.stderr)
    assert.deepEqual(done.calls, expected)
    assert.equal(expected.at(-1).split(' ')[0], PM.managerOf(done.root), 'el mismo que elige el motor')
  }
  // Lo eligió el guion y no alcanzó: tiene que decir qué hacer. Con la versión declarada, el error es de yarn.
  const rejected = at({ 'yarn.lock': '__metadata:\n  version: 8\n' }, {}, 'yarn')
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr, /con yarn@4\.13, .*declarala en packageManager/)
  const declared = at({ 'yarn.lock': '' }, { packageManager: 'yarn@4.19.0' }, 'yarn')
  assert.equal(declared.status, 1)
  assert.doesNotMatch(declared.stderr, /packageManager/)
  // Sin el yarn elegido seguiría con el que traiga la máquina, que en GitHub es el 1.
  const missing = at({ 'yarn.lock': '__metadata:\n  version: 8\n' }, {}, 'npm')
  assert.equal(missing.status, 7)
  assert.deepEqual(missing.calls, ['npm install -g @yarnpkg/cli-dist@4.13'])
  assert.match(at({}, { packageManager: 'otro@1.0.0' }).stderr, /no sabe instalar con otro/)
})
