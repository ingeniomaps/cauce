'use strict'

// Frontera entre lo que actualiza el toolkit y lo que pertenece al proyecto.
// Es la fuente única: `check` reporta overrides contra esto y `upgrade` decide qué reemplaza.
//
// La regla es una carpeta, no un diff: nada fuera de esta declaración se toca jamás.

const fs = require('node:fs')
const path = require('node:path')

// El paquete que corre: contra él se decide qué del runtime es una entrega de Cauce (casos 100 y 110).
const PACKAGE_ROOT = path.resolve(__dirname, '..', '..')

// Archivos de los que el toolkit es único autor. Un proyecto que necesite cambiarlos no los
// edita: agrega una regla propia junto a las de `system/`, que sí sobrevive al upgrade.
const SYSTEM_FILES = [
  'planning/PROTOCOL.md',
  'planning/OPERATING.md',
  'planning/FLOW.md',
  'planning/METHODOLOGY.md',
  'planning/README.md',
  'planning/adr/000-template.md',
  'planning/adr/README.md',
  'planning/business-rules/000-template.md',
  'planning/business-rules/README.md',
  'planning/rules/README.md',
  'planning/claims/README.md',
  'planning/checkpoints/README.md',
  'planning/human/README.md',
  'planning/done/README.md',
  'planning/wip/README.md',
  'planning/roadmap/README.md',
  'planning/roadmap/epic-000-template.md',
  // La guía de entrega no tiene una línea de la empresa: describe el camino que Cauce recomienda, y lo
  // que el proyecto declara vive en `delivery/project.md`, que sí es suyo. Sin declararla, cada mejora
  // de la guía se quedaba en el molde: una instancia conservaba para siempre la versión del día que se
  // creó, y `upgrade` informaba «todo lo propio quedó intacto» sobre algo que nunca fue propio.
  'planning/delivery/README.md',
  'planning/delivery/branches.md',
  'planning/delivery/release.md',
  'planning/delivery/environments.md',
  'planning/delivery/flags.md',
  'planning/delivery/multi-repo.md',
  'planning/delivery/teamwork.md',
  'planning/delivery/tasks.md',
  'planning/delivery/autonomous.md',
  'organization/roles/README.md',
  'flows/000-template.md',
  'flows/README.md',
  'automatization/README.md',
  'automatization/AGENTS.md',
  'integrations/README.md',
  'integrations/AGENTS.md',
  'organization/README.md',
  // Las reglas que un agente obedece y los atajos que envuelven al CLI. Ninguno tiene una línea de la
  // empresa, y envejecidos mienten: el `AGENTS.md` de una instancia seguía describiendo carpetas que
  // `upgrade` había retirado, y el Makefile envuelve comandos que cambian.
  'AGENTS.md',
  'Makefile',
  // El shim no tiene una línea de la empresa —dice él mismo que no se edita— y es por donde entra
  // cada comando. Sin declararlo, envejecía para siempre en la instancia.
  'tools/ops.js',
]

// Colecciones mixtas: el toolkit posee `<dir>/system/`, el proyecto todo lo demás del directorio.
const SYSTEM_COLLECTIONS = [
  'planning/adr',
  'planning/business-rules',
  'planning/rules',
]

// Copias del runtime: el proyecto las recibe para poder ejecutar sin red, pero no las escribe.
// Se reemplazan enteras. Mientras no tengan su propio `system/`, una edición local se detecta y
// se reporta antes de pisarla, nunca después.
const RUNTIME_PATHS = [
  'automatization/hooks',
]

// Dentro del paquete, lo que una instancia recibe en su raíz vive bajo `template/`; el catálogo,
// los equipos y la automatización están en la raíz del paquete, y el motor en `engine/`.
const TEMPLATE_PREFIXES = [
  'planning/',
  'organization/',
  'integrations/',
  'flows/',
  'automatization/',
  'tools/',
]

