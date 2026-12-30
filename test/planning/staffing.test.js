'use strict'

// Qué rechaza `check` de la declaración de funciones del caso 742, y que sin ella nada cambia.

const { tempRoot, run, linkEngine, discard } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const MACHINE = 'maq-ana-01'
const write = (dir, file, value) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), typeof value === 'string' ? value : JSON.stringify(value))
}

// Una instancia de `init`; con `staffing`, además una declaración que pasa: una persona, una máquina, una cuenta y una
// función.
function instance(name, { staffing = true } = {}) {
  const root = path.join(tempRoot(name), 'demo-ops')
  const made = run(['init', root, '--name', 'Demo', '--mode', 'sidecar', '--no-install'])
  assert.equal(made.status, 0, made.stderr)
  linkEngine(root)
  if (!staffing) return root
  write(root, 'organization/people.json', { people: { ana: { ids: ['ana@example.com'] } } })
  write(root, `organization/machines/${MACHINE}.json`, { mode: 'intermittent', account: 'ana-plan', owner: 'ana' })
  write(root, 'organization/accounts/ana-plan.json',
    { runner: 'claude', kind: 'plan', dailyTokens: 4000000, share: 0.4, owner: 'ana' })
  write(root, 'organization/functions/revisor.json', { role: 'software-architect', level: 2, takes: 'Review',
    leaves: ['QA', 'Build'], machine: MACHINE, limit: { runsPerDay: 8, reserveTokens: 150000 } })
  return root
}

const check = (root) => run(['check', path.join(root, 'planning'), '--skip-roots'])
const said = (done) => done.stdout + done.stderr
const edit = (root, file, change) => {
  const target = path.join(root, file)
  fs.writeFileSync(target, JSON.stringify(change(JSON.parse(fs.readFileSync(target, 'utf8')))))
}

test('una declaración completa pasa check, y una instancia sin las carpetas también', () => {
  const passed = check(instance('cauce-staffing-ok-'))
  assert.equal(passed.status, 0, passed.stdout + passed.stderr)
  const bare = instance('cauce-staffing-bare-', { staffing: false })
  assert.ok(!fs.existsSync(path.join(bare, 'organization', 'functions')))
  assert.equal(check(bare).status, 0)
})

for (const [name, file, change, expected] of [
  ['una función en una máquina que no existe', 'organization/functions/revisor.json',
    (one) => ({ ...one, machine: 'maq-nadie' }), /functions\/revisor\.json: machine «maq-nadie» no está declarada/],
  ['una función con nivel 5', 'organization/functions/revisor.json',
    (one) => ({ ...one, level: 5 }), /functions\/revisor\.json: level tiene que ser 1, 2, 3 o 4/],
  ['una función con un cargo que no existe', 'organization/functions/revisor.json',
    (one) => ({ ...one, role: 'astronauta' }), /functions\/revisor\.json: role «astronauta» no es un cargo/],
  ['una función que toma una fase que no es del ciclo', 'organization/functions/revisor.json',
    (one) => ({ ...one, takes: 'Deploy' }), /functions\/revisor\.json: takes «Deploy» no es una fase del ciclo/],
  ['una función que deja en una fase que no es del ciclo', 'organization/functions/revisor.json',
    (one) => ({ ...one, leaves: ['QA', 'Prod'] }), /functions\/revisor\.json: leaves «Prod» no es una fase/],
  ['una función sin las fases a las que deja', 'organization/functions/revisor.json',
    (one) => ({ ...one, leaves: undefined }), /revisor\.json: leaves tiene que ser la lista de fases/],
  ['una función con un tope que no es un número positivo', 'organization/functions/revisor.json',
    (one) => ({ ...one, limit: { runsPerDay: 0 } }), /functions\/revisor\.json: limit\.runsPerDay tiene que ser/],
  ['una función que despierta con algo que no es una tarea ni una devolución', 'organization/functions/revisor.json',
    (one) => ({ ...one, wakeOn: ['task', 'siempre'] }),
    /revisor\.json: wakeOn tiene que ser una lista con task o returned/],
  ['una máquina con una cuenta que no existe', `organization/machines/${MACHINE}.json`,
    (one) => ({ ...one, account: 'beto-plan' }), /machines\/maq-ana-01\.json: account «beto-plan» no está declarada/],
  ['una máquina con un modo que no es uno de los dos', `organization/machines/${MACHINE}.json`,
    (one) => ({ ...one, mode: 'a veces' }), /machines\/maq-ana-01\.json: mode tiene que ser intermittent u on/],
  ['una cuenta con share 1,5', 'organization/accounts/ana-plan.json',
    (one) => ({ ...one, share: 1.5 }), /accounts\/ana-plan\.json: share tiene que estar entre 0 y 1/],
  ['una cuenta con share y sin dailyTokens', 'organization/accounts/ana-plan.json',
    (one) => ({ ...one, dailyTokens: undefined }),
    /accounts\/ana-plan\.json: share es una parte de dailyTokens, y falta/],
  ['una cuenta con dailyTokens y sin share', 'organization/accounts/ana-plan.json',
    (one) => ({ ...one, share: undefined }), /accounts\/ana-plan\.json: share tiene que estar entre 0 y 1/],
  ['una cuenta con dailyTokens en null', 'organization/accounts/ana-plan.json',
    (one) => ({ ...one, dailyTokens: null }), /accounts\/ana-plan\.json: dailyTokens tiene que ser/],
  ['una cuenta de alguien que no está en people.json', 'organization/accounts/ana-plan.json',
    (one) => ({ ...one, owner: 'carla' }), /accounts\/ana-plan\.json: owner «carla» no está en people\.json/],
]) {
  test(`check rechaza ${name}`, () => {
    const root = instance('cauce-staffing-bad-')
    edit(root, file, change)
    const checked = check(root)
    assert.equal(checked.status, 1, checked.stdout)
    assert.match(checked.stdout + checked.stderr, expected)
  })
}

