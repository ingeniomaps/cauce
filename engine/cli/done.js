'use strict'

// Cerrar una tarea en una llamada: el paso 13 del PROTOCOL, que fuera de `/autobuild` era una lista en prosa
// (caso 537). Valida antes de escribir nada y escribe en el orden de Done. En ops no commitea: eso sigue siendo de
// quien cierra, con sus reglas. En el árbol de tareas publica el cierre que otra persona espera (caso 593); el de
// quien revisa la tarea de otra persona, con `--reviewer`, vive en `done-review.js` (caso 601).

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const P = require('../planning/parser')
const BK = require('../planning/backlog')
const CL = require('../planning/claims')
const CS = require('../planning/close')
const DP = require('../planning/dependents')
const DE = require('../planning/done-entry')
const DC = require('../planning/done-commits')
const DR = require('./done-review')
const LN = require('../planning/lines')
const ST = require('../planning/state')
const V = require('../planning/view')
const R = require('../core/repos')
const F = require('./tasks-fresh')
const S = require('./tasks-sync')
const TP = require('./tasks-publish')
const TS = require('./tasks-state')
const { fail, NOW, planningRoot, TODAY, USAGE, REFUSED } = require('./io')

// La aceptación como la recibe el runner: la propia o, si la tarea la hereda, el texto de los criterios que cita
// (`context`, caso 537). Sin esto la entrada salía con `acept:` vacío y `check` la rechazaba con todo ya escrito.
function acceptanceOf(task, epics) {
  const epic = epics.find((one) => one.num === task.epic)
  const inherited = epic ? epic.criteria.filter((one) => task.criteria.includes(one.id)).map((one) => one.text) : []
  return (task.acceptance || inherited.join(' ')).trim()
}

// El carril con que corrió: el del WIP propio, el del WIP de otra sesión que la llevó —quien cierra suele ser quien
// revisa, y el carril lo anotó quien construyó (paso 12)—, y si no hay WIP, el de la cola. El WIP va antes que la
// cola porque una corrida puede subirlo: `/autobuild` pasa a `directo` una `express` que toca una superficie crítica, y
// eso no se escribe en la cola (caso 538). Un `sin clasificar` del WIP no dice nada y no le gana a la cola.
function laneOf(task, wips, own) {
  const told = wips.filter((one) => one && one.task === task.slug && one.lane && one.lane !== 'sin clasificar')
  const held = told.find((one) => one.runner === own) || told[0]
  return (held && held.lane) || task.tier || 'sin clasificar'
}

// Qué se juzga de la entrada antes de escribirla: la entrada entera, lo mismo que `check` le va a pedir después,
// incluido un `tests: n/a` sobre un commit que toca código. Si no, `check` lo rechazaba con todo ya escrito y el
// segundo intento no podía arreglarlo: la entrada ya estaba (caso 538).
function entryErrors(entry, epics, { fields, stray }, filesOf, statusOf) {
  const unknown = CS.unknownFields(fields)
  const missing = CS.missingFields(fields)
  return [
    ...(stray.length ? [`renglones que no son \`campo: valor\` ni siguen a uno: ${stray.join(' | ')}`] : []),
    ...(unknown.length ? [`campos que no se pasan: ${unknown.join(', ')}. acept, fecha y lane salen del disco`] : []),
    ...(missing.length ? [`faltan campos: ${missing.join(', ')}. Van en el archivo de --fields, uno por línea`] : []),
    ...(unknown.length || missing.length || stray.length ? []
      : [...DE.doneEntryErrors(entry, epics), ...DE.surfaceWithoutTests([entry], filesOf),
        ...absentCommits(entry, statusOf)]),
  ]
}

// Un commit citado que su repositorio no tiene. `check` sólo avisa, porque puede ser de una rama que no se trajo; al
// cerrar es el de recién, y uno que falta es un archivo de campos de otra corrida o un hash fabricado (caso 756).
function absentCommits(entry, statusOf) {
  const cited = DC.citedCommits(entry.commit)
  const status = cited.length ? statusOf(cited) : []
  return cited.filter((_, index) => status[index] === 'missing').map(({ sha }) => `el commit ${sha} no está en su `
    + 'repositorio: si es de una rama que no trajiste, traela; si no, commit tiene que citar el de esta tarea')
}

