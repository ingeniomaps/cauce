'use strict'

// El contraste de la evidencia de una entrada de DONE contra lo que no lo escribió su autor. No es una
// puerta y por eso no vive en `check`: `check` juzga todo DONE, y el registro de gates es rodante —una
// entrada de hace tres meses no tiene con qué cruzarse—. Acá se pregunta por una entrada, que es como
// se cierra una tarea: se escribe la evidencia y se la mira contra el árbol y contra lo que corrió.

const fs = require('node:fs')
const path = require('node:path')
const P = require('../planning/parser')
const CL = require('../planning/claims')
const LN = require('../planning/lines')
const V = require('../planning/view')
const EV = require('../core/evidence')
const R = require('../core/repos')
const { citedCommits } = require('../planning/done-commits')
const { fail, planningRoot, REFUSED, USAGE } = require('./io')

// Qué se buscó en el archivo y qué de lo citado no apareció: sin eso un `encontrado` esconde que la traza
// nombraba dos cosas y estaba una, o que sólo se comprobó el archivo.
function found(trace) {
  const seen = [...trace.names, ...trace.cited, ...trace.code].filter((one) => !trace.absent.includes(one))
  return (seen.length ? `en el archivo: ${seen.join(', ')}` : 'se comprobó sólo el archivo')
    + (trace.absent.length ? `; cita y no aparece: ${trace.absent.join(', ')}` : '')
}

// Los commits de lo cerrado de un hito, con el repositorio donde está cada uno: lo que lee la revisión del hito cuando
// sus tareas se cerraron en corridas distintas (caso 755). Uno que no aparece va con `repo` vacío.
function milestoneCommits(opsDir, entries, milestone) {
  const tasks = entries.filter((entry) => entry.hito === milestone).map((entry) => ({ slug: entry.slug,
    commits: citedCommits(entry.commit).map(({ sha, repo }) => ({ sha, named: repo })) }))
  const items = tasks.flatMap((one) => one.commits.map(({ sha, named }) => ({ sha, repo: named })))
  const found = items.length ? R.commitRepos(opsDir, items) : []
  let at = 0
  return { hito: milestone, tasks: tasks.map((one) => ({ slug: one.slug,
    commits: one.commits.map(({ sha }) => ({ sha, repo: found[at++] ? fs.realpathSync(found[at - 1]) : '' })) })) }
}

// Las secciones «## Evidencia de Build» de un WIP, tal cual y en su orden, o `null` si no hay ninguna. La escribe un
// agente: no se interpreta el JSON, y el título se reconoce aunque venga con otro nivel, en negrita o numerado, porque
// una sección que no se ve se lee igual que una que no está. Dentro de un bloque de código un `## ` es salida pegada.
const TITLE = /^\s{0,3}#{1,6}\s+(?:\d+\.\s+)?[*_]*Evidencia\s+de\s+Build(?![\p{L}\d])/iu
function buildSections(text) {
  const sections = []
  let current = null
  let fence = ''
  for (const line of text.split(/\r?\n/)) {
    if (!fence && TITLE.test(line)) sections.push(current = [])
    else if (!fence && /^##\s/.test(line)) current = null
    else if (current) {
      const [, mark, rest] = /^\s*(`{3,}(?!.*`)|~{3,})(.*)$/.exec(line) || []
      if (mark && !fence) fence = mark
      else if (mark && mark.startsWith(fence) && !rest.trim()) fence = ''
      current.push(line)
    }
  }
  return sections.length ? sections.map((lines) => lines.join('\n').trim()).filter(Boolean).join('\n\n') : null
}

// Lo que dejó quien construyó, para quien revisa (caso 780). El WIP entero puede no entrar en lo que el runner le
// muestra a un agente de la salida de un comando, y esta sección está al final. El WIP es el de quien pregunta, y se
// resuelve igual que en `context`.
function buildEvidence(root, cli) {
  if (cli.has('--task') || cli.has('--hito')) {
    return fail('--build no va con --task ni --hito: lee el WIP en curso, y ésas, lo cerrado', USAGE)
  }
  const asked = LN.sessionLine(root, cli.value('--line'))
  if (asked.error) return fail(asked.error, USAGE)
  const runner = CL.runner(asked.id, path.join(root, '..'))
  const wip = P.readWip(root, runner)
  const file = `wip/${P.wipName(runner)}.md`
  if (!wip) return fail(`${file} no existe, no se puede leer o no tiene ninguna tarea en curso`, REFUSED)
  const text = buildSections(fs.readFileSync(path.join(root, file), 'utf8'))
  if (text === '') return fail(`${file}: «## Evidencia de Build» está vacía, o la corta otro título`, REFUSED)
  if (cli.has('--json')) return console.log(JSON.stringify({ found: text !== null, task: wip.task, text: text || '' }))
  return console.log(text === null ? `${file} no tiene la sección «## Evidencia de Build»` : text)
}

