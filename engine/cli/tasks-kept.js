'use strict'

// Lo que `ops tasks sync` retuvo en esta máquina (caso 621): las rutas que llegaron de otra máquina y no quedaron así
// en disco (`kept`, «retenidas»), y lo que el índice perdió de stage (`staged`, «anotadas», porque no frenan nada).
// Queda escrito en `<git-dir>/cauce-sync.kept`, por worktree y sin versionar (R28): sin eso, el sync siguiente las daba
// al día y `--now` publicaba la versión local encima de la otra. Una ruta de `kept` sale cuando el disco queda igual a
// lo publicado, o con `ops tasks sync --resolve <ruta>` (decisión del 2026-11-29); una de `staged`, sólo con
// `--resolve`, porque el disco no dice si se recuperó lo que estaba en stage.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { env } = require('./tasks')
const D = require('./tasks-disk')

const FILE = 'cauce-sync.kept'
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const git = (treeDir, args, input) => spawnSync('git', ['-C', treeDir, ...args],
  { encoding: 'utf8', input, env: env() })

const where = (treeDir) => git(treeDir, ['rev-parse', '--path-format=absolute', '--git-path', FILE]).stdout.trim()

const text = (value) => typeof value === 'string' && value.length > 0
// Si una entrada es la que escribe `reconcile`: una a medias dejaría de frenar su ruta, o la liberaría.
const valid = {
  kept: (one) => isObject(one) && text(one.code) && text(one.why) && text(one.since),
  staged: (one) => isObject(one) && /^[0-9a-f]{40,64}$/.test(String(one.sha)) && text(one.since),
}

// El estado de `treeDir`: `{ file, kept, staged }`, vacío si el archivo no está, o `{ file, error }` si está y no se
// puede leer. Un archivo roto no se da por vacío: eso volvería a publicar lo que guardaba.
function read(treeDir) {
  const file = where(treeDir)
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (error) {
    return error.code === 'ENOENT' ? { file, kept: {}, staged: {} } : { file, error: error.code }
  }
  try {
    const parsed = JSON.parse(text)
    if (isObject(parsed) && isObject(parsed.kept) && isObject(parsed.staged)) {
      const bad = ['kept', 'staged'].flatMap((part) => Object.keys(parsed[part])
        .filter((rel) => !valid[part](parsed[part][rel])))
      if (bad.length) return { file, error: `la entrada ${bad[0]} no es la que escribe sync` }
      return { file, kept: parsed.kept, staged: parsed.staged }
    }
  } catch { /* abajo */ }
  return { file, error: 'no es el JSON que escribe sync' }
}

const unreadable = (state) => `no se puede leer ${state.file} (${state.error}): ahí está lo que sync retuvo en esta `
  + 'máquina, y sin leerlo no se sabe qué no publicar; arreglalo o, si ya juntaste todo, borralo'

// Escribe el estado con `rename`, así quien lo lee no ve uno a medias. Sin nada retenido y sin archivo, no lo crea.
function write(state) {
  const empty = !Object.keys(state.kept).length && !Object.keys(state.staged).length
  if (empty && !fs.existsSync(state.file)) return
  const temporary = `${state.file}.${process.pid}`
  fs.writeFileSync(temporary, `${JSON.stringify({ kept: state.kept, staged: state.staged }, null, 2)}\n`)
  fs.renameSync(temporary, state.file)
}

// El blob de cada ruta en `ref`, o null si ahí no es un archivo.
function blobsAt(treeDir, ref, paths) {
  const found = new Map(paths.map((rel) => [rel, null]))
  if (!paths.length) return found
  for (const line of git(treeDir, ['ls-tree', '-r', '-z', ref, '--', ...paths]).stdout.split('\0')) {
    const [meta, rel] = line.split('\t')
    if (rel && found.has(rel)) found.set(rel, meta.split(' ')[2])
  }
  return found
}

