'use strict'

const fs = require('node:fs')
const P = require('./parser')
const RN = require('./renumber')
const { PLACEHOLDERS } = require('../core/onboarding')
const { acceptanceConditions, OUT_OF_VERIFY } = require('./acceptance')
const { doneEntryErrors } = require('./done-entry')

// Lo que sólo existe después de Verify: el registro de la tarea, no su producto. `done/<slug>.md` lo
// escribe Done, el commit lo escribe Commit y el reclamo se libera al cerrar, así que una aceptación que
// pida verlos pide algo que en Verify todavía no puede estar.
const POST_VERIFY = [
  [/\bplanning\/done\b|\bdone\/|\bentrada de DONE\b/i, 'planning/done/'],
  [/\bla evidencia\b|\bevidencia registrada\b/i, 'la evidencia'],
  [/\bel commit\b|\bcommitead[oa]\b/i, 'el commit'],
  [/\bel reclamo\b|\bclaims\//i, 'el reclamo'],
]

// Una condición de aceptación que nombra el registro en vez del producto no se puede cumplir nunca: se
// comprueba en Verify, que corre antes que Commit y que Done. El recorrido lo detecta —y hace bien—, pero
// recién ahí: en la corrida que originó esto fueron 1,2 M de tokens y once agentes para terminar con el
// trabajo hecho, sin commit y sin poder cerrar (caso 140).
//
// Avisa y no falla, por lo mismo que el aviso de HUMAN_ACTIONS resueltas sin commit —que nació del 121,
// el mismo daño y el mismo tamaño—: el patrón es de texto y una aceptación legítima puede mencionar la
// palabra sin depender de ella. Un aviso que salta siempre se termina apagando.
//
// Se juzga condición por condición y no la aceptación entera, que es el grano con el que Verify contrasta
// —su `uncovered` enumera criterios—: las aceptaciones reales traen varias y marcar el párrafo completo
// señala a las que están bien por vecindad. Y la marca se busca en la condición, no en la tarea, para que
// excluir una no exima a las demás.
//
// Lo que corresponde casi siempre no es borrar la cláusula sino moverla: `tests:`, `qa:` y `commit:` de
// DONE ya exigen ese registro (PROTOCOL), así que repetirlo en la aceptación no agrega garantía — agrega
// un bloqueo. Cuando sí corresponde dejarla, se declara y pasa en silencio.
function unverifiableAcceptance(milestones = []) {
  const warnings = []
  for (const milestone of milestones) {
    for (const task of milestone.tasks || []) {
      for (const condition of acceptanceConditions(task.acceptance)) {
        if (OUT_OF_VERIFY.test(condition)) continue
        const names = POST_VERIFY.filter(([pattern]) => pattern.test(condition))
        if (!names.length) continue
        warnings.push(`BACKLOG ${task.slug}: una condición nombra ${names.map(([, what]) => what).join(', ')}`
          + ', que existe después de Verify, así que no se puede comprobar cuando se la comprueba. Eso va '
          + 'en tests:, qa: o commit: de su entrada de DONE, que ya lo exigen; si de verdad va acá, '
          + 'declaralo con "(fuera de verify: <razón>)"')
      }
    }
  }
  return warnings
}

// Lo que gana `full`, según OPS-006: escrito en la línea, el carril caro deja de poder ganarse por tema (caso 678).
const FULL_SURFACES = ['contrato', 'datos', 'autenticación', 'permisos', 'borde']
const plain = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

function fullWithoutSurface(milestones = []) {
  const warnings = []
  const known = FULL_SURFACES.map(plain)
  const choices = `"(superficie: ${FULL_SURFACES.join('|')})"`
  for (const milestone of milestones) {
    for (const task of milestone.tasks || []) {
      if (task.tier !== 'full' || known.includes(plain(task.surface || ''))) continue
      warnings.push(task.surface
        ? `BACKLOG ${task.slug}: es full y «${task.surface}» no es una de las cinco superficies; usá ${choices}, `
          + 'una sola, o bajale el carril'
        : `BACKLOG ${task.slug}: es full y no dice qué cruza; agregá ${choices}, una sola, o bajale el carril`)
    }
  }
  return warnings
}

// Un WIP activo sobre una tarea que ya está en `done/`: la sesión se cortó entre escribir la entrada y dejarlo en IDLE
// (caso 535). Es aviso y no error, porque el WIP no viaja por git y lo que se repara es local.
const STALE_ADVICE = 'El cierre quedó a medias: dejá el WIP en status: IDLE (PROTOCOL, punto 4 de los gates de '
  + 'arranque); lo que sigue es la cola.'
// Quién cerró una entrada revisándola, o '' (caso 601).
const reviewerOf = (entry) => (((entry && entry.raw) || '').match(/^[^\S\n]+reviewer:[^\S\n]*(\S+)/m) || [])[1] || ''
// Si la cerró quien la revisó, el cierre está completo: lo único que quedó es el WIP de esta máquina, que nadie pasó a
// IDLE porque era de otra persona.
const REVIEWED_ADVICE = (who) => `La cerró ${who}, que la revisó: no quedó nada a medias. Dejá el WIP en status: IDLE; `
  + 'lo que sigue es la cola.'
const staleAdvice = (done, slug) => {
  const who = reviewerOf((done.entries || []).find((one) => one.slug === slug))
  return who ? REVIEWED_ADVICE(who) : STALE_ADVICE
}
function staleWips(wips = [], done = { set: new Set() }) {
  return wips.filter((wip) => done.set.has(wip.task))
    .map((wip) => `wip/${wip.runner}.md: ${wip.task} ya está en done/. ${staleAdvice(done, wip.task)}`)
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// En `teams/` y `global/` del árbol el id de un hito lleva adelante la clave de quien lo creó (plan, sección 5).
const SHARED_SLUG = /^[a-z0-9][a-z0-9_-]*\.[a-z0-9]+(?:-[a-z0-9]+)*$/

function duplicates(values) {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))]
}

