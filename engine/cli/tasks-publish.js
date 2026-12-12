'use strict'

// Publicar lo propio en el árbol de tareas (caso 598; plan de equipos grandes, secciones 7 y 8). Es lo único que empuja
// al árbol, y lo hace por dentro del motor, donde los guards de commit y de push no lo ven: todo lo que ellos cuidan se
// comprueba acá. `publishOwn` la llaman `ops tasks sync --now` y, en el punto 7, `claim` y `done`.
//
// Cada vuelta, con el candado del worktree tomado: integrar (`integrate` del caso 590, que también niega un origin
// que no es el de la clave); elegir lo que esta persona puede publicar (`publishable`) y dejar afuera lo que falla
// `check` o el escaneo de secretos, o repite un nombre; un commit con un índice aparte, firmado si la configuración lo
// pide; y el push sin hooks. Si el remoto lo rechaza por llegar junto con otro, el commit se deshace y se vuelve a
// integrar.
//
// Devuelve y no imprime: `published` (con `sent` y `left`), `lost` (el reclamo de un hito lo ganó otra persona),
// `offline` (el fetch o el push no llegaron), `refused` (con `race` si otra máquina ganó todas las vueltas) o `busy`.
// Las rutas de `atomic` salen o no quedan: si el resultado no es `published`, la rama vuelve a donde estaba.

const fs = require('node:fs')
const path = require('node:path')
const P = require('../planning/parser')
const PE = require('../planning/people')
const SS = require('../core/secret-scan')
const TC = require('../planning/tree-check')
const V = require('../planning/view')
const CA = require('../planning/claim-age')
const { classify, ownerOfPath, missingReview, closesWhy, milestoneRefused } = require('../planning/publishable')
const { acquire } = require('../hooks/machine-lock')
const S = require('./tasks-sync')
const PACE = require('./tasks-pace')
const D = require('./tasks-disk')
const K = require('./tasks-kept')
const ST = require('./tasks-state')
const { firstLine, GITIGNORE } = require('./tasks')
const { TODAY } = require('./io')

// Cuántas veces se vuelve al `fetch` cuando el push llega junto con el de otra máquina: el tope acota lo que se gasta
// reintentando con muchas máquinas empujando a la vez.
const PUSH_ATTEMPTS = 3
const INDEX_TRIES = 3
const REASONS = ['claim', 'waits', 'now', 'closing']

const split0 = (text) => text.split('\0').filter(Boolean)
const short = (sha) => sha.slice(0, 8)
const pause = (millis) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, millis)

// El árbol integrado, de `HEAD`: el blob de cada ruta, y lo que `publishable` coteja de los reclamos, los hitos y las
// reservas. Con `ages`, también lo que juzga si un reclamo ajeno está viejo (caso 618), que lee además `done/`.
function readHead(treeDir, { ages = false } = {}) {
  const shas = new Map(split0(S.run(treeDir, ['ls-tree', '-r', '-z', 'HEAD']).stdout).map((line) => {
    const [meta, rel] = line.split('\t')
    return [rel, meta.split(' ')[2]]
  }))
  const milestone = /^(people\/[^/]+|teams\/[^/]+|global)\/backlog\/([^/]+)\.md$/
  const reservation = /^people\/([^/]+)\/claims\/([^/]+)\.md$/
  const wanted = [...shas.keys()].filter((rel) => /^claims\/[^/]+\.md$/.test(rel) || milestone.test(rel)
    || reservation.test(rel) || (ages && CA.wanted(rel)))
  const content = S.blobs(treeDir, wanted.map((rel) => shas.get(rel)))
  const text = (rel) => content.get(shas.get(rel)).toString()
  const claims = new Map(wanted.filter((rel) => rel.startsWith('claims/'))
    .map((rel) => [path.basename(rel, '.md'), P.frontmatter(text(rel))('owner')]))
  // Todos los que tienen el slug: con el último por ruta, `ls-tree` decidía de quién era un cierre (caso 719).
  const holders = new Map()
  for (const rel of wanted.filter((one) => milestone.test(one))) {
    const [, scope, id] = rel.match(milestone)
    const holder = scope.startsWith('people/') ? scope.slice('people/'.length) : claims.get(id) || ''
    for (const line of P.withoutComments(text(rel)).split('\n')) {
      const task = P.taskFromLine(line)
      if (task) holders.set(task.slug, [...(holders.get(task.slug) || []), holder])
    }
  }
  // Las reservas que su dueño publicó en Review: lo único que habilita el cierre de quien revisa (caso 601).
  const reviews = new Set(wanted.filter((rel) => reservation.test(rel)
    && P.frontmatter(text(rel))('phase') === 'review').map((rel) => rel.match(reservation).slice(1).join('/')))
  return { shas, tree: { claims, holders, reviews, ...(ages ? { activity: CA.fromFiles(wanted, text) } : {}) } }
}

