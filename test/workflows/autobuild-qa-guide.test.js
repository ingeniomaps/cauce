'use strict'

// Caso 670. El QA de autobuild corre sin una persona al lado, y `QA.md` es lo que dice cómo se prueba una entrega:
// el pedido lo nombra, y el cierre no pierde el tipo de evidencia de cada criterio ni lo preexistente.

const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const assert = require('node:assert/strict')
const { ranToEnd, runFlow } = require('../support/autobuild-harness')

const promptOf = (prompts, label) => prompts.filter((one) => one.key.endsWith(`|${label}`))
  .map((one) => one.prompt).join('\n')

test('QA lee QA.md y el cierre conserva el tipo de cada criterio', async () => {
  const { result, prompts } = await runFlow()
  ranToEnd(result)
  const qa = promptOf(prompts, 'qa')
  assert.match(qa, /Antes de probar, leé \S*planning\/QA\.md, si existe, y aplicá sus pasos «/)
  assert.match(qa, /«Comprobar que el cambio está ahí» no aplica: se prueba sobre este árbol, que ya trae el cambio/)
  assert.match(qa, /No escribas en el WIP ni en el INBOX/)
  assert.match(qa, /el tipo de evidencia, elegido antes de generarla/)
  assert.match(qa, /marcado \[supuesto: …\]/)
  assert.match(qa, /el comando y la salida que lo prueba, sin recortar lo que el criterio afirma/)
  assert.match(qa, /Un criterio de esta aceptación que no se cumple hace fallar el QA aunque ya fallara antes/)
  assert.match(qa, /Otra cosa que falle igual sin el cambio va en evidence como preexistente y no hace fallar el QA/)
  assert.match(qa, /se corre sin el cambio en una copia desechable, sin tocar donde está la entrega/)
  assert.match(promptOf(prompts, 'done'),
    /En qa se conservan el tipo de evidencia de cada criterio, lo preexistente y cada \[supuesto: …\] tal cual/)
})

// Los títulos salen del pedido armado: si `QA.md` cambia uno, el pedido nombraría un paso que no existe.
test('cada paso que el pedido de QA nombra es un paso de QA.md', async () => {
  const guide = fs.readFileSync(path.join(__dirname, '..', '..', 'template', 'planning', 'QA.md'), 'utf8')
  const { prompts } = await runFlow()
  // Sólo el tramo de los pasos: la aceptación o el nombre de la tarea pueden traer sus propias «».
  const steps = /QA\.md, si existe, y aplicá sus pasos (.*?)\. «Comprobar/
  const listed = (promptOf(prompts, 'qa').match(steps) || [])[1] || ''
  const named = [...listed.matchAll(/«([^»]+)»/g)].map((one) => one[1])
  assert.ok(named.length >= 7, `nombra los pasos: ${named}`)
  for (const title of named) {
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    assert.match(guide, new RegExp(`^\\d+\\. \\*\\*${escaped}`, 'm'), `«${title}» es un paso de QA.md`)
  }
})
