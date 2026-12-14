'use strict'

// Si una escritura cae fuera de las raíces del proyecto, mirando dónde cae de verdad y no sólo cómo está
// escrita. Lo comparten los dos guards de límites —el que lee comandos y el de la herramienta de archivos—,
// que tienen que contestar lo mismo sobre la misma ruta.
//
// Qué garantiza. Una ruta escrita afuera frena como siempre, salvo en el temporal del sistema, que los dos eximen
// por dónde cae la escritura: un enlace de afuera que lleva ahí pasa, y uno de ahí que lleva afuera no. El lugar de
// paso de la sesión —el scratchpad de Claude Code, el temporal de proyecto de Gemini— llega como raíz escribible desde
// `writableRoots`, en `input.js`.
// Una ruta escrita adentro que por un enlace simbólico cae afuera, también frena (caso 317). Y lo que se
// alcanza por un enlace y sigue siendo del proyecto no frena: la raíz declarada como enlace, un enlace entre
// carpetas de una raíz, y las carpetas que una línea de trabajo enlaza desde la instancia de la que salió.
//
// Dentro del árbol de tareas decide la tabla de §7, por la ruta (`byHand`, caso 625), y no las raíces: una `..` que lo
// contiene no lo abre entero (596), y en embebido no hace falta declararlo. Lo que juzga cada guard es lo que ve: la
// variante de shell lee redirecciones y los comandos que escriben, crean o borran. Un intérprete (`node -e`,
// `python3 -c`), el origen de un `mv` y los subcomandos de git que sobrescriben el árbol (`checkout --`, `restore`,
// `reset --hard`, `stash pop`) pasan sin que los lea (decisión 2 del caso 625; por qué no se amplía, los casos 464 y
// 473-479). Lo cerrado por defecto es `publishable` en `sync`, que no publica lo ajeno escriba quien lo escriba.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { landing } = require('../core/files')
const { outsideRoots, opsRoot, configOf, treeZone, DECLARE_IT } = require('./input')
const AP = require('./approval')
const CHAT = require('./chat')
const { byHand, ownerOfPath, milestoneRefused, opensFolder } = require('../planning/publishable')
const { readMilestones } = require('../planning/claims')

const real = (file) => landing(path.sep, file)

// El temporal del sistema, por su ruta real: lo que cae ahí es desechable para los dos guards (casos 360 y 510), y un
// enlace que vive ahí y apunta afuera no cae ahí.
const inTemp = (lands) => {
  const temp = real(os.tmpdir())
  return lands === temp || lands.startsWith(`${temp}${path.sep}`)
}

// Las raíces de la instancia de la que salió este árbol, si es un árbol de trabajo de otro. `ops line` arma
// una línea así: un árbol aparte de la instancia, con el producto enlazado desde la original. Quien trabaja
// en la línea escribe en esas carpetas, que son del proyecto aunque no cuelguen de la línea. Se le pregunta a
// git y no a un registro propio: es quien sabe de qué árbol salió éste.
function sourceRoots(input) {
  const root = opsRoot(input)
  if (!root) return []
  // Sin las variables de git del entorno: con `GIT_DIR` apuntando a otro repositorio, el origen sería ése.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  const asked = spawnSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir',
    '--show-toplevel'], { encoding: 'utf8', env })
  const [common, top] = asked.status === 0 ? asked.stdout.trim().split('\n') : []
  if (!top || path.basename(common) !== '.git') return []
  const source = path.join(path.dirname(common), path.relative(top, real(root)))
  const declared = (configOf(root).workspaceRoots || []).map((entry) => path.resolve(source, entry.path))
  return [source, ...declared].map(real)
}

// Dónde cae lo que se borra. Borrar un enlace quita el enlace y no lo que hay detrás, así que el último
// tramo no se sigue; con una barra al final sí, que es como se nombra lo de adentro.
const removed = (base, raw) => (raw.endsWith('/') ? landing(base, raw)
  : path.join(landing(base, path.dirname(raw)), path.basename(raw)))

