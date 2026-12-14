'use strict'

// `ops review-take`: quien revisa toma, desde su máquina, la tarea que otra persona publicó en Review con `ops review`
// (caso 605). Es la mitad de quien revisa, y por eso no es una forma de `ops review`, que es la de quien pide la
// revisión. Lee la reserva publicada del dueño, trae de `origin` del repositorio del servicio sólo la rama que dice,
// arma un árbol suelto en ese commit y escribe el WIP propio en Review, que es lo que `--role review` retoma y lo que
// abre ese árbol al guard. No toca la reserva ni nada del dueño, no publica y no empuja: de red, integra el árbol antes
// de leer la reserva (caso 641), hace ese fetch, y un `ls-remote` cuando falla, para saber si la rama está.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const P = require('../planning/parser')
const CL = require('../planning/claims')
const ST = require('../planning/state')
const V = require('../planning/view')
const DP = require('../planning/dependents')
const RV = require('../planning/reviews')
const LN = require('../planning/lines')
const R = require('../core/repos')
const { treeOf } = require('../core/task-trees')
const { BRANCH: LINE } = require('../core/line-trees')
const S = require('./tasks-sync')
const F = require('./tasks-fresh')
const { branchProblem } = require('./review')
const { fail, planningRoot, TODAY, USAGE, REFUSED } = require('./io')

