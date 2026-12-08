'use strict'

// Quién tomó qué. Un archivo por tarea reclamada: crearlo es reclamar, borrarlo es soltar.
//
// El nombre del archivo es el slug de la tarea, y de ahí sale la única propiedad que importa: dos
// personas en tareas distintas no tocan el mismo archivo nunca, y dos que reclaman la misma chocan en
// git — que es exactamente donde el choque significa algo y donde conviene verlo.
//
// El plan de la ejecución no vive acá. Eso es `wip/<runner>.md`, que es local y cambia en cada paso; acá va lo
// poco que el resto del equipo necesita saber, que cambia dos veces por tarea. Son dos responsabilidades
// distintas y por eso son dos archivos: el reclamo evita que dos runners tomen la misma tarea, y el WIP
// evita que un runner lleve dos.

const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const P = require('./parser')
const { lineOfRunner, runnerOf } = require('../core/line-trees')
const { shellWord } = require('../core/files')

const DIR = 'claims'
const DATE = /^\d{4}-\d{2}-\d{2}$/

// Tres días **sin ninguna señal de avance**, que no es lo mismo que tres días desde que se tomó. El
// tiempo transcurrido solo no distingue una tarea larga de una abandonada, y equivocarse en esa
// distinción es caro en los dos sentidos: apurar a alguien que está trabajando, o dejar bloqueada para
// siempre la tarea de quien se fue.
//
// Lo que sí distingue es si la tarea tiene commits nuevos. Con esa señal, tres días sin un solo commit no
// es una tarea larga: es una que se detuvo, y el aviso manda a mirar y no a soltar.
const STALE_DAYS = 3

// Quién soy. Sale de la identidad de git porque ya está configurada, es por máquina y es la que va a
// terminar en el commit igual: pedir una segunda identidad sólo para esto sería un dato más que puede
// quedar desincronizado. `CAUCE_OWNER` la pisa donde no la haya —un contenedor de CI, por ejemplo—.
//
// Sin identidad no se puede reclamar, y eso es correcto: un reclamo anónimo no le dice a nadie a quién
// preguntarle.
function owner(root) {
  if (process.env.CAUCE_OWNER) return process.env.CAUCE_OWNER.trim()
  const result = spawnSync('git', ['config', 'user.email'], { cwd: root, encoding: 'utf8' })
  return result.status === 0 ? (result.stdout || '').trim() : ''
}

// El id que llegó con `--runner-id` (caso 606). Va al entorno porque `runner()` lo lee de ahí, y se recuerda que vino
// por la bandera para que un error no mande a sacar una variable que nadie exportó.
let flagged = false
function declare(id) {
  process.env.CAUCE_RUNNER = id
  flagged = true
}
const fromFlag = () => flagged

// La carpeta de la que se deduce el id cuando nadie lo declaró, la de `--runner-root` (caso 608). Sin ella, el cwd.
let base = ''
const baseAt = (dir) => { base = dir }

