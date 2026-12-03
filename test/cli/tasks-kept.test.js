'use strict'

// Caso 621: lo que `ops tasks sync` retuvo —una ruta que llegó cambiada de otra máquina y no quedó así en disco— queda
// escrito por máquina, `--now` no la publica en ninguna vuelta siguiente, `ops context` la muestra y se resuelve con
// `--resolve` o sola cuando el disco queda igual a lo publicado. Dos máquinas de ana sobre el mismo remoto: con una
// sola, la versión que se pisa no existe.

const { run } = require('../support/environment')
const { WHO, git, ok, write, sync, commitAll, machines } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { TODAY } = require('../../engine/cli/io')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA1 = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const ANA2 = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r2' }
const OWN = 'people/ana/backlog/propio.md'
const line = (slug) => `- [ ] **${slug}** [lite] — Hace ${slug}. _Aceptación: anda._ (service: api)\n`
const milestone = (tasks) => `---\norder: 1\n---\n\n## Hito propio — propio\n\n${tasks.map(line).join('')}`
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const tip = (remote) => git(remote, 'show', `tasks:${OWN}`).stdout
const head = (remote) => git(remote, 'rev-parse', 'tasks').stdout.trim()

// La base común del 610 acotada a lo que este caso mira, y la ruta ya retenida en m1: m1 suma `local` sin publicar, m2
// suma `remoto` y lo publica, y m1 integra.
function retained(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  write(at.a, OWN, milestone(['sumar', 'restar']))
  commitAll(at.a, 'hitos')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, ANA2).status, 0)
  fs.appendFileSync(path.join(at.a, OWN), line('local'))
  fs.appendFileSync(path.join(at.b, OWN), line('remoto'))
  assert.equal(as(ANA2, at.two, ['tasks', 'sync', '--now', at.two]).status, 0)
  const first = sync(at.one, ANA1)
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stdout, /people\/ana\/backlog\/propio\.md \(modificada en esta máquina\)/)
  return { ...at, p1: path.join(at.one, 'planning') }
}

test('después de una ruta retenida, un segundo sync y un --now no la publican, y la punta de tasks conserva la '
  + 'versión de m2', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = retained(`kept-publish-${mode}`, mode)
    const again = sync(at.one, ANA1)
    assert.equal(again.status, 0, `${mode}: ${again.stderr}`)
    assert.match(again.stdout, new RegExp(`^ {4}${OWN} \\(modificada en esta máquina, desde ${TODAY()}\\)$`, 'm'),
      `${mode}: el segundo sync la sigue nombrando`)
    write(at.a, 'people/ana/notes/m1.md', 'nota\n')
    const published = as(ANA1, at.one, ['tasks', 'sync', '--now', at.one])
    assert.equal(published.status, 0, `${mode}: ${published.stderr}`)
    assert.match(published.stdout, new RegExp(`^ {4}${OWN} \\(llegó cambiada de otra máquina el ${TODAY()}: `
      + `juntala y corré ops tasks sync --resolve ${OWN}\\)$`, 'm'), mode)
    assert.match(tip(at.remote), /\*\*remoto\*\*/, `${mode}: la versión de m2 sigue en la punta`)
    assert.doesNotMatch(tip(at.remote), /\*\*local\*\*/, `${mode}: la de m1 no salió`)
    assert.equal(git(at.remote, 'show', 'tasks:people/ana/notes/m1.md').stdout, 'nota\n', `${mode}: lo demás sale`)
    assert.match(fs.readFileSync(path.join(at.a, OWN), 'utf8'), /\*\*local\*\*/, `${mode}: lo local sigue en disco`)
  }
})

test('context nombra la ruta retenida en un sync posterior, en texto y en --json', () => {
  const at = retained('kept-context')
  assert.equal(sync(at.one, ANA1).status, 0)
  const text = as(ANA1, at.one, ['context', at.p1])
  assert.equal(text.status, 0, text.stderr)
  assert.match(text.stdout, new RegExp(`^KEPT {3}${OWN} \\(modificada en esta máquina, desde ${TODAY()}\\): `
    + `juntala a mano y corré ops tasks sync --resolve ${OWN}$`, 'm'))
  const json = JSON.parse(as(ANA1, at.one, ['context', at.p1, '--json']).stdout)
  assert.deepEqual(json.kept.map((one) => [one.path, one.code, one.since]), [[OWN, 'modified', TODAY()]])
})

