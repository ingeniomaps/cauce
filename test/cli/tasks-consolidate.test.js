'use strict'

// Caso 616: `ops tasks consolidate` archiva el hito y lo publica en el árbol, y arma la rama de ops que lleva sus
// entradas de `done/` y el cierre de la épica, sin tocar el checkout ni empujar. Ana, beto y carla sobre el mismo bare.

const { run, discard, outsideTempRoot } = require('../support/environment')
const { git, ok, rev, status, write, sync, commitAll } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { TODAY } = require('../../engine/cli/io')
const { TEAM, ANA, OTHER, THIRD, epic, task, milestone, FIELDS, MILESTONE, said, as, consolidate, onBare, branchOf,
  bench, checkoutOf } = require('../support/consolidate-bench')


test('archiva el hito, lo publica y arma la rama de ops sin tocar el checkout ni empujar, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`consolidate-${mode}`, mode)
    at.close('sumar')
    at.close('contar')
    const before = { head: rev(at.one, 'HEAD'), ref: git(at.one, 'symbolic-ref', 'HEAD').stdout,
      index: git(at.one, 'ls-files', '-s').stdout, status: status(at.one) }
    const done = consolidate(at)
    assert.equal(done.status, 0, `${mode}: ${said(done)}`)
    const archived = `archive/${TODAY()}/${MILESTONE}`
    const tasksBare = at.remote
    assert.equal(onBare(tasksBare, 'tasks', archived).status, 0, `${mode}: el hito archivado llegó al bare`)
    assert.equal(onBare(tasksBare, 'tasks', MILESTONE).status, 128, `${mode}: y el original ya no está`)
    for (const slug of ['sumar', 'contar']) {
      assert.equal(onBare(tasksBare, 'tasks', `done/${slug}.md`).status, 0, `${mode}: done/${slug}.md publicada`)
    }
    assert.equal(fs.existsSync(path.join(at.a, MILESTONE)), false, `${mode}: el hito se fue del disco`)
    // La rama: sobre origin/main, con las dos entradas como en el árbol y el cierre de la épica 001.
    const branch = 'refs/heads/consolidate/ana/cobros'
    assert.equal(branchOf(at.one, branch).status, 0, `${mode}: la rama existe en el repositorio de ops`)
    assert.equal(rev(at.one, `${branch}^`), rev(at.one, 'refs/remotes/origin/main'), `${mode}: cortada de origin`)
    assert.equal(git(at.one, 'log', '-1', '--format=%s', branch).stdout.trim(), 'consolidate cobros (ana)')
    for (const slug of ['sumar', 'contar']) {
      const text = git(at.one, 'show', `${branch}:planning/done/${slug}.md`).stdout
      assert.equal(text, onBare(tasksBare, 'tasks', `done/${slug}.md`).stdout, `${mode}: ${slug}, texto del árbol`)
      assert.match(text, /^ {2}owner: ana$/m)
    }
    assert.match(git(at.one, 'show', `${branch}:planning/roadmap/epic-001-sumas.md`).stdout, /^status: closed$/m)
    // No empuja, y el checkout de ops queda como estaba.
    assert.equal(branchOf(at.ops, branch).status, 1, `${mode}: el remoto de ops no tiene la rama`)
    assert.deepEqual({ head: rev(at.one, 'HEAD'), ref: git(at.one, 'symbolic-ref', 'HEAD').stdout,
      index: git(at.one, 'ls-files', '-s').stdout, status: status(at.one) }, before, `${mode}: checkout intacto`)
    assert.match(done.stdout, /^ {2}git -C .+ push origin consolidate\/ana\/cobros$/m, mode)
    assert.match(done.stdout, /el PR contra main de ese mismo remoto/, mode)
    assert.match(done.stdout, /^No se empujó nada a ops: /m, mode)
    // `check` sobre la rama, para las tres personas: la épica que cierra ya no frena a nadie.
    const dir = checkoutOf(at, branch, `check-${mode}`)
    for (const who of [ANA, OTHER, THIRD]) {
      const checked = as(who, dir, ['check', path.join(dir, 'planning')])
      assert.equal(checked.status, 0, `${mode} ${who.CAUCE_OWNER}: ${said(checked)}`)
      assert.doesNotMatch(said(checked), /debe cerrar|ya está cerrada en ops|cerrada en ops por/)
    }
    ok(at.one, 'worktree', 'remove', '--force', dir)
  }
})

