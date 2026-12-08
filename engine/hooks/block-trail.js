'use strict'

// El rastro de lo que un guard frenó o le preguntó a una persona, y de lo que destrabaron el diálogo y el archivo de
// aprobación (caso 674). Los otros rastros anotan autorizaciones; éste anota también el intento, que es lo primero que
// pregunta una auditoría: qué quiso hacer el agente, aunque nadie lo haya dejado pasar.
//
// **Lo intentado va en forma corta, nunca el comando entero**: el verbo de un comando, la herramienta y la ruta de una
// escritura, el nombre de una herramienta MCP. Un argumento puede ser un secreto, y el rastro no se versiona pero
// tampoco se cifra. Lo que destrabó el archivo va entero, como lo anota el chat: esa línea la escribió la persona.
//
// **Sólo dentro de una instancia** (`forInstance`): en el molde o en el propio toolkit el rastro caería en un
// `planning/` que viaja en el paquete o que no debe existir.
//
// Como `trail.js`, **no frena nada**: lo que se anota ya se decidió, y un registro que no se pudo escribir no cambia
// esa decisión.

const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const TRAIL = require('./trail')
const { BLOCK, GRANT, forInstance } = require('../core/trails')
const { opsRoot, unquoted, withoutGitGlobals } = require('./input')

// El programa de cada tramo, y su subcomando sólo en los que lo llevan: cualquier otra segunda palabra puede ser un
// argumento, y un argumento puede ser una clave (`echo clave | sudo -S …`). La primera palabra que no es un programa
// —`FOO=x`, una ruta— se descarta.
const PROGRAM = /^[a-z][\w.-]*$/i
const VERB = /^[a-z][a-z-]{0,19}$/
const SUBCOMMANDS = new Set(['git', 'gh', 'npm', 'pnpm', 'yarn', 'docker', 'kubectl', 'helm', 'terraform', 'tofu',
  'pulumi', 'cdk', 'cargo', 'go', 'pip', 'node', 'make'])

// Cada tramo de un comando compuesto va por separado: `cd repo && git push origin main` frenó por el push. Y sin las
// opciones globales de git, que ponen una ruta donde va el verbo (`git -C app reset`).
const short = (segment) => {
  const [first, second] = withoutGitGlobals(segment).trim().split(/\s+/).filter((one) => !one.includes('='))
  if (!first || !PROGRAM.test(first)) return ''
  return SUBCOMMANDS.has(first) && VERB.test(second || '') ? `${first} ${second}` : first
}

// Sólo la primera línea y sin lo que va entre comillas: el resto es el cuerpo de un heredoc, un mensaje o un argumento,
// y un `;` escrito adentro partía el tramo ahí.
function what(input, root) {
  const tool = input.tool_input || {}
  if (typeof tool.command === 'string') {
    const [line] = unquoted(tool.command).trim().split('\n')
    return line.split(/&&|\|\||[;|]/).map(short).filter(Boolean).join(' ; ') || input.tool_name || ''
  }
  const file = tool.file_path || tool.notebook_path || tool.path
  if (typeof file !== 'string') return input.tool_name || ''
  const relative = root ? path.relative(root, file) : file
  const shown = relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : file
  return `${input.tool_name || ''} ${shown}`.trim()
}

const rootOf = (input) => {
  const root = opsRoot(input)
  return root && forInstance(root) ? root : ''
}

// Las herramientas cuyo `PostToolUse` lee la marca: el matcher de `guard-asked-ran.sh` en la configuración de Claude
// Code.
// Lo que pregunta por `Read`, `Grep` o MCP ya lo anotan `post-read` y `post-mcp`, y una marca ahí no la leería nadie.
const AFTER = ['Bash', 'Edit', 'Write']

