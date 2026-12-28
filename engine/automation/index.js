'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const F = require('../core/files')
const { installOwnWorkflows } = require('./own-workflows')
const OF = require('./own-files')
const catalog = require('../agents/catalog')
const O = require('../core/ownership')
const M = require('../core/manifest')
const RL = require('./rules')
const SR = require('./shared-record')
const {
  RUNNER_NAMES, OPS_DIR, OPS_ROOT, runnerManifest, installRoot, opsPrefix,
  runnerPaths, resolveItem, inline, render, runnerConfig, toolsDrift,
} = require('./runners')
const { roleCatalog, roleSkill, installedCurrent, installRoleSkills, uninstallRoleSkills } = require('./roles')
const {
  GUARD_NAMES, groupWrappers, supersededGuards,
  legacyGuardWiring, listHooks,
} = require('./hooks')
const {
  blockStart, mergeConfig, withoutDeliveredHooks, deliveredHookCommands, reportRemoved, includesConfig,
  unmergeConfig, withoutCauce, isSharedFile, withoutBlock, mergeInstruction, blockUpToDate,
} = require('./config')
const HG = require('./hook-gap')

// Qué le falta a la superficie de automatización, que no comparte ayudantes con los tres verbos que
// escriben. Se reexporta para que sus consumidores sigan pidiéndoselo a este módulo.
const { check } = require('./check')
const { registrationProblems } = require('./registration')
const RX = require('./runner-extras')
const PG = require('./project-guards')
const { probeBridge } = require('./probe-bridge')
const { occupiedError } = require('./occupied')

// Lo instalado que quedó atrás del motor: el estado que `doctor` avisa, para quien no puede seguir con una
// copia vieja, que es el recorrido (caso 308). Lo que falta cuenta igual: un destino que trajo la versión nueva no
// existe hasta reinstalar (caso 768).
function staleArtifacts(root, name) {
  const runner = runnerManifest(root, name)
  const paths = runnerPaths(root, name, runner)
  const state = (item) => deliveryState(M.readRunners(root), name,
    { item, ...resolveItem(paths, root, name, item) }, opsPrefix(root))
  const behind = ['desactualizado', 'nuevo']
  return (runner.artifacts || []).filter((item) => behind.includes(state(item))).map((item) => item.target)
}

