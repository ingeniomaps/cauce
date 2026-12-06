'use strict'

// Caso 606: sin `CAUCE_RUNNER`, el id sale del árbol desde donde corre `ops`, y en `autobuild` cada agente corre en un
// shell propio. `--runner-id` es lo que el recorrido dicta en cada comando para que el id no dependa de ese `cd`.
// Sidecar y embebido, sin la clave `tasks`: el defecto no es del modo de tareas. El final, `--runner-root` (caso 608).

const { tempRoot, run, discard } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const git = (cwd, ...args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
const milestone = (slug, task, line = '') => `---\norder: 10\n${line ? `line: ${line}\n` : ''}---\n\n`
  + `## Hito ${slug} — ${slug}\n\n- [ ] **${task}** [lite] — Exportar sum. _Aceptación: sum(2, 3) da 5._ `
  + '(service: app)\n'

// La carpeta de la sesión, la instancia y el producto: tres cwd que sin la variable dan ids distintos.
function bench(mode, lines = null) {
  const outer = fs.realpathSync(tempRoot(`cauce-runner-id-${mode}-`))
  const app = path.join(outer, 'app')
  fs.mkdirSync(app)
  assert.equal(git(app, 'init', '-q').status, 0)
  const ops = mode === 'sidecar' ? path.join(outer, 'ops') : path.join(app, 'ops')
  const init = run(['init', ops, '--name', 'Demo', '--mode', mode, '--no-install'])
  assert.equal(init.status, 0, init.stderr)
  if (mode === 'sidecar') assert.equal(git(ops, 'init', '-q').status, 0)
  const planning = path.join(ops, 'planning')
  fs.mkdirSync(path.join(planning, 'backlog'), { recursive: true })
  fs.writeFileSync(path.join(planning, 'backlog', 'sumas.md'), milestone('sumas', 'sumar'))
  const config = JSON.parse(fs.readFileSync(path.join(ops, 'ops.config.json'), 'utf8'))
  assert.equal(config.tasks, undefined, 'sin la clave tasks')
  if (lines) {
    fs.writeFileSync(path.join(planning, 'backlog', 'admin.md'), milestone('admin', 'listar', 'admin'))
    fs.writeFileSync(path.join(ops, 'ops.config.json'), JSON.stringify({ ...config, lines }))
  }
  return { outer, app, ops, planning }
}
const as = (cwd, env, ...args) => run(args, cwd, { CAUCE_RUNNER: '', CAUCE_OWNER: 'ana@example.com', ...env })
const read = (cwd, planning, ...args) => {
  const result = as(cwd, {}, 'context', planning, '--json', ...args)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

test('con --runner-id, el comando corrido desde otra carpeta lee el mismo WIP y la misma reserva', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const { outer, app, ops, planning } = bench(mode)
    const own = read(ops, planning)
    assert.ok(own.runner, `${mode}: context --json dice con qué id contestó`)
    assert.equal(own.wipFile, read(ops, planning, '--runner-id', own.runner).wipFile, mode)
    // La precondición del caso: sin la bandera, desde afuera el id es otro.
    assert.notEqual(read(outer, planning).runner, own.runner, `${mode}: sin bandera el id depende del cwd`)

    const claim = as(ops, {}, 'claim', planning, 'sumar', '--runner-id', own.runner)
    assert.equal(claim.status, 0, `${mode}: ${claim.stderr}`)
    for (const cwd of [outer, app]) {
      const seen = read(cwd, planning, '--runner-id', own.runner)
      assert.deepEqual([seen.runner, seen.wipFile, seen.claimed, seen.task && seen.task.slug],
        [own.runner, own.wipFile, true, 'sumar'], `${mode}, desde ${cwd}`)
      assert.deepEqual(seen.taken || [], [], `${mode}: la reserva propia no figura tomada por otro runner`)
      const again = as(cwd, {}, 'claim', planning, 'sumar', '--runner-id', own.runner)
      assert.equal(again.status, 0, `${mode}, desde ${cwd}: ${again.stderr}`)
      assert.match(again.stdout, /= sumar ya era tuya/)
    }
    // Y sin la bandera, desde afuera, sigue siendo de «otro runner»: la bandera es lo que cambió.
    assert.equal(as(outer, {}, 'claim', planning, 'sumar').status, 1, mode)
    const released = as(app, {}, 'release', planning, 'sumar', '--runner-id', own.runner)
    assert.equal(released.status, 0, `${mode}: ${released.stderr}`)
  }
})

