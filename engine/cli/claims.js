'use strict'

// Tomar y soltar una tarea, y ver quién tiene trabajo abierto. Los dos primeros escriben un archivo de
// coordinación, y escriben **el propio**: la cola no la tocan, porque es de lo aprobado y la promueve una
// persona. Lo único que la saca de ahí es cerrar la tarea, y eso es `ops done` (caso 537).

const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const CL = require('../planning/claims')
const R = require('../core/repos')
const ST = require('../planning/state')
const LN = require('../planning/lines')
const LT = require('../core/line-trees')
const P = require('../planning/parser')
const V = require('../planning/view')
const CT = require('./claims-tree')
const S = require('./tasks-sync')
const F = require('./tasks-fresh')
const TS = require('./tasks-state')
const { fail, planningRoot, shellWord, NOW, TODAY, USAGE, REFUSED } = require('./io')

function claim(dir, names, cli) {
  const root = planningRoot(dir)
  const [slug] = names
  if (!slug) return fail('Falta el slug. `ops claim <planning-dir> <tarea>`', USAGE)
  // `--here` integra por su cuenta, y se niega si no puede.
  if (!cli.has('--here')) F.current(path.resolve(root, '..'))
  const state = ST.snapshot(root)
  const view = V.of(root)
  // Sin modo de tareas lo que sigue a la tarea se ignora, como siempre (cambiarlo ahí es otra decisión); con él, hitos
  // o una tarea (caso 592).
  if (!view.tree && cli.has('--here')) {
    return fail('--here es del modo de tareas: mueve el reclamo de un hito compartido, y sin la clave tasks no hay '
      + 'ninguno.', USAGE)
  }
  if (!view.tree) return claimTask(root, slug, cli, state, view)
  if (cli.has('--here') && (cli.has('--line') || cli.has('--json'))) {
    return fail('--here mueve el reclamo del hito entero y no lleva --line ni --json.', USAGE)
  }
  if (cli.has('--here')) return CT.moveHere(root, names)
  const asked = CT.classify(state, [...new Set(names)])
  const unknown = asked.find((one) => !one.milestone && !one.task)
  if (unknown) {
    return fail(`${unknown.name} no está en BACKLOG: sólo se toma trabajo ya promovido.${unread(view)}`, USAGE)
  }
  const milestones = asked.filter((one) => one.milestone).map((one) => one.milestone)
  const tasks = asked.filter((one) => one.task).map((one) => one.name)
  if (milestones.length && tasks.length) {
    return fail(`${names.join(' ')} mezcla hitos y tareas: los hitos se reclaman juntos, y una tarea se toma sola.`,
      USAGE)
  }
  if (tasks.length > 1) {
    return fail(`${tasks.join(' ')} son ${tasks.length} tareas, y un runner lleva una a la vez: tomá una, o reclamá `
      + 'sus hitos juntos (ops claim <planning> <hito>…).', USAGE)
  }
  if (milestones.length) return CT.claimMilestones(root, milestones, cli, view)
  return claimTask(root, slug, cli, state, view)
}

// Con el árbol sin leer —sin montar, o sin saber quién sos— lo que no aparece puede estar ahí: se dice por qué.
const unread = ({ tree }) => (tree && tree.errors.length ? ` El árbol de tareas no se leyó: ${tree.errors[0]}` : '')

