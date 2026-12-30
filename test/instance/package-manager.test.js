'use strict'

// Caso 782: Cauce nombra y corre el gestor de paquetes del proyecto —npm, pnpm, yarn o bun—, no npm.

const { tempRoot, run, linkEngine, CLI } = require('../support/environment')
const { fakeCommand } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const PM = require('../../engine/core/package-manager')

const write = (root, file, text) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  fs.writeFileSync(path.join(root, file), text)
}
const LOCKS = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock', bun: 'bun.lock' }

test('el gestor sale de packageManager, si no del lockfile, y si no es npm', () => {
  for (const [manager, lock] of Object.entries(LOCKS)) {
    const root = tempRoot('cauce-pm-lock-')
    write(root, lock, '')
    assert.equal(PM.managerOf(root), manager, lock)
  }
  const root = tempRoot('cauce-pm-field-')
  assert.equal(PM.managerOf(root), 'npm')
  write(root, 'bun.lockb', '')
  assert.equal(PM.managerOf(root), 'bun')
  write(root, 'package-lock.json', '{}')
  assert.equal(PM.managerOf(root), 'npm', 'con dos lockfiles, el de npm')
  write(root, 'package.json', '{"packageManager":"yarn@4.19.0"}')
  assert.equal(PM.managerOf(root), 'yarn', 'lo declarado le gana a cualquier lockfile')
  write(root, 'package.json', '{ roto')
  assert.equal(PM.managerOf(root), 'npm', 'un manifiesto ilegible no lo corta')
})

test('un servicio de un monorepo usa el lockfile de su repositorio, y nunca el de una carpeta ajena', () => {
  const base = tempRoot('cauce-pm-mono-')
  write(base, 'bun.lock', '')
  write(base, 'repo/packages/api/package.json', '{}')
  const api = path.join(base, 'repo', 'packages', 'api')
  assert.equal(PM.managerOf(api), 'npm', 'sin repositorio no se sube')
  fs.mkdirSync(path.join(base, 'repo', '.git'))
  assert.equal(PM.managerOf(api), 'npm', 'y con repositorio no se pasa de su raíz')
  write(base, 'repo/pnpm-lock.yaml', '')
  assert.equal(PM.managerOf(api), 'pnpm')
})

test('al instalar manda lo que dice la carpeta, y si no dice nada, quien lanzó init', () => {
  const root = tempRoot('cauce-pm-install-')
  const by = (agent) => PM.installerOf(root, { npm_config_user_agent: agent })
  assert.equal(by('bun/1.3.14 npm/? node/v24.0.0 linux x64'), 'bun')
  assert.equal(by('pnpm/10.30.2 npm/? node/v24.0.0 linux x64'), 'pnpm')
  assert.equal(by(undefined), 'npm')
  assert.equal(by('otro/1.0'), 'npm')
  write(root, 'yarn.lock', '')
  assert.equal(by('bun/1.3.14'), 'yarn')
})

test('el comando que trae el motor fija la versión exacta en cada gestor', () => {
  const engine = '@ingeniomaps/cauce@latest'
  const command = (lock) => {
    const root = tempRoot('cauce-pm-add-')
    if (lock) write(root, lock, '')
    return [PM.addEngine(root), PM.installCommand(root), root]
  }
  assert.deepEqual(command('').slice(0, 2), [`npm install --save-exact --save-dev ${engine}`, 'npm install'])
  assert.deepEqual(command(LOCKS.yarn).slice(0, 2), [`yarn add --exact --dev ${engine}`, 'yarn install'])
  assert.deepEqual(command(LOCKS.bun).slice(0, 2), [`bun add --exact --dev ${engine}`, 'bun install'])
  const [add, install, root] = command(LOCKS.pnpm)
  assert.deepEqual([add, install], [`pnpm add --save-exact --save-dev ${engine}`, 'pnpm install'])
  write(root, 'pnpm-workspace.yaml', 'packages: []\n')
  assert.equal(PM.addEngine(root), `pnpm add --workspace-root --save-exact --save-dev ${engine}`)
  assert.equal(PM.installCommand(root), 'pnpm install')
  // `ops/` dentro del workspace del proyecto: sin la bandera, pnpm instala el proyecto y no la instancia.
  const ops = path.join(root, 'ops')
  write(ops, LOCKS.pnpm, '')
  assert.equal(PM.addEngine(ops), `pnpm add --ignore-workspace --save-exact --save-dev ${engine}`)
  assert.equal(PM.installCommand(ops), 'pnpm install --ignore-workspace')
})