// Si esta vuelta toca un reclamo de hito, en disco o en un commit local: sólo ahí hace falta juzgar una edad.
const touchesClaims = (ctx, names) => names.some((rel) => /^claims\/[^/]+\.md$/.test(rel))
  || Boolean(S.out(ctx.treeDir, ['log', '--format=', '--name-only', `refs/heads/${ctx.branch}`, ...onOrigin(ctx), '--',
    'claims/']))

// Lo que hay en disco en `rel`: el contenido, null si no está, o 'other' si no es un archivo. Debajo de un padre que no
// es una carpeta del árbol, como un symlink, no se lee: se publicaría lo de afuera.
function disk(treeDir, rel) {
  const problem = D.parentProblem(D.chainOf(treeDir, rel))
  if (problem) return { now: 'other', problem }
  let stat
  try { stat = fs.lstatSync(path.join(treeDir, rel)) } catch { return { now: null } }
  return stat.isFile() ? { now: fs.readFileSync(path.join(treeDir, rel)), exec: Boolean(stat.mode & 0o100) }
    : { now: 'other' }
}

const WHY = {
  leftover: 'la apartó un sync que se cortó y es lo que tenías en disco: miralo y borralo a mano',
  'not-a-file': 'no es un archivo, y sync publica sólo archivos',
  arrived: 'llegó de otra máquina y también cambió acá: juntalas a mano y corré ops tasks sync --resolve',
  raced: 'cambió en disco mientras se publicaba: sale en la próxima',
  unjudged: 'un commit local la cambió y en disco ya no está como quedó: publicá antes esa versión o deshacé el commit',
}

// Por qué no sale un commit local que toca lo retenido, con las tres salidas: el commit frena todo el push, y sin
// decirlas la persona no sabe que tomar la otra versión también hay que commitearlo.
const keptInCommit = (held, rel, branch) => `${held.path === rel ? '' : `está debajo o encima de ${held.path}, que `}`
  + `llegó cambiada de otra máquina el ${held.since} y este commit la toca. Hay tres salidas: tomar la de la otra `
  + `máquina (git checkout origin/${branch} -- ${held.path}, y commitearlo); juntarlas, commitearlas y correr ops `
  + `tasks sync --resolve ${held.path}; o deshacer el commit. Mientras tanto no se publica nada de lo propio, tampoco `
  + 'claim ni done'
const foreignWhy = (owner) => `es de ${owner || 'nadie que se pueda leer'}: no se publica desde esta máquina`
// Lo que no se publica de una ruta ajena, y por qué: si es un cierre de quien revisa, que la reserva no está en Review,
// porque su dueño la soltó, la sacó de Review o nunca la pasó.
function whyForeign(row, me, tree) {
  const owner = missingReview(row.path, { me, before: row.before, after: row.after, tree })
  if (!owner) {
    return closesWhy(row.path, { me, before: row.before, after: row.after, tree })
      || milestoneRefused(row.path, { me, before: row.before })
      || foreignWhy(ownerOfPath(row.path, row.before, row.after))
  }
  const at = `people/${owner}/claims/${path.basename(row.path)}`
  return `la reserva de ${owner} (${at}) no está en Review: el cierre de quien revisa sale sólo de una tarea en `
    + `Review. Si ${owner} la pasa con ops review, sale; si no, borrá la entrada`
}

// Lo que ya está publicado, para `rev-list`: la rama del árbol en origin y nada más. Cualquier otra ref de origin la
// puede escribir quien sea con `update-ref`, y un commit que alcance no saldría juzgado. Sin la rama, nada lo está.
const onOrigin = ({ treeDir, branch }) => (S.out(treeDir, ['rev-parse', '--verify', '--quiet',
  `refs/remotes/origin/${branch}`]) ? ['--not', `refs/remotes/origin/${branch}`] : [])

