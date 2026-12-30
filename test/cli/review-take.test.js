'use strict'

// Caso 605: beto revisa desde su máquina lo que ana construyó en la suya. `ops review-take` trae la rama de la reserva
// publicada y arma el árbol en ese commit; `check` y `context` leen el WIP de quien revisa como una revisión; y
// `ops done --reviewer` la cierra. Nada de ana se toca y nada sale al repositorio del producto.

const { run } = require('../support/environment')
const { WHO, git, ok } = require('../support/tasks-bench')
const { ANA, REVIEWER, as, said, built, roots, reviewBench } = require('../support/review-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const FIELDS = 'done: hecho; npm test → exit 0\nqa: se miró por el camino del consumidor\n'
  + 'tests: n/a — prueba sin repositorio\ncommit: n/a — prueba sin repositorio\nreview: n/a — prueba sin revisor\n'
  + 'critique: n/a — lite no corre crítica\n'
const take = (at, slug = 'dividir', who = REVIEWER) => as(who, at.two, ['review-take', at.p2, slug, '--json'])
const wipOf = (at) => fs.readFileSync(path.join(at.p2, 'wip', 'b1.md'), 'utf8')
const refs = (dir) => git(dir, 'for-each-ref', '--format=%(refname) %(objectname)').stdout

test('review-take trae la rama de la reserva, arma el árbol en ese commit y escribe el WIP de quien revisa', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = reviewBench(`605-take-${mode}`, mode)
    const bare = path.join(at.root, mode === 'sidecar' ? 'api.git' : 'ops.git')
    const before = { bare: refs(bare), claim: git(at.remote, 'show', 'tasks:people/ana/claims/dividir.md').stdout }
    const taken = take(at)
    assert.equal(taken.status, 0, `${mode}: ${said(taken)}`)
    const out = JSON.parse(taken.stdout)
    assert.equal(out.commit, at.commit, mode)
    assert.equal(out.owner, 'ana', mode)
    assert.equal(out.path, at.tree, mode)
    assert.equal(git(at.tree, 'rev-parse', 'HEAD').stdout.trim(), at.commit, `${mode}: el árbol, en el commit de ana`)
    assert.ok(fs.existsSync(path.join(at.tree, at.rel)), `${mode}: con lo que construyó`)
    const wip = wipOf(at)
    for (const one of ['task: dividir', 'phase: Review', 'review-of: ana', `commit: ${at.commit}`,
      'branch: task/dividir', `tree: ${at.tree}`]) assert.match(wip, new RegExp(`^${one}$`, 'm'), `${mode}: ${one}`)
    // Lo de ana sigue como estaba, y al producto no salió nada.
    assert.equal(refs(bare), before.bare, `${mode}: el repositorio del producto no cambió`)
    assert.equal(git(at.remote, 'show', 'tasks:people/ana/claims/dividir.md').stdout, before.claim, mode)
    // Repetirlo sobre una corrección de ana revisa lo nuevo.
    const fixed = built(at.api1, at.rel)
    assert.equal(take(at).status, 0, mode)
    assert.equal(git(at.tree, 'rev-parse', 'HEAD').stdout.trim(), fixed, `${mode}: lo nuevo`)
    assert.match(wipOf(at), new RegExp(`^commit: ${fixed}$`, 'm'), mode)
  }
})

// Caso 779. El porqué, en `engine/cli/tasks.js`, `QUIET`. Se mira desde el primer `fetch` en el repositorio donde va el
// árbol: en embebido es la instancia, que se trae antes que la rama; en sidecar lo anterior ocurre en otro.
const pruning = (trace, first) => {
  const text = fs.readFileSync(trace, 'utf8')
  const from = text.search(first)
  assert.ok(from >= 0, `la traza no vio ${first}`)
  const rest = text.slice(from)
  assert.match(rest, /git worktree add/)
  return /git maintenance run/.test(rest)
}
const INSTANCE_FETCH = /git fetch .* origin \+refs\/heads\/main:/

