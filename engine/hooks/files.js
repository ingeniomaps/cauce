'use strict'

// Los guards que juzgan lo que está por escribirse: un secreto, un archivo generado, una prueba que se
// apaga, el motor de la dependencia. Todos leen el contenido entrante y no el disco —lo que ya estaba no
// lo escribió este cambio— y son el grupo `pre-files` del registro, junto con `migrations.js`.

const fs = require('node:fs')
const os = require('node:os')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const {
  patchOf, filesOf, contentOf, cwdOf, block, configOf, opsRoot,
  writableRoots, outsideRoots, DECLARE_IT, runnerScratch, treeZone,
} = require('./input')
const { claudeHome } = require('../core/claude-home')
const { landing, under } = require('../core/files')
const { patchMoves } = require('../core/migrations')
const { addEngine } = require('../core/package-manager')
const { beyond, reached, real, refusal, inTemp } = require('./boundary')
const AP = require('./approval')
const CHAT = require('./chat')
const { unrecordedNote } = require('./unrecorded')
const { selfApproval } = require('./self-approval')
const { readWip, readWips } = require('../planning/parser')
const { runner } = require('../planning/claims')
const { hasTasks } = require('../planning/state')
const { TEMPLATE_PREFIXES } = require('../core/ownership')
const LT = require('../core/line-trees')
const LS = require('./line-scope')
const GI = require('./git-internals')
const { instanceTreeOf, resolved } = require('./instance-tree')

// Si la ruta que este guard está por bloquear está aprobada, no hay nada que decir. Es la salida
// angosta: vale para esa ruta y para ninguna otra, a diferencia de la variable, que apaga el guard hasta
// que cierre la sesión. Se coteja resuelta, y el bloqueo la ofrece igual, para que la línea sea una sola.
const approved = (input, file, asked) => !AP.pending(opsRoot(input), [AP.at(input, file)], input, asked).length
const confirmed = (input, file) => approved(input, file, CHAT.confirmedOnly)

// Qué archivo es una credencial, para los dos guards que la cuidan: `secrets`, que frena escribirla, y
// `secrets-read`, que frena leerla. Devuelve el motivo, o vacío.
function credential(input, raw) {
  const base = path.basename(raw)
  // El sufijo va tras un punto o un guion: `.env.local-template` es la misma plantilla que `.env.local.template`.
  if (/^(?:\.env|\.env\..+)$/.test(base) && !/[.-](?:example|sample|template|schema|dist|tpl)$/.test(base)) {
    return 'parece contener secretos. Edita una plantilla o registra una acción humana.'
  }
  if (/^(?:accesos\.md|credenciales.*|credentials.*\.json|.*service-account.*\.json|.*\.(?:pem|key))$/i.test(base)) {
    return 'parece un archivo de credenciales en texto plano.'
  }
  // Nombres de credencial que la herramienta escribe sola y que la lista anterior no cubría:
  // `.npmrc` guarda el token de publicación, `.netrc` el de cualquier host, `id_rsa` y sus tres
  // hermanas una clave privada de SSH, y `credentials` las de AWS. Los cuatro son estándar, no
  // exóticos — y las claves SSH van por nombre de algoritmo, no por prefijo.
  //
  // Esto tapa un caso conocido; no vuelve completo al guard. La forma de decidir sigue siendo el
  // nombre del archivo, así que otro formato pasa igual — ver «Qué son y qué no son» en el README.
  if (/^(?:\.npmrc|\.netrc|_netrc|\.pypirc|\.dockercfg|id_(?:rsa|dsa|ecdsa|ed25519)|credentials)$/i.test(base)) {
    return 'es un archivo de credenciales que su herramienta mantiene. No lo edites a mano.'
  }
  // Lo que ningún nombre delata: una identidad de máquina que el 088 declara puede llamarse
  // `local-dev.env` (caso 092). Se lee sólo si la declaración existe, para no cargarla en cada hook.
  const root = opsRoot(input)
  if (!root || !fs.existsSync(path.join(root, 'organization', 'secrets.json'))) return ''
  // Con `~` expandida: así la declara el molde y así la nombra quien la lee (caso 342).
  const named = raw.replace(/^~(?=$|\/)/, os.homedir())
  return require('../secrets').identityFiles(root).includes(path.resolve(cwdOf(input), named))
    ? 'es una identidad declarada en organization/secrets.json: la carga una persona.'
    : ''
}

