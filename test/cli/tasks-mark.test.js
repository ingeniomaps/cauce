'use strict'

// Caso 617: el sync del dueño marca `status: consolidated` y archiva las entradas de `done/` del árbol que el
// `origin/<main>` de ops ya tiene con su `owner`, y lo marcado sale con la publicación siguiente.

const { git, ok, rev, write, sync, commitAll } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const P = require('../../engine/planning/parser')
const { TODAY } = require('../../engine/cli/io')
const { ANA, OTHER, said, as, consolidate, onBare, bench, milestone, task } = require('../support/consolidate-bench')

const archived = (slug) => `archive/${TODAY()}/done/${slug}.md`
const exists = (dir, rel) => fs.existsSync(path.join(dir, rel))
// El PR de consolidación mergeado desde otra máquina: el `origin/main` de m1 queda viejo hasta que sync lo traiga.
function merge(at, branch = 'consolidate/ana/cobros') {
  ok(at.one, 'push', '-q', 'origin', branch)
  ok(at.two, 'fetch', '-q', 'origin', branch)
  ok(at.two, 'push', '-q', 'origin', 'FETCH_HEAD:main')
  ok(at.two, 'pull', '-q')
}
// Lo que ops recibe en `main` sin consolidate: una entrada escrita a mano, como un PR que la trajo.
function toOps(at, slug, text) {
  write(at.two, `planning/done/${slug}.md`, text)
  ok(at.two, 'add', '--', `planning/done/${slug}.md`)
  ok(at.two, '-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '-m', `ops ${slug}`)
  ok(at.two, 'push', '-q', 'origin', 'main')
}

test('después del merge, el sync de ana marca y archiva lo que ops tiene, con el main local atrás, en los dos modos',
  () => {
    for (const mode of ['sidecar', 'embedded']) {
      const at = bench(`mark-${mode}`, mode)
      at.close('sumar')
      at.close('contar')
      assert.equal(consolidate(at).status, 0, mode)
      merge(at)
      const local = rev(at.one, 'refs/heads/main')
      const synced = sync(at.one, ANA)
      assert.equal(synced.status, 0, `${mode}: ${said(synced)}`)
      assert.match(synced.stdout, /2 entrada\(s\) que ops ya tiene, marcadas status: consolidated y archivadas en /)
      assert.match(synced.stdout, /\((contar, sumar|sumar, contar)\): salen con lo próximo que publiques$/m, mode)
      assert.equal(rev(at.one, 'refs/heads/main'), local, `${mode}: el main local de ops no se tocó`)
      for (const slug of ['sumar', 'contar']) {
        assert.equal(exists(at.a, `done/${slug}.md`), false, `${mode}: done/${slug}.md ya no está`)
        assert.equal(exists(at.a, archived(slug)), true, `${mode}: ${archived(slug)} sí`)
        const text = fs.readFileSync(path.join(at.a, archived(slug)), 'utf8')
        assert.match(text, /^ {2}status: consolidated$/m, `${mode}: el archivado lleva la marca`)
      }
      const entry = P.readDone(path.join(at.a, 'archive', TODAY())).entries.find((one) => one.slug === 'sumar')
      assert.equal(entry.owner, 'ana', `${mode}: la entrada marcada conserva owner: ana`)
      const now = as(ANA, at.one, ['tasks', 'sync', at.one, '--now'])
      assert.equal(now.status, 0, `${mode}: ${said(now)}`)
      assert.match(now.stdout, /4 ruta\(s\)/, `${mode}: la marca sale propia, sin quedar afuera`)
      assert.equal(onBare(at.remote, 'tasks', archived('sumar')).status, 0, `${mode}: el archivado llegó`)
      assert.notEqual(onBare(at.remote, 'tasks', 'done/sumar.md').status, 0, `${mode}: y el original se fue`)
      const again = sync(at.one, ANA)
      assert.doesNotMatch(again.stdout, /marcadas/, `${mode}: lo archivado no se vuelve a marcar`)
      const redo = consolidate(at)
      assert.equal(redo.status, 0, `${mode}: ${said(redo)}`)
      assert.match(redo.stdout, /ops ya tiene todo lo de cobros/, mode)
    }
  })

// Caso 610, revisión 1: si el mismo sync que marca publica el cierre del día, lo marcado ya salió con él.
test('cuando el sync que marca publica el cierre del día, no promete que lo marcado sale después', (t) => {
  const now = new Date()
  if (now.getHours() * 60 + now.getMinutes() === 0) return t.skip('minuto de medianoche')
  const at = bench('mark-closing')
  at.close('sumar')
  at.close('contar')
  assert.equal(consolidate(at).status, 0)
  merge(at)
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: '00:00' } }, null, 2))
  ok(at.one, '-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '-m', 'hora de cierre', '--', file)
  const synced = sync(at.one, ANA)
  assert.equal(synced.status, 0, said(synced))
  assert.match(synced.stdout, /\((contar, sumar|sumar, contar)\): salieron con el cierre del día$/m)
  assert.doesNotMatch(synced.stdout, /salen con lo próximo que publiques/)
  assert.equal(onBare(at.remote, 'tasks', archived('sumar')).status, 0, 'el archivado salió con el cierre')
  return undefined
})

