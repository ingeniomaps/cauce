'use strict'

// Lo que el cierre del día hace con lo propio antes de ver qué publica (plan de equipos grandes, sección 12): renueva
// `seen:` en las reservas que una sesión de esta máquina trabajó (caso 618), y archiva lo personal sin tocar en 4
// semanas (caso 624). Escribe en disco y no publica: lo que deja es algo propio pendiente, y lo lleva la publicación
// de ese mismo sync.
//
// Corre en cada `ops tasks sync` sin `--now` pasada la hora de cierre —archivar, sólo en el primero del día, que es el
// que lee el `git log`—, y no depende de que haya otra cosa pendiente ni de por qué publica el sync (casos 610 y 611):
// si dependiera, un día trabajado sin nada que cerrar no renovaría nada, y una `urgent` pasada la hora, que publica con
// `waits`, lo saltearía. El día del último archivado queda en `cauce-sync.upkeep` (R28), con lo viejo que sólo se
// avisa.

const fs = require('node:fs')
const path = require('node:path')
const P = require('../planning/parser')
const CL = require('../planning/claims')
const PA = require('../planning/personal-age')
const V = require('../planning/view')
const S = require('./tasks-sync')
const ST = require('./tasks-state')
const { TODAY } = require('./io')

const FILE = 'cauce-sync.upkeep'

// Las reservas propias de tareas abiertas cuyo runner tiene su `wip/` sobre esa tarea: `seen:` pasa al día en que se
// modificó ese plan, si es posterior al que la reserva ya dice. Es el día del trabajo, no el del cierre: una sesión
// que terminó antes de la hora y un sync al día siguiente no lo corren hacia adelante.
function renew(view, treeDir, me, closed) {
  const base = path.join(treeDir, 'people', me.key)
  const renewed = []
  for (const one of CL.read(base).filter((claim) => !closed.has(claim.slug))) {
    const plan = path.join(view.root, 'wip', `${P.wipName(one.runner)}.md`)
    let stat
    try { stat = fs.statSync(plan) } catch { continue }
    if (P.readWip(view.root, one.runner)?.task !== one.slug) continue
    const file = path.join(base, one.at)
    const text = fs.readFileSync(file, 'utf8')
    const day = TODAY(stat.mtime)
    if (day <= (P.frontmatter(text)('seen') || one.started)) continue
    fs.writeFileSync(file, CL.withFields(text, { seen: day }))
    renewed.push(`people/${me.key}/${one.at}`)
  }
  return renewed
}

// El día del último commit que tocó cada ruta de `people/<yo>/` que está en `HEAD`, con un solo `git log`: el primero
// que la nombra es el más nuevo. No el `mtime`, que un checkout reescribe. Una ruta que `HEAD` ya no tiene no cuenta:
// lo que hoy está en disco con ese nombre es nuevo, aunque el log diga que se borró hace meses.
function lastChanges(treeDir, base) {
  const present = new Set(S.out(treeDir, ['-c', 'core.quotePath=false', 'ls-tree', '-r', '--name-only', 'HEAD', '--',
    base]).split('\n').filter(Boolean))
  const last = new Map()
  let day = ''
  for (const line of S.out(treeDir, ['-c', 'core.quotePath=false', 'log', '--no-renames', '--format=%x01%ct',
    '--name-only', 'HEAD', '--', base]).split('\n')) {
    if (line.startsWith('\x01')) { day = TODAY(new Date(Number(line.slice(1)) * 1000)); continue }
    if (line && present.has(line) && !last.has(line)) last.set(line, day)
  }
  return last
}

// Archiva lo viejo que se archiva solo y devuelve lo que sólo se avisa. Lo modificado en disco no es viejo: se tocó.
function archive(treeDir, me, closed, today) {
  const base = `people/${me.key}`
  const dirty = new Set(S.run(treeDir, ['status', '--porcelain', '-z', '--untracked-files=no', '--', base]).stdout
    .split('\0').filter(Boolean).map((line) => line.slice(3)))
  const last = lastChanges(treeDir, base)
  const files = [...last].filter(([rel]) => !dirty.has(rel) && fs.existsSync(path.join(treeDir, rel)))
    .map(([rel, day]) => ({ path: rel, last: day }))
  const archived = []
  const untouched = []
  for (const rel of PA.stalePersonal(files, today)) {
    const text = fs.readFileSync(path.join(treeDir, rel), 'utf8')
    const { what, open } = PA.fate(rel.slice(base.length + 1), { text, closed })
    if (what === 'warn') untouched.push({ path: rel, since: last.get(rel), ...(open ? { open } : {}) })
    if (what !== 'archive') continue
    const target = path.join(treeDir, 'archive', today, rel)
    if (fs.existsSync(target)) continue
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, text)
    fs.rmSync(path.join(treeDir, rel))
    archived.push(rel)
  }
  return { archived, untouched }
}

// Pasada la hora, renueva y, si hoy no lo hizo, archiva: `{ renewed, archived }`, o null antes de la hora. `now` y
// `closing` los pasa el cierre del día; el día de las fechas es el de `TODAY`, el de `started`.
function upkeep(instance, { now, closing }) {
  if (!ST.passed(now, closing)) return null
  const view = V.of(path.join(instance, 'planning'))
  if (!view.tree || !view.tree.mounted || !view.tree.me) return null
  const treeDir = fs.realpathSync(view.tree.dir)
  const closed = V.done(view).set
  const renewed = renew(view, treeDir, view.tree.me, closed)
  const file = ST.gitPath(treeDir, FILE)
  if (ST.load(file).day === ST.dayOf(now)) return { renewed, archived: [] }
  const { archived, untouched } = archive(treeDir, view.tree.me, closed, TODAY(now))
  ST.save(file, { day: ST.dayOf(now), untouched })
  return { renewed, archived }
}

// Lo que el último cierre dejó para avisar, para `context`.
function untouched(treeDir) {
  const { untouched: found } = ST.load(ST.gitPath(treeDir, FILE))
  return Array.isArray(found) ? found.filter((one) => one && typeof one.path === 'string') : []
}

function lines(found, today) {
  return found.map((one) => {
    const days = PA.daysBetween(one.since, today)
    const name = path.basename(one.path, '.md')
    return one.path.includes('/backlog/') ? `HITO   ${name}: sin tocar desde ${one.since} (${days} días), con `
      + `${one.open} tarea${one.open === 1 ? '' : 's'} abierta${one.open === 1 ? '' : 's'}: archivalo o retomalo`
      : `OLD    ${one.path}: pendiente y sin tocar desde ${one.since} (${days} días): resolvela o archivala`
  })
}

// Lo que `sync` dice de lo que hizo, una línea por cosa.
function report(done) {
  if (!done) return []
  return [done.renewed.length ? `  · ${done.renewed.length} reserva(s) con seen: renovado, porque una sesión las `
    + 'trabajó' : '', done.archived.length ? `  · ${done.archived.length} ruta(s) tuyas sin tocar en 4 semanas, `
    + 'archivadas' : ''].filter(Boolean)
}

module.exports = { upkeep, untouched, lines, report }