test('review-take trae la rama sin dejar a git podando mientras monta el árbol, en los dos modos', () => {
  for (const [mode, first] of [['sidecar', /git fetch .*task\/dividir/], ['embedded', INSTANCE_FETCH]]) {
    const at = reviewBench(`779-take-${mode}`, mode)
    const trace = path.join(at.root, 'trace')
    const taken = take(at, 'dividir', { ...REVIEWER, GIT_TRACE: trace })
    assert.equal(taken.status, 0, `${mode}: ${said(taken)}`)
    assert.equal(pruning(trace, first), false, mode)
  }
})

// En sidecar pasa cuando el repositorio del servicio es el propio ops: el árbol de tareas comparte su `.git`.
test('ops worktree y review-take no dejan a git podando si montan en la instancia, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = reviewBench(`779-instance-${mode}`, mode)
    if (mode === 'sidecar') {
      for (const ops of [at.one, at.two]) roots(ops, [{ name: 'api', path: '.' }])
      ok(at.one, 'push', '-q', 'origin', 'main:refs/heads/task/dividir')
    }
    const mount = (who, ops, args) => {
      const trace = path.join(at.root, `trace-${args[0]}`)
      const made = as({ ...who, GIT_TRACE: trace }, ops, args)
      assert.equal(made.status, 0, `${mode}: ${said(made)}`)
      assert.equal(pruning(trace, /git fetch .* origin \+refs\/heads\//), false, `${mode}: ${args[0]}`)
    }
    mount(ANA, at.one, ['worktree', at.p1, 'restar'])
    mount(REVIEWER, at.two, ['review-take', at.p2, 'dividir'])
  }
})

test('con el WIP de quien revisa, check no da error, context da la tarea y done --reviewer la cierra', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = reviewBench(`605-context-${mode}`, mode)
    assert.equal(take(at).status, 0, mode)
    const checked = as(REVIEWER, at.two, ['check', at.p2])
    assert.equal(checked.status, 0, `${mode}: ${said(checked)}`)
    assert.doesNotMatch(said(checked), /dividir no existe en BACKLOG ni DONE/, mode)
    const shown = as(REVIEWER, at.two, ['context', at.p2])
    assert.match(shown.stdout,
      /^CLAIM {2}en Review de ana: cerrala con ops done <planning> dividir --fields <archivo> --reviewer$/m, mode)
    assert.doesNotMatch(shown.stdout, /CLAIM {2}libre/, `${mode}: no se la ofrece para reservar`)
    const json = JSON.parse(as(REVIEWER, at.two, ['context', at.p2, '--json']).stdout)
    assert.equal(json.task.acceptance, 'anda.', mode)
    assert.equal(json.task.service, 'api', mode)
    assert.equal(json.task.hito, 'propio', mode)
    assert.equal(json.task.doneFile, path.join(at.b, 'done', 'dividir.md'), mode)
    assert.deepEqual([json.review.owner, json.review.commit, json.review.tree], ['ana', at.commit, at.tree], mode)
    const fields = path.join(at.root, 'campos.txt')
    fs.writeFileSync(fields, FIELDS)
    const closed = as(REVIEWER, at.two, ['done', at.p2, 'dividir', '--fields', fields, '--reviewer'])
    assert.equal(closed.status, 0, `${mode}: ${said(closed)}`)
    assert.match(git(at.remote, 'show', 'tasks:done/dividir.md').stdout, /^ {2}reviewer: beto$/m, mode)
    assert.match(wipOf(at), /^status: IDLE$/m, `${mode}: el WIP de quien revisa, en IDLE`)
  }
})