// Sólo un archivo común: un FIFO colgaba al guard y un enlace a `/dev/zero` lo abortaba, y en los dos casos el grupo
// dejaba pasar lo demás del mismo comando (revisión del caso 625).
const read = (file) => {
  try { return fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null } catch { return null }
}
const under = (dir, at) => at === dir || at.startsWith(`${dir}${path.sep}`)

// La ruta de `at` dentro del árbol, por la ruta declarada o por la real; null si no cuelga de él.
function treeRel(zone, at) {
  const from = [zone.named, zone.dir].find((dir) => under(dir, at))
  return from === undefined ? null : path.relative(from, at).split(path.sep).join('/')
}

// Por qué una escritura a `raw` desde `base` queda afuera, o null si no queda. `lands` es dónde cae, y `removing` si
// borra: en el árbol, borrar lo ajeno no es lo mismo que editarlo. `folder` si crea una carpeta: lo que cae dentro del
// árbol, también por un enlace, se juzga como carpeta donde cae, y lo que cae afuera, como cualquier escritura. Con
// un `..` en la ruta escrita se juzga como archivo, porque `mkdir -p` crea también lo que va antes del `..`.
function beyond(input, base, raw, allowed, lands = landing(base, raw), removing = false, folder = false) {
  const file = path.resolve(base, raw)
  const zone = treeZone(input)
  if (zone && under(zone.dir, lands)) {
    const rel = treeRel(zone, lands)
    const why = inTree(zone, rel, read(lands), removing, folder && !raw.split('/').includes('..'))
    if (why) return { file, lands, tree: true, rel, why }
    // Lo escrito afuera de las raíces frena aunque caiga en el árbol, como cualquier otra escritura.
    return treeRel(zone, file) !== null || !outsideRoots(file, allowed) ? null : { file, lands: file }
  }
  // Lo escrito en el árbol donde la tabla abre cuenta como escrito adentro, y se juzga dónde cae: un enlace de la
  // carpeta propia hacia la instancia no esquiva a plan-first, y uno hacia afuera frena acá (casos 570 y 626).
  const written = zone ? treeRel(zone, file) : null
  const opened = Boolean(written) && !inTree(zone, written, read(lands), removing)
  if (!opened && outsideRoots(file, allowed)) return { file, lands: file }
  if (lands === file || !outsideRoots(lands, allowed.map(real))) return null
  return outsideRoots(lands, sourceRoots(input)) ? { file, lands } : null
}

// Lo que los comandos escriben por dentro del motor, sin pasar por este guard (caso 625, decisión 1).
const BY_COMMAND = {
  'command:claim': 'los reclamos los escriben ops claim y ops release, que comprueban la máquina y el reclamo viejo',
  'command:done': 'la entrada de done/ la crea ops done, que comprueba su formato y quién espera',
  'command:archive': 'archive/ lo escriben ops tasks sync (cierre y consolidación) y ops offboard',
}

// Por qué la tabla no deja escribir `rel` a mano, o '' si deja. Una carpeta que no abre dice de quién es su ruta o qué
// comando la escribe, como un archivo, y si no, que es una carpeta.
function inTree(zone, rel, before, removing, folder = false) {
  const { me } = zone
  if (!me) return 'no se sabe quién sos en organization/people.json, así que nada del árbol se abre'
  if (folder && opensFolder(rel, me)) return ''
  const claims = new Map(readMilestones(zone.dir).map((one) => [one.milestone, one.owner]))
  const verdict = byHand(rel, { me, before, removing, tree: { claims } })
  if (!folder && !['foreign', ...Object.keys(BY_COMMAND)].includes(verdict)) return ''
  if (BY_COMMAND[verdict]) return BY_COMMAND[verdict]
  const id = (rel.match(/^(?:teams\/[^/]+|global)\/backlog\/([^/]+)\.md$/) || [])[1]
  const holder = id && claims.get(id)
  if (holder && holder !== me.key) return `el hito ${id} lo tiene reclamado ${holder}`
  const owner = ownerOfPath(rel, before, null)
  if (removing && owner && owner !== me.key) {
    return `lo de ${owner} lo borra su dueño, u ops offboard en una baja; quien lidera lo borra sin agente`
  }
  if (owner && owner !== me.key) return `es de ${owner}`
  return milestoneRefused(rel, { me, before }) || (folder ? FOLDER_REFUSED
    : 'ninguna fila de la tabla del árbol (plan, §7) la abre')
}
const FOLDER_REFUSED = 'es una carpeta que no forma ninguna ruta que la tabla del árbol (plan, §7) abra: se crean '
  + 'people/<vos>/… y, en teams/<equipo>/ o global/, human/, backlog/ e inbox/<tema>/'

