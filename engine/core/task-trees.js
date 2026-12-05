'use strict'

// Los árboles de tarea de un proyecto: se pueden escribir por lo que son, no por dónde caen (caso 360).
//
// `ops worktree` arma el árbol de una tarea al lado del repositorio del servicio. Con una raíz que es la
// carpeta que contiene a los repositorios, cae adentro de la raíz; con una raíz por repositorio, cae al
// lado, fuera de todo lo declarado, y el guard frenaba la primera escritura de cada tarea de una línea.
//
// Qué es un árbol de tarea se **calcula**, no se anota. Es la carpeta `<repositorio>-<tarea>`, al lado del
// repositorio de algo que el proyecto declaró, para una tarea que hoy tiene un reclamo en `planning/claims/`,
// y que git tiene registrada como árbol de ese mismo repositorio. Las tres cosas, y ninguna es un archivo
// que alcance con escribir:
//
// - **El lugar es uno solo.** No es «cualquier árbol registrado», que cualquiera arma con
//   `git worktree add <ruta>`, ni el de una línea de trabajo, que es la instancia de otra sesión.
// - **La tarea está viva.** Sin reclamo no hay árbol que abrir, y al soltarse la tarea se cierra solo. La excepción es
//   el árbol de quien revisa una tarea ajena, que no la reserva: ahí lo vivo es su WIP en Review (`reviewedTrees`).
// - **Es de ese repositorio.** La entrada del registro nombra la carpeta, la carpeta apunta de vuelta a la
//   entrada, y la entrada es del repositorio de la raíz. Una vecina con el nombre justo no alcanza.
//
// Tres versiones anteriores anotaban el árbol —por estar registrado, por su rama, por una marca dentro de
// `.git`— y cada revisión les encontró cómo fabricar la anotación: `.git` es escribible, y un guard no
// puede cuidar un archivo de todas las formas en que un comando lo deja caer. Lo que se calcula no tiene
// dónde falsificarse.
//
// La ruta se arma **como la ve la sesión**, sin resolver enlaces, que es como la arma `ops worktree`: con
// la carpeta de trabajo detrás de un enlace, la real y la que se escribe no coinciden.
//
// Abre lo mismo que se puede escribir en el árbol principal: cada carpeta que se le pasa —la instancia,
// cada raíz— se abre en el árbol en su mismo lugar. Y no lanza procesos, porque corre antes de cada escritura: la
// excepción es el modo de tareas, donde saber quién es «yo» puede pedirle a git el email y la raíz (caso 568).

const fs = require('node:fs')
const path = require('node:path')
const { DIR: CLAIMS } = require('../planning/claims')
const { BRANCH: LINE } = require('../planning/lines')
const LT = require('./line-trees')
const V = require('../planning/view')
const RV = require('../planning/reviews')
const { landing } = require('./files')

const read = (file) => {
  try { return fs.readFileSync(file, 'utf8').trim() } catch { return '' }
}
const real = (dir) => {
  try { return fs.realpathSync(dir) } catch { return '' }
}
const pointer = (file) => read(file).replace(/^gitdir:\s*/, '')

// El repositorio que contiene a `dir`, subiendo por la ruta: su carpeta y el `.git` que comparten todos sus
// árboles. Si `dir` ya está en un árbol —el producto dentro de una línea embebida—, el `.git` de ese árbol
// es un archivo que lleva a su entrada, y de ahí al común.
function climb(dir) {
  for (let top = dir; ; top = path.dirname(top)) {
    const dotGit = path.join(top, '.git')
    if (fs.existsSync(dotGit)) {
      if (fs.statSync(dotGit).isDirectory()) return { top, common: dotGit }
      const entry = path.resolve(top, pointer(dotGit))
      return { top, common: path.resolve(entry, read(path.join(entry, 'commondir')) || '.') }
    }
    if (path.dirname(top) === top) return null
  }
}

// El repositorio es el más cercano a donde `dir` está de verdad. Su carpeta se nombra como la ve la sesión
// cuando por la ruta escrita se llega a ese mismo repositorio —el producto enlazado en la carpeta de una
// línea—, y por la real cuando no: un enlace que lleva a una carpeta de adentro de un repositorio no tiene
// `.git` en el camino escrito, y subir por ahí encuentra otro repositorio o ninguno. Es lo mismo que hace
// `ops worktree` al elegir dónde armar.
function repository(dir) {
  const truly = real(dir)
  const actual = truly ? climb(truly) : null
  if (!actual) return null
  const written = climb(path.resolve(dir))
  const top = written && real(written.top) === actual.top ? written.top : actual.top
  return { top, common: actual.common, inside: path.relative(actual.top, truly) }
}

// Si git tiene a `tree` registrado como árbol del repositorio cuyo `.git` común es `common`. La ruta del
// registro puede ser relativa a la entrada —`worktree.useRelativePaths`—, así que se resuelve desde ahí.
function registered(tree, common) {
  // Un enlace en el lugar justo no es el árbol: lo que se abre es esta carpeta, no adonde lleve.
  try { if (fs.lstatSync(tree).isSymbolicLink()) return false } catch { return false }
  const back = pointer(path.join(tree, '.git'))
  const entry = back ? path.resolve(tree, back) : ''
  const named = entry && pointer(path.join(entry, 'gitdir'))
  return Boolean(named) && real(path.dirname(path.resolve(entry, named))) === real(tree)
    && real(path.dirname(path.dirname(entry))) === real(common)
}