test('review-take se niega sin la tarea en Review, sin la rama en origin, sobre lo propio y con otro WIP', () => {
  const quiet = reviewBench('605-refuse-review', 'sidecar', { review: false })
  const unready = take(quiet)
  assert.equal(unready.status, 1, said(unready))
  assert.match(unready.stderr, /dividir no está en Review: la reserva publicada de ana/)
  assert.ok(!fs.existsSync(path.join(quiet.p2, 'wip', 'b1.md')), 'escribió el WIP')

  const unpushed = reviewBench('605-refuse-branch', 'sidecar', { push: false })
  const missing = take(unpushed)
  assert.equal(missing.status, 1, said(missing))
  assert.match(missing.stderr, new RegExp(`la rama task/dividir no está en origin de ${unpushed.api2}`))
  assert.ok(!fs.existsSync(unpushed.tree), 'armó el árbol')

  const own = take(unpushed, 'dividir', ANA)
  assert.notEqual(own.status, 0)
  const at = reviewBench('605-refuse-wip', 'sidecar')
  fs.mkdirSync(path.join(at.p2, 'wip'), { recursive: true })
  fs.writeFileSync(path.join(at.p2, 'wip', 'b1.md'), '---\ntask: otra\nphase: Build\nstatus: ACTIVE\n---\n\n1. [ ] a\n')
  const busy = take(at)
  assert.equal(busy.status, 1, said(busy))
  assert.match(busy.stderr, /este runner ya tiene otra/)
  // Dos personas que se revisan entre sí (caso 645): la negativa nombra la salida, y con otro id toma la revisión.
  assert.match(busy.stderr, /revisá dividir con otro id de runner: CAUCE_RUNNER=<otro id> al abrir la sesión\.$/m)
  const other = take(at, 'dividir', { ...REVIEWER, CAUCE_RUNNER: 'b2' })
  assert.equal(other.status, 0, said(other))
  assert.match(fs.readFileSync(path.join(at.p2, 'wip', 'b1.md'), 'utf8'), /^task: otra$/m, 'la propia queda igual')
})

test('el WIP sobre una tarea ajena que no está en Review sigue siendo error', () => {
  const at = reviewBench('605-not-review', 'sidecar', { review: false })
  fs.mkdirSync(path.join(at.p2, 'wip'), { recursive: true })
  fs.writeFileSync(path.join(at.p2, 'wip', 'b1.md'), '---\ntask: dividir\nphase: Review\nstatus: ACTIVE\n---\n\n'
    + '## Plan aprobado\n\n1. [x] a\n')
  const checked = as(REVIEWER, at.two, ['check', at.p2])
  assert.equal(checked.status, 1, said(checked))
  assert.match(said(checked), /dividir no existe en BACKLOG ni DONE/)
})

