'use strict'

// Caso 598: `publishOwn` y `ops tasks sync --now` publican lo propio del árbol de tareas con las comprobaciones que
// los guards de commit y push no ven. Banco de dos máquinas fuera del temporal (`tasks-bench.js`); la tabla de qué es
// propio, fila por fila, en `test/planning/publishable.test.js`.

const { run, discard } = require('../support/environment')
const { fakeCommand, fakeSecrets } = require('../support/fakes')
const { WHO, git, ok, rev, status, write, commitAll, machines, publish } = require('../support/tasks-bench')
const { spawnSync } = require('node:child_process')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { publishOwn } = require('../../engine/cli/tasks-publish')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }
const ANA = { CAUCE_OWNER: 'ana@example.com' }
const bench = (label, mode) => machines(label, mode, { people: TEAM })
const now = (ops, who = ANA, extra = {}) => run(['tasks', 'sync', '--now', ops], ops, { ...WHO, ...who, ...extra })
const subjects = (remote) => git(remote, 'log', '--format=%s', 'tasks').stdout.trim().split('\n')
const shown = (dir, ref, rel) => git(dir, 'show', `${ref}:${rel}`)
const milestone = (slug, task) => `---\norder: 10\n---\n\n## Hito ${slug} — ${slug}\n\n`
  + `- [ ] **${task}** [lite] — Hace. _Aceptación: anda._ (service: api)\n`
const entry = (slug, owner, extra = '') => `- [x] **${slug}** — ${slug}\n  acept: anda.\n  fecha: 2026-11-27\n`
  + '  lane: express\n  done: hecho\n  qa: se miró\n  tests: n/a — prueba sin repositorio\n'
  + `  commit: n/a — prueba sin repositorio\n  owner: ${owner}\n${extra}`
const claim = (owner, id = 'beto.cobros') => `---\nmilestone: ${id}\nowner: ${owner}\nstarted: 2026-11-27\n`
  + 'machine: m1\n---\n'

// `publishOwn` corre en este proceso: lee la identidad y la de git del entorno, como el CLI.
function as(who, fn) {
  const names = Object.keys({ ...WHO, ...who })
  Object.assign(process.env, WHO, who)
  try { return fn() } finally { for (const name of names) delete process.env[name] }
}

test('--now publica lo propio y lista lo ajeno, sin hooks ni rastro de push, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`tasks-publish-own-${mode}`, mode)
    const hooks = path.join(at.root, 'hooks')
    const log = path.join(at.root, 'hooks.log')
    for (const name of ['pre-commit', 'commit-msg', 'post-commit', 'pre-push']) {
      // Un hook que sólo anota su nombre: lo que se mide es que ninguno corra.
      fakeCommand(hooks, name, `#!/bin/sh\necho ${name} >> ${log}\n`)
    }
    ok(at.one, 'config', 'core.hooksPath', hooks)
    ok(at.a, 'config', 'core.hooksPath', hooks)
    write(at.a, 'people/ana/notes/m1.md', 'dos\n')
    write(at.a, 'people/ana/notes/m2.md', 'nueva\n')
    write(at.a, 'people/beto/b1', 'tocado en la máquina de ana\n')
    const done = now(at.one)
    assert.equal(done.status, 0, `${mode}: ${done.stderr}`)
    assert.match(done.stdout, /✓ publicado en el árbol de tareas: [0-9a-f]{8}, 2 ruta\(s\)/, mode)
    assert.match(done.stdout, /people\/beto\/b1 \(es de beto: no se publica desde esta máquina\)/, mode)
    assert.equal(subjects(at.remote)[0], 'publish ana: 2 notes', mode)
    assert.equal(shown(at.remote, 'tasks', 'people/ana/notes/m2.md').stdout, 'nueva\n', mode)
    assert.equal(shown(at.remote, 'tasks', 'people/beto/b1').stdout, 'base\n', `${mode}: lo ajeno no salió`)
    assert.equal(fs.existsSync(log), false, `${mode}: no corrió ningún hook`)
    assert.equal(fs.existsSync(path.join(at.one, 'planning', '.push-log')), false, `${mode}: sync no deja rastro`)
    assert.deepEqual(status(at.a), [' M people/beto/b1'], `${mode}: el índice quedó con lo publicado`)
    assert.match(now(at.one).stdout, /no había nada propio que publicar/, mode)
  }
})