function evidence(dir, cli) {
  const root = planningRoot(dir)
  if (cli.has('--build')) return buildEvidence(root, cli)
  if (cli.has('--line')) return fail('--line va sólo con --build: lo cerrado no es de una línea', USAGE)
  const opsDir = path.join(root, '..')
  // Con el árbol de tareas, lo cerrado está en su `done/` (caso 644): la misma vista que leen `context` y `check`.
  const entries = V.done(V.of(root)).entries
  const milestone = cli.value('--hito')
  if (milestone) {
    const listed = milestoneCommits(opsDir, entries, milestone)
    if (cli.has('--json')) return console.log(JSON.stringify(listed))
    if (!listed.tasks.length) return console.log(`HITO   ${milestone}: ninguna tarea cerrada lo nombra en done/`)
    for (const one of listed.tasks) {
      console.log(`${one.slug}  ${one.commits.map(({ sha, repo }) => `${sha} ${repo || '(no está acá)'}`).join('; ')
        || '(sin commit)'}`)
    }
    return undefined
  }
  const slug = cli.value('--task')
  // Sin `--task`, la más reciente, y la decide `fecha:` — por qué ese campo existe lo dice el contrato.
  const latest = [...entries].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')).pop()
  const entry = slug ? entries.find((one) => one.slug === slug) : latest
  if (!entry && slug) return fail(`DONE no tiene la entrada ${slug}`, USAGE)
  if (!entry) return fail('DONE no tiene ninguna entrada', REFUSED)

  let config = {}
  try { config = JSON.parse(fs.readFileSync(path.join(opsDir, 'ops.config.json'), 'utf8')) } catch { /* sin raíces */ }
  const roots = (Array.isArray(config.workspaceRoots) ? config.workspaceRoots : [])
    .filter((workspace) => workspace && workspace.path)
    .map((workspace) => path.resolve(opsDir, workspace.path))
    .filter((one) => fs.existsSync(one))
  const stats = {}
  const traces = EV.contrastCommits(entry.tests, EV.contrast(entry.tests, roots, [path.resolve(root)], stats),
    R.commitSources(opsDir, citedCommits(entry.commit), [fs.realpathSync(path.resolve(root))], stats))
  const runs = EV.runs(opsDir)
  const report = { task: entry.slug, epic: entry.epic, traces, runs, skipped: stats.skipped }
  if (cli.has('--json')) return console.log(JSON.stringify(report))

  console.log(`TAREA  ${entry.slug}${entry.epic ? ` (epic: ${entry.epic})` : ''}`)
  if (!traces.length) console.log('TESTS  (la entrada no rastrea ningún criterio)')
  for (const trace of traces) {
    const note = trace.verdict === 'inbuscable'
      ? (roots.length ? 'describe la prueba en vez de nombrarla' : 'el proyecto no declara raíces de código')
      : trace.verdict === 'parcial' ? `el archivo existe; no aparece en él: ${trace.missing.join(', ')}`
        : trace.verdict === 'encontrado' && trace.files?.length ? found(trace) : ''
    // De dónde salió, en todo veredicto que no vio el disco: sin eso, «el archivo existe» se lee como en disco.
    const origin = trace.commit ? ` (en el commit ${trace.commit}, no en disco)` : ''
    console.log(`  ${trace.criterion} → ${trace.artifact}  [${trace.verdict}]${note ? ` — ${note}` : ''}${origin}`)
  }
  if (!runs.length) console.log('GATES  (sin corridas registradas; `verify` todavía no corrió acá)')
  else console.log(`GATES  ${runs.length === 1 ? 'la última corrida' : `las últimas ${runs.length} corridas`} `
    + 'de `verify` en esta instancia:')
  for (const run of runs) console.log(`GATES  ${run.at}  ${run.gate} (exit ${run.status})`)
  const last = EV.lastBefore(runs, entry.fecha)
  if (last) {
    console.log(`GATES  todas son anteriores al cierre de esta tarea: la más reciente es del ${last} y la `
      + `tarea se cerró el ${entry.fecha}. Si la puerta de su commit no fue \`verify\`, acá no figura.`)
  }
  const { binary, large } = stats.skipped
  if (binary + large) {
    console.log(`LEÍDO  ${binary + large} archivo(s) no se leyeron: ${binary} binario(s) y ${large} de más de 5 MB. `
      + 'Lo que una traza cite sólo ahí no se encuentra.')
  }
  // Un contraste que no dice qué no puede ver se lee como si lo hubiera visto todo.
  console.log('Este contraste dice si el artefacto existe y qué corrió `verify` en esta instancia: el registro '
    + 'no dice de qué tarea ni de qué repositorio fue cada corrida. No dice que la prueba nombrada haya '
    + 'corrido: eso depende del runner, y varios no la nombran al pasar.')
}

module.exports = { evidence }