test('sin la clave tasks, review-take se niega y no escribe nada', () => {
  const at = reviewBench('605-nokey', 'sidecar')
  const file = path.join(at.two, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete config.tasks
  fs.writeFileSync(file, JSON.stringify(config, null, 2))
  ok(at.two, 'add', '--', 'ops.config.json')
  ok(at.two, 'commit', '-q', '-m', 'sin tasks')
  const refused = run(['review-take', at.p2, 'dividir'], at.two, { ...WHO, ...REVIEWER })
  assert.equal(refused.status, 2, said(refused))
  assert.match(refused.stderr, /ops review-take es del modo de tareas/)
  assert.ok(!fs.existsSync(path.join(at.p2, 'wip', 'b1.md')))
})

test('review-take no pisa una carpeta ni un árbol de esta máquina, y pide origin y la tarea', () => {
  const at = reviewBench('605-refuse-tree', 'sidecar')
  fs.mkdirSync(at.tree)
  const loose = take(at)
  assert.equal(loose.status, 1, said(loose))
  assert.match(loose.stderr, /ya existe y no es un árbol de/)
  fs.rmdirSync(at.tree)
  ok(at.api2, 'worktree', 'add', '-q', '-b', 'task/propia', at.tree)
  const branched = take(at)
  assert.equal(branched.status, 1, said(branched))
  assert.match(branched.stderr, /es el árbol de una rama de esta máquina/)
  assert.equal(git(at.tree, 'branch', '--show-current').stdout.trim(), 'task/propia', 'lo movió')
  ok(at.api2, 'worktree', 'remove', '--force', at.tree)
  ok(at.api2, 'remote', 'remove', 'origin')
  const remote = take(at)
  assert.equal(remote.status, 1, said(remote))
  assert.match(remote.stderr, /no tiene remoto origin/)
  const bare = as(REVIEWER, at.two, ['review-take', at.p2])
  assert.equal(bare.status, 2, said(bare))
  assert.match(bare.stderr, /Falta la tarea/)
  const closed = as(REVIEWER, at.two, ['review-take', at.p2, 'restar'])
  assert.equal(closed.status, 1, said(closed))
  assert.match(closed.stderr, /restar no está en Review/)
})

// Revisión independiente 1 del caso 605, C2, con la reproducción del revisor.
test('review-take no sigue un enlace en el lugar del árbol ni mueve el checkout principal', () => {
  const at = reviewBench('605-symlink', 'sidecar')
  ok(at.api2, 'checkout', '-q', '--detach')
  const before = git(at.api2, 'rev-parse', 'HEAD').stdout.trim()
  fs.symlinkSync(fs.realpathSync(at.api2), at.tree)
  const linked = take(at)
  assert.equal(linked.status, 1, said(linked))
  assert.match(linked.stderr, /es un enlace/)
  assert.equal(git(at.api2, 'rev-parse', 'HEAD').stdout.trim(), before, 'movió el checkout principal')
  fs.unlinkSync(at.tree)
  ok(at.api2, 'worktree', 'add', '-q', '--detach', at.tree, 'main')
  ok(at.api2, 'worktree', 'remove', '--force', at.tree)
  assert.equal(take(at).status, 0, 'después, el árbol de verdad sale bien')
})

// N6: el slug se valida con la misma forma que `--task` en autobuild, antes de armar ninguna ruta.
test('review-take rechaza un slug que no es el de una tarea', () => {
  const at = reviewBench('605-slug', 'sidecar', { review: false })
  for (const slug of ['../fuera', 'a/b', '-x']) {
    const refused = as(REVIEWER, at.two, ['review-take', at.p2, slug])
    assert.equal(refused.status, 2, `${slug}: ${said(refused)}`)
    assert.match(refused.stderr, /no es el slug de una tarea/, slug)
  }
})

// N3: si la rama está en origin y el fetch falla igual —un ref local que choca—, reintentar no lo arregla.
test('review-take no manda a reintentar un fetch que choca con un ref local', () => {
  const at = reviewBench('605-refclash', 'sidecar')
  ok(at.api2, 'update-ref', 'refs/remotes/origin/task/dividir/viejo', git(at.api2, 'rev-parse', 'main').stdout.trim())
  const clashed = take(at)
  assert.equal(clashed.status, 1, said(clashed))
  assert.match(clashed.stderr, /está en origin y no se pudo traer/)
  assert.doesNotMatch(clashed.stderr, /Reintentalo/)
})

// Revisión independiente 2, C3, con la reproducción del revisor: la raíz declarada es un árbol enlazado y su checkout
// principal, suelto, vive justo donde va el árbol de la revisión.
test('review-take no toma el checkout principal por el árbol de la revisión aunque se llame como él', () => {
  const at = reviewBench('605-mainnamed', 'sidecar')
  fs.renameSync(at.api2, at.tree)
  const head = git(at.tree, 'rev-parse', 'HEAD').stdout.trim()
  ok(at.tree, 'checkout', '-q', '--detach', head)
  ok(at.tree, 'worktree', 'add', '-q', at.api2, 'main')
  const named = take(at)
  assert.equal(named.status, 1, said(named))
  assert.match(named.stderr, /es el checkout principal de /)
  assert.equal(git(at.tree, 'rev-parse', 'HEAD').stdout.trim(), head, 'movió el checkout principal')
  assert.ok(!fs.existsSync(path.join(at.p2, 'wip', 'b1.md')), 'escribió el WIP')
})

// Revisión independiente 3, R3-N1, con la sonda del revisor: un árbol suelto propio en ese lugar, con un commit que
// ninguna rama tiene.
test('review-take no mueve un árbol suelto con commits que ningún ref alcanza', () => {
  const at = reviewBench('605-detached-own', 'sidecar')
  ok(at.api2, 'worktree', 'add', '-q', '--detach', at.tree, 'main')
  fs.writeFileSync(path.join(at.tree, 'experimento.js'), 'x\n')
  ok(at.tree, 'add', '--', 'experimento.js')
  ok(at.tree, 'commit', '-q', '-m', 'experimento')
  const mine = git(at.tree, 'rev-parse', 'HEAD').stdout.trim()
  const loose = take(at)
  assert.equal(loose.status, 1, said(loose))
  assert.match(loose.stderr, /commits que ningún ref alcanza/)
  assert.equal(git(at.tree, 'rev-parse', 'HEAD').stdout.trim(), mine, 'movió el árbol y dejó el commit colgado')
  assert.ok(!fs.existsSync(path.join(at.p2, 'wip', 'b1.md')), 'escribió el WIP')
  // Con el commit en una rama, el árbol ya no guarda nada que se pierda, y se reusa.
  ok(at.api2, 'branch', 'experimento', mine)
  assert.equal(take(at).status, 0)
  assert.equal(git(at.tree, 'rev-parse', 'HEAD').stdout.trim(), at.commit)
})

// Contraste del cierre del 605, ítem 8: con la rama en un fork, traerla a mano no destraba review-take, que vuelve a
// preguntarle a origin. El mensaje nombra la salida que sí hay.
test('con la rama fuera de origin, traerla a mano no destraba y el mensaje manda a revisar a mano', () => {
  const at = reviewBench('605-fork', 'sidecar', { push: false })
  ok(at.api2, 'remote', 'add', 'fork', at.api1)
  ok(at.api2, 'fetch', '-q', 'fork', 'task/dividir:refs/remotes/fork/task/dividir')
  ok(at.api2, 'branch', 'task/dividir', 'refs/remotes/fork/task/dividir')
  const refused = take(at)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /la rama task\/dividir no está en origin de /)
  assert.match(refused.stderr,
    /revisala a mano y cerrala con ops done <planning> dividir --fields <archivo> --reviewer/)
  assert.doesNotMatch(refused.stderr, /traela a mano/)
})