test('con commit.gpgsign el commit sale firmado; si la firma falla, no se empuja nada', () => {
  const at = bench('tasks-publish-sign')
  const bin = path.join(at.root, 'bin')
  const called = path.join(at.root, 'gpg.log')
  // Un gpg que firma sin claves y anota que lo llamaron: se mide que `commit-tree` lo pida, no la criptografía.
  const signs = fakeCommand(bin, 'gpg-firma', `#!/bin/sh\ncat >/dev/null\necho llamado >> ${called}\n`
    + 'echo "[GNUPG:] SIG_CREATED D 1 8 00 0 0 0" >&2\n'
    + "printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nfalsa\\n-----END PGP SIGNATURE-----\\n'\n")
  // Uno que falla siempre: sin firma no se publica.
  const fails = fakeCommand(bin, 'gpg-falla', '#!/bin/sh\nexit 1\n')
  ok(at.one, 'config', 'commit.gpgsign', 'true')
  ok(at.one, 'config', 'gpg.program', fails)
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const head = rev(at.a, 'HEAD')
  const refused = now(at.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /no se pudo hacer el commit firmado \(commit\.gpgsign\).*no se publicó nada/)
  assert.equal(rev(at.a, 'HEAD'), head, 'la rama no se movió')
  assert.deepEqual(subjects(at.remote), ['seed', 'tasks: init'])
  ok(at.one, 'config', 'gpg.program', signs)
  assert.equal(now(at.one).status, 0)
  assert.equal(fs.readFileSync(called, 'utf8'), 'llamado\n')
  assert.match(git(at.remote, 'cat-file', 'commit', 'tasks').stdout, /^gpgsig -----BEGIN PGP SIGNATURE-----/m)
})

test('si la otra máquina empuja entre el fetch y el push, vuelve a integrar y el segundo intento entra', () => {
  const at = bench('tasks-publish-race')
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  let pushes = 0
  const result = as(ANA, () => publishOwn(at.one, { beforePush: () => {
    pushes += 1
    if (pushes === 1) publish(at.b, { 'people/beto/notes/m2.md': 'de beto\n' }, [])
  } }))
  assert.equal(result.outcome, 'published', result.reason)
  assert.equal(result.attempts, 2)
  assert.deepEqual(subjects(at.remote).slice(0, 2), ['publish ana: 1 note', 'de la otra máquina'])
  assert.equal(fs.readFileSync(path.join(at.a, 'people/beto/notes/m2.md'), 'utf8'), 'de beto\n')
  assert.deepEqual(status(at.a), [])
})

