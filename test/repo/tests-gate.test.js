'use strict'

// Caso 767: el gate de pruebas de este repositorio, `.claude/hooks/tests.js`, corrido como lo corre el harness sobre un
// repositorio de prueba con pruebas diminutas que anotan si corrieron. Lo que se mide es qué corre en cada momento.

const { tempRoot } = require('../support/environment')
const { git, initRepo } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const GATE = path.resolve(__dirname, '..', '..', '.claude', 'hooks', 'tests.js')

// Una prueba por carpeta que anota su nombre; `red` la deja en rojo, y también `OPS_SKIP_VERIFY` o el directorio del
// proyecto, que la suite no tiene que recibir. `npm test` anota `suite` y corre todas.
function bench(prefix) {
  const root = tempRoot(prefix)
  initRepo(root)
  const log = path.join(root, '.git', 'ran')
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), text)
  }
  const probe = (folder, red = false) => put(`test/${folder}/probe.test.js`, "require('node:test')('p', () => {"
    + ` require('node:fs').appendFileSync(${JSON.stringify(log)}, '${folder}\\n')`
    + `${red ? "; throw new Error('rojo')" : ''}`
    + "; if (process.env.OPS_SKIP_VERIFY || process.env.CLAUDE_PROJECT_DIR || process.env.CAUCE_HOOK_TIMEOUT)"
    + " throw new Error('apagada') })\n")
  for (const folder of ['repo', 'instance', 'hooks', 'cli']) probe(folder)
  put('package.json', JSON.stringify({ name: 'b', scripts: {
    test: `echo suite >> ${log} && node --test "test/**/*.test.js"` } }))
  put('engine/hooks/a.js', 'module.exports = 1\n')
  put('engine/core/b.js', 'module.exports = 1\n')
  put('docs/x.md', 'x\n')
  put('CHANGELOG.md', 'c\n')
  git(['add', '.'], root)
  git(['commit', '-qm', 'init'], root)
  const run = (command, env = {}, args = []) => {
    fs.writeFileSync(log, '')
    const input = JSON.stringify({ session_id: 's', cwd: root, tool_name: 'Bash', tool_input: { command },
      hook_event_name: 'PreToolUse' })
    const done = spawnSync(process.execPath, [GATE, ...args], { input, encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, CAUCE_VERIFY_LOCK: path.join(root, '.git', 'lock'), ...env } })
    const ran = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean)
    return { code: done.status, ran: [...new Set(ran)].sort().join(' ') || 'nada', err: done.stderr }
  }
  return { root, put, probe, run, stage: (...files) => git(['add', ...files], root) }
}

test('un commit corre test/repo y lo que lee su cambio; uno sin carpeta declarada, la suite', () => {
  const b = bench('cauce-gate-commit-')
  b.put('docs/x.md', 'y\n')
  b.stage('docs/x.md')
  assert.deepEqual(b.run('git commit -m x'), { code: 0, ran: 'instance repo', err: '' }, 'documentación')
  b.put('engine/hooks/a.js', 'module.exports = 2\n')
  b.stage('engine/hooks/a.js')
  assert.deepEqual(b.run('git commit -m x'), { code: 0, ran: 'hooks instance repo', err: '' }, 'hooks y docs')
  git(['reset', '-q', '--', 'docs/x.md'], b.root)
  assert.equal(b.run('git commit -m x').ran, 'hooks repo', 'sólo hooks')
  b.put('CHANGELOG.md', 'd\n')
  b.stage('CHANGELOG.md')
  assert.equal(b.run('git commit -m x').ran, 'hooks instance repo', 'el CHANGELOG no pide la suite entera')
  git(['reset', '-q', '--', 'CHANGELOG.md'], b.root)
  b.put('test/tools/coverage-baseline.json', '{}\n')
  b.stage('test/tools/coverage-baseline.json')
  assert.equal(b.run('git commit -m x').ran, 'hooks repo', 'el piso de cobertura no pide la suite entera')
  git(['reset', '-q', '--', 'test/tools/coverage-baseline.json'], b.root)
  // Con rutas lee lo que el commit graba (caso 766): el código stageado no entra en un commit de la documentación.
  assert.equal(b.run('git commit -m x -- docs/x.md').ran, 'instance repo')
  b.put('engine/core/b.js', 'module.exports = 2\n')
  b.stage('engine/core/b.js')
  assert.equal(b.run('git commit -m x').ran, 'cli hooks instance repo suite'.split(' ').sort().join(' '),
    'una carpeta sin pruebas declaradas corre la suite entera')
  assert.equal(b.run('git commit -m x', { OPS_SKIP_VERIFY: '1' }).ran, 'nada')
  const broken = spawnSync(process.execPath, [GATE], { input: '{no es json', encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: b.root } })
  assert.equal(broken.status, 2, 'un gate que no entiende su entrada bloquea')
})