test('con el disco igual a lo publicado, la ruta sale del archivo y lo próximo que cambie se publica', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = retained(`kept-release-${mode}`, mode)
    // La persona toma la otra versión: el índice ya la tiene.
    ok(at.a, 'checkout', '--', OWN)
    const released = sync(at.one, ANA1)
    assert.equal(released.status, 0, `${mode}: ${released.stderr}`)
    assert.match(released.stdout, new RegExp(`^ {2}· ${OWN}: en disco quedó igual a lo publicado y deja de estar `
      + 'retenida$', 'm'), mode)
    assert.doesNotMatch(as(ANA1, at.one, ['context', at.p1]).stdout, /^KEPT/m, `${mode}: context ya no la nombra`)
    fs.appendFileSync(path.join(at.a, OWN), line('otra'))
    assert.equal(as(ANA1, at.one, ['tasks', 'sync', '--now', at.one]).status, 0, mode)
    assert.match(tip(at.remote), /\*\*remoto\*\*[\s\S]*\*\*otra\*\*/, `${mode}: salió sobre la versión de m2`)
  }
})

test('--resolve no mueve el bare, y después --now publica lo junto', () => {
  const at = retained('kept-resolve')
  fs.writeFileSync(path.join(at.a, OWN), milestone(['sumar', 'restar', 'remoto', 'local']))
  const before = head(at.remote)
  const resolved = as(ANA1, at.one, ['tasks', 'sync', '--resolve', OWN, at.one])
  assert.equal(resolved.status, 0, resolved.stderr)
  assert.match(resolved.stdout, new RegExp(`^✓ ${OWN} deja de estar retenida: sale con lo próximo que publiques `
    + '\\(ops tasks sync --now lo adelanta\\)$', 'm'))
  assert.equal(head(at.remote), before, '--resolve no publica')
  assert.doesNotMatch(as(ANA1, at.one, ['context', at.p1]).stdout, /^KEPT/m)
  const published = as(ANA1, at.one, ['tasks', 'sync', '--now', at.one])
  assert.equal(published.status, 0, published.stderr)
  assert.match(tip(at.remote), /\*\*remoto\*\*[\s\S]*\*\*local\*\*/, 'lo junto salió')
})

test('--resolve de una ruta que no está retenida se niega nombrando las que sí, y con --now es un error de uso', () => {
  const at = retained('kept-resolve-other')
  const other = as(ANA1, at.one, ['tasks', 'sync', '--resolve', 'people/ana/notes/x.md', at.one])
  assert.equal(other.status, 1, other.stdout)
  assert.match(other.stderr,
    new RegExp(`people/ana/notes/x\\.md no está retenida ni anotada en esta máquina; lo están: ${OWN}`))
  assert.equal(as(ANA1, at.one, ['tasks', 'sync', '--resolve', OWN, '--now', at.one]).status, 2)
  assert.equal(as(ANA1, at.one, ['tasks', 'sync', '--resolve', '', at.one]).status, 2)
  assert.match(as(ANA1, at.one, ['context', at.p1]).stdout, /^KEPT {3}people\/ana\/backlog\/propio\.md/m,
    'la negativa no la soltó')
})

test('un .cauce-sync-* apartado sale en context hasta que se borra', () => {
  const at = retained('kept-leftover')
  write(at.a, 'people/ana/notes/.cauce-sync-x', 'apartado\n')
  const shown = as(ANA1, at.one, ['context', at.p1]).stdout
  assert.match(shown,
    /^KEPT {3}people\/ana\/notes\/\.cauce-sync-x \(la apartó un sync que se cortó\): miralo y borralo a mano$/m)
  fs.rmSync(path.join(at.a, 'people/ana/notes/.cauce-sync-x'))
  assert.doesNotMatch(as(ANA1, at.one, ['context', at.p1]).stdout, /cauce-sync-x/)
})