test('un slug que ya existe en el árbol deja su hito sin publicar y publica el resto', () => {
  const at = bench('tasks-publish-slug')
  // Lo roto de otra persona no frena lo propio: su hito sin aceptación queda en el árbol.
  publish(at.b, { 'people/beto/backlog/cobros.md': milestone('cobros', 'cobrar'),
    'people/beto/backlog/roto.md': milestone('roto', 'romper').replace(' _Aceptación: anda._', '') }, [])
  write(at.a, 'people/ana/backlog/pagos.md', milestone('pagos', 'cobrar'))
  write(at.a, 'people/ana/backlog/otro.md', milestone('otro', 'facturar'))
  write(at.a, 'people/ana/backlog/sin-aceptar.md', milestone('sin-aceptar', 'quebrar')
    .replace(' _Aceptación: anda._', ''))
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /^ {4}people\/ana\/backlog\/pagos\.md \(.* — BACKLOG cobrar: repetida en la cola/m)
  assert.equal(subjects(at.remote)[0], 'publish ana: 1 milestone, 1 note')
  assert.equal(shown(at.remote, 'tasks', 'people/ana/backlog/pagos.md').status, 128, 'el hito repetido no salió')
  assert.match(done.stdout, /^ {4}people\/ana\/backlog\/sin-aceptar\.md \(.* — BACKLOG quebrar: /m)
  assert.equal(shown(at.remote, 'tasks', 'people/ana/backlog/sin-aceptar.md').status, 128,
    'lo que falla check no salió')
  assert.equal(shown(at.remote, 'tasks', 'people/ana/backlog/otro.md').status, 0)
})

test('lo propio que llegó de otra máquina y también cambió acá no sale: queda la versión local y se dice', () => {
  const at = bench('tasks-publish-arrived')
  publish(at.b, { 'people/ana/notes/m1.md': 'desde la otra máquina\n' }, [])
  write(at.a, 'people/ana/notes/m1.md', 'desde esta\n')
  write(at.a, 'people/ana/notes/m2.md', 'nueva\n')
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /people\/ana\/notes\/m1\.md \(llegó de otra máquina y también cambió acá/)
  assert.equal(shown(at.remote, 'tasks', 'people/ana/notes/m1.md').stdout, 'desde la otra máquina\n')
  assert.equal(fs.readFileSync(path.join(at.a, 'people/ana/notes/m1.md'), 'utf8'), 'desde esta\n')
  assert.equal(subjects(at.remote)[0], 'publish ana: 1 note')
})

test('un token conocido en una entrada de done/ la deja fuera del commit y dice cómo escribir el ejemplo', () => {
  const at = bench('tasks-publish-secret')
  const [token] = fakeSecrets().github
  write(at.a, 'done/cobrar.md', entry('cobrar', 'ana').replace('done: hecho', `done: hecho con ${token}`))
  write(at.a, 'done/pagar.md', entry('pagar', 'ana'))
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /done\/cobrar\.md \(done\/cobrar\.md:5: tiene lo que parece un token de GitHub; /)
  assert.match(done.stdout, /escribila con relleno \(ghp_xxxx…\); no hay marca que lo exima\)/)
  assert.ok(!done.stdout.includes(token), 'sin el valor')
  assert.equal(shown(at.remote, 'tasks', 'done/cobrar.md').status, 128)
  assert.equal(shown(at.remote, 'tasks', 'done/pagar.md').status, 0)
  assert.equal(subjects(at.remote)[0], 'publish ana: 1 done')
})

test('lo que cambia en disco después de las comprobaciones no sale: se publica lo que se juzgó', () => {
  const at = bench('tasks-publish-raced')
  const [token] = fakeSecrets().github
  write(at.a, 'people/ana/notes/m1.md', 'limpia\n')
  write(at.a, 'people/ana/notes/m2.md', 'otra\n')
  const result = as(ANA, () => publishOwn(at.one, { beforeCommit: () => {
    write(at.a, 'people/ana/notes/m1.md', `con ${token}\n`)
  } }))
  assert.equal(result.outcome, 'published', result.reason)
  assert.deepEqual(result.left.map((one) => [one.path, one.code]), [['people/ana/notes/m1.md', 'raced']])
  assert.equal(shown(at.remote, 'tasks', 'people/ana/notes/m1.md').status, 128)
  assert.equal(shown(at.remote, 'tasks', 'people/ana/notes/m2.md').stdout, 'otra\n')
})

test('sin red, con atomic la rama vuelve a su commit y lo pendiente sigue en disco; sin atomic queda local', () => {
  const at = bench('tasks-publish-offline')
  const away = `${at.remote}-fuera`
  write(at.a, 'claims/beto.cobros.md', claim('ana'))
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const head = rev(at.a, 'HEAD')
  fs.renameSync(at.remote, away)
  try {
    const atomic = as(ANA, () => publishOwn(at.one, { atomic: ['claims/beto.cobros.md'], reason: 'claim' }))
    assert.equal(atomic.outcome, 'offline', atomic.reason)
    assert.equal(atomic.commit, null)
    assert.equal(rev(at.a, 'HEAD'), head, 'la rama volvió')
    assert.deepEqual(status(at.a), ['?? claims/', '?? people/ana/notes/'])
    const loose = as(ANA, () => publishOwn(at.one))
    assert.equal(loose.outcome, 'offline')
    assert.equal(rev(at.a, 'HEAD^'), head, 'el commit quedó local')
    assert.equal(rev(at.a, 'HEAD'), loose.commit)
    assert.deepEqual(status(at.a), [])
  } finally { fs.renameSync(away, at.remote) }
  const later = now(at.one)
  assert.equal(later.status, 0, later.stderr)
  assert.match(later.stdout, /publicados 1 commit\(s\) que habían quedado locales/)
  assert.equal(rev(at.remote, 'tasks'), rev(at.a, 'HEAD'))
})

