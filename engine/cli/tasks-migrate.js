'use strict'

// `ops tasks migrate <ops-root> --to <alcance> [--apply]` (caso 637): lleva la cola del `planning/` de ops al árbol de
// tareas. Sin `--apply` lista lo que movería. Con `--apply` integra, escribe los hitos en el árbol y los publica en un
// commit —si no salen, el árbol vuelve a como estaba—, y recién entonces los saca de ops, que quien migra commitea
// (R10: a ops no se empuja desde acá). Se niega con una tarea de ops tomada o en un WIP: lo que está en curso termina
// con la mecánica con que empezó.

const fs = require('node:fs')
const path = require('node:path')
const P = require('../planning/parser')
const BK = require('../planning/backlog')
const MG = require('../planning/migrate')
const LT = require('../core/line-trees')
const PB = require('../planning/publishable')
const V = require('../planning/view')
const S = require('./tasks-sync')
const TP = require('./tasks-publish')
const { DIR: CLAIMS } = require('../planning/claims')
const { fail, opsRoot, REFUSED, USAGE } = require('./io')

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// Por qué `scope` no es un alcance donde `me` puede crear hitos, o ''.
function scopeError(scope, me) {
  if (scope === `people/${me.key}`) return ''
  if (/^people\/[^/]+$/.test(scope)) return `${scope} no es tuyo: lo tuyo es people/${me.key}`
  if (scope !== 'global' && !/^teams\/[^/]+$/.test(scope)) {
    return `${scope} no es un alcance: es people/${me.key}, teams/<equipo> o global`
  }
  return PB.createsIn(me, scope) ? '' : `${scope} no lo podés crear: ${scope === 'global' ? 'lo global lo crea quien '
    + 'lo lidera' : 'un hito de equipo lo crean sus miembros y quien lo lidera'} (organization/people.json)`
}

// Las tareas de ops que no se mueven: las tomadas en `claims/` de ops y las que apunta un WIP activo.
function busyTasks(root) {
  let claimed = []
  try { claimed = fs.readdirSync(path.join(root, CLAIMS)) } catch { claimed = [] }
  return new Set([...claimed.filter((name) => name.endsWith('.md') && name !== 'README.md')
    .map((name) => name.slice(0, -'.md'.length)), ...P.readWips(root).map((wip) => wip.task)])
}

function planned(instance, scope) {
  const root = path.join(instance, 'planning')
  const view = V.of(root)
  if (!view.tree.mounted || !view.tree.me) return { refuse: view.tree.errors[0] || 'no se sabe quién sos' }
  const { me } = view.tree
  const why = scopeError(scope, me)
  if (why) return { refuse: why }
  const files = BK.backlogFiles(root).filter((file) => file !== 'BACKLOG.md')
    .map((file) => ({ file, text: P.read(path.join(root, file)) }))
  const treeDir = fs.realpathSync(view.tree.dir)
  const lines = new Set(Object.keys(LT.declared(instance)))
  const result = MG.plan({ scope, me: me.key, queue: P.read(path.join(root, 'BACKLOG.md')), files, lines,
    busy: busyTasks(root), has: (rel) => fs.existsSync(path.join(treeDir, rel)) })
  return { ...result, root, treeDir, me }
}

// Escribe los hitos en el árbol y los publica juntos. `publishOwn` se niega antes de publicar si alguno no sale, así
// que `published` dice que salieron todos; `left` es lo propio pendiente que no era de esto, y va como aviso.
function publish(instance, treeDir, moves, me) {
  for (const { rel, text } of moves) {
    fs.mkdirSync(path.dirname(path.join(treeDir, rel)), { recursive: true })
    fs.writeFileSync(path.join(treeDir, rel), text)
  }
  let result
  try {
    result = TP.publishOwn(instance, { atomic: moves.map((one) => one.rel), reason: 'now',
      subject: `migrate ${moves.length} milestone(s) from ops (${me})` })
  } catch (error) { result = { outcome: 'error', reason: error.message } }
  const left = (result.left || []).map((one) => `${one.path} (${one.why})`).join(', ')
  if (result.outcome === 'published') return { left }
  // Si el commit no se pudo deshacer, los archivos son su contenido: borrarlos dejaría su borrado para el sync.
  if (!result.commit) for (const { rel } of moves) fs.rmSync(path.join(treeDir, rel), { force: true })
  const why = `${result.outcome === 'offline' ? 'sin red: ' : ''}${result.reason || ''}`
  return { why, kept: Boolean(result.commit) }
}

function migrate(dir, cli) {
  const scope = String(cli.value('--to') || '').replace(/\/+$/, '')
  if (!scope) fail('ops tasks migrate: falta --to. `ops tasks migrate <ops-root> --to <alcance> [--apply]`', USAGE)
  const instance = opsRoot(dir)
  let config
  try { config = JSON.parse(fs.readFileSync(path.join(instance, 'ops.config.json'), 'utf8')) } catch { config = null }
  if (!isObject(config) || !isObject(config.tasks)) {
    fail('ops tasks migrate: el modo de tareas no está prendido: falta la clave tasks en ops.config.json', USAGE)
  }
  if (cli.has('--apply')) {
    const integrated = S.integrate(instance)
    if (!['current', 'integrated'].includes(integrated.outcome)) {
      fail(`ops tasks migrate: ${integrated.outcome === 'offline' ? 'sin red: ' : ''}${integrated.reason}`, REFUSED)
    }
  }
  const found = planned(instance, scope)
  if (found.refuse) fail(`ops tasks migrate: ${found.refuse}. No se escribió nada.`, REFUSED)
  if (found.errors.length) fail(`ops tasks migrate: ${found.errors.join('; ')}. No se escribió nada.`, REFUSED)
  if (!found.moves.length) return console.log('= el planning/ de ops no tiene hitos en cola: no hay nada que migrar')
  const lines = found.moves.map(({ id, slug, rel, tasks, dropped }) => `  ${slug} → ${rel} (${tasks.length} tarea(s))`
    + `${id === slug ? '' : `, el hito pasa a llamarse ${id}`}${dropped ? `, ${dropped}` : ''}`)
  if (!cli.has('--apply')) {
    return console.log([`${found.moves.length} hito(s) del planning/ de ops irían al árbol:`, ...lines,
      'No se escribió nada. Para moverlos, el mismo comando con --apply.'].join('\n'))
  }
  const sent = publish(instance, found.treeDir, found.moves, found.me.key)
  if (sent.why) {
    fail(`ops tasks migrate: los hitos no se publicaron${sent.kept ? ', y su commit quedó en el árbol sin empujar'
      : ' y el árbol quedó como estaba'}: ${sent.why}`, REFUSED)
  }
  fs.writeFileSync(path.join(found.root, 'BACKLOG.md'), found.queue)
  for (const file of found.removes) fs.rmSync(path.join(found.root, file), { force: true })
  const touched = ['planning/BACKLOG.md', ...found.removes.map((file) => `planning/${file}`)]
  return console.log([`✓ ${found.moves.length} hito(s) publicados en el árbol de tareas:`, ...lines,
    `Los saqué del planning/ de ops (${touched.join(', ')}): commitealo en ops; el push es tuyo.`,
    ...(sent.left ? [`⚠ siguen sin publicar, y no son de esta migración: ${sent.left}`] : [])].join('\n'))
}

module.exports = { migrate }