const git = (cwd, ...args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
const said = (result) => String(result.stderr || result.stdout || '').trim().split('\n')[0]

// La tarea ajena en Review, o el motivo por el que no se puede tomar.
function foreignTask(root, slug) {
  const view = V.of(root)
  if (!view.tree) {
    return { why: 'ops review-take es del modo de tareas: toma la tarea que otra persona publicó en Review. Sin la '
      + 'clave tasks la revisión es de esta máquina, con el WIP en phase: Review.', code: USAGE }
  }
  const { me, mounted, errors } = view.tree
  if (!mounted || !me) return { why: errors[0] || 'modo de tareas: no se sabe quién sos', code: USAGE }
  if (ST.snapshot(root).done.set.has(slug)) {
    return { why: `${slug} ya está cerrada: no hay qué revisar.`, code: REFUSED }
  }
  const found = DP.treeTasks(view).find((one) => one.slug === slug)
  if (!found) return { why: `${slug} no está en ningún hito del árbol de tareas.`, code: USAGE }
  if (!found.owner) return { why: `${slug} es de un hito compartido que no reclamó nadie: no hay tarea de otra `
    + 'persona que revisar.', code: REFUSED }
  if (found.owner === me.key) return { why: `${slug} es tuya: la revisa otra persona.`, code: USAGE }
  const reviewed = RV.inReview(view, RV.tasksBranch(path.resolve(root, '..')), slug)
  if (!reviewed) {
    return { why: `${slug} no está en Review: la reserva publicada de ${found.owner} (people/${found.owner}/claims/`
      + `${slug}.md) no dice phase: review. Pasa a Review cuando ${found.owner} corre ops review con el PR; si ya lo `
      + 'hizo, traelo con ops tasks sync.', code: REFUSED }
  }
  return { task: reviewed }
}

// El repositorio del servicio y la carpeta del servicio adentro, o el motivo.
function productOf(ops, service) {
  const repos = R.reposFor(ops, service)
  if (repos.length !== 1) {
    return { why: repos.length ? `${service || '.'} existe en más de un repositorio (${repos.join(', ')}): no sé de `
      + 'cuál traer la rama.' : `no encontré el repositorio de ${service || '(sin service)'} en workspaceRoots.` }
  }
  const [repo] = repos
  const seen = R.serviceDirs(ops, service).filter((dir) => fs.existsSync(dir))
    .find((dir) => !path.relative(repo, fs.realpathSync(dir)).startsWith('..'))
  return { repo, inside: seen ? path.relative(repo, fs.realpathSync(seen)) : '' }
}

// Trae la rama de `origin` y devuelve su commit, o el motivo. `closing` es la orden de cierre que se dicta.
function fetched(repo, branch, closing) {
  if (!git(repo, 'remote', 'get-url', 'origin').stdout.trim()) {
    return { why: `${repo} no tiene remoto origin: la rama de la reserva se trae de origin del repositorio del `
      + 'servicio.' }
  }
  const got = S.fetch(repo, [branch])
  if (got.present) {
    return { why: `${branch} está en origin y no se pudo traer a ${repo}: ${got.offline}. Reintentar no lo cambia: `
      + 'suele ser un ref local que choca con ése.' }
  }
  if (got.offline) return { why: `no se pudo traer ${branch} de origin de ${repo}: ${got.offline}. Reintentalo.` }
  if (got.missing.length) {
    return { why: `la rama ${branch} no está en origin de ${repo}: quien construyó la empuja ahí antes de pasarla a `
      + 'Review. Esta versión trae sólo de origin, así que con un fork no sirve traerla a mano: revisala a mano y '
      + `cerrala con ${closing}.` }
  }
  const commit = git(repo, 'rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}^{commit}`)
  return { commit: commit.stdout.trim() }
}

// Las puntas que `refs/remotes/origin/<branch>` dejó atrás en este clon: la vieja de cada entrada de su reflog, que es
// la única huella de la punta que el clon ya traía sin anotarla (`git reflog` lista sólo la nueva). La nueva sobra: es
// la vieja de la entrada siguiente, o la punta actual, que ya alcanza un ref. Lo escribe cada fetch con
// `core.logAllRefUpdates`; sin reflog —o con reftable, que no deja `logs/`— no hay puntas, y review-take se niega.
function publishedHeads(repo, branch) {
  const log = git(repo, 'rev-parse', '--git-path', `logs/refs/remotes/origin/${branch}`).stdout.trim()
  let text = ''
  try { text = fs.readFileSync(path.resolve(repo, log), 'utf8') } catch { text = '' }
  return new Set(text.split('\n').map((entry) => entry.split(' ')[0]).filter((sha) => /^[0-9a-f]{40,64}$/.test(sha)))
}

// El árbol suelto en `commit`, al lado del repositorio como el de `ops worktree`, o el motivo. Lo que puede dejar atrás
// sin un ref es una punta que origin publicó en `branch`, que quien construyó pudo reescribir con un push forzado. Lo
// dice el reflog y no el WIP, que la sesión escribe (caso 628). El reflog también se escribe a mano
// —`git update-ref`, `git reflog write`— y una punta reescrita vence con `gc.reflogExpireUnreachable`, 30 días: cierra
// el camino accidental, no uno deliberado, y vencido sólo se pierde el atajo.
function treeAt(repo, slug, commit, branch) {
  const target = treeOf(repo, slug)
  if (git(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${LINE}${slug}`).status === 0) {
    return { why: `${target} es la carpeta de la línea ${slug}: una tarea que se llama como una línea no se revisa `
      + 'acá.' }
  }
  // Sin el primero, que es el checkout principal («The main worktree is listed first», git help worktree, 2.53.0):
  // con la raíz declarada en un árbol enlazado, el principal puede llamarse `<repo>-<slug>`, y moverlo era moverle el
  // trabajo a quien revisa (revisión 2 del caso 605).
  const [main, ...listed] = git(repo, 'worktree', 'list', '--porcelain').stdout.split('\n')
    .filter((one) => one.startsWith('worktree ')).map((one) => one.slice('worktree '.length))
  // Un enlace en ese lugar no es el árbol, como en el guard (`registered`): seguirlo movía el checkout de adonde lleva.
  let linked = false
  try { linked = fs.lstatSync(target).isSymbolicLink() } catch { linked = false }
  if (linked) return { why: `${target} es un enlace: el árbol de la revisión es una carpeta ahí, no adonde lleve.` }
  if (!fs.existsSync(target)) {
    const added = git(repo, 'worktree', 'add', '-q', '--detach', target, commit)
    return added.status === 0 ? { target } : { why: `git worktree add falló: ${said(added)}` }
  }
  const same = (one) => fs.existsSync(one) && fs.realpathSync(one) === fs.realpathSync(target)
  if (main && same(main)) {
    return { why: `${target} es el checkout principal de ${repo}, no el árbol de una revisión: no lo muevo.` }
  }
  if (!listed.some(same)) {
    return { why: `${target} ya existe y no es un árbol de ${repo}: movelo o borralo.` }
  }
  // Un árbol en una rama es el de una tarea que se construye en esta máquina: moverlo le cambiaría el trabajo.
  if (git(target, 'symbolic-ref', '--quiet', 'HEAD').status === 0) {
    return { why: `${target} es el árbol de una rama de esta máquina, no el de una revisión: no lo muevo.` }
  }
  // Suelto y con commits que ningún ref alcanza es trabajo de esta máquina: moverlo lo dejaba colgado.
  const head = git(target, 'rev-parse', 'HEAD').stdout.trim()
  const kept = git(repo, 'for-each-ref', '--count=1', '--contains', head).stdout.trim()
  if (!kept && !publishedHeads(repo, branch).has(head)) {
    return { why: `${target} está suelto en ${head.slice(0, 12)}, con commits que ningún ref alcanza, y moverlo los `
      + `dejaría colgados. Guardalos en una rama (git -C ${target} switch -c <rama>) o retiralo con git worktree `
      + 'remove, y volvé a correr ops review-take.' }
  }
  const moved = git(target, 'checkout', '-q', '--detach', commit)
  return moved.status === 0 ? { target } : { why: `no pude dejar ${target} en ${commit.slice(0, 8)}: ${said(moved)}` }
}

function wipText({ slug, owner, branch, pr, service, tier }, { commit, target, repo }) {
  const fields = { task: slug, phase: 'Review', status: 'ACTIVE', started: TODAY(), service, lane: tier,
    'review-of': owner, branch, commit, pr, tree: target }
  const head = Object.entries(fields).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`)
  return `---\n${head.join('\n')}\n---\n\n## Plan aprobado\n\n1. [x] Construida por ${owner} en ${branch}, commit `
    + `${commit.slice(0, 12)}, traída de origin de ${repo}. Se revisa en ${target}.\n`
}

function reviewTake(dir, slug, cli) {
  const root = planningRoot(dir)
  if (!slug) return fail('Falta la tarea. `ops review-take <planning-dir> <tarea>`', USAGE)
  if (!RV.SLUG.test(slug)) return fail(`${slug} no es el slug de una tarea.`, USAGE)
  const ops = path.resolve(root, '..')
  // La reserva en Review la publicó otra persona, quizá hace un minuto (caso 641).
  F.current(ops)
  // Dentro de una línea, el WIP es el de su runner (caso 634), igual que en `claim` y `context`.
  const asked = LN.sessionLine(root, cli.value('--line'))
  if (asked.error) return fail(asked.error, USAGE)
  const { task, why, code } = foreignTask(root, slug)
  if (!task) return code === USAGE ? fail(why, USAGE) : fail(why, REFUSED)
  const branch = task.branch || CL.branchOf(slug)
  const bad = branchProblem(branch)
  if (bad) return fail(`la reserva de ${task.owner} dice una rama que no es un nombre de rama: ${bad}`, REFUSED)
  const from = CL.runner(asked.id, ops)
  const wipFile = path.join(root, 'wip', `${P.wipName(from)}.md`)
  const own = P.readWip(root, from)
  if (own && own.task !== slug) {
    // Dos personas que se revisan entre sí tienen cada una su tarea esperando revisión (caso 645): sale con otro id.
    return fail(`este runner ya tiene ${own.task} en wip/${P.wipName(from)}.md: terminala o dejala en IDLE antes de `
      + `revisar ${slug}. Si ${own.task} está esperando su propia revisión, revisá ${slug} con otro id de runner: `
      + 'CAUCE_RUNNER=<otro id> al abrir la sesión.', REFUSED)
  }
  const service = task.task.service || ''
  const product = productOf(ops, service)
  if (product.why) return fail(product.why, USAGE)
  // Con la línea por la bandera, `done` sin `--line` resuelve el runner principal y deja este WIP colgado (caso 709).
  // Si vino por `CAUCE_RUNNER`, la bandera sobra y no estorba: `sessionLine` acepta las dos si coinciden.
  const closing = `ops done <planning> ${slug} --fields <archivo>${asked.id ? ` --line ${asked.id}` : ''} --reviewer`
  const got = fetched(product.repo, branch, closing)
  if (got.why) return fail(got.why, REFUSED)
  const tree = treeAt(product.repo, slug, got.commit, branch)
  if (tree.why) return fail(tree.why, REFUSED)
  fs.mkdirSync(path.dirname(wipFile), { recursive: true })
  fs.writeFileSync(wipFile, wipText({ ...task, service, tier: task.task.tier },
    { commit: got.commit, target: tree.target, repo: product.repo }))
  const work = path.join(tree.target, product.inside)
  const out = { slug, owner: task.owner, branch, pr: task.pr, commit: got.commit, repo: product.repo,
    path: tree.target, work, wipFile: `wip/${P.wipName(from)}.md` }
  if (cli.has('--json')) return console.log(JSON.stringify(out))
  console.log(`✓ ${slug} de ${task.owner} en revisión: ${branch} en ${got.commit.slice(0, 12)}, en ${tree.target}`)
  console.log(`  WIP ${out.wipFile} en phase: Review. Si aprobás, cerrala con ${closing}; si no, los hallazgos van `
    + 'al PR' + (task.pr ? ` (${task.pr}).` : '.'))
}

module.exports = { reviewTake }
