'use strict'

// `ops review`: la tarea que construí pasa a Review, a la vista de otra máquina (caso 601; plan de equipos grandes,
// secciones 7 y 8). Escribe en mi reserva `phase: review`, la rama y el enlace al PR, y la publica en el momento:
// quien revisa la espera. El código no viaja por acá. La rama la empuja y el PR lo abre la persona antes, con la
// autorización de siempre (R10), y este comando no hace push al repositorio del producto ni consulta el PR.

const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const CL = require('../planning/claims')
const P = require('../planning/parser')
const ST = require('../planning/state')
const V = require('../planning/view')
const S = require('./tasks-sync')
const TP = require('./tasks-publish')
const { fail, NOW, planningRoot, USAGE, REFUSED } = require('./io')

// Lo que se comprueba de `--pr` sin red: que sea una URL web con dónde, de una sola línea porque va al frontmatter, y
// sin nada que pueda ser una credencial —usuario, clave, query o fragmento—: la reserva la lee toda la organización y
// el enlace a un PR no los necesita. Si el PR existe lo ve quien revisa al abrirlo; preguntárselo al forge sería red y
// otra credencial. Los mensajes no repiten el valor: puede traer justo lo que no tiene que salir.
function prProblem(value) {
  if (!value) return 'Falta --pr <url>: el enlace al PR del producto, por donde quien revisa lee el código.'
  if (/\s/.test(value) || value.length > 500) return '--pr tiene espacios o saltos de línea, o pasa de 500 caracteres.'
  let url
  try { url = new URL(value) } catch { return '--pr no es una URL.' }
  if (!['https:', 'http:'].includes(url.protocol)) return '--pr no es un enlace web (http o https).'
  if (url.username || url.password || url.search || url.hash || value.includes('?') || value.includes('#')) {
    return '--pr trae usuario, clave, query (?…) o fragmento (#…): la reserva la lee toda la organización y ahí '
      + 'puede ir una credencial. Pasá el enlace al PR sin ellos.'
  }
  if (!url.hostname || url.pathname === '/') return '--pr no dice qué PR: le falta la ruta.'
  return ''
}

// La rama que se empujó, si no es la de la tarea (una de línea, o la viva): la decide git, sin red.
function branchProblem(name) {
  const checked = spawnSync('git', ['check-ref-format', '--branch', name], { encoding: 'utf8' })
  return checked.status === 0 && checked.stdout.trim() === name ? '' : `--branch ${name} no es un nombre de rama.`
}

function review(dir, slug, cli) {
  const root = planningRoot(dir)
  if (!slug) return fail('Falta la tarea. `ops review <planning-dir> <tarea> --pr <url>`', USAGE)
  const view = V.of(root)
  if (!view.tree) {
    return fail('ops review es del modo de tareas: publica en tu reserva del árbol que la tarea pasó a Review. Sin '
      + 'la clave tasks la revisión es de esta máquina, con el WIP en phase: Review (paso 12 del PROTOCOL).', USAGE)
  }
  const url = cli.value('--pr')
  const branch = cli.value('--branch') || CL.branchOf(slug)
  const bad = prProblem(url) || branchProblem(branch)
  if (bad) return fail(bad, USAGE)
  const { me, mounted, errors } = view.tree
  if (!mounted || !me) return fail(errors[0] || 'modo de tareas: no se sabe quién sos', USAGE)
  const state = ST.snapshot(root)
  if (state.done.set.has(slug)) return fail(`${slug} ya está cerrada: no hay qué pasar a Review.`, REFUSED)
  const home = `people/${me.key}`
  const claim = state.claims.find((one) => one.slug === slug && one.scope === home)
  if (!claim || claim.owner !== me.key) {
    // Una reserva en el `claims/` de ops es de una tarea de ops: ahí la revisión sigue siendo de esta máquina.
    if (state.claims.some((one) => one.slug === slug && one.scope === 'ops')) {
      return fail(`${slug} es una tarea de ops (claims/${slug}.md): la revisión entre personas es del árbol de tareas. `
        + 'En ops se revisa en esta máquina, con el WIP en phase: Review.', REFUSED)
    }
    return fail(`${slug} no tiene una reserva tuya en el árbol de tareas (${home}/claims/${slug}.md): pasa a Review `
      + 'lo que reservaste con ops claim.', REFUSED)
  }
  // Pasarla a Review avanza la tarea hacia su cierre, y desde la máquina de antes sólo se suelta (caso 620).
  const milestone = state.milestones.find((one) => one.tasks.some((task) => task.slug === slug))
  if (V.elsewhere(milestone)) return fail(V.AWAY(slug, milestone), REFUSED)
  const file = path.join(claim.base, claim.at)
  const rel = `${home}/${claim.at}`
  const before = fs.readFileSync(file, 'utf8')
  // La primera vez que pasa a Review queda su hora; volver a correrlo con otro PR no la mueve (caso 667). La que ya
  // estaba en Review sin la hora la pasó un motor anterior: ésa queda sin hora, no con la de esta vuelta.
  const was = P.frontmatter(before)
  const first = was('submitted') || was('phase') === 'review' ? {} : { submitted: NOW() }
  const after = CL.withFields(before, { phase: 'review', branch, pr: url, ...first })
  if (after !== before) fs.writeFileSync(file, after)
  const shown = S.run(view.tree.dir, ['show', `HEAD:${rel}`])
  if (shown.status === 0 && shown.stdout === after) {
    return console.log(`= ${slug} ya estaba publicada en Review con ${url}`)
  }
  const result = TP.publishOwn(path.resolve(root, '..'), { reason: 'waits', atomic: [rel] })
  if (result.outcome !== 'published') {
    return fail(`⚠ ${slug} quedó en Review en esta máquina y no se publicó: ${result.reason}. Quien revisa no la ve `
      + 'hasta que salga: volvé a correr ops review, o ops tasks sync --now.', REFUSED)
  }
  console.log(`✓ ${slug} publicada en Review: tu reserva dice rama ${branch} y PR ${url}`)
  console.log(TP.report(result))
  console.log(`  Quien revisa la cierra con ops done <planning> ${slug} --fields <archivo> --reviewer. Que la rama y `
    + 'el PR existan no se comprobó: los abriste vos.')
}

module.exports = { review, branchProblem }
