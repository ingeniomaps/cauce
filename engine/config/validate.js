'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { PATH_SHAPE, EXTENSION_SHAPE } = require('../core/migrations')
const { LOCAL_CONFIG } = require('./paths')
const { SHAPE } = require('./machine')
const { roundsOf, validRounds } = require('./work')
const LT = require('../core/line-trees')

const MODES = ['embedded', 'sidecar', 'toolkit']
// Los eventos en que un proyecto puede declarar guards propios (caso 428). `test/hooks/project-guards.test.js` compara
// la lista con `hookGroups` y dice por qué quedan afuera los que quedan, así que un evento nuevo nace en rojo hasta que
// alguien lo clasifica.
const GUARD_EVENTS = ['pre-shell', 'pre-files', 'pre-read', 'pre-mcp', 'stop']

// Campos que existieron y se retiraron. Se nombran en vez de caer en «propiedad desconocida» porque
// quien actualiza merece saber qué hacer con la línea, no sólo que sobra.
//
// `planningDir` no configuraba, prometía: nadie lo honraba y la ubicación no es opinable —`findOpsRoot`
// reconoce una raíz ops por tener `ops.config.json` y `planning/` en ella, así que moverlo la
// desconocería—.
const RETIRED = {
  planningDir: 'el motor siempre busca planning/ en la raíz del repositorio. Borrá la línea',
}

// La pasada de comentarios (caso 233). Un idioma fuera de la lista no chequearía nada, y quien lo declaró
// creería que sí.
function validateComments(comments, errors) {
  if (comments === undefined) return
  if (!comments || typeof comments !== 'object' || Array.isArray(comments)) {
    errors.push('ops.config.json: comments debe ser un objeto; `{}` activa sólo el listado')
    return
  }
  for (const key of Object.keys(comments)) {
    if (!['language', 'inlineMax'].includes(key)) errors.push(`ops.config.json: comments.${key} no existe`)
  }
  if (comments.language !== undefined && !['es', 'en'].includes(comments.language)) {
    errors.push('ops.config.json: comments.language debe ser "es" o "en"')
  }
  if (comments.inlineMax !== undefined && !(Number.isInteger(comments.inlineMax) && comments.inlineMax > 0)) {
    errors.push('ops.config.json: comments.inlineMax debe ser un entero mayor que cero')
  }
}

// Si `Intl` conoce el huso. Lo usa la validación, y también quien fecha: un nombre que `Intl` rechaza no
// puede decidir un día.
function validZone(name) {
  if (typeof name !== 'string' || !name.trim()) return false
  try { new Intl.DateTimeFormat('en-CA', { timeZone: name }); return true } catch { return false }
}

// Un patrón que casa con un archivo en la raíz y con uno tres carpetas abajo exime cualquier diff. Se pregunta al
// glob en vez de listar las formas prohibidas: `**`, `**/*`, `***` y las que vengan (caso 485).
const exemptsAll = (pattern) => {
  const glob = pattern.trim().replace(/\/$/, '/**')
  return ['a', 'x/y/z.go'].every((file) => { try { return path.matchesGlob(file, glob) } catch { return false } })
}

// Las llaves que acepta `ops.config.json`. `cauceVersion` la escribe el toolkit, no la persona: registra de qué versión
// salió la instancia. `test/hooks/ops-config-keys.test.js` exige que cada una diga si afloja un guard (caso 498).
const CONFIG_KEYS = ['$schema', 'cauceVersion', 'project', 'mode', 'workspaceRoots', 'writableOutsideRoots', 'runner',
  'migrations', 'inbox', 'deployCommands', 'boundedCommands', 'comments', 'timeZone', 'lines', 'guards', 'reviewExempt',
  'mcpSandbox', 'mcpReads', 'tasks', 'work']
const RUNNER_BOOLEANS = ['humanCheckpointBetweenMilestones', 'commitPerTask', 'allowPush']
const RUNNER_KEYS = ['maxTaskHours', 'pushToLiveBranches', 'liveBranches', 'gateTimeoutMinutes', 'gateMinFreeMb',
  'commitToLiveBranch', 'allowAiSignature', 'milestoneReview', 'learningWorkflow', ...RUNNER_BOOLEANS]

