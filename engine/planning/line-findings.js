'use strict'

// Los errores de `check` repartidos por línea de trabajo, para el fin de turno de una sesión (caso 730; por qué, en
// `template/planning/delivery/teamwork.md`). Lo de la línea de la sesión, y lo que no tiene dueño legible, frena; lo
// de otra línea sale como un aviso por línea, como `tree-check.js` hace con lo de otra persona. La sesión principal es
// la que no lleva línea.
//
// El dueño sale de lo escrito: el `line:` del hito de una tarea, y para una épica sus hitos de `## Hitos` y los de la
// cola que la citan. Un error se atribuye por su forma; el que no se reconoce no tiene dueño y frena.

const FORMS = [
  [/^roadmap\/(\S+?):/, 'epic'],
  [/^BACKLOG (\S+?):/, 'task'],
  [/^(\S+?): está en BACKLOG y DONE$/, 'task'],
  [/^(backlog\/\S+?\.md)[:\s]/, 'file'],
]

// Las líneas de cada cosa que un error puede nombrar. '' es la principal: un hito sin `line:`.
function owners({ epics, milestones }) {
  const task = new Map()
  const file = new Map()
  const epic = new Map()
  const add = (map, key, line) => map.set(key, new Set([...(map.get(key) || []), line]))
  // Una tarea repetida en hitos de dos líneas es de las dos, como una épica.
  for (const one of milestones) {
    add(file, one.file, one.line || '')
    for (const each of one.tasks) {
      add(task, each.slug, one.line || '')
      if (each.epic) add(epic, each.epic, one.line || '')
    }
  }
  for (const one of epics) {
    for (const planned of one.milestones || []) add(epic, one.num, planned.line || '')
  }
  const byFile = new Map(epics.map((one) => [one.file, epic.get(one.num) || new Set()]))
  return { task, file, epic: byFile }
}

// Las líneas dueñas de un error, o null si no tiene dueño legible.
function linesOf(error, known) {
  for (const [form, kind] of FORMS) {
    const hit = String(error).match(form)
    if (!hit) continue
    return known[kind].get(hit[1]) || null
  }
  return null
}

// Lo que frena a la sesión de `line` ('' es la principal) y un aviso por cada otra línea, con su primer error y el
// conteo. Una épica de varias líneas es de cada una: frena a cualquiera de ellas. Una línea que no está en `declared`
// no tiene sesión que la arregle —un `line: A` mal escrito, una que ya se retiró—, así que eso frena a todas.
function split(errors, { epics, milestones, line, declared }) {
  const known = owners({ epics, milestones })
  const real = (one) => one === '' || Object.hasOwn(declared, one)
  const mine = []
  const others = new Map()
  for (const error of errors) {
    const lines = linesOf(error, known)
    if (!lines || !lines.size || lines.has(line) || ![...lines].every(real)) { mine.push(error); continue }
    const owner = [...lines].sort().join(', ')
    others.set(owner, [...(others.get(owner) || []), error])
  }
  const warnings = [...others].sort(([a], [b]) => a.localeCompare(b)).map(([owner, items]) => {
    const name = owner.split(', ').map((one) => (one ? `la línea ${one}` : 'la principal')).join(' y ')
    const more = items.length > 1 ? ` (y ${items.length - 1} más)` : ''
    return `de ${name}, frena sólo a su sesión: ${items[0]}${more}`
  })
  return { errors: mine, warnings }
}

module.exports = {
  split, owners,
}
