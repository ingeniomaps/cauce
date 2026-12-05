'use strict'

// Los repos de producto con git propio que declara la instancia. Abierta en uno de ellos, una sesión no corre los
// hooks de Cauce (caso 393), y Cauce decidió no escribir en esos repos: es un límite, con su salida. `install` lo
// avisa una vez y se pierde con su salida; `doctor` lo repite mientras esos repos existan, salvo el que corre al
// final de `install`, que lo diría dos veces (caso 578).

const fs = require('node:fs')
const path = require('node:path')
const { workspaceRoots } = require('../core/scan')

const real = (dir) => { try { return fs.realpathSync(dir) } catch { return path.resolve(dir) } }
// Nombrado desde donde se abre la sesión: en un sidecar es el workspace, y el documento está en la raíz ops.
const DOC = path.join('planning', 'OPERATING.md')
const where = (root, install) => `«Lo que Cauce no cubre», en ${path.join(path.relative(install, root), DOC)}`

function ownGitRepos(root, install) {
  return workspaceRoots(root)
    .filter((dir) => fs.existsSync(path.join(dir, '.git')) && real(dir) !== real(install))
    .map((dir) => path.relative(root, dir) || '.')
}

function hookGapWarnings(root, paths, runner) {
  if (!(runner.capabilities && runner.capabilities.nativeHooks)) return []
  const repos = ownGitRepos(root, paths.install)
  if (!repos.length) return []
  const escape = runner.addDir ? `, o desde ahí con ${runner.command} ${runner.addDir} ${paths.install}` : ''
  return [`una sesión abierta en ${repos.join(', ')} no corre los guards, porque tiene git propio: abrila en `
    + `${paths.install}${escape}. Es un límite decidido: ${where(root, paths.install)}`]
}

module.exports = { hookGapWarnings, where }
