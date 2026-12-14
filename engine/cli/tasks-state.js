'use strict'

// Lo que esta máquina sabe de su árbol de tareas y no se versiona, en `<git-dir>` (R28): el contenido dice el estado,
// no la presencia del archivo.
//
// - `cauce-sync.pending` (caso 610): cada ruta propia que se puede publicar y todavía no salió, con el primer día en
//   que un sync la vio así; `closedOn`, el día de la última publicación de cierre de esta máquina; `waiting`, hasta
//   cuándo espera un cierre despegado antes de publicar; y `published`, cuándo salió lo último propio (caso 615).
// - `cauce-sync.last` (caso 622): cuándo integró esta máquina por última vez, cuándo lo intentó y por qué falló.
// - `cauce-sync.background` (caso 615): cuándo y con qué evento lanzó el hook el último sync despegado, y qué devolvió
//   ese sync. Va aparte del anterior y no como campos suyos: `stamp` lo reescribe entero con el candado tomado, y un
//   lanzamiento que tocara `tried` movería el intervalo con que `context` integra (caso 622).
//
// Un archivo que no se puede leer cuenta como vacío. A diferencia de lo retenido (`tasks-kept.js`), acá perder el
// estado no publica nada de más: adelanta un cierre o repite el de hoy, y la fecha se recupera del `mtime`.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const HA = require('../planning/human-actions')
const { env } = require('./tasks')

const PENDING = 'cauce-sync.pending'
const LAST = 'cauce-sync.last'
const BACKGROUND = 'cauce-sync.background'
// La hora de cierre si `tasks.closing` no la dice (plan, sección 8).
const CLOSING = '17:00'
// La espera del cierre despegado: uniforme entre 0 y 5 s por persona del registro, con tope (plan, sección 8).
const PER_PERSON_MS = 5000
const JITTER_CAP_MS = 600000

const where = (treeDir, name) => spawnSync('git', ['-C', treeDir, 'rev-parse', '--path-format=absolute',
  '--git-path', name], { encoding: 'utf8', env: env() }).stdout.trim()

function load(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch { return {} }
}

function save(file, value) {
  const temporary = `${file}.${process.pid}`
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(temporary, file)
}

const text = (value) => (typeof value === 'string' ? value : '')

function read(treeDir) {
  const file = where(treeDir, PENDING)
  const raw = load(file)
  const pending = raw.pending && typeof raw.pending === 'object' && !Array.isArray(raw.pending) ? raw.pending : {}
  return { file, pending: Object.fromEntries(Object.entries(pending).filter(([, day]) => /^\d{4}-\d{2}-\d{2}$/
    .test(day))), closedOn: text(raw.closedOn), waiting: text(raw.waiting),
  published: Number.isFinite(raw.published) ? raw.published : 0 }
}

const write = (state) => save(state.file, { pending: state.pending, closedOn: state.closedOn, waiting: state.waiting,
  published: state.published })

// El día local de `date`: el cierre es a la hora local de cada máquina (plan, sección 8).
const dayOf = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part) => String(part).padStart(2, '0')).join('-')

const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/
// Una hora que no es HH:MM no cierra nunca: vale la de siempre, y `sync` lo dice (`badClosing`).
const badClosing = (tasks) => Boolean(tasks && tasks.closing !== undefined
  && !(typeof tasks.closing === 'string' && HOUR.test(tasks.closing)))
const closingOf = (tasks) => (tasks && typeof tasks.closing === 'string' && HOUR.test(tasks.closing) ? tasks.closing
  : CLOSING)

const oldest = (pending) => Object.values(pending).sort()[0] || ''

// Si `now` ya pasó la hora de cierre de su día.
function passed(now, closing) {
  const [hours, minutes] = closing.split(':').map(Number)
  return now.getHours() * 60 + now.getMinutes() >= hours * 60 + minutes
}

// Si hay que publicar: `urgent` si lo pendiente trae una acción humana que bloquea a otra persona (caso 611), `hour`
// si pasó la hora de cierre de hoy y esta máquina no cerró hoy, `earlier` si algo pendiente es de un día anterior, ''
// si no, o si no hay nada pendiente.
function due({ now, closing, closedOn, pendingSince, urgent = false }) {
  if (!pendingSince) return ''
  if (urgent) return 'urgent'
  const today = dayOf(now)
  if (pendingSince < today) return 'earlier'
  return passed(now, closing) && closedOn !== today ? 'hour' : ''
}

// `<equipo o global>/human/<clave>.<nombre>.md`: una acción para otra persona vive ahí (plan, sección 5). No lo
// archivado en `human/done/`. Captura el nombre y la clave.
const SHARED_HUMAN = /^(?:teams\/[^/]+|global)\/human\/(([a-z0-9][a-z0-9_-]*)\.[^/]+\.md)$/

