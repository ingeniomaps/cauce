'use strict'

// La copia de un plugin registrada para todo el usuario, cuando el runner ya descubre la del proyecto. `agy` 1.4.0
// carga el plugin del `.agents/` del proyecto sin registrarlo, y una copia en `~/.gemini/config/plugins/cauce` corre
// en toda carpeta que no tenga plugin propio, con la raíz, las reglas y los cargos del proyecto que la registró. Es
// lo contrario de lo que se medía en el caso 201, donde la copia registrada era la única que corría y por eso
// Cauce pedía crearla. Medido con agy 1.4.0 en el caso 392.
//
// El runner declara dónde vive esa copia —`strayCopy` en su manifiesto— y cómo se quita. Sin esa declaración no
// hay nada que mirar.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { frontmatter } = require('../core/frontmatter')

// Qué sobra fuera de esta instalación. No se borra desde acá: es configuración del usuario, fuera del proyecto. Y
// se mira que sea un puente de Cauce: un plugin ajeno que se llame igual no es asunto de este doctor.
function registrationProblems(paths, runner) {
  return [...strayProblems(paths, runner), ...projectTrustProblems(paths, runner), ...trustProblems(paths, runner),
    ...frontmatterProblems(paths, runner)]
}

// Un artefacto que el runner sólo carga con cierto campo en su frontmatter, y sin él lo ignora sin avisar: la regla
// del plugin de `agy` sin `trigger` queda fuera y la sesión trabaja sin las reglas del proyecto (caso 459, medido con
// `agy plugin validate` 1.4.8). Qué campo y qué valores lo declara el manifiesto, en `frontmatter` del artefacto.
function frontmatterProblems(paths, runner) {
  return (runner.artifacts || []).filter((item) => item.frontmatter).flatMap((item) => {
    let text = ''
    try { text = fs.readFileSync(path.resolve(paths.install, item.target), 'utf8') } catch { return [] }
    const values = frontmatter(text)
    return Object.entries(item.frontmatter).filter(([key, allowed]) => !allowed.includes(values[key]))
      .map(([key, allowed]) => `${item.target}: sin ${key} válido en el frontmatter `
        + `(${allowed.slice(0, -1).join(', ')} o ${allowed.at(-1)}): ${runner.command} no lo carga. `
        + 'Reinstalá el adaptador')
  })
}

function strayProblems(paths, runner) {
  const stray = runner.strayCopy
  if (!stray) return []
  const dir = stray.path.replace(/^~(?=\/|$)/, os.homedir())
  let bridge = ''
  try { bridge = fs.readFileSync(path.join(dir, 'hook.js'), 'utf8') } catch { return [] }
  if (!bridge.includes('Cauce')) return []
  return [`hay una copia del plugin registrada para todo el usuario en ${dir}: ${runner.command} la corre en toda `
    + 'carpeta que no tenga plugin propio, con la raíz y las reglas del proyecto que la registró. Este proyecto no '
    + `la necesita, porque ${runner.command} descubre el plugin de ${paths.install}. Quitala con `
    + `"${stray.remove}".`]
}

