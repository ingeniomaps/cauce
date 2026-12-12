'use strict'

// Qué puede publicar esta persona en el árbol de tareas: la tabla «Quién escribe qué» del plan de equipos grandes
// (sección 7), fila por fila (caso 598). Es pura —recibe textos y mapas, no lee el disco ni git— para que la usen
// `sync` y el guard de límites, que pregunta por la ruta con `byHand` (caso 625). Cerrada por defecto (R27): una ruta
// que ninguna fila nombra es `foreign`, y cada escritura sobre lo ajeno es una excepción declarada con su nombre.
//
// `before` y `after` son el texto de la ruta en el último sync y en disco, null si no está. `tree` sale del árbol
// integrado: `claims` (hito → owner del reclamo), `holders` (tarea → quienes tienen un hito con ella, '' por un hito
// compartido que nadie reclamó) y `reviews`
// (`<persona>/<tarea>` de las reservas en `phase: review`); y, si hacen falta, `activity` (lo que juzga la edad de un
// reclamo, de `claim-age.js`) con `today`, `departed` (quien se fue → sus equipos, de `people.js`) y `own` (una función
// que da los slugs de mis hitos en disco, para un motivo). `edited` son los hitos que esta misma publicación lleva, con
// su texto nuevo.

const P = require('./parser')
const HA = require('./human-actions')
const PE = require('./people')
const CA = require('./claim-age')
const OB = require('./offboard')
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
// Los que tienen un hito con `slug` y no son `key`: una entrada de `done/` se nombra por slug y los cierra a todos.
const othersHolding = (tree, slug, key) => [...new Set((tree.holders.get(slug) || []).filter((one) => one !== key))]
const leads = (me, scope) => me.leads.includes(scope === 'global' ? 'global' : scope.slice('teams/'.length))
// Quién puede crear un hito ahí: en global, quien lo lidera (plan, sección 5); en un equipo, sus miembros y quien lo
// lidera, que `people.json` no obliga a ser miembro (caso 625, decisión 3).
const createsIn = (me, scope) => leads(me, scope)
  || (scope !== 'global' && (me.teams || []).includes(scope.slice('teams/'.length)))

// «Sólo `status`»: fuera de esa línea del frontmatter, el archivo es el mismo byte por byte.
function onlyStatus(before, after) {
  const rest = (text) => text.replace(/^(---\n[\s\S]*?)^status:.*\n/m, '$1')
  return P.frontmatter(before)('status') !== P.frontmatter(after)('status') && rest(before) === rest(after)
}

// Sin la fila `machine` del frontmatter: editar un reclamo propio es pasarlo de máquina, y nada más (plan, §7; caso
// 602). Y el valor nuevo tiene forma de id, porque sale en las negativas que leen otras personas.
const withoutMachine = (text) => text.replace(/^(---\n(?:(?!---\n)[^\n]*\n)*?)machine:[^\n]*\n/, '$1')
const movedTo = (text) => SHAPE.test(P.frontmatter(text)('machine') || '')

function claim(id, { me, before, after, tree }) {
  if (!sides(before, after).every((text) => ownerOf(text) === me.key)) {
    return before !== null && after === null && leadReleases(id, before, me, tree) ? 'exception:claim-lead-stale'
      : 'foreign'
  }
  return before === null || after === null || (movedTo(after) && withoutMachine(before) === withoutMachine(after))
    ? 'exception:claim' : 'foreign'
}

// Soltar el reclamo viejo de otra persona (plan, §7; caso 618): lo hace quien lidera el alcance del hito o lo global, y
// sólo si está viejo en el árbol integrado. Sin `activity` no hay con qué juzgarlo, y no se suelta.
function leadReleases(id, before, me, tree) {
  const activity = tree.activity
  const scope = activity && activity.scopes.get(id)
  if (!scope || !PE.covers(me, scope)) return false
  const field = P.frontmatter(before)
  return CA.stale({ milestone: id, owner: field('owner'), started: field('started') }, activity, tree.today)
}

// Si `owner` tiene un hito con `slug` y nadie más lo tiene: el cierre a su nombre no alcanza a otra persona.
const onlyHolder = (tree, slug, owner) => (tree.holders.get(slug) || []).includes(owner)
  && othersHolding(tree, slug, owner).length === 0

