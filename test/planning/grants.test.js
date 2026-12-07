'use strict'

// Lo que una sesión concedió, visto desde `check`: `granted`, que trajo el 116, anota lo que un guard deja
// pasar y se hereda mensaje a mensaje. Por qué tiene que verse, en `engine/hooks/approval.js` (caso 117).

const { tempRoot, run, writeWip } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execute } = require('../../engine/hooks/run')
const CHAT = require('../../engine/hooks/chat')

// Una instancia con una tarea en curso, que es contra lo que caduca un alcance.
function withTask(prefix, task) {
  const target = path.join(tempRoot(prefix), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  if (task) writeWip(planning, `---\ntask: ${task}\nphase: Build\n---\n\n1. [ ] hacer algo\n`)
  else writeWip(planning, 'status: IDLE\n')
  return { target, planning }
}

// Una concesión vale la sesión, que es lo que el 116 decidió, y el WIP no la toca. Hasta el 661 se podía acotar a una
// tarea; no lo usó nadie y salió.
test('una concesión no la toca el WIP, ni dicha «mientras dure la tarea»', () => {
  const { target, planning } = withTask('cauce-alcance-sin-', 't-014')
  const session = `prueba-sin-alcance-${process.pid}`
  const ci = process.env.CI
  delete process.env.CI
  const input = { session_id: session, prompt_id: 'm1', cwd: target }
  try {
    execute('chat', { ...input, prompt: 'escribí planning/rules/process.md mientras dure la tarea t-014' })
    assert.deepEqual(CHAT.unauthorized(input, ['planning/rules/process.md']), [])
    writeWip(planning, 'status: IDLE\n')
    const two = { session_id: session, prompt_id: 'm2', cwd: target }
    execute('chat', { ...two, prompt: 'seguí' })
    assert.deepEqual(CHAT.unauthorized(two, ['planning/rules/process.md']), [],
      'cerrar la tarea no la caduca')
  } finally {
    fs.rmSync(path.join(CHAT.DIR, `${session}.json`), { force: true })
    if (ci !== undefined) process.env.CI = ci
  }
})

// Una concesión se consume sin dejar nada: al mensaje siguiente ya no queda quién la autorizó ni cuándo.
// Es lo mismo que el 112 resolvió para el push, y se anota igual (caso 127); qué entra en el rastro y qué
// no, en `engine/hooks/trail.js`.
test('una concesión deja su línea en el rastro de la instancia, sin el texto de la persona', () => {
  const { target } = withTask('cauce-rastro-concesion-', 't-014')
  const log = path.join(target, 'planning', '.grant-log')
  const trail = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((one) => JSON.parse(one))
  const session = `prueba-rastro-${process.pid}`
  const ci = process.env.CI
  delete process.env.CI
  try {
    // Lo que no se concede no se anota: hasta que una pasa, el archivo no existe.
    const nothing = { session_id: session, prompt_id: 'm0', cwd: target }
    execute('chat', { ...nothing, prompt: '¿qué hace planning/rules/process.md?' })
    CHAT.unauthorized(nothing, ['planning/rules/process.md'])
    assert.equal(fs.existsSync(log), false, 'nombrar sin pedir no concede, así que no hay qué anotar')

    const input = { session_id: session, prompt_id: 'm1', cwd: target }
    execute('chat', { ...input, prompt: 'escribí planning/rules/process.md mientras dure la tarea t-014' })
    CHAT.unauthorized(input, ['planning/rules/process.md'])
    const [first] = trail()
    assert.deepEqual(Object.keys(first), ['grantedAt', 'item', 'via', 'session'], 'sin acote desde el 661')
    assert.match(first.grantedAt, /^\d{4}-\d{2}-\d{2}T/)
    assert.equal(first.item, 'planning/rules/process.md')
    assert.equal(first.via, 'orden')
    assert.ok(first.session, 'sin la sesión no se puede volver a la conversación que la autorizó')

    // Sólo agrega, y el texto de la persona no sale del temporal.
    const two = { session_id: session, prompt_id: 'm2', cwd: target }
    execute('chat', { ...two, prompt: 'editá planning/rules/commits.md' })
    CHAT.unauthorized(two, ['planning/rules/commits.md'])
    assert.deepEqual(trail().map((one) => one.item),
      ['planning/rules/process.md', 'planning/rules/commits.md'])
    assert.equal(/mientras dure la tarea/.test(fs.readFileSync(log, 'utf8')), false,
      'el texto de la persona se queda en el temporal')
  } finally {
    fs.rmSync(path.join(CHAT.DIR, `${session}.json`), { force: true })
    if (ci !== undefined) process.env.CI = ci
  }
})

test('check muestra lo que la sesión concedió, y no lo de otra instancia', () => {
  const target = path.join(tempRoot('cauce-concedido-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const other = path.join(tempRoot('cauce-concedido-otra-'), 'demo-ops')
  assert.equal(run(['init', other, '--name', 'Otra', '--mode', 'sidecar', '--no-install']).status, 0)

  const session = `prueba-concedido-${process.pid}`
  const neighbor = `prueba-vecina-${process.pid}`
  const ci = process.env.CI
  delete process.env.CI
  const warningList = (root) => JSON.parse(run(['check', path.join(root, 'planning'), '--json']).stdout)
    .warnings.filter((one) => /concedid/i.test(one))
  try {
    // La persona nombra la ruta y el guard la deja pasar: ahí es donde queda concedida (caso 116).
    const input = { session_id: session, prompt_id: 'm1', cwd: target }
    execute('chat', { ...input, prompt: 'escribí planning/rules/process.md' })
    assert.deepEqual(CHAT.unauthorized(input, ['planning/rules/process.md']), [], 'la orden lo autoriza')

    assert.deepEqual(warningList(target),
      ['1 concedido(s) en el chat de esta sesión: planning/rules/process.md'])

    // Y lo concedido trabajando en otra instancia no se le cuenta a ésta: el registro vive en el temporal,
    // que es uno solo por máquina, así que sin distinguir la raíz una instancia vería las exenciones de la
    // de al lado y el aviso diría algo falso.
    const foreign = { session_id: neighbor, prompt_id: 'm1', cwd: other }
    execute('chat', { ...foreign, prompt: 'escribí planning/rules/commits.md' })
    assert.deepEqual(CHAT.unauthorized(foreign, ['planning/rules/commits.md']), [])
    assert.deepEqual(warningList(target),
      ['1 concedido(s) en el chat de esta sesión: planning/rules/process.md'],
      'lo de la otra instancia no entra')
  } finally {
    for (const one of [session, neighbor]) fs.rmSync(path.join(CHAT.DIR, `${one}.json`), { force: true })
    if (ci !== undefined) process.env.CI = ci
  }
})
