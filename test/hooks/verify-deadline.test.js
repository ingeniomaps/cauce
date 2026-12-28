'use strict'

// El plazo de `verify` (caso 772): el runner deja pasar la herramienta cuando corta un hook por tiempo, así que verify
// tiene que frenar antes. Acá se corre el hook como lo corre el runner, por su shim y con su argumento.

const { tempRoot } = require('../support/environment')
const { git, initRepo } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { HOOK_SECONDS, hookDeadline } = require('../../engine/hooks/deadline')

const REPO = path.resolve(__dirname, '..', '..')
const RUNNERS = path.join(REPO, 'automatization', 'runners')

// Una instancia embebida con una raíz por cada `{ nombre: scripts }`, todo stageado. Lleva sus shims y el motor
// enlazado como los deja `init`: el shim deduce la instancia de dónde vive.
function instance(name, roots, runner = {}) {
  const dir = tempRoot(name)
  initRepo(dir)
  fs.mkdirSync(path.join(dir, 'planning'))
  fs.writeFileSync(path.join(dir, 'planning', '.keep'), '')
  fs.writeFileSync(path.join(dir, '.gitignore'), 'planning/.*-log\nnode_modules\nautomatization\n.agents\n')
  fs.cpSync(path.join(REPO, 'automatization', 'hooks'), path.join(dir, 'automatization', 'hooks'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'node_modules', '@ingeniomaps'), { recursive: true })
  fs.symlinkSync(REPO, path.join(dir, 'node_modules', '@ingeniomaps', 'cauce'))
  fs.writeFileSync(path.join(dir, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded',
    workspaceRoots: Object.keys(roots).map((root) => ({ name: root, path: root })), runner }))
  for (const [root, scripts] of Object.entries(roots)) {
    fs.mkdirSync(path.join(dir, root))
    fs.writeFileSync(path.join(dir, root, 'package.json'), JSON.stringify({ scripts }))
    fs.writeFileSync(path.join(dir, root, 'app.js'), 'module.exports = 1\n')
  }
  git(['add', '-A'], dir)
  return dir
}

function hook(dir, seconds, event = 'PreToolUse', env = {}) {
  const input = JSON.stringify({ hook_event_name: event, session_id: `plazo-${process.pid}`, cwd: dir,
    tool_name: 'Bash', tool_input: { command: 'git commit -m "feat: x"' } })
  const started = Date.now()
  const shim = path.join(dir, 'automatization', 'hooks', 'guard-shell.sh')
  const { status, stderr } = spawnSync(shim, seconds ? [String(seconds)] : [], {
    cwd: dir, input, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, CAUCE_VERIFY_LOCK: path.join(dir, '.git', 'candado'), ...env },
  })
  return { status, stderr, ms: Date.now() - started }
}
const logged = (dir) => fs.readFileSync(path.join(dir, 'planning', '.verify-log'), 'utf8').trim().split('\n')
  .map((line) => JSON.parse(line).gate)

