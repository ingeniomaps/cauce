#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// Dónde quedó la raíz ops respecto de la carpeta que Antigravity abre. Lo completa
// `automation install`, que es el único momento en que se sabe: en modo sidecar la raíz ops es un
// hermano de los repos de producto, y ninguna búsqueda hacia arriba la encuentra. Sin esto el bridge
// no hallaba `ops.config.json` y, como falla cerrado, negaba cada llamada a herramienta.
const OPS_DIR = '{{OPS_DIR}}'

// Y la ruta absoluta. Un `agy` viejo mandaba `workspacePaths` vacío y un `Cwd` que apuntaba al scratch del CLI
// o al home, y ejecutaba la copia registrada en `~/.gemini/config/plugins/`, cuyo `__dirname` no lleva a ningún
// proyecto: sin el ancla escrita al instalar no había raíz. La raíz sigue saliendo de acá. La carpeta que manda
// `agy` 1.4.0 decide otra cosa: si esta llamada es del proyecto o el puente se abstiene (caso 392).
const OPS_ROOT = '{{OPS_ROOT}}'

// Los dos marcadores y la carpeta desde la que corre el puente, juntos y pasables como argumento. El
// default es lo que `automation install` deja escrito; poder reemplazarlo es lo que permite ejercer
// desde el repositorio lo que sólo existe instalado. Sin eso, la resolución de la raíz —donde ya se
// escondieron dos fallas que negaban cada llamada a herramienta— sólo se puede probar sobre una copia,
// y una copia no la mide ninguna cobertura.
const MARKERS = { dir: OPS_DIR, root: OPS_ROOT, plugin: __dirname }

function isRoot(dir) {
  const instance = fs.existsSync(path.join(dir, 'planning'))
  const toolkit = fs.existsSync(path.join(dir, 'engine', 'hooks', 'run.js'))
  return fs.existsSync(path.join(dir, 'ops.config.json')) && (instance || toolkit)
}

function declaredRoot(markers) {
  if (!markers.root.startsWith('{{') && isRoot(markers.root)) return markers.root
  // El plugin corriendo desde donde `automation install` lo dejó, que es el caso sin registrar.
  const installed = path.resolve(markers.plugin, '..', '..', '..')
  const root = markers.dir.startsWith('{{') ? installed : path.join(installed, markers.dir)
  return fs.existsSync(path.join(root, 'ops.config.json')) ? root : ''
}

// En sidecar se abre la carpeta de la compañía y la raíz ops es una de sus hijas, así que buscar sólo
// hacia arriba no la encuentra nunca: el puente fallaba cerrado y negaba cada llamada a herramienta.
// Un nivel hacia abajo alcanza para los dos modos y es determinista; recorrer el árbol del producto,
// no. Dos candidatas hermanas es una ambigüedad que nadie puede resolver acá: se abstiene.
function childRoot(dir) {
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return '' }
  const roots = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => path.join(dir, entry.name))
    .filter(isRoot)
  return roots.length === 1 ? roots[0] : ''
}