// Archivos que la instancia recibe en su raíz y cuyo original vive en `template/`. Dos de ellos el
// paquete los tiene por duplicado —el propio del toolkit y el de la plantilla— y gana el de la
// plantilla, que es el que le habla a la instancia; `.gitattributes` existe sólo del lado del molde y
// entra por la misma puerta, porque sin esto `sourceOf` lo busca en la raíz del paquete y `upgrade` lo
// saltea en silencio.
const TEMPLATE_FILES = new Set(['AGENTS.md', 'Makefile', '.gitattributes'])

function sourceOf(relative) {
  if (TEMPLATE_FILES.has(relative)) return path.join('template', relative)
  // El runtime sale de la raíz del paquete aunque su prefijo sea de plantilla: `automatization/`
  // le entrega documentos a la instancia, pero los guards que ejecuta son los del toolkit.
  if (RUNTIME_PATHS.includes(relative)) return relative
  if (TEMPLATE_PREFIXES.some((prefix) => relative.startsWith(prefix))) {
    return path.join('template', relative)
  }
  return relative
}

// Una ruta cualquiera del paquete: primero la dependencia npm, después el propio repositorio del
// toolkit corriendo sobre sí mismo. La usan los adaptadores de runner, los workflows y el motor
// mismo: el motor los consume, el proyecto no los materializa.
//
// Dos caminos, no tres. La copia vendorizada en `.ops/` se retiró en 0.10.0 — ahorraba un
// `package.json` a cambio de 5 MB en la historia de la empresa y de no poder enterarse de una versión
// nueva, y Node hace falta igual en los dos casos.
//
// Y un tercero, que es el layout que produce el flujo documentado: `npm install @ingeniomaps/cauce` se
// corre en la carpeta de la empresa y `cauce init ops` deja la instancia adentro, así que el motor queda
// **arriba** de ella. Sin este candidato, `automation check` daba nueve errores sobre un motor instalado y
// el consejo mandaba a bajar una segunda copia un nivel más abajo (caso 158).
//
// Un nivel y no una búsqueda hacia arriba. Node sube hasta la raíz del disco y eso acá adivina: dentro de
// un monorepo con varios paquetes encontraría un motor de otra versión, y ese fallo es silencioso. Lo que
// se mira es la raíz que la instancia **declara** —la misma que `installRoot` usa para el runner—, así que
// un `<empresa>-ops` con su propio `node_modules` gana en el primer candidato y no cambia nada.
//
// Se lee acá y no se importa de `automation/runners`: ese módulo ya importa éste, y al revés se muerden.
//
// **Y esta cascada la repiten otros tres**, porque corren antes de poder cargar este módulo: el shim
// `automatization/hooks/run-hook.sh`, que lanza cada guard, el bridge
// `automatization/runners/antigravity/hook.js` y `automatization/hooks/tasks-sync.sh`, que lanza el sync de fin de
// sesión (caso 615). Los cuatro se cambian juntos o el motor se encuentra desde el CLI y no desde los hooks, que es
// medio arreglo y del lado que no se nota.
function declaredRoot(root) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
    if (config.mode === 'sidecar') return path.resolve(root, '..')
  } catch { /* sin configuración legible, sólo el propio */ }
  return ''
}

function packagePath(root, relative) {
  const above = declaredRoot(root)
  const candidates = [
    path.join(root, 'node_modules', '@ingeniomaps', 'cauce', relative),
    path.join(root, relative),
    ...(above ? [path.join(above, 'node_modules', '@ingeniomaps', 'cauce', relative)] : []),
  ]
  return candidates.find((candidate) => fs.existsSync(candidate)) || ''
}

// El modo declarado, o '' si no hay configuración. `toolkit` es este repositorio: acá se fabrica
// Cauce, así que los comandos que actualizan o instalan una instancia sólo pueden romper. Ausente e
// ilegible no son lo mismo —devolver '' ante un archivo roto dejaba correr contra el toolkit justo
// lo que reconocerlo impide—, así que lo segundo se levanta como error.
function mode(root) {
  const file = path.join(root, 'ops.config.json')
  if (!fs.existsSync(file)) return ''
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).mode || '' } catch (error) {
    throw new Error(`ops.config.json no se puede leer (${error.message}).`)
  }
}

