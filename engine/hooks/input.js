'use strict'

// Cómo un guard lee lo que el runner le mandó, y cómo se niega. Es una sola pregunta —qué hay en la
// entrada y cómo se interpreta— y la comparten las tres familias de guards, así que vive acá y no en
// ninguna de ellas: copiada, una copia dejaría de reconocer un formato y su guard permitiría todo en
// silencio, que es la falla que ninguna prueba verde delata. `readInput` lo usa además el puente de
// Antigravity, que tenía su copia y la tenía rota así (caso 198).

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { MKTEMP, madeUnder } = require('./mktemp')
const { spawnSync } = require('node:child_process')
const { writableOutsideRoots } = require('../config/paths')
const { withTaskTrees } = require('../core/task-trees')
const { landing } = require('../core/files')
const V = require('../planning/view')
const LT = require('../core/line-trees')
const { unreadableConfig } = require('./unreadable-config')
const { shellWord, unquoted, withoutContinuations, withoutHeredocBodies } = require('./quoting')
const { directoryFlag, isCommit, withoutGitGlobals } = require('./git-globals')
const { asRun } = require('./as-run')

// Cuánto se espera el primer byte de stdin. El runner escribe su JSON al lanzar el hook, así que en el
// camino real ya está en el búfer cuando Node termina de arrancar: el plazo sólo cubre una máquina
// cargada, y dos segundos le sobran. Lo que agota el plazo es un stdin heredado que nadie va a escribir
// —una terminal, un pipe o un socket abiertos— y ahí cada segundo de más es un segundo colgado. Fijo y
// no configurable: una variable que lo estire no arregla nada que el runner necesite (caso 190).
const FIRST_BYTE_MS = 2000

// Cómo se invoca a mano quien lee. Es lo único del mensaje que cambia entre un guard y el puente de
// Antigravity, que lee con esta misma función pero recibe otro JSON y se lanza con otro comando.
const GUARD_USAGE = 'pasale el JSON del hook —printf \'%s\' \'{"tool_input":{"command":"…"}}\' | guard-….sh—'

const noInput = (waitMs, usage) => `no llegó nada por stdin en ${waitMs} ms: stdin está abierto y nadie escribe`
  + ' (una terminal, o un pipe o un socket que no se cierran). Un guard que no sabe qué juzgar no autoriza.'
  + ` Para invocarlo a mano, ${usage} o correlo sin entrada con </dev/null.`

// Sin stdin no hay nada que leer y los guards caen a las variables de entorno; con stdin ilegible sí
// hay algo y no se entiende, que es otra cosa. Devolver `{}` ahí dejaba a cada guard sin comando ni
// archivos, o sea permitiendo todo, y en silencio.
//
// Hay un tercer estado, y es el del caso 190: stdin abierto que no manda nada. Leerlo sincrónico
// esperaba hasta que el otro extremo cerrara —horas, en la corrida que lo encontró— sin que el guard
// llegara a correr. Se lee asíncrono porque es la única forma de ponerle plazo a un socket: reabrir el 0
// con `O_NONBLOCK` falla con `ENXIO` sobre un socket, que era el descriptor del colgado original.
//
// El plazo es sobre el primer byte y no sobre la lectura: un `Write` grande llega en tramos, y cortarlo
// a mitad de camino bloquearía una escritura legítima. Agotado, **bloquea**: tratarlo como entrada vacía
// dejaba pasar todo lo que no estuviera en `OPS_HOOK_COMMAND`, que es un guard apagado sin rastro (R27).
function readInput(stream = process.stdin, waitMs = FIRST_BYTE_MS, usage = GUARD_USAGE) {
  return new Promise((resolve, reject) => {
    const chunks = []
    const timer = setTimeout(() => {
      stream.destroy()
      reject(blocked(noInput(waitMs, usage)))
    }, waitMs)
    // Llegado el primer byte, el plazo cambia de sentido: si pasa sin nada nuevo y lo recibido ya es un JSON
    // entero, el documento está completo aunque quien escribió no haya cerrado el pipe, y esperar el cierre
    // colgaba al guard igual que sin datos. Un JSON a medias sigue esperando: un `Write` grande puede llegar
    // en tramos con pausas, y cortarlo bloquearía una escritura legítima.
    let idle
    stream.on('data', (chunk) => {
      clearTimeout(timer)
      clearTimeout(idle)
      chunks.push(chunk)
      idle = setTimeout(() => {
        let parsed
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return }
        stream.destroy()
        resolve(parsed)
      }, waitMs)
    })
    stream.on('error', () => { clearTimeout(timer); clearTimeout(idle); resolve({}) })
    stream.on('end', () => {
      clearTimeout(timer)
      clearTimeout(idle)
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw.trim()) return resolve({})
      try { resolve(JSON.parse(raw)) } catch (error) {
        reject(blocked(`la entrada del hook no es JSON válido (${error.message}).`))
      }
    })
  })
}

