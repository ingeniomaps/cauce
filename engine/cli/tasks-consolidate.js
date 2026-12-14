'use strict'

// `ops tasks consolidate <ops-root> <hito>`: lleva a ops lo cerrado en un hito del árbol de tareas (caso 616; plan de
// equipos grandes, sección 7). En orden: integra el árbol y el `main` de ops; se niega si el hito no lo tiene quien lo
// corre, si le queda una tarea sin cerrar, o si una entrada no le toca —en uno personal, la de otra persona que no lo
// tuvo antes de una baja; en uno compartido, la de alguien que nunca lo tuvo o de otra tarea con el mismo slug—, está
// retenida (caso 621) o choca con otra de ops; archiva el hito y lo publica en el árbol, y si eso no sale se detiene;
// arma `consolidate/<persona>/<hito>` sobre `origin/<main>` con plumbing —las entradas con el texto publicado y el
// cierre de cada épica que ese PR completa—; y avisa si otra `consolidate/*` de origin trae historias de las mismas
// épicas.
//
// No toca el checkout de ops ni empuja (decisión 1 del caso): publicar en ops es de la persona (R10), y la salida dice
// el comando. Lo archivado no se deshace si el PR no se mergea: la unión de `done/` lee `archive/`, y volver a correrlo
// rehace la rama.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const P = require('../planning/parser')
const BK = require('../planning/backlog')
const CS = require('../planning/close')
const DP = require('../planning/dependents')
const V = require('../planning/view')
const S = require('./tasks-sync')
const TP = require('./tasks-publish')
const PACE = require('./tasks-pace')
const K = require('./tasks-kept')
const { firstLine } = require('./tasks')
const { fail, opsRoot, REFUSED, TODAY, USAGE } = require('./io')

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const short = (sha) => sha.slice(0, 8)
const dirs = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((one) => one.isDirectory())
  .map((one) => one.name).sort() } catch { return [] } }
