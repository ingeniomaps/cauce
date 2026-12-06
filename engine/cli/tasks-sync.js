'use strict'

// `ops tasks sync`: integrar el árbol de tareas (caso 590; plan de equipos grandes, secciones 7 y 8). Trae lo que
// publicaron los demás sin pisar lo que esta máquina está escribiendo: ni `pull`, ni `rebase`, ni `read-tree -u`, que
// reescriben el árbol entero mientras otras sesiones escriben en él (R26). Integrar no publica: el commit propio y el
// push están en `tasks-publish.js` (caso 598), que llama a `integrate` y usa lo que devuelve.
//
// En orden: el candado del worktree; la clave `tasks` leída de `HEAD` y contrastada con la del disco; el remoto del
// árbol contra esa clave (`decide` del caso 587); el `fetch` del árbol y del `main` de ops; `MOVED.md`; los commits
// locales sin empujar rebasados con `merge-tree` y `commit-tree`; la rama movida con `update-ref` y su valor viejo; y
// por cada ruta que cambió, índice al nuevo y archivo sólo si en disco sigue como en el último sync (`tasks-disk.js`).
//
// `integrate` devuelve y no imprime: `outcome` es `current`, `integrated`, `refused`, `busy` u `offline`; `arrived`,
// lo que llegó al disco o al índice; `kept`, lo que llegó y no está en disco como llegó, con `code` y `why`;
// `conflicts`, por cada commit local que chocó al rebasarlo, los nombres de `merge-tree` (`paths`), lo que tocaba
// (`touched`) y lo que borraba (`deleted`); `rebased` y `dropped`, los commits locales rebasados y los que quedaron
// vacíos; `staged`, lo que tenía en stage y el índice perdió; `leftovers`, lo que un sync anterior dejó apartado;
// `attempts`, las vueltas por una rama movida; `ops`, la rama de ops y cuánto está atrás; y lo que esta máquina sigue
// reteniendo después de la vuelta (`retained`, `retainedStaged`) y lo que dejó de retener (`released`), de
// `tasks-kept.js` (caso 621); y `consolidated`, lo propio que ops ya tiene, marcado y archivado (`marked`) o no
// (`left`), de `tasks-mark.js` (caso 617). Lo único que imprime es lo marcado, por stderr, salvo con `announce: false`.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const V = require('../planning/view')
const { decide } = require('../hooks/push-destination')
const { acquire } = require('../hooks/machine-lock')
const { env, firstLine } = require('./tasks')
const D = require('./tasks-disk')
const K = require('./tasks-kept')
const M = require('./tasks-mark')
const ST = require('./tasks-state')
const { fail, opsRoot, REFUSED, TODAY, USAGE } = require('./io')

// Los topes que el caso 590 propone, a ajustar en el piloto (plan, sección 14). Las variables existen para que las
// pruebas no esperen un minuto; no apagan nada, sólo acortan o alargan la espera.
const ms = (name, fallback) => (Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback)
const waitMs = () => ms('CAUCE_SYNC_WAIT_MS', 60000)
const networkMs = () => ms('CAUCE_SYNC_NETWORK_MS', 120000)
// Cuántas veces se vuelve al `fetch` si otra cosa movió la rama entre la lectura y la escritura.
const ATTEMPTS = 3
// El índice lo puede tener tomado un `git add` de otra sesión: se reintenta un momento antes de deshacer.
const INDEX_TRIES = 3

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const run = (dir, args, { input, network = false, extra = {} } = {}) => spawnSync('git', ['-C', dir, ...args],
  { encoding: input instanceof Buffer ? 'buffer' : 'utf8', input, env: { ...env(), ...extra },
    maxBuffer: 256 * 1024 * 1024, ...(network ? { timeout: network === true ? networkMs() : network } : {}) })
const out = (dir, args) => {
  const result = run(dir, args)
  return result.status === 0 ? result.stdout.trim() : ''
}
// Un objeto JSON con las claves ordenadas: dos `tasks` iguales escritos en otro orden no son un cambio sin commitear.
const canonical = (value) => JSON.stringify(value, (key, one) => (isObject(one)
  ? Object.fromEntries(Object.keys(one).sort().map((name) => [name, one[name]])) : one))
