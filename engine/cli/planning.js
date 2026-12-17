'use strict'

// Los comandos que leen un planning y contestan sobre él: qué hay, qué toca ahora y qué vence. Todos trabajan
// sobre el mismo estado, que `planning/state.js` compone una vez; con qué se cerró una tarea está en `evidence.js`.
//
// La puerta no está acá: vive en `validate.js` porque decide en vez de informar, y con ella se fueron
// quince de los veintiún módulos que este archivo importaba.

const fs = require('node:fs')
const path = require('node:path')
const P = require('../planning/parser')
const RC = require('../planning/recurring')
const CL = require('../planning/claims')
const ST = require('../planning/state')
const PC = require('../planning/contracts')
const SF = require('../planning/surfaces')
const LS = require('../planning/lessons')
const BK = require('../planning/backlog')
const RN = require('../planning/renumber')
const LN = require('../planning/lines')
const CK = require('../planning/checkpoints')
const O = require('../core/ownership')
const V = require('../planning/view')
const R = require('../core/repos')
const DP = require('../planning/dependents')
const RV = require('../planning/reviews')
const K = require('./tasks-kept')
const PACE = require('./tasks-pace')
const F = require('./tasks-fresh')
const TS = require('./tasks-state')
const { fail, planningRoot, REFUSED, TODAY, USAGE } = require('./io')

// Estado observable de planning sin mutar nada; base común de `tree` y de sus salidas.
function treeJson({ epics, milestones, done, wips, inbox, queued, claims }) {
  const state = (slug) => done.set.has(slug) ? 'done' : queued.has(slug) ? 'queued' : 'pending'
  console.log(JSON.stringify({
    roadmap: epics.map((epic) => ({
      num: epic.num,
      title: epic.title,
      status: epic.status,
      stories: epic.stories.map((story) => ({ slug: story.slug, state: state(story.slug) })),
    })),
    backlog: milestones.map((milestone) => ({
      slug: milestone.slug,
      tasks: milestone.tasks.map((task) => ({ slug: task.slug, tier: task.tier || '' })),
    })),
    wip: wips.map((one) => ({
      task: one.task, runner: one.runner, phase: one.phase, complete: one.complete, pending: one.pending,
    })),
    inbox: { deuda: inbox.deuda, ideas: inbox.ideas, propuestas: inbox.propuestas, lecciones: inbox.lecciones },
    claims: claims.map((one) => ({ slug: one.slug, owner: one.owner, started: one.started })),
    done: done.entries.length,
  }))
}

function tree(dir, cli) {
  const root = planningRoot(dir)
  // Mismo motivo que en `context`, y por eso comparten la comprobación: sin ella un planning ausente
  // dibujaba un árbol vacío, que se lee como un roadmap sin épicas en vez de como una ruta equivocada.
  const state = ST.snapshot(root)
  if (cli.has('--json')) return treeJson(state)
  const { epics, milestones, done, wips, inbox, queued, claims } = state
  const color = process.stdout.isTTY && !cli.has('--no-color')
  const paint = (code, text) => color ? `\x1b[${code}m${text}\x1b[0m` : text
  console.log(`\n${paint('1', 'CAUCE')}\n`)
  console.log(paint('1', 'ROADMAP'))
  if (!epics.length) console.log('  (sin épicas)')
  for (const epic of epics) {
    const mark = epic.status === 'closed' ? '✓' : epic.status === 'active' ? '◐' : '●'
    console.log(`  ${mark} epic-${epic.num} ${epic.title} [${epic.status}]`)
    for (const story of epic.stories) {
      const mark = done.set.has(story.slug) ? '✓' : queued.has(story.slug) ? '▶' : '○'
      console.log(`      ${mark} ${story.slug}`)
    }
  }
  console.log(`\n${paint('1', 'BACKLOG')}`)
  if (!milestones.length) console.log('  (sin hitos activos)')
  for (const milestone of milestones) {
    console.log(`  ${milestone.heading}`)
    for (const task of milestone.tasks) console.log(`      ☐ ${task.slug}${task.tier ? ` [${task.tier}]` : ''}`)
  }
  const wipText = wips.length
    ? wips.map((one) => `▶ ${one.task} · ${one.phase} · ${one.complete}✓/${one.pending}○ (${one.runner})`).join('  ')
    : 'idle'
  console.log(`\n${paint('1', 'WIP')}  ${wipText}`)
  console.log(
    `${paint('1', 'INBOX')}  ${inbox.deuda} deuda · ${inbox.ideas} ideas · ` +
      `${inbox.propuestas} propuestas · ${inbox.lecciones} lecciones` +
      // Sin esto, doce viñetas sin nombre se veían como un inbox vacío y nadie se enteraba.
      (inbox.skipped ? `  (${inbox.skipped} sin contar: falta el nombre en **negrita**)` : ''),
  )
  if (claims.length) {
    console.log(`${paint('1', 'CLAIM')}  ${claims.map((one) => `${one.slug} · ${one.owner}`).join('  ')}`)
  }
  // Todos los pendientes, también los de otra línea: no frenan a quien mira, pero alguien los tiene que revisar.
  const waiting = CK.pending(root).map((one) => `${one.file}${one.line ? ` · línea ${one.line}` : ''}`)
  if (waiting.length) console.log(`${paint('1', 'CHECKPOINT')}  ${waiting.join('  ')}`)
  console.log(`${paint('1', 'DONE')}   ${done.entries.length} tareas\n`)
}