// Escribe sólo si cambió algo, y lo dice: un frontmatter que no se pudo leer no puede salir como hecho.
function rewrite(file, edit) {
  const before = fs.readFileSync(file, 'utf8')
  const after = edit(before)
  if (after !== before) fs.writeFileSync(file, after)
  return after !== before
}

// Lee `--fields`, juzga la entrada entera y la escribe en `<home>/done/`, con `extra` —lo que escribe sólo el motor— al
// final. Devuelve la ruta escrita; `null` si la entrada de la tarea ya la escribió otro cierre que corrió a la vez, que
// hace lo demás, y qué decir lo decide quien llama; o falla sin escribir nada. La usan el cierre de siempre y el de
// quien revisa.
function writeEntry(root, task, { cli, home, lane, extra }) {
  const file = cli.value('--fields')
  if (!file) return fail('Falta --fields <archivo>: lo que juzgaste del cierre, una línea `campo: valor`.', USAGE)
  let parsed
  try { parsed = CS.parseFields(fs.readFileSync(path.resolve(file), 'utf8')) } catch (error) {
    return fail(`No se pudo leer ${file}: ${error.message}`, USAGE)
  }
  const epics = P.readEpics(root)
  const resolved = { ...task, acceptance: acceptanceOf(task, epics) }
  const entry = { ...parsed.fields, source: `done/${task.slug}.md`, slug: task.slug, epic: task.epic,
    acceptance: resolved.acceptance, fecha: TODAY(), lane }
  const errors = entryErrors(entry, epics, parsed, R.commitFiles(path.join(root, '..')),
    (items) => R.commitStatus(path.join(root, '..'), items))
  if (errors.length) return fail(`No se escribió nada:\n${errors.map((one) => `  ✗ ${one}`).join('\n')}`, REFUSED)
  const target = path.join(home, 'done', `${task.slug}.md`)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  // Enlazar un temporal ya escrito, y no comprobar antes: dos cierres a la vez pasaban los dos la comprobación y
  // escribían los dos. `link` falla si otro la creó en el medio, y nadie la lee a medio escribir (caso 758).
  const draft = path.join(home, 'done', `.${task.slug}.${process.pid}.tmp`)
  let taken = false
  try {
    fs.writeFileSync(draft, CS.entryText({ task: resolved, fecha: entry.fecha, lane, fields: { ...parsed.fields,
      ...extra } }))
    fs.linkSync(draft, target)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    taken = true
  } finally { fs.rmSync(draft, { force: true }) }
  // Después del `finally` y no adentro del `catch`: `fail` termina el proceso y el temporal quedaba en `done/`.
  if (!taken) return target
  if (P.readDone(home).entries.some((one) => one.slug === task.slug && path.join(home, one.source) === target)) {
    return null
  }
  // Un archivo con ese nombre y sin esa viñeta es la entrada de otra tarea: pisarla borraría evidencia ajena.
  return fail(`${path.relative(process.cwd(), target)} existe y no cierra ${task.slug}.`, REFUSED)
}

// Borra un archivo y dice si lo borró, sin fallar si ya no estaba (ver `dequeue`).
function removed(file) {
  try { fs.unlinkSync(file) } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
  return true
}

// Saca la tarea de su archivo de cola y borra el hito que queda sin tareas. Devuelve lo que tocó. Tolera que otro
// cierre de la misma tarea, que entró porque ya veía la entrada, lo haya hecho o haya borrado el archivo (caso 758).
function dequeue(root, task, slug) {
  const file = path.join(root, task.file)
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const after = CS.withoutTask(text, slug)
  fs.writeFileSync(file, after)
  const left = BK.readBacklog(root).filter((one) => one.file === task.file).flatMap((one) => one.tasks)
  if (task.file !== 'BACKLOG.md' && !left.length && !CS.hasTaskLines(after)) {
    return removed(file) ? [`${task.file} (borrado: su hito quedó sin tareas)`] : []
  }
  if (task.file !== 'BACKLOG.md' && !left.length) {
    console.warn(`⚠ ${task.file} quedó sin tareas en cola y guarda borradores comentados: no se borra`)
  }
  return [task.file]
}

function stepsOf(reservation) {
  let text = ''
  try { text = fs.readFileSync(reservation, 'utf8') } catch { /* sin reserva: queda sólo la hora del cierre */ }
  return CS.steps(text, NOW())
}

