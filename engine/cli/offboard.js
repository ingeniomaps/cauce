'use strict'

// `ops offboard <ops-root> <persona> --to <persona>`: la baja de una persona del árbol de tareas (caso 619; plan de
// equipos grandes, secciones 7 y 12). La corre quien lidera un equipo de esa persona o lo global, y sólo si el registro
// de esta máquina ya dice su `left`, que entra por PR en ops como todo cambio del registro.
//
// En orden: integra; arma lo que cambia con `planning/offboard.js` y se niega si algo choca con lo de `--to`; lo
// escribe y lo publica en el momento, en un commit, con la excepción `exception:offboard` de `publishable` —si no
// sale, el disco vuelve a como estaba—; y lleva a ops lo que dejó cerrado sin consolidar, en una rama armada con las
// piezas de `ops tasks consolidate` (decisión 3 del caso). No empuja a ops: eso es de quien lo corre (R10). Correrlo
// otra vez no mueve nada que ya se movió, y vuelve a armar la rama: es como se reintenta la mitad que no salió.

const fs = require('node:fs')
const path = require('node:path')
const P = require('../planning/parser')
const PE = require('../planning/people')
const OB = require('../planning/offboard')
const V = require('../planning/view')
const S = require('./tasks-sync')
const TP = require('./tasks-publish')
const CS = require('./tasks-consolidate')
const { fail, opsRoot, REFUSED, TODAY, USAGE } = require('./io')

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const short = (sha) => (sha ? sha.slice(0, 8) : '')
const refuse = (text) => { throw new CS.Refusal(text) }

// Lo que impide correrla, antes de tocar nada: quién se fue, a quién va y si quien la corre lidera.
function allowed(instance, me, person, to) {
  const read = PE.read(instance)
  const registry = read && read.registry
  const people = registry && isObject(registry.people) ? registry.people : {}
  const departed = PE.departed(registry)
  if (!people[person]) refuse(`${person} no está en ${PE.FILE}`)
  if (!departed.has(person)) {
    refuse(`${PE.FILE} de esta máquina no dice people.${person}.left: la baja se declara ahí, por PR en ops, y se `
      + 'corre después de bajar ese merge a esta máquina. No se escribió nada')
  }
  if (!people[to] || to === person || departed.has(to)) {
    refuse(`--to ${to} tiene que ser otra persona de ${PE.FILE} que siga en la organización`)
  }
  const teams = departed.get(person)
  if (!PE.leadsAny(me, teams)) {
    refuse(`la baja de ${person} la corre quien lidera ${teams.length ? `uno de sus equipos (${teams.join(', ')}) o `
      : ''}lo global, y ${me.key} no. No se escribió nada`)
  }
}

// Las rutas del árbol en `HEAD` y su texto: lo integrado, que es lo de la persona que se fue.
function headFiles(treeDir) {
  const shas = new Map(S.out(treeDir, ['ls-tree', '-r', '-z', 'HEAD']).split('\0').filter(Boolean).map((line) => {
    const [meta, rel] = line.split('\t')
    return [rel, meta.split(' ')[2]]
  }))
  const content = S.blobs(treeDir, [...shas.values()])
  return { files: [...shas.keys()].sort(), text: (rel) => (shas.has(rel) ? content.get(shas.get(rel)).toString()
    : null) }
}