test('con una historia en el hito de otra persona, la épica queda active y se nombra lo que falta', () => {
  const at = bench('consolidate-epic-open')
  at.close('sumar')
  at.close('contar')
  const done = consolidate(at)
  assert.equal(done.status, 0, said(done))
  assert.match(git(at.one, 'show', 'consolidate/ana/cobros:planning/roadmap/epic-002-cuentas.md').stdout,
    /^status: active$/m)
  assert.match(done.stdout, /^ {2}! la épica 002 queda abierta: le falta restar \(hito pagos, de beto\); la cierra /m)
  assert.match(done.stdout, /quien consolide la última/)
})

test('después del merge, una máquina del dueño que integra el árbol no ve el error de reusado', () => {
  const at = bench('consolidate-merged')
  at.close('sumar')
  at.close('contar')
  assert.equal(consolidate(at).status, 0)
  // El merge del PR: la rama sale de origin/main, así que entra por fast-forward.
  ok(at.one, 'push', '-q', 'origin', 'consolidate/ana/cobros:main')
  ok(at.two, 'pull', '-q')
  // Ops ya es más nuevo que el árbol de m2: aviso, no error, y la épica ya está cerrada.
  const stale = as(ANA, at.two, ['check', at.p2])
  assert.equal(stale.status, 0, said(stale))
  assert.match(said(stale), /BACKLOG sumar: cerrada en ops por ana: integrá el árbol \(ops tasks sync\)/)
  assert.equal(sync(at.two, ANA).status, 0)
  const after = as(ANA, at.two, ['check', at.p2])
  assert.equal(after.status, 0, said(after))
  assert.doesNotMatch(said(after), /cerrada en ops|nace hecha|debe cerrar|pendiente de archivar/)
  assert.equal(fs.existsSync(path.join(at.b, MILESTONE)), false, 'el hito archivado llegó también a m2')
})

test('una máquina del dueño con ops más nuevo que su árbol ve aviso, no error', () => {
  const at = bench('consolidate-stale-tree')
  at.close('sumar')
  at.close('contar')
  assert.equal(consolidate(at).status, 0)
  ok(at.one, 'push', '-q', 'origin', 'consolidate/ana/cobros:main')
  ok(at.two, 'pull', '-q')
  for (const who of [ANA, OTHER, THIRD]) {
    const checked = as(who, at.two, ['check', at.p2])
    assert.equal(checked.status, 0, `${who.CAUCE_OWNER}: ${said(checked)}`)
    assert.doesNotMatch(said(checked), /✗/)
  }
})

test('con contar sin cerrar, se niega y la nombra, y no toca nada', () => {
  const at = bench('consolidate-open-task')
  at.close('sumar')
  const bare = rev(at.remote, 'tasks')
  const refused = consolidate(at)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /contar/)
  assert.match(refused.stderr, /sin cerrar/)
  assert.equal(rev(at.remote, 'tasks'), bare, 'el bare del árbol no se movió')
  assert.equal(fs.existsSync(path.join(at.a, MILESTONE)), true, 'el hito sigue en su lugar')
  assert.equal(branchOf(at.one, 'refs/heads/consolidate/ana/cobros').status, 1, 'sin rama')
})

test('una entrada del hito que es de otra persona no se consolida', () => {
  const at = bench('consolidate-foreign-entry')
  at.close('sumar')
  write(at.a, 'done/contar.md', '- [x] **contar** (epic: 002) — Hace contar\n  owner: beto\n')
  const refused = consolidate(at)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /done\/contar\.md: es de beto, y se consolida sólo lo propio/)
  assert.equal(fs.existsSync(path.join(at.a, MILESTONE)), true)
})

test('el hito personal de beto se niega', () => {
  const at = bench('consolidate-foreign')
  const bare = rev(at.remote, 'tasks')
  const refused = consolidate(at, ANA, 'pagos')
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /pagos es de beto/)
  assert.equal(rev(at.remote, 'tasks'), bare)
  assert.equal(branchOf(at.one, 'refs/heads/consolidate/ana/pagos').status, 1)
})

