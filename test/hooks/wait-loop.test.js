'use strict'

// El bucle que espera con `pgrep -f` (caso 649): qué formas frena y cuáles sí terminan.

const test = require('node:test')
const assert = require('node:assert/strict')
const { blocked } = require('../support/hooks-harness')
const { execute } = require('../../engine/hooks/run')

const run = (command) => ({ cwd: process.cwd(), tool_input: { command } })

test('frena el bucle cuya condición llama a pgrep por la línea de comando entera', () => {
  for (const command of [
    'until ! pgrep -f "npm run ci" >/dev/null; do sleep 5; done',
    'while pgrep -f "node --test"; do sleep 2; done; echo listo',
    'npm run ci & until ! pgrep --full jest; do sleep 1; done',
    'cd repo && while pgrep -lf autobuild >/dev/null\ndo sleep 10\ndone',
    'if true; then until ! pgrep -af eval; do sleep 3; done; fi',
  ]) blocked('wait-loop', run(command), /se encuentra a sí mismo/)
})

test('deja pasar la espera que termina y el texto que sólo nombra el bucle', () => {
  for (const command of [
    'while kill -0 4321 2>/dev/null; do sleep 20; done',
    'until ! pgrep jest >/dev/null; do sleep 5; done',
    'until ! pgrep -f "[n]pm run ci" >/dev/null; do sleep 5; done',
    'until ! pgrep -f "^node --test" >/dev/null; do sleep 5; done',
    'while pgrep -xf "npm run ci" >/dev/null; do sleep 5; done',
    'while pgrep -f "$PATTERN" >/dev/null; do sleep 5; done',
    'pgrep -f "npm run ci"',
    'grep -rn "until ! pgrep -f" docs/',
    'echo "no esperes con until ! pgrep -f x >/dev/null; do sleep 1; done"',
    'while read -r line; do echo "$line"; done < lista.txt; pgrep -f servidor',
    'until curl -sf localhost:3000/health; do sleep 1; done',
  ]) assert.doesNotThrow(() => execute('wait-loop', run(command)), command)
})
