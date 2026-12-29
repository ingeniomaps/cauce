'use strict'

// Un JSON por cosa en `organization/functions/`, `machines/` y `accounts/` (`docs/plans/autonomous-roles.md` §4,
// caso 742). Lo lee `check`, que valida que se refieran entre sí, y el tope de consumo de las corridas.

const fs = require('node:fs')
const path = require('node:path')
const PE = require('./people')
const CA = require('../agents/catalog')
const { SHAPE } = require('../config/machine')
const { isObject } = require('../core/values')

const KINDS = ['functions', 'machines', 'accounts']
// Las fases de `autobuild` que una función puede tomar o dejar. Quedan afuera las que no son trabajo de un cargo, y
// `staffing.test.js` falla con una fase nueva hasta que se decide de qué lado va.
const PHASES = ['Ready', 'Decompose', 'Plan', 'Critique', 'WIP', 'Build', 'Review', 'Verify', 'QA', 'Done']
const LEVELS = [1, 2, 3, 4]
const MODES = ['intermittent', 'on']
// Qué despierta a una función en `ops work` (caso 744): una tarea en su fase, o una que quien revisa le devolvió.
const WAKES = ['task', 'returned']
const KEY = /^[a-z0-9][a-z0-9-]*$/

const positive = (value) => Number.isFinite(value) && value > 0

// Una cuenta sin `dailyTokens` ni `share` no tiene tope (caso 778). Uno solo no: un nombre mal escrito la dejaría
// correr sin tope sin que nadie lo haya decidido.
function limitErrors(account) {
  const { dailyTokens, share } = account
  if (dailyTokens === undefined && share === undefined) return []
  const found = []
  if (dailyTokens === undefined) found.push('share es una parte de dailyTokens, y falta: van los dos o ninguno')
  else if (!positive(dailyTokens)) found.push('dailyTokens tiene que ser un número mayor que 0')
  if (!(Number.isFinite(share) && share >= 0 && share <= 1)) {
    found.push('share tiene que estar entre 0 y 1: es la parte del tope que pueden usar las funciones; sin tope, no '
      + 'van ni share ni dailyTokens')
  }
  return found
}

// Los tokens por día que pueden usar las funciones de una cuenta; `null`, sin tope.
const budgetOf = (account) => (account.dailyTokens === undefined ? null
  : Math.floor(account.dailyTokens * account.share))

// `{ functions, machines, accounts }`, cada uno `{ <nombre>: valor }`, y los errores de lo que no se pudo leer.
function read(instance) {
  // Sin prototipo: un archivo `__proto__.json` o `--function constructor` no pueden leer lo que no se declaró.
  const found = { functions: Object.create(null), machines: Object.create(null), accounts: Object.create(null) }
  const errors = []
  for (const kind of KINDS) {
    const dir = path.join(instance, 'organization', kind)
    let names = []
    try { names = fs.readdirSync(dir).filter((one) => one.endsWith('.json')).sort() } catch { continue }
    for (const file of names) {
      const where = `organization/${kind}/${file}`
      try { found[kind][file.slice(0, -'.json'.length)] = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) }
      catch (error) { errors.push(`${where}: JSON inválido (${error.message})`) }
    }
  }
  return { ...found, errors }
}

const exists = (instance, slug) => {
  try { return Boolean(CA.find(instance, slug)) } catch { return false }
}

