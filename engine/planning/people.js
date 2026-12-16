'use strict'

// El registro de personas de una instancia: `organization/people.json`. Traduce lo que una máquina sabe de quién
// la usa —el email de git, `CAUCE_OWNER`, el login de GitHub— a la clave estable de la persona, y dice de qué
// equipos es, quién lidera cada alcance y quién cumple cada rol. Lo lee el árbol de tareas (el plan de equipos
// grandes, sección 3); sin modo de tareas nadie lo exige y una instancia sin el archivo sigue igual.
//
// La clave no es el nombre: dos personas pueden llamarse igual, y la clave va en rutas (`people/<clave>/`), en ramas
// y delante de los archivos compartidos, así que se elige una vez y no cambia aunque cambie el email.

const fs = require('node:fs')
const path = require('node:path')

const FILE = path.join('organization', 'people.json')
// En minúsculas y sin puntos: el punto separa a la persona del nombre en `teams/<t>/backlog/<persona>.<hito>.md`.
const KEY = /^[a-z0-9][a-z0-9_-]*$/
// `global` es el alcance de toda la organización en `leads`; un equipo con ese nombre no se distinguiría de él.
const GLOBAL = 'global'
const DATE = /^\d{4}-\d{2}-\d{2}$/

// Ausente es lo habitual y devuelve null; ilegible devuelve el error para que `check` lo diga en vez de leerlo vacío.
function read(instance) {
  const file = path.join(instance, FILE)
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch { return null }
  try { return { registry: JSON.parse(text) } } catch (error) {
    return { error: `${FILE}: JSON inválido (${error.message})` }
  }
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const listOf = (value) => (Array.isArray(value) ? value : [])

// Lo que impide usar el registro. Cada error nombra el campo, porque quien lo corrige edita el JSON a mano.
function errors(registry) {
  if (!isObject(registry)) return [`${FILE}: tiene que ser un objeto`]
  const found = []
  const people = isObject(registry.people) ? registry.people : null
  if (!people) return [`${FILE}: falta \`people\`, un objeto con una entrada por persona`]
  const seen = new Map()
  const teams = new Set()
  for (const [key, person] of Object.entries(people)) {
    if (!KEY.test(key)) found.push(`${FILE}: la clave «${key}» tiene que ir en minúsculas, sin puntos ni espacios`)
    if (!isObject(person)) { found.push(`${FILE}: people.${key} tiene que ser un objeto`); continue }
    for (const field of ['ids', 'teams']) {
      const list = person[field]
      if (list === undefined) continue
      if (!Array.isArray(list) || !list.every((one) => typeof one === 'string' && one.trim())) {
        found.push(`${FILE}: people.${key}.${field} tiene que ser una lista de textos`)
      }
    }
    // La baja (caso 619): la fecha en que la persona se fue. Su clave sigue reservada, y `ops offboard` la exige.
    if (person.left !== undefined && !(typeof person.left === 'string' && DATE.test(person.left))) {
      found.push(`${FILE}: people.${key}.left tiene que ser una fecha AAAA-MM-DD`)
    }
    for (const team of listOf(person.teams)) {
      if (team === GLOBAL || !KEY.test(team)) {
        found.push(`${FILE}: people.${key}.teams: «${team}» no sirve de nombre de equipo`)
      }
      teams.add(team)
    }
    // Un valor que apunta a dos personas haría que la misma máquina fuera una u otra según el orden del archivo.
    for (const id of identities(key, person)) {
      const other = seen.get(id)
      if (other && other !== key) found.push(`${FILE}: «${id}» es de ${other} y de ${key}`)
      seen.set(id, key)
    }
  }
  const known = (where, list) => {
    for (const one of listOf(list)) {
      if (!people[one]) found.push(`${FILE}: ${where} nombra a «${one}», que no está en people`)
    }
  }
  if (registry.leads !== undefined && !isObject(registry.leads)) {
    found.push(`${FILE}: \`leads\` tiene que ser un objeto`)
  }
  for (const where of ['leads', 'roles']) {
    for (const [name, list] of Object.entries(isObject(registry[where]) ? registry[where] : {})) {
      if (!Array.isArray(list)) found.push(`${FILE}: ${where}.${name} tiene que ser una lista de claves`)
    }
  }
  for (const [scope, list] of Object.entries(isObject(registry.leads) ? registry.leads : {})) {
    if (scope !== GLOBAL && !teams.has(scope)) found.push(`${FILE}: leads.${scope} no es un equipo de nadie`)
    known(`leads.${scope}`, list)
  }
  if (registry.roles !== undefined && !isObject(registry.roles)) {
    found.push(`${FILE}: \`roles\` tiene que ser un objeto`)
  }
  for (const [role, list] of Object.entries(isObject(registry.roles) ? registry.roles : {})) {
    if (people[role]) found.push(`${FILE}: el rol «${role}» se llama igual que una persona`)
    known(`roles.${role}`, list)
  }
  // Un `for` nombra una persona, un rol o un equipo (caso 685): con dos de ellos iguales, cuál gana sería adivinar.
  for (const team of teams) {
    if (isObject(registry.roles) && Object.hasOwn(registry.roles, team)) {
      found.push(`${FILE}: el equipo «${team}» se llama igual que un rol`)
    }
    if (people[team]) found.push(`${FILE}: el equipo «${team}» se llama igual que una persona`)
  }
  return found
}

// Todo lo que identifica a una persona, normalizado: la clave, su login y cada valor de `ids`. Sin distinguir
// mayúsculas, porque un email y un login no las distinguen.
function identities(key, person) {
  return [key, person.github, ...listOf(person.ids)]
    .filter((one) => typeof one === 'string' && one.trim()).map((one) => one.trim().toLowerCase())
}

// Las claves de todas las personas que `value` identifica; más de una es un registro roto.
function matches(registry, value) {
  const wanted = String(value || '').trim().toLowerCase()
  if (!wanted || !registry || !isObject(registry.people)) return []
  return Object.entries(registry.people)
    .filter(([key, person]) => isObject(person) && identities(key, person).includes(wanted)).map(([key]) => key)
}

// La clave de la persona que `value` identifica, o '' si el registro no la conoce.
const resolve = (registry, value) => matches(registry, value)[0] || ''

// Quién es `key` para el árbol: sus equipos, qué alcances lidera y qué roles cumple.
function person(registry, key) {
  const entry = registry && isObject(registry.people) ? registry.people[key] : null
  if (!isObject(entry)) return null
  const leads = Object.entries(isObject(registry.leads) ? registry.leads : {})
    .filter(([, list]) => listOf(list).includes(key)).map(([scope]) => scope)
  const roles = Object.entries(isObject(registry.roles) ? registry.roles : {})
    .filter(([, list]) => listOf(list).includes(key)).map(([role]) => role)
  return { key, name: entry.name || key, github: entry.github || '', teams: listOf(entry.teams), leads, roles }
}

// Si `me` lidera `scope` (`teams/<t>`, `<t>` o `global`): quien lidera lo global alcanza a todos los equipos
// (decisión 1 del caso 618).
const covers = (me, scope) => Boolean(me) && (me.leads.includes(GLOBAL)
  || me.leads.includes(String(scope).replace(/^teams\//, '')))

// Si `me` lidera alguno de `teams` o lo global: quien puede mover lo de una persona que se fue (caso 619).
const leadsAny = (me, teams) => Boolean(me)
  && (me.leads.includes(GLOBAL) || teams.some((team) => me.leads.includes(team)))

// Las personas que se fueron (`left`, caso 619), con sus equipos: lo de ellas lo mueve quien lidera uno de esos equipos
// o lo global.
function departed(registry) {
  const people = registry && isObject(registry.people) ? registry.people : {}
  return new Map(Object.entries(people).filter(([, one]) => isObject(one) && typeof one.left === 'string' && one.left)
    .map(([key, one]) => [key, listOf(one.teams)]))
}

module.exports = { FILE, GLOBAL, KEY, isObject, read, errors, resolve, matches, person, covers, leadsAny, departed }
