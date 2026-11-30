'use strict'

// Qué puede publicar esta persona en el árbol de tareas: la tabla «Quién escribe qué» del plan de equipos grandes
// (sección 7), fila por fila (caso 598). Es pura —recibe textos y mapas, no lee el disco ni git— para que la usen
// `sync` y, en la fase 2, el guard por ruta y dueño. Cerrada por defecto (R27): una ruta que ninguna fila nombra es
// `foreign`, y cada escritura sobre lo ajeno es una excepción declarada con su nombre.
//
// `before` y `after` son el texto de la ruta en el último sync y en disco, null si no está. `tree` sale del árbol
// integrado: `claims` (hito → owner del reclamo), `holders` (tarea → quien tiene su hito) y `reviews`
// (`<persona>/<tarea>` de las reservas en `phase: review`). `edited` son los hitos que esta misma publicación
// lleva, con su texto nuevo.

const P = require('./parser')
const { SHAPE } = require('../config/machine')

const EMPTY = { claims: new Map(), holders: new Map(), reviews: new Set() }
// `<persona>.<nombre>.md`, como en `tree-check.js`: la clave adelante dice quién lo creó.
const PREFIXED = /^([a-z0-9][a-z0-9_-]*)\.([^.].*)\.md$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

const ownerOf = (text) => (text === null ? null : P.frontmatter(text)('owner'))
// Un campo de una entrada de `done/`, que va indentado bajo su viñeta y no en un frontmatter.
const doneField = (text, name) => ((text || '').match(new RegExp(`^[^\\S\\n]+${name}:[^\\S\\n]*(\\S+)`, 'm')) || [])[1]
  || ''
const sides = (before, after) => [before, after].filter((one) => one !== null)
const tasksOf = (text) => new Set(P.withoutComments(text || '').split('\n').map(P.taskFromLine).filter(Boolean)
  .map((task) => task.slug))
const leads = (me, scope) => me.leads.includes(scope === 'global' ? 'global' : scope.slice('teams/'.length))

// «Sólo `status`»: fuera de esa línea del frontmatter, el archivo es el mismo byte por byte.
function onlyStatus(before, after) {
  const rest = (text) => text.replace(/^(---\n[\s\S]*?)^status:.*\n/m, '$1')
  return P.frontmatter(before)('status') !== P.frontmatter(after)('status') && rest(before) === rest(after)
}

// Sin la fila `machine` del frontmatter: editar un reclamo propio es pasarlo de máquina, y nada más (plan, §7; caso
// 602). Y el valor nuevo tiene forma de id, porque sale en las negativas que leen otras personas.
const withoutMachine = (text) => text.replace(/^(---\n(?:(?!---\n)[^\n]*\n)*?)machine:[^\n]*\n/, '$1')
const movedTo = (text) => SHAPE.test(P.frontmatter(text)('machine') || '')

function claim({ me, before, after }) {
  // Soltar el reclamo viejo de otra persona es de quien lidera, y su fila llega con el punto 11 de la 1c.
  if (!sides(before, after).every((text) => ownerOf(text) === me.key)) return 'foreign'
  return before === null || after === null || (movedTo(after) && withoutMachine(before) === withoutMachine(after))
    ? 'exception:claim' : 'foreign'
}

function done(slug, { me, before, after, tree }) {
  // Al crearla, propia es la entrada de una tarea cuyo hito tengo yo (o que ya no está en ningún hito): ponerse de
  // `owner` no vuelve propia la tarea de otro (caso 601). Lo que ya se publicó lo edita su `owner`, como siempre.
  const holder = tree.holders.get(slug)
  const mine = before !== null || holder === undefined || holder === me.key
  if (mine && sides(before, after).every((text) => doneField(text, 'owner') === me.key)) return 'own'
  const owner = doneField(after, 'owner')
  // Quien revisa crea la entrada a nombre de quien tiene el hito, y de una tarea que esa persona publicó en Review
  // (plan, §7): lo que se coteja es el árbol, no quien la escribe.
  if (before === null && doneField(after, 'reviewer') === me.key && owner && owner !== me.key
    && tree.holders.get(slug) === owner && (tree.reviews || EMPTY.reviews).has(`${owner}/${slug}`)) {
    return 'exception:done-reviewer'
  }
  return 'foreign'
}

function shared(scope, rest, { me, before, after, tree, edited }) {
  const [kind, ...tail] = rest
  const shape = (kind === 'inbox' && tail.length === 2) || (['backlog', 'human'].includes(kind) && tail.length === 1)
  const named = shape && tail[tail.length - 1].match(PREFIXED)
  if (!named) return 'foreign'
  const [file, creator, name] = named
  const mine = creator === me.key
  if (kind === 'backlog') {
    // Un escritor por hito: mientras otro lo tiene reclamado, ni quien lo planificó lo toca.
    const holder = tree.claims.get(file.slice(0, -'.md'.length))
    if (holder && holder !== me.key) return 'foreign'
    if (holder === me.key && !mine) return 'exception:claimed-milestone'
    // Sólo quien lidera crea hitos globales (plan, sección 5).
    if (mine && scope === 'global' && before === null && !leads(me, 'global')) return 'foreign'
    return mine ? 'own' : 'foreign'
  }
  if (mine) return 'own'
  if (kind === 'inbox' && after === null && before !== null) {
    if (leads(me, scope)) return 'exception:inbox-lead'
    // Promover es que el hito sume ahora una tarea con el nombre de la entrada: una que ya tenía no lo prueba.
    if (edited.some((one) => one.path.startsWith(`${scope}/backlog/`) && tasksOf(one.after).has(name)
      && !tasksOf(one.before).has(name))) {
      return 'exception:inbox-promote'
    }
    return 'foreign'
  }
  if (kind === 'human' && before !== null && after !== null) {
    const target = P.frontmatter(before)('for')
    if ((target === me.key || me.roles.includes(target)) && onlyStatus(before, after)) return 'exception:human-status'
  }
  return 'foreign'
}

