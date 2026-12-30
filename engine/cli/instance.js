'use strict'

// El ciclo de vida de una instancia —crearla, actualizarla, borrarla— y las primitivas que materializan
// el molde en un directorio. Las primitivas viven acá y no en su propio módulo porque son la operación
// que define este archivo; `evaluate` y `integration` las piden prestadas para armar un banco y para
// sembrar un proveedor, que son la misma operación con otro destino.

const fs = require('node:fs')
const path = require('node:path')
const F = require('../core/files')
const O = require('../core/ownership')
const M = require('../core/manifest')
const RC = require('../planning/recurring')
const A = require('../automation')
const IB = require('../core/ignore-block')
const { fail, TODAY, USAGE, REFUSED } = require('./io')
const { declareEngine, pinEngine } = require('./dependency')
const { adviceFor, previewUpgrade, reportUpgrade, inFlight } = require('./upgrade-report')

const PROJECT_ROOT = path.resolve(__dirname, '..', '..')

// Proveedores que el toolkit conoce, para saltearlos al copiar la plantilla: su andamiaje
// —configuración, staging/, proposed/— no se materializa hasta que alguien lo habilite. Antes cada
// instancia recibía el de un proveedor apagado que quizá no usaba nunca, y que nadie actualizaba.
function providerNames() {
  try {
    const file = path.join(PROJECT_ROOT, 'template', 'integrations', 'config.json')
    return Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).providers || {})
  } catch { return [] }
}

// Devuelve, por archivo conservado, el digest de lo que **habría** escrito. Quien registra la entrega
// necesita esos dos contenidos distintos, y el que quedó en disco no es uno de ellos.
function copyTemplate(source, target, replacements, force, skip = [], quiet = false) {
  F.assertNoSymlinkPath(path.dirname(target), target)
  fs.mkdirSync(target, { recursive: true })
  const preserved = {}
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (skip.includes(entry.name)) continue
    const from = path.join(source, entry.name)
    // npm no incluye un `.gitignore` dentro de un tarball —comprobado con `npm pack --dry-run` en npm
    // 11.16.0: lo deja afuera en la raíz y en subdirectorios—, así que viaja sin punto y se restituye
    // acá. Sin esto el archivo existe en el repo del toolkit y desaparece para todo consumidor real.
    const to = path.join(target, entry.name === 'gitignore' ? '.gitignore' : entry.name)
    if (entry.isDirectory()) Object.assign(preserved, copyTemplate(from, to, replacements, force, skip, quiet))
    else {
      if (fs.existsSync(to)) {
        if (!force) fail(`El destino contiene ${to}. Usa un directorio vacío o --force.`, REFUSED)
        if (!quiet) console.log(`= conservado ${to}`)
        let would = fs.readFileSync(from, 'utf8')
        for (const [key, value] of Object.entries(replacements)) would = would.replaceAll(key, value)
        preserved[to] = M.digestText(would)
        continue
      }
      let content = fs.readFileSync(from, 'utf8')
      for (const [key, value] of Object.entries(replacements)) content = content.replaceAll(key, value)
      F.atomicWrite(to, content)
      if (entry.name.endsWith('.js')) fs.chmodSync(to, 0o755)
      if (!quiet) console.log(`+ ${to}`)
    }
  }
  return preserved
}

// Devuelve lo conservado igual que `copyTemplate`, y por la misma razón: acá el runtime no lleva
// reemplazos, así que lo que habríamos escrito es el archivo del paquete tal cual.
// `preserve` conserva todo lo que ya exista —es lo que `init` necesita— y `conservar` conserva sólo lo
// que responda que sí, que es lo que `upgrade` necesita para saltear una edición local sin congelar el
// resto del directorio. Son dos preguntas distintas y por eso no se unifican en una.
function copyRuntime(source, target, preserve = false, boundary = target, skip = [], keep = () => false) {
  F.assertNoSymlinkPath(boundary, target)
  fs.mkdirSync(target, { recursive: true })
  const preserved = {}
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (skip.includes(entry.name)) continue
    const from = path.join(source, entry.name)
    const to = path.join(target, entry.name)
    if (!entry.isDirectory() && keep(to)) continue
    if (entry.isDirectory()) Object.assign(preserved, copyRuntime(from, to, preserve, boundary, skip, keep))
    else if (preserve && fs.existsSync(to)) {
      console.log(`= conservado ${to}`)
      preserved[to] = M.digest(from)
    } else {
      F.assertNoSymlinkPath(boundary, to)
      fs.copyFileSync(from, to)
    }
  }
  return preserved
}