// `afterInstall` es la llamada con la que cierra `install`: ahí una copia registrada a nivel global se avisa en vez de
// fallar, porque lo que se acaba de instalar quedó bien y lo que sobra está fuera del proyecto.
function doctor(root, name, output = console, { afterInstall = false } = {}) {
  const runner = runnerManifest(root, name)
  const paths = runnerPaths(root, name, runner)
  const errors = []
  const warnings = []
  try {
    const expected = runnerConfig(paths, root)
    const installed = JSON.parse(fs.readFileSync(paths.configTarget, 'utf8'))
    if (!includesConfig(installed, expected)) {
      errors.push(`${runner.config.target}: configuración instalada incompleta o divergente`)
    }
    const legacy = legacyGuardWiring(installed)
    if (legacy.length) {
      warnings.push(`${runner.config.target}: ${legacy.join(', ')} siguen registrados sueltos junto al grupo; `
        + 'cada uno se ejecuta dos veces. Borrá esas entradas del archivo para quedarte sólo con el grupo')
    }
    PG.guardProblems(root, installed, runner.config.target, paths.install, { errors, warnings })
  } catch (error) {
    errors.push(`${runner.config.target}: ${error.message}`)
  }
  // Una regla nueva cambia el render: se dice cuál, y calla el genérico, que mandaba a buscar un cambio de Cauce.
  const ruled = RL.drift(root, name)
  warnings.push(...ruled.map((one) => RL.driftLine(name, one)), ...OF.warnings(root, paths, runner))
  const quiet = (item) => ruled.some((one) => one.target === item.target)
  for (const item of runner.instructions || []) {
    const resolved = { item, ...resolveItem(paths, root, name, item) }
    // El archivo compartido no se compara entero: alrededor del bloque vive el texto de la empresa, así
    // que su hash difiere siempre. Comparado como archivo, `doctor` avisaba cuando el bloque estaba bien
    // y callaba cuando alguien lo había borrado, que es exactamente al revés.
    if (isSharedFile(root, resolved.target)) {
      const content = render(resolved.source, opsPrefix(root), resolved.automationRoot, resolved.opsRoot)
      if (!fs.existsSync(resolved.target)) errors.push(`falta ${item.target}`)
      else if (!fs.readFileSync(resolved.target, 'utf8').includes(blockStart(name))) {
        errors.push(`${item.target}: no tiene las instrucciones de Cauce; reinstalá el adaptador`)
      } else if (!quiet(item) && !blockUpToDate(resolved.target, name, content)) {
        warnings.push(`${item.target}: su bloque de Cauce quedó viejo; reinstalá el adaptador`)
      }
      continue
    }
    // `AGENTS.md` es un nombre compartido entre herramientas y la instancia ya tiene el suyo: en
    // modo embedded el archivo del runner y el de la empresa son el mismo, y pedirle que se
    // referencie a sí mismo no significa nada.
    const ownFile = path.basename(resolved.target) === 'AGENTS.md'
    if (!fs.existsSync(resolved.target)) errors.push(`falta ${item.target}`)
    else if (!ownFile && !fs.readFileSync(resolved.target, 'utf8').includes('AGENTS.md')) {
      warnings.push(`${item.target}: no referencia AGENTS.md; verifica las reglas globales`)
    }
    if (!quiet(item) && deliveryState(M.readRunners(root), name, resolved, opsPrefix(root)) === 'desactualizado') {
      warnings.push(`${item.target}: Cauce trae una versión más nueva y vos no lo tocaste; reinstalá`)
    }
  }
  // Divergir no es un error: puede ser una mejora río arriba esperando reinstalación. Reportarlo
  // como error dejaba a la empresa sin salida, porque `install` tampoco lo actualizaba.
  const recorded = M.readRunners(root)
  for (const item of runner.artifacts || []) {
    const resolved = { item, ...resolveItem(paths, root, name, item) }
    const status = deliveryState(recorded, name, resolved, opsPrefix(root))
    if (status === 'nuevo') errors.push(`falta ${item.target}`)
    else if (status === 'desactualizado' && !quiet(item)) {
      warnings.push(`${item.target}: hay una versión más nueva en Cauce; reinstalá el adaptador`)
    } else if (status === 'ajeno') {
      warnings.push(recorded[deliveryKey(name, item.target)] ? `${item.target}: lo editaste y es del toolkit; `
        + 'agregá lo tuyo al lado o reinstalá con --force para volver a la versión de Cauce'
        : `${item.target}: es del proyecto y ocupa un destino de Cauce; renombrá el tuyo y reinstalá`)
    }
  }
  // Un cargo que quedó fuera, o cuya descripción cambió en el catálogo, deja al runner eligiendo
  // con información vieja. Se reinstala, no se repara a mano.
  if (runner.capabilities.nativeSkills && runner.roleSkills) {
    const missing = []
    const stale = []
    for (const role of roleCatalog(root)) {
      const file = path.join(paths.install, runner.roleSkills, role.slug, 'SKILL.md')
      if (!fs.existsSync(file)) missing.push(role.slug)
      else if (!installedCurrent(root, runner, role, path.dirname(file))) stale.push(role.slug)
    }
    if (missing.length) {
      warnings.push(`${missing.length} cargo(s) sin instalar en ${runner.roleSkills}: reinstalá el adaptador`)
    }
    if (stale.length) {
      warnings.push(`${stale.length} cargo(s) desactualizados en ${runner.roleSkills}: reinstalá el adaptador`)
    }
  }
  // Un puente que no responde niega cada llamada del runner: es error, no advertencia.
  for (const problem of probeBridge(paths, runner)) errors.push(problem)
  for (const problem of registrationProblems(paths, runner)) (afterInstall ? warnings : errors).push(problem)
  for (const problem of RX.problems(root, paths, runner)) (afterInstall ? warnings : errors).push(problem)

  const executable = spawnSync(
    'sh',
    ['-c', 'command -v "$1" >/dev/null 2>&1', 'runner-doctor', runner.command],
  )
  if (executable.status !== 0) warnings.push(`${runner.command}: CLI no encontrado en PATH`)
  else if (runner.toolsMeasuredWith) warnings.push(...toolsDrift(runner))
  if (!afterInstall) warnings.push(...HG.hookGapWarnings(root, paths, runner))
  for (const warning of warnings) output.warn(`⚠ ${name}: ${warning}`)
  for (const error of errors) output.error(`✗ ${name}: ${error}`)
  return { runner, errors, warnings }
}

