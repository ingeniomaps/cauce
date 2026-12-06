'use strict'

// La fila de `HUMAN_ACTIONS.md` que figura resuelta sin que ninguna decisión haya quedado en disco (caso
// 121; por qué, en `unrecordedHumanActions`). De los tres defectos de enunciado que Ready encontró es el
// único mecanizable, porque lo contesta `git log` y no hace falta un agente para preguntarlo.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

test('check avisa una fila resuelta que ningún commit registró, y se calla sin repositorio', () => {
  const target = path.join(tempRoot('cauce-human-sin-commit-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const file = path.join(planning, 'HUMAN_ACTIONS.md')
  const base = fs.readFileSync(file, 'utf8')
  const row = (state) => `${base}| t-001 | ${state} | ops | dar de alta la cuenta |\n`
  const warnings = () => JSON.parse(run(['check', planning, '--json']).stdout)
    .warnings.filter((one) => /HUMAN_ACTIONS/.test(one))
  const git = (...args) => spawnSync('git', args, { cwd: target, encoding: 'utf8' })

  // Una instancia recién creada no es un repositorio, y ahí no hay historia que consultar: degrada sin
  // avisar de más, como hizo el 086 con las migraciones.
  fs.writeFileSync(file, row('resuelta'))
  assert.deepEqual(warnings(), [], 'sin repositorio no se inventa un aviso')

  fs.writeFileSync(file, row('pendiente'))
  for (const args of [['init', '-q'], ['config', 'user.email', 'prueba@ejemplo.invalid'],
    ['config', 'user.name', 'Prueba'], ['add', '-A'], ['commit', '-qm', 'la fila queda pendiente']]) {
    git(...args)
  }

  fs.writeFileSync(file, row('resuelta'))
  assert.deepEqual(warnings(), ['HUMAN_ACTIONS.md: t-001 figura resuelta y ningún commit la registró'],
    'pasó a resuelta sin que nada la decidiera, que es lo que Ready rechazaba tres fases más tarde')

  git('add', '-A')
  git('commit', '-qm', 'se resuelve la fila')
  assert.deepEqual(warnings(), [], 'con el commit que la registra, se calla')
})

// Por qué `git log -S` pierde la fila está junto a `unrecordedHumanActions` (caso 204). La fila tiene una
// `x` a 256 bytes de su final, que es lo que desborda la tabla; que el salto caiga sobre ella depende de lo
// que la precede, así que el relleno se busca en vez de fijarse: el molde cambia y la alineación con él.
test('una fila resuelta larga y commiteada no se avisa, aunque el pickaxe de git no la encuentre', () => {
  const target = path.join(tempRoot('cauce-human-fila-larga-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const file = path.join(planning, 'HUMAN_ACTIONS.md')
  const base = fs.readFileSync(file, 'utf8')
  const git = (...args) => spawnSync('git', args, { cwd: target, encoding: 'utf8' })
  const long = `| t-002 | resuelta | ops | x${'a'.repeat(254)} |`
  const content = (k) => `${base}| t-001 | pendiente | ops | ${'q'.repeat(k)}x${'q'.repeat(k)} |\n${long}\n`
  const empty = path.join(target, 'vacio')
  fs.writeFileSync(empty, '')
  const loses = (k) => {
    fs.writeFileSync(file, content(k))
    return !git('diff', '--no-index', '--stat', `-S${long}`, empty, file).stdout.trim()
  }
  const k = Array.from({ length: 400 }, (_, i) => i).find(loses)
  assert.ok(k !== undefined, 'ningún relleno reproduce el salto de kwset: si git lo arregló, esta prueba sobra')
  fs.rmSync(empty)
  fs.writeFileSync(file, content(k))
  for (const args of [['init', '-q'], ['config', 'user.email', 'prueba@ejemplo.invalid'],
    ['config', 'user.name', 'Prueba'], ['add', '-A'], ['commit', '-qm', 'la fila larga queda resuelta']]) {
    git(...args)
  }
  assert.equal(git('log', '--format=%h', `-S${long}`, '--', 'planning/HUMAN_ACTIONS.md').stdout.trim(), '',
    'la precondición: el pickaxe no la encuentra aunque está en el commit')
  const warnings = JSON.parse(run(['check', planning, '--json']).stdout)
    .warnings.filter((one) => /HUMAN_ACTIONS/.test(one))
  assert.deepEqual(warnings, [], 'está en HEAD, así que ningún aviso')
})

test('una fila resuelta con un comentario adentro se reconoce en el commit', () => {
  const target = path.join(tempRoot('cauce-human-comentario-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const file = path.join(planning, 'HUMAN_ACTIONS.md')
  const git = (...args) => spawnSync('git', args, { cwd: target, encoding: 'utf8' })
  fs.appendFileSync(file, '| t-001 | resuelta | ops | dar de alta la cuenta <!-- la dio Ana --> |\n')
  for (const args of [['init', '-q'], ['config', 'user.email', 'prueba@ejemplo.invalid'],
    ['config', 'user.name', 'Prueba'], ['add', '-A'], ['commit', '-qm', 'se resuelve con nota']]) {
    git(...args)
  }
  const warnings = JSON.parse(run(['check', planning, '--json']).stdout)
    .warnings.filter((one) => /HUMAN_ACTIONS/.test(one))
  assert.deepEqual(warnings, [], 'el parser lee la fila sin el comentario, y el commit se compara igual')
})

// Caso 351: una rama resuelve una fila de la tabla mientras otra agrega la suya al lado, y la fusión por unión
// deja las dos versiones. Por qué es un defecto, en el encabezado de `engine/planning/human-actions.js`.
test('check rechaza la fila que una fusión por unión devolvió a pendiente', () => {
  const target = path.join(tempRoot('cauce-human-union-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const file = path.join(planning, 'HUMAN_ACTIONS.md')
  const git = (...args) => {
    const out = spawnSync('git', ['-c', 'user.name=Prueba', '-c', 'user.email=prueba@ejemplo.invalid', ...args],
      { cwd: target, encoding: 'utf8' })
    assert.equal(out.status, 0, `git ${args.join(' ')}: ${out.stderr}`)
  }
  const edit = (change, message) => {
    fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')))
    git('add', 'planning/HUMAN_ACTIONS.md')
    git('commit', '-qm', message)
  }
  const add = (slug) => (text) => text.replace(/^\|---\|---\|---\|---\|$/m,
    (rule) => `${rule}\n| ${slug} | pendiente | Ready | decidir ${slug} |`)
  const revived = () => JSON.parse(run(['check', planning, '--json']).stdout).errors
    .filter((one) => /volvió a pendiente/.test(one))

  git('init', '-q', '-b', 'main')
  git('add', '.')
  git('commit', '-qm', 'base')
  edit(add('t-auth'), 'block t-auth')
  git('checkout', '-q', '-b', 'line/admin')
  edit(add('t-admin'), 'block t-admin')
  git('checkout', '-q', 'main')
  edit((text) => text.replace('| t-auth | pendiente |', '| t-auth | resuelta 2026-10-09 |'), 'resolve t-auth')
  assert.deepEqual(revived(), [], 'resuelta y sin juntar, no hay nada que decir')

  git('merge', '-q', 'line/admin', '-m', 'junta')
  const rows = fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.startsWith('| t-auth'))
  assert.equal(rows.length, 2, 'la precondición: la unión dejó las dos versiones de la fila')
  const [error, ...rest] = revived()
  assert.deepEqual(rest, [])
  assert.match(error, /HUMAN_ACTIONS: t-auth volvió a pendiente/)
  assert.match(error, /borrá la fila pendiente/, 'y dice qué hacer')

  // La misma tarea bloqueada otra vez por otro motivo es legítima: no es la misma fila.
  edit((text) => text.replace('| t-auth | pendiente | Ready | decidir t-auth |',
    '| t-auth | pendiente | QA | falta la cuenta de pruebas |'), 'otro bloqueo')
  assert.deepEqual(revived(), [])
})

// Caso 611.
test('el lector lee for y urgent, y sólo la urgent pendiente para otra persona la bloquea', () => {
  const HA = require('../../engine/planning/human-actions')
  const file = (fields, status = 'pendiente') => HA.parse('ana.x.md', `---\ntask: cobrar\nstatus: ${status}\n`
    + `origin: manual\n${fields}---\nDar acceso.\n`)
  const row = file('for: beto\nurgent: true\n')
  assert.deepEqual([row.task, row.for, row.urgent, row.action], ['cobrar', 'beto', 'true', 'Dar acceso.'])
  assert.equal(HA.blocksOther(row, 'ana'), true)
  assert.equal(HA.blocksOther(row, 'beto'), false, 'para quien la escribió no bloquea a nadie')
  assert.equal(HA.blocksOther(file('for: beto\n'), 'ana'), false, 'sin urgent')
  assert.equal(HA.blocksOther(file('urgent: true\n'), 'ana'), false, 'sin for')
  assert.equal(HA.blocksOther(file('for: beto\nurgent: "true"\n'), 'ana'), true, 'entre comillas')
  assert.equal(HA.blocksOther(file('for: beto\nurgent: true\n', 'resuelta'), 'ana'), false, 'resuelta')
  assert.deepEqual([file('').for, file('').urgent], ['', ''])
})