// Los hooks que el runner no corre hasta que una persona los confía (caso 434). Codex guarda la confianza en su
// `config.toml`, una entrada `hooks.state` por hook —`<hooks.json>:<evento>:<grupo>:<hook>`—, y un hook sin la suya
// queda registrado y no corre: en `codex exec` no avisa nada, y la sesión trabaja sin un solo guard. Medido con
// `codex-cli` 0.162.1. Que el `trusted_hash` de la entrada coincida con el archivo de hoy no se mira: cómo lo calcula
// Codex no está medido, y afirmarlo daría por confiado un hook que no lo está.
function trustProblems(paths, runner) {
  const trust = runner.hookTrust
  if (!trust) return []
  const home = process.env[trust.home] || trust.fallback.replace(/^~(?=\/|$)/, os.homedir())
  let state = ''
  try { state = fs.readFileSync(path.join(home, trust.config), 'utf8') } catch { /* sin archivo, nada está confiado */ }
  const trusted = new Set([...state.matchAll(/^\[hooks\.state\."([^"]+)"\]/gm)].map((match) => match[1]))
  let installed = {}
  try { installed = JSON.parse(fs.readFileSync(paths.configTarget, 'utf8')).hooks || {} } catch { return [] }
  const snake = (event) => event.replace(/[A-Z]/g, (letter, at) => `${at ? '_' : ''}${letter.toLowerCase()}`)
  const keyOf = (event, at, index) => `${paths.configTarget}:${snake(event)}:${at}:${index}`
  const untrusted = Object.entries(installed).flatMap(([event, groups]) => (Array.isArray(groups) ? groups : [])
    .flatMap((group, at) => (group.hooks || []).map((_, index) => keyOf(event, at, index))))
    .filter((key) => !trusted.has(key))
  if (!untrusted.length) return []
  return [`${untrusted.length} hook(s) de ${paths.configTarget} sin confiar en ${path.join(home, trust.config)}: `
    + `${runner.command} no los corre, y sin ellos no corre ningún guard de Cauce. ${trust.trust}`]
}

// El proyecto que el runner no carga hasta confiarlo (caso 583). Con `codex-cli` 0.169.0, `codex exec` saltea la
// capa `.codex/` de una carpeta sin confiar, con sus hooks, también con `--dangerously-bypass-hook-trust`; según las
// notas de esa versión, también la config del proyecto. Medido con un `CODEX_HOME` propio: la capa carga si
// `config.toml` confía, con `[projects."<ruta>"]` y `trust_level = "trusted"`, la carpeta o la raíz git que la contiene
// —en un worktree, también el repo principal, que es lo que escribe `codex exec --trust`—, siempre por su ruta real.
// Una de más arriba no cuenta, ni la ruta de un enlace; y basta una de ellas confiada.
function projectTrustProblems(paths, runner) {
  const trust = runner.hookTrust
  if (!trust || !trust.project || !fs.existsSync(paths.configTarget || '')) return []
  const config = path.join(process.env[trust.home] || trust.fallback.replace(/^~(?=\/|$)/, os.homedir()), trust.config)
  let text = ''
  try { text = fs.readFileSync(config, 'utf8') } catch (error) {
    if (error.code !== 'ENOENT') {
      return [`no se pudo leer ${config} (${error.code}) para saber si ${runner.command} confía en el proyecto: sin `
        + `confiar, saltea su .codex/ y no corre ningún guard de Cauce. ${trust.project}`]
    }
  }
  const dir = real(path.dirname(path.dirname(paths.configTarget)))
  const root = gitRootOf(dir)
  const places = [dir, root, root && mainRootOf(root)].filter(Boolean)
  if (places.some((where) => trustedIn(text, where))) return []
  return [`${dir} no es un proyecto confiado en ${config}: ${runner.command} saltea su .codex/, así que en `
    + `${runner.command} exec no corre ningún guard de Cauce. ${trust.project}`]
}

const real = (where) => fs.realpathSync(where)

function gitRootOf(dir) {
  let at = dir
  while (!fs.existsSync(path.join(at, '.git'))) {
    if (path.dirname(at) === at) return ''
    at = path.dirname(at)
  }
  return at
}

// El repo principal de un worktree, cuyo `.git` es un archivo que apunta a `<principal>/.git/worktrees/<nombre>`, con
// un `commondir` que lleva al `.git` compartido. Un `.git` directorio, uno sin `gitdir:`, sin `commondir` o con un
// principal que ya no está no tienen principal: cada uno tira adentro del `try`.
function mainRootOf(root) {
  try {
    const pointer = /^gitdir:[ \t]*(.+)$/m.exec(fs.readFileSync(path.join(root, '.git'), 'utf8'))
    const gitdir = path.resolve(root, pointer[1].trim())
    const common = path.resolve(gitdir, fs.readFileSync(path.join(gitdir, 'commondir'), 'utf8').trim())
    return real(path.dirname(common))
  } catch { return '' }
}

// La tabla `[projects."<ruta>"]` hasta la siguiente, con `trust_level = "trusted"` adentro. Otra forma de escribirla
// no se reconoce y da el error, que es la dirección segura.
function trustedIn(text, where) {
  const header = `[projects.${JSON.stringify(where)}]`
  const at = text.split('\n').findIndex((line) => line.trim() === header)
  if (at < 0) return false
  const rest = text.split('\n').slice(at + 1)
  const end = rest.findIndex((line) => /^\s*\[/.test(line))
  return (end < 0 ? rest : rest.slice(0, end)).some((line) => /^\s*trust_level\s*=\s*"trusted"\s*$/.test(line))
}

module.exports = { registrationProblems }
