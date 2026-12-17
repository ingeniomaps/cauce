'use strict'

// El cierre de quien revisa (caso 601; plan de equipos grandes, sección 7): `ops done --reviewer` escribe la entrada
// de `done/` de una tarea que construyó otra persona y que esa persona publicó en Review con `ops review`. La entrada
// lleva `owner` de quien tiene el hito y `reviewer` de quien la cierra, y sale en el momento: la espera quien la
// construyó. Lo único que toca es esa entrada. La reserva, el hito y el WIP de quien construyó son suyos.

const path = require('node:path')
const fs = require('node:fs')
const P = require('../planning/parser')
const CL = require('../planning/claims')
const CS = require('../planning/close')
const CT = require('../planning/contracts')
const DP = require('../planning/dependents')
const RT = require('../core/review-trees')
const LN = require('../planning/lines')
const { published } = require('../planning/reviews')
const ST = require('../planning/state')
const V = require('../planning/view')
const VA = require('./validate')
const S = require('./tasks-sync')
const TP = require('./tasks-publish')
const { fail, NOW, planningRoot, USAGE, REFUSED } = require('./io')

const ASK = 'Si la revisaste, cerrala con --reviewer.'

// La tarea del árbol que es de otra persona, con su dueño; null si no está en el árbol o es mía.
function theirs(view, slug) {
  if (!view.tree || !view.tree.me) return null
  const found = DP.treeTasks(view).find((one) => one.slug === slug)
  return found && found.owner && found.owner !== view.tree.me.key ? found : null
}

// Por qué `ops done` sin `--reviewer` no cierra `slug`, si es de otra persona; '' si no lo es.
function foreign(root, slug) {
  const found = theirs(V.of(root), slug)
  return found ? `${slug} es de ${found.owner} (${found.scope}/backlog/${found.milestone}.md). ${ASK}` : ''
}

// Un fallo pasajero (la red, otro sync en el árbol, otra máquina que empujó a la vez, la entrada que cambió mientras
// se publicaba) se arregla reintentando, y eso se promete. Lo demás no, porque reintentar no lo cambia. Si la entrada
// quedó afuera, decide su código y no el resultado entero: si no, el mensaje junta las dos cosas.
const TRANSIENT = (result, entry) => (entry ? entry.code === 'raced'
  : result.outcome === 'offline' || result.outcome === 'busy' || Boolean(result.race))

function report(ctx, result) {
  const { slug, owner, treeDir, branch, target, mine } = ctx
  const rel = `done/${slug}.md`
  const entry = (result.left || []).find((one) => one.path === rel)
  if (result.outcome === 'published' && !entry) {
    console.log(`✓ ${slug} cerrada como revisión de la tarea de ${owner}: se publicó en el momento`)
    return console.log(TP.report(result))
  }
  // Otra persona la cerró antes y su entrada ya está publicada: la mía no va a salir nunca. El archivo vuelve a lo
  // publicado para no dejar modificado algo ajeno, y se dice con exit 1, porque el cierre que se pidió no ocurrió.
  const theirs = published(treeDir, branch, rel)
  if (theirs !== null && theirs !== mine) {
    fs.writeFileSync(target, theirs)
    const who = CT.reviewerOf({ raw: theirs }) || 'otra persona'
    return fail(`⚠ ${slug} ya la cerró ${who}, y su entrada se publicó antes que la tuya: la tuya no sale, y ${rel} `
      + 'quedó como está publicada.', REFUSED)
  }
  const why = entry ? `${rel} quedó afuera (${entry.why})` : result.reason
  if (TRANSIENT(result, entry)) {
    return console.warn(`⚠ ${slug}: la entrada quedó en esta máquina y no se publicó: ${why}. ${owner} la ve cuando `
      + 'salga: ops tasks sync --now lo reintenta')
  }
  return fail(`⚠ ${slug}: la entrada quedó en esta máquina y no se publicó: ${why}. Reintentar no lo cambia: hay que `
    + 'resolver eso primero.', REFUSED)
}

