'use strict'

// Caso 674. Lo que un guard frena o pregunta queda en `planning/.block-log`, y lo que destraban el diálogo y el archivo
// de aprobación, en `.grant-log`. Se escribe en el proceso del hook, así que se lo lanza como lo lanza el runner.

const { tempRoot } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const RUN = path.join(__dirname, '..', '..', 'engine', 'hooks', 'run.js')
const RESET = 'git reset --hard sk-secreto-674'

function instance(prefix, mode = 'embedded') {
  const root = tempRoot(prefix)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  const config = { mode, workspaceRoots: [{ name: 'main', path: '.' }] }
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify(config))
  const tmp = path.join(root, '.tmp')
  fs.mkdirSync(tmp)
  return { root, tmp }
}

function hook({ root, tmp }, group, event, command, dialog = false) {
  const env = { ...process.env, OPS_ROOT: root, TMPDIR: tmp }
  for (const name of ['CLAUDE_PROJECT_DIR', 'CAUCE_DELEGATED', 'CAUCE_HOOK_EVENT', 'OPS_DESTRUCTIVE_OVERRIDE']) {
    delete env[name]
  }
  const input = { session_id: 's674', cwd: root, hook_event_name: event, tool_name: 'Bash', tool_input: { command },
    ...(dialog ? { prompt_id: 'p1', permission_mode: 'default' } : {}) }
  return spawnSync(process.execPath, [RUN, group], { input: JSON.stringify(input), encoding: 'utf8', env, cwd: root })
}

const lines = (root, name) => {
  const file = path.join(root, 'planning', name)
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((one) => JSON.parse(one)) : []
}

test('un freno queda en el rastro con su guard y lo intentado en forma corta, sin el comando entero', () => {
  const box = instance('cauce-674-freno-')
  assert.equal(hook(box, 'pre-shell', 'PreToolUse', RESET).status, 2)
  const [entry, ...rest] = lines(box.root, '.block-log')
  assert.deepEqual(rest, [])
  assert.equal(entry.decision, 'frenó')
  assert.deepEqual(entry.guards, ['destructive'])
  assert.equal(entry.what, 'git reset')
  assert.equal(entry.session, 's674')
  assert.doesNotMatch(fs.readFileSync(path.join(box.root, 'planning', '.block-log'), 'utf8'), /sk-secreto/)
  assert.deepEqual(lines(box.root, '.grant-log'), [], 'un freno no concede nada')
})

test('lo que el diálogo preguntó y después corrió queda concedido; lo que no corrió, sólo preguntado', () => {
  const box = instance('cauce-674-dialogo-')
  const asked = hook(box, 'pre-shell', 'PreToolUse', RESET, true)
  assert.equal(asked.status, 0)
  assert.match(asked.stdout, /"permissionDecision":"ask"/)
  assert.deepEqual(lines(box.root, '.block-log').map((one) => one.decision), ['preguntó'])
  assert.deepEqual(lines(box.root, '.grant-log'), [], 'mientras la persona no contesta, nada concedido')

  assert.equal(hook(box, 'post-asked', 'PostToolUse', RESET, true).status, 0)
  const [granted, ...rest] = lines(box.root, '.grant-log')
  assert.deepEqual(rest, [])
  assert.equal(granted.via, 'diálogo')
  assert.equal(granted.item, 'git reset')
  assert.deepEqual(granted.guards, ['destructive'])

  // La marca se gasta: la misma llamada otra vez después no se anota como aprobada de nuevo.
  hook(box, 'post-asked', 'PostToolUse', RESET, true)
  assert.equal(lines(box.root, '.grant-log').length, 1)
  // Aprobada y fallida también es una aprobación, y se dice que falló.
  hook(box, 'pre-shell', 'PreToolUse', RESET, true)
  hook(box, 'post-asked', 'PostToolUseFailure', RESET, true)
  assert.deepEqual(lines(box.root, '.grant-log').map((one) => [one.via, one.failed]), [['diálogo', undefined],
    ['diálogo', true]])
  // Y lo que corrió sin haber preguntado no se anota como diálogo.
  hook(box, 'post-asked', 'PostToolUse', 'ls', true)
  assert.equal(lines(box.root, '.grant-log').length, 2)
})

test('lo que destraba una línea del archivo se anota, y borra la marca de una pregunta anterior', () => {
  const box = instance('cauce-674-archivo-')
  const said = hook(box, 'pre-shell', 'PreToolUse', RESET).stderr
  const line = said.split('\n').find((one) => one.startsWith('  git reset')).trim()
  hook(box, 'pre-shell', 'PreToolUse', RESET, true)
  fs.writeFileSync(path.join(box.root, 'planning', '.ops-approval'), `${line}\n`)

  assert.equal(hook(box, 'pre-shell', 'PreToolUse', RESET, true).status, 0)
  assert.equal(hook(box, 'post-asked', 'PostToolUse', RESET, true).status, 0)
  const granted = lines(box.root, '.grant-log')
  assert.deepEqual(granted.map((one) => [one.via, one.item]), [['archivo', line]],
    'lo destrabó el archivo, no el diálogo')
  assert.deepEqual(lines(box.root, '.block-log').map((one) => one.decision), ['frenó', 'preguntó'])
})

test('fuera de una instancia no se escribe ningún rastro', () => {
  const box = instance('cauce-674-toolkit-', 'toolkit')
  assert.equal(hook(box, 'pre-shell', 'PreToolUse', RESET).status, 2)
  hook(box, 'pre-shell', 'PreToolUse', RESET, true)
  hook(box, 'post-asked', 'PostToolUse', RESET, true)
  assert.deepEqual(fs.readdirSync(path.join(box.root, 'planning')), [])
})

