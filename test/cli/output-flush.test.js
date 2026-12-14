'use strict'

// La salida del CLI llega entera a quien la lee por un pipe, también cuando lee más lento de lo que se escribe.

const { spawn } = require('node:child_process')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tempRoot } = require('../support/environment')

const CLI = path.resolve(__dirname, '..', '..', 'engine', 'cli', 'ops.js')

// Lee stderr recién después de `wait` ms: es el lector cargado que en macOS se quedaba sin el final.
const slowRead = (args, wait) => new Promise((resolve) => {
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const child = spawn(process.execPath, [CLI, ...args], { env, stdio: ['ignore', 'ignore', 'pipe'] })
  let err = ''
  child.stderr.pause()
  setTimeout(() => {
    child.stderr.on('data', (chunk) => { err += chunk })
    child.stderr.resume()
  }, wait)
  child.on('close', (code) => resolve({ code, err }))
})

test('check que termina con errores entrega todos sus ✗ y el resumen a un lector lento', async () => {
  const planning = path.join(tempRoot('cauce-flush-'), 'planning')
  fs.cpSync(path.resolve(__dirname, '..', '..', 'template', 'planning'), planning, { recursive: true })
  const tasks = Array.from({ length: 3000 }, (_, i) =>
    `- [ ] **tarea-${i}** [lite] — Algo. _Aceptación: Por definir._ (service: api)`)
  fs.writeFileSync(path.join(planning, 'BACKLOG.md'),
    `# Backlog promovido\n\n## Hito alta — Alta de cuenta\n\n${tasks.join('\n')}\n`)
  // Mutación: sacar `blockingOutput()` de ops.js y en macOS llegan 0 bytes: process.exit descarta la cola del pipe.
  const { code, err } = await slowRead(['check', planning], 500)
  assert.equal(code, 1)
  assert.match(err, /\d+ error\(es\), \d+ advertencia\(s\)\s*$/)
  assert.ok(err.split('\n').filter((line) => line.startsWith('✗')).length >= 3000)
})
