'use strict'

// La vista compuesta: lo que el motor lee de un planning cuando la instancia trabaja con un árbol de tareas
// compartido (el plan de equipos grandes, sección 6). `root` sigue siendo el `planning/` de ops —todo lo que sube a
// la instancia con `root/..` sigue valiendo— y el árbol se suma como fuentes: la carpeta de la persona, la de cada
// equipo suyo y la global, más su `done/` y lo archivado.
//
// Sin la clave `tasks` en `ops.config.json` no hay árbol, la única fuente es `root` y cada lector devuelve
// exactamente lo de siempre, sin campos nuevos: es lo que permite comparar la salida de antes y la de después.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const P = require('./parser')
const BK = require('./backlog')
const HA = require('./human-actions')
const C = require('./claims')
const PE = require('./people')
const { LOCAL_CONFIG, resolvePath, readLocal } = require('../config/paths')
const { machine } = require('../config/machine')

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// Dónde está el árbol en esta máquina. Una ruta de una máquina no va en el archivo versionado (caso 209): se
// declara en el local, y si no, va por convención al lado de la carpeta del repositorio de la instancia, con `-tasks`.
function treeDir(instance) {
  const local = readLocal(instance)
  if (isObject(local) && typeof local.tasksPath === 'string' && local.tasksPath.trim()) {
    return { dir: resolvePath(instance, local.tasksPath), from: LOCAL_CONFIG }
  }
  const top = spawnSync('git', ['-C', instance, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' })
  const repo = top.status === 0 ? top.stdout.trim() : instance
  return { dir: `${repo}-tasks`, from: 'convención' }
}

// Dónde está el árbol de la instancia de `root`, o null sin modo de tareas. No lee el registro: le alcanza a quien
// sólo necesita reconocer el worktree, como `ops lines`.
function treeOf(root) {
  const instance = path.resolve(root, '..')
  const config = readJson(path.join(instance, 'ops.config.json'))
  return isObject(config) && isObject(config.tasks) ? treeDir(instance) : null
}

// Sin las `GIT_*` del entorno, por lo mismo que `sourceRoots` en `boundary.js`.
const gitEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnv() })
const realOf = (where) => { try { return fs.realpathSync(where) } catch { return path.resolve(where) } }
// Una URL o la forma `host:ruta` se compara tal cual; una ruta local, resuelta contra la carpeta que la declara.
const local = (url) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !/^[^/]+:/.test(url)
const sameRepo = (url, from, repo, base) => (local(url) && local(repo)
  ? realOf(path.resolve(from, url)) === realOf(path.resolve(base, repo)) : url === repo)
