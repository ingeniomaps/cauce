'use strict'

// Integrar el árbol de tareas antes de leerlo (casos 622 y 614; plan de equipos grandes, sección 8, «Leer lo de
// otros»): `ops context` antes de listar, a lo sumo una vez por intervalo, y lo que decide sobre un reclamo, una
// reserva o un cierre, antes de leer el estado (caso 641).
// Quien lee no queda detrás de otro sync: el candado se espera unos segundos y, si no se pudo integrar, se lee lo local
// y se dice desde cuándo. Sin la clave `tasks` o sin árbol montado no hace nada. Los guards y `check` no integran.

const path = require('node:path')
const DP = require('../planning/dependents')
const V = require('../planning/view')
const S = require('./tasks-sync')
const ST = require('./tasks-state')

// Unos segundos y no el minuto de `sync`: con el candado tomado, lo de esta máquina se lee igual.
const SHORT_WAIT_MS = 2000
// Lo mismo con la red, que en `sync` espera hasta 120 s. Contra GitHub, bajo la ráfaga del cierre, una publicación
// entera —integrar y empujar— tardó 6,0 s en el p95 (plan, sección 2, punto 1 del anexo); traer sin empujar no se
// midió aparte. 15 s es 2,5 veces ese p95, y quien lista o cierra sigue con lo local en vez de esperar 120 s. Bajo
// autobuild en Claude Code, un `context` de 120 s además se come el tope de su herramienta Bash.
const READ_NETWORK_MS = 15000
const EVERY_MS = 60000
// El más largo que se acepta es el de `autobuild` (decisión 1 del 622): uno mayor ya no sería un intervalo sino una
// forma de apagar la integración (R27).
const LONGEST_MS = 600000

// `--sync-every`: `<n>s` o `<n>m`, hasta 10 minutos; sin valor, 60 s; null si es otra cosa.
function interval(value) {
  if (!value) return EVERY_MS
  const found = /^(\d+)(s|m)$/.exec(value)
  const ms = found ? Number(found[1]) * (found[2] === 'm' ? 60000 : 1000) : Infinity
  return ms <= LONGEST_MS ? ms : null
}

// `{ outcome, at, failure }`: `off` sin clave o sin árbol montado; `recent` si el último intento de esta máquina tiene
// menos de `every`; si no, el `outcome` de `integrate`. `at` es la última integración que salió y `failure`, por qué la
// última vuelta no, mientras no se reintente.
function freshen(instance, { every = 0, now = Date.now(), config = [] } = {}) {
  const { tree } = V.of(path.join(instance, 'planning'))
  if (!tree || !tree.mounted) return { outcome: 'off' }
  const last = ST.lastOf(tree.dir)
  if (every && last.tried && now - last.tried < every) {
    return { outcome: 'recent', at: last.integrated, failure: last.failure }
  }
  const result = S.integrate(instance, { wait: SHORT_WAIT_MS, network: READ_NETWORK_MS, config })
  const ok = ['current', 'integrated'].includes(result.outcome)
  return { outcome: result.outcome, at: ST.lastOf(tree.dir).integrated, failure: ok ? '' : ST.failureOf(result) }
}

// Sin poder integrar se decide con lo local, y se dice. `config` son opciones de git para el `fetch`: quien después
// monta un worktree pasa `QUIET`, de `tasks.js`.
function current(instance, { config = [] } = {}) {
  const fresh = freshen(instance, { config })
  if (fresh.failure) {
    console.warn(`⚠ no se pudo integrar (${fresh.failure}): se decide con el árbol de tareas de esta máquina`)
  }
  return fresh
}

// La línea `ÁRBOL` de `context`: lo listado es lo local, y desde cuándo.
function lines(fresh, now = new Date()) {
  if (!fresh.failure) return []
  const at = new Date(fresh.at)
  const day = ST.dayOf(at) === ST.dayOf(now) ? '' : `el ${ST.dayOf(at)} `
  const when = fresh.at ? `integrado por última vez ${day}a las ${ST.clock(at).slice(0, 5)}`
    : 'sin integrar todavía en esta máquina'
  return [`ÁRBOL  local, ${when} (${fresh.failure})`]
}

const names = (instance, spec) => S.out(instance, ['ls-tree', '--name-only', spec]).split('\n').filter(Boolean)

// Lo que el `main` local de ops no tiene y el de origin sí, según el último `fetch`: las épicas que citan las tareas
// del árbol, y las entradas de `done/` ya consolidadas. null si no falta nada o no hay `main` de ops con qué comparar.
function missing(instance, view) {
  const main = S.opsBranch(instance)
  const local = `refs/heads/${main}`
  const remote = `refs/remotes/origin/${main}`
  if (!main || !S.out(instance, ['rev-parse', '--verify', '--quiet', local])
    || !S.out(instance, ['rev-parse', '--verify', '--quiet', remote])) return null
  const at = `${S.out(instance, ['rev-parse', '--show-prefix'])}planning`
  const absent = (dir) => {
    const here = new Set(names(instance, `${local}:${at}/${dir}`))
    return names(instance, `${remote}:${at}/${dir}`).filter((name) => name.endsWith('.md') && !here.has(name))
  }
  const epics = new Set(absent('roadmap').map((name) => (/^epic-(\d{3})-/.exec(name) || [])[1]).filter(Boolean))
  const cited = new Map()
  for (const one of DP.treeTasks(view).filter((task) => epics.has(task.task.epic))) {
    cited.set(one.task.epic, (cited.get(one.task.epic) || 0) + 1)
  }
  const found = { branch: main, epics: [...cited].sort().map(([epic, tasks]) => ({ epic, tasks })),
    done: absent('done').length }
  return found.epics.length || found.done ? found : null
}

// Las líneas `OPS` de `context`.
function opsLines(found) {
  if (!found) return []
  const out = found.epics.map(({ epic, tasks }) => `OPS    tu ${found.branch} de ops no tiene epic-${epic} (la `
    + `${tasks === 1 ? 'cita 1 tarea' : `citan ${tasks} tareas`}): traelo`)
  if (found.done) {
    out.push(`OPS    tu ${found.branch} de ops no tiene ${found.done} entrada(s) de done/ consolidada(s): traelas`)
  }
  return out
}

module.exports = { interval, freshen, current, lines, missing, opsLines }