// `writeEntry` y `laneOf` vienen de `done.js`: la entrada se escribe y el carril se elige como en el cierre de siempre.
function closeReviewed(dir, slug, cli, { writeEntry, laneOf }) {
  const root = planningRoot(dir)
  const view = V.of(root)
  if (!view.tree) {
    return fail('--reviewer es del modo de tareas: cierra la tarea que otra persona publicó en Review. Sin la clave '
      + 'tasks, quien revisa cierra con ops done como siempre.', USAGE)
  }
  const { me, mounted, errors } = view.tree
  if (!mounted || !me) return fail(errors[0] || 'modo de tareas: no se sabe quién sos', USAGE)
  const state = ST.snapshot(root)
  if (state.done.set.has(slug)) return fail(`${slug} ya tiene su entrada en done/: no hay qué cerrar.`, REFUSED)
  const found = DP.treeTasks(view).find((one) => one.slug === slug)
  if (!found) return fail(`${slug} no está en ningún hito del árbol de tareas: no hay qué cerrar.`, USAGE)
  if (!found.owner) {
    return fail(`${slug} es del hito compartido ${found.milestone} (${found.scope}), que no reclamó nadie: no hay `
      + 'tarea de otra persona que revisar.', REFUSED)
  }
  if (found.owner === me.key) return fail(`${slug} es tuya: se cierra con ops done, sin --reviewer.`, USAGE)
  const set = S.settings(path.resolve(root, '..'))
  if (set.refuse) return fail(set.refuse, USAGE)
  const { branch } = set.tasks
  const claim = published(view.tree.dir, branch, `people/${found.owner}/claims/${slug}.md`)
  if (!claim || P.frontmatter(claim)('phase') !== 'review') {
    return fail(`${slug} no está en Review: la reserva publicada de ${found.owner} (people/${found.owner}/claims/`
      + `${slug}.md) ${claim ? 'no dice phase: review' : 'no está'}. Pasa a Review cuando ${found.owner} corre ops `
      + `review con el PR; si ya lo hizo, traelo con ops tasks sync.`, REFUSED)
  }
  // Dentro de una línea, el WIP de la revisión es el del runner de la línea, el que escribió `review-take --line`.
  const asked = LN.sessionLine(root, cli.value('--line'))
  if (asked.error) return fail(asked.error, USAGE)
  const from = CL.runner(asked.id, path.join(root, '..'))
  const lane = laneOf(found.task, P.readWips(root), P.wipName(from))
  const target = writeEntry(root, found.task, { cli, home: view.tree.dir, lane,
    extra: { hito: found.hito, owner: found.owner, reviewer: me.key, ...CS.steps(claim, NOW()) } })
  if (!target) {
    return console.log(`${slug} ya tiene su entrada en done/: la escribió otro cierre de su revisión que corrió a la `
      + 'vez, y lo publica ése. Si no fue desde esta sesión, tu WIP de la revisión sigue apuntando a la tarea: '
      + 'pasalo a status: IDLE a mano')
  }
  console.log(`✓ ${path.relative(process.cwd(), target)} (owner ${found.owner}, reviewer ${me.key})`)
  // El WIP propio que llevaba la revisión queda en IDLE, como en el cierre de siempre; el de quien construyó es suyo.
  const own = P.readWip(root, from)
  const wipFile = path.join(root, 'wip', `${P.wipName(from)}.md`)
  let reviewed = null
  if (own && own.task === slug) {
    const before = fs.readFileSync(wipFile, 'utf8')
    reviewed = { service: own.service, commit: P.frontmatter(before)('commit') }
    const after = CS.idleWip(before)
    if (after !== before) fs.writeFileSync(wipFile, after)
  }
  const mine = fs.readFileSync(target, 'utf8')
  const result = TP.publishOwn(path.resolve(root, '..'), { reason: 'waits', atomic: [`done/${slug}.md`] })
  report({ slug, owner: found.owner, treeDir: view.tree.dir, branch, target, mine }, result)
  const retired = reviewed ? RT.retire(path.resolve(root, '..'), slug, reviewed) : ''
  if (retired) console.log(retired)
  closedCheck(dir, slug, cli)
}

// El `check` con que termina un cierre: lo de la tarea cerrada, y repartido por la línea de la sesión como su fin de
// turno (caso 738). Sin reparto, una sesión de línea veía su cierre en rojo por lo que otra línea tiene a medias.
function closedCheck(dir, slug, cli) {
  const line = LN.sessionLine(planningRoot(dir), cli.value('--line')).line || ''
  VA.check(dir, { has: (flag) => flag === '--by-line' || (flag === '--skip-roots' && cli.has('--skip-roots')),
    value: (flag) => (flag === '--closed' ? slug : flag === '--line' ? line : '') })
}

module.exports = { ASK, foreign, closeReviewed, closedCheck, TRANSIENT }