// Si entre `rows` (`{ path, text }`, rutas del árbol) hay una acción humana de `me` que bloquea a otra persona o rol.
// Es pura: la usan lo que `sync` publicaría (`outgoing`) y el lanzador del fin de turno, cada uno con lo suyo.
function urgentPending(rows, me) {
  if (!me) return false
  return rows.some(({ path: rel, text }) => {
    const name = (SHARED_HUMAN.exec(rel) || [])[1]
    return Boolean(name) && name.startsWith(`${me.key}.`) && text !== null
      && HA.blocksOther(HA.parse(name, text), me.key)
  })
}

// Las `urgent` de `me` en disco que el remoto todavía no tiene, como `<ruta>@<blob>`: lo que mira el fin de turno antes
// de saltear un lanzamiento por los 30 minutos (caso 615). Lee sólo los `human/` compartidos y, si hay alguna, compara
// su contenido con el de `origin/<rama>`; un commit local sin empujar sigue sin publicar.
function urgentWaiting(treeDir, me) {
  if (!me) return []
  const list = (rel) => { try { return fs.readdirSync(path.join(treeDir, rel)) } catch { return [] } }
  const rows = [...list('teams').map((team) => `teams/${team}/human`), 'global/human']
    .flatMap((dir) => list(dir).filter((name) => name.startsWith(`${me.key}.`)).map((name) => `${dir}/${name}`))
    .map((rel) => { try { return { path: rel, text: fs.readFileSync(path.join(treeDir, rel), 'utf8') } } catch {
      return { path: rel, text: null } } })
    .filter((row) => urgentPending([row], me))
  if (!rows.length) return []
  const git = (...args) => spawnSync('git', ['-C', treeDir, ...args], { encoding: 'utf8', env: env() }).stdout || ''
  const branch = git('symbolic-ref', '--quiet', '--short', 'HEAD').trim()
  const there = new Map(git('ls-tree', '-z', `refs/remotes/origin/${branch}`, '--', ...rows.map((row) => row.path))
    .split('\0').filter(Boolean).map((line) => line.split('\t')).map(([meta, rel]) => [rel, meta.split(' ')[2]]))
  const here = git('hash-object', '--', ...rows.map((row) => row.path)).trim().split('\n')
  return rows.map((row, i) => (there.get(row.path) === here[i] ? '' : `${row.path}@${here[i]}`)).filter(Boolean)
}

const jitter = ({ people, random }) => Math.round(random() * Math.min(PER_PERSON_MS * Math.max(people, 1),
  JITTER_CAP_MS))

// Deja en `pending` sólo lo de `found` (ruta → el día más viejo que se le conoce: el `mtime` o la fecha de su commit),
// cada una con su primer día: el registrado si es anterior.
function refresh(state, found, today) {
  state.pending = Object.fromEntries([...found].sort(([a], [b]) => a.localeCompare(b))
    .map(([rel, day]) => [rel, [state.pending[rel], day, today].filter(Boolean).sort()[0]]))
}

// Después de publicar: sigue pendiente sólo lo que no salió (`left`), si fue el cierre hoy queda cerrado, y si salió
// algo, `published` es cuándo.
function settle(treeDir, { left, closed, published = 0 }) {
  const state = read(treeDir)
  if (!closed && !published && !fs.existsSync(state.file)) return
  if (published) state.published = published
  const kept = new Set(left.map((one) => one.path))
  state.pending = Object.fromEntries(Object.entries(state.pending).filter(([rel]) => kept.has(rel)))
  if (closed) state.closedOn = closed
  write(state)
}

// Lo que `ops context` dice del estado: cuántas rutas, desde cuándo y cuántos días, y hasta cuándo espera el cierre.
function local(treeDir, now) {
  const state = read(treeDir)
  const since = oldest(state.pending)
  const [year, month, day] = (since || dayOf(now)).split('-').map(Number)
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(year, month - 1, day))
    / 86400000)
  const waiting = Date.parse(state.waiting) > now.getTime() ? state.waiting : ''
  return { paths: Object.keys(state.pending).length, since, days, waiting }
}

const clock = (date) => [date.getHours(), date.getMinutes(), date.getSeconds()]
  .map((part) => String(part).padStart(2, '0')).join(':')

// Las líneas `LOCAL` de `ops context`: lo de más de un día sin publicar, y el cierre que está esperando.
function lines(found) {
  const out = []
  if (found.paths && found.days > 1) {
    out.push(`LOCAL  ${found.paths} ruta(s) sin publicar desde ${found.since} (${found.days} días)`)
  }
  if (found.waiting) out.push(`LOCAL  el cierre del día sale a las ${clock(new Date(found.waiting))}`)
  return out
}

