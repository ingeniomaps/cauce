'use strict'

// El índice que un `git commit` va a grabar (caso 766). Sin rutas es el del repositorio. Con rutas, git graba lo que
// esas rutas tienen en disco sobre HEAD —sobre el índice, con `-i`— y deja el resto del índice como estaba, así que un
// guard que lee el índice del repositorio juzga otro commit: nada, otra versión del archivo, o lo stageado de otro.
//
// Devuelve el entorno con que se lee ese índice, `{ GIT_INDEX_FILE }`, o `{}` si es el del repositorio. Lo que no se
// puede leer con certeza vuelve como `unreadable`, con la razón, y quien llama frena.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { masked, SAME_COMMAND, shellWord } = require('./quoting')
const { SHELL_C, withoutGitGlobals } = require('./git-globals')

const COMMIT = new RegExp(String.raw`\bgit\s+commit\b(${SAME_COMMAND}*)`, 'g')
// Una palabra del shell, con lo entrecomillado entero aunque cruce un salto de línea: un mensaje de varias líneas.
// Un paréntesis suelto cierra un subshell, `(git commit -m x a.js)`, y no es parte de la ruta.
const WORD = /(?:\$\([^)]*\)|[^\s'"\\$()]+|\$|\\[\s\S]|'[^']*'|"(?:[^"\\]|\\[\s\S])*")+/g
const REDIRECT = /^(?:\d*|&)(?:>\||>>?|<)/
const BARE_REDIRECT = /^(?:\d*|&)(?:>\||>>?|<)&?$/

// Las opciones de `git commit -h`, git 2.53.0: `1` lleva valor en la palabra siguiente si no va pegado con `=`, `0` no
// lo lleva, y `S`, `u`, `--gpg-sign` y `--untracked-files` sólo lo llevan pegado. git acepta un prefijo único de
// cualquiera, y un `--no-` delante, que nunca lleva valor.
const SHORT = {
  F: 1, m: 1, c: 1, C: 1, t: 1, U: 1, S: 2, u: 2, q: 0, v: 0, s: 0, e: 0, a: 0, i: 0, p: 0, o: 0, n: 0, z: 0,
}
const LONG = {
  file: 1, author: 1, date: 1, message: 1, 'reedit-message': 1, 'reuse-message': 1, fixup: 1, squash: 1, trailer: 1,
  template: 1, cleanup: 1, unified: 1, 'inter-hunk-context': 1, 'pathspec-from-file': 1, quiet: 0, verbose: 0,
  'reset-author': 0, signoff: 0, edit: 0, status: 0, 'gpg-sign': 0, all: 0, include: 0, interactive: 0, patch: 0,
  only: 0, 'no-verify': 0, verify: 0, 'dry-run': 0, short: 0, branch: 0, 'ahead-behind': 0, porcelain: 0, long: 0,
  null: 0, amend: 0, 'no-post-rewrite': 0, 'post-rewrite': 0, 'untracked-files': 0, 'pathspec-file-nul': 0,
  'allow-empty': 0, 'allow-empty-message': 0,
}
const LETTERS = { i: 'include', p: 'patch' }

function longOf(given) {
  const name = given.replace(/=.*$/, '')
  if (Object.hasOwn(LONG, name)) return { name, valued: LONG[name] === 1 && !given.includes('=') }
  const negated = name.startsWith('no-') && longOf(name.slice(3))
  if (negated) return { name: `no-${negated.name}`, valued: false }
  const found = Object.keys(LONG).filter((one) => one.startsWith(name))
  return found.length === 1 ? longOf(given.replace(name, found[0])) : null
}