// Los commits locales que van delante de origin, juzgados enteros antes de empujarlos: con `publishable` y el escaneo,
// y `touched` dice qué rutas tocaron para que `check` mire cómo quedaron. El primero que deja `ops tasks init`, con
// sólo su `.gitignore`, no es de nadie y sale. Uno que toca lo retenido (`retained`) no sale.
function ahead(ctx, tree, retained) {
  const { treeDir, branch, me } = ctx
  const blocked = []
  const touched = new Map()
  const empty = S.run(treeDir, ['hash-object', '-t', 'tree', '--stdin'], { input: '' }).stdout.trim()
  for (const commit of S.out(treeDir, ['rev-list', '--reverse', '--topo-order', `refs/heads/${branch}`,
    ...onOrigin(ctx)]).split('\n').filter(Boolean)) {
    const parent = S.out(treeDir, ['rev-parse', '--verify', '--quiet', `${commit}^`])
    const changed = S.changes(treeDir, parent || empty, commit)
    const content = S.blobs(treeDir, changed.flatMap((one) => [one.before, one.after]).filter(Boolean))
    const text = (sha) => (sha ? content.get(sha).toString() : null)
    const rows = changed.map((one) => ({ path: one.path, mode: one.mode, before: text(one.before),
      after: text(one.after) }))
    if (!parent && rows.length === 1 && rows[0].path === '.gitignore' && rows[0].after === GITIGNORE) continue
    const verdict = classify(rows, { me, tree })
    const block = (row, code, why) => blocked.push({ commit, path: row.path, code, why })
    for (const row of rows) {
      touched.set(row.path, commit)
      const found = row.after === null ? [] : SS.scan(row.after)
      const held = K.holder(retained, row.path)
      if (held) {
        block(row, 'kept', keptInCommit(held, row.path, branch))
      } else if (row.mode && !['100644', '100755'].includes(row.mode)) {
        block(row, 'not-a-file', WHY['not-a-file'])
      } else if (verdict.get(row.path) === 'foreign') {
        block(row, 'foreign', whyForeign(row, me, tree))
      } else if (found.length) {
        block(row, 'secret', `línea ${found[0].line}: tiene lo que parece ${SS.label(found[0].rule)}`)
      }
    }
  }
  return { blocked, touched }
}