test('una entrada retenida por sync no se consolida', () => {
  const at = bench('consolidate-kept')
  at.close('sumar')
  at.close('contar')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
  write(at.a, 'done/sumar.md', `${fs.readFileSync(path.join(at.a, 'done', 'sumar.md'), 'utf8')}\n`)
  const kept = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.kept').stdout.trim()
  fs.writeFileSync(kept, JSON.stringify({ kept: { 'done/sumar.md': { code: 'modified',
    why: 'modificada en esta máquina', since: '2026-11-29' } }, staged: {} }))
  const refused = consolidate(at)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /done\/sumar\.md.*retenida/)
  assert.equal(fs.existsSync(path.join(at.a, MILESTONE)), true)
})

test('con consolidate/beto/pagos en el origin, la salida la nombra', () => {
  const at = bench('consolidate-other-branch')
  at.close('sumar')
  at.close('contar')
  // Beto armó su consolidación de restar (épica 002) en m2 y la empujó.
  ok(at.two, 'checkout', '-q', '-b', 'consolidate/beto/pagos')
  write(at.two, 'planning/done/restar.md', '- [x] **restar** (epic: 002) — Hace restar\n  owner: beto\n')
  commitAll(at.two, 'consolidate pagos (beto)')
  ok(at.two, 'push', '-q', 'origin', 'consolidate/beto/pagos')
  ok(at.two, 'checkout', '-q', 'main')
  const done = consolidate(at)
  assert.equal(done.status, 0, said(done))
  assert.match(done.stdout, /^ {2}! origin tiene consolidate\/beto\/pagos con historias de la épica 002 \(restar\)/m)
  // Esa rama entra a main por squash: su commit no es ancestro de main, y aun así ya no queda nada por mergear.
  write(at.two, 'planning/done/restar.md', '- [x] **restar** (epic: 002) — Hace restar\n  owner: beto\n')
  commitAll(at.two, 'consolidate pagos (beto), squash')
  ok(at.two, 'push', '-q', 'origin', 'main')
  const after = consolidate(at)
  assert.equal(after.status, 0, said(after))
  assert.doesNotMatch(after.stdout, /origin tiene consolidate\/beto\/pagos/, after.stdout)
})

test('un hito compartido reclamado se consolida y su reclamo se suelta en el mismo commit', () => {
  const at = bench('consolidate-shared')
  write(at.a, 'teams/pagos/backlog/ana.caja.md', milestone('ana.caja', [task('sumar2', '001').replace('(epic: 001) ',
    '')], 'ana'))
  commitAll(at.a, 'hito del equipo')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  assert.equal(as(ANA, at.one, ['claim', at.p1, 'ana.caja']).status, 0)
  assert.equal(as(ANA, at.one, ['done', at.p1, 'sumar2', '--fields', at.fields]).status, 0)
  const done = consolidate(at, ANA, 'ana.caja')
  assert.equal(done.status, 0, said(done))
  assert.equal(onBare(at.remote, 'tasks', `archive/${TODAY()}/teams/pagos/backlog/ana.caja.md`).status, 0)
  assert.equal(onBare(at.remote, 'tasks', 'claims/ana.caja.md').status, 128, 'el reclamo se soltó')
  assert.equal(git(at.one, 'show', 'consolidate/ana/ana.caja:planning/done/sumar2.md').status, 0)
  // Beto, desde su máquina, ya no lo ve reclamado ni en cola.
  assert.equal(sync(at.two, OTHER).status, 0)
  assert.equal(fs.existsSync(path.join(at.b, 'claims', 'ana.caja.md')), false)
})

test('volver a correrlo rehace la rama y no vuelve a archivar', () => {
  const at = bench('consolidate-again')
  at.close('sumar')
  at.close('contar')
  assert.equal(consolidate(at).status, 0)
  const bare = rev(at.remote, 'tasks')
  const again = consolidate(at)
  assert.equal(again.status, 0, said(again))
  assert.equal(rev(at.remote, 'tasks'), bare, 'nada nuevo que publicar')
  assert.equal(git(at.one, 'rev-list', '--count', 'origin/main..consolidate/ana/cobros').stdout.trim(), '1')
  // Una rama con un commit propio no se pisa.
  const dir = checkoutOf(at, 'consolidate/ana/cobros', 'own-commit')
  ok(dir, 'checkout', '-q', 'consolidate/ana/cobros')
  write(dir, 'planning/notas.md', 'mío\n')
  commitAll(dir, 'una nota mía')
  ok(dir, 'checkout', '-q', '--detach')
  const kept = consolidate(at)
  assert.equal(kept.status, 1, said(kept))
  assert.match(kept.stderr, /consolidate\/ana\/cobros ya tiene commits que no son de consolidate/)
  ok(at.one, 'worktree', 'remove', '--force', dir)
})