// Un freno de verdad (`decision: 'frenó'`) o un diálogo que espera a la persona (`'preguntó'`). La pregunta deja además
// su marca, para que el `PostToolUse` de la misma llamada sepa que corrió porque alguien la aprobó.
// Lo que el archivo destrabó tampoco corrió: un freno lo descarta, y una pregunta lo guarda en la marca.
function blocked(input, guards, decision = 'frenó') {
  const filedNow = held.splice(0)
  try {
    if (!input || !input.hook_event_name) return
    const root = rootOf(input)
    if (!root) return
    const entry = { at: new Date().toISOString(), decision, guards, tool: input.tool_name || null,
      what: what(input, root), session: input.session_id || null }
    TRAIL.append(root, BLOCK, [entry])
    if (decision !== 'preguntó' || !AFTER.includes(input.tool_name)) return
    mark(input, { guards, what: entry.what, filed: filedNow.map((one) => one.item) })
  } catch { /* el rastro no cambia la decisión, que ya se tomó */ }
}

// La marca vive en el temporal, con la llamada como clave: la entrada del `PostToolUse` trae la misma herramienta y la
// misma entrada que la del `PreToolUse`, y no hace falta que el runner mande un id de llamada.
// Una por usuario y cerrada: compartida, la primera persona de la máquina dejaba sin rastro a las demás.
const DIR = path.join(os.tmpdir(), `cauce-asked-${process.getuid ? process.getuid() : 'x'}`)
const keyOf = (input) => crypto.createHash('sha256')
  .update(JSON.stringify([input.session_id || '', input.tool_name || '', input.tool_input || {}])).digest('hex')
const markPath = (input) => path.join(DIR, keyOf(input))

function mark(input, saved) {
  try {
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
    fs.writeFileSync(markPath(input), JSON.stringify(saved))
  } catch { /* sin marca, la aprobación no se anota: es lo que pasaba antes */ }
}

const unmark = (input) => {
  try { fs.unlinkSync(markPath(input)) } catch { /* no había marca */ }
}

// La misma llamada pasó sin preguntar —otro mensaje la autorizó—: una marca vieja anotaría como aprobada por diálogo
// una corrida que no lo fue. Sólo antes de la herramienta: después corren varios `PostToolUse` a la vez, y el de otro
// grupo se llevaría la marca antes de que la lea `ran`.
function cleared(input) {
  if (input && input.hook_event_name === 'PreToolUse') unmark(input)
}

// En `PostToolUse`: si la llamada que corrió tenía marca, la aprobó la persona en el diálogo. Si no corrió —la rechazó,
// o la sesión se cortó— no hay `PostToolUse`, y en el rastro queda la pregunta sin concesión, que es lo que pasó.
// La que corrió y falló llega por `PostToolUseFailure`: también se aprobó, y sin ese evento no quedaba (caso 674).
function ran(input) {
  let saved
  try { saved = JSON.parse(fs.readFileSync(markPath(input), 'utf8')) } catch { return }
  unmark(input)
  try {
    const root = rootOf(input)
    if (!root || !saved || typeof saved !== 'object') return
    const grantedAt = new Date().toISOString()
    const session = input.session_id || null
    const failed = input.hook_event_name === 'PostToolUseFailure' ? { failed: true } : {}
    const byFile = Array.isArray(saved.filed) ? saved.filed : []
    const asked = { grantedAt, item: saved.what, via: 'diálogo', guards: saved.guards, ...failed, session }
    TRAIL.append(root, GRANT, [asked,
      ...byFile.map((item) => ({ grantedAt, item, via: 'archivo', ...failed, session }))])
  } catch { /* el rastro no cambia nada de lo que ya corrió */ }
}

// Lo que destrabó una línea de `.ops-approval`. Se junta mientras corren los guards y se escribe sólo si la llamada
// pasa (`passed`): otro guard puede frenarla después, y entonces no corrió (caso 674). Una vez por ítem: un guard
// coteja el archivo más de una vez para la misma llamada.
const held = []
function filed(root, input, items) {
  if (!root || !forInstance(root)) return
  for (const item of items) if (!held.some((one) => one.item === item)) held.push({ root, item })
}

function passed(input) {
  const now = held.splice(0)
  if (!now.length) return
  try {
    const grantedAt = new Date().toISOString()
    const session = (input && input.session_id) || null
    TRAIL.append(now[0].root, GRANT, now.map(({ item }) => ({ grantedAt, item, via: 'archivo', session })))
  } catch { /* como arriba */ }
}

module.exports = { AFTER, blocked, cleared, filed, passed, ran, what }
