#!/usr/bin/env node
'use strict'

// El registro de guards y su despacho: cuáles existen, en qué grupo corre cada uno y qué documenta.
// Es el punto por el que un runner los invoca —`run-hook.sh` ejecuta este archivo— y lo único que
// crece de a un guard. Lo que cada uno hace vive en `shell.js` y `files.js`, según qué lee de la
// entrada; cómo se lee esa entrada, en `input.js`.

// Antes de cargar los guards, por la misma razón que en `ops.js`. Frena o avisa con la decisión que `run-hook.sh` pasa
// en CAUCE_HOOK_STOPS, como cuando no hay Node; sin la variable no se sabe, y lo que no se sabe frena (R27).
if (require.main === module) {
  const { floorMessage, stop } = require('../core/node-floor')
  const below = floorMessage()
  if (below) {
    const stops = process.env.CAUCE_HOOK_STOPS !== '0'
    stop(`${stops ? 'BLOQUEADO' : 'Aviso'} [${process.argv.slice(2).join(' ')}]: ${below}`, stops ? 2 : 1)
  }
}

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { readInput, block, opsRoot } = require('./input')
const shell = require('./shell')
const { dependencies } = require('./dependencies')
const { verify } = require('./verify')
const files = require('./files')
const { migrations } = require('./migrations')
const chat = require('./chat')
const { rulesNotice } = require('./rules-notice')
const CF = require('./confirm')
const { secretsShell } = require('./secrets-shell')
const { opsConfig, opsConfigShell, restoresConfig } = require('./ops-config')
const { runtimeWrites, runtimeShell } = require('./runtime')
const { lineCommand } = require('./line-command')
const { jiraAdf } = require('./jira')
const { mcpWrites, mcpGranted } = require('./mcp-writes')
const { secretsGranted } = require('./secrets-granted')
const { testWorkers } = require('./workers')
const { waitLoop } = require('./wait-loop')
const { comments } = require('./comments')
const { liveCommit } = require('./live-commit')
const { aiSignature } = require('./ai-signature')
const { testEvidenceShell } = require('./test-evidence-shell')
const { governance } = require('./governance')
const { treePublish } = require('./tree-publish')
const LS = require('./line-scope')
const PG = require('./project-guards')
const BT = require('./block-trail')