// Clave de entrega de un archivo del adaptador. Va en su propia sección del manifiesto porque puede
// caer fuera de la instancia: en sidecar el wiring vive en la carpeta de la compañía.
function deliveryKey(name, target) {
  return `${name}/${target.split(path.sep).join('/')}`
}

// La sección `runners` del manifiesto anota archivo → digest; ésta es la única entrada que guarda una
// lista, porque lo que registra no es un archivo sino las entradas que dejamos dentro del archivo de
// configuración del usuario. No colisiona con ningún `target`: ninguno se llama así.
const HOOKS_KEY = 'config.hooks'

// En qué estado quedó un archivo que este adaptador entregó alguna vez.
//
//   nuevo          no existe todavía
//   al día         idéntico a lo que trae Cauce
//   desactualizado la empresa no lo tocó, pero río arriba cambió
//   ajeno          difiere de lo entregado: alguien lo editó acá
//
// Sin el registro de entrega, `desactualizado` y `ajeno` se ven igual. `install` resolvía esa duda
// conservando siempre, así que ninguna mejora del toolkit llegaba nunca a un runner ya instalado.
function deliveryState(recorded, name, resolved, prefix = '') {
  if (!fs.existsSync(resolved.target)) return 'nuevo'
  const current = M.digestText(OF.withoutOwn(fs.readFileSync(resolved.target, 'utf8')))
  const expectedItem = render(resolved.source, prefix, resolved.automationRoot, resolved.opsRoot)
  if (current === M.digestText(expectedItem)) return 'al día'
  const template = render(resolved.source, prefix, resolved.automationRoot, OPS_ROOT)
  const known = [...M.relocatedDigests(resolved, template, OPS_ROOT), current]
  return known.includes(recorded[deliveryKey(name, resolved.item.target)] || 0) ? 'desactualizado' : 'ajeno'
}