function validateOpsConfig(config) {
  const errors = []
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return ['ops.config.json: debe ser un objeto']
  }
  const allowed = new Set(CONFIG_KEYS)
  for (const key of Object.keys(config)) {
    if (RETIRED[key]) errors.push(`ops.config.json: ${key} ya no se usa: ${RETIRED[key]}`)
    else if (!allowed.has(key)) errors.push(`ops.config.json: propiedad desconocida ${key}`)
  }
  if (typeof config.project !== 'string' || !config.project.trim()) {
    errors.push('ops.config.json: project debe ser un string no vacío')
  }
  if (!MODES.includes(config.mode)) errors.push('ops.config.json: mode inválido')
  if (config.tasks !== undefined) validateTasks(config.tasks, errors)
  if (config.work !== undefined) validateWork(config.work, errors)
  validateWorkspaces(config.workspaceRoots, errors)
  validateWritable(config.writableOutsideRoots, errors)
  // Un comando vacío no frenaría nada y uno que no es texto no se puede comparar: los dos dejarían un deploy
  // creyéndose gobernado (caso 225).
  const deploy = config.deployCommands
  if (deploy !== undefined && (!Array.isArray(deploy)
    || deploy.some((one) => typeof one !== 'string' || !one.trim()))) {
    errors.push('ops.config.json: deployCommands debe ser una lista de comandos, tal como se escriben')
  }
  // Lo mismo, y con más razón: una entrada vacía coincidiría con cualquier comando y apagaría el guard entero.
  const bounded = config.boundedCommands
  if (bounded !== undefined && (!Array.isArray(bounded)
    || bounded.some((one) => typeof one !== 'string' || !one.trim()))) {
    errors.push('ops.config.json: boundedCommands debe ser una lista de comandos, tal como se escriben')
  }
  const names = (key) => config[key] !== undefined && (!Array.isArray(config[key])
    || config[key].some((one) => typeof one !== 'string' || !one.trim()))
  if (names('mcpSandbox')) errors.push('ops.config.json: mcpSandbox debe ser una lista de nombres de servidor MCP')
  if (names('mcpReads')) {
    errors.push('ops.config.json: mcpReads debe ser una lista de herramientas MCP, con o sin '
      + 'su prefijo mcp__<servidor>__')
  }
  // Un patrón vacío casaría con cualquier ruta.
  const exempt = config.reviewExempt
  if (exempt !== undefined && (!Array.isArray(exempt)
    || exempt.some((one) => typeof one !== 'string' || !one.trim()))) {
    errors.push('ops.config.json: reviewExempt debe ser una lista de patrones de archivo, como "**/*.lock"')
  } else if (Array.isArray(exempt) && exempt.some(exemptsAll)) {
    errors.push('ops.config.json: reviewExempt no puede eximir todo el diff: un patrón como "**" saca la revisión '
      + 'entera')
  }
  // Un huso mal escrito no puede caer a UTC en silencio: la fecha saldría un día corrida justo en la
  // instancia que lo declaró para que no pasara (caso 303).
  if (config.timeZone !== undefined && !validZone(config.timeZone)) {
    errors.push('ops.config.json: timeZone debe ser un huso IANA, como "America/Bogota" o "Europe/Madrid"')
  }
  validateRunner(config.runner, errors)
  validateMigrations(config.migrations, errors)
  validateInbox(config.inbox, errors)
  validateComments(config.comments, errors)
  validateLines(config.lines, errors)
  // En modo de tareas una línea es de una persona y se declara en el árbol (caso 633, decisión 1).
  if (LT.tasksMode(config) && config.lines && typeof config.lines === 'object' && Object.keys(config.lines).length) {
    const how = Object.entries(config.lines).map(([name, repos]) => `ops line <ops-root> ${name}${Array.isArray(repos)
      ? repos.map((one) => ` ${one}`).join('') : ''}`).join('; ')
    errors.push('ops.config.json: en modo de tareas las líneas son por persona y lines no declara ninguna. Pasá cada '
      + `una a tu carpeta del árbol (${how}) y sacala de acá.`)
  }
  validateGuards(config.guards, errors)
  return errors
}

// Los guards del proyecto, por evento. Una ruta que no es texto, o absoluta, no viaja con el repositorio: en otra
// máquina el guard no estaría y el evento frenaría todo, que es como el motor trata al que no contesta.
function validateGuards(guards, errors) {
  if (guards === undefined) return
  if (!guards || typeof guards !== 'object' || Array.isArray(guards)) {
    errors.push('ops.config.json: guards debe ser un objeto { "<evento>": ["<ruta>", ...] }')
    return
  }
  for (const [event, files] of Object.entries(guards)) {
    if (!GUARD_EVENTS.includes(event)) {
      errors.push(`ops.config.json: guards.${event} no es un evento con guards: ${GUARD_EVENTS.join(', ')}`)
      continue
    }
    if (!Array.isArray(files) || files.some((one) => typeof one !== 'string' || !one.trim() || path.isAbsolute(one))) {
      errors.push(`ops.config.json: guards.${event} debe ser una lista de rutas relativas a la raíz ops`)
    }
  }
}