test('lo que el índice perdió de stage sale en context con dónde quedó, hasta --resolve', () => {
  const at = machines('kept-staged', 'sidecar', { people: TEAM })
  write(at.b, 'people/ana/a1', 'desde m2\n')
  commitAll(at.b, 'm2')
  ok(at.b, 'push', '-q', 'origin', 'tasks')
  // En stage una versión que en disco ya no está: el sync la pisa en el índice, y el disco toma lo publicado.
  write(at.a, 'people/ana/a1', 'en stage\n')
  ok(at.a, 'add', 'people/ana/a1')
  write(at.a, 'people/ana/a1', 'base\n')
  const done = sync(at.one, ANA1)
  assert.equal(done.status, 0, done.stderr)
  const sha = (done.stdout.match(/people\/ana\/a1 estaba en stage .* git cat-file -p ([0-9a-f]+)/) || [])[1]
  assert.ok(sha, done.stdout)
  const p1 = path.join(at.one, 'planning')
  const second = sync(at.one, ANA1)
  assert.equal(second.status, 0, second.stderr)
  assert.match(second.stdout, new RegExp('^ {2}! estaban en stage y el índice tomó lo publicado; quedan anotadas y no '
    + 'frenan nada, así que --now publica lo que haya en disco:\n {4}people/ana/a1 \\(lo tuyo está en git cat-file -p '
    + `${sha}, desde ${TODAY()}\\)$`, 'm'))
  // Lo de stage se nombra con una sola palabra en sync, context y --resolve: «anotada», nunca «retenida».
  const shown = as(ANA1, at.one, ['context', p1]).stdout
  assert.match(shown, new RegExp('^KEPT {3}people/ana/a1 \\(anotada: estaba en stage y el índice tomó lo publicado, '
    + `desde ${TODAY()}\\): lo tuyo está en git cat-file -p ${sha}; cuando lo recuperes, ops tasks sync --resolve `
    + 'people/ana/a1$', 'm'))
  const resolved = as(ANA1, at.one, ['tasks', 'sync', '--resolve', 'people/ana/a1', at.one])
  assert.equal(resolved.status, 0, resolved.stderr)
  assert.equal(resolved.stdout, '✓ people/ana/a1 deja de estar anotada: lo de stage no frenaba nada\n')
  for (const text of [second.stdout, shown, resolved.stdout]) assert.doesNotMatch(text, /reten/)
  assert.doesNotMatch(as(ANA1, at.one, ['context', p1]).stdout, /^KEPT/m)
})

test('sin nada retenido, sync no escribe el archivo de estado y su salida es la de siempre', () => {
  const at = machines('kept-none', 'sidecar', { people: TEAM })
  const done = sync(at.one, ANA1)
  assert.equal(done.stdout.trim(), '✓ el árbol de tareas ya estaba al día')
  const file = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.kept').stdout.trim()
  assert.equal(fs.existsSync(file), false)
})

test('sin la clave tasks, --resolve se niega como el resto de ops tasks y context no trae kept', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = machines(`kept-off-${mode}`, mode, { people: TEAM })
    const file = path.join(at.two, 'ops.config.json')
    const { tasks, ...rest } = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.ok(tasks)
    fs.writeFileSync(file, JSON.stringify(rest, null, 2))
    commitAll(at.two, 'sin tasks')
    const refused = as(ANA2, at.two, ['tasks', 'sync', '--resolve', OWN, at.two])
    assert.equal(refused.status, 1, `${mode}: ${refused.stdout}`)
    assert.match(refused.stderr, /el modo de tareas no está prendido: falta la clave tasks/, mode)
    const json = JSON.parse(as(ANA2, at.two, ['context', path.join(at.two, 'planning'), '--json']).stdout)
    assert.equal(Object.hasOwn(json, 'kept'), false, mode)
    assert.doesNotMatch(as(ANA2, at.two, ['context', path.join(at.two, 'planning')]).stdout, /^KEPT/m, mode)
  }
})