test('con el reclamo del hito publicado antes por otra persona, el resultado es lost con su nombre', () => {
  const at = bench('tasks-publish-lost')
  publish(at.b, { 'claims/beto.cobros.md': claim('beto') }, [])
  write(at.a, 'claims/beto.cobros.md', claim('ana'))
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const head = rev(at.a, 'HEAD')
  const result = as(ANA, () => publishOwn(at.one, { atomic: ['claims/beto.cobros.md'], reason: 'claim' }))
  assert.equal(result.outcome, 'lost')
  assert.equal(result.to, 'beto')
  assert.equal(shown(at.a, 'HEAD', 'claims/beto.cobros.md').stdout, claim('beto'))
  assert.notEqual(rev(at.a, 'HEAD'), head, 'integró lo de beto')
  assert.equal(rev(at.a, 'HEAD'), rev(at.remote, 'tasks'), 'y no publicó nada propio')
  assert.equal(fs.readFileSync(path.join(at.a, 'claims/beto.cobros.md'), 'utf8'), claim('ana'),
    'deshacerlo es de claim')
})

test('cada reason da su mensaje, y crear y borrar el reclamo propio sale; el de otra persona no', () => {
  const at = bench('tasks-publish-reasons')
  write(at.a, 'claims/beto.cobros.md', claim('ana'))
  write(at.a, 'claims/beto.otro.md', claim('beto', 'beto.otro'))
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const claimed = as(ANA, () => publishOwn(at.one, { atomic: ['claims/beto.cobros.md'], reason: 'claim' }))
  assert.equal(claimed.outcome, 'published', claimed.reason)
  assert.equal(subjects(at.remote)[0], 'claim beto.cobros (ana)')
  assert.deepEqual(claimed.sent, ['claims/beto.cobros.md', 'people/ana/notes/m1.md'])
  assert.deepEqual(claimed.left.map((one) => [one.path, one.code]), [['claims/beto.otro.md', 'foreign']])
  fs.rmSync(path.join(at.a, 'claims/beto.cobros.md'))
  assert.equal(as(ANA, () => publishOwn(at.one, { reason: 'waits' })).outcome, 'published')
  assert.equal(subjects(at.remote)[0], 'publish ana: 1 claim (someone waits)')
  assert.equal(shown(at.remote, 'tasks', 'claims/beto.cobros.md').status, 128, 'soltarlo salió')
  write(at.a, 'people/ana/notes/m1.md', 'tres\n')
  assert.equal(as(ANA, () => publishOwn(at.one, { reason: 'now' })).outcome, 'published')
  assert.equal(subjects(at.remote)[0], 'publish ana: 1 note')
  assert.throws(() => publishOwn(at.one, { reason: 'otra' }), /reason otra no es claim, waits, now/)
})

test('la entrada de done/ de quien revisa sale con owner de quien tiene el hito; con otro owner, no', () => {
  const at = bench('tasks-publish-reviewer')
  // La reserva de beto en Review es lo que habilita el cierre de quien revisa (caso 601).
  publish(at.b, { 'people/beto/backlog/cobros.md': milestone('cobros', 'cobrar'),
    'people/beto/claims/cobrar.md': '---\ntask: cobrar\nowner: beto\nrunner: b1\nstarted: 2026-11-27\n'
      + 'phase: review\n---\n' }, [])
  write(at.a, 'done/cobrar.md', entry('cobrar', 'beto', '  reviewer: ana\n'))
  write(at.a, 'done/pagar.md', entry('pagar', 'beto', '  reviewer: ana\n'))
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.equal(shown(at.remote, 'tasks', 'done/cobrar.md').status, 0)
  assert.match(done.stdout, /done\/pagar\.md \(es de beto: no se publica desde esta máquina\)/)
})

