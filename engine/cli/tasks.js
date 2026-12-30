'use strict'

// `ops tasks`: el árbol de tareas compartido (plan de equipos grandes, secciones 4 y 14). `sync` vive en
// `tasks-sync.js` (caso 590). Acá, `init` (caso 588): crea el árbol si el remoto de la clave no tiene su rama, y si la
// tiene lo monta, en sidecar como worktree huérfano del repositorio de la instancia y en embebido como repositorio
// propio. Al crearlo publica su commit inicial en la pareja de la clave `tasks` (caso 643); lo demás lo publica la
// sincronización (caso 598).

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const V = require('../planning/view')
const { fail, opsRoot, REFUSED, USAGE } = require('./io')
const { isObject } = require('../core/values')

// Sin pregunta de credenciales y con tope: un remoto que pide usuario no deja `init` colgado esperando.
const NETWORK_MS = 60000
// Sin las variables que atan git a un repositorio (`git rev-parse --local-env-vars`): desde un hook de git, `GIT_DIR`
// mandaría todo a otro. La identidad y la configuración de la persona se quedan: el commit inicial es suyo.
const BOUND = ['GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_CONFIG', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT',
  'GIT_OBJECT_DIRECTORY', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_IMPLICIT_WORK_TREE', 'GIT_GRAFT_FILE', 'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS', 'GIT_REPLACE_REF_BASE', 'GIT_PREFIX', 'GIT_SHALLOW_FILE', 'GIT_COMMON_DIR']
const env = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !BOUND.includes(name))),
  GIT_TERMINAL_PROMPT: '0' })
const git = (dir, args, { network = false } = {}) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8',
  env: env(), ...(network ? { timeout: NETWORK_MS } : {}) })
const firstLine = (result) => String(result.stderr || result.stdout || result.error || '').trim().split('\n')[0]
// Para el `fetch` o el `commit` que va antes de un `git worktree add` en el mismo repositorio: sin esto deja un
// `git maintenance` corriendo, que desde git 2.54 poda worktrees y puede llevarse el que se está creando (caso 779).
// Los comandos que no montan nada no la llevan: ellos disparan la limpieza.
const QUIET = ['-c', 'maintenance.auto=false']
const GITIGNORE = 'people/*/scratch/\n'

function tasks(sub, dir, cli) {
  if (sub === 'sync') return require('./tasks-sync').sync(dir, cli)
  if (sub === 'consolidate') return require('./tasks-consolidate').consolidate(dir, cli.positional[3], cli)
  if (sub === 'migrate') return require('./tasks-migrate').migrate(dir, cli)
  if (sub !== 'init') {
    fail(`ops tasks: subcomando desconocido ${sub || '(ninguno)'}; hoy están «init», «sync», «consolidate» y `
      + '«migrate»', USAGE)
  }
  if (cli.has('--now')) fail('ops tasks init: --now es de sync, que publica lo propio', USAGE)
  if (cli.has('--resolve')) fail('ops tasks init: --resolve es de sync, que es quien retiene', USAGE)
  return init(dir, cli)
}