// El comando como llegó, con el cuerpo de sus heredocs. Lo quieren el guard que juzga justamente el dato —el mensaje de
// un commit viaja ahí— y los que leen por tramos, que necesitan el cuerpo que corre un shell (`asRead`, caso 456).
function rawCommandOf(input) {
  const value = input.tool_input && (input.tool_input.command || input.tool_input.cmd)
    || input.command || input.input && input.input.command || process.env.OPS_HOOK_COMMAND || ''
  return String(Array.isArray(value) ? value.join(' ') : value)
}

// El cuerpo de un heredoc es entrada estándar: no se ejecuta, se escribe. Juzgarlo como comando frenaba
// documentar lo que los guards vigilan — escribir un archivo que explica por qué borrar la raíz es
// catastrófico se bloqueaba por nombrarlo—, y la salida era cambiar de herramienta, que es el rodeo que
// un guard no debería enseñar.
//
// La línea de apertura se conserva **entera**, porque sí es comando y `shell-boundary` tiene que seguir
// viendo dónde escribe. Entera incluye lo que va después del delimitador: `cat <<FIN > salida` es una
// forma válida y su destino está ahí. El cuerpo empieza en el salto de línea, no en el delimitador —
// recortar desde el delimitador se llevaba esa redirección, y nada lo notaba porque en la forma común
// el destino va antes del `<<`.
//
// Lo que se pierde: un cuerpo que después alguien ejecuta. `cat > script.sh <<EOF` no ejecuta nada al
// escribirse y el guard verá el comando de verdad cuando alguien corra el script. Lo que sí corre al armarlo
// se conserva, en `withoutHeredocBodies`.
function commandOf(input) {
  return withoutContinuations(withoutHeredocBodies(rawCommandOf(input)))
}

function fileOf(input) {
  return String(input.tool_input && (input.tool_input.file_path || input.tool_input.path)
    || input.file_path || input.path || process.env.OPS_HOOK_FILE || '')
}

// El sobre de `apply_patch`, venga por donde venga. Codex lo manda entero como `command` en vez de
// `patch`, y sin reconocerlo ahí el guard de archivos no ve ni un archivo: mira una escritura que
// reemplaza una migración o filtra una credencial y la deja pasar sin decir nada. Se exige el
// encabezado en vez de aceptar cualquier `command`, para no leer un comando de shell como si fuera
// contenido de archivo.
function patchOf(input) {
  const fields = input.tool_input || {}
  const command = String(fields.command || '')
  const envelope = command.startsWith('*** Begin Patch') ? command : ''
  return String(fields.patch || fields.input || input.patch || envelope || '')
}

function filesOf(input) {
  const files = new Set()
  const direct = fileOf(input)
  if (direct) files.add(direct)
  const patch = patchOf(input)
  // `*** Move to:` es el destino de un renombrado: una escritura más, en otra ruta (caso 366).
  for (const match of patch.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to):[ \t]*(.+)$/gm)) {
    files.add(match[1].trim())
  }
  return [...files]
}