test('test/repo en rojo frena el commit antes de correr lo demás', () => {
  const b = bench('cauce-gate-repo-rojo-')
  b.probe('repo', true)
  b.put('engine/hooks/a.js', 'module.exports = 2\n')
  b.stage('test/repo/probe.test.js', 'engine/hooks/a.js')
  const done = b.run('git commit -m x')
  assert.equal(done.code, 2)
  assert.equal(done.ran, 'repo')
  assert.match(done.err, /BLOQUEADO: test\/repo en rojo[\s\S]*OPS_SKIP_VERIFY=1/)
  // Con rutas se prueba lo que git graba, que es lo de disco, y no lo stageado (caso 766).
  b.probe('repo')
  b.stage('test/repo/probe.test.js')
  b.probe('repo', true)
  assert.equal(b.run('git commit -m x -- test/repo/probe.test.js').code, 2)
})

// Caso 774.
test('el gate frena antes de que Claude Code lo corte, y lo que dice sirve acá', () => {
  const b = bench('cauce-gate-plazo-')
  b.put('test/repo/slow.test.js', "require('node:test')('p', () => new Promise((done) => setTimeout(done, 20000)))\n")
  b.stage('test/repo/slow.test.js')
  const passing = bench('cauce-gate-plazo-ajeno-')
  passing.put('engine/hooks/a.js', 'module.exports = 2\n')
  passing.stage('engine/hooks/a.js')
  assert.deepEqual(passing.run('git commit -m x', {}, ['7200']), { code: 0, ran: 'hooks repo', err: '' })
  const began = Date.now()
  const late = b.run('git commit -m x', {}, ['6'])
  assert.ok(Date.now() - began < 6000, 'frenó después del corte')
  assert.equal(late.code, 2)
  assert.match(late.err, /BLOQUEADO: test\/repo no terminó: Claude Code corta este hook a los 0\.1 min/)
  assert.doesNotMatch(late.err, /automation install|workspaceRoots/, 'manda a lo que acá no existe')
  // El que espera el candado también: la otra suite puede durar más que el plazo.
  const lock = path.join(b.root, '.git', 'lock')
  fs.writeFileSync(lock, String(process.pid))
  b.put('docs/x.md', 'sin stagear\n')
  const tmp = tempRoot('cauce-gate-plazo-tmp-')
  const leftCopies = () => fs.readdirSync(tmp).filter((one) => one.startsWith('ops-verify-'))
  const waited = b.run('git commit -m x', { TMPDIR: tmp }, ['4'])
  assert.equal(waited.code, 2)
  assert.match(waited.err, /otro verify corre en esta máquina[\s\S]*Claude Code corta este hook/)
  assert.doesNotMatch(waited.err, /automation install/)
  assert.deepEqual(leftCopies(), [], 'frenar esperando dejaba la copia del árbol en el temporal')
  fs.rmSync(lock)
})

// El número va dos veces: como tope, que lee Claude Code, y como argumento, que lee el gate. Y con comillas, porque un
// clon puede estar en una ruta con espacios (caso 773).
test('los hooks de este repositorio corren en una ruta con espacios, y el gate recibe su tope', () => {
  const settings = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', '.claude', 'settings.json'), 'utf8'))
  const hooks = Object.values(settings.hooks).flat().flatMap((group) => group.hooks)
  const gate = hooks.find((one) => one.command.includes('/tests.js'))
  assert.equal(gate.command.split(' ').at(-1), String(gate.timeout))
  const { HOOK_SECONDS } = require('../../engine/hooks/deadline')
  assert.equal(gate.timeout, HOOK_SECONDS)
  const dir = path.join(tempRoot('cauce-hooks-propios-'), 'mi clon')
  for (const { command } of hooks) {
    const file = command.match(/\/((?:\.claude|automatization)\/hooks\/[\w-]+\.(?:js|sh))/)[1]
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), file.endsWith('.js') ? 'process.exit(7)\n' : '#!/bin/sh\nexit 7\n',
      { mode: 0o755 })
    assert.equal(spawnSync('sh', ['-c', command], { env: { ...process.env, CLAUDE_PROJECT_DIR: dir } }).status, 7,
      command)
  }
})

test('una prueba que el commit borra no se pide', () => {
  const b = bench('cauce-gate-borra-')
  git(['rm', '-q', 'test/hooks/probe.test.js'], b.root)
  assert.deepEqual(b.run('git commit -m x'), { code: 0, ran: 'repo', err: '' })
})

