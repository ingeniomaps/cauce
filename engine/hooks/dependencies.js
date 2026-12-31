'use strict'

// El guard `dependencies`: un manifiesto y su lockfile viajan juntos en un commit, y publicar o instalar
// global pide una persona. Es del grupo `pre-shell`, pero a diferencia de los de `shell.js` no decide sólo
// con el texto del comando: lee el índice y los dos lados del `package.json`. Vive aparte desde el caso 407,
// porque lo que lo hace cambiar es la medición de un gestor nuevo, no una forma nueva de esquivar un guard.

const fs = require('node:fs')
const path = require('node:path')
const { commandOf, cwdOf, block, isCommit, stagedForCommit, opsRoot } = require('./input')
const AP = require('./approval')
const { run } = require('./shell')
const { SAME_COMMAND } = require('./quoting')

// Un `package.json` cambia sin tocar nada de lo que su lockfile registra: un script, una descripción, la
// configuración de una herramienta. Frenar eso por la sola presencia del archivo en el índice obligaba a
// pedir permiso por un cambio sin riesgo (caso 181). Se deja pasar sólo lo medido, y lo demás frena como
// antes, incluido lo que no se puede comparar.
//
// La lista salió de correr `npm install --package-lock-only` con npm 11.16.0 cambiando una clave por vez:
// las claves name, version, license, engines, bin, funding, workspaces, os y cpu, y los scripts preinstall,
// install y postinstall, sí mueven el lock. Con pnpm 10.30.2 y `pnpm install --lockfile-only`, la misma
// medición: todas éstas son inertes también —incluidos los scripts de instalación y las claves que npm sí
// registra—, y lo que mueve su lock es `pnpm.overrides`, `resolutions` y `pnpm.patchedDependencies`, que no
// están en la lista y por eso no aflojan (caso 375). Los scripts de instalación se siguen tratando como en
// npm: es más estricto que lo medido y cuesta un rechazo raro, no un lock viejo.
//
// Con bun 1.3.14 (`bun install --lockfile-only`) y yarn 1.22.22 y 4.19.0 (`--mode=update-lockfile` en la 4), en la raíz
// y en un paquete de un workspace, lo que se afloja además de lo de npm no movió el lock, y el install congelado lo
// aceptó. El nombre de un paquete del workspace sí mueve el de bun, y `name` y `bin` el de yarn 4, que comparte archivo
// con la 1: por eso no están (caso 782). `workspaces` tampoco: agregar un paquete puede traer dependencias.
//
// Por gestor: con una sola lista, lo que npm registra frenaba también con pnpm, como cada bump de versión (caso 403).
const NPM_INERT = ['scripts', 'description', 'keywords', 'author', 'repository', 'homepage', 'bugs', 'private',
  'type', 'main', 'files', 'exports', 'config', 'jest', 'eslintConfig', 'prettier']
const YARN_INERT = [...NPM_INERT, 'version', 'license', 'engines', 'funding', 'os', 'cpu']
const BUN_INERT = new Set([...YARN_INERT, 'bin'])
const INERT_KEYS = { 'package-lock.json': new Set(NPM_INERT), 'yarn.lock': new Set(YARN_INERT),
  'bun.lock': BUN_INERT, 'bun.lockb': BUN_INERT,
  'pnpm-lock.yaml': new Set([...BUN_INERT, 'name', 'workspaces']) }
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall']

// Un solo lockfile, de un gestor medido. Dos a la vez no aflojan: cuál manda lo decide el gestor que corra.
function lockUnaffected(dir, file, lockfiles, index) {
  if (path.basename(file) !== 'package.json' || !Object.hasOwn(INERT_KEYS, lockfiles.join())) return false
  const read = (ref) => {
    const shown = run('git', ['-C', dir, 'show', `${ref}:${file}`], dir, index)
    if (!shown.ok) return null
    try { return JSON.parse(shown.output) } catch { return null }
  }
  const before = read('HEAD')
  const after = read('')
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false
  const same = (one, other) => JSON.stringify(one) === JSON.stringify(other)
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !same(before[key], after[key]))
  if (changed.some((key) => !INERT_KEYS[lockfiles[0]].has(key))) return false
  const scripts = (one) => (one && typeof one.scripts === 'object' ? one.scripts : {}) || {}
  return INSTALL_SCRIPTS.every((name) => same(scripts(before)[name], scripts(after)[name]))
}

