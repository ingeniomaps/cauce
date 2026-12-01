'use strict'

// En modo de tareas, el guard de límites deja escribir en la carpeta de la persona en el árbol y en nada más del árbol
// (caso 570), y `context --json` dice dónde van el archivo de la tarea, su entrada de `done/` y lo que la persona anota
// (caso 569). Va fuera del temporal del sistema: ahí el guard exime todo y la prueba no mediría nada.

const { outsideTempRoot, opsConfig, run, discard, mountTaskTree } = require('../support/environment')
const { blocked } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execute, executeAll } = require('../../engine/hooks/run')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }

function instance(label, { tasks = true } = {}) {
  const root = outsideTempRoot(label)
  const ops = path.join(root, 'acme-ops')
  fs.cpSync(path.join(TEMPLATE, 'planning'), path.join(ops, 'planning'), { recursive: true })
  fs.cpSync(path.join(TEMPLATE, 'integrations'), path.join(ops, 'integrations'), { recursive: true })
  const key = tasks ? { tasks: { repo: 'https://example.com/ops.git', branch: 'tasks' } } : {}
  const config = { ...opsConfig(), ...key }
  write(path.join(ops, 'ops.config.json'), JSON.stringify(config))
  write(path.join(ops, 'organization', 'people.json'),
    JSON.stringify({ people: { ana: { ids: ['ana@example.com'] }, beto: { ids: ['beto@example.com'] } } }))
  write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../acme-ops-tasks' }))
  write(path.join(root, 'acme-ops-tasks', 'people', 'ana', 'backlog', 'propio.md'), '---\norder: 1\n---\n\n'
    + '## Hito propio — Lo mío\n\n- [ ] **ordenar** [lite] — Ordena. _Aceptación: queda en orden._ (service: api)\n')
  mountTaskTree(path.join(root, 'acme-ops-tasks'), 'https://example.com/ops.git')
  return { root, ops }
}

const withOwner = (owner, fn) => {
  const before = process.env.CAUCE_OWNER
  process.env.CAUCE_OWNER = owner
  try { return fn() } finally {
    if (before === undefined) delete process.env.CAUCE_OWNER
    else process.env.CAUCE_OWNER = before
  }
}
const at = (ops, file) => ({ cwd: ops, tool_input: { file_path: file } })

test('el guard abre la carpeta propia del árbol y nada más de él', () => {
  const { ops } = instance('tree-boundary')
  withOwner('ana@example.com', () => {
    const own = ['../acme-ops-tasks/people/ana/human/cuenta.md', '../acme-ops-tasks/people/ana/backlog/propio.md']
    for (const file of own) {
      assert.doesNotThrow(() => execute('workspace-boundary', at(ops, file)), file)
    }
    for (const file of ['../acme-ops-tasks/people/beto/human/x.md', '../acme-ops-tasks/teams/pagos/backlog/x.md',
      '../acme-ops-tasks/done/x.md', '../acme-ops-tasks/claims/h.md']) {
      blocked('workspace-boundary', at(ops, file), /fuera de tu carpeta/)
    }
    blocked('shell-boundary', { cwd: ops, tool_input: { command: 'touch ../acme-ops-tasks/people/beto/x.md' } },
      /fuera de tu carpeta/)
    assert.doesNotThrow(() => execute('shell-boundary',
      { cwd: ops, tool_input: { command: 'touch ../acme-ops-tasks/people/ana/notes.md' } }))
  })
  withOwner('zoe@example.com', () => {
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/human/x.md'), /fuera de tu carpeta/)
  })
})

