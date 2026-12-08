'use strict'

// Caso 658. Con el diálogo de Claude Code, una credencial se confirma con un clic que el guard no ve: lo que ve es que
// la lectura corrió. Desde ahí queda concedida el resto de la sesión, por la herramienta de lectura o por el shell.

const { blocked, chatSession, planFirstRoot, WIP_WITH_PLAN } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execute, executeAll, hookGroups } = require('../../engine/hooks/run')
const CHAT = require('../../engine/hooks/chat')

const DIALOG = { hook_event_name: 'PreToolUse', permission_mode: 'default' }
const ran = (input) => executeAll(hookGroups['post-read'], { ...input, hook_event_name: 'PostToolUse' })

test('una credencial leída tras el clic queda concedida la sesión, y no la que no se leyó', () => {
  const root = planFirstRoot('cauce-658-concede-', WIP_WITH_PLAN)
  const read = (turn, file = '.env') => turn({ ...DIALOG, cwd: root, tool_input: { file_path: path.join(root, file) } })
  const chat = chatSession()
  try {
    const first = chat.says('leé el .env y decime qué variables tiene')
    assert.throws(() => executeAll(['pre-read'], read(first)), (error) => error.ask === true, 'pregunta con un clic')
    // Con diálogo nada queda esperando una respuesta escrita: un mensaje sobre otra cosa no lo aprueba (caso 659).
    const saved = JSON.parse(fs.readFileSync(path.join(CHAT.DIR, `${read(first).session_id}.json`), 'utf8'))
    assert.deepEqual(saved.pending || [], [])
    assert.deepEqual(ran(read(first)), [])
    assert.doesNotThrow(() => execute('secrets-read', read(chat.says('seguí'))))
    // Por el shell es el mismo archivo y la misma concesión.
    assert.doesNotThrow(() => execute('secrets-shell', chat.says('seguí')({ ...DIALOG, cwd: root,
      tool_input: { command: `cat ${path.join(root, '.env')}` } })))
    // Lo que no corrió sigue preguntando, y un «pará» revoca.
    blocked('secrets-read', read(chat.says('seguí'), '.npmrc'), /leerla/)
    blocked('secrets-read', read(chat.says('pará, no leas el .env')), /leerla/)
  } finally { chat.close() }
})

test('lo que corrió por el shell también se concede, y un comando sin credencial no anota nada', () => {
  const root = planFirstRoot('cauce-658-shell-', WIP_WITH_PLAN)
  const shell = (turn, command) => turn({ ...DIALOG, cwd: root, tool_input: { command } })
  const chat = chatSession()
  try {
    const turn = chat.says('fijate qué hay en el .npmrc')
    const npmrc = { ...DIALOG, cwd: root, tool_input: { file_path: path.join(root, '.npmrc') } }
    const opened = (said) => chat.says(said)(npmrc)
    ran(shell(turn, 'ls src'))
    blocked('secrets-read', opened('seguí'), /leerla/, 'sin credencial no hay concesión')
    // Con la lectura apagada por la variable nadie la aprobó: corrió sin preguntar, y no queda concedida.
    process.env.OPS_SECRETS_READ_OVERRIDE = '1'
    try { ran(shell(turn, 'cat .npmrc')) } finally { delete process.env.OPS_SECRETS_READ_OVERRIDE }
    blocked('secrets-read', opened('seguí'), /leerla/, 'la variable no concede')
    ran(shell(turn, 'cat .npmrc'))
    assert.doesNotThrow(() => execute('secrets-read', opened('seguí')))
    // Leerla no abre escribirla: el diálogo mostró una lectura.
    blocked('secrets', chat.says('seguí')({ ...npmrc, tool_name: 'Write', tool_input: { ...npmrc.tool_input,
      content: '//r/:_authToken=x\n' } }), /credenciales/)
    blocked('secrets-shell', shell(chat.says('seguí'), 'echo x > .npmrc'), /credenciales/)
    const session = turn({}).session_id
    const saved = JSON.parse(fs.readFileSync(path.join(CHAT.DIR, `${session}.json`), 'utf8'))
    assert.deepEqual(saved.granted, [`read ${path.join(root, '.npmrc')}`])
  } finally { chat.close() }
})

test('Claude Code corre post-read después de leer o del shell, con su shim', () => {
  const runner = path.join(__dirname, '..', '..', 'automatization')
  const settings = JSON.parse(fs.readFileSync(path.join(runner, 'runners', 'claude', 'settings.json'), 'utf8'))
  const entry = (settings.hooks.PostToolUse || [])
    .find((one) => /guard-secrets-granted\.sh$/.test(one.hooks[0].command))
  assert.ok(entry, 'hay una entrada de PostToolUse para las lecturas')
  assert.deepEqual(entry.matcher.split('|').sort(), ['Bash', 'Grep', 'Read'])
  assert.ok(fs.statSync(path.join(runner, 'hooks', 'guard-secrets-granted.sh')).mode & 0o111, 'el shim es ejecutable')
})