// Dónde quedó el motor. El bridge de Antigravity, `run-hook.sh` y `tasks-sync.sh` repiten esta cascada a mano
// porque corren antes de poder cargar este módulo: si cambia acá, cambia en los tres.
function engineAt(root, relative = '') {
  return packagePath(root, relative ? path.join('engine', relative) : 'engine')
}

// Definiciones que consume el motor —cargos y equipos— y que por eso viajan con el paquete en vez
// de copiarse. Se reconocen por contener `system/`, que es el espacio del toolkit y no algo que un
// proyecto deba crear. Una sola implementación para las dos, o divergen.
function packageDir(root, name) {
  // La raíz declarada va también acá, y no sólo en `packagePath`. Las dos contestan dónde está el paquete
  // sobre la misma instancia y desde el 158 contestaban distinto: en el layout documentado —`npm install`
  // en la carpeta de la empresa y la instancia adentro— el motor se resolvía y el catálogo no, así que
  // `check` pasaba en verde y `agents list` devolvía una lista vacía con exit 0, indistinguible de «esta
  // instancia no tiene cargos». `evaluate` era peor: culpaba a un `SKILL.md` que falta (caso 171).
  const above = declaredRoot(root)
  const candidates = [
    path.join(root, 'node_modules', '@ingeniomaps', 'cauce', name),
    path.join(root, name),
    ...(above ? [path.join(above, 'node_modules', '@ingeniomaps', 'cauce', name)] : []),
  ]
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'system'))
    || fs.existsSync(path.join(dir, 'roles', 'system'))) || ''
}

// Identidad de una entrada dentro de una colección, para detectar que el proyecto sobrescribe
// algo del sistema. Las reglas y decisiones se identifican por su ID; el resto, por su nombre.
const ID_PATTERN = /^(?:BR-)?[A-Z][A-Z0-9]*-\d{3}/

function identity(name) {
  const base = name.replace(/\.md$/, '')
  const id = base.match(ID_PATTERN)
  return id ? id[0] : base
}

function entries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.name !== 'README.md' && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
  } catch { return [] }
}

function overrides(root) {
  const found = []
  for (const collection of SYSTEM_COLLECTIONS) {
    const dir = path.join(root, collection)
    const system = new Map()
    for (const name of entries(path.join(dir, 'system'))) system.set(identity(name), name)
    if (!system.size) continue
    for (const name of entries(dir)) {
      if (name === 'system' || name === '000-template.md') continue
      const key = identity(name)
      if (system.has(key)) found.push({ collection, id: key, project: name, system: system.get(key) })
    }
  }
  return found
}