function done(slug, { me, before, after, tree }) {
  // Al crearla, propia es la entrada de una tarea que sólo está en hitos míos (o en ninguno): ponerse de
  // `owner` no vuelve propia la tarea de otro (caso 601). Lo que ya se publicó lo edita su `owner`, como siempre.
  const mine = before !== null || othersHolding(tree, slug, me.key).length === 0
  if (mine && sides(before, after).every((text) => doneField(text, 'owner') === me.key)) return 'own'
  const owner = doneField(after, 'owner')
  // Quien revisa crea la entrada a nombre de quien tiene el hito, y de una tarea que esa persona publicó en Review
  // (plan, §7): lo que se coteja es el árbol, no quien la escribe.
  if (before === null && doneField(after, 'reviewer') === me.key && owner && owner !== me.key
    && onlyHolder(tree, slug, owner) && (tree.reviews || EMPTY.reviews).has(`${owner}/${slug}`)) {
    return 'exception:done-reviewer'
  }
  return 'foreign'
}

function shared(scope, rest, { me, before, after, tree, edited, byPath }) {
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
    // La creación y no la edición: un cambio de equipo no deja sin quien los edite los hitos que ya existían.
    if (mine && before === null && !createsIn(me, scope)) return 'foreign'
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
    // El mismo asignado que `pendingHumanActions` le muestra a `context` (caso 685), con su mismo lector: otro leía
    // vacío un `for` con BOM, o el último de dos, y le daba la acción al equipo. Ilegible, no es del equipo.
    const row = HA.parse(name, before)
    const target = row.for || (row.readable && scope.startsWith('teams/') ? scope.slice('teams/'.length) : '')
    const assigned = target === me.key || me.roles.includes(target) || (me.teams || []).includes(target)
    if (assigned && (byPath || onlyStatus(before, after))) {
      return 'exception:human-status'
    }
  }
  return 'foreign'
}

// `own`, `exception:<fila>` o `foreign` para la ruta `rel` del árbol.
function publishable(rel, { me, before = null, after = null, tree = EMPTY, edited = [] } = {}) {
  if (!me || !rel || sides(before, after).length === 0) return 'foreign'
  const parts = rel.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..')) return 'foreign'
  const at = { me, before, after, tree, edited }
  const verdict = byRow(rel, parts, at)
  return verdict === 'foreign' && offboard(rel, at) ? 'exception:offboard' : verdict
}

function byRow(rel, parts, at) {
  const { me } = at
  // Archivar mueve: la copia en `archive/<fecha>/` vale lo que valdría la ruta original.
  if (parts[0] === 'archive' && DATE.test(parts[1] || '') && parts.length > 2) {
    return byRow(parts.slice(2).join('/'), parts.slice(2), at)
  }
  if (parts[0] === 'people') {
    return parts[1] === me.key && parts.length > 2 && parts[2] !== 'scratch' ? 'own' : 'foreign'
  }
  const leaf = parts.length === 2 && parts[1].endsWith('.md') ? parts[1].slice(0, -'.md'.length) : ''
  if (parts[0] === 'claims' && leaf) return claim(leaf, at)
  if (parts[0] === 'done' && leaf) return done(leaf, at)
  if (parts[0] === 'teams' && parts.length > 3) return shared(`teams/${parts[1]}`, parts.slice(2), at)
  if (parts[0] === 'global' && parts.length > 2) return shared('global', parts.slice(1), at)
  return 'foreign'
}

// Lo que el guard de límites deja escribir a mano en el árbol (caso 625): las filas de `byRow` decididas por la ruta,
// con `before` del disco para leer `for:` y `owner`, sin las comprobaciones del contenido que hace `sync`. Más ancho
// que `sync` sólo en eso y en `scratch/` propio, que sigue abierto aunque no se publique. Y más angosto en lo que
// escriben los comandos, que el guard no ve pasar (decisión 1): `command:<cuál>`. Cerrado por defecto: lo que no está
// en BY_HAND frena, también una excepción de la tabla que nadie abrió acá.
const BY_HAND = new Set(['own', 'exception:claimed-milestone', 'exception:human-status'])

