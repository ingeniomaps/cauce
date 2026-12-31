#!/usr/bin/env node
'use strict'

// Antes que cualquier otro módulo: uno que use algo que un Node viejo no tiene fallaría al cargar, antes del control.
require('../core/node-floor').enforceNodeFloor()

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const A = require('../automation')
const { FLAGS, parse } = require('./args')
const { blockingOutput, fail, useRoot, USAGE, REFUSED } = require('./io')
const IN = require('./instance')
const PL = require('./planning')
const IH = require('./inbox-human')
const EVC = require('./evidence')
const LN = require('./lines')
const LJ = require('./lines-join')
const LE = require('./line-env')
const PR = require('./promote')
const CT = require('./contract')
const BN = require('./bench')
const VA = require('./validate')
const AR = require('./archive')
const CLM = require('./claims')
const GOV = require('./governed')
const WT = require('./worktree')
const CAT = require('./catalog')
const W = require('./wiring')
const BOOT = require('./bootstrap')
const PM = require('../core/package-manager')

// Dónde aterriza una instancia cuando nadie eligió: una carpeta propia junto al código.
const DEFAULT_TARGET = 'ops'

// Una carpeta que ya nombra al toolkit **es** la instancia; no hay una segunda adentro, y el código de
// la empresa vive al lado. Es la única regla, y de ella salen las dos decisiones que `init` toma sin
// que nadie las escriba: dónde aterriza y en qué modo.
function isInstanceDir(dir) {
  const base = path.basename(dir)
  return base === DEFAULT_TARGET || base.endsWith('-ops')
}

// Parada frecuente: el dev ya creó `acme-ops/` y corre `init` adentro. Sin esto la instancia caía en
// `acme-ops/ops/` y el proyecto quedaba llamándose «acme-ops».
function implicitTarget(cwd) {
  return isInstanceDir(cwd) ? '.' : DEFAULT_TARGET
}

// El nombre sale de la carpeta del proyecto, no de la que aloja la instancia: `ops/` y `acme-ops/`
// nombran al toolkit, y quien lee `project` en la configuración espera leer «acme».
function defaultName(root) {
  const base = path.basename(root)
  return base === DEFAULT_TARGET ? path.basename(path.dirname(root)) : base.replace(/-ops$/, '')
}

// El motor no se instala solo: el gestor de paquetes baja el paquete que `init` acaba de declarar, y sin él el
// shim, los cargos, los equipos y los adaptadores no se resuelven. Correrlo desde acá es lo que hace que
// una instalación sea un comando y no una lista.
//
// En Windows no alcanza con nombrarlo `npm.cmd`. Node documenta que un `.cmd` «no es ejecutable por sí
// solo» y nombra como salida lanzar cmd.exe con el comando de argumento —nodejs.org/api/child_process,
// consultado 2026-08-29—, que es lo que va acá. La otra salida obvia queda descartada: pasar `args`
// junto a la opción `shell` está deprecado en runtime (DEP0190, nodejs.org/api/deprecations).
//
// Documentado y no comprobado: acá no hay Windows, y ninguna prueba llega a esta línea porque el
// arranque recibe `install` inyectado.
function installWith(root, command) {
  const [manager, ...args] = command.split(' ')
  const result = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/c', manager, ...args], { cwd: root, stdio: 'inherit' })
    : spawnSync(manager, args, { cwd: root, stdio: 'inherit' })
  if (result.error) {
    console.error(`  no pude ejecutar ${manager} (${result.error.code || result.error.message}).`)
    return 1
  }
  if (result.status !== 0) return result.status || 1
  try { require.resolve('@ingeniomaps/cauce/package.json', { paths: [root] }) } catch {
    console.error('  la instalación terminó bien y el motor no quedó en node_modules, que es de donde se carga.'
      + (manager === 'yarn' ? ' Con Plug\'n\'Play no hay node_modules: poné "nodeLinker: node-modules" en .yarnrc.yml.'
        : ''))
    return 1
  }
  return 0
}

