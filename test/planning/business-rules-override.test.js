'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tempRoot, run } = require('../support/environment')

function instance() {
  const target = path.join(tempRoot('cauce-br-override-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const rules = path.join(planning, 'business-rules')
  const system = fs.readdirSync(path.join(rules, 'system')).find((name) => name.startsWith('BR-OPS-002-'))
  const original = fs.readFileSync(path.join(rules, 'system', system), 'utf8')
  const check = () => {
    const result = run(['check', planning])
    return { status: result.status, output: result.stdout + result.stderr }
  }
  return { planning, rules, system, original, check }
}

// Caso 573.
test('una regla de negocio que reemplaza a una del sistema no falla por su ID', () => {
  const { rules, system, original, check } = instance()

  fs.writeFileSync(path.join(rules, system), original)
  const same = check()
  assert.equal(same.status, 0, same.output)
  assert.match(same.output, /sobrescribe BR-OPS-002-[^\n]*\(override explícito\)/)
  assert.doesNotMatch(same.output, /BR-OPS-002 duplicado/)

  fs.rmSync(path.join(rules, system))
  fs.writeFileSync(path.join(rules, 'BR-OPS-002-nuestra.md'), original)
  const renamed = check()
  assert.equal(renamed.status, 0, `el mismo ID con otro nombre también reemplaza: ${renamed.output}`)
  assert.doesNotMatch(renamed.output, /BR-OPS-002 duplicado/)
})

test('un ID repetido entre archivos que no se reemplazan sigue siendo error', () => {
  const { rules, original, check } = instance()
  fs.writeFileSync(path.join(rules, 'BR-ACME-001-a.md'), original.replaceAll('BR-OPS-002', 'BR-ACME-001'))
  fs.writeFileSync(path.join(rules, 'BR-ACME-002-b.md'), original.replaceAll('BR-OPS-002', 'BR-ACME-001'))
  const twice = check()
  assert.notEqual(twice.status, 0)
  assert.match(twice.output, /BR-ACME-001 duplicado en business-rules\/BR-ACME-001-a\.md/)

  // Una propia con un ID que ya declara una del sistema, sin llamarse como ella, no la reemplaza: choca.
  fs.rmSync(path.join(rules, 'BR-ACME-002-b.md'))
  fs.writeFileSync(path.join(rules, 'BR-ACME-003-c.md'), original)
  const collision = check()
  assert.notEqual(collision.status, 0)
  assert.match(collision.output, /BR-OPS-002 duplicado/)
})

// Una ADR del sistema no se reemplaza por nombre: pisarla borra el registro de que se decidió. El camino es una ADR
// propia que declare la excepción, y `check` lo dice en vez de llamarlo override.
test('una ADR con el nombre de una del sistema no se ofrece como override', () => {
  const { planning, check } = instance()
  const adr = path.join(planning, 'adr')
  const label = fs.readdirSync(path.join(adr, 'system')).find((name) => name.endsWith('.md'))
  fs.copyFileSync(path.join(adr, 'system', label), path.join(adr, label))
  const result = check()
  assert.notEqual(result.status, 0)
  assert.doesNotMatch(result.output, /adr\/[^\n]*\(override explícito\)/)
  assert.match(result.output, /ADR propia que documente la excepción/)
})