// Qué runner soy, que no es lo mismo que quién soy. En una máquina con varios agentes la identidad de
// git es la misma para todos —`git config user.email` no distingue una sesión de otra—, así que si lo
// que decide «esto es mío» fuera el owner, el segundo agente tomaría por propia la tarea del primero y
// los dos construirían lo mismo. La unidad es el árbol de trabajo: uno por agente.
//
// `CAUCE_RUNNER` es la vía explícita y la que deja `ops worktree`. Sin ella se deduce del árbol donde
// corre el proceso, que acierta cuando el agente invoca desde el suyo y falla —devolviendo el mismo id
// para todos— cuando invoca desde una instancia sidecar compartida. Esa falla no queda en silencio:
// `claim` se niega a darle una segunda tarea a un runner que ya tiene una, y ese es el mensaje que
// manda a poner la variable.
//
// `line` es la línea que la sesión dijo llevar con `--line` (caso 394), y le da un id propio.
// Con línea, la base es el repositorio de la instancia (`root`, su raíz ops), venga de donde venga el comando: la
// salida de `ops line` manda a correr `--line` sin decir desde dónde, y desde la carpeta de sesión el id salía otro que
// el que `plan-first` busca, así que la sesión que escribió el plan no podía tocar el producto (caso 411). Sin línea
// sigue saliendo del árbol donde corre el proceso, que es lo que distingue a dos worktrees de la misma instancia, o
// del de `--runner-root` si la llamada lo trae.
//
// La línea entra también en el id declarado. Un proyecto fija `CAUCE_RUNNER` para todas sus sesiones, y devuelto tal
// cual la de una línea tenía el id de la principal: su WIP, sus reclamos y la tarea que la otra tenía tomada (caso
// 429). Un id que ya trae una línea —el que se exporta desde una sesión de línea— se respeta.
function runner(line = '', root = '') {
  const declared = String(process.env.CAUCE_RUNNER || '').trim()
  if (declared) return line && !lineOfRunner(declared) ? runnerOf(declared, line) : declared
  const at = line && root ? root : base || process.cwd()
  const result = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: at, encoding: 'utf8' })
  return runnerOf(result.status === 0 ? (result.stdout || '').trim() : at, line)
}

// La rama que `ops worktree` crea para una tarea, y la que `ops review` publica si no se le nombra otra. `runners` y
// `check` la miran además del trailer `Task:` (caso 609).
const branchOf = (slug) => `task/${slug}`

// La rama donde buscar los commits de una reserva: la que dice, si es un nombre de rama, o la de `ops worktree`. Una
// reserva la edita cualquiera que commitee en el repositorio de ops, así que lo que no es una rama no llega a git.
function taskBranch(claim) {
  const named = claim.branch || ''
  const checked = named && !named.startsWith('-')
    ? spawnSync('git', ['check-ref-format', '--branch', named], { encoding: 'utf8' }) : null
  return checked && checked.status === 0 && checked.stdout.trim() === named ? named : branchOf(claim.slug)
}

function file(root, slug) {
  return path.join(root, DIR, `${slug}.md`)
}

function read(root) {
  let names = []
  try { names = fs.readdirSync(path.join(root, DIR)) } catch { return [] }
  return names.filter((name) => name.endsWith('.md') && name !== 'README.md').sort()
    .map((name) => {
      const field = P.frontmatter(P.read(path.join(root, DIR, name)))
      return {
        slug: name.replace(/\.md$/, ''),
        task: field('task'),
        owner: field('owner'),
        runner: field('runner'),
        started: field('started'),
        service: field('service'),
        branch: field('branch'),
        machine: field('machine'),
        at: `${DIR}/${name}`,
      }
    })
}

// El cuerpo de un reclamo. Es corto a propósito: todo lo que crezca acá vuelve a viajar por git en cada
// cambio, que es de lo que este archivo vino a separarse. `machine` va sólo en la de un hito compartido: es lo que
// `--here` lee para decir qué quedó reservado en otra máquina (caso 620).
function content({ task, owner, runner: from, started, service, machine = '', taken = '' }) {
  return `---\ntask: ${task}\nowner: ${owner}\nrunner: ${from}\nstarted: ${started}\n`
    + `service: ${service || ''}\n${machine ? `machine: ${machine}\n` : ''}${taken ? `taken: ${taken}\n` : ''}---\n\n`
    + 'Tomada. El plan vive en el `wip/` de quien la tomó.\n'
}

