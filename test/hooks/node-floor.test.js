'use strict'

// El piso de Node también en los guards, que arrancan por `engine/hooks/run.js` sin pasar por el CLI.

const { tempRoot } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const RUN = path.resolve(__dirname, '..', '..', 'engine', 'hooks', 'run.js')
const HARMLESS = JSON.stringify({ tool_input: { command: 'ls' } })

// Como en la prueba del CLI: la versión se pone antes de que cargue el motor, porque ningún runner trae un Node viejo.
// `stops` es lo que `run-hook.sh` le pasa en CAUCE_HOOK_STOPS; sin la variable, el guard se corrió sin el shim.
function guardAs(version, stops) {
  const preload = path.join(tempRoot('cauce-guard-floor-'), 'version.js')
  fs.writeFileSync(preload, `Object.defineProperty(process, 'version', { value: ${JSON.stringify(version)} })\n`)
  const env = { ...process.env }
  delete env.CAUCE_HOOK_STOPS
  delete env.CLAUDE_PROJECT_DIR
  if (stops !== undefined) env.CAUCE_HOOK_STOPS = stops
  return spawnSync(process.execPath, ['--require', preload, RUN, 'git-add'],
    { input: HARMLESS, encoding: 'utf8', env })
}

test('un guard que frena, con un Node debajo del piso, bloquea nombrando las dos versiones', () => {
  for (const stops of ['1', undefined]) {
    const done = guardAs('v22.16.0', stops)
    assert.equal(done.status, 2, `un guard que frena sale con 2 (CAUCE_HOOK_STOPS=${stops}): ${done.stderr}`)
    assert.match(done.stderr, /^BLOQUEADO \[git-add\]: Cauce necesita Node \d+ o más, y este es v22\.16\.0\./m)
  }
})

// Lo que no puede frenar por un defecto propio avisa y sigue, igual que cuando no hay Node (`run-hook.sh`).
test('lo que no puede frenar avisa y sale con 1', () => {
  const done = guardAs('v22.16.0', '0')
  assert.equal(done.status, 1, done.stderr)
  assert.match(done.stderr, /^Aviso \[git-add\]: Cauce necesita Node/m)
})

test('con el Node que corre esta suite el guard decide como siempre', () => {
  const done = guardAs(process.version, '1')
  assert.equal(done.status, 0, done.stderr)
  assert.doesNotMatch(done.stderr, /Cauce necesita Node/)
})
