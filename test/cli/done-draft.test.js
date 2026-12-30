'use strict'

// Caso 781: el cierre pide al motor dónde escribir sus campos, así que no necesita otro permiso que `node`.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

test('ops done --draft da una ruta nueva en cada llamada, sin escribir ni cerrar nada', (t) => {
  const target = path.join(tempRoot('cauce-done-draft-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const before = fs.readdirSync(planning, { recursive: true }).sort()
  const paths = [1, 2].map(() => {
    const asked = run(['done', planning, 'alta', '--draft'])
    assert.equal(asked.status, 0, asked.stderr)
    const file = asked.stdout.trimEnd()
    // Sin el prefijo del motor no se borra: la ruta la dice el comando que se está probando.
    assert.match(path.basename(path.dirname(file)), /^cauce-done-\w+$/)
    assert.equal(path.dirname(path.dirname(file)), os.tmpdir())
    t.after(() => fs.rmdirSync(path.dirname(file)))
    return file
  })
  assert.notEqual(path.dirname(paths[0]), path.dirname(paths[1]), 'dos corridas nunca comparten el directorio')
  for (const file of paths) {
    assert.deepEqual(fs.readdirSync(path.dirname(file)), [], 'el archivo lo escribe quien cierra')
  }
  assert.deepEqual(fs.readdirSync(planning, { recursive: true }).sort(), before)

  assert.equal(run(['done', planning, '--draft']).status, 2, 'sin tarea no hay cierre')
  const both = run(['done', planning, 'alta', '--draft', '--fields', 'x'])
  assert.equal(both.status, 2)
  assert.match(both.stderr, /van en dos llamadas/)
})