test('sin la entrada en ops, o con la de beto en planning/done/sumar.md, la de ana queda sin marcar y en done/', () => {
  const at = bench('mark-not-in-ops')
  at.close('sumar')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
  const alone = sync(at.one, ANA)
  assert.equal(alone.status, 0, said(alone))
  assert.equal(exists(at.a, 'done/sumar.md'), true, 'una entrada que ops no tiene queda en done/')
  // Sin ops de por medio no hay nada que decir: el aviso de volver a consolidar es para lo que ops tiene de ana.
  assert.doesNotMatch(alone.stdout, /no se marcó/)
  assert.equal(fs.existsSync(path.join(at.a, 'archive', TODAY(), 'done')), false)
  toOps(at, 'sumar', '- [x] **sumar** (epic: 001) — Hace sumar\n  owner: beto\n')
  const other = sync(at.one, ANA)
  assert.equal(other.status, 0, said(other))
  assert.doesNotMatch(other.stdout, /marcadas|no se marcó/)
  assert.equal(exists(at.a, 'done/sumar.md'), true, 'con la de beto en ops, la de ana no se marca')
  assert.doesNotMatch(fs.readFileSync(path.join(at.a, 'done/sumar.md'), 'utf8'), /status:/)
})

test('la entrada con owner: beto queda igual en la máquina de ana, aunque ops la tenga', () => {
  const at = bench('mark-foreign')
  const p2 = at.p2
  assert.equal(as(OTHER, at.two, ['claim', p2, 'restar']).status, 0)
  assert.equal(as(OTHER, at.two, ['done', p2, 'restar', '--fields', at.fields]).status, 0)
  assert.equal(as(OTHER, at.two, ['tasks', 'sync', at.two, '--now']).status, 0)
  const text = fs.readFileSync(path.join(at.b, 'done/restar.md'), 'utf8')
  toOps(at, 'restar', text)
  assert.equal(sync(at.one, ANA).status, 0)
  assert.equal(fs.readFileSync(path.join(at.a, 'done/restar.md'), 'utf8'), text, 'la de beto, igual')
  assert.equal(exists(at.a, archived('restar')), false)
})