test('lo intentado se nombra corto en cada herramienta', () => {
  const { what } = require('../../engine/hooks/block-trail')
  const root = path.join(path.sep, 'repo')
  assert.equal(what({ tool_input: { command: 'TOKEN=abc npm publish --otp 123' } }, root), 'npm publish')
  assert.equal(what({ tool_input: { command: 'git push origin main' } }, root), 'git push')
  assert.equal(what({ tool_input: { command: 'git -C app -c a=b reset --hard' } }, root), 'git reset')
  assert.equal(what({ tool_input: { command: 'curl -H "Authorization: x" https://a' } }, root), 'curl')
  assert.equal(what({ tool_name: 'Bash', tool_input: { command: './deploy.sh prod' } }, root), 'Bash')
  assert.equal(what({ tool_input: { command: 'cd repo && git push origin main | tee x' } }, root),
    'cd ; git push ; tee')
  // Ni la segunda palabra de un programa sin subcomandos, ni lo que sigue a la primera línea.
  assert.equal(what({ tool_input: { command: 'echo mysecretpass | sudo -S rm x' } }, root), 'echo ; sudo')
  assert.equal(what({ tool_input: { command: 'cat > .env <<EOF\napikey hunterpass\nEOF' } }, root), 'cat')
  assert.equal(what({ tool_input: { command: 'git commit -m "fix\n\npassword changeme"' } }, root), 'git commit')
  assert.equal(what({ tool_input: { command: "echo 'a; hunter2pass more'" } }, root), 'echo')
  assert.equal(what({ tool_input: { command: 'curl -d "x=1&&token abc" https://a' } }, root), 'curl')
  assert.equal(what({ tool_name: 'Write', tool_input: { file_path: path.join(root, '.env') } }, root), 'Write .env')
  assert.equal(what({ tool_name: 'Edit', tool_input: { file_path: '/otro/a.js' } }, root), 'Edit /otro/a.js')
  assert.equal(what({ tool_name: 'mcp__jira__create', tool_input: { body: 'secreto' } }, root), 'mcp__jira__create')
})

// La marca sólo sirve si el `PostToolUse` que la lee corre para esa herramienta.
test('las herramientas que se marcan son las del matcher de post-asked', () => {
  const { AFTER } = require('../../engine/hooks/block-trail')
  const settings = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'automatization', 'runners', 'claude',
    'settings.json'), 'utf8'))
  for (const event of ['PostToolUse', 'PostToolUseFailure']) {
    const entry = settings.hooks[event].find((one) => one.hooks.some((hook) => /guard-asked-ran/.test(hook.command)))
    assert.deepEqual(entry.matcher.split('|').sort(), [...AFTER].sort(), event)
  }
})

test('lo que destraba el archivo no se anota si otro guard frena la misma llamada', () => {
  const box = instance('cauce-674-otro-freno-')
  const both = `${RESET} && cat .env`
  const said = hook(box, 'pre-shell', 'PreToolUse', both).stderr
  const line = said.split('\n').find((one) => one.startsWith('  git reset')).trim()
  fs.writeFileSync(path.join(box.root, 'planning', '.ops-approval'), `${line}\n`)
  assert.equal(hook(box, 'pre-shell', 'PreToolUse', both).status, 2, 'la credencial lo sigue frenando')
  assert.deepEqual(lines(box.root, '.grant-log'), [], 'no corrió: nada concedido')
  assert.deepEqual(lines(box.root, '.block-log').map((one) => one.guards), [['destructive'], ['secrets-shell']])
})

// Lo mismo dentro del proceso: sin eso la cobertura no ve `passed` ni las ramas de `ran`, que sólo corren en el hook.
test('en el proceso: el archivo se escribe al pasar y viaja en la marca al preguntar', () => {
  const BT = require('../../engine/hooks/block-trail')
  const box = instance('cauce-674-proceso-')
  const call = (command, event = 'PreToolUse') => ({ session_id: `s674-${process.pid}`, cwd: box.root,
    hook_event_name: event, tool_name: 'Bash', tool_input: { command } })
  const saved = process.env.OPS_ROOT
  process.env.OPS_ROOT = box.root
  try {
    BT.filed(box.root, call('a'), ['línea a', 'línea a'])
    BT.passed(call('a'))
    BT.passed(call('a'))
    assert.deepEqual(lines(box.root, '.grant-log').map((one) => [one.via, one.item]), [['archivo', 'línea a']])

    BT.filed(box.root, call('git clean -fd'), ['línea b'])
    BT.blocked(call('git clean -fd'), ['destructive'], 'preguntó')
    BT.ran(call('git clean -fd', 'PostToolUse'))
    assert.deepEqual(lines(box.root, '.grant-log').slice(1).map((one) => [one.via, one.item]),
      [['diálogo', 'git clean'], ['archivo', 'línea b']])

    BT.ran(call('git clean -fd', 'PostToolUse'))
    BT.blocked({}, ['x'])
    BT.blocked(null, ['x'])
    BT.filed('', call('a'), ['sin raíz'])
    BT.passed(null)
    assert.equal(lines(box.root, '.grant-log').length, 3, 'sin marca, sin entrada o sin raíz no se anota nada')
  } finally {
    if (saved === undefined) delete process.env.OPS_ROOT
    else process.env.OPS_ROOT = saved
  }
})