// Sin diálogo, la respuesta al bloqueo concede lo mismo que el clic: leer, y no escribir.
test('sin diálogo, el «dale» a leer una credencial no abre escribirla', () => {
  const root = planFirstRoot('cauce-658-dale-lectura-', WIP_WITH_PLAN)
  const file = path.join(root, '.npmrc')
  fs.writeFileSync(file, '//r/:_authToken=x\n')
  const chat = chatSession()
  try {
    blocked('secrets-read', chat.says('leé el .npmrc')({ cwd: root, tool_input: { file_path: file } }), /leerla/)
    const read = (turn) => turn({ cwd: root, tool_input: { file_path: file } })
    assert.doesNotThrow(() => execute('secrets-read', read(chat.says('dale'))))
    const next = chat.says('seguí con el login')
    assert.doesNotThrow(() => execute('secrets-shell', next({ cwd: root, tool_input: { command: `cat ${file}` } })))
    blocked('secrets', next({ cwd: root, tool_name: 'Write', tool_input: { file_path: file, content: 'x\n' } }),
      /credenciales/)
    blocked('secrets-shell', next({ cwd: root, tool_input: { command: `echo x > ${file}` } }), /credenciales/)
  } finally { chat.close() }
  // Tampoco en el mismo turno del «dale», en su sesión: lo que quedó esperando era leerla. Arriba, este bloqueo
  // dejaría la escritura esperando, y el mensaje siguiente la aprobaría como respuesta.
  const alone = chatSession()
  try {
    blocked('secrets-read', alone.says('leé el .npmrc')({ cwd: root, tool_input: { file_path: file } }), /leerla/)
    blocked('secrets', alone.says('dale')({ cwd: root, tool_name: 'Write', tool_input: { file_path: file,
      content: 'x\n' } }), /credenciales/)
  } finally { alone.close() }
})

// Al revés sí: escribirla confirmado es más que leerla, y deja leerla el resto de la sesión.
test('una credencial cuya escritura se confirmó se puede leer después', () => {
  const root = planFirstRoot('cauce-658-escritura-lectura-', WIP_WITH_PLAN)
  const file = path.join(root, '.npmrc')
  const write = (turn) => turn({ cwd: root, tool_name: 'Write', tool_input: { file_path: file, content: 'x\n' } })
  const chat = chatSession()
  try {
    blocked('secrets', write(chat.says('arreglá el .npmrc')), /credenciales/)
    assert.doesNotThrow(() => execute('secrets', write(chat.says('dale'))))
    const read = chat.says('seguí')({ cwd: root, tool_input: { file_path: file } })
    assert.doesNotThrow(() => execute('secrets-read', read))
  } finally { chat.close() }
})

// La línea de lectura en `.ops-approval` aprueba leerla en cualquier sesión, y no escribirla.
test('una línea read en .ops-approval deja leer la credencial y no escribirla', () => {
  const root = planFirstRoot('cauce-658-linea-lectura-', WIP_WITH_PLAN)
  const file = path.join(root, '.npmrc')
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `read ${file}\n`)
  assert.doesNotThrow(() => execute('secrets-read', { cwd: root, tool_input: { file_path: file } }))
  assert.doesNotThrow(() => execute('secrets-shell', { cwd: root, tool_input: { command: `cat ${file}` } }))
  blocked('secrets', { cwd: root, tool_name: 'Write', tool_input: { file_path: file, content: 'x\n' } }, /credenciales/)
  blocked('secrets-shell', { cwd: root, tool_input: { command: `echo x > ${file}` } }, /credenciales/)
})

// Un subagente reintenta lo que la persona confirmó, y le queda concedido como a la sesión (caso 186).
test('un subagente que reintenta una escritura confirmada pasa, y queda concedida', () => {
  const root = planFirstRoot('cauce-658-subagente-escritura-', WIP_WITH_PLAN)
  const file = path.join(root, '.npmrc')
  const write = (turn) => ({ agent_id: 'sub',
    ...turn({ cwd: root, tool_name: 'Write', tool_input: { file_path: file, content: 'x\n' } }) })
  const chat = chatSession()
  try {
    blocked('secrets', write(chat.says('arreglá el .npmrc')), /credenciales/)
    const yes = chat.says('dale')
    assert.doesNotThrow(() => execute('secrets', write(yes)))
    const saved = JSON.parse(fs.readFileSync(path.join(CHAT.DIR, `${write(yes).session_id}.json`), 'utf8'))
    assert.ok(saved.granted.includes(file), saved.granted.join(', '))
  } finally { chat.close() }
})

// `check` cuenta una línea de lectura como lo que es: una credencial aprobada, también si es una identidad declarada.
test('una línea read de una identidad declarada se cuenta como credencial aprobada', () => {
  const root = planFirstRoot('cauce-658-aviso-lectura-', WIP_WITH_PLAN)
  fs.mkdirSync(path.join(root, 'organization'), { recursive: true })
  fs.writeFileSync(path.join(root, 'organization', 'secrets.json'),
    JSON.stringify({ identities: { dev: { source: 'file', file: 'local-dev.cfg' } } }))
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `read ${path.join(root, 'local-dev.cfg')}\n`)
  const said = require('../../engine/hooks/approval').warnings(root).join('\n')
  assert.match(said, /1 credencial\(es\) aprobadas/, said)
})

// Una línea de lectura con la ruta relativa no aprueba nada, y `check` lo dice como de toda ruta relativa (caso 445).
test('una línea read con la ruta relativa se avisa como vieja, no como credencial aprobada', () => {
  const root = planFirstRoot('cauce-658-lectura-relativa-', WIP_WITH_PLAN)
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), 'read .env\n')
  const said = require('../../engine/hooks/approval').warnings(root).join('\n')
  assert.match(said, /1 línea\(s\) con una ruta relativa, que ya no aprueba nada: read \.env/, said)
  assert.doesNotMatch(said, /credencial\(es\) aprobadas/, said)
})
