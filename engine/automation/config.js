'use strict'

// Cómo se fusiona y se retira lo nuestro dentro de un archivo del usuario: la configuración del runner
// y el bloque enmarcado de un `AGENTS.md` compartido. Es una sola pregunta —qué entregamos y cómo se
// saca sin llevarse lo ajeno— y cambia cuando cambia el formato de esos archivos, no cuando cambia un
// comando.

const fs = require('node:fs')
const path = require('node:path')
const F = require('../core/files')
const { supersededGuards, expectedHooks } = require('./hooks')
const { shellWord } = require('../hooks/quoting')

function mergeConfig(current, incoming) {
  if (Array.isArray(incoming)) {
    const values = [...(Array.isArray(current) ? current : []), ...incoming]
    const seen = new Set()
    return values.filter((value) => {
      const key = JSON.stringify(value)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  if (incoming && typeof incoming === 'object') {
    const object = current && typeof current === 'object' && !Array.isArray(current)
    const result = object ? { ...current } : {}
    for (const [key, value] of Object.entries(incoming)) {
      result[key] = mergeConfig(result[key], value)
    }
    return result
  }
  return incoming
}

const HOOK_PATH = /automatization\/hooks\/([a-z0-9-]+\.sh)(?:\s|$)/

// Si una entrada de hook la puso Cauce. Lo nuestro es lo que efectivamente entregamos, no todo lo que
// vive en nuestra carpeta: `template/AGENTS.md` invita al proyecto a poner su guard justo ahí y le
// promete que sobrevive a cada actualización, así que reconocer por directorio lo desregistraba en
// cada reinstalación —el archivo quedaba en disco y el guard dejaba de correr—.
//
// Por eso son dos fuentes y no una. `expectedHooks()` es lo que entrega el motor de hoy, y alcanza
// para una instancia que nunca instaló; `delivered` es lo que ésta registró haber recibido, y es lo
// único que reconoce un guard que entregamos en una versión y retiramos en la siguiente, cuyo nombre
// ya no está en la primera. Un guard del proyecto no está en ninguna de las dos, y sobrevive.
function isDelivered(command, delivered) {
  if (delivered.has(String(command))) return true
  // Sin comillas: quien ya había arreglado una ruta con espacios la puso entera entre comillas (caso 773).
  const hit = shellWord(String(command)).match(HOOK_PATH)
  if (!hit) return false
  return expectedHooks().includes(hit[1])
}

// Lo que de un conjunto de comandos es wiring de guards nuestro, para anotarlo como entregado.
function deliveredHookCommands(commands) {
  return [...commands].filter((command) => HOOK_PATH.test(String(command)))
}

// Saca del archivo del usuario lo que pusimos nosotros, para que el merge deje exactamente las
// entradas de esta versión y ni una más. `prefix` va sin comillas, como se comparan los comandos: los de antes del caso
// 773 no las llevaban.
function withoutDeliveredHooks(config, live, delivered = new Set(), prefix = '') {
  const dropped = []
  const walk = (node) => {
    if (Array.isArray(node)) {
      return node
        .filter((item) => {
          const command = item && typeof item === 'object' ? String(item.command || '') : ''
          const bare = shellWord(command)
          if (!bare.startsWith(prefix) || !isDelivered(command, delivered)) return true
          // Sólo se anuncia lo que ya no vuelve: una entrada que el merge repone quedó igual, y decir
          // que se quitó y se puso la misma línea es ruido que esconde el caso que sí importa. Con otro argumento
          // o con otras comillas también vuelve.
          if (![...live].some((one) => `${shellWord(one)} `.startsWith(`${bare} `))) dropped.push(command)
          return false
        })
        .map(walk)
        .filter((item) => !(item && typeof item === 'object' && Array.isArray(item.hooks) && !item.hooks.length))
    }
    if (node && typeof node === 'object') {
      return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, walk(value)]))
    }
    return node
  }
  return { config: walk(config), dropped }
}

// Por qué se fue cada entrada nuestra. Un guard suelto que ahora cubre un grupo no es lo mismo que una
// ruta que dejó de existir: el primero se ejecutaba dos veces por herramienta —con `verify`, la suite
// entera del proyecto dos veces por commit—, y el segundo no se ejecutaba nunca. Decirlo distinto es lo
// único que le permite a alguien darse cuenta de cuál de los dos tenía.
function reportRemoved(name, dropped, live, output) {
  const wrappers = new Map()
  const loose = []
  for (const command of dropped) {
    const hit = supersededGuards().find(
      (entry) => command.endsWith(entry.file) && [...live].some((v) => (v.match(HOOK_PATH) || [])[1] === entry.wrapper),
    )
    if (hit) wrappers.set(hit.wrapper, [...(wrappers.get(hit.wrapper) || []), hit.file])
    else loose.push(command)
  }
  for (const [wrapper, files] of wrappers) {
    output.log(`− ${name}: reemplazado ${[...new Set(files)].join(', ')} por ${wrapper}`)
  }
  for (const command of loose) output.log(`− ${name}: quitada una entrada obsoleta (${command})`)
}