test('una ruta que vuelve a llegar cambiada conserva la fecha de la primera retención', () => {
  const at = retained('kept-since')
  const file = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.kept').stdout.trim()
  const state = JSON.parse(fs.readFileSync(file, 'utf8'))
  state.kept[OWN].since = '2026-01-02'
  fs.writeFileSync(file, JSON.stringify(state))
  fs.appendFileSync(path.join(at.b, OWN), line('tercera'))
  assert.equal(as(ANA2, at.two, ['tasks', 'sync', '--now', at.two]).status, 0)
  const again = sync(at.one, ANA1)
  assert.match(again.stdout, new RegExp(`^ {4}${OWN} \\(modificada en esta máquina\\)$`, 'm'), 'esta vuelta la trajo')
  assert.match(as(ANA1, at.one, ['context', at.p1]).stdout,
    /^KEPT {3}people\/ana\/backlog\/propio\.md \(modificada en esta máquina, desde 2026-01-02\)/m)
})

test('un archivo de estado que no se puede leer frena sync y --now, y context lo dice', () => {
  const at = retained('kept-broken')
  const file = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.kept').stdout.trim()
  fs.writeFileSync(file, '{ roto')
  const before = head(at.remote)
  for (const args of [['tasks', 'sync', at.one], ['tasks', 'sync', '--now', at.one]]) {
    const refused = as(ANA1, at.one, args)
    assert.equal(refused.status, 1, `${args.join(' ')}: ${refused.stdout}`)
    assert.match(refused.stderr, /no se puede leer .*cauce-sync\.kept \(no es el JSON que escribe sync\)/)
  }
  assert.equal(head(at.remote), before, 'no se publicó nada')
  assert.match(as(ANA1, at.one, ['context', at.p1]).stdout, /^KEPT {3}no se puede leer .*cauce-sync\.kept/m)
})

test('un commit a mano sobre una ruta retenida no la libera, y --now no lo empuja', () => {
  const at = retained('kept-commit')
  ok(at.a, 'add', OWN)
  ok(at.a, 'commit', '-q', '-m', 'a mano')
  const again = sync(at.one, ANA1)
  assert.equal(again.status, 0, again.stderr)
  assert.doesNotMatch(again.stdout, /deja de estar retenida/, 'HEAD no es lo publicado')
  assert.match(as(ANA1, at.one, ['context', at.p1]).stdout, /^KEPT {3}people\/ana\/backlog\/propio\.md/m)
  const before = head(at.remote)
  const refused = as(ANA1, at.one, ['tasks', 'sync', '--now', at.one])
  assert.equal(refused.status, 1, refused.stdout)
  const sha = git(at.a, 'rev-parse', '--short=8', 'HEAD').stdout.trim()
  assert.ok(refused.stderr.includes(`el commit ${sha} («a mano» de t) trae `
    + `${OWN} (llegó cambiada de otra máquina el ${TODAY()} y este commit la toca. Hay tres salidas: tomar la de la `
    + `otra máquina (git checkout origin/tasks -- ${OWN}, y commitearlo); juntarlas, commitearlas y correr ops tasks `
    + `sync --resolve ${OWN}; o deshacer el commit. Mientras tanto no se publica nada de lo propio, tampoco claim ni `
    + 'done). Para salir sin perder nada: git -C '), refused.stderr)
  assert.equal(head(at.remote), before, 'la punta no se movió')
  assert.match(tip(at.remote), /\*\*remoto\*\*/)
  // La primera salida, tal como la dice el freno: con eso alcanza, sin --resolve.
  ok(at.a, 'checkout', 'origin/tasks', '--', OWN)
  ok(at.a, 'commit', '-q', '-m', 'tomo la de m2')
  const taken = as(ANA1, at.one, ['tasks', 'sync', '--now', at.one])
  assert.equal(taken.status, 0, taken.stderr)
  assert.match(tip(at.remote), /\*\*remoto\*\*/)
  assert.doesNotMatch(tip(at.remote), /\*\*local\*\*/)
})