function claimTask(root, slug, cli, state, view) {
  const task = state.milestones.flatMap((milestone) => milestone.tasks).find((one) => one.slug === slug)
  if (!task) return fail(`${slug} no está en BACKLOG: sólo se toma trabajo ya promovido.${unread(view)}`, USAGE)
  // Lo mismo que contesta `context` (caso 239): si uno la ofreciera y el otro no, sólo se vería al reclamar.
  const milestone = state.milestones.find((one) => one.tasks.includes(task))
  if (V.heldByOther(milestone)) return fail(V.HELD(slug, milestone), REFUSED)
  // Mío desde otra máquina: dos máquinas reservarían tareas del mismo hito entre publicaciones (caso 602).
  if (V.elsewhere(milestone)) return fail(V.AWAY(slug, milestone), REFUSED)
  // Cerrada en el árbol, la tarea se queda en su hito hasta que se archive: no hay nada que tomar (caso 568).
  if (V.fromTree(milestone) && state.done.set.has(slug)) return fail(V.CLOSED(slug), REFUSED)
  const asked = LN.sessionLine(root, cli.value('--line'))
  if (asked.error) return fail(asked.error, USAGE)
  if (LN.scope([milestone], asked.line).hidden.length) {
    return fail(`${slug} ${LN.whereToTake(milestone)}.`, REFUSED)
  }
  const across = LN.claimsElsewhere(root).find((one) => one.slug === slug)
  if (across) {
    return fail(`${slug} la tomó ${across.owner} el ${across.started} desde otro árbol de la instancia `
      + `(${across.tree}). Si se abandonó, se suelta allá.`, REFUSED)
  }

  // No se reserva lo que todavía no se puede empezar: una tarea tomada con su dependencia en vuelo
  // bloquea la cola sin que nadie pueda avanzarla, y el runner que la tomó se queda sin poder tomar otra.
  const blocker = task.depends.find((dep) => !state.done.set.has(dep))
  if (blocker) return fail(`${slug} depende de ${blocker}, que todavía no está en DONE.`, REFUSED)
  // Y lo mismo con una fila pendiente en HUMAN_ACTIONS, que es lo que `context` ya saltea (caso 336). Salvo el
  // WIP propio: ahí `context` la sigue ofreciendo —el plan en vuelo manda— y retomarla tiene que poder.
  const from = CL.runner(asked.id, path.join(root, '..'))
  const waiting = ST.pendingHumanActions(root).find((row) => row.task === slug)
  const resuming = state.wips.some((wip) => wip.task === slug && wip.runner === P.wipName(from))
  if (waiting && !resuming) {
    return fail(`${slug} espera una acción humana: ${waiting.action} Se toma cuando la fila esté resuelta.`,
      REFUSED)
  }

  // En un hito propio o reclamado del árbol el dueño es la clave de la persona (caso 566); en uno libre, quien lo toma.
  const me = V.ownerOf(milestone) || (V.shared(milestone) ? view.tree.me.key : CL.owner(root))
  if (!me) {
    return fail('No sé quién sos. Configurá `git config user.email` o exportá CAUCE_OWNER: '
      + 'un reclamo anónimo no dice a quién preguntarle.', USAGE)
  }
  // Un runner lleva una tarea a la vez (BR-OPS-001), y exigirlo acá hace ruidosa la única forma en que
  // este contrato falla en silencio: dos agentes de la misma máquina compartiendo id porque nadie puso
  // `CAUCE_RUNNER`. Sin esto, el segundo se llevaría la tarea del primero creyéndola suya.
  //
  // La que se está pidiendo queda afuera del conteo: volver a pedir la propia es reintentar, no llevar dos.
  const holding = state.claims
    .find((one) => one.runner === from && one.slug !== slug && !state.done.set.has(one.slug))
  if (holding) {
    return fail(`este runner ya tiene ${holding.slug}. Cerrala o soltala primero; y si sos otro agente `
      + 'en la misma máquina, exportá CAUCE_RUNNER con un valor propio.', REFUSED)
  }

  // Una tarea de un hito compartido libre reclama el hito entero antes de reservarla (plan, sección 7).
  const claiming = V.shared(milestone) && !milestone.mine
  const here = claiming ? CT.machineHere(root) : {}
  if (here.error) return fail(here.error, USAGE)
  const taking = claiming ? CT.writeClaims([milestone], me, view, here.id) : { created: [] }
  if (taking.refuse) return fail(taking.refuse, REFUSED)
  const home = V.claimsHome(milestone, root)
  const target = CL.file(home, slug)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  // La de un hito compartido dice desde qué máquina se reservó: la del reclamo, que es ésta (caso 620).
  const onMachine = V.shared(milestone) ? (claiming ? here.id : milestone.held.machine) : ''
  // En el árbol, la hora de la reserva es la que lee `ops metrics` (caso 667).
  const body = CL.content({ task: slug, owner: me, runner: from, started: TODAY(), service: task.service,
    machine: onMachine, taken: home === root ? '' : NOW() })
  let reused = false
  try {
    // Reservar **es** crear el archivo, así que el único juez de quién la tiene es el archivo. `wx` falla
    // si ya está, y de ahí sale la respuesta entera: propia, ajena o perdida en la carrera.
    //
    // Sin `wx` no habría reserva: `atomicWrite` renombra encima, y dos agentes que arrancan con segundos
    // de diferencia ganarían los dos sin que ninguno se entere. Y una comprobación previa tampoco
    // alcanzaría —entre mirar y escribir queda la misma ventana—, así que sería un segundo juez que
    // adelanta un veredicto que este bloque tiene que volver a dar igual.
    fs.writeFileSync(target, body, { flag: 'wx' })
  } catch (error) {
    if (error.code !== 'EEXIST') { CT.undo(taking.created); throw error }
    const held = occupied({ root, home, target, slug, from, me, milestone })
    // Una reserva de este runner que quedó de cuando el hito se soltó (caso 618): reclamarlo otra vez la vuelve a
    // servir, así que el reclamo sigue y la reserva no se borra si no sale.
    if (!held.same || !taking.created.length) {
      CT.undo(taking.created)
      return held.same ? console.log(held.same) : fail(held.refuse, REFUSED)
    }
    reused = true
  }
  const published = taking.created.length ? CT.publish(root, taking.created, reused ? [] : [target], slug) : null
  if (published && !published.ok) return fail(published.text, REFUSED)
  console.log(`✓ ${slug} tomada por ${me}`)
  if (!cli.has('--json')) {
    if (published) console.log(`  ${CT.claimedLine([milestone], published)}`)
    // Un reclamo sin empujar no protege de nada: el otro runner lee lo que hay en su copia. Decirlo acá
    // es lo único que separa «tomé la tarea» de «creí que la había tomado». Lo de una sesión delegada lo publica quien
    // la lanzó: su rol le prohíbe empujar, y la orden contraria cada una la anotaba como desvío (caso 471). El reclamo
    // de un hito sí sale desde ella, por el canal del árbol y no por un push suyo (caso 592), y con él la reserva.
    if (process.env.CAUCE_DELEGATED !== '1' && !published) {
      console.log(`  ${V.fromTree(milestone) ? treeAdvice(root) : publishAdvice(root, `${CL.DIR}/${slug}.md`)}`)
    }
    // Y con qué id volver. Este dato lo imprimía `ops worktree` al crear el árbol; en sidecar no se crea
    // ninguno, así que ese comando no corre nunca y el id no quedaba escrito en el único momento en que
    // alguien lo tiene delante: ahora, que se acaba de guardar en el reclamo.
    console.log(`  export CAUCE_RUNNER=${shellWord(from)}`)
    // Y dónde va el plan: el nombre sale del id aplanado, y dos corridas a ciegas tuvieron que leer el motor para
    // saberlo.
    const plan = path.join(root, 'wip', `${P.wipName(from)}.md`)
    console.log(`  plan: ${path.relative(process.cwd(), plan) || plan}`)
  }
  if (!published) return
  CT.warnPace(published)
  CT.warnTooMany(root, me)
}