function byHand(rel, { me, before = null, removing = false, tree = {} } = {}) {
  const parts = (rel || '').split('/')
  if (!me || parts.some((part) => !part || part === '.' || part === '..')) return 'foreign'
  if (parts[0] === 'archive') return 'command:archive'
  if (parts[0] === 'people' && parts[1] === me.key) return 'own'
  if (parts[0] === 'claims') return 'command:claim'
  if (before === null && removing) return 'foreign'
  if (parts[0] === 'done' && before === null) return 'command:done'
  const verdict = byRow(rel, parts, { me, before, after: removing ? null : before, tree: { ...EMPTY, ...tree },
    edited: [], byPath: true })
  return BY_HAND.has(verdict) ? verdict : 'foreign'
}

// Las carpetas que forman una ruta que `byHand` puede abrir (caso 726): una carpeta vacía no la publica `sync` ni la
// guarda git, y lo que se escriba adentro se juzga por su propia ruta. Cerrado por defecto, como BY_HAND.
function opensFolder(rel, me) {
  if (!me) return false
  const [top, ...rest] = (rel || '').split('/')
  if (top === 'people') return rest.length === 0 || rest[0] === me.key
  const inside = top === 'teams' ? rest.slice(1) : top === 'global' ? rest : null
  if (!inside) return false
  const [kind, ...more] = inside
  if (kind === undefined) return true
  if (kind === 'inbox') return more.length <= 1
  return ['human', 'backlog'].includes(kind) && more.length === 0
}

// Por qué no sale un hito nuevo con el prefijo propio, o '' si no es eso: lo dicen `sync` y el guard.
function milestoneRefused(rel, { me, before = null } = {}) {
  const [, scope] = rel.match(/^(teams\/[^/]+|global)\/backlog\/[^/]+\.md$/) || []
  if (!scope || before !== null || !me || ownerOfPath(rel, before, null) !== me.key || createsIn(me, scope)) return ''
  return scope === 'global' ? 'un hito global nuevo lo crea quien lidera lo global'
    : 'un hito nuevo se crea en un equipo tuyo; a otro equipo se le suma algo por su inbox'
}