test('sin la clave tasks, consolidate se niega con exit 2 y nada cambia', () => {
  const at = bench('consolidate-off')
  const bare = path.join(at.root, 'sin-clave')
  assert.equal(run(['init', bare, '--name', 'acme', '--mode', 'sidecar', '--no-install']).status, 0)
  const off = consolidate(at, ANA, 'cobros', bare)
  assert.equal(off.status, 2, said(off))
  assert.match(off.stderr, /el modo de tareas no está prendido: falta la clave tasks en ops\.config\.json/)
  const unknown = as(ANA, at.one, ['tasks'])
  assert.equal(unknown.status, 2)
  assert.match(unknown.stderr, /hoy están «init», «sync», «consolidate» y «migrate»/)
  const missing = as(ANA, at.one, ['tasks', 'consolidate', at.one])
  assert.equal(missing.status, 2, said(missing))
  assert.match(missing.stderr, /falta el hito/)
  const outside = as(ANA, at.one, ['tasks', 'consolidate', at.one, '../beto'])
  assert.equal(outside.status, 2, said(outside))
  assert.match(outside.stderr, /no es el id de un hito/)
  discard(bare)
})

// Revisión 1 del caso: una instancia embebida en una subcarpeta del repositorio de ops (un monorepo).
test('con la instancia en una subcarpeta del repositorio de ops, la rama cierra la épica', () => {
  const root = outsideTempRoot('consolidate-subdir')
  ok(root, 'init', '-q', '--bare', '-b', 'main', path.join(root, 'ops.git'))
  ok(root, 'init', '-q', '--bare', '-b', 'tasks', path.join(root, 'tareas.git'))
  const mono = path.join(root, 'm1', 'mono')
  const one = path.join(mono, 'ops')
  fs.mkdirSync(mono, { recursive: true })
  assert.equal(run(['init', one, '--name', 'acme', '--mode', 'embedded', '--no-install']).status, 0)
  const file = path.join(one, 'ops.config.json')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')),
    tasks: { repo: path.join(root, 'tareas.git'), branch: 'tasks', closing: '23:59' } }, null, 2))
  fs.writeFileSync(path.join(one, 'organization', 'people.json'), JSON.stringify(TEAM, null, 2))
  write(one, 'planning/roadmap/epic-001-sumas.md', epic('001', 'sumas', ['sumar']))
  write(mono, 'README.md', 'mono\n')
  ok(mono, 'init', '-q', '-b', 'main')
  commitAll(mono, 'inicio')
  ok(mono, 'remote', 'add', 'origin', path.join(root, 'ops.git'))
  ok(mono, 'push', '-q', 'origin', 'main')
  assert.equal(as(ANA, one, ['tasks', 'init', one]).status, 0)
  const tree = path.join(root, 'm1', 'mono-tasks')
  write(tree, MILESTONE, milestone('cobros', [task('sumar', '001')]))
  commitAll(tree, 'hito')
  ok(tree, 'push', '-q', '-u', 'origin', 'tasks')
  const fields = path.join(root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  const planning = path.join(one, 'planning')
  assert.equal(as(ANA, one, ['claim', planning, 'sumar']).status, 0)
  assert.equal(as(ANA, one, ['done', planning, 'sumar', '--fields', fields]).status, 0)
  // Otra rama en origin con la misma historia, para que el aviso de varias ramas también lea desde la subcarpeta.
  ok(mono, 'checkout', '-q', '-b', 'consolidate/beto/otro')
  write(mono, 'ops/planning/done/sumar.md', '- [x] **sumar** (epic: 001) — Hace sumar\n  owner: beto\n')
  commitAll(mono, 'consolidate otro (beto)')
  ok(mono, 'push', '-q', 'origin', 'consolidate/beto/otro')
  ok(mono, 'checkout', '-q', 'main')
  const done = consolidate({ one }, ANA, 'cobros', one)
  assert.equal(done.status, 0, said(done))
  assert.match(done.stdout, /cierra la épica 001/)
  assert.match(done.stdout, /origin tiene consolidate\/beto\/otro con historias de la épica 001 \(sumar\)/)
  const branch = 'consolidate/ana/cobros'
  assert.match(git(mono, 'show', `${branch}:ops/planning/roadmap/epic-001-sumas.md`).stdout, /^status: closed$/m)
  assert.match(git(mono, 'show', `${branch}:ops/planning/done/sumar.md`).stdout, /^ {2}owner: ana$/m)
  const dir = path.join(root, 'rama')
  ok(mono, 'worktree', 'add', '-q', '--detach', dir, branch)
  fs.writeFileSync(path.join(dir, 'ops', 'ops.config.local.json'), JSON.stringify({ tasksPath: tree }))
  const checked = as(ANA, path.join(dir, 'ops'), ['check', path.join(dir, 'ops', 'planning')])
  assert.equal(checked.status, 0, said(checked))
  assert.doesNotMatch(said(checked), /debe cerrar/)
  ok(mono, 'worktree', 'remove', '--force', dir)
})

