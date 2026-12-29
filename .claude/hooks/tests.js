'use strict'

// Cuándo corre cada prueba en este repositorio (caso 767): un commit corre lo que lee su cambio, y el push, la suite
// entera, una vez por árbol. `verify` corría la suite entera en cada commit con código y nada en uno de documentación:
// lo barato —`test/repo`, que juzga el formato de todo— llegaba a los cuatro minutos, y la documentación no se probaba
// hasta el CI.
//
// - Un commit de `docs` o de `data` corre las carpetas que `ci-scope.js` nombra para ese alcance.
// - Un commit de código corre `test/repo` primero, y si pasa, la carpeta de pruebas de cada carpeta que cambió, más
//   los archivos de prueba stageados. Lo que no tiene una carpeta declarada en `TESTS_OF` corre la suite entera (R27).
// - Claude Code corta un hook en su tope y corre el comando igual. El gate frena antes: su entrada le pasa ese tope
//   como argumento (caso 774).
// - Un push corre la suite entera sobre cada commit que empuja, salvo que ese árbol ya haya pasado. Si el mismo
//   comando commitea, sobre lo que el commit graba.
//
// Vive acá y no en `engine/hooks/` por lo mismo que `gh-identity.js`: es de ESTE repositorio. Del motor usa la lectura
// del commit, la copia del índice, el candado y el tope, en vez de copiarlos. `OPS_SKIP_VERIFY=1` lo apaga.

// Un `require` roto —el motor a medio editar— sale con 1 y Claude Code lo deja pasar; acá bloquea (caso 557).
if (require.main === module) {
  process.on('uncaughtException', (error) => {
    console.error(`BLOQUEADO: el gate de pruebas falló (${error.message}).`)
    process.exit(2)
  })
}

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..', '..')
const I = require(path.join(ROOT, 'engine/hooks/input'))
const V = require(path.join(ROOT, 'engine/hooks/verify'))
const { masked, shellWord } = require(path.join(ROOT, 'engine/hooks/quoting'))
const { holdInTime, hookDeadline, runInTime } = require(path.join(ROOT, 'engine/hooks/deadline'))
const { CLASSES } = require(path.join(ROOT, '.github/scripts/ci-scope'))

const FIRST = 'test/repo'
// La carpeta de pruebas de cada carpeta del motor que tiene una. Una que no está acá corre la suite entera.
const TESTS_OF = {
  'engine/hooks/': 'test/hooks',
  'engine/cli/': 'test/cli',
  'engine/planning/': 'test/planning',
  'engine/agents/': 'test/agents',
  'engine/flows/': 'test/flows',
}
// El CHANGELOG de este repositorio lo leen `issues.test.js` y `instance/core.test.js`; las otras pruebas que lo
// nombran escriben uno propio en su temporal.
// El piso de cobertura lo lee `test/repo/coverage-floors.test.js`; cuánto cubre cada archivo lo mide el CI.
const FILES_OF = { 'CHANGELOG.md': ['test/repo', 'test/instance'], 'test/tools/coverage-baseline.json': ['test/repo'] }
const SUITE = null

// Qué carpetas o archivos de prueba lee lo stageado, o `SUITE` si alguno pide la suite entera.
function testsOf(staged) {
  const wanted = new Set()
  for (const file of staged) {
    const scope = CLASSES.find((one) => one.files.some((pattern) => pattern.test(file)))
    const folder = Object.keys(TESTS_OF).find((prefix) => file.startsWith(prefix))
    if (FILES_OF[file]) FILES_OF[file].forEach((one) => wanted.add(one))
    else if (scope) scope.tests.forEach((one) => wanted.add(one))
    else if (folder) wanted.add(TESTS_OF[folder])
    else if (/^test\/(?!support\/|tools\/)[^/]+\/.+\.test\.js$/.test(file)) wanted.add(file)
    else return SUITE
  }
  return [...wanted]
}

// Lo que no está en el árbol que se graba —una prueba que el commit borra— no se pide: `node --test` frena con lo
// que no encuentra.
function commandOf(targets, root) {
  if (targets === SUITE) return ['npm', ['test']]
  const present = targets.filter((one) => fs.existsSync(path.join(root, one)))
  return present.length && ['node', ['--test', ...present.map((one) => (one.endsWith('.js') ? one
    : `${one}/**/*.test.js`))]]
}