const realOf = (where) => { try { return fs.realpathSync(where) } catch { return path.resolve(where) } }
const resolved = (url, base) => (V.local(url) ? realOf(path.resolve(base, url)) : url)
const short = (sha) => (sha ? sha.slice(0, 8) : '(nada)')

// La clave `tasks` con la que se integra: la de `HEAD` del checkout de ops, porque una escritura por shell que ningún
// guard ve podría cambiarla en disco (caso 586, decisión 1). Si difieren, falta un commit y no se elige ninguna.
function settings(instance) {
  let disk
  try { disk = JSON.parse(fs.readFileSync(path.join(instance, 'ops.config.json'), 'utf8')) } catch {
    return { refuse: `${instance} no tiene un ops.config.json que se pueda leer: no es una instancia`, usage: true }
  }
  if (disk.tasks === undefined) return { refuse: 'el modo de tareas no está prendido: falta la clave tasks en '
    + 'ops.config.json' }
  if (!isObject(disk.tasks)) return { refuse: 'la clave tasks de ops.config.json no es un objeto con repo y branch' }
  const shown = run(instance, ['show', 'HEAD:./ops.config.json'])
  let head = null
  try { head = JSON.parse(shown.stdout).tasks } catch { head = null }
  if (shown.status !== 0 || canonical(head) !== canonical(disk.tasks)) {
    return { refuse: `la clave tasks de ops.config.json en disco (${canonical(disk.tasks)}) no es la de HEAD `
      + `(${head === undefined || head === null ? 'sin clave' : canonical(head)}): falta commitearla, y sync integra `
      + 'sólo con la que está en HEAD' }
  }
  if (typeof head.repo !== 'string' || typeof head.branch !== 'string') {
    return { refuse: 'la clave tasks de ops.config.json no dice repo y branch' }
  }
  return { mode: disk.mode, tasks: head }
}