// Las reglas que rigen una instancia, relativas a su raíz: cada `planning/rules/*.md` del proyecto y cada una de
// `system/` que el proyecto no sobrescribió. `overrides()` ya sabía cuál reemplaza a cuál y sólo servía para
// avisar; esto es lo que se entrega a quien trabaja (casos 099 y 105). Sólo el primer nivel, igual que `check`.
function effectiveRules(root) {
  const dir = path.join(root, 'planning', 'rules')
  const markdown = (sub) => {
    try {
      return fs.readdirSync(path.join(dir, sub), { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md'
          && !entry.name.startsWith('.'))
        .map((entry) => entry.name).sort()
    } catch { return [] }
  }
  const replaced = new Set(overrides(root).filter((one) => one.collection === 'planning/rules')
    .map((one) => one.system))
  // Lo que un override adopta del sistema, generado aparte (caso 545). Se nombra aunque falte en disco: así el bloque
  // de un runner que no lo tiene se lee viejo, y `check` avisa que hay que rehacerlo.
  const AD = require('../planning/adopted')
  const adopted = AD.declared(dir).filter((one) => one.system !== null)
    .map((one) => `planning/rules/${AD.DIR}/${one.name}`)
  return [
    ...markdown('system').filter((name) => !replaced.has(name)).map((name) => `planning/rules/system/${name}`),
    ...markdown('').map((name) => `planning/rules/${name}`),
    ...adopted,
  ]
}

// Rutas que el toolkit dejó de materializar. Sin esto una instancia arrastra para siempre lo que
// alguna versión suya copió: `upgrade` agrega y reemplaza, pero nunca quitaba nada.
// Cada archivo propio del molde, con cómo llega a una instancia que **ya existe**. `upgrade` sólo
// reemplaza lo del sistema y el runtime, así que un archivo del proyecto no llega por ninguna otra vía:
// o toda instancia lo tiene desde su `init` —`init`— o una versión lo agrega y hay que crearlo
// —`upgrade`—. Es el simétrico de `RETIRED`, que dice qué dejamos de distribuir.
//
// Se declara archivo por archivo en vez de copiar del molde todo lo que falte, y la diferencia importa:
// borrar un archivo del molde que no se usa es legítimo —`check` da verde sin él— y reponerlo en cada
// actualización sería la fricción recurrente que sacar `AGENTS.md` de las manos del proyecto vino a
// evitar. En disco «lo borré» y «nunca llegó» se ven igual, y para un archivo del proyecto no hay
// registro que los separe: el manifiesto anota lo que entrega el toolkit.
//
// La puerta compara estas claves contra el árbol del molde, así que agregar un archivo allá obliga a
// decidir acá. Una entrada pasa de `upgrade` a `init` cuando ninguna versión soportada puede no
// tenerlo; que se quede de más no rompe nada, porque el archivo ya está y se conserva.
const TEMPLATE_OWN = {
  // 0.100.0. Lo siembra `init` y es de la instancia, que le suma sus pasos (caso 231).
  '.github/workflows/ci.yml': 'init',
  // 0.125.0. Acompaña a ese CI, que fija sus acciones por SHA (caso 663).
  '.github/dependabot.yml': 'init',
  // 0.70.0. Le dice a git que los dos archivos que sólo crecen se concatenan en vez de
  // conflictuar, así que hace falta en la instancia que ya existe y no sólo en la nueva.
  '.gitattributes': 'upgrade',
  'README.md': 'init',
  'gitignore': 'init',
  'integrations/config.json': 'init',
  'integrations/jira/README.md': 'init',
  'integrations/jira/config.json': 'init',
  'integrations/jira/proposed/README.md': 'init',
  'integrations/jira/staging/.gitkeep': 'init',
  'integrations/jira/staging/README.md': 'init',
  'ops.config.json': 'init',
  'organization/company.md': 'init',
  'organization/domains.md': 'init',
  'organization/product.md': 'init',
  // 0.57.0. `AGENTS.md` lo nombra tres veces y se reemplaza en cada actualización, así que la instancia
  // que actualiza también lo necesita.
  'organization/workspace.md': 'upgrade',
  'planning/BACKLOG.md': 'init',
  'planning/HUMAN_ACTIONS.md': 'init',
  // 0.100.0. Explica la cola partida por hito (caso 212); la instancia que actualiza es la que más la necesita.
  'planning/backlog/README.md': 'upgrade',
  'planning/INBOX.md': 'init',
  // 0.100.0. Explica el INBOX por entrada (caso 216); los recorridos de la instancia que actualiza ya escriben ahí.
  'planning/inbox/README.md': 'upgrade',
  // 0.100.0. Cómo se prueba en la fase QA (caso 237); la instancia que actualiza corre la misma fase.
  'planning/QA.md': 'upgrade',
  // 0.100.0. El cierre de `autobuild` lo escribe y `check` lo valida, así que la instancia que actualiza lo
  // necesita igual que la nueva; el recorrido lo crea si falta, pero sin la explicación de sus estados.
  'planning/LESSONS.md': 'upgrade',
  // 0.69.0. El contrato nace con esta versión, así que ninguna instancia anterior lo tiene: por `init`
  // no llegaría nunca a la que ya existe, que es justo la que iba a usarlo.
  'planning/RECURRING.md': 'upgrade',
  'planning/delivery/project.md': 'init',
  'planning/done/.gitkeep': 'init',
  'planning/reports/README.md': 'init',
}

// Lo del proyecto que Cauce entrega con texto sólo suyo, y la huella de cada versión publicada que no es la del molde
// actual (caso 711). Mientras la instancia tenga una de ellas, o la que su manifiesto anotó, `upgrade` lo reemplaza:
// no lleva nada del proyecto. Si difiere, lo deja y avisa. Las huellas salen de los tags, no de memoria, porque una
// equivocada pisaría un archivo del proyecto; `upgrade-renew.test.js` las recalcula.
const RENEWABLE = {
  // El de 0.100.0 a 0.124.x.
  'planning/QA.md': ['93137fa53d836dbe'],
  // Los de 0.100.0 y 0.108.0; el segundo describía las líneas de trabajo de antes de 0.111.0 (caso 725).
  'planning/backlog/README.md': ['bb0d537393938d09', '299ccea13d6cbda7'],
  // Una sola versión publicada todavía: entra para que su primer cambio exija la huella de la anterior.
  'planning/inbox/README.md': [],
}

// Lo que `upgrade` crea si falta, derivado de la declaración de arriba para que no haya dos listas que
// puedan decir cosas distintas.
function addedPaths() {
  return Object.entries(TEMPLATE_OWN).filter(([, via]) => via === 'upgrade').map(([file]) => file)
}

const RETIRED = [
  'agents/roles/system',
  'flows/system',
  '.github/workflows/agent-learning.yml',
  'automatization/runners',
  'automatization/workflows',
  // Prometía ser el interruptor de los guards —«runner activo y gates requeridos», decía su README—
  // y no lo leía nadie. Quien corría `install claude` seguía viendo `"runner": "manual"`, y un cargo
  // que lo leyó dio por configurados unos gates que en realidad decide la configuración del runner.
  'automatization/config.json',
]

// Aprendizaje que quedó dentro de una ruta retirada. Es lo único ahí que no se puede reponer, así
// que se detecta antes de borrar nada: perderlo en silencio sería peor que dejar el directorio.
// De las rutas retiradas, las que un proyecto también usa para lo suyo. El resto de la lista vive bajo
// `system/` o es un archivo con nombre propio del toolkit, y ahí nadie más escribe; éstas dos se llaman
// como el concepto general, así que quien adoptó Cauce cuando se distribuían tiene los suyos justo ahí.
//
// El manifiesto no las puede desempatar: `trackedPaths()` nunca las registró, así que para el toolkit
// todo su contenido es igual de ajeno. Sin poder demostrar que lo entregó, no lo borra.
const RETIRED_SHARED = ['automatization/runners', 'automatization/workflows']

function retiredWithLearning(root) {
  const found = []
  for (const relative of RETIRED) {
    const dir = path.join(root, relative)
    if (!fs.existsSync(dir)) continue
    for (const file of treeFiles(dir)) {
      if (!/(^|\/)learning\/(reports|proposals)\//.test(file)) continue
      if (path.basename(file).startsWith('_')) continue
      found.push(`${relative}/${file}`)
    }
  }
  return found
}

// Rutas que `upgrade` reemplaza. Todo lo que no aparezca acá pertenece al proyecto.
// Los archivos sueltos se listan aunque todavía no existan en la instancia, así que uno nuevo del
// sistema llega en vez de esperar a que alguien lo cree a mano. Una colección no: entra sólo si su
// `system/` ya está, porque el que se lista es el directorio y no cada archivo de adentro.
function systemPaths(root) {
  const paths = [...SYSTEM_FILES]
  for (const collection of SYSTEM_COLLECTIONS) {
    const dir = path.join(root, collection, 'system')
    if (fs.existsSync(dir)) paths.push(`${collection}/system`)
  }
  return paths
}

function treeFiles(dir, prefix = '') {
  const found = []
  let list = []
  try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return found }
  for (const entry of list) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) found.push(...treeFiles(path.join(dir, entry.name), relative))
    else found.push(relative)
  }
  return found.sort()
}