// Lo que quedó pendiente, y sólo eso: cuando la instalación corrió, `check` ya se ejecutó y repetirlo
// como sugerencia hace dudar de que haya pasado.
function initSteps(enter, result) {
  if (result.installed) return []
  const steps = [result.pending]
  if (result.runner !== BOOT.NO_RUNNER) {
    steps.push(`node tools/ops.js automation install . ${result.runner}`)
  }
  steps.push('node tools/ops.js check planning')
  return steps.map((step, index) => `  siguiente: ${index === 0 ? enter : ''}${step}`)
}

async function init(target, cli) {
  // Sin destino la instancia va a `ops/` y en modo sidecar, en vez de volcarse donde esté parado el
  // dev: un monorepo que recibe `planning/`, `flows/`, `organization/` y `AGENTS.md` en su primer
  // nivel deja de distinguir qué es suyo y qué llegó del toolkit. Es el layout que `automation
  // install` ya asume —el wiring del runner va al padre, donde se abre la herramienta—, así que lo
  // único que faltaba era que fuera lo que pasa cuando no se elige nada.
  const root = path.resolve(target || implicitTarget(process.cwd()))
  // Del destino resuelto y no de si alguien escribió el argumento: `init` e `init .` apuntan al mismo
  // directorio y elegían modos opuestos, así que escribir el punto daba el layout contrario al de
  // arriba sin que nadie lo pidiera.
  const mode = cli.value('--mode', isInstanceDir(root) ? 'sidecar' : 'embedded')
  if (!['embedded', 'sidecar'].includes(mode)) fail('--mode debe ser embedded o sidecar.', USAGE)
  const name = cli.value('--name', defaultName(root))
  const force = cli.has('--force')
  // `.git` no cuenta como contenido: es lo único que hay en la carpeta que alguien acaba de crear y
  // versionar para la instancia, y el toolkit no escribe nada adentro. Sin esta excepción el camino
  // más natural —`mkdir acme-ops && git init && cauce init`— pedía `--force` para no pisar nada.
  const existing = (fs.existsSync(root) ? fs.readdirSync(root) : []).filter((entry) => entry !== '.git')
  if (existing.length && !force) {
    fail(`El destino no está vacío: ${root}. Usa --force para agregar solo archivos faltantes.`, REFUSED)
  }
  // Preguntar exige una terminal, e instalar baja un paquete y escribe `node_modules`: las dos cosas
  // pasan cuando hay alguien mirando. Una corrida automatizada —CI, un contenedor, estas pruebas—
  // recibe la instancia materializada y decide por bandera, sin descargas ni preguntas implícitas.
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY)
  const installer = PM.installerOf(root)
  const options = {
    runner: cli.value('--runner'),
    integration: cli.value('--integration'),
    runners: A.RUNNER_NAMES,
    providers: IN.providerNames(),
    interactive,
    command: PM.installCommand(root, installer),
    install: cli.has('--install') || (interactive && !cli.has('--no-install')),
  }
  // Se valida antes de escribir: un runner o una integración que no existen no pueden dejar una
  // instancia hecha con el comando en error (caso 096). `BOOT.run` vuelve a validar con la misma función.
  try { BOOT.validate(options) } catch (error) { fail(error.message, USAGE) }
  IN.scaffold(root, { name, mode, force })
  IN.ignoreInstance(root)
  // Sin un lockfile propio, yarn 2 en adelante toma la carpeta por parte del proyecto de arriba y se niega a instalar.
  const lock = path.join(root, 'yarn.lock')
  if (installer === 'yarn' && !fs.existsSync(lock)) fs.writeFileSync(lock, '')
  const relative = path.relative(process.cwd(), root)
  const enter = relative && relative !== '.' ? `cd ${relative} && ` : ''
  console.log(`\n✓ ${name}: sistema ops creado en ${root} (modo ${mode})`)
  // Sin `timeZone` la instancia fecha en UTC (caso 303), que de noche en América es el día siguiente. Se propone y
  // no se escribe: el huso es del equipo, y quien instala puede no estar donde trabaja el resto.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const declared = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8')).timeZone
  if (zone && !/^(?:UTC|Etc\/UTC|Etc\/GMT)$/.test(zone) && !declared) {
    console.log('  las fechas salen en UTC; si el equipo trabaja en el huso de esta máquina, declaralo en '
      + `ops.config.json: "timeZone": "${zone}"`)
  }
  for (const { file, name: section } of CT.missingSections(root)) {
    console.log(`! ${file} se conservó y no trae la sección ${section}: hasta que la tenga, \`ops contract\` falla `
      + `y los agentes no reciben contrato. ${CT.restoreAdvice(file)}`)
  }
  let result
  try {
    result = await BOOT.run(root, options, {
      log: console.log,
      install: installWith,
      installRunner: (runner) => W.automation('install', root, runner, NO_FLAGS),
      enableProvider: (provider) => W.enableProvider(root, provider),
    })
  } catch (error) { fail(error.message, USAGE) }

  if (result.installed) VA.check(path.join(root, 'planning'), NO_FLAGS)

  // Una instancia recién instalada funciona y no sabe nada de este proyecto: `organization/` es el molde
  // y el roadmap está vacío. Llenarlo exige leer el repositorio y decidir qué es cada cosa, que es justo
  // lo que un CLI determinista no puede hacer; lo que sí puede es decir qué falta y qué preguntar.
  //
  // Se imprime siempre, incluso cuando la dependencia no se instaló: lo resuelve el motor que está
  // corriendo `init`, no cuesta nada, y es lo único que le dice a alguien qué hacer con lo que acaba de
  // crear. Dejarlo adentro del camino feliz lo escondía justo de quien más lo necesita.
  console.log('')
  W.onboard(root, NO_FLAGS, result.installed ? result.runner : '')
  for (const step of initSteps(enter, result)) console.log(step)
  if (result.error) fail(`${result.error}: la instancia quedó creada pero todavía no funciona.`, REFUSED)
}