// Caso 592: el hito compartido que la persona reclamó lo edita ella mientras dure el reclamo (plan, sección 7).
test('el hito compartido reclamado por mí se escribe; sin reclamo, con el de otra persona o ajeno, no', () => {
  const { root, ops } = instance('tree-boundary-claimed')
  const tree = path.join(root, 'acme-ops-tasks')
  const people = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
    beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
  write(path.join(ops, 'organization', 'people.json'), JSON.stringify(people))
  write(path.join(tree, 'teams', 'pagos', 'backlog', 'ana.cobros.md'), '---\norder: 1\nowner: ana\n---\n\n'
    + '## Hito ana.cobros — Cobros\n\n- [ ] **cobrar** [lite] — Cobra. _Aceptación: anda._ (service: api)\n')
  const milestone = '../acme-ops-tasks/teams/pagos/backlog/ana.cobros.md'
  const claim = (owner) => write(path.join(tree, 'claims', 'ana.cobros.md'),
    `---\nmilestone: ana.cobros\nowner: ${owner}\nstarted: 2026-11-28\n---\n`)
  withOwner('ana@example.com', () => {
    blocked('workspace-boundary', at(ops, milestone), /fuera de tu carpeta/)
    claim('ana')
    assert.doesNotThrow(() => execute('workspace-boundary', at(ops, milestone)))
    assert.doesNotThrow(() => execute('shell-boundary', { cwd: ops, tool_input: { command: `touch ${milestone}` } }))
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/teams/pagos/backlog/otro.md'), /fuera de tu carpeta/)
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/claims/ana.cobros.md'), /fuera de tu carpeta/)
  })
  withOwner('beto@example.com', () => blocked('workspace-boundary', at(ops, milestone), /fuera de tu carpeta/))
  claim('beto')
  withOwner('ana@example.com', () => blocked('workspace-boundary', at(ops, milestone), /fuera de tu carpeta/))
  withOwner('beto@example.com', () => assert.doesNotThrow(() => execute('workspace-boundary', at(ops, milestone))))
})

test('sin la clave tasks, el árbol sigue fuera de las raíces', () => {
  const { ops } = instance('tree-boundary-off', { tasks: false })
  withOwner('ana@example.com', () => {
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/human/x.md'), /fuera de las raíces/)
  })
})

test('context --json dice dónde va el archivo de la tarea, su cierre y lo que anota la persona', () => {
  const { root, ops } = instance('tree-context')
  const tree = path.join(root, 'acme-ops-tasks')
  const report = JSON.parse(run(['context', path.join(ops, 'planning'), '--json'], undefined,
    { CAUCE_OWNER: 'ana@example.com' }).stdout)
  assert.deepEqual([report.task.slug, report.task.file, report.task.base, report.task.doneFile, report.writeTo],
    ['ordenar', 'backlog/propio.md', path.join(tree, 'people', 'ana'), path.join(tree, 'done', 'ordenar.md'),
      path.join(tree, 'people', 'ana')])
  const second = JSON.parse(run(['context', path.join(ops, 'planning'), '--json'], undefined,
    { CAUCE_OWNER: 'beto@example.com' }).stdout)
  assert.equal(second.writeTo, path.join(tree, 'people', 'beto'), 'cada persona, su carpeta')
  const off = instance('tree-context-off', { tasks: false })
  write(path.join(off.ops, 'planning', 'backlog', 'de-ops.md'), '---\norder: 1\n---\n\n## Hito h — H\n\n'
    + '- [ ] **en-ops** [lite] — En ops. _Aceptación: anda._ (service: api)\n')
  const plain = JSON.parse(run(['context', path.join(off.ops, 'planning'), '--json'], undefined,
    { CAUCE_OWNER: 'ana@example.com' }).stdout)
  assert.deepEqual([plain.task.slug, 'base' in plain.task, 'doneFile' in plain.task, 'writeTo' in plain],
    ['en-ops', false, false, false])
})

test('sin el árbol montado no se abre ni se nombra la carpeta propia, y check sigue avisando', () => {
  const { root, ops } = instance('tree-unmounted')
  discard(path.join(root, 'acme-ops-tasks'))
  withOwner('ana@example.com', () => {
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/human/x.md'), /fuera de las raíces/)
  })
  const report = JSON.parse(run(['context', path.join(ops, 'planning'), '--json'], undefined,
    { CAUCE_OWNER: 'ana@example.com' }).stdout)
  assert.equal('writeTo' in report, false)
  const check = run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' })
  assert.match(check.stderr, /✗ modo de tareas: el árbol no está en .*montalo ahí con ops tasks init/)
})