function validateEpic(epic, done = new Set()) {
  const at = `roadmap/${epic.file}`
  const errors = []
  const named = epic.file.match(/^epic-(\d{3})-/)
  if (named && named[1] !== epic.num) {
    errors.push(`${at}: el nombre indica ${named[1]} pero el frontmatter declara ${epic.num || 'vacío'}`)
  }
  for (const id of duplicates(epic.criteria.map((criterion) => criterion.id))) {
    errors.push(`${at}: criterio duplicado ${id}`)
  }
  for (const slug of duplicates(epic.stories.map((story) => story.slug))) {
    errors.push(`${at}: historia duplicada ${slug}`)
  }
  const covered = new Set(epic.stories.flatMap((story) => story.criteria))
  for (const criterion of epic.criteria) {
    if (!covered.has(criterion.id)) errors.push(`${at}: ${criterion.id} no está cubierto por ninguna historia`)
  }
  // Un borrador se escribe con los bordes marcados; activarla es decir que ya no quedan. Cerrarla con uno
  // adentro es peor: la evidencia queda apoyada sobre algo que nadie decidió.
  if (epic.status !== 'open' && epic.placeholders && epic.placeholders.length) {
    errors.push(`${at}: ${epic.status} con ${epic.placeholders.length} marcador(es) sin resolver `
      + `— "${epic.placeholders[0]}"`)
  }
  if (epic.status === 'closed') {
    const missing = epic.stories.filter((story) => !done.has(story.slug))
    if (missing.length) errors.push(`${at}: closed sin evidencia para ${missing.map((story) => story.slug).join(', ')}`)
  }
  return errors
}

// Las dependencias declaradas, contra lo que existe y contra sí mismas. Dos errores distintos y los dos
// dejan tareas que no se le ofrecen a nadie: una que depende de algo que no existe no está lista nunca, y
// un ciclo se traba entero. Las dos se ven como una cola que no avanza y sin causa visible.
function dependencyErrors(milestones, done) {
  const errors = []
  const tasks = milestones.flatMap((milestone) => milestone.tasks)
  const queued = new Map(tasks.map((task) => [task.slug, task.depends || []]))
  for (const task of tasks) {
    for (const dep of task.depends || []) {
      if (dep === task.slug) errors.push(`BACKLOG ${task.slug}: depende de sí misma`)
      else if (!queued.has(dep) && !done.set.has(dep)) {
        errors.push(`BACKLOG ${task.slug}: depende de ${dep}, que no existe en BACKLOG ni DONE`)
      }
    }
  }
  // Recorrido en profundidad con el camino a cuestas: al reencontrar un slug que sigue en el camino,
  // ese camino **es** el ciclo, y nombrarlo entero es lo que lo hace reparable — decir sólo que hay uno
  // deja el trabajo de encontrarlo del lado de quien lee.
  const state = new Map()
  const visit = (slug, trail) => {
    if (state.get(slug) === 'listo') return
    const from = trail.indexOf(slug)
    if (from >= 0) {
      const cycle = [...trail.slice(from), slug]
      errors.push(`BACKLOG: ciclo de dependencias ${cycle.join(' → ')}`)
      return
    }
    for (const dep of queued.get(slug) || []) {
      // La que se depende a sí misma ya tiene su error, más claro que un ciclo de un solo paso.
      if (dep !== slug && queued.has(dep)) visit(dep, [...trail, slug])
    }
    state.set(slug, 'listo')
  }
  for (const slug of queued.keys()) visit(slug, [])
  return [...new Set(errors)]
}