function findRoot(input, markers = MARKERS) {
  const declared = declaredRoot(markers)
  if (declared) return declared
  const args = input.toolCall && input.toolCall.args || {}
  const starts = [args.Cwd, process.cwd(), ...(input.workspacePaths || [])].filter(Boolean)
  for (const start of starts) {
    const base = path.resolve(start)
    const child = isRoot(base) ? base : childRoot(base)
    if (child) return child
    let current = path.dirname(base)
    while (true) {
      if (isRoot(current)) return current
      const parent = path.dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  throw new Error('No se encontró una raíz Cauce desde el workspace de Antigravity.')
}

function engineAt(root, file) {
  const candidates = [
    path.join(root, 'node_modules', '@ingeniomaps', 'cauce', 'engine', 'hooks', file),
    path.join(root, 'engine', 'hooks', file),
    path.join(root, '..', 'node_modules', '@ingeniomaps', 'cauce', 'engine', 'hooks', file),
  ]
  // Copia de `packagePath`; su porqué vive allá. Son cuatro los que la repiten y el motor los nombra.
  return candidates.find(fs.existsSync) || ''
}

function runtimeAt(root) {
  const runtime = engineAt(root, 'run.js')
  if (!runtime) throw new Error('No se encontró el runtime engine/hooks/run.js.')
  return require(runtime)
}

// La entrada se lee con el lector del motor y no con uno propio: el puente tenía su copia, y la copia se
// colgaba con stdin abierto y convertía un JSON ilegible en `allow` (caso 198). Lo que no se puede usar para
// encontrarlo es la entrada misma, que todavía no se leyó: se busca como `findRoot` sin entrada —la raíz que
// `install` dejó escrita y, si no resuelve, desde donde corre el puente—. Sólo la declarada dejaba sin
// lector, negando cada llamada, a un proyecto movido que los guards sí encontraban. Sin ninguna, se niega.
function inputReader(markers = MARKERS) {
  let root = ''
  try { root = findRoot({}, markers) } catch { /* sin raíz no hay motor: lo dice el error de abajo */ }
  const reader = root && engineAt(root, 'input.js')
  if (!reader) {
    throw new Error('No se encontró engine/hooks/input.js, con el que se lee la entrada, ni en la raíz que '
      + `automation install declaró (${declaredRoot(markers) || 'ninguna'}) ni desde ${process.cwd()}. `
      + 'Reinstalá el runner.')
  }
  return require(reader)
}

// La carpeta que el runner abrió, deducida de la raíz: en sidecar la raíz ops es su hija, y en modo
// embebido son la misma.
function workspaceOf(root, markers) {
  const relative = markers.dir.startsWith('{{') ? '' : markers.dir.replace(/\/+$/, '')
  if (!relative) return root
  return path.resolve(root, ...relative.split('/').map(() => '..'))
}

function within(dir, base) {
  const relative = path.relative(base, dir)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

// Contra qué resuelven los guards una ruta relativa o el directorio git. El `Cwd` de Antigravity no
// sirve para eso: apunta al scratch del CLI o al home, así que un guard que juzgue `src/x.js` estaría
// juzgando otro archivo, y uno que busque el repo git lo buscaría fuera del proyecto. Se respeta el
// que manda sólo si cae adentro del workspace —si algún día manda uno real, es mejor que el nuestro—;
// si no, el workspace, que es donde el runner dice estar trabajando.
function cwdFor(args, root, markers) {
  const declared = args.Cwd && path.resolve(String(args.Cwd))
  const workspace = workspaceOf(root, markers)
  return declared && within(declared, workspace) ? declared : workspace
}

function normalize(input, root, markers = MARKERS) {
  const args = input.toolCall && input.toolCall.args || {}
  // `Path`, `Content` y `Replacement` son los de `write_file` y `edit_file`, con que escribe agy 1.4; los otros, los de
  // las herramientas de antes, que una instalación con un agy anterior sigue recibiendo (caso 410).
  const file = args.TargetFile || args.AbsolutePath || args.Path || ''
  const content = args.CodeContent || args.ReplacementContent
    || (args.ReplacementChunks && JSON.stringify(args.ReplacementChunks)) || args.Content || args.Replacement || ''
  // Una conversación hija no registra mensaje (`recordMessage`): sin esto la nota de `unrecorded.js` le pedía a la
  // persona abrir una sesión nueva en cada freno. Con `agent_id` se juzga como un subagente, así que tampoco publica:
  // ni un push con su línea en `.ops-approval` o con `allowPush`, ni `ops tasks sync` ni los demás que publican el
  // árbol de tareas, salvo `claim`, `done` y `review`. Lo que no se midió es qué abre agy como hija, ni si debería
  // heredar lo que confirmó la raíz.
  const child = Boolean(input.rootConversationId) && input.rootConversationId !== input.conversationId
  return {
    session_id: input.conversationId,
    ...(child ? { agent_id: input.conversationId } : {}),
    cwd: cwdFor(args, root, markers),
    tool_input: {
      command: args.CommandLine || '',
      file_path: file,
      content,
    },
  }
}

function respond(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`)
}

const STOP_NOTICE = 'Cauce, aviso de un guard del proyecto: '

function refusal(event, message, blocking) {
  const reason = `Cauce: ${message}`
  if (event !== 'stop') return { decision: 'deny', reason }
  // Un guard que bloquea marca su error con `blocked` (engine/hooks/run.js); cualquier otro es que el
  // puente no llegó a juzgar nada. En `stop` los dos devolvían `continue`, y eso ata al agente: la
  // raíz que no resuelve no se arregla sola, así que cada intento de cerrar repite el mismo error.
  // El bloqueo sigue dando `continue` —es el mecanismo funcionando—; la falla deja cerrar y avisa.
  return blocking ? { decision: 'continue', reason } : { decision: 'stop', reason }
}

// Lo que cada evento tiene que traer para que sus guards juzguen algo. `normalize` lee campos por nombre y
// convierte en `''` el que no encuentra, así que una llamada con otra forma —un campo renombrado en una
// actualización de Antigravity— llegaba vacía a los guards, ninguno frenaba y el puente respondía `allow`:
// todos los guards apagados sin rastro (caso 200). Cerrado por defecto: sin lo que el evento juzga, se niega
// y se dice qué llegó, que es lo que hace falta para enseñarle la forma nueva a `normalize`.
//
// Una entrada vacía no es una llamada con otra forma: no describe ninguna, y es como se invoca a mano, con
// `OPS_HOOK_COMMAND` u `OPS_HOOK_FILE` (caso 198).
const DESCRIBED_BY = {
  'pre-shell': { field: 'command', names: 'CommandLine' },
  'pre-files': { field: 'file_path', names: 'TargetFile, AbsolutePath ni Path' },
  // La lectura de agy 1.4 (`read_file`) nombra el archivo en `Path`, y sin él `secrets-read` no tendría qué juzgar
  // (caso 413).
  'pre-read': { field: 'file_path', names: 'TargetFile, AbsolutePath ni Path' },
}

// Un archivo sin su contenido tampoco se puede juzgar: los guards que miran qué se escribe —secretos,
// migraciones— verían un texto vacío. Basta que el campo esté; vacío es un archivo vacío.
const CONTENT_FIELDS = ['CodeContent', 'ReplacementContent', 'ReplacementChunks', 'Content', 'Replacement']

function undescribed(event, input, normalized) {
  const need = DESCRIBED_BY[event]
  if (!need || !Object.keys(input).length) return ''
  const fields = (input.toolCall && input.toolCall.args) || {}
  const args = Object.keys(fields)
  const missing = !normalized.tool_input[need.field] ? need.names
    : event === 'pre-files' && !CONTENT_FIELDS.some((field) => field in fields)
      ? 'CodeContent, ReplacementContent, ReplacementChunks, Content ni Replacement' : ''
  if (!missing) return ''
  const received = args.length ? `toolCall.args trae ${args.join(', ')}` : `llegó ${Object.keys(input).join(', ')}`
  return `la llamada no trae ${missing}, así que no hay nada que juzgar y no se autoriza (${received}). Si `
    + 'Antigravity cambió el formato de sus llamadas, el puente tiene que aprenderlo en normalize().'
}

// Si el payload nombra la carpeta de trabajo y no cae dentro de este proyecto, el puente se abstiene: es una copia
// global corriendo en una carpeta ajena (caso 392, R26). Una carpeta de más arriba también es ajena —`agy` sólo
// descubre el plugin desde el proyecto hacia adentro—, y sin carpeta en el payload no hay cómo saberlo: se juzga.
// Las dos rutas se comparan reales, porque abstenerse es dejar pasar: un symlink de un solo lado callaba al puente
// dentro de su propio proyecto.
function real(dir) {
  try { return fs.realpathSync(dir) } catch { return path.resolve(dir) }
}

function elsewhere(input, markers = MARKERS) {
  const listed = Array.isArray(input.workspacePaths) ? input.workspacePaths : []
  const paths = listed.filter((one) => typeof one === 'string' && one).map(real)
  const root = declaredRoot(markers)
  if (!paths.length || !root) return false
  const workspace = real(workspaceOf(root, markers))
  return !paths.some((one) => within(one, workspace))
}

// `agy` 1.4.12 no le muestra al modelo el `reason` de un `allow` ni un `systemMessage` inyectado; sí
// `ephemeralMessage`, en `PreInvocation`, que corre antes del siguiente turno (caso 466). El aviso espera ahí, por
// conversación.
function noticesFile(input) {
  const id = String((input && input.conversationId) || '').replace(/[^a-zA-Z0-9_-]/g, '_')
  return id ? path.join(os.tmpdir(), `cauce-agy-avisos-${id}`) : ''
}

function keepNotices(input, notices) {
  const file = noticesFile(input)
  if (!file) return
  try { fs.appendFileSync(file, `${notices.join('\n')}\n`) } catch { /* un aviso no frena nada */ }
}

function pendingNotices(input) {
  const file = noticesFile(input)
  if (!file) return {}
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8').trim()
    fs.unlinkSync(file)
  } catch { return {} }
  return text ? { injectSteps: [{ ephemeralMessage: `Aviso de un guard del proyecto:\n${text}` }] } : {}
}

// El mensaje de la persona, que Antigravity no manda por un evento propio: lo trae cada `PreInvocation` como
// `lastUserInput`, y `invocationNum` vuelve a 0 sólo cuando ella escribe. Medido en agy 1.5.29 el 2026-12-11 (caso
// 706): en una continuación pedida por `Stop`, `invocationNum` sigue subiendo, y registrarla repetiría su último
// «dale» sobre lo que se frenó después. Una conversación que no es la raíz no la abrió ella —cuál la abre no se
// midió— y no cuenta, y tampoco una sin `rootConversationId`, que no dice cuál es: un agy que no lo mande deja el chat
// cerrado, que es la dirección segura.
function recordMessage(input, markers = MARKERS) {
  if (input.invocationNum !== 0 || typeof input.lastUserInput !== 'string') return
  if (!input.rootConversationId || input.rootConversationId !== input.conversationId) return
  if (elsewhere(input, markers)) return
  try {
    const root = findRoot(input, markers)
    process.env.OPS_ROOT = root
    runtimeAt(root).executeAll(['prompt'],
      { session_id: input.conversationId, prompt: input.lastUserInput, cwd: workspaceOf(root, markers) })
  } catch { /* sin registro, los guards frenan como antes */ }
}

// Antigravity no tiene fin de sesión: su `Stop` es el fin de turno que lanza el sync del árbol de tareas (caso 615). Lo
// que falle ahí no cambia lo que contesta el puente. Con la entrada vacía no lanza: es la sonda de `doctor` o una
// invocación a mano, no un turno que terminó.
function launchSync(root, input) {
  if (!Object.keys(input).length) return
  try {
    const launcher = engineAt(root, 'sync-launch.js')
    if (launcher) require(launcher).launch(root, 'turn-end')
  } catch { /* el sync no es un guard */ }
}

function evaluate(event, input) {
  if (elsewhere(input)) return event === 'stop' ? { decision: 'stop' } : { decision: 'allow' }
  try {
    const root = findRoot(input)
    process.env.OPS_ROOT = root
    // El tope que `hooks.json` le declara al hook, para que `verify` frene antes: `engine/hooks/deadline.js`.
    process.env.CAUCE_HOOK_TIMEOUT = process.argv[3] || ''
    if (event === 'stop') launchSync(root, input)
    const hooks = runtimeAt(root)
    const normalized = normalize(input, root)
    if (!hooks.hookGroups[event]) throw new Error(`Evento Antigravity desconocido: ${event || '(vacío)'}`)
    const missing = undescribed(event, input, normalized)
    if (missing) throw new Error(missing)
    const notices = hooks.executeAll([event], normalized)
    // Un guard de cierre que falla avisa y deja cerrar (caso 559); por qué lleva prefijo, en `probe-bridge.js`.
    if (event === 'stop') {
      return notices.length ? { decision: 'stop', reason: `${STOP_NOTICE}${notices.join('\n')}` } : { decision: 'stop' }
    }
    if (!notices.length) return { decision: 'allow' }
    keepNotices(input, notices)
    return { decision: 'allow' }
  } catch (error) {
    return refusal(event, error.message, error.blocked)
  }
}

async function main(event = process.argv[2]) {
  let input
  try {
    const engine = inputReader()
    const usage = 'pasale el JSON de Antigravity —printf \'%s\' '
      + `'{"toolCall":{"args":{"CommandLine":"…"}}}' | node hook.js ${event || '<evento>'}—`
    input = await engine.readInput(process.stdin, engine.FIRST_BYTE_MS, usage)
  } catch (error) {
    // El lector del motor marca `blocked` lo que no pudo leer, porque para un guard eso es bloquear. Acá
    // es el puente sin nada que juzgar, y en `stop` eso deja cerrar: reintentar no arregla la entrada. `pre-invocation`
    // no juzga nada: sin entrada, no hay aviso que entregar.
    return respond(event === 'pre-invocation' ? {} : refusal(event, error.message, false))
  }
  if (event === 'pre-invocation') recordMessage(input)
  respond(event === 'pre-invocation' ? pendingNotices(input) : evaluate(event, input))
}

if (require.main === module) main()

module.exports = { evaluate, findRoot, normalize, inputReader, keepNotices, pendingNotices, recordMessage }
