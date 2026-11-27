'use strict'

// Caso 578, por el CLI: `install` remite al límite y `doctor` lo repite mientras la instancia declare un repo de
// producto con git propio. La función sola la mira `test/repo/operating.test.js`; acá, que esté cableada.

const { tempRoot, linkEngine } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const CLI = path.resolve(__dirname, '..', '..', 'engine', 'cli', 'ops.js')

test('doctor repite el límite de los repos con git propio mientras estén declarados', () => {
  const base = tempRoot('cauce-hook-gap-cli-')
  const target = path.join(base, 'ops')
  fs.mkdirSync(path.join(base, 'home'))
  fs.mkdirSync(path.join(base, 'api'))
  const env = { ...process.env, HOME: path.join(base, 'home'), XDG_CONFIG_HOME: path.join(base, 'home', '.config') }
  for (const key of ['NODE_TEST_CONTEXT', 'OPS_ROOT', 'CLAUDE_PROJECT_DIR', 'CLAUDECODE']) delete env[key]
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key]
  const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })
  assert.equal(runCli(['init', target, '--name', 'P', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(target)
  const config = path.join(target, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')),
    workspaceRoots: [{ name: 'api', path: '../api' }] }))
  const doctor = () => {
    const one = runCli(['automation', 'doctor', target, 'claude'])
    return one.stdout + one.stderr
  }

  const installed = runCli(['automation', 'install', target, 'claude'])
  assert.equal(installed.status, 0, installed.stdout + installed.stderr)
  assert.match(installed.stdout,
    /repo de producto con git propio \(«Lo que Cauce no cubre», en ops\/planning\/OPERATING\.md\)/)
  assert.doesNotMatch(doctor(), /no corre los guards/, 'sin git propio no hay nada que repetir')

  assert.equal(spawnSync('git', ['init', '-q', path.join(base, 'api')], { env }).status, 0)
  assert.match(doctor(), /⚠ claude: una sesión abierta en \.\.\/api no corre los guards, porque tiene git propio/)
  // El `doctor` con que cierra `install` no lo repite: `install` acaba de decirlo.
  const again = runCli(['automation', 'install', target, 'claude'])
  const both = again.stdout + again.stderr
  assert.equal((both.match(/Lo que Cauce no cubre/g) || []).length, 1, both)
})