test('un gate que no carga el motor bloquea, no deja pasar', () => {
  const lone = path.join(tempRoot('cauce-gate-suelto-'), '.claude', 'hooks', 'tests.js')
  fs.mkdirSync(path.dirname(lone), { recursive: true })
  fs.copyFileSync(GATE, lone)
  const done = spawnSync(process.execPath, [lone], { input: '{}', encoding: 'utf8' })
  assert.equal(done.status, 2)
  assert.match(done.stderr, /BLOQUEADO: el gate de pruebas falló/)
})

// La quita que hace el caso: un rojo en otra carpeta ya no frena el commit, y lo tiene que frenar el push.
test('un rojo de otra carpeta pasa el commit y lo frena el push; un árbol que ya pasó no se vuelve a correr', () => {
  const b = bench('cauce-gate-push-')
  b.probe('cli', true)
  b.put('engine/hooks/a.js', 'module.exports = 2\n')
  git(['add', 'test/cli/probe.test.js'], b.root)
  git(['commit', '-qm', 'cli rojo'], b.root)
  b.stage('engine/hooks/a.js')
  assert.equal(b.run('git commit -m x').code, 0, 'el commit de hooks no corre test/cli')
  // Commit y push en un comando: la suite corre sobre lo que el commit graba.
  const both = b.run('git commit -m x && git push origin HEAD')
  assert.deepEqual([both.code, /la suite en rojo/.test(both.err)], [2, true], 'commit y push juntos')
  git(['commit', '-qm', 'hooks'], b.root)
  // Un commit que no graba nada nuevo no mide nada, así que el push mide `HEAD`.
  assert.equal(b.run('git commit --allow-empty -m x && git push origin HEAD').code, 2, 'commit vacío y push')
  assert.match(b.run('git commit -m x; git push origin "HEAD"').err, /la suite en rojo/,
    'commit que falla, ref entre comillas')
  const red = b.run('git push origin HEAD')
  assert.equal(red.code, 2)
  assert.match(red.err, /la suite en rojo/)
  // Lo que se empuja es la rama que se nombra, no la que está en el checkout; un borrado no lleva árbol.
  git(['branch', 'rojo'], b.root)
  b.probe('cli')
  git(['add', 'test/cli/probe.test.js'], b.root)
  git(['commit', '-qm', 'cli verde'], b.root)
  assert.equal(b.run('git push origin rojo').code, 2, 'otra rama, en rojo')
  b.put('engine/hooks/a.js', 'module.exports = 3\n')
  b.stage('engine/hooks/a.js')
  assert.equal(b.run('git commit -m x && git push origin rojo').code, 2,
    'el commit verde no tapa la rama que se empuja')
  git(['reset', '-q', '--', 'engine/hooks/a.js'], b.root)
  assert.equal(b.run('git push origin --delete rojo').ran, 'nada', 'un borrado')
  assert.equal(b.run('git push origin :rojo').ran, 'nada', 'un borrado por refspec')
  assert.deepEqual([b.run('git push origin HEAD').code, b.run('git push -u origin HEAD').ran], [0, 'nada'],
    'el mismo árbol ya pasó')
  // Lo que empujan `--all` y `--tags` son ramas y tags, no `HEAD`: la rama roja que no está en el checkout frena.
  assert.equal(b.run('git push --all origin').code, 2, 'todas las ramas')
  assert.equal(b.run("git push origin 'refs/heads/*:refs/heads/*'").code, 2, 'un refspec con patrón')
  git(['tag', 'rojo-t', 'rojo'], b.root)
  git(['branch', '-D', 'rojo'], b.root)
  assert.equal(b.run('git push --tags origin').code, 2, 'los tags')
  const other = bench('cauce-gate-push-ajeno-')
  other.probe('cli', true)
  git(['add', 'test/cli/probe.test.js'], other.root)
  git(['commit', '-qm', 'rojo'], other.root)
  assert.equal(b.run(`git -C ${other.root} push origin HEAD`).code, 0, 'un push de otro repositorio no es de este gate')
})

test('lo que empuja un push con opciones que llevan valor o que eligen ramas y tags', () => {
  const { pushedRefs } = require(GATE)
  const cases = [
    ['git push -o ci.skip origin main', ['main']],
    ['git push --push-option x origin main', ['main']],
    ['git push --push-option=x origin main', ['main']],
    ['git push --receive-pack x origin main', ['main']],
    ['git push --repo origin main', ['HEAD']],
    ['git push --repo=origin main', ['HEAD']],
    ['git push --all origin', ['refs/heads/']],
    ['git push --branches origin', ['refs/heads/']],
    ['git push --mirror origin', ['refs/heads/', 'refs/tags/']],
    ["git push origin 'refs/heads/*:refs/heads/*'", ['refs/heads/*']],
    ['git push --tags origin', ['refs/tags/']],
    ['git push --tags origin main', ['refs/tags/', 'main']],
  ]
  for (const [command, refs] of cases) assert.deepEqual(pushedRefs(command), refs, command)
})