// Lo que se juzga de los hitos y sus tareas. El árbol de tareas lo corre archivo por archivo (caso 589), con `shared`
// en sus alcances compartidos.
function milestoneErrors(milestones, { epics = [], roles = new Set(), done, shared = false }) {
  const errors = []
  const valid = shared ? SHARED_SLUG : SLUG
  const milestoneSlugs = new Set()
  for (const milestone of milestones) {
    if (!valid.test(milestone.slug)) errors.push(`hito con slug inválido: ${milestone.slug}`)
    if (milestoneSlugs.has(milestone.slug)) errors.push(`hito duplicado: ${milestone.slug}`)
    // La misma puerta que la épica y la tarea, en el nivel que no la tenía. Un hito agrupa trabajo bajo
    // un nombre, y abrirlo con el nombre puesto para después es el camino natural: nadie promueve una
    // tarea sin aceptación, y en cambio el título del hito se decide al final, cuando ya se construyó
    // debajo. El marcador es lo único que se puede juzgar sin leer — un título vago sigue pasando, y
    // eso es deliberado: acá también un heurístico sobre prosa se equivocaría en los dos sentidos.
    if (PLACEHOLDERS.test(milestone.title)) {
      errors.push(`hito ${milestone.slug}: el título no está decidido — "${milestone.title}"`)
    }
    milestoneSlugs.add(milestone.slug)
    for (const task of milestone.tasks) {
      if (!task.service) errors.push(`BACKLOG ${task.slug}: falta (service: <ruta>)`)
      // Un cargo mal escrito se queda sin resolver en la fase que lo invoca, y ahí ya se gastó todo
      // lo anterior: la revisión desaparece sin que nada falle. Se contrasta acá, antes de ejecutar.
      // Con el catálogo vacío no hay nada contra qué contrastar —una instancia sin la dependencia
      // instalada—, y exigirlo igual convertiría cada cast en un error.
      for (const slug of [task.cast.build, ...task.cast.review].filter(Boolean)) {
        if (roles.size && !roles.has(slug)) {
          errors.push(`BACKLOG ${task.slug}: el cast nombra ${slug}, que no está en el catálogo`)
        }
      }
      if (!task.acceptance && !(task.epic && task.criteria.length)) {
        errors.push(`BACKLOG ${task.slug}: falta aceptación explícita o criterio heredado`)
      }
      // La misma puerta que la épica, un piso abajo: la épica rechaza el marcador al activarse, pero la
      // tarea es lo que un runner recibe. Se juzga la frase que `context` le va a entregar —propia o
      // heredada del criterio—, porque en las dos formas llega igual y se decide sola.
      const inherited = epics.find((epic) => epic.num === task.epic)?.criteria
        .filter((criterion) => task.criteria.includes(criterion.id))
        .map((criterion) => criterion.text).join(' ') || ''
      const acceptance = (task.acceptance || inherited).trim()
      if (acceptance && PLACEHOLDERS.test(acceptance)) {
        errors.push(`BACKLOG ${task.slug}: la aceptación no está decidida — "${acceptance.slice(0, 80)}"`)
      }
      const storyExists = epics.some((epic) => {
        return epic.num === task.epic && epic.stories.some((story) => story.slug === task.slug)
      })
      if (task.epic && !storyExists) {
        errors.push(`BACKLOG ${task.slug}: no existe en epic-${task.epic}`)
      }
      // Sin ese criterio la tarea llega a `context` sin aceptación: lo que ya se exigía a las historias (caso 335).
      const known = (epics.find((epic) => epic.num === task.epic) || { criteria: [] }).criteria.map((one) => one.id)
      for (const id of task.criteria.filter((one) => task.epic && storyExists && !known.includes(one))) {
        errors.push(`BACKLOG ${task.slug}: cita ${id}, que no existe en epic-${task.epic}`)
      }
      if (done.set.has(task.slug)) errors.push(`${task.slug}: está en BACKLOG y DONE`)
    }
  }
  return errors
}