// Las rutas que cambiaron contra `HEAD`, cada una con su destino: a `sent`, o a `left` con su `code`. Y lo que impide
// empujar los commits locales que ya van delante (`blocked`), y las rutas que ya están como en `HEAD` (`same`).
function select(ctx, integrated) {
  const { treeDir, me, instance } = ctx
  const names = [...new Set([...split0(S.run(treeDir, ['diff', '--name-only', '-z', '--no-renames', 'HEAD']).stdout),
    ...split0(S.run(treeDir, ['ls-files', '--others', '--exclude-standard', '-z']).stdout)])].sort()
  const { shas, tree: head } = readHead(treeDir, { ages: touchesClaims(ctx, names) })
  const view = V.of(path.join(instance, 'planning'))
  const tree = { ...head, today: ctx.today, departed: ctx.departed, own: () => V.taskSlugsOf(view, me.key) }
  const old = S.blobs(treeDir, names.map((rel) => shas.get(rel)).filter(Boolean))
  const kept = new Set(integrated.kept.map((one) => one.path))
  // Lo que retuvo una vuelta anterior, aunque ésta no lo haya traído (`tasks-kept.js`, caso 621).
  const retained = new Map((integrated.retained || []).map((one) => [one.path, one]))
  const left = []
  const lost = []
  const same = []
  const leave = (rel, code, why, extra = {}) => left.push({ path: rel, code, why: why || WHY[code], ...extra })
  const rows = []
  for (const rel of names) {
    const before = shas.has(rel) ? old.get(shas.get(rel)).toString() : null
    const { now, exec, problem } = disk(treeDir, rel)
    if (path.basename(rel).startsWith('.cauce-sync-')) { leave(rel, 'leftover'); continue }
    const held = kept.has(rel) ? null : K.holder(retained, rel)
    if (held) { leave(rel, 'kept', held.why); continue }
    if (problem) { leave(rel, 'unsafe-parent', `${problem}: sync no publica lo que hay debajo`); continue }
    if (now === 'other') { leave(rel, 'not-a-file'); continue }
    const after = now === null ? null : now.toString()
    // Ya está como en `HEAD`: sólo el índice quedó atrás, como lo deja un sync que murió antes de alinearlo.
    if (after === before) { same.push(rel); continue }
    // Un reclamo mío donde el árbol integrado ya tiene el de otra persona: ese hito lo tomó ella.
    const to = /^claims\/[^/]+\.md$/.test(rel) && before !== null && after !== null
      && P.frontmatter(after)('owner') === me.key ? P.frontmatter(before)('owner') : ''
    if (to && to !== me.key) {
      lost.push({ path: rel, to })
      leave(rel, 'lost', `el hito ${path.basename(rel, '.md')} ya lo tiene ${to}`, { to })
      continue
    }
    if (kept.has(rel)) { leave(rel, 'arrived', `${WHY.arrived} ${rel}`); continue }
    rows.push({ path: rel, before, after, buffer: now, exec, sha: shas.get(rel) || '' })
  }
  const verdict = classify(rows, { me, tree })
  const mine = rows.filter((row) => {
    if (verdict.get(row.path) !== 'foreign') return true
    const owner = ownerOfPath(row.path, row.before, row.after)
    leave(row.path, 'foreign', whyForeign(row, me, tree), { owner })
    return false
  })
  const { blocked, touched } = ahead(ctx, tree, retained)
  // Lo que un commit local dejó y en disco sigue igual se juzga ahí; lo que cambió después sale en este commit o no.
  const differs = new Set(names.filter((rel) => !same.includes(rel)))
  const asCommitted = [...touched.keys()].filter((rel) => shas.has(rel) && !differs.has(rel))
  const people = PE.read(instance)
  const { failed } = TC.check(treeDir, me.key, { epics: P.readEpics(path.join(instance, 'planning')),
    roles: ctx.roles, registry: people && people.registry, done: V.doneSources(view) },
  { only: new Set([...mine.filter((row) => row.after !== null).map((row) => row.path), ...asCommitted]) })
  for (const rel of asCommitted.filter((one) => failed.has(one))) {
    blocked.push({ commit: touched.get(rel), path: rel, code: failed.get(rel).code, why: failed.get(rel).text })
  }
  ctx.beforeCommit()
  const sent = mine.filter((row) => {
    const bad = failed.get(row.path)
    if (bad) {
      leave(row.path, bad.code, bad.code === 'secret' ? `${bad.text}; no hay marca que lo exima` : bad.text)
      return false
    }
    // Lo que se commitea es lo que se juzgó: si cambió entre la lectura y ahora, espera a la próxima.
    const again = disk(treeDir, row.path).now
    const unchanged = row.buffer === null ? again === null : Buffer.isBuffer(again) && again.equals(row.buffer)
    if (!unchanged) leave(row.path, 'raced')
    return unchanged
  })
  for (const rel of [...touched.keys()].filter((one) => shas.has(one) && differs.has(one)
    && !sent.some((row) => row.path === one) && !K.holder(retained, one))) {
    blocked.push({ commit: touched.get(rel), path: rel, code: 'unjudged', why: WHY.unjudged })
  }
  return { sent, left, lost, same, blocked, touched }
}

// Alinea el índice real con `HEAD` en `paths`; un `git add` de otra sesión puede tenerlo tomado un momento.
function reset(treeDir, paths) {
  for (let i = 0; i < INDEX_TRIES; i += 1) {
    if (i) pause(200)
    if (S.run(treeDir, ['reset', '-q', '--', ...paths]).status === 0) return true
  }
  return false
}

