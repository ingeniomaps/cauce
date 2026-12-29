'use strict'

// Caso 773: el runner le pasa el comando del hook a un shell, y una ruta con un espacio sin comillas se parte ahí. El
// hook salía con 127, que en Claude Code no frena, y ningún guard corría. Cada comando instalado se corre acá como lo
// corre su runner. `HOME` va a un temporal porque `install` mira el de quien corre la prueba (R23).

const { tempRoot, linkEngine } = require('../support/environment')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { guardProblems } = require('../../engine/automation/project-guards')

const CLI = path.resolve(__dirname, '..', '..', 'engine', 'cli', 'ops.js')
const CONFIG = { claude: '.claude/settings.json', gemini: '.gemini/settings.json', codex: '.codex/hooks.json' }
const quoted = (text) => `'${text.replace(/'/g, `'\\''`)}'`

// Una instancia en `<temporal>/<folder>`, con los runners pedidos. En sidecar, la sesión se abre un nivel arriba.
function instance(name, folder, mode, runners) {
  const base = tempRoot(name)
  const target = path.join(base, folder)
  const env = { ...process.env, HOME: path.join(base, 'home'), XDG_CONFIG_HOME: path.join(base, 'home', '.config') }
  for (const key of ['NODE_TEST_CONTEXT', 'OPS_ROOT', 'CLAUDE_PROJECT_DIR', 'CLAUDECODE']) delete env[key]
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key]
  fs.mkdirSync(env.HOME, { recursive: true })
  const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })
  assert.equal(runCli(['init', target, '--name', 'P', '--mode', mode, '--no-install']).status, 0)
  linkEngine(target)
  for (const runner of runners) {
    const installed = runCli(['automation', 'install', target, runner])
    assert.equal(installed.status, 0, installed.stderr)
  }
  return { target, env, runCli, session: mode === 'sidecar' ? path.dirname(target) : target }
}

const commandsOf = (file) => Object.values(JSON.parse(fs.readFileSync(file, 'utf8')).hooks || {})
  .flatMap((groups) => groups.flatMap((group) => group.hooks.map((hook) => hook.command)))

// Claude Code le da la ruta al shell como variable de entorno; Gemini CLI 0.63.0 la reemplaza en el texto, ya
// entrecomillada; y Codex la lleva escrita.
function runAs(runner, command, { session, env }, input) {
  const text = runner === 'gemini' ? command.replace(/\$GEMINI_PROJECT_DIR/g, () => quoted(session)) : command
  return spawnSync('sh', ['-c', text], { input: JSON.stringify(input), encoding: 'utf8', cwd: session,
    env: runner === 'claude' ? { ...env, CLAUDE_PROJECT_DIR: session } : env })
}

// La carpeta de la instancia, y con ella la raíz que Codex lleva escrita, con lo que un shell interpreta.
for (const [mode, folder] of [['embedded', 'mi proyecto'], ['sidecar', 'mi ops'], ['sidecar', 'o$HOME`x`']]) {
  test(`en ${mode}, con la instancia en «${folder}», los hooks de cada runner corren y frenan`, () => {
    const bench = instance('cauce-espacio-', folder, mode, Object.keys(CONFIG))
    for (const [runner, file] of Object.entries(CONFIG)) {
      const commands = commandsOf(path.join(bench.session, file))
      // La sesión es propia: acá corre `guard-chat`, y su mensaje aprobaría lo que otra prueba frenó en la misma.
      const input = { session_id: `espacio-${runner}-${process.pid}`, cwd: bench.session,
        tool_name: runner === 'gemini' ? 'run_shell_command' : 'Bash',
        tool_input: { command: 'git push --force origin main' } }
      assert.ok(commands.length > 4, runner)
      for (const command of commands) {
        const ran = runAs(runner, command, bench, { ...input, hook_event_name: 'Otro', prompt: 'x' })
        assert.notEqual(ran.status, 127, `${runner}: ${command}\n${ran.stderr}`)
      }
      const shell = commands.find((one) => one.includes('guard-shell.sh'))
      const stopped = runAs(runner, shell, bench,
        { ...input, hook_event_name: runner === 'gemini' ? 'BeforeTool' : 'PreToolUse' })
      assert.equal(stopped.status, 2, `${runner}: ${stopped.stderr}`)
      assert.match(stopped.stderr, /BLOQUEADO/, runner)
    }
  })
}

// Una instalación anterior tiene las mismas entradas sin comillas: son las de esta instancia, y no las de otra.
test('una entrada sin comillas se reconoce como propia al reinstalar, en doctor y al desinstalar', () => {
  const { target, runCli } = instance('cauce-espacio-antes-', 'mi proyecto', 'embedded', ['claude'])
  const file = path.join(target, CONFIG.claude)
  const now = fs.readFileSync(file, 'utf8')
  const before = JSON.parse(now)
  const unquote = (hook) => ({ ...hook, command: hook.command.replace(/"/g, '') })
  for (const groups of Object.values(before.hooks)) for (const group of groups) group.hooks = group.hooks.map(unquote)
  before.hooks.Stop.push({ hooks: [{ type: 'command', command: 'echo mio' }] })
  const old = `${JSON.stringify(before, null, 2)}\n`
  assert.notEqual(old.replace(/"/g, ''), now)
  assert.match(old, /"command": "\$CLAUDE_PROJECT_DIR\/automatization/)

  fs.writeFileSync(file, old)
  const doctor = runCli(['automation', 'doctor', target, 'claude'])
  assert.notEqual(doctor.status, 0, 'doctor daba por operativo un adaptador cuyos guards no corren')
  const again = runCli(['automation', 'install', target, 'claude'])
  assert.equal(again.status, 0, again.stderr)
  assert.doesNotMatch(again.stdout, /obsoleta/, 'la entrada vuelve, sólo que con comillas')
  const commands = commandsOf(file)
  assert.equal(commands.filter((one) => one.includes('guard-shell.sh')).length, 1)
  assert.ok(commands.includes('echo mio'))

  fs.writeFileSync(file, old)
  assert.equal(runCli(['automation', 'uninstall', target, 'claude']).status, 0)
  assert.deepEqual(commandsOf(file), ['echo mio'])

  // La forma que recomienda Claude Code, que alguien pudo escribir a mano: se reemplaza por la nuestra.
  const whole = now.replace(/\\"(\$CLAUDE_PROJECT_DIR\/)\\"(automatization\/hooks\/[\w-]+\.sh)/g, '\\"$1$2\\"')
  assert.match(whole, /hooks\/guard-shell\.sh\\" 7200"/)
  fs.writeFileSync(file, whole)
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)
  assert.equal(commandsOf(file).filter((one) => one.includes('guard-shell.sh')).length, 1)
  fs.writeFileSync(file, whole)
  assert.equal(runCli(['automation', 'uninstall', target, 'claude']).status, 0)
  assert.equal(fs.existsSync(file) && commandsOf(file).length > 0, false, 'quedan las arregladas a mano')
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)

  // Y una con comillas que quedó con otro argumento, que es como la deja una versión que cambie el plazo.
  fs.writeFileSync(file, now.replace(/ 7200"/g, ' 60"'))
  assert.match(fs.readFileSync(file, 'utf8'), /guard-shell\.sh 60"/)
  assert.equal(runCli(['automation', 'uninstall', target, 'claude']).status, 0)
  assert.equal(fs.existsSync(file) && commandsOf(file).length > 0, false)
})

// Con la carpeta compartida por dos instancias, las comillas no pueden volver iguales a dos árboles distintos.
test('dos instancias en una carpeta con espacios no se confunden', () => {
  const { target, session, runCli } = instance('cauce-espacio-dos-', 'ops a', 'sidecar', ['claude'])
  const other = path.join(session, 'ops b')
  assert.equal(runCli(['init', other, '--name', 'Q', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(other)
  const refused = runCli(['automation', 'install', other, 'claude'])
  assert.notEqual(refused.status, 0)
  assert.match(refused.stderr, /apuntando a \$CLAUDE_PROJECT_DIR\/ops a\//)
  const file = path.join(session, CONFIG.claude)
  const before = fs.readFileSync(file, 'utf8')
  assert.equal(runCli(['automation', 'uninstall', other, 'claude']).status, 0)
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'sacar una no toca las entradas de la otra')
  assert.equal(runCli(['automation', 'uninstall', target, 'claude']).status, 0)
  assert.equal(fs.existsSync(file) && commandsOf(file).length > 0, false)
})

// El doble registro se busca por la ruta del script, que con un espacio se leía cortada.
test('un guard del proyecto en una ruta con espacios, también registrado en el runner, se avisa', () => {
  const { target, session } = instance('cauce-espacio-doble-', 'mi ops', 'sidecar', ['claude'])
  fs.mkdirSync(path.join(target, 'guards'), { recursive: true })
  fs.writeFileSync(path.join(target, 'guards', 'mio.sh'), '#!/bin/sh\n', { mode: 0o755 })
  const config = path.join(target, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')),
    guards: { 'pre-shell': ['guards/mio.sh'] } }))
  for (const command of ['"$CLAUDE_PROJECT_DIR/mi ops/guards/mio.sh" x',
    'bash "$CLAUDE_PROJECT_DIR"/"mi ops"/guards/mio.sh', "'mi ops/guards/mio.sh'", 'mi\\ ops/guards/mio.sh',
    `bash -c '"$CLAUDE_PROJECT_DIR/mi ops"/guards/mio.sh x'`]) {
    const found = { errors: [], warnings: [] }
    guardProblems(target, { hooks: { PreToolUse: [{ hooks: [{ command }] }] } }, 'x', session, found)
    assert.equal(found.warnings.length, 1, command)
  }
})
