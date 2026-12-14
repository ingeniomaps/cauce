'use strict'

// Caso 637: la migración de la cola de ops al árbol, por la CLI, en un banco de dos máquinas.

const { run } = require('../support/environment')
const { WHO, git, ok, write, commitAll, machines } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] } }, leads: { global: ['beto'] } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const TEAMMATE = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'b1' }
const said = (result) => `${result.stdout}\n${result.stderr}`
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const QUEUE = '# Backlog\n\nLa prosa de la instancia se queda.\n\n## Hito cobros — Cobros\n\n'
  + '- [ ] **cobrar** [lite] — Cobra. _Aceptación: cobra._ (service: api)\n'
const SHIPPING = '---\norder: 20\n---\n\n## Hito envios — Envíos\n\n'
  + '- [ ] **enviar** [lite] — Envía. _Aceptación: envía._ (service: api)\n'

function bench(label, mode = 'sidecar') {
  const at = machines(label, mode, { people: TEAM })
  const planning = path.join(at.one, 'planning')
  fs.writeFileSync(path.join(planning, 'BACKLOG.md'), QUEUE)
  write(planning, 'backlog/envios.md', SHIPPING)
  commitAll(at.one, 'cola de antes')
  return { ...at, planning }
}
const migrate = (at, ...args) => as(ANA, at.one, ['tasks', 'migrate', at.one, ...args])
const published = (at, rel) => git(at.remote, 'show', `tasks:${rel}`)

test('sin --apply lista lo que movería y no escribe nada', () => {
  const at = bench('637-dry')
  const before = { ops: git(at.one, 'status', '--porcelain').stdout, tree: git(at.a, 'status', '--porcelain').stdout }
  const listed = migrate(at, '--to', 'teams/pagos')
  assert.equal(listed.status, 0, said(listed))
  assert.match(listed.stdout, /cobros → teams\/pagos\/backlog\/ana\.cobros\.md \(1 tarea\(s\)\)/)
  assert.match(listed.stdout, /envios → teams\/pagos\/backlog\/ana\.envios\.md \(1 tarea\(s\)\)/)
  assert.match(listed.stdout, /--apply/)
  const after = { ops: git(at.one, 'status', '--porcelain').stdout, tree: git(at.a, 'status', '--porcelain').stdout }
  assert.deepEqual(after, before)
})

test('con --apply publica los hitos en el árbol y los saca de ops, en los dos modos', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = bench(`637-apply-${mode}`, mode)
    const moved = migrate(at, '--to', 'teams/pagos', '--apply')
    assert.equal(moved.status, 0, `${mode}: ${said(moved)}`)
    const firstMilestone = published(at, 'teams/pagos/backlog/ana.cobros.md')
    assert.equal(firstMilestone.status, 0, `${mode}: no salió el hito`)
    assert.match(firstMilestone.stdout, /^## Hito ana\.cobros — Cobros$/m, mode)
    assert.match(firstMilestone.stdout, /^- \[ \] \*\*cobrar\*\* \[lite\]/m, `${mode}: la tarea conserva su nombre`)
    assert.match(published(at, 'teams/pagos/backlog/ana.envios.md').stdout, /^order: 20$/m, mode)
    const queue = fs.readFileSync(path.join(at.planning, 'BACKLOG.md'), 'utf8')
    assert.doesNotMatch(queue, /## Hito cobros/, `${mode}: el hito sigue en ops`)
    assert.match(queue, /La prosa de la instancia se queda\./, mode)
    assert.ok(!fs.existsSync(path.join(at.planning, 'backlog', 'envios.md')), `${mode}: backlog/envios.md sigue`)
    assert.match(moved.stdout, /commitealo en ops/, mode)
    const queued = JSON.parse(as(ANA, at.one, ['context', at.planning, '--json']).stdout)
    assert.ok(!(queued.task && queued.task.slug === 'cobrar' && !queued.task.base), `${mode}: se ofrece desde ops`)
  }
})

test('check avisa mientras ops tiene cola en modo de tareas, y deja de avisar al migrarla', () => {
  const at = bench('637-check')
  assert.match(said(as(ANA, at.one, ['check', at.planning])),
    /el planning\/ de ops tiene 2 hito\(s\) en cola con el modo de tareas prendido: .*ops tasks migrate/)
  assert.equal(migrate(at, '--to', 'people/ana', '--apply').status, 0)
  assert.doesNotMatch(said(as(ANA, at.one, ['check', at.planning])), /el planning\/ de ops tiene/)
})