// Caso 625, decisión 3: lo aplica `publishable`, así que `sync` y el guard contestan igual.
test('sync no publica un hito nuevo de ana en un equipo ajeno, lo dice, y sí su entrada en el inbox de él', () => {
  const at = bench('tasks-publish-other-team')
  write(at.a, 'teams/otro/backlog/ana.h.md', milestone('ana.h', 'hacer'))
  write(at.a, 'teams/otro/inbox/ideas/ana.x.md', '- **cobrar en cuotas** — Lo piden en pagos.\n')
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /teams\/otro\/backlog\/ana\.h\.md \(un hito nuevo se crea en un equipo tuyo/)
  assert.notEqual(shown(at.remote, 'tasks', 'teams/otro/backlog/ana.h.md').status, 0, 'el hito no salió')
  assert.equal(shown(at.remote, 'tasks', 'teams/otro/inbox/ideas/ana.x.md').status, 0, 'el inbox salió')
})

test('una clave relativa al mismo repositorio pasa; otra ruta se niega nombrando las dos URL y ramas', () => {
  const at = bench('tasks-publish-key')
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, repo: '../../ops.git' } }, null, 2))
  commitAll(at.one, 'la clave relativa')
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const passed = now(at.one)
  assert.equal(passed.status, 0, passed.stderr)
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, repo: '../otro.git' } }, null, 2))
  commitAll(at.one, 'otra clave')
  write(at.a, 'people/ana/notes/m1.md', 'tres\n')
  const refused = now(at.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, new RegExp(`el origin del árbol \\(${at.remote}, rama tasks\\) no es el de la clave `
    + 'tasks '
    + `\\(${path.join(at.root, 'm1', 'otro.git')}, rama tasks\\)`))
})

test('sin la clave tasks --now se niega como el resto de ops tasks, e init no acepta --now', () => {
  const at = bench('tasks-publish-off')
  const file = path.join(at.one, 'ops.config.json')
  const { tasks, ...rest } = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.ok(tasks)
  fs.writeFileSync(file, JSON.stringify(rest, null, 2))
  const off = now(at.one)
  assert.equal(off.status, 1)
  assert.match(off.stderr, /ops tasks sync --now: el modo de tareas no está prendido/)
  assert.equal(run(['tasks', 'init', '--now', at.one], at.one, WHO).status, 2)
})

test('un commit local que trae lo ajeno o un secreto no se empuja, y se dice cuál y qué ruta; uno propio sale', () => {
  const at = bench('tasks-publish-handmade')
  const [token] = fakeSecrets().github
  write(at.a, 'people/beto/b1', 'pisado a mano\n')
  write(at.a, 'people/ana/token.md', `${token}\n`)
  ok(at.a, 'add', 'people/beto/b1', 'people/ana/token.md')
  ok(at.a, 'commit', '-q', '-m', 'a mano')
  const head = rev(at.a, 'HEAD')
  const refused = now(at.one)
  assert.equal(refused.status, 1)
  const commit = `el commit ${head.slice(0, 8)} \\(«a mano» de t\\)`
  assert.match(refused.stderr, new RegExp(`${commit} trae people/beto/b1 \\(es de beto`))
  assert.match(refused.stderr, /trae people\/ana\/token\.md \(línea 1: tiene lo que parece un token de GitHub\)/)
  assert.ok(!refused.stderr.includes(token), 'sin el valor')
  assert.deepEqual(subjects(at.remote), ['seed', 'tasks: init'], 'no se empujó nada')
  ok(at.a, 'reset', '-q', '--hard', 'HEAD~1')
  write(at.a, 'people/ana/notes/m1.md', 'a mano\n')
  commitAll(at.a, 'propio a mano')
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /publicados 1 commit\(s\) que habían quedado locales/)
  assert.equal(subjects(at.remote)[0], 'propio a mano')
})