// Un commit con lo elegido sobre `HEAD`, sin tocar los archivos ni correr hooks; después el índice real se alinea con
// lo publicado, para que `git status` no lo muestre como borrado.
function commit(ctx, sent, text) {
  const { treeDir, branch } = ctx
  const parent = S.out(treeDir, ['rev-parse', '--verify', `refs/heads/${branch}`])
  const indexFile = S.out(treeDir, ['rev-parse', '--path-format=absolute', '--git-path', 'cauce-publish.index'])
  const extra = { GIT_INDEX_FILE: indexFile }
  try {
    if (S.run(treeDir, ['read-tree', parent], { extra }).status !== 0) {
      return { refuse: 'no se pudo leer HEAD del árbol' }
    }
    const blob = new Map()
    const info = sent.map((row) => {
      if (row.buffer === null) return `0 ${'0'.repeat(parent.length)}\t${row.path}`
      const hashed = S.run(treeDir, ['hash-object', '-w', '--stdin'], { input: row.buffer })
      blob.set(row.path, hashed.stdout.toString().trim())
      return `${row.exec ? '100755' : '100644'} ${blob.get(row.path)}\t${row.path}`
    })
    const listed = S.run(treeDir, ['update-index', '-z', '--index-info'], { extra,
      input: info.map((one) => `${one}\0`).join('') })
    const tree = listed.status === 0 ? S.run(treeDir, ['write-tree'], { extra }).stdout.trim() : ''
    if (!tree) return { refuse: `no se pudo armar el árbol a publicar: ${firstLine(listed)}` }
    // `commit-tree` no lee `commit.gpgsign`, y sin firma no se publica: por lo mismo que en `rebase` (`tasks-sync.js`).
    const sign = S.out(treeDir, ['config', '--type=bool', '--get', 'commit.gpgsign']) === 'true'
    const made = S.run(treeDir, ['commit-tree', ...(sign ? ['-S'] : []), tree, '-p', parent, '-F', '-'],
      { input: text })
    if (made.status !== 0) {
      // La primera línea de git es «gpg failed to sign the data:», y el porqué viene después, en la de gpg (caso 615).
      const why = sign && String(made.stderr).split('\n').find((line) => line.startsWith('gpg: '))
      // Que gpg no pudo pedir la frase lo dicen sus mensajes, traducidos salvo «ioctl» y «pinentry». Las líneas de
      // estado no: `PINENTRY_LAUNCHED` prueba que la pidió, y la persona pudo cancelarla (revisión 2 del caso 615).
      const passphrase = sign && String(made.stderr).split('\n')
        .some((line) => !line.startsWith('[GNUPG:]') && /pinentry|ioctl|\btty\b/i.test(line))
      return { refuse: `no se pudo hacer el commit${sign ? ' firmado (commit.gpgsign)' : ''}: ${firstLine(made)}`
        + `${why ? ` ${why}` : ''}; no se publicó nada`, passphrase }
    }
    const sha = made.stdout.trim()
    if (S.run(treeDir, ['update-ref', `refs/heads/${branch}`, sha, parent]).status !== 0) {
      return { refuse: `la rama ${branch} se movió mientras se publicaba; no se tocó nada, volvé a correrlo` }
    }
    const paths = sent.map((row) => row.path)
    // Lo que estaba en stage ahí y no es lo de antes ni lo publicado se pierde del índice: se dice dónde está.
    const staged = split0(S.run(treeDir, ['ls-files', '-s', '-z', '--', ...paths]).stdout).map((line) => {
      const [meta, rel] = line.split('\t')
      return { path: rel, sha: meta.split(' ')[1] }
    }).filter((one) => ![sent.find((row) => row.path === one.path).sha, blob.get(one.path)].includes(one.sha))
    return { sha, parent, paths, staged, aligned: reset(treeDir, paths) }
  } finally { fs.rmSync(indexFile, { force: true }) }
}

// Deshace un commit que no salió de la máquina, así que no es reescribir historia que otro leyó (R8).
// Devuelve qué no pudo deshacer, o ''.
function undo(ctx, made) {
  if (!made || !made.sha) return ''
  if (S.run(ctx.treeDir, ['update-ref', `refs/heads/${ctx.branch}`, made.parent, made.sha]).status !== 0) {
    return `no se pudo devolver ${ctx.branch} a ${short(made.parent)}: el commit ${short(made.sha)} sigue ahí, sin `
      + `empujar; sacalo con git update-ref refs/heads/${ctx.branch} ${made.parent} ${made.sha}`
  }
  return reset(ctx.treeDir, made.paths) ? '' : `no se pudo alinear el índice: ${made.paths.join(', ')} se ven en stage`
}