// La baja de una persona (plan, §7, la fila de «cualquiera de una persona que se fue»; caso 619): de lo suyo, quien
// lidera uno de sus equipos o lo global sólo borra —su carpeta, su reclamo, sus entradas de `done/`, lo que lleva su
// prefijo—, salvo los hitos compartidos, que edita quien los reclame. Mover y marcar `consolidated` son ese borrado más
// una copia, que reconoce `classify`: la de `archive/` con su marca, y la que llega a otra persona. Y una acción
// humana de otra persona dirigida a quien se fue puede cambiar sólo `for` y `urgent`, que es reasignarla.
function offboard(at, { me, before, after, tree }) {
  const departed = tree.departed || new Map()
  const rel = at.replace(/^archive\/\d{4}-\d{2}-\d{2}\//, '')
  const owner = ownerOfPath(rel, before, after)
  if (departed.has(owner)) {
    return before !== null && after === null && !/^(teams\/[^/]+|global)\/backlog\//.test(rel)
      && PE.leadsAny(me, departed.get(owner))
  }
  if (!/^(teams\/[^/]+|global)\/human\/[^/]+\.md$/.test(rel) || before === null || after === null) return false
  const target = P.frontmatter(before)('for')
  return departed.has(target) && PE.leadsAny(me, departed.get(target)) && sameBut(before, after, ['for', 'urgent'])
}

// Si los dos textos son iguales sin las líneas `fields` del frontmatter: lo único que la baja cambia al reasignar —a
// quién va una acción, y el `owner` del hito que pasa a otra carpeta—. El `from` que suma al hito no entra acá: se
// compara entero con `handedOver`, para que nadie más que quien se fue quede como dueño anterior.
const without = (text, fields) => text.replace(/^(---\n[\s\S]*?^---\n)/m, (head) => head
  .replace(new RegExp(`^(${fields.join('|')}):.*\\n`, 'gm'), ''))
const sameBut = (before, after, fields) => without(before, fields) === without(after, fields)
// El hito personal de `from` tal como la baja lo escribe en `to` (caso 708), o null si no es uno.
const handedOver = (from, to, before) => {
  const [, person] = from.match(/^people\/([^/]+)\/backlog\/[^/]+\.md$/) || []
  return person ? OB.handOver(before, person, to.split('/')[1]) : null
}
// Si `to` es la ruta `from` pasada a otra persona: la misma ruta en otra carpeta de `people/`, o el mismo nombre con
// otro prefijo en la misma carpeta de un alcance compartido.
function reassigned(from, to) {
  const person = /^people\/([^/]+)\/(.+)$/
  const [, a, rest] = from.match(person) || []
  const [, b, other] = to.match(person) || []
  if (a) return Boolean(b) && a !== b && rest === other
  const named = (rel) => [rel.slice(0, rel.lastIndexOf('/') + 1), rel.slice(rel.lastIndexOf('/') + 1).match(PREFIXED)]
  const [dirFrom, nameFrom] = named(from)
  const [dirTo, nameTo] = named(to)
  return Boolean(nameFrom && nameTo) && dirFrom === dirTo && nameFrom[1] !== nameTo[1] && nameFrom[2] === nameTo[2]
}

// El cierre de quien revisa que sería la excepción si la reserva del dueño estuviera en Review: nunca la pasó, o la
// soltó, la sacó de Review o la volvió a tomar antes de que saliera (caso 601). Devuelve ese dueño, o ''; sirve para
// decirlo en vez de un «es de» que no explica nada.
function missingReview(rel, { me, before = null, after = null, tree = EMPTY } = {}) {
  const slug = (rel.match(/^done\/([^/]+)\.md$/) || [])[1]
  const owner = doneField(after, 'owner')
  return slug && before === null && me && doneField(after, 'reviewer') === me.key && owner && owner !== me.key
    && onlyHolder(tree, slug, owner) && !(tree.reviews || EMPTY.reviews).has(`${owner}/${slug}`) ? owner : ''
}

// La entrada nueva y a mi nombre de una tarea que el árbol integrado tiene en el hito de otra persona: `done/` se
// nombra por slug, así que publicarla la cerraría también ahí (caso 714). Devuelve por qué no sale, o ''; sirve para
// decirlo en vez de un «es de» que nombra a quien la escribió. La salida de renombrar va sólo si `tree.own()`, los
// slugs de mis hitos en disco, tiene éste: si no, la tarea es ajena y no hay nada mío que renombrar. Lo mismo para el
// cierre de quien revisa, a nombre de quien tiene el hito, cuando otro hito también tiene el slug (caso 719).
function closesWhy(rel, { me, before = null, after = null, tree = EMPTY } = {}) {
  const slug = (rel.match(/^done\/([^/]+)\.md$/) || [])[1]
  if (!slug || before !== null || !me) return ''
  const owner = doneField(after, 'owner')
  const reviewing = owner && owner !== me.key && doneField(after, 'reviewer') === me.key
    && (tree.holders.get(slug) || []).includes(owner)
  if (owner !== me.key && !reviewing) return ''
  const others = othersHolding(tree, slug, owner)
  if (others.length === 0) return ''
  const label = (one) => (!one ? 'un hito compartido que nadie reclamó'
    : reviewing && one === me.key ? 'un hito tuyo' : `un hito de ${one}`)
  const where = [...new Set([...others.filter(Boolean), ...others.filter((one) => !one)].map(label))].join(' y en ')
  if (reviewing) {
    return `${slug} está en el hito de ${owner} y en ${where}: este cierre la cerraría también ahí. Si son tareas `
      + 'distintas con el mismo nombre, hay que renombrarlas, en su hito y en done/, hasta que quede en un solo hito'
  }
  const own = tree.own ? tree.own() : new Set()
  return `${slug} está en ${where}: esta entrada `
    + `la cerraría también ahí${own.has(slug) ? '. Si es otra tarea con el mismo nombre, renombrá la tuya en su hito '
      + 'y en done/' : ''}`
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

// Clasifica `rows` (`{ path, before, after }`) en cuatro pasadas: los borrados de inbox miran los hitos que la primera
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
  // Y la baja pasa lo de quien se fue a otra persona: la copia vale lo que vale borrar el original (caso 619).
  for (const row of rows.filter((one) => one.before === null && verdict.get(one.path) === 'foreign')) {
    const from = rows.find((one) => one.after === null && reassigned(one.path, row.path)
      && offboard(one.path, { ...options, ...one, tree: options.tree || EMPTY })
      && (handedOver(one.path, row.path, one.before) === row.after
        || sameBut(one.before, row.after, ['for', 'urgent', 'owner'])))
    if (from) verdict.set(row.path, 'exception:offboard')
  }
  return verdict
}

module.exports = { publishable, classify, ownerOfPath, missingReview, closesWhy, consolidated, byHand,
  milestoneRefused, createsIn, opensFolder }