function trackedPaths() {
  return [...RUNTIME_PATHS, ...SYSTEM_COLLECTIONS.map((collection) => `${collection}/system`)]
}

// Archivos que la empresa editó después de recibirlos. Se compara contra lo que Cauce entregó,
// no contra el paquete: si se comparara contra el paquete, cualquier mejora del toolkit se vería
// idéntica a una edición local y bloquearía la actualización.
function localChanges(root) {
  const manifest = require('./manifest')
  const changed = []
  for (const target of trackedPaths()) {
    const dir = path.join(root, target)
    if (!fs.existsSync(dir)) continue
    for (const file of manifest.edited(root, target, deliveredFiles(root, target))) changed.push(`${target}/${file}`)
  }
  // Los archivos sueltos del sistema entran por la misma puerta. Quedaban afuera, así que `upgrade`
  // los reemplazaba en silencio: un cargo escribió el índice de ADR que el propio README le pedía
  // actualizar, comprobó que se perdería, y prefirió no dejar una entrada condenada a desaparecer.
  changed.push(...manifest.editedPaths(root, SYSTEM_FILES))
  return changed
}

// Lo que el paquete que corre trae en una ruta del runtime. El resto de esa carpeta es de la empresa —un
// guard propio—, y no es una entrega: registrado, pasaba a «editado» en cuanto la empresa lo tocaba, y
// `upgrade --check` salía con 1 por algo que nunca fue de Cauce (caso 100).
function shippedFiles(relative) {
  return new Set(treeFiles(path.join(PACKAGE_ROOT, sourceOf(relative))))
}

