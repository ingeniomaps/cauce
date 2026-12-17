'use strict'

// Quién espera una tarea, buscado en todo el árbol de tareas y no en la vista de quien pregunta (caso 593; plan de
// equipos grandes, sección 8): los hitos de `people/*`, `teams/*` y `global/`, sin `archive/`. Lo leen `ops done`,
// para saber si un cierre sale en el momento y, con `--reviewer`, para cerrar la tarea de otra persona (caso 601); y
// `ops context`, para decir a quién preguntar. Sin árbol montado no hay nada que leer.

const fs = require('node:fs')
const path = require('node:path')
const BK = require('./backlog')
const C = require('./claims')
const PE = require('./people')

const isDir = (file) => { try { return fs.lstatSync(file).isDirectory() } catch { return false } }
// Una carpeta se lee sólo si es real en cada nivel, `backlog/` incluida: debajo de un symlink se leería lo de afuera
// del árbol. Un archivo de hito que sea él mismo un symlink se lee igual.
const real = (dir, rel) => rel.split('/').every((_, i, parts) => isDir(path.join(dir, ...parts.slice(0, i + 1))))
const linked = (file) => { try { return fs.lstatSync(file).isSymbolicLink() } catch { return false } }

function folders(dir, parent) {
  if (!real(dir, parent)) return []
  try {
    return fs.readdirSync(path.join(dir, parent), { withFileTypes: true }).filter((one) => one.isDirectory())
      .map((one) => `${parent}/${one.name}`)
  } catch { return [] }
}

// Cada tarea del árbol con el dueño de su hito: la persona de la carpeta en uno personal, quien lo reclamó en uno
// compartido, o '' si no lo reclamó nadie. `task` es la tarea como la lee la cola, para quien la cierra revisándola.
function treeTasks(view) {
  if (!view.tree || !view.tree.mounted) return []
  const { dir } = view.tree
  const held = new Map(C.readMilestones(dir).map((one) => [one.milestone, one.owner]))
  const scopes = [...folders(dir, 'people'), ...folders(dir, 'teams'), PE.GLOBAL]
    .filter((scope) => real(dir, scope) && !linked(path.join(dir, scope, 'backlog')))
  return scopes.flatMap((scope) => {
    const person = scope.startsWith('people/') ? scope.slice('people/'.length) : ''
    return BK.readBacklog(path.join(dir, scope)).flatMap((milestone) => {
      const id = path.basename(milestone.file, '.md')
      const owner = person || held.get(id) || ''
      // `hito` es el del encabezado, el que escribe `done` en su entrada; `milestone`, el del archivo (caso 755).
      return milestone.tasks.map((task) => ({ slug: task.slug, depends: task.depends || [], scope, milestone: id,
        hito: milestone.slug, owner, task }))
    })
  })
}

// Las tareas abiertas que esperan a `slug` y son de otra persona. Una de un hito compartido sin reclamar no es de
// nadie todavía, y no cuenta (decisión 1 del caso).
const waitersOf = (tasks, slug, me, done) => tasks.filter((one) => one.depends.includes(slug) && !done.has(one.slug)
  && one.owner && one.owner !== me)

const ownerOf = (tasks, slug) => (tasks.find((one) => one.slug === slug) || { owner: '' }).owner

module.exports = { treeTasks, waitersOf, ownerOf }
