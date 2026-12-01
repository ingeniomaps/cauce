'use strict'

// Cuántos commits publica cada persona por día en el árbol de tareas (caso 613; plan de equipos grandes, sección 8).
// No hay tope que frene, porque lo que otro espera no puede quedar retenido: desde el cuarto commit del día sólo se
// avisa, a la persona al publicar y a quien lidera en su `context`, para que se vea quién dispara de más y por qué.
//
// Se cuenta sobre lo publicado (`origin/<rama>` del árbol), así que dos máquinas de una persona suman. De quién es un
// commit y de qué clase lo dice su mensaje, cuya forma fija el caso 612; el autor de git no sirve, porque es el email
// de la máquina y no la clave (sección 3). El día es el local de la máquina que cuenta: «el día de cada persona es el
// suyo» (sección 8).

const HA = require('../planning/human-actions')
const PE = require('../planning/people')
const S = require('./tasks-sync')
const ST = require('./tasks-state')

// Por qué salió en ese momento, al final del mensaje (caso 612). Lo pedido a mano no lleva sufijo.
const SUFFIX = { waits: ' (someone waits)', closing: ' (day close)' }
const MANY = 3
const DAYS = 7
// Cuántos commits del árbol se leen como mucho: con sesenta personas el plan estima unos 145 por día (sección 2), así
// que 2000 cubren los 7 días con holgura. Pasado eso se pierde lo más viejo de la semana, no lo de hoy, salvo que un
// solo día pase de 2000: ahí también se pierde lo primero de ese día.
const READ = 2000
const KEY = PE.KEY.source.slice(1, -1)
const PUBLISH = new RegExp(`^publish (${KEY}): `)
const OWNED = new RegExp(` \\((${KEY})\\)$`)
const KINDS = [['claim', 'reclamo', 'reclamos'], ['waits', 'que alguien esperaba', 'que alguien esperaba'],
  ['closing', 'cierre del día', 'cierres del día'], ['now', 'a pedido', 'a pedido'], ['other', 'otro', 'otros']]

// De quién es un mensaje y de qué clase, o null si no lo escribió el motor para una persona. Soltar el reclamo viejo de
// otra persona (caso 618) es un reclamo de quien lo suelta; `other` es otra forma `… (<clave>)`, como la de una baja
// (caso 619), y contarla aparte no la esconde en otra clase.
function classify(subject) {
  const published = subject.match(PUBLISH)
  if (published) {
    const kind = Object.keys(SUFFIX).find((one) => subject.endsWith(SUFFIX[one])) || 'now'
    return { person: published[1], kind }
  }
  const owned = subject.match(OWNED)
  return owned ? { person: owned[1], kind: /^(claim|release) /.test(subject) ? 'claim' : 'other' } : null
}

const LABELS = [
  [/^done\//, 'done', 'done'], [/^claims\//, 'claim', 'claims'], [/^people\/[^/]+\/claims\//, 'reservation',
    'reservations'], [/\/backlog\//, 'milestone', 'milestones'], [/\/inbox\//, 'inbox entry', 'inbox entries'],
  [/\/human\//, 'human action', 'human actions'], [/\/notes\//, 'note', 'notes'], [/\/lines\//, 'line', 'lines'],
  [/./, 'file', 'files'],
]
const archived = (rel) => rel.replace(/^archive\/\d{4}-\d{2}-\d{2}\//, '')

// El mensaje de una publicación de `tasks-publish.js`: dice qué publica, no qué comando lo hizo (plan, sección 8;
// decisión 1 del 598 y del 612). Vive al lado de `classify`, que lo lee. `sent` son las filas que salen, y `atomic`
// las que dispararon un reclamo.
function message(reason, me, sent, atomic) {
  const claimed = sent.filter((row) => /^claims\/[^/]+\.md$/.test(row.path) && row.after !== null
    && (!atomic.length || atomic.includes(row.path))).map((row) => row.path.slice('claims/'.length, -'.md'.length))
  if (reason === 'claim' && claimed.length) return `claim ${claimed.join(' ')} (${me})`
  const counts = LABELS.map(([pattern, one, many]) => {
    const count = sent.filter((row) => LABELS.find(([first]) => first.test(archived(row.path)))[0] === pattern).length
    return count ? `${count} ${count === 1 ? one : many}` : ''
  }).filter(Boolean)
  return `publish ${me}: ${counts.join(', ')}${SUFFIX[reason] || ''}`
}

const dayOf = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part) => String(part).padStart(2, '0')).join('-')

const startOf = (now, days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1))

// Los commits publicados desde la medianoche local de hace `days - 1` días, con su persona, su clase y su día.
function published(treeDir, branch, now, days) {
  const ref = `refs/remotes/origin/${branch}`
  if (!S.out(treeDir, ['rev-parse', '--verify', '--quiet', ref])) return []
  const since = startOf(now, days)
  // Por cantidad y no con `--since`: git deja de recorrer en el primer commit más viejo que el corte, y uno con la
  // fecha atrasada escondía los de hoy que quedaban detrás. La ventana la decide el filtro de abajo.
  return S.out(treeDir, ['log', '--format=%ct%x09%s', `--max-count=${READ}`, ref]).split('\n')
    .filter(Boolean).map((line) => {
      const at = new Date(Number(line.slice(0, line.indexOf('\t'))) * 1000)
      return { at, day: dayOf(at), ...classify(line.slice(line.indexOf('\t') + 1)) }
    }).filter((one) => one.person && one.at >= since)
}

function tally(commits) {
  const kinds = {}
  for (const one of commits) kinds[one.kind] = (kinds[one.kind] || 0) + 1
  return { count: commits.length, kinds }
}