// El push al destino de la clave, sin hooks: los de la instancia son para su código (en sidecar `core.hooksPath` se
// comparte entre los worktrees; en embebido puede venir de la configuración global).
function push(ctx) {
  const ref = `refs/heads/${ctx.branch}`
  const result = S.run(ctx.treeDir, ['push', '--no-verify', '--porcelain', 'origin', `${ref}:${ref}`],
    { network: true })
  if (result.status === 0) return { ok: true }
  const line = String(result.stdout || '').split('\n').find((one) => one.includes(`\t${ref}:${ref}\t`)) || ''
  if (!line.startsWith('!')) {
    return { offline: result.error && result.error.code === 'ETIMEDOUT'
      ? `no respondió en ${Math.round(S.networkMs() / 1000)} s` : firstLine(result) }
  }
  const said = line.split('\t').slice(2).join(' ')
  // Dos pushes en el mismo instante: el remoto rechaza el segundo al mover la rama, no al compararla (caso 592).
  const race = /^\[rejected\] \((fetch first|non-fast-forward)\)/.test(said)
    || /^\[remote rejected\] \((incorrect old value provided|cannot lock ref)/.test(said)
  return race ? { race: true } : { refuse: said }
}

// Un commit que frena el push, con quién lo hizo y su asunto: el que no salió de sync es casi siempre uno a mano.
const described = ({ treeDir }, sha) => `${short(sha)} («${S.out(treeDir, ['log', '-1', '--format=%s» de %an', sha])})`
// La salida que no pierde archivos (caso 629): deshacer los commits locales dejando lo suyo en disco y volver a correr
// sync, que publica lo propio y deja lo ajeno sin commitear. Va también con lo retenido: las otras dos salidas de
// `keptInCommit` commitean a mano, y desde una sesión eso lo frena `tree-publish`.
function way(ctx) {
  const first = S.out(ctx.treeDir, ['rev-list', '--reverse', '--topo-order', `refs/heads/${ctx.branch}`,
    ...onOrigin(ctx)]).split('\n')[0]
  const base = first && S.out(ctx.treeDir, ['rev-parse', '--verify', '--quiet', `${first}^`])
  return base ? `. Para salir sin perder nada: git -C ${ctx.treeDir} reset --soft ${short(base)} deshace los commits `
    + 'locales y deja sus cambios en disco, y ops tasks sync --now publica después lo tuyo y deja lo ajeno afuera'
    : '. Deshacé esos commits locales dejando sus cambios en disco y volvé a correr ops tasks sync --now'
}

function attempts(ctx, { atomic, reason, subject, beforePush }) {
  let made = null
  const end = (result) => {
    const failed = atomic.length && result.outcome !== 'published' ? undo(ctx, made) : ''
    return { ...result, ...(failed ? { reason: `${result.reason}; ${failed}` } : {}),
      staged: (made && made.staged) || [],
      commit: result.outcome === 'published' || !atomic.length || failed ? (made && made.sha) || null : null }
  }
  for (let i = 1; i <= PUSH_ATTEMPTS; i += 1) {
    const integrated = S.integrate(ctx.instance, { held: true })
    if (!['current', 'integrated', 'offline'].includes(integrated.outcome)) {
      return { outcome: 'refused', reason: integrated.reason, usage: integrated.usage }
    }
    const pick = select(ctx, integrated)
    if (pick.same.length) reset(ctx.treeDir, pick.same)
    // Un commit no se publica a medias: si una ruta de uno que va delante no pasa, no se empuja ninguno.
    if (pick.blocked.length) {
      return { outcome: 'refused', left: pick.left, blocked: pick.blocked, reason: `no se empuja: ${pick.blocked
        .map((one) => `el commit ${described(ctx, one.commit)} trae ${one.path} (${one.why})`).join('; ')}`
        + way(ctx) }
    }
    const lost = pick.lost.find((one) => atomic.includes(one.path))
    if (lost) return { outcome: 'lost', to: lost.to, path: lost.path, left: pick.left }
    const missing = atomic.filter((rel) => !pick.sent.some((row) => row.path === rel))
    if (missing.length) {
      const why = missing.map((rel) => (pick.left.find((one) => one.path === rel) || { why: 'no cambió' }).why)
      return { outcome: 'refused', reason: `no sale ${missing.join(', ')}: ${why.join('; ')}`, left: pick.left }
    }
    made = pick.sent.length ? commit(ctx, pick.sent, subject || PACE.message(reason, ctx.me.key, pick.sent, atomic))
      : null
    if (made && made.refuse) {
      return { outcome: 'refused', reason: made.refuse, left: pick.left, passphrase: Boolean(made.passphrase) }
    }
    const done = { sent: pick.sent.map((row) => row.path), left: pick.left, attempts: i }
    if (integrated.outcome === 'offline') return end({ outcome: 'offline', reason: integrated.reason, ...done })
    const ahead = Number(S.out(ctx.treeDir, ['rev-list', '--count', `refs/heads/${ctx.branch}`,
      ...onOrigin(ctx)])) || 0
    if (!ahead) return end({ outcome: 'published', ...done })
    beforePush()
    const pushed = push(ctx)
    if (pushed.ok) return end({ outcome: 'published', pushed: ahead, ...done })
    if (pushed.offline) return end({ outcome: 'offline', reason: `no se pudo empujar: ${pushed.offline}`, ...done })
    if (pushed.refuse) return end({ outcome: 'refused', reason: `origin rechazó el push: ${pushed.refuse}`, ...done })
    if (i < PUSH_ATTEMPTS) {
      const failed = undo(ctx, made)
      if (failed) return { outcome: 'refused', reason: failed, commit: made.sha, ...done }
      made = null
    }
  }
  return end({ outcome: 'refused', race: true, reason: `otra máquina publicó antes ${PUSH_ATTEMPTS} veces seguidas; `
    + 'volvé a correrlo' })
}

// Lo que `publishOwn` publicaría ahora, sin commitear nada, para el cierre del día (caso 610): `paths` va de cada ruta
// al día más viejo que se le conoce, su `mtime` o la fecha del commit local que la trae. Si un commit que va delante no
// puede salir no sale nada (`blocked`): las rutas siguen contando para lo que `context` avisa, pero no disparan el
// cierre (decisión 4 del 610). `urgent` dice si entre eso va una acción humana que bloquea a otra persona (caso 611).
// Corre con el candado tomado, desde `then` de `integrate`; null si no se sabe quién sos.
function outgoing(instance, integrated) {
  const { tree } = V.of(path.join(instance, 'planning'))
  if (!tree.me) return null
  const treeDir = fs.realpathSync(tree.dir)
  const ctx = contextOf(instance, treeDir, S.settings(instance).tasks.branch, tree.me, () => {})
  const pick = select(ctx, integrated)
  const paths = new Map()
  const stuck = new Set(pick.blocked.map((one) => one.path))
  const older = (rel, date) => {
    const day = ST.dayOf(date)
    if (!paths.has(rel) || day < paths.get(rel)) paths.set(rel, day)
  }
  for (const row of pick.sent) {
    try { older(row.path, fs.lstatSync(path.join(treeDir, row.path)).mtime) } catch { older(row.path, new Date()) }
  }
  for (const [rel, sha] of [...pick.touched].filter(([one]) => !stuck.has(one))) {
    older(rel, new Date(Number(S.out(treeDir, ['log', '-1', '--format=%ct', sha])) * 1000))
  }
  const text = (rel) => { const seen = disk(treeDir, rel).now; return Buffer.isBuffer(seen) ? seen.toString() : null }
  const urgent = ST.urgentPending([...paths.keys()].map((rel) => ({ path: rel, text: text(rel) })), tree.me)
  return { treeDir, paths, blocked: stuck.size > 0, urgent }
}

// Lo que cada vuelta necesita de la instancia: los roles del catálogo, quién se fue según el registro (caso 619) y el
// día con que se juzga la edad de un reclamo (caso 618), el mismo calendario con que se escriben sus fechas.
function contextOf(instance, treeDir, branch, me, beforeCommit) {
  const roles = new Set(require('../agents/catalog').list(instance).map((role) => role.slug))
  const people = PE.read(instance)
  return { instance, treeDir, branch, me, roles, beforeCommit, today: TODAY(),
    departed: PE.departed(people && people.registry) }
}

// Publica lo propio del árbol de la instancia `instance`. `atomic`: rutas que salen o no quedan. `reason`: `claim`,
// `waits`, `now` o `closing` (el cierre del día, que dispara el caso 610), que arma el mensaje, salvo que llegue
// `subject`: el de soltar el reclamo de otra persona (caso 618) o el de una baja (caso 619). `beforeCommit` corre
// después de las comprobaciones y `beforePush` antes de cada push: existen para que una prueba cambie un archivo o
// haga empujar a la otra máquina en ese instante. `closes` es el día que queda cerrado si sale algo: lo pasa el cierre
// del día sólo pasada la hora de cierre (caso 610). Lo publicado trae `pace`, los commits de la persona en el día.
function publishOwn(instance, { atomic = [], reason = 'now', closes = '', subject = '', beforeCommit = () => {},
  beforePush = () => {} } = {}) {
  if (!REASONS.includes(reason)) throw new Error(`publishOwn: reason ${reason} no es ${REASONS.join(', ')}`)
  const set = S.settings(instance)
  if (set.refuse) return { outcome: 'refused', reason: set.refuse, usage: Boolean(set.usage) }
  const { tree } = V.of(path.join(instance, 'planning'))
  if (!tree.mounted) return { outcome: 'refused', reason: tree.errors[0] }
  if (!tree.me) {
    return { outcome: 'refused',
      reason: `${tree.errors[0] || 'no se sabe quién sos'}: sin eso no se sabe qué es propio` }
  }
  const treeDir = fs.realpathSync(tree.dir)
  const lock = S.lockOf(treeDir)
  const taken = acquire(S.waitMs(), lock)
  if (!taken.release) {
    return { outcome: 'busy', reason: `otro ops tasks sync corre en este árbol (pid ${taken.holder}); volvé a correrlo `
      + `cuando termine, y si ese proceso ya no es un sync, borrá ${lock}` }
  }
  const ctx = contextOf(instance, treeDir, set.tasks.branch, tree.me, beforeCommit)
  try {
    const result = attempts(ctx, { atomic, reason, subject, beforePush })
    if (result.outcome !== 'published') return result
    const went = Boolean(result.commit || result.pushed)
    ST.settle(treeDir, { left: result.left, closed: went ? closes : '', published: went ? Date.now() : 0 })
    // Contado con lo que acaba de salir: lo que no salió no es un commit del día (caso 613).
    if (!went) return result
    // Si esta máquina ya hizo hoy su cierre, el aviso de más de 3 lo manda al de mañana (caso 610).
    const closedToday = ST.read(treeDir).closedOn === ST.dayOf(new Date())
    return { ...result, pace: { ...PACE.today(treeDir, ctx.branch, tree.me.key), closedToday } }
  } finally { taken.release() }
}

function report(result) {
  const lines = [result.commit ? `✓ publicado en el árbol de tareas: ${short(result.commit)}, `
    + `${result.sent.length} ruta(s)` : '✓ no había nada propio que publicar']
  if (!result.commit && result.pushed) lines[0] = `✓ publicados ${result.pushed} commit(s) que habían quedado locales`
  if (result.left.length) {
    lines.push('  ! quedaron sin publicar:')
    for (const one of result.left) lines.push(`    ${one.path} (${one.why})`)
  }
  for (const { path: rel, sha } of result.staged) {
    lines.push(`  ! ${rel} estaba en stage y el índice ahora tiene lo publicado: lo que tenías está en `
      + `git cat-file -p ${sha}`)
  }
  const pace = PACE.warning(result.pace)
  if (pace) lines.push(pace)
  return lines.join('\n')
}

// `ops tasks sync --now`: publica a pedido, la forma de quien edita a mano sin agente.
function now(instance) {
  const result = publishOwn(instance)
  if (result.outcome === 'published') return { ok: true, text: report(result) }
  const kept = result.commit ? `; el commit ${short(result.commit)} queda local y lo lleva el sync siguiente` : ''
  const prefix = result.outcome === 'offline' ? 'sin red: ' : ''
  return { ok: false, usage: result.usage, text: `ops tasks sync --now: ${prefix}${result.reason}${kept}` }
}

module.exports = { publishOwn, outgoing, now, report }