// El `main` de ops: el que dice `origin/HEAD`, o `main` o `master` si existen; sin ninguno, o sin origin, no se trae
// nada de ops.
function opsBranch(instance) {
  if (!out(instance, ['remote', 'get-url', 'origin'])) return ''
  const pointed = out(instance, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
  if (pointed.startsWith('origin/')) return pointed.slice('origin/'.length)
  return ['main', 'master'].find((name) => ['refs/heads/', 'refs/remotes/origin/']
    .some((prefix) => run(instance, ['rev-parse', '--verify', '--quiet', `${prefix}${name}`]).status === 0)) || ''
}

// Trae `branches` de `origin`. Una rama que el remoto no tiene no es falta de red: se pregunta cuáles tiene sólo cuando
// el `fetch` falló rápido, así un remoto colgado cuesta un tope (`limit`) y no dos.
function fetch(dir, branches, limit = networkMs()) {
  const spec = (names) => names.map((name) => `+refs/heads/${name}:refs/remotes/origin/${name}`)
  const pull = (names) => run(dir, ['fetch', '-q', '--no-tags', '--no-write-fetch-head', 'origin', ...spec(names)],
    { network: limit })
  const offline = (result) => ({ offline: result.error && result.error.code === 'ETIMEDOUT'
    ? `no respondió en ${Math.round(limit / 1000)} s` : firstLine(result) })
  const first = pull(branches)
  if (first.status === 0) return { missing: [] }
  if (first.error) return offline(first)
  const listed = run(dir, ['ls-remote', '--heads', 'origin'], { network: limit })
  if (listed.status !== 0) return offline(first)
  const heads = listed.stdout.split('\n').map((line) => line.split('\t')[1])
  const present = branches.filter((name) => heads.includes(`refs/heads/${name}`))
  // Están todas y el fetch falló igual: no es la red, y quien pregunta por una sola rama lo dice así (caso 605).
  if (present.length === branches.length) return { ...offline(first), present: true }
  const missing = branches.filter((name) => !present.includes(name))
  if (!present.length) return { missing }
  const second = pull(present)
  return second.status === 0 ? { missing } : offline(second)
}

const zero = (sha) => '0'.repeat(sha.length)
const entry = (dir, tree, rel) => {
  const [meta] = run(dir, ['ls-tree', '-z', tree, '--', rel]).stdout.split('\0')
  const [mode, , sha] = (meta || '').split(/[ \t]/)
  return mode ? { mode, sha } : null
}

// El árbol `base` con las entradas de `rows` (`{ path, mode, sha }`, sin `mode` para sacarla), en un índice aparte.
function treeWith(dir, base, rows, indexFile) {
  const extra = { GIT_INDEX_FILE: indexFile }
  try {
    if (run(dir, ['read-tree', base], { extra }).status !== 0) return ''
    const info = rows.map((row) => (row.mode ? `${row.mode} ${row.sha}\t${row.path}` : `0 ${zero(base)}\t${row.path}`))
    if (run(dir, ['update-index', '-z', '--index-info'], { input: info.map((one) => `${one}\0`).join(''), extra })
      .status !== 0) return ''
    return run(dir, ['write-tree'], { extra }).stdout.trim()
  } finally { fs.rmSync(indexFile, { force: true }) }
}

// Los commits locales sin empujar, rebasados uno por uno sobre `onto` como un cherry-pick (`--merge-base` = su padre).
// Una ruta que choca se queda con la versión de `onto` en el commit; la local sigue en disco (sección 7).
function rebase(dir, local, onto, indexFile) {
  const conflicts = []
  let dropped = 0
  const sign = out(dir, ['config', '--type=bool', '--get', 'commit.gpgsign']) === 'true'
  for (const commit of local) {
    const merged = run(dir, ['merge-tree', '--write-tree', '-z', '--name-only', '--no-messages',
      `--merge-base=${commit}^`, onto, commit])
    if (merged.status > 1 || merged.error) {
      return { refuse: `git merge-tree falló sobre ${short(commit)}: ${firstLine(merged)}` }
    }
    const [written, ...names] = merged.stdout.split('\0').filter(Boolean)
    let tree = written
    if (merged.status === 1) {
      const paths = [...new Set(names)]
      // Los nombres de `merge-tree` pueden ser derivados (`a1~<sha>` en un archivo vuelto carpeta): en disco se protege
      // todo lo que tocó el commit.
      const listed = run(dir, ['diff-tree', '-r', '-z', '--no-renames', '--name-status', `${commit}^`, commit])
        .stdout.split('\0').filter(Boolean)
      const touched = listed.filter((one, i) => i % 2 === 1)
      const deleted = touched.filter((one, i) => listed[i * 2] === 'D')
      conflicts.push({ commit, paths, touched, deleted })
      tree = treeWith(dir, written, paths.map((rel) => ({ path: rel, ...entry(dir, onto, rel) })), indexFile)
      if (!tree) return { refuse: `no se pudo armar el árbol de ${short(commit)} con la versión publicada` }
    }
    if (tree === out(dir, ['rev-parse', `${onto}^{tree}`])) { dropped += 1; continue }
    const [name, email, date, message] = run(dir, ['log', '-1', '--format=%an%x00%ae%x00%aD%x00%B', commit])
      .stdout.split('\0')
    const made = run(dir, ['commit-tree', ...(sign ? ['-S'] : []), tree, '-p', onto, '-F', '-'], { input: message,
      extra: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date } })
    // Caer a un commit sin firma apagaría en silencio lo que la configuración pide (R29).
    if (made.status !== 0) {
      return { refuse: `no se pudo rehacer ${short(commit)}${sign ? ' firmado' : ''}: ${firstLine(made)}` }
    }
    onto = made.stdout.trim()
  }
  return { next: onto, conflicts, dropped }
}