// El mismo aviso en los dos guards: dónde cae, y por dónde se llegó si no es donde está escrito.
const reached = ({ file, lands }) => (lands === file ? file : `${lands} (a donde lleva ${file})`)

// La salida por una vez, que hasta 0.106.1 no existía: los dos guards sólo mandaban a declarar la ruta, y lo
// que una persona pide por única vez —liberar disco, limpiar una caché— se frenaba igual (caso 370). Es más
// angosta que la de los otros guards, por tres cosas medidas antes de abrirla:
//
// - **El ítem lleva el verbo y la ruta resuelta** —`borra <ruta>`, `escribe <ruta>`—. La ruta sola es el mismo
//   ítem que aprueban los otros guards, así que una credencial cuya lectura quedó aprobada para siempre
//   habría quedado aprobada también para borrarla.
// - **Sin orden del chat, ni con la ruta entera.** La lista de verbos dice que la frase pide algo, no qué pide:
//   «mirá <ruta> y decime cuánto pesa» autorizaba borrarla. En los otros guards ese error cuesta un archivo
//   que git devuelve; acá lo borrado no vuelve (R23). Queda la confirmación del bloqueo, que es el que muestra
//   el verbo y la ruta resuelta, y la línea en el archivo cuando no hay chat.
// - **Sin heredar**, como los gates de commit: lo que hay en una ruta cambia, y el borrado que se repite
//   después no es el que la persona miró.
//
// Lo que `destructive` cuida no se abre por acá: son dos guards y corren los dos.
const confirmedOnly = (input, items) => AP.pendingNow(opsRoot(input), items, input, CHAT.confirmedOnly)
const item = (verb, out) => `${verb} ${out.lands}`
const unconfirmed = (input, found) => confirmedOnly(input, [...new Set(found.map(({ verb, out }) => item(verb, out)))])

// El bloqueo de los dos guards, con todo lo que cae afuera junto: una sola respuesta lo cubre, y cortar en la
// primera ruta hacía que la persona contestara dos veces por un comando.
function refusal(input, found, where) {
  const held = unconfirmed(input, found)
  if (!held.length) return ''
  // El inbox es la salida para un hito ajeno, no para lo demás que el árbol frena (caso 726).
  const milestone = found.some(({ out }) => /^(?:teams\/[^/]+|global)\/backlog\/[^/]+\.md$/.test(out.rel || ''))
  // Declarar una raíz no abre el árbol, así que ahí mandar a declararla sería mandar a nada.
  const why = found.every((one) => one.out.tree) ? `${where(found)} dentro del árbol de tareas, donde se escribe sólo `
    + `lo propio: ${found.map(({ out }) => (found.length > 1 ? `${out.rel}: ${out.why}` : out.why)).join('; ')}.`
    + (milestone ? ' Para sumar algo a un hito ajeno se anota en el inbox de su alcance.' : '')
    : `${where(found)}, fuera de las raíces declaradas en ops.config.json. ${DECLARE_IT}`
  return `${why}\n${AP.HOW(null, held, input, held, { turn: true })}`
}

module.exports = { beyond, reached, real, removed, refusal, confirmedOnly, inTemp }
