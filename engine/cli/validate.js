'use strict'

// La puerta de un planning: qué está mal y qué conviene mirar, en un solo comando que falla.
//
// Vive aparte de los que leen el mismo estado porque hace lo contrario que ellos. `tree`, `context` y
// `recurring` contestan una pregunta y salen en cero; éste junta errores y advertencias de dieciocho
// módulos —estructura, contratos, reclamos, integraciones, ownership, onboarding— y decide si la
// instancia puede seguir. De ahí que casi todo lo que el CLI de planning importa entre por acá y no por
// allá: lo que valida necesita conocer a todos, y lo que informa sólo necesita el estado ya compuesto.

const fs = require('node:fs')
const path = require('node:path')
const P = require('../planning/parser')
const BK = require('../planning/backlog')
const B = require('../planning/business-rules')
const PC = require('../planning/contracts')
const DE = require('../planning/done-entry')
const SR = require('../planning/structure')
const SZ = require('../planning/sizing')
const RC = require('../planning/recurring')
const LS = require('../planning/lessons')
const IB = require('../planning/inbox')
const CL = require('../planning/claims')
const R = require('../core/repos')
const AD = require('../planning/adoption')
const ADOPTED = require('../planning/adopted')
const AP = require('../hooks/approval')
const I = require('../integrations/registry')
const O = require('../core/ownership')
const TR = require('../core/trails')
const MB = require('../automation/machine-bound')
const OB = require('../core/onboarding')
const C = require('../config/validate')
const DC = require('../planning/done-commits')
const VF = require('../hooks/verify')
const { HOOK_SECONDS, MARGIN_MS } = require('../hooks/deadline')
const KR = require('../core/known-red')
const MG = require('../core/migrations')
const CP = require('../config/paths')
const AG = require('../agents/catalog')
const RL = require('../automation/rules')
const LN = require('../planning/lines')
const EM = require('../planning/epic-milestones')
const CK = require('../planning/checkpoints')
const HA = require('../planning/human-actions')
const PE = require('../planning/people')
const V = require('../planning/view')
const ST = require('../planning/state')
const RV = require('../planning/reviews')
const TC = require('../planning/tree-check')
const LF = require('../planning/line-findings')
const LT = require('../core/line-trees')
const OW = require('../automation/own-workflows')
const CT = require('./contract')
const HF = require('./hotfix-return')
const { fail, planningRoot, TODAY, REFUSED } = require('./io')

// Un lint con `--fix` no lo corre `verify` cuando el commit coincide con el árbol, porque escribiría en él
// (caso 240). Un hook no tiene cómo avisar sin frenar, así que lo dice `check`: si no, el gate se saltea en
// silencio y el commit pasa sin lint. Una raíz que declara su `verify` corre ése y no los del stack (caso 547).
// Mi reserva del árbol sobre una tarea ya cerrada: queda así cuando la cerró quien la revisó, que no toca lo ajeno
// (caso 601). No reserva nada, y la suelta su dueño. Sólo ese aviso: los otros de `CL.warnings` son para ops.
function closedReservations(view, doneRead) {
  if (!view.tree || !view.tree.me) return []
  const closed = V.done(view, doneRead).set
  return V.claims(view).filter((one) => one.scope !== 'ops' && closed.has(one.slug))
    .map((one) => `${one.scope}/${one.at}: ${one.slug} ya está en done/; soltala con \`ops release\``)
}

// Las reservas propias que quedaron de un hito que ya no tengo (caso 618): no ocupan, y su dueño las suelta.
function orphanReservations(view) {
  if (!view.tree || !view.tree.me) return []
  return ST.orphans(V.claims(view), V.backlog(view)).map(({ claim, milestone }) => `${claim.scope}/${claim.at}: tu `
    + `reserva de ${claim.slug} es de ${milestone}, un hito que ya no tenés: soltala con \`ops release\``)
}

// El plazo del hook corta primero, así que ese tope no llega a aplicarse (caso 772).
function gateOverHook(config) {
  const minutes = Number((config.runner || {}).gateTimeoutMinutes)
  const most = (HOOK_SECONDS * 1000 - MARGIN_MS) / 60_000
  if (!(minutes > most)) return []
  return [`ops.config.json: runner.gateTimeoutMinutes pide ${minutes} min y verify frena el commit a los `
    + `${most}, antes de que el runner corte el hook: bajalo, o partí esa suite`]
}