// Caso 628: el commit suelto que review-take puede dejar atrás es el que origin alguna vez publicó en la rama de la
// reserva, y eso lo dice el reflog de esa rama, no el WIP, que la sesión escribe.
function looseAfterTake(label) {
  const at = reviewBench(label, 'sidecar')
  assert.equal(take(at).status, 0)
  fs.writeFileSync(path.join(at.tree, 'nota-de-beto.js'), 'x\n')
  ok(at.tree, 'add', '--', 'nota-de-beto.js')
  ok(at.tree, 'commit', '-q', '-m', 'nota de beto')
  return { at, loose: git(at.tree, 'rev-parse', 'HEAD').stdout.trim() }
}
const writeWipCommit = (at, sha) => fs.writeFileSync(path.join(at.p2, 'wip', 'b1.md'),
  wipOf(at).replace(/^commit: .*$/m, `commit: ${sha}`))
const reached = (at, sha) => git(at.api2, 'for-each-ref', '--contains', sha).stdout.trim()

test('con el commit suelto escrito en el WIP, review-take se niega y el commit sigue donde estaba', () => {
  const { at, loose } = looseAfterTake('628-forged')
  built(at.api1, at.rel)
  writeWipCommit(at, loose)
  const refused = take(at)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /commits que ningún ref alcanza/)
  assert.equal(git(at.tree, 'rev-parse', 'HEAD').stdout.trim(), loose, 'movió el árbol y dejó el commit colgado')
})

