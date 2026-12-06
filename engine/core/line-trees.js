'use strict'

// Las líneas de trabajo declaradas y dónde vive cada árbol (caso 394).
//
// Una línea es un nombre y los repositorios del producto que trabaja: `"lines": { "pagos": ["backend-pagos"] }`
// en `ops.config.json`, cada repositorio nombrado como se ve desde la carpeta de sesión. Cada uno tiene su
// worktree en `lines/<línea>/<repo>/`, dentro de esa misma carpeta y en la rama `line/<línea>`. La instancia
// es una sola y la sesión también: una línea no lleva configuración propia, y por eso no hay nada que
// replicar ni que enlazar para que la gobierne lo mismo que al trabajo principal. Con el árbol de tareas, la
// declaración y la rama son de una persona (caso 633): ver `declared` y `branchOf`.
//
// Lo declarado manda, no lo que haya en disco (R28): un árbol en `lines/` que nadie declaró no es de ninguna
// línea. Y sólo existe en sidecar, que es donde hay una carpeta de sesión que contiene a la instancia y al
// producto; en embebido el worktree del repo se llevaría una segunda instancia adentro.
//
// No lanza procesos: lo leen también los guards, antes de cada escritura. La excepción es el modo de tareas (caso
// 633), donde una línea es de una persona: saber de quién puede costar un `git config` y ubicar el árbol, un
// `rev-parse`, y se paga una vez por proceso y sólo cuando se pregunta por las líneas.

const fs = require('node:fs')
const path = require('node:path')

const DIR = 'lines'
const BRANCH = 'line/'
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function config(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8')) } catch { return {} }
}

// La carpeta de sesión de una instancia sidecar, o '' si no es sidecar.
const sessionOf = (root, read = config(root)) => (read.mode === 'sidecar' ? path.resolve(root, '..') : '')

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const tasksMode = (read) => isObject(read.tasks)
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
const list = (dir) => { try { return fs.readdirSync(dir) } catch { return [] } }

// Lo que no tiene la forma se deja afuera: `check` es quien lo dice, y acá una entrada rota no puede abrir ni cerrar
// nada.
const shaped = (lines) => Object.fromEntries(Object.entries(lines).filter(([name, repos]) => NAME.test(name)
  && Array.isArray(repos)).map(([name, repos]) => [name, repos.filter((one) => typeof one === 'string'
  && safeRepo(one))]))

// En modo de tareas, quién soy y dónde está el árbol: `{ dir, key }`, o null si falta el registro o no me conoce.
// `require` adentro: `claims` lee este módulo, y la vista lee `claims`.
const owners = new Map()
function ownTree(root) {
  const memo = `${root}\0${process.env.CAUCE_OWNER || ''}`
  if (owners.has(memo)) return owners.get(memo)
  const V = require('../planning/view')
  const PE = require('../planning/people')
  const C = require('../planning/claims')
  const where = V.treeOf(path.join(root, 'planning'))
  const read = where ? PE.read(root) : null
  const key = read && !read.error ? PE.resolve(read.registry, C.owner(root)) : ''
  const own = key && PE.KEY.test(key) ? { dir: where.dir, key } : null
  owners.set(memo, own)
  return own
}

// Todas las declaraciones del árbol, de cualquier persona: `[{ person, line, repos }]`.
function declarations(dir) {
  return list(path.join(dir, 'people')).flatMap((person) => list(path.join(dir, 'people', person, DIR))
    .filter((name) => name.endsWith('.json')).map((name) => {
      const read = readJson(path.join(dir, 'people', person, DIR, name))
      return { person, line: name.slice(0, -'.json'.length), repos: isObject(read) ? read.repos : null }
    }).filter((one) => Object.keys(shaped({ [one.line]: one.repos })).length)
    .map((one) => ({ ...one, repos: shaped({ [one.line]: one.repos })[one.line] })))
}

// Las líneas declaradas, como `{ nombre: [repo, ...] }`. En modo de tareas, las de `people/<yo>/lines/` del árbol, y
// `lines` de `ops.config.json` no declara nada (caso 633, decisión 1); si no, `lines` de `ops.config.json`.
function declared(root, read = config(root)) {
  if (tasksMode(read)) {
    const own = ownTree(root)
    if (!own) return {}
    return Object.fromEntries(declarations(own.dir).filter((one) => one.person === own.key)
      .map((one) => [one.line, one.repos]))
  }
  const lines = read.lines
  return isObject(lines) ? shaped(lines) : {}
}

// La rama de una línea: `line/<línea>`, o en modo de tareas `line/<yo>-<línea>`, para que dos personas que eligen el
// mismo nombre no empujen a la misma rama (caso 633). '' si en modo de tareas no se sabe quién soy.
function branchOf(root, line, read = config(root)) {
  if (!tasksMode(read)) return `${BRANCH}${line}`
  const own = ownTree(root)
  return own ? `${BRANCH}${own.key}-${line}` : ''
}

// La declaración de otra persona que da la misma rama que `key` con `line`, o null: `ana-b` con `x` y `ana` con `b-x`
// son las dos `line/ana-b-x`.
const clash = (all, key, line) => all.find((one) => one.person !== key
  && `${one.person}-${one.line}` === `${key}-${line}`) || null

// Dónde se declara una línea, para nombrarlo en un mensaje.
function home(root, read = config(root)) {
  if (!tasksMode(read)) return 'ops.config.json'
  const own = ownTree(root)
  return own ? `people/${own.key}/${DIR}/` : 'people/<vos>/lines/ del árbol'
}

// Un repositorio de una línea se nombra por debajo de la carpeta de sesión y fuera de `lines/`: lo que sale
// de ahí no es un repositorio del producto sino otra cosa con una ruta que lo parece.
function safeRepo(repo) {
  const clean = path.normalize(repo)
  return Boolean(repo.trim()) && !path.isAbsolute(clean) && !clean.startsWith('..') && clean !== '.'
    && clean.split(path.sep)[0] !== DIR
}

// Dónde va el árbol de un repositorio de una línea.
const treeOf = (session, line, repo) => path.join(session, DIR, line, path.normalize(repo))

// Todos los árboles declarados de la instancia, con su línea y su repositorio de origen.
function trees(root, read = config(root)) {
  const session = sessionOf(root, read)
  if (!session) return []
  return Object.entries(declared(root, read)).flatMap(([line, repos]) => repos.map((repo) => ({
    line, repo, source: path.join(session, path.normalize(repo)), tree: treeOf(session, line, repo),
  })))
}

// El id de runner de una sesión que lleva una línea. Las dos sesiones corren `ops` desde la misma instancia,
// así que el id que se deduce del árbol es el mismo para las dos: compartirían el WIP, y la segunda no podría
// reclamar mientras la primera tuviera una tarea.
const runnerOf = (base, line) => (line ? `${base}#${BRANCH}${line}` : base)
// La línea de un id de runner, o '' si no lleva: lo inverso de `runnerOf`.
const lineOfRunner = (id) => {
  const mark = `#${BRANCH}`
  const text = String(id || '').trim()
  return text.includes(mark) ? text.slice(text.lastIndexOf(mark) + mark.length) : ''
}

module.exports = { DIR, BRANCH, NAME, config, sessionOf, declared, safeRepo, treeOf, trees, runnerOf, lineOfRunner,
  tasksMode, ownTree, declarations, branchOf, clash, home }