// Escribir una credencial se autoriza igual que leerla. `secrets-read` consulta la aprobación desde 0.80.0
// y éste frenaba sin ofrecer nada, así que la misma persona podía aprobar leer su `.env` y no podía aprobar
// escribirlo. La asimetría no la decidió nadie (caso 117).
function secrets(input) {
  for (const file of filesOf(input)) {
    const reason = credential(input, file)
    if (!reason || confirmed(input, file)) continue
    block(`${file} ${reason}\n${AP.HOW(null, [AP.at(input, file)], input)}`)
  }
}

// Leer una credencial la deja en el contexto de la sesión, y de ahí en los transcripts. Corre en su propio
// grupo porque los guards de escritura frenarían leer fuera de las raíces o con el WIP vacío.
// Un comodín también nombra: `rg -g '.env*'`, el `glob` del Grep de Claude o el `include_pattern` del
// `grep_search` de Gemini recorren la carpeta buscando justo eso, y así leyeron el `.env` dos agentes en
// sesiones reales (caso 104). Se prueba el nombre con el comodín vacío y con un carácter en su lugar: el vacío
// solo dejaba `.env.*` en `.env.`, que no es credencial, y el glob leía todos los `.env.<algo>` (caso 577).
const patternNames = (token) => (/[*?]/.test(token)
  ? [token.replace(/[*?]/g, ''), token.replace(/[*?]/g, 'x')] : [token]).filter(Boolean)

function secretsRead(input) {
  if (process.env.OPS_SECRETS_READ_OVERRIDE === '1') return
  for (const file of credentialsOpened(input)) {
    if (!AP.readPending(opsRoot(input), [AP.at(input, file)], input).length) continue
    block(`${file} es una credencial: leerla la deja en el contexto de la sesión. Si hace falta un valor, `
      + `pedíselo a una persona.\n${AP.HOW('OPS_SECRETS_READ_OVERRIDE', [AP.at(input, file)], input, undefined,
        { durable: true, reading: true })}`)
  }
}

// Las rutas y los patrones de la herramienta de lectura que nombran una credencial.
function credentialsOpened(input) {
  const fields = input.tool_input || {}
  const patterns = [fields.glob, fields.include_pattern].filter((one) => typeof one === 'string')
  return [...filesOf(input), ...patterns].filter((file) => patternNames(file).some((name) => credential(input, name)))
}

function integrationSnapshot(input) {
  for (const raw of filesOf(input)) {
    const file = raw.replace(/\\/g, '/')
    if (!/(?:^|\/)integrations\/[^/]+\/staging\/(?:.+\/remote\.json|sync-state\.json)$/.test(file)) continue
    if (approved(input, raw)) continue
    block(`${file} pertenece al sincronizador. Cura draft.md; no edites snapshots a mano.\n`
      + AP.HOW(null, [AP.at(input, raw)], input, undefined, { fixable: true }))
  }
}

function generated(input) {
  for (const raw of filesOf(input)) {
    const file = raw.replace(/\\/g, '/')
    const base = path.basename(file)
    if (!/(?:^|[._-])generated\.[^.]+$/i.test(base) && !/(?:^|[._-])gen\.(?:go|ts|js|py)$/i.test(base)) continue
    if (approved(input, raw)) continue
    block(`${file} parece código generado. Modifica su fuente y ejecuta el generador; no lo edites a mano.\n`
      + AP.HOW(null, [AP.at(input, raw)], input, undefined, { fixable: true }))
  }
}