// Las rutas que cambiaron entre dos árboles, con modo y blob de cada lado (null si no estaba).
function changes(dir, from, to) {
  const raw = run(dir, ['diff-tree', '-r', '-z', '--no-renames', from, to]).stdout.split('\0')
  const rows = []
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [oldMode, newMode, oldSha, newSha] = raw[i].slice(1).split(' ')
    const gone = (mode) => /^0+$/.test(mode)
    rows.push({ path: raw[i + 1], before: gone(oldMode) ? null : oldSha, after: gone(newMode) ? null : newSha,
      mode: gone(newMode) ? null : newMode })
  }
  return rows
}

// El contenido de cada blob, en una sola llamada.
function blobs(dir, shas) {
  const unique = [...new Set(shas.filter(Boolean))]
  const found = new Map()
  if (!unique.length) return found
  const raw = run(dir, ['cat-file', '--batch'], { input: Buffer.from(`${unique.join('\n')}\n`) }).stdout
  let at = 0
  for (const sha of unique) {
    const end = raw.indexOf(10, at)
    const size = Number(raw.subarray(at, end).toString().split(' ')[2])
    found.set(sha, raw.subarray(end + 1, end + 1 + size))
    at = end + 1 + size + 1
  }
  return found
}

const ancestor = (dir, a, b) => run(dir, ['merge-base', '--is-ancestor', a, b]).status === 0

