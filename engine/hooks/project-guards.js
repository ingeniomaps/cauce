'use strict'

// Los guards que declara el proyecto (caso 428), corridos por el motor dentro de su evento en cualquier runner.
//
// Registrados en `.claude/settings.json`, un guard propio sólo corría en Claude: Antigravity no tiene dónde
// registrarlos —Cauce escribe su `hooks.json` entero— y en Codex o Gemini había que repetirlos en otro formato. Los
// cuatro runners ya llaman al motor por cada evento, así que la lista vive una vez, en `guards` de `ops.config.json`, y
// el motor la corre después de los suyos.
//
// El contrato es el de un hook de Claude Code: la llamada entra por stdin como JSON —la misma que reciben los guards de
// Cauce, ya normalizada en Antigravity, y un parche de Codex una vez por archivo, con su `file_path`—, 0 deja pasar y
// 2 frena con lo que el guard escribió en stderr. Un 0 que trae en stdout la decisión en JSON de un hook de Claude
// Code —`decision: block`, `continue: false`, o `permissionDecision` en `deny` o `ask`— también frena: un guard traído
// así desde `.claude/settings.json` dejaba pasar todo. El `ask` frena porque acá no hay diálogo que abrir en los cuatro
// runners, y dejarlo pasar sería tomar la pregunta por un sí. Un 0 con algo en stderr deja pasar y eso le llega a la
// sesión como aviso (caso 466), que es más de lo que da Claude Code, donde ese stderr no lo ve nadie.
//
// Lo demás frena también: un guard que no está, que no se puede ejecutar, que sale con otro código
// o que no termina a tiempo no dijo que sí, y dejarlo pasar apagaría la defensa sin que nadie se entere (R27). Claude
// Code, en cambio, sigue de largo ante un error que no es 2; un guard que dependía de eso cambia de conducta al pasar
// acá, y es a propósito.
//
// Un guard en Node puede pedirle al motor lo mismo que usan los de Cauce, y eso es API (decidido en el caso 556). En
// ESM se carga con `(await import('@ingeniomaps/cauce/engine/hooks/chat.js')).default`, como `tools/ops.js`; en
// CommonJS, con `require(require.resolve(…, { paths: [process.env.OPS_ROOT] }))`.
//
// `chat.said(input)` devuelve el registro del mensaje de la persona que originó la llamada, o `null` si no lo hay, si
// la hace un subagente, en una sesión delegada, en CI o dentro de un recorrido: es lo que separa «lo pidió» de «decidió
// solo». Lo que dijo se lee con `chat.wordsOf(registro)` y no con `.text`, que puede ser un aviso del runner (R19).
//
// Para frenar algo que la persona apruebe con un «sí», el guard hace dos cosas. Antes de frenar pregunta
// `chat.unauthorizedNow(input, items)` —de `items`, los que el mensaje en curso no nombra ni confirma— y sale en 0 si
// viene vacío. Si no, frena en 2 con `approval.HOW(null, items, input, [], { turn: true, unpasteable: '<por qué>' })`,
// que arma el texto para el agente y deja anotado lo frenado, así el «sí» siguiente pasa. La lista vacía y la razón son
// porque `unauthorizedNow` no lee `.ops-approval`, y sin ellas el texto ofrecería pegar ahí; `turn`, porque esa
// aprobación vale para el turno. Cuando nadie está en el chat —en Antigravity, en CI, mientras corre un recorrido— ese
// freno no tiene salida, y la razón tiene que decirlo. Un guard que contesta `ask` no se aprueba así: no deja nada
// anotado. En `confirm.js`, `native()` da siempre falso acá: el diálogo de Claude Code no sale del proceso del guard
// (caso 556).

const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { block, configOf, cwdOf, filesOf, opsRoot, patchOf } = require('./input')
const { GUARD_EVENTS, validateGuards } = require('../config/validate')

// Cuánto esperan, entre todos, los guards de un evento. Es un plazo del evento y no de cada guard: el tope del hook de
// Antigravity es de 30 s en `pre-files` y `pre-read` (`automatization/runners/antigravity/hooks.json`) y cubre también
// a los del motor, así que tres guards de 20 s cada uno lo pasaban, y qué hace `agy` con un hook vencido no está
// medido. Es un objeto y no una constante para que la prueba mida el corte sin esperar los 20 s.
const limits = { timeoutMs: 20000 }
// En `stop` un guard que no termina avisa (caso 559), así que uno lento no puede dejar sin plazo a los que vienen
// detrás: el que iba a frenar con 2 vencería en un milisegundo y la sesión cerraría. Cada uno arranca con este mínimo.
const STOP_FLOOR_MS = 2000