function contentOf(input) {
  return String(input.tool_input && (
    input.tool_input.content
    || input.tool_input.new_string
    || input.tool_input.patch
    || input.tool_input.input
  )
    || input.content || input.patch || patchOf(input) || '')
}

// Si la llamada trae con qué escribe, por los mismos campos que `contentOf` lee: una escritura sin cuerpo no es
// «no agrega nada», es «no hay nada que juzgar», y las dos se ven iguales desde el contenido vacío.
function carriesContent(input) {
  const fields = input.tool_input || {}
  return ['content', 'new_string', 'patch', 'input'].some((key) => typeof fields[key] === 'string')
    || typeof input.content === 'string' || typeof input.patch === 'string' || Boolean(patchOf(input))
}

// Gemini manda la carpeta del comando aparte, en `dir_path`, relativa a `cwd`: sin sumarla todo se juzgaba en la raíz.
function cwdOf(input) {
  const { cwd, dir_path: dir } = input.tool_input || {}
  return path.resolve(String(input.cwd || cwd || process.env.OPS_ROOT || process.cwd()), String(dir || ''))
}

function blocked(message) {
  const error = new Error(message)
  error.blocked = true
  return error
}

function block(message) {
  throw blocked(message)
}

// La configuración de la raíz ops. Un guard que no puede leerla bloquea: `findOpsRoot` sólo da una raíz con el archivo,
// así que es roto y no ausente, y dejarlo pasar convertía una coma de más en «sin límite de escritura».
function configOf(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8')) } catch (error) {
    block(unreadableConfig(root, error))
  }
}

