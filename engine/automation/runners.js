'use strict'

// El modelo de un adaptador de runner: qué archivos trae, contra qué carpeta se resuelven y cómo se
// rellenan sus marcadores. Vive aparte de los comandos porque cambia por otra razón —cuando se agrega
// un runner o se mueve un marcador— y porque `check`, `doctor`, `install` y `uninstall` lo consumen
// los cuatro igual.

const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const F = require('../core/files')
const O = require('../core/ownership')
const { installCommand } = require('../core/package-manager')
const { fill } = require('./rules')

const RUNNER_NAMES = ['claude', 'codex', 'gemini', 'antigravity']

// Adaptadores y workflows viven en el paquete, no en la instancia: son definiciones que el motor
// consume y que ninguna empresa edita —`RUNNER_NAMES` es cerrado, así que ni siquiera puede agregar
// uno propio—. Los hooks sí se quedan en el proyecto: la configuración del runner los nombra por
// ruta literal y no sabe resolver en cascada.
//
// Se busca por `runners/` y no por `automatization/`: toda instancia tiene el segundo —ahí viven sus
// hooks— y encontrarlo daría por buena una dependencia sin instalar.
function packagedAutomation(root) {
  const runners = O.packagePath(root, path.join('automatization', 'runners'))
  return runners ? path.dirname(runners) : ''
}

function runnerManifest(root, name) {
  if (!RUNNER_NAMES.includes(name)) {
    throw new Error(`runner debe ser ${RUNNER_NAMES.join(', ')}`)
  }
  const packaged = packagedAutomation(root)
  if (!packaged) {
    throw new Error(`no encuentro automatization/: corré "${installCommand(root)}" en la raíz del repo ops`)
  }
  const file = path.join(packaged, 'runners', name, 'manifest.json')
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) {
    throw new Error(`${name}: manifest inválido (${error.message})`)
  }
}

// Dónde abre el dev su herramienta, que no siempre es la raíz ops. En modo sidecar el repo ops es
// un hermano de los repos de producto: `<empresa>-ops/` coordina, `<empresa>/` es lo que se abre.
// Instalar dentro del sidecar dejaría al runner sin ver una sola línea de código.
function installRoot(root) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
    if (config.mode === 'sidecar') return path.resolve(root, '..')
  } catch { /* sin configuración legible, instalar donde está */ }
  return root
}

// Cómo se nombra la raíz ops desde ahí: `<empresa>-ops/` en sidecar, vacío cuando coinciden.
function opsPrefix(root) {
  const relative = path.relative(installRoot(root), root)
  return relative ? `${relative.split(path.sep).join('/')}/` : ''
}

function runnerPaths(root, name, runner) {
  const automationRoot = packagedAutomation(root)
  const sourceDir = path.join(automationRoot, 'runners', name)
  const install = installRoot(root)
  const configSource = F.assertWithin(
    sourceDir,
    path.resolve(sourceDir, runner.config.source),
    `${name}: config.source`,
  )
  const configTarget = F.assertWithin(
    install,
    path.resolve(install, runner.config.target),
    `${name}: config.target`,
  )
  return { automationRoot, sourceDir, configSource, configTarget, install }
}

function resolveItem(paths, root, name, item) {
  return {
    automationRoot: paths.automationRoot,
    opsRoot: root,
    source: F.assertWithin(
      paths.automationRoot,
      path.resolve(paths.sourceDir, item.source),
      `${name}: source`,
    ),
    target: F.assertWithin(
      paths.install,
      path.resolve(paths.install, item.target),
      `${name}: target`,
    ),
  }
}

// Todo lo que un adaptador copia —configuración, instrucciones, workflows— nombra rutas relativas a
// la carpeta donde se abre la herramienta. Cuando la raíz ops no es esa carpeta, cada una necesita el
// prefijo. El marcador es explícito en la fuente en vez de adivinarse con reemplazos de texto:
// `{{OPS_DIR}}` significa "acá va la raíz ops, o nada si coinciden".
//
// Un solo render, y `install` escribe exactamente lo que `doctor` compara.
const OPS_DIR = '{{OPS_DIR}}'

// Un fragmento que varios adaptadores comparten, resuelto contra la raíz de `automatization/`. El
// arranque es el mismo trabajo en tres formatos —la sección de un `AGENTS.md`, el cuerpo de un
// `SKILL.md`, el prompt de un `.toml`—, y escrito tres veces hizo lo que hace siempre una copia: dos
// de ellas anunciaban cinco puntos y enumeraban seis, con el sexto doblado dentro del quinto.
//
// El workflow de Claude queda afuera a propósito: es un programa con fases y esquemas, no una prosa
// enmarcada, así que su arranque no es una copia de éste sino otra cosa.
//
// Se resuelve antes que `{{OPS_DIR}}` para que el fragmento también reciba el prefijo, y no anida:
// lo incluido se copia tal cual.
const INCLUDE = /\{\{INCLUDE:([^}]+)\}\}/g