function lastOf(treeDir) {
  const raw = load(where(treeDir, LAST))
  const number = (value) => (Number.isFinite(value) ? value : 0)
  return { integrated: number(raw.integrated), tried: number(raw.tried), failure: text(raw.failure) }
}

// Lo que dejó una vuelta de `integrate`, con el candado tomado: un fallo que no es de esta máquina (sin red, el
// candado) se recuerda para decirlo mientras no se reintente.
function stamp(treeDir, result, at = Date.now()) {
  const last = lastOf(treeDir)
  const ok = ['current', 'integrated'].includes(result.outcome)
  save(where(treeDir, LAST), { integrated: ok ? at : last.integrated, tried: at,
    failure: ok ? '' : failureOf(result) })
}

// Un remoto que tardó más que el tope no es lo mismo que no tener red, y se nombra como lo que pasó.
const failureOf = (result) => (result.outcome === 'offline'
  ? (/no respondió en \d+ s/.exec(text(result.reason)) || ['sin red'])[0] : result.outcome === 'busy'
    ? 'otro ops tasks sync tiene el candado' : text(result.reason))

const LAUNCHED_BY = 'que lanzan el fin de sesión y, como mucho cada 30 minutos, el de turno (Codex sólo tiene el de '
  + 'sesión, y Antigravity sólo el de turno)'

// Cuándo sale lo que queda sin publicar, en las palabras de `done` y `claim`: el primer sync pasada la hora de cierre
// (caso 610), que es mañana si esta máquina ya hizo hoy la suya, y quién lo lanza en cada runner (caso 615).
function nextClosing(treeDir, tasks, now = new Date()) {
  const day = read(treeDir).closedOn === dayOf(now) ? 'mañana a ' : ''
  return `el primer ops tasks sync desde ${day}las ${closingOf(tasks)}, ${LAUNCHED_BY}`
}

// El registro del sync despegado: `launched`, `event`, `pid` y `urgentTried` (las `urgent` que ese lanzamiento ya
// intentó, caso 611) los escribe el lanzador, y `finished` y `result` el sync al terminar. Cada uno lee y reescribe
// el archivo entero para no pisar la mitad del otro.
function backgroundOf(treeDir) {
  const raw = load(where(treeDir, BACKGROUND))
  const object = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : null)
  return { launched: Number.isFinite(raw.launched) ? raw.launched : 0, event: text(raw.event),
    pid: Number.isInteger(raw.pid) ? raw.pid : 0, finished: object(raw.finished), result: object(raw.result),
    urgentTried: Array.isArray(raw.urgentTried) ? raw.urgentTried.filter((one) => typeof one === 'string') : [] }
}

function noteBackground(treeDir, fields) {
  const file = where(treeDir, BACKGROUND)
  save(file, { ...load(file), ...fields })
}

// Olvida de `urgentTried` lo que ya no está en `waiting` (lo que devuelve `urgentWaiting`), y escribe sólo si cambió:
// una `urgent` que salió y se reabre con el mismo contenido tiene que poder saltear otra vez los 30 minutos (caso 611).
function pruneTried(treeDir, waiting) {
  const tried = backgroundOf(treeDir).urgentTried
  const kept = tried.filter((one) => waiting.includes(one))
  if (kept.length < tried.length) noteBackground(treeDir, { urgentTried: kept })
}

