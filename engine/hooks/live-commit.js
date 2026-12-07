'use strict'

// Si un `git commit` cae en una rama viva. R10 dice que a la rama viva se llega pidiéndolo, y hasta 0.101.0
// eso lo sostenía sólo el recorrido de Claude, que corta la rama antes de commitear. A los demás runners
// les llegaba como texto: en corridas reales Codex y Gemini cerraron una tarea commiteando en `main`, en el
// producto y en la instancia (caso 284).
//
// Lo que garantiza:
//
// - En un repositorio de la sesión, un commit sobre `main`, `master` o la rama por defecto de un remoto se
//   frena. El mensaje dice qué hacer sin preguntarle a nadie: cortar una rama y reintentar.
// - Pasa si el proyecto lo declaró con `runner.commitToLiveBranch`, o si la persona nombró la rama en el chat y
//   después lo confirma: con un clic donde hay diálogo, con su respuesta al bloqueo donde no. «Commiteá» a secas no
//   alcanza: es justo el pedido que tiene que terminar en una rama.
// - No opina sobre un repositorio ajeno; por qué, en `owns`.
// - Tampoco sobre uno sin commits, donde la rama viva todavía no existe y el primero la crea, ni con el
//   HEAD suelto.
// - Ni en CI: ahí no hay a quién pedírselo, y el pipeline commitea en la rama que él mismo preparó.

const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { block, commandOf, cwdOf, isCommit, gitDirectory, owns, opsRoot, configOf } = require('./input')
const CHAT = require('./chat')
const CF = require('./confirm')
const AP = require('./approval')
const { liveBranches } = require('./push')

function git(dir, args) {
  const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : ''
}

// El comando puede cambiar de rama antes de commitear —`git switch -c feat/x && git commit …`—, y entonces
// la rama que cuenta es ésa y no la que hay ahora. Se toma el último cambio escrito: su primera palabra que
// no es una bandera, que para `-c nombre [desde]` es el nombre.
const MOVES = /\bgit\s+(?:switch|checkout)\b([^;&|\n]*)/g
function branchAfter(command, current) {
  const moves = [...command.matchAll(MOVES)]
  if (!moves.length) return current
  const target = moves[moves.length - 1][1].trim().split(/\s+/).find((word) => word && !word.startsWith('-'))
  return target || current
}

// Lo que habilita la rama viva desde el chat es que la persona la nombre: eso se comprueba sin interpretar.
// Si además lo pidió con tal o cual palabra no se mira —qué quiso lo lee el agente, y una lista de formas de
// pedir siempre queda corta—. El guard decide sólo el lado seguro: no pasa si la frase que la nombra la
// niega, ni si el mensaje pregunta.
//
// Y «el ci de main está roto» la nombra sin negar nada: ninguna lectura de palabras lo separa de un pedido. Por
// eso, donde hay diálogo, lo que esto deja pasar se pregunta (caso 657).
function ordersCommit(text, item) {
  const branch = item.split(' ')[1].toLowerCase()
  if (/[?¿]/.test(text)) return false
  return String(text).split(/[.;\n]+/).some((clause) => {
    const words = clause.toLowerCase().split(/[\s"'`(),:«»!¡?¿]+/)
    return words.includes(branch) && !CHAT.NEGATION.test(clause)
  })
}

function liveCommit(input) {
  if (process.env.CI) return
  const command = commandOf(input)
  if (!isCommit(command)) return
  const dir = gitDirectory(command, cwdOf(input), input)
  if (!owns(input, dir)) return
  const root = opsRoot(input)
  if (root && (configOf(root).runner || {}).commitToLiveBranch === true) return
  if (!git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD'])) return
  const branch = branchAfter(command, git(dir, ['branch', '--show-current']))
  if (!branch || !liveBranches(dir, root).has(branch)) return
  const item = `commit ${branch}`
  if (CHAT.authorized(input, [item], { asked: CHAT.confirmedOnly }).length) return
  // «El ci de main está roto» la nombra igual que «commiteá en main»: nombrarla abre la confirmación, no el commit.
  if (CHAT.authorized(input, [item], { asked: ordersCommit, inherit: false }).length) {
    const native = CF.native(input)
    if (native) CF.askPerson(input)
    // Lo que su mensaje frena no queda esperando, y entonces ofrecer el sí sería mandarla a contestar en vano.
    const held = native ? false : CHAT.hold(input, [item])
    const how = native ? CF.LEAD
      : held && !held.dropped.length ? 'Decile que el commit cae en la rama viva y pedile que lo confirme: si lo '
        + 'que contesta es un sí, reintentá y pasa; si duda o dice que no, no reintentes. '
      : AP.REFUSED([item], input)
    block(`'git commit' cae en ${branch}, la rama viva de ${path.basename(dir)}, y la persona la nombró en su `
      + `mensaje. ${how}Si lo rechaza, cortá una rama —\`git switch -c <tipo>/<slug>\`— y commiteá ahí.`)
  }
  block(`'git commit' cae en ${branch}, la rama viva de ${path.basename(dir)}. No hace falta preguntarle a `
    + 'nadie: cortá una rama, que se lleva lo stageado, y reintentá el commit ahí. Para el trabajo de una '
    + 'tarea, `git switch -c <tipo>/<slug>` con el tipo del Conventional Commit; para estado de planning, la '
    + 'rama de trabajo de planning que ya exista o `git switch -c work/planning`.\n'
    + `Commitear en ${branch} pasa si la persona lo pide en el chat nombrando la rama —«commiteá en `
    + `${branch}»— y lo confirma, o siempre con runner.commitToLiveBranch: true en ops.config.json, que lo decide `
    + 'una persona.')
}

module.exports = { liveCommit, ordersCommit, branchAfter }