// Escribe lo planeado y lo publica junto; si no sale, cada ruta vuelve a lo que tenía.
function apply(instance, treeDir, planned, subject) {
  const touched = [...new Set([...planned.writes.map((one) => one.path), ...planned.deletes])]
  if (!touched.length) return null
  const before = new Map(touched.map((rel) => {
    const file = path.join(treeDir, rel)
    return [rel, fs.existsSync(file) ? fs.readFileSync(file) : null]
  }))
  for (const rel of planned.deletes) fs.rmSync(path.join(treeDir, rel), { force: true })
  for (const { path: rel, text } of planned.writes) {
    fs.mkdirSync(path.dirname(path.join(treeDir, rel)), { recursive: true })
    fs.writeFileSync(path.join(treeDir, rel), text)
  }
  let result
  try { result = TP.publishOwn(instance, { atomic: touched, reason: 'waits', subject }) }
  catch (error) { result = { outcome: 'error', reason: error.message } }
  if (result.outcome === 'published') {
    // Las carpetas que quedaron vacías, como las deja un checkout en las demás máquinas: `people/<persona>/` no sigue.
    for (const rel of planned.deletes) CS.prune(path.dirname(path.join(treeDir, rel)), treeDir)
    return result
  }
  for (const [rel, text] of before) {
    const file = path.join(treeDir, rel)
    if (text === null) fs.rmSync(file, { force: true })
    else { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
  }
  return refuse(`la baja no se publicó y el árbol quedó como estaba: ${result.outcome === 'offline' ? 'sin red: ' : ''}`
    + `${result.reason}${result.left && result.left.length ? `; quedaron afuera ${result.left
      .map((one) => `${one.path} (${one.why})`).join(', ')}` : ''}`)
}

// Las entradas de `done/` de `person` que ops todavía no tiene, con el texto publicado: lo que la rama lleva a ops.
function unconsolidated(files, text, person, inOps) {
  return files.filter((rel) => /^done\/[^/]+\.md$/.test(rel)).map((rel) => ({ rel, body: text(rel) }))
    .filter(({ body }) => P.doneField(body, 'owner') === person && P.doneField(body, 'status') !== 'consolidated')
    .map(({ rel, body }) => ({ slug: path.basename(rel, '.md'), rel, text: body,
      epic: (body.match(/\(epic:\s*(\d{3})\)/) || [])[1] || '' })).filter((one) => !inOps.has(one.slug))
}

// La rama `consolidate/<quien lidera>/offboard-<persona>` sobre `origin/<main>` de ops, con las piezas de 616.
function toOps(instance, integrated, me, person, files, text) {
  if (!integrated.ops) return ['  ! la instancia no tiene un origin con su main: lo cerrado de la baja no se consolidó']
  if (integrated.ops.error) {
    return [`  ! no se pudo traer ${integrated.ops.branch} de ops (${integrated.ops.error}): lo cerrado de la baja `
      + 'no se consolidó; volvé a correr ops offboard']
  }
  const main = integrated.ops.branch
  const base = S.out(instance, ['rev-parse', '--verify', `refs/remotes/origin/${main}`])
  const prefix = S.out(instance, ['rev-parse', '--show-prefix'])
  const ops = CS.opsAt(instance, base, prefix)
  const brought = unconsolidated(files, text, person, ops.done.set)
  if (!brought.length) return [`✓ ops ya tiene todo lo que ${person} cerró: no hay rama que armar`]
  const view = V.of(path.join(instance, 'planning'))
  const epics = CS.epicsOf(view, ops, brought, brought)
  const rows = [...brought.map((one) => ({ path: `${prefix}planning/done/${one.slug}.md`, text: one.text })),
    ...epics.closes.map(({ epic, text: body }) => ({ path: epic.at, text: body }))]
  const name = `consolidate/${me}/offboard-${person}`
  const message = `consolidate offboard ${person} (${me})`
  const made = CS.commitOnto(instance, base, rows, message)
  const { sha, same } = CS.moveBranch(instance, `refs/heads/${name}`, made, base, message, main)
  const closing = epics.closes.length ? `, cierra la épica ${epics.closes.map(({ epic }) => epic.num).join(', ')}` : ''
  const lines = [`✓ rama ${name} ${same ? 'ya estaba armada así' : 'armada'} sobre origin/${main} (${short(sha)}): `
    + `${brought.length} entrada(s) de done/ que ${person} cerró sin consolidar${closing}`]
  for (const note of CS.others(instance, `refs/heads/${name}`, base, prefix, epics.touched)) lines.push(`  ! ${note}`)
  const url = S.out(instance, ['remote', 'get-url', 'origin'])
  lines.push('No se empujó nada a ops: publicar ahí es tuyo (R10). Para abrir el PR:',
    `  git -C ${instance} push origin ${name}`, `  y el PR contra ${main} de ese mismo remoto (${url})`)
  return lines
}

function run(instance, person, to) {
  const view = V.of(path.join(instance, 'planning'))
  if (!view.tree.mounted || !view.tree.me) refuse(view.tree.errors[0] || 'no se sabe quién sos')
  const me = view.tree.me
  allowed(instance, me, person, to)
  const treeDir = fs.realpathSync(view.tree.dir)
  const integrated = S.integrate(instance)
  if (!['current', 'integrated'].includes(integrated.outcome)) {
    refuse(`${integrated.outcome === 'offline' ? 'sin red: ' : ''}${integrated.reason}`)
  }
  const { files, text } = headFiles(treeDir)
  const planned = OB.plan({ files, text, person, to, today: TODAY() })
  if (planned.collisions.length) {
    refuse(`${to} ya tiene ${planned.collisions.join(', ')}: renombrá uno de los dos antes de la baja (los nombres de `
      + 'las tareas no cambian, R25). No se escribió nada')
  }
  // El plan sale de lo integrado: escribir encima de un cambio local sin publicar lo perdería.
  const touched = [...new Set([...planned.writes.map((one) => one.path), ...planned.deletes])]
  const dirty = touched.length ? S.run(treeDir, ['status', '--porcelain', '-z', '--', ...touched]).stdout.split('\0')
    .filter(Boolean).map((line) => line.slice(3)) : []
  if (dirty.length) {
    refuse(`tenés cambios sin publicar en lo que la baja toca (${dirty.join(', ')}): publicalos con ops tasks sync `
      + '--now o descartalos, y volvé a correrla. No se escribió nada')
  }
  const published = apply(instance, treeDir, planned, `offboard ${person} → ${to} (${me.key})`)
  const { milestones, claims, inbox, human, retargeted, archived } = planned.counts
  const lines = [published ? `✓ baja de ${person} publicada en el árbol de tareas${published.commit
    ? ` (${short(published.commit)})` : ''}: ${milestones} hito(s), ${inbox} entrada(s) de inbox y ${human} acción(es) `
    + `humana(s) pasan a ${to}; ${claims} reclamo(s) soltados; ${retargeted} acción(es) con for: ${person} pasan a `
    + `for: ${to}; ${archived} ruta(s) de people/${person}/ archivadas en archive/${TODAY()}/`
    : `= no quedaba nada de ${person} en el árbol de tareas que mover`]
  return [...lines, ...toOps(instance, integrated, me.key, person, files, text)].join('\n')
}

function offboard(dir, person, cli) {
  const to = cli.value('--to')
  if (!person || !to) fail('ops offboard: falta la persona o --to. `ops offboard <ops-root> <persona> --to <persona>`',
    USAGE)
  for (const key of [person, to]) {
    if (!PE.KEY.test(key)) fail(`ops offboard: «${key}» no es la clave de una persona del registro`, USAGE)
  }
  const instance = opsRoot(dir)
  let config
  try { config = JSON.parse(fs.readFileSync(path.join(instance, 'ops.config.json'), 'utf8')) } catch {
    fail(`ops offboard: ${instance} no tiene un ops.config.json que se pueda leer: no es una instancia`, USAGE)
  }
  if (!isObject(config.tasks)) {
    fail('ops offboard: el modo de tareas no está prendido: falta la clave tasks en ops.config.json', USAGE)
  }
  try { console.log(run(instance, person, to)) } catch (error) {
    if (!(error instanceof CS.Refusal)) throw error
    fail(`ops offboard: ${error.message}`, REFUSED)
  }
}

module.exports = { offboard }
