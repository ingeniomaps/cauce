'use strict'

// `ops metrics`: cuánto tardó cada tarea de un hito y dónde esperó (caso 667). Lee la rama publicada del árbol de
// tareas, sin red y sin escribir. Cada hora la escribió quien dio el paso —`taken` en la reserva, `submitted` al
// pasarla a Review, y las dos más `closed` en la entrada de `done/`—, así que no depende de cuándo salió. Una entrada o
// una reserva de antes de esos campos, o una tarea cerrada sin reservarla, dice «sin hora». Las vueltas de Review no se
// publican, y la salida lo dice.

const ST = require('../planning/state')
const V = require('../planning/view')
const S = require('./tasks-sync')
const { fail, planningRoot, USAGE } = require('./io')

const ROUNDS = 'el árbol no las registra: pedir cambios es un comentario en el PR, y la reserva sigue en Review'

const fieldOf = (text, name) => (String(text).match(new RegExp(`^\\s*${name}:\\s*(\\S+)\\s*$`, 'm')) || [])[1] || ''
const timeOf = (text, name) => Date.parse(fieldOf(text, name)) || 0
const hours = (from, to) => (from && to ? (to - from) / 3600000 : null)
const shown = (value) => (value === null ? '—' : `${value.toFixed(1)} h`)