// Si la cerró otra persona revisándola (caso 601), la reserva propia que quedó: es la tarea que esta máquina construyó
// y nadie le avisó que se cerró. '' si no.
function leftClaim(state, slug) {
  const claim = PC.reviewerOf(state.done.entries.find((one) => one.slug === slug))
    && state.claims.find((one) => one.slug === slug && one.scope && one.scope !== 'ops')
  return claim ? ` Tu reserva ${claim.scope}/${claim.at} no reserva nada: soltala con ops release.` : ''
}

// Contexto mínimo suficiente para ejecutar una tarea, en lugar de releer roadmap, BACKLOG y WIP enteros.
function context(dir, cli) {
  const root = planningRoot(dir)
  const every = F.interval(cli.value('--sync-every'))
  if (every === null) {
    return fail(`--sync-every ${cli.value('--sync-every')}: va en segundos o minutos (45s, 10m), hasta 10m`, USAGE)
  }
  // Lo que se lista es el árbol de ahora y no el de la última vez que algo integró (caso 622).
  const fresh = F.freshen(path.resolve(root, '..'), { every })
  const state = ST.snapshot(root)
  const everyMilestone = state.milestones
  // Acotar la cola a un hito es como un equipo se reparte trabajo sin coordinarse: dos personas en hitos
  // distintos casi nunca dependen entre sí ni tocan los mismos archivos. Lo que se acota es qué se
  // ofrece, no qué se sabe: `done` sigue siendo global, así que una dependencia que vive en otro hito se
  // juzga igual de bien.
  // La línea va primero porque da el id: la sesión de una línea corre desde la misma instancia que la principal.
  const asked = LN.sessionLine(root, cli.value('--line'))
  if (asked.error) return fail(asked.error, USAGE)
  const { line } = asked
  const from = CL.runner(asked.id, path.join(root, '..'))
  const { wip: myWip, stale: staleWip } = ST.ownWip(state, from)
  const milestoneArg = cli.value('--hito')
  // Un filtro elige dónde buscar trabajo **nuevo**; no puede esconder el que ya tenés. Sin esto, pedir
  // otro hito mientras sostenías una tarea ofrecía una segunda que `claim` después se niega a dar: el
  // comando que dice qué hacer y el que lo autoriza contestaban distinto, y sólo se veía al reclamar.
  const own = state.claims.find((one) => one.runner === from && !state.done.set.has(one.slug))
  // La línea acota antes que el hito (caso 239), y con la misma excepción: lo que ya tenés no se esconde.
  const lined = LN.scope(state.milestones, line, new Set([own && own.slug, myWip && myWip.task].filter(Boolean)))
  state.claims = [...state.claims, ...LN.claimsElsewhere(root)]
  let milestoneSkipped = ''
  if (milestoneArg) {
    const exists = state.milestones.find((one) => one.slug === milestoneArg)
    // Un hito mal escrito devolvería «sin tarea disponible», que es indistinguible de un hito terminado.
    if (!exists) {
      const available = state.milestones.map((one) => one.slug).join(', ') || '(ninguno)'
      return fail(`el hito ${milestoneArg} no existe. Hay: ${available}`, USAGE)
    }
    if (lined.hidden.includes(exists)) return fail(`el hito ${milestoneArg} ${LN.whereToTake(exists)}`, REFUSED)
  }
  state.milestones = lined.milestones
  if (milestoneArg) {
    if (own) milestoneSkipped = `${milestoneArg} no se aplica: ya tenés ${own.slug} tomada`
    else state.milestones = state.milestones.filter((one) => one.slug === milestoneArg)
  }
  const holding = CK.holding(root, line)
  const [held] = holding
  const humanActions = ST.pendingHumanActions(root)
  const me = CL.owner(root)
  // En modo de tareas lo propio del árbol lleva la clave de la persona y lo de ops el email: las dos son «vos».
  const view = V.of(root)
  const self = view.tree
  const selves = [me, self && self.me ? self.me.key : ''].filter(Boolean)
  const { task: picked, skipped, claimed, taken, waiting: waits, manual, manualHeld, stranded } = ST.currentTask(state,
    humanActions, from)
  // Mi WIP sobre una tarea ajena en Review es una revisión (caso 605): la tarea sale del árbol, con su aceptación, y no
  // de lo que `currentTask` arma en blanco desde el WIP.
  const reviewed = myWip && self && self.me
    ? RV.reviewing(root).find((one) => one.slug === myWip.task && one.wipFile === `wip/${myWip.runner}.md`) : null
  const task = reviewed ? { ...reviewed.task, criteria: reviewed.task.criteria || [], hito: reviewed.milestone,
    file: `backlog/${reviewed.milestone}.md`, base: path.join(self.dir, reviewed.scope) } : picked
  // Sin reserva que lo diga, a quién preguntar es el dueño del hito de la dependencia (caso 593): la reserva de otra
  // persona vive en su carpeta, que esta vista no lee. El árbol entero se lee sólo si hace falta.
  const everyTask = self && self.me && waits.some((one) => !one.owner) ? DP.treeTasks(view) : []
  const waiting = waits.map((one) => {
    const owner = one.owner ? '' : DP.ownerOf(everyTask, one.dep)
    return owner && owner !== self.me.key ? { ...one, owner } : one
  })
  // Su hito sale de la cola entera: `state.milestones` ya quedó acotada a la línea y al hito pedido.
  const where = task && everyMilestone.find((milestone) => milestone.tasks.some((one) => one.slug === task.slug))
  const epic = task ? state.epics.find((candidate) => candidate.num === task.epic) : null
  const criteria = epic ? epic.criteria.filter((criterion) => task.criteria.includes(criterion.id)) : []
  const report = {
    // Toda la cola trabada por una persona no es lo mismo que no tener cola, y decir lo segundo manda a
    // buscar trabajo que no existe en vez de a resolver la fila que lo destraba.
    blocked: held ? 'awaiting-review' : (!task && skipped.length ? 'blocked-on-human' : ''),
    // Cuál frena, relativo al planning. Sin esto la parada decía «hay un checkpoint sin resolver» y con dos
    // líneas nadie sabía de qué hito ni de quién (caso 347).
    checkpoint: held ? held.file : '',
    // Todos los que frenan: quien acaba de escribir uno necesita saber si el suyo está entre ellos, y con
    // otro pendiente adelante el primero no se lo dice.
    checkpoints: holding.map((one) => one.file),
    task: task && {
      slug: task.slug, hito: task.hito, tier: task.tier, cast: task.cast, service: task.service,
      // El repositorio que `autobuild` le dicta a cada paso sin árbol de línea (caso 736).
      home: R.repoOf(path.resolve(root, '..'), task.service),
      // En qué archivo de la cola vive, que es donde se clasifica, se parte y se cierra (caso 212).
      file: task.file,
      // De un hito propio del árbol, `file` es relativo a su carpeta y la entrada va a la raíz del árbol (caso 569).
      // También antes de reclamar el hito: `file` es relativo a su carpeta, y sin `base` Classify lo buscaba en ops.
      ...(V.fromTree(where)
        ? { base: task.base, doneFile: path.join(V.doneHome(where, root), 'done', `${task.slug}.md`) } : {}),
      ...(reviewed ? { base: task.base, doneFile: path.join(self.dir, 'done', `${task.slug}.md`) } : {}),
      // Tomarla reclama su hito compartido entero (caso 592): `claim` lo dice, y `context` lo anuncia.
      ...(V.shared(where) && !where.held ? { claimsMilestone: V.idOf(where) } : {}),
      // Una tarea puede heredar su aceptación del criterio citado; el runner necesita el texto, no la cita.
      acceptance: task.acceptance || criteria.map((criterion) => criterion.text).join(' '),
      // Las decisiones que la línea ya tomó. Viaja con la tarea y no aparte porque es de ella: quien la
      // reciba tiene que poder leerla al lado de su aceptación, que es contra lo que se contrasta.
      description: task.description || '', epic: task.epic,
    },
    criteria, milestoneSkipped,
    // El título nombra el tema; el contexto dice contra qué se construye, que es lo que separa cumplir
    // un criterio de cumplir su letra. Viaja acá porque el ejecutor tiene prohibido ir a buscarlo:
    // `autobuild` le dice que lea cuatro archivos una sola vez y nada más, y el roadmap no es ninguno.
    epic: epic ? { num: epic.num, title: epic.title, status: epic.status, context: epic.context } : null,
    ...(reviewed ? { review: { owner: reviewed.owner, branch: reviewed.branch, pr: reviewed.pr,
      commit: reviewed.commit, tree: reviewed.tree } } : {}),
    // El WIP que este runner tiene, no el de la instancia: es lo único que le corresponde continuar.
    // Uno sobre un hito que se trabaja desde otra máquina no está activo acá y va aparte (caso 620): contado como
    // activo, `autobuild` recibía un plan en vuelo sin tarea.
    wip: myWip && !stranded ? { phase: myWip.phase, complete: myWip.complete, pending: myWip.pending } : null,
    ...(stranded ? { strandedWip: { file: `wip/${P.wipName(from)}.md`, ...stranded } } : {}),
    // Dónde va su plan. Lo dice el motor porque el nombre sale del id del runner, y quien escribe el
    // plan —un workflow— no tiene por qué saber cómo se deriva.
    // Y con qué id contestó: `autobuild` lo dicta con `--runner-id` en cada comando (caso 606).
    runner: from, wipFile: `wip/${P.wipName(from)}.md`, staleWip,
    // Una tarea cerrada en el árbol sigue en su hito hasta que se archive (caso 568): contada, la cola parecía tener
    // trabajo que nadie podía tomar, y `autobuild` paraba en `queue-unavailable` (caso 569, corrida real).
    queued: state.milestones.reduce((total, milestone) => total + milestone.tasks
      .filter((one) => !(V.fromTree(milestone) && state.done.set.has(one.slug))).length, 0),
    blockedTasks: skipped,
    humanActions,
    owner: me,
    // El día de hoy, para quien no tiene reloj. Un workflow no puede llamar a `new Date` —una puerta se
    // lo impide, porque su salida dejaría de ser reproducible— y necesita la fecha para cerrar una tarea.
    // Sale de acá y no del modelo: es un dato mecánico, y pedírselo a un agente es invitarlo a inventarlo.
    today: TODAY(),
    // De qué línea es este árbol y qué hitos no se le ofrecen por ser de otra: sin decirlo, una cola acotada
    // se lee igual que una cola terminada.
    line,
    ...(asked.legacy ? { lineWarning: LN.LEGACY(line) } : {}),
    otherLines: lined.hidden.map((one) => one.slug),
    // Dónde anota la persona su inbox y sus acciones humanas en modo de tareas: su carpeta del árbol (caso 569).
    ...(self && self.me ? { writeTo: path.join(self.dir, 'people', self.me.key) } : {}),
    claimed, taken, waiting,
    // Lo que la cola tiene y no ofrece porque lo hace la sesión (caso 380): sin nombrarlo, la cola con sólo
    // eso se lee como terminada.
    manual,
    manualHeld,
    // Sólo las vencidas: la fila que todavía no vence no tiene nada que decirle a quien va a tomar una
    // tarea, y una recurrencia que hablara siempre sería ruido en el único comando que se corre en cada
    // vuelta. Que aparezca es la señal.
    recurring: RC.status({ ...RC.read(root), done: state.done, today: TODAY() })
      .filter((one) => one.overdue),
    // La próxima sin promover: se nombra, no se encola, igual que la recurrencia de arriba y por su
    // mismo criterio. Por qué no la encola una máquina está en la fase Pick de `autobuild`.
    nextEpic: (!task && [...state.epics].filter((one) => one.status === 'open')
      .sort((a, b) => String(a.num).localeCompare(String(b.num)))[0]) || null,
    // Sólo en el JSON: lo leen los recorridos que escriben en el INBOX, para no repetir un nombre, tampoco del árbol.
    inbox: V.inboxSections(view).heads,
    // Las reglas que rigen, con los overrides resueltos. Van acá porque `autobuild` ya lee este comando y
    // tiene prohibido abrir otros archivos para completar su contrato (caso 105).
    rules: O.effectiveRules(path.resolve(root, '..')),
    // Las superficies críticas que declaró la empresa (caso 205). Viajan acá por lo mismo que `rules`.
    surfaces: SF.criticalSurfaces(path.resolve(root, '..')),
  }
  // Lo que `ops tasks sync` retuvo en esta máquina (caso 621): antes lo nombraba sólo el sync que lo retuvo.
  const retained = self && self.mounted ? K.pending(self.dir) : null
  if (retained) {
    report.kept = [...retained.kept, ...retained.staged.map((one) => ({ ...one, code: 'staged' })),
      ...retained.leftovers.map((rel) => ({ path: rel, code: 'leftover' }))]
    if (retained.error) report.keptError = retained.error
  }
  // Quien lidera ve quién de su alcance pasó de 3 commits en un día de la semana (caso 613, decisión 2), y todos, quién
  // puso acciones humanas urgentes en la semana (caso 611).
  if (self && self.mounted && self.me) Object.assign(report, PACE.context(path.resolve(root, '..'), self))
  if (fresh.outcome !== 'off') {
    report.treeSync = { outcome: fresh.outcome, at: fresh.at ? new Date(fresh.at).toISOString() : '',
      failure: fresh.failure }
  }
  const missing = fresh.outcome === 'off' ? null : F.missing(path.resolve(root, '..'), view)
  if (missing) report.opsMissing = missing
  // Lo propio que lleva días sin salir, y el cierre del día que está esperando (caso 610).
  if (self && self.mounted) report.local = TS.local(self.dir, new Date())
  // Lo que envejece: el reclamo que quien lidera puede soltar, y lo propio que no se archiva solo (casos 618 y 624).
  if (self && self.mounted && self.me) Object.assign(report, require('./tasks-age').context(view, TODAY(), state.done))
  // Lo que dejó el último sync despegado (caso 615): sin esto, su error no lo ve nadie.
  const background = self && self.mounted ? TS.backgroundLines(TS.backgroundOf(self.dir),
    { paths: report.local.paths, published: TS.read(self.dir).published }) : []
  if (background.length) report.backgroundSync = background
  if (cli.has('--json')) return console.log(JSON.stringify(report))
  if (staleWip) {
    console.log(`STALE  ${report.wipFile} apunta a ${staleWip}, que ya está en done/. `
      + `${PC.staleAdvice(state.done, staleWip)}${leftClaim(state, staleWip)}`)
  }
  const rules = () => console.log(`RULES  ${report.rules.join(', ') || '(ninguna)'}`)
  if (retained) for (const one of K.lines(retained)) console.log(one)
  for (const one of [...PACE.lines(report.pace), ...PACE.urgentLines(report.urgent)]) console.log(one)
  for (const one of [...F.lines(fresh), ...F.opsLines(missing), ...TS.lines(report.local || {}), ...background,
    ...(self && self.me ? require('./tasks-age').lines(report, report.today) : [])]) console.log(one)

  if (report.blocked === 'awaiting-review') {
    const body = P.read(path.join(root, held.file)).replace(/^---\n[\s\S]*?\n---\n/, '')
    const first = body.split('\n').find((one) => one.trim() && !one.startsWith('#')) || ''
    return console.log(`BLOCKED  awaiting-review — ${held.file}: ${first.trim()}`)
  }
  if (report.blocked === 'blocked-on-human') {
    const row = humanActions.find((action) => skipped.includes(action.task)) || humanActions[0]
    return console.log(`BLOCKED  blocked-on-human — ${row.task}: ${row.action}`)
  }
  // Sin tarea no se corta la salida: las acciones humanas van igual. Estaban después del `return`, así
  // que una instancia recién arrancada —`onboard` deja filas pendientes y ninguna tarea todavía—
  // respondía «sin tarea disponible» y se tragaba las siete cosas que una persona tenía que desbloquear.
  // Es el comando que existe para decir qué toca ahora, contestando «nada» cuando lo que toca es eso.
  // Tu propio nombre en una tarea «ajena» es la señal de que sos vos desde otro runner, y sin decirlo se
  // lee como que alguien te ganó la tarea.
  // El dueño vacío no cuenta como tuyo, por lo mismo que en `engine/cli/claims.js`.
  const mine = (one) => Boolean(one.owner) && selves.includes(one.owner)
  const ownerLabel = (one) => (mine(one) ? `${one.owner} — vos, desde otro runner` : one.owner)
  // Lo de un hito mío reclamado desde otra máquina no es de otro runner: se toma pasándolo a ésta (caso 602).
  // Y si la reservó este runner, la reserva quedó acá y es lo único que se puede hacer desde ésta (caso 620).
  const awayLabel = (one) => `${one.owner} — vos, hito ${one.milestone} desde ${one.machine
    ? `la máquina ${one.machine}` : 'una máquina que el reclamo no dice'}: ${one.reserved ? 'tu reserva quedó en esta '
    + `máquina: soltala con ops release <planning> ${one.slug}, o pasá el hito con ` : ''}ops claim <planning> `
    + `${one.milestone} --here`
  // Que el reclamo sea tuyo desde otro id ya se decía; que además haya un **plan escrito** bajo ese id, no.
  // Esa es la mitad que cuesta la sesión: los pasos ya hechos están en un archivo que nadie nombra, y el id
  // que lo recupera es justo el que esta sesión no supo deducir. Los dos datos están en el reclamo.
  const takenOnes = () => {
    for (const one of report.taken) {
      console.log(`TAKEN  ${one.slug} (${one.away ? awayLabel(one)
        : `${ownerLabel(one)}${one.milestone ? `, hito ${one.milestone}` : ''}`})`)
      if (!mine(one) || !one.wip) continue
      const session = { line: report.line, legacy: asked.legacy, wipFile: report.wipFile,
        busy: Boolean(myWip) && myWip.task !== one.slug, moved: Boolean(myWip) && myWip.task === one.slug }
      console.log(`PLAN   ${one.slug}: su plan está en wip/${one.wip}${LN.resumeAdvice(one, session, root)}`)
    }
  }
  const wait = () => {
    for (const one of report.waiting) {
      console.log(`WAIT   ${one.slug}: espera a ${one.dep}${one.owner ? ` (${one.owner})` : ''}`)
    }
  }
  const byHand = () => {
    for (const slug of report.manual) {
      console.log(`MANUAL ${slug}: la hace la sesión, sin agentes${report.manualHeld.includes(slug)
        ? ` — reclamada por este runner: terminala o soltala con \`ops release <planning> ${slug}\`` : ''}`)
    }
  }
  const due = () => {
    for (const one of report.recurring) {
      const when = one.overdueDays === 0 ? 'vence hoy' : `vencida hace ${one.overdueDays} día(s)`
      console.log(`DUE    ${one.id}: ${when}${RC.watcher(one)}`)
    }
  }
  const lines = () => {
    if (!report.line && !report.otherLines.length) return
    console.log(`LINE   ${report.line || '(ninguna)'}${report.otherLines.length
      ? ` — de otras líneas, no se ofrecen: ${report.otherLines.join(', ')}` : ''}`)
    if (report.lineWarning) console.log(`       ⚠ ${report.lineWarning}`)
  }
  if (!report.task) {
    console.log('TASK   (sin tarea disponible)')
    const lost = report.strandedWip
    if (lost) console.log(`WIP    ${lost.file} apunta a ${lost.task}, del hito ${lost.milestone}, que se trabaja desde `
      + `${lost.machine ? `la máquina ${lost.machine}` : 'una máquina que el reclamo no dice'}: pasá el hito a ésta `
      + `con ops claim <planning> ${lost.milestone} --here, o escribí status: IDLE en ese plan para tomar otra tarea`)
    lines()
    const { nextEpic: next } = report
    if (next) console.log(`EPIC   ${next.num}: ${next.title} — sin promover`)
    // Mismo motivo que `blocked` arriba, con otra causa: acá la cola no la traba una persona, la tiene
    // el equipo, y lo que corresponde es hablar con quien la tiene.
    takenOnes()
    wait()
    byHand()
    for (const action of report.humanActions) console.log(ST.humanLine(action, self && self.me))
    due()
    return rules()
  }
  console.log(`TASK   ${report.task.slug}${report.task.tier ? ` [${report.task.tier}]` : ''}` +
    `${report.task.service ? `  service: ${report.task.service}` : ''}` +
    `${report.task.hito ? `  hito: ${report.task.hito}` : ''}`)
  if (report.task.cast.build) {
    const review = report.task.cast.review
    console.log(`CAST   ${report.task.cast.build}${review.length ? ` → ${review.join(', ')}` : ''}`)
  }
  if (report.epic) console.log(`EPIC   ${report.epic.num} ${report.epic.title} [${report.epic.status}]`)
  // Entera y sin recortar, que es lo que hace el resto de esta salida con la aceptación y los criterios.
  // Recortar sería la conducta nueva, y no hay dónde cortar: la sección es una lista de viñetas y la
  // primera no resume a las otras. Si crece de más, el que tiene que ponerle techo es el molde.
  for (const line of (report.epic?.context || '').split('\n')) {
    if (line.trim()) console.log(`CTX    ${line.trim()}`)
  }
  if (report.task.acceptance) console.log(`ACEPT  ${report.task.acceptance}`)
  for (const criterion of criteria) console.log(`${criterion.id.padEnd(6)} ${criterion.text}`)
  const wip = report.wip ? `${report.wip.phase} · ${report.wip.complete}✓/${report.wip.pending}○` : 'idle'
  console.log(`WIP    ${wip}`)
  if (milestoneSkipped) console.log(`HITO   ${milestoneSkipped}`)
  lines()
  console.log(reviewed ? `CLAIM  en Review de ${reviewed.owner}: cerrala con ops done <planning> ${task.slug} `
    + `--fields <archivo>${asked.id ? ` --line ${asked.id}` : ''} --reviewer` : report.claimed
    ? `CLAIM  tuya desde el reclamo (${report.owner})`
    : `CLAIM  libre — tomala con \`ops claim <planning> ${report.task.slug}\``
      + `${report.task.claimsMilestone ? `: reclama el hito ${report.task.claimsMilestone} entero` : ''}`)
  takenOnes()
  wait()
  byHand()
  if (report.blockedTasks.length) console.log(`SKIP   ${report.blockedTasks.join(', ')} (acción humana abierta)`)
  for (const action of report.humanActions) console.log(ST.humanLine(action, self && self.me))
  due()
  rules()
}

// Qué trabajo recurrente vence, y la línea con la que se promueve. Emite esa línea y no la escribe:
// `BACKLOG.md` es la cola de lo aprobado y la escribe una persona — ningún comando del motor la toca,
// ni siquiera `integration promote`, que aterriza en el roadmap. Pegarla es el acto de promoción.
function recurring(dir, cli) {
  const root = planningRoot(dir)
  const file = RC.read(root)
  if (!file.exists) return console.log(`= este planning no declara trabajo recurrente (${RC.FILE})`)
  const state = RC.status({ ...file, done: P.readDone(root), today: TODAY() })
  const promote = cli.value('--promote')
  if (promote) {
    const one = state.find((candidate) => candidate.id === promote)
    if (!one) return fail(`${RC.FILE} no declara ${promote}`, USAGE)
    // La línea sale sola por stdout para que se pueda pegar o redirigir sin recortar nada; el destino,
    // que es lo único que falta decidir, va por stderr.
    console.error(`Pegala en el hito que corresponda, en backlog/<hito>.md o en BACKLOG.md:`)
    return console.log(RC.taskLine(one, TODAY().slice(0, 7)))
  }
  if (cli.has('--json')) return console.log(JSON.stringify(state))
  if (!state.length) return console.log(`= ${RC.FILE} no declara ninguna fila legible`)
  for (const one of state) {
    const when = one.overdue
      ? (one.overdueDays === 0 ? 'vence hoy' : `vencida hace ${one.overdueDays} día(s)`)
      : `vence ${one.due}`
    const last = one.last ? `última ${one.last}` : 'nunca corrió'
    const held = one.postponed ? `, postergada ${one.postponed}` : ''
    console.log(`${one.overdue ? 'DUE' : 'OK '}  ${one.id.padEnd(16)} ${when}  (${last}${held})${RC.watcher(one)}`)
  }
}

// Qué regla se mandó a corregir en más de una tarea y todavía no tiene lección (caso 214). Lo usa el cierre
// de `autobuild` para anotarla en el INBOX; una persona lo corre para ver lo mismo sin esperar una corrida.
function lessons(dir, cli) {
  const root = planningRoot(dir)
  const found = LS.candidates(root)
  if (cli.has('--json')) return console.log(JSON.stringify(found))
  if (!found.proposals.length) console.log(`= ninguna regla se corrigió en ${LS.THRESHOLD} tareas o más sin lección`)
  for (const one of found.proposals) {
    console.log(`${one.name}  ${one.ref} — ${one.tasks.length} tareas: ${one.tasks.join(', ')}`
      + (one.reopened ? ' (rechazada antes; hay tareas nuevas)' : ''))
  }
  if (found.criteria.length) {
    console.log(`\n${found.criteria.length} corrección(es) de criterio, sin regla: ver si alguna se repite`)
    for (const one of found.criteria) console.log(`  ${one.task}: ${one.detail}`)
  }
}

// Mueve una épica a otro número con las tareas que la citan (caso 217). Lo corre una persona al ver el
// duplicado en `check`; el porqué de cada paso está en `engine/planning/renumber.js`.
function renumberEpic(dir, epic, num) {
  const root = planningRoot(dir)
  if (!epic || !num) return fail('Uso: ops renumber-epic <planning-dir> <epic-NNN-slug> <NNN>', USAGE)
  const result = RN.plan(root, epic, num)
  if (result.error) return fail(`${result.error}: no se movió nada.`, REFUSED)
  RN.apply(result)
  console.log(`✓ ${path.relative(root, result.from)} → ${path.relative(root, result.to)}`)
  // Lo reescrito dentro de la épica se nombra donde quedó, no donde estaba.
  const now = (file) => (file.startsWith(result.from) ? result.to + file.slice(result.from.length) : file)
  for (const one of result.edits) console.log(`  reescrito ${path.relative(root, now(one.file))}`)
  console.log('Corré check: las citas en prosa que no nombran el archivo no se tocan.')
}

// Pasa cada hito de `BACKLOG.md` a su archivo en `backlog/` (caso 212). Es la migración de una instancia
// que ya existe, y la corre quien la opera: `upgrade` no reescribe la cola de nadie. No pisa nada —si un
// archivo de hito ya existe, no escribe ninguno— y `check` corre después igual que siempre.
function splitBacklog(dir) {
  const root = planningRoot(dir)
  const { backlog, files } = BK.splitBacklog(P.read(path.join(root, 'BACKLOG.md')))
  if (!files.length) return console.log('= BACKLOG.md no tiene hitos que partir')
  // El mismo hito dos veces iría al mismo archivo, y el segundo pisaría al primero: sus tareas no quedarían
  // en ningún lado. Se niega antes de escribir, con el hito nombrado.
  const twice = [...new Set(files.map((one) => one.slug).filter((slug, i, all) => all.indexOf(slug) !== i))]
  if (twice.length) {
    return fail(`BACKLOG.md tiene el hito ${twice.join(', ')} más de una vez: no se escribió nada. Juntá esas `
      + 'secciones en una y volvé a correr.', REFUSED)
  }
  const taken = files.filter((one) => fs.existsSync(path.join(root, one.file)))
  if (taken.length) {
    return fail(`ya existen ${taken.map((one) => one.file).join(', ')}: no se escribió nada. Mové a mano esos `
      + 'hitos o borrá esos archivos y volvé a correr.', REFUSED)
  }
  fs.mkdirSync(path.join(root, 'backlog'), { recursive: true })
  for (const one of files) fs.writeFileSync(path.join(root, one.file), one.text)
  fs.writeFileSync(path.join(root, 'BACKLOG.md'), backlog)
  for (const one of files) console.log(`✓ ${one.file}`)
  console.log(`${files.length} hito(s) pasaron a backlog/. Corré "ops check" y commiteá el cambio.`)
}

module.exports = { tree, context, recurring, lessons, renumberEpic, splitBacklog }