const scopesUnder = (dir) => [...dirs(path.join(dir, 'people')).map((one) => `people/${one}`),
  ...dirs(path.join(dir, 'teams')).map((one) => `teams/${one}`), 'global']
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`

class Refusal extends Error {}
const refuse = (text) => { throw new Refusal(text) }

// Quién tuvo el hito compartido `id`, según lo publicado de `claims/<id>.md`: `latest` es el `owner` de la última
// versión —la del commit que la borró se lee en su padre— y `all`, el de cada una. Es contenido y no el sujeto del
// commit, que depende de qué publicación lo llevó (revisión 2 del caso).
function holdersOf(treeDir, branch, id) {
  const rel = `claims/${id}.md`
  const commits = S.out(treeDir, ['log', '--format=%H', `refs/remotes/origin/${branch}`, '--', rel]).split('\n')
    .filter(Boolean)
  const owners = commits.map((commit) => [commit, `${commit}^`].map((at) => S.run(treeDir, ['show', `${at}:${rel}`]))
    .find((shown) => shown.status === 0)).map((shown) => (shown ? P.frontmatter(shown.stdout)('owner') : ''))
  return { latest: owners[0] || '', all: new Set(owners.filter(Boolean)) }
}

// Dónde está el hito `id`: vivo en un alcance de quien corre (`V.backlog`, que ya sabe de reclamos y máquinas), o ya
// archivado por una corrida anterior. Lo que está en la carpeta de otra persona o en un equipo ajeno se niega
// nombrando de quién es. Devuelve `{ rel, base, tasks, archived, claim }`, con `rel` relativo al árbol.
function locate(view, id, branch) {
  const { dir, me } = view.tree
  const live = V.backlog(view).filter((one) => V.fromTree(one) && V.idOf(one) === id)
  if (live.length) {
    const [one] = live
    if (V.heldByOther(one)) {
      refuse(`el hito ${id} (${one.scope}) lo tiene ${one.held.owner}: lo consolida quien lo tiene`)
    }
    if (V.shared(one) && !one.mine) refuse(`el hito compartido ${id} no lo reclamó nadie: se consolida después de `
      + `tomarlo con ops claim <planning> ${id}`)
    if (V.elsewhere(one)) {
      refuse(`el hito ${id} lo reclamaste ${one.held.machine ? `desde la máquina ${one.held.machine}`
        : 'sin decir desde qué máquina'}: se consolida desde ésa, o pasalo antes con ops claim <planning> ${id} --here`)
    }
    return { id, rel: `${one.scope}/${one.file}`, scope: one.scope, base: one.base, archived: false,
      tasks: live.flatMap((milestone) => milestone.tasks), claim: V.shared(one) ? `claims/${id}.md` : '',
      shared: V.shared(one), holders: V.shared(one) ? holdersOf(dir, branch, id).all : new Set(),
      from: new Set(live.flatMap((milestone) => milestone.from || [])) }
  }
  const at = (root) => scopesUnder(root).find((scope) => fs.existsSync(path.join(root, scope, 'backlog', `${id}.md`)))
  const elsewhere = at(dir)
  const foreign = (scope) => (scope.startsWith('people/') ? `${id} es de ${scope.slice('people/'.length)}`
    : `${id} está en ${scope}, que no es un alcance tuyo`)
  if (elsewhere) refuse(`el hito ${foreign(elsewhere)}: lo consolida quien lo tiene`)
  for (const date of dirs(path.join(dir, 'archive')).reverse()) {
    const root = path.join(dir, 'archive', date)
    const scope = at(root)
    if (!scope) continue
    if (scope.startsWith('people/') && scope !== `people/${me.key}`) refuse(`el hito ${foreign(scope)}`)
    const rel = `archive/${date}/${scope}/backlog/${id}.md`
    const shared = !scope.startsWith('people/')
    // Archivado, un hito compartido ya no tiene reclamo: lo consolida quien lo tenía. Sin esto, cualquiera del equipo
    // llevaría sus entradas.
    const holders = shared ? holdersOf(dir, branch, id) : { latest: me.key, all: new Set() }
    // Sin ningún reclamo publicado, el único que pudo archivarlo es quien lo creó: `publishable` le deja su hito como
    // propio. Es su prefijo, y lo consolida esa persona (revisión 3 del caso).
    const creator = (id.match(/^([a-z0-9][a-z0-9_-]*)\./) || [])[1] || ''
    if (!holders.latest && !creator) {
      refuse(`no hay un claims/${id}.md publicado ni un prefijo de persona en ${id}: no se sabe quién lo tenía. `
        + `Pedíselo a quien lidera ${scope}`)
    }
    if (!holders.latest && creator !== me.key) {
      refuse(`el hito ${id} lo creó ${creator} y nunca se reclamó: lo consolida ${creator}`)
    }
    if (holders.latest && holders.latest !== me.key) {
      refuse(`el hito ${id} lo tenía ${holders.latest} (el último claims/${id}.md publicado): lo consolida esa persona`)
    }
    const base = path.join(root, scope)
    const read = BK.readBacklog(base).filter((one) => one.file === `backlog/${id}.md`)
    return { id, rel, scope, base, archived: true, claim: '', shared, holders: holders.all,
      tasks: read.flatMap((one) => one.tasks), from: new Set(read.flatMap((one) => one.from)) }
  }
  return refuse(`no hay un hito ${id} en el árbol de tareas, ni vivo ni archivado`)
}

// Lo que ops tiene en `base` (el `origin/<main>` recién traído, no el checkout, que puede estar atrás días): sus épicas
// y su `done/`, leídos con los mismos parsers sobre una copia en el temporal del sistema.
function opsAt(instance, base, prefix) {
  // `--full-tree`: con `-C` en una subcarpeta, git lee el pathspec relativo a ella, y `prefix` ya es desde la raíz.
  const listed = S.run(instance, ['ls-tree', '--full-tree', '-r', '-z', base, '--', `${prefix}planning/roadmap`,
    `${prefix}planning/done`]).stdout.split('\0').filter(Boolean).map((line) => {
    const [meta, rel] = line.split('\t')
    return { rel, sha: meta.split(' ')[2] }
  })
  const content = S.blobs(instance, listed.map((one) => one.sha))
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cauce-consolidate-'))
  try {
    for (const { rel, sha } of listed) {
      const file = path.join(scratch, rel.slice(prefix.length))
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, content.get(sha))
    }
    const planning = path.join(scratch, 'planning')
    const epics = P.readEpics(planning).map((epic) => ({ ...epic, at: `${prefix}${path.relative(scratch, epic.path)}`,
      text: fs.readFileSync(epic.path, 'utf8') }))
    return { epics, done: P.readDone(planning) }
  } finally { fs.rmSync(scratch, { recursive: true, force: true }) }
}

// Por cada tarea del hito, su entrada en la unión del árbol (activa o archivada) o en ops. Se niega con todo lo que
// falta junto, para que se corrija de una vez. En un hito compartido quien lo tiene lleva también lo que cerró quien
// lo tuvo antes, con su `owner` (decisión del 2026-11-29): si no, un hito que cambió de manos no lo consolidaba nadie.
function entries(view, milestone, ops, retained) {
  const { tasks, shared, holders, from } = milestone
  const elsewhere = shared ? DP.treeTasks(view).filter((one) => !(one.milestone === milestone.id
    && one.scope === milestone.scope)) : []
  const me = view.tree.me.key
  const sources = V.doneSources(view).filter((one) => one.scope !== 'ops')
  const ordered = [...sources.filter((one) => one.scope === 'tree'), ...sources.filter((one) => one.scope !== 'tree')
    .reverse()]
  const inOps = new Map(ops.done.entries.map((one) => [one.slug, one]))
  const bring = []
  const open = []
  const problems = []
  for (const { slug } of tasks) {
    const found = ordered.map((source) => ({ source, entry: source.entries.find((one) => one.slug === slug) }))
      .find((one) => one.entry)
    const there = inOps.get(slug)
    // Lo que cerró quien tuvo el hito personal antes de una baja (`from`, caso 708) es suyo, como en uno compartido.
    const closer = found && (shared || from.has(found.entry.owner)) ? found.entry.owner : me
    if (there && (!there.owner || there.owner !== closer)) {
      problems.push(`${slug}: ops ya tiene planning/${there.source} de ${there.owner || 'nadie'}, que es otra tarea `
        + 'con ese nombre: renombrá la del árbol')
      continue
    }
    if (there) continue
    if (!found) { open.push(slug); continue }
    const { source, entry } = found
    const rel = source.scope === 'tree' ? entry.source : `${source.scope}/${entry.source}`
    if (entry.owner !== me && !shared) {
      if (!from.has(entry.owner)) {
        problems.push(`${rel}: es de ${entry.owner || 'nadie'}, y se consolida sólo lo propio`)
      }
    } else if (entry.owner !== me) {
      // `done/` del árbol es plano: una entrada ajena con el slug de una tarea de este hito puede ser de otra tarea.
      // Las dos defensas no se tapan: una mira quién tuvo el hito, la otra si el slug vive en otro hito.
      const other = elsewhere.find((one) => one.slug === slug)
      if (!holders.has(entry.owner)) {
        problems.push(`${rel}: es de ${entry.owner || 'nadie'}, que nunca tuvo el hito ${milestone.id} (según `
          + `claims/${milestone.id}.md publicado): es otra tarea con ese nombre`)
      }
      if (other) {
        // Puede ser la misma tarea con un duplicado en la cola: no se sabe cuál cerró la entrada, así que no se afirma.
        problems.push(`${rel}: es de ${entry.owner}, y ${slug} está en este hito y en ${other.milestone} `
          + `(${other.scope}): renombrá el duplicado que no cerró esta entrada, con el nombre viejo al lado mientras `
          + `viva —slug-nuevo (antes: ${slug})— (R25)`)
      }
    }
    const held = K.holder(retained, rel)
    if (held) problems.push(`${rel}: está retenida por sync (${held.why})`)
    bring.push({ slug, rel, epic: entry.epic })
  }
  if (open.length) problems.unshift(`${plural(open.length, 'tarea', 'tareas')} sin cerrar: ${open.join(', ')}`)
  return { bring, problems }
}

// Las rutas de `paths` que en disco no están como en `HEAD` del árbol.
const dirty = (treeDir, paths) => (paths.length ? S.run(treeDir, ['status', '--porcelain', '-z',
  '--untracked-files=all', '--', ...paths]).stdout.split('\0').filter(Boolean).map((line) => line.slice(3)) : [])

// Borra las carpetas vacías desde `dir` hacia arriba, sin pasar de `stop`: las que creó un archivado que se deshizo.
function prune(dir, stop) {
  for (let at = dir; at.startsWith(`${stop}${path.sep}`); at = path.dirname(at)) {
    try { fs.rmdirSync(at) } catch { return }
  }
}

// Archiva el hito vivo y publica, con el movimiento y las entradas que falten como rutas que salen juntas o no salen.
// Si no sale, el disco vuelve a como estaba. Devuelve la ruta archivada y el resultado de `publishOwn`.
function archiveAndPublish(instance, treeDir, found, bring) {
  const pending = dirty(treeDir, bring.map((one) => one.rel))
  if (found.archived && !pending.length) return { at: found.rel, published: null }
  const moved = []
  let at = found.rel
  if (!found.archived) {
    at = `archive/${TODAY()}/${found.rel}`
    const target = path.join(treeDir, at)
    if (fs.existsSync(target)) refuse(`${at} ya existe: miralo y movelo antes de volver a consolidar`)
    const original = fs.readFileSync(path.join(treeDir, found.rel))
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, original)
    fs.rmSync(path.join(treeDir, found.rel))
    moved.push({ rel: found.rel, text: original }, { rel: at, text: null })
    const claim = found.claim && path.join(treeDir, found.claim)
    if (claim && fs.existsSync(claim)) {
      moved.push({ rel: found.claim, text: fs.readFileSync(claim) })
      fs.rmSync(claim)
    }
  }
  // Borrar lo que nunca se publicó no le cambia nada a git, y `publishOwn` rechaza la ruta atómica que no sale (caso
  // 707): el hito creado y cerrado el mismo día está sin trackear hasta el cierre.
  const shipped = moved.map((one) => one.rel).filter((rel) => fs.existsSync(path.join(treeDir, rel))
    || S.run(treeDir, ['cat-file', '-e', `HEAD:${rel}`]).status === 0)
  let result
  // Un error que tira `publishOwn` también deja el disco como estaba: el hito no queda movido sin haber salido.
  try { result = TP.publishOwn(instance, { atomic: [...shipped, ...pending], reason: 'now' }) }
  catch (error) { result = { outcome: 'error', reason: error.message } }
  if (result.outcome !== 'published') {
    for (const { rel, text } of moved) {
      const file = path.join(treeDir, rel)
      if (text === null) {
        fs.rmSync(file, { force: true })
        prune(path.dirname(file), treeDir)
      } else fs.writeFileSync(file, text)
    }
    refuse(`no se publicó ${found.archived ? 'lo que faltaba de las entradas' : 'el hito archivado ni sus entradas'}, `
      + `y no se armó la rama: ${result.outcome === 'offline' ? 'sin red: ' : ''}${result.reason}${result.left
      && result.left.length ? `; quedaron afuera ${result.left.map((one) => `${one.path} (${one.why})`).join(', ')}`
      : ''}${found.archived ? '' : '. El hito volvió a su lugar'}`)
  }
  return { at, published: result }
}

// Lo que el árbol ya publicó de cada entrada, que es lo que viaja a ops: si una no está en origin tal como en disco,
// no se arma nada.
function published(treeDir, branch, bring) {
  const ahead = Number(S.out(treeDir, ['rev-list', '--count', `refs/remotes/origin/${branch}..refs/heads/${branch}`]))
  const late = dirty(treeDir, bring.map((one) => one.rel))
  if (ahead || late.length) {
    refuse(`el árbol tiene ${late.length ? late.join(', ') : `${ahead} commit(s)`} sin publicar en origin: corré ops `
      + 'tasks sync --now y volvé a consolidar')
  }
  const shas = bring.map((one) => S.out(treeDir, ['rev-parse', `HEAD:${one.rel}`]))
  const content = S.blobs(treeDir, shas)
  return bring.map((one, i) => ({ ...one, text: content.get(shas[i]).toString() }))
}

// Las épicas que toca el hito: las que cierra con este PR y las que quedan abiertas, con lo que les falta.
function epicsOf(view, ops, tasks, brought) {
  const slugs = new Set(tasks.map((one) => one.slug))
  const nums = new Set([...tasks.map((one) => one.epic), ...brought.map((one) => one.epic)].filter(Boolean))
  const inOps = new Set([...ops.done.set, ...brought.map((one) => one.slug)])
  const touched = ops.epics.filter((epic) => epic.stories.some((story) => slugs.has(story.slug)) || nums.has(epic.num))
  const where = DP.treeTasks(view)
  const closedInTree = new Set(V.doneSources(view).filter((one) => one.scope !== 'ops').flatMap((one) => [...one.set]))
  const name = (slug) => {
    const one = where.find((task) => task.slug === slug)
    const closed = closedInTree.has(slug) ? ', cerrada en el árbol' : ''
    return one ? `${slug} (hito ${one.milestone}, de ${one.owner || 'nadie'}${closed})`
      : `${slug} (no está en ningún hito del árbol${closed})`
  }
  const closes = []
  const open = []
  for (const epic of touched.filter((one) => ['open', 'active'].includes(one.status) && one.stories.length)) {
    const missing = epic.stories.filter((story) => !inOps.has(story.slug)).map((story) => story.slug)
    if (missing.length) open.push({ epic, missing: missing.map(name) })
    else closes.push({ epic, text: CS.closedEpic(epic.text) })
  }
  return { touched, closes, open }
}

// Un commit sobre `base` con `rows` (`{ path, text }`), en un índice aparte: el del checkout no se toca.
function commitOnto(instance, base, rows, message) {
  // Uno por proceso: dos `consolidate` a la vez en el mismo checkout se pisarían el índice temporal.
  const indexFile = S.out(instance, ['rev-parse', '--path-format=absolute', '--git-path',
    `cauce-consolidate-${process.pid}.index`])
  const extra = { GIT_INDEX_FILE: indexFile }
  try {
    if (S.run(instance, ['read-tree', base], { extra }).status !== 0) refuse(`no se pudo leer ${short(base)} de ops`)
    const info = rows.map((row) => `100644 ${S.run(instance, ['hash-object', '-w', '--stdin'], { input: row.text })
      .stdout.trim()}\t${row.path}`)
    const listed = S.run(instance, ['update-index', '-z', '--index-info'], { extra,
      input: info.map((one) => `${one}\0`).join('') })
    const tree = listed.status === 0 ? S.run(instance, ['write-tree'], { extra }).stdout.trim() : ''
    if (!tree) refuse(`no se pudo armar el árbol de la rama: ${firstLine(listed)}`)
    // `commit-tree` no lee `commit.gpgsign`: por lo mismo que en `tasks-publish.js`.
    const sign = S.out(instance, ['config', '--type=bool', '--get', 'commit.gpgsign']) === 'true'
    const made = S.run(instance, ['commit-tree', ...(sign ? ['-S'] : []), tree, '-p', base, '-F', '-'],
      { input: message })
    if (made.status !== 0) refuse(`no se pudo hacer el commit de la rama${sign ? ' firmado' : ''}: ${firstLine(made)}`)
    return { sha: made.stdout.trim(), tree }
  } finally { fs.rmSync(indexFile, { force: true }) }
}

// Mueve `ref` (`consolidate/<persona>/<hito>`) al commit nuevo. Una corrida anterior se rehace; lo que la persona sumó
// a mano no se pisa, ni una rama que esté en un worktree, cuyo checkout quedaría desalineado.
function moveBranch(instance, ref, made, base, message, main) {
  const old = S.out(instance, ['rev-parse', '--verify', '--quiet', ref])
  const name = ref.slice('refs/heads/'.length)
  if (old) {
    const used = S.out(instance, ['worktree', 'list', '--porcelain']).split('\n').includes(`branch ${ref}`)
    if (used) refuse(`${name} está en un worktree: sacala de ahí (git worktree list) y volvé a consolidar`)
    const theirs = S.out(instance, ['log', '--format=%h %s', old, '--not', `refs/remotes/origin/${main}`])
      .split('\n').filter(Boolean).filter((line) => line.slice(line.indexOf(' ') + 1) !== message)
    if (theirs.length) {
      refuse(`${name} ya tiene commits que no son de consolidate (${theirs.join('; ')}): renombrala o borrala`)
    }
    if (S.out(instance, ['rev-parse', `${old}^{tree}`]) === made.tree && S.out(instance, ['rev-parse', `${old}^`])
      === base) return { sha: old, same: true }
  }
  const moved = S.run(instance, ['update-ref', ref, made.sha, old || '0'.repeat(made.sha.length)])
  if (moved.status !== 0) refuse(`no se pudo crear ${name}: ${firstLine(moved)}`)
  return { sha: made.sha, same: false }
}

// Las otras `consolidate/*` de origin que traen historias de las épicas que toca este hito (decisión 2 del caso).
function others(instance, ref, base, prefix, epics) {
  const notes = []
  const fetched = S.run(instance, ['fetch', '-q', '--prune', '--no-tags', '--no-write-fetch-head', 'origin',
    '+refs/heads/consolidate/*:refs/remotes/origin/consolidate/*'], { network: true })
  if (fetched.status !== 0) {
    return [`no se pudo mirar si otra consolidate/* de origin trae las mismas épicas: ${firstLine(fetched)}`]
  }
  const own = `refs/remotes/origin/${ref.slice('refs/heads/'.length)}`
  for (const remote of S.out(instance, ['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/consolidate/'])
    .split('\n').filter(Boolean)) {
    if (remote === own) continue
    const slugs = new Set(S.out(instance, ['diff', '--name-only', '--no-renames', '--diff-filter=AM',
      `${base}...${remote}`, '--', `:(top)${prefix}planning/done/`]).split('\n').filter(Boolean)
      // Lo que la base ya tiene igual entró por un squash de esa rama: no queda nada por mergear.
      .filter((file) => S.out(instance, ['rev-parse', '-q', '--verify', `${base}:${file}`])
        !== S.out(instance, ['rev-parse', '-q', '--verify', `${remote}:${file}`]))
      .map((one) => path.basename(one, '.md')))
    for (const epic of epics) {
      const shared = epic.stories.map((story) => story.slug).filter((slug) => slugs.has(slug))
      if (!shared.length) continue
      notes.push(`origin tiene ${remote.slice('refs/remotes/origin/'.length)} con historias de la épica ${epic.num} `
        + `(${shared.join(', ')}): el último de los dos PR en mergear actualiza su rama y vuelve a correr ops tasks `
        + 'consolidate, que es lo que cierra la épica')
    }
  }
  return notes
}

function run(instance, id) {
  const view = V.of(path.join(instance, 'planning'))
  if (!view.tree.mounted || !view.tree.me) refuse(view.tree.errors[0] || 'no se sabe quién sos')
  const treeDir = fs.realpathSync(view.tree.dir)
  const integrated = S.integrate(instance)
  if (!['current', 'integrated'].includes(integrated.outcome)) {
    refuse(`${integrated.outcome === 'offline' ? 'sin red: ' : ''}${integrated.reason}`)
  }
  if (!integrated.ops) refuse('la instancia no tiene un origin con su main: no hay ops a dónde consolidar')
  if (integrated.ops.error) refuse(`no se pudo traer ${integrated.ops.branch} de ops: ${integrated.ops.error}`)
  const main = integrated.ops.branch
  const me = view.tree.me.key
  const found = locate(view, id, S.settings(instance).tasks.branch)
  if (!found.tasks.length) refuse(`el hito ${id} no tiene tareas: no hay nada que consolidar`)
  const base = S.out(instance, ['rev-parse', '--verify', `refs/remotes/origin/${main}`])
  const prefix = S.out(instance, ['rev-parse', '--show-prefix'])
  const ops = opsAt(instance, base, prefix)
  const retained = new Map((integrated.retained || []).map((one) => [one.path, one]))
  const { bring, problems } = entries(view, found, ops, retained)
  if (problems.length) refuse(`no se consolida ${id}:\n${problems.map((one) => `  ✗ ${one}`).join('\n')}`)
  const { at, published: pushed } = archiveAndPublish(instance, treeDir, found, bring)
  const lines = [pushed ? `✓ hito ${id} archivado en ${at} y publicado en el árbol de tareas${pushed.commit
    ? `: ${short(pushed.commit)}` : ''}` : `✓ el hito ${id} ya estaba archivado en ${at}`]
  const pace = PACE.warning(pushed && pushed.pace)
  if (pace) lines.push(pace)
  const brought = published(treeDir, S.settings(instance).tasks.branch, bring)
  const epics = epicsOf(V.of(path.join(instance, 'planning')), ops, found.tasks, brought)
  const rows = [...brought.map((one) => ({ path: `${prefix}planning/done/${one.slug}.md`, text: one.text })),
    ...epics.closes.map(({ epic, text }) => ({ path: epic.at, text }))]
  if (!rows.length) return [...lines, `✓ ops ya tiene todo lo de ${id}: no hay rama que armar`].join('\n')
  // Con la persona en el nombre: el id de un hito personal se repite entre personas, y la rama de una pisaría la de
  // la otra, o el aviso de abajo mandaría a borrar su PR.
  const name = `consolidate/${me}/${id}`
  const ref = `refs/heads/${name}`
  const message = `consolidate ${id} (${me})`
  const { sha, same } = moveBranch(instance, ref, commitOnto(instance, base, rows, message), base, message, main)
  const closing = epics.closes.length ? `, cierra la épica ${epics.closes.map(({ epic }) => epic.num).join(', ')}` : ''
  lines.push(`✓ rama ${name} ${same ? 'ya estaba armada así' : 'armada'} sobre origin/${main} `
    + `(${short(sha)}): ${plural(brought.length, 'entrada', 'entradas')} de done/${closing}`)
  for (const { epic, missing } of epics.open) {
    lines.push(`  ! la épica ${epic.num} queda abierta: le ${missing.length === 1 ? 'falta' : 'faltan'} `
      + `${missing.join(', ')}; la cierra quien consolide la última`)
  }
  for (const note of others(instance, ref, base, prefix, epics.touched)) lines.push(`  ! ${note}`)
  const remote = `refs/remotes/origin/${name}`
  const there = S.out(instance, ['rev-parse', '--verify', '--quiet', remote])
  if (there && S.run(instance, ['merge-base', '--is-ancestor', there, sha]).status !== 0) {
    lines.push(`  ! origin ya tiene ${name} de una corrida anterior, con otro commit: si su PR ya se cerró, `
      + 'borrala allá antes de empujar ésta')
  }
  const url = S.out(instance, ['remote', 'get-url', 'origin'])
  lines.push('No se empujó nada a ops: publicar ahí es tuyo (R10). Para abrir el PR:',
    `  git -C ${instance} push origin ${name}`, `  y el PR contra ${main} de ese mismo remoto (${url})`)
  return lines.join('\n')
}

function consolidate(dir, id, cli) {
  if (cli && (cli.has('--now') || cli.has('--resolve'))) {
    fail('ops tasks consolidate: --now y --resolve son de sync; consolidate publica lo que necesita', USAGE)
  }
  if (!id) fail('ops tasks consolidate: falta el hito. `ops tasks consolidate <ops-root> <hito>`', USAGE)
  // El id arma rutas del árbol y el nombre de la rama: con `/` o `..` saldría de las dos.
  if (!/^[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)*$/.test(id)) {
    fail(`ops tasks consolidate: «${id}» no es el id de un hito (el nombre de su archivo, sin .md)`, USAGE)
  }
  const instance = opsRoot(dir)
  let config
  try { config = JSON.parse(fs.readFileSync(path.join(instance, 'ops.config.json'), 'utf8')) } catch {
    fail(`ops tasks consolidate: ${instance} no tiene un ops.config.json que se pueda leer: no es una instancia`, USAGE)
  }
  // Sin la clave nada cambia: el mismo exit de un subcomando que no aplica.
  if (!isObject(config.tasks)) {
    fail('ops tasks consolidate: el modo de tareas no está prendido: falta la clave tasks en ops.config.json', USAGE)
  }
  try { console.log(run(instance, id)) } catch (error) {
    if (!(error instanceof Refusal)) throw error
    fail(`ops tasks consolidate: ${error.message}`, REFUSED)
  }
}

// Las piezas que arman la rama de ops, y la que barre las carpetas vacías, las usa también la baja de una persona
// (caso 619), que consolida lo que dejó cerrado sin un hito de por medio.
module.exports = { consolidate, Refusal, opsAt, epicsOf, commitOnto, moveBranch, others, prune }