// Las líneas de trabajo (caso 394). Una entrada que no tiene la forma no es de ninguna línea, y el motor la
// ignora: sin decirlo acá, la sesión que la lleva recibiría «no está declarada» sin saber por qué.
function validateLines(lines, errors) {
  if (lines === undefined) return
  if (!lines || typeof lines !== 'object' || Array.isArray(lines)) {
    errors.push('ops.config.json: lines debe ser un objeto { "<línea>": ["<repo>", ...] }')
    return
  }
  for (const [name, repos] of Object.entries(lines)) {
    if (!LT.NAME.test(name)) {
      errors.push(`ops.config.json: lines.${name} no es un nombre de línea (minúsculas y guiones)`)
    }
    // Vacía es una línea que todavía no trabaja ningún repositorio: el frente se decide antes (caso 421).
    if (!Array.isArray(repos)) {
      errors.push(`ops.config.json: lines.${name} debe ser una lista de repositorios`)
      continue
    }
    for (const repo of repos) {
      if (typeof repo !== 'string' || !LT.safeRepo(repo)) {
        errors.push(`ops.config.json: lines.${name}: ${JSON.stringify(repo)} no es un repositorio de la carpeta de `
          + 'sesión: va relativo a ella, sin «..» y fuera de lines/')
      }
    }
    if (new Set(repos).size !== repos.length) errors.push(`ops.config.json: lines.${name} repite un repositorio`)
  }
}

// El umbral del aviso de tamaño del INBOX. Sólo un entero positivo: un cero o un texto se leerían como
// «avisá siempre» o «nunca», y ninguno de los dos es algo que alguien escriba a propósito.
function validateInbox(inbox, errors) {
  if (inbox === undefined) return
  if (!inbox || typeof inbox !== 'object' || Array.isArray(inbox)) {
    errors.push('ops.config.json: inbox debe ser un objeto')
    return
  }
  for (const key of Object.keys(inbox)) {
    if (key !== 'warnLines') errors.push(`ops.config.json: inbox.${key} no está permitido`)
  }
  if ('warnLines' in inbox && !(Number.isInteger(inbox.warnLines) && inbox.warnLines > 0)) {
    errors.push('ops.config.json: inbox.warnLines debe ser un entero mayor que cero, o no estar')
  }
}

// Qué cuenta como migración para el guard. Sin declararlo, sólo `.sql` — y ése es el default que hace
// falta decir, porque un proyecto TypeORM, Prisma, Django o Rails tiene el guard cableado y en verde sin
// que mire una sola migración (caso 077).
//
// La extensión se valida contra `[a-z0-9]+` por dos razones que se juntan: entra en una expresión
// regular, así que un valor con metacaracteres la rompería o la ampliaría sin que nadie lo pidiera; y
// declarar `.SQL` o `sql;` es un error de tipeo que conviene que se vea acá y no como cobertura que no
// existe.
function validateMigrations(migrations, errors) {
  if (migrations === undefined) return
  if (!migrations || typeof migrations !== 'object' || Array.isArray(migrations)) {
    errors.push('ops.config.json: migrations debe ser un objeto')
    return
  }
  for (const key of Object.keys(migrations)) {
    if (!['extensions', 'paths'].includes(key)) errors.push(`ops.config.json: migrations.${key} no está permitido`)
  }
  if ('extensions' in migrations) {
    const declared = migrations.extensions
    if (!Array.isArray(declared) || !declared.length) {
      errors.push('ops.config.json: migrations.extensions debe listar al menos una extensión, o no estar')
    } else {
      for (const one of declared) {
        if (typeof one !== 'string' || !EXTENSION_SHAPE.test(one)) {
          errors.push(`ops.config.json: migrations.extensions "${one}" debe ser la extensión sin el punto `
            + 'y en minúscula, como "sql" o "ts"')
        }
      }
    }
  }
  // Las carpetas, por lo mismo que las extensiones y con una razón más: el guard las busca dentro de la
  // ruta que recibe, que puede ser relativa, así que una absoluta o una que sale con `..` no nombraría
  // nada que pudiera encontrar (caso 196).
  if ('paths' in migrations) {
    const paths = migrations.paths
    if (!Array.isArray(paths) || !paths.length) {
      errors.push('ops.config.json: migrations.paths debe listar al menos una carpeta, o no estar')
      return
    }
    for (const one of paths) {
      if (typeof one !== 'string' || !PATH_SHAPE.test(one)) {
        errors.push(`ops.config.json: migrations.paths ${JSON.stringify(one)} debe ser una carpeta relativa, `
          + 'sin barra al principio ni al final y sin «.» ni «..», como "migrations" o "alembic/versions"')
      }
    }
  }
}

