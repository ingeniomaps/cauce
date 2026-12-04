'use strict'

// Qué hace `ops tasks migrate` con la cola del `planning/` de ops (caso 637): cada hito de `BACKLOG.md` y de
// `backlog/` pasa a `backlog/` del alcance elegido del árbol de tareas, con el prefijo de quien migra si el alcance es
// compartido (plan, sección 5). Las tareas conservan su nombre (R25). Es puro: recibe textos y conjuntos, no lee el
// disco, y devuelve lo que se escribe, lo que queda en ops y por qué no se puede.

const P = require('./parser')
const BK = require('./backlog')

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const milestonesOf = (text) => P.withoutComments(text).split('\n').map((line) => line.match(P.MILESTONE_HEADING))
  .filter(Boolean).map((found) => found[1])
// En un alcance compartido el hito dice de quién es (`tree-check`): el `owner` de quien migra, si no trae uno.
const owned = (text, me) => {
  if (P.frontmatter(text)('owner')) return text
  return /^---\s*\n/.test(text) ? text.replace(/^---\s*\n/, `---\nowner: ${me}\n`)
    : `---\nowner: ${me}\n---\n\n${text}`
}
// La línea de un hito sólo vale en la carpeta de quien la declaró (caso 633): en otro alcance nadie lo podría tomar.
// Toca sólo el bloque que lee `core/frontmatter`, y todas sus `line:`: el parser se queda con la última.
const unlined = (text) => text.replace(/^(---\s*\n)([\s\S]*?)(\n---)/, (all, open, block, close) => open
  + block.split('\n').filter((one) => !/^line:/.test(one)).join('\n') + close)
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const tasksOf = (text) => P.withoutComments(text).split('\n').map(P.taskFromLine).filter(Boolean).map((one) => one.slug)

// `scope` es `people/<clave>`, `teams/<equipo>` o `global`; `me` es la clave de quien migra. `queue` es el texto de
// `BACKLOG.md` y `files` los de `backlog/`, `{ file, text }`. `busy` son las tareas de ops tomadas o en un WIP, `has`
// dice si una ruta ya está en el árbol y `lines` son las líneas que `me` declaró en su carpeta.
function plan({ scope, me, queue, files, busy, has, lines = new Set() }) {
  const shared = !scope.startsWith('people/')
  const split = BK.splitBacklog(queue)
  const parts = [...split.files.map((one) => ({ from: 'BACKLOG.md', slug: one.slug, text: one.text })),
    ...files.map(({ file, text }) => ({ from: file, slugs: milestonesOf(text), text }))]
  const errors = []
  const moves = []
  const seen = new Map()
  for (const part of parts) {
    const slugs = part.slugs || [part.slug]
    if (slugs.length !== 1) {
      errors.push(slugs.length ? `${part.from} tiene ${slugs.length} hitos: partilo, un hito por archivo, y volvé a `
        + 'correrlo' : `${part.from} no tiene un encabezado «## Hito <slug> — <título>» sin comentar`)
      continue
    }
    const [slug] = slugs
    const bare = shared && slug.startsWith(`${me}.`) ? slug.slice(me.length + 1) : slug
    if (!SLUG.test(bare)) {
      errors.push(`${part.from}: el hito «${slug}» no es un slug (minúsculas y guiones), y es el nombre del archivo`
        + `${!shared && slug.startsWith(`${me}.`) ? '; en tu carpeta el prefijo sobra' : ''}`)
      continue
    }
    const id = shared ? `${me}.${bare}` : bare
    const rel = `${scope}/backlog/${id}.md`
    const tasks = tasksOf(part.text)
    for (const task of tasks.filter((one) => busy.has(one))) {
      errors.push(`${task} está tomada en ops: terminala o soltala con la mecánica con que empezó, y migrá después`)
    }
    // Dos hitos de ops que caen en el mismo archivo: escribirlos pisaría uno, y los dos saldrían de ops.
    if (seen.has(rel)) errors.push(`${part.from} y ${seen.get(rel)} van los dos a ${rel}: renombrá uno de los dos`)
    seen.set(rel, part.from)
    if (has(rel)) errors.push(`${rel} ya está en el árbol: renombrá uno de los dos hitos (las tareas no cambian, R25)`)
    const renamed = shared ? owned(part.text.replace(new RegExp(`^(##\\s+Hito\\s+)${escape(slug)}(?=\\s)`, 'm'),
      `$1${id}`), me) : part.text
    const line = P.frontmatter(part.text)('line')
    const why = shared ? 'las líneas son de una persona, y el alcance es compartido'
      : 'no es una línea tuya en el árbol'
    const dropped = line && (shared || !lines.has(line)) ? `sin line: ${line} (${why})` : ''
    moves.push({ from: part.from, slug, id, rel, text: dropped ? unlined(renamed) : renamed, tasks, dropped })
  }
  return { moves, errors, queue: split.files.length ? split.backlog : queue,
    removes: files.map(({ file }) => file) }
}

module.exports = { plan }
