'use strict'

// Sacar la instancia sin llevarse el repositorio: qué se cuenta antes de borrar, qué se conserva en
// modo embebido y qué queda del `package.json` del anfitrión.

const { tempRoot, run, linkEngine } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Un sidecar con el wiring de claude y un workflow propio en el workspace: se van la instancia y su wiring, y lo
// propio queda.
test('destroy avisa qué se pierde y no borra hasta que se lo pidan dos veces', () => {
  const base = tempRoot('cauce-destroy-')
  const workspace = path.join(base, 'mono')
  const target = path.join(workspace, 'ops')
  fs.mkdirSync(workspace)
  assert.equal(run(['init', target, '--name', 'Mono', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(target)
  assert.equal(run(['automation', 'install', target, 'claude']).status, 0)
  fs.writeFileSync(path.join(workspace, '.claude', 'workflows', 'mio.js'), '// mío\n')

  // Una instancia recién creada no perdió nada todavía, y decir lo contrario es exagerar: los moldes
  // traen ejemplos comentados que una cuenta a mano lee como trabajo real.
  const warning = run(['destroy', target])
  assert.equal(warning.status, 1, 'sin --force no borra')
  assert.match(warning.stdout, /nada escrito todavía/)
  assert.match(warning.stdout, /saca el wiring de: claude/)
  assert.equal(fs.existsSync(path.join(target, 'planning')), true)

  // Lo del árbol de tareas compartido no se pierde al borrar la instancia, así que no se cuenta.
  const config = JSON.parse(fs.readFileSync(path.join(target, 'ops.config.json'), 'utf8'))
  fs.writeFileSync(path.join(target, 'ops.config.json'),
    JSON.stringify({ ...config, tasks: { repo: 'https://example.com/ops.git', branch: 'tasks' } }))
  fs.writeFileSync(path.join(target, 'organization', 'people.json'),
    JSON.stringify({ people: { ana: { ids: ['ana@example.com'] } } }))
  const tree = path.join(target, '..', 'ops-tasks', 'people', 'ana', 'human')
  fs.mkdirSync(tree, { recursive: true })
  fs.writeFileSync(path.join(tree, 'cuenta.md'), '---\ntask: x\nstatus: pendiente\norigin: Ready\n---\n\nAbrir.\n')
  fs.writeFileSync(path.join(target, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../ops-tasks' }))
  assert.match(run(['destroy', target], undefined, { CAUCE_OWNER: 'ana@example.com' }).stdout, /nada escrito todavía/)

  // Con trabajo escrito, lo enumera antes de tocar nada.
  fs.appendFileSync(path.join(target, 'planning', 'HUMAN_ACTIONS.md'), '| algo | pendiente | onboard | x |\n')
  assert.match(run(['destroy', target]).stdout, /1 acción\(es\) humana\(s\)/)

  const done = run(['destroy', target, '--force'])
  assert.equal(done.status, 0, done.stderr)
  assert.equal(fs.existsSync(target), false, 'la instancia se fue')
  assert.equal(fs.existsSync(path.join(workspace, '.claude', 'workflows', 'autobuild.js')), false, 'y su wiring')
  assert.equal(fs.readFileSync(path.join(workspace, '.claude', 'workflows', 'mio.js'), 'utf8'), '// mío\n')

  // Y no se lo puede apuntar a cualquier cosa.
  const foreign = run(['destroy', workspace])
  assert.equal(foreign.status, 2)
  assert.match(foreign.stderr, /no es una instancia de Cauce/)
})

// En modo embebido la instancia **es** el repositorio, así que borrar la carpeta se lleva el código del
// producto. Pasó de verdad sobre un caso de prueba: `destroy --force` dejó el directorio vacío.
test('destroy no se lleva el repositorio en modo embebido', () => {
  const base = tempRoot('cauce-emb-destroy-')
  const repo = path.join(base, 'app')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'src', 'main.rs'), 'fn main() {}\n')
  fs.writeFileSync(path.join(repo, 'Cargo.toml'), '[package]\nname = "app"\n')
  assert.equal(run(['init', repo, '--mode', 'embedded', '--force', '--name', 'App', '--no-install']).status, 0)

  const warning = run(['destroy', repo])
  assert.equal(warning.status, 1)
  assert.match(warning.stdout, /Sacar Cauce de/)
  assert.match(warning.stdout, /el código del repositorio no se toca/)

  assert.equal(run(['destroy', repo, '--force']).status, 0)
  assert.equal(fs.existsSync(path.join(repo, 'src', 'main.rs')), true, 'el código sigue')
  assert.equal(fs.readFileSync(path.join(repo, 'Cargo.toml'), 'utf8').includes('app'), true)
  assert.equal(fs.existsSync(path.join(repo, 'planning')), false, 'y lo de Cauce se fue')
  assert.equal(fs.existsSync(path.join(repo, 'ops.config.json')), false)

  // Lo que `init` escribió en npm también es de Cauce. Sobre un repo Rust dejaba un `package.json`
  // cuya única dependencia era el motor, y la salida decía «tu repositorio queda donde está» sin
  // nombrarlo: basura conspicua que nadie avisaba. Lo encontró el banco de pruebas, rehaciendo el caso.
  assert.equal(fs.existsSync(path.join(repo, 'package.json')), false,
    'el manifiesto que creó init se va con él')
})

// La inversa de `declareEngine` saca su clave y nada más: el manifiesto del repo anfitrión es suyo
// aunque hoy tenga poco, y borrarlo por venir vacío se lleva los scripts de alguien.
test('destroy respeta el package.json del repositorio y sólo saca su dependencia', () => {
  const base = tempRoot('cauce-emb-pkg-')
  const repo = path.join(base, 'app')
  fs.mkdirSync(repo, { recursive: true })
  fs.writeFileSync(path.join(repo, 'package.json'), `${JSON.stringify({
    name: 'app', version: '1.4.0', scripts: { build: 'tsc' }, devDependencies: { typescript: '^5' },
  }, null, 2)}\n`)
  assert.equal(run(['init', repo, '--mode', 'embedded', '--force', '--name', 'App', '--no-install']).status, 0)
  assert.match(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'), /@ingeniomaps\/cauce/)

  const done = run(['destroy', repo, '--force'])
  assert.equal(done.status, 0, done.stderr)
  const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
  assert.equal('@ingeniomaps/cauce' in (pkg.devDependencies || {}), false, 'la dependencia del motor se va')
  assert.deepEqual(pkg.devDependencies, { typescript: '^5' }, 'y las del proyecto quedan')
  assert.deepEqual(pkg.scripts, { build: 'tsc' })
  assert.equal(pkg.version, '1.4.0')
})

// Un manifiesto que no parsea no frena el destroy: quitar Cauce es lo que se pidió, y negarse por un
// archivo roto —que además puede haberlo roto otra cosa— deja la instancia a medio sacar.
test('destroy sigue aunque el package.json esté roto', () => {
  const base = tempRoot('cauce-emb-pkg-roto-')
  const repo = path.join(base, 'app')
  fs.mkdirSync(repo, { recursive: true })
  assert.equal(run(['init', repo, '--mode', 'embedded', '--force', '--name', 'App', '--no-install']).status, 0)
  fs.writeFileSync(path.join(repo, 'package.json'), '{ esto no es json\n')

  const done = run(['destroy', repo, '--force'])
  assert.equal(done.status, 0, done.stderr)
  assert.equal(fs.existsSync(path.join(repo, 'planning')), false, 'lo de Cauce se fue igual')
  assert.equal(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'), '{ esto no es json\n',
    'y el archivo roto se deja como estaba, sin adivinar qué quiso decir')
})

// `ops worktree` arma un árbol al lado del repositorio con su propia copia de la instancia. Borrarla dejaba ese
// árbol registrado en git sin nombrarlo: no se borra —puede tener trabajo sin commitear—, pero se dice.
test('destroy nombra los árboles de tarea que quedan en pie', () => {
  const { spawnSync } = require('node:child_process')
  const gitIn = (cwd, ...args) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args],
    { cwd, encoding: 'utf8' })
  const repo = path.join(tempRoot('cauce-destroy-arbol-'), 'app')
  fs.mkdirSync(repo, { recursive: true })
  assert.equal(gitIn(repo, 'init', '-q').status, 0)
  fs.writeFileSync(path.join(repo, 'README.md'), '# app\n')
  const target = path.join(repo, 'ops')
  assert.equal(run(['init', target, '--name', 'App', '--mode', 'sidecar', '--no-install']).status, 0)
  gitIn(repo, 'add', 'README.md', 'ops')
  assert.equal(gitIn(repo, 'commit', '-qm', 'init').status, 0)
  const tree = path.join(path.dirname(repo), 'app-alta')
  assert.equal(gitIn(repo, 'worktree', 'add', '-q', '-b', 'task/alta', tree).status, 0)

  const warning = run(['destroy', target])
  assert.match(warning.stdout, /quedan en pie 1 árbol\(es\) de tarea/)
  assert.match(warning.stdout, new RegExp(`${tree.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(task/alta\\)`))
  const done = run(['destroy', target, '--force'])
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /git worktree remove/)
  assert.equal(fs.existsSync(tree), true, 'el árbol no se borra: puede tener trabajo sin commitear')
})