// La reserva ya existía: propia desde este runner (reintentar), propia desde otro, ajena, o soltada en el medio.
function occupied({ root, home, target, slug, from, me, milestone }) {
  const holder = CL.read(home).find((one) => one.slug === slug)
  // Existía al crear y ya no está: alguien la soltó entre las dos operaciones. Es una ventana de
  // microsegundos y aun así tiene respuesta, porque la alternativa es reventar con un TypeError.
  if (!holder) return { refuse: `${slug} cambió de manos mientras la pedías; volvé a intentarlo.` }
  if (holder.runner === from) return { same: `= ${slug} ya era tuya desde ${holder.started}` }
  // Mismo dueño y otro runner son dos situaciones que se ven idénticas desde acá —vos retomando la
  // sesión de ayer, o un segundo agente tuyo— y ninguna se puede distinguir mirando el archivo.
  // Retomarla sola le sacaría la tarea al otro agente; crear un runner nuevo dejaría dos trabajando lo
  // mismo. Las dos rompen trabajo, así que decide una persona y acá sólo se dice cuál es cuál.
  if (holder.owner === me) {
    return { refuse: `${slug} la tenés vos, tomada el ${holder.started} desde el runner ${holder.runner}. `
      + 'Preguntá si se retoma esa sesión —y entonces corré con ese id— o si es otro agente en '
      + `paralelo, que toma otra tarea. \`ops runners ${shellWord(path.relative(process.cwd(), root) || '.')}\` `
      + 'lista lo que hay abierto.' }
  }
  const at = V.fromTree(milestone) ? path.relative(process.cwd(), target) : `${CL.DIR}/${slug}.md`
  return { refuse: `${slug} la tomó ${holder.owner} el ${holder.started}. Si se abandonó, borrá `
    + `${at} a mano: soltar lo de otro es una decisión, no un comando.` }
}