// Si el repositorio tiene una línea de trabajo con ese nombre. Su carpeta también es `<repositorio>-<nombre>`
// y también está registrada, así que una tarea que se llame igual la abriría: es la instancia de otra
// sesión. Se pregunta por la rama de la línea, que existe mientras la línea exista, y no por la rama en la
// que está su árbol, que cambia con un rebase.
function isLine(common, slug) {
  const ref = `refs/heads/${LINE}${slug}`
  return fs.existsSync(path.join(common, ref))
    || read(path.join(common, 'packed-refs')).split('\n').some((entry) => entry.endsWith(` ${ref}`))
}

// Dónde arma `ops worktree` el árbol de una tarea de ese repositorio. Es la única fuente de esa ruta: la usa
// quien lo arma y quien decide si se puede escribir ahí.
const treeOf = (top, slug) => path.join(path.dirname(top), `${path.basename(top)}-${slug}`)

const names = (dir) => {
  try {
    return fs.readdirSync(dir).filter((name) => name.endsWith('.md') && name !== 'README.md')
      .map((name) => name.slice(0, -3))
  } catch { return [] }
}

// Las tareas con reclamo, por el nombre de su archivo: es lo único que hace falta saber de cada una. En modo de tareas
// suman las reservas de la carpeta de la persona en el árbol (caso 568); sin la clave no se lee nada más.
function claimed(planning) {
  const own = names(path.join(planning, CLAIMS))
  if (!V.treeOf(planning)) return own
  const { tree } = V.of(planning)
  return tree && tree.me ? [...own, ...names(path.join(tree.dir, 'people', tree.me.key, CLAIMS))] : own
}

// El commit en que está un árbol, leído de su entrada en el `.git` común sin lanzar git: '' si no es uno suelto.
function headOf(tree) {
  const entry = path.resolve(tree, pointer(path.join(tree, '.git')))
  const head = read(path.join(entry, 'HEAD'))
  return /^[0-9a-f]{40,64}$/.test(head) ? head : ''
}

// Lo que revisa una persona en esta máquina (caso 605): por cada WIP en Review sobre una tarea ajena con la reserva
// publicada en Review, el árbol que armó `ops review-take`, y sólo mientras siga suelto en el commit que ese WIP dice.
// Quien revisa no reserva la tarea, así que sin esto Verify y QA no podían escribir en el árbol donde corren.
function reviewedTrees(planning) {
  if (!V.treeOf(planning)) return []
  return RV.reviewing(planning).filter((one) => one.commit)
    .map((one) => ({ slug: one.slug, commit: one.commit }))
}

// Si alguna de `files` cae en una carpeta `<repositorio>-<algo>` al lado de un repositorio de `repos`, que es el único
// lugar donde puede estar el árbol de una tarea. Leer la revisión pide la vista y un `git show` por cada WIP en Review
// (caso 605), y sin esto lo pagaba cada escritura, fuera a donde fuera (N5 del caso 625).
function besideRepo(files, repos) {
  const tops = repos.flatMap(({ top }) => [top, real(top)].filter(Boolean))
  return files.some((file) => [path.resolve(file), landing(path.sep, file)].some((at) => tops.some((top) => path
    .relative(path.dirname(top), at).split(path.sep)[0].startsWith(`${path.basename(top)}-`))))
}

// `written`, si se pasa, son las rutas que la escritura toca: el árbol de una revisión se busca sólo si alguna puede
// caer en él.
function taskTrees(planning, folders, written) {
  const slugs = claimed(planning)
  let repos = null
  const reposOf = () => (repos = repos || folders.map(repository).filter(Boolean))
  const reviewed = !written || besideRepo(written, reposOf()) ? reviewedTrees(planning) : []
  const found = new Set()
  for (const repo of slugs.length || reviewed.length ? reposOf() : []) {
    const open = [...slugs.map((slug) => ({ slug })), ...reviewed]
    for (const { slug, commit } of open) {
      const tree = treeOf(repo.top, slug)
      if (isLine(repo.common, slug) || !registered(tree, repo.common)) continue
      if (commit && headOf(tree) !== commit) continue
      // Por donde la sesión lo ve y por donde está de verdad: `ops worktree` entrega la segunda cuando git
      // es quien la sabe, y con un enlace en el camino son dos textos para la misma carpeta.
      for (const seen of [tree, real(tree)]) found.add(path.join(seen, repo.inside))
    }
  }
  return [...found]
}

// Los árboles de las líneas declaradas (caso 394), que git tiene registrados como árboles de su repositorio.
// Caen dentro de la carpeta de sesión, que no siempre es una raíz: con una raíz por repositorio, sin esto el
// guard frenaba la primera escritura de cada línea. Lo que se abre es el árbol y no la carpeta de la línea:
// lo que quede ahí además —los enlaces de antes de 0.113.0— no es trabajo de la línea.
function lineTrees(root) {
  return LT.trees(root).filter(({ source, tree }) => {
    const repo = repository(source)
    return repo && real(repo.top) === real(source) && registered(tree, repo.common)
  }).map(({ tree }) => tree)
}

// Lo escribible de un proyecto con sus árboles de tarea y de línea: la instancia, las raíces, y esas mismas
// carpetas en cada árbol de tarea. Lo arman igual los guards que lo necesitan, para que no puedan contestar
// distinto.
const withTaskTrees = (root, declared, written) => [root, ...declared,
  ...taskTrees(path.join(root, 'planning'), [root, ...declared], written), ...lineTrees(root)]

module.exports = { taskTrees, treeOf, withTaskTrees, claimed, besideRepo, headOf }
