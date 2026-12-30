'use strict'

// Caso 782: `dependencies` con bun y yarn —lo de npm y pnpm está en `commit.test.js`—, y con qué gestor corre Verify.

const { tempRoot } = require('../support/environment')
const { blocked, git, initRepo } = require('../support/hooks-harness')
const { fakeCommand } = require('../support/fakes')
const { execute } = require('../../engine/hooks/run')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')

const BASE = { name: 'app', version: '1.0.0', scripts: { test: 'node --test' }, dependencies: { a: '1.0.0' } }

// El commit de un `package.json` que cambió sin su lockfile.
function commitOf(lock, change) {
  const root = tempRoot('ops-hook-deps-gestor-')
  initRepo(root)
  const write = (manifest) => fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest, null, 2))
  fs.writeFileSync(path.join(root, lock), '')
  write(BASE)
  git(['add', 'package.json', lock], root)
  git(['commit', '-q', '-m', 'base'], root)
  const next = structuredClone(BASE)
  change(next)
  write(next)
  git(['add', 'package.json'], root)
  return { cwd: root, tool_input: { command: 'git commit -m x' } }
}

const bin = (p) => { p.bin = { app: 'cli.js' } }

test('con bun y yarn pasa lo que no mueve su lockfile, y sólo eso', () => {
  for (const lock of ['bun.lock', 'bun.lockb', 'yarn.lock']) {
    for (const [what, change] of [
      ['un script', (p) => { p.scripts.cov = 'x' }],
      ['la versión', (p) => { p.version = '1.0.1' }],
      ['engines', (p) => { p.engines = { node: '>=24' } }],
    ]) {
      assert.doesNotThrow(() => execute('dependencies', commitOf(lock, change)), `${lock}: ${what}`)
    }
    for (const change of [
      (p) => { p.dependencies.a = '2.0.0' },
      (p) => { p.name = 'otra-app' },
      (p) => { p.workspaces = ['packages/*'] },
      (p) => { p.trustedDependencies = ['a'] },
      (p) => { p.scripts.postinstall = 'node setup.js' },
    ]) {
      blocked('dependencies', commitOf(lock, change), /sin actualizar su lockfile/)
    }
  }
  // La clave que los separa: yarn 4 la registra y bun no.
  assert.doesNotThrow(() => execute('dependencies', commitOf('bun.lock', bin)))
  blocked('dependencies', commitOf('yarn.lock', bin), /sin actualizar su lockfile/)
})

test('instalar global con bun o yarn también pide a una persona', () => {
  for (const command of ['bun add -g typescript', 'bun install --global typescript', 'yarn global add typescript']) {
    blocked('dependencies', { tool_input: { command } }, /Publicar paquetes/)
  }
  assert.doesNotThrow(() => execute('dependencies', { cwd: tempRoot('ops-hook-deps-local-'),
    tool_input: { command: 'bun add typescript' } }))
})

test('verify corre con el gestor de la carpeta real, también sin su lockfile en el commit y en un monorepo', (t) => {
  const root = tempRoot('ops-hook-verify-gestor-')
  initRepo(root)
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }
  // Un bun falso: deja escrito que lo llamaron, sin depender de que la máquina tenga bun.
  const bin = path.join(root, 'bin')
  const calls = path.join(root, 'calls.txt')
  fs.mkdirSync(bin)
  fakeCommand(bin, 'bun', `#!/usr/bin/env bash\necho "$@" >> '${calls}'\n`)
  const before = process.env.PATH
  t.after(() => { process.env.PATH = before })
  process.env.PATH = `${bin}:${before}`

  write('planning/.keep', '')
  write('ops.config.json', JSON.stringify({ workspaceRoots: [{ name: 'api', path: 'services/api' }] }))
  write('bun.lock', '')
  write('services/api/package.json', JSON.stringify({ name: 'api', scripts: { test: 'exit 1' } }))
  write('services/api/x.js', '')
  // Lo que queda sin stagear es lo que hace que el gate corra sobre la copia del índice.
  git(['add', 'services/api/package.json', 'services/api/x.js'], root)
  const commit = { cwd: root, tool_input: { command: 'git commit -m x' } }
  execute('verify', commit)
  assert.equal(fs.readFileSync(calls, 'utf8').trim(), 'run test')

  // El remate del gestor no tapa lo que dijo el script.
  fakeCommand(bin, 'bun', '#!/usr/bin/env bash\necho "$ exit 3"\necho "expected 3 to equal 4"\n'
    + 'echo \'error: script "test" exited with code 3\'\nexit 3\n')
  blocked('verify', commit, /test \(exit 3.*expected 3 to equal 4/)
  fakeCommand(bin, 'bun', '#!/usr/bin/env bash\necho \'error: script "seed.sql" sin permiso\'\necho listo\nexit 1\n')
  blocked('verify', commit, /error: script "seed\.sql" sin permiso/)

  // Sin ese gestor en la máquina, el bloqueo lo nombra en vez de parecer una prueba en rojo.
  fs.rmSync(path.join(bin, 'bun'))
  const tools = path.join(root, 'tools')
  fs.mkdirSync(tools)
  fs.symlinkSync(spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim(), path.join(tools, 'git'))
  process.env.PATH = tools
  blocked('verify', commit, /sin correr.*no se pudo lanzar `bun`/)
})