// La reserva de una tarea del árbol la ven los runners de esta máquina, y los demás con la publicación siguiente: el
// cierre del día (caso 610) u otra antes. Es el texto paralelo al de `ops done` para lo que nadie espera.
function treeAdvice(root) {
  const when = TS.nextClosing(V.of(root).tree.dir, S.settings(path.resolve(root, '..')).tasks)
  return 'reservada en tu carpeta del árbol de tareas: la ven tus runners de esta máquina, y sale con tu cierre del '
    + `día —${when}— o con lo próximo que publiques (ops tasks sync --now lo adelanta)`
}

// Qué hacer con el reclamo para que el equipo lo vea. Sin remoto no hay a dónde empujarlo, y con
// `runner.allowPush` apagado el push lo pide una persona: decirle al agente «empujá» lo mandaba contra un guard.
function publishAdvice(root, claim) {
  const ops = path.join(root, '..')
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  const remotes = (spawnSync('git', ['-C', ops, 'remote'], { encoding: 'utf8', env }).stdout || '').trim()
  if (!remotes) return `commiteá ${claim}: sin remoto, el reclamo vale sólo en esta copia`
  let config = {}
  try { config = JSON.parse(fs.readFileSync(path.join(ops, 'ops.config.json'), 'utf8')) } catch { config = {} }
  if ((config.runner || {}).allowPush === true) return `commiteá y empujá ${claim} para que el equipo lo vea`
  return `commiteá ${claim}; para que el equipo lo vea hay que empujarlo, y con runner.allowPush apagado `
    + 'ese push lo pide una persona'
}