test('una clave inválida en el registro no abre nada del árbol', () => {
  const { ops } = instance('tree-bad-key')
  for (const key of ['..', '../../..']) {
    const registry = { people: { [key]: { ids: ['ana@example.com'] } } }
    write(path.join(ops, 'organization', 'people.json'), JSON.stringify(registry))
    withOwner('ana@example.com', () => {
      for (const file of ['../acme-ops-tasks/done/x.md', '../acme-ops-tasks/teams/pagos/backlog/x.md']) {
        blocked('workspace-boundary', at(ops, file), /fuera de tu carpeta/)
      }
      blocked('workspace-boundary', at(ops, '../x.md'), /fuera de las raíces/)
    })
    const check = run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' })
    assert.match(check.stderr, /✗ modo de tareas: tu entrada de organization\/people\.json no sirve para armar rutas/)
  }
  // Un equipo con forma de ruta tampoco: la vista lee `teams/<equipo>/`.
  write(path.join(ops, 'organization', 'people.json'),
    JSON.stringify({ people: { ana: { ids: ['ana@example.com'], teams: ['../..'] } } }))
  assert.match(run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' }).stderr,
    /✗ modo de tareas: tu entrada de organization\/people\.json no sirve para armar rutas/)
  // Ni un equipo que no es texto: el regex lo convertía a texto y lo daba por bueno, y `context` caía con un TypeError.
  write(path.join(ops, 'organization', 'people.json'),
    JSON.stringify({ people: { ana: { ids: ['ana@example.com'], teams: [null] } } }))
  const nullTeam = run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' }).stderr
  assert.match(nullTeam, /✗ modo de tareas: tu entrada de organization\/people\.json no sirve para armar rutas/)
  assert.doesNotMatch(nullTeam, /TypeError/)
  // Un id de dos personas tampoco: la máquina sería una u otra según el orden del archivo.
  write(path.join(ops, 'organization', 'people.json'), JSON.stringify({ people: { ana: { ids: ['ana@example.com'] },
    beto: { ids: ['ana@example.com'] } } }))
  withOwner('ana@example.com', () => {
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/human/x.md'), /fuera de tu carpeta/)
  })
  // Lo que no toca las rutas propias sigue siendo un error de `check`, y el árbol se sigue leyendo.
  write(path.join(ops, 'organization', 'people.json'), JSON.stringify({ people: { ana: { ids: ['ana@example.com'] } },
    leads: { pagos: ['ana'] } }))
  const offered = JSON.parse(run(['context', path.join(ops, 'planning'), '--json'], undefined,
    { CAUCE_OWNER: 'ana@example.com' }).stdout)
  assert.equal(offered.task.slug, 'ordenar')
})

test('la carpeta propia no se abre si un enlace la saca del árbol, y sí con el árbol entero enlazado', () => {
  // Hacia afuera, por la carpeta propia o por `people/`; colgado, que es donde escribir crea el archivo afuera; y hacia
  // la carpeta de otra persona, que no sale del árbol pero no es la propia.
  const shapes = [[['people', 'ana'], 'afuera', true, /fuera de las raíces/],
    [['people'], 'afuera', true, /fuera de las raíces/], [['people', 'ana'], 'colgado', false, /fuera de las raíces/],
    [['people', 'ana'], 'acme-ops-tasks/people/beto', true, /fuera de tu carpeta/]]
  for (const [linkedAt, target, made, why] of shapes) {
    const { root, ops } = instance(`tree-own-link-${linkedAt.length}`)
    const place = path.join(root, 'acme-ops-tasks', ...linkedAt)
    const elsewhere = path.join(root, target)
    if (made) fs.mkdirSync(elsewhere, { recursive: true })
    discard(place)
    fs.symlinkSync(elsewhere, place)
    withOwner('ana@example.com', () => {
      for (const file of ['../acme-ops-tasks/people/ana/x.md', '../acme-ops-tasks/people/ana']) {
        blocked('workspace-boundary', at(ops, file), why)
      }
    })
  }
  const { root, ops } = instance('tree-whole-link')
  fs.renameSync(path.join(root, 'acme-ops-tasks'), path.join(root, 'real-tasks'))
  fs.symlinkSync(path.join(root, 'real-tasks'), path.join(root, 'acme-ops-tasks'))
  // También con la carpeta propia todavía sin crear.
  discard(path.join(root, 'real-tasks', 'people', 'ana'))
  withOwner('ana@example.com', () => {
    assert.doesNotThrow(() => execute('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/x.md')))
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/people/beto/x.md'), /fuera de tu carpeta/)
  })
})