// Una vuelta: `fetch`, decidir el commit nuevo y moverlo con su valor viejo. `{ retry }` si otra cosa movió la rama.
function attempt(ctx, beforeWrite) {
  const { treeDir, branch, sidecar, instance, ops } = ctx
  const old = out(treeDir, ['rev-parse', '--verify', `refs/heads/${branch}`])
  if (!old) return { outcome: 'refused', reason: `${treeDir} no tiene la rama ${branch} con commits` }
  const fetched = fetch(treeDir, sidecar && ops.branch ? [branch, ops.branch] : [branch], ctx.network)
  if (fetched.offline) return { outcome: 'offline', reason: `no se pudo traer ${branch} de origin: ${fetched.offline}` }
  if (!sidecar && ops.branch) {
    const own = fetch(instance, [ops.branch], ctx.network)
    if (own.offline) ops.error = own.offline
    else if (own.missing.includes(ops.branch)) ops.error = `origin no tiene ${ops.branch}`
  }
  if (fetched.missing.includes(ops.branch)) ops.error = `origin no tiene ${ops.branch}`
  if (fetched.missing.includes(branch)) return { outcome: 'current', from: old, to: old, unpublished: true }
  const remote = out(treeDir, ['rev-parse', '--verify', `refs/remotes/origin/${branch}`])
  const moved = run(treeDir, ['cat-file', '-p', `${remote}:MOVED.md`])
  if (moved.status === 0) {
    const to = (moved.stdout.match(/^to:[ \t]*(.+?)[ \t]*$/m) || [])[1]
    return { outcome: 'refused', reason: `la rama ${branch} se movió: su MOVED.md dice to: ${to || '(sin to:)'}; montá `
      + 'el árbol nuevo antes de integrar' }
  }
  if (ancestor(treeDir, remote, old)) return { outcome: 'current', from: old, to: old }
  let next = remote
  let rebased = { conflicts: [], dropped: 0 }
  const local = out(treeDir, ['rev-list', '--reverse', '--topo-order', `${remote}..${old}`]).split('\n').filter(Boolean)
  if (local.length) {
    if (!out(treeDir, ['merge-base', remote, old])) {
      return { outcome: 'refused', reason: `${branch} local y la de origin no tienen historia común: no se integra. Si `
        + `este árbol no tiene nada tuyo, quitalo con su rama ${branch} y corré ops tasks init, que baja el de origin` }
    }
    if (out(treeDir, ['rev-list', '--min-parents=2', `${remote}..${old}`])) {
      return { outcome: 'refused', reason: `hay merges sin empujar en ${branch}: sync rebasa commits simples` }
    }
    rebased = rebase(treeDir, local, remote, ctx.indexFile)
    if (rebased.refuse) return { outcome: 'refused', reason: rebased.refuse }
    next = rebased.next
  }
  // Lo que tocó cada commit que chocó, con su nombre real. Las carpetas de arriba o de abajo no se suman: si el commit
  // no las tocó, en disco tienen lo del último sync o nada, y `align` ya las trata bien.
  const touched = new Set(rebased.conflicts.flatMap((one) => [...one.paths, ...one.touched]))
  const conflicted = (rel) => touched.has(rel)
  const deleted = new Set(rebased.conflicts.flatMap((one) => one.deleted))
  const rows = changes(treeDir, `${old}^{tree}`, `${next}^{tree}`)
  const bad = rows.map((row) => row.path).filter(D.invalid).sort()
  const links = rows.filter((row) => row.mode === '120000' && !D.invalid(row.path))
  const targets = blobs(treeDir, links.map((row) => row.after))
  const outward = links.map((row) => `${row.path} → ${targets.get(row.after)}`)
    .filter((one, i) => D.escapes(links[i].path, String(targets.get(links[i].after))))
  if (bad.length || outward.length) {
    return { outcome: 'refused', reason: `el árbol publicado trae ${[
      bad.length ? `rutas que no se pueden escribir en el árbol: ${bad.join(', ')}` : '',
      outward.length ? `symlinks que apuntan afuera del árbol: ${outward.join(', ')}` : '',
    ].filter(Boolean).join('; y ')}; no se integró nada` }
  }
  const git = (args, input) => run(treeDir, args, { input })
  const disk = D.diskHashes(git, treeDir, rows.map((row) => row.path))
  for (const row of rows) {
    row.action = D.align({ before: row.before, after: row.after, disk: disk.get(row.path),
      conflicted: conflicted(row.path), deletedLocally: deleted.has(row.path) })
  }
  const content = blobs(treeDir, rows.filter((row) => row.action === 'update' || row.action === 'remove')
    .flatMap((row) => [row.before, row.after]))
  beforeWrite()
  // Con el valor viejo, `update-ref` es un compare-and-swap: si otra cosa movió la rama, falla y no la pisa.
  if (run(treeDir, ['update-ref', `refs/heads/${branch}`, next, old]).status !== 0) return { retry: true }
  const applied = D.apply(git, treeDir, rows, content, INDEX_TRIES)
  if (applied.error) {
    run(treeDir, ['update-ref', `refs/heads/${branch}`, old, next])
    return { outcome: 'refused', reason: `no se pudo alinear el índice (${applied.error}); la rama volvió a `
      + `${short(old)} y no se tocó ningún archivo` }
  }
  const left = new Set(applied.left.map((one) => one.path))
  const why = (row) => {
    if (conflicted(row.path)) return { code: 'conflict', why: 'chocó al rebasar un commit local' }
    return row.after ? { code: 'modified', why: 'modificada en esta máquina' }
      : { code: 'deleted-remotely', why: 'borrada en origin y modificada en esta máquina' }
  }
  return {
    outcome: 'integrated', from: old, to: next, rebased: local.length - rebased.dropped, dropped: rebased.dropped,
    conflicts: rebased.conflicts, staged: applied.staged,
    arrived: rows.filter((row) => row.action !== 'keep-local' && !left.has(row.path))
      .map((row) => ({ path: row.path, action: row.action })),
    kept: [...rows.filter((row) => row.action === 'keep-local').map((row) => ({ path: row.path, ...why(row) })),
      ...applied.left],
  }
}

// El candado de `sync` en el worktree `treeDir`: uno por worktree, sin inventar una clave.
const lockOf = (treeDir) => out(treeDir, ['rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.lock'])