function dependencies(input) {
  if (process.env.OPS_DEPENDENCIES_OVERRIDE === '1') return
  const command = commandOf(input)
  const unsafePackageCommand = /\b(?:npm|pnpm|yarn|bun)\s+publish\b/.test(command)
    || new RegExp(String.raw`\b(?:npm|pnpm|yarn|bun)\s+(?:install|add)\b${SAME_COMMAND}*(?:\s-g\b|\s--global\b)`)
      .test(command) || /\byarn\s+global\s+add\b/.test(command)
  if (unsafePackageCommand) {
    block('Publicar paquetes o instalar dependencias globales requiere una acción humana explícita.')
  }
  if (!isCommit(command)) return
  const { dir, staged, index: commitIndex = {} } = stagedForCommit(command, cwdOf(input), input)
  const manifests = new Set(['package.json', 'pyproject.toml', 'requirements.txt', 'go.mod', 'Cargo.toml'])
  const locks = new Set([
    'package-lock.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'bun.lock',
    'bun.lockb',
    'poetry.lock',
    'uv.lock',
    'go.sum',
    'Cargo.lock',
  ])
  const byDir = new Map()
  for (const file of staged) {
    const base = path.basename(file)
    if (!manifests.has(base) && !locks.has(base)) continue
    const parent = path.dirname(file)
    const state = byDir.get(parent) || { manifests: [], locks: [] }
    state[manifests.has(base) ? 'manifests' : 'locks'].push(base)
    byDir.set(parent, state)
  }
  // Lo que se juzga acá es el archivo staged, así que la aprobación por ruta lo expresa: autorizar
  // `package.json` dice «este manifiesto va sin su lock a propósito» y deja de valer en cuanto el
  // conjunto cambie. La rama de publicar no pasa por acá y no tiene ruta: sigue arriba, con su variable.
  // Devuelve las rutas del índice, que es lo que `lockUnaffected` sabe leer; se aprueban con `key`.
  const key = AP.inRepo(dir)
  const unapproved = (parent, names) => {
    const files = names.map((name) => path.posix.join(parent === '.' ? '' : parent, name))
    const left = new Set(AP.pendingNow(opsRoot(input), files.map(key), input))
    return files.filter((file) => left.has(key(file)))
  }
  // Un lock cuenta si está en disco **o** si el commit lo va a llevar, y la unión no es un detalle: el
  // disco solo perdía el que alguien borró del árbol sin stagear el borrado —sigue en el índice, sigue
  // en el próximo commit— y ahí la comprobación dejaba de dispararse justo cuando más hacía falta. Es
  // la misma forma que `verify` en chico. El índice se lee una vez y sólo si hay algo que decidir.
  const index = byDir.size ? run('git', ['-C', dir, 'ls-files'], dir, commitIndex) : { ok: true, output: '' }
  if (!index.ok) {
    block(`no se pudo leer el índice de ${dir}, así que no hay cómo saber qué lockfiles va a llevar el `
      + 'commit.')
  }
  const inIndex = new Set(index.output.split('\n').filter(Boolean))
  for (const [parent, state] of byDir) {
    const inParent = (name) => (parent === '.' ? name : path.posix.join(parent, name))
    // La regla de «varios lockfiles» sí es sobre el disco y sólo sobre el disco: lo que rompe ahí es que
    // el gestor que corra elija uno, y el que corre lee el árbol.
    const onDisk = [...locks].filter((name) => fs.existsSync(path.join(dir, parent, name)))
    const existingLocks = [...new Set([...onDisk, ...[...locks].filter((n) => inIndex.has(inParent(n)))])]
    if (onDisk.length > 1) {
      block(`${key(parent)}: hay varios lockfiles (${onDisk.join(', ')}). Conserva uno solo.`)
    }
    const manifests = unapproved(parent, state.manifests)
      .filter((name) => !lockUnaffected(dir, name, existingLocks, commitIndex))
    if (state.manifests.length && existingLocks.length && !state.locks.length && manifests.length) {
      // Un lock que ya no está en disco pero sigue en el índice impide aflojar y no se ve: se nombra.
      const stale = existingLocks.filter((name) => !onDisk.includes(name))
      block(`${key(parent)}: cambió ${state.manifests.join(', ')} sin actualizar su lockfile.\n`
        + (stale.length ? `Hay otro lockfile en el índice y no en disco —${stale.join(', ')}—: con dos, un `
          + 'manifiesto que no toca dependencias tampoco afloja. Si ya no se usa, sacalo del índice.\n' : '')
        + AP.HOW('OPS_DEPENDENCIES_OVERRIDE', manifests.map(key), input))
    }
    const lockfiles = unapproved(parent, state.locks)
    if (state.locks.length && !state.manifests.length && lockfiles.length) {
      block(`${key(parent)}: cambió ${state.locks.join(', ')} sin un cambio explícito en el manifest.\n`
        + AP.HOW('OPS_DEPENDENCIES_OVERRIDE', lockfiles.map(key), input))
    }
  }
}

module.exports = { dependencies }
