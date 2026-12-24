'use strict'

// El guard que frena un cambio de identidad de `gh`. Vive en `.claude/` y no en `engine/` —es de este repositorio, y
// en el motor bajaría a toda empresa en su próximo `upgrade`— así que no lo cubre nada del paquete; esta prueba existe
// para que igual tenga una.
//
// Se lo ejecuta como lo ejecuta el harness, con el JSON del PreToolUse por stdin y mirando el código
// de salida: lo que decide es `exit 2`, y afirmar sobre el fuente daría por buena una condición mal
// cableada.

const { tempRoot } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const HOOK = path.resolve(__dirname, '..', '..', '.claude', 'hooks', 'gh-identity.js')

// El `.envrc` no viaja con el repositorio, así que la carpeta del proyecto se arma acá y no se toma de la raíz: en
// CI no lo hay, y en esta máquina sí.
const DECLARED = tempRoot('cauce-gh-envrc-')
fs.writeFileSync(path.join(DECLARED, '.envrc'), 'export GH_TOKEN="$(gh auth token --user probe)"\n')
const UNDECLARED = tempRoot('cauce-gh-sin-envrc-')

function run(command, project = DECLARED) {
  const done = spawnSync(process.execPath, [HOOK], {
    input: JSON.stringify({ tool_input: { command } }), encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: project },
  })
  return { blocked: done.status === 2, exitCode: done.status, stderr: done.stderr }
}

// El push resuelve la cuenta por el remoto y pasa a secas. `gh` la toma del `.envrc`, que en una sesión de agente sólo
// carga `direnv exec .`: lo que va por ahí pasa, y nombrarlo dentro de un texto no es invocarlo.
test('el push a secas y un `gh` por `direnv exec .` pasan', () => {
  for (const command of [
    'direnv exec . gh pr list',
    'direnv exec . gh api user -q .login',
    'direnv exec ./ gh run list --limit 5',
    'git log --oneline -1 && direnv exec . gh pr create --fill',
    'direnv exec . gh auth status',
    'git push -u origin fix/x',
    'git remote set-url origin git@github.com:ingeniomaps/cauce.git',
    'git push git@github.com:ingeniomaps/cauce.git fix/x',
    'grep -n "gh pr list" AGENTS.md',
    'git commit -m "docs: explain gh pr view"',
    "cat > msg.txt <<'EOF'\ngh pr merge 1\nEOF",
    'which gh',
    'ls ghost/',
  ]) {
    const done = run(command)
    assert.equal(done.blocked, false, `no debería bloquear: ${command}\n${done.stderr}`)
  }
})

// También las lecturas: por qué no se distingue lo que escribe lo dice el guard.
test('un `gh` que no va por `direnv exec .` se bloquea', () => {
  for (const command of [
    'gh pr list',
    'gh api user -q .login',
    'gh auth status',
    'cd /tmp && gh run list',
    'git log && gh pr create --fill',
    'GH_TOKEN=x gh pr view 1',
    'env gh pr list',
    'command gh pr merge 1',
    'echo 1 | xargs -n1 gh pr close',
    'echo $(gh api user -q .login)',
    'bash -c "gh pr list"',
    'direnv exec ../otro-proyecto gh pr list',
    '/opt/homebrew/bin/gh pr merge 1',
  ]) {
    const done = run(command)
    assert.equal(done.blocked, true, `debería bloquear: ${command}`)
    assert.match(done.stderr, /direnv exec \. gh/, `el bloqueo nombra la salida: ${command}`)
  }
})

// Quien clona el repositorio no tiene el `.envrc` de esta máquina, y a veces ni direnv: ahí `gh` corre con su propia
// cuenta y no hay otra que pisar. Cambiar la identidad sí se frena igual, porque no depende de qué declare la carpeta.
test('sin `.envrc` en la carpeta, `gh` a secas pasa y cambiar de cuenta no', () => {
  for (const command of ['gh pr list', 'command gh pr merge 1', '/opt/homebrew/bin/gh api user']) {
    const done = run(command, UNDECLARED)
    assert.equal(done.blocked, false, `no debería bloquear sin .envrc: ${command}\n${done.stderr}`)
  }
  const switched = run('gh auth login', UNDECLARED)
  assert.equal(switched.blocked, true, 'un cambio de cuenta se frena con o sin .envrc')
  assert.doesNotMatch(switched.stderr, /direnv/, 'sin .envrc el bloqueo no manda por direnv')
  assert.match(run('gh auth login').stderr, /direnv exec \. gh/, 'con .envrc sí nombra esa salida')
})

// El guard está en un repositorio público: su mensaje habla de la carpeta, no de la cuenta de quien lo escribió.
test('ningún bloqueo nombra una cuenta', () => {
  for (const command of ['gh pr list', 'gh auth login']) {
    assert.doesNotMatch(run(command).stderr, /ingeniomaps/, `el bloqueo de ${command} no nombra una cuenta`)
  }
})

// Un separador dentro de comillas no separa nada: un `gh auth` que es texto de búsqueda no es un comando. Bloqueó una
// lectura inocua el 2026-08-31, y un guard que salta cuando no debe es el que se termina desactivando.
test('un `gh auth` que es texto de búsqueda, y no un comando, no se bloquea', () => {
  for (const command of [
    'grep -n "push\\|gh auth login\\|force" AGENTS.md',
    "grep -E 'gh auth refresh|git push' Makefile",
    'echo "nunca: gh auth refresh -s workflow"',
    'rg "gh auth login" docs/',
  ]) {
    const done = run(command)
    assert.equal(done.blocked, false, `no debería bloquear: ${command}\n${done.stderr}`)
  }
})