// Integra el árbol de la instancia `instance`. `held` dice que quien llama ya tiene el candado y lo suelta él (el 598
// lo sostiene integrando y empujando); `wait`, cuánto se espera el candado si no, y `network`, cada pedido al remoto.
// `beforeWrite` corre antes de mover la rama: existe para que una prueba pueda moverla en ese instante. `then` corre
// con el resultado y el candado todavía tomado, si no se negó: el cierre del día lee ahí qué publicaría (caso 610).
function integrate(instance, { beforeWrite = () => {}, held = false, announce = true, wait = waitMs(),
  network = networkMs(), then = () => {} } = {}) {
  const set = settings(instance)
  if (set.refuse) return { outcome: 'refused', reason: set.refuse, usage: Boolean(set.usage) }
  const { tree } = V.of(path.join(instance, 'planning'))
  if (!tree.mounted) return { outcome: 'refused', reason: tree.errors[0] }
  const treeDir = realOf(tree.dir)
  const lock = lockOf(treeDir)
  const taken = held ? { release: () => {} } : acquire(wait, lock)
  if (!taken.release) {
    return { outcome: 'busy', reason: `otro ops tasks sync corre en este árbol (pid ${taken.holder}) y no terminó en `
      + `${Math.round(wait / 1000)} s; volvé a correrlo cuando termine, y si ese proceso ya no es un sync, borrá `
      + `${lock}` }
  }
  try {
    const result = locked({ instance, set, tree, treeDir, beforeWrite, announce, network })
    ST.stamp(treeDir, result)
    if (['current', 'integrated', 'offline'].includes(result.outcome)) then(result)
    return result
  } finally { taken.release() }
}

function locked({ instance, set, tree, treeDir, beforeWrite, announce, network }) {
  const { branch } = set.tasks
  // `--all`: con dos `pushurl`, `git push origin` empuja a los dos, y cada uno tiene que ser el de la clave.
  const urls = [out(treeDir, ['remote', 'get-url', 'origin']),
    ...out(treeDir, ['remote', 'get-url', '--push', '--all', 'origin']).split('\n')]
  const destinations = [...new Set(urls)].map((url) => ({ url: url && resolved(url, treeDir), branch }))
  const key = { repo: resolved(set.tasks.repo, instance), branch }
  const verdict = decide(destinations, { channel: 'sync', tasks: key })
  if (verdict.verdict !== 'allow') {
    const off = verdict.off.map((one) => `${one.url || 'ninguno'}, rama ${one.branch}`).join('; ')
    return { outcome: 'refused', reason: `el origin del árbol (${off}) no es el de la clave tasks (${key.repo}, rama `
      + `${key.branch}): igualalos antes de integrar` }
  }
  // Lo que un sync que murió entre apartar y devolver dejó en el árbol: se dice, y se deja donde está.
  const leftovers = run(treeDir, ['ls-files', '--others', '-z', '--', ':(glob)**/.cauce-sync-*']).stdout
    .split('\0').filter(Boolean).sort()
  // Lo retenido en vueltas anteriores (caso 621), leído antes de mover nada: si no se puede leer, no se integra.
  const state = K.read(treeDir)
  if (state.error) return { outcome: 'refused', reason: K.unreadable(state) }
  const ctx = { treeDir, branch, instance, network, sidecar: set.mode === 'sidecar',
    ops: { branch: opsBranch(instance) },
    indexFile: out(treeDir, ['rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.index']) }
  for (let i = 1; i <= ATTEMPTS; i += 1) {
    const result = attempt(ctx, i === 1 ? beforeWrite : () => {})
    if (result.retry) continue
    const kept = { retained: [], retainedStaged: [], released: [] }
    if (['current', 'integrated', 'offline'].includes(result.outcome)) {
      kept.released = K.reconcile(treeDir, state, result, TODAY(), branch)
      K.write(state)
      Object.assign(kept, { retained: K.list(state.kept), retainedStaged: K.list(state.staged) })
    }
    const { branch: name, error } = ctx.ops
    const behind = name && !error ? Number(out(instance, ['rev-list', '--count',
      `refs/heads/${name}..refs/remotes/origin/${name}`])) || 0 : 0
    // Sin el `main` de ops traído en esta vuelta no se marca: marcar es haber visto la entrada ahí.
    const settled = ['current', 'integrated'].includes(result.outcome) && name && !error && tree.me
      ? M.mark({ instance, treeDir, me: tree.me.key, main: name, today: TODAY() }) : { marked: [], left: [] }
    // Lo marcado se dice acá y no en cada comando que integra: así ninguno lo calla (revisión 3 del caso 617).
    // Sin decir cuándo salen: con `--now`, `claim` o `done` salen en esa misma publicación, y con `consolidate`
    // puede que no.
    if (announce) for (const line of M.lines(settled)) process.stderr.write(`${line}\n`)
    return { arrived: [], kept: [], conflicts: [], staged: [], rebased: 0, ...result, ...kept, attempts: i,
      leftovers, ops: name ? { branch: name, behind, error } : null, consolidated: settled }
  }
  return { outcome: 'refused', reason: `la rama ${branch} se movió ${ATTEMPTS} veces mientras se integraba; no se `
    + 'tocó nada, volvé a correrlo', attempts: ATTEMPTS }
}