// Todo lo que se juzga sobre el estado ya leído: épicas, hitos, tareas, WIP, evidencia y acciones
// humanas. Vive acá y no en el CLI porque es de la misma clase que `validateEpic`, `validateRules` y
// `validateDoneEntry` —ésta, en `done-entry.js`— y estaba creciendo del otro lado sólo porque ahí era más
// rápido escribirla. No lee nada: recibe el estado, así que se prueba sin tocar disco.
function validateState({
  epics, milestones, done, wips = [], roles = new Set(), humanActions = [], adopted = new Set(), treeSlugs = new Set(),
}) {
  const errors = []
  const epicNums = new Map()
  const storySlugs = new Set()
  const backlogSlugs = new Set(milestones.flatMap((milestone) => milestone.tasks).map((task) => task.slug))
  for (const duplicate of done.duplicates) errors.push(`DONE duplicado: ${duplicate}`)
  // El slug es lo único que ata la cola con lo reclamado y lo hecho (R25): repetido, nada lo cruza (caso 335).
  const queued = new Map()
  for (const milestone of milestones) {
    for (const task of milestone.tasks) queued.set(task.slug, [...(queued.get(task.slug) || []), milestone.slug])
  }
  for (const [slug, at] of queued) {
    if (at.length > 1) errors.push(`BACKLOG ${slug}: repetida en la cola (${at.join(', ')})`)
  }
  for (const epic of epics) {
    const at = `roadmap/${epic.file}`
    errors.push(...validateEpic(epic, done.set))
    if (!/^\d{3}$/.test(epic.num)) errors.push(`${at}: epic debe ser NNN`)
    // Nombra las dos y la salida: la que se mueve es la que todavía no llegó a la rama principal (caso 217).
    if (epicNums.has(epic.num)) {
      errors.push(`${at}: número de épica duplicado ${epic.num}, también en roadmap/${epicNums.get(epic.num)}. `
        + 'Mové la que todavía no llegó a la rama principal: node tools/ops.js renumber-epic planning '
        + `<epic-${epic.num}-slug> ${RN.nextFree(epics, done)}`)
    }
    epicNums.set(epic.num, epic.file)
    if (!epic.title) errors.push(`${at}: falta title`)
    if (!P.EPIC_STATES.includes(epic.status)) errors.push(`${at}: status inválido "${epic.status}"`)
    if (!epic.criteria.length) errors.push(`${at}: falta al menos un criterio observable`)
    if (!epic.stories.length) errors.push(`${at}: falta al menos una historia`)
    if (!epic.hasContext) errors.push(`${at}: falta "## Contexto relevante"`)
    const criteria = new Set(epic.criteria.map((criterion) => criterion.id))
    for (const story of epic.stories) {
      if (storySlugs.has(story.slug)) errors.push(`${at}: slug de historia duplicado ${story.slug}`)
      storySlugs.add(story.slug)
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(story.slug)) errors.push(`${at}: slug inválido ${story.slug}`)
      if (!story.criteria.length) errors.push(`${at}: ${story.slug} no rastrea a un criterio`)
      for (const criterion of story.criteria) {
        if (!criteria.has(criterion)) errors.push(`${at}: ${story.slug} cita ${criterion}, que no existe`)
      }
      if (!story.service) errors.push(`${at}: ${story.slug} no declara (service: <ruta>)`)
    }
    const missing = epic.stories.filter((story) => !done.set.has(story.slug))
    // `open` también: es el estado en que se queda la épica cuando el recorrido no pasa por promote (caso 529).
    if (['open', 'active'].includes(epic.status) && epic.stories.length && !missing.length) {
      errors.push(`${at}: ${epic.status} sin historias pendientes; debe cerrar`)
    }
  }

  errors.push(...milestoneErrors(milestones, { epics, roles, done }))

  errors.push(...dependencyErrors(milestones, done))

  for (const wip of wips) {
    const at = `wip/${wip.runner}.md`
    if (!backlogSlugs.has(wip.task) && !done.set.has(wip.task) && !treeSlugs.has(wip.task)) {
      errors.push(`${at}: ${wip.task} no existe en BACKLOG ni DONE`)
    }
  // El WIP es el punto de retorno tras una interrupción, y el protocolo manda seguir desde el primer
  // paso sin tildar. Un plan que el motor no puede contar se lee como un plan terminado, así que la
  // recuperación se queda sin de dónde retomar justo cuando es lo único que quedó del trabajo.
    if (!wip.complete && !wip.pending) {
      errors.push(`${at}: el plan de ${wip.task} no tiene pasos que el motor pueda contar; `
        + 'se escriben `1. [ ] paso`')
    }
  }
  for (const row of humanActions) {
    if (!row.valid) {
      errors.push(`HUMAN_ACTIONS ${row.task}: estado "${row.state}" fuera de `
        + `${P.HUMAN_ACTION_STATES.join(' | ')}; mientras no se entienda, la tarea queda bloqueada`)
      continue
    }
    // La primera columna es a la vez lo que una persona lee y la clave con la que el motor bloquea: la selección de
    // tarea (`state.js`) arma su conjunto de bloqueadas con ella tal cual. Esa doble función es libre a propósito —el
    // molde manda nombrar la épica o el recorrido cuando la tarea todavía no existe— así que lo que no se puede
    // recortar es la libertad, y lo que sí se puede es la forma intermedia: la celda que **menciona** una tarea de la
    // cola sin ser su slug.
    //
    // Es la peor de las tres porque promete un bloqueo que no ocurre, y nada lo dice: la fila se escribe
    // sin error, sale en `ops context` bajo HUMAN como si estuviera registrada, y la tarea se sigue
    // ofreciendo. `**slug: de qué se trata**` es la que sale natural, porque esta tabla la lee una
    // persona. Sin esto la ausencia no deja rastro, que es la forma de R15 aplicada a un mecanismo.
    if (backlogSlugs.has(row.task)) continue
    const near = [...backlogSlugs].find((slug) => new RegExp(`\\b${slug}\\b`).test(row.task))
    if (near) {
      errors.push(`HUMAN_ACTIONS: la fila "${row.task}" nombra a ${near} y no bloquea nada, porque el `
        + `motor bloquea por esa clave exacta. Dejá "${near}" sola ahí y contá el resto en la `
        + 'acción, o nombrá la épica o el recorrido si lo que se frena no es esa tarea')
    }
  }

  for (const entry of done.entries) {
    // La entrada exenta por adopción se saltea entera. Es por entrada y no por campo ausente: una
    // historia escrita bajo otro contrato puede traer un `commit:` con formato ajeno, y perdonar sólo
    // «falta X» la dejaría fallando por lo que sí escribió.
    if (adopted.has(entry.slug)) continue
    errors.push(...doneEntryErrors(entry, epics))
  }
  return errors
}