// Saca el wiring de un runner dejando intacto lo que no escribimos nosotros.
//
// Existe porque desinstalar a mano es borrar `ops/` y descubrir después que cada llamada de herramienta
// ejecuta un guard que ya no está. Y porque la alternativa —borrar `.claude/` entero— se lleva puesto lo
// que el usuario haya puesto ahí, que es suyo y no tiene por qué desaparecer con el toolkit.
//
// La regla es una sola: se quita lo que Cauce entregó y sigue igual que como lo entregó. Un archivo con
// cambios propios se conserva y se nombra; decidir sobre él es de la persona, no de este comando.
function uninstall(root, name, output = console) {
  if (O.mode(root) === 'toolkit') {
    throw new Error('Acá se fabrica Cauce, no se lo consume.')
  }
  const runner = runnerManifest(root, name)
  const paths = runnerPaths(root, name, runner)
  // La configuración se lee **antes** de borrar nada, aunque se use al final. Leyéndola al final, un
  // `settings.json` a medio fusionar hacía morir el comando con el mensaje crudo del parser —que no
  // nombra ni un archivo— con los workflows y los cargos ya borrados: la instancia quedaba a medio
  // desinstalar, con la configuración registrando guards que no existen. Acá no hay nada que deshacer
  // porque todavía no se tocó el disco, que es más barato que cualquier rollback.
  const hasConfig = fs.existsSync(paths.configTarget)
  let config
  if (hasConfig) {
    try { config = JSON.parse(fs.readFileSync(paths.configTarget, 'utf8')) } catch (error) {
      throw new Error(`${runner.config.target} contiene JSON inválido (${error.message})`)
    }
  }
  const prefix = opsPrefix(root)
  const recorded = M.readRunners(root)
  const kept = []
  let removed = 0

  OF.remove(paths, name, output) // antes del borrado: una sección editada allá conserva el archivo
  const items = [...(runner.instructions || []), ...(runner.artifacts || [])]
  const deliveredPaths = { ...recorded }
  delete deliveredPaths[deliveryKey(name, HOOKS_KEY)]
  for (const item of items) {
    const resolved = { item, ...resolveItem(paths, root, name, item) }
    const key = deliveryKey(name, item.target)
    if (!fs.existsSync(resolved.target)) { delete deliveredPaths[key]; continue }
    if (isSharedFile(root, resolved.target)) {
      const body = fs.readFileSync(resolved.target, 'utf8')
      const clean = withoutBlock(body, name)
      if (clean !== body.trimEnd()) {
        SR.writeShared(root, resolved.target, () => F.atomicWrite(resolved.target, `${clean}\n`))
        removed += 1
      }
      delete deliveredPaths[key]
      continue
    }
    const status = deliveryState(recorded, name, resolved, prefix)
    if (status === 'ajeno' || OF.hasOwn(resolved.target)) { kept.push(item.target); continue }
    F.removeFile(resolved.target, paths.install)
    delete deliveredPaths[key]
    removed += 1
  }

  const pointers = uninstallRoleSkills(root, name, runner, paths.install, recorded, output)
  removed += pointers.removed
  kept.push(...pointers.kept)

  if (hasConfig) {
    const clean = withoutCauce(config, runnerConfig(paths, root), runner.config,
      recorded[deliveryKey(name, HOOKS_KEY)] || [])
    if (clean && Object.keys(clean).length) F.atomicWriteJson(paths.configTarget, clean)
    else { F.removeFile(paths.configTarget, paths.install); removed += 1 }
    output.log(`✓ ${name}: ${runner.config.target} sin las entradas de Cauce`)
  }

  RX.remove(root, paths, runner, name, output)

  M.write(root, undefined, deliveredPaths)
  output.log(`✓ ${name}: ${removed} archivo(s) del toolkit quitados de ${paths.install}`)
  for (const file of kept) output.log(`= ${name}: conservado ${file} (tiene cambios tuyos)`)
  if (runner.strayCopy) {
    output.log(`  ${name}: si lo habías registrado a mano, quitalo también: ${runner.strayCopy.remove}`)
  }
  return { removed: removed, kept: kept }
}