test('una entrada propia cambiada en disco y sin publicar no se marca, y se dice', () => {
  const at = bench('mark-dirty')
  at.close('sumar')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
  const text = fs.readFileSync(path.join(at.a, 'done/sumar.md'), 'utf8')
  toOps(at, 'sumar', text)
  fs.writeFileSync(path.join(at.a, 'done/sumar.md'), `${text}  decisions: n/a\n`)
  const synced = sync(at.one, ANA)
  assert.equal(synced.status, 0, said(synced))
  assert.match(synced.stdout, /! done\/sumar\.md: ops ya la tiene y no se marcó \(en disco no está como en el árbol /)
  assert.equal(exists(at.a, 'done/sumar.md'), true)
  assert.equal(exists(at.a, archived('sumar')), false)
})

test('después de archivar, context no ofrece sumar y check no la da por reusada', () => {
  const at = bench('mark-live-milestone')
  at.close('sumar')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
  toOps(at, 'sumar', fs.readFileSync(path.join(at.a, 'done/sumar.md'), 'utf8'))
  assert.equal(sync(at.one, ANA).status, 0)
  assert.equal(exists(at.a, archived('sumar')), true)
  ok(at.one, 'pull', '-q', 'origin', 'main')
  const context = as(ANA, at.one, ['context', at.p1])
  assert.equal(context.status, 0, said(context))
  assert.match(context.stdout, /^TASK {3}contar /m, 'ofrece la que sigue')
  // La épica 001 queda abierta porque ops recibió la entrada a mano: ese error no es de este caso.
  const checked = as(ANA, at.one, ['check', at.p1])
  assert.match(said(checked), /sumar está en su hito y en done\/sumar\.md: cerrada, pendiente de archivar/)
  assert.doesNotMatch(said(checked), /ya está cerrada en ops|nace hecha|dice status: consolidated/)
})

test('check avisa la entrada marcada que ops ya no tiene, y no la que sólo el checkout no bajó', () => {
  const at = bench('mark-reverted')
  at.close('sumar')
  at.close('contar')
  assert.equal(consolidate(at).status, 0)
  merge(at)
  assert.equal(sync(at.one, ANA).status, 0)
  const behind = as(ANA, at.one, ['check', at.p1])
  assert.doesNotMatch(said(behind), /dice status: consolidated/, 'el main local atrás no es un PR revertido')
  ok(at.two, 'rm', '-q', 'planning/done/sumar.md')
  ok(at.two, '-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '-m', 'revert sumar')
  ok(at.two, 'push', '-q', 'origin', 'main')
  ok(at.one, 'pull', '-q', 'origin', 'main')
  const reverted = as(ANA, at.one, ['check', at.p1])
  assert.match(said(reverted), new RegExp(`⚠ ${archived('sumar')}: dice status: consolidated y ops no tiene sumar `
    + 'en done/ \\(ni el checkout ni origin/main\\)'))
  assert.doesNotMatch(said(reverted), /contar.md: dice status/)
  assert.equal(git(at.one, 'status', '--porcelain', '--', 'planning').stdout, '')
})

// Revisión 1 del caso: lo que el sync no puede dar por consolidado.
// Revisión 2: el texto de ops y el del árbol pueden diferir sin que consolidate vuelva a llevarlo, así que la marca
// sale igual y lo dice una vez.
const edit = (file, change) => fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')))
const DIFFERS = {
  tree: { said: 'difiere en qa', before: (at) => {
    edit(path.join(at.a, 'done/sumar.md'), (text) => text.replace('qa: ', 'qa: CORREGIDO '))
    assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
  } },
  ops: { said: 'difiere en qa', during: (at) => edit(path.join(at.two, 'planning/done/sumar.md'),
    (text) => text.replace('qa: ', 'qa: EN-PR ')) },
  trailing: { said: 'sólo cambian espacios o saltos de línea', during: (at) => edit(path.join(at.two,
    'planning/done/sumar.md'), (text) => `${text.trimEnd()}\n\n`) },
  para: { said: 'difiere fuera de los campos', during: (at) => edit(path.join(at.two, 'planning/done/sumar.md'),
    (text) => `${text.trimEnd()}\n\nNota agregada en el PR: ojo con el redondeo.\n`) },
  upper: { said: 'difiere en decisions', during: (at) => edit(path.join(at.two, 'planning/done/sumar.md'),
    (text) => `${text.trimEnd()}\n  Decisions: revisado en el PR\n`) },
}
for (const [name, one] of Object.entries(DIFFERS)) {
  test(`con otro texto en ops (${name}), se archiva igual y se avisa una vez`, () => {
    const at = bench(`mark-differs-${name}`)
    at.close('sumar')
    at.close('contar')
    assert.equal(consolidate(at).status, 0, name)
    if (one.before) one.before(at)
    ok(at.one, 'push', '-q', 'origin', 'consolidate/ana/cobros')
    ok(at.two, 'fetch', '-q', 'origin', 'consolidate/ana/cobros')
    ok(at.two, 'checkout', '-q', 'FETCH_HEAD')
    if (one.during) {
      one.during(at)
      ok(at.two, '-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '-am', `en el PR (${name})`)
    }
    ok(at.two, 'push', '-q', 'origin', 'HEAD:main')
    const first = sync(at.one, ANA)
    assert.equal(first.status, 0, `${name}: ${said(first)}`)
    const warning = `! done/sumar.md: ops tiene otro texto (${one.said}) y se archivó con el de acá; si la `
      + 'corrección importa, llevala a ops con un PR a mano'
    assert.equal(first.stdout.split(warning).length - 1, 1, `${name}: el aviso sale una vez\n${first.stdout}`)
    assert.doesNotMatch(first.stdout, /no se marcó|volvé a correr ops tasks consolidate/, name)
    assert.doesNotMatch(first.stdout, /done\/contar\.md: ops tiene otro texto/, `${name}: contar coincide`)
    assert.equal(exists(at.a, 'done/sumar.md'), false, name)
    assert.equal(exists(at.a, archived('sumar')), true, name)
    const second = sync(at.one, ANA)
    assert.doesNotMatch(second.stdout, /ops tiene otro texto/, `${name}: no se repite`)
  })
}

test('en embebido, con el main de ops borrado en origin, no se marca con el origin/main viejo', () => {
  const at = bench('mark-main-gone', 'embedded')
  at.close('sumar')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
  toOps(at, 'sumar', fs.readFileSync(path.join(at.a, 'done/sumar.md'), 'utf8'))
  ok(at.one, 'fetch', '-q', 'origin', 'main')
  ok(at.ops, 'update-ref', '-d', 'refs/heads/main')
  const synced = sync(at.one, ANA)
  assert.equal(synced.status, 0, said(synced))
  assert.match(synced.stdout, /! no se pudo traer main de ops: origin no tiene main/)
  assert.equal(exists(at.a, 'done/sumar.md'), true)
  assert.equal(exists(at.a, archived('sumar')), false)
})

test('una ruta de ops que es una carpeta no corre la lectura de las entradas que siguen', () => {
  const at = bench('mark-tree-object')
  at.close('sumar')
  at.close('contar')
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
  write(at.two, 'planning/done/contar.md/nota.md', 'una carpeta con el nombre de la entrada\n')
  ok(at.two, 'add', '--', 'planning/done/contar.md/nota.md')
  toOps(at, 'sumar', fs.readFileSync(path.join(at.a, 'done/sumar.md'), 'utf8'))
  const synced = sync(at.one, ANA)
  assert.equal(synced.status, 0, said(synced))
  assert.equal(exists(at.a, archived('sumar')), true, 'sumar, que va después de contar, se marca')
  assert.equal(exists(at.a, 'done/contar.md'), true, 'contar no')
})

// Revisión 3: lo marca cualquier comando que integra, y cada uno lo dice en su salida, no sólo `ops tasks sync`.
for (const [name, command] of Object.entries({
  now: (at) => as(ANA, at.one, ['tasks', 'sync', at.one, '--now']),
  claim: (at) => as(ANA, at.one, ['claim', at.p1, 'ana.caja']),
})) {
  test(`${name} nombra lo que marcó y avisa una vez del texto distinto`, () => {
    const at = bench(`mark-announce-${name}`)
    // Un hito global de ana: reclamarlo publica en el momento, que es lo que esta prueba necesita de claim.
    const free = task('caja', '001').replace('(epic: 001) ', '')
    write(at.a, 'global/backlog/ana.caja.md', milestone('ana.caja', [free], 'ana'))
    commitAll(at.a, 'hito global')
    ok(at.a, 'push', '-q', 'origin', 'tasks')
    at.close('sumar')
    assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
    const text = fs.readFileSync(path.join(at.a, 'done/sumar.md'), 'utf8')
    toOps(at, 'sumar', text.replace('qa: ', 'qa: EN-OPS '))
    const ran = command(at)
    assert.equal(ran.status, 0, `${name}: ${said(ran)}`)
    assert.equal(said(ran).split('1 entrada(s) que ops ya tiene, marcadas status: consolidated y archivadas en '
      + `archive/${TODAY()}/ (sumar)`).length - 1, 1, `${name}: nombra lo marcado una vez\n${said(ran)}`)
    assert.equal(said(ran).split('! done/sumar.md: ops tiene otro texto (difiere en qa) y se archivó con el de acá')
      .length - 1, 1, `${name}: avisa una vez`)
    // Ya salieron en esta publicación: la línea no puede decir que salen con la próxima.
    assert.match(said(ran), new RegExp(`archivadas en archive/${TODAY()}/ \\(sumar\\)$`, 'm'), name)
    assert.equal(exists(at.a, archived('sumar')), true, name)
    assert.equal(onBare(at.remote, 'tasks', archived('sumar')).status, 0, `${name}: y salió con esa publicación`)
  })
}

// Contraste del caso: una entrada que ya dice `status` no es de las que este paso marca, aunque ops la tenga.
test('una entrada que ya dice status: consolidated en done/ queda como está, sin otra línea de status', () => {
  const at = bench('mark-already-status')
  at.close('sumar')
  const file = path.join(at.a, 'done/sumar.md')
  fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8').trimEnd()}\n  status: consolidated\n`)
  assert.equal(as(ANA, at.one, ['tasks', 'sync', at.one, '--now']).status, 0)
  const text = fs.readFileSync(file, 'utf8')
  toOps(at, 'sumar', text)
  const synced = sync(at.one, ANA)
  assert.equal(synced.status, 0, said(synced))
  assert.doesNotMatch(synced.stdout, /marcadas/)
  assert.equal(fs.readFileSync(file, 'utf8'), text, 'igual, byte por byte')
  assert.equal(exists(at.a, archived('sumar')), false)
})
