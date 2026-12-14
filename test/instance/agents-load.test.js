'use strict'

// Qué lleva el `AGENTS.md` del molde, que cada runner de cada instancia carga entero en cada agente, y qué se abre
// sólo cuando hace falta (caso 704). Lo que sirve a una sola clase de tarea vive en un documento que `upgrade`
// mantiene, y `AGENTS.md` lo nombra con la sección donde está.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const O = require('../../engine/core/ownership')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')
const read = (file) => fs.readFileSync(path.join(TEMPLATE, file), 'utf8')

// Cada bloque que salió: una marca que sólo él tenía, adónde fue y el título con que `AGENTS.md` lo nombra.
const MOVED = [
  { what: 'cómo se destraba un guard',
    marks: ['| `OPS_GOVERNANCE_OVERRIDE=1` |', '**Sin chat, la salida de todos ellos',
      '| SQL destructivo en una migración |', 'escribe en ese archivo `read <ruta>`'],
    to: 'planning/OPERATING.md', heading: '## Cuando un guard te frena con razón' },
  { what: 'el aprendizaje de los cargos propios', marks: ['cauce-learning.yml', 'learning/AUTOMATION.md'],
    to: 'organization/roles/README.md', heading: '## El aprendizaje de tus cargos propios' },
  { what: 'la publicación y la rama viva', marks: ['git remote set-head origin', '`runner.commitToLiveBranch: true`'],
    to: 'planning/delivery/branches.md', heading: '## Publicar y la rama viva' },
]

test('lo que sirve a una sola clase de tarea ya no se carga con AGENTS.md', () => {
  const agents = read('AGENTS.md')
  const left = MOVED.flatMap(({ what, marks }) => marks.filter((mark) => agents.includes(mark))
    .map((mark) => `${what}: ${mark}`))
  assert.deepEqual(left, [], 'AGENTS.md todavía trae lo que se movió')
})

test('cada bloque que salió de AGENTS.md está en su documento, y AGENTS.md lo nombra con su sección', () => {
  const agents = read('AGENTS.md')
  for (const { what, marks, to, heading } of MOVED) {
    const target = read(to)
    for (const mark of marks) assert.ok(target.includes(mark), `${what}: ${to} no trae «${mark}»`)
    assert.ok(target.split('\n').includes(heading), `${what}: ${to} no tiene la sección ${heading}`)
    assert.ok(agents.includes(`\`${to}\``), `${what}: AGENTS.md no nombra ${to}`)
    assert.ok(agents.includes(`«${heading.replace(/^#+ /, '')}»`), `${what}: AGENTS.md no nombra la sección`)
  }
})

// Un documento que `upgrade` no reemplaza se queda en la versión del día que se instaló: lo movido llegaría a las
// instancias nuevas y nunca a las que ya existen.
test('los documentos que reciben lo movido los reemplaza upgrade', () => {
  for (const { to } of MOVED) assert.ok(O.SYSTEM_FILES.includes(to), `${to} no está en SYSTEM_FILES`)
})

// Lo que la sesión necesita antes del bloqueo y no después: sin esto pediría confirmación por lo que la persona
// acaba de pedir.
test('AGENTS.md sigue diciendo que lo pedido en el chat no se frena', () => {
  const agents = read('AGENTS.md')
  assert.match(agents, /lo que pediste vos en el chat no se frena/)
  assert.match(agents, /no le llega a un subagente/)
})
