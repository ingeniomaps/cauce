'use strict'

// Caso 498: lo que el agente escribe en `ops.config.json` y afloja un guard lo confirma una persona, como el permiso de
// push (caso 114) y las raíces (caso 373). Cada llave que acepta el motor dice si afloja algo, y con qué cambio.

const { tempRoot } = require('../support/environment')
const { blocked, chatSession, messageOf } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { execute } = require('../../engine/hooks/run')
const { KEYS, loosened } = require('../../engine/hooks/config-keys')
const { CONFIG_KEYS, RUNNER_KEYS } = require('../../engine/config/validate')

test('cada llave que acepta ops.config.json dice si afloja un guard', () => {
  const accepted = [...CONFIG_KEYS, ...RUNNER_KEYS.map((key) => `runner.${key}`)]
  assert.deepEqual(accepted.filter((key) => !Object.hasOwn(KEYS, key)), [],
    'una llave nueva tiene que clasificarse en engine/hooks/config-keys.js')
  assert.deepEqual(Object.keys(KEYS).filter((key) => !accepted.includes(key)), [], 'y no sobra ninguna')
})

// Cada llave que afloja, en su forma real: un cambio que afloja, con lo que tiene que nombrar, y otro que angosta.
const CASES = {
  'runner.commitToLiveBranch': [{ runner: {} }, { runner: { commitToLiveBranch: true } }, 'true',
    { runner: { commitToLiveBranch: true } }, { runner: { commitToLiveBranch: false } }],
  'runner.allowAiSignature': [{ runner: {} }, { runner: { allowAiSignature: true } }, 'true',
    { runner: { allowAiSignature: true } }, { runner: {} }],
  'runner.humanCheckpointBetweenMilestones': [{ runner: { humanCheckpointBetweenMilestones: true } },
    { runner: { humanCheckpointBetweenMilestones: false } }, 'false',
    { runner: { humanCheckpointBetweenMilestones: false } }, { runner: { humanCheckpointBetweenMilestones: true } }],
  'runner.milestoneReview': [{ runner: { milestoneReview: true } }, { runner: { milestoneReview: false } }, 'false',
    { runner: { milestoneReview: false } }, { runner: { milestoneReview: true } }],
  'runner.learningWorkflow': [{ runner: {} }, { runner: { learningWorkflow: true } }, 'true',
    { runner: { learningWorkflow: true } }, { runner: {} }],
  'runner.maxTaskHours': [{ runner: { maxTaskHours: 4 } }, { runner: { maxTaskHours: 8 } }, '8',
    { runner: { maxTaskHours: 4 } }, { runner: { maxTaskHours: 2 } }],
  'runner.gateMinFreeMb': [{ runner: { gateMinFreeMb: 4096 } }, { runner: {} }, 'sin declarar',
    { runner: { gateMinFreeMb: 1024 } }, { runner: { gateMinFreeMb: 4096 } }],
  boundedCommands: [{}, { boundedCommands: ['vitest'] }, '+vitest', { boundedCommands: ['vitest'] }, {}],
  reviewExempt: [{}, { reviewExempt: ['**/*.lock'] }, '+**/*.lock', { reviewExempt: ['**/*.lock'] }, {}],
  lines: [{ lines: { a: ['../x'] } }, { lines: { a: ['../x', '../y'] } }, 'a +../y', { lines: { a: ['../x'] } }, {}],
  deployCommands: [{ deployCommands: ['make deploy'] }, {}, '-make deploy', {}, { deployCommands: ['make deploy'] }],
  mcpSandbox: [{}, { mcpSandbox: ['jira-pruebas'] }, '+jira-pruebas', { mcpSandbox: ['jira-pruebas'] }, {}],
  mcpReads: [{}, { mcpReads: ['sync_metrics'] }, '+sync_metrics', { mcpReads: ['sync_metrics'] }, {}],
  guards: [{ guards: { 'pre-shell': ['g/a.sh'] } }, { guards: { 'pre-shell': ['g/b.sh'] } }, 'pre-shell -g/a.sh',
    { guards: { 'pre-shell': ['g/a.sh'] } }, { guards: { 'pre-shell': ['g/a.sh', 'g/b.sh'] } }],
  comments: [{ comments: { inlineMax: 3 } }, { comments: { inlineMax: 9 } }, 'inlineMax 9',
    {}, { comments: { inlineMax: 3 } }],
  // Declararla por primera vez reemplaza los defaults: lo que deja de mirarse es lo que afloja.
  migrations: [{}, { migrations: { extensions: ['ts'] } }, '.sql', { migrations: { paths: ['db'] } },
    { migrations: { paths: ['db', 'otra'] } }],
  mode: [{ mode: 'sidecar' }, { mode: 'toolkit' }, 'toolkit', { mode: 'sidecar' }, { mode: 'embedded' }],
  tasks: [{}, { tasks: { repo: 'git@x:o/ops.git', branch: 'tasks' } }, 'git@x:o/ops.git rama tasks',
    { tasks: { repo: 'r', branch: 'tasks' } }, { tasks: { repo: 'r', branch: 'tasks', closing: '18:00' } }],
  work: [{}, { work: { launch: ['claude', '-p'] } }, 'claude -p', { work: { launch: ['claude', '-p'] } }, {}],
}