function report(result, marked = ': salen con lo próximo que publiques') {
  const lines = []
  if (result.outcome === 'current') {
    lines.push(result.unpublished ? '✓ origin todavía no tiene la rama del árbol: no hay nada que traer'
      : '✓ el árbol de tareas ya estaba al día')
  } else {
    lines.push(`✓ árbol de tareas integrado: ${short(result.from)}..${short(result.to)}, `
      + `${result.arrived.length} ruta(s) al día`)
    if (result.rebased) {
      lines.push(`  · ${result.rebased} commit(s) local(es) sin empujar, rebasados sobre lo publicado`)
    }
    if (result.dropped) {
      lines.push(`  · ${result.dropped} commit(s) local(es) quedaron vacíos al tomar lo publicado: su cambio sigue `
        + 'en disco')
    }
    for (const { commit, touched } of result.conflicts) {
      lines.push(`  ! ${short(commit)} chocó con lo publicado (tocaba ${touched.join(', ')}): el commit lleva `
        + 'la versión publicada y el disco la tuya')
    }
    if (result.kept.length) {
      lines.push('  ! llegaron y no quedaron así en disco (lo publicado está en el índice; juntalas a mano y corré '
        + 'ops tasks sync --resolve <ruta>):')
      for (const { path: rel, why } of result.kept) lines.push(`    ${rel} (${why})`)
    }
    for (const { path: rel, sha } of result.staged) {
      lines.push(`  ! ${rel} estaba en stage y el índice ahora tiene lo publicado: lo que tenías está en `
        + `git cat-file -p ${sha}`)
    }
  }
  // Lo que retuvo una vuelta anterior y ésta no trajo (caso 621).
  const thisRound = new Set((result.kept || []).map((one) => one.path))
  const before = (result.retained || []).filter((one) => !thisRound.has(one.path))
  if (before.length) {
    lines.push('  ! siguen retenidas de un sync anterior, y no se publican hasta que las resuelvas:')
    for (const one of before) lines.push(`    ${one.path} (${one.why}, desde ${one.since})`)
  }
  // Lo de stage no frena el publish (decisión de la construcción del 621): el renglón no lo puede prometer.
  const stagedNow = new Set((result.staged || []).map((one) => one.path))
  const stagedBefore = (result.retainedStaged || []).filter((one) => !stagedNow.has(one.path))
  if (stagedBefore.length) {
    lines.push('  ! estaban en stage y el índice tomó lo publicado; quedan anotadas y no frenan nada, así que --now '
      + 'publica lo que haya en disco:')
    for (const one of stagedBefore) {
      lines.push(`    ${one.path} (lo tuyo está en git cat-file -p ${one.sha}, desde ${one.since})`)
    }
  }
  for (const rel of result.released || []) {
    lines.push(`  · ${rel}: en disco quedó igual a lo publicado y deja de estar retenida`)
  }
  if (result.leftovers && result.leftovers.length) {
    lines.push(`  ! quedaron apartados de un sync anterior: ${result.leftovers.join(', ')}; miralos y borralos a mano`)
  }
  const { left } = result.consolidated || { left: [] }
  lines.push(...M.lines(result.consolidated, marked))
  for (const one of left) lines.push(`  ! ${one.path}: ops ya la tiene y no se marcó (${one.why})`)
  const { ops } = result
  if (ops && ops.error) lines.push(`  ! no se pudo traer ${ops.branch} de ops: ${ops.error}`)
  else if (ops && ops.behind) {
    lines.push(`  ! el ${ops.branch} local de ops está ${ops.behind} commit(s) atrás de origin/${ops.branch}: traelos `
      + 'cuando puedas (sync no toca tu checkout)')
  }
  return lines.join('\n')
}