function planningDrift(input) {
  const root = opsRoot(input)
  if (!root) return
  const local = path.join(root, 'tools', 'ops.js')
  const source = path.join(root, 'engine', 'cli', 'ops.js')
  const cli = fs.existsSync(local) ? local : source
  if (!fs.existsSync(cli)) return
  // Con la línea de la sesión, para el reparto de `check --by-line` (caso 730).
  const line = LS.lineOf(input, root)
  const result = shell.run(process.execPath,
    [cli, 'check', path.join(root, 'planning'), '--by-line', ...(line ? ['--line', line] : [])], root)
  const session = String(input.session_id || input.sessionId || 'nosession').replace(/[^a-zA-Z0-9_-]/g, '_')
  const marker = path.join(os.tmpdir(), `cauce-drift-${session}`)
  if (result.ok) {
    try { fs.unlinkSync(marker) } catch { /* already clean */ }
    return
  }
  if (fs.existsSync(marker)) return
  fs.writeFileSync(marker, '')
  block(`Planning o integraciones quedaron desalineados:\n${result.output}${repairable(result.output, root)}`)
}
// Con qué criterio se repara una entrada de `done/`, dicho a la sesión: es el único texto con que este guard
// le habla. Sin él leía la salida de `check` como algo a dejar en verde, y lo dejaba: en la entrada de otra
// tarea sacó la condición que la traza cubría, porque era lo que rompía el formato (caso 322). Es el criterio
// con que el recorrido repara al cerrar —sólo lo que se deduce de otra cosa—, más lo que una sesión necesita
// y un agente del recorrido no: a quién decírselo.
//
// Sale sólo cuando el rojo es de una entrada de `done/`. En una configuración rota o un archivo que falta no
// hay entrada ni evidencia de la que hablar.
function repairable(output, root) {
  if (!/^\s*✗ done\//m.test(output)) return ''
  return '\nUna entrada de done/ se repara sólo en lo que se deduce de otra cosa —un formato, un campo que sale '
    + 'de otro, una referencia que quedó vieja—, y sin perder nada de lo que dice: lo que no entra en el formato '
    + 'se mueve dentro de la entrada, no se borra. Lo que una tarea cerrada afirma —su aceptación, su evidencia, '
    + 'sus decisiones— no se cambia ni se completa para que esto pase. Si el error pide eso, dejalo como está y '
    + `decíselo a la persona; si no está, anotalo en ${path.join(root, 'planning', 'human')} como una `
    + 'acción más.'
}

const guards = {
  destructive: shell.destructive,
  'git-add': shell.gitAdd,
  dependencies,
  governance,
  'live-commit': liveCommit,
  'ai-signature': aiSignature,
  verify,
  'shell-boundary': shell.shellBoundary,
  'secrets-shell': secretsShell,
  'ops-config-shell': opsConfigShell,
  'ops-config': opsConfig,
  secrets: files.secrets,
  generated: files.generated,
  'workspace-boundary': files.workspaceBoundary,
  engine: files.engineWrites,
  runtime: runtimeWrites,
  'runtime-shell': runtimeShell,
  'line-command': lineCommand,
  'tree-publish': treePublish,
  migrations,
  'integration-snapshot': files.integrationSnapshot,
  'test-evidence': files.testEvidence,
  'test-evidence-shell': testEvidenceShell,
  'plan-first': files.planFirst,
  'secrets-read': files.secretsRead,
  'jira-adf': jiraAdf,
  'mcp-writes': mcpWrites,
  'mcp-granted': mcpGranted,
  'secrets-granted': secretsGranted,
  'test-workers': testWorkers,
  'wait-loop': waitLoop,
  comments,
  chat: chat.record,
  'rules-notice': rulesNotice,
  'planning-drift': planningDrift,
  'asked-ran': BT.ran,
}

// Grupos por evento: un runner corre el grupo entero en un solo proceso en lugar de un guard por hook.
const hookGroups = {
  // `tree-publish` primero: su negativa no tiene salida por el chat, y la de `destructive` al mismo push la ofrecía.
  'pre-shell': ['tree-publish', 'destructive', 'git-add', 'dependencies', 'governance', 'live-commit', 'ai-signature',
    'comments', 'verify',
    'shell-boundary', 'secrets-shell', 'test-evidence-shell', 'ops-config-shell', 'runtime-shell', 'line-command',
    'test-workers', 'wait-loop'],
  'pre-files': ['secrets', 'generated', 'workspace-boundary', 'engine', 'migrations',
    'integration-snapshot', 'test-evidence', 'plan-first', 'ops-config', 'runtime'],
  'pre-read': ['secrets-read'],
  'pre-mcp': ['jira-adf', 'mcp-writes'],
  'post-mcp': ['mcp-granted'],
  'post-read': ['secrets-granted'],
  'post-asked': ['asked-ran'],
  prompt: ['chat'],
  // Aparte de `prompt`: lo que `chat` imprime se descarta, y lo de éste es justo lo que tiene que llegar.
  'prompt-notice': ['rules-notice'],
  stop: ['planning-drift'],
}

const hookMetadata = [
  {
    name: 'destructive',
    event: 'PreToolUse · shell',
    purpose: 'Bloquea publicación y comandos capaces de destruir datos o el working tree.',
  },
  {
    name: 'git-add',
    event: 'PreToolUse · shell',
    purpose: 'Impide `git add .`, `-A` y `--all`; exige rutas explícitas.',
  },
  {
    name: 'dependencies',
    event: 'PreToolUse · shell',
    purpose: 'Protege manifests y lockfiles; bloquea publicar e instalar global.',
  },
  {
    name: 'governance',
    event: 'PreToolUse · shell',
    purpose: 'Impide commitear cambios de gobernanza sin aprobación.',
  },
  {
    name: 'live-commit',
    event: 'PreToolUse · shell',
    purpose: 'Frena el commit en la rama viva y manda a cortar una rama; pasa si se pidió o se declaró.',
  },
  {
    name: 'ai-signature',
    event: 'PreToolUse · shell',
    purpose: 'Frena un commit o un texto de PR que lleva una firma de IA; pasa si el proyecto lo declaró.',
  },
  {
    name: 'verify',
    event: 'PreToolUse · shell',
    purpose: 'Ejecuta los gates del stack y comprueba drift generado antes de un commit.',
  },
  {
    name: 'shell-boundary',
    event: 'PreToolUse · shell',
    purpose: 'Frena el destino evidente de un comando que escribe o borra fuera de las raíces declaradas, o en la '
      + 'aprobación de la persona; en la sesión de una línea, también fuera de sus árboles.',
  },
  {
    name: 'tree-publish',
    event: 'PreToolUse · shell',
    purpose: 'Con la clave tasks, frena el commit y el push a mano en el árbol de tareas, y que un subagente lo '
      + 'publique con tasks sync, tasks consolidate, release u offboard; el camino es ops tasks sync --now.',
  },
  {
    name: 'secrets',
    event: 'PreToolUse · files',
    purpose: 'Bloquea escribir secretos, claves privadas y credenciales en texto plano.',
  },
  {
    name: 'secrets-read',
    event: 'PreToolUse · read',
    purpose: 'Bloquea leer con la herramienta del runner una credencial conocida o declarada.',
  },
  {
    name: 'comments',
    event: 'PreToolUse · shell',
    purpose: 'Si ops.config.json declara comments, frena una vez cada commit que agrega comentarios y los lista '
      + 'para la pasada de R11; con language o inlineMax, frena también lo que los rompe.',
  },
  {
    name: 'test-workers',
    event: 'PreToolUse · shell',
    purpose: 'Frena jest o vitest llamados sin cota de workers, que lanzan tantos procesos como núcleos.',
  },
  {
    name: 'wait-loop',
    event: 'PreToolUse · shell',
    purpose: 'Frena un bucle que espera con pgrep -f, que se encuentra a sí mismo y no termina nunca.',
  },
  {
    name: 'jira-adf',
    event: 'PreToolUse · mcp',
    purpose: 'Frena editar por MCP la descripción de una tarjeta de Jira en markdown, que aplana el ADF.',
  },
  {
    name: 'mcp-writes',
    event: 'PreToolUse · mcp',
    purpose: 'Frena lo que una herramienta MCP escribe en un sistema ajeno hasta que una persona lo apruebe; las '
      + 'lecturas pasan, y lo declarado en mcpSandbox o mcpReads de ops.config.json también.',
  },
  {
    name: 'mcp-granted',
    event: 'PostToolUse · mcp',
    purpose: 'Deja concedida el resto de la sesión la herramienta MCP que mcp-writes frena y que igual corrió, porque '
      + 'alguien la aprobó; no frena nada.',
  },
  {
    name: 'secrets-granted',
    event: 'PostToolUse · read, shell',
    purpose: 'Deja concedida el resto de la sesión la credencial que secrets-read o secrets-shell frenan y que igual '
      + 'se leyó, porque alguien la aprobó; no frena nada.',
  },
  {
    name: 'secrets-shell',
    event: 'PreToolUse · shell',
    purpose: 'Bloquea leer o escribir por shell una credencial conocida o declarada; lo que la persona confirma '
      + 'pasa.',
  },
  {
    name: 'ops-config',
    event: 'PreToolUse · files',
    purpose: 'No deja al agente escribirse el permiso de push ni ensanchar solo el límite de raíces: frena '
      + 'la escritura que cambia runner.allowPush o runner.pushToLiveBranches en ops.config.json, y la que '
      + 'agrega una raíz o una ruta escribible en ops.config.json o en ops.config.local.json hasta que una '
      + 'persona la confirme. El resto de los dos archivos pasa.',
  },
  {
    name: 'ops-config-shell',
    event: 'PreToolUse · shell',
    purpose: 'Frena toda escritura por shell sobre ops.config.json y ops.config.local.json: un comando no '
      + 'dice con qué va a quedar el archivo, así que no hay contenido que comparar.',
  },
  { name: 'generated', event: 'PreToolUse · files', purpose: 'Impide editar código generado manualmente.' },
  {
    name: 'workspace-boundary',
    event: 'PreToolUse · files',
    purpose: 'Limita escrituras a las raíces declaradas en ops.config.json —y en la sesión de una línea, a sus '
      + 'árboles y la instancia—, y no deja al agente escribirse la aprobación de la persona.',
  },
  {
    name: 'engine',
    event: 'PreToolUse · files',
    purpose: 'Impide editar el motor instalado por npm. Inerte en el propio toolkit.',
  },
  {
    name: 'runtime',
    event: 'PreToolUse · files',
    purpose: 'Frena reescribir lo que Cauce entregó para que corran los guards —los scripts de '
      + 'automatization/hooks/, el registro .cauce/manifest.json, engine/hooks/run.js y lo que recibió cada '
      + 'runner— hasta que la persona lo pida nombrando el archivo o lo confirme en el turno.',
  },
  {
    name: 'runtime-shell',
    event: 'PreToolUse · shell',
    purpose: 'Lo mismo que runtime, por shell: escribir, borrar, mover o cambiarle el permiso a esos archivos, '
      + 'también por su carpeta, un glob o git.',
  },
  {
    name: 'line-command',
    event: 'PreToolUse · shell',
    purpose: 'Frena armar una línea de trabajo, sumarle un repositorio y su `lines join` o `migrate --apply` hasta '
      + 'que la persona nombre la línea en el chat o lo confirme en el turno.',
  },
  {
    name: 'migrations',
    event: 'PreToolUse · files',
    purpose: 'Protege migraciones existentes y bloquea SQL destructivo o el borrado con la API del ORM en la '
      + 'parte que aplica —no en su reversión—, sobre las extensiones y carpetas que el proyecto declare en '
      + 'migrations.extensions y migrations.paths — sólo .sql bajo migrations/, migration/ o migrate/ si no '
      + 'declara nada.',
  },
  {
    name: 'integration-snapshot',
    event: 'PreToolUse · files',
    purpose: 'Protege snapshots administrados por integraciones.',
  },
  {
    name: 'test-evidence',
    event: 'PreToolUse · files',
    purpose: 'Impide apagar o borrar la prueba que juzga el cambio.',
  },
  {
    name: 'test-evidence-shell',
    event: 'PreToolUse · shell',
    purpose: 'Impide borrar por shell una prueba del proyecto; una copia desechable no la mira.',
  },
  {
    name: 'plan-first',
    event: 'PreToolUse · files',
    purpose: 'Exige WIP activo con plan escrito antes de cambiar el producto.',
  },
  {
    name: 'asked-ran',
    event: 'PostToolUse · shell, files',
    purpose: 'Anota en el rastro de concesiones lo que corrió después de que un guard lo preguntara en el diálogo, '
      + 'porque alguien lo aprobó; no frena nada.',
  },
  {
    name: 'chat',
    event: 'UserPromptSubmit / BeforeAgent',
    purpose: 'Registra el mensaje de la persona: lo que nombró o confirmó en el chat pasa sin archivo, y lo que no se '
      + 'deshace sólo confirmado. Nunca bloquea.',
  },
  {
    name: 'rules-notice',
    event: 'UserPromptSubmit',
    purpose: 'Le nombra a la sesión las reglas vigentes que el runner instalado no carga. Nunca bloquea.',
  },
  {
    name: 'planning-drift',
    event: 'Stop / SessionEnd',
    purpose: 'Evita cerrar una sesión con planning o integraciones desalineados.',
  },
]

function execute(name, input) {
  const guard = guards[name]
  if (!guard) throw new Error(`Hook desconocido: ${name}`)
  guard(input)
}

// Expande grupos a guards y conserva el orden declarado.
function resolve(names) {
  const resolved = names.flatMap((name) => hookGroups[name] || [name])
  if (!resolved.length) throw new Error('Se requiere el nombre de un guard o de un grupo.')
  return resolved
}

// Corre en ese orden y el primero que bloquea corta. Lo que se le pregunta a la persona no corta: si
// cortara, aprobar el diálogo dejaría correr la herramienta sin que los guards siguientes la miraran. Se
// junta, los demás corren, y si alguno bloquea de verdad gana el bloqueo; si no, va un solo diálogo con
// todos los motivos (caso 221).
function executeAll(names, input) {
  // Antes que cualquier guard, porque todos frenan sin la configuración: es la salida de cuando no se puede leer.
  if (restoresConfig(input)) return []
  // La línea que la sesión dice llevar, antes de que los guards de límites la lean (caso 422).
  LS.remember(input)
  const asked = []
  const askers = []
  for (const name of resolve(names)) {
    // Una marca que quedó de un guard que no llegó a bloquear no puede convertir en pregunta el bloqueo de
    // otro.
    CF.takeAsk(input)
    try {
      execute(name, input)
    } catch (error) {
      if (!error || !error.blocked) {
        throw new Error(`el guard ${name} falló sin llegar a juzgar: ${(error && error.message) || error}`)
      }
      if (!CF.takeAsk(input)) throw Object.assign(error, { guard: error.guard || name })
      asked.push(error.message)
      askers.push(name)
    }
  }
  // Los del proyecto, después de los de Cauce y antes de cualquier diálogo: si uno frena, frena (caso 428).
  const notices = PG.runProjectGuards(names, input, hookGroups)
  if (asked.length) {
    const error = new Error(asked.join('\n\n'))
    error.ask = true
    error.notices = notices
    error.guards = askers
    throw error
  }
  return notices
}

// Lo que Claude Code lee para abrir su diálogo; el motivo es lo que la persona ve, o lo que el agente
// recibe como error si no hay diálogo.
function askOutput(message, notices = []) {
  const context = notices.length ? { additionalContext: notices.join('\n') } : {}
  return JSON.stringify({ hookSpecificOutput: {
    hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: message, ...context } })
}

// El aviso de un guard que dejó pasar (caso 466). `additionalContext` es lo que le llega a la sesión y sólo existe
// antes de una herramienta; `systemMessage` le llega a la persona, y es lo único que Gemini documenta en `BeforeTool`.
function noticeOutput(names, notices) {
  const text = notices.join('\n')
  const before = PG.eventsOf(names, hookGroups).some((event) => event.startsWith('pre-'))
  return JSON.stringify({ systemMessage: text,
    ...(before ? { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: text } } : {}) })
}

