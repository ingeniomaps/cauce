'use strict'

// El estado de un planning ya leído y cuál es la tarea que sigue. Es un nivel por encima de `parser`,
// que lee un archivo por vez: acá se compone lo que hace falta para decidir, y se aplica la precedencia
// que fija el protocolo. Vivía en el CLI, donde nadie podía ejercitarlo sin lanzar un proceso.

const P = require('./parser')
const V = require('./view')

// Con árbol de tareas, la cola, lo hecho, los reclamos y el inbox salen de la vista compuesta; lo demás es de ops.
function snapshot(root) {
  const view = V.of(root)
  const milestones = V.backlog(view)
  return {
    epics: P.readEpics(root),
    milestones,
    done: V.done(view),
    wips: P.readWips(root),
    inbox: V.inbox(view),
    claims: V.claims(view),
    queued: new Set(milestones.flatMap((m) => m.tasks.map((t) => t.slug))),
  }
}


// Acciones humanas que todavía bloquean: las pendientes y también las mal escritas, porque una fila
// cuyo estado no se entiende no se puede dar por resuelta. `check` es quien las nombra.
// En modo de tareas, cada una dice además para quién es y si es urgente (caso 611).
function pendingHumanActions(root) {
  const view = V.of(root)
  const tree = Boolean(view.tree)
  // Sin `for`, la del `human/` de un equipo es de ese equipo (caso 685); la de global no es de nadie en particular.
  const assignee = (row) => row.for || (/^teams\//.test(row.scope || '') ? row.scope.slice('teams/'.length) : '')
  return V.human(view).filter((row) => !row.resolved)
    .map((row) => ({ task: row.task, state: row.state, action: row.action,
      ...(tree && assignee(row) ? { for: assignee(row) } : {}),
      ...(tree && row.urgent === 'true' ? { urgent: true } : {}) }))
}

// La línea `HUMAN` de `context`. La que es para quien lee, por su clave, un rol o un equipo suyo, lo dice (casos 611
// y 685).
function humanLine(action, me) {
  const to = !me || !action.for ? '' : action.for === me.key ? 'vos'
    : me.roles.includes(action.for) || (me.teams || []).includes(action.for) ? `vos, como ${action.for}` : ''
  return `HUMAN  ${action.task}: ${action.action}${to ? ` (para ${to}${action.urgent ? ', urgente' : ''})` : ''}`
}


// Selecciona la tarea que un runner debe ejecutar ahora, con la misma precedencia que el protocolo:
// WIP activo primero —es el mutex y manda incluso si tiene una acción humana abierta—, si no la
// primera tarea no terminada y no bloqueada recorriendo los hitos en su orden: agotado el primero,
// sigue por el que viene.
//
// Con equipo se agrega un escalón entre los dos: lo que ya reclamé va antes que lo libre, porque es lo
// que dije que iba a hacer. Y lo que reclamó otro no se ofrece — sin eso, dos runners preguntando a la
// vez reciben la misma tarea y ninguno se entera, que es la colisión que no se ve.
//
// Quién soy acá es el runner y no la persona: dos agentes en la misma máquina comparten la identidad de
// git, así que comparar por owner le devolvería a cada uno la tarea del otro como propia.
// El WIP de este runner. Uno sobre una tarea ya en DONE no es trabajo en curso: es un cierre que quedó a medias, y se
// devuelve aparte (caso 535). Ofrecerla mandaba a `claim`, que la rechaza, y `/autobuild` la retomaba como
// reanudación de una tarea cerrada.
function ownWip({ wips = [], done }, runner) {
  const own = wips.find((one) => one.runner === P.wipName(runner)) || null
  const stale = own && done.set.has(own.task) ? own.task : ''
  return { wip: stale ? null : own, stale }
}

// Las reservas propias de un hito compartido que quien las hizo ya no tiene: lo soltó quien lidera (caso 618) o él
// mismo desde otra máquina (caso 620). Quedan en su carpeta, que nadie más toca, y no ocupan: tomarlas por propias le
// daría a esta máquina una tarea de un hito que ahora es de otra persona, o de nadie.
function orphans(claims, milestones) {
  const away = new Map(milestones.filter((one) => V.shared(one) && !one.mine)
    .flatMap((one) => one.tasks.map((task) => [task.slug, V.idOf(one)])))
  return claims.filter((one) => one.scope && one.scope.startsWith('people/') && away.has(one.slug))
    .map((claim) => ({ claim, milestone: away.get(claim.slug) }))
}

// La tarea de un WIP que quedó en un hito trabajado desde otra máquina, con ese hito y esa máquina (caso 620).
function strandedOf(milestones, slug) {
  const milestone = milestones.find((one) => one.tasks.some((task) => task.slug === slug))
  return { task: slug, milestone: V.idOf(milestone), machine: milestone.held.machine || '' }
}

function currentTask({ milestones, done, wips = [], claims: all = [] }, blockers = [], runner = '') {
  const orphaned = new Set(orphans(all, milestones).map((one) => one.claim))
  const claims = all.filter((one) => !orphaned.has(one))
  // El plan de otro runner no es asunto de éste: leerlo como propio era lo que le entregaba a un agente
  // la tarea que otro estaba construyendo, con el WIP ajeno adentro y diciéndole que estaba libre.
  const { wip } = ownWip({ wips, done }, runner)
  // Con árbol de tareas, cada tarea dice de qué carpeta salió (caso 569); sin él, la tarea de siempre.
  const origin = (milestone) => (milestone.base ? { base: milestone.base, scope: milestone.scope } : {})
  const queue = milestones.flatMap((milestone) => milestone.tasks
    .map((task) => ({ ...task, hito: milestone.slug, ...origin(milestone) })))
  const mine = new Set(claims.filter((one) => runner && one.runner === runner).map((one) => one.slug))
  // El reclamo entero y no sólo su dueño: quién lo tomó alcanza para decir que la tarea está ocupada, y
  // no para decir cómo volver a ella. Eso lo dice el id desde el que se tomó, que vive en el mismo archivo.
  const others = new Map(claims.filter((one) => !mine.has(one.slug)).map((one) => [one.slug, one]))
  // Y la tarea de un hito compartido que reclamó otra persona: el reclamo es del hito entero (caso 592). O que reclamé
  // yo desde otra máquina, que `claim` niega igual: si la cola la ofreciera, se vería recién al reservarla (caso 602).
  for (const milestone of milestones.filter((one) => V.heldByOther(one) || V.elsewhere(one))) {
    const away = V.elsewhere(milestone) ? { away: true, machine: milestone.held.machine } : {}
    for (const task of milestone.tasks.filter((one) => !others.has(one.slug))) {
      others.set(task.slug, { slug: task.slug, owner: milestone.held.owner, runner: '', milestone: V.idOf(milestone),
        ...away })
    }
  }
  // Lo que es de la sesión no se le ofrece a un runner: tomarla es lanzar el recorrido que `manual` existe
  // para evitar (caso 380). Queda fuera de `pending`, así que tampoco se cuenta como tomada ni en espera; un WIP
  // sobre ella sigue mandando.
  const open = queue.filter((task) => !done.set.has(task.slug))
  const manual = open.filter((task) => task.tier === 'manual').map((task) => task.slug)
  // Y la que este runner tiene reclamada igual —la sesión trabajándola, o una corrida que murió antes de
  // soltarla— se nombra aparte: sin eso, el reclamo siguiente se niega con «este runner ya tiene» sobre una
  // tarea que ninguna línea de `context` mostraba.
  const manualHeld = manual.filter((slug) => mine.has(slug))
  // Lo que este runner reservó, o planeó, en un hito que ahora se trabaja desde otra máquina no es su tarea: `done` lo
  // niega (caso 620). Tampoco se le ofrece otra, porque `claim` la negaría por la que ya tiene.
  const awayTasks = new Set(milestones.filter(V.elsewhere).flatMap((one) => one.tasks.map((task) => task.slug)))
  const stuck = wip ? awayTasks.has(wip.task) : [...mine].some((slug) => awayTasks.has(slug) && !done.set.has(slug))
  if (wip && !stuck) {
    const active = queue.find((task) => task.slug === wip.task)
      || {
        slug: wip.task, hito: '', tier: wip.lane || '', cast: { build: '', review: [] },
        service: wip.service, acceptance: '', epic: '', criteria: [],
      }
    return { task: active, claimed: mine.has(wip.task), skipped: [], taken: [], waiting: [], manual, manualHeld }
  }
  const blocked = new Set(blockers.map((action) => action.task))
  const pending = open.filter((task) => task.tier !== 'manual' && !blocked.has(task.slug))
  // Una tarea está lista cuando todo lo que declaró depender ya está en DONE. Mientras no lo esté no se
  // le ofrece a nadie, y en particular no a otro runner: lo que sigue a una tarea en vuelo es trabajo
  // del que la tiene, y dárselo a otro produce dos ramas que se van a pisar al integrar.
  const ready = (task) => (task.depends || []).every((dep) => done.set.has(dep))
  const claimed = stuck ? null : pending.find((task) => mine.has(task.slug))
  return {
    task: stuck ? null : claimed || pending.find((task) => !others.has(task.slug) && ready(task)) || null,
    // El plan en vuelo que quedó así, con su hito: `context` lo nombra, porque no lo ofrece y sin eso calla.
    stranded: stuck && wip ? strandedOf(milestones, wip.task) : null,
    // Que la tarea devuelta ya sea mía o esté libre cambia lo que corresponde hacer con ella, y desde
    // afuera las dos se ven igual.
    claimed: Boolean(claimed),
    skipped: queue.filter((task) => !done.set.has(task.slug) && blocked.has(task.slug))
      .map((task) => task.slug),
    // Un reclamo hecho desde otro id no siempre es de otro agente: puede ser el mismo, con el id resuelto
    // distinto porque `runner()` lo deduce del árbol donde corre el proceso y en sidecar hay dos árboles
    // plausibles. Ahí el plan existe, está escrito y queda invisible para quien lo escribió. Por eso viajan
    // los dos: el id crudo, que es lo que se exporta para volver, y el plan que ese id dejó, si lo dejó.
    taken: pending.filter((task) => others.has(task.slug)).map((task) => {
      const claim = others.get(task.slug)
      const plan = claim.runner && wips.find((one) => one.task === task.slug && one.runner === P.wipName(claim.runner))
      return { slug: task.slug, owner: claim.owner, runner: claim.runner, wip: plan ? `${plan.runner}.md` : '',
        ...(claim.milestone ? { milestone: claim.milestone } : {}),
        ...(claim.away ? { away: true, machine: claim.machine, ...(mine.has(task.slug) ? { reserved: true } : {}) }
          : {}) }
    }),
    // Lo que espera a otra tarea, con cuál y quién la tiene: la tercera causa por la que una cola puede
    // no ofrecer nada, y `context` las distingue por la misma razón que distingue las otras dos.
    // El filtro garantiza que hay dependencias y que al menos una no está cerrada —sin eso la tarea
    // estaría lista y no acá—, así que buscarla no puede fallar y no lleva defensa.
    waiting: pending.filter((task) => !others.has(task.slug) && !ready(task)).map((task) => {
      const dep = task.depends.find((one) => !done.set.has(one))
      const other = others.get(dep)
      const owner = other ? other.owner : (mine.has(dep) ? 'vos' : '')
      return { slug: task.slug, dep, owner: owner || (manual.includes(dep) ? 'la sesión, a mano' : '') }
    }),
    manual,
    manualHeld,
  }
}


// Si el planning declara trabajo, en cualquiera de sus dos estados. Lo preguntan dos: el guard
// `plan-first`, para no exigir un plan donde todavía no hay de dónde sacar una tarea, y
// `automation check`, para poder decir que ese guard está inerte. Vive acá y no en el guard porque con
// dos copias una se pudre y el reporte anuncia una condición distinta de la que el guard aplica.
function hasTasks(root) {
  const view = V.of(root)
  return V.backlog(view).some((milestone) => milestone.tasks.length > 0) || V.done(view).entries.length > 0
}


module.exports = {
  ownWip, snapshot, pendingHumanActions, humanLine, currentTask, hasTasks, orphans }