// El hueco que deja vaciar las comillas: un ejecutor recibe su comando como cadena, así que ahí se
// analiza la línea entera y se prefiere el falso positivo al agujero.
test('un `gh auth` escondido dentro de un ejecutor sigue bloqueándose', () => {
  for (const command of [
    'bash -c "gh auth login"',
    "sh -c 'gh auth refresh -s workflow'",
    'eval "gh auth switch -u otra"',
  ]) {
    assert.equal(run(command).blocked, true, `debería bloquear: ${command}`)
  }
})

// Un guard que no entiende su entrada bloquea, nunca permite.
test('una entrada que no se entiende bloquea en vez de dejar pasar', () => {
  const done = spawnSync(process.execPath, [HOOK], { input: 'no soy json', encoding: 'utf8' })
  assert.equal(done.status, 2, 'stdin ilegible tiene que bloquear')
})

// Lo destapó el commit que arregló el caso del ejecutor: su mensaje **explicaba** esa forma, la palabra
// `bash` del texto encendió la excepción, y el guard bloqueó un `git commit`. El cuerpo de un heredoc
// es lo que se escribe en un archivo, no un comando; prosa que cita un comando es el caso común.
test('un comando citado dentro de un heredoc es texto, no una invocación', () => {
  const heredoc = [
    "cat > msg.txt <<'EOF'",
    'fix(hooks): the guard reads commands',
    '',
    'That leaves a hole where a runner takes its command as a string,',
    'so bash -c "gh auth login" gets the whole line analysed instead.',
    'EOF',
    'git commit -F msg.txt',
  ].join('\n')
  const done = run(heredoc)
  assert.equal(done.blocked, false, `no debería bloquear un heredoc de prosa\n${done.stderr}`)
})
// El hueco que dejaba sacar todo heredoc del análisis: cuando quien lo recibe es un shell, ese cuerpo
// sí se ejecuta. Lo decide la línea que abre el heredoc, no el heredoc.
test('un heredoc que alimenta un shell sí es un comando', () => {
  for (const command of [
    "bash <<'EOF'\ngh auth login\nEOF",
    'sh <<EOF\ngh auth refresh -s workflow\nEOF',
    "bash -s <<'EOF'\ncd /tmp\ngh auth setup-git\nEOF",
  ]) {
    const done = run(command)
    assert.equal(done.blocked, true, `debería bloquear:\n${command}`)
  }
})

// El control del caso de arriba: si la regla se afinara de más, esto empezaría a fallar y avisaría
// que lo ganado en precisión se pagó frenando el uso normal.
test('el mismo cuerpo escrito a un archivo sigue siendo texto', () => {
  const done = run("cat > script.sh <<'EOF'\ngh auth login\nEOF")
  assert.equal(done.blocked, false, `no debería bloquear:\n${done.stderr}`)
})
// Un `.sh` en un nombre de archivo no es un shell. Con la excepción del ejecutor buscando la palabra
// suelta, ese punto alcanzaba para apagar el vaciado de comillas y bloquear una lectura inocua: el
// guard ya lo hacía antes de tocar los heredocs, y ninguna prueba lo miraba.
test('un archivo .sh nombrado no convierte el texto en un comando', () => {
  for (const command of [
    'cat deploy.sh | grep "gh auth login"',
    'grep -n "gh auth" scripts/release.sh',
  ]) {
    const done = run(command)
    assert.equal(done.blocked, false, `no debería bloquear: ${command}`)
  }
})

// Cambiar la cuenta de `gh` o su helper es cambiar de identidad, y el scope `workflow` no se consigue nunca.
test('cambiar la identidad o la credencial de gh se bloquea, lleve o no GH_TOKEN', () => {
  for (const command of [
    'GH_TOKEN="$GITHUB_PAT_CAUCE" gh auth refresh -s workflow',
    'GH_TOKEN=x gh auth login --web',
    'GH_TOKEN=x gh auth switch -u otra',
    'GH_TOKEN=x gh auth setup-git',
    'GH_TOKEN=x gh auth logout',
    'gh auth refresh -s workflow',
    'gh auth login',
  ]) {
    assert.equal(run(command).blocked, true, `debería bloquear: ${command}`)
  }
})

// Aprobar una corrida o una review es la API, nunca un botón: el navegador abre la sesión de quien esté logueado ahí.
// Lo sostiene el permiso, no este guard, y se comprueba que siga declarado.
// Son dos navegadores, la extensión de Chrome y el panel integrado de la app, y los dos tienen la sesión de alguien.
test('los dos navegadores están negados en este repositorio', () => {
  const settings = JSON.parse(require('node:fs').readFileSync(
    path.resolve(__dirname, '..', '..', '.claude', 'settings.json'), 'utf8'))
  const deny = (settings.permissions || {}).deny || []
  for (const server of ['mcp__claude-in-chrome', 'mcp__Claude_Browser']) {
    assert.ok(deny.includes(server), `settings.json tiene que negar ${server}`)
  }
})
