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
const S = require('./tasks-sync')
const PACE = require('./tasks-pace')
const AGE = require('./tasks-age')
const { machine } = require('../config/machine')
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
  + `${milestone.held.started || '(sin fecha)'}: sus tareas las toma quien lo reclamó${V.FROM(milestone.held)}.`

// Escribe el reclamo de cada hito con `wx`, que es el juez local de quién lo escribió primero; lo que ya estaba a mi
// nombre no se vuelve a crear. Lleva `machine`, la de esta máquina (caso 602). Devuelve lo creado, para publicarlo o
// deshacerlo.
function writeClaims(milestones, me, view, machine = '') {
  const created = []
  for (const milestone of milestones) {
    const rel = `${CL.DIR}/${V.idOf(milestone)}.md`
    const file = path.join(view.tree.dir, rel)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    try {
      const body = CL.milestoneContent({ milestone: V.idOf(milestone), owner: me, started: TODAY(), machine })
      fs.writeFileSync(file, body, { flag: 'wx' })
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

// Deshace lo escrito: el reclamo creado, soltado o movido vuelve a lo que dice `HEAD` —el de quien lo ganó, si se
// perdió—, o se borra si `HEAD` no lo tiene. No a lo de antes: si al reintentar llegó el `--here` de otra máquina, lo
// de antes quedaría como un cambio propio y el sync siguiente lo publicaría deshaciendo aquél (caso 602).
function undo(created) {
  for (const one of created) {
    const head = spawnSync('git', ['-C', one.treeDir, 'show', `HEAD:${one.rel}`], { encoding: 'utf8', env: env() })
    if (head.status === 0) fs.writeFileSync(one.file, head.stdout)
    else fs.rmSync(one.file, { force: true })
  }
}

// Publica `created` con todo lo propio pendiente; si no sale, deshace también las reservas de `reserved`.
function publish(root, created, reserved, task) {
  const result = TP.publishOwn(path.resolve(root, '..'), { atomic: created.map((one) => one.rel), reason: 'claim' })
  if (result.outcome === 'published') return { ok: true, commit: result.commit, pace: result.pace }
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
  // Lo había reclamado yo desde otra máquina y esta no lo había integrado: al integrar llegó aquel (caso 602).
  const away = result.outcome === 'refused' && awayAfter(root, created)
  if (away) {
    const where = away.machine ? `la máquina ${away.machine}` : 'otra máquina'
    return { ok: false, text: `${away.milestone} ya lo tenías reclamado desde ${where}, y llegó al integrar: `
      + `${dropped}. Si ahora lo trabajás desde ésta, pasalo con ops claim <planning> ${away.milestone} --here.` }
  }
  if (result.outcome === 'offline') {
    return { ok: false, text: `sin red, el reclamo de ${ids} no salió (${result.reason}): un hito no se toma hasta `
      + `publicarlo, así que ${dropped}. Volvé a correrlo con red.` }
  }
  return { ok: false, text: `el reclamo de ${ids} no se publicó (${result.reason}): ${dropped}.` }
}

// El primero de `created` que, ya deshecho, quedó como en el árbol integrado: mío y desde otra máquina.
function awayAfter(root, created) {
  const view = V.of(root)
  const me = view.tree && view.tree.me ? view.tree.me.key : ''
  const here = machine(path.resolve(root, '..')).id
  return created.map((one) => CL.readMilestones(one.treeDir).find((claim) => claim.milestone === idOfRel(one.rel)))
    .find((claim) => claim && me && claim.owner === me && claim.machine !== here)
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

// Un reclamo, soltarlo o pasarlo de máquina es un commit del día más (caso 613).
function warnPace(published) {
  const text = PACE.warning(published.pace)
  if (text) console.warn(text)
}

// El id de esta máquina, creado si todavía no tiene: lo escribe todo reclamo de hito (caso 602).
const machineHere = (root) => machine(path.resolve(root, '..'), { create: true })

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
    const where = one.held.machine ? `la máquina ${one.held.machine}` : 'otra máquina'
    console.log(`= ${V.idOf(one)} ya era tuyo desde ${one.held.started}${one.away ? `, reclamado desde ${where}: si `
      + `lo trabajás desde ésta, ops claim <planning> ${V.idOf(one)} --here` : ''}`)
  }
  const fresh = milestones.filter((milestone) => !milestone.mine)
  if (!fresh.length) return undefined
  const here = machineHere(root)
  if (here.error) return fail(here.error, USAGE)
  const taking = writeClaims(fresh, me, view, here.id)
  if (taking.refuse) return fail(taking.refuse, REFUSED)
  if (!taking.created.length) return undefined
  const published = publish(root, taking.created, [], '')
  if (!published.ok) return fail(published.text, REFUSED)
  console.log(`✓ ${claimedLine(fresh, published)}`)
  warnPace(published)
  return warnTooMany(root, me)
}

// `ops release <hito>`: lo suelta quien lo reclamó —o quien lidera, si es viejo (caso 618)—, y sale en el momento; si
// no sale, sigue reclamado.
function releaseMilestone(root, milestone) {
  const id = V.idOf(milestone)
  if (V.personal(milestone)) {
    return fail(`${id} es un hito personal: no se reclama, así que no hay qué soltar.`, REFUSED)
  }
  if (!milestone.held) return fail(`${id} no está reclamado por nadie.`, USAGE)
  if (!milestone.mine) return releaseOther(root, id, milestone.held)
  // La máquina que lo trabaja puede tener reservas sin publicar: soltado desde ésta, otra persona lo reclama y toma
  // esas tareas (caso 620).
  if (V.elsewhere(milestone)) {
    const here = `pasalo a ésta con ops claim <planning> ${id} --here y soltalo después`
    return fail(milestone.held.machine ? `${id} lo trabaja la máquina ${milestone.held.machine}: soltarlo desde ésta `
      + `dejaría sin hito a la que lo trabaja. Soltalo desde allá, o ${here}.` : `${id} se reclamó antes de que el `
      + `reclamo dijera desde qué máquina, así que no se sabe si ésta lo trabaja: ${here}.`, REFUSED)
  }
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
  const released = { rel: milestone.held.at, file, treeDir: milestone.treeDir }
  fs.rmSync(file)
  const result = TP.publishOwn(path.resolve(root, '..'), { atomic: [released.rel], reason: 'claim' })
  if (result.outcome !== 'published') {
    undo([released])
    // Lo que quedó es lo integrado: otra máquina pudo haberlo soltado, o alguien reclamarlo después.
    const now = CL.readMilestones(milestone.treeDir).find((claim) => claim.milestone === id)
    if (!now) return console.log(`= ${id} ya estaba soltado en el árbol integrado: no había nada que publicar`)
    if (now.owner !== milestone.held.owner) return fail(heldText({ ...milestone, held: now }), REFUSED)
    return fail(`${result.outcome === 'offline' ? 'sin red, ' : ''}soltar ${id} no salió (${result.reason}): sigue `
      + 'reclamado a tu nombre. Volvé a correrlo.', REFUSED)
  }
  console.log(`✓ ${id} soltado y publicado en el árbol de tareas${short(result.commit)}: sus tareas quedan libres`)
  return warnPace(result)
}

// El reclamo de otra persona, `held` (`owner`, `started`, `at`): lo suelta quien lidera su alcance o lo global si está
// viejo (plan, §7; caso 618), y si no, la negativa de siempre. Sale en el momento, y `publishable` vuelve a juzgar la
// edad sobre el árbol integrado. Sus reservas quedan en su carpeta, que nadie más toca, y dejan de ocupar (`orphans` en
// `state.js`). Quien lidera lo global no lee los hitos de los equipos que no son suyos: el reclamo se busca en el
// árbol, no en su vista.
function releaseOther(root, id, held) {
  const view = V.of(root)
  if (held.owner === view.tree.me.key) return releaseUnseen(root, id, held, view.tree.dir)
  const lead = AGE.leadRelease(view, id, V.done(view).entries, TODAY())
  if (!lead.stale) {
    const when = lead.leads && lead.agesOn ? `; vos, que liderás su alcance, lo podés soltar desde el ${lead.agesOn} `
      + 'si sigue sin publicar nada' : ''
    return fail(`${id} lo tiene ${held.owner} desde ${held.started}: lo suelta quien lo reclamó${when}.`, REFUSED)
  }
  const { owner } = held
  const treeDir = view.tree.dir
  const released = { rel: held.at, file: path.join(treeDir, held.at), treeDir }
  const me = view.tree.me.key
  fs.rmSync(released.file)
  const result = TP.publishOwn(path.resolve(root, '..'), { atomic: [released.rel], reason: 'claim',
    subject: `release ${id} of ${owner} (${me})` })
  if (result.outcome !== 'published') {
    undo([released])
    const now = CL.readMilestones(treeDir).find((claim) => claim.milestone === id)
    if (!now) return console.log(`= ${id} ya estaba soltado en el árbol integrado: no había nada que publicar`)
    return fail(`${result.outcome === 'offline' ? 'sin red, ' : ''}soltar ${id} de ${owner} no salió `
      + `(${result.reason}): sigue reclamado a su nombre.`, REFUSED)
  }
  console.log(`✓ ${id} de ${owner}, viejo, soltado y publicado en el árbol de tareas${short(result.commit)}: sus `
    + `tareas quedan libres, y las reservas de ${owner} quedan en su carpeta sin ocupar nada`)
  return warnPace(result)
}

// Un reclamo mío de un hito que mi vista ya no lee —dejé su equipo en el registro—: se suelta igual que uno visible, y
// desde la máquina que lo trabaja. Sus tareas no se ven desde acá, así que no se puede mirar si quedó alguna reservada.
//
// Uno sin `machine`, de antes del caso 602, se suelta desde acá: no hay un «allá» que lo diga, y `--here` no lo
// alcanza. Lo que haya quedado reservado en otra máquina queda allá como reserva huérfana (`orphans` en `state.js`).
function releaseUnseen(root, id, held, treeDir) {
  const here = machine(path.resolve(root, '..')).id
  if (held.machine && held.machine !== here) {
    return fail(`${id} lo reclamaste desde la máquina ${held.machine}: soltalo desde allá.`, REFUSED)
  }
  const released = { rel: held.at, file: path.join(treeDir, held.at), treeDir }
  fs.rmSync(released.file)
  const result = TP.publishOwn(path.resolve(root, '..'), { atomic: [released.rel], reason: 'claim' })
  if (result.outcome !== 'published') {
    undo([released])
    // Lo que quedó es lo integrado, como en `releaseMilestone`: otra máquina pudo haberlo soltado.
    const now = CL.readMilestones(treeDir).find((claim) => claim.milestone === id)
    if (!now) return console.log(`= ${id} ya estaba soltado en el árbol integrado: no había nada que publicar`)
    if (now.owner !== held.owner) {
      return fail(`${id} lo tiene ${now.owner} desde ${now.started}: lo suelta quien lo reclamó.`, REFUSED)
    }
    return fail(`${result.outcome === 'offline' ? 'sin red, ' : ''}soltar ${id} no salió (${result.reason}): sigue `
      + 'reclamado a tu nombre. Volvé a correrlo.', REFUSED)
  }
  console.log(`✓ ${id} soltado y publicado en el árbol de tareas${short(result.commit)}: es de un alcance que tu vista `
    + 'ya no lee, así que una reserva tuya de sus tareas no se ve desde acá: si te quedó, soltala con ops release '
    + '<planning> <tarea>')
  return warnPace(result)
}

// `ops claim <hito>… --here`: los hitos que reclamé pasan a esta máquina, en un commit que sale en el momento (caso
// 602). Decide sobre el reclamo integrado, y si no sale, cada uno queda como en el árbol integrado.
function moveHere(root, names) {
  // Sin integrar, «ya está en esta máquina» lo diría el reclamo del último sync, que otra máquina pudo mover.
  const integrated = S.integrate(path.resolve(root, '..'))
  if (!['current', 'integrated'].includes(integrated.outcome)) {
    return fail(`${integrated.outcome === 'offline' ? 'sin red, ' : ''}--here no pudo integrar el árbol de tareas `
      + `(${integrated.reason}): sin el reclamo integrado no se sabe desde qué máquina está, y no se movió nada. Volvé `
      + 'a correrlo.', REFUSED)
  }
  const asked = classify(ST.snapshot(root), [...new Set(names)])
  const loose = asked.find((one) => !one.milestone)
  if (loose) {
    return fail(`--here mueve hitos reclamados, y ${loose.name} no es un hito del árbol: ops claim <planning> <hito>… `
      + '--here.', USAGE)
  }
  const milestones = asked.map((one) => one.milestone)
  for (const milestone of milestones) {
    const id = V.idOf(milestone)
    if (V.personal(milestone)) {
      return fail(`${id} es un hito personal: no se reclama, así que no tiene máquina que mover.`, REFUSED)
    }
    if (!milestone.held) {
      return fail(`${id} no está reclamado: se reclama con ops claim <planning> ${id}, que ya lo deja en esta máquina.`,
        USAGE)
    }
    if (V.heldByOther(milestone)) return fail(heldText(milestone), REFUSED)
  }
  for (const one of milestones.filter((milestone) => !milestone.away)) {
    console.log(`= ${V.idOf(one)} ya se trabaja desde esta máquina (${one.held.machine})`)
  }
  const away = milestones.filter((milestone) => milestone.away)
  if (!away.length) return undefined
  const here = machineHere(root)
  if (here.error) return fail(here.error, USAGE)
  const moving = []
  try {
    for (const milestone of away) {
      const file = path.join(milestone.treeDir, milestone.held.at)
      const text = CL.withMachine(fs.readFileSync(file, 'utf8'), here.id)
      moving.push({ rel: milestone.held.at, file, treeDir: milestone.treeDir, from: milestone.held.machine })
      fs.writeFileSync(file, text)
    }
  } catch (error) { undo(moving); throw error }
  const ids = moving.map((one) => idOfRel(one.rel)).join(', ')
  const result = TP.publishOwn(path.resolve(root, '..'), { atomic: moving.map((one) => one.rel), reason: 'claim' })
  if (result.outcome !== 'published') {
    undo(moving)
    const overtaken = moving.map((one) => ({ one, now: CL.readMilestones(one.treeDir)
      .find((claim) => claim.milestone === idOfRel(one.rel)) }))
      .find(({ one, now }) => now && now.machine && now.machine !== one.from && now.machine !== here.id)
    if (overtaken) {
      const id = idOfRel(overtaken.one.rel)
      return fail(`mientras lo pasabas, ${id} lo pasó a la máquina ${overtaken.now.machine}: quedó allá y esta no `
        + `publicó nada. Si es ésta la que lo trabaja, volvé a correr ops claim <planning> ${id} --here.`, REFUSED)
    }
    return fail(`${result.outcome === 'offline' ? 'sin red, ' : ''}pasar ${ids} a esta máquina no salió `
      + `(${result.reason}): quedó como en el árbol integrado. Volvé a correrlo.`, REFUSED)
  }
  console.log(`✓ ${ids} ${moving.length > 1 ? 'pasan' : 'pasa'} a esta máquina (${here.id}) y se publicó en el `
    + `árbol de tareas${short(result.commit)}: sus tareas se toman desde acá`)
  warnPace(result)
  return leftBehind(root, away, here.id)
}

// Las reservas mías de esos hitos que llegaron hechas desde otra máquina (caso 620, decisión 1). Sale de lo integrado,
// así que lo que esa máquina reservó y no publicó no está: es un aviso, y lo que protege es que desde allá `done` y
// `release <hito>` se nieguen. Una reserva sin `machine`, de antes del caso, no se puede ubicar y se nombra aparte.
function leftBehind(root, milestones, here) {
  const view = V.of(root)
  const slugs = new Set(milestones.flatMap((one) => one.tasks.map((task) => task.slug)))
  const closed = V.done(view).set
  const open = CL.read(path.join(view.tree.dir, 'people', view.tree.me.key))
    .filter((one) => slugs.has(one.slug) && !closed.has(one.slug))
  const left = open.filter((one) => one.machine && one.machine !== here)
  const unknown = open.filter((one) => !one.machine)
  const unplaced = unknown.length ? ` ${unknown.map((one) => `${one.slug} (${one.runner})`).join(', ')} `
    + `${unknown.length > 1 ? 'no dicen' : 'no dice'} desde qué máquina se reservó, porque es de antes de que la `
    + 'reserva lo dijera: si no es de ésta, se suelta desde la suya.' : ''
  const ids = milestones.map(V.idOf).join(', ')
  if (!left.length && !unknown.length) {
    return console.log(`= ninguna reserva publicada de ${ids} quedó en otra máquina; lo que se haya reservado allá `
      + 'sin publicar no se ve desde acá.')
  }
  const named = left.map((one) => `${one.slug} (${one.runner}, máquina ${one.machine})`).join(', ')
  const where = left.length ? `quedan reservadas desde otra máquina: ${named}. Se sueltan desde allá con ops `
    + 'release <planning> <tarea>, o pasá el hito de vuelta con --here.'
    : `hay reservas publicadas de ${ids} que no se pueden ubicar.`
  return console.log(`⚠ ${where} La lista es de lo publicado: lo que esa máquina reservó y no publicó no `
    + `aparece.${unplaced}`)
}

module.exports = {
  classify, writeClaims, undo, publish, claimedLine, warnTooMany, warnPace, claimMilestones, releaseMilestone,
  machineHere, moveHere, releaseOther,
}