function usage() {
  console.log(`Uso:
  ops init [destino] [--name <nombre>] [--mode embedded|sidecar] [--force]
           [--runner claude|codex|gemini|antigravity] [--integration <proveedor>] [--install|--no-install]
  ops scan [workspace] [--json]
  ops onboard [ops-root] [--json]
  ops check <planning-dir> [--json] [--skip-roots] [--closed <tarea>[,<tarea>]] [--by-line [--line <nombre>]]
  ops tree <planning-dir> [--no-color] [--json]
  ops context <planning-dir> [--hito <slug>] [--line <nombre>] [--sync-every <45s|10m>] [--json]
  ops contract <ops-root> [--json]
  ops bench <suelto|tarea|sidecar> [--force]
  ops copy <repo> [destino] [--commit <ref>] [--max-mb N]
  ops copy --sweep [--older-than <horas>] [--apply]
  ops recurring <planning-dir> [--promote <qué>] [--json]
  ops lessons <planning-dir> [--json]
  ops debt <ops-root> [--json]
  ops runs <ops-root> [--json]
  ops runs start <ops-root> --function <nombre> [--task <tarea>] [--json]
  ops runs finish <ops-root> <corrida> --exit <n> [--usage <json>] [--phase <fase>] [--stop <parada>]
    [--undelivered]
  ops work <ops-root> [--json]
  ops machine <ops-root> [--json]
  ops inbox <planning-dir> [--json]
  ops human <planning-dir> [--json]
  ops split-backlog <planning-dir>
  ops promote <planning-dir> <epic-NNN-slug>
  ops renumber-epic <planning-dir> <epic-NNN-slug> <NNN>
  ops line <ops-root> <nombre> [<repo>...] [--env] [--json]
  ops tasks init <ops-root>
  ops tasks sync <ops-root> [--now | --resolve <ruta> | --background]
  ops tasks consolidate <ops-root> <hito>
  ops tasks migrate <ops-root> --to <alcance> [--apply]
  ops offboard <ops-root> <persona> --to <persona>
  ops lines <ops-root> [--json]
  ops lines join <ops-root> <nombre> [--apply] [--json]
  ops lines migrate <ops-root> <nombre> <repo>... [--apply] [--json]
  ops lines env <ops-root> <nombre> [--apply] [--json]
  ops runners <planning-dir> [--json]
  ops claim <planning-dir> <tarea>|<hito>... [--line <nombre>] [--here]
  ops release <planning-dir> <tarea>|<hito> [--line <nombre>]
  ops done <planning-dir> <tarea> --draft
  ops done <planning-dir> <tarea> --fields <archivo> [--line <nombre>] [--skip-roots] [--reviewer]
  ops review <planning-dir> <tarea> --pr <url> [--branch <rama>]
  ops review-take <planning-dir> <tarea> [--line <nombre>] [--json]
  ops metrics <planning-dir> <hito> [--json]
  ops mask [archivo]
  ops governed <planning-dir> <archivo>... [--service <dir>] [--json]
  ops review-read <raíz-del-repositorio>|--service <servicio> --files <a,b> [--rules <a,b>] [--label review]
                  [--session <id>]
  ops worktree <planning-dir> <tarea> [--line <nombre>] [--json]
  ops evidence <planning-dir> [--task <slug> | --hito <hito>] [--json]
  ops evidence <planning-dir> --build [--line <nombre>] [--json]
  ops upgrade <ops-root> [--check] [--force]
  ops destroy <ops-root> [--force]
  ops archive <planning-dir> human-actions
  ops adopt <planning-dir>
  ops integration list <ops-root>
  ops integration enable <ops-root> <provider>
  ops integration disable <ops-root> <provider>
  ops integration check <ops-root> [provider]
  ops integration sync <ops-root> <provider> [--payload <json>] [--fixture <json>]
  ops integration promote <ops-root> <provider> <remote-key>
  ops integration reset <ops-root> <provider> <remote-key>
  ops integration rebase <ops-root> <provider> <remote-key>
  ops integration reconcile <ops-root> <provider> <remote-key>
  ops integration writeback-plan <ops-root> <provider>
  ops secrets check <ops-root>
  ops automation list <ops-root>
  ops automation list-hooks <ops-root>
  ops automation check <ops-root>
  ops automation doctor <ops-root> claude|codex|gemini|antigravity
  ops automation install <ops-root> claude|codex|gemini|antigravity
  ops automation uninstall <ops-root> claude|codex|gemini|antigravity
  ops learn <agent|flow> [--flow] [--proposal [--period <AAAA-MM>]] [--applied [--period <AAAA-MM>] [--unchanged]]
  ops learn <agent|flow> [--flow] --archived [--period <AAAA-MM>] [--reason <motivo>]
  ops learn <agent|flow> [--flow] --archived --not-applied --case <id> --reason <motivo> [--period <AAAA-MM>]
  ops learn <agent|flow> [--flow] --check-signature [--period <AAAA-MM>]
  ops evaluate <agent|flow> [--flow] [--cases [--json]] [--bench [caso]] [--record [AAAA-MM-DD]]
  ops agents list [ops-root] [--own|--system] [--json]
  ops agents fork <cargo> [ops-root]
  ops flow list [ops-root]
  ops flow check <flow> [ops-root]
  ops flow show <flow> [ops-root]
  ops flow resume save <archivo> --hash <suma> [ops-root]
  ops flow resume show <archivo> [ops-root]

Cualquier comando acepta --runner-id <id>: fija el id del runner y manda sobre CAUCE_RUNNER, venga de donde venga.
Y --runner-root <raíz>: sin ninguno de los dos, el id se deduce de esa carpeta y no de la actual. Con --line no cambia
nada: el id de una línea ya sale de la raíz de la instancia.

Códigos de salida:
  2  no se llegó a la pregunta: el comando no existe, falta un argumento, o la raíz no es lo que dice ser.
  1  se llegó y la respuesta es que no: una validación encontró problemas, el estado se niega, o una
     operación falló a mitad de camino.`)
}