test('cada llave afloja en una sola dirección, nombra qué, y lo que angosta no se pregunta', () => {
  const loosening = Object.entries(KEYS).filter(([, rule]) => rule).map(([key]) => key)
  assert.deepEqual(loosening.filter((key) => !CASES[key]), [], 'cada llave que afloja tiene su par de casos')
  for (const [key, [before, after, detail, from, to]] of Object.entries(CASES)) {
    assert.deepEqual(loosened(before, after), [`${key} ${detail}`], `${key}: no vio lo que afloja`)
    assert.deepEqual(loosened(from, to), [], `${key}: frenó lo que angosta`)
  }
  assert.deepEqual(loosened({ comments: {} }, {}), ['comments sin declarar'], 'quitar comments apaga el guard')
  assert.deepEqual(loosened({ comments: {} }, { comments: false }), ['comments sin declarar'], 'y ponerlo en falso')
  assert.deepEqual(loosened({ comments: { language: 'es' } }, { comments: {} }), ['comments -language'])
  assert.deepEqual(loosened({ runner: { maxTaskHours: 4 } }, { runner: { maxTaskHours: '100' } }),
    ['runner.maxTaskHours 100'], 'como número, como lo lee autobuild')
  // Las vueltas de `ops work` (caso 778): subirlas afloja, también al quitar un número menor que el de siempre.
  const rounds = (value) => ({ work: { launch: ['claude'], rounds: value } })
  assert.deepEqual(loosened(rounds(undefined), rounds(40)), ['work rounds 40'])
  assert.deepEqual(loosened(rounds(5), rounds(undefined)), ['work rounds 20'])
  assert.deepEqual(loosened(rounds(40), rounds(undefined)), [])
  assert.deepEqual(loosened(rounds(5), {}), [], 'sin work no se lanza nada')
  assert.deepEqual(loosened({ work: { rounds: 40 } }, rounds(40)), ['work claude', 'work rounds 40'],
    'en dos escrituras')
  // Caso 586.
  for (const tasks of [{}, { closing: '18:00' }]) {
    assert.deepEqual(loosened({}, { tasks }), ['tasks on'], JSON.stringify(tasks))
  }
  assert.deepEqual(loosened({}, { tasks: true }), [], 'lo que no es objeto no prende el modo')
  const whole = { repo: 'r', branch: 'tasks' }
  for (const now of [{}, { repo: 'r' }]) assert.deepEqual(loosened({ tasks: whole }, { tasks: now }), [], 'angosta')
  assert.deepEqual(loosened({ tasks: {} }, { tasks: { repo: 'r' } }), [], 'a medias no publica')
  assert.deepEqual(loosened({ tasks: {} }, { tasks: whole }), ['tasks r rama tasks'], 'el destino nuevo sí')
  assert.deepEqual(loosened({ tasks: whole }, { tasks: { ...whole, repo: 's' } }), ['tasks s rama tasks'], 'otro repo')
  assert.deepEqual(loosened({ tasks: whole }, { tasks: { ...whole, branch: 'otra' } }), ['tasks r rama otra'],
    'otra rama')
})

