'use strict'

// Reclamar y soltar un hito compartido del árbol de tareas (caso 592; plan de equipos grandes, secciones 7 y 8). Se
// reclama el hito, no la tarea: `claims/<hito>.md` en la raíz del árbol, publicado en el momento por `publishOwn` del
// caso 598. Un hito no se toma hasta que su reclamo sale, así que lo que no sale se deshace: sin red, si no sale, no
// queda (decisión 1 del caso). Soltarlo sale igual, porque es lo que otro espera para tomarlo (decisión 2).

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const CL = require('../planning/claims')
const LN = require('../planning/lines')
const ST = require('../planning/state')
const V = require('../planning/view')
const TP = require('./tasks-publish')
const { env } = require('./tasks')
const { fail, TODAY, USAGE, REFUSED } = require('./io')

// Más hitos que esto reclamados a la vez se avisa y no se frena: reclamar es comprometerse, no reservar (plan, §7).
const MANY = 3

const short = (sha) => (sha ? ` (${sha.slice(0, 8)})` : '')
const idOfRel = (rel) => path.basename(rel, '.md')

// Qué nombra cada argumento: un hito del árbol por su id, una tarea de la cola, o nada.
function classify(state, names) {
  const inTree = state.milestones.filter(V.fromTree)
  return names.map((name) => {
    const milestone = inTree.find((one) => V.idOf(one) === name)
    if (milestone) return { name, milestone }
    const queued = state.milestones.some((one) => one.tasks.some((task) => task.slug === name))
    return queued ? { name, task: name } : { name }
  })
}

const heldText = (milestone) => `${V.idOf(milestone)} lo tiene ${milestone.held.owner || 'alguien sin owner'} desde `
  + `${milestone.held.started || '(sin fecha)'}: sus tareas las toma quien lo reclamó.`