// La suite no recibe `OPS_SKIP_VERIFY`: las pruebas de `verify` lo leen, y con él puesto no frenan lo que prueban.
// Tampoco la raíz del proyecto: corre en un temporal fuera de él, y un guard que lanza una prueba sin
// `test/support/environment.js` lo lee como un repositorio ajeno y deja pasar (cinco rojos de `stdin.test.js`).
const UNINHERITED = ['CLAUDE_PROJECT_DIR', 'OPS_ROOT', 'CLAUDE_CONFIG_DIR']

// Lo que dice `verify` manda a llaves de una instancia, que acá no hay.
const outOfTime = ({ seconds }) => `Claude Code corta este hook a los ${Number((seconds / 60).toFixed(1))} min, y un `
  + 'hook cortado deja pasar el comando sin medir: por eso el gate frenó antes. El plazo cuenta la espera de otra '
  + 'suite. Si hay una corriendo, esperá a que termine y volvé a intentar.'

function gate(label, [program, args], where, env, bounds) {
  const kept = UNINHERITED.map((name) => [name, process.env[name]])
  UNINHERITED.forEach((name) => delete process.env[name])
  let result
  try { result = runInTime(program, args, where, env, bounds) } finally {
    for (const [name, value] of kept) if (value !== undefined) process.env[name] = value
  }
  if (result.ok) return
  if (result.late) I.block(`${label} no terminó: ${outOfTime(bounds.deadline)}`)
  const { line } = V.failure(label, result, bounds.timeoutMs)
  I.block(`${label} en rojo (exit ${result.status}, ${Math.round(result.ms / 1000)} s)${line ? `: ${line}` : ''}\n`
    + 'No se commitea ni se empuja en rojo. Para saltarlo con intención: OPS_SKIP_VERIFY=1.')
}

// Corre cada paso, `[nombre, carpetas y archivos]` o `[nombre, SUITE]`, sobre lo que el índice dado graba, con el
// candado de una suite por vez.
function onTree(repo, input, index, steps) {
  const { root, temp, env } = V.commitTree(repo, input, index)
  const timeoutMs = V.gateTimeout(input)
  const deadline = hookDeadline(input)
  let release = () => {}
  try {
    release = holdInTime(timeoutMs * steps.length, deadline, outOfTime(deadline))
    for (const [label, targets] of steps) {
      const command = commandOf(targets, root)
      if (command) gate(label, command, root, env, { timeoutMs, copy: temp, deadline })
    }
  } finally {
    release()
    if (temp) fs.rmSync(temp, { recursive: true, force: true })
  }
}

const git = (dir, args, env = {}) => spawnSync('git', ['-C', dir, ...args],
  { encoding: 'utf8', env: { ...process.env, ...env } })

// Los árboles que ya pasaron la suite se anotan en `.git`, para que empujar otra vez lo mismo no repita cuatro minutos.
function passedTrees(repo) {
  const file = git(repo, ['rev-parse', '--path-format=absolute', '--git-path', 'cauce-suite-trees']).stdout.trim()
  const known = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : []
  return { has: (tree) => known.includes(tree), add: (tree) => fs.appendFileSync(file, `${tree}\n`) }
}

// Con `alsoPushes`, el commit y el push van en el mismo comando: lo que sale es lo que el commit graba, que `HEAD`
// todavía no tiene, así que la suite corre ahí. Devuelve si la corrió: un commit que no graba nada nuevo —vacío, un
// `--amend` sin stagear, uno que falla— deja que el push mida `HEAD`.
function commit(input, command, alsoPushes) {
  const { dir, staged, index = {}, foreign } = I.stagedForCommit(command, I.cwdOf(input), input)
  if (foreign || !staged.length) return false
  const repo = I.toplevel(dir)
  const targets = alsoPushes ? SUITE : testsOf(staged)
  const rest = targets && targets.filter((one) => one !== FIRST)
  onTree(repo, input, index, [[FIRST, [FIRST]],
    ...(targets === SUITE ? [['la suite', SUITE]] : rest.length ? [[rest.join(', '), rest]] : [])])
  if (alsoPushes) passedTrees(repo).add(git(repo, ['write-tree'], index).stdout.trim())
  return alsoPushes
}