// Caso 629: la negativa nombra el commit —de quién y con qué asunto— y la salida, y esa salida no pierde nada.
test('sync --now con un commit ajeno delante nombra el commit y el reset que lo deshace, sin perder archivos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`tasks-publish-way-${mode}`, mode)
    // Dos commits delante, el que frena primero: la base es la de antes de él, no `HEAD^`.
    write(at.a, 'people/beto/notes/ajeno.md', 'de beto\n')
    ok(at.a, 'add', '--', 'people/beto/notes/ajeno.md')
    ok(at.a, 'commit', '-q', '-m', 'a mano: ajeno')
    write(at.a, 'people/ana/notes/antes.md', 'commiteado\n')
    ok(at.a, 'add', '--', 'people/ana/notes/antes.md')
    ok(at.a, 'commit', '-q', '-m', 'a mano: propio')
    write(at.a, 'people/ana/notes/hoy.md', 'propio\n')
    const refused = now(at.one)
    assert.equal(refused.status, 1, mode)
    const head = rev(at.a, 'HEAD~1').slice(0, 8)
    const named = `el commit ${head} \\(«a mano: ajeno» de t\\) trae people/beto/notes/ajeno\\.md`
    assert.match(refused.stderr, new RegExp(named))
    const way = refused.stderr.match(/Para salir sin perder nada: git -C (\S+) reset --soft ([0-9a-f]{8}) deshace/)
    assert.ok(way, refused.stderr)
    assert.equal(fs.realpathSync(way[1]), fs.realpathSync(at.a))
    ok(way[1], 'reset', '--soft', way[2])
    const done = now(at.one)
    assert.equal(done.status, 0, done.stderr)
    assert.equal(shown(at.remote, 'tasks', 'people/ana/notes/hoy.md').stdout, 'propio\n', 'lo propio salió')
    assert.equal(shown(at.remote, 'tasks', 'people/ana/notes/antes.md').stdout, 'commiteado\n', 'también lo commiteado')
    assert.notEqual(shown(at.remote, 'tasks', 'people/beto/notes/ajeno.md').status, 0, 'lo ajeno no salió')
    const kept = fs.readFileSync(path.join(at.a, 'people/beto/notes/ajeno.md'), 'utf8')
    assert.equal(kept, 'de beto\n', 'y sigue en disco')
  }
})

test('un commit local cuya ruta falla check no se empuja, y si cambió en disco después tampoco si no sale', () => {
  const at = bench('tasks-publish-handmade-check')
  write(at.a, 'people/ana/backlog/roto.md', milestone('roto', 'romper').replace(' _Aceptación: anda._', ''))
  commitAll(at.a, 'hito sin aceptación')
  const refused = now(at.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /el commit [0-9a-f]{8} \(«[^»]+» de t\) trae people\/ana\/backlog\/roto\.md \(.*romper/)
  // Cambiado después en disco, y también roto: lo del commit no se juzgó y lo del disco no sale.
  write(at.a, 'people/ana/backlog/roto.md', milestone('roto', 'quebrar').replace(' _Aceptación: anda._', ''))
  const again = now(at.one)
  assert.equal(again.status, 1)
  assert.match(again.stderr, /trae people\/ana\/backlog\/roto\.md \(un commit local la cambió y en disco ya no está/)
  assert.deepEqual(subjects(at.remote), ['seed', 'tasks: init'])
})

test('una carpeta propia reemplazada por un symlink a otro lado no publica lo de afuera', () => {
  const at = bench('tasks-publish-symlink')
  const outside = path.join(at.root, 'afuera')
  write(outside, 'a1', 'de afuera\n')
  discard(path.join(at.a, 'people', 'ana'))
  fs.symlinkSync(outside, path.join(at.a, 'people', 'ana'))
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /people\/ana\/a1 \(people\/ana es un symlink: sync no publica lo que hay debajo\)/)
  assert.equal(shown(at.remote, 'tasks', 'people/ana/a1').stdout, 'base\n')
  assert.deepEqual(subjects(at.remote), ['seed', 'tasks: init'])
})

test('con dos pushurl en el origin del árbol, cada uno tiene que ser el de la clave', () => {
  const at = bench('tasks-publish-pushurls')
  const other = path.join(at.root, 'otro.git')
  ok(at.root, 'init', '-q', '--bare', '-b', 'main', other)
  ok(at.a, 'config', '--add', 'remote.origin.pushurl', at.remote)
  ok(at.a, 'config', '--add', 'remote.origin.pushurl', other)
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const refused = now(at.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, new RegExp(`el origin del árbol \\(${other}, rama tasks\\)`))
  assert.equal(git(other, 'rev-parse', '--verify', '--quiet', 'tasks').status, 1, 'nada llegó al segundo')
})

test('el primer --now sube el commit de ops tasks init, que no es de nadie, junto con lo propio', () => {
  const at = bench('tasks-publish-first', 'embedded')
  const fresh = path.join(at.root, 'nuevo.git')
  ok(at.root, 'init', '-q', '--bare', '-b', 'tasks', fresh)
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, repo: fresh } }, null, 2))
  commitAll(at.one, 'otro remoto')
  // El árbol del banco se rehace desde cero: es lo que deja `ops tasks init` contra un remoto sin la rama.
  discard(at.a)
  assert.equal(run(['tasks', 'init', at.one], at.one, WHO).status, 0)
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(subjects(fresh), ['publish ana: 1 note', 'tasks: init'])
})