function inline(text, automationRoot) {
  return text.replace(INCLUDE, (_, relative) => {
    const shared = F.assertWithin(
      automationRoot,
      path.resolve(automationRoot, relative.trim()),
      'INCLUDE',
    )
    return fs.readFileSync(shared, 'utf8').trimEnd()
  })
}

// `{{OPS_ROOT}}` es la raíz absoluta, y la lleva quien no puede deducirla de dónde lo ejecutaron: el
// puente de Antigravity, los hooks de Codex y —desde 0.89.0— los recorridos, que dictan comandos a un
// agente cuyo directorio nadie promete (caso 139).
//
// No reemplaza a `{{OPS_DIR}}` en general, y el costo dice por qué: un archivo que lleva la raíz escrita
// se rompe si el proyecto se mueve de carpeta, y se repara reinstalando el adaptador. Lo paga el que no
// tiene alternativa; lo que se resuelve contra la carpeta donde se abre la herramienta sigue con el otro.
const OPS_ROOT = '{{OPS_ROOT}}'

// `{{RULES:…}}` va antes que `{{OPS_DIR}}` por lo mismo que el include: las rutas que escribe llevan el prefijo.
function render(file, prefix, automationRoot, opsRoot = '') {
  return fill(inline(fs.readFileSync(file, 'utf8'), automationRoot), opsRoot)
    .split(OPS_ROOT).join(opsRoot)
    .split(OPS_DIR).join(prefix)
}

// Las rutas de una configuración van adentro de un comando que el runner le pasa a un shell, entre comillas dobles, y
// ese comando, adentro de un JSON: se escapan para los dos (caso 773). Las comillas de Gemini dejan afuera la variable,
// que él reemplaza por la ruta ya entrecomillada.
const inCommand = (text) => JSON.stringify(text.replace(/[\\"$`]/g, '\\$&')).slice(1, -1)

function runnerConfig(paths, root) {
  return JSON.parse(render(paths.configSource, inCommand(opsPrefix(root)), paths.automationRoot, inCommand(root)))
}

const VERSION_TIMEOUT_MS = 5000

// Los nombres de las herramientas que escriben, que el puente escucha, son de una versión del runner, y el runner se
// actualiza solo. Cuando cambian, los guards de archivos dejan de correr sin que nada falle: pasó con agy 1.4, que
// pasó a escribir con `write_file` y `edit_file` (caso 410). La lista no se puede comparar con la del runner, que no
// la publica; lo que sí se compara es la versión, contra la que se midió.
function toolsDrift(runner) {
  // Con plazo: un `--version` que espera algo —una actualización, un login— colgaba `doctor` entero. Lanzado como
  // líder de su grupo, el corte se lleva también a los hijos de un wrapper, como en `run` (`hooks/shell.js`).
  const shown = spawnSync(runner.command, ['--version'], { encoding: 'utf8', timeout: VERSION_TIMEOUT_MS,
    detached: true })
  if (shown.error && shown.error.code === 'ETIMEDOUT') {
    try { process.kill(-shown.pid, 'SIGKILL') } catch { /* ya no está */ }
  }
  // La versión se busca en stdout y después en stderr, donde la imprimen algunas herramientas. Si stdout viene vacío y
  // stderr sólo trae un aviso con números («1.4.2 → 1.5.0»), sale una versión que no es: sin conocer el formato de
  // cada runner no hay cómo distinguirlos.
  const version = (`${shown.stdout || ''}${shown.stderr || ''}`.match(/\d+\.\d+(?:\.\d+)?/) || [''])[0]
  if (!version) {
    return [`no se pudo leer la versión de ${runner.command} con --version: comprobá a mano que sus herramientas de `
      + `escribir archivos sigan siendo las que escucha ${runner.config.source}`]
  }
  if (version === runner.toolsMeasuredWith || version.startsWith(`${runner.toolsMeasuredWith}.`)) return []
  return [`${runner.command} ${version}: las herramientas que escriben archivos se midieron con ${runner.command} `
    + `${runner.toolsMeasuredWith}. Si esta versión las renombró, los guards de archivos no corren: mirá en el `
    + `registro de una sesión con qué herramienta escribe y sumala al matcher de ${runner.config.source}`]
}

module.exports = {
  RUNNER_NAMES,
  OPS_DIR,
  OPS_ROOT,
  packagedAutomation,
  runnerManifest,
  installRoot,
  opsPrefix,
  runnerPaths,
  resolveItem,
  inline,
  render,
  runnerConfig,
  toolsDrift,
}
