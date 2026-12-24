'use strict'

// Qué devuelve y qué escribe `ops machine` (caso 759), sobre instancias de `init` sin árbol de tareas.

const { tempRoot, run, runAsync, linkEngine } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const instance = (name) => {
  const root = path.join(tempRoot(name), 'demo-ops')
  const made = run(['init', root, '--name', 'Demo', '--mode', 'sidecar', '--no-install'])
  assert.equal(made.status, 0, made.stderr)
  return root
}
const local = (root) => JSON.parse(fs.readFileSync(path.join(root, 'ops.config.local.json'), 'utf8'))

test('ops machine crea el id que falta, lo guarda y dice dónde se declara', () => {
  const root = instance('cauce-machine-new-')
  assert.equal(fs.existsSync(path.join(root, 'ops.config.local.json')), false)
  const made = run(['machine', root, '--json'])
  assert.equal(made.status, 0, made.stderr)
  const out = JSON.parse(made.stdout)
  assert.match(out.id, /^[a-z0-9][a-z0-9-]{2,39}$/)
  assert.equal(out.created, true)
  assert.equal(local(root).machine, out.id)
  const text = run(['machine', root])
  assert.equal(text.status, 0, text.stderr)
  assert.match(text.stdout, new RegExp(`organization/machines/${out.id}\\.json`))
})

test('ops machine devuelve el id que ya había sin cambiarlo', () => {
  const root = instance('cauce-machine-kept-')
  fs.writeFileSync(path.join(root, 'ops.config.local.json'), JSON.stringify({ machine: 'maq-ana-01' }))
  const again = JSON.parse(run(['machine', root, '--json']).stdout)
  assert.deepEqual(again, { id: 'maq-ana-01', created: false })
  assert.equal(local(root).machine, 'maq-ana-01')
})

test('ops machine no reescribe un ops.config.local.json que no se puede leer', () => {
  const root = instance('cauce-machine-broken-')
  fs.writeFileSync(path.join(root, 'ops.config.local.json'), '{ roto')
  const done = run(['machine', root])
  assert.equal(done.status, 2)
  assert.match(done.stderr, /no se puede leer/)
  assert.equal(fs.readFileSync(path.join(root, 'ops.config.local.json'), 'utf8'), '{ roto')
})

test('sin id, ops work y ops runs start nombran ops machine y no un reclamo', () => {
  const root = instance('cauce-machine-work-')
  // El catálogo de cargos lo resuelve `check` por el paquete instalado.
  linkEngine(root)
  fs.mkdirSync(path.join(root, 'organization', 'functions'), { recursive: true })
  const work = run(['work', root])
  assert.equal(work.status, 2)
  assert.match(work.stderr, /ops machine/)
  assert.doesNotMatch(work.stderr, /primer reclamo/)
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), JSON.stringify(value))
  }
  write('organization/machines/maq-x.json', { mode: 'intermittent', account: 'plan' })
  write('organization/accounts/plan.json', { runner: 'claude', kind: 'plan', dailyTokens: 1000, share: 0.5 })
  write('organization/functions/construye.json',
    { role: 'backend-engineer', level: 2, takes: 'Ready', leaves: ['Review'], machine: 'maq-x' })
  const start = run(['runs', 'start', root, '--function', 'construye'])
  assert.equal(start.status, 2, start.stdout)
  assert.match(start.stderr, /ops machine/)
  assert.doesNotMatch(start.stderr, /primer reclamo/)
})

test('ops machine se niega fuera de una instancia y no deja nada escrito', () => {
  const dir = tempRoot('cauce-machine-outside-')
  const done = run(['machine', dir])
  assert.equal(done.status, 2)
  assert.match(done.stderr, /no es una instancia de Cauce/)
  assert.equal(fs.existsSync(path.join(dir, 'ops.config.local.json')), false)
})

// La carrera sale en la mitad de los pares, más o menos (medido sobre 15): seis pares la hacen casi segura.
test('de dos ops machine a la vez, uno solo dice que lo creó, y los dos devuelven el mismo id', async () => {
  for (let pair = 0; pair < 6; pair += 1) {
    const root = instance(`cauce-machine-race-${pair}-`)
    const both = await Promise.all([runAsync(['machine', root, '--json']), runAsync(['machine', root, '--json'])])
    const out = both.map((one) => JSON.parse(one.stdout))
    assert.equal(out.filter((one) => one.created).length, 1, JSON.stringify(out))
    assert.equal(out[0].id, out[1].id)
    assert.equal(local(root).machine, out[0].id)
  }
})