// Las palabras de un `git commit` en lo que interesa acá: sus rutas, qué opciones de las que cambian qué se graba
// trae, y si alguna no se reconoció.
function argumentsOf(args) {
  const read = { paths: [], raw: [], flags: new Set(), unknown: false }
  const raw = args.match(WORD) || []
  for (let at = 0, ended = false; at < raw.length; at += 1) {
    const word = shellWord(raw[at])
    // La redirección es del shell, también después de `--`: ni ella ni su destino le llegan a git, y lo que sigue sí.
    if (!/^['"]/.test(raw[at]) && REDIRECT.test(raw[at])) {
      if (BARE_REDIRECT.test(raw[at])) at += 1
      continue
    }
    if (ended || word === '-' || !word.startsWith('-')) {
      read.paths.push(word)
      read.raw.push(raw[at])
    } else if (word === '--') ended = true
    else if (word.startsWith('--')) {
      const long = longOf(word.slice(2))
      if (!long) read.unknown = true
      else read.flags.add(long.name)
      if (long && long.valued) at += 1
    } else {
      for (let letter = 1; letter < word.length; letter += 1) {
        const kind = SHORT[word[letter]]
        if (kind === undefined) read.unknown = true
        if (LETTERS[word[letter]]) read.flags.add(LETTERS[word[letter]])
        if (kind === 1 && letter === word.length - 1) at += 1
        if (kind) break
      }
    }
  }
  return read
}

// Una ruta que el shell cambia antes de dársela a git: lo que ve el guard no es lo que git recibe.
const expands = (raw) => /[$`]/.test(raw.replace(/'[^']*'/g, '')) || /^~|[{*?[]/.test(masked(raw))

// Las que eligen qué se graba sin nombrarlo en el comando: un archivo, o una pregunta a quien lo corre.
const CHOOSES = ['patch', 'interactive', 'pathspec-from-file']
const choosing = (one) => one.paths.length || CHOOSES.some((flag) => one.flags.has(flag))

function unreadableOf(commits) {
  const withPaths = commits.filter(choosing)
  if (!withPaths.length) return ''
  if (commits.length > 1) return 'hay más de un commit en el mismo comando, y uno trae rutas'
  const [one] = withPaths
  if (one.quoted) return 'el commit con rutas va dentro de otra cadena, que el guard no lee como el shell'
  if (one.unknown) return 'el commit trae una opción que el guard no conoce, y no sabe si lo que sigue es una ruta'
  if (one.flags.has('patch') || one.flags.has('interactive')) return 'el commit elige qué grabar de forma interactiva'
  if (one.flags.has('pathspec-from-file')) return 'las rutas del commit salen de un archivo'
  if (one.raw.some(expands)) return 'una ruta del commit la expande el shell'
  return ''
}

// Dónde termina cada commit se busca con lo entrecomillado tapado, para que un salto de línea dentro de un mensaje no
// lo corte; las palabras se leen del texto real. Uno que empieza tapado va dentro de otra cadena, y cuenta sólo si esa
// cadena es el script de un shell: la de un `node -e` o un `echo` la escribe otro programa, que el guard no lee.
const RUNS_SCRIPT = new RegExp(String.raw`(?:^|[\s;&|(])(?:${SHELL_C}|eval)\s+$`)
function scriptOf(text, hidden, at) {
  let open = at
  while (open > 0 && hidden[open - 1] === '\u0000') open -= 1
  return RUNS_SCRIPT.test(text.slice(0, open))
}

function commitsOf(command) {
  const text = withoutGitGlobals(command)
  const hidden = masked(text)
  const outer = [...hidden.matchAll(COMMIT)].map((match) => {
    const end = match.index + match[0].length
    return { ...argumentsOf(text.slice(end - match[1].length, end)), quoted: false, at: match.index }
  })
  const inner = [...text.matchAll(COMMIT)]
    .filter((match) => hidden[match.index] === '\u0000' && scriptOf(text, hidden, match.index))
    .map((match) => ({ ...argumentsOf(match[1]), quoted: true, at: match.index }))
  return [...outer, ...inner].sort((one, other) => one.at - other.at)
}

const git = (dir, args, env = {}, input) => spawnSync('git', ['-C', dir, ...args],
  { encoding: 'utf8', env: { ...process.env, ...env }, input, maxBuffer: 64 << 20 })

// Lo que git conoce de esas rutas, en el índice y en el de partida: una que no conoce la rechaza git solo. Lo que el
// índice marca `skip-worktree` git tampoco lo toca, aunque venga de HEAD, donde la marca no existe.
function knownPaths(dir, paths, envs) {
  const known = new Set()
  const skipped = new Set()
  for (const env of envs) {
    const listed = git(dir, ['ls-files', '-t', '--full-name', '-z', '--', ...paths], env)
    if (listed.status !== 0) return null
    for (const entry of listed.stdout.split('\0').filter(Boolean)) {
      (entry.startsWith('S ') ? skipped : known).add(entry.slice(2))
    }
  }
  return new Set([...known].filter((file) => !skipped.has(file)))
}

// Los temporales se borran al salir: cada guard del grupo lee el índice mientras el proceso vive.
const temps = []
process.once('exit', () => temps.forEach((one) => fs.rmSync(one, { recursive: true, force: true })))

function build(dir, { paths, flags }) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ops-commit-index-'))
  temps.push(temp)
  const env = { GIT_INDEX_FILE: path.join(temp, 'index') }
  const top = git(dir, ['rev-parse', '--show-toplevel']).stdout.trim()
  const real = git(dir, ['rev-parse', '--path-format=absolute', '--git-path', 'index']).stdout.trim()
  const born = git(dir, ['rev-parse', '-q', '--verify', 'HEAD']).status === 0
  let started
  if (flags.has('include')) {
    if (fs.existsSync(real)) fs.copyFileSync(real, env.GIT_INDEX_FILE)
    started = { status: 0 }
  } else started = git(dir, born ? ['read-tree', 'HEAD'] : ['read-tree', '--empty'], env)
  const known = started.status === 0 && top && knownPaths(dir, paths, [{}, env])
  if (!known) return { unreadable: `no se pudo armar el índice que el commit va a grabar en ${dir}` }
  if (!known.size) return { env }
  const updated = git(top, ['update-index', '--add', '--remove', '-z', '--stdin'], env, [...known].join('\0'))
  if (updated.status !== 0) return { unreadable: `no se pudo leer lo que hay en disco: ${updated.stderr.trim()}` }
  return { env }
}

function commitIndex(command, dir) {
  const commits = commitsOf(command)
  const unreadable = unreadableOf(commits)
  const withPaths = commits.find(choosing)
  return unreadable ? { unreadable } : withPaths ? build(dir, withPaths) : { env: {} }
}

module.exports = { commitIndex, commitsOf }
