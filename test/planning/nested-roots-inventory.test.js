'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tempRoot, run } = require('../support/environment')

// Un sidecar que declara la raíz del workspace y además los repos que contiene, cada uno con una credencial.
function workspace(roots) {
  const base = tempRoot('cauce-nested-roots-')
  for (const repo of ['bff', 'api']) {
    fs.mkdirSync(path.join(base, repo))
    fs.writeFileSync(path.join(base, repo, 'package.json'), `{"name":"${repo}"}\n`)
    fs.writeFileSync(path.join(base, repo, '.env.example'), `${repo.toUpperCase()}_TOKEN=\n`)
  }
  const ops = path.join(base, 'ws-ops')
  assert.equal(run(['init', ops, '--name', 'Ws', '--mode', 'sidecar', '--no-install']).status, 0)
  const configPath = path.join(ops, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))
  config.workspaceRoots = roots
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`)
  fs.writeFileSync(path.join(ops, 'organization', 'company.md'), '# Empresa\n\nWs hace cosas.\n')
  // `scan` con carpeta mira sólo esa carpeta; sin ella lee las raíces de la instancia, que es lo que se prueba.
  const json = (command) => JSON.parse(run(command === 'scan' ? ['scan', '--json'] : [command, ops, '--json'], ops)
    .stdout)
  const orphan = () => {
    const result = run(['check', path.join(ops, 'planning')])
    return (result.stdout + result.stderr).split('\n').find((line) => /credenciales por nombre sin dueño/.test(line))
  }
  return { ops, json, orphan }
}

// Caso 574.
test('una raíz declarada dentro de otra se lista una vez, con su nombre, en scan, onboard y check', () => {
  const { json, orphan } = workspace([
    { name: 'main', path: '..' }, { name: 'bff', path: '../bff' }, { name: 'api', path: '../api' },
  ])
  const scanned = json('scan').services.map((one) => one.path).sort()
  assert.deepEqual(scanned, ['api', 'bff'])
  const onboarded = json('onboard').servicios.map((one) => one.path).sort()
  assert.deepEqual(onboarded, ['api', 'bff'])
  const line = orphan()
  assert.match(line, /\(2, en bff, api\)/, 'en el orden en que se declaran')
  assert.doesNotMatch(line, /main\//)
})

// Sin declarar los repos, el de arriba es el único que los ve: no hay otra raíz que los nombre.
test('una raíz que contiene repos sin declararlos los sigue listando', () => {
  const { json } = workspace([{ name: 'main', path: '..' }])
  assert.deepEqual(json('scan').services.map((one) => one.path).sort(), ['bff', 'api'].sort())
})

// Un repo declarado por un enlace es el mismo que la raíz de arriba ve por su carpeta real.
test('una raíz declarada por un enlace también se saltea en la de arriba', () => {
  const { ops, json } = workspace([{ name: 'main', path: '..' }, { name: 'bff', path: '../bff-link' }])
  fs.symlinkSync(path.join(ops, '..', 'bff'), path.join(ops, '..', 'bff-link'))
  assert.deepEqual(json('scan').services.map((one) => one.path).sort(), ['bff', 'main/api'])
})