// Lo que la configuración tiene de dudoso y no de inválido. Va aparte de `validateOpsConfig` porque lo que
// aquélla devuelve son errores y la leen también los guards: una advertencia ahí sería un rechazo.
//
// Hoy sólo el nombre repetido: dos raíces con el mismo `name` dejan dos servicios indistinguibles en
// `check`, `onboard` y `scan`, y una credencial que no se puede atribuir a ninguno (caso 113). Avisa y no
// falla porque nadie eligió su `name` pensando que fuera único, así que rechazarlo le rompería la puerta a
// una instancia que hoy funciona, y lo que está en juego es un nombre ambiguo, no algo que se pierda.
function configWarnings(config) {
  const roots = Array.isArray(config && config.workspaceRoots) ? config.workspaceRoots : []
  const found = []
  const named = new Map()
  for (const workspace of roots) {
    const name = workspace && typeof workspace.name === 'string' ? workspace.name.trim() : ''
    if (!name) continue
    if (named.has(name)) {
      found.push(`ops.config.json: ${name} nombra dos raíces (${named.get(name)} y ${workspace.path}): `
        + 'sus servicios salen con el mismo nombre. Renombrá una')
    } else named.set(name, workspace.path)
  }
  return found
}

function validateWorkspaces(workspaces, errors) {
  if (!Array.isArray(workspaces) || !workspaces.length) {
    errors.push('ops.config.json: workspaceRoots debe contener al menos una raíz')
    return
  }
  // El nombre repetido no se rechaza acá: lo avisa `check`, que es quien puede hacerlo sin romperle la
  // puerta a una instancia que hoy funciona (caso 113). Este validador lo leen también los guards, y lo
  // que devuelve son errores: meterlo acá era decidir que la configuración es inválida.
  for (const [index, workspace] of workspaces.entries()) {
    if (!workspace || typeof workspace !== 'object' || Array.isArray(workspace)) {
      errors.push(`ops.config.json: workspaceRoots[${index}] debe ser un objeto`)
      continue
    }
    for (const key of Object.keys(workspace)) {
      if (!['name', 'path', 'verify', 'scope', 'critical'].includes(key)) {
        errors.push(`ops.config.json: workspaceRoots[${index}].${key} no está permitido`)
      }
    }
    // Opcional: la raíz que no lo declara deja que quien verifica descubra la puerta, como siempre.
    // Declararlo vacío es peor que no declararlo —promete una puerta y no la da, y quien verifica se queda
    // sin comando y sin el aviso de que tenía que descubrirlo—, así que se rechaza.
    if ('verify' in workspace && (typeof workspace.verify !== 'string' || !workspace.verify.trim())) {
      errors.push(`ops.config.json: workspaceRoots[${index}].verify debe ser el comando, o no estar`)
    }
    // Qué rutas lee esa puerta, y se rechaza vacío por lo que dice la línea de arriba. Lo propio de acá
    // es que ausente **no** es lo mismo que vacío: sin el campo cuenta cualquier delta, que es lo que
    // mantiene válida a toda instancia escrita antes de que existiera, mientras que una lista vacía diría
    // que la puerta no lee nada y ningún delta la alcanzaría nunca.
    if ('scope' in workspace) {
      const scope = workspace.scope
      if (!Array.isArray(scope) || !scope.length) {
        errors.push(`ops.config.json: workspaceRoots[${index}].scope debe ser una lista de rutas, o no estar`)
      } else if (scope.some((one) => typeof one !== 'string' || !one.trim())) {
        errors.push(`ops.config.json: workspaceRoots[${index}].scope: cada entrada es un patrón de ruta`)
      }
    }
    // Las superficies críticas de la raíz (caso 561): se rechaza vacía por la razón de `scope`.
    if ('critical' in workspace && (!Array.isArray(workspace.critical) || !workspace.critical.length
      || workspace.critical.some((one) => typeof one !== 'string' || !one.trim()))) {
      errors.push(`ops.config.json: workspaceRoots[${index}].critical debe ser una lista de globs, o no estar`)
    }
    if (typeof workspace.name !== 'string' || !workspace.name.trim()) {
      errors.push(`ops.config.json: workspaceRoots[${index}].name es obligatorio`)
    }
    if (typeof workspace.path !== 'string' || !workspace.path.trim()) {
      errors.push(`ops.config.json: workspaceRoots[${index}].path es obligatorio`)
    }
  }
}