// A qué árbol apuntan los guards de Cauce de una configuración: lo que precede a `automatization/hooks/` en
// cada comando, leído del objeto y no del texto —un hook propio con comillas escapadas rompía la regex—.
// Devuelve los dos lados si la que ya está apunta a **otro árbol que existe**; una ruta que no lleva a nada
// es cableado viejo que la instalación vino a reemplazar, y frenarlo impediría la migración.
function foreignHooks(current, incoming, install) {
  const commands = (value) => (value && typeof value === 'object' ? Object.entries(value)
    .flatMap(([key, inner]) => (key === 'command' && typeof inner === 'string' ? [inner] : commands(inner))) : [])
  const prefixes = (config) => commands(config)
    .filter((command) => command.includes('automatization/hooks/'))
    .map((command) => command.slice(0, command.indexOf('automatization/hooks/')))
  // Una variable del runner y la ruta relativa a la sesión, o una absoluta: Codex escribe `{{OPS_ROOT}}`.
  const hooksOf = (prefix) => {
    const rest = prefix.replace(/^\$[A-Z_]+\/?/, '')
    const dir = path.join(path.isAbsolute(rest) ? rest : path.join(install, rest), 'automatization', 'hooks')
    try { return fs.realpathSync(dir) } catch { return '' }
  }
  const [ours] = prefixes(incoming)
  if (ours === undefined) return null
  const theirs = prefixes(current).find((one) => one !== ours && hooksOf(one) && hooksOf(one) !== hooksOf(ours))
  return theirs === undefined ? null : { ours, theirs }
}

// `AGENTS.md` es el único nombre que el runner y la instancia comparten: en modo embebido el archivo de
// instrucciones de Codex es el mismo que el de la empresa. Conservarlo entero —lo correcto para un
// archivo del proyecto— dejaba a ese runner sin una sola línea de Cauce, así que su contenido se
// fusiona adentro, entre marcas, y todo lo demás del archivo queda intacto.
function isGitRoot(dir) {
  return fs.existsSync(path.join(dir, '.git'))
}