// Las variables que el propio comando asigna, puestas donde un `cd` o un `git -C` las usa. `T=$(mktemp -d)
// && cd $T` es como se arma una copia desechable, y sin expandirla el destino quedaba «sin resolver»: el
// guard de límites frenaba la mutación en una copia, que es la práctica que R23 pide (caso 261).
//
// Angosto a propósito, porque expandir es interpretar shell y cada forma nueva es una forma de errar hacia
// el lado que deja pasar: sólo una asignación que ocupa su tramo entero, con un literal, con otra variable
// ya resuelta o con `mktemp`; y una sola vez por nombre —reasignada, no se sabe cuál vale—. Lo demás queda
// como estaba, sin resolver.
// Con qué reemplazar las variables que el comando asigna, o nada si no asigna ninguna que se pueda resolver.
function assignedValues(command) {
  const raw = String(command)
  const known = new Map()
  const twice = new Set()
  const value = (text) => text.replace(/\$\{?([A-Za-z_]\w*)\}?/g,
    (whole, name) => (known.has(name) ? known.get(name) : whole))
  const parts = raw.split(/([;&\n]+)/)
  for (let at = 0; at < parts.length; at += 2) {
    const segment = parts[at]
    const assigned = segment.match(/^\s*([A-Za-z_]\w*)=(.*?)\s*$/)
    if (!assigned) continue
    const [, name, right] = assigned
    if (known.has(name) || twice.has(name)) { known.delete(name); twice.add(name); continue }
    const bare = right.replace(/^"(.*)"$/, '$1')
    // Las variables ya conocidas se resuelven antes: el directorio de `-p` suele venir en una.
    const made = value(bare).match(MKTEMP)
    if (made) {
      const before = parts.slice(0, at).filter((part, index) => index % 2 === 0).map(value)
      const parent = madeUnder(made[1], { raw, chained: (parts[at + 1] || '').trim() === '&&', before })
      if (parent) known.set(name, path.join(parent, 'mktemp'))
      else twice.add(name)
      continue
    }
    const resolved = value(bare)
    if (/^[^\s$`'"]+$/.test(resolved)) known.set(name, resolved)
    else twice.add(name)
  }
  return known.size ? value : null
}

function expandAssigned(command) {
  const raw = String(command)
  const value = assignedValues(raw)
  if (!value) return raw
  return raw.replace(/(\bcd\s+|\s-C\s+)(["']?)(\$\{?[A-Za-z_]\w*\}?[^\s"';&|]*)\2/g,
    (whole, verb, quote, target) => (quote === "'" ? whole : `${verb}${value(target)}`))
}

// En un commit, `commit-repo.js` dice cuáles pueden ser, y con `input` se juzga el primero que sea de la sesión. Fuera
// de un commit lo entrecomillado puede ejecutarse, así que no se tapa.
function gitDirectory(given, cwd, input) {
  const command = expandAssigned(given)
  const flag = directoryFlag(command)
  const written = flag && shellWord(command.slice(flag.start, flag.end))
  // Un `$PWD` depende de los `cd` de antes, igual que un commit: se simula en vez de tomar el primer `cd`.
  if (isCommit(command) || /^\$(?:PWD|\{PWD\})(?=\/|$)/.test(written || '')) {
    const { directoriesOf } = require('./commit-repo')
    const found = directoriesOf(command, path.resolve(cwd))
    return (input && found.find((one) => owns(input, one))) || found[0]
  }
  if (flag) return path.resolve(cwd, written)
  const plain = command.match(/(?:^|[;&|\n]\s*)cd\s+(['"]?)([^\s'";&|]+)\1/)
  return path.resolve(cwd, plain ? plain[2] : '.')
}

// Un índice vacío y un índice ilegible no son la misma respuesta: la primera autoriza a seguir, la
// segunda no autoriza nada. Devolviendo `[]` en los dos casos, los tres guards que preguntan acá se
// apagaban en silencio ante cualquier lectura fallida — y llegar a una es fácil, porque `gitDirectory`
// no expande variables: `git -C $OPS commit` resuelve la ruta literal `$OPS`, que no existe.
//
// Es la regla que el propio shim ya tiene escrita —«Un guard que no encuentra su motor bloquea, nunca
// permite»—, aplicada donde faltaba. Bloquear desde acá es seguro: los tres llamadores son guards, así
// que no hay ningún consumidor que sólo quiera consultar el índice.
function stagedFiles(dir) {
  const result = spawnSync('git', ['-C', dir, 'diff', '--cached', '--name-only'], { encoding: 'utf8' })
  if (result.status === 0) return result.stdout.trim().split('\n').filter(Boolean)
  // Fuera de un repositorio que pueda usar, git no dice por qué: suelta la ayuda de `--no-index`, que un agente leyó
  // como hook roto. El porqué —no es un repositorio, o es de otro dueño— lo da `rev-parse`, y se cita ése.
  if (/--no-index/.test(result.stderr || '')) block(`git no toma ${dir} como repositorio: `
    + spawnSync('git', ['-C', dir, 'rev-parse'], { encoding: 'utf8' }).stderr.trim())
  const why = (result.stderr || '').trim() || (result.error && result.error.message) || 'git falló'
  block(`no se pudo leer el índice de ${dir} (${why}). Un guard que no puede verificar no autoriza. `
    + 'Si usaste una variable en `git -C`, escribí la ruta literal.')
}

// El índice que un hook de pre-ejecución lee es el de **antes** del comando, y el comando puede ser
// justamente el que lo llene. Ahí los tres guards que juzgan mirando el índice no fallan: leen bien,
// encuentran cero archivos y concluyen que no hay nada que revisar.
//
// Reconstruir el índice futuro desde el texto del `add` sería peor: tendría que resolver globs, `-u`,
// `-p` y el alias que esconde otro `add`, o sea acertar en los casos fáciles y fallar callado en los
// difíciles, que es el modo de fallo que esto viene a cerrar. Pedir dos comandos cuesta una línea.
//
// El mensaje se vacía antes de mirar porque un commit que explica esta misma regla lo nombra, y
// bloquearlo dejaría sin escribir el commit que la documenta — pasó con la prohibición de stagear todo.
//
// La otra forma de llenar el índice tarde es `git commit -a`, y la frena `git-add`: además de cegar a
// estos guards viola R8 por escrito, así que su razón vive con esa regla y no acá.
//
// Devuelve también el directorio porque dos de los tres guards siguen leyendo del repositorio después
// —el lockfile que está al lado del manifiesto, el `package.json` que dice qué gate correr—, y
// resolverlo dos veces sería preguntar dos veces lo mismo.
//
// Y con `input`, sólo sobre un repositorio de la sesión: el commit en uno ajeno vuelve `foreign` y sin
// nada staged, y cada guard lo deja pasar. Por qué, en `owns`.
function stagedForCommit(command, cwd, input) {
  const dir = gitDirectory(command, cwd, input)
  if (input && !owns(input, dir)) return { dir, staged: [], foreign: true }
  if (/\bgit\s+add\b/.test(withoutGitGlobals(unquoted(command)))) {
    block('El comando stagea y commitea a la vez, así que este guard lee el índice de antes de stagear '
      + 'y no puede ver qué se commitea. Stageá las rutas en un comando y commiteá en otro.')
  }
  return { dir, staged: stagedFiles(dir) }
}

// Si un repositorio es de la sesión: la carpeta en la que se abrió, la raíz ops o una de las raíces de
// código que la instancia declaró. Una puerta opina sobre el repositorio que la declara y no sobre sus
// vecinos (R26): los guards de commit miraban el comando y no a dónde apuntaba, así que un `git -C` hacia
// un repositorio desechable se frenaba por su forma y, con código staged, corría la suite del otro —54 s
// medidos sobre un clon que la sesión no tenía abierto (caso 258)—.
//
// Cuenta estar adentro o contenerla, porque el commit puede lanzarse desde una subcarpeta del repositorio
// o desde el repositorio que contiene a la instancia. Una ruta que no se resuelve —`-C $VAR`— queda
// colgando de la carpeta de la sesión, así que cae del lado que frena.
function owns(input, dir) {
  const session = path.resolve(sessionStart(input))
  const ops = opsRoot(input)
  const declared = ops
    ? (configOf(ops).workspaceRoots || []).filter((one) => one && one.path).map((one) => path.resolve(ops, one.path))
    : []
  // El árbol de una línea declarada también es de la sesión: vive en `lines/`, fuera de toda raíz de `workspaceRoots`,
  // y sin esto ningún guard de commit lo juzgaba —ni `git add -A`, ni la rama viva, ni la puerta— (caso 414).
  const lines = ops ? LT.trees(ops).map((one) => one.tree) : []
  return [session, ...(ops ? [ops] : []), ...declared, ...lines].some((root) => within(root, dir) || within(dir, root))
}

// Si `target` es `base` o cuelga de ella, con las dos rutas reales: `run-hook.sh` exporta la raíz ops con el
// `pwd` lógico, que conserva un enlace simbólico, y git contesta el toplevel real. Comparadas tal cual daban
// `../../…` y dos guards dejaban de frenar en silencio (revisión del 334 y el 333). Lo que no existe se
// resuelve sin más, para poder preguntar por un destino que todavía no está.
function realPath(target) {
  try { return fs.realpathSync(target) } catch { return path.resolve(target) }
}

function within(base, target) {
  const relative = path.relative(realPath(base), realPath(target))
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

// La raíz del repositorio git que contiene `dir`, real; sin git, `dir`. El índice nombra sus rutas desde acá
// y `checkout-index` escribe sólo lo que cuelga del cwd, así que lo que mira el índice parte de acá.
function toplevel(dir) {
  const result = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' })
  return result.status === 0 ? realPath(result.stdout.trim()) : path.resolve(dir)
}

function findOpsRoot(start) {
  let current = path.resolve(start)
  while (true) {
    if (fs.existsSync(path.join(current, 'ops.config.json'))
      && fs.existsSync(path.join(current, 'planning'))) {
      return current
    }
    const parent = path.dirname(current)
    if (parent === current) return ''
    current = parent
  }
}

// Lo que un proyecto declaró que puede escribirse: su raíz de ops, las raíces de código con los árboles de
// tarea de sus repositorios, y las rutas que exentó sin que sean código. Lo preguntan los dos guards de
// límites —el que mira un `Write` y el que mira el destino de un comando— y tienen que responder lo mismo:
// con dos copias, una herramienta escribiría donde la otra bloquea, que es exactamente el agujero que el
// segundo vino a cerrar.
//
// Sin raíz legible no hay lista, y quien pregunta se abstiene: el guard que no sabe dónde está no
// inventa un límite.
function writableRoots(input) {
  const root = opsRoot(input)
  if (!root) return null
  const config = configOf(root)
  const declared = (config.workspaceRoots || []).map((entry) => path.resolve(root, entry.path))
  return [
    ...withTaskTrees(root, declared),
    ...writableOutsideRoots(root, config).map((entry) => entry.path),
    ...ownTreeFolder(input, root),
    ...claimedMilestones(input, root),
    ...sessionScratch(input),
    ...runnerScratch(input),
  ]
}

// Caso 570: sólo la carpeta de la persona; lo de otra, de un equipo o lo global lo escriben los comandos o su dueño.
// Y sólo si cae donde dice: el árbol es un repositorio compartido, git guarda enlaces, y un `people/` o una carpeta
// propia enlazados —también colgados, o hacia la de otra persona— abrirían lo de detrás. Se compara con `landing`,
// que es como el guard juzga la escritura; el árbol entero enlazado (`tasksPath`) sigue valiendo.
function ownTreeFolder(input, root) {
  const { tree } = viewOf(input, root)
  if (!tree || !tree.me) return []
  const own = path.join(tree.dir, 'people', tree.me.key)
  return landing(path.sep, own) === path.join(landing(path.sep, tree.dir), 'people', tree.me.key) ? [own] : []
}

// Y el archivo de cada hito compartido que la persona tiene reclamado: lo edita ella mientras dure el reclamo (plan,
// sección 7; caso 592). Quién lo tiene lo decide la vista, como para `claim` y `done`; con la misma comparación por
// `landing` que la carpeta propia.
function claimedMilestones(input, root) {
  const view = viewOf(input, root)
  if (!view.tree || !view.tree.me) return []
  const dir = landing(path.sep, view.tree.dir)
  return V.backlog(view).filter((one) => V.shared(one) && one.mine).map((one) => path.join(one.base, one.file))
    .filter((file) => landing(path.sep, file) === path.join(dir, path.relative(view.tree.dir, file)))
}

// Una vez por llamada del hook: cada guard la pide por cada archivo, y armarla lanza git.
const views = new WeakMap()
const viewOf = (input, root) => {
  const key = input && typeof input === 'object' ? input : null
  if (!key) return V.of(path.join(root, 'planning'))
  if (!views.has(key)) views.set(key, V.of(path.join(root, 'planning')))
  return views.get(key)
}

// El árbol de tareas montado, por dónde cae de verdad, y la carpeta propia si se abre: una raíz declarada que lo
// contiene —la `..` que siembra una sidecar— no lo vuelve escribible entero (caso 596). `named` es la ruta declarada,
// por la que se escribe si el árbol entero es un enlace. Null sin árbol.
function treeZone(input) {
  const root = opsRoot(input)
  const { tree } = root ? viewOf(input, root) : {}
  if (!tree || !tree.mounted) return null
  const [own] = ownTreeFolder(input, root)
  return { dir: landing(path.sep, tree.dir), named: tree.dir, own: own ? landing(path.sep, own) : '',
    held: claimedMilestones(input, root).map((file) => landing(path.sep, file)) }
}

// El scratchpad que el runner le da a la sesión para sus archivos de paso. Claude Code lo manda en cada
// llamada como `scratchpad_dir`. Sin esto, cada sonda, cada script de una mutación y cada parche que un
// agente escribía ahí se frenaba por estar fuera de las raíces: 14 de los 44 frenos de una instancia real, y
// todos terminaban igual, con el agente escribiendo el mismo archivo en otro lado (caso 288).
//
// Vale sólo si cuelga del temporal del sistema: el dato llega en la entrada, y una ruta que no sea desechable
// no se vuelve escribible por venir ahí.
function sessionScratch(input) {
  const given = input && typeof input.scratchpad_dir === 'string' ? path.resolve(input.scratchpad_dir) : ''
  const disposable = [os.tmpdir(), '/tmp'].some((base) => given.startsWith(`${path.resolve(base)}${path.sep}`))
  return given && disposable && !linked(given) ? [given] : []
}

// Si la carpeta es un enlace: el límite juzga por dónde cae la escritura, así que una carpeta de la sesión que apunta
// a otra parte abriría lo de detrás —el home entero, si alguien la enlaza ahí— (revisión del caso 516).
function linked(dir) {
  try { return fs.lstatSync(dir).isSymbolicLink() } catch { return false }
}

// El temporal de proyecto que Gemini CLI le da a la sesión, `~/.gemini/tmp/<proyecto>`: Gemini no deja escribir en
// `/tmp`, así que es el único lugar donde va la copia de una mutación (caso 516). Se deduce de `transcript_path`, que
// cuelga de ahí en `chats/`, y lo único que se abre es esa carpeta, si no es un enlace: el home y `~/.gemini` no se
// vuelven escribibles por venir en la entrada.
function runnerScratch(input) {
  const given = input && typeof input.transcript_path === 'string' ? path.resolve(input.transcript_path) : ''
  const base = path.join(os.homedir(), '.gemini', 'tmp')
  const parts = path.relative(base, given).split(path.sep)
  if (!given || parts[0] === '..' || parts[1] !== 'chats') return []
  const dir = path.join(base, parts[0])
  return linked(dir) ? [] : [dir]
}

// La pregunta exacta y nada más. Las excepciones viven en quien las necesita: un `>` a `/dev/null` es
// corriente y una escritura de `Write` ahí no lo es, así que perdonarlas acá le habría cambiado en
// silencio el alcance a `workspace-boundary`, que no es lo que se vino a hacer.
function outsideRoots(file, allowed) {
  return !allowed.some((base) => file === base || file.startsWith(`${base}${path.sep}`))
}

// Va en los dos bloqueos y no en uno: un límite que sólo dice «no» enseña a rodearlo, y el rodeo que
// este mensaje evita es cambiar de herramienta, que es por donde el límite se perdía entero.
// Decía «declaralo», y el agente lo hacía: la declaración es cosa de la persona desde el 373.
const DECLARE_IT = 'Si el proyecto necesita escribir ahí siempre, lo declara una persona en writableOutsideRoots '
  + 'de ops.config.json, o de ops.config.local.json si la ruta es sólo de esta máquina —o lo escribís vos y '
  + 'ella confirma la entrada—; cambiar de herramienta no lo autoriza.'

// La raíz donde vive `planning/`, que es donde se busca la aprobación. La resuelven igual los guards de
// archivos, los de shell y la aprobación misma, así que se resuelve en un solo lugar.
// Desde dónde se busca: la carpeta en la que el runner abrió la sesión, o el directorio de la llamada.
const sessionStart = (input) => process.env.OPS_ROOT || process.env.CLAUDE_PROJECT_DIR || input.cwd || cwdOf(input)

function opsRoot(input) {
  return findOpsRoot(sessionStart(input))
}

module.exports = {
  carriesContent,
  rawCommandOf,
  readInput, FIRST_BYTE_MS, commandOf, patchOf, filesOf, contentOf, cwdOf, block, configOf,
  gitDirectory, isCommit, withoutGitGlobals, stagedFiles, stagedForCommit, owns, asRun, expandAssigned,
  assignedValues,
  runnerScratch,
  findOpsRoot, opsRoot, within, realPath, toplevel,
  writableRoots, outsideRoots, treeZone, DECLARE_IT, unquoted,
}
