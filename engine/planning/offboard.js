'use strict'

// Qué cambia en el árbol con la baja de una persona (caso 619). Pura: recibe las rutas del árbol y su texto, y devuelve
// qué se escribe, qué se borra y con qué choca; escribir, publicar y consolidar es de `engine/cli/offboard.js`. Lo que
// no nombra se queda donde está: los hitos de equipo que creó (los edita quien los reclame) y sus acciones resueltas en
// un alcance compartido.

const BK = require('./backlog')
const HA = require('./human-actions')
const P = require('./parser')

const PREFIXED = /^([a-z0-9][a-z0-9_-]*)\.([^.].*\.md)$/
const SHARED = /^(teams\/[^/]+|global)\/(inbox\/[^/]+|human)\/([^/]+)$/

// `for: <de>` pasa a `for: <a>`; y si la acción queda dirigida a quien la abrió, sin `urgent`: una urgente para uno
// mismo es un error de `check` (caso 611) y no bloquea a nadie.
function retarget(text, from, to, creator) {
  const front = (text.match(/^---\n[\s\S]*?^---\n/m) || [''])[0]
  if (!front) return text
  let head = front.replace(new RegExp(`^for:[ \\t]*${from}[ \\t]*$`, 'm'), `for: ${to}`)
  if (P.frontmatter(head)('for') === creator) head = head.replace(/^urgent:.*\n/m, '')
  return head + text.slice(front.length)
}

const open = (rel, text) => !HA.parse(rel.split('/').pop(), text).resolved

// El hito personal que pasa a `to`: su `owner`, si lo declara, es la carpeta donde vive (`tree-check.js`), y `from`
// suma a quien se fue, que `check` y `consolidate` cuentan como dueño anterior de lo que cerró (caso 708). El cuerpo no
// se toca.
function handOver(body, person, to) {
  // La misma apertura que `core/frontmatter.js` (`---` con blancos detrás): si no, un hito que la escribe así ganaba un
  // segundo frontmatter y perdía `order` y `line`.
  const front = (body.match(/^---\s*\n(?:[\s\S]*?\n)?---[^\n]*(?:\n|$)/) || [''])[0]
  if (!front) return `---\nfrom: ${person}\n---\n\n${body}`
  const before = BK.previousOwners(front)
  let head = front.replace(new RegExp(`^owner:[ \\t]*${person}[ \\t]*$`, 'm'), `owner: ${to}`)
  if (!before.includes(person)) {
    const from = `from: ${[...before, person].join(', ')}`
    head = before.length ? head.replace(/^from:.*$/m, from) : head.replace(/\n(---[^\n]*\n?)$/, `\n${from}\n$1`)
  }
  return head + body.slice(front.length)
}

// `files` son las rutas del árbol; `text(rel)` su contenido. Devuelve `writes` (`{ path, text }`), `deletes`,
// `collisions` (rutas de `to` que ya existen) y `counts`, lo que dice la salida.
function plan({ files, text, person, to, today }) {
  const exists = new Set(files)
  const writes = []
  const deletes = []
  const collisions = []
  const counts = { milestones: 0, claims: 0, inbox: 0, human: 0, retargeted: 0, archived: 0 }
  const move = (from, target, body, kind) => {
    if (exists.has(target)) return collisions.push(target)
    writes.push({ path: target, text: body })
    deletes.push(from)
    counts[kind] += 1
    return undefined
  }
  const own = `people/${person}/`
  for (const rel of files) {
    const body = text(rel)
    if (typeof body !== 'string') continue
    if (rel.startsWith(own)) {
      const rest = rel.slice(own.length)
      const kind = /^backlog\/[^/]+\.md$/.test(rest) ? 'milestones' : /^inbox\//.test(rest) ? 'inbox'
        : /^human\/[^/]+\.md$/.test(rest) && open(rel, body) ? 'human' : ''
      const moved = kind === 'milestones' ? handOver(body, person, to) : body
      if (kind) move(rel, `people/${to}/${rest}`, moved, kind)
      else {
        writes.push({ path: `archive/${today}/${rel}`, text: body })
        deletes.push(rel)
        counts.archived += 1
      }
      continue
    }
    if (/^claims\/[^/]+\.md$/.test(rel) && P.frontmatter(body)('owner') === person) {
      deletes.push(rel)
      counts.claims += 1
      continue
    }
    const shared = rel.match(SHARED)
    if (!shared) continue
    const [, , folder, name] = shared
    const named = name.match(PREFIXED)
    const human = folder === 'human'
    if (named && named[1] === person && (!human || open(rel, body))) {
      const target = rel.slice(0, -name.length) + `${to}.${named[2]}`
      move(rel, target, human ? retarget(body, person, to, to) : body, human ? 'human' : 'inbox')
    } else if (human && named && P.frontmatter(body)('for') === person) {
      writes.push({ path: rel, text: retarget(body, person, to, named[1]) })
      counts.retargeted += 1
    }
  }
  return { writes, deletes, collisions, counts }
}

module.exports = { plan, handOver }