function lintThatWrites(opsDir, workspace) {
  if (typeof workspace.verify === 'string' && workspace.verify.trim()) return []
  let lint
  // Sin `package.json`, ilegible o sin `scripts`: no hay lint que mirar, y las tres caen acá.
  const file = path.resolve(opsDir, workspace.path, 'package.json')
  try { lint = JSON.parse(fs.readFileSync(file, 'utf8')).scripts.lint } catch { return [] }
  if (!VF.writesInTree('lint', lint || '')) return []
  return [`ops.config.json: la raíz ${workspace.name} corre lint con --fix, y verify no lo corre sobre el árbol `
    + 'porque escribiría en él: agregá un script de lint que sólo revise']
}

function check(dir, cli) {
  const root = planningRoot(dir)
  const errors = []
  const warnings = []
  // El plan no está: `wip/` es local y gitignoreado, así que un clon nuevo no lo trae y eso no es un
  // error. Ausente se lee como IDLE, que es lo que significa.
  const required = ['BACKLOG.md', 'INBOX.md', 'PROTOCOL.md']
  // La tabla de acciones humanas es la fuente vieja: con `human/` ya no hace falta que esté (caso 663).
  const humanDir = fs.statSync(path.join(root, 'human'), { throwIfNoEntry: false })
  if (!humanDir?.isDirectory()) required.splice(2, 0, 'HUMAN_ACTIONS.md')
  // `DONE.md` se retiró: la evidencia vive en un archivo por tarea. Un `DONE.md` que quede en disco
  // ya no lo lee nadie, y eso no se nota — las épicas dejan de poder cerrar y sus historias figuran
  // sin evidencia, que es lo mismo que se vería si nunca se hubieran hecho.
  // `WIP.md` se retiró por lo mismo que `DONE.md`: era uno solo y lo escribían todos los que corren sobre
  // una instancia sidecar. Uno que quede en disco ya no lo lee nadie, y su plan a medias se pierde sin
  // que nada lo diga.
  if (fs.existsSync(path.join(root, 'WIP.md'))) {
    errors.push('WIP.md ya no se lee: el plan de cada runner vive en `wip/<runner>.md`; movelo y borralo')
  }
  if (fs.existsSync(path.join(root, 'DONE.md'))) {
    errors.push('DONE.md ya no se lee: pasá cada entrada a su propio `done/<slug>.md` y borralo')
  }
  for (const file of required) if (!fs.existsSync(path.join(root, file))) errors.push(`falta ${file}`)

  const configPath = path.join(root, '..', 'ops.config.json')
  let config = null
  if (fs.existsSync(configPath)) {
    try {
      const raw = fs.readFileSync(configPath, 'utf8')
      config = JSON.parse(raw)
      if (!raw.includes('{{')) {
        errors.push(...C.validateOpsConfig(config))
        warnings.push(...C.configWarnings(config))
        warnings.push(...gateOverHook(config))
        warnings.push(...MG.coverageWarnings(R.reposFor(path.dirname(configPath), '.'), config))
        warnings.push(...R.nestedRootWarnings(path.dirname(configPath)))
        if (Array.isArray(config.workspaceRoots)) {
          // Un CI clona la instancia sola, sin los repositorios de al lado (caso 231). La bandera la pide quien
          // corre, y no se deduce del ambiente: lo que se saltea se nombra en cada corrida.
          const skipped = []
          for (const workspace of config.workspaceRoots) {
            if (workspace && workspace.name && workspace.path
              && !fs.existsSync(path.resolve(path.dirname(configPath), workspace.path))) {
              if (cli.has('--skip-roots')) skipped.push(workspace.name)
              else errors.push(`ops.config.json: no existe la raíz ${workspace.name} (${workspace.path})`)
            }
            if (workspace && workspace.path) warnings.push(...lintThatWrites(path.dirname(configPath), workspace))
          }
          if (skipped.length) {
            warnings.push(`--skip-roots: ${skipped.length} raíz(ces) ausente(s) sin comprobar (${skipped.join(', ')})`)
          }
          for (const repo of R.reposFor(path.dirname(configPath), '.')) {
            warnings.push(...HF.warnings(repo, path.dirname(configPath)))
          }
          // Un rojo declarado es una exención y se ve en cada corrida; uno mal escrito no declara nada (caso 241).
          const red = KR.readKnownRed(root, config.workspaceRoots.map((one) => Object(one).name), TODAY())
          errors.push(...red.errors)
          for (const one of red.entries) {
            warnings.push(`planning/${KR.FILE}: ${one.root} ${one.gate} está en rojo declarado y no frena el `
              + `commit (${one.reason})`)
          }
          for (const one of red.expired) {
            warnings.push(`planning/${KR.FILE}: ${one.root} ${one.gate} venció el ${one.expires} y vuelve a frenar `
              + 'el commit; renovarlo es volver a decidirlo, con una fecha nueva')
          }
        }
        // Es la única parte de la configuración que le levanta el límite a un guard, y quien la escribió
        // no es quien la lee dentro de seis meses: va como advertencia permanente, igual que un override.
        // Y se muestra resuelta porque resuelta es como la compara el guard — un `~` escrito solo exenta
        // la casa entera, y escrito no se nota.
        for (const exempt of CP.writableOutsideRoots(path.dirname(configPath), config)) {
          warnings.push(`${exempt.from}: ${exempt.declared} está exenta del límite `
            + `de raíces (${exempt.path})`)
        }
      }
    } catch (error) {
      errors.push(`ops.config.json: JSON inválido (${error.message})`)
    }
    warnings.push(...C.localConfigWarnings(path.dirname(configPath)))
  } else {
    warnings.push(`no existe ${path.relative(root, configPath)}`)
  }

  const epics = P.readEpics(root)
  const milestones = BK.readBacklog(root)
  const done = P.readDone(root)
  const overrides = O.overrides(path.resolve(root, '..'))
  const replacedRules = overrides.filter((one) => one.collection === 'planning/business-rules').map((one) => one.system)
  errors.push(...B.validate(path.join(root, 'business-rules'), replacedRules))
  const lineage = B.lineage(path.join(root, 'business-rules'))
  errors.push(...lineage.errors)
  warnings.push(...lineage.warnings)
  const verified = B.verification(path.join(root, 'business-rules'))
  errors.push(...verified.errors)
  warnings.push(...verified.warnings)
  errors.push(...SR.validateRoadmapStructure(root))
  errors.push(...SR.validateBacklogStructure(root))
  errors.push(...SR.validateRules(root))
  errors.push(...SR.validateAdr(root))
  const backlog = milestones.flatMap((milestone) => milestone.tasks)
  const roles = new Set(AG.list(path.resolve(root, '..')).map((role) => role.slug))
  const wips = P.readWips(root)
  const adopted = AD.read(root)
  errors.push(...SZ.oversizedUnits({ epics, milestones }))
  errors.push(...LN.lineErrors(milestones))
  errors.push(...epics.flatMap((epic) => EM.errors(epic)))
  errors.push(...CK.errors(root))
  const humanActions = HA.read(root)
  errors.push(...HA.errors(root, humanActions))
  warnings.push(...LN.mergeWarnings(root, milestones, humanActions.filter((row) => !row.file).length))
  // Lo que `done` acaba de cerrar puede estar en el árbol de tareas: se busca en la unión, que sin árbol es lo de ops.
  const view = V.of(root)
  const doneRead = V.doneSources(view, done)
  // Un WIP sobre una tarea del árbol la nombra donde ops no la tiene: se busca también en la vista (caso 601), y en las
  // tareas ajenas que se publicaron en Review, que son lo que revisa quien tiene ese WIP (caso 605).
  const treeSlugs = view.tree ? new Set([...V.backlog(view).flatMap((one) => one.tasks).map((task) => task.slug),
    ...V.done(view, doneRead).set, ...RV.reviewing(root).map((one) => one.slug)]) : new Set()
  errors.push(...PC.validateState({
    epics, milestones, done, wips, roles, adopted: new Set(adopted),
    humanActions: humanActions.filter((row) => !row.file || row.valid), treeSlugs,
  }))
  errors.push(...PC.closedErrors(cli.value('--closed').split(',').map((one) => one.trim()).filter(Boolean),
    { milestones: V.backlog(view), done: V.done(view, doneRead) }))
  warnings.push(...AD.report({ done, epics, adopted }))
  warnings.push(...DE.doneCeremonyWarnings(done, new Set(adopted)))
  warnings.push(...DE.unprovenWarnings(done, new Set(adopted)))
  // Antes de que el recorrido pague Build para descubrirlo en Verify. Cuesta un regex sobre la cola y
  // corre en los cuatro carriles, incluidos los que saltean Ready (caso 140).
  warnings.push(...PC.unverifiableAcceptance(milestones))
  warnings.push(...PC.fullWithoutSurface(milestones))
  // Lo hecho es la unión: una tarea del árbol que cerró quien la revisó deja el WIP de quien la construyó apuntándola.
  warnings.push(...PC.staleWips(wips, V.done(view, doneRead)))
  if (view.tree) warnings.push(...unmigrated(root, milestones, humanActions))
  // El árbol de una revisión que cerró otra persona no lo retira ningún cierre de esta máquina (caso 636).
  if (view.tree) {
    warnings.push(...require('../core/review-trees').leftover(path.resolve(root, '..'), V.done(view, doneRead).set))
  }
  warnings.push(...require('../planning/links').linkWarnings(path.resolve(root, '..')))
  warnings.push(...R.coverageWarnings(path.resolve(root, '..'), done))
  errors.push(...DE.surfaceWithoutTests(done.entries, R.commitFiles(path.resolve(root, '..')), new Set(adopted)))
  warnings.push(...require('../planning/critical-surface')
    .criticalWarnings(path.resolve(root, '..'), done.entries, TODAY(), new Set(adopted)))
  const ops = path.resolve(root, '..')
  warnings.push(...DC.unknownCommitWarnings(done.entries, (items) => R.commitStatus(ops, items)))
  // Sin `RECURRING.md` no dice una palabra: una instancia que actualiza y no declara trabajo recurrente
  // no tiene por qué enterarse de que el contrato existe. Vencida avisa y no frena — lo que frena vive
  // en `HUMAN_ACTIONS.md`, y un aviso que salta siempre se termina apagando.
  // Un reclamo que nombra una tarea que no existe bloquea la cola sin que nada lo explique, y uno viejo
  // la bloquea para siempre. Lo primero es error; lo segundo avisa, porque abandonar no es un defecto.
  const claims = CL.read(root)
  errors.push(...CL.validate({ claims, milestones, done }))
  // Si cada tarea tomada tiene commits nuevos, que es lo único barato que distingue una tarea larga de
  // una abandonada. Sin repositorio resoluble el mapa queda vacío y el aviso vuelve a mirar sólo la
  // fecha, que es lo que había antes: degrada, no rompe.
  const held = claims.filter((one) => !done.set.has(one.slug))
  const activity = R.taskActivity(path.join(root, '..'), held, CL.taskBranch, CL.activitySince(held))
  warnings.push(...CL.warnings({ claims, done, today: TODAY(), activity }))
  warnings.push(...closedReservations(view, doneRead), ...orphanReservations(view))
  const recurring = RC.read(root)
  errors.push(...RC.validate(recurring))
  errors.push(...LS.validate(root))
  warnings.push(...RC.warnings(RC.status({ ...recurring, done, today: TODAY() })))
  warnings.push(...IB.warnings(root, done, config))
  warnings.push(...AD.sealWarnings(root))
  const tableRows = humanActions.filter((row) => !row.file)
  warnings.push(...R.unrecordedHumanActions(path.resolve(root, '..'), tableRows, P.withoutComments))
  warnings.push(...HA.unrecorded(root, humanActions))
  warnings.push(...AP.warnings(path.resolve(root, '..')))
  warnings.push(...TR.warnings(path.resolve(root, '..')))
  warnings.push(...MB.warnings(path.resolve(root, '..')))
  warnings.push(...CT.warnings(path.resolve(root, '..')))

  // Lo que `upgrade` conserva por estar editado deja de recibir mejoras, y eso es una deuda que no
  // avisa sola: la instancia queda con medio molde viejo y todo se ve normal. Sale acá para que se vea
  // en cada corrida y no sólo el día que alguien actualiza.
  const frozen = O.localChanges(path.resolve(root, '..'))
  if (frozen.length) {
    warnings.push(`${frozen.length} archivo(s) del molde congelados por edición local; `
      + '`upgrade` los conserva y no les trae mejoras')
  }

  // Y lo que `upgrade` no retiró porque no pudo demostrar que fuera suyo: queda ahí, sin colgar de
  // ningún mecanismo, hasta que alguien lo mueva o lo borre. Se cuenta por lo mismo que los congelados
  // — un resto que no se ve se vuelve permanente.
  const leftovers = O.RETIRED_SHARED.filter((relative) => fs.existsSync(path.join(root, '..', relative)))
  if (leftovers.length) {
    warnings.push(`${leftovers.length} ruta(s) retiradas siguen en disco con contenido tuyo `
      + `(${leftovers.join(', ')}); Cauce ya no las distribuye ni las toca`)
  }

  const integration = I.validate(path.resolve(root, '..'))
  errors.push(...integration.errors)
  warnings.push(...integration.warnings)

  errors.push(...OW.ownWorkflowErrors(path.resolve(root, '..')))
  warnings.push(...SR.competingSections(root))
  warnings.push(...SR.unreadStories(root))
  warnings.push(...SR.looseRuleHeadings(root))
  // Sobrescribir una entrada de system/ es legítimo y esperado; lo que no puede pasar es que
  // ocurra en silencio, porque esa entrada deja de recibir las mejoras del toolkit.
  // Una ADR no se reemplaza por nombre, y el error de su nombre ya dice el camino: avisar «override» lo contradiría.
  for (const override of overrides.filter((one) => one.collection !== 'planning/adr')) {
    // Y con qué se queda el proyecto: un override sano redefine lo que reemplaza, y el que deja IDs
    // afuera los retira sin decirlo. Nombrarlos es lo único que separa una decisión de un descuido.
    const retired = override.collection === 'planning/rules'
      ? SR.retiredByOverride(root, override.project)
      : []
    warnings.push(`${override.collection}/${override.project} sobrescribe ${override.system} `
      + `(override explícito)${retired.length ? `; deja de regir ${retired.join(', ')}` : ''}`)
  }
  // Un remoto con la credencial en la URL, en la instancia o en una raíz (caso 530).
  warnings.push(...require('../core/remote-credentials').remoteWarnings(path.resolve(root, '..')))
  // Lo que se adopta de un archivo sobrescrito, contra lo que el sistema dice hoy (caso 545).
  warnings.push(...ADOPTED.staleOf(path.join(root, 'rules')))
  // Y lo que instaló cada runner, contra esas mismas reglas (caso 099).
  warnings.push(...RL.staleLines(path.resolve(root, '..')))
  // Y cuánto pesa lo que ese bloque carga, cuando ya se pasó del umbral. Es la contracara de la línea que
  // `install` imprime al elegir: una instancia suma reglas de a una, cada una razonable, y el total no lo
  // mira nadie hasta que una corrida sale cara.
  warnings.push(...RL.heavyRules(path.resolve(root, '..')))
  // Misma regla para los cargos, que es donde más caro sale: un fork se hace una vez y se olvida.
  const FK = require('../agents/fork')
  for (const entry of FK.drift(path.resolve(root, '..'))) warnings.push(FK.driftLine(entry))

  warnings.push(...OB.missingSections(path.resolve(root, '..')))
  warnings.push(...OB.orphanCredentials(path.resolve(root, '..')))
  // Lo que impide leer el árbol de tareas: sin él, la cola se arma sólo con ops y nadie lo nota.
  errors.push(...V.errors(view))
  // El registro de personas no lo exige nadie todavía; si está, se valida, porque el árbol de tareas decide con él.
  const people = PE.read(path.resolve(root, '..'))
  // El que no se puede leer ya lo dijo el árbol, arriba, si el modo está prendido.
  const found = people ? (people.error ? [people.error] : PE.errors(people.registry)) : []
  errors.push(...found.filter((one) => !errors.includes(one)))
  // Como el registro de personas: nada exige la declaración de funciones, y si está se valida (caso 742).
  errors.push(...require('../planning/staffing').errors(path.resolve(root, '..')))
  warnings.push(...require('../planning/staffing').warnings(path.resolve(root, '..')))
  // Sin «yo» no hay reparto entre lo propio y lo ajeno, y lo que lo impide ya es un error de arriba.
  if (view.tree && view.tree.mounted && view.tree.me) {
    const remote = () => {
      const main = require('./tasks-sync').opsBranch(path.resolve(root, '..'))
      const read = main && require('./tasks-mark').opsDone(path.resolve(root, '..'), main)
      return read ? { slugs: read.slugs, name: `origin/${main}` } : null
    }
    const tree = TC.check(view.tree.dir, view.tree.me.key, { epics, roles, registry: people.registry, done: doneRead,
      remote })
    errors.push(...tree.errors)
    warnings.push(...tree.warnings)
  }

  // El fin de turno y el cierre de una sesión reparten por línea (casos 730 y 738): lo de otra línea no tiene quién
  // lo arregle acá. Un `check` a mano y el de CI juzgan todo. Una línea que no está declarada no reparte: no hay de
  // quién sería lo demás.
  if (cli.has('--by-line')) {
    const line = cli.value('--line')
    const declared = LT.declared(path.resolve(root, '..'))
    if (!line || Object.hasOwn(declared, line)) {
      const split = LF.split(errors, { epics, milestones, line, declared })
      errors.splice(0, errors.length, ...split.errors)
      warnings.push(...split.warnings)
    }
  }

  if (cli.has('--json')) {
    console.log(JSON.stringify({
      ok: !errors.length,
      epics: epics.length,
      queued: backlog.length,
      done: done.entries.length,
      wips: wips.map((one) => one.task),
      errors,
      warnings,
    }))
    if (errors.length) process.exit(1)
    return
  }

  for (const warning of warnings) console.warn(`⚠ ${warning}`)
  for (const error of errors) console.error(`✗ ${error}`)
  if (errors.length) fail(`\n${errors.length} error(es), ${warnings.length} advertencia(s)`, REFUSED)
  console.log(
    `✓ planning válido: ${epics.length} épica(s), ${backlog.length} tarea(s) en cola, ` +
      `${done.entries.length} terminada(s)`,
  )
}