test('sin nada propio, la instancia sigue al repositorio de arriba, también por un enlace', () => {
  const base = tempRoot('cauce-pm-member-')
  const ops = path.join(base, 'repo', 'ops')
  write(base, 'repo/bun.lock', '')
  fs.mkdirSync(path.join(base, 'repo', '.git'))
  fs.mkdirSync(ops)
  fs.symlinkSync(ops, path.join(base, 'link'))
  for (const at of [ops, path.join(base, 'link')]) {
    assert.match(PM.addEngine(at), /^bun add /)
    assert.equal(PM.installCommand(at), 'bun install')
  }
})

test('scan dicta los comandos con el gestor del proyecto', () => {
  const root = tempRoot('cauce-pm-scan-')
  for (const [manager, lock] of Object.entries(LOCKS)) {
    write(root, `${manager}/package.json`, '{"scripts":{"test":"node --test"}}')
    write(root, `${manager}/${lock}`, '')
  }
  const { services } = JSON.parse(run(['scan', root, '--json']).stdout)
  assert.deepEqual(Object.fromEntries(services.map((one) => [one.path, one.commands.test.command])),
    { npm: 'npm run test', pnpm: 'pnpm run test', yarn: 'yarn run test', bun: 'bun run test' })
})

// Con npm en un proyecto de otro gestor quedaba un `package-lock.json` ajeno al lado del suyo, y desde ahí Verify
// dejaba de usar el del proyecto.
test('init instala con el gestor del proyecto y no toca npm', () => {
  for (const manager of ['pnpm', 'bun', 'yarn']) {
    const base = tempRoot(`cauce-pm-init-${manager}-`)
    const repo = path.join(base, 'app')
    const bin = path.join(base, 'bin')
    fs.mkdirSync(bin)
    write(repo, 'package.json', '{"name":"app"}')
    write(repo, LOCKS[manager], '')
    const engine = path.resolve(__dirname, '..', '..')
    // Los gestores van falsos para no depender de la red ni de cuáles tenga la máquina: el del proyecto deja el motor
    // resoluble, que es lo que `init` espera de él, y cada uno anota que lo llamaron.
    for (const name of ['npm', 'pnpm', 'bun', 'yarn']) {
      fakeCommand(bin, name, `#!/usr/bin/env bash\necho "${name} $*" >> ${base}/called\n`
        + `mkdir -p node_modules/@ingeniomaps\nln -sfn ${engine} node_modules/@ingeniomaps/cauce\n`)
    }
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` }
    delete env.NODE_TEST_CONTEXT
    const made = spawnSync(process.execPath, [CLI, 'init', '.', '--mode', 'embedded', '--force', '--install'],
      { cwd: repo, encoding: 'utf8', env })
    assert.equal(made.status, 0, made.stderr)
    assert.equal(fs.readFileSync(path.join(base, 'called'), 'utf8'), `${manager} install\n`)
    assert.match(made.stdout, new RegExp(`· ${manager} install \\(el motor`))
  }
})

test('init no da por instalado un motor que no quedó en node_modules', () => {
  const base = tempRoot('cauce-pm-pnp-')
  const repo = path.join(base, 'app')
  const bin = path.join(base, 'bin')
  fs.mkdirSync(bin)
  write(repo, 'yarn.lock', '')
  // Un yarn falso que hace lo que el 4 sin configurar: termina bien y no deja `node_modules`.
  fakeCommand(bin, 'yarn', '#!/usr/bin/env bash\nexit 0\n')
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` }
  delete env.NODE_TEST_CONTEXT
  const made = spawnSync(process.execPath, [CLI, 'init', '.', '--mode', 'embedded', '--force', '--install'],
    { cwd: repo, encoding: 'utf8', env })
  assert.notEqual(made.status, 0)
  assert.match(made.stderr, /el motor no quedó en node_modules/)
  assert.match(made.stderr, /nodeLinker: node-modules/)
})

test('init sin instalar deja dicho el comando del gestor que lo lanzó', () => {
  const repo = tempRoot('cauce-pm-pending-')
  const env = { ...process.env, npm_config_user_agent: 'bun/1.3.14 npm/? node/v24.0.0 linux x64' }
  delete env.NODE_TEST_CONTEXT
  const made = spawnSync(process.execPath, [CLI, 'init', '--no-install'], { cwd: repo, encoding: 'utf8', env })
  assert.equal(made.status, 0, made.stderr)
  assert.match(made.stdout, /siguiente: cd ops && bun install/)
  assert.equal(fs.existsSync(path.join(repo, 'ops', 'yarn.lock')), false)
})

// Yarn 2 en adelante se niega a instalar en una carpeta sin lockfile que cuelga de otro proyecto.
test('init lanzado con yarn deja a la instancia un lockfile propio', () => {
  const repo = tempRoot('cauce-pm-yarn-')
  write(repo, 'package.json', '{"name":"app"}')
  const env = { ...process.env, npm_config_user_agent: 'yarn/4.19.0 npm/? node/v24.0.0 linux x64' }
  delete env.NODE_TEST_CONTEXT
  const made = spawnSync(process.execPath, [CLI, 'init', '--no-install'], { cwd: repo, encoding: 'utf8', env })
  assert.equal(made.status, 0, made.stderr)
  assert.equal(fs.readFileSync(path.join(repo, 'ops', 'yarn.lock'), 'utf8'), '')
  assert.equal(PM.managerOf(path.join(repo, 'ops')), 'yarn')
  // Embebida, el lockfile es el del proyecto y no se vacía.
  write(repo, 'yarn.lock', '# yarn lockfile v1\n')
  const again = spawnSync(process.execPath, [CLI, 'init', '.', '--mode', 'embedded', '--force', '--no-install'],
    { cwd: repo, encoding: 'utf8', env })
  assert.equal(again.status, 0, again.stderr)
  assert.equal(fs.readFileSync(path.join(repo, 'yarn.lock'), 'utf8'), '# yarn lockfile v1\n')
})

test('make upgrade trae el motor con el gestor de la instancia y para si no sabe cuál es', () => {
  const base = tempRoot('cauce-make-upgrade-')
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  // El gestor va falso: el real saldría a la red a bajar la última versión publicada.
  const bin = path.join(base, 'bin')
  fs.mkdirSync(bin)
  fakeCommand(bin, 'bun', `#!/usr/bin/env bash\necho "bun $*" > ${base}/called\n`)
  fs.writeFileSync(path.join(target, 'bun.lock'), '')
  const make = () => spawnSync('make', ['upgrade'], { cwd: target, encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } })
  const early = make()
  assert.notEqual(early.status, 0)
  assert.match(early.stderr, /Falta el motor que declara package\.json: instalá las dependencias/)
  assert.doesNotMatch(early.stderr, /Cannot find module/)
  assert.equal(fs.existsSync(path.join(base, 'called')), false)
  linkEngine(target)
  const made = make()
  assert.equal(made.status, 0, made.stdout + made.stderr)
  assert.equal(fs.readFileSync(path.join(base, 'called'), 'utf8'), 'bun add --exact --dev @ingeniomaps/cauce@latest\n')
})