test('--runner-id se comporta como CAUCE_RUNNER: con la línea, y con el id que la persona exportó', () => {
  const { outer, ops, planning } = bench('sidecar', { admin: ['app'] })
  // Sesión de una línea sin la variable (casos 394 y 411): el id lleva la línea, y dictado vuelve a dar el mismo.
  const line = read(ops, planning, '--line', 'admin')
  assert.match(line.runner, /#line\/admin$/)
  const dictated = read(outer, planning, '--line', 'admin', '--runner-id', line.runner)
  assert.deepEqual([dictated.runner, dictated.wipFile, dictated.task.slug], [line.runner, line.wipFile, 'listar'])
  assert.equal(as(outer, {}, 'claim', planning, 'listar', '--line', 'admin', '--runner-id', line.runner).status, 0)
  assert.equal(read(ops, planning, '--line', 'admin').claimed, true, 'es la reserva de la sesión de la línea')

  // Con el id exportado (caso 429): context lo devuelve con la línea, y ese id dictado coincide.
  const exported = as(ops, { CAUCE_RUNNER: 'acme' }, 'context', planning, '--json', '--line', 'admin')
  const fixed = JSON.parse(exported.stdout).runner
  assert.equal(fixed, 'acme#line/admin')
  assert.equal(read(outer, planning, '--line', 'admin', '--runner-id', fixed).wipFile,
    JSON.parse(exported.stdout).wipFile)
  // Un id declarado sin línea suma la línea igual que la variable.
  assert.equal(read(outer, planning, '--line', 'admin', '--runner-id', 'acme').runner, 'acme#line/admin')
  assert.equal(read(outer, planning, '--runner-id', 'acme').runner, 'acme')
})

test('--runner-id vacío no cae en el id del cwd, y uno de varias líneas tampoco entra: se rechazan', () => {
  const { ops, planning } = bench('sidecar')
  for (const args of [['--runner-id'], ['--runner-id', ''], ['--runner-id', '  ']]) {
    const result = as(ops, {}, 'context', planning, '--json', ...args)
    assert.equal(result.status, 2, JSON.stringify(args))
    assert.match(result.stderr, /--runner-id necesita el id del runner/)
  }
  // Partido, el id escribiría campos de más en el frontmatter del reclamo.
  for (const id of ['r1\nowner: mallory', 'r1\rowner: mallory']) {
    const result = as(ops, {}, 'claim', planning, 'sumar', '--runner-id', id)
    assert.equal(result.status, 2, JSON.stringify(id))
    assert.match(result.stderr, /--runner-id va en una sola línea/)
    assert.equal(fs.existsSync(path.join(planning, 'claims', 'sumar.md')), false, 'no reservó')
  }
})

test('--runner-id manda sobre CAUCE_RUNNER, y un error de línea nombra la bandera, no la variable', () => {
  const { outer, ops, planning } = bench('sidecar', { admin: ['app'], pagos: ['app'] })
  assert.equal(JSON.parse(as(ops, { CAUCE_RUNNER: 'exportado' }, 'context', planning, '--json',
    '--runner-id', 'dictado').stdout).runner, 'dictado')
  assert.match(as(ops, {}, '--help').stdout, /--runner-id <id>: fija el id del runner y manda sobre CAUCE_RUNNER/)

  const crossed = as(outer, {}, 'context', planning, '--line', 'pagos', '--runner-id', 'acme#line/admin')
  assert.equal(crossed.status, 2)
  assert.match(crossed.stderr, /^--runner-id acme#line\/admin es el id de la línea admin, y pediste --line pagos: /)
  assert.match(crossed.stderr, /pasá el de pagos: --runner-id acme#line\/pagos/)
  assert.doesNotMatch(crossed.stderr, /CAUCE_RUNNER|variable|export/)
  const retired = as(outer, {}, 'context', planning, '--runner-id', 'acme#line/retirada')
  assert.equal(retired.status, 2)
  assert.match(retired.stderr, /^--runner-id acme#line\/retirada trae la línea retirada, que no está declarada/)
  assert.doesNotMatch(retired.stderr, /CAUCE_RUNNER|variable|export/)
  // Con la variable, los mensajes siguen nombrándola (casos 429 y 394).
  const env = as(outer, { CAUCE_RUNNER: 'acme#line/admin' }, 'context', planning, '--line', 'pagos')
  assert.match(env.stderr, /^CAUCE_RUNNER=acme#line\/admin es el id de la línea admin.*export CAUCE_RUNNER=/)
})

// Caso 608: `--runner-root`, la base que `autobuild` dicta mientras no conoce el id.
test('con --runner-root, el id es el de la raíz desde cualquier carpeta, también para reclamar', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const { outer, app, ops, planning } = bench(mode)
    const person = read(ops, planning)
    for (const cwd of [outer, app]) {
      const seen = read(cwd, planning, '--runner-root', ops)
      assert.deepEqual([seen.runner, seen.wipFile], [person.runner, person.wipFile], `${mode}, desde ${cwd}`)
    }
    const claim = as(outer, {}, 'claim', planning, 'sumar', '--runner-root', ops)
    assert.equal(claim.status, 0, `${mode}: ${claim.stderr}`)
    const after = read(ops, planning)
    assert.deepEqual([after.claimed, after.taken || []], [true, []], `${mode}: es la reserva de quien hizo cd`)
    // Relativa se resuelve contra el cwd, como cualquier ruta del CLI.
    assert.equal(read(outer, planning, '--runner-root', path.relative(outer, ops)).runner, person.runner, mode)
  }
})

test('--runner-root cede ante CAUCE_RUNNER, ante --runner-id y ante la línea', () => {
  const { outer, app, ops, planning } = bench('sidecar', { admin: ['app'] })
  const exported = as(outer, { CAUCE_RUNNER: 'exportado' }, 'context', planning, '--json', '--runner-root', ops)
  assert.equal(JSON.parse(exported.stdout).runner, 'exportado')
  assert.equal(read(outer, planning, '--runner-root', ops, '--runner-id', 'dictado').runner, 'dictado')
  // Con línea la base ya es la raíz de la instancia (caso 411): una raíz dictada distinta no la mueve.
  const line = read(ops, planning, '--line', 'admin')
  assert.match(line.runner, /#line\/admin$/)
  assert.equal(read(outer, planning, '--line', 'admin', '--runner-root', app).runner, line.runner)
})

test('--runner-root vacía, partida o que no es una carpeta se rechaza sin caer en el cwd', () => {
  const { ops, planning } = bench('sidecar')
  const file = path.join(ops, 'ops.config.json')
  for (const args of [['--runner-root'], ['--runner-root', ' '], ['--runner-root', `${ops}\nx`],
    ['--runner-root', path.join(ops, 'no-existe')], ['--runner-root', file]]) {
    const result = as(ops, {}, 'context', planning, '--json', ...args)
    assert.equal(result.status, 2, JSON.stringify(args))
    assert.match(result.stderr, /--runner-root /, JSON.stringify(args))
  }
  assert.match(as(ops, {}, '--help').stdout, /--runner-root <raíz>: [^]*Con --line no cambia\nnada/)
})

// El tradeoff del caso 608: la raíz escrita por un enlace, contra el `cd` de una persona.
test('una raíz escrita a través de un enlace da el mismo id que el cd de una persona, con git y sin git', () => {
  for (const withGit of [true, false]) {
    const { outer, ops, planning } = bench('sidecar')
    if (!withGit) discard(path.join(ops, '.git'))
    const link = path.join(outer, 'enlace')
    fs.symlinkSync(ops, link)
    const person = read(link, planning)
    assert.equal(person.runner, read(ops, planning).runner, 'la precondición: el cd por el enlace da la ruta física')
    const seen = read(outer, planning, '--runner-root', link)
    assert.deepEqual([seen.runner, seen.wipFile], [person.runner, person.wipFile], `git: ${withGit}`)
  }
})