// Qué no cumple lo montado en `dir` para ser el árbol de tareas, o '' si lo es (caso 603): un worktree de git en la
// rama de la clave, y del repositorio que corresponde: en sidecar, el de la instancia; en embebido, el de `tasks.repo`.
function notTheTree(instance, dir, config) {
  const { repo, branch: wanted } = config.tasks
  if (typeof repo !== 'string' || typeof wanted !== 'string') return 'la clave tasks no dice repo y branch'
  if (!fs.statSync(dir).isDirectory()) return 'no es una carpeta'
  const shown = git(dir, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir')
  if (shown.status !== 0) return 'no es un repositorio git'
  const [top, common] = shown.stdout.trim().split('\n')
  if (realOf(top) !== realOf(dir)) return `es una carpeta dentro de ${top}, no la raíz de un worktree`
  const branch = git(dir, 'symbolic-ref', '--quiet', '--short', 'HEAD').stdout.trim()
  if (branch !== wanted) return `está en ${branch ? `la rama ${branch}` : 'un HEAD suelto'} y la clave dice ${wanted}`
  if (config.mode === 'sidecar') {
    const own = git(instance, 'rev-parse', '--path-format=absolute', '--git-common-dir')
    if (own.status !== 0 || realOf(own.stdout.trim()) !== realOf(common)) {
      return 'es de otro repositorio: en sidecar el árbol es un worktree del repositorio de la instancia'
    }
    return ''
  }
  // La URL como está escrita: `get-url` aplica `insteadOf`, que suele estar en la configuración global. Con más de una
  // no se elige: `--get` daría la última y el fetch usa la primera.
  const urls = git(dir, 'config', '--get-all', 'remote.origin.url').stdout.trim().split('\n').filter(Boolean)
  if (urls.length > 1) return `su origin declara ${urls.length} url y el árbol tiene que tener una`
  const [url] = urls
  return url && sameRepo(url, dir, repo, instance) ? ''
    : `su origin (${url || 'ninguno'}) no es ${repo}, el de la clave`
}

// La vista de `root`: sin modo de tareas, `tree` es null. Con él, quién es «yo» según el registro, y lo que impide
// leer el árbol —sin registro, sin la persona, sin el árbol montado— como errores que `check` muestra; los
// lectores siguen con lo que haya, para que el error se pueda leer y corregir desde un comando que funciona.
function of(root) {
  const instance = path.resolve(root, '..')
  const where = treeOf(root)
  if (!where) return { root, tree: null }
  const errors = []
  const { dir, from } = where
  let mounted = fs.existsSync(dir)
  if (!mounted) {
    errors.push(`modo de tareas: el árbol no está en ${dir} (${from}); montalo ahí con ops tasks init o declará `
      + `tasksPath en ${LOCAL_CONFIG}`)
  } else {
    const why = notTheTree(instance, dir, readJson(path.join(instance, 'ops.config.json')))
    if (why) errors.push(`modo de tareas: ${dir} (${from}) no es el árbol de tareas: ${why}; hasta montarlo, el árbol `
      + 'no se lee (movelo o declará otra tasksPath, y ops tasks init lo crea o lo monta)')
    mounted = !why
  }
  const read = PE.read(instance)
  let me = null
  if (!read) errors.push(`modo de tareas sin ${PE.FILE}: sin registro no se sabe de quién es cada carpeta del árbol`)
  else if (read.error) errors.push(read.error)
  else {
    const who = C.owner(root)
    const key = PE.resolve(read.registry, who)
    me = key ? PE.person(read.registry, key) : null
    // Lo que vuelve insegura una ruta apaga el árbol: una clave como `..` abriría todo al guard, y una identidad de dos
    // personas haría a esta máquina una u otra. Lo demás del registro lo avisa `check` sin apagar nada.
    const unsafe = me && (PE.matches(read.registry, who).length > 1
      || ![me.key, ...me.teams].every((one) => typeof one === 'string' && PE.KEY.test(one)))
    if (unsafe) {
      errors.push(`modo de tareas: tu entrada de ${PE.FILE} no sirve para armar rutas (clave, equipos o un id `
        + 'repetido); hasta corregirla, el árbol no se lee')
      me = null
    } else if (!me) {
      errors.push(`modo de tareas: «${who || 'sin identidad'}» no está en ${PE.FILE}; sumá ese valor a los ids `
        + 'de tu entrada')
    }
  }
  // Sin el árbol montado tampoco hay «yo»: escribir en su carpeta crearía una suelta y callaría el error (caso 570).
  return { root, tree: { dir, mounted, me: mounted ? me : null, errors } }
}

// Las carpetas que se leen como un planning, en el orden en que se ofrecen: ops, lo propio, cada equipo y lo global.
function scopes(view) {
  const own = [{ base: view.root, scope: 'ops' }]
  if (!view.tree) return own
  const { dir, me } = view.tree
  if (!me) return own
  return [
    ...own,
    { base: path.join(dir, 'people', me.key), scope: `people/${me.key}` },
    ...me.teams.map((team) => ({ base: path.join(dir, 'teams', team), scope: `teams/${team}` })),
    { base: path.join(dir, PE.GLOBAL), scope: PE.GLOBAL },
  ]
}

// Con árbol, cada elemento dice de qué carpeta salió: sus rutas (`file`, `source`, `at`) son relativas a ella.
const tag = (view, items, base, scope) => (view.tree ? items.map((one) => ({ ...one, base, scope })) : items)

// Un hito compartido lleva quién lo tiene reclamado (`held`, con `mine` si soy yo y `away` si no desde esta máquina):
// lo leen la cola, `claim`, `done`, `release`, `worktree` y el guard de límites.
function backlog(view) {
  const milestones = scopes(view).flatMap(({ base, scope }) => tag(view, BK.readBacklog(base), base, scope))
  if (!view.tree || !view.tree.me) return milestones
  const { dir, me } = view.tree
  const held = new Map(milestoneClaims(view).map((one) => [one.milestone, one]))
  // Un hito mío se trabaja desde la máquina de su reclamo (caso 602). Sin `machine` —un reclamo de antes— no se sabe
  // cuál es, y se lee como de otra: el lado seguro, que `--here` resuelve.
  const here = machine(path.resolve(view.root, '..')).id
  return milestones.map((one) => {
    if (!shared(one)) return one
    const claim = held.get(idOf(one))
    const mine = Boolean(claim && claim.owner && claim.owner === me.key)
    return { ...one, treeDir: dir, ownBase: path.join(dir, 'people', me.key),
      held: claim ? { owner: claim.owner, started: claim.started, at: claim.at, machine: claim.machine } : null,
      mine, away: mine && (!claim.machine || claim.machine !== here) }
  })
}

// Los reclamos de hito de la raíz del árbol (caso 592), aparte de las reservas de `claims()`.
function milestoneClaims(view) {
  if (!view.tree || !view.tree.mounted) return []
  return C.readMilestones(view.tree.dir)
}

// Cada `done/` leído por separado, con su origen: el de ops, el del árbol y cada archivado. El origen lo necesita el
// validador del árbol; y `check` lo lee una sola vez para él y para la vista, porque `archive/` crece sin tope (caso
// 604).
// `ops` es lo de ops, si quien llama ya lo leyó.
function doneSources(view, ops = P.readDone(view.root)) {
  const own = [{ ...ops, base: view.root, scope: 'ops' }]
  if (!view.tree || !view.tree.mounted) return own
  const { dir } = view.tree
  let dates = []
  try { dates = fs.readdirSync(path.join(dir, 'archive')).sort() } catch { dates = [] }
  return [...own, ...[{ base: dir, scope: 'tree' },
    ...dates.map((date) => ({ base: path.join(dir, 'archive', date), scope: `archive/${date}` }))]
    .map(({ base, scope }) => ({ ...P.readDone(base), base, scope }))]
}

// Hecho es estar en cualquier `done/`: el de ops, el del árbol o uno archivado. Que una entrada esté en ops y en el
// árbol es lo esperado —es la consolidada—: cuenta una vez, la de ops, y un duplicado se busca dentro de cada fuente.
function done(view, read = doneSources(view)) {
  if (!view.tree || !view.tree.mounted) {
    const [{ entries, set, duplicates }] = read
    return { entries, set, duplicates }
  }
  const seen = new Set()
  const entries = read.flatMap((one) => tag(view, one.entries, one.base, one.scope))
    .filter((one) => !seen.has(one.slug) && seen.add(one.slug))
  const duplicates = [...new Set(read.flatMap((one) => one.duplicates))]
  return { entries, set: new Set(entries.map((one) => one.slug)), duplicates }
}

// La reserva de una tarea vive en la carpeta de la persona (`people/<yo>/claims/`), con el formato de siempre.
function claims(view) {
  const own = tag(view, C.read(view.root), view.root, 'ops')
  if (!view.tree || !view.tree.me) return own
  const base = path.join(view.tree.dir, 'people', view.tree.me.key)
  return [...own, ...tag(view, C.read(base), base, `people/${view.tree.me.key}`)]
}

function human(view) {
  return scopes(view).flatMap(({ base, scope }) => tag(view, HA.read(base), base, scope))
}

// El conteo por sección se suma entre alcances; lo que no se pudo leer, también.
function inbox(view) {
  return scopes(view).map(({ base }) => P.readInbox(base)).reduce((sum, one) => {
    for (const [key, value] of Object.entries(one)) sum[key] = (sum[key] || 0) + value
    return sum
  })
}

// Dónde está el archivo de una fila para quien la lee: lo del árbol, relativo a su raíz; lo de ops, a `planning/`.
const shownFile = (view, one, file) => (fromTree(one) ? path.relative(view.tree.dir, path.join(one.base, file)) : file)

// Las entradas del INBOX de cada alcance, para listarlas y para no repetir un nombre (caso 623). Con la clave `tasks`
// cada una dice de cuál salió y `heads` junta los nombres sin repetirlos, también cuando el árbol no se pudo leer y
// sólo hay ops; sin la clave todo es lo de siempre, y `heads` repite un nombre que esté dos veces.
function inboxSections(view) {
  if (!view.tree) return P.inboxSections(view.root)
  const read = scopes(view).map(({ base, scope }) => ({ ...P.inboxSections(base), base, scope }))
  const section = (key) => read.flatMap((one) => one.entries[key]
    .map(({ name, text, file }) => ({ name, text, file: shownFile(view, one, file), scope: one.scope })))
  const entries = Object.fromEntries(Object.keys(read[0].entries).map((key) => [key, section(key)]))
  const heads = Object.fromEntries(Object.entries(entries)
    .map(([key, found]) => [key, [...new Set(found.map((one) => one.name))]]))
  return { heads, skipped: read.reduce((sum, one) => sum + one.skipped, 0), entries }
}

const errors = (view) => (view.tree ? view.tree.errors : [])

// Un hito del árbol es propio (`people/<yo>/`, la única carpeta de persona que la vista lee) o compartido (un equipo
// o lo global). El propio se trabaja como uno de ops; el compartido se reclama entero, y
// sólo quien lo tiene reclama o cierra sus tareas (caso 592).
const fromTree = (milestone) => Boolean(milestone && milestone.scope && milestone.scope !== 'ops')
const personal = (milestone) => fromTree(milestone) && milestone.scope.startsWith('people/')
const shared = (milestone) => fromTree(milestone) && !personal(milestone)
// El id de un hito del árbol es el nombre de su archivo; en uno compartido, con el prefijo de quien lo creó (plan, §5).
const idOf = (milestone) => path.basename(milestone.file, '.md')
const workable = (milestone) => personal(milestone) || (shared(milestone) && milestone.mine)
const heldByOther = (milestone) => shared(milestone) && Boolean(milestone.held) && !milestone.mine
// Mío, reclamado desde otra máquina o sin decir desde cuál (caso 602).
const elsewhere = (milestone) => shared(milestone) && Boolean(milestone.mine) && Boolean(milestone.away)

// Desde qué máquina lo trabaja quien lo tiene, para sumarlo a una negativa; vacío si el reclamo no lo dice.
const FROM = (held) => (held && held.machine ? `, y lo trabaja desde la máquina ${held.machine}` : '')
const HELD = (slug, milestone) => `${slug} es del hito ${idOf(milestone)} (${milestone.scope}), que tiene `
  + `${milestone.held.owner || 'alguien sin owner'} desde ${milestone.held.started || '(sin fecha)'}: sus tareas las `
  + `toma quien lo reclamó${FROM(milestone.held)}.`
const AWAY = (slug, milestone) => `${slug} es del hito ${idOf(milestone)}, que reclamaste ${milestone.held.machine
  ? `desde la máquina ${milestone.held.machine}` : 'antes de que el reclamo dijera desde qué máquina'}: un hito se `
  + 'trabaja desde una máquina a la vez. Si ahora lo trabajás desde ésta, pasalo con ops claim <planning> '
  + `${idOf(milestone)} --here.`
const UNCLAIMED = (slug, milestone) => `${slug} es del hito compartido ${idOf(milestone)} (${milestone.scope}), que `
  + `no reclamó nadie: se cierra después de tomarlo con ops claim <planning> ${slug}.`

const CLOSED = (slug) => `${slug} ya está cerrada en el árbol de tareas: sigue en su hito hasta que se archive, y no `
  + 'hay nada que tomar ni preparar.'

// Dónde vive lo que se escribe por una tarea del árbol: la reserva, en la carpeta de la persona;
// la entrada de `done/`, en la raíz del árbol. Para una tarea de ops, el `planning/` de siempre.
const claimsHome = (milestone, root) => (personal(milestone) ? milestone.base
  : (shared(milestone) ? milestone.ownBase : root))
const doneHome = (milestone, root) => (personal(milestone) ? path.resolve(milestone.base, '..', '..')
  : (shared(milestone) ? milestone.treeDir : root))
const ownerOf = (milestone) => (personal(milestone) ? milestone.scope.slice('people/'.length)
  : (workable(milestone) ? milestone.held.owner : ''))
// Los slugs de las tareas de los hitos del árbol que tiene `key` en disco, publicados o no.
const taskSlugsOf = (view, key) => new Set(backlog(view).filter((one) => fromTree(one) && ownerOf(one) === key)
  .flatMap((one) => one.tasks.map((task) => task.slug)))

module.exports = {
  of, treeOf, local, scopes, backlog, milestoneClaims, doneSources, done, claims, human, inbox, inboxSections,
  shownFile, errors, fromTree,
  personal, shared, idOf, workable, heldByOther, elsewhere, FROM, HELD, AWAY, UNCLAIMED, claimsHome, doneHome, ownerOf,
  taskSlugsOf, CLOSED,
}