// Caso 603: el árbol era cualquier carpeta que existiera. `tasksPath` en un archivo, en una carpeta suelta, en una
// subcarpeta de otro repositorio o en un clon en otra rama daba `check` en verde y mandaba a escribir ahí; en `/` o en
// el home, además, el guard abría su `people/<yo>/`.
test('lo montado que no es el árbol se lee como sin montar', () => {
  const { root, ops } = instance('tree-not-mounted')
  const git = (dir, ...args) => assert.equal(require('node:child_process')
    .spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).status, 0, args.join(' '))
  write(path.join(root, 'archivo'), 'hola\n')
  fs.mkdirSync(path.join(root, 'suelta'))
  mountTaskTree(path.join(root, 'otra-rama'), 'https://example.com/ops.git', 'main')
  mountTaskTree(path.join(root, 'otro-repo'), 'https://example.com/otro.git')
  fs.mkdirSync(path.join(root, 'otro-repo', 'adentro'))
  git(path.join(root, 'otro-repo'), 'remote', 'set-url', 'origin', 'https://example.com/ops.git')
  const shapes = [['archivo', /no es una carpeta/], ['suelta', /no es un repositorio git/],
    [ops, /no es un repositorio git/],
    ['otro-repo/adentro', /es una carpeta dentro de/], ['otra-rama', /está en la rama main y la clave dice tasks/],
    [os.homedir(), /no es el árbol de tareas/], [path.parse(root).root, /no es el árbol de tareas/]]
  for (const [where, why] of shapes) {
    const dir = path.isAbsolute(where) ? where : path.join(root, where)
    write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: dir }))
    const said = run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' })
    assert.equal(said.status, 1, where)
    assert.match(said.stderr, why, where)
    assert.match(said.stderr, /movelo o declará otra tasksPath, y ops tasks init lo crea o lo monta/, where)
    const report = JSON.parse(run(['context', path.join(ops, 'planning'), '--json'], undefined,
      { CAUCE_OWNER: 'ana@example.com' }).stdout)
    assert.equal('writeTo' in report, false, `${where}: no manda a escribir ahí`)
    // Fuera de toda raíz, el guard no abre su carpeta: es lo que hacía `/` o el home. La instancia es la raíz de ops.
    if (path.isAbsolute(where) && where !== ops) {
      withOwner('ana@example.com', () => blocked('workspace-boundary', at(ops, path.join(dir, 'people', 'ana', 'x.md')),
        /fuera de las raíces/))
    }
  }
  // Con `GIT_DIR` del entorno apuntando al árbol de verdad, una carpeta suelta sigue sin serlo.
  write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: path.join(root, 'suelta') }))
  assert.match(run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com',
    GIT_DIR: path.join(root, 'acme-ops-tasks', '.git') }).stderr, /no es un repositorio git/)
  // Un HEAD suelto no es la rama de la clave, y sin `origin` no se sabe de qué repositorio es.
  const loose = path.join(root, 'suelto')
  mountTaskTree(loose, 'https://example.com/ops.git')
  git(loose, '-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'x')
  git(loose, 'checkout', '-q', '--detach')
  const bare = path.join(root, 'sin-origin')
  mountTaskTree(bare, 'https://example.com/ops.git')
  git(bare, 'remote', 'remove', 'origin')
  for (const [where, why] of [[loose, /está en un HEAD suelto/], [bare, /su origin \(ninguno\)/]]) {
    write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: where }))
    assert.match(run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' }).stderr, why)
  }
  // Un `origin` local cuenta resuelto: la clave relativa a la instancia y el del árbol absoluto son el mismo.
  const config = JSON.parse(fs.readFileSync(path.join(ops, 'ops.config.json'), 'utf8'))
  const tasks = (key) => write(path.join(ops, 'ops.config.json'), JSON.stringify({ ...config, tasks: key }))
  tasks({ repo: '../remoto.git', branch: 'tasks' })
  git(path.join(root, 'acme-ops-tasks'), 'remote', 'set-url', 'origin', path.join(root, 'remoto.git'))
  write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../acme-ops-tasks' }))
  assert.doesNotMatch(run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' }).stderr,
    /no es el árbol de tareas/)
  // Con otro `origin`, en su raíz y en la rama de la clave, tampoco es el árbol; con `insteadOf`, sí.
  const tree = path.join(root, 'acme-ops-tasks')
  git(tree, 'remote', 'set-url', 'origin', 'https://example.com/otro.git')
  tasks({ repo: 'https://example.com/ops.git', branch: 'tasks' })
  const said = () => run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' }).stderr
  assert.match(said(), /su origin \(https:\/\/example\.com\/otro\.git\) no es https:\/\/example\.com\/ops\.git/)
  git(tree, 'remote', 'set-url', 'origin', 'https://example.com/ops.git')
  git(tree, 'config', 'url.git@example.com:.insteadOf', 'https://example.com/')
  assert.doesNotMatch(said(), /no es el árbol de tareas/)
  git(tree, 'config', '--add', 'remote.origin.url', 'https://example.com/otro.git')
  assert.match(said(), /su origin declara 2 url/)
  git(tree, 'config', '--unset', 'remote.origin.url', 'otro')
  // Una clave sin repo no hace caer a `check` cuando el `origin` es una ruta local: lo dice como error de la clave.
  git(tree, 'config', '--unset', 'url.git@example.com:.insteadOf')
  git(tree, 'remote', 'set-url', 'origin', path.join(root, 'remoto.git'))
  tasks({ branch: 'tasks' })
  assert.match(said(), /la clave tasks no dice repo y branch/)
  git(tree, 'remote', 'set-url', 'origin', 'https://example.com/ops.git')
  tasks({ repo: 'https://example.com/ops.git', branch: 'tasks' })
  // Lo hecho de un árbol sin montar no cuenta: su `done/` no cierra la tarea que todavía se ofrece desde ops.
  write(path.join(ops, 'planning', 'BACKLOG.md'), '# Backlog\n\n## Hito de-ops — De ops\n\n'
    + '- [ ] **pulir** [lite] — Pule. _Aceptación: queda pulido._ (service: api)\n')
  write(path.join(tree, 'done', 'pulir.md'), '- [x] **pulir** — Pule\n  acept: queda pulido.\n  fecha: 2026-11-27\n')
  git(tree, 'symbolic-ref', 'HEAD', 'refs/heads/otra')
  const offered = JSON.parse(run(['context', path.join(ops, 'planning'), '--json'], undefined,
    { CAUCE_OWNER: 'ana@example.com' }).stdout)
  assert.equal(offered.task && offered.task.slug, 'pulir', 'el done/ de un árbol sin montar no la cierra')
  git(tree, 'symbolic-ref', 'HEAD', 'refs/heads/tasks')
  // El árbol de verdad sigue abriendo la carpeta propia.
  withOwner('ana@example.com', () => {
    assert.doesNotThrow(() => execute('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/x.md')))
  })
})