function median(values) {
  const sorted = values.filter((one) => one !== null).sort((a, b) => a - b)
  if (!sorted.length) return null
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

// Lo publicado de cada tarea en `ref`: la entrada de `done/` si se cerró, y si no la reserva de quien tiene el hito
// —la de un hito personal es de su dueño—. La reserva vieja de otra persona, la que quedó cuando quien lidera soltó su
// reclamo, no cuenta.
function history(treeDir, ref, milestone, slugs) {
  const listed = new Set(S.out(treeDir, ['-c', 'core.quotePath=false', 'ls-tree', '-r', '--name-only', ref, '--',
    'claims', 'people', 'done']).split('\n').filter(Boolean))
  const at = (rel) => (listed.has(rel) ? `${ref}:${rel}` : '')
  const holder = milestone.scope && milestone.scope.startsWith('people/') ? milestone.scope.slice('people/'.length)
    : 'claims'
  const claimed = holder === 'claims' ? at(`claims/${V.idOf(milestone)}.md`) : ''
  const names = slugs.map((slug) => at(`done/${slug}.md`))
  const first = S.blobs(treeDir, [claimed, ...names])
  const owner = claimed ? fieldOf(first.get(claimed), 'owner') : (holder === 'claims' ? '' : holder)
  const reservations = slugs.map((slug) => (owner ? at(`people/${owner}/claims/${slug}.md`) : ''))
  const content = new Map([...first, ...S.blobs(treeDir, reservations)])
  return slugs.map((slug, index) => {
    const entry = names[index] && String(content.get(names[index]))
    const reservation = reservations[index] && String(content.get(reservations[index]))
    const text = entry || reservation || ''
    const task = { slug, owner: entry ? fieldOf(entry, 'owner') || owner : (reservation ? owner : ''),
      reviewer: entry ? fieldOf(entry, 'reviewer') : '', reserved: timeOf(text, 'taken'),
      review: timeOf(text, 'submitted'), closed: entry ? timeOf(entry, 'closed') : 0 }
    return { ...task, open: !entry, untimed: Boolean(text) && !task.reserved,
      // Pasó a Review si su reserva lo dice o si la cerró quien revisa; sin `submitted`, lo escribió un motor anterior.
      reviewUntimed: (entry ? Boolean(task.reviewer) : fieldOf(text, 'phase') === 'review') && !task.review,
      closeUntimed: Boolean(entry) && !task.closed,
      build: hours(task.reserved, task.review), wait: hours(task.review, task.closed),
      total: hours(task.reserved, task.closed) }
  })
}

function people(tasks) {
  const keys = [...new Set(tasks.flatMap((task) => [task.owner, task.reviewer]).filter(Boolean))].sort()
  return keys.map((key) => {
    const owned = tasks.filter((task) => task.owner === key && !task.open)
    const reviewed = tasks.filter((task) => task.reviewer === key)
    return { person: key, closed: owned.length, total: median(owned.map((task) => task.total)),
      reviewed: reviewed.length, wait: median(reviewed.map((task) => task.wait)) }
  })
}

function step(task, now) {
  if (!task.open) {
    const who = `${task.owner}${task.reviewer ? ` → ${task.reviewer}` : ' sin revisor'}`
    if (task.closeUntimed) return `${who}: construcción ${shown(task.build)} · sin hora de cierre`
    return `${who}: construcción ${shown(task.build)} · espera de revisión ${shown(task.wait)} · punta a punta `
      + shown(task.total)
  }
  if (task.review) return `${task.owner}: en Review hace ${shown(hours(task.review, now))}`
  if (task.reviewUntimed) return `${task.owner}: en Review, sin hora`
  if (task.reserved) return `${task.owner}: en construcción hace ${shown(hours(task.reserved, now))}`
  if (task.untimed) return `${task.owner}: en construcción, sin hora de reserva`
  return 'sin reservar'
}

function metrics(dir, slug, cli, now = Date.now()) {
  const root = planningRoot(dir)
  if (!slug) return fail('Falta el hito. `ops metrics <planning-dir> <hito> [--json]`', USAGE)
  const view = V.of(root)
  if (!view.tree) {
    return fail('ops metrics es del modo de tareas: lee lo que el árbol publicó de cada tarea. Sin la clave tasks no '
      + 'hay historia compartida que leer.', USAGE)
  }
  if (!view.tree.mounted) return fail(view.tree.errors[0], USAGE)
  const milestone = ST.snapshot(root).milestones.find((one) => one.slug === slug)
  if (!milestone) return fail(`el hito ${slug} no está en la cola.`, USAGE)
  const branch = S.out(view.tree.dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  const ref = `refs/remotes/origin/${branch}`
  if (!branch || !S.out(view.tree.dir, ['rev-parse', '--verify', '--quiet', ref])) {
    return fail(`el árbol de tareas todavía no tiene nada publicado en origin/${branch}: corré ops tasks `
      + 'sync.', USAGE)
  }
  const tasks = history(view.tree.dir, ref, milestone, milestone.tasks.map((task) => task.slug))
  const team = people(tasks)
  if (cli.has('--json')) {
    const iso = (ms) => (ms ? new Date(ms).toISOString() : null)
    const timed = (task) => ({ ...task, reserved: iso(task.reserved), review: iso(task.review),
      closed: iso(task.closed) })
    const read = { milestone: slug, tasks: tasks.map(timed), people: team, rounds: null }
    return console.log(JSON.stringify(read, null, 2))
  }
  const closed = tasks.filter((task) => !task.open).length
  console.log(`Hito ${slug}: ${tasks.length} tarea(s), ${closed} cerrada(s). Lo publicado hasta el último sync, en `
    + 'horas de reloj.')
  for (const task of tasks) console.log(`  ${task.slug}  ${step(task, now)}`)
  if (team.length) console.log('Por persona')
  for (const one of team) {
    const parts = [one.closed ? `${one.closed} cerrada(s), mediana de punta a punta ${shown(one.total)}` : '',
      one.reviewed ? `${one.reviewed} revisada(s), mediana de espera ${shown(one.wait)}` : ''].filter(Boolean)
    console.log(`  ${one.person}: ${parts.join('; ') || 'nada cerrado todavía'}`)
  }
  if (tasks.some((task) => task.untimed || task.reviewUntimed || task.closeUntimed)) {
    console.log('Sin hora: la reserva o la entrada se escribió antes de que ops claim, ops review y ops done guardaran '
      + 'la hora de su paso, o la tarea se cerró sin reservarla.')
  }
  console.log(`Vueltas de Review: ${ROUNDS}.`)
}

module.exports = { metrics, history, people }