// Suma lo que retuvo esta vuelta de `integrate` (`result`) y saca lo que en disco ya está como en `origin/<branch>`.
// Una ruta que vuelve a quedar retenida conserva su fecha: desde cuándo espera es la primera vez. Devuelve las
// liberadas.
//
// Se compara con la rama de origin y no con `HEAD`, que puede traer un commit local que nadie empujó, ni con el blob
// del momento de retenerla, que envejece cuando la otra máquina vuelve a publicar. Sin red, la de origin es la del
// último fetch: igual es una versión que el remoto tuvo, así que liberar contra ella no pierde nada.
function reconcile(treeDir, state, result, today, branch) {
  for (const { path: rel, code, why } of result.kept || []) {
    state.kept[rel] = { code, why, since: (state.kept[rel] || {}).since || today }
  }
  for (const { path: rel, sha } of result.staged || []) {
    state.staged[rel] = { sha, since: (state.staged[rel] || {}).since || today }
  }
  const ref = `refs/remotes/origin/${branch}`
  if (git(treeDir, ['rev-parse', '--verify', '--quiet', ref]).status !== 0) return []
  const paths = Object.keys(state.kept)
  const now = blobsAt(treeDir, ref, paths)
  const disk = D.diskHashes((args, input) => git(treeDir, args, input), treeDir, paths)
  const released = paths.filter((rel) => (disk.get(rel) || null) === now.get(rel)).sort()
  for (const rel of released) delete state.kept[rel]
  return released
}

// Lo retenido como lista, ordenada por ruta: `kept` con `{ path, code, why, since }` y `staged` con `{ path, sha,
// since }`.
const list = (map) => Object.keys(map).sort().map((rel) => ({ path: rel, ...map[rel] }))

// El realpath de `file`, aunque el archivo ya no esté: el del primer ancestro que existe, con el resto pegado.
function real(file) {
  try { return fs.realpathSync(file) } catch {
    const up = path.dirname(file)
    return up === file ? file : path.join(real(up), path.basename(file))
  }
}

// Una ruta de la línea de comandos, relativa a la raíz del árbol (`treeDir`, ya resuelto): una absoluta vale si cae
// adentro una vez resueltos los symlinks. `{ rel }`, o `{ outside }` con la ruta resuelta.
function normalize(treeDir, asked) {
  const inside = path.isAbsolute(asked) ? path.relative(treeDir, real(asked)) : asked
  const rel = path.posix.normalize(inside.split(path.sep).join('/')).replace(/\/+$/, '')
  return rel === '..' || rel.startsWith('../') || path.isAbsolute(rel) ? { outside: real(asked) } : { rel }
}

// La ruta retenida que frena `rel` —ella misma, una que la contiene o una que cuelga de ella— y por qué, o null. Lo de
// adentro o de afuera cuenta porque publicarlo reemplaza en el árbol lo que la otra máquina dejó en la retenida.
function holder(retained, rel) {
  const exact = retained.get(rel)
  if (exact) return { path: rel, since: exact.since, why: why(exact) }
  for (const one of retained.values()) {
    if (rel.startsWith(`${one.path}/`) || one.path.startsWith(`${rel}/`)) {
      return { path: one.path, since: one.since, why: `está debajo o encima de ${one.path}, que ${why(one)}` }
    }
  }
  return null
}

// Qué ve `ops context` del árbol montado en `treeDir`: lo retenido, lo que un sync que murió dejó apartado
// (`leftovers`, que no se guarda porque se recalcula) y si el estado no se pudo leer.
function pending(treeDir) {
  const state = read(treeDir)
  const leftovers = git(treeDir, ['ls-files', '--others', '-z', '--', ':(glob)**/.cauce-sync-*']).stdout
    .split('\0').filter(Boolean).sort()
  if (state.error) return { error: unreadable(state), kept: [], staged: [], leftovers }
  return { kept: list(state.kept), staged: list(state.staged), leftovers }
}

// Las líneas `KEPT` de `ops context`.
function lines(found) {
  const out = found.error ? [`KEPT   ${found.error}`] : []
  for (const one of found.kept) {
    out.push(`KEPT   ${one.path} (${one.why}, desde ${one.since}): juntala a mano y corré ops tasks sync --resolve `
      + one.path)
  }
  for (const one of found.staged) {
    out.push(`KEPT   ${one.path} (anotada: estaba en stage y el índice tomó lo publicado, desde ${one.since}): lo tuyo `
      + `está en git cat-file -p ${one.sha}; cuando lo recuperes, ops tasks sync --resolve ${one.path}`)
  }
  for (const rel of found.leftovers) out.push(`KEPT   ${rel} (la apartó un sync que se cortó): miralo y borralo a mano`)
  return out
}

// Por qué `--now` no publica una ruta que una vuelta anterior retuvo.
function why(one) {
  return `llegó cambiada de otra máquina el ${one.since}: juntala y corré ops tasks sync --resolve ${one.path}`
}

module.exports = { read, write, reconcile, list, normalize, holder, pending, lines, why, unreadable }