// Lo que de una ruta rastreada cuenta como entregado: todo, salvo en el runtime, donde sólo lo que el
// paquete trae. Lo usan el registro de `init` y de `upgrade` y la detección de ediciones, que tienen que
// contar lo mismo.
function deliveredFiles(root, relative) {
  const files = treeFiles(path.join(root, relative))
  return RUNTIME_PATHS.includes(relative) ? files.filter((file) => shippedFiles(relative).has(file)) : files
}

// Lo que el paquete empieza a traer con un nombre que la instancia ya usaba para algo suyo: un guard propio
// que se llama como uno nuevo del toolkit (caso 110). Sin huella en el registro no cuenta como edición, así
// que copiar encima lo borraba sin decirlo.
//
// Sin registro para esa ruta la duda no se puede resolver —«sin huella» es tanto «es mío» como «lo entregó
// una versión vieja»—, así que se elige el lado del que se vuelve: se conserva y se avisa. Mirar sólo las
// instancias que ya tenían registro dejaba afuera justo a la que más perdía, la anterior al mecanismo, donde
// el primer `upgrade` pisaba el guard propio sin nombrarlo y después lo registraba como entregado por Cauce
// (caso 125). Equivocarse ahora cuesta un aviso de más; antes costaba un archivo que no vuelve.
function collisions(root) {
  const manifest = require('./manifest')
  const recorded = manifest.read(root)
  const found = []
  for (const relative of RUNTIME_PATHS) {
    for (const file of shippedFiles(relative)) {
      const local = path.join(root, relative, file)
      if (recorded[`${relative}/${file}`] || !fs.existsSync(local)) continue
      const shipped = path.join(PACKAGE_ROOT, sourceOf(relative), file)
      if (manifest.digest(local) !== manifest.digest(shipped)) found.push(`${relative}/${file}`)
    }
  }
  return found
}

module.exports = {
  RETIRED,
  collisions,
  deliveredFiles,
  effectiveRules,
  shippedFiles,
  RETIRED_SHARED,
  RENEWABLE,
  TEMPLATE_OWN,
  TEMPLATE_PREFIXES,
  addedPaths,
  trackedPaths,
  packageDir,
  RUNTIME_PATHS,
  retiredWithLearning,
  engineAt,
  packagePath,
  SYSTEM_COLLECTIONS,
  SYSTEM_FILES,
  localChanges,
  mode,
  overrides,
  sourceOf,
  systemPaths,
  treeFiles,
}