test('un archivo que no es JSON se dice con su ruta, y no se lee como vacío', () => {
  const root = instance('cauce-staffing-json-')
  write(root, 'organization/functions/rota.json', '{ no es json')
  const checked = check(root)
  assert.equal(checked.status, 1)
  assert.match(checked.stdout + checked.stderr, /functions\/rota\.json: JSON inválido/)
})

test('una máquina con un nombre que ninguna máquina puede tener como id se rechaza', () => {
  const root = instance('cauce-staffing-shape-')
  const dir = path.join(root, 'organization', 'machines')
  fs.renameSync(path.join(dir, `${MACHINE}.json`), path.join(dir, 'Maq_Ana.json'))
  edit(root, 'organization/functions/revisor.json', (one) => ({ ...one, machine: 'Maq_Ana' }))
  const checked = check(root)
  assert.equal(checked.status, 1)
  assert.match(checked.stdout + checked.stderr, /machines\/Maq_Ana\.json: el nombre es el id de la máquina/)
})

test('un archivo __proto__.json se valida como cualquier otro, no se pierde en el prototipo', () => {
  const root = instance('cauce-staffing-proto-')
  write(root, 'organization/functions/__proto__.json', { role: 'astronauta' })
  const checked = check(root)
  assert.equal(checked.status, 1)
  assert.match(checked.stdout + checked.stderr, /functions\/__proto__\.json: role «astronauta»/)
})

test('una función corre en una sola máquina: una lista de máquinas se rechaza', () => {
  const root = instance('cauce-staffing-one-')
  edit(root, 'organization/functions/revisor.json', (one) => ({ ...one, machine: [MACHINE, 'maq-beto-01'] }))
  const checked = check(root)
  assert.equal(checked.status, 1)
  assert.match(checked.stdout + checked.stderr, /revisor\.json: machine tiene que ser el id de una sola máquina/)
})

// Lo que no es trabajo de un cargo: el arranque y el cierre mecánico los hace el recorrido solo.
const NOT_A_ROLE = {
  Triage: 'lee el contrato y el estado antes de elegir', Pick: 'elige y reserva la tarea',
  Classify: 'asigna carril y reparto', Commit: 'commitea lo que ya se revisó',
  'Milestone review': 'revisa el hito entero, no una tarea', Closing: 'cierra el hito con un checkpoint humano',
}