const breakdown = (kinds) => KINDS.filter(([kind]) => kinds[kind])
  .map(([kind, one, many]) => `${kinds[kind]} ${kinds[kind] === 1 ? one : many}`).join(', ')

// Los commits de `person` hoy, con cuántos de cada clase.
const today = (treeDir, branch, person, now = new Date()) => tally(published(treeDir, branch, now, 1)
  .filter((one) => one.person === person))

// El aviso de quien acaba de publicar, o '' hasta el tercero.
function warning(pace) {
  if (!pace || pace.count <= MANY) return ''
  return `⚠ es tu ${pace.count}.º commit del día en el árbol de tareas (${breakdown(pace.kinds)}): no frena nada, y `
    + 'si nadie lo esperaba, lo propio puede quedar en esta máquina y salir con el cierre del día —el primer ops tasks '
    + `sync desde ${pace.closedToday ? 'mañana a ' : ''}la hora de cierre, que lanzan el fin de sesión y el de turno— `
    + 'o con ops tasks sync --now'
}

// Las personas que lidera `me` según el registro: todas con `global`, o las de sus equipos.
function ledBy(registry, me) {
  if (!me || !me.leads.length || !registry || !registry.people) return []
  return Object.entries(registry.people).filter(([, one]) => me.leads.includes(PE.GLOBAL)
    || (Array.isArray(one && one.teams) ? one.teams : []).some((team) => me.leads.includes(team))).map(([key]) => key)
}

// Para quien lidera: cada persona de su alcance que pasó de 3 commits en un día de los últimos 7, el más nuevo
// primero. null si `me` no lidera nada, para que `context` no diga nada a quien no le toca.
function crowded(instance, tree, now = new Date()) {
  const read = PE.read(instance)
  const people = new Set(ledBy(read && read.registry, tree.me))
  if (!people.size) return null
  const branch = S.out(tree.dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  const groups = new Map()
  for (const one of branch ? published(tree.dir, branch, now, DAYS) : []) {
    if (!people.has(one.person)) continue
    const key = `${one.day}\t${one.person}`
    groups.set(key, [...(groups.get(key) || []), one])
  }
  return [...groups].map(([key, commits]) => ({ day: key.split('\t')[0], person: key.split('\t')[1],
    ...tally(commits) })).filter((one) => one.count > MANY)
    .sort((a, b) => b.day.localeCompare(a.day) || a.person.localeCompare(b.person))
}

const lines = (found) => (found || []).map((one) => `PACE   ${one.person}: ${one.count} commits en el árbol de tareas `
  + `el ${one.day} (${breakdown(one.kinds)}): pasó de ${MANY}`)

// Cuántas acciones humanas `urgent` puso cada persona en los últimos 7 días (caso 611; plan, sección 8), para que se
// vea quién las usa de más: los archivos que nacen con `urgent: true` en lo publicado. Sale del `git log`, que ya trae
// la fecha, y la persona es la clave del nombre, no el autor del commit.
function urgent(treeDir, branch, now = new Date()) {
  const ref = `refs/remotes/origin/${branch}`
  if (!S.out(treeDir, ['rev-parse', '--verify', '--quiet', ref])) return []
  const since = startOf(now, DAYS)
  const added = []
  let at = null
  // Los últimos `READ` commits de la rama, como en `published`, pero acotados con un rango: con el pathspec,
  // `--max-count` cuenta sólo los commits que tocan `human/`, y con pocos git recorría la historia entera.
  const floor = S.out(treeDir, ['rev-parse', '--verify', '--quiet', `${ref}~${READ}`])
  for (const line of S.out(treeDir, ['-c', 'core.quotePath=false', 'log', '--diff-filter=A', '--no-renames', '--raw',
    '--no-abbrev', '--format=%x01%ct', floor ? `${floor}..${ref}` : ref, '--', 'teams/*/human/*.md',
    'global/human/*.md']).split('\n')) {
    if (line.startsWith('\x01')) { at = new Date(Number(line.slice(1)) * 1000); continue }
    const raw = line.match(/^:\S+ \S+ \S+ ([0-9a-f]+) A\t(.+)$/)
    const person = raw && at >= since && (raw[2].match(ST.SHARED_HUMAN) || [])[2]
    if (person) added.push({ sha: raw[1], name: raw[2].split('/').pop(), person })
  }
  const content = S.blobs(treeDir, added.map((one) => one.sha))
  const counts = new Map()
  for (const one of added.filter((row) => HA.parse(row.name, content.get(row.sha).toString()).urgent === 'true')) {
    counts.set(one.person, (counts.get(one.person) || 0) + 1)
  }
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([person, count]) => ({ person, count }))
}

const urgentLines = (found) => (found || []).map((one) => `URGENT ${one.person}: ${one.count} ${one.count === 1
  ? 'acción humana urgente' : 'acciones humanas urgentes'} en el árbol de tareas en los últimos ${DAYS} días`)

// Lo que `context` suma del árbol: quién pasó de 3 commits, para quien lidera (caso 613), y las `urgent` de la semana,
// para todos (caso 611). Cada campo sólo si tiene algo que decir.
function context(instance, tree, now = new Date()) {
  const pace = crowded(instance, tree, now)
  const branch = S.out(tree.dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  const put = branch ? urgent(tree.dir, branch, now) : []
  return { ...(pace ? { pace } : {}), ...(put.length ? { urgent: put } : {}) }
}

module.exports = { SUFFIX, MANY, classify, message, today, warning, crowded, lines, urgent, urgentLines, context }