// En sidecar el árbol es un worktree del repositorio de la instancia: uno de otro repositorio, aunque esté en `tasks`,
// no lo es.
test('en sidecar, el árbol tiene que ser un worktree del repositorio de la instancia', () => {
  const { root, ops } = instance('tree-sidecar-repo')
  const config = JSON.parse(fs.readFileSync(path.join(ops, 'ops.config.json'), 'utf8'))
  write(path.join(ops, 'ops.config.json'), JSON.stringify({ ...config, mode: 'sidecar' }))
  const git = (dir, ...args) => require('node:child_process').spawnSync('git',
    ['-C', dir, '-c', 'user.email=t@e', '-c', 'user.name=t', ...args], { encoding: 'utf8' })
  discard(path.join(root, 'acme-ops-tasks'))
  git(ops, 'init', '-q', '-b', 'main')
  git(ops, 'commit', '-q', '--allow-empty', '-m', 'inicio')
  const other = path.join(root, 'otro')
  git(root, 'init', '-q', '-b', 'main', other)
  git(other, 'commit', '-q', '--allow-empty', '-m', 'inicio')
  const check = () => run(['check', path.join(ops, 'planning')], undefined, { CAUCE_OWNER: 'ana@example.com' })
  const tree = path.join(root, 'acme-ops-tasks')
  const mount = (repo) => git(repo, 'worktree', 'add', '-q', '--orphan', '-b', 'tasks', tree)
  assert.equal(mount(other).status, 0)
  assert.match(check().stderr, /es de otro repositorio/)
  git(other, 'worktree', 'remove', '--force', path.join(root, 'acme-ops-tasks'))
  assert.equal(mount(ops).status, 0)
  assert.doesNotMatch(check().stderr, /no es el árbol de tareas/)
})