// Las dos formas de que una prueba deje de juzgar sin que nadie lo note: apagarla o borrarla. Ninguna
// sale roja —el runner informa una suite verde más corta—, así que el verde pasa de decir «el
// comportamiento está» a decir «nadie lo miró», y `verify` tampoco lo ve porque también lee exit codes.
// Lo que se inspecciona es el contenido entrante, no el archivo: una marca que ya estaba no la apagó
// este cambio.
const TEST_OFF = [
  [/\b(?:describe|context|it|test|suite)\s*\.\s*(?:skip|only|todo)\b/, 'skip/only'],
  [/\b[xf](?:it|test|describe|context)\s*[("'`]/, 'xit/fit'],
  [/\bt\.Skip(?:Now)?\s*\(/, 't.Skip'],
  // Las formas de node:test, por la opción o por el contexto, y la de mocha por `this`. `skip: false` no apaga nada.
  [/[{,]\s*(?:skip|todo)\s*:\s*(?!false\b)[^\s,}]/, '{ skip | todo }'],
  [/\b(?:t|this)\.(?:skip|todo)\s*\(/, 't.skip'],
  [/@pytest\.mark\.(?:skip|skipif|xfail)\b/, 'pytest.mark.skip'],
  [/@unittest\.skip/, 'unittest.skip'],
  [/@(?:Ignore|Disabled)\b/, 'Ignore/Disabled'],
  [/#\[ignore\]/, 'ignore'],
]

// Qué cuenta como prueba por el nombre, medido sobre repositorios reales (caso 369): los infijos `.cy.` y
// `.e2e.` y las extensiones de módulo no traían un solo archivo que no fuera una prueba. La forma con guion
// —`load-test.js`, `*.fake-spec.ts`— sí, y queda afuera; el sufijo `Test` de Java o C# no se midió y no entra
// hasta que una instancia con esos lenguajes lo pida.
function isTestFile(raw) {
  const file = raw.replace(/\\/g, '/')
  const base = path.basename(file)
  return /(?:^|\/)(?:tests?|specs?|__tests__)\//i.test(file)
    || /\.(?:test|spec|cy|e2e)\.(?:[cm][jt]s|[jt]sx?)$/i.test(base)
    || /_(?:test|spec)\.(?:go|py|rb|ts|js|jsx|tsx|rs|exs?)$/i.test(base)
    || /^test_.+\.py$/i.test(base)
}

function testEvidence(input) {
  if (process.env.OPS_TEST_EVIDENCE_OVERRIDE === '1') return
  const why = 'Una prueba apagada no falla y una suite sin ella sale verde igual: el verde deja de ' +
    'decir que el comportamiento está y pasa a decir que nadie lo miró.\n' +
    'Si la aserción está mal, corregila; si el comportamiento cambió, cambialo junto con la prueba que ' +
    'lo fija. Si tiene que quedar afuera igual —flake conocido, entorno que acá no existe—, es una ' +
    'decisión con dueño.\n'
  const how = (file) => AP.HOW('OPS_TEST_EVIDENCE_OVERRIDE', [AP.at(input, file)], input)
  for (const match of patchOf(input).matchAll(/^\*\*\* Delete File:[ \t]*(.+)$/gm)) {
    const removed = match[1].trim()
    if (isTestFile(removed) && !confirmed(input, removed)) block(`${removed} borra una prueba.\n${why}${how(removed)}`)
  }
  // Renombrarla a un nombre que ya no es de prueba la saca de la suite igual que borrarla (caso 367). Qué es
  // una prueba lo decide `isTestFile`, como para el borrado, y nada más: afinar la regla sólo para el renombrado
  // —otras extensiones, nombres que no corren, lo que lo es sólo por su carpeta— frenó cosas legítimas o dejó
  // pasar otras en cada intento. Lo que `isTestFile` no conoce se arregla ahí, para los dos.
  for (const { from, to } of patchMoves(patchOf(input))) {
    if (!isTestFile(from) || isTestFile(to) || confirmed(input, from)) continue
    block(`${from} borra una prueba: renombrada a ${to} deja de serlo.\n${why}${how(from)}`)
  }
  // Escribir una prueba vacía encima de la que había la borra igual que `rm`, y por el camino de escribir.
  if ((input.tool_input || {}).content === '') {
    for (const raw of filesOf(input)) {
      const file = path.resolve(cwdOf(input), raw)
      if (!isTestFile(raw) || confirmed(input, raw) || !fs.existsSync(file) || !fs.statSync(file).size) continue
      block(`${raw} borra una prueba: escribirla vacía la saca de la suite.\n${why}${how(raw)}`)
    }
  }
  const content = contentOf(input)
  if (!content) return
  for (const raw of filesOf(input)) {
    if (!isTestFile(raw) || confirmed(input, raw)) continue
    for (const [marker, label] of TEST_OFF) {
      if (marker.test(content)) block(`${raw} apaga una prueba con ${label}.\n${why}${how(raw)}`)
    }
  }
}

// Lo que la instancia recibe del molde, más los cargos que forkeó. `plan-first` no lo juzga, y no es una
// concesión: el plan se escribe en `planning/`, así que exigirlo ahí sería un candado cuya llave está
// adentro. Los recorridos que no pasan por la máquina de tareas escriben en las otras raíces —`onboard`
// en `organization/`, una evaluación en `agents/`, el sincronizador en `integrations/`— y tampoco tienen
// un WIP que mostrar. Sale de `ownership` para que una raíz nueva del molde quede exenta sola; `agents/`
// se suma acá porque no viene del molde, la escribe `fork` en la instancia.
const OPS_OWNED = [...TEMPLATE_PREFIXES, 'agents/']

function opsOwned(root, file) {
  const relative = path.relative(root, file).replace(/\\/g, '/')
  if (!relative || relative.startsWith('../') || path.isAbsolute(relative)) return false
  return OPS_OWNED.some((prefix) => relative.startsWith(prefix))
}

// El árbol de tareas es planificación: en sidecar cuelga de la raíz `..` y sin esto contaba como producto (caso 626).
// Se exime lo escrito en él que cae en él; lo que sale por un enlace se juzga donde cae, también en embebido.
const writtenInTree = (zone, file) => Boolean(zone) && (under(zone.dir, file) || under(zone.named, file))

// Producto es el código de una raíz declarada, y la instancia sidecar no lo es aunque viva dentro de una:
// `init` escribe `..` como raíz en sidecar, así que la carpeta de la instancia cae adentro. En embedded la
// raíz de ops **es** una raíz de producto, y ahí sólo se exime lo que la instancia posee. Lo que queda
// fuera de toda raíz tampoco es producto: el límite de raíces ya lo juzgó, y si pasó es porque el proyecto
// lo declaró en `writableOutsideRoots` (casos 089 y 090).
//
// `ops.config.json` se exime por nombre porque es la llave del límite de raíces: su mensaje manda a
// editarlo, y frenar esa edición era el candado de arriba con otra forma.
const INSTANCE_CONFIG = 'ops.config.json'

// `lands` sale de la ruta tal como llegó, con `landing`: `path.resolve` aplica un `..` antes que el enlace que lo
// precede, y el disco al revés. Donde cae se compara contra las raíces reales, porque `lands` ya no pasa por ningún
// enlace: ni el de la raíz de ops ni el de una raíz declarada.
function isProduct(root, file, zone = null, lands = file, resolveRoot = (dir) => dir) {
  if (opsOwned(root, file) || file === path.join(root, INSTANCE_CONFIG)) return false
  if (writtenInTree(zone, file)) {
    return !under(zone.dir, lands) && isProduct(real(root), lands, null, lands, real)
  }
  if (lineAt(root, file)) return true
  // La instancia en otro árbol responde como en el principal (caso 465). Va después de `lineAt`: en embedded, el árbol
  // de una línea también comparte el repositorio.
  const tree = instanceTreeOf(root, file)
  if (tree && (opsOwned(tree, resolved(file)) || resolved(file) === path.join(tree, INSTANCE_CONFIG))) return false
  const declared = configOf(root).workspaceRoots
  const roots = (Array.isArray(declared) ? declared : [])
    .filter((entry) => entry && typeof entry.path === 'string')
    .map((entry) => resolveRoot(path.resolve(root, entry.path)))
  // Sin raíces legibles no hay contra qué comparar, y se juzga como antes: frenar de más.
  if (!roots.length) return true
  if (outsideRoots(file, roots)) return false
  return outsideRoots(file, [root]) || roots.includes(root)
}

// R1 y el paso 7 del protocolo piden el plan antes del primer cambio, y hasta acá nadie lo comprobaba:
// tocar el archivo primero y redactar después la aceptación que lo justifica sale igual de verde que
// hacerlo al revés, y se lee igual en DONE. Lo que se exige es lo mínimo que separa un plan de una
// intención —WIP activo con al menos un paso escrito—, no que el paso sea bueno; eso lo mira Critique.
//
// El conteo sale del mismo parser que `check` y `context`, así que lo que el guard llama plan es lo que
// el resto del motor llama plan. Un WIP con frontmatter y sin pasos es el estado intermedio que esto
// vigila: la tarea ya está nombrada y el plan todavía no existe.
// El plan escrito con el id de la instancia, para quien no declaró el suyo. Un recorrido corre `ops` desde
// la instancia, así que su WIP queda bajo el id de ese repositorio; el guard corre donde esté parada la
// sesión —la carpeta que contiene a la instancia, o el repositorio del producto— y deducía otro. En
// sidecar eso frenaba la primera edición de Build en toda sesión que no hubiera montado un árbol por
// tarea: una corrida real paró ahí con el plan aprobado y escrito, después de once agentes (caso 260).
//
// No afloja lo que fija «el plan de un runner no le sirve a otro»: con `CAUCE_RUNNER` el id es explícito —con la
// línea de la sesión, si lleva una— y se respeta, y eso es lo que tiene cada agente que trabaja en su árbol. Sin la
// variable, `ops` ya le da a toda la sesión el id de la instancia; acá el guard deja de contestar distinto que él.
function instancePlan(root, planning) {
  if (process.env.CAUCE_RUNNER) return null
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' })
  return readWip(planning, top.status === 0 ? top.stdout.trim() : root)
}

// La línea en cuyo árbol cae un archivo (caso 394), por la ruta y no por la línea que la sesión dice llevar
// (`line-scope`): el plan que cuenta es el de la línea dueña del árbol.
const lineAt = (root, file) => LT.trees(root).find(({ tree }) => [tree, landing(path.sep, tree)]
  .some((one) => !path.relative(one, file).startsWith('..')))

// El plan de esa línea. Su sesión corre `ops` con `--line`, así que su WIP queda bajo el id de la instancia con
// la línea, y el guard deducía el de la principal: la primera edición de cada tarea de una línea se frenaba
// con el plan escrito. Con `CAUCE_RUNNER` no se deduce por la ruta: el id es el declarado, con la línea que la sesión
// dijo llevar, y lo lee la primera búsqueda de `planFirst`.
function linePlan(root, planning, file) {
  const hit = !process.env.CAUCE_RUNNER && lineAt(root, file)
  if (!hit) return null
  return readWip(planning, runner(hit.line, root))
}

function planFirst(input) {
  if (process.env.OPS_PLAN_FIRST_OVERRIDE === '1') return
  // El plan lo exige el flujo, que es donde piensa el agente. Cuando la persona pide un cambio directo en
  // el chat la que decidió es ella, y frenarla para que escriba un plan o apruebe una ruta es limitarla en
  // lo que acaba de pedir (caso 098). Un subagente o un recorrido de Cauce no cuentan: `said` los descarta.
  if (CHAT.said(input)) return
  const root = opsRoot(input)
  if (!root) return
  const planning = path.join(root, 'planning')
  // Con la línea que la sesión dijo llevar: con `CAUCE_RUNNER` fijado para el proyecto, sin ella el guard leía el plan
  // de la principal y la línea editaba con un plan ajeno (caso 429).
  const wip = readWip(planning, runner(LS.lineOf(input, root), root))
  if (wip && wip.complete + wip.pending > 0) return
  const own = instancePlan(root, planning)
  if (own && own.complete + own.pending > 0) return
  // Una instancia recién creada no tiene de dónde sacar una tarea: `onboard` deja el roadmap vacío y
  // dice que alguien lo llene. Exigir el plan ahí es un candado delante de la puerta, y la salida que
  // enseña es apagar el guard en el entorno, que lo deja sin morder para siempre. Se pregunta recién
  // acá: en una instancia con trabajo el camino común sale por el WIP de arriba y no paga esta lectura.
  // Que el guard quede inerte lo dice `automation check`, porque una condición invisible es peor que
  // no tenerla.
  if (!hasTasks(planning)) return
  // No tener plan y no ver el propio piden cosas opuestas: escribirlo, o volver al id desde el que ya se
  // escribió. `runner()` sale del árbol donde corre el proceso, así que con una instancia al lado de dos
  // repositorios el mismo cambio cae de un lado o del otro según el directorio, y el mensaje mandaba a
  // escribir un plan que estaba a la vista (caso 152).
  //
  // Se lista recién acá, después de las dos salidas de arriba: quien tiene su plan sale por la primera y
  // no paga esta lectura, que es la misma razón por la que `hasTasks` se pregunta donde se pregunta.
  const foreign = readWips(planning).filter((one) => one.complete + one.pending > 0)
  const state = wip ? `WIP tiene la tarea ${wip.task} y ningún paso` : 'WIP está en IDLE'
  const why = foreign.length
    ? `hay plan escrito, pero bajo otro id: ${foreign.map((one) => `${one.runner} (${one.task})`).join(', ')}.\n`
      + 'Si ese plan es tuyo, volvé a su id con `export CAUCE_RUNNER=<id>` —`ops runners <planning>` los lista '
      + 'con su tarea y su avance— y repetí el cambio. Si vas a trabajar en paralelo, montá tu propio árbol '
      + 'con `ops worktree <planning> <tarea>`, que te devuelve el id hecho.\n'
    : `${state}, así que el plan todavía no está escrito.\n`
      + 'Escribí en tu planning/wip/<runner>.md la tarea y su plan aprobado —pasos numerados, cada uno con '
      + 'un estado verificable— y volvé al cambio. Si esto no es trabajo de una tarea, aprobá la ruta.\n'
  const zone = treeZone(input)
  for (const raw of filesOf(input)) {
    const file = path.resolve(cwdOf(input), raw)
    if (!isProduct(root, file, zone, landing(cwdOf(input), raw))) continue
    const lined = linePlan(root, planning, file)
    if (lined && lined.complete + lined.pending > 0) continue
    if (approved(input, raw)) continue
    // Con un plan a la vista no se ofrece ninguna de las dos salidas: aprobar la ruta escribe «esto no es
    // trabajo de una tarea», que ahí es falso, y anunciar la variable ofrece el permiso más ancho cuando
    // la acción correcta es angosta y concreta —el mismo criterio con que `HOW` decide no nombrarla—.
    const how = foreign.length
      ? AP.HOW(null, [], input, [])
      : AP.HOW('OPS_PLAN_FIRST_OVERRIDE', [AP.at(input, raw)], input, undefined, { fixable: true })
    block(`${raw} cambia el producto sin plan. ${why}${how}${unrecordedNote(input)}`)
  }
}

// Lo que el runner escribe para sí y no es del proyecto. Claude Code guarda el plan de su modo plan en `plans/` de su
// carpeta, `~/.claude` o `CLAUDE_CONFIG_DIR` (caso 572): sin esto el límite de escritura frenaba ese archivo, y en
// modo plan es lo único que el runner escribe (caso 269). Angosto a propósito: esa carpeta y un `.md`, no la carpeta
// entera, que guarda también la configuración y la memoria.
const runnerOwn = (file) => file.startsWith(path.join(claudeHome(), 'plans') + path.sep) && file.endsWith('.md')

function workspaceBoundary(input) {
  const allowed = writableRoots(input, filesOf(input).map((raw) => path.resolve(cwdOf(input), raw)))
  const deleted = new Set([...patchOf(input).matchAll(/^\*\*\* Delete File:[ \t]*(.+)$/gm)].map((one) => one[1].trim()))
  // El origen de un renombrado se borra: en el árbol, editar lo ajeno puede estar abierto y borrarlo no.
  const moves = patchOf(input).matchAll(/^\*\*\* Update File:[ \t]*(.+)\r?\n\*\*\* Move to:/gm)
  for (const one of moves) deleted.add(one[1].trim())
  const found = []
  const strayed = []
  const inner = []
  for (const raw of filesOf(input)) {
    const file = path.resolve(cwdOf(input), raw)
    if (runnerOwn(file)) continue
    const lands = landing(cwdOf(input), raw)
    if (!inTemp(lands) && GI.internal(lands)) inner.push(`${deleted.has(raw) ? 'borra' : 'escribe'} ${lands}`)
    // Lo mismo que en `shell-boundary`: la aprobación de la persona se juzga aunque no haya raíces.
    const own = selfApproval(input, file) || selfApproval(input, landing(cwdOf(input), raw))
    if (own) block(own)
    const out = allowed && !inTemp(lands) && beyond(input, cwdOf(input), raw, allowed, lands, deleted.has(raw))
    if (out) found.push({ verb: deleted.has(raw) ? 'borra' : 'escribe', out })
    const off = !out && LS.strayed(input, file, landing(cwdOf(input), raw))
    if (off) strayed.push(off)
  }
  const why = refusal(input, found, (all) => `${all.map(({ out }) => reached(out)).join(' y ')} `
    + (all.length > 1 ? 'están' : 'está'))
  // La copia de una mutación es lo que más llega acá, y R23 la quiere en un lugar desechable: se nombra el del runner
  // que corre, porque Gemini no deja usar el del sistema (caso 516).
  if (why) {
    const [own] = runnerScratch(input)
    block(`${why}\nUna copia desechable —una mutación, una sonda— va en el temporal `
      + `${own ? `de esta sesión, ${own}` : `del sistema, ${os.tmpdir()}`}, que este límite no frena.`)
  }
  const off = LS.refusal(input, strayed)
  if (off) block(off)
  const hooked = GI.refusal(input, inner)
  if (hooked) block(hooked)
}

// Hace falta un guard aparte porque `workspace-boundary` no lo cubre: `node_modules/` cae dentro de
// la raíz declarada, así que editar el motor le parece legítimo.
//
// Editarlo rompe dos veces: el próximo `npm install` borra el cambio sin avisar, y hasta entonces la
// empresa corre un motor que no coincide con la versión que declara —la clase de diferencia que
// aparece como un bug irreproducible—. En modo `toolkit` no aplica: ahí el motor es el producto.
function engineWrites(input) {
  const root = opsRoot(input)
  if (!root) return
  const config = configOf(root)
  if (config.mode === 'toolkit') return
  const pkg = path.join(root, 'node_modules', '@ingeniomaps', 'cauce')
  // Con pnpm y bun los archivos están en otra carpeta de `node_modules` y acá hay un enlace: el mismo archivo tiene dos
  // rutas. Un motor enlazado a un clon del toolkit cae fuera, y ahí editarlo es el trabajo.
  const stored = real(pkg)
  const places = stored.split(path.sep).includes('node_modules') ? [pkg, stored] : [pkg]
  for (const raw of filesOf(input)) {
    const file = path.resolve(cwdOf(input), raw)
    if (!places.some((place) => under(place, file))) continue
    if (approved(input, raw)) continue
    block(`${raw} pertenece al motor de Cauce, que llega como dependencia.\n` +
      'Un cambio acá lo borra el próximo install y mientras tanto corrés un motor que no coincide ' +
      'con la versión que declarás. Para traer una versión nueva son dos pasos —el motor y después ' +
      'las rutas del sistema de tu instancia—:\n' +
      `  ${addEngine(root)}\n` +
      '  node tools/ops.js upgrade\n' +
      'Y reportá el problema arriba. Lo que sí es tuyo son tus cargos, equipos e integraciones.')
  }
}

module.exports = {
  credential, credentialsOpened, patternNames, isTestFile,
  secrets, secretsRead, integrationSnapshot, generated, testEvidence, planFirst, workspaceBoundary,
  engineWrites,
}
