'use strict'

// Lo que `ops tasks sync` hace con los archivos del árbol de tareas (caso 590): por cada ruta que cambió entre el árbol
// del último sync y el nuevo, decide qué pasa con el archivo y lo aplica sin pisar lo que esta máquina escribió. Lo que
// decide —`align`, `invalid`, `parentProblem`, `escapes`— no toca el disco (R23); `apply` es lo único que escribe o
// borra, y cada ruta que no pudo dejar como llegó vuelve en su lista con un código y el porqué.

const fs = require('node:fs')
const path = require('node:path')

// Qué hacer con el archivo de una ruta que cambió entre el árbol del último sync (`before`) y el nuevo (`after`), según
// lo que hay en disco (`disk`): hashes de blob, o null si no está. El índice va siempre al nuevo. Una ruta que chocó al
// rebasar se queda como en disco si ahí hay algo, o si el commit local la borró: es la versión local, y el commit lleva
// la publicada.
function align({ before, after, disk, conflicted = false, deletedLocally = false }) {
  // `before !== after` deja afuera el cambio sólo de modo: ése reescribe el archivo para tomarlo.
  if (disk === after && before !== after) return 'index-only'
  if (disk !== before || (conflicted && (disk !== null || deletedLocally))) return 'keep-local'
  return after === null ? 'remove' : 'update'
}

// Si `rel` no se puede escribir en el árbol: vacía, absoluta, con `.` o `..`, o dentro de un `.git`. Un árbol así lo
// arma `mktree`, git no lo revisa al recibirlo, y `update-index` descarta esas rutas sin fallar.
const invalid = (rel) => !rel || rel.startsWith('/')
  || rel.split('/').some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')

// Si un symlink en `rel` que apunta a `target` sale del árbol o entra a un `.git`: lo que lo siga, una sesión o un
// agente, leería o escribiría afuera (decisión de la persona, 2026-11-27).
function escapes(rel, target) {
  if (path.posix.isAbsolute(target)) return true
  // `..` sólo al principio: después de un nombre, ese nombre puede ser otro symlink, y `normalize` lo daría por
  // carpeta. Los ancestros de un symlink en un árbol de git son carpetas, así que un prefijo sí se resuelve bien.
  const parts = target.split('/')
  const first = parts.findIndex((part) => part !== '..')
  if (first !== -1 && parts.slice(first).includes('..')) return true
  const to = path.posix.normalize(path.posix.join(path.posix.dirname(rel), target))
  return to === '..' || to.startsWith('../') || to.split('/').some((part) => part.toLowerCase() === '.git')
}

// Por qué no se puede escribir debajo de los ancestros `chain` (`{ rel, kind }`, de la raíz hacia adentro), o ''. Un
// symlink llevaría la escritura afuera del árbol; un archivo en el medio no deja crear la carpeta.
function parentProblem(chain) {
  for (const { rel, kind } of chain) {
    if (kind === 'dir') continue
    if (kind === null) return ''
    return kind === 'symlink' ? `${rel} es un symlink` : `${rel} no es una carpeta`
  }
  return ''
}

function kindOf(file) {
  let stat
  try { stat = fs.lstatSync(file) } catch { return null }
  if (stat.isSymbolicLink()) return 'symlink'
  if (stat.isDirectory()) return 'dir'
  return stat.isFile() ? 'file' : 'other'
}

// Los ancestros de `rel` dentro del árbol, hasta el primero que no es una carpeta.
function chainOf(treeDir, rel) {
  const parts = rel.split('/').slice(0, -1)
  const chain = []
  for (let i = 1; i <= parts.length; i += 1) {
    const one = parts.slice(0, i).join('/')
    chain.push({ rel: one, kind: kindOf(path.join(treeDir, one)) })
    if (chain[chain.length - 1].kind !== 'dir') break
  }
  return chain
}

// Lo que hay en disco por cada ruta, como hash de blob: null si no está o si es una carpeta (se decide al escribir,
// cuando ya se borró lo que llegó borrado), y 'other' si no es archivo ni symlink. Debajo de un symlink no se lee.
function diskHashes(git, treeDir, paths) {
  const hashes = new Map()
  const files = []
  for (const rel of paths) {
    const kind = parentProblem(chainOf(treeDir, rel)) ? null : kindOf(path.join(treeDir, rel))
    if (kind === 'file') files.push(rel)
    else if (kind === 'symlink') {
      const target = fs.readlinkSync(path.join(treeDir, rel))
      hashes.set(rel, git(['hash-object', '--stdin'], target).stdout.trim() || 'other')
    } else hashes.set(rel, kind === null || kind === 'dir' ? null : 'other')
  }
  if (files.length) {
    const hashed = git(['hash-object', '--stdin-paths'], `${files.join('\n')}\n`)
    const lines = hashed.status === 0 ? hashed.stdout.trim().split('\n') : []
    files.forEach((rel, i) => hashes.set(rel, lines[i] || 'other'))
  }
  return hashes
}

// Lo que hay ahora en `file`, comparable con un blob: el contenido, o el destino si es un symlink.
function current(file) {
  const kind = kindOf(file)
  if (kind === 'file') return fs.readFileSync(file)
  if (kind === 'symlink') return Buffer.from(fs.readlinkSync(file))
  return kind
}
const same = (now, blob) => (blob === null || blob === undefined ? now === null
  : Buffer.isBuffer(now) && now.equals(blob))
const depth = (rel) => rel.split('/').length

let asides = 0
const RACED = { code: 'raced', why: 'cambió en disco mientras se integraba' }