// Opcional de verdad: la mayoría de los proyectos no exenta nada, así que ausente y vacía son lo mismo
// y ninguna de las dos se reclama. Lo que sí se exige es que cada entrada sea una ruta escrita — un
// número o un objeto se resolvería igual a *algo*, y ese algo quedaría exento sin que nadie lo eligiera.
function validateWritable(paths, errors) {
  if (paths === undefined) return
  if (!Array.isArray(paths)) {
    errors.push('ops.config.json: writableOutsideRoots debe ser una lista de rutas')
    return
  }
  for (const [index, entry] of paths.entries()) {
    if (typeof entry !== 'string' || !entry.trim()) {
      errors.push(`ops.config.json: writableOutsideRoots[${index}] debe ser una ruta no vacía`)
    }
  }
}

function validateRunner(runner, errors) {
  if (!runner || typeof runner !== 'object' || Array.isArray(runner)) {
    errors.push('ops.config.json: runner debe ser un objeto')
    return
  }
  const booleans = RUNNER_BOOLEANS
  const allowed = new Set(RUNNER_KEYS)
  for (const key of Object.keys(runner)) {
    if (!allowed.has(key)) errors.push(`ops.config.json: runner.${key} no está permitido`)
  }
  // Un patrón haría de un permiso por rama un permiso por familia, que es lo que el campo vino a evitar
  // (caso 108): el guard compara el nombre tal cual, y `release/*` no publicaría en ninguna.
  for (const key of ['pushToLiveBranches', 'liveBranches']) {
    const branches = runner[key]
    if (branches !== undefined && (!Array.isArray(branches)
      || branches.some((branch) => typeof branch !== 'string' || !/^[^\s*?[]+$/.test(branch)))) {
      errors.push(`ops.config.json: runner.${key} debe ser una lista de nombres de rama exactos, sin espacios ni `
        + 'patrones')
    }
  }
  if (runner.gateTimeoutMinutes !== undefined
    && (typeof runner.gateTimeoutMinutes !== 'number' || runner.gateTimeoutMinutes <= 0)) {
    errors.push('ops.config.json: runner.gateTimeoutMinutes debe ser mayor que cero')
  }
  if (runner.gateMinFreeMb !== undefined
    && (typeof runner.gateMinFreeMb !== 'number' || !(runner.gateMinFreeMb > 0))) {
    errors.push('ops.config.json: runner.gateMinFreeMb debe ser un número de MB mayor que cero')
  }
  if (typeof runner.maxTaskHours !== 'number' || runner.maxTaskHours <= 0) {
    errors.push('ops.config.json: runner.maxTaskHours debe ser mayor que cero')
  }
  for (const key of booleans) {
    if (typeof runner[key] !== 'boolean') {
      errors.push(`ops.config.json: runner.${key} debe ser boolean`)
    }
  }
  // Opcional a propósito: ausente vale apagado, y exigirlo rompería el `check` de toda instancia ya instalada.
  if (runner.commitToLiveBranch !== undefined && typeof runner.commitToLiveBranch !== 'boolean') {
    errors.push('ops.config.json: runner.commitToLiveBranch debe ser boolean')
  }
  if (runner.milestoneReview !== undefined && typeof runner.milestoneReview !== 'boolean') {
    errors.push('ops.config.json: runner.milestoneReview debe ser boolean')
  }
  if (runner.learningWorkflow !== undefined && typeof runner.learningWorkflow !== 'boolean') {
    errors.push('ops.config.json: runner.learningWorkflow debe ser boolean')
  }
  if (runner.allowAiSignature !== undefined && typeof runner.allowAiSignature !== 'boolean') {
    errors.push('ops.config.json: runner.allowAiSignature debe ser boolean')
  }
}

// El árbol de tareas compartido (el plan de equipos grandes): a qué repositorio y rama publica su sincronización, y
// la hora de cierre del día. La ruta del árbol en cada máquina no va acá, sino en el archivo local.
const CLOSING = /^([01]\d|2[0-3]):[0-5]\d$/
function validateTasks(tasks, errors) {
  if (!tasks || typeof tasks !== 'object' || Array.isArray(tasks)) {
    errors.push('ops.config.json: tasks debe ser un objeto con repo y branch')
    return
  }
  for (const key of Object.keys(tasks)) {
    if (!['repo', 'branch', 'closing'].includes(key)) errors.push(`ops.config.json: tasks.${key} no está permitido`)
  }
  for (const key of ['repo', 'branch']) {
    if (typeof tasks[key] !== 'string' || !tasks[key].trim()) {
      errors.push(`ops.config.json: tasks.${key} debe ser un string no vacío`)
    }
  }
  if (tasks.closing !== undefined && !(typeof tasks.closing === 'string' && CLOSING.test(tasks.closing))) {
    errors.push('ops.config.json: tasks.closing debe ser una hora HH:MM')
  }
}

// Con qué lanza `ops work` un runner (caso 744): el programa y sus argumentos, sin shell de por medio.
function validateWork(work, errors) {
  if (!work || typeof work !== 'object' || Array.isArray(work)) {
    errors.push('ops.config.json: work debe ser un objeto con launch')
    return
  }
  for (const key of Object.keys(work)) {
    if (!['launch', 'rounds'].includes(key)) errors.push(`ops.config.json: work.${key} no está permitido`)
  }
  if (!validRounds(roundsOf(work))) errors.push('ops.config.json: work.rounds debe ser un entero mayor que 0')
  const launch = work.launch
  if (!Array.isArray(launch) || !launch.length || launch.some((one) => typeof one !== 'string' || !one.trim())) {
    errors.push('ops.config.json: work.launch debe ser una lista no vacía con el programa y sus argumentos')
    return
  }
  // `{prompt}` marca dónde va el pedido (caso 760): uno solo, y nunca en lugar del programa.
  const marks = launch.filter((one) => one === '{prompt}').length
  if (marks > 1 || launch[0] === '{prompt}') {
    errors.push('ops.config.json: work.launch lleva {prompt} a lo sumo una vez y nunca como programa')
  }
}

// El archivo de una persona (caso 209). Se avisa y no falla: el guard ya lo lee de la forma segura —lo que no
// entiende no exenta nada—, así que no hay riesgo que frenar, sólo una ruta que alguien cree declarada y no
// lo está, o una llave que cree que rige.
function localConfigWarnings(dir) {
  const file = path.join(dir, LOCAL_CONFIG)
  if (!fs.existsSync(file)) return []
  let local
  try { local = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) {
    return [`${LOCAL_CONFIG}: no se puede leer (${error.message}); sus rutas no cuentan`]
  }
  if (!local || typeof local !== 'object' || Array.isArray(local)) {
    return [`${LOCAL_CONFIG}: tiene que ser un objeto con writableOutsideRoots; sus rutas no cuentan`]
  }
  const shape = []
  validateWritable(local.writableOutsideRoots, shape)
  // `tasksPath` no autoriza nada: dice dónde está montado el árbol de tareas en esta máquina.
  if (local.tasksPath !== undefined && !(typeof local.tasksPath === 'string' && local.tasksPath.trim())) {
    shape.push(`${LOCAL_CONFIG}: tasksPath debe ser una ruta`)
  }
  // `machine` tampoco: dice qué máquina es ésta, y lo escribe `ops claim` la primera vez (caso 602).
  if (local.machine !== undefined && !(typeof local.machine === 'string' && SHAPE.test(local.machine))) {
    shape.push(`${LOCAL_CONFIG}: machine debe ser un id de minúsculas, dígitos y guiones`)
  }
  const other = Object.keys(local).filter((key) => !['writableOutsideRoots', 'tasksPath', 'machine'].includes(key))
  return [
    ...shape.map((one) => one.replace('ops.config.json', LOCAL_CONFIG)),
    ...(other.length ? [`${LOCAL_CONFIG}: de este archivo sólo se leen writableOutsideRoots, tasksPath y machine; `
      + `${other.join(', ')} no rige acá`] : []),
  ]
}

module.exports = {
  configWarnings, validateOpsConfig, localConfigWarnings, validZone, GUARD_EVENTS, validateGuards, CONFIG_KEYS,
  RUNNER_KEYS,
}