// La raíz `..` que siembra `init`; `mounted` deja montar el árbol con otro nombre para llegar a él por un enlace.
const sidecar = (tasks, label = `tree-sidecar-${tasks ? 'on' : 'off'}`, mounted = 'acme-ops-tasks') => {
  const made = instance(label, { tasks })
  const config = JSON.parse(fs.readFileSync(path.join(made.ops, 'ops.config.json'), 'utf8'))
  write(path.join(made.ops, 'ops.config.json'), JSON.stringify({ ...config, mode: 'sidecar',
    workspaceRoots: [{ name: 'app', path: '..' }] }))
  const git = (dir, ...args) => require('node:child_process').spawnSync('git',
    ['-C', dir, '-c', 'user.email=t@e', '-c', 'user.name=t', ...args], { encoding: 'utf8' })
  const tree = path.join(made.root, mounted)
  const kept = path.join(made.root, 'guardado')
  fs.renameSync(path.join(made.root, 'acme-ops-tasks'), kept)
  git(made.ops, 'init', '-q', '-b', 'main')
  git(made.ops, 'commit', '-q', '--allow-empty', '-m', 'inicio')
  assert.equal(git(made.ops, 'worktree', 'add', '-q', '--orphan', '-b', 'tasks', tree).status, 0)
  fs.cpSync(kept, tree, { recursive: true, filter: (from) => path.basename(from) !== '.git' })
  return made
}

// Caso 596: `init --mode sidecar` siembra la raíz `..`, que contiene el árbol montado al lado de la instancia; con eso
// los dos guards dejaban escribir el árbol entero, no sólo la carpeta propia.
test('en una sidecar de raíz .., el árbol sigue cerrado salvo la carpeta propia', () => {
  const { root, ops } = sidecar(true)
  const shell = (command) => ({ cwd: ops, tool_input: { command } })
  fs.symlinkSync(path.join(root, 'acme-ops-tasks', 'people'), path.join(root, 'atajo'))
  withOwner('ana@example.com', () => {
    assert.doesNotThrow(() => execute('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/x.md')))
    assert.doesNotThrow(() => execute('shell-boundary', shell('touch ../acme-ops-tasks/people/ana/y.md')))
    const others = ['people/beto/x.md', 'done/x.md', 'claims/h.md', 'teams/pagos/backlog/beto.h.md', '.gitignore']
    for (const file of others) {
      blocked('workspace-boundary', at(ops, `../acme-ops-tasks/${file}`), /dentro del árbol de tareas y fuera de tu/)
    }
    blocked('shell-boundary', shell('touch ../acme-ops-tasks/people/beto/x.md'), /fuera de tu carpeta/)
    blocked('shell-boundary', shell('rm ../acme-ops-tasks/.gitignore'), /fuera de tu carpeta/)
    // Un enlace dentro de la raíz que lleva al árbol no lo esquiva: se juzga dónde cae.
    blocked('workspace-boundary', at(ops, '../atajo/beto/x.md'), /fuera de tu carpeta/)
    // Lo que no es el árbol sigue siendo la raíz declarada.
    assert.doesNotThrow(() => execute('workspace-boundary', at(ops, '../producto/x.js')))
  })
  // Sin la clave, la carpeta al lado de la instancia es parte de la raíz `..`, como hoy.
  const off = sidecar(false)
  withOwner('ana@example.com', () => {
    assert.doesNotThrow(() => execute('workspace-boundary', at(off.ops, '../acme-ops-tasks/people/beto/x.md')))
  })
})

