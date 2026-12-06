'use strict'

// Las tareas que otra persona publicó en Review (casos 601 y 605): las de su carpeta del árbol cuya reserva, leída
// como está publicada, dice `phase: review`. `reviewing` devuelve las que además tienen en este planning un WIP en
// Review, que es la marca de que alguien de esta máquina la está revisando. Lo leen `check`, para no dar ese WIP por
// error; `context`, para dar la tarea con su aceptación; `ops review-take` y `ops done --reviewer`, que la toman y la
// cierran; y el guard de límites, que abre el árbol de quien revisa. Sin la clave `tasks` no hay nada que leer.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const P = require('./parser')
const V = require('./view')
const DP = require('./dependents')

// Sin las `GIT_*` del entorno, por lo mismo que `gitEnv` en `view.js`.
const env = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))

// `rel` como está publicado: la rama del árbol en origin, que trajo el último sync. Ni el disco ni `HEAD`, porque en la
// carpeta de otra persona los dos los puede escribir cualquiera en esta máquina, con un commit local.
function published(treeDir, branch, rel) {
  const shown = spawnSync('git', ['-C', treeDir, 'show', `refs/remotes/origin/${branch}:${rel}`],
    { encoding: 'utf8', env: env() })
  return shown.status === 0 ? shown.stdout : null
}

// La rama del árbol según el `ops.config.json` en disco. `ops done --reviewer` la toma de `HEAD` (`S.settings`), que
// es más estricto, porque publica; para leer alcanza con ésta.
function tasksBranch(instance) {
  try {
    const { tasks } = JSON.parse(fs.readFileSync(path.join(instance, 'ops.config.json'), 'utf8'))
    return tasks && typeof tasks.branch === 'string' ? tasks.branch : ''
  } catch { return '' }
}

// La forma de un slug que se puede revisar, la misma que `--task` en `autobuild`: una sola carpeta, sin `..` ni barra,
// porque arma la ruta del árbol. La valida `ops review-take`; el guard arma esa ruta también, pero sólo para una tarea
// que `inReview` encontró con su reserva publicada.
const SLUG = /^[a-z0-9][a-z0-9._-]*$/i

// `slug` si es de otra persona y su reserva publicada está en Review, con la rama y el PR que dice; null si no.
function inReview(view, branch, slug) {
  if (!view.tree || !view.tree.me || !branch) return null
  const found = DP.treeTasks(view).find((one) => one.slug === slug)
  if (!found || !found.owner || found.owner === view.tree.me.key) return null
  const claim = published(view.tree.dir, branch, `people/${found.owner}/claims/${slug}.md`)
  const field = claim === null ? null : P.frontmatter(claim)
  if (!field || field('phase') !== 'review') return null
  return { ...found, branch: field('branch'), pr: field('pr') }
}

// Los WIP de este planning en Review sobre una tarea ajena en Review y sin cerrar, con lo que `ops review-take` les
// escribió. Cerrada en cualquier `done/` ya no espera esta revisión, aunque la reserva siga en Review: la cierra quien
// revisó con `ops done --reviewer`, que no toca la reserva del dueño (caso 627).
function reviewing(root) {
  const wips = P.readWips(root).filter((one) => /^review$/i.test(one.phase))
  if (!wips.length) return []
  const view = V.of(root)
  const branch = tasksBranch(path.resolve(root, '..'))
  const closed = V.done(view).set
  return wips.map((wip) => {
    const found = !closed.has(wip.task) && inReview(view, branch, wip.task)
    if (!found) return null
    const field = P.frontmatter(P.read(path.join(root, 'wip', `${wip.runner}.md`)))
    return { ...found, wipFile: `wip/${wip.runner}.md`, commit: field('commit'), tree: field('tree') }
  }).filter(Boolean)
}

module.exports = { SLUG, published, tasksBranch, inReview, reviewing }
