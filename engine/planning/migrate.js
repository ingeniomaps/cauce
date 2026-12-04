'use strict'

// Qué hace `ops tasks migrate` con la cola del `planning/` de ops (caso 637): cada hito de `BACKLOG.md` y de
// `backlog/` pasa a `backlog/` del alcance elegido del árbol de tareas, con el prefijo de quien migra si el alcance es
// compartido (plan, sección 5). Las tareas conservan su nombre (R25). Con ellos van las entradas del inbox y las
// acciones humanas pendientes (caso 638). Es puro: recibe textos y conjuntos, no lee el disco, y devuelve lo que se
// escribe, lo que queda en ops y por qué no se puede.

const P = require('./parser')
const BK = require('./backlog')
const IB = require('./inbox')
const HA = require('./human-actions')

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

// Las viñetas con nombre de las secciones de `INBOX.md`, con las líneas sangradas que las continúan (como las lee
// `P.inboxSections`), y el texto sin ellas: la prosa y las viñetas sin nombre se quedan, y `unnamed` las cuenta.
function inboxBullets(raw) {
  // Un editor en Windows no cambia lo que el archivo dice: se lee sin el `\r` ni el BOM, y lo que queda vuelve con
  // ellos para no reescribir el resto en ops (con fines mezclados, vuelve todo en CRLF).
  const mark = raw.startsWith('\uFEFF') ? '\uFEFF' : ''
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  const text = raw.slice(mark.length).replace(/\r\n/g, '\n')
  const found = []
  const rest = []
  let section = ''
  let open = null
  let unnamed = 0
  for (const line of text.split('\n')) {
    const heading = line.match(/^##\s+(.*)$/)
    // Con dos secciones en el título, la entrada va a la primera: en el árbol es un archivo, en una sola carpeta.
    if (heading) section = P.sectionsNamed(heading[1])[0] || ''
    const named = section && line.match(/^[-*]\s+(?:\[[ xX]\]\s+)?\*\*([^*\n]*)/)
    if (named) {
      open = { section, name: named[1].trim(), lines: [line] }
      found.push(open)
    } else if (open && /^\s+\S/.test(line)) open.lines.push(line)
    else {
      open = null
      if (section && /^[-*][ \t]+/.test(line)) unnamed += 1
      rest.push(line)
    }
  }
  return { found, rest: mark + rest.join(eol), unnamed }
}

// Una acción humana del árbol dice para quién es (`for`); la de ops no lo tenía, y es de quien migra (decisión del
// 2026-12-03).
const withTarget = (text, me) => text.replace(/^\uFEFF/, '').replace(/^---\s*\n/, `---\nfor: ${me}\n`)

// `scope` es `people/<clave>`, `teams/<equipo>` o `global`; `me` es la clave de quien migra. `queue` es el texto de
// `BACKLOG.md` y `files` los de `backlog/`, `{ file, text }`. `busy` son las tareas de ops tomadas o en un WIP, `has`
// dice si una ruta ya está en el árbol y `lines` son las líneas que `me` declaró en su carpeta. `inbox` es el texto de
// `INBOX.md`, `entries` los archivos de `inbox/<sección>/` (`{ file, section, text }`) y `human` los de `human/`.
function plan({ scope, me, queue, files, busy, has, lines = new Set(), inbox = '', entries = [], human = [] }) {
  const shared = !scope.startsWith('people/')
  const split = BK.splitBacklog(queue)
  const parts = [...split.files.map((one) => ({ from: 'BACKLOG.md', slug: one.slug, text: one.text })),
    ...files.map(({ file, text }) => ({ from: file, slugs: milestonesOf(text), text }))]
  const errors = []
  const moves = []
  const seen = new Map()
  // Dos cosas de ops que caen en el mismo archivo: escribirlas pisaría una, y las dos saldrían de ops.
  const lands = (rel, from, rename) => {
    if (seen.has(rel)) errors.push(`${from} y ${seen.get(rel)} van los dos a ${rel}: renombrá uno de los dos`)
    seen.set(rel, from)
    if (has(rel)) errors.push(`${rel} ya está en el árbol: ${rename}`)
  }
  const prefixed = (name) => (shared && !name.startsWith(`${me}.`) ? `${me}.${name}` : name)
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
    lands(rel, part.from, 'renombrá uno de los dos hitos (las tareas no cambian, R25)')
    const renamed = shared ? owned(part.text.replace(new RegExp(`^(##\\s+Hito\\s+)${escape(slug)}(?=\\s)`, 'm'),
      `$1${id}`), me) : part.text
    const line = P.frontmatter(part.text)('line')
    const why = shared ? 'las líneas son de una persona, y el alcance es compartido'
      : 'no es una línea tuya en el árbol'
    const dropped = line && (shared || !lines.has(line)) ? `sin line: ${line} (${why})` : ''
    moves.push({ kind: 'milestone', from: part.from, slug, id, rel, text: dropped ? unlined(renamed) : renamed, tasks,
      dropped })
  }
  const bullets = inboxBullets(inbox)
  const notes = [
    ...entries.map(({ file, section, text }) => ({ from: file, section, text, names: P.entryNames(text) })),
    ...bullets.found.map(({ section, name, lines: raw }) => ({ from: `INBOX.md «${name}»`, section,
      text: `${raw.join('\n')}\n`, names: [name] }))]
  let nameless = 0
  for (const note of notes) {
    // Sin una entrada con nombre no hay nada que citar ni contar, como la viñeta sin nombre de `INBOX.md`: se queda.
    if (!note.names.length) {
      nameless += 1
      continue
    }
    if (note.names.length > 1) {
      errors.push(`${note.from} tiene ${note.names.length} entradas con nombre: partilo, una por archivo, y volvé a `
        + 'correrlo')
      continue
    }
    const base = IB.slugs(note.names[0])[1]
    if (!base) {
      errors.push(`${note.from}: la entrada «${note.names[0]}» no da un nombre de archivo: renombrala`)
      continue
    }
    const rel = `${scope}/inbox/${note.section}/${prefixed(base)}.md`
    lands(rel, note.from, 'renombrá una de las dos entradas')
    moves.push({ kind: 'inbox', from: note.from, rel, text: note.text })
  }
  let resolved = 0
  for (const { file, text } of human) {
    const name = file.slice(`${HA.DIR}/`.length)
    const row = HA.parse(name, text)
    if (!row.valid) {
      errors.push(`${file}: el status «${row.state}» no es pendiente ni resuelta: arreglalo en ops y volvé a correrlo`)
      continue
    }
    // Lo resuelto ya no bloquea a nadie: se queda en ops, donde `ops archive` lo guarda con el resto.
    if (row.resolved) {
      resolved += 1
      continue
    }
    const rel = `${scope}/${HA.DIR}/${prefixed(name.slice(0, -'.md'.length))}.md`
    lands(rel, file, 'renombrá una de las dos acciones')
    const unseen = !shared && row.for && row.for !== me ? `con for: ${row.for}, que no lee tu carpeta` : ''
    moves.push({ kind: 'human', from: file, rel, text: row.for ? text : withTarget(text, me),
      target: row.for ? unseen : `con for: ${me} (no decía para quién)` })
  }
  return { moves, errors, queue: split.files.length ? split.backlog : queue,
    inbox: bullets.found.length ? bullets.rest : null, unnamed: bullets.unnamed, nameless, resolved,
    removes: [...files, ...[...entries, ...human].filter((one) => moves.some((move) => move.from === one.file))]
      .map(({ file }) => file) }
}

module.exports = { plan }