// Revisión 1: ana y beto tienen cada uno un hito `cobros`.
test('dos hitos personales con el mismo id arman ramas distintas, y ninguna manda a borrar la otra', () => {
  const at = bench('consolidate-same-id')
  at.close('sumar')
  at.close('contar')
  write(at.b, 'people/beto/backlog/cobros.md', milestone('cobros', [task('restar', '002')]))
  ok(at.b, 'rm', '-q', 'people/beto/backlog/pagos.md')
  commitAll(at.b, 'beto rehace su hito')
  ok(at.b, 'push', '-q', 'origin', 'tasks')
  assert.equal(sync(at.one, ANA).status, 0)
  assert.equal(consolidate(at).status, 0)
  ok(at.one, 'push', '-q', 'origin', 'consolidate/ana/cobros')
  assert.equal(as(OTHER, at.two, ['claim', at.p2, 'restar']).status, 0)
  assert.equal(as(OTHER, at.two, ['done', at.p2, 'restar', '--fields', at.fields]).status, 0)
  const theirs = consolidate(at, OTHER, 'cobros', at.two)
  assert.equal(theirs.status, 0, said(theirs))
  assert.doesNotMatch(theirs.stdout, /borrala/)
  assert.match(theirs.stdout, /^ {2}git -C .+ push origin consolidate\/beto\/cobros$/m)
  // Las dos traen la épica 002: cada una avisa de la otra.
  assert.match(theirs.stdout, /origin tiene consolidate\/ana\/cobros con historias de la épica 002 \(contar\)/)
  assert.equal(git(at.two, 'push', '-q', 'origin', 'consolidate/beto/cobros').status, 0, 'su push entra')
  assert.equal(rev(at.ops, 'consolidate/ana/cobros'), rev(at.one, 'consolidate/ana/cobros'), 'la de ana sigue igual')
})

// Revisión 1: si el push del árbol falla, el disco del árbol queda como estaba y no hay rama.
test('si la publicación falla, el hito vuelve a su lugar y no se arma la rama; ya archivado, no lo dice', () => {
  const at = bench('consolidate-publish-fails')
  at.close('sumar')
  at.close('contar')
  const hook = path.join(at.remote, 'hooks', 'pre-receive')
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n')
  fs.chmodSync(hook, 0o755)
  const look = () => ({ status: status(at.a), head: rev(at.a, 'HEAD'), files: git(at.a, 'ls-files', '-co',
    '--exclude-standard').stdout, milestone: fs.readFileSync(path.join(at.a, MILESTONE), 'utf8') })
  const before = look()
  const failed = consolidate(at)
  assert.equal(failed.status, 1, said(failed))
  assert.match(failed.stderr, /no se publicó.*El hito volvió a su lugar/s)
  assert.deepEqual(look(), before)
  assert.equal(fs.existsSync(path.join(at.a, 'archive')), false, 'sin carpetas de archivo a medias')
  assert.equal(branchOf(at.one, 'refs/heads/consolidate/ana/cobros').status, 1, 'sin rama')
  // Ya archivado y publicado, falta sólo una entrada cambiada: la negativa no habla del hito.
  fs.rmSync(hook)
  assert.equal(consolidate(at).status, 0)
  write(at.a, 'done/sumar.md', `${fs.readFileSync(path.join(at.a, 'done', 'sumar.md'), 'utf8')}  decisions: n/a\n`)
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n')
  const again = consolidate(at)
  assert.equal(again.status, 1, said(again))
  assert.doesNotMatch(again.stderr, /volvió a su lugar/)
})