// Con el modo prendido, la cola de ops se sigue tomando con la mecánica de antes hasta que se migra (caso 637), y su
// inbox y sus acciones humanas quedan fuera de todo alcance del árbol (caso 638): lo que `ops tasks migrate` llevaría.
function unmigrated(root, milestones, humanActions) {
  // Una entrada bajo un título de dos secciones está en las dos listas, y se lleva una vez.
  const entries = new Set(Object.values(P.inboxSections(root).entries).flat()).size
  const pending = humanActions.filter((row) => row.file && row.valid && !row.resolved).length
  const parts = [milestones.length && `${milestones.length} hito(s) en cola`,
    entries && `${entries} entrada(s) de inbox`, pending && `${pending} acción(es) humana(s) pendiente(s)`]
    .filter(Boolean)
  if (!parts.length) return []
  const why = [
    milestones.length && 'los hitos se toman con la mecánica de antes (claims/ de ops, commit y push a mano)',
    (entries || pending) && `${[entries && 'el inbox', pending && 'las acciones humanas'].filter(Boolean)
      .join(' y ')} no ${entries && !pending ? 'está' : 'están'} en ningún alcance del árbol`].filter(Boolean)
  return [`el planning/ de ops tiene ${parts.slice(0, -1).join(', ')}${parts.length > 1 ? ' y ' : ''}${parts.at(-1)} `
    + `con el modo de tareas prendido: ${why.join('; ')}. Llevalos al árbol con ops tasks migrate <ops-root> --to `
    + '<alcance>, que sin --apply sólo los lista.']
}

module.exports = { check }
