'use strict'

// Las ramas `hotfix/*` que no volvieron a una rama viva (caso 666). Un hotfix parte de lo desplegado y se integra en
// producción; si no vuelve a las demás ramas vivas, la release siguiente sale de una que no lo tiene y lo deshace. El
// molde lo pide en prosa (`delivery/branches.md`, «Hotfix»), y esto lo avisa desde `check`: avisa y no frena, porque
// el hotfix en curso todavía no volvió y es legítimo.

const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { liveBranches } = require('../hooks/push')

// Un repositorio con miles de ramas pasa el MiB de salida que Node acepta por defecto, y el aviso se apagaría callado.
const git = (repo, ...args) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 })
const out = (repo, ...args) => { const run = git(repo, ...args); return run.status === 0 ? run.stdout.trim() : '' }

// De dónde se cortó el hotfix: la etiqueta más nueva de su historia, sin contar la punta, que puede ser la de su propia
// release. Sin ella, lo que el hotfix «trae» incluye lo de su rama de release —el cambio de versión—, que no vuelve
// nunca al tronco y lo haría avisar para siempre.
const cutFrom = (repo, tip) => out(repo, 'describe', '--tags', '--abbrev=0', `${tip}^`)

// Si `ref` ya tiene lo que trae `tip` desde `base`, por cualquiera de las formas en que un hotfix vuelve: merge o
// cherry-pick (`git cherry` no deja ningún commit afuera, o `-x` nombra el que dejó) o squash (mergearlo no cambia el
// árbol, desde la base o desde donde se separan: con la base, un hotfix que se puso al día mergeando main arrastra lo
// que la rama viva resolvió distinto). El ancestro va primero porque es el caso común y cuesta una fracción de
// `git cherry` en un repo grande.
function holds(repo, ref, tip, base = '') {
  if (git(repo, 'merge-base', '--is-ancestor', tip, ref).status === 0) return true
  const picked = git(repo, 'cherry', ref, tip, ...(base ? [base] : []))
  const missing = String(picked.stdout || '').split('\n').filter((line) => line.startsWith('+ '))
    .map((line) => line.slice(2))
  if (picked.status === 0 && missing.every((sha) => out(repo, 'log', base ? `${base}..${ref}` : ref, '-1',
    '--format=%H', '-F', '--grep', `cherry picked from commit ${sha}`))) return true
  const tree = out(repo, 'rev-parse', `${ref}^{tree}`)
  return [...new Set([base, ''])].some((from) => {
    const merged = git(repo, 'merge-tree', '--write-tree', ...(from ? [`--merge-base=${from}`] : []), ref, tip)
    return merged.status === 0 && String(merged.stdout).split('\n')[0] === tree
  })
}

function warnings(repo, opsRoot) {
  const refs = out(repo, 'for-each-ref', '--format=%(refname)%09%(objectname)', 'refs/heads/', 'refs/remotes/')
    .split('\n').filter(Boolean).map((line) => line.split('\t'))
  const remote = (name) => name.startsWith('refs/remotes/') && name.split('/').length > 3
  const short = (name) => (remote(name) ? name.split('/').slice(3) : name.split('/').slice(2)).join('/')
  const copies = (branch) => refs.filter(([name]) => (name.startsWith('refs/heads/') || remote(name))
    && short(name) === branch)
  const live = [...liveBranches(repo, opsRoot)].filter((branch) => copies(branch).length)
  const hotfixes = [...new Set(refs.map(([name]) => short(name)))].filter((branch) => branch.startsWith('hotfix/'))
  const found = []
  for (const branch of hotfixes) {
    // Una rama viva cuenta si la tiene cualquiera de sus copias: un `develop` local atrasado no tapa al del remoto.
    // Del hotfix cuenta cada copia, porque la local puede ir adelante de la publicada.
    const missing = copies(branch).map(([name, tip]) => ({ name, tip, base: cutFrom(repo, tip) }))
      .map((one) => ({ ...one, lacking: live.filter((to) => !copies(to).some(([ref]) => holds(repo, ref, one.tip,
        one.base))) })).filter((one) => one.lacking.length)
    if (!missing.length) continue
    // Se nombra la copia que falta y contiene a las demás: si la remota va adelantada, mergear la local no la trae.
    const first = missing.find((one) => missing.every((other) => git(repo, 'merge-base', '--is-ancestor', other.tip,
      one.tip).status === 0)) || missing[0]
    const named = first.name.replace(/^refs\/(heads|remotes)\//, '')
    const lacking = live.filter((to) => missing.some((one) => one.lacking.includes(to)))
    // Cortado de una etiqueta que la rama viva no tiene —la de una release—, un merge trae también el cambio de versión
    // de esa release: ahí van los commits del hotfix sin sus merges, y `^HEAD` deja afuera lo que la rama ya tiene,
    // como lo que entró al hotfix al ponerse al día con ella.
    const apart = first.base && lacking.some((to) => !copies(to).some(([ref]) => git(repo, 'merge-base',
      '--is-ancestor', first.base, ref).status === 0))
    const how = apart ? `\`git cherry-pick -x --no-merges ${first.base}..${named} ^HEAD\``
      : `\`git merge ${named}\``
    found.push(`${path.basename(repo)}: el hotfix ${branch} no volvió a ${lacking.join(', ')}; una release desde ahí `
      + `lo deshace. Se trae con ${how} en cada una, o se borra la rama si ya volvió de otra forma`)
  }
  return found
}

module.exports = { warnings, holds }