function includesConfig(actual, expected) {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && expected.every((item) => actual.some((value) => {
      // Un grupo de hooks se compara por su contenido y no por su forma serializada, porque la
      // instalación promete conservar lo que el proyecto ya tenía: con el ítem entero como unidad, un
      // grupo con un hook propio de más contaba como ausente y `doctor` llamaba divergente a una
      // configuración completa.
      if (item && typeof item === 'object' && Array.isArray(item.hooks)) {
        return value && typeof value === 'object'
          && value.matcher === item.matcher
          && includesConfig(value.hooks, item.hooks)
      }
      return JSON.stringify(value) === JSON.stringify(item)
    }))
  }
  if (expected && typeof expected === 'object') {
    return actual && typeof actual === 'object' && Object.entries(expected).every(([key, value]) => {
      return includesConfig(actual[key], value)
    })
  }
  return actual === expected
}

function hasHooks(config) {
  if (config.hooks && Object.keys(config.hooks).length) return true
  const events = [
    'PreToolUse',
    'PostToolUse',
    'PreInvocation',
    'PostInvocation',
    'Stop',
    'SessionEnd',
  ]
  return Object.values(config).some((entry) => {
    return entry && typeof entry === 'object' && events.some((event) => event in entry)
  })
}

// Quita de una estructura de configuración exactamente lo que este adaptador habría puesto, y nada más.
// Es el inverso de `mergeConfig`: una entrada del usuario nunca coincide literalmente con la nuestra, así
// que sobrevive; una que editó tampoco coincide, y por eso se conserva. Los hooks pasan antes por `withoutCauce`.
function unmergeConfig(current, incoming) {
  if (Array.isArray(incoming)) {
    if (!Array.isArray(current)) return current
    const ours = new Set(incoming.map((value) => JSON.stringify(value)))
    return current.filter((value) => !ours.has(JSON.stringify(value)))
  }
  if (incoming && typeof incoming === 'object') {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return current
    const result = { ...current }
    for (const [key, value] of Object.entries(incoming)) {
      if (!(key in result)) continue
      const clean = unmergeConfig(result[key], value)
      // Una clave que queda vacía por habernos ido no es del usuario: la creamos nosotros al instalar.
      const empty = clean === undefined
        || (Array.isArray(clean) && !clean.length)
        || (clean && typeof clean === 'object' && !Array.isArray(clean) && !Object.keys(clean).length)
      if (empty) delete result[key]
      else result[key] = clean
    }
    return result
  }
  return JSON.stringify(current) === JSON.stringify(incoming) ? undefined : current
}

const commandsOf = (value) => (value && typeof value === 'object' ? Object.entries(value)
  .flatMap(([key, inner]) => (key === 'command' && typeof inner === 'string' ? [inner] : commandsOf(inner))) : [])

// La configuración sin nada de Cauce, para `uninstall`. Las entradas se reconocen primero por su guard y no por ser
// idénticas a las de hoy: con el paquete actualizado y el adaptador sin reinstalar, la entrada vieja quedaba llamando a
// un guard que `destroy` ya había borrado (caso 772). Y sólo las que llaman al árbol de esta instancia: otra que
// comparte la carpeta tiene los mismos guards con otra ruta. El `hooks.json` de Antigravity lo escribe entero Cauce, y
// ahí lo nuestro es lo que llama al puente.
function withoutCauce(config, incoming, { owned, retired = {} }, recorded) {
  const live = commandsOf(incoming)
  // Hasta `hooks/` inclusive: el árbol de una embebida es la raíz, y sola sería prefijo del de cualquier vecina.
  const guard = live.map((command) => shellWord(command).match(/^.*?automatization\/hooks\//)).find(Boolean)
  const prefix = owned || !guard ? 'node hook.js ' : guard[0]
  const bridge = owned ? commandsOf(config).filter((command) => command.startsWith(prefix)) : []
  const clean = withoutDeliveredHooks(config, live, new Set([...recorded, ...bridge]), prefix).config
  return unmergeConfig(unmergeConfig(clean, incoming), retired)
}

const blockStart = (name) => `<!-- cauce:${name} inicio — lo reescribe "automation install", no editar -->`
const blockEnd = (name) => `<!-- cauce:${name} fin -->`

function isSharedFile(root, target) {
  return path.resolve(target) === path.resolve(root, 'AGENTS.md')
}

function withoutBlock(text, name) {
  const from = text.indexOf(blockStart(name))
  if (from === -1) return text
  const until = text.indexOf(blockEnd(name), from)
  if (until === -1) return text
  return `${text.slice(0, from)}${text.slice(until + blockEnd(name).length)}`.trimEnd()
}

function mergeInstruction(file, name, content) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const instructionBody = withoutBlock(current, name).trimEnd()
  const block = `${blockStart(name)}\n\n${content.trim()}\n\n${blockEnd(name)}\n`
  F.atomicWrite(file, instructionBody ? `${instructionBody}\n\n${block}` : block)
}

function blockUpToDate(file, name, content) {
  if (!fs.existsSync(file)) return false
  const body = fs.readFileSync(file, 'utf8')
  const from = body.indexOf(blockStart(name))
  const until = body.indexOf(blockEnd(name))
  if (from === -1 || until === -1) return false
  return body.slice(from + blockStart(name).length, until).trim() === content.trim()
}

module.exports = {
  blockStart, commandsOf,
  mergeConfig, withoutDeliveredHooks, deliveredHookCommands, reportRemoved, includesConfig, hasHooks,
  unmergeConfig, withoutCauce, isSharedFile, withoutBlock, mergeInstruction, blockUpToDate,
}