// Lo que nadie espera sale en el cierre del día de quien cierra (caso 610), o antes si publica otra cosa.
function later(instance, treeDir) {
  const when = TS.nextClosing(treeDir, S.settings(instance).tasks)
  return `sale con tu cierre del día —${when}— o con lo próximo que publiques (ops tasks sync --now lo adelanta)`
}

// Un cierre que otra persona espera sale en el momento, con todo lo propio pendiente (plan, sección 8); el que nadie
// espera queda en esta máquina. Lo que no sale no es un error: la entrada ya vale acá. El aviso depende de por qué no
// salió: lo que pasa solo (sin red, el candado, la carrera) sale con la publicación siguiente; un rechazo, o una
// entrada frenada por `check` o por un secreto, no sale hasta que se corrija.
function publishClosed(root, slug, done, touched) {
  const instance = path.resolve(root, '..')
  // Quién espera se busca en el árbol de ahora (caso 614), que `done` integró al entrar: lo que otra persona publicó
  // después de la última integración también cuenta.
  const view = V.of(root)
  const after = later(instance, view.tree.dir)
  const waiters = DP.waitersOf(DP.treeTasks(view), slug, view.tree.me.key, done)
  if (!waiters.length) {
    if (touched) console.log(`Queda en el árbol de tareas de esta máquina: nadie la espera, y ${after}.`)
    return
  }
  const who = `${waiters.map((one) => `${one.slug} (${one.owner})`).join(', ')} espera ${slug}`
  const result = TP.publishOwn(instance, { reason: 'waits' })
  const entry = (result.left || []).find((one) => one.path === `done/${slug}.md`)
  const local = result.commit ? `el commit ${result.commit.slice(0, 8)} queda local` : ''
  if (result.outcome === 'published') {
    if (!entry) console.log(`✓ ${who}: se publicó en el momento`)
    console.log(TP.report(result))
  }
  if (entry) {
    const rest = result.outcome === 'published' || !local ? '' : `; ${local} con lo demás`
    return console.warn(`⚠ ${who} y su entrada no salió: done/${slug}.md quedó afuera (${entry.why})${rest}`)
  }
  if (result.outcome === 'published') return undefined
  if (result.outcome === 'offline' || result.outcome === 'busy' || result.race) {
    return console.warn(`⚠ ${who} y no se publicó: ${result.outcome === 'offline' ? 'sin red, ' : ''}`
      + `${result.reason}: ${local || 'queda en el árbol de tareas de esta máquina'} y ${after}`)
  }
  return console.warn(`⚠ ${who} y no se publicó: ${result.reason}${local ? `; ${local}` : ''}`)
}

// Dónde escribir los campos del cierre. El directorio es nuevo en cada llamada, para que ninguna corrida encuentre el
// archivo de otra (casos 538, 756 y 757), y lo crea el motor para no pedirle al runner otro permiso que `node` (781).
const draft = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cauce-done-')), 'fields.md')

