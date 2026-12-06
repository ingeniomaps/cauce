'use strict'

// La edad del reclamo de un hito (caso 618; plan de equipos grandes, secciones 7 y 12). Viejo es el de un hito sin
// ninguna publicación de su dueño en más de 5 días laborales que toque sus tareas: un cierre, o una reserva renovada.
// Es pura —recibe el árbol ya leído— para que juzguen con la misma función `ops context`, `ops release` y la excepción
// de `publishable`, que la aplica sobre el árbol integrado.
//
// La edad sale del contenido (R28), no del `git log`: el autor de git es el email de una máquina, no la clave de la
// persona (sección 3). Días laborales son de lunes a viernes, sin feriados (decisión del caso).

const P = require('./parser')

const STALE_WORKDAYS = 5
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86400000

const valid = (day) => typeof day === 'string' && DATE.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`))
const msOf = (day) => Date.parse(`${day}T00:00:00Z`)
const weekday = (ms) => ![0, 6].includes(new Date(ms).getUTCDay())

// Los días de lunes a viernes después de `from` y hasta `to`, inclusive; 0 si `to` no es posterior.
function workdays(from, to) {
  if (!valid(from) || !valid(to)) return 0
  const days = Math.round((msOf(to) - msOf(from)) / DAY_MS)
  if (days <= 0) return 0
  const weeks = Math.floor(days / 7)
  let count = weeks * 5
  for (let i = weeks * 7 + 1; i <= days; i += 1) if (weekday(msOf(from) + i * DAY_MS)) count += 1
  return count
}

// La fecha más nueva de su dueño sobre el hito: el `started` del reclamo, la `fecha` de cada entrada de `done/` de una
// tarea del hito con su `owner`, y el `seen` (o el `started`) de cada reserva suya de una de esas tareas.
function lastActivity(claim, tree) {
  const tasks = new Set(tree.tasks.get(claim.milestone) || [])
  return [claim.started,
    ...tree.done.filter((one) => tasks.has(one.slug) && one.owner === claim.owner).map((one) => one.fecha),
    ...tree.reservations.filter((one) => one.owner === claim.owner && tasks.has(one.slug))
      .map((one) => one.seen || one.started)].filter(valid).sort().pop() || ''
}

// Sin ninguna fecha que se pueda leer no se juzga: `check` ya da error por el `started` mal escrito.
function stale(claim, tree, today) {
  const last = lastActivity(claim, tree)
  return Boolean(last) && workdays(last, today) > STALE_WORKDAYS
}

// El primer día en que el reclamo está viejo si su dueño no publica nada antes, o '' si no se puede saber.
function agesOn(claim, tree) {
  const last = lastActivity(claim, tree)
  if (!last) return ''
  let ms = msOf(last)
  for (let count = 0; count <= STALE_WORKDAYS;) {
    ms += DAY_MS
    if (weekday(ms)) count += 1
  }
  return new Date(ms).toISOString().slice(0, 10)
}

const CLAIM = /^claims\/([^/]+)\.md$/
const MILESTONE = /^(teams\/[^/]+|global)\/backlog\/([^/]+)\.md$/
const DONE = /^(?:archive\/\d{4}-\d{2}-\d{2}\/)?done\/([^/]+)\.md$/
const RESERVATION = /^people\/([^/]+)\/claims\/([^/]+)\.md$/
// Las rutas del árbol que hacen falta para juzgar una edad.
const wanted = (rel) => [CLAIM, MILESTONE, RESERVATION, DONE].some((pattern) => pattern.test(rel))

// El árbol que juzgan las funciones de arriba, desde rutas del árbol de tareas y `text(rel)`, su contenido o null.
// `done` puede llegar ya leído (las entradas de `V.done`), y entonces las rutas de `done/` no se miran. La reserva es
// de la persona de su carpeta, no de lo que diga su `owner`: la carpeta es lo que nadie más escribe.
function fromFiles(rels, text, done = null) {
  const tree = { claims: [], scopes: new Map(), tasks: new Map(), done: done || [], reservations: [] }
  for (const rel of rels) {
    const body = text(rel)
    if (typeof body !== 'string') continue
    const field = P.frontmatter(body)
    let match = rel.match(CLAIM)
    if (match) { tree.claims.push({ milestone: match[1], owner: field('owner'), started: field('started') }); continue }
    match = rel.match(MILESTONE)
    if (match) {
      tree.scopes.set(match[2], match[1])
      tree.tasks.set(match[2], P.withoutComments(body).split('\n').map(P.taskFromLine).filter(Boolean)
        .map((task) => task.slug))
      continue
    }
    match = rel.match(RESERVATION)
    if (match) {
      tree.reservations.push({ owner: match[1], slug: match[2], seen: field('seen'), started: field('started') })
      continue
    }
    match = !done && rel.match(DONE)
    if (match) tree.done.push({ slug: match[1], owner: P.doneField(body, 'owner'), fecha: P.doneField(body, 'fecha') })
  }
  return tree
}

module.exports = { workdays, lastActivity, stale, agesOn, wanted, fromFiles }