test('verify frena antes de que el runner corte el hook, y dice qué quedó sin correr', () => {
  const dir = instance('cauce-plazo-', { app: { test: 'sleep 20', lint: 'node -e 0' }, web: { test: 'node -e 0' } })
  const { status, stderr, ms } = hook(dir, 6)
  assert.equal(status, 2, stderr)
  assert.ok(ms < 6000, `frenó a los ${ms} ms y el runner corta a los 6000`)
  assert.match(stderr, /Verify falló en app: test \(cortado, [\d.]+ s\): se acabó el plazo de verify; lint \(sin corr/)
  assert.match(stderr, /El runner corta este hook a los 0\.1 min/)
  assert.match(stderr, /Commiteá menos raíces por vez/)
  assert.doesNotMatch(stderr, /no hace falta preguntarle a nadie/, 'acortar la puerta lo decide la persona')
  assert.doesNotMatch(stderr, /volvieron|Volvió|gateTimeoutMinutes/, 'ni culpa a la suite ni a la llave que no es')
  assert.deepEqual(logged(dir), ['test'], 'lo que no corrió no deja evidencia')
})

test('un rojo de verdad junto a un gate cortado lo sigue corrigiendo el agente', () => {
  const dir = instance('cauce-plazo-mixto-', { app: { test: 'exit 1', lint: 'sleep 20' } })
  const { status, stderr } = hook(dir, 6)
  assert.equal(status, 2, stderr)
  assert.match(stderr, /test \(exit 1[^]*lint \(cortado[^]*no hace falta preguntarle a nadie/)
})

test('con plazo de sobra el gate termina, y el tope que lo corta sigue siendo el suyo', () => {
  const green = instance('cauce-plazo-verde-', { app: { test: 'node -e 0' } })
  assert.equal(hook(green, HOOK_SECONDS).status, 0)
  const capped = instance('cauce-plazo-tope-', { app: { test: 'sleep 20' } }, { gateTimeoutMinutes: 0.02 })
  const { status, stderr } = hook(capped, HOOK_SECONDS)
  assert.equal(status, 2)
  assert.match(stderr, /pasó el tope de 0\.02 min \(runner\.gateTimeoutMinutes/)
  assert.doesNotMatch(stderr, /El runner corta este hook/)
})

test('la espera de otro verify sale del mismo plazo, y no deja la copia del índice', () => {
  const dir = instance('cauce-plazo-candado-', { app: { test: 'node -e 0' } })
  fs.writeFileSync(path.join(dir, '.git', 'candado'), String(process.pid))
  fs.writeFileSync(path.join(dir, 'suelto.txt'), 'dispara la copia\n')
  const scratch = tempRoot('cauce-plazo-tmp-')
  const { status, stderr, ms } = hook(dir, 4, 'PreToolUse', { TMPDIR: scratch })
  assert.equal(status, 2)
  assert.ok(ms < 4000, `frenó a los ${ms} ms`)
  assert.match(stderr, /otro verify corre en esta máquina[^]*El runner corta este hook a los 0\.1 min/)
  assert.deepEqual(fs.readdirSync(scratch).filter((name) => name.startsWith('ops-verify-')), [])
})

test('el gate no hereda el plazo del hook que lo corre', () => {
  const dir = instance('cauce-plazo-env-', { app: { test: 'test -z "$CAUCE_HOOK_TIMEOUT"' } })
  const { status, stderr } = hook(dir, HOOK_SECONDS)
  assert.equal(status, 0, stderr)
})

test('sin plazo declarado vale el del runner, y sin runner no hay', () => {
  const before = process.env.CAUCE_HOOK_TIMEOUT
  try {
    delete process.env.CAUCE_HOOK_TIMEOUT
    assert.equal(hookDeadline({ hook_event_name: 'BeforeTool' }).seconds, 60)
    assert.equal(hookDeadline({ hook_event_name: 'PreToolUse' }).seconds, 600)
    assert.equal(hookDeadline({}, '/x/.agents/plugins/cauce/hook.js').seconds, 120)
    assert.equal(hookDeadline({}, '/x/engine/hooks/run.js').left(), Infinity)
    process.env.CAUCE_HOOK_TIMEOUT = '7200'
    assert.equal(hookDeadline({ hook_event_name: 'BeforeTool' }).seconds, 7200)
  } finally {
    if (before === undefined) delete process.env.CAUCE_HOOK_TIMEOUT
    else process.env.CAUCE_HOOK_TIMEOUT = before
  }
  const dir = instance('cauce-plazo-viejo-', { app: { test: 'sleep 40' } })
  const { status, stderr } = hook(dir, '', 'BeforeTool')
  assert.equal(status, 2)
  assert.match(stderr, /verify supone que el runner corta este hook a los 1 min.*Reinstalá el adaptador/)
})

test('el puente de Antigravity le pasa a verify su propio tope', () => {
  const dir = instance('cauce-plazo-puente-', { app: { test: 'sleep 20' } })
  const bridge = path.join(dir, '.agents', 'plugins', 'cauce', 'hook.js')
  fs.mkdirSync(path.dirname(bridge), { recursive: true })
  fs.copyFileSync(path.join(RUNNERS, 'antigravity', 'hook.js'), bridge)
  const input = JSON.stringify({ conversationId: `plazo-${process.pid}`, workspacePaths: [dir],
    toolCall: { args: { CommandLine: 'git commit -m "feat: x"', Cwd: dir } } })
  const { stdout } = spawnSync(process.execPath, [bridge, 'pre-shell', '6'], { cwd: dir, input, encoding: 'utf8',
    timeout: 60_000, env: { ...process.env, CAUCE_VERIFY_LOCK: path.join(dir, '.git', 'candado') } })
  const { decision, reason } = JSON.parse(stdout)
  assert.equal(decision, 'deny')
  assert.match(reason, /se acabó el plazo de verify[^]*a los 0\.1 min/)
})

// Gemini cuenta en milisegundos y los otros tres en segundos.
test('cada adaptador le declara al hook del shell el mismo tope que le pasa al motor', () => {
  const files = { claude: 'settings.json', codex: 'hooks.json', gemini: 'settings.json', antigravity: 'hooks.json' }
  assert.deepEqual(fs.readdirSync(RUNNERS, { withFileTypes: true }).filter((one) => one.isDirectory())
    .map((one) => one.name).sort(), Object.keys(files).sort(), 'un adaptador nuevo declara su tope')
  for (const [name, file] of Object.entries(files)) {
    const config = JSON.parse(fs.readFileSync(path.join(RUNNERS, name, file), 'utf8'))
    const entries = []
    JSON.stringify(config, (_, value) => {
      if (value && /guard-shell\.sh|hook\.js pre-shell/.test(value.command)) entries.push(value)
      return value
    })
    assert.equal(entries.length, 1, name)
    const [{ command, timeout }] = entries
    assert.equal(Number(command.split(' ').pop()), HOOK_SECONDS, name)
    assert.equal(timeout, HOOK_SECONDS * (name === 'gemini' ? 1000 : 1), name)
  }
})
