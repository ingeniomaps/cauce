'use strict'

// Si una tarea tomada se movió, como lo leen `runners` y el aviso de reservas quietas de `check`, con las ramas donde
// `autobuild` commitea de verdad (caso 609).

const { run } = require('../support/environment')
const { mount, git } = require('../support/worktree-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const R = require('../../engine/core/repos')
const CL = require('../../engine/planning/claims')

// Una reserva de 2020: pasaron más de tres días sin esperarlos, y cualquier commit de hoy es posterior.
function reserve(planning, extra = '', started = '2020-01-01') {
  fs.mkdirSync(path.join(planning, 'claims'), { recursive: true })
  fs.writeFileSync(path.join(planning, 'claims', 'alta.md'),
    `---\ntask: alta\nowner: ana@acme.com\nrunner: /w/ana\nstarted: ${started}\nservice: api\n${extra}---\n`)
}

function commitOn(repo, branch, file, ...message) {
  git(repo, 'switch', '-q', '-c', branch)
  fs.writeFileSync(path.join(repo, 'api', file), 'package main\n')
  git(repo, 'add', `api/${file}`)
  git(repo, 'commit', '-q', ...message.flatMap((one) => ['-m', one]))
}

// En la rama en la que esté, con la fecha de committer fijada: así se arma lo que `git log` recorre fuera de orden.
function commitAt(repo, day, file, ...message) {
  fs.writeFileSync(path.join(repo, 'api', file), 'package main\n')
  git(repo, 'add', `api/${file}`)
  spawnSync('git', ['commit', '-q', ...message.flatMap((one) => ['-m', one])],
    { cwd: repo, env: { ...process.env, GIT_COMMITTER_DATE: `${day}T12:00:00Z` } })
}

function seen(planning) {
  const [row] = JSON.parse(run(['runners', planning, '--json']).stdout)
  const idle = JSON.parse(run(['check', planning, '--json']).stdout).warnings
    .filter((one) => /alta sin avanzar/.test(one))
  return { lastCommit: row.lastCommit, idle }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

test('el commit con el trailer de la tarea cuenta en cualquier rama, también con HEAD en ella', () => {
  const { repo, planning } = mount('cauce-609-trailer-')
  reserve(planning)
  commitOn(repo, 'feat/alta', 'alta.go', 'feat: alta', 'Task: alta')

  for (const where of ['en feat/alta', 'en main', 'en work/sumas']) {
    if (where === 'en main') git(repo, 'switch', '-q', 'main')
    if (where === 'en work/sumas') {
      git(repo, 'branch', '-m', 'feat/alta', 'work/sumas')
      git(repo, 'switch', '-q', 'work/sumas')
    }
    const { lastCommit, idle } = seen(planning)
    assert.match(lastCommit, DAY, `con HEAD ${where}, runners no ve el commit de la tarea`)
    assert.deepEqual(idle, [], `con HEAD ${where}, check da por quieta una tarea commiteada`)
  }
})

test('un slug que es prefijo de otro no se lleva los commits del otro', () => {
  const { repo, planning } = mount('cauce-609-prefijo-')
  reserve(planning)
  commitOn(repo, 'feat/alta-x', 'altax.go', 'feat: alta x', 'Task: alta-x')
  git(repo, 'switch', '-q', 'main')

  const { lastCommit, idle } = seen(planning)
  assert.equal(lastCommit, '', 'Task: alta-x no es un commit de alta')
  assert.equal(idle.length, 1)
  assert.match(idle[0], /no hay commits de la tarea/)
})

test('sin trailer, cuentan la rama task/<slug> de ops worktree y la rama que dice la reserva', () => {
  const { repo, planning } = mount('cauce-609-rama-')
  reserve(planning)
  commitOn(repo, 'task/alta', 'alta.go', 'feat: sin trailer')
  git(repo, 'switch', '-q', 'main')
  const worktree = seen(planning)
  assert.match(worktree.lastCommit, DAY, 'runners dejó de contar la rama de ops worktree')
  assert.deepEqual(worktree.idle, [], 'check dejó de contar la rama de ops worktree')

  git(repo, 'branch', '-m', 'task/alta', 'work/publicada')
  const unnamed = seen(planning)
  assert.equal(unnamed.lastCommit, '', 'una rama sin trailer ni nombre de la tarea no es de la tarea')
  assert.equal(unnamed.idle.length, 1)
  reserve(planning, 'branch: work/publicada\n')
  const published = seen(planning)
  assert.match(published.lastCommit, DAY, 'runners no cuenta la rama que dice la reserva')
  assert.deepEqual(published.idle, [], 'check no cuenta la rama que dice la reserva')
})

test('una rama con forma de opción en la reserva no llega a git, y queda la de ops worktree', () => {
  const { base, repo, planning } = mount('cauce-609-opcion-')
  const victim = path.join(base, 'victima.txt')
  fs.writeFileSync(victim, 'trabajo de alguien\n')
  reserve(planning, `branch: --output=${victim}\n`)
  commitOn(repo, 'task/alta', 'alta.go', 'feat: sin trailer')
  git(repo, 'switch', '-q', 'main')

  const { lastCommit, idle } = seen(planning)
  assert.equal(fs.readFileSync(victim, 'utf8'), 'trabajo de alguien\n', 'runners o check vaciaron un archivo')
  assert.match(lastCommit, DAY, 'descartada la rama de la reserva, task/alta tenía que contar')
  assert.deepEqual(idle, [])

  // La segunda defensa, sola: aunque una rama así llegue a `lastCommit`, git no la lee como opción.
  const other = path.join(base, 'otra.txt')
  assert.equal(R.lastCommit(repo, `--output=${other}`), '')
  assert.equal(fs.existsSync(other), false, 'lastCommit dejó que la rama se leyera como opción de git log')
})

test('un commit sin trailer encima de uno viejo con trailer también es avance', () => {
  const { repo, planning } = mount('cauce-609-mezcla-')
  reserve(planning)
  git(repo, 'switch', '-q', '-c', 'task/alta')
  commitAt(repo, '2021-01-01', 'viejo.go', 'feat: alta', 'Task: alta')
  const today = new Date().toISOString().slice(0, 10)
  commitAt(repo, today, 'arreglo.go', 'fix: a mano, sin trailer')
  git(repo, 'switch', '-q', 'main')

  const { lastCommit, idle } = seen(planning)
  assert.equal(lastCommit, today, 'el commit viejo con trailer tapó el arreglo de la rama')
  assert.deepEqual(idle, [])
})

test('la fecha es la mayor aunque git log la recorra después de una más vieja', () => {
  const { repo, planning } = mount('cauce-609-reloj-')
  reserve(planning)
  commitAt(repo, '2030-01-01', 'padre.go', 'feat: padre', 'Task: alta')
  commitAt(repo, '2021-01-01', 'hijo.go', 'feat: hijo', 'Task: alta')
  assert.equal(seen(planning).lastCommit, '2030-01-01')
})

test('check corta la historia con un día de margen, y runners no la corta', () => {
  const day = (back) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10)
  const started = day(10)
  for (const [label, branch, message] of [['trailer', '', 'Task: alta'], ['rama', 'task/alta', '']]) {
    const { repo, planning } = mount(`cauce-609-corte-${label}-`)
    reserve(planning, '', started)
    if (branch) git(repo, 'switch', '-q', '-c', branch)
    fs.writeFileSync(path.join(repo, 'api', 'alta.go'), 'package main\n')
    git(repo, 'add', 'api/alta.go')
    spawnSync('git', ['commit', '-q', '-m', 'feat: alta', ...(message ? ['-m', message] : [])],
      { cwd: repo, env: { ...process.env, GIT_COMMITTER_DATE: `${started}T00:30:00+14:00` } })
    if (branch) git(repo, 'switch', '-q', 'main')
    const { idle } = seen(planning)
    assert.equal(idle.length, 1)
    assert.match(idle[0], /último commit hace 10 días/, `por ${label}, el corte dejó afuera el día en que se tomó`)
  }

  const { repo, planning } = mount('cauce-609-antes-')
  reserve(planning, '', started)
  commitAt(repo, day(30), 'viejo.go', 'feat: alta', 'Task: alta')
  const before = seen(planning)
  assert.equal(before.lastCommit, day(30), 'runners dejó de mostrar el commit de antes de tomarla')
  assert.match(before.idle[0], /no hay commits de la tarea desde que se tomó/)

  const [line] = CL.warnings({ claims: [{ slug: 'alta', owner: 'ana', started: '2026-09-10', at: 'claims/alta.md' }],
    done: { set: new Set() }, today: '2026-09-20', activity: new Map([['alta', '2026-09-01']]) })
  assert.match(line, /no hay commits de la tarea desde que se tomó/)
})

test('un started con forma de fecha que no es fecha no tumba check, y la otra reserva sigue avisando', () => {
  const { planning } = mount('cauce-609-fecha-')
  fs.appendFileSync(path.join(planning, 'BACKLOG.md'),
    '- [ ] **baja** [lite] — Baja. _Aceptación: x._ (service: api)\n')
  reserve(planning, '', '2020-00-01')
  fs.writeFileSync(path.join(planning, 'claims', 'baja.md'),
    '---\ntask: baja\nowner: ana@acme.com\nrunner: /w/ana\nstarted: 2020-01-01\nservice: api\n---\n')
  const checked = run(['check', planning, '--json'])
  assert.doesNotMatch(checked.stderr, /RangeError|Invalid time value/)
  const idle = JSON.parse(checked.stdout).warnings.filter((one) => /sin avanzar/.test(one))
  assert.equal(idle.length, 1, JSON.stringify(idle))
  assert.match(idle[0], /baja sin avanzar/)
})

test('una reserva de antes de 1970 no apaga la búsqueda de las demás', () => {
  const { repo, planning } = mount('cauce-609-epoca-')
  fs.appendFileSync(path.join(planning, 'BACKLOG.md'),
    '- [ ] **baja** [lite] — Baja. _Aceptación: x._ (service: api)\n')
  reserve(planning, '', '0001-01-01')
  fs.writeFileSync(path.join(planning, 'claims', 'baja.md'),
    '---\ntask: baja\nowner: ana@acme.com\nrunner: /w/ana\nstarted: 2020-01-01\nservice: api\n---\n')
  commitOn(repo, 'feat/baja', 'baja.go', 'feat: baja', 'Task: baja')
  git(repo, 'switch', '-q', 'main')
  const idle = JSON.parse(run(['check', planning, '--json']).stdout).warnings
    .filter((one) => /baja sin avanzar/.test(one))
  assert.deepEqual(idle, [], 'el corte de antes de 1970 dejó a baja sin su commit de hoy')
})