// Caso 626: `plan-first` tomaba el árbol por producto en una sidecar, porque cuelga de la raíz `..`, y con el WIP en
// IDLE frenaba la carpeta propia.
const said = (run, ops, file) => {
  const input = { cwd: ops, tool_input: { file_path: file, content: '- **x** — y\n' } }
  try { run(input) } catch (error) { return error.message }
  return ''
}
const group = (ops, file) => said((input) => executeAll(['pre-files'], input), ops, file)
const planFirstAlone = (ops, file) => said((input) => execute('plan-first', input), ops, file)
const PLAN_FIRST_BLOCK = /cambia el producto sin plan/
const OWN = '../acme-ops-tasks/people/ana/inbox/ideas/una-idea.md'

test('en una sidecar, el árbol no es producto para plan-first y el producto sí', () => {
  const { root, ops } = sidecar(true, 'tree-plan-sidecar')
  const tree = path.join(root, 'acme-ops-tasks')
  write(path.join(tree, 'people', 'beto', 'backlog', 'suyo.md'), '---\norder: 1\n---\n\n## Hito suyo — Suyo\n\n'
    + '- [ ] **pulir** [lite] — Pule. _Aceptación: queda pulido._ (service: api)\n')
  fs.mkdirSync(path.join(root, 'producto'))
  fs.symlinkSync(path.join(tree, 'people'), path.join(root, 'atajo'))
  fs.symlinkSync(path.join(root, 'producto'), path.join(tree, 'people', 'ana', 'al-producto'))
  withOwner('ana@example.com', () => {
    // La ausencia: el freno de plan-first ya no sale para la carpeta propia, que es todo lo que juzga el grupo.
    assert.equal(group(ops, OWN), '')
    assert.equal(group(ops, '../acme-ops-tasks/people/ana/human/cuenta.md'), '')
    // Lo ajeno del árbol lo sigue frenando el guard de límites, no plan-first.
    for (const file of ['../acme-ops-tasks/people/beto/x.md', '../acme-ops-tasks/done/x.md']) {
      assert.match(group(ops, file), /fuera de tu carpeta/)
      assert.equal(planFirstAlone(ops, file), '', file)
    }
    assert.match(group(ops, '../producto/x.js'), PLAN_FIRST_BLOCK)
    // Se exime sólo lo que se escribe en el árbol y termina en él: `atajo` entra desde la raíz y `al-producto` sale.
    assert.match(group(ops, '../atajo/ana/n.md'), PLAN_FIRST_BLOCK)
    assert.match(group(ops, '../acme-ops-tasks/people/ana/al-producto/y.js'), PLAN_FIRST_BLOCK)
    // El `..` se aplica después del enlace, como en el disco: esto escribe `<raíz>/z.js`, que es producto.
    assert.match(group(ops, '../acme-ops-tasks/people/ana/al-producto/../z.js'), PLAN_FIRST_BLOCK)
  })
  withOwner('beto@example.com', () => assert.equal(group(ops, '../acme-ops-tasks/people/beto/inbox/ideas/b.md'), ''))
})