// Un aviso viaja en cada llamada, así que uno ruidoso se pagaría en contexto todo el resto de la sesión.
const NOTICE_MAX = 2000
const noticeOf = (name, said) => (said.length > NOTICE_MAX
  ? `[${name}] ${said.slice(0, NOTICE_MAX)}… (recortado)` : `[${name}] ${said}`)

// El evento que corre una invocación. Antigravity llama al motor con el nombre del grupo; Claude, Codex y Gemini
// llaman `pre-read`, `pre-mcp` y `stop` por su único guard (`secrets-read`, `jira-adf`, `planning-drift`), así que un
// nombre que es todo su grupo cuenta como el grupo. Un guard suelto de un grupo más grande no: correr los del proyecto
// en cada uno los repetiría tantas veces como guards tenga el evento.
function eventsOf(names, groups) {
  const events = names.map((name) => (groups[name] ? name
    : Object.keys(groups).find((group) => groups[group].length === 1 && groups[group][0] === name)))
  return [...new Set(events.filter((event) => GUARD_EVENTS.includes(event)))]
}

// Las rutas declaradas para un evento, resueltas contra la raíz ops.
//
// La forma se comprueba al correrla, no sólo en `check`, y con la misma regla (`validateGuards`): escrita como texto,
// `.map` tiraba un error que no era un bloqueo, el hook salía con 1 —que Claude Code trata como error que no frena— y
// la herramienta corría; con un evento mal escrito, su guard no corría nunca. Rota, no corre ningún guard del proyecto,
// así que la única escritura que no frena es la que arregla `ops.config.json`, que siguen juzgando los guards de Cauce:
// frenarla también dejaba la sesión sin salida.
function declaredFor(root, event, input) {
  const { guards } = configOf(root)
  const errors = []
  validateGuards(guards, errors)
  if (errors.length) {
    const config = path.join(root, 'ops.config.json')
    const files = filesOf(input).map((one) => path.resolve(cwdOf(input), one))
    if (event === 'pre-files' && files.length && files.every((one) => one === config)) return []
    block(`${errors[0]}, así que no corre ningún guard del proyecto. Arreglalo en ops.config.json; \`ops check\` `
      + 'dice qué tiene.')
  }
  return ((guards || {})[event] || []).map((one) => path.resolve(root, one))
}

function judge(file, event, input, root, deadline) {
  const name = path.relative(root, file)
  // Al que llega con el plazo vencido le queda un milisegundo, y su corte es el mismo que el de cualquier otro.
  const floored = event === 'stop' && deadline - Date.now() < STOP_FLOOR_MS
  const left = floored ? STOP_FLOOR_MS : Math.max(deadline - Date.now(), 1)
  const result = spawnSync(file, [], {
    input: JSON.stringify(input), cwd: cwdOf(input), encoding: 'utf8', timeout: left,
    env: { ...process.env, OPS_ROOT: root, CAUCE_HOOK_EVENT: event },
  })
  const said = (result.stderr || '').trim()
  if (result.status === 0) {
    const decided = decisionOf(result.stdout)
    if (decided) block(`[${name}] ${decided}`)
    return said ? noticeOf(name, said) : ''
  }
  if (result.status === 2) block(`[${name}] ${said || 'el guard del proyecto frenó sin decir por qué'}`)
  // En `stop` el que no contesta avisa: frenar ahí ata la sesión a no poder cerrar por un defecto del guard, que es el
  // criterio de `CANNOT_STOP` en `run.js` para los del motor (caso 559). El que contesta con 2 sigue frenando.
  if (event === 'stop') {
    const why = failureOf(result, said, floored)
    return noticeOf(name, `el guard que declara guards.stop en ops.config.json ${why}; en el `
      + 'cierre eso avisa y no frena. Arreglalo o sacalo de la lista.')
  }
  block(`[${name}] el guard que declara guards.${event} en ops.config.json ${failureOf(result, said)}, y un guard `
    + 'que no contesta frena. Arreglalo o sacalo de la lista.')
}

