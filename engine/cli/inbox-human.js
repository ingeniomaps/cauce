'use strict'

// Los dos listados de lo que espera a una persona: el INBOX, para quien promueve, y las acciones humanas. Leen la
// vista (caso 623): sin la clave `tasks` dicen lo de siempre, byte por byte; con ella suman los alcances del árbol, y
// cada fila dice de cuál salió.

const V = require('../planning/view')
const HA = require('../planning/human-actions')
const { planningRoot } = require('./io')

// Con la clave puesta y el árbol sin leer —sin montar, sin registro, la persona fuera de él— lo listado es sólo ops,
// y un «está vacío» por stdout sería falso. Por eso lo dice stderr, junto con lo que impidió leerlo.
function warnUnread(view) {
  const errors = V.errors(view)
  for (const one of errors) console.error(`! ${one}`)
  if (errors.length) console.error('! sólo se leyó ops: lo del árbol no está en esta lista')
}

// Las rutas del árbol son relativas a su raíz, y quien promueve o resuelve tiene que poder abrirlas: se nombra una vez.
const treeRoot = (view) => (view.tree && view.tree.me ? view.tree.dir : '')
const rootLine = (view) => `\nLas rutas que no son de ops son relativas a la raíz del árbol, ${treeRoot(view)}`

// El INBOX entero, para quien promueve: desde el caso 216 vive en `INBOX.md` y en una carpeta por sección,
// y leerlo a mano pierde la sección y el archivo que hay que borrar después.
function inbox(dir, cli) {
  const view = V.of(planningRoot(dir))
  warnUnread(view)
  const { entries, skipped } = V.inboxSections(view)
  if (cli.has('--json')) {
    return console.log(JSON.stringify({ ...entries, skipped, ...(treeRoot(view) ? { tree: treeRoot(view) } : {}) }))
  }
  const all = Object.values(entries).flat()
  if (!all.length && !skipped) return console.log('= el INBOX está vacío')
  for (const [section, found] of Object.entries(entries)) {
    console.log(`${section[0].toUpperCase()}${section.slice(1)} (${found.length})`)
    for (const one of found) console.log(`  - ${one.text}\n    ${one.file}${one.scope ? ` (${one.scope})` : ''}`)
  }
  if (skipped) console.log(`\n${skipped} sin contar: falta el nombre en **negrita**`)
  if (treeRoot(view)) console.log(rootLine(view))
}

// La tabla entera, de sus dos fuentes y de cada alcance de la vista. Las pendientes primero, que es lo que alguien
// viene a buscar. El `--json` sigue siendo una lista: un campo más la rompería para quien ya la lee.
function human(dir, cli) {
  const view = V.of(planningRoot(dir))
  warnUnread(view)
  const listed = V.human(view).sort((one, other) => one.resolved - other.resolved)
    .map((row) => ({ task: row.task, state: row.state, origin: row.origin, action: row.action,
      file: V.shownFile(view, row, row.file || 'HUMAN_ACTIONS.md'), ...(view.tree ? { scope: row.scope } : {}) }))
  if (cli.has('--json')) return console.log(JSON.stringify(listed))
  if (!listed.length) return console.log('= no hay acciones humanas registradas')
  const extra = (cell) => (view.tree ? ` ${cell} |` : '')
  console.log(`| Tarea | Estado | Origen | Acción concreta y condición de desbloqueo | Dónde |${extra('Alcance')}`)
  console.log(`|---|---|---|---|---|${view.tree ? '---|' : ''}`)
  for (const row of listed) console.log(`${HA.asRow(row)} ${row.file} |${extra(row.scope)}`)
  if (treeRoot(view)) console.log(rootLine(view))
}

module.exports = { inbox, human }
