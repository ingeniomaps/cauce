'use strict'

// El rojo que ya estaba, declarado por raíz y gate (caso 241). Lo que se mide: que un gate declarado falle sin
// frenar el commit, que uno que no está declarado siga frenando, que una declaración mal escrita sea error y no
// una exención silenciosa, y que `check` liste cada una mientras exista.

const { tempRoot, run } = require('../support/environment')
const { git, initRepo, messageOf } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execute } = require('../../engine/hooks/run')
const KR = require('../../engine/core/known-red')

function repo(name, declared) {
  const dir = tempRoot(name)
  initRepo(dir)
  fs.mkdirSync(path.join(dir, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'planning', '.keep'), '')
  fs.writeFileSync(path.join(dir, '.gitignore'), 'planning/.verify-log\n')
  fs.writeFileSync(path.join(dir, 'ops.config.json'), JSON.stringify({
    project: 'x', mode: 'embedded', workspaceRoots: [{ name: 'app', path: '.' }], runner: { allowPush: false } }))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'exit 1', lint: 'exit 1' } }))
  fs.writeFileSync(path.join(dir, 'app.js'), 'module.exports = 1\n')
  if (declared) fs.writeFileSync(path.join(dir, 'planning', 'gate-known-red'), declared)
  git(['add', '-A'], dir)
  return dir
}
const commit = (dir) => ({ cwd: dir, tool_input: { command: 'git commit -m x' } })