test('lo que cuelga de una ruta retenida, o la contiene, tampoco se publica', () => {
  const at = machines('kept-below', 'sidecar', { people: TEAM })
  write(at.a, 'people/ana/notes/d/x.md', 'x\n')
  commitAll(at.a, 'd')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.two, ANA2).status, 0)
  write(at.a, 'people/ana/notes/d/x.md', 'x local\n')
  // En m2 la carpeta pasa a ser un archivo: en m1 queda la carpeta, retenida.
  ok(at.b, 'rm', '-rq', 'people/ana/notes/d')
  write(at.b, 'people/ana/notes/d', 'ahora archivo\n')
  commitAll(at.b, 'archivo')
  ok(at.b, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.one, ANA1).status, 0)
  write(at.a, 'people/ana/notes/d/nuevo.md', 'nuevo\n')
  write(at.a, 'people/ana/notes/otra.md', 'sale\n')
  const done = as(ANA1, at.one, ['tasks', 'sync', '--now', at.one])
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /^ {4}people\/ana\/notes\/d\/nuevo\.md \(está debajo o encima de people\/ana\/notes\/d, /m)
  assert.equal(git(at.remote, 'show', 'tasks:people/ana/notes/d').stdout, 'ahora archivo\n', 'el archivo de m2 sigue')
  assert.equal(git(at.remote, 'show', 'tasks:people/ana/notes/otra.md').stdout, 'sale\n', 'lo demás sale')
})

test('--resolve con una ruta absoluta a través de un symlink al árbol la resuelve; una de afuera se dice', () => {
  const at = retained('kept-link')
  const link = path.join(at.root, 'enlace')
  fs.symlinkSync(at.a, link)
  const resolved = as(ANA1, at.one, ['tasks', 'sync', '--resolve', path.join(link, OWN), at.one])
  assert.equal(resolved.status, 0, resolved.stderr)
  assert.match(resolved.stdout, new RegExp(`^✓ ${OWN} deja de estar retenida`, 'm'))
  const outside = as(ANA1, at.one, ['tasks', 'sync', '--resolve', path.join(at.root, 'x.md'), at.one])
  assert.equal(outside.status, 1, outside.stdout)
  assert.match(outside.stderr, /x\.md no está dentro del árbol de tareas \(/)
})

test('una entrada del estado que no es la que escribe sync frena igual que un archivo roto', () => {
  const at = retained('kept-entry')
  const file = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.kept').stdout.trim()
  for (const broken of [{ kept: { x: null }, staged: {} }, { kept: {}, staged: { y: { since: '2026-11-29' } } }]) {
    fs.writeFileSync(file, JSON.stringify(broken))
    const refused = sync(at.one, ANA1)
    assert.equal(refused.status, 1, refused.stdout)
    assert.match(refused.stderr, /cauce-sync\.kept \(la entrada (x|y) no es la que escribe sync\)/)
    assert.match(as(ANA1, at.one, ['context', at.p1]).stdout, /^KEPT {3}no se puede leer /m)
  }
})

test('sin red, lo retenido tampoco entra al commit que queda local, y al volver la red no sale', () => {
  const at = retained('kept-offline')
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  const away = `${at.remote}.lejos`
  fs.renameSync(at.remote, away)
  const offline = as(ANA1, at.one, ['tasks', 'sync', '--now', at.one])
  assert.notEqual(offline.status, 0, offline.stdout)
  assert.match(offline.stderr, /sin red/)
  assert.doesNotMatch(git(at.a, 'show', `HEAD:${OWN}`).stdout, /\*\*local\*\*/, 'el commit local no la lleva')
  assert.match(as(ANA1, at.one, ['context', at.p1]).stdout, /^KEPT {3}people\/ana\/backlog\/propio\.md/m)
  fs.renameSync(away, at.remote)
  assert.equal(as(ANA1, at.one, ['tasks', 'sync', '--now', at.one]).status, 0)
  assert.match(tip(at.remote), /\*\*remoto\*\*/)
  assert.doesNotMatch(tip(at.remote), /\*\*local\*\*/)
  assert.equal(git(at.remote, 'show', 'tasks:people/ana/notes/m1.md').stdout, 'nota\n')
})

test('holder frena la ruta retenida, lo que cuelga de ella y lo que la contiene, y nada más', () => {
  const K = require('../../engine/cli/tasks-kept')
  const retainedOnes = new Map([['a/b', { path: 'a/b', since: '2026-11-29' }]])
  assert.equal(K.holder(retainedOnes, 'a/b').path, 'a/b')
  assert.match(K.holder(retainedOnes, 'a/b/c').why, /^está debajo o encima de a\/b, que llegó cambiada/)
  assert.equal(K.holder(retainedOnes, 'a').path, 'a/b')
  assert.equal(K.holder(retainedOnes, 'a/bc'), null)
  assert.equal(K.holder(retainedOnes, 'a/c'), null)
})
