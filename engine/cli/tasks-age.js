'use strict'

// Lo que envejece en el árbol de tareas, leído del disco para `ops context` y `ops release`. Los reclamos de hito
// (caso 618) se juzgan con `claim-age.js`, la misma función que aplica `publishable` sobre el árbol integrado; lo
// personal sin tocar que no se archiva solo (caso 624) lo dejó escrito el cierre del día (`tasks-upkeep.js`).

const fs = require('node:fs')
const path = require('node:path')
const CA = require('../planning/claim-age')
const PE = require('../planning/people')
const UK = require('./tasks-upkeep')

const list = (dir, rel) => { try { return fs.readdirSync(path.join(dir, rel)) } catch { return [] } }

// El árbol que juzga una edad, sin `done/`: llega ya leído (las entradas de `V.done`, activas y archivadas).
function treeOf(treeDir, done) {
  const rels = [...list(treeDir, 'claims').map((name) => `claims/${name}`),
    ...list(treeDir, 'teams').flatMap((team) => list(treeDir, `teams/${team}/backlog`)
      .map((name) => `teams/${team}/backlog/${name}`)),
    ...list(treeDir, 'global/backlog').map((name) => `global/backlog/${name}`),
    ...list(treeDir, 'people').flatMap((one) => list(treeDir, `people/${one}/claims`)
      .map((name) => `people/${one}/claims/${name}`))].filter((rel) => rel.endsWith('.md'))
  const text = (rel) => { try { return fs.readFileSync(path.join(treeDir, rel), 'utf8') } catch { return null } }
  return CA.fromFiles(rels, text, done.map((one) => ({ slug: one.slug, owner: one.owner, fecha: one.fecha })))
}

// La pregunta de `leadReleases` en `publishable.js`, sobre el disco: la hace `ops release` antes de borrar nada.
// `leads` dice si `me` lidera el alcance del hito, `stale` si además lo puede soltar ya, y `agesOn` desde cuándo.
function leadRelease(view, id, done, today) {
  const tree = treeOf(view.tree.dir, done)
  const claim = tree.claims.find((one) => one.milestone === id)
  const scope = tree.scopes.get(id)
  const leads = Boolean(claim && scope && PE.covers(view.tree.me, scope))
  return { leads, stale: leads && CA.stale(claim, tree, today), agesOn: claim ? CA.agesOn(claim, tree) : '' }
}

// Lo que `context` suma: a quien lidera, los reclamos viejos de su alcance (`staleClaims`); a quien tiene un reclamo,
// cuándo envejece (`ownClaims`); y lo propio sin tocar que se avisa y no se archiva (`untouched`). Cada campo, sólo si
// tiene algo: sin nada, el JSON es el de siempre.
function context(view, today, done) {
  const { dir, me } = view.tree
  const tree = treeOf(dir, done.entries)
  const staleClaims = []
  const ownClaims = []
  for (const claim of tree.claims) {
    const scope = tree.scopes.get(claim.milestone)
    if (!scope) continue
    if (claim.owner === me.key) {
      ownClaims.push({ milestone: claim.milestone, agesOn: CA.agesOn(claim, tree) })
    } else if (PE.covers(me, scope) && CA.stale(claim, tree, today)) {
      const since = CA.lastActivity(claim, tree)
      staleClaims.push({ milestone: claim.milestone, owner: claim.owner, since, workdays: CA.workdays(since, today) })
    }
  }
  const untouched = UK.untouched(dir)
  return { ...(staleClaims.length ? { staleClaims } : {}), ...(ownClaims.length ? { ownClaims } : {}),
    ...(untouched.length ? { untouched } : {}) }
}

function lines(report, today) {
  const out = (report.staleClaims || []).map((one) => `STALE  ${one.milestone} de ${one.owner}: sin publicar nada de `
    + `sus tareas desde ${one.since} (${one.workdays} días laborales); lo podés soltar con ops release <planning> `
    + one.milestone)
  for (const one of report.ownClaims || []) {
    if (!one.agesOn) continue
    out.push(one.agesOn > today ? `AGE    tu reclamo de ${one.milestone} envejece el ${one.agesOn}`
      : `AGE    tu reclamo de ${one.milestone} envejeció el ${one.agesOn}: quien lidera lo puede soltar`)
  }
  return [...out, ...UK.lines(report.untouched || [], today)]
}

module.exports = { leadRelease, context, lines }