// El andamiaje de una instancia, sin leer argv. `init` es la cáscara que traduce banderas a esto, y
// el banco de evaluación lo llama directo: crear una instancia programáticamente no puede depender de
// cómo venga escrita la línea de comandos.
function scaffold(root, { name, mode, force = false, quiet = false }) {
  const preserved = copyTemplate(path.join(PROJECT_ROOT, 'template'), root, {
    '{{PROJECT_NAME}}': name,
    '{{MODE}}': mode,
    '{{WORKSPACE_PATH}}': mode === 'embedded' ? '.' : '..',
    ...RC.sinceValues(TODAY()),
  }, force, [...providerNames(), ...(mode === 'embedded' ? ['.github', 'gitignore'] : [])], quiet)
  // El `.github/` del toolkit no se copia: su `ci.yml` valida el toolkit con `npm run ci`, que una instancia no
  // tiene. La instancia recibe el suyo desde el molde (caso 231), salvo en embedded, donde el repositorio es el
  // del producto y su CI ya existe. Por lo mismo el `.gitignore`: en embedded es del producto, y lo de la instancia
  // le llega en un bloque que mira qué versiona antes de ignorarlo (`ignoreInstance`, caso 513).
  Object.assign(preserved, copyRuntime(
    path.join(PROJECT_ROOT, 'automatization', 'hooks'),
    path.join(root, 'automatization', 'hooks'),
    force,
    root,
  ))
  const version = require(path.join(PROJECT_ROOT, 'package.json')).version
  // El motor llega como dependencia para que el lockfile fije su versión. El repo ops es un sidecar:
  // declarar npm acá no convierte en Node al servicio de Go de al lado.
  declareEngine(path.join(root, 'package.json'), version)
  let deliveredPaths = {}
  for (const relative of O.trackedPaths()) {
    if (fs.existsSync(path.join(root, relative))) {
      deliveredPaths = M.record(root, relative, O.deliveredFiles(root, relative), deliveredPaths)
    }
  }
  deliveredPaths = M.recordPaths(root, [...O.SYSTEM_FILES, ...Object.keys(O.RENEWABLE)], deliveredPaths)
  // Adoptar Cauce en un repositorio con contenido es `init --force`, y lo que se conserva ahí lo
  // escribió la empresa. Registrarlo hasheando el disco lo declaraba entregado por Cauce con contenido
  // que Cauce nunca entregó, así que `localChanges` no veía ninguna edición y el `upgrade` siguiente lo
  // reemplazaba: entra con el digest del molde, y esa diferencia es lo que detiene al upgrade.
  //
  // Sólo se pisan claves que ya están: el manifiesto declara lo que Cauce rastrea, y un archivo propio
  // fuera de esa frontera no le incumbe.
  for (const [file, hash] of Object.entries(preserved)) {
    const relative = path.relative(root, file).split(path.sep).join('/')
    if (relative in deliveredPaths) deliveredPaths[relative] = hash
  }
  M.write(root, deliveredPaths)
  // La instancia recuerda de qué versión salió: sin esto no hay actualización posible.
  const configFile = path.join(root, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'))
  config.cauceVersion = version
  config.$schema = 'node_modules/@ingeniomaps/cauce/engine/schemas/ops-config.schema.json'
  F.atomicWriteJson(configFile, config)
  return root
}

// Lo que la instancia necesita ignorar va al bloque de Cauce de su `.gitignore`. En embebido ese archivo es del
// producto y el molde no lo escribe (caso 513); en sidecar el molde lo copia una sola vez, en init, y sin esto lo que
// ignoró después no llegaba nunca (caso 555).
function ignoreInstance(root) {
  if (!['embedded', 'sidecar'].includes(O.mode(root))) return []
  const file = path.join(root, '.gitignore')
  const { added, skipped } = IB.add(file, IB.instanceLines(path.join(PROJECT_ROOT, 'template', 'gitignore')), root)
  if (added.length) console.log(`✓ ${file}: ${added.join(', ')} al bloque de Cauce`)
  for (const { line, tracked } of skipped) {
    console.log(`  ${line} no se agregó: ignoraría ${tracked.length} archivo(s) que el repositorio versiona `
      + `(${tracked.slice(0, 3).join(', ')}${tracked.length > 3 ? ', …' : ''}). Si alguno es local, ignoralo vos.`)
  }
  return added
}

function instanceVersion(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8')).cauceVersion || ''
  } catch { return '' }
}


