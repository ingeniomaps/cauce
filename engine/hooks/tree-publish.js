'use strict'

// Qué camino publica el árbol de tareas (caso 629; plan de equipos grandes, secciones 8 y 10). Lo publica `ops
// tasks sync`, y los comandos que pasan por el mismo `publishOwn`: antes de commitear comprueban que lo que sale sea
// propio, pase `check` y no traiga un secreto, y empujan sin hooks. Un `git commit` o un `git push` a mano no pasan por
// nada de eso, y el guard de push general no sabe qué es el árbol: con `runner.allowPush`, o con una orden en el chat,
// publicaba ahí lo ajeno.
//
// Qué garantiza, sólo con la clave `tasks`:
//
// - Un `git commit` —o lo que deja un commit sin decirlo, como `pull` o `merge` (`COMMITS`)— o un `git push` cuyo
//   repositorio cae en el árbol montado se frenan, de la sesión y de un subagente, y no los destraba `allowPush`,
//   `pushToLiveBranches`, una orden en el chat ni una confirmación (decisión 1). Un push desde otro repositorio
//   también, si va al remoto y la rama de la clave: en sidecar la instancia comparte la rama.
// - Desde un subagente, `ops` no publica el árbol más que por su canal (sección 8): `claim`, `done` y `review` pasan,
//   y los demás que publican todo lo propio pendiente se frenan (`HELD`; decisión 3), igual que `tasks init`, que
//   publica el commit inicial del árbol que crea.
//
// Lo que no ve, dicho (R10): el guard lee el comando. Un script que corra adentro `git commit`, `git push` u `ops
// tasks sync` pasa, igual que en `secrets-shell`; y `git add` y `git reset` no se frenan, porque no publican y `sync`
// commitea con un índice aparte. Lo que no se lee lo sostienen R10 y el review.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { block, rawCommandOf, cwdOf, opsRoot, configOf, treeZone } = require('./input')
const { steps } = require('./shell-changes')
const { opsCall } = require('./line-scope')
const { GIT_VALUED } = require('./git-globals')
const { destinationsOf } = require('./push')
const { local } = require('../planning/view')

// Lo que, corrido desde un subagente, publicaría todo lo propio pendiente sin ser su canal, y `tasks init`, que
// publica un árbol nuevo. El canal, aparte: una prueba recorre cada llamada a `publishOwn` del CLI y falla hasta que su
// comando esté en una de las dos (R27).
const HELD = ['tasks sync', 'tasks consolidate', 'tasks migrate', 'release', 'offboard', 'tasks init']
const CHANNEL = ['claim', 'done', 'review']
// Lo que deja un commit en el árbol. `pull`, `merge` y los demás lo dejan sin decir `commit`, y frenan a `sync` igual
// que uno a mano (revisión del caso 629).
const COMMITS = ['commit', 'pull', 'merge', 'rebase', 'cherry-pick', 'revert', 'am']
// Salir de uno de ésos a medias no deja commit, y frenarlo dejaba a la sesión adentro.
const LEAVES = ['--abort', '--quit', '--skip']

const realOf = (where) => { try { return fs.realpathSync(where) } catch { return path.resolve(where) } }
const under = (dir, at) => at === dir || at.startsWith(`${dir}${path.sep}`)

// El subcomando de un `git` y las carpetas que decide: la de cada `-C`, acumulada, y las de `--git-dir`, `--work-tree`
// y sus variables. `null` si no hay subcomando, o si la carpeta no se sabe (`cd $X`, `cd -`) y nada absoluto la fija:
// caerse ahí frenaba comandos de cualquier repositorio (revisión del caso 629).
function gitCall({ rest, base, env }) {
  let dir = base
  const places = []
  const from = (value) => (path.isAbsolute(value) ? value : dir && path.resolve(dir, value))
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at]
    const [flag, inline] = word.startsWith('--') && word.includes('=') ? word.split(/=(.*)/s) : [word, undefined]
    if (!word.startsWith('-')) {
      const named = [env.GIT_DIR, env.GIT_WORK_TREE].filter(Boolean).map(from)
      const all = [dir, ...places, ...named].filter(Boolean)
      return all.length ? { sub: word, args: rest.slice(at + 1), dir, places: all } : null
    }
    if (!GIT_VALUED.has(flag)) continue
    const value = inline === undefined ? rest[(at += 1)] : inline
    if (flag === '-C' && value) dir = from(value)
    else if ((flag === '--git-dir' || flag === '--work-tree') && value) places.push(from(value))
  }
  return null
}