test('cada fase de autobuild es tomable por una función o está declarada como que no es trabajo de un cargo', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '..', '..', 'automatization', 'workflows', 'autobuild.js'),
    'utf8')
  const titles = [...source.slice(0, source.indexOf('\n}\n')).matchAll(/\{ title: '([^']+)'/g)].map((one) => one[1])
  assert.ok(titles.length > 10, `leyó las fases: ${titles}`)
  const root = instance('cauce-staffing-phases-')
  const takenBy = (phase) => {
    edit(root, 'organization/functions/revisor.json', (one) => ({ ...one, takes: phase }))
    return check(root).status === 0
  }
  for (const phase of titles) {
    assert.equal(takenBy(phase), !Object.hasOwn(NOT_A_ROLE, phase),
      `${phase}: o la toma una función o va en NOT_A_ROLE con su razón`)
  }
  for (const phase of Object.keys(NOT_A_ROLE)) assert.ok(titles.includes(phase), `${phase} ya no es una fase`)
})

test('con funciones, un equipo sin quien lo lidere es un aviso de check, y sin funciones no se dice', () => {
  const root = instance('cauce-staffing-leader-')
  edit(root, 'organization/people.json', (one) => ({ people: { ...one.people, beto: { teams: ['pagos'] } } }))
  const warned = check(root)
  assert.equal(warned.status, 0, warned.stdout + warned.stderr)
  assert.match(warned.stdout + warned.stderr, /el equipo pagos no tiene quien lo lidere en leads/)
  edit(root, 'organization/people.json', (one) => ({ ...one, leads: { pagos: ['beto'] } }))
  assert.doesNotMatch(said(check(root)), /no tiene quien lo lidere/)
  // Quien lidera toda la organización cubre a los equipos que no tienen uno propio.
  edit(root, 'organization/people.json', (one) => ({ ...one, leads: { global: ['ana'] } }))
  assert.doesNotMatch(said(check(root)), /no tiene quien lo lidere/)
  edit(root, 'organization/people.json', (one) => ({ ...one, leads: undefined }))
  discard(path.join(root, 'organization', 'functions'))
  const bare = check(root)
  assert.equal(bare.status, 0)
  assert.doesNotMatch(bare.stdout + bare.stderr, /no tiene quien lo lidere/)
})

test('una reserva declarada que pasa el tope de su cuenta es un aviso de check, salvo con share en 0', () => {
  const root = instance('cauce-staffing-reserve-')
  const reserve = (value) => edit(root, 'organization/functions/revisor.json',
    (one) => ({ ...one, limit: { ...one.limit, reserveTokens: value } }))
  const [file] = fs.readdirSync(path.join(root, 'organization', 'accounts'))
  const account = (one) => edit(root, `organization/accounts/${file}`, (now) => ({ ...now, ...one }))
  const warnedMachine = JSON.parse(
    fs.readFileSync(path.join(root, 'organization/functions/revisor.json'), 'utf8')).machine
  account({ dailyTokens: 1000, share: 0.5 })
  reserve(500)
  assert.doesNotMatch(said(check(root)), /no se va a lanzar nunca/)
  reserve(501)
  const warned = check(root)
  assert.equal(warned.status, 0, said(warned))
  assert.match(said(warned), /revisor\.json: reserva 501 tokens y su cuenta \S+ le deja 500 por día/)
  edit(root, 'organization/functions/revisor.json', (one) => ({ ...one, machine: { toString: 1 } }))
  assert.match(said(check(root)), /machine tiene que ser el id de una sola máquina/)
  edit(root, 'organization/functions/revisor.json', (one) => ({ ...one, machine: warnedMachine }))
  account({ share: 0 })
  assert.doesNotMatch(said(check(root)), /no se va a lanzar nunca/)
})

test('check acepta una cuenta sin dailyTokens ni share, y no avisa de su reserva', () => {
  const root = instance('cauce-staffing-uncapped-')
  edit(root, 'organization/accounts/ana-plan.json', (one) => ({ ...one, dailyTokens: undefined, share: undefined }))
  const checked = check(root)
  assert.equal(checked.status, 0, said(checked))
  assert.doesNotMatch(said(checked), /dailyTokens|no se va a lanzar nunca/)
})