function install(root, name, output = console, options = {}) {
  // `install` arma la superficie de consumo de una empresa: punteros a cada cargo, una copia de los
  // workflows y los guards. Acá los cargos y los workflows son el producto —la copia divergiría— y
  // hay guards que contradicen el trabajo, como el que bloquea el push de cada release.
  if (O.mode(root) === 'toolkit') {
    throw new Error('Acá se fabrica Cauce, no se lo consume.')
  }
  require('../planning/adopted').write(path.join(root, 'planning', 'rules')) // el bloque lo nombra (caso 545)
  const runner = runnerManifest(root, name)
  const errors = check(root)
  if (errors.length) throw new Error(`La automatización no es instalable:\n- ${errors.join('\n- ')}`)
  const paths = runnerPaths(root, name, runner)
  const incoming = runnerConfig(paths, root)
  let current = {}
  if (fs.existsSync(paths.configTarget)) {
    try { current = JSON.parse(fs.readFileSync(paths.configTarget, 'utf8')) } catch (error) {
      throw new Error(`${runner.config.target} contiene JSON inválido (${error.message})`)
    }
  }
  // No mueve en silencio los guards de una carpeta de sesión compartida a otro árbol. La configuración del
  // runner vive en esa carpeta y los guards apuntan a una ruta fija bajo ella, así que instalar desde un
  // worktree de la instancia los movía para todas las sesiones que se abren ahí (caso 218).
  const foreign = foreignHooks(current, incoming, paths.install)
  if (foreign && !options.force) {
    throw new Error(`${runner.config.target} tiene los guards de Cauce apuntando a ${foreign.theirs}; instalar `
      + `desde acá los movería a ${foreign.ours} para todas las sesiones que se abren en ${paths.install}.\n`
      + 'Una línea de trabajo no necesita su propia instalación: corre en esta misma carpeta, con '
      + '"ops line <ops-root> <nombre> <repo>...". Si de verdad querés moverlos, repetí con --force.')
  }
  const items = [...(runner.instructions || []), ...(runner.artifacts || [])]
  const resolvedItems = items.map((item) => ({ item, ...resolveItem(paths, root, name, item) }))
  F.assertNoSymlinkPath(paths.install, paths.configTarget)
  for (const resolved of resolvedItems) F.assertNoSymlinkPath(paths.install, resolved.target)

  const recorded = M.readRunners(root)
  const prefix = opsPrefix(root)
  const state = new Map(resolvedItems.map((r) => [r, deliveryState(recorded, name, r, prefix)]))
  // Un archivo de instrucciones es del proyecto y se conserva; uno ejecutable es del toolkit y se
  // reemplaza. Editarlo detiene la instalación antes de pisarlo, igual que hace `upgrade`.
  const edited = resolvedItems.filter((resolved) => {
    return state.get(resolved) === 'ajeno' && !runner.instructions.includes(resolved.item)
  })
  const delivered = (target) => Boolean(recorded[deliveryKey(name, target)])
  if (edited.length && !options.force) throw occupiedError(edited, delivered)
  // Un archivo que existe sólo porque Cauce lo creó se escribe entero. Los `settings.json` de Claude y
  // Gemini son del usuario, así que ahí se fusiona; pero fusionar conserva también lo que pusimos en
  // una versión anterior, y una entrada nuestra que quedó viva apuntando a donde ya no hay nada es un
  // guard que el runner intenta ejecutar y falla. Se quitan las nuestras y las vuelve a poner el merge.
  const live = new Set((JSON.stringify(incoming).match(/"command":"[^"]*"/g) || [])
    .map((entry) => JSON.parse(`{${entry}}`).command))
  const previous = new Set(recorded[deliveryKey(name, HOOKS_KEY)] || [])
  const clean = runner.config.owned
    ? { config: {}, dropped: [] }
    : withoutDeliveredHooks(current, live, previous)
  reportRemoved(name, clean.dropped, live, output)
  // Lo que Cauce entregó en una versión y retiró en otra sin ser un hook, que el merge no saca: las reglas
  // `permissions.deny` que puso el 092 y sacó el 104. Se va exactamente lo que el adaptador declara como
  // retirado; una regla de la empresa que no coincide letra por letra se queda.
  if (runner.config.retired) {
    const before = JSON.stringify(clean.config)
    clean.config = unmergeConfig(clean.config, runner.config.retired) || {}
    if (JSON.stringify(clean.config) !== before) output.log(`− ${name}: quitadas las reglas que Cauce ya no entrega`)
  }
  F.atomicWriteJson(paths.configTarget, mergeConfig(clean.config, incoming))
  // Dónde aterrizó, no sólo qué archivo: en sidecar el destino no es el repo desde el que se corrió
  // el comando, y descubrirlo por sorpresa es la diferencia entre confiar y adivinar.
  if (paths.install !== root) {
    output.log(`  ${name}: el runner se abre en ${paths.install} — ahí queda su configuración`)
  }
  output.log(`✓ ${name}: configuración instalada en ${runner.config.target}`)
  const deliveredPaths = { ...recorded }
  // Se anota lo que instalamos, no lo que quedó en el archivo: ahí conviven las entradas del proyecto,
  // y registrarlas nos autorizaría a borrar lo ajeno en la instalación siguiente.
  const ourHooks = deliveredHookCommands(live)
  if (ourHooks.length) deliveredPaths[deliveryKey(name, HOOKS_KEY)] = ourHooks
  else delete deliveredPaths[deliveryKey(name, HOOKS_KEY)]
  const landed = new Set()
  let atStart = false
  for (const resolved of resolvedItems) {
    const status = state.get(resolved)
    const ownFile = runner.instructions.includes(resolved.item)
    if (!ownFile) landed.add(path.dirname(resolved.target))
    if (ownFile && isSharedFile(root, resolved.target)) {
      const content = render(resolved.source, opsPrefix(root), resolved.automationRoot, resolved.opsRoot)
      SR.writeShared(root, resolved.target, () => {
        if (blockUpToDate(resolved.target, name, content)) {
          output.log(`= ${name}: ${resolved.item.target} ya trae sus instrucciones`)
        } else {
          mergeInstruction(resolved.target, name, content)
          output.log(`✓ ${name}: sus instrucciones quedaron dentro de ${resolved.item.target}`)
        }
      })
      deliveredPaths[deliveryKey(name, resolved.item.target)] = M.digestRelocatable(resolved, OPS_ROOT)
      continue
    }
    if (status === 'ajeno' && ownFile) {
      output.log(RL.refresh(resolved.target, render(resolved.source, prefix, resolved.automationRoot, resolved.opsRoot))
        ? `✓ ${name}: ${resolved.item.target} conserva tus cambios y recibió las reglas vigentes`
        : `= ${name}: conservado ${resolved.item.target} (tiene cambios tuyos)`)
    } else if (status === 'al día') {
      output.log(`= ${name}: ${resolved.item.target} ya está al día`)
    } else {
      fs.mkdirSync(path.dirname(resolved.target), { recursive: true })
      const written = render(resolved.source, opsPrefix(root), resolved.automationRoot, resolved.opsRoot)
      F.atomicWrite(resolved.target, OF.keepOwn(resolved.target, written))
      const verb = status === 'nuevo' ? 'instalado' : 'actualizado'
      output.log(`✓ ${name}: ${verb} ${resolved.item.target}`)
      // Sólo lo nuevo: si un subagente actualizado se lee con la definición anterior no está medido.
      atStart ||= status === 'nuevo' && Boolean(runner.startup)
        && path.dirname(resolved.item.target) === runner.startup.dir
    }
    // Sólo se anota lo que Cauce puso: un archivo conservado con cambios de la empresa no es una
    // entrega, y registrarlo lo volvería indistinguible de uno intacto en la próxima instalación.
    if (!(status === 'ajeno' && ownFile)) {
      deliveredPaths[deliveryKey(name, resolved.item.target)] = M.digestRelocatable(resolved, OPS_ROOT, OF.withoutOwn)
    }
  }
  // Dónde quedaron, con la raíz puesta. Arriba ya se dice de la configuración, que es un archivo que nadie
  // invoca; éstos se invocan **por nombre**, y el nombre lo resuelve la sesión contra la carpeta en la que
  // se abrió. Nombrados en relativo se leen como si estuvieran acá, así que quien abre la sesión en el repo
  // ops no encuentra ninguno mientras esta misma salida dice que están todos instalados.
  for (const dir of paths.install !== root ? landed : []) {
    output.log(`  ${name}: ${dir} — los encuentra por nombre la sesión que se abra en ${paths.install}`)
  }
  // Dónde corren los guards, que no se invocan y por eso nadie nota que faltan. Los runners cargan la
  // configuración del proyecto desde la carpeta en que se abre la sesión hasta la raíz de su repo git, y no más
  // arriba (caso 393): medido en Antigravity y Gemini; Codex, por su documentación. Claude Code no sube con su
  // `settings.json`, y eso lo cubre `subfolder-hooks.js` dentro del repositorio. En sidecar queda afuera cada repo de
  // producto con git propio. Sólo en Antigravity se midió un flag que lo resuelve, y lo declara su manifiesto.
  if (runner.capabilities && runner.capabilities.nativeHooks && !(paths.install === root && isGitRoot(root))) {
    const escape = runner.addDir ? `; desde ahí abrila con ${runner.command} ${runner.addDir} ${paths.install}` : ''
    const loose = RX.coversSubfolders(root, paths, runner) ? '' : 'en una subcarpeta sin git ni '
    output.log(`  ${name}: los guards corren en una sesión abierta en ${paths.install}, no ${loose}en un repo de `
      + `producto con git propio${escape} (${HG.where(root, paths.install)})`)
  }
  installOwnWorkflows(root, name, runner, paths, output)
  RX.install(root, name, paths, runner, output)
  installRoleSkills(root, runner, output)
  // Lo que acaba de escribir con la ruta de esta carpeta y git no ignora va al bloque de Cauce del `.gitignore` del
  // repositorio (caso 513): antes era un aviso que pedía editarlo a mano en cada proyecto.
  const ignored = require('./machine-bound').ignoreLoose(root, paths.install)
  if (ignored && ignored.added.length) {
    output.log(`  ${name}: ${ignored.added.join(', ')} al bloque de Cauce de ${ignored.file}`)
  }
  // Cómo se lo llama acá. El nombre del recorrido es el mismo en todos los runners —`onboard`, `flow`,
  // `autobuild`—; el prefijo lo pone cada uno según su espacio de nombres, y esa diferencia es la que
  // hace que alguien no encuentre en Gemini lo que usó en Claude. Decirlo al instalar cuesta una línea
  // y ahorra buscarlo en una lista tan larga como el catálogo.
  // Lo que ese bloque va a costar, dicho donde se decide. Escribir una regla propia encarece todas las
  // corridas futuras de todos los agentes, y hasta acá había que sumar los tamaños a mano después de una
  // corrida cara para enterarse (caso 141). Se declara siempre, pase o no el umbral: `check` avisa cuando
  // ya pesa, y esto informa mientras todavía se está eligiendo.
  output.log(`  ${name}: ${RL.weightLine(root)}`)
  const invocation = runner.commands && runner.commands.invocation
  if (invocation && (runner.commands.names || []).length) {
    const listing = runner.commands.names.map((commandName) => invocation.replace('{name}', commandName))
    output.log(`  ${name}: se invocan como ${listing.join(', ')}`)
    // Los que sólo este runner instala —los de mantener un cargo propio en Claude, el `/autobuild` sin prefijo de
    // Gemini— no entran en la lista común, que es igual en todos; sin esta línea quien forkeaba un cargo no sabía que
    // tenía con qué evaluarlo.
    const extra = (runner.artifacts || [])
      .map((item) => (String(item.target).match(/workflows\/([^/]+)\.js$/) || [])[1])
      .filter((one) => one && !runner.commands.names.includes(one))
      .map((one) => invocation.replace('{name}', one)).concat(runner.commands.aliases || [])
    if (extra.length) output.log(`  ${name}: y también ${extra.join(', ')}`)
  }
  // Lo que había en la configuración, no lo anotado: un `settings.json` recreado vuelve a recibir el hook.
  const chat = (config) => (JSON.stringify(config).match(/"command":"[^"]*"/g) || [])
    .some((one) => one.includes('guard-chat.'))
  const chatIsNew = !chat(current) && chat(incoming)
  const reopen = sessionLine(runner, paths, atStart, chatIsNew)
  if (reopen) output.log(`! ${name}: ${reopen}`)
  M.write(root, undefined, deliveredPaths)
  return runner
}

// La sesión del runner desde la que se corrió `install`, que es como se instala desde el chat. Claude Code lee los
// subagentes al arrancar el proceso, y lo que la persona pidió antes de que existiera el hook de mensaje no quedó
// registrado: los dos se arreglan abriendo otra sesión (casos 502 y 503). Medido sólo en Claude Code.
const insideSession = (runner) => Boolean(runner.startup && process.env[runner.startup.env] === '1')

function sessionLine(runner, paths, agents, chat) {
  if (!insideSession(runner) || !(agents || chat)) return ''
  // La lee primero el agente que corrió `install`, y la acción es de la persona: se nombra a quién le toca.
  const parts = [agents && 'los subagentes de Cauce no existen en ella',
    chat && 'lo que la persona pidió antes no quedó registrado para los guards'].filter(Boolean)
  return `esta sesión se abrió antes de instalar: ${parts.join(', y ')}. La persona tiene que abrir una nueva en `
    + `${paths.install}${chat ? ' y repetir ahí su pedido' : ''}.`
}

module.exports = {
  GUARD_NAMES,
  RUNNER_NAMES,
  check,
  doctor,
  staleArtifacts, deliveryState,
  install,
  insideSession,
  uninstall,
  legacyGuardWiring,
  roleCatalog,
  roleSkill,
  render,
  listHooks,
  runnerManifest,
  runnerPaths,
  blockStart,
}