test('un commit suelto que fue la punta de otra rama remota no habilita mover', () => {
  const { at, loose } = looseAfterTake('628-other-branch')
  ok(at.api2, 'update-ref', 'refs/remotes/origin/otra', loose)
  ok(at.api2, 'update-ref', 'refs/remotes/origin/otra', 'refs/remotes/origin/main')
  assert.equal(reached(at, loose), '', 'el suelto no lo alcanza ningún ref')
  built(at.api1, at.rel)
  const refused = take(at)
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /commits que ningún ref alcanza/)
  assert.equal(git(at.tree, 'rev-parse', 'HEAD').stdout.trim(), loose)
})

test('la punta que el clon ya tenía cuenta aunque no tenga entrada propia en el reflog', () => {
  const at = reviewBench('628-first-column', 'sidecar')
  assert.equal(take(at).status, 0)
  // Como un clon que trajo la rama sin anotarla: el fetch siguiente la deja sólo como punta vieja de su entrada.
  fs.rmSync(path.join(at.api2, '.git', 'logs', 'refs', 'remotes', 'origin', 'task', 'dividir'))
  const fixed = built(at.api1, at.rel)
  const moved = take(at)
  assert.equal(moved.status, 0, said(moved))
  assert.equal(git(at.tree, 'rev-parse', 'HEAD').stdout.trim(), fixed)
  assert.equal(reached(at, at.commit), '', 'la punta que dejó atrás era la reescrita, que ya no alcanza ningún ref')
})

// Caso 634: dentro de una línea, quien revisa toma la tarea con `--line`, como `context`, `claim` y `done`. El WIP es
// el del runner de la línea, y una línea que no está declarada se niega sin escribir nada.
test('con --line, review-take escribe el WIP del runner de la línea y se niega con una línea no declarada', () => {
  const at = reviewBench('634-take-line', 'sidecar')
  assert.equal(as(REVIEWER, at.two, ['line', at.two, 'pagos', 'api']).status, 0)
  const taken = as(REVIEWER, at.two, ['review-take', at.p2, 'dividir', '--line', 'pagos', '--json'])
  assert.equal(taken.status, 0, said(taken))
  assert.equal(JSON.parse(taken.stdout).wipFile, 'wip/b1-line-pagos.md')
  assert.ok(!fs.existsSync(path.join(at.p2, 'wip', 'b1.md')), 'no escribe el WIP de la principal')
  const context = JSON.parse(as(REVIEWER, at.two, ['context', at.p2, '--line', 'pagos', '--json']).stdout)
  assert.equal(context.task && context.task.slug, 'dividir')
  assert.equal(context.wip && context.wip.phase, 'Review')
  const unknown = as(REVIEWER, at.two, ['review-take', at.p2, 'restar', '--line', 'otra'])
  assert.equal(unknown.status, 2, said(unknown))
  assert.match(said(unknown), /la línea otra no está declarada/)
  const lineWip = path.join(at.p2, 'wip', 'b1-line-pagos.md')
  assert.doesNotMatch(fs.readFileSync(lineWip, 'utf8'), /^status: IDLE$/m)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  const closed = as(REVIEWER, at.two, ['done', at.p2, 'dividir', '--fields', fields, '--line', 'pagos', '--reviewer'])
  assert.equal(closed.status, 0, said(closed))
  assert.match(fs.readFileSync(lineWip, 'utf8'), /^status: IDLE$/m, 'el WIP de la línea, en IDLE')
  assert.ok(!fs.existsSync(path.join(at.p2, 'wip', 'b1.md')), 'no escribe el WIP de la principal')
})