test('lo que ya está como en HEAD con el índice atrás no deja un commit vacío, y el índice se alinea', () => {
  const at = bench('tasks-publish-same')
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  // Lo que deja un sync que murió entre mover la rama y alinear el índice: el commit está y el índice no lo sabe.
  const index = path.join(at.root, 'otro.index')
  const env = { ...process.env, ...WHO, GIT_INDEX_FILE: index }
  const step = (...args) => spawnSync('git', ['-C', at.a, ...args], { encoding: 'utf8', env })
  step('read-tree', 'HEAD')
  step('add', 'people/ana/notes/m1.md')
  const made = step('commit-tree', step('write-tree').stdout.trim(), '-p', 'HEAD', '-m', 'publish ana: 1 note')
  ok(at.a, 'update-ref', 'refs/heads/tasks', made.stdout.trim())
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.deepEqual(subjects(at.remote).slice(0, 2), ['publish ana: 1 note', 'seed'])
  assert.deepEqual(status(at.a), [])
})

test('lo que estaba en stage en una ruta que se publica se dice, con dónde quedó', () => {
  const at = bench('tasks-publish-staged')
  write(at.a, 'people/ana/notes/m1.md', 'en stage\n')
  ok(at.a, 'add', 'people/ana/notes/m1.md')
  write(at.a, 'people/ana/notes/m1.md', 'en disco\n')
  const staged = git(at.a, 'rev-parse', ':people/ana/notes/m1.md').stdout.trim()
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.equal(shown(at.remote, 'tasks', 'people/ana/notes/m1.md').stdout, 'en disco\n')
  assert.match(done.stdout, new RegExp(`people/ana/notes/m1\\.md estaba en stage .*git cat-file -p ${staged}`))
})

test('una acción humana rota con un nombre que no se corta del texto también se queda fuera por check', () => {
  const at = bench('tasks-publish-human')
  write(at.a, 'teams/pagos/human/ana.mi firma.md', '---\ntask: cobrar\n---\n\nFirmá.\n')
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const done = now(at.one)
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /^ {4}teams\/pagos\/human\/ana\.mi firma\.md \(.*status «» no es/m)
  assert.equal(shown(at.remote, 'tasks', 'teams/pagos/human/ana.mi firma.md').status, 128)
})

