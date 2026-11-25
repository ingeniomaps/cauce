'use strict'

// Caso 571: el registro de personas, con la herramienta de edición y por comando. El porqué, en
// `engine/hooks/people-registry.js`.

const { tempRoot } = require('../support/environment')
const { blocked, chatSession, messageOf } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { execute } = require('../../engine/hooks/run')
const { opened } = require('../../engine/hooks/people-registry')

const REGISTRY = {
  people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] }, beto: { ids: ['beto@example.com'] } },
  leads: { pagos: ['ana'] }, roles: { aprueba: ['beto'] },
}

test('lo que ensancha quién es quién se nombra, y lo que angosta no', () => {
  const wider = structuredClone(REGISTRY)
  wider.people.beto.ids.push('ana@example.com')
  wider.people.beto.github = 'beto-gh'
  wider.people.beto.teams = ['pagos']
  wider.people.caro = { ids: ['caro@example.com'] }
  wider.leads.pagos.push('beto')
  wider.roles.aprueba.push('ana')
  wider.people.caro.teams = ['infra']
  assert.deepEqual(opened(REGISTRY, wider), ['beto +ana@example.com', 'beto +beto-gh', 'beto en el equipo pagos',
    'alta de caro', 'caro +caro@example.com', 'caro en el equipo infra', 'leads.pagos +beto', 'roles.aprueba +ana'],
  'un alta nombra lo que trae, para que se vea qué se confirma')
  const shrink = structuredClone(REGISTRY)
  delete shrink.people.beto
  shrink.people.ana.teams = []
  shrink.leads = {}
  shrink.people.ana.name = 'Ana P.'
  shrink.people.ana.ids = [' Ana@Example.com ']
  assert.deepEqual(opened(REGISTRY, shrink), [], 'quitar, el nombre, vaciar o cambiar mayúsculas no abren nada')
  assert.deepEqual(opened(null, REGISTRY).slice(0, 2), ['alta de ana', 'ana +ana@example.com'],
    'sin registro, todo es nuevo')
})

function instance(name) {
  const root = path.join(tempRoot(name), 'acme-ops')
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.mkdirSync(path.join(root, 'organization'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'sidecar',
    workspaceRoots: [{ name: 'app', path: '../app' }] }))
  const file = path.join(root, 'organization', 'people.json')
  fs.writeFileSync(file, JSON.stringify(REGISTRY))
  const write = (content) => ({ cwd: root, tool_input: { file_path: file, content: JSON.stringify(content) } })
  return { root, file, write }
}

const WIDENS = /people\.json cambia quién es quién en el árbol de tareas: beto \+ana@example\.com\./

test('escribirse en el registro de otra persona frena, y la persona lo confirma', () => {
  const { write } = instance('people-registry-')
  const steal = structuredClone(REGISTRY)
  steal.people.beto.ids.push('ana@example.com')
  // Una sesión por pregunta: después de un bloqueo, el mensaje siguiente que no lo niega lo confirma.
  const session = (fn) => { const chat = chatSession(); try { return fn(chat) } finally { chat.close() } }
  session((chat) => {
    const message = messageOf('ops-config', chat.says('seguí con la tarea')(write(steal)))
    assert.match(message, WIDENS)
    assert.match(message, /\n {2}registra beto \+ana@example\.com\n/, 'la línea nombra a quién y qué')
    assert.doesNotThrow(() => execute('ops-config', chat.says('dale')(write(steal))), 'confirmado pasa')
    blocked('ops-config', chat.says('ahora otra cosa')(write(steal)), WIDENS)
  })
  session((chat) => {
    const renamed = structuredClone(REGISTRY)
    renamed.people.ana.name = 'Ana P.'
    assert.doesNotThrow(() => execute('ops-config', chat.says('seguí')(write(renamed))), 'lo que no abre nada pasa')
  })
  session((chat) => {
    const fragment = { ...write(REGISTRY).tool_input, content: undefined, old_string: '"ana"', new_string: '"zoe"' }
    blocked('ops-config', chat.says('seguí')({ ...write(REGISTRY), tool_input: fragment }), /no llega como un JSON/)
  })
})

test('por comando, toda escritura al registro se frena hasta que se confirme en el turno', () => {
  const { root, file } = instance('people-registry-shell-')
  const at = (command) => ({ cwd: root, tool_input: { command } })
  const chat = chatSession()
  try {
    const message = messageOf('ops-config-shell', chat.says('seguí')(at(`echo '{}' > ${file}`)))
    assert.match(message, /el comando escribe en .*people\.json, que dice de quién es cada carpeta del árbol de tareas/)
    assert.doesNotMatch(message, /\.ops-approval/, 'sin línea para pegar')
    assert.doesNotThrow(() => execute('ops-config-shell', chat.says('dale')(at(`echo '{}' > ${file}`))),
      'confirmado en el turno pasa')
  } finally {
    chat.close()
  }
  const other = chatSession()
  try {
    assert.doesNotThrow(() => execute('ops-config-shell', other.says('seguí')(at(`echo x > ${root}/notas.md`))),
      'escribir otra cosa no lo toca')
  } finally {
    other.close()
  }
})

test('el registro de un worktree de la instancia se juzga igual', () => {
  const { root, write } = instance('people-registry-tree-')
  const run = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  run('init', '-q', '-b', 'main')
  run('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'add', '-A')
  run('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'init')
  assert.equal(run('worktree', 'add', '-q', 'lines/x').status, 0)
  const steal = structuredClone(REGISTRY)
  steal.people.beto.ids.push('ana@example.com')
  const inTree = { ...write(steal), tool_input: { file_path: path.join(root, 'lines', 'x', 'organization',
    'people.json'), content: JSON.stringify(steal) } }
  const chat = chatSession()
  try { blocked('ops-config', chat.says('seguí')(inTree), WIDENS) } finally { chat.close() }
})
