'use strict'

// Con qué gestor de paquetes trabaja un proyecto: npm, pnpm, yarn o bun (caso 782). Lo leen quien dicta un comando
// —`scan`, los mensajes— y quien lo corre —el guard de Verify, `init`—, para que los dos nombren el mismo.

const fs = require('node:fs')
const path = require('node:path')

// En orden: con dos lockfiles manda el primero, que es lo que el guard de Verify ya hacía con npm y pnpm.
const LOCKS = [['package-lock.json', 'npm'], ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'],
  ['bun.lockb', 'bun']]
const LOCKFILES = LOCKS.map(([file]) => file)
const NAMED = /^(npm|pnpm|yarn|bun)(?=[@/])/
const nameIn = (text) => (NAMED.exec(String(text || '')) || [''])[0]

// Lo que dice esta carpeta sola. `packageManager` primero: es donde el proyecto lo declara, y un lock puede ser resto.
function managerIn(dir) {
  let declared = ''
  try { declared = nameIn(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).packageManager) } catch {
    // Sin manifiesto, o ilegible: quedan los lockfiles.
  }
  if (declared) return declared
  const lock = LOCKS.find(([file]) => fs.existsSync(path.join(dir, file)))
  return lock ? lock[1] : ''
}

// De `dir` hasta la raíz de su repositorio: en un monorepo el lockfile está arriba del servicio. Sin repositorio, sólo
// `dir`: subir más leería lo de una carpeta ajena.
function upToRepository(dir) {
  const dirs = []
  // Por un enlace, los padres serían los del enlace y no los del repositorio.
  const real = fs.existsSync(dir) ? fs.realpathSync(dir) : path.resolve(dir)
  for (let at = real; ; at = path.dirname(at)) {
    dirs.push(at)
    if (fs.existsSync(path.join(at, '.git'))) return dirs
    if (at === path.dirname(at)) return dirs.slice(0, 1)
  }
}

const managerOf = (dir) => upToRepository(dir).map(managerIn).find(Boolean) || 'npm'

// El que instala en `dir`. Mira sólo esa carpeta: la instancia es un paquete propio aunque viva dentro de otro
// repositorio. Si todavía no dice nada, el que lanzó `init`, que se anuncia en el entorno (`pnpm dlx`, `bunx`, `npx`).
const installerOf = (dir, env = process.env) => managerIn(dir) || nameIn(env.npm_config_user_agent) || 'npm'

// Dentro del workspace de otro, pnpm sube hasta su raíz e instala eso, sin tocar esta carpeta y saliendo con 0.
function pnpmScope(dir, own = '') {
  const isWorkspace = (at) => fs.existsSync(path.join(at, 'pnpm-workspace.yaml'))
  if (isWorkspace(dir)) return own
  for (let at = path.resolve(dir); at !== path.dirname(at);) {
    at = path.dirname(at)
    if (isWorkspace(at)) return ' --ignore-workspace'
  }
  return ''
}

// Traer la última versión del motor fijándola exacta, que es lo que `pinEngine` necesita.
function addEngine(dir) {
  const engine = '@ingeniomaps/cauce@latest'
  const manager = managerOf(dir)
  if (manager === 'npm') return `npm install --save-exact --save-dev ${engine}`
  if (manager !== 'pnpm') return `${manager} add --exact --dev ${engine}`
  // En la raíz de un workspace, pnpm se niega a agregar sin esta bandera.
  return `pnpm add${pnpmScope(dir, ' --workspace-root')} --save-exact --save-dev ${engine}`
}

const installCommand = (dir, manager = managerOf(dir)) =>
  `${manager} install${manager === 'pnpm' ? pnpmScope(dir) : ''}`

// Las líneas que pone el gestor alrededor de un script, y no el script: el eco del comando, que npm 12
// escribe `npm notice run …`, y el aviso de que falló.
const MANAGER_NOISE = new RegExp('^(?:>|\\$ |npm notice|yarn run v1|error Command failed with exit code'
  + '|info Visit https://yarnpkg|error: script ".*" exited with code|\\W*ELIFECYCLE)')

module.exports = { LOCKFILES, MANAGER_NOISE, addEngine, installCommand, installerOf, managerOf }
