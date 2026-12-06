'use strict'

// Qué abre un cambio a `organization/people.json` (caso 571). El registro dice de quién es cada carpeta del árbol de
// tareas, y el guard de límites abre la de quien la máquina dice ser: sumar el email propio a los `ids` de otra
// persona le abre a un agente la carpeta de esa persona. Por eso lo que ensancha quién es quién lo confirma una
// persona, como las llaves de `ops.config.json`; lo que angosta o no cambia a nadie pasa.

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const people = (registry) => (isObject(registry) && isObject(registry.people) ? registry.people : {})
const list = (value) => (Array.isArray(value) ? value : [])
const identities = (person) => [...list(person && person.ids), ...(person && person.github ? [person.github] : [])]
  .filter((one) => typeof one === 'string' && one.trim()).map((one) => one.trim().toLowerCase())

// Una entrada por cosa que se abre: el alta de una persona, cada valor de identidad o equipo que una persona suma
// —también los de un alta, para que se vea qué se confirma y una línea pegada no valga para lo que venga después—, y
// una clave que entra a un alcance de `leads` o a un rol.
function opened(before, after) {
  const items = []
  const was = people(before)
  for (const [key, person] of Object.entries(people(after))) {
    if (!isObject(was[key])) items.push(`alta de ${key}`)
    const old = isObject(was[key]) ? was[key] : {}
    for (const id of identities(person)) if (!identities(old).includes(id)) items.push(`${key} +${id}`)
    for (const team of list(person && person.teams)) {
      if (!list(old.teams).includes(team)) items.push(`${key} en el equipo ${team}`)
    }
  }
  for (const field of ['leads', 'roles']) {
    const old = isObject(before) && isObject(before[field]) ? before[field] : {}
    for (const [name, keys] of Object.entries(isObject(after) && isObject(after[field]) ? after[field] : {})) {
      for (const one of list(keys)) if (!list(old[name]).includes(one)) items.push(`${field}.${name} +${one}`)
    }
  }
  return items
}

module.exports = { opened }