// Quién quedó en el rastro de frenos: el guard de Cauce que frenó, o los del proyecto, que llegan sin nombre.
const blockersOf = (error) => (error.guards || [error.guard || 'proyecto'])

// Un guard que falla no contestó, y lo que no contesta no autoriza (R27): Claude Code sólo frena con un 2. Se exime lo
// que no puede frenar por un defecto propio: en `stop` ataría la sesión a no poder cerrar, y en `prompt` se tragaría el
// mensaje de la persona (caso 467).
const CANNOT_STOP = new Set(['prompt', 'prompt-notice', 'stop',
  ...hookGroups.prompt, ...hookGroups['prompt-notice'], ...hookGroups.stop])
const exitCodeOf = (names, error) => (
  error.blocked || !names.length || !names.every((name) => CANNOT_STOP.has(name)) ? 2 : 1)

// Asíncrono sólo por la lectura de stdin, que necesita un plazo (`input.js`); los guards siguen siendo
// sincrónicos y `executeAll` también, así que quien los llama directo no cambia.
if (require.main === module) {
  require('../cli/io').blockingOutput()
  // `judge` la pone para el proceso del guard del proyecto, y ahí apaga el diálogo (`confirm.js`). Un hook de una
  // sesión que ese guard lance la heredaría sin ser él.
  delete process.env.CAUCE_HOOK_EVENT
  // El guard de una instancia que no es la más cercana a la sesión no juzga (`nearer-install.js`).
  const { nearer } = require('./nearer-install')
  if (nearer(process.env.CLAUDE_PROJECT_DIR, process.env.CAUCE_SUBFOLDER_OF)) process.exit(0)
  const names = process.argv.slice(2)
  let seen = {}
  readInput().then((input) => {
    seen = input
    const notices = executeAll(names, input)
    BT.cleared(input)
    BT.passed(input)
    if (notices.length) process.stdout.write(noticeOutput(names, notices))
  }).catch((error) => {
    if (error.ask) {
      BT.blocked(seen, blockersOf(error), 'preguntó')
      process.stdout.write(askOutput(error.message, error.notices))
      return
    }
    if (error.blocked) BT.blocked(seen, blockersOf(error))
    const code = exitCodeOf(names, error)
    console.error(`${code === 2 ? 'BLOQUEADO' : 'ERROR'}: ${error.message}`)
    process.exit(code)
  })
}

module.exports = {
  askOutput, CANNOT_STOP, execute, executeAll, exitCodeOf, guards, hookGroups, hookMetadata,
}
