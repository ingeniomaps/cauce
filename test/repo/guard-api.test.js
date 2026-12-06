'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..', '..')
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')

// Caso 575: lo que el encabezado de `project-guards.js` ofrece a un guard del proyecto es API, y un rename que lo deje
// nombrando algo que el motor ya no exporta rompería a las instancias sin que nada lo diga.
test('las funciones que el contrato de los guards del proyecto nombra existen', () => {
  const header = read('engine/hooks/project-guards.js').split('\nconst ')[0]
  const named = [...header.matchAll(/`(chat|approval)\.(\w+)\(/g)].map(([, module, name]) => ({ module, name }))
  assert.ok(named.length >= 3, `el encabezado nombra ${named.length} funciones`)
  for (const { module, name } of named) {
    const loaded = require(path.join(ROOT, 'engine', 'hooks', `${module}.js`))
    assert.equal(typeof loaded[name], 'function', `${module}.${name}`)
  }
  assert.equal(typeof require(path.join(ROOT, 'engine', 'hooks', 'confirm.js')).native, 'function')
})

test('AGENTS.md remite a esa API desde donde explica cómo agregar un guard', () => {
  const item = read('template/AGENTS.md').split('- **Agregar un guard propio**')[1].split('\n- ')[0]
  assert.match(item, /`said\(\)`/)
  assert.match(item, /engine\/hooks\/project-guards\.js/)
})

// El patrón que el encabezado enseña es el que corre `test/hooks/project-guard-api.test.js`: si uno cambia sin el
// otro, el texto vuelve a prometer una aprobación que nadie probó.
test('el encabezado enseña a frenar como lo hace el guard que se prueba', () => {
  const header = read('engine/hooks/project-guards.js').split('\nconst ')[0]
  const guard = read('test/hooks/project-guard-api.test.js')
  assert.match(header, /`chat\.unauthorizedNow\(input, items\)`[^]*sale en 0 si[\s/]*viene vacío/)
  assert.match(header, /`approval\.HOW\(null, items, input, \[\], \{ turn: true, unpasteable: '<por qué>' \}\)`/)
  assert.match(guard, /if \(!C\.unauthorizedNow\(input, \['ls'\]\)\.length\) process\.exit\(0\)/)
  assert.match(guard, /A\.HOW\(null, \['ls'\], input, \[\], \{ turn: true, unpasteable: /)
})