// Escribe el reclamo de cada hito con `wx`, que es el juez local de quién lo escribió primero; lo que ya estaba a mi
// nombre no se vuelve a crear. Devuelve lo creado, para publicarlo o deshacerlo.
function writeClaims(milestones, me, view) {
  const created = []
  for (const milestone of milestones) {
    const rel = `${CL.DIR}/${V.idOf(milestone)}.md`
    const file = path.join(view.tree.dir, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    try {
      fs.writeFileSync(file, CL.milestoneContent({ milestone: V.idOf(milestone), owner: me, started: TODAY() }),
        { flag: 'wx' })
      created.push({ rel, file, treeDir: view.tree.dir })
    } catch (error) {
      if (error.code !== 'EEXIST') { undo(created); throw error }
      const holder = CL.readMilestones(view.tree.dir).find((one) => one.milestone === V.idOf(milestone))
      if (holder && holder.owner === me) continue
      undo(created)
      return { created: [], refuse: heldText({ ...milestone, held: holder || {} }) }
    }
  }
  return { created }
}

// Deshace lo escrito: el reclamo creado vuelve a lo que dice `HEAD` —el de quien lo ganó, si se perdió— o se borra; el
// borrado de un hito soltado vuelve a escribirse como estaba (`before`).
function undo(created) {
  for (const one of created) {
    if (one.before !== undefined) { fs.writeFileSync(one.file, one.before); continue }
    const head = spawnSync('git', ['-C', one.treeDir, 'show', `HEAD:${one.rel}`], { encoding: 'utf8', env: env() })
    if (head.status === 0) fs.writeFileSync(one.file, head.stdout)
    else fs.rmSync(one.file, { force: true })
  }
}

// Publica `created` con todo lo propio pendiente; si no sale, deshace también las reservas de `reserved`.
function publish(root, created, reserved, task) {
  const result = TP.publishOwn(path.resolve(root, '..'), { atomic: created.map((one) => one.rel), reason: 'claim' })
  if (result.outcome === 'published') return { ok: true, commit: result.commit }
  for (const file of reserved) fs.rmSync(file, { force: true })
  undo(created)
  const ids = created.map((one) => idOfRel(one.rel)).join(', ')
  const dropped = task ? `no quedó ni el reclamo ni la reserva de ${task}` : 'no quedó el reclamo'
  if (result.outcome === 'lost') {
    const rest = created.map((one) => idOfRel(one.rel)).filter((id) => id !== idOfRel(result.path))
    const also = rest.length ? `; tampoco el de ${rest.join(', ')}, porque los reclamos salen juntos o no sale ninguno`
      : ''
    return { ok: false, text: `${idOfRel(result.path)} ya lo tenía ${result.to} al integrar: ${dropped}${also}. Sus `
      + 'tareas las toma quien lo reclamó.' }
  }
  if (result.outcome === 'offline') {
    return { ok: false, text: `sin red, el reclamo de ${ids} no salió (${result.reason}): un hito no se toma hasta `
      + `publicarlo, así que ${dropped}. Volvé a correrlo con red.` }
  }
  return { ok: false, text: `el reclamo de ${ids} no se publicó (${result.reason}): ${dropped}.` }
}

function claimedLine(milestones, published) {
  const ids = milestones.map(V.idOf).join(', ')
  return `${milestones.length > 1 ? `hitos ${ids} reclamados enteros y publicados`
    : `hito ${ids} reclamado entero y publicado`} en el árbol de tareas${short(published.commit)}: sus tareas son tuyas`
}

function warnTooMany(root, me) {
  const count = V.milestoneClaims(V.of(root)).filter((one) => one.owner === me).length
  if (count > MANY) {
    console.warn(`⚠ tenés ${count} hitos reclamados a la vez: reclamar es comprometerse, no reservar. Los que no vas `
      + 'a trabajar ahora se sueltan con ops release <planning> <hito>.')
  }
}

// `ops claim <hito>…`: los libres se reclaman en un solo commit, que sale en el momento.
function claimMilestones(root, milestones, cli, view) {
  const me = view.tree.me.key
  const asked = LN.sessionLine(root, cli.value('--line'))
  if (asked.error) return fail(asked.error, USAGE)
  for (const milestone of milestones) {
    if (V.personal(milestone)) {
      return fail(`${V.idOf(milestone)} es un hito personal: no se reclama, porque la carpeta ya dice de quién es. `
        + 'Sus tareas se toman directo, con ops claim <planning> <tarea>.', REFUSED)
    }
    if (V.heldByOther(milestone)) return fail(heldText(milestone), REFUSED)
    if (LN.scope([milestone], asked.line).hidden.length) {
      return fail(`${V.idOf(milestone)} ${LN.whereToTake(milestone)}.`, REFUSED)
    }
  }
  for (const one of milestones.filter((milestone) => milestone.mine)) {
    console.log(`= ${V.idOf(one)} ya era tuyo desde ${one.held.started}`)
  }
  const fresh = milestones.filter((milestone) => !milestone.mine)
  if (!fresh.length) return undefined
  const taking = writeClaims(fresh, me, view)
  if (taking.refuse) return fail(taking.refuse, REFUSED)
  if (!taking.created.length) return undefined
  const published = publish(root, taking.created, [], '')
  if (!published.ok) return fail(published.text, REFUSED)
  console.log(`✓ ${claimedLine(fresh, published)}`)
  return warnTooMany(root, me)
}

// `ops release <hito>`: lo suelta quien lo reclamó, y sale en el momento; si no sale, sigue reclamado.
function releaseMilestone(root, milestone) {
  const id = V.idOf(milestone)
  if (V.personal(milestone)) {
    return fail(`${id} es un hito personal: no se reclama, así que no hay qué soltar.`, REFUSED)
  }
  if (!milestone.held) return fail(`${id} no está reclamado por nadie.`, USAGE)
  if (!milestone.mine) return fail(`${id} lo tiene ${milestone.held.owner} desde ${milestone.held.started}: lo suelta `
    + 'quien lo reclamó.', REFUSED)
  // Una tarea en curso del hito quedaría reservada a mi nombre en un hito que ya no tengo, y otra persona podría
  // reclamarlo y tomarla.
  const state = ST.snapshot(root)
  const open = state.claims.filter((one) => milestone.tasks.some((task) => task.slug === one.slug)
    && !state.done.set.has(one.slug)).map((one) => one.slug)
  if (open.length) {
    return fail(`${id} tiene ${open.join(', ')} tomada(s) por vos: soltalas o cerralas antes, con ops release o ops `
      + 'done.', REFUSED)
  }
  const file = path.join(milestone.treeDir, milestone.held.at)
  const released = { rel: milestone.held.at, file, treeDir: milestone.treeDir, before: fs.readFileSync(file, 'utf8') }
  fs.rmSync(file)
  const result = TP.publishOwn(path.resolve(root, '..'), { atomic: [released.rel], reason: 'claim' })
  if (result.outcome !== 'published') {
    undo([released])
    return fail(`${result.outcome === 'offline' ? 'sin red, ' : ''}soltar ${id} no salió (${result.reason}): sigue `
      + 'reclamado a tu nombre. Volvé a correrlo.', REFUSED)
  }
  return console.log(`✓ ${id} soltado y publicado en el árbol de tareas${short(result.commit)}: sus tareas quedan `
    + 'libres')
}

module.exports = { classify, writeClaims, undo, publish, claimedLine, warnTooMany, claimMilestones, releaseMilestone }