test('un gate declarado en rojo no frena, y uno que no está declarado sí', () => {
  const both = repo('cauce-rojo-ambos-',
    'app: lint — once errores heredados · vence 2099-01-01\napp: test — suite rota en pagos · vence 2099-01-01\n')
  assert.doesNotThrow(() => execute('verify', commit(both)))
  const onlyLint = repo('cauce-rojo-lint-', '# heredado\napp: lint — once errores heredados · vence 2099-01-01\n')
  const message = messageOf('verify', commit(onlyLint))
  assert.match(message, /Verify falló en .*: test \(exit 1/)
  assert.doesNotMatch(message, /lint \(exit/, 'el declarado no aparece entre los que frenan')
  const other = repo('cauce-rojo-otra-raiz-', 'api: lint — de otra raíz · vence 2099-01-01\n')
  assert.match(messageOf('verify', commit(other)), /lint \(exit 1/, 'declarado para otra raíz no vale acá')
})

test('una declaración mal escrita es error, y no una exención silenciosa', () => {
  const planning = path.join(tempRoot('cauce-rojo-lectura-'), 'planning')
  fs.mkdirSync(planning)
  fs.writeFileSync(path.join(planning, KR.FILE), [
    'app: lint — ok · vence 2099-01-01', 'app: lint', 'app: tests — gate que no existe',
    'web: lint — raíz que no existe', '',
  ].join('\n'))
  const { entries, errors } = KR.readKnownRed(planning, ['app'])
  assert.deepEqual(entries, [{ root: 'app', gate: 'lint', reason: 'ok', expires: '2099-01-01' }])
  assert.deepEqual(errors, [
    'planning/gate-known-red:2: se escribe «<raíz>: <gate> — <motivo> · vence AAAA-MM-DD», y sin esa forma no '
      + 'declara nada',
    `planning/gate-known-red:3: el gate «tests» no existe; son ${KR.GATES.join(', ')}`,
    'planning/gate-known-red:4: la raíz «web» no está en workspaceRoots',
  ])
})

test('check lista cada rojo declarado mientras exista, y falla con uno mal escrito', () => {
  const target = path.join(tempRoot('cauce-rojo-check-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const name = JSON.parse(fs.readFileSync(path.join(target, 'ops.config.json'), 'utf8')).workspaceRoots[0].name
  fs.writeFileSync(path.join(planning, KR.FILE), `${name}: lint — once errores heredados · vence 2099-01-01\n`)
  const ok = JSON.parse(run(['check', planning, '--json']).stdout)
  assert.equal(ok.ok, true, JSON.stringify(ok.errors))
  assert.ok(ok.warnings.includes(`planning/gate-known-red: ${name} lint está en rojo declarado y no frena el `
    + 'commit (once errores heredados)'), JSON.stringify(ok.warnings))
  fs.writeFileSync(path.join(planning, KR.FILE), `${name}: lint\n`)
  assert.equal(JSON.parse(run(['check', planning, '--json']).stdout).ok, false)
})

// Caso 560: un rojo declarado vence. Una exención que no vence se pudre, y detrás de un gate declarado un rojo nuevo
// no frena. Renovarla es volver a decidirla, no arrastrarla. Caso 585: las tres formas de fila sin fecha legible.
test('un rojo declarado vence: vencido o sin una fecha válida no cuenta, y el bloqueo lo nombra', () => {
  const planning = path.join(tempRoot('cauce-rojo-vence-'), 'planning')
  fs.mkdirSync(planning)
  fs.writeFileSync(path.join(planning, KR.FILE), [
    'app: lint — heredado · vence 2026-12-01', 'app: test — suite rota · vence 2026-11-01', 'app: build — sin fecha',
    'app: typecheck — fecha imposible · vence 2026-13-40', 'app: verify — con mayúscula · Vence 2026-12-01',
    'app: make ci — flaky · vence 2026-12-01 (revisar)', '',
  ].join('\n'))
  const read = KR.readKnownRed(planning, ['app'], '2026-11-24')
  assert.deepEqual(read.entries.map((one) => [one.gate, one.expires]),
    [['lint', '2026-12-01'], ['verify', '2026-12-01']])
  assert.ok(read.entries.every((one) => one.expires), 'ninguna fila sin fecha cuenta como declarada')
  assert.deepEqual(read.expired.map((one) => [one.gate, one.expires]), [['test', '2026-11-01']])
  assert.deepEqual(read.undated.map((one) => one.gate), ['build', 'typecheck', 'make ci'])
  assert.deepEqual(read.errors, [
    'planning/gate-known-red:3: «app: build» no dice cuándo vence, y desde 0.126.0 sin fecha no cuenta; agregá '
      + '«· vence AAAA-MM-DD» al final',
    'planning/gate-known-red:4: «vence 2026-13-40» no es una fecha, y sin una fecha que se lea la línea no cuenta',
    'planning/gate-known-red:6: el vencimiento va al final de la línea, «· vence AAAA-MM-DD» y nada después, y sin '
      + 'una fecha que se lea la línea no cuenta',
  ])
  // El mismo día del vencimiento todavía cuenta: vence al terminar ese día.
  const lint = (today) => KR.readKnownRed(planning, ['app'], today).entries.some((one) => one.gate === 'lint')
  assert.equal(lint('2026-12-01'), true)
  assert.equal(lint('2026-12-02'), false, 'y al día siguiente ya no')

  const dir = repo('cauce-rojo-vencido-', 'app: lint — heredado · vence 2020-01-01\napp: test — suite rota\n')
  const message = messageOf('verify', commit(dir))
  assert.match(message, /lint \(exit 1/, 'el vencido vuelve a frenar')
  assert.match(message, /lint estaba declarado en rojo hasta el 2020-01-01/)
  assert.match(message, /test \(exit 1/, 'el que no tiene fecha también frena')
  assert.match(message, /test está declarado en rojo sin una fecha de vencimiento que se lea, y así no cuenta/)
})

// Caso 560: el vencimiento se cuenta con el día del huso que declara la instancia del commit, aunque el CLI haya
// anotado otra raíz antes. Kiritimati (UTC+14) y Etc/GMT+12 (UTC-12) están siempre en días distintos.
test('verify vence un rojo con el día de su propia instancia', () => {
  const { useRoot } = require('../../engine/cli/io')
  const day = (zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date())
  const west = tempRoot('cauce-rojo-oeste-')
  fs.writeFileSync(path.join(west, 'ops.config.json'), JSON.stringify({ project: 'w', mode: 'embedded',
    timeZone: 'Etc/GMT+12' }))
  const dir = repo('cauce-rojo-huso-', `app: lint — heredado · vence ${day('Etc/GMT+12')}\n`)
  const config = path.join(dir, 'ops.config.json')
  const declared = JSON.parse(fs.readFileSync(config, 'utf8'))
  fs.writeFileSync(config, JSON.stringify({ ...declared, timeZone: 'Pacific/Kiritimati' }))
  git(['add', '-A'], dir)
  useRoot(west)
  try {
    assert.match(messageOf('verify', commit(dir)), /lint estaba declarado en rojo hasta el/)
  } finally {
    useRoot('')
  }
})

test('check falla con el rojo sin fecha y avisa el vencido', () => {
  const target = path.join(tempRoot('cauce-rojo-check-vence-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const name = JSON.parse(fs.readFileSync(path.join(target, 'ops.config.json'), 'utf8')).workspaceRoots[0].name
  fs.writeFileSync(path.join(planning, KR.FILE),
    `${name}: lint — viejo · vence 2020-01-01\n${name}: test — sin fecha\n`)
  const said = JSON.parse(run(['check', planning, '--json']).stdout)
  assert.equal(said.ok, false, 'una fila sin fecha es un error')
  assert.match(said.errors.join('\n'), new RegExp(`«${name}: test» no dice cuándo vence`))
  const warnings = said.warnings.join('\n')
  assert.match(warnings, new RegExp(`${name} lint venció el 2020-01-01 y vuelve a frenar`))
  // Lo que 0.125.0 decía de la fila sin fecha: que estaba declarada y que dejaría de contar. Ya no cuenta.
  assert.doesNotMatch(warnings, new RegExp(`${name} test está en rojo declarado`))
  assert.doesNotMatch(warnings, /deja de contar en la minor siguiente/)
})