const PUSH = /\bgit\s+push\b[^;&|\n]*/

// Lo que se empuja: el origen de cada refspec, o `HEAD` si no hay ninguno. Un borrado —`--delete` o `:rama`— no lleva
// árbol. Dónde termina el push se busca tapado; las palabras se leen del texto real, sin sus comillas.
// `--all` empuja las ramas y `--tags` suma los tags: van como prefijos que `push` expande, igual que un refspec con
// `*`. De `--mirror` se miden ramas y tags: el stash no viaja, y ni las notas ni las remotas son código de este repo.
// Una opción con su valor aparte no es un refspec, y `--repo` no corre el remoto: la primera palabra suelta lo sigue
// siendo.
const VALUED = /^(?:-o|--push-option|--repo|--receive-pack|--exec)$/
const GROUPS = { '--all': ['refs/heads/'], '--branches': ['refs/heads/'], '--mirror': ['refs/heads/', 'refs/tags/'],
  '--tags': ['refs/tags/'] }

function pushedRefs(command) {
  const text = I.withoutGitGlobals(String(command))
  const found = PUSH.exec(masked(text))
  const words = found ? text.slice(found.index, found.index + found[0].length).trim().split(/\s+/).slice(2) : []
  if (words.some((one) => /^(?:-d|--delete)$/.test(one))) return []
  const loose = words.filter((one, at) => !one.startsWith('-') && !VALUED.test(words[at - 1] || ''))
  const specs = loose.slice(1).map(shellWord).map((one) => one.replace(/^\+/, '').split(':')[0])
  const groups = [...new Set(words.flatMap((one) => GROUPS[one] || []))]
  if (!specs.length && !groups.length) return ['HEAD']
  return [...groups, ...specs.filter(Boolean)]
}

function push(input, command, committed) {
  const dir = I.gitDirectory(command, I.cwdOf(input), input)
  if (!I.owns(input, dir)) return
  const repo = I.toplevel(dir)
  const passed = passedTrees(repo)
  const head = git(repo, ['rev-parse', '-q', '--verify', 'HEAD']).stdout.trim()
  const refs = pushedRefs(command).flatMap((ref) => (/\*|\/$/.test(ref)
    ? git(repo, ['for-each-ref', '--format=%(refname)', ref]).stdout.split('\n').filter(Boolean) : [ref]))
  for (const ref of refs) {
    const id = git(repo, ['rev-parse', '-q', '--verify', `${ref}^{commit}`]).stdout.trim()
    // Lo que no resuelve a un commit no tiene árbol que probar —git lo rechaza, o es un tag a otra cosa—; lo que el
    // mismo comando commitea encima de `HEAD` ya se midió.
    if (!id || (committed && id === head)) continue
    const tree = git(repo, ['rev-parse', `${id}^{tree}`]).stdout.trim()
    if (passed.has(tree)) continue
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cauce-push-'))
    const index = { GIT_INDEX_FILE: path.join(temp, 'index') }
    try {
      if (git(repo, ['read-tree', tree], index).status !== 0) I.block(`no se pudo leer el árbol de ${ref}.`)
      onTree(repo, input, index, [['la suite', SUITE]])
    } finally { fs.rmSync(temp, { recursive: true, force: true }) }
    passed.add(tree)
  }
}

// El texto de un comando —un heredoc, una cadena para otro programa— no es un push: se busca con lo entrecomillado
// tapado y sin los cuerpos de heredoc, que `commandOf` ya saca.
function judge(input) {
  if (process.env.OPS_SKIP_VERIFY === '1') return
  const command = I.commandOf(input)
  const pushes = PUSH.test(I.withoutGitGlobals(masked(String(command))))
  const measured = I.isCommit(command) && commit(input, command, pushes)
  if (pushes) push(input, command, measured)
}

// Un gate que no puede leer su entrada, o que falla por su cuenta, bloquea: nunca permite.
if (require.main === module) {
  process.env.CAUCE_HOOK_TIMEOUT = process.argv[2] || ''
  I.readInput().then(judge).catch((error) => {
    console.error(`BLOQUEADO: ${error.blocked ? error.message : `el gate de pruebas falló (${error.message}).`}`)
    process.exitCode = 2
  })
}

module.exports = { judge, pushedRefs, testsOf }
