'use strict'

// La marca de lo consolidado (caso 617; plan de equipos grandes, §7, pasos 3 y 4): cada dueño escribe `status:
// consolidated` en sus entradas de `done/` del árbol cuando su sync ve la entrada en el `done/` de ops, y las archiva
// en el mismo paso. Lo llama `integrate`, con el candado del worktree tomado, y lee el `origin/<main>` de ops que ese
// sync trajo, no el checkout: el de la persona puede estar atrás días, y no se toca (§8). No publica: lo marcado sale
// con la publicación siguiente, como cualquier cambio propio en disco.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const P = require('../planning/parser')
const PE = require('../planning/people')
const { consolidated } = require('../planning/publishable')
const D = require('./tasks-disk')
const { env } = require('./tasks')

const git = (dir, args, input) => spawnSync('git', ['-C', dir, ...args], { encoding: 'buffer', env: env(), input,
  maxBuffer: 64 * 1024 * 1024 })
const text = (dir, args) => {
  const result = git(dir, args)
  return result.status === 0 ? result.stdout.toString() : null
}
const prefixOf = (instance) => (text(instance, ['rev-parse', '--show-prefix']) || '').trim()

// Los slugs que tiene `planning/done/` en `origin/<main>` de ops, o null si ese ref no está. Desde la raíz del
// repositorio: la instancia puede estar en una subcarpeta (revisión 1 del caso 616).
function opsDone(instance, main) {
  const listed = git(instance, ['ls-tree', '--full-tree', '--name-only', '-z', `refs/remotes/origin/${main}`, '--',
    `${prefixOf(instance)}planning/done/`])
  if (listed.status !== 0) return null
  return { slugs: new Set(listed.stdout.toString().split('\0').filter((one) => one.endsWith('.md'))
    .map((one) => path.basename(one, '.md'))) }
}

// El texto de cada `<rev>:<ruta>` de `specs` en una sola llamada, o null si no está o no es un archivo. Todo objeto
// trae cuerpo, también un `tree`: se salta por su tamaño, o la lectura de los siguientes se corre.
function read(dir, specs) {
  const result = git(dir, ['cat-file', '--batch'], Buffer.from(specs.map((one) => `${one}\n`).join('')))
  if (result.status !== 0) return specs.map(() => null)
  const raw = result.stdout
  let at = 0
  return specs.map(() => {
    const end = raw.indexOf(10, at)
    const [, type, size] = raw.subarray(at, end).toString().split(' ')
    if (!/^\d+$/.test(size || '')) { at = end + 1; return null }
    const body = raw.subarray(end + 1, end + 1 + Number(size)).toString()
    at = end + 1 + Number(size) + 1
    return type === 'blob' ? body : null
  })
}

// Qué difiere entre dos textos de una entrada, en pocas palabras: los campos, el título, lo que está fuera de los
// campos o sólo los blancos. Los nombres sin distinguir mayúsculas, como los lee el parser.
function differs(mine, theirs) {
  const names = (text) => [...text.matchAll(/^[^\S\n]+([a-z]+):/gmi)].map((one) => one[1].toLowerCase())
  const fields = [...new Set([...names(mine), ...names(theirs)])]
    .filter((name) => P.doneField(mine, name) !== P.doneField(theirs, name))
  const title = mine.split('\n')[0].trim() !== theirs.split('\n')[0].trim() ? ['título'] : []
  const all = [...title, ...fields]
  if (all.length) return `difiere en ${all.join(', ')}`
  const blank = (text) => text.replace(/\s+/g, ' ').trim()
  return blank(mine) === blank(theirs) ? 'sólo cambian espacios o saltos de línea' : 'difiere fuera de los campos'
}

// Las líneas que dicen lo marcado: cuántas y dónde, con `tail` al final, y una por cada texto distinto del de ops.
function lines(result, tail = '') {
  const marked = (result && result.marked) || []
  if (!marked.length) return []
  return [`  · ${marked.length} entrada(s) que ops ya tiene, marcadas status: consolidated y archivadas en `
    + `${path.dirname(path.dirname(marked[0].to))}/ (${marked.map((one) => one.slug).join(', ')})${tail}`,
  ...marked.filter((one) => one.differs).map((one) => `  ! ${one.from}: ops tiene otro texto (${one.differs}) y se `
    + 'archivó con el de acá; si la corrección importa, llevala a ops con un PR a mano')]
}

// De quién marca esta máquina: lo de `me` y lo de cada persona con `left` de un equipo que `me` lidera, o de todas si
// lidera lo global. Lo de quien se fue no lo marca nadie más (decisión 3 del caso 619), y `publishable` lo deja salir
// con `exception:offboard`, que ya cubre el `done/` de esa persona: no hace falta otra fila.
function ownersOf(instance, me) {
  const read = PE.read(instance)
  const registry = read && read.registry
  const person = PE.person(registry, me)
  return new Set([me, ...[...PE.departed(registry)].filter(([, teams]) => PE.leadsAny(person, teams))
    .map(([key]) => key)])
}

// Marca y archiva las entradas `done/<slug>.md` del árbol `treeDir` que son de `me` (o de quien se fue y `me` lidera),
// no tienen `status` y en disco están como en `HEAD`, cuando `origin/<main>` de ops tiene `planning/done/<slug>.md` con
// ese mismo `owner` —con otro, es otra tarea con el nombre—. Devuelve `marked` (`{ slug, from, to, differs }`, con
// `differs` vacío si ops tiene el mismo texto) y `left` (`{ path, code, why }`).
function mark({ instance, treeDir, me, main, today }) {
  const owners = ownersOf(instance, me)
  const own = P.readDone(treeDir).entries.filter((one) => owners.has(one.owner) && one.source === `done/${one.slug}.md`
    && !P.doneField(one.raw, 'status'))
  if (!own.length) return { marked: [], left: [] }
  const prefix = prefixOf(instance)
  const theirs = read(instance, own.map((one) => `refs/remotes/origin/${main}:${prefix}planning/done/${one.slug}.md`))
  const published = read(treeDir, own.map((one) => `HEAD:${one.source}`))
  const marked = []
  const left = []
  own.forEach(({ slug, source: rel, owner }, i) => {
    if (theirs[i] === null || P.doneField(theirs[i], 'owner') !== owner) return
    let disk = null
    try { disk = fs.readFileSync(path.join(treeDir, rel)) } catch { disk = null }
    if (published[i] === null || !disk || disk.toString() !== published[i]) {
      left.push({ path: rel, code: 'unpublished', why: 'en disco no está como en el árbol publicado: se marca '
        + 'cuando lo esté' })
      return
    }
    const to = `archive/${today}/${rel}`
    const kept = D.relocate(treeDir, rel, to, disk, consolidated(published[i]))
    if (kept) left.push({ path: rel, ...kept })
    else {
      // Se marca igual (plan, §7: basta con que ops la tenga), y la diferencia se dice una vez, en el sync que marca:
      // consolidate no vuelve a llevar lo que ops ya tiene, así que esperar a que coincidan no termina nunca.
      marked.push({ slug, from: rel, to, differs: published[i] === theirs[i] ? '' : differs(published[i], theirs[i]) })
    }
  })
  return { marked, left }
}

module.exports = { mark, opsDone, lines }