// Lo que frena en el JSON de un hook de Claude Code que salió en 0, o '' si no trae nada que frene. Lo que no es JSON
// es salida suelta y no decide nada.
function decisionOf(stdout) {
  let said
  try { said = JSON.parse(String(stdout || '').trim()) } catch { return '' }
  if (!said || typeof said !== 'object') return ''
  const specific = said.hookSpecificOutput || {}
  if (said.decision === 'block') return said.reason || 'el guard del proyecto frenó sin decir por qué'
  if (said.continue === false) return said.stopReason || 'el guard del proyecto frenó sin decir por qué'
  if (specific.permissionDecision === 'deny') {
    return specific.permissionDecisionReason || 'el guard del proyecto frenó sin decir por qué'
  }
  if (specific.permissionDecision === 'ask') {
    return `${specific.permissionDecisionReason || 'el guard del proyecto pide confirmar'} — pide confirmación, y acá `
      + 'frena: los guards del proyecto no abren diálogo. Si alcanza con avisar, que salga en 0 y lo diga por stderr.'
  }
  return ''
}

// Por qué no contestó un guard que no salió ni en 0 ni en 2. EPIPE es el guard que salió sin leer la llamada: corrió,
// y lo que hizo lo dicen su código y su señal. Sin ninguno de los dos, el EPIPE es lo único que hay para decir.
function failureOf(result, said = '', floored = false) {
  const ran = result.status !== null || Boolean(result.signal)
  if (result.error && !(result.error.code === 'EPIPE' && ran)) {
    if (floored && result.error.code === 'ETIMEDOUT') {
      return `no terminó en los ${STOP_FLOOR_MS / 1000} s que tiene un guard de stop cuando el plazo del evento ya `
        + 'se usó'
    }
    return result.error.code === 'ETIMEDOUT'
      ? `no terminó dentro de los ${limits.timeoutMs / 1000} s que tienen entre todos los guards del evento`
      : `no se pudo ejecutar (${result.error.code})`
  }
  return result.signal ? `lo cortó ${result.signal}` : `salió con ${result.status}${said ? `: ${said}` : ''}`
}

// Corre los guards del proyecto de los eventos de esta invocación y devuelve lo que avisaron.
// Sin raíz ops no hay configuración que los declare.
//
// En `stop`, `stop_hook_active` dice que la sesión ya está siguiendo porque un hook de cierre la frenó: volver a frenar
// ahí la encierra en un bucle, y con un guard roto —que frena siempre— ese bucle no termina por nada que el guard
// juzgue. Claude Code manda el campo para eso, y lo que ya se frenó una vez no se vuelve a preguntar.
function runProjectGuards(names, input, groups) {
  const events = eventsOf(names, groups).filter((event) => event !== 'stop' || !input.stop_hook_active)
  if (!events.length) return []
  const root = opsRoot(input)
  if (!root) return []
  const notices = []
  for (const event of events) {
    const deadline = Date.now() + limits.timeoutMs
    for (const file of declaredFor(root, event, input)) {
      for (const call of callsOf(event, input)) notices.push(judge(file, event, call, root, deadline))
    }
  }
  // Un aviso idéntico se dice una vez, venga de donde venga: el reparto de un parche lo repetía por archivo.
  return [...new Set(notices.filter(Boolean))]
}

// Codex escribe con `apply_patch`, que trae el parche en `command` y ningún `file_path` (caso 584): un guard escrito
// como hook de Claude Code no veía el archivo. Un parche se juzga una vez por archivo que toca, con su ruta absoluta
// como la manda Claude; un solo `file_path` dejaba sin ver los demás. Sólo en `pre-files`, que es por donde llega:
// `patchOf` también lee `input` y `patch` sin encabezado, y una llamada MCP con esos campos no es un parche.
function callsOf(event, input) {
  const fields = input.tool_input || {}
  const patched = event === 'pre-files' && patchOf(input)
  const files = patched ? filesOf(input).map((one) => path.resolve(cwdOf(input), one)) : []
  // Un parche sin encabezados también va como llegó: cero llamadas no correrían el guard.
  return files.length ? files.map((file) => ({ ...input, tool_input: { ...fields, file_path: file } })) : [input]
}

module.exports = { limits, eventsOf, failureOf, runProjectGuards }