function validate({ claims, milestones, done }) {
  const errors = []
  const queued = new Set(milestones.flatMap((milestone) => milestone.tasks).map((task) => task.slug))
  for (const claim of claims) {
    const at = `${claim.at}`
    // El nombre del archivo es lo que hace única la reserva, así que un frontmatter que dice otra cosa
    // reclama una tarea y bloquea otra. Es la única forma en que este contrato puede mentir.
    if (claim.task !== claim.slug) {
      errors.push(`${at}: declara task "${claim.task}" y el archivo reserva ${claim.slug}`)
    }
    if (!claim.owner) errors.push(`${at}: falta owner`)
    if (!claim.runner) errors.push(`${at}: falta runner`)
    if (!DATE.test(claim.started)) errors.push(`${at}: started debe ser AAAA-MM-DD`)
    if (!queued.has(claim.slug) && !done.set.has(claim.slug)) {
      errors.push(`${at}: ${claim.slug} no existe en BACKLOG ni DONE`)
    }
  }
  return errors
}

// El reclamo de un hito compartido, `claims/<hito>.md` en la raíz del árbol (plan, sección 7): quién lo tomó y desde
// cuándo. Es otro archivo que la reserva de una tarea y no entra en su lector: sin runner ni rama `task/<hito>`,
// `runners` lo listaría huérfano y el aviso de tres días lo daría por abandonado (caso 592). `machine` dice desde qué
// máquina se trabaja (caso 602).
function readMilestones(dir) {
  let names = []
  try { names = fs.readdirSync(path.join(dir, DIR)) } catch { return [] }
  return names.filter((name) => name.endsWith('.md') && name !== 'README.md').sort().map((name) => {
    const field = P.frontmatter(P.read(path.join(dir, DIR, name)))
    return { milestone: name.replace(/\.md$/, ''), declared: field('milestone'), owner: field('owner'),
      started: field('started'), machine: field('machine'), at: `${DIR}/${name}` }
  })
}

function milestoneContent({ milestone, owner, started, machine = '' }) {
  return `---\nmilestone: ${milestone}\nowner: ${owner}\nstarted: ${started}\n${machine ? `machine: ${machine}\n` : ''}`
    + '---\n\nReclamado: sus tareas las toma, las cierra y las reordena quien lo tiene.\n'
}

// El frontmatter con cada campo de `values` cambiado, o agregado al final si no estaba; el resto queda igual. Lo usan
// el reclamo de un hito, al cambiar de máquina (caso 602), y la reserva que pasa a Review (caso 601).
function withFields(text, values) {
  const [, head, tail] = text.match(/^(---\n[\s\S]*?)(^---\n[\s\S]*)$/m) || ['', text, '']
  const next = Object.entries(values).reduce((out, [name, value]) => {
    const line = new RegExp(`^${name}:.*$`, 'm')
    return line.test(out) ? out.replace(line, () => `${name}: ${value}`) : `${out}${name}: ${value}\n`
  }, head)
  return next + tail
}
const withMachine = (text, id) => withFields(text, { machine: id })

// Lo que `validate` es para una reserva, para el reclamo de un hito: el nombre del archivo es el hito que se toma.
function validateMilestones(claims) {
  return claims.flatMap((claim) => [
    claim.declared !== claim.milestone ? `${claim.at}: declara milestone "${claim.declared}" y el archivo reclama `
      + claim.milestone : '',
    claim.owner ? '' : `${claim.at}: falta owner, la clave de quien lo tomó`,
    DATE.test(claim.started) ? '' : `${claim.at}: started debe ser AAAA-MM-DD`,
  ].filter(Boolean))
}