// Una ruta `update` o `remove`, sin pisar lo que otra sesión escriba en ese instante (Tradeoff 1). El archivo se aparta
// con `rename`, que es atómico, y recién apartado se compara con el del último sync: si no coincide se devuelve a su
// lugar. Lo que queda sin cubrir es quien ya lo tenía abierto y sigue escribiendo en él después de apartarlo: eso se
// pierde. Después de escribir se relee. Devuelve `{ code, why }` si la dejó como estaba.
function one(treeDir, row, content) {
  const problem = parentProblem(chainOf(treeDir, row.path))
  if (problem) return { code: 'unsafe-parent', why: problem }
  const file = path.join(treeDir, row.path)
  const was = row.before ? content.get(row.before) : null
  const now = current(file)
  if (now === 'dir') return { code: 'dir-in-the-way', why: 'hay una carpeta en su lugar' }
  if (!Buffer.isBuffer(now)) {
    if (!same(now, was)) return RACED
  } else {
    asides += 1
    const aside = path.join(path.dirname(file), `.cauce-sync-${process.pid}-${asides}`)
    // Un symlink se aparta él, sin seguirlo; `link` lo devuelve sin pisar lo que otra sesión haya creado en su lugar.
    fs.renameSync(file, aside)
    if (!same(current(aside), was)) {
      try { fs.linkSync(aside, file) } catch { return { ...RACED, why: `${RACED.why}; lo tuyo quedó en ${aside}` } }
      fs.rmSync(aside)
      return RACED
    }
    fs.rmSync(aside)
  }
  if (row.action === 'remove') {
    for (let dir = path.dirname(file); dir !== treeDir; dir = path.dirname(dir)) {
      try { fs.rmdirSync(dir) } catch { break }
    }
    return null
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const blob = content.get(row.after)
  // `wx`, y un symlink, no siguen ni pisan lo que otra sesión haya creado ahí después del borrado.
  try {
    if (row.mode === '120000') fs.symlinkSync(blob.toString(), file)
    else fs.writeFileSync(file, blob, { flag: 'wx', mode: row.mode === '100755' ? 0o777 : 0o666 })
  } catch (error) {
    if (error.code === 'EEXIST') return RACED
    throw error
  }
  return same(current(file), blob) ? null : { code: 'raced', why: 'cambió en disco al escribirla' }
}

// Mueve `from` a `to` con el contenido `text`, por el mismo camino que `one`: se aparta `from` y se compara con `was`;
// `to` se escribe con `wx`, y si no se puede, lo apartado vuelve a su lugar. Devuelve `{ code, why }` si no movió nada.
function relocate(treeDir, from, to, was, text) {
  const problem = parentProblem(chainOf(treeDir, from)) || parentProblem(chainOf(treeDir, to))
  if (problem) return { code: 'unsafe-parent', why: problem }
  const file = path.join(treeDir, from)
  const target = path.join(treeDir, to)
  if (kindOf(file) !== 'file') return RACED
  asides += 1
  const aside = path.join(path.dirname(file), `.cauce-sync-${process.pid}-${asides}`)
  fs.renameSync(file, aside)
  const back = (kept) => {
    try { fs.linkSync(aside, file) } catch { return { ...kept, why: `${kept.why}; lo tuyo quedó en ${aside}` } }
    fs.rmSync(aside)
    return kept
  }
  if (!same(current(aside), was)) return back(RACED)
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, text, { flag: 'wx' })
  } catch (error) {
    return back(error.code === 'EEXIST' ? { code: 'exists', why: `${to} ya existe` }
      : { code: 'write-failed', why: `no se pudo escribir: ${error.code || error.message}` })
  }
  fs.rmSync(aside)
  return null
}

// Aplica lo que `align` decidió: el índice primero, de una vez; después los borrados, de adentro hacia afuera, y las
// escrituras, de afuera hacia adentro, así una carpeta que llega donde había un archivo encuentra el lugar libre.
// `staged` son las rutas cuyo cambio en stage el índice deja de tener, con su blob para recuperarlo.
function apply(git, treeDir, rows, content, tries) {
  const listed = new Map(git(['ls-files', '-s', '-z']).stdout.split('\0').filter(Boolean).map((line) => {
    const [meta, rel] = line.split('\t')
    return [rel, meta.split(' ')[1]]
  }))
  const staged = rows.filter((row) => listed.has(row.path) && ![row.before, row.after].includes(listed.get(row.path)))
    .map((row) => ({ path: row.path, sha: listed.get(row.path) }))
  const info = rows.map((row) => (row.after ? `${row.mode} ${row.after}\t${row.path}`
    : `0 ${'0'.repeat(row.before.length)}\t${row.path}`)).map((line) => `${line}\0`).join('')
  let indexed = null
  for (let i = 0; i < tries && !(indexed && indexed.status === 0); i += 1) {
    if (i) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
    indexed = git(['update-index', '-z', '--replace', '--index-info'], info)
  }
  if (indexed.status !== 0) return { error: String(indexed.stderr || '').trim().split('\n')[0] }
  const left = []
  const removes = rows.filter((row) => row.action === 'remove').sort((a, b) => depth(b.path) - depth(a.path))
  const updates = rows.filter((row) => row.action === 'update').sort((a, b) => depth(a.path) - depth(b.path))
  for (const row of [...removes, ...updates]) {
    let kept
    try { kept = one(treeDir, row, content) } catch (error) {
      kept = { code: 'write-failed', why: `no se pudo escribir: ${error.code || error.message}` }
    }
    if (kept) left.push({ path: row.path, ...kept })
  }
  git(['update-index', '-q', '--refresh'])
  return { left, staged }
}

module.exports = { align, invalid, escapes, parentProblem, chainOf, diskHashes, apply, relocate }
