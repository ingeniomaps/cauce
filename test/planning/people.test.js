'use strict'

// El registro de personas (`organization/people.json`): quién es cada valor de identidad, de qué equipos es cada
// persona, qué alcances lidera y qué roles cumple, y que `check` frene un registro que no se puede usar.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const PE = require('../../engine/planning/people')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')

const REGISTRY = {
  people: {
    ana: { name: 'Ana', github: 'ana-gh', ids: ['ana@example.com', '@ana (Ana Pérez)'], teams: ['pagos'] },
    'ana-2': { name: 'Ana', ids: ['otra.ana@example.com'], teams: ['pagos', 'envios'] },
    beto: { ids: ['beto@example.com'] },
  },
  leads: { global: ['beto'], pagos: ['ana'] },
  roles: { 'aprueba-produccion': ['beto', 'ana-2'] },
}

test('cada valor de identidad lleva a una sola clave, sin distinguir mayúsculas', () => {
  assert.deepEqual(PE.errors(REGISTRY), [])
  assert.equal(PE.resolve(REGISTRY, 'ANA@example.com'), 'ana')
  assert.equal(PE.resolve(REGISTRY, ' @ana (Ana Pérez) '), 'ana', 'CAUCE_OWNER puede ser un handle con nombre')
  assert.equal(PE.resolve(REGISTRY, 'ana-gh'), 'ana', 'el login de GitHub también')
  assert.equal(PE.resolve(REGISTRY, 'otra.ana@example.com'), 'ana-2', 'dos personas del mismo nombre no se confunden')
  assert.equal(PE.resolve(REGISTRY, 'nadie@example.com'), '')
  assert.equal(PE.resolve(null, 'ana@example.com'), '')
})

test('una persona trae sus equipos, lo que lidera y sus roles', () => {
  assert.deepEqual(PE.person(REGISTRY, 'ana'),
    { key: 'ana', name: 'Ana', github: 'ana-gh', teams: ['pagos'], leads: ['pagos'], roles: [] })
  assert.deepEqual(PE.person(REGISTRY, 'beto'),
    { key: 'beto', name: 'beto', github: '', teams: [], leads: ['global'], roles: ['aprueba-produccion'] })
  assert.equal(PE.person(REGISTRY, 'nadie'), null)
})

test('lo que impide usar el registro sale con el campo que hay que corregir', () => {
  const broken = {
    people: {
      'Ana.P': { ids: ['x@example.com'] },
      beto: { ids: ['X@example.com'], teams: ['global', 'pagos'] },
      caro: { ids: 'caro@example.com' },
      dani: 'dani@example.com',
    },
    leads: { envios: ['beto'], pagos: ['zoe'], global: 'beto' },
    roles: { beto: [], aprueba: 'caro' },
  }
  const found = PE.errors(broken)
  const has = (text) => assert.ok(found.some((one) => one.includes(text)), `falta «${text}» en:\n${found.join('\n')}`)
  has('la clave «Ana.P»')
  has('«x@example.com» es de Ana.P y de beto')
  has('people.beto.teams: «global»')
  has('people.caro.ids tiene que ser una lista')
  has('people.dani tiene que ser un objeto')
  has('leads.envios no es un equipo de nadie')
  has('leads.pagos nombra a «zoe»')
  has('el rol «beto» se llama igual que una persona')
  has('leads.global tiene que ser una lista de claves')
  has('roles.aprueba tiene que ser una lista de claves')
  assert.deepEqual(PE.errors({}), [`${PE.FILE}: falta \`people\`, un objeto con una entrada por persona`])
})

function instance(label) {
  const dir = tempRoot(label)
  fs.cpSync(path.join(TEMPLATE, 'planning'), path.join(dir, 'planning'), { recursive: true })
  fs.cpSync(path.join(TEMPLATE, 'organization'), path.join(dir, 'organization'), { recursive: true })
  fs.cpSync(path.join(TEMPLATE, 'integrations'), path.join(dir, 'integrations'), { recursive: true })
  fs.copyFileSync(path.join(TEMPLATE, 'ops.config.json'), path.join(dir, 'ops.config.json'))
  return dir
}

test('check frena un registro roto o ilegible y no dice nada sin registro', () => {
  const dir = instance('people-check')
  const planning = path.join(dir, 'planning')
  const before = run(['check', planning])
  assert.equal(before.status, 0, before.stderr)
  assert.doesNotMatch(before.stderr, /people\.json/)

  const file = path.join(dir, PE.FILE)
  fs.writeFileSync(file, JSON.stringify(REGISTRY))
  const valid = run(['check', planning])
  assert.equal(valid.status, 0, valid.stderr)

  fs.writeFileSync(file, JSON.stringify({ people: { 'Ana.P': {} } }))
  const broken = run(['check', planning])
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /✗ organization\/people\.json: la clave «Ana\.P»/)

  fs.writeFileSync(file, '{ people: ')
  const unreadable = run(['check', planning])
  assert.equal(unreadable.status, 1)
  assert.match(unreadable.stderr, /✗ organization\/people\.json: JSON inválido/)
})

// Caso 685.
test('un equipo no se llama igual que un rol ni que una persona', () => {
  const found = PE.errors({ people: { ana: { teams: ['pagos', 'beto'] }, beto: {} }, roles: { pagos: ['ana'] } })
  assert.ok(found.some((one) => one.includes('el equipo «pagos» se llama igual que un rol')), found.join('\n'))
  assert.ok(found.some((one) => one.includes('el equipo «beto» se llama igual que una persona')), found.join('\n'))
  assert.deepEqual(PE.errors({ people: { ana: { teams: ['pagos'] } }, roles: { aprueba: ['ana'] } }), [])
})
