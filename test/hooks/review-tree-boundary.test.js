'use strict'

// Caso 605: se mide con dos máquinas y repositorios de verdad que el guard abre el árbol de la revisión, y junto a lo
// que tiene que seguir cerrado: otra tarea de la misma persona, el árbol movido de commit, el WIP fuera de Review o en
// IDLE, y la reserva que dejó de estar en Review.

const { blocked } = require('../support/hooks-harness')
const { git, ok } = require('../support/tasks-bench')
const { REVIEWER, as, said, reviewBench } = require('../support/review-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { execute } = require('../../engine/hooks/run')

// El guard corre en este proceso, así que quién soy sale de acá y no del entorno del comando.
function asReviewer(body) {
  const before = { owner: process.env.CAUCE_OWNER, runner: process.env.CAUCE_RUNNER }
  Object.assign(process.env, REVIEWER)
  try { body() } finally {
    for (const [name, value] of [['CAUCE_OWNER', before.owner], ['CAUCE_RUNNER', before.runner]]) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

const opens = (at, file) => assert.doesNotThrow(() => execute('workspace-boundary',
  { cwd: at.two, tool_input: { file_path: file } }), file)
const refused = (at, file) => blocked('workspace-boundary', { cwd: at.two, tool_input: { file_path: file } },
  /fuera de las raíces/)
const wip = (at) => path.join(at.p2, 'wip', 'b1.md')
const edit = (at, from, to) => fs.writeFileSync(wip(at), fs.readFileSync(wip(at), 'utf8').replace(from, to))

test('el árbol de la revisión se abre, y sólo mientras el WIP, la reserva y el commit lo sostienen', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = reviewBench(`605-guard-${mode}`, mode)
    const file = path.join(at.tree, at.rel)
    asReviewer(() => refused(at, file))
    const taken = as(REVIEWER, at.two, ['review-take', at.p2, 'dividir'])
    assert.equal(taken.status, 0, said(taken))
    asReviewer(() => {
      opens(at, file)
      opens(at, path.join(at.tree, 'nuevo.js'))

      // Otra tarea de ana con su árbol suelto en el mismo commit, sin WIP de revisión: cerrado.
      ok(at.api2, 'worktree', 'add', '-q', '--detach', `${fs.realpathSync(at.api2)}-restar`, at.commit)
      refused(at, path.join(`${fs.realpathSync(at.api2)}-restar`, at.rel))
      // Ni con un WIP de revisión sobre ella: su reserva publicada no está en Review.
      const other = path.join(at.p2, 'wip', 'b2.md')
      fs.writeFileSync(other, fs.readFileSync(wip(at), 'utf8').replace(/^task: dividir$/m, 'task: restar'))
      refused(at, path.join(`${fs.realpathSync(at.api2)}-restar`, at.rel))
      fs.unlinkSync(other)

      // El árbol en otro commit ya no es lo que se revisa.
      ok(at.tree, 'checkout', '-q', '--detach', 'HEAD~1')
      refused(at, file)
      ok(at.tree, 'checkout', '-q', '--detach', at.commit)
      opens(at, file)
      // Con el WIP fuera de Review, o en IDLE, se cierra.
      edit(at, 'phase: Review', 'phase: Build')
      refused(at, file)
      edit(at, 'phase: Build', 'phase: Review')
      edit(at, 'status: ACTIVE', 'status: IDLE')
      refused(at, file)
      edit(at, 'status: IDLE', 'status: ACTIVE')
      opens(at, file)
    })
    // Y si ana la saca de Review, también.
    ok(at.a, 'checkout', '-q', 'tasks')
    const claim = path.join(at.a, 'people', 'ana', 'claims', 'dividir.md')
    fs.writeFileSync(claim, fs.readFileSync(claim, 'utf8').replace('phase: review', 'phase: build'))
    ok(at.a, 'add', '--', 'people/ana/claims/dividir.md')
    ok(at.a, 'commit', '-q', '-m', 'fuera de review')
    ok(at.a, 'push', '-q', 'origin', 'tasks')
    assert.equal(as(REVIEWER, at.two, ['tasks', 'sync', at.two]).status, 0)
    assert.match(git(at.b, 'show', 'refs/remotes/origin/tasks:people/ana/claims/dividir.md').stdout, /phase: build/)
    asReviewer(() => refused(at, file))
  }
})

// Caso 627: la tarea cerrada por un tercero —otra persona que revisó con `ops done --reviewer`, que no toca la reserva
// de ana— ya no espera esta revisión, aunque el WIP y la reserva sigan en Review. Se lee del disco, sin integrar.
test('con la tarea cerrada, activa o archivada, el árbol de la revisión se cierra', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const at = reviewBench(`627-closed-${mode}`, mode)
    const file = path.join(at.tree, at.rel)
    assert.equal(as(REVIEWER, at.two, ['review-take', at.p2, 'dividir']).status, 0)
    const done = path.join(at.b, 'done', 'dividir.md')
    fs.mkdirSync(path.dirname(done), { recursive: true })
    fs.writeFileSync(done, '- [x] **dividir** — Hace dividir.\n  owner: ana\n  reviewer: zoe\n')
    asReviewer(() => refused(at, file))
    const archived = path.join(at.b, 'archive', '2026-12-01', 'done', 'dividir.md')
    fs.mkdirSync(path.dirname(archived), { recursive: true })
    fs.renameSync(done, archived)
    asReviewer(() => refused(at, file))
    // Sin la entrada, la revisión vuelve a abrir: lo que cierra es la tarea cerrada y nada más.
    fs.unlinkSync(archived)
    asReviewer(() => opens(at, file))
  }
})