function release(dir, slug, cli) {
  const root = planningRoot(dir)
  if (!slug) return fail('Falta el slug. `ops release <planning-dir> <tarea>`', USAGE)
  F.current(path.resolve(root, '..'))
  // El id de un hito del árbol suelta el reclamo del hito, no una reserva (caso 592).
  if (V.of(root).tree) {
    const [named] = CT.classify(ST.snapshot(root), [slug])
    if (named.milestone) return CT.releaseMilestone(root, named.milestone)
    // El reclamo de un hito que esta vista no lee, como el de un equipo ajeno para quien lidera lo global (caso 618).
    const other = !named.task && CL.readMilestones(V.of(root).tree.dir).find((one) => one.milestone === slug)
    if (other) return CT.releaseOther(root, slug, other)
    const state = ST.snapshot(root)
    const held = state.milestones.find((one) => one.tasks.some((task) => task.slug === slug))
    // La reserva propia que quedó de un hito que ya no tengo (caso 618) se suelta como cualquier otra.
    const orphan = ST.orphans(state.claims, state.milestones).some((one) => one.claim.slug === slug)
    if (V.heldByOther(held) && !orphan) {
      return fail(`${slug} la tiene ${held.held.owner} con el hito ${V.idOf(held)}: la suelta ${held.held.owner}.`,
        REFUSED)
    }
  }
  const asked = LN.sessionLine(root, cli.value('--line'))
  if (asked.error) return fail(asked.error, USAGE)
  const from = CL.runner(asked.id, path.join(root, '..'))
  const state = ST.snapshot(root)
  const taken = state.claims.find((one) => one.slug === slug)
  if (!taken) return fail(`${slug} no está tomada por nadie.`, USAGE)
  // Una tarea en DONE ya no tiene trabajo que liberar: el reclamo no reserva nada, y quien la cierra suele ser otra
  // sesión que la de quien la tomó —el revisor que cierra lo que construyó otro—. Negárselo dejaba el reclamo que
  // `check` manda a soltar con este mismo comando (caso 412). La de una tarea en curso sigue siendo del que la tomó.
  const closed = state.done.set.has(slug)
  if (taken.runner !== from && !closed) {
    // La misma persona desde otro id no es «de otro»: es la forma en que `claim` la nombra, y la salida es su id, no
    // borrar el archivo (caso 432). Sin `--line`, que le volvería a agregar la línea al id viejo.
    // Un dueño vacío no es nadie: sin identidad de git los dos lados son '', y eso no hace tuya la tarea de otra
    // sesión.
    const view = V.of(root)
    const mine = [CL.owner(root), view.tree && view.tree.me ? view.tree.me.key : ''].filter(Boolean)
    if (taken.owner && mine.includes(taken.owner)) {
      // Salvo que la tenga la sesión de otra línea, o la principal: se suelta desde ella, y darle su id a ésta saltaría
      // la separación entre sesiones. Un id sin marca sobre una tarea de una línea es de esa línea, tomado antes de que
      // el id la llevara (caso 429): ésa sí se suelta con su id.
      const milestone = state.milestones.find((one) => one.tasks.some((task) => task.slug === slug))
      const held = LT.lineOfRunner(taken.runner) || (milestone && milestone.line) || ''
      if (held !== asked.line) {
        return fail(`${slug} la tomó la sesión ${held ? `de la línea ${held}` : 'principal'}: se suelta desde ella, `
          + `${held ? `con --line ${held}` : 'sin --line'}.`, REFUSED)
      }
      return fail(`${slug} la tenés vos, tomada el ${taken.started} desde el runner ${taken.runner}. Si esa sesión no `
        + `la retoma, soltala con su id: ${CL.releaseCommand(taken.runner, root, slug)}`, REFUSED)
    }
    const inTree = taken.base && taken.scope !== 'ops'
    const at = inTree ? path.relative(process.cwd(), path.join(taken.base, taken.at)) : taken.at
    return fail(`${slug} es de ${taken.owner}. Si se abandonó, borrá ${at} a mano.`, REFUSED)
  }
  fs.rmSync(path.join(taken.base || root, taken.at))
  console.log(closed ? `✓ ${slug} soltada: ya estaba en DONE, el reclamo no reservaba nada`
    : `✓ ${slug} soltada; volvió a la cola`)
}

// Qué runners tienen trabajo abierto, para que un agente pueda preguntar antes de inventarse un id.
//
// Es lo primero de una sesión y no lo contesta `context`: `context` responde «qué hago» para un runner ya
// elegido, y elegirlo viene antes. Sin esta lista, un agente que arranca sin `CAUCE_RUNNER` se crea uno
// nuevo y deja el trabajo de ayer huérfano, o peor, se lo pisa a otro agente que sigue corriendo.
//
// La persona elige; el agente exporta. Pedirle a una persona que escriba una variable de entorno para
// retomar su propio trabajo es hacerle hacer de intérprete.
function runners(dir, cli) {
  const root = planningRoot(dir)
  const { done, claims } = ST.snapshot(root)
  const open = claims.filter((one) => !done.set.has(one.slug))
  const today = TODAY()
  const activity = R.taskActivity(path.join(root, '..'), open, CL.taskBranch)
  const rows = open.map((one) => ({ runner: one.runner, task: one.slug, owner: one.owner, started: one.started,
    lastCommit: activity.get(one.slug) || '' }))
  if (cli.has('--json')) return console.log(JSON.stringify(rows))
  if (!rows.length) return console.log('= ningún runner tiene trabajo abierto: arrancá con un id propio')
  const width = Math.max(...rows.map((one) => one.runner.length))
  for (const row of rows) {
    const progress = row.lastCommit ? `último commit ${row.lastCommit}` : 'sin commits de la tarea'
    console.log(`${row.runner.padEnd(width)}  ${row.task}  (${row.owner}, desde ${row.started}; ${progress})`)
  }
  console.log(`\n${rows.length} runner(s) con trabajo abierto al ${today}. `
    + 'Retomá uno usando su id, o arrancá con uno propio.')
}

module.exports = { claim, release, runners }