// Revisión 1: el índice temporal de la rama es de este proceso, y no pisa el de otro consolidate en curso.
test('el índice temporal no pisa el de otro consolidate', () => {
  const at = bench('consolidate-index')
  at.close('sumar')
  at.close('contar')
  const other = path.join(git(at.one, 'rev-parse', '--path-format=absolute', '--git-common-dir').stdout.trim(),
    'cauce-consolidate.index')
  fs.writeFileSync(other, 'de otro proceso\n')
  assert.equal(consolidate(at).status, 0)
  assert.equal(fs.readFileSync(other, 'utf8'), 'de otro proceso\n')
})

// Caso 707: un hito personal que se reserva y se cierra antes del cierre del día llega a consolidate sin publicar.
test('un hito personal que nunca se publicó se consolida, y si la publicación falla vuelve a su lugar', () => {
  const at = bench('consolidate-unpublished')
  const rel = 'people/ana/backlog/solo.md'
  write(at.a, rel, milestone('solo', ['- [ ] **sola** [lite] — Hace sola. _Aceptación: anda._ (service: api)\n']))
  at.close('sola')
  assert.deepEqual(status(at.a), ['?? done/', `?? ${rel}`], 'nada de solo está publicado')
  const hook = path.join(at.remote, 'hooks', 'pre-receive')
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const text = fs.readFileSync(path.join(at.a, rel), 'utf8')
  const failed = consolidate(at, ANA, 'solo')
  fs.rmSync(hook)
  assert.equal(failed.status, 1, said(failed))
  assert.match(failed.stderr, /El hito volvió a su lugar/)
  assert.equal(fs.readFileSync(path.join(at.a, rel), 'utf8'), text)
  assert.deepEqual(status(at.a), ['?? done/', `?? ${rel}`])
  const done = consolidate(at, ANA, 'solo')
  assert.equal(done.status, 0, said(done))
  assert.equal(onBare(at.remote, 'tasks', `archive/${TODAY()}/${rel}`).stdout, text)
  assert.equal(onBare(at.remote, 'tasks', 'done/sola.md').status, 0)
  assert.equal(onBare(at.remote, 'tasks', rel).status, 128)
  assert.deepEqual(status(at.a), [], 'el árbol queda limpio')
  assert.equal(branchOf(at.one, 'refs/heads/consolidate/ana/solo').status, 0)
})

// Y el borrado de un hito que sí estaba publicado sigue saliendo junto con su copia archivada, o no sale ninguno: si
// sync lo retiene, el árbol no queda con el hito vivo y archivado a la vez.
test('un hito publicado que sync retiene no se archiva a medias', () => {
  const at = bench('consolidate-kept-milestone')
  at.close('sumar')
  at.close('contar')
  write(at.a, MILESTONE, `${fs.readFileSync(path.join(at.a, MILESTONE), 'utf8')}\n`)
  const kept = git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', 'cauce-sync.kept').stdout.trim()
  fs.writeFileSync(kept, JSON.stringify({ kept: { [MILESTONE]: { code: 'modified',
    why: 'modificada en esta máquina', since: '2026-11-29' } }, staged: {} }))
  const refused = consolidate(at)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /El hito volvió a su lugar/)
  assert.equal(onBare(at.remote, 'tasks', `archive/${TODAY()}/${MILESTONE}`).status, 128, 'la copia no salió sola')
  assert.equal(onBare(at.remote, 'tasks', MILESTONE).status, 0)
  assert.equal(fs.existsSync(path.join(at.a, MILESTONE)), true)
})