// Cada error nombra el archivo y el campo, como los de `people.json`.
function errors(instance) {
  const declared = read(instance)
  const found = [...declared.errors]
  const registry = (PE.read(instance) || {}).registry
  const people = isObject(registry) && isObject(registry.people) ? registry.people : {}
  const ownerOf = (where, owner) => {
    if (owner !== undefined && !Object.hasOwn(people, owner)) {
      found.push(`${where}: owner «${owner}» no está en people.json`)
    }
  }
  for (const [name, account] of Object.entries(declared.accounts)) {
    const where = `organization/accounts/${name}.json`
    if (!KEY.test(name)) found.push(`${where}: el nombre va en minúsculas, dígitos y guiones`)
    if (!isObject(account)) { found.push(`${where}: tiene que ser un objeto`); continue }
    found.push(...limitErrors(account).map((one) => `${where}: ${one}`))
    ownerOf(where, account.owner)
  }
  for (const [name, machine] of Object.entries(declared.machines)) {
    const where = `organization/machines/${name}.json`
    // El nombre es el id que genera la máquina: con otra forma, ninguna máquina lo tendría nunca.
    if (!SHAPE.test(name)) {
      found.push(`${where}: el nombre es el id de la máquina, de 3 a 40 minúsculas, dígitos o guiones`)
    }
    if (!isObject(machine)) { found.push(`${where}: tiene que ser un objeto`); continue }
    if (!MODES.includes(machine.mode)) found.push(`${where}: mode tiene que ser intermittent u on`)
    if (!Object.hasOwn(declared.accounts, machine.account)) {
      found.push(`${where}: account «${machine.account}» no está declarada en organization/accounts/`)
    }
    ownerOf(where, machine.owner)
  }
  for (const [name, one] of Object.entries(declared.functions)) {
    const where = `organization/functions/${name}.json`
    if (!KEY.test(name)) found.push(`${where}: el nombre va en minúsculas, dígitos y guiones`)
    if (!isObject(one)) { found.push(`${where}: tiene que ser un objeto`); continue }
    if (typeof one.role !== 'string' || !exists(instance, one.role)) {
      found.push(`${where}: role «${one.role}» no es un cargo del catálogo ni de agents/`)
    }
    if (!LEVELS.includes(one.level)) found.push(`${where}: level tiene que ser 1, 2, 3 o 4`)
    if (!PHASES.includes(one.takes)) {
      found.push(`${where}: takes «${one.takes}» no es una fase del ciclo (${PHASES.join(', ')})`)
    }
    if (!Array.isArray(one.leaves) || !one.leaves.length) {
      found.push(`${where}: leaves tiene que ser la lista de fases a las que deja la tarea`)
    }
    for (const phase of Array.isArray(one.leaves) ? one.leaves : []) {
      if (!PHASES.includes(phase)) found.push(`${where}: leaves «${phase}» no es una fase del ciclo`)
    }
    // Una sola máquina por función: con dos, las dos la tomarían a la vez y el reclamo sería de la que llegue primero.
    if (typeof one.machine !== 'string') found.push(`${where}: machine tiene que ser el id de una sola máquina`)
    else if (!Object.hasOwn(declared.machines, one.machine)) {
      found.push(`${where}: machine «${one.machine}» no está declarada en organization/machines/`)
    }
    if (one.wakeOn !== undefined && (!Array.isArray(one.wakeOn) || !one.wakeOn.length
      || one.wakeOn.some((wake) => !WAKES.includes(wake)))) {
      found.push(`${where}: wakeOn tiene que ser una lista con ${WAKES.join(' o ')}`)
    }
    const limit = isObject(one.limit) ? one.limit : {}
    for (const field of ['runsPerDay', 'reserveTokens']) {
      if (limit[field] !== undefined && !positive(limit[field])) {
        found.push(`${where}: limit.${field} tiene que ser un número mayor que 0`)
      }
    }
  }
  return found
}

// Una reserva declarada que pasa el tope de su cuenta no se lanza nunca (caso 777). La mediana no se mira acá:
// sale del registro, que no viaja.
function oversized(declared) {
  return Object.entries(declared.functions).flatMap(([name, one]) => {
    const host = isObject(one) && typeof one.machine === 'string' ? declared.machines[one.machine] : null
    const account = isObject(host) ? declared.accounts[host.account] : null
    const reserve = isObject(one) && isObject(one.limit) ? one.limit.reserveTokens : 0
    const budget = isObject(account) ? budgetOf(account) : 0
    return budget > 0 && reserve > budget ? [`organization/functions/${name}.json: reserva ${reserve} tokens y su `
      + `cuenta ${host.account} le deja ${budget} por día (dailyTokens × share): no se va a lanzar nunca`] : []
  })
}

function warnings(instance) {
  const declared = read(instance)
  if (!Object.keys(declared.functions).length) return []
  return [...oversized(declared), ...leaderless(instance)]
}

// Un equipo sin quien lo lidere, sólo si hay funciones: el reclamo viejo de una máquina que no vuelve lo suelta quien
// lidera, y sin funciones nadie trabaja solo. Aviso y no error: un `people.json` que hoy pasa sigue pasando (caso 744).
function leaderless(instance) {
  const registry = (PE.read(instance) || {}).registry
  if (!isObject(registry) || !isObject(registry.people)) return []
  const leads = isObject(registry.leads) ? registry.leads : {}
  const led = (scope) => Array.isArray(leads[scope]) && leads[scope].length > 0
  if (led(PE.GLOBAL)) return []
  const teams = new Set(Object.values(registry.people).flatMap((one) => (isObject(one) && Array.isArray(one.teams)
    ? one.teams : [])))
  return [...teams].filter((team) => !led(team)).sort().map((team) => `${PE.FILE}: el equipo ${team} no tiene quien `
    + 'lo lidere en leads, y es quien suelta el reclamo de una máquina que no vuelve')
}

module.exports = { budgetOf, read, errors, warnings, WAKES }