// Un `cli` que no tiene banderas, para reusar un comando desde otro: el `--force` de `init` habla del
// molde y no del wiring del runner, así que pasarle el suyo instalaría a la fuerza algo que nadie pidió.
const NO_FLAGS = { has: () => false, value: (_flag, fallback = '') => fallback }

async function run(cli) {
  const [command] = cli.positional
  // `--help` y `-h` nunca llegan acá: `parse` los reconoce como banderas, así que el posicional queda
  // vacío y lo atiende el `!command` de al lado. Lo que sí es un posicional es `help` a secas.
  if (!command || command === 'help') return usage()
  // `Object.hasOwn` y no `FLAGS[command]`: `constructor` heredado de `Object.prototype` pasaba por
  // comando válido y el CLI salía con 0 sin hacer nada.
  if (!Object.hasOwn(FLAGS, command)) { usage(); fail(`Comando desconocido: ${command}`, USAGE) }
  // `--help` valía sólo como primer argumento: `check --help` corría `check` contra el directorio
  // actual en vez de explicarse.
  if (cli.has('--help')) return usage()
  const unknown = cli.unknown(command)
  if (unknown.length) {
    const accepts = FLAGS[command].length ? `Acepta: ${FLAGS[command].join(', ')}.` : 'No acepta banderas.'
    fail(`${command}: bandera desconocida ${unknown.join(', ')}. ${accepts}`, USAGE)
  }
  // El id va al entorno y no a cada comando: `runner()` lo lee de ahí, así que la línea se le suma igual que a la
  // variable (casos 394 y 429). Vacía se niega, porque caer en el id del cwd es justo lo que vino a evitar; partida
  // también, porque escribiría campos de más en el frontmatter del reclamo.
  if (cli.has('--runner-id')) {
    const id = cli.value('--runner-id').trim()
    if (!id) {
      fail('--runner-id necesita el id del runner: el que imprime `ops claim` o el campo runner de '
        + '`ops context --json`.', USAGE)
    }
    if (/[\r\n]/.test(id)) fail('--runner-id va en una sola línea: el id se escribe en el reclamo.', USAGE)
    require('../planning/claims').declare(id)
  }
  // La ruta física, porque es la que da el `cd` de una persona: el instalador pudo escribir la raíz por un enlace, y
  // sin git el id sería la ruta tal como llegó (caso 608).
  if (cli.has('--runner-root')) {
    const given = cli.value('--runner-root')
    let dir = ''
    if (given.trim() && !/[\r\n]/.test(given)) {
      try { dir = fs.statSync(given).isDirectory() ? fs.realpathSync(given) : '' } catch { dir = '' }
    }
    if (!dir) {
      fail(`--runner-root necesita una carpeta que exista: ${JSON.stringify(given)}.`, USAGE)
    }
    require('../planning/claims').baseAt(dir)
  }
  // Después de las dos de arriba, que explican mejor qué id o qué carpeta faltan.
  const missing = cli.missing()
  if (missing.length) {
    fail(`${command}: ${missing.join(', ')} necesita${missing.length > 1 ? 'n' : ''} un valor.`, USAGE)
  }
  const arg = cli.positional
  // De acá sale el huso con que se fecha: el porqué, junto a `TODAY`.
  useRoot(arg[1])
  if (command === 'init') await init(arg[1], cli)
  else if (command === 'scan') W.scan(arg[1], cli)
  else if (command === 'onboard') W.onboard(arg[1], cli)
  else if (command === 'check') VA.check(arg[1], cli)
  else if (command === 'tree') PL.tree(arg[1], cli)
  else if (command === 'context') PL.context(arg[1], cli)
  else if (command === 'contract') CT.contract(arg[1], cli)
  else if (command === 'bench') BN.bench(arg[1], cli)
  else if (command === 'copy') require('./copy').copy(arg[1], arg[2], cli)
  else if (command === 'recurring') PL.recurring(arg[1], cli)
  else if (command === 'lessons') PL.lessons(arg[1], cli)
  else if (command === 'debt') require('./debt').debt(arg[1], cli)
  else if (command === 'runs') require('./runs').runs(arg[1], arg[2], arg.slice(3), cli)
  else if (command === 'work') require('./work').work(arg[1], cli)
  else if (command === 'machine') require('./machine').machineCommand(arg[1], cli)
  else if (command === 'inbox') IH.inbox(arg[1], cli)
  else if (command === 'human') IH.human(arg[1], cli)
  else if (command === 'split-backlog') PL.splitBacklog(arg[1])
  else if (command === 'promote') PR.promote(arg[1], arg[2])
  else if (command === 'renumber-epic') PL.renumberEpic(arg[1], arg[2], arg[3])
  else if (command === 'line') LN.line(arg[1], arg[2], arg.slice(3), cli)
  else if (command === 'lines' && arg[1] === 'join') LJ.join(arg[2], arg[3], cli)
  else if (command === 'lines' && arg[1] === 'migrate') LJ.migrate(arg[2], arg[3], arg.slice(4), cli)
  else if (command === 'lines' && arg[1] === 'env') LE.env(arg[2], arg[3], cli)
  else if (command === 'lines') LN.lines(arg[1], cli)
  else if (command === 'runners') CLM.runners(arg[1], cli)
  else if (command === 'claim') CLM.claim(arg[1], arg.slice(2), cli)
  else if (command === 'release') CLM.release(arg[1], arg[2], cli)
  else if (command === 'offboard') require('./offboard').offboard(arg[1], arg[2], cli)
  else if (command === 'done') require('./done').done(arg[1], arg[2], cli)
  else if (command === 'review') require('./review').review(arg[1], arg[2], cli)
  else if (command === 'review-take') require('./review-take').reviewTake(arg[1], arg[2], cli)
  else if (command === 'metrics') require('./metrics').metrics(arg[1], arg[2], cli)
  else if (command === 'mask') await require('./mask').maskCommand(arg[1], arg.slice(2))
  else if (command === 'review-read') require('./review-read').reviewRead(arg[1], cli)
  else if (command === 'governed') GOV.governed(arg[1], arg.slice(2), cli)
  else if (command === 'worktree') WT.worktree(arg[1], arg[2], cli)
  else if (command === 'tasks') require('./tasks').tasks(arg[1], arg[2], cli)
  else if (command === 'evidence') EVC.evidence(arg[1], cli)
  else if (command === 'upgrade') IN.upgrade(arg[1], cli)
  else if (command === 'destroy') require('./destroy').destroy(arg[1], cli)
  else if (command === 'agents') CAT.agents(arg[1], arg[2], arg[3], cli)
  else if (command === 'archive') AR.archive(arg[1], arg[2])
  else if (command === 'adopt') AR.adopt(arg[1])
  else if (command === 'integration') {
    await W.integration(arg[1], arg[2], arg[3], arg[4], cli)
  }
  else if (command === 'secrets') W.secrets(arg[1], arg[2])
  else if (command === 'automation') W.automation(arg[1], arg[2], arg[3], cli)
  else if (command === 'learn') CAT.learn(arg[1], cli)
  else if (command === 'evaluate') CAT.evaluate(arg[1], arg[2], cli)
  else if (command === 'flow') CAT.flow(arg[1], arg[2], arg[3], cli, arg[4])
}

blockingOutput()
run(parse(process.argv.slice(2))).catch((error) => fail(error.message, REFUSED))