function done(dir, slug, cli) {
  const root = planningRoot(dir)
  if (!slug) return fail('Falta la tarea. `ops done <planning-dir> <tarea> --fields <archivo>`', USAGE)
  if (cli.has('--draft')) {
    if (cli.has('--fields')) return fail('--draft da el archivo que después lee --fields: van en dos llamadas.', USAGE)
    return console.log(draft())
  }
  F.current(path.resolve(root, '..'))
  if (cli.has('--reviewer')) return DR.closeReviewed(dir, slug, cli, { writeEntry, laneOf })
  const asked = LN.sessionLine(root, cli.value('--line'))
  if (asked.error) return fail(asked.error, USAGE)
  const state = ST.snapshot(root)
  const milestone = state.milestones.find((one) => one.tasks.some((task) => task.slug === slug))
  const task = milestone && milestone.tasks.find((one) => one.slug === slug)
  const from = CL.runner(asked.id, path.join(root, '..'))
  const already = state.done.set.has(slug)
  // La tarea de otra persona no se cierra sin decir que se la revisó (decisión 2 del caso 601): deducirlo escribiría
  // una entrada de revisión que nadie pidió.
  const theirs = !task && !already && DR.foreign(root, slug)
  if (theirs) return fail(theirs, REFUSED)
  if (!task && !already) return fail(`${slug} no está en la cola ni en done/: no hay qué cerrar.`, USAGE)
  // Una tarea de un hito compartido la cierra quien lo tiene reclamado (caso 592), o quien la revisa (caso 601).
  if (V.heldByOther(milestone)) return fail(`${V.HELD(slug, milestone)} ${DR.ASK}`, REFUSED)
  if (V.shared(milestone) && !milestone.mine) return fail(V.UNCLAIMED(slug, milestone), REFUSED)
  // Mío desde otra máquina: la que lo trabaja es la otra, y una tarea cerrada desde ésta no la cierra quien la hace
  // (caso 620). Lo de quien revisa salió arriba, por `--reviewer`.
  if (V.elsewhere(milestone)) return fail(V.AWAY(slug, milestone), REFUSED)
  // Un hito propio o reclamado del árbol: la entrada va a la raíz del árbol con su dueño, y el hito y la épica no se
  // tocan (abajo).
  const tree = V.workable(milestone)
  const home = V.doneHome(milestone, root)
  // Lo mismo que `claim` (caso 239): la tarea de otra línea se cierra desde su sesión.
  if (task && LN.scope([milestone], asked.line).hidden.length) {
    return fail(`${slug} ${LN.whereToTake(milestone)}.`, REFUSED)
  }
  const touched = []

  if (already) console.log(`${slug} ya tiene su entrada en done/; no se reescribe`)
  else {
    const lane = laneOf(task, P.readWips(root), P.wipName(from))
    const extra = { hito: milestone.slug,
      ...(tree ? { owner: V.ownerOf(milestone), ...stepsOf(CL.file(V.claimsHome(milestone, root), slug)) } : {}) }
    const target = writeEntry(root, task, { cli, home, lane, extra })
    if (!target) {
      return console.log(`${slug} ya tiene su entrada en done/: la escribió otro cierre que corrió a la vez, y lo `
        + 'demás lo hace ése. Si no fue desde esta sesión, volvé a correr ops done: no reescribe la entrada y deja tu '
        + 'WIP en IDLE')
    }
    touched.push(tree ? path.relative(process.cwd(), target) : `done/${slug}.md`)
  }

  // En el árbol, cerrar no edita el hito (plan, secciones 7 y 11): lo edita sólo quien lo tiene en ese momento. La
  // tarea deja de ofrecerse por estar en `done/`.
  if (task && !tree) touched.push(...dequeue(root, task, slug))

  // La épica se cierra en el PR que lleva su evidencia a ops (plan, sección 7): una tarea cerrada en el árbol no la
  // cierra, tampoco con sus historias ya consolidadas (caso 600), y lo hecho que cuenta es sólo el de ops.
  const closed = P.readDone(root).set
  const epic = !tree && P.readEpics(root).find((one) => one.stories.some((story) => story.slug === slug)
    || (task && task.epic && one.num === task.epic))
  if (epic && ['open', 'active'].includes(epic.status) && epic.stories.length
    && epic.stories.every((story) => closed.has(story.slug))) {
    if (rewrite(epic.path, CS.closedEpic)) touched.push(`roadmap/${epic.file} (cerrada)`)
    else console.warn(`⚠ roadmap/${epic.file} tiene todo hecho y su frontmatter no se pudo editar: cerrala a mano`)
  }

  const wipFile = path.join(root, 'wip', `${P.wipName(from)}.md`)
  const own = P.readWip(root, from)
  if (own && own.task === slug) {
    if (rewrite(wipFile, CS.idleWip)) touched.push(`wip/${P.wipName(from)}.md (status: IDLE)`)
    else console.warn(`⚠ wip/${P.wipName(from)}.md: su frontmatter no se pudo editar; escribí status: IDLE a mano`)
  }
  for (const other of P.readWips(root).filter((one) => one && one.task === slug && one.runner !== P.wipName(from))) {
    console.warn(`⚠ wip/${other.runner}.md también apunta a ${slug}: es de otra sesión y no se toca desde acá. Si es `
      + 'la tuya, quién sos sale de la carpeta: corré ops done desde la de esa sesión')
  }

  const claim = CL.file(V.claimsHome(milestone, root), slug)
  if (removed(claim)) {
    touched.push(`${tree ? path.relative(process.cwd(), claim) : `${CL.DIR}/${slug}.md`} (reclamo soltado)`)
  }

  for (const one of touched) console.log(`✓ ${one}`)
  if (tree) publishClosed(root, slug, state.done.set, touched.length > 0)
  else if (touched.length) console.log('Commitealo con el estado de planning, en su rama de trabajo.')
  DR.closedCheck(dir, slug, cli)
}

module.exports = { done, writeEntry, dequeue }