// Lo que dice quien cerró: estas tareas salieron de la cola en su vuelta. El estado solo no distingue «salió» de «nunca
// estuvo», así que una entrada con otro slug pasaba en verde (caso 463); con la lista, cada una se busca por su slug.
function closedErrors(slugs, { milestones, done }) {
  const queued = new Set(milestones.flatMap((milestone) => milestone.tasks).map((task) => task.slug))
  return slugs.filter((slug) => !done.set.has(slug)).map((slug) => `${slug}: se dio por cerrada y no tiene entrada en `
    + `done/ con ese slug${queued.has(slug) ? ', y sigue en la cola' : ''}. Si la entrada quedó con otro nombre, la `
    + 'viñeta lleva el mismo slug que la cola (R25)')
}

// Los umbrales de R17, contados. La regla existía desde antes y nada la medía: una épica de veinte
// criterios pasaba `check` sin una queja, siempre que cada uno tuviera su historia. Es la enumeración
// que nadie contrasta de la que habla R15, y acá el que no contrastaba era el motor.
//
// Cruzar el umbral no es el error: R17 dispara la división, no la decide, y dejar la unidad entera es
// una salida legítima. El error es cruzarlo **sin decidir**. Por eso lo que se exige es la razón —
// `(sin partir: …)`, la misma forma parentética que `(service: …)`—, y con ella puesta la unidad pasa
// en silencio. Avisar igual entrenaría a ignorar el aviso; no exigir nada dejaba la escapatoria sin
// rastro, que era prosa sin mecanismo: exactamente lo que R17 fue hasta que esto existió.
//
// Fijos, sin configurar. La salida ya está adentro de la regla y deja rastro en el artefacto; un umbral
// configurable agrega una segunda salida que no lo deja, porque se sube el día que molesta —o sea
// cuando está funcionando— y queda silenciado para todos sin que nadie lo decida caso por caso. R7 sí
// deja los suyos al proyecto, pero con su razón: dependen del lenguaje y de la superficie. Cinco
// condiciones que un plan tiene que satisfacer a la vez no dependen de ninguna de las dos.
module.exports = {
  staleWips, staleAdvice, reviewerOf,
  closedErrors,
  validateState,
  milestoneErrors,
  unverifiableAcceptance,
  fullWithoutSurface,
  validateEpic,
}