// Caso 709: la orden se sigue tal como sale impresa, que es lo que hace quien revisa a mano.
test('con --line, la orden de cierre que dictan review-take, context y la ayuda lleva la línea', () => {
  const at = reviewBench('709-line-closing', 'sidecar')
  assert.equal(as(REVIEWER, at.two, ['line', at.two, 'pagos', 'api']).status, 0)
  const taken = as(REVIEWER, at.two, ['review-take', at.p2, 'dividir', '--line', 'pagos'])
  assert.equal(taken.status, 0, said(taken))
  const dictated = (/cerrala con (ops done .* --reviewer);/.exec(taken.stdout) || [])[1]
  assert.equal(dictated, 'ops done <planning> dividir --fields <archivo> --line pagos --reviewer', taken.stdout)
  const shown = as(REVIEWER, at.two, ['context', at.p2, '--line', 'pagos']).stdout
  assert.ok(shown.includes(`\nCLAIM  en Review de ana: cerrala con ${dictated}\n`), shown)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  const args = dictated.split(' ').slice(1).map((word) => ({ '<planning>': at.p2, '<archivo>': fields })[word] || word)
  const closed = as(REVIEWER, at.two, args)
  assert.equal(closed.status, 0, said(closed))
  assert.match(fs.readFileSync(path.join(at.p2, 'wip', 'b1-line-pagos.md'), 'utf8'), /^status: IDLE$/m)
  assert.ok(!fs.existsSync(at.tree), 'el árbol de la revisión, retirado')
  assert.doesNotMatch(said(closed), /sigue en .*-dividir|Dejá el WIP en status: IDLE/)
  assert.match(run(['help']).stdout, /^ {2}ops review-take <planning-dir> <tarea> \[--line <nombre>\] \[--json\]$/m)
})

test('con la línea en CAUCE_RUNNER y sin la bandera, la orden también la nombra y done la acepta', () => {
  const at = reviewBench('709-line-held', 'sidecar')
  assert.equal(as(REVIEWER, at.two, ['line', at.two, 'pagos', 'api']).status, 0)
  const held = { ...REVIEWER, CAUCE_RUNNER: 'b1#line/pagos' }
  const taken = as(held, at.two, ['review-take', at.p2, 'dividir'])
  assert.equal(taken.status, 0, said(taken))
  assert.match(taken.stdout, /cerrala con ops done <planning> dividir --fields <archivo> --line pagos --reviewer;/)
  const fields = path.join(at.root, 'campos.txt')
  fs.writeFileSync(fields, FIELDS)
  const closed = as(held, at.two, ['done', at.p2, 'dividir', '--fields', fields, '--line', 'pagos', '--reviewer'])
  assert.equal(closed.status, 0, said(closed))
  assert.match(fs.readFileSync(path.join(at.p2, 'wip', 'b1-line-pagos.md'), 'utf8'), /^status: IDLE$/m)
})

test('sin la rama en origin, el mensaje con --line manda a cerrar con la línea', () => {
  const at = reviewBench('709-line-fork', 'sidecar', { push: false })
  assert.equal(as(REVIEWER, at.two, ['line', at.two, 'pagos', 'api']).status, 0)
  const refused = as(REVIEWER, at.two, ['review-take', at.p2, 'dividir', '--line', 'pagos'])
  assert.equal(refused.status, 1, said(refused))
  assert.match(refused.stderr, /cerrala con ops done <planning> dividir --fields <archivo> --line pagos --reviewer\./)
})

test('review-take ve la reserva que pasó a Review sin que quien revisa haya integrado', () => {
  const at = reviewBench('641-take-fresh', 'sidecar', { review: false })
  const moved = as(ANA, at.one, ['review', at.p1, 'dividir', '--pr', 'https://example.com/pr/7'])
  assert.equal(moved.status, 0, said(moved))
  // Quien revisa no integró: en su disco la reserva de ana todavía no está.
  assert.equal(fs.existsSync(path.join(at.b, 'people/ana/claims/dividir.md')), false)
  const taken = take(at)
  assert.equal(taken.status, 0, said(taken))
  assert.equal(JSON.parse(taken.stdout).commit, at.commit)
})