// Si un destino de push es el de la clave: su remoto lleva al repositorio de `tasks.repo` y su rama es la de la clave,
// o son todas. Un remoto que no se resuelve no lo es: desde afuera del árbol, lo que no se sabe sigue al guard de push.
// Lo que el shell expande puede ser la rama de la clave, o su remoto (caso 692).
function toKey(to, dir, key, instance) {
  if (!to.every && !to.expands && to.branch !== key.branch) return false
  if (!to.remote) return false
  if (/[$`]/.test(to.remote)) return true
  const named = spawnSync('git', ['-C', dir, 'remote', 'get-url', '--push', to.remote], { encoding: 'utf8' })
  const url = named.status === 0 ? named.stdout.trim() : to.remote
  return local(url) && local(key.repo) ? realOf(path.resolve(dir, url)) === realOf(path.resolve(instance, key.repo))
    : url === key.repo
}

const TO_SYNC = 'El árbol lo publica ops tasks sync --now, que antes comprueba lo que el commit lleva —que sea tuyo, '
  + 'que pase check, que no traiga un secreto— y empuja; a mano no pasa por nada de eso. Corré ops tasks sync --now. '
  + 'No lo destraba runner.allowPush, ni una orden en el chat, ni confirmarlo: no hay nada que aprobar.'
const UNDO = ' Si sync se niega por un commit a mano que ya está delante, su negativa dice cómo deshacerlo sin perder '
  + 'archivos; ese reset no lo frena este guard.'

function treePublish(input) {
  const root = opsRoot(input)
  const key = root && configOf(root).tasks
  if (!key || typeof key !== 'object') return
  const found = steps(rawCommandOf(input), cwdOf(input))
  if (input.agent_id) {
    for (const step of found) {
      const args = opsCall(step)
      const verb = args && (args[0] === 'tasks' ? `tasks ${args[1] || ''}` : args[0])
      // `--resolve` sólo saca una ruta de lo retenido, y `migrate` sin `--apply` sólo muestra el plan: no publican.
      if (!HELD.includes(verb) || (verb === 'tasks sync' && args.some((one) => one.startsWith('--resolve')))
        || (verb === 'tasks migrate' && !args.includes('--apply'))) continue
      const what = verb === 'tasks init' ? 'puede crear el árbol de tareas y publicar su commit inicial'
        : 'publica en el árbol de tareas todo lo propio pendiente'
      block(`'ops ${verb}' ${what}, y un subagente no publica ahí: lo `
        + 'decide la sesión principal (R10). Devolvé el resultado y decí que hace falta correrlo. Desde un subagente '
        + `publican sólo ${CHANNEL.map((one) => `ops ${one}`).join(', ')}, que llevan lo que no puede esperar.`)
    }
  }
  // El árbol se busca sólo si hay algo que juzgar: `treeZone` corre git, y en cada comando eran unos 10 ms.
  const calls = found.map((step) => step.verb === 'git' && gitCall(step))
    .filter((call) => call && (call.sub === 'push' || COMMITS.includes(call.sub))
      && !call.args.some((one) => LEAVES.includes(one)))
  if (!calls.length) return
  const zone = treeZone(input)
  if (!zone) return
  const inTree = (at) => [zone.dir, zone.named].some((dir) => under(dir, at) || under(dir, realOf(at)))
  for (const call of calls) {
    if (call.places.some(inTree)) {
      block(`'git ${call.sub}' a mano en el árbol de tareas (${zone.named}) no se hace. ${TO_SYNC}`
        + (call.sub === 'push' ? '' : UNDO))
    }
    if (call.sub !== 'push' || !call.dir) continue
    // `--all` y `--mirror` sin remoto de publicación resuelto publican a `origin`.
    const outward = destinationsOf(call.args, call.dir)
      .map((to) => (to.every ? { ...to, remote: to.pushedTo || 'origin' } : to))
      .find((to) => toKey(to, call.dir, key, root))
    // Lo que expande el shell puede no ser la clave: el agente lo sale escribiendo la rama (caso 692).
    if (outward && outward.expands) {
      block(`'git push' nombra la rama o el remoto con algo que el shell expande, y puede ser ${key.branch} del árbol `
        + `de tareas. Escribí la rama tal cual —\`git push origin <rama>\`— y reintentá; si es ${key.branch}, `
        + 'lo publica ops tasks sync --now.')
    }
    if (outward) {
      block(`'git push' publica ${outward.every ? 'todas las ramas, entre ellas' : 'la rama'} ${key.branch} del árbol `
        + `de tareas, aunque salga de ${call.dir}. ${TO_SYNC}`)
    }
  }
}

module.exports = { treePublish, HELD, CHANNEL }