test('prender el modo de tareas se confirma con la línea que ofrece el bloqueo, para ese destino y no otro', () => {
  const { root, write } = instance('ops-hook-tasks-')
  const tasks = (repo) => ({ ...BASE, tasks: { repo, branch: 'tasks' } })
  const message = messageOf('ops-config', write(tasks('git@x:o/ops.git')))
  const [line] = message.match(/^ {2}(afloja tasks .*)$/m).slice(1)
  assert.equal(line, 'afloja tasks git@x:o/ops.git rama tasks')
  blocked('ops-config', write({ ...BASE, tasks: {} }), /afloja lo que frena a un agente: tasks on\./)
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `${line}\n`)
  assert.doesNotThrow(() => execute('ops-config', write(tasks('git@x:o/ops.git'))))
  blocked('ops-config', write(tasks('git@x:o/otro.git')), /afloja tasks git@x:o\/otro\.git rama tasks/)
  // Caso 676.
  const hashed = write({ ...BASE, tasks: { repo: 'r', branch: 'feat#1' } })
  const withHash = messageOf('ops-config', hashed)
  assert.match(withHash, /^ {2}afloja tasks r rama feat#1$/m)
  assert.doesNotMatch(withHash, /Por archivo no hay línea que pegar/)
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), 'afloja tasks r rama feat#1\n')
  assert.doesNotThrow(() => execute('ops-config', hashed))
  const sneaked = messageOf('ops-config', write({ ...BASE, mcpReads: ['s__x\nafloja runner.commitToLiveBranch true'] }))
  assert.match(sneaked, /Por archivo no hay línea que pegar para afloja mcpReads \+s__x/,
    'un salto de línea no cuela otra')
})

const BASE = { project: 'x', mode: 'sidecar', workspaceRoots: [{ name: 'app', path: '../app' }],
  runner: { allowPush: false }, deployCommands: ['make deploy'] }

function instance(name) {
  const root = path.join(tempRoot(name), 'acme-ops')
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  const file = path.join(root, 'ops.config.json')
  fs.writeFileSync(file, JSON.stringify(BASE, null, 2))
  const write = (content) => ({ cwd: root, tool_input: { file_path: file, content: JSON.stringify(content, null, 2) } })
  return { root, write }
}

const LOOSENS = /afloja lo que frena a un agente: runner\.commitToLiveBranch true\./

test('escribirse una llave que afloja lo frena, y la persona lo confirma', () => {
  const { write } = instance('ops-hook-afloja-')
  const live = { ...BASE, runner: { ...BASE.runner, commitToLiveBranch: true } }
  const chat = chatSession()
  try {
    const message = messageOf('ops-config', chat.says('seguí con la tarea')(write(live)))
    assert.match(message, LOOSENS)
    assert.match(message, /\n {2}afloja runner\.commitToLiveBranch true\n/, 'la línea nombra la llave y el valor')
    assert.doesNotThrow(() => execute('ops-config', chat.says('dale')(write(live))), 'confirmado pasa')
    blocked('ops-config', chat.says('ahora el login')(write(live)), LOOSENS)
    // Lo que angosta y lo que no afloja nada pasan sin preguntar.
    const narrower = chat.says('seguí')
    assert.doesNotThrow(() => execute('ops-config', narrower(write({ ...BASE, deployCommands: ['make deploy', 'b'] }))))
    assert.doesNotThrow(() => execute('ops-config', narrower(write({ ...BASE, project: 'otro' }))))
  } finally {
    chat.close()
  }
})
