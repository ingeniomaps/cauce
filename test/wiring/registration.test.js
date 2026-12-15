'use strict'

// Qué dicen `install` y `doctor` de una copia del plugin registrada para todo el usuario. Por qué sobra está en
// `engine/automation/registration.js` (caso 392). `HOME` va a un temporal: la copia vive bajo el home, y una prueba
// no lee ni escribe el de quien la corre (R23).

const { tempRoot, linkEngine } = require('../support/environment')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const CLI = path.resolve(__dirname, '..', '..', 'engine', 'cli', 'ops.js')
const quiet = { warn() {}, error() {}, log() {} }

function antigravityProject(name) {
  const base = tempRoot(name)
  const home = path.join(base, 'home')
  const workspace = path.join(base, 'repo')
  const target = path.join(workspace, 'ops')
  fs.mkdirSync(home)
  fs.mkdirSync(workspace)
  const env = { ...process.env, HOME: home }
  for (const key of ['NODE_TEST_CONTEXT', 'OPS_ROOT', 'CLAUDE_PROJECT_DIR']) delete env[key]
  const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })
  assert.equal(runCli(['init', target, '--name', 'P', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(target)
  const plugin = path.join(workspace, '.agents', 'plugins', 'cauce')
  const registered = path.join(home, '.gemini', 'config', 'plugins', 'cauce')
  // Lo que hacía `agy plugin install .agents/plugins/cauce`: copiar el plugin a la carpeta del usuario.
  const register = () => fs.cpSync(plugin, registered, { recursive: true })
  return { home, target, register, runCli }
}

function doctorWithHome(home, target) {
  const A = require('../../engine/automation')
  const before = process.env.HOME
  process.env.HOME = home
  try { return A.doctor(target, 'antigravity', quiet) } finally { process.env.HOME = before }
}

test('install no pide registrar el plugin a nivel global', () => {
  const project = antigravityProject('cauce-registro-')
  const install = project.runCli(['automation', 'install', project.target, 'antigravity'])
  assert.equal(install.status, 0, install.stderr)
  assert.doesNotMatch(install.stdout + install.stderr, /agy plugin install/)
  assert.deepEqual(doctorWithHome(project.home, project.target).errors, [])
})

test('una copia registrada a nivel global sobra, y doctor dice cómo quitarla', () => {
  const project = antigravityProject('cauce-registro-global-')
  assert.equal(project.runCli(['automation', 'install', project.target, 'antigravity']).status, 0)
  project.register()
  const stray = doctorWithHome(project.home, project.target).errors
  assert.ok(stray.some((error) => /toda carpeta/.test(error) && /agy plugin uninstall cauce/.test(error)),
    stray.join('\n'))
  // Al instalar es una advertencia: el plugin del proyecto ya quedó bien, lo que sobra está afuera.
  const again = project.runCli(['automation', 'install', project.target, 'antigravity'])
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout + again.stderr, /agy plugin uninstall cauce/)
})

test('un plugin ajeno que se llama cauce no es asunto de doctor', () => {
  const project = antigravityProject('cauce-registro-ajeno-')
  assert.equal(project.runCli(['automation', 'install', project.target, 'antigravity']).status, 0)
  const foreign = path.join(project.home, '.gemini', 'config', 'plugins', 'cauce')
  fs.mkdirSync(foreign, { recursive: true })
  fs.writeFileSync(path.join(foreign, 'hook.js'), 'process.stdout.write("{}")\n')
  assert.deepEqual(doctorWithHome(project.home, project.target).errors, [])
})

// Los hooks de Codex que nadie confió (caso 434), con un `CODEX_HOME` propio de la prueba donde se los confía; por qué
// no el de quien la corre, en `test/support/environment.js`. Qué cuenta como confiado, en `trustProblems`.
test('doctor da error con los hooks de Codex sin confiar, y calla cuando están confiados', () => {
  // Real: `doctor` compara contra la ruta real, y un temporal que pasa por un enlace no la daría.
  const base = fs.realpathSync(tempRoot('cauce-codex-trust-'))
  const codexHome = path.join(base, 'codex-home')
  const workspace = path.join(base, 'repo')
  const target = path.join(workspace, 'ops')
  fs.mkdirSync(codexHome)
  fs.mkdirSync(workspace)
  const env = { ...process.env, CODEX_HOME: codexHome }
  for (const key of ['NODE_TEST_CONTEXT', 'OPS_ROOT', 'CLAUDE_PROJECT_DIR']) delete env[key]
  const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })
  assert.equal(runCli(['init', target, '--name', 'P', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(target)
  assert.equal(runCli(['automation', 'install', target, 'codex']).status, 0)
  const hooks = path.join(workspace, '.codex', 'hooks.json')

  const untrusted = runCli(['automation', 'doctor', target, 'codex'])
  assert.notEqual(untrusted.status, 0)
  assert.match(`${untrusted.stdout}${untrusted.stderr}`, /7 hook\(s\) de .*hooks\.json sin confiar en .*config\.toml/)

  // Confiados los siete como los anota Codex —una entrada por hook, con su evento en snake_case—, calla. Con uno
  // de menos, lo cuenta.
  const keys = ['pre_tool_use:0:0', 'pre_tool_use:1:0', 'user_prompt_submit:0:0', 'stop:0:0', 'stop:0:1',
    'session_end:0:0', 'session_end:0:1']
  const entry = (key) => `[hooks.state."${hooks}:${key}"]\ntrusted_hash = "sha256:x"\n`
  const project = `[projects."${workspace}"]\ntrust_level = "trusted"\n`
  fs.writeFileSync(path.join(codexHome, 'config.toml'), keys.map(entry).join('\n'))
  const hooksOnly = runCli(['automation', 'doctor', target, 'codex'])
  assert.doesNotMatch(`${hooksOnly.stdout}${hooksOnly.stderr}`, /sin confiar/)
  assert.match(`${hooksOnly.stdout}${hooksOnly.stderr}`, /no es un proyecto confiado/,
    'falta confiar el proyecto (caso 583)')
  fs.writeFileSync(path.join(codexHome, 'config.toml'), [project, ...keys.map(entry)].join('\n'))
  const trusted = runCli(['automation', 'doctor', target, 'codex'])
  assert.doesNotMatch(`${trusted.stdout}${trusted.stderr}`, /sin confiar|no es un proyecto confiado/)
  fs.writeFileSync(path.join(codexHome, 'config.toml'), [project, ...keys.slice(1).map(entry)].join('\n'))
  const one = runCli(['automation', 'doctor', target, 'codex'])
  assert.match(`${one.stdout}${one.stderr}`, /1 hook\(s\) de .* sin confiar/)
})

// Lo que `trustProblems` hace con lo que no tiene la forma esperada: sin `CODEX_HOME` busca en el home —un temporal
// acá, nunca el de quien corre la prueba—, y un `hooks.json` ilegible o con otra forma no inventa hooks que faltan.
test('la confianza de Codex sin CODEX_HOME se busca en el home, y un hooks.json raro no cuenta hooks', () => {
  const { registrationProblems } = require('../../engine/automation/registration')
  const runner = require('../../automatization/runners/codex/manifest.json')
  const base = fs.realpathSync(tempRoot('cauce-codex-trust-forma-'))
  const file = path.join(base, 'hooks.json')
  const previous = { CODEX_HOME: process.env.CODEX_HOME, HOME: process.env.HOME }
  delete process.env.CODEX_HOME
  process.env.HOME = base
  try {
    fs.writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ command: 'x' }] }] } }))
    assert.match(registrationProblems({ configTarget: file }, runner).join('\n'),
      new RegExp(`1 hook\\(s\\) .* sin confiar en ${path.join(base, '.codex', 'config.toml')}`))
    fs.mkdirSync(path.join(base, '.codex'))
    fs.writeFileSync(path.join(base, '.codex', 'config.toml'), `[hooks.state."${file}:pre_tool_use:0:0"]\n`
      + `[projects."${path.dirname(base)}"]\ntrust_level = "trusted"\n`)
    assert.deepEqual(registrationProblems({ configTarget: file }, runner), [])
    const shapes = ['{', '{}', JSON.stringify({ hooks: { PreToolUse: 'x' } }),
      JSON.stringify({ hooks: { Stop: [{}] } })]
    for (const shape of shapes) {
      fs.writeFileSync(file, shape)
      assert.deepEqual(registrationProblems({ configTarget: file }, runner), [], shape)
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

// La confianza del proyecto (caso 583), con las rutas que midió el caso. Qué cuenta y por qué, en
// `projectTrustProblems`.
test('doctor da error con el proyecto de Codex sin confiar: vale la carpeta o su raíz git, no una de arriba', () => {
  const { registrationProblems } = require('../../engine/automation/registration')
  const runner = require('../../automatization/runners/codex/manifest.json')
  const base = fs.realpathSync(tempRoot('cauce-codex-proyecto-'))
  const root = path.join(base, 'repo')
  const dir = path.join(root, 'ops')
  const file = path.join(dir, '.codex', 'hooks.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ command: 'x' }] }] } }))
  const home = path.join(base, 'codex-home')
  fs.mkdirSync(home)
  const previous = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  const hooks = `[hooks.state."${file}:pre_tool_use:0:0"]\ntrusted_hash = "sha256:x"\n`
  const problems = (...projects) => {
    fs.writeFileSync(path.join(home, 'config.toml'), [hooks, ...projects].join('\n'))
    return registrationProblems({ configTarget: file }, runner).join('\n')
  }
  const entry = (where, level = 'trusted') => `[projects."${where}"]\ntrust_level = "${level}"\n`
  try {
    assert.match(problems(), new RegExp(`${dir} no es un proyecto confiado en ${path.join(home, 'config.toml')}`))
    assert.equal(problems(entry(dir)), '')
    assert.match(problems(entry(dir, 'untrusted')), /no es un proyecto confiado/)
    // Vacía la tabla del proyecto, el `trust_level` de la siguiente no es suyo.
    assert.match(problems(`[projects."${dir}"]\n`, entry(base)), /no es un proyecto confiado/)
    assert.match(problems(entry(root)), /no es un proyecto confiado/, 'sin git, la de arriba no cuenta')
    fs.mkdirSync(path.join(root, '.git'))
    assert.equal(problems(entry(root)), '', 'con git, la raíz cuenta')
    assert.equal(problems(entry(dir, 'untrusted'), entry(root)), '', 'con dos entradas, basta una confiada')
    assert.match(problems(entry(base)), /no es un proyecto confiado/, 'la de arriba de la raíz git, no')
    // Comentada, una línea no confía nada.
    assert.match(problems(`[projects."${dir}"]\n# trust_level = "trusted"\n`), /no es un proyecto confiado/)
    assert.match(problems(`# [projects."${dir}"]\ntrust_level = "trusted"\n`), /no es un proyecto confiado/)
    // Abierta por un enlace, Codex compara la ruta real: la del enlace no confía.
    const link = path.join(base, 'enlace')
    fs.symlinkSync(root, link)
    const linked = path.join(link, 'ops', '.codex', 'hooks.json')
    const viaLink = (...projects) => {
      fs.writeFileSync(path.join(home, 'config.toml'), [hooks.replace(file, linked), ...projects].join('\n'))
      return registrationProblems({ configTarget: linked }, runner).join('\n')
    }
    assert.equal(viaLink(entry(root)), '')
    assert.match(viaLink(entry(link)), /no es un proyecto confiado/)
    assert.match(viaLink(entry(path.join(link, 'ops'))), /no es un proyecto confiado/)
    // Un worktree confiado por su repo principal.
    const main = path.join(base, 'principal')
    const worktree = path.join(base, 'worktree')
    fs.mkdirSync(path.join(main, '.git', 'worktrees', 'w'), { recursive: true })
    fs.writeFileSync(path.join(main, '.git', 'worktrees', 'w', 'commondir'), '../..\n')
    const inTree = path.join(worktree, 'ops', '.codex', 'hooks.json')
    fs.mkdirSync(path.dirname(inTree), { recursive: true })
    fs.writeFileSync(inTree, fs.readFileSync(file))
    fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'w')}\n`)
    fs.writeFileSync(path.join(home, 'config.toml'), [hooks.replace(file, inTree), entry(main)].join('\n'))
    assert.deepEqual(registrationProblems({ configTarget: inTree }, runner), [])
    // Un `commondir` absoluto que nombra el principal por un enlace: vale su ruta real.
    const mainLink = path.join(base, 'enlace-principal')
    fs.symlinkSync(main, mainLink)
    const meta = path.join(base, 'meta', 'w')
    fs.mkdirSync(meta, { recursive: true })
    fs.writeFileSync(path.join(meta, 'commondir'), `${path.join(mainLink, '.git')}\n`)
    fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${meta}\n`)
    assert.deepEqual(registrationProblems({ configTarget: inTree }, runner), [])
    // Un `.git` que no apunta a nada, o a un principal que ya no está, no confía nada.
    const unconfirmed = /no es un proyecto confiado/
    fs.writeFileSync(path.join(worktree, '.git'), 'otra cosa\n')
    assert.match(registrationProblems({ configTarget: inTree }, runner).join('\n'), unconfirmed)
    fs.writeFileSync(path.join(meta, 'commondir'), `${path.join(base, 'borrado', '.git')}\n`)
    fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${meta}\n`)
    assert.match(registrationProblems({ configTarget: inTree }, runner).join('\n'), unconfirmed)
    // Sin hooks instalados no hay nada que confiar; y un config.toml ilegible lo dice en vez de darlo por sin confiar.
    assert.deepEqual(registrationProblems({ configTarget: path.join(base, 'no-esta', 'hooks.json') }, runner), [])
    fs.rmSync(path.join(home, 'config.toml'))
    fs.mkdirSync(path.join(home, 'config.toml'))
    assert.match(registrationProblems({ configTarget: file }, runner).join('\n'),
      /no se pudo leer .*config\.toml \(EISDIR\)/)
  } finally {
    if (previous === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previous
  }
})

// La regla del plugin sin `trigger` (caso 459). Por qué importa, en `frontmatterProblems`.
test('la regla del plugin de Antigravity se instala con trigger, y doctor da error si lo pierde', () => {
  const project = antigravityProject('cauce-regla-trigger-')
  assert.equal(project.runCli(['automation', 'install', project.target, 'antigravity']).status, 0)
  const rule = path.join(path.dirname(project.target), '.agents', 'plugins', 'cauce', 'rules', 'cauce.md')
  const { frontmatter } = require('../../engine/core/frontmatter')
  assert.equal(frontmatter(fs.readFileSync(rule, 'utf8')).trigger, 'always_on')
  assert.doesNotMatch(doctorWithHome(project.home, project.target).errors.join('\n'), /trigger/)

  fs.writeFileSync(rule, fs.readFileSync(rule, 'utf8').replace(/^---\n[\s\S]*?\n---\n+/, ''))
  const errors = doctorWithHome(project.home, project.target).errors.join('\n')
  assert.match(errors, /rules\/cauce\.md: .*trigger.*always_on, model_decision, glob o manual/)

  // Sin el archivo, el que avisa es «falta», no éste; y un runner sin artefactos no tiene nada que mirar.
  fs.rmSync(rule)
  assert.doesNotMatch(doctorWithHome(project.home, project.target).errors.join('\n'), /trigger/)
  const { registrationProblems } = require('../../engine/automation/registration')
  assert.deepEqual(registrationProblems({ install: project.target }, {}), [])
})