test('un commit ajeno que alcanza otra ref de origin no se da por publicado: se juzga y no se empuja', () => {
  const at = bench('tasks-publish-hidden')
  write(at.a, 'people/beto/b1', 'forjado\n')
  ok(at.a, 'add', 'people/beto/b1')
  ok(at.a, 'commit', '-q', '-m', 'a mano')
  // Una ref de origin que no es la rama del árbol la escribe cualquiera: no dice que eso esté publicado.
  ok(at.a, 'update-ref', 'refs/remotes/origin/escondido', 'HEAD')
  write(at.a, 'people/ana/notes/m1.md', 'dos\n')
  const refused = now(at.one)
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /trae people\/beto\/b1 \(es de beto/)
  assert.equal(shown(at.remote, 'tasks', 'people/beto/b1').stdout, 'base\n')
})

// Caso 714: la entrada propia de un slug que el árbol publicado tiene en el hito de otra persona no sale, y el motivo
// nombra ese hito y no a quien la escribió.
test('la entrada propia con el slug del hito de otra persona nombra ese hito, no «es de» quien la cerró', () => {
  const at = bench('publish-same-name')
  // De equipo y reclamado por beto: ana lo lee entre sus alcances, y aun así no es suyo.
  write(at.b, 'teams/pagos/backlog/beto.bh.md', milestone('beto.bh', 'restar')
    .replace('---\n\n', 'owner: beto\n---\n\n'))
  write(at.b, 'claims/beto.bh.md', claim('beto', 'beto.bh'))
  commitAll(at.b, 'hito de beto')
  ok(at.b, 'push', '-q', 'origin', 'tasks')
  write(at.a, 'people/ana/backlog/ah.md', milestone('ah', 'restar'))
  write(at.a, 'done/restar.md', entry('restar', 'ana'))
  const why = 'restar está en un hito de beto: esta entrada la cerraría también ahí'
  const own = now(at.one)
  assert.equal(own.status, 0, own.stderr)
  assert.ok(own.stdout.includes(`    done/restar.md (${why}. Si es otra tarea con el mismo nombre, renombrá la tuya `
    + 'en su hito y en done/)\n'), own.stdout)
  assert.doesNotMatch(own.stdout, /done\/restar\.md \(es de/)
  fs.rmSync(path.join(at.a, 'people/ana/backlog/ah.md'))
  const alone = now(at.one)
  assert.ok(alone.stdout.includes(`    done/restar.md (${why})\n`), alone.stdout)
  assert.equal(shown(at.remote, 'tasks', 'done/restar.md').status, 128, 'no salió')
})

// Caso 719: el mismo slug en un hito publicado de cada persona, como lo deja una carrera entre dos `sync --now`.
test('con el slug en un hito publicado de cada persona, la entrada de ninguna de las dos sale', () => {
  const at = bench('publish-same-name-both')
  const why = (other) => `    done/restar.md (restar está en un hito de ${other}: esta entrada la cerraría también `
    + 'ahí. Si es otra tarea con el mismo nombre, renombrá la tuya en su hito y en done/)\n'
  write(at.a, 'people/ana/backlog/ah.md', milestone('ah', 'restar'))
  commitAll(at.a, 'hito de ana')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  ok(at.b, 'pull', '-q', 'origin', 'tasks')
  write(at.b, 'people/beto/backlog/bh.md', milestone('bh', 'restar'))
  commitAll(at.b, 'hito de beto')
  ok(at.b, 'push', '-q', 'origin', 'tasks')
  write(at.b, 'done/restar.md', entry('restar', 'beto'))
  const second = now(at.two, { CAUCE_OWNER: 'beto@example.com' })
  assert.ok(second.status === 0 && second.stdout.includes(why('ana')), `${second.stdout}${second.stderr}`)
  assert.equal(shown(at.remote, 'tasks', 'done/restar.md').status, 128, 'la de beto no salió')
  fs.rmSync(path.join(at.b, 'done/restar.md'))
  write(at.a, 'done/restar.md', entry('restar', 'ana'))
  const first = now(at.one)
  assert.ok(first.status === 0 && first.stdout.includes(why('beto')), `${first.stdout}${first.stderr}`)
  assert.equal(shown(at.remote, 'tasks', 'done/restar.md').status, 128, 'ni la de ana')
})