test('el árbol entero enlazado se exime, y en embebido un enlace del árbol al producto no esquiva el plan', () => {
  const linked = sidecar(true, 'tree-plan-linked', 'real-tasks')
  fs.symlinkSync(path.join(linked.root, 'real-tasks'), path.join(linked.root, 'acme-ops-tasks'))
  withOwner('ana@example.com', () => {
    assert.equal(group(linked.ops, OWN), '')
    assert.equal(group(linked.ops, OWN.replace('acme-ops-tasks', 'real-tasks')), '')
  })
  const { root, ops } = instance('tree-plan-embedded')
  fs.symlinkSync(ops, path.join(root, 'acme-ops-tasks', 'people', 'ana', 'a-ops'))
  withOwner('ana@example.com', () => {
    assert.equal(group(ops, OWN), '')
    assert.match(group(ops, '../acme-ops-tasks/people/ana/a-ops/src/y.js'), PLAN_FIRST_BLOCK)
  })
})

test('sin la clave tasks, la carpeta <repo>-tasks de una sidecar sigue siendo producto', () => {
  const { ops } = sidecar(false, 'tree-plan-off')
  write(path.join(ops, 'planning', 'BACKLOG.md'), '# Backlog\n\n## Hito h — H\n\n'
    + '- [ ] **en-ops** [lite] — En ops. _Aceptación: anda._ (service: api)\n')
  withOwner('ana@example.com', () => assert.match(group(ops, OWN), PLAN_FIRST_BLOCK))
})

test('con la carpeta de trabajo detrás de un enlace, lo que sale del árbol al producto sigue frenando', () => {
  const sidecarBench = sidecar(true, 'tree-plan-alias-side')
  fs.mkdirSync(path.join(sidecarBench.root, 'producto'))
  const ana = path.join(sidecarBench.root, 'acme-ops-tasks', 'people', 'ana')
  fs.symlinkSync(path.join(sidecarBench.root, 'producto'), path.join(ana, 'al-producto'))
  const embedded = instance('tree-plan-alias-embedded')
  fs.symlinkSync(embedded.ops, path.join(embedded.root, 'acme-ops-tasks', 'people', 'ana', 'a-ops'))
  // Como `~/Code -> /data/Code`, o `/var -> /private/var` en macOS: la sesión entra por el alias.
  const alias = (root) => {
    const to = `${root}-alias`
    fs.symlinkSync(root, to)
    return path.join(to, 'acme-ops')
  }
  const [sidecarOps, embeddedOps] = [alias(sidecarBench.root), alias(embedded.root)]
  withOwner('ana@example.com', () => {
    assert.equal(group(sidecarOps, OWN), '')
    assert.match(group(sidecarOps, '../acme-ops-tasks/people/ana/al-producto/y.js'), PLAN_FIRST_BLOCK)
    assert.equal(group(embeddedOps, OWN), '')
    assert.match(group(embeddedOps, '../acme-ops-tasks/people/ana/a-ops/src/y.js'), PLAN_FIRST_BLOCK)
  })
})

test('lo que sale del árbol hacia una raíz declarada que es un enlace sigue frenando', () => {
  const linkedRoot = ({ root, ops }) => {
    const outside = path.join(`${root}-ext`, 'app')
    fs.mkdirSync(outside, { recursive: true })
    fs.symlinkSync(outside, path.join(root, 'app'))
    const config = JSON.parse(fs.readFileSync(path.join(ops, 'ops.config.json'), 'utf8'))
    write(path.join(ops, 'ops.config.json'), JSON.stringify({ ...config,
      workspaceRoots: [...config.workspaceRoots, { name: 'app2', path: '../app' }] }))
    const ana = path.join(root, 'acme-ops-tasks', 'people', 'ana')
    fs.symlinkSync(path.join(root, 'app'), path.join(ana, 'al-app'))
    fs.symlinkSync(outside, path.join(ana, 'al-app-real'))
    return ops
  }
  for (const ops of [linkedRoot(sidecar(true, 'tree-plan-rootlink')), linkedRoot(instance('tree-plan-rootlink-emb'))]) {
    withOwner('ana@example.com', () => {
      assert.equal(group(ops, OWN), '', ops)
      for (const file of ['../app/y.js', '../acme-ops-tasks/people/ana/al-app/y.js',
        '../acme-ops-tasks/people/ana/al-app-real/y.js']) {
        assert.match(group(ops, file), PLAN_FIRST_BLOCK, `${ops} ${file}`)
      }
    })
  }
})
