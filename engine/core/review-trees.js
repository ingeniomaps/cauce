'use strict'

// Cuándo se retira el árbol de una revisión (caso 636): el `<repo>-<tarea>` que arma `ops review-take`, suelto en el
// commit que se revisa. Lo retira `ops done --reviewer` en la máquina donde está, y lo que cerró otra persona lo avisa
// `check`. Decidir y borrar van separados (R23): `keepReason` recibe rutas y devuelve un motivo sin tocar nada, y
// `remove` recibe sólo lo que `keepReason` aprobó.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { treeOf } = require('./task-trees')
const R = require('./repos')

const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
const real = (where) => { try { return fs.realpathSync(where) } catch { return path.resolve(where) } }

// Los worktrees de `repo`, el principal primero (la cita está en `treeAt` de `review-take`).
function worktrees(repo) {
  return git(repo, 'worktree', 'list', '--porcelain').stdout.split('\n\n').filter(Boolean).map((block) => ({
    path: (block.match(/^worktree (.+)$/m) || [])[1] || '',
    detached: /^detached$/m.test(block),
  })).filter((one) => one.path)
}

// Por qué `target` no se retira como el árbol de la revisión de `slug` en `repo`, o '' si se puede. Sólo se retira el
// árbol registrado de ese repositorio en el lugar donde lo arma `review-take`, suelto en el commit revisado, alcanzable
// por un ref y sin cambios: lo demás es trabajo de alguien.
function keepReason({ repo, slug, commit, target }) {
  const expected = treeOf(repo, slug)
  if (path.resolve(target) !== expected) return `${target} no es el árbol de la revisión de ${slug} (${expected})`
  let linked = false
  try { linked = fs.lstatSync(target).isSymbolicLink() } catch { return 'no está en disco' }
  if (linked) return 'es un enlace, no el árbol'
  // Sin el primero, que es el checkout principal: ése no es nunca el árbol de una revisión.
  const own = worktrees(repo).slice(1).find((one) => real(one.path) === real(target))
  if (!own) return `no es un árbol de ${repo}`
  if (!own.detached) return 'está en una rama: es el árbol de una tarea de esta máquina'
  const head = git(target, 'rev-parse', 'HEAD').stdout.trim()
  if (!commit || head !== commit) return 'no está en el commit revisado: mirá sus commits antes de retirarlo'
  if (!git(repo, 'for-each-ref', '--count=1', '--contains', head).stdout.trim()) {
    return 'su commit no lo alcanza ningún ref'
  }
  const status = git(target, 'status', '--porcelain')
  if (status.status !== 0 || status.stdout.trim()) return 'tiene cambios sin commitear'
  return ''
}

const HOW = (repo, target) => `git -C ${repo} worktree remove ${target}`

// Retira lo que `keepReason` aprobó, sin `--force`. Lo ignorado se va con el árbol, como en `lines-join`: ahí viven
// las dependencias que se instalan adentro, y exigir que no haya nada lo dejaría siempre. '' o el motivo.
function remove(repo, target) {
  const removed = git(repo, 'worktree', 'remove', target)
  return removed.status === 0 ? '' : (removed.stderr || removed.stdout || '').trim()
}

// El cierre de quien revisa: retira el árbol de su WIP, o dice por qué no y cómo. `wip` trae `service` y `commit`.
function retire(ops, slug, wip) {
  const repos = R.reposFor(ops, wip.service)
  if (repos.length !== 1) return ''
  const [repo] = repos
  const target = treeOf(repo, slug)
  if (!fs.existsSync(target)) return ''
  const why = keepReason({ repo, slug, commit: wip.commit, target }) || remove(repo, target)
  return why ? `⚠ el árbol de la revisión queda en ${target}: ${why}. Cuando no lo necesites: ${HOW(repo, target)}`
    : `  árbol de la revisión retirado: ${target}`
}

// Los checkouts principales de las raíces declaradas: la raíz, o las carpetas de adentro, que tengan `.git` como
// carpeta. Un worktree tiene `.git` como archivo, así que no se cuenta dos veces.
function tops(ops) {
  const main = (dir) => { try { return fs.statSync(path.join(dir, '.git')).isDirectory() } catch { return false } }
  const found = R.declaredRoots(ops).flatMap(({ dir }) => {
    if (main(dir)) return [dir]
    try { return fs.readdirSync(dir).map((name) => path.join(dir, name)).filter(main) } catch { return [] }
  })
  return [...new Set(found.map(real))]
}

// Para `check`: los árboles de revisión que siguen en disco con la tarea ya cerrada, con el comando que los retira.
function leftover(ops, closed) {
  return tops(ops).flatMap((top) => worktrees(top).slice(1).filter((one) => one.detached)
    .map((one) => ({ tree: one.path, slug: path.basename(one.path).slice(path.basename(top).length + 1) }))
    .filter(({ tree, slug }) => real(path.dirname(tree)) === real(path.dirname(top))
      && path.basename(tree).startsWith(`${path.basename(top)}-`) && closed.has(slug) && fs.existsSync(tree))
    .map(({ tree, slug }) => `el árbol de la revisión de ${slug} sigue en ${tree}, y la tarea ya cerró: retiralo `
      + `con ${HOW(top, tree)} cuando no lo necesites.`))
}

module.exports = { keepReason, remove, retire, leftover, HOW }