// `ops tasks sync --resolve <ruta>`: la persona juntó las dos versiones y lo declara. Saca la ruta de lo retenido y no
// publica nada: lo junto sale con lo próximo que se publique.
function resolve(instance, asked) {
  const set = settings(instance)
  if (set.refuse) return { refuse: set.refuse, usage: Boolean(set.usage) }
  const { tree } = V.of(path.join(instance, 'planning'))
  if (!tree.mounted) return { refuse: tree.errors[0] }
  const treeDir = realOf(tree.dir)
  const lock = lockOf(treeDir)
  const taken = acquire(waitMs(), lock)
  if (!taken.release) {
    return { refuse: `otro ops tasks sync corre en este árbol (pid ${taken.holder}); volvé a correrlo cuando termine, `
      + `y si ese proceso ya no es un sync, borrá ${lock}` }
  }
  try {
    const state = K.read(treeDir)
    if (state.error) return { refuse: K.unreadable(state) }
    const { rel, outside } = K.normalize(treeDir, asked)
    if (outside) return { refuse: `${outside} no está dentro del árbol de tareas (${treeDir})` }
    if (!state.kept[rel] && !state.staged[rel]) {
      const held = [...new Set([...Object.keys(state.kept), ...Object.keys(state.staged)])].sort()
      return { refuse: `${rel} no está retenida ni anotada en esta máquina; ${held.length
        ? `lo están: ${held.join(', ')}` : 'no hay ninguna'}` }
    }
    const was = state.kept[rel]
    const noted = state.staged[rel]
    delete state.kept[rel]
    delete state.staged[rel]
    K.write(state)
    if (!was) return { text: `✓ ${rel} deja de estar anotada: lo de stage no frenaba nada` }
    return { text: `✓ ${rel} deja de estar retenida${noted ? ' y anotada' : ''}: sale con lo próximo que publiques `
      + '(ops tasks sync --now lo adelanta)' }
  } finally { taken.release() }
}

function sync(dir, cli) {
  // La espera al azar es sólo del cierre despegado (caso 610): --now y --resolve no tienen cierre que esperar.
  if (cli && cli.has('--background') && (cli.has('--now') || cli.has('--resolve'))) {
    fail('ops tasks sync: --background es del cierre del día y no va con --now ni con --resolve', USAGE)
  }
  if (cli && cli.has('--resolve')) {
    const asked = cli.value('--resolve')
    if (!asked) fail('ops tasks sync --resolve: falta la ruta, relativa a la raíz del árbol de tareas', USAGE)
    if (cli.has('--now')) fail('ops tasks sync: --resolve no publica; corré --now aparte', USAGE)
    const resolved = resolve(opsRoot(dir), asked)
    if (resolved.text) return console.log(resolved.text)
    const message = `ops tasks sync --resolve: ${resolved.refuse}`
    return resolved.usage ? fail(message, USAGE) : fail(message, REFUSED)
  }
  if (cli && cli.has('--now')) {
    const published = require('./tasks-publish').now(opsRoot(dir))
    if (published.ok) return console.log(published.text)
    return published.usage ? fail(published.text, USAGE) : fail(published.text, REFUSED)
  }
  const C = require('./tasks-closing')
  const closed = C.closing(opsRoot(dir), { background: Boolean(cli && cli.has('--background')) })
  const result = closed.integrated
  const ok = result.outcome === 'current' || result.outcome === 'integrated'
  if (ok) return C.print(closed, report(result, C.marked(closed)))
  const message = `ops tasks sync: ${result.outcome === 'offline' ? 'sin red: ' : ''}${result.reason}`
  return result.usage ? fail(message, USAGE) : fail(message, REFUSED)
}

module.exports = { integrate, sync, settings, lockOf, run, out, fetch, blobs, changes, waitMs, networkMs, opsBranch }