test('a people/<yo> los hitos van sin prefijo', () => {
  const at = bench('637-own')
  const moved = migrate(at, '--to', 'people/ana', '--apply')
  assert.equal(moved.status, 0, said(moved))
  assert.match(published(at, 'people/ana/backlog/cobros.md').stdout, /^## Hito cobros — Cobros$/m)
})

test('se niega con trabajo en curso, otro alcance, un nombre que choca o sin --to, y no escribe nada', () => {
  const at = bench('637-refuse')
  const untouched = () => {
    assert.equal(published(at, 'teams/pagos/backlog/ana.cobros.md').status, 128, 'publicó')
    assert.match(fs.readFileSync(path.join(at.planning, 'BACKLOG.md'), 'utf8'), /## Hito cobros/)
  }
  const usage = migrate(at)
  assert.equal(usage.status, 2, said(usage))
  assert.match(said(usage), /falta --to/)
  for (const [to, why] of [['people/beto', /people\/beto no es tuyo/], ['global', /global no lo podés crear/],
    ['teams/envios', /teams\/envios no lo podés crear/], ['afuera', /no es un alcance/]]) {
    const refused = migrate(at, '--to', to, '--apply')
    assert.equal(refused.status, 1, `${to}: ${said(refused)}`)
    assert.match(said(refused), why, to)
  }
  untouched()
  write(at.a, 'teams/pagos/backlog/ana.cobros.md', '---\norder: 1\n---\n\n## Hito ana.cobros — Otro\n')
  commitAll(at.a, 'ya existe')
  ok(at.a, 'push', '-q', 'origin', 'tasks')
  const clash = migrate(at, '--to', 'teams/pagos', '--apply')
  assert.equal(clash.status, 1, said(clash))
  assert.match(said(clash), /teams\/pagos\/backlog\/ana\.cobros\.md ya está en el árbol/)
  assert.match(fs.readFileSync(path.join(at.planning, 'BACKLOG.md'), 'utf8'), /## Hito cobros/)
  const other = bench('637-busy')
  assert.equal(as(ANA, other.one, ['claim', other.planning, 'cobrar']).status, 0)
  const busy = migrate(other, '--to', 'teams/pagos', '--apply')
  assert.equal(busy.status, 1, said(busy))
  assert.match(said(busy), /cobrar está tomada en ops/)
  assert.match(fs.readFileSync(path.join(other.planning, 'BACKLOG.md'), 'utf8'), /## Hito cobros/)
  // Sin el reclamo, el WIP que sigue apuntándola también la frena.
  fs.rmSync(path.join(other.planning, 'claims', 'cobrar.md'))
  write(other.planning, 'wip/r1.md', '---\nstatus: ACTIVE\ntask: cobrar\nphase: Build\nservice: api\n---\n')
  const working = migrate(other, '--to', 'teams/pagos')
  assert.equal(working.status, 1, said(working))
  assert.match(said(working), /cobrar está tomada en ops/)
})

test('sin la clave tasks, migrate se niega y check no avisa de la cola de ops', () => {
  const at = bench('637-plain')
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete config.tasks
  fs.writeFileSync(file, JSON.stringify(config, null, 2))
  const refused = migrate(at, '--to', 'teams/pagos')
  assert.equal(refused.status, 2, said(refused))
  assert.match(said(refused), /el modo de tareas no está prendido/)
  assert.doesNotMatch(said(as(ANA, at.one, ['check', at.planning])), /el planning\/ de ops tiene/)
})

test('sin cola en ops no hay nada que migrar, y un archivo de backlog/ con dos hitos se niega', () => {
  const at = bench('637-edges')
  fs.writeFileSync(path.join(at.planning, 'BACKLOG.md'), '# Backlog\n')
  fs.rmSync(path.join(at.planning, 'backlog', 'envios.md'))
  const empty = migrate(at, '--to', 'people/ana')
  assert.equal(empty.status, 0, said(empty))
  // Caso 715: ya no afirma que no quedan acciones humanas, que no miraba la tabla; lo que se queda lo dice aparte.
  assert.match(empty.stdout, /^= no hay nada que migrar del planning\/ de ops$/m)
  const second = '\n## Hito otro — Otro\n\n- [ ] **otra** [lite] — Hace. _Aceptación: anda._\n'
  write(at.planning, 'backlog/doble.md', `${SHIPPING}${second}`)
  const doubled = migrate(at, '--to', 'people/ana')
  assert.equal(doubled.status, 1, said(doubled))
  assert.match(said(doubled), /backlog\/doble\.md tiene 2 hitos: partilo/)
})

test('lo propio pendiente que no es de la migración no la tira abajo: sale como aviso, y el hito no vuelve', () => {
  const at = bench('637-left')
  fs.writeFileSync(path.join(at.a, 'people/beto/b1'), 'editado por ana\n')
  const moved = migrate(at, '--to', 'people/ana', '--apply')
  assert.equal(moved.status, 0, said(moved))
  assert.match(moved.stdout, /⚠ siguen sin publicar, y no son de esta migración: people\/beto\/b1/)
  assert.equal(git(at.remote, 'show', 'tasks:people/ana/backlog/cobros.md').status, 0)
  assert.doesNotMatch(git(at.a, 'status', '--porcelain').stdout, /backlog\/cobros\.md/, 'quedó su borrado pendiente')
  assert.doesNotMatch(fs.readFileSync(path.join(at.planning, 'BACKLOG.md'), 'utf8'), /## Hito cobros/)
})

test('la línea de un hito de ops no viaja a un alcance compartido: el equipo lo puede tomar', () => {
  const at = bench('637-line')
  write(at.planning, 'backlog/envios.md', SHIPPING.replace('order: 20', 'line: pagos\norder: 20'))
  commitAll(at.one, 'con línea')
  const moved = migrate(at, '--to', 'teams/pagos', '--apply')
  assert.equal(moved.status, 0, said(moved))
  assert.match(moved.stdout, /sin line: pagos \(las líneas son de una persona, y el alcance es compartido\)/)
  const shipped = git(at.remote, 'show', 'tasks:teams/pagos/backlog/ana.envios.md').stdout
  assert.doesNotMatch(shipped, /^line:/m)
  assert.match(shipped, /^owner: ana$/m)
  // Y desde la otra máquina, alguien del equipo lo toma.
  const synced = as(TEAMMATE, at.two, ['tasks', 'sync', at.two])
  assert.equal(synced.status, 0, said(synced))
  const claimed = as(TEAMMATE, at.two, ['claim', path.join(at.two, 'planning'), 'ana.envios'])
  assert.equal(claimed.status, 0, said(claimed))
})

test('el plan: la línea propia se queda, la ajena se va sin tocar el cuerpo, y el slug se valida una vez', () => {
  const MG = require('../../engine/planning/migrate')
  const body = '\n## Hito envios — Envíos\n\nline: no-es-frontmatter\n\n- [ ] **enviar** [lite] — x. _Aceptación: y._\n'
  const lined = (open) => `${open}\nline: a\nline: pagos\norder: 20\n---\n${body}`
  const plan = (scope, text, lines = new Set()) => MG.plan({ scope, me: 'ana', queue: '# B\n', lines,
    files: [{ file: 'backlog/x.md', text }], busy: new Set(), has: () => false })
  assert.match(plan('people/ana', lined('---'), new Set(['pagos'])).moves[0].text, /^line: pagos$/m)
  for (const open of ['---', '--- ']) {
    const gone = plan('people/ana', lined(open)).moves[0]
    assert.equal(gone.dropped, 'sin line: pagos (no es una línea tuya en el árbol)', open)
    assert.doesNotMatch(gone.text.split('\n---')[0], /^line:/m, `${open}: quedó una línea en el frontmatter`)
    assert.ok(gone.text.endsWith(body), `${open}: tocó el cuerpo`)
    const shared = plan('teams/pagos', lined(open)).moves[0].text
    assert.equal((shared.match(/^---/gm) || []).length, 2, `${open}: duplicó el frontmatter`)
  }
  const named = (heading) => plan('teams/pagos', `## Hito ${heading} — T\n`)
  assert.deepEqual(named('ana.login').moves.map((one) => one.rel), ['teams/pagos/backlog/ana.login.md'])
  assert.deepEqual(named('../z').errors.length, 1)
  assert.match(named('../z').errors[0], /el hito «\.\.\/z» no es un slug/)
  assert.match(plan('people/ana', '## Hito ana.x — X\n').errors[0], /en tu carpeta el prefijo sobra/)
  assert.doesNotMatch(String(named('ana.X').errors[0]), /prefijo sobra/, 'en lo compartido el prefijo no sobra')
  for (const queue of ['# B\n\n## Hito foo — A\n\n## Hito foo — B\n', '# B\n\n## Hito foo — A\n']) {
    const files = queue.includes('— B') ? [] : [{ file: 'backlog/foo.md', text: '## Hito foo — C\n' }]
    const found = MG.plan({ scope: 'people/ana', me: 'ana', queue, files, busy: new Set(), has: () => false })
    assert.match(found.errors.join('\n'), /van los dos a people\/ana\/backlog\/foo\.md/)
  }
  const twice = MG.plan({ scope: 'teams/pagos', me: 'ana', queue: '# B\n', busy: new Set(), has: () => false,
    files: [{ file: 'backlog/a.md', text: '## Hito foo — A\n' },
      { file: 'backlog/b.md', text: '## Hito ana.foo — B\n' }],
  })
  assert.match(twice.errors.join('\n'), /backlog\/b\.md y backlog\/a\.md van los dos a teams\/pagos\/backlog\/ana\.foo/)
  assert.match(plan('teams/pagos', '<!-- ## Hito y — Y -->\n').errors[0], /no tiene un encabezado/)
})

test('si el árbol no acepta un hito, no sale ninguno: el árbol y ops quedan como estaban', () => {
  const at = bench('637-refused')
  write(at.planning, 'backlog/envios.md', SHIPPING.replace('order: 20', 'owner: beto\norder: 20'))
  commitAll(at.one, 'hito ajeno')
  const before = { ops: git(at.one, 'status', '--porcelain').stdout, tree: git(at.a, 'status', '--porcelain').stdout }
  const refused = migrate(at, '--to', 'teams/pagos', '--apply')
  assert.equal(refused.status, 1, said(refused))
  assert.match(said(refused), /no se publicó nada y el árbol quedó como estaba/)
  const after = { ops: git(at.one, 'status', '--porcelain').stdout, tree: git(at.a, 'status', '--porcelain').stdout }
  assert.deepEqual(after, before)
  assert.notEqual(git(at.remote, 'show', 'tasks:teams/pagos/backlog/ana.cobros.md').status, 0)
})