function init(dir) {
  const instance = opsRoot(dir)
  const file = path.join(instance, 'ops.config.json')
  let config
  try { config = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {
    fail(`${instance} no tiene un ops.config.json que se pueda leer: no es una instancia`, USAGE)
  }
  if (!isObject(config.tasks)) {
    fail(config.tasks === undefined ? 'el modo de tareas no está prendido: falta la clave tasks en ops.config.json'
      : 'la clave tasks de ops.config.json no es un objeto con repo y branch', REFUSED)
  }
  const { repo, branch } = config.tasks
  if (typeof repo !== 'string' || typeof branch !== 'string') {
    fail('la clave tasks de ops.config.json no dice repo y branch', REFUSED)
  }
  const { tree } = V.of(path.join(instance, 'planning'))
  if (tree.mounted) fail(`el árbol de tareas ya está montado en ${tree.dir}`, REFUSED)
  if (fs.existsSync(tree.dir)) fail(`${tree.dir} ya existe y no es el árbol: movelo o declará otra tasksPath`, REFUSED)
  const url = V.local(repo) ? path.resolve(instance, repo) : repo
  // En sidecar el árbol es una rama del repositorio de la instancia: si la clave nombra otro, la rama se preguntaría en
  // un repositorio y se crearía en otro.
  // Y tiene que ser su `origin`, que es a donde `sync` empuja (caso 643).
  if (config.mode === 'sidecar') {
    const origin = git(instance, ['config', '--get', 'remote.origin.url']).stdout.trim()
    if (!origin || (V.local(origin) ? path.resolve(instance, origin) : origin) !== url) {
      fail(`${url} no es el origin de la instancia (${origin || 'no tiene'}), y en sidecar el árbol vive en ese `
        + 'repositorio: ops tasks sync publica ahí', REFUSED)
    }
  }
  const remote = git(instance, ['ls-remote', '--heads', url], { network: true })
  // Un remoto que no se pudo leer no es un remoto vacío: crear la rama ahí partiría el árbol en dos.
  if (remote.status !== 0) fail(`no se pudo leer el remoto ${url}: ${firstLine(remote)}`, REFUSED)
  const heads = remote.stdout.split('\n').map((line) => line.split('\t')[1]).filter(Boolean)
  const known = config.mode === 'sidecar'
    ? git(instance, ['for-each-ref', '--format=%(refname)', 'refs/heads/', 'refs/remotes/']).stdout.split('\n') : []
  // Con una `tasks/x` en el remoto o en el clon, git no deja tener `tasks` a la vez (plan, sección 4).
  const under = (ref) => ref.startsWith(`refs/heads/${branch}/`)
    || (ref.startsWith('refs/remotes/') && ref.split('/').slice(3).join('/').startsWith(`${branch}/`))
  const blocking = [...heads.filter(under), ...known.filter(under)]
  if (blocking.length) {
    fail(`hay ramas que chocan con ${branch}, y con ellas git no deja crearla ni bajarla: ${blocking.join(', ')}`,
      REFUSED)
  }
  // Una rama local con ese nombre puede tener trabajo que el remoto no tiene: bajar encima la pisaría.
  if (known.includes(`refs/heads/${branch}`)) {
    fail(`ya hay una rama ${branch} local en la instancia: montala a mano con git worktree add o borrala si sobra`,
      REFUSED)
  }
  const exists = heads.includes(`refs/heads/${branch}`)
  const mount = (there) => (config.mode === 'sidecar' ? sidecar(instance, tree.dir, url, branch, there)
    : embedded(tree.dir, url, branch, there))
  const undo = mount(exists)
  const mounted = `✓ árbol de tareas montado en ${tree.dir} (rama ${branch}, de ${url})`
  if (exists) return console.log(mounted)
  // El commit inicial sale en el momento (caso 643): sin él, la máquina siguiente no encuentra la rama, crea la suya y
  // quedan dos árboles sin historia común. Sólo trae el `.gitignore`, y va a la URL de la clave `tasks`, no a
  // `origin`: un `pushurl` lo mandaría a otro repositorio.
  const ref = `refs/heads/${branch}`
  const pushed = git(tree.dir, ['push', '--no-verify', '--porcelain', url, `${ref}:${ref}`], { network: true })
  if (pushed.status === 0) {
    return console.log(`✓ árbol de tareas creado en ${tree.dir} (rama ${branch}) y publicado en ${url} con su commit `
      + 'inicial')
  }
  undo()
  // Si la rama ya está en el remoto, el árbol es ése: casi siempre otra máquina la creó en el mismo instante.
  const now = git(instance, ['ls-remote', '--heads', url, ref], { network: true })
  if (now.status !== 0 || !now.stdout.trim()) {
    // El motivo del remoto viene en la línea de la rama; la primera de stderr es la genérica de git.
    const line = String(pushed.stdout || '').split('\n').find((one) => one.includes(`\t${ref}:${ref}\t`)) || ''
    const why = line.split('\t').slice(2).join(' ') || firstLine(pushed)
    fail(`no se pudo publicar el commit inicial del árbol en ${url}: ${why}. No quedó nada creado: sin `
      + 'publicarlo, la máquina siguiente crearía otro árbol', REFUSED)
  }
  mount(true)
  return console.log(`${mounted}\n  la rama ya estaba en el remoto al publicar el commit inicial: se montó ésa`)
}

// El commit inicial va en la misma corrida que crea la rama: antes de él, `git branch tasks/x` todavía se crea y el
// choque aparece recién después (plan, sección 4).
function firstCommit(dir, undo) {
  fs.writeFileSync(path.join(dir, '.gitignore'), GITIGNORE)
  const added = git(dir, ['add', '.gitignore'])
  const made = added.status === 0 && git(dir, [...QUIET, 'commit', '-q', '-m', 'tasks: init'])
  if (!made || made.status !== 0) {
    undo()
    fail(`no se pudo hacer el commit inicial del árbol: ${firstLine(made || added)}; no quedó nada creado`, REFUSED)
  }
}

function sidecar(instance, dir, url, branch, exists) {
  if (exists) {
    const fetched = git(instance, [...QUIET, 'fetch', '-q', url, `refs/heads/${branch}:refs/heads/${branch}`],
      { network: true })
    if (fetched.status !== 0) fail(`no se pudo bajar ${branch} de ${url}: ${firstLine(fetched)}`, REFUSED)
    const added = git(instance, ['worktree', 'add', '-q', dir, branch])
    if (added.status !== 0) {
      git(instance, ['branch', '-D', branch])
      fail(`no se pudo montar ${branch} en ${dir}: ${firstLine(added)}; la rama que se bajó se borró`, REFUSED)
    }
    return null
  }
  const added = git(instance, ['worktree', 'add', '-q', '--orphan', '-b', branch, dir])
  if (added.status !== 0) fail(`no se pudo crear ${branch} en ${dir}: ${firstLine(added)}`, REFUSED)
  const undo = () => {
    git(instance, ['worktree', 'remove', '--force', dir])
    git(instance, ['branch', '-D', branch])
  }
  firstCommit(dir, undo)
  return undo
}

function embedded(dir, url, branch, exists) {
  if (exists) {
    const cloned = git(path.dirname(dir), ['clone', '-q', '-b', branch, url, dir], { network: true })
    if (cloned.status !== 0) fail(`no se pudo clonar ${branch} de ${url} en ${dir}: ${firstLine(cloned)}`, REFUSED)
    return null
  }
  const made = git(path.dirname(dir), ['init', '-q', '-b', branch, dir])
  if (made.status !== 0) fail(`no se pudo crear el repositorio del árbol en ${dir}: ${firstLine(made)}`, REFUSED)
  // Deshacer saca sólo lo que este comando creó: la carpeta no existía (se comprobó arriba).
  const undo = () => {
    fs.rmSync(path.join(dir, '.git'), { recursive: true, force: true })
    fs.rmSync(path.join(dir, '.gitignore'), { force: true })
    fs.rmdirSync(dir)
  }
  // La URL resuelta: git leería una relativa contra el árbol.
  const linked = git(dir, ['remote', 'add', 'origin', url])
  if (linked.status !== 0) {
    undo()
    fail(`no se pudo anotar ${url} como origin del árbol: ${firstLine(linked)}; no quedó nada creado`, REFUSED)
  }
  firstCommit(dir, undo)
  return undo
}

module.exports = { tasks, env, firstLine, GITIGNORE, QUIET }
