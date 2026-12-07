'use strict'

// Qué archivos de un plan va a frenar el guard de gobernanza al commitear, contestado antes de construir (caso 383;
// por qué importa saberlo antes, en `autobuild`). La regla es la del guard, no una copia: `governedOf` es la misma
// función, y la aprobación se descuenta del mismo `planning/.ops-approval`.

const fs = require('node:fs')
const path = require('node:path')
const AP = require('../hooks/approval')
const { governedOf } = require('../hooks/governance')
const { realPath, toplevel } = require('../hooks/input')
const { serviceDirs } = require('../core/repos')
const { fail, planningRoot, USAGE } = require('./io')

// El directorio existente más cercano: un archivo que el plan va a crear todavía no está, y su repositorio
// es el de la carpeta que lo va a contener.
function existingDir(target) {
  let current = path.dirname(target)
  while (!fs.existsSync(current) && path.dirname(current) !== current) current = path.dirname(current)
  return current
}

// Un plan escribe sus rutas desde la raíz o desde el servicio de la tarea, y el esquema no dice cuál. Se juzgan
// las dos lecturas y vale cualquiera que sea gobernanza: elegir una perdía en silencio la otra —la raíz para un
// archivo nuevo del primer nivel del servicio, el servicio para uno nuevo bajo `planning/`— y el guard la frenaba
// igual al commitear. Lo que esto cuesta es alguna aprobación de más, y es la dirección segura (revisión del 383).
// La única que se descarta es la que no puede ser: una ruta que ya nombra al servicio no está escrita desde él, y
// leerla así daría `servicio/servicio/…`, una aprobación pedida para un archivo que nunca va a existir.
function readings(file, service) {
  const fromRoot = path.resolve(file)
  if (!service || fromRoot.startsWith(`${path.resolve(service)}${path.sep}`)) return [fromRoot]
  return [fromRoot, path.resolve(service, file)]
}

// La ruta real, también para un archivo que todavía no existe: el repositorio sale real de git, y relativizar una
// ruta con el enlace puesto contra él da una que el índice no nombra.
function real(target) {
  const dir = existingDir(target)
  return path.join(realPath(dir), path.relative(dir, target))
}

// Los guards de archivos que juzgan la ruta sola, preguntados con la edición que haría quien construye (caso
// 650). Son los mismos guards, no una copia, así que descuentan su aprobación y su variable de escape como al
// editar. Quedan afuera los que leen la sesión que edita o el contenido que entra: `workspace-boundary`,
// `plan-first`, `ops-config`, `runtime` y `test-evidence` siguen contestando recién en Build.
const PATH_GUARDS = ['secrets', 'generated', 'migrations', 'integration-snapshot', 'engine']

function guardOf(ops, target) {
  const HOOKS = require('../hooks/run')
  const fields = fs.existsSync(target) ? { old_string: '', new_string: '' } : { content: '' }
  const input = { cwd: ops, tool_name: fields.content === '' ? 'Write' : 'Edit',
    tool_input: { file_path: target, ...fields } }
  const stopped = (name, ask) => {
    try { ask() } catch (error) {
      // Lo que quien construye resuelve solo, cambiando qué edita, lo dice el propio bloqueo; el resto espera.
      if (error && error.blocked) {
        // `approve` es lo que una persona pega en `.ops-approval`; un guard del proyecto no lo lee, y va vacío.
        return { guard: name, reason: String(error.message).split('\n')[0],
          needsPerson: !String(error.message).includes(AP.SELF_FIX),
          approve: name === 'project' ? '' : AP.at(input, target) }
      }
      throw error
    }
    return null
  }
  for (const name of PATH_GUARDS) {
    const found = stopped(name, () => HOOKS.execute(name, input))
    if (found) return found
  }
  // Los `guards.pre-files` que declara el proyecto, por el mismo camino que al editar (caso 428).
  return stopped('project', () => require('../hooks/project-guards')
    .runProjectGuards(['pre-files'], input, HOOKS.hookGroups))
}

function governed(dir, files, cli) {
  const root = planningRoot(dir)
  if (!files.length) return fail('Faltan los archivos. `ops governed <planning-dir> <archivo>...`', USAGE)
  const ops = path.dirname(root)
  const approved = new Set(AP.read(ops))
  const found = []
  const guarded = []
  for (const file of files) {
    const service = cli.value('--service', '')
    const targets = readings(file, service).map(real)
    // Para los guards, además, el servicio donde la instancia lo declara: en un sidecar es un nombre y vive al
    // lado, no bajo la raíz. Y se reporta cada lectura que frena, no la primera: quien construye edita una sola,
    // y aprobar otra no lo destraba (medido con una sesión real en el caso 650). Una ruta que ya nombra al servicio
    // se une sin ese prefijo, por lo mismo que `readings` la descarta.
    const inner = file.startsWith(`${service}/`) ? file.slice(service.length + 1) : file
    const placed = service ? serviceDirs(ops, service).map((one) => real(path.resolve(one, inner))) : []
    for (const target of new Set(placed.length ? [targets[0], ...placed] : targets)) {
      const stop = guardOf(ops, target)
      if (stop) guarded.push({ file, ...stop })
    }
    for (const target of targets) {
      const repo = toplevel(existingDir(target))
      // Se juzga con la ruta del índice y se nombra como el guard la coteja: entera desde la raíz de su
      // repositorio, que es lo que una persona escribe al aprobar (caso 445).
      if (governedOf(ops, repo, [path.relative(repo, target)]).length && !found.includes(target)) found.push(target)
    }
  }
  // El mismo escape que el guard: con la variable puesta no frena nada, así que acá tampoco hay nada pendiente.
  const pending = process.env.OPS_GOVERNANCE_OVERRIDE === '1' ? [] : found.filter((one) => !approved.has(one))
  if (cli.has('--json')) return console.log(JSON.stringify({ governed: found, pending, guarded }))
  for (const one of guarded) {
    console.log(`! un guard de archivos va a frenar ${one.file} (${one.guard}): ${one.reason}`)
  }
  if (!pending.length) return console.log('✓ nada de esto pide aprobación de gobernanza')
  console.log(`! piden aprobación de gobernanza: ${pending.join(', ')}`)
  console.log(`  Una persona las aprueba escribiéndolas en ${path.join(root, AP.APPROVAL)}, una por línea.`)
}

module.exports = { governed }