// `own`, `exception:<fila>` o `foreign` para la ruta `rel` del árbol.
function publishable(rel, { me, before = null, after = null, tree = EMPTY, edited = [] } = {}) {
  if (!me || !rel || sides(before, after).length === 0) return 'foreign'
  const parts = rel.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..')) return 'foreign'
  const at = { me, before, after, tree, edited }
  // Archivar mueve: la copia en `archive/<fecha>/` vale lo que valdría la ruta original.
  if (parts[0] === 'archive' && DATE.test(parts[1] || '') && parts.length > 2) {
    return publishable(parts.slice(2).join('/'), at)
  }
  if (parts[0] === 'people') {
    return parts[1] === me.key && parts.length > 2 && parts[2] !== 'scratch' ? 'own' : 'foreign'
  }
  const leaf = parts.length === 2 && parts[1].endsWith('.md') ? parts[1].slice(0, -'.md'.length) : ''
  if (parts[0] === 'claims' && leaf) return claim(at)
  if (parts[0] === 'done' && leaf) return done(leaf, at)
  if (parts[0] === 'teams' && parts.length > 3) return shared(`teams/${parts[1]}`, parts.slice(2), at)
  if (parts[0] === 'global' && parts.length > 2) return shared('global', parts.slice(1), at)
  return 'foreign'
}

// El cierre de quien revisa que sería la excepción si la reserva del dueño estuviera en Review: nunca la pasó, o la
// soltó, la sacó de Review o la volvió a tomar antes de que saliera (caso 601). Devuelve ese dueño, o ''; sirve para
// decirlo en vez de un «es de» que no explica nada.
function missingReview(rel, { me, before = null, after = null, tree = EMPTY } = {}) {
  const slug = (rel.match(/^done\/([^/]+)\.md$/) || [])[1]
  const owner = doneField(after, 'owner')
  return slug && before === null && me && doneField(after, 'reviewer') === me.key && owner && owner !== me.key
    && tree.holders.get(slug) === owner && !(tree.reviews || EMPTY.reviews).has(`${owner}/${slug}`) ? owner : ''
}

// De quién es una ruta, para decir a quién le toca lo que no se publica: la carpeta, la clave del nombre o el `owner`.
function ownerOfPath(rel, before, after) {
  const parts = rel.split('/')
  if (parts[0] === 'people') return parts[1] || ''
  if (parts[0] === 'claims') return sides(before, after).map(ownerOf).find(Boolean) || ''
  if (parts[0] === 'done') return sides(before, after).map((text) => doneField(text, 'owner')).find(Boolean) || ''
  return (parts[parts.length - 1].match(PREFIXED) || [])[1] || ''
}

// La entrada de `done/` con la marca que su dueño escribe cuando ops ya la tiene (plan, §7; caso 617). Vive acá porque
// archivarla así sigue siendo mover, y `classify` lo reconoce con el mismo texto que escribe `ops tasks sync`.
const consolidated = (text) => `${text.trimEnd()}\n  status: consolidated\n`

// Clasifica `rows` (`{ path, before, after }`) en tres pasadas: los borrados de inbox miran los hitos que la primera
// pasada dejó salir, porque promover una entrada es editar el hito al que va. Y archivar es mover: la copia nueva en
// `archive/<fecha>/` con el contenido de un original que se borra —o, en `done/`, con la marca sumada— vale lo que
// vale borrar ese original.
function classify(rows, options) {
  const verdict = new Map()
  const isInbox = (row) => /^(teams\/[^/]+|global)\/inbox\//.test(row.path)
  const judge = (row, extra = {}) => publishable(row.path, { ...options, ...row, ...extra })
  for (const row of rows.filter((one) => !isInbox(one))) verdict.set(row.path, judge(row))
  const edited = rows.filter((row) => /\/backlog\//.test(row.path) && verdict.get(row.path) !== 'foreign')
  for (const row of rows.filter(isInbox)) verdict.set(row.path, judge(row, { edited }))
  for (const row of rows.filter((one) => one.before === null)) {
    const original = (row.path.match(/^archive\/\d{4}-\d{2}-\d{2}\/(.+)$/) || [])[1]
    const moved = original && rows.find((one) => one.path === original && one.after === null
      && (one.before === row.after || (original.startsWith('done/') && consolidated(one.before) === row.after)))
    if (moved) verdict.set(row.path, verdict.get(original))
  }
  return verdict
}

module.exports = { publishable, classify, ownerOfPath, missingReview, consolidated }