// Lo que dejó el cierre despegado (`closed`, lo que devuelve `closing` de `tasks-closing.js`), para `context`. `signed`
// mira el commit y no la configuración: es lo que salió, no lo que se pidió (`gpgsig-sha256` en un repositorio
// SHA-256). El evento es el del lanzamiento sólo si ese lanzamiento es este proceso: un `--background` a mano no tiene.
//
// `finished` lo escribe todo sync despegado; `result`, el que intentó publicar, el que no pudo ver qué publicaría y
// el que no integró cuando tocaba el cierre de hoy (caso 642) o con una `urgent` sin salir (`urgentWaiting`, caso 712).
// Con `-p`, el fin de turno y el de sesión lanzan dos syncs juntos, y el que no hizo nada pisaba el aviso o el error
// del que publicó (sesiones reales del caso 615). Lo demás que no integró ya queda en `cauce-sync.last`. Uno que
// integró sin error sí vio qué publicaría, así que un `error` anterior deja de ser cierto y se borra; y el aviso de
// una `urgent` que no salió, cuando ya no queda ninguna esperando. El de una que salió (el `⚠` del commit de más) no.
function settleBackground(treeDir, closed, warning = '', at = Date.now()) {
  const { integrated, cause, published, skipped, error, missed, urgentWaiting: waiting } = closed
  const commit = (published && published.commit) || ''
  const signed = Boolean(commit) && /^gpgsig(-sha256)? /m.test(spawnSync('git', ['-C', treeDir, 'cat-file', 'commit',
    commit], { encoding: 'utf8', env: env() }).stdout || '')
  const launched = backgroundOf(treeDir)
  const event = launched.pid === process.pid ? launched.event : ''
  const ok = ['current', 'integrated'].includes(integrated.outcome)
  const outcome = error ? 'error' : !ok ? integrated.outcome : skipped ? 'skipped'
    : published ? published.outcome : integrated.outcome
  const reason = error || (!ok ? failureOf(integrated) : text(published && published.reason))
  const finished = { at, event, outcome }
  // El cierre que tocaba y no llegó a integrar (caso 642): `context` lo dice mientras haya algo propio sin publicar.
  // Si el cierre no tocaba, lo mismo con la `urgent` que espera; si tocaban los dos, la línea nombra el cierre.
  const urgentMissed = !error && !ok && waiting > 0
  if (missed || urgentMissed) {
    return noteBackground(treeDir, { finished, result: { at, event, outcome, reason, closing: true, urgent: !missed,
      commit: '', signed: false, passphrase: false, warning: '' } })
  }
  if (!published && !error) {
    const previous = launched.result || {}
    const stale = (ok && previous.outcome === 'error')
      || (previous.urgent === true && previous.outcome !== 'published' && waiting === 0)
    return noteBackground(treeDir, stale ? { finished, result: null } : { finished })
  }
  // `urgent` (caso 611) se guarda aparte del cierre: `context` nombra cada uno por lo que es.
  return noteBackground(treeDir, { finished, result: { at, event, outcome, reason, closing: Boolean(cause),
    urgent: cause === 'urgent', commit, signed, passphrase: Boolean(published && published.passphrase), warning } })
}

// El rechazo de `commit` en `tasks-publish.js` cuando la firma falla, con lo que dijo git.
const UNSIGNED_REFUSAL = /^no se pudo hacer el commit firmado \(commit\.gpgsign\): (.*); no se publicó nada$/
const EVENTS = { 'session-end': 'fin de sesión', 'turn-end': 'fin de turno' }

// Las líneas `SYNC` de `context`: un cierre despegado, o una `urgent` (caso 611), que no salió, mientras siga habiendo
// algo propio sin publicar, y el aviso de más de 3 commits (caso 613) de uno que salió hoy. Lo que `context` no integra
// lo dice ya la línea `ÁRBOL`. Una publicación propia posterior (`published`, de `cauce-sync.pending`) lo deja viejo.
function backgroundLines(record, { paths = 0, published = 0 } = {}, now = new Date()) {
  const result = record.result
  if (!result || !Number.isFinite(result.at) || published > result.at) return []
  const at = new Date(result.at)
  const when = `${dayOf(at) === dayOf(now) ? '' : `del ${dayOf(at)} `}de las ${clock(at).slice(0, 5)}`
  const by = EVENTS[result.event] ? ` (${EVENTS[result.event]})` : ''
  if (result.outcome === 'error' && paths) {
    return [`SYNC   el sync despegado ${when}${by} no pudo ver qué publicaría el cierre: ${result.reason}`]
  }
  if (result.closing && !['published', 'skipped'].includes(result.outcome) && paths) {
    const what = result.urgent === true ? 'lo que otra persona espera' : 'el cierre'
    const unsigned = UNSIGNED_REFUSAL.exec(text(result.reason))
    if (!unsigned) {
      return [`SYNC   ${what} ${when}${by} no se publicó: ${result.reason || result.outcome}; corré ops tasks sync `
        + '--now']
    }
    // Medido desde el proceso despegado (caso 615): firma con la frase en la caché de gpg-agent y con ssh-agent; sin
    // caché, pinentry-curses falla sin terminal. El pinentry gráfico no se midió, y por eso no se nombra.
    const why = result.passphrase ? ': sin terminal, gpg no pudo pedir la frase. Firma si la frase está en la caché '
      + 'de gpg-agent, y con la clave en ssh-agent' : ''
    return [`SYNC   ${what} ${when}${by} no se publicó porque no se pudo firmar (${unsigned[1]})${why}; corré ops `
      + 'tasks sync --now en una terminal']
  }
  const today = dayOf(at) === dayOf(now)
  return result.outcome === 'published' && result.warning && today ? [`SYNC   ${result.warning}`] : []
}

module.exports = { SHARED_HUMAN, load, save, read, write, dayOf, closingOf, badClosing, oldest, passed, due,
  urgentPending, urgentWaiting, jitter, refresh, settle, local, lines, lastOf, stamp, failureOf, clock, nextClosing,
  gitPath: where, backgroundOf, noteBackground, pruneTried, settleBackground, backgroundLines }