// El rename de `teams/` a `flows/`, que ninguna instancia puede hacer sola. Mueve la carpeta y los dos
// archivos de cada recorrido propio; los del catálogo viajan en el paquete y no están acá. Si las dos
// carpetas existen no toca nada: alguien ya intervino y adivinar cuál manda sería peor que avisar.
function renameTeamsToFlows(root) {
  const before = path.join(root, 'teams')
  const after = path.join(root, 'flows')
  if (!fs.existsSync(before)) return []
  if (fs.existsSync(after)) return ['teams/ y flows/ conviven: movelo a mano, no adivino cuál manda']
  fs.renameSync(before, after)
  const moved = ['teams/ → flows/']
  for (const slug of fs.readdirSync(after)) {
    const dir = path.join(after, slug)
    if (!fs.statSync(dir).isDirectory()) continue
    for (const [from, to] of [['team.json', 'flow.json'], ['WORKFLOW.md', 'FLOW.md']]) {
      if (!fs.existsSync(path.join(dir, from))) continue
      fs.renameSync(path.join(dir, from), path.join(dir, to))
      moved.push(`flows/${slug}/${from} → ${to}`)
    }
  }
  return moved
}

// Lo que una versión agrega y es del proyecto: se crea si falta y no se pisa, salvo lo de `RENEWABLE` mientras tenga
// el texto que Cauce entregó (caso 711). `systemPaths` no lo incluye a propósito —lo reemplazaría en cada
// actualización, que es lo que un archivo del proyecto no debe sufrir— así que sin este paso no llega por ninguna
// vía, y la instancia queda leyendo una instrucción que apunta a un archivo que no tiene. Decide sin escribir, para
// que `--check` diga lo mismo que va a pasar.
function plannedAdditions(root) {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  const plan = []
  for (const relative of O.addedPaths()) {
    const target = path.join(root, relative)
    const origin = path.join(PROJECT_ROOT, O.sourceOf(relative))
    if (!fs.existsSync(origin)) continue
    let content = fs.readFileSync(origin, 'utf8')
    for (const [key, value] of Object.entries({
      '{{PROJECT_NAME}}': config.project || path.basename(root),
      '{{MODE}}': O.mode(root),
      '{{WORKSPACE_PATH}}': O.mode(root) === 'embedded' ? '.' : '..',
      ...RC.sinceValues(TODAY()),
    })) content = content.replaceAll(key, value)
    let kind = 'added'
    if (fs.existsSync(target)) {
      const known = O.RENEWABLE[relative]
      const local = M.digest(target)
      // Sin CRLF: con `core.autocrlf` el disco cambia de bytes sin que nadie lo haya editado.
      const plain = M.digestText(fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n'))
      if (!known || plain === M.digestText(content)) continue
      const recorded = M.read(root)[relative]
      kind = known.includes(plain) || [local, plain].includes(recorded) ? 'renewed' : 'differing'
    }
    plan.push({ relative, target, content, kind })
  }
  return plan
}

function upgrade(dir, cli) {
  const root = path.resolve(dir || '.')
  if (!fs.existsSync(path.join(root, 'ops.config.json'))) {
    fail(`${root} no es una instancia de Cauce: falta ops.config.json.`, USAGE)
  }
  // Acá se fabrica Cauce: `upgrade` reemplazaría con las copias de `template/` los archivos que este
  // repositorio mantiene en la raíz —`AGENTS.md` entre ellos, que es donde vive esta misma regla—.
  if (O.mode(root) === 'toolkit') {
    fail(`${root} es el toolkit: acá se edita Cauce, no se lo actualiza.`, USAGE)
  }
  // Antes que nada, y antes de los controles: `teams/` pasó a llamarse `flows/`, y los controles que
  // siguen miran las rutas nuevas. Sin esto `upgrade` copiaría `flows/` al lado y dejaría los
  // recorridos propios de la empresa en una carpeta que el motor ya no mira —presentes en disco e
  // invisibles para el catálogo, que es la pérdida que no avisa—.
  for (const line of renameTeamsToFlows(root)) console.log(`↳ ${line}`)

  const dry = cli.has('--check')
  const force = cli.has('--force')
  const from = instanceVersion(root)
  const to = require(path.join(PROJECT_ROOT, 'package.json')).version
  const system = O.systemPaths(root)
  const changed = O.localChanges(root)
  const colliding = O.collisions(root)
  const overrides = O.overrides(root)

  // El código de salida lo aplica acá y no adentro: `--check` mira y cuenta, y quien decide qué hacer
  // con lo que vio es el comando. Escondido en la función que informa, el corte del flujo no se ve.
  if (dry) {
    for (const file of colliding) console.log(`  choca con uno tuyo: ${file}`)
    for (const { relative, kind } of plannedAdditions(root)) {
      if (kind === 'renewed') console.log(`  se renovaría ${relative}: es una entrega anterior, sin editar`)
      if (kind === 'differing') console.log(`  ${relative}: tiene cambios tuyos y no recibiría lo nuevo`)
    }
    const code = previewUpgrade({ root, from, to, changed }) || (colliding.length ? 1 : 0)
    // Al final, porque desde una versión vieja la salida pasa de mil líneas; y sin cambio de versión no hay qué avisar.
    const held = from !== to && inFlight(root, false)
    if (held) console.log(`\n${held}`)
    // `exitCode` y no `exit`: con stdout en una tubería, `exit` corta lo que falta escribir, que es este aviso.
    if (code) process.exitCode = code
    return
  }

  // Antes de retirar nada, comprobar que no se lleve puesto aprendizaje acumulado.
  const rescue = O.retiredWithLearning(root)
  if (rescue.length && !force) {
    for (const file of rescue) console.error(`✗ ${file}`)
    fail(
      `\n${rescue.length} archivo(s) de aprendizaje quedaron en una ruta que Cauce ya no mantiene.\n\n` +
      'Movelos a un cargo propio en agents/roles/<slug>/learning/ y repetí, o descartalos con --force.',
      REFUSED,
    )
  }

  // Lo que el 001 protege es que una edición local no se pierda, y abortar la corrida entera era una
  // forma cara de conseguirlo: dejaba a quien adoptó Cauce sobre un proceso propio eligiendo entre no
  // actualizar nunca y descartar su corpus. Se conserva archivo por archivo y se actualiza el resto,
  // que es donde viven las reglas que los agentes leen.
  //
  // El aviso sale en **cada** corrida y no sólo la primera: una instancia con medio molde congelado y
  // sin enterarse es el otro modo de fallo, y es silencioso.
  const keptFiles = force ? new Set() : new Set(changed)
  if (keptFiles.size) {
    for (const file of keptFiles) console.log(`= conservado ${file} (editado localmente)`)
    console.log(`\n${keptFiles.size} archivo(s) del molde quedan congelados por tu edición.`)
    console.log(`${adviceFor([...keptFiles])}\n`)
    console.log('Para tomar la versión nueva y descartar la tuya, repetí con --force.\n')
  }
  // Un archivo propio que se llama como uno que el paquete empieza a traer (caso 110): se conserva y se
  // dice, igual que una edición local, y `--force` lo reemplaza diciéndolo.
  const collisions = new Set(force ? [] : colliding)
  for (const file of collisions) {
    console.log(`= conservado ${file}: ya existía y Cauce no lo entregó, así que el del paquete no se `
      + 'instaló. Renombrá el tuyo y repetí, o repetí con --force para reemplazarlo.')
  }
  if (force) {
    for (const file of colliding) console.log(`− reemplazado ${file}, que era tuyo y se llamaba como uno del paquete`)
  }

  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  const plan = plannedAdditions(root)
  const added = plan.filter((one) => one.kind === 'added').map((one) => one.relative)
  const renewed = plan.filter((one) => one.kind === 'renewed').map((one) => one.relative)
  const differing = plan.filter((one) => one.kind === 'differing').map((one) => one.relative)
  for (const { target, content, kind } of plan.filter((one) => one.kind !== 'differing')) {
    F.assertNoSymlinkPath(root, target)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    F.atomicWrite(target, content)
  }

  // Qué bloque de runner se lleva puesto el reemplazo. `AGENTS.md` es del toolkit y se reemplaza
  // entero, con el bloque que `automation install` dejó adentro: la instancia lo recupera reinstalando
  // —el recordatorio de abajo ya lo pide— pero sin decir esto ese recordatorio no tiene causa visible,
  // y quien mire su archivo ve el bloque desaparecido sin explicación.
  const droppedBlocks = []
  for (const runner of [...new Set(Object.keys(M.readRunners(root)).map((key) => key.split('/')[0]))]) {
    // Sólo los archivos sueltos: `system` trae también colecciones, y un bloque de runner vive en un
    // archivo de instrucciones —hoy `AGENTS.md`—, nunca dentro de un directorio del sistema.
    for (const relative of O.SYSTEM_FILES) {
      const file = path.join(root, relative)
      // El que se conserva por editado se queda con su bloque: avisar que se lo llevó era falso (caso 546).
      if (keptFiles.has(relative) || !fs.existsSync(file) || !fs.statSync(file).isFile()) continue
      if (fs.readFileSync(file, 'utf8').includes(A.blockStart(runner))) droppedBlocks.push({ runner, relative })
    }
  }

  const keep = (file) => {
    const relative = path.relative(root, file).replace(/\\/g, '/')
    return keptFiles.has(relative) || collisions.has(relative)
  }
  for (const relative of [...system, ...O.RUNTIME_PATHS]) {
    const origin = path.join(PROJECT_ROOT, O.sourceOf(relative))
    if (!fs.existsSync(origin)) continue
    const target = path.join(root, relative)
    if (keptFiles.has(relative)) continue
    // Sobrescribe lo que trae el paquete y deja intacto lo demás: un guard propio de la empresa,
    // o un adaptador de runner que el toolkit no conoce, sobreviven a la actualización.
    if (fs.statSync(origin).isDirectory()) copyRuntime(origin, target, false, root, [], keep)
    else {
      F.assertNoSymlinkPath(root, target)
      F.atomicWrite(target, fs.readFileSync(origin, 'utf8'))
      // El modo también viene del paquete: `tools/ops.js` tiene shebang y sin esto cada upgrade lo
      // dejaba sin permiso de ejecución, con el cambio de modo apareciendo en el diff de la empresa.
      fs.chmodSync(target, fs.statSync(origin).mode & 0o777)
    }
  }

  // Retirar lo que el toolkit ya no distribuye, después de haber actualizado lo que sí.
  const retired = []
  const pending = []
  for (const relative of O.RETIRED) {
    const target = path.join(root, relative)
    if (!fs.existsSync(target)) continue
    F.assertNoSymlinkPath(root, target)
    // Retirar una ruta no vuelve al toolkit dueño de lo que hay adentro. En las dos que un proyecto
    // también usa para lo suyo, borrar el directorio entero se llevaba puesto contenido que nadie
    // había entregado —un `autobuild.js` propio, los workflows de una empresa— sin confirmación y sin
    // vuelta atrás. Se conserva y se nombra; `--force` es la salida, igual que para una edición local.
    const leftover = O.RETIRED_SHARED.includes(relative) && fs.statSync(target).isDirectory()
      ? O.treeFiles(target)
      : []
    if (leftover.length && !force) { pending.push({ relative, files: leftover }); continue }
    fs.rmSync(target, { recursive: true, force: true })
    retired.push(relative)
  }

  // Dejar registrado lo que se entregó, para poder distinguir después una edición local de una
  // mejora del toolkit.
  let record = M.read(root)
  // Lo que el toolkit entregó la última vez, antes de re-registrar. Un archivo conservado tiene que
  // conservar **ese** digest: registrar el de disco lo volvería idéntico a lo entregado, dejaría de
  // detectarse como editado y la corrida siguiente lo pisaría sin decir nada. Es el 001 de vuelta por
  // la puerta de atrás, y no se ve mirando el archivo — se ve dos upgrades después.
  const delivered = { ...record }
  for (const relative of O.trackedPaths()) {
    if (fs.existsSync(path.join(root, relative))) {
      record = M.record(root, relative, O.deliveredFiles(root, relative), record)
    }
  }
  // Migración: una versión anterior pudo haber registrado un guard propio —qué cuenta, en `deliveredFiles`—.
  // Se olvida acá. Y un choque que se conservó no se registra, para que la corrida siguiente lo vuelva a ver.
  for (const relative of O.RUNTIME_PATHS) {
    const shipped = O.shippedFiles(relative)
    for (const key of Object.keys(record)) {
      if (key.startsWith(`${relative}/`) && !shipped.has(key.slice(relative.length + 1))) delete record[key]
    }
  }
  // Lo renovable que difiere se queda con la huella que tenía, por lo mismo que lo conservado (`delivered`, arriba).
  const renewable = Object.keys(O.RENEWABLE).filter((one) => !differing.includes(one))
  record = M.recordPaths(root, [...O.SYSTEM_FILES, ...renewable], record)
  for (const file of keptFiles) if (delivered[file]) record[file] = delivered[file]
  for (const file of collisions) delete record[file]
  // El registro de forks se poda igual que el de archivos: un cargo devuelto al catálogo deja su
  // entrada, y una entrada sin copia sólo puede producir avisos sobre algo que no está.
  const kept = Object.fromEntries(Object.entries(M.readForks(root)).filter(
    ([slug, record]) => fs.existsSync(path.join(root, 'agents', (record || {}).type || 'roles', slug)),
  ))
  M.write(root, M.prune(root, record), null, kept)

  config.cauceVersion = to
  F.atomicWriteJson(path.join(root, 'ops.config.json'), config)
  ignoreInstance(root)
  // Acá es donde las tres versiones se saben a la vez, así que es donde pueden quedar diciendo lo mismo.
  const pinned = pinEngine(root, to)

  // El informe recibe qué pasó y no una condición de la que deducirlo: `changed` es «lo que estaba
  // editado», y sin `--force` eso se conserva. Deducirlo hizo que 0.67.0 afirmara diecinueve descartes
  // que no ocurrieron (caso 048).
  reportUpgrade({
    root, from, to, system, retired, added, renewed, differing, overrides, pinned, droppedBlocks,
    discarded: force ? changed : [], keptFiles: [...keptFiles], pending,
  })
  const held = from !== to && inFlight(root, true)
  if (held) console.log(`\n${held}`)
}

module.exports = { copyTemplate, scaffold, providerNames, upgrade, ignoreInstance, PROJECT_ROOT }
