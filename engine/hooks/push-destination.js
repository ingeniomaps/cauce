'use strict'

// A dónde puede publicar un push, decidido sin tocar git, el chat ni el disco (caso 587). Lo usa el guard de push, y
// lo va a usar la sincronización del árbol de tareas (caso 598): decidir aparte de actuar deja probar la regla con una
// tabla y que `sync` no copie la del guard (R23). Quien llama arma los destinos con git y lee el archivo de
// aprobación; acá sólo se decide.
//
// `destinations` son los de `destinationsOf` en `push.js` —`{ item, remote, branch }`, `{ every, pushedTo }` o
// `{ unreadable }`—, y en `sync`, `claim` y `done` quien llama les suma `url`, la de `git remote get-url --push`, con
// la clave relativa ya resuelta. `keyOf(to)` da cómo se anota un destino en el archivo de aprobación. Devuelve un
// veredicto para el push entero y los destinos que lo explican: `refuse` no tiene salida, `live` es una rama viva sin
// nombrar, `ask` espera la orden de la persona, y `allow` pasa.
//
// En el canal `shell`, el del guard, el orden de las reglas es el que tenía `publish` y el veredicto no cambia con la
// clave `tasks`: frenar a mano el push al árbol es de la fase 2. En `sync`, `claim` y `done` sólo pasa la pareja exacta
// de la clave —URL de `git remote get-url --push` y rama—, sin `allowPush` ni ramas vivas: su autorización es la clave.
// Ahí no se mira el subagente: el CLI no recibe `agent_id`, que llega sólo al hook. En el guard, `publish` lo frena
// antes de armar los destinos; `subagent` está acá para que la regla entera se lea en un solo lugar.
function decide(destinations, { channel = 'shell', subagent = false, sure = false, live = new Set(), listed = new Set(),
  filed = new Set(), allowPush = false, tasks = null, keyOf = (to) => to.item } = {}) {
  if (channel !== 'shell') {
    if (!tasks || typeof tasks.repo !== 'string' || typeof tasks.branch !== 'string') {
      return { verdict: 'refuse', reason: 'sin-clave', off: destinations }
    }
    const off = destinations.filter((to) => to.unreadable || to.every || to.url !== tasks.repo
      || to.branch !== tasks.branch)
    if (!destinations.length) return { verdict: 'refuse', reason: 'sin-destino', off }
    return off.length ? { verdict: 'refuse', reason: 'fuera-de-la-clave', off } : { verdict: 'allow', reason: 'clave' }
  }
  if (subagent) return { verdict: 'refuse', reason: 'subagente' }
  if (destinations.some((to) => to.unreadable)) return { verdict: 'refuse', reason: 'ilegible' }
  const byFile = sure ? destinations.filter((to) => to.item && to.item.startsWith('push ') && !to.expands
    && filed.has(keyOf(to))) : []
  const left = destinations.filter((to) => !byFile.includes(to))
  // Lo que el shell expande puede ser la viva: `allowPush` no lo cubre, y lo confirma la persona.
  const unlisted = left.filter((to) => to.every || to.expands || (live.has(to.branch) && !listed.has(to.branch)))
  if (unlisted.length) return { verdict: 'live', reason: 'viva', unlisted, byFile, left }
  if (allowPush) return { verdict: 'allow', reason: 'allowPush', byFile, left }
  return left.length ? { verdict: 'ask', reason: 'orden', byFile, left }
    : { verdict: 'allow', reason: 'archivo', byFile, left }
}

module.exports = { decide }
