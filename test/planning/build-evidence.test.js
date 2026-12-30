'use strict'

// `ops evidence --build` entrega la evidencia que dejó quien construyó, sola, sin el resto del WIP (caso 780).

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const EVIDENCE = { redFirst: [{ id: 'r1', test: 'TestAlta', failure: 'want 409, got 201' }],
  discovered: [{ kind: 'note', detail: 'el alta usa ## y `comillas`' }] }
const BLOCK = `\`\`\`json\n${JSON.stringify(EVIDENCE)}\n\`\`\``
const HEAD = '---\ntask: alta\nphase: Review\n---\n\n## Plan aprobado\n1. [x] Hacer el alta\n'

function bench(prefix) {
  const planning = path.join(tempRoot(prefix), 'demo-ops', 'planning')
  fs.mkdirSync(path.join(planning, 'wip'), { recursive: true })
  fs.writeFileSync(path.join(planning, 'BACKLOG.md'), '# Backlog\n')
  const write = (name, text) => fs.writeFileSync(path.join(planning, 'wip', `${name}.md`), text)
  const ask = (...flags) => run(['evidence', planning, '--build', '--json', '--runner-id', 'ana', ...flags])
  return { planning, write, ask }
}
const answer = (result) => {
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

test('entrega sólo la evidencia de un WIP que no entra en una salida de Bash', () => {
  const { write, ask, planning } = bench('cauce-build-evidence-')
  const filler = '- Decisión: el módulo vecino queda igual que antes.\n'.repeat(900)
  write('ana', `${HEAD}\n## Decisiones tomadas\n${filler}\n## Evidencia de Build\n${BLOCK}\n`)
  const result = ask()
  const seen = answer(result)
  assert.equal(seen.found, true)
  assert.equal(seen.task, 'alta')
  assert.equal(seen.text, BLOCK)
  assert.ok(result.stdout.length < 1000, `salieron ${result.stdout.length} caracteres`)

  const plain = run(['evidence', planning, '--build', '--runner-id', 'ana'])
  assert.equal(plain.status, 0, plain.stderr)
  assert.equal(plain.stdout.trim(), BLOCK)
})

test('la sección la escribe un agente: repetida, sin bloque o seguida de los bloqueos, sale entera', () => {
  const { write, ask } = bench('cauce-build-evidence-forms-')
  write('ana', `${HEAD}\n## Evidencia de Build\n${BLOCK}\n\n## Bloqueos\n- no distingue mayúsculas\n`)
  assert.equal(answer(ask()).text, BLOCK, 'arrastró los bloqueos')
  write('ana', `${HEAD}\n## Evidencia de Build (segunda entrega)\r\n${JSON.stringify(EVIDENCE)}\r\n`)
  assert.equal(answer(ask()).text, JSON.stringify(EVIDENCE))
  write('ana', `${HEAD}\n## Evidencia de Build\nprimera\n\n## Bloqueos\n- x\n\n## Evidencia de Build\nsegunda\n`)
  assert.equal(answer(ask()).text, 'primera\n\nsegunda')
})

test('la salida que un fallo trae pegada no corta la evidencia donde tiene un título', () => {
  const { write, ask } = bench('cauce-build-evidence-fence-')
  const block = '```\nFAIL\n## Expected\n409\n```'
  write('ana', `${HEAD}\n## Evidencia de Build\n${block}\n\n## Bloqueos\n- x\n`)
  assert.equal(answer(ask()).text, block)
  // Un bloque con otro adentro, y uno con `~~~`: cerrarlos antes de tiempo perdía el JSON que sigue.
  for (const outer of ['````', '~~~']) {
    const nested = `${outer}\n\`\`\`\n## Expected\n\`\`\`\n## Actual\n${outer}\n${BLOCK}`
    write('ana', `${HEAD}\n## Evidencia de Build\n${nested}\n\n## Bloqueos\n- x\n`)
    assert.equal(answer(ask()).text, nested)
  }
  // Abierto y cerrado en la misma línea no es un bloque.
  const inline = `\`\`\`${JSON.stringify(EVIDENCE.redFirst)}\`\`\``
  write('ana', `${HEAD}\n## Evidencia de Build\n${inline}\n\n## Bloqueos\n- x\n`)
  assert.equal(answer(ask()).text, inline)
})

test('un título apenas distinto se reconoce, y uno de otra cosa no', () => {
  const { write, ask } = bench('cauce-build-evidence-title-')
  for (const title of ['## Evidencia de Build:', '## **Evidencia de Build**', '### Evidencia de Build',
    '# Evidencia de Build', '## 5. Evidencia de Build', ' ##  Evidencia  de Build']) {
    write('ana', `${HEAD}\n${title}\n${BLOCK}\n`)
    assert.equal(answer(ask()).text, BLOCK, title)
  }
  write('ana', `${HEAD}\n## Evidencia de Buildx\n${BLOCK}\n`)
  assert.equal(answer(ask()).found, false)
})

test('sin sección lo dice y sale bien; sin WIP propio, sale con error', () => {
  const { write, ask, planning } = bench('cauce-build-evidence-none-')
  write('ana', HEAD)
  assert.deepEqual(answer(ask()), { found: false, task: 'alta', text: '' })
  const plain = run(['evidence', planning, '--build', '--runner-id', 'ana'])
  assert.match(plain.stdout, /no tiene la sección/)

  fs.rmSync(path.join(planning, 'wip', 'ana.md'))
  write('beto', `${HEAD}\n## Evidencia de Build\n${BLOCK}\n`)
  const missing = ask()
  assert.notEqual(missing.status, 0)
  assert.match(missing.stderr, /wip\/ana\.md/)
  assert.equal(missing.stdout, '')
})

test('una sección que quedó vacía no se da por leída', () => {
  const { write, ask } = bench('cauce-build-evidence-empty-')
  for (const body of ['', `## redFirst\n${BLOCK}\n`]) {
    write('ana', `${HEAD}\n## Evidencia de Build\n${body}`)
    const result = ask()
    assert.equal(result.status, 1)
    assert.match(result.stderr, /está vacía/)
    assert.equal(result.stdout, '')
  }
})

test('--build no se combina con lo que pregunta por una tarea cerrada, ni --line va sin --build', () => {
  const { planning, write, ask } = bench('cauce-build-evidence-flags-')
  write('ana', HEAD)
  for (const flags of [['--task', 'alta'], ['--hito', 'uno']]) {
    const result = ask(...flags)
    assert.equal(result.status, 2)
    assert.match(result.stderr, /--build no va con/)
  }
  const loose = run(['evidence', planning, '--line', 'web'])
  assert.equal(loose.status, 2)
  assert.match(loose.stderr, /--line va sólo con --build/)
})