// Desde qué día buscar commits para `check`: el `started` más viejo, menos un día por zonas horarias. `warnings` no
// mira lo anterior a `started`, y el corte le saca a la búsqueda por trailer la historia entera en cada `stop` (caso
// 609). `runners` no corta: su último commit sirve aunque sea de antes. Un `2020-00-01` pasa `DATE` y no es una fecha:
// sin descartarlo, `toISOString` tira y el guard se cae.
//
// Lo que no ve: `--since` deja de recorrer un camino en el primer commit más viejo que el corte, así que un commit de
// la tarea debajo de una punta con fecha de committer vieja —un import, un rebase que conserva fechas— queda afuera.
// El motor anterior tampoco lo veía. `--since-as-filter` lo vería, pero cuesta unos dos tercios de no cortar: 300 ms
// contra 79 con el corte y 450 sin él, sobre 100.000 commits.
//
// Antes de 1970 no se corta, porque ahí no ahorra nada: `--since=0000-12-31` git lo lee de forma que devuelve vacío
// para todas las reservas, así que un `started: 0001-01-01` apagaba la búsqueda entera.
function activitySince(claims) {
  const oldest = claims.map((claim) => claim.started)
    .filter((day) => DATE.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`))).sort()[0]
  const since = oldest ? new Date(Date.parse(`${oldest}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : ''
  return since >= '1970-01-01' ? since : ''
}

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`))
  / 86400000)

// `activity` mapea el slug de una tarea a la fecha de su último commit. Llega de afuera porque
// resolverlo exige git y la configuración del proyecto, y este módulo se prueba sin ninguna de las dos.
// Vacío es un estado legítimo —una tarea recién tomada no tiene commits— y entonces la única señal que
// queda es cuándo se tomó.
function warnings({ claims, done, today, activity = new Map() }) {
  const lines = []
  for (const claim of claims) {
    if (done.set.has(claim.slug)) {
      lines.push(`${claim.at}: ${claim.slug} ya está en DONE; soltala con \`ops release\``)
      continue
    }
    if (!DATE.test(claim.started)) continue
    // Lo de antes de tomarla no es avance de esta reserva: así el aviso no depende de cuánto corte `activitySince`.
    const commit = (activity.get(claim.slug) || '') >= claim.started ? activity.get(claim.slug) : ''
    const lastSeen = commit && commit > claim.started ? commit : claim.started
    const idleDays = daysBetween(lastSeen, today)
    if (idleDays > STALE_DAYS) {
      const signal = commit
        ? `último commit hace ${daysBetween(commit, today)} días`
        : 'no hay commits de la tarea desde que se tomó'
      lines.push(`${claim.at}: ${claim.slug} sin avanzar hace ${idleDays} días `
        + `(${claim.owner}, tomada hace ${daysBetween(claim.started, today)}; ${signal}); mirá si sigue viva`)
    }
  }
  // Dos tareas del mismo servicio pueden tocar los mismos archivos, y eso no se puede saber antes de
  // hacerlas. Lo único que se puede es decirlo a tiempo de que hablen, así que avisa y nunca frena:
  // frenar serializaría a un equipo entero sobre un servicio, que es peor que la colisión que evita.
  const byService = new Map()
  for (const claim of claims.filter((one) => one.service && !done.set.has(one.slug))) {
    byService.set(claim.service, [...(byService.get(claim.service) || []), claim])
  }
  for (const [service, group] of byService) {
    if (group.length < 2) continue
    lines.push(`${group.length} tareas tomadas sobre ${service} `
      + `(${group.map((one) => `${one.slug} · ${one.owner}`).join('; ')}); pueden tocar los mismos archivos`)
  }
  return lines
}

// El comando que suelta una tarea con el id de quien la tomó, pegable desde donde se corrió: la raíz va relativa al
// directorio actual y citada (caso 432). Lo imprimen `release`, cuando el reclamo es tuyo desde otro id, y `context`,
// cuando hay que migrar el de una línea.
function releaseCommand(id, root, slug) {
  return `CAUCE_RUNNER=${shellWord(id)} node tools/ops.js release `
    + `${shellWord(path.relative(process.cwd(), root) || '.')} ${slug}`
}

module.exports = {
  DIR, STALE_DAYS, owner, runner, declare, fromFlag, baseAt, branchOf, taskBranch, activitySince, file, read, content,
  validate, warnings,
  releaseCommand, readMilestones, milestoneContent, validateMilestones, withMachine, withFields,
}
