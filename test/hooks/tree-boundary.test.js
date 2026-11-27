'use strict'

// En modo de tareas, el guard de límites deja escribir en la carpeta de la persona en el árbol y en nada más del árbol
// (caso 570), y `context --json` dice dónde van el archivo de la tarea, su entrada de `done/` y lo que la persona anota
// (caso 569). Va fuera del temporal del sistema: ahí el guard exime todo y la prueba no mediría nada.

const { outsideTempRoot, opsConfig, run, discard } = require('../support/environment')
const { blocked } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execute } = require('../../engine/hooks/run')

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
      blocked('workspace-boundary', at(ops, file), /fuera de las raíces/)
    }
    blocked('shell-boundary', { cwd: ops, tool_input: { command: 'touch ../acme-ops-tasks/people/beto/x.md' } },
      /fuera de las raíces/)
    assert.doesNotThrow(() => execute('shell-boundary',
      { cwd: ops, tool_input: { command: 'touch ../acme-ops-tasks/people/ana/notes.md' } }))
  })
  withOwner('zoe@example.com', () => {
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/human/x.md'), /fuera de las raíces/)
  })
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
  assert.match(check.stderr, /✗ modo de tareas: el árbol no está en/)
})

test('una clave inválida en el registro no abre nada del árbol', () => {
  const { ops } = instance('tree-bad-key')
  for (const key of ['..', '../../..']) {
    const registry = { people: { [key]: { ids: ['ana@example.com'] } } }
    write(path.join(ops, 'organization', 'people.json'), JSON.stringify(registry))
    withOwner('ana@example.com', () => {
      for (const file of ['../acme-ops-tasks/done/x.md', '../acme-ops-tasks/teams/pagos/backlog/x.md', '../x.md']) {
        blocked('workspace-boundary', at(ops, file), /fuera de las raíces/)
      }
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
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/people/ana/human/x.md'), /fuera de las raíces/)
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
  const shapes = [[['people', 'ana'], 'afuera', true], [['people'], 'afuera', true],
    [['people', 'ana'], 'colgado', false], [['people', 'ana'], 'acme-ops-tasks/people/beto', true]]
  for (const [linkedAt, target, made] of shapes) {
    const { root, ops } = instance(`tree-own-link-${linkedAt.length}`)
    const place = path.join(root, 'acme-ops-tasks', ...linkedAt)
    const elsewhere = path.join(root, target)
    if (made) fs.mkdirSync(elsewhere, { recursive: true })
    discard(place)
    fs.symlinkSync(elsewhere, place)
    withOwner('ana@example.com', () => {
      for (const file of ['../acme-ops-tasks/people/ana/x.md', '../acme-ops-tasks/people/ana']) {
        blocked('workspace-boundary', at(ops, file), /fuera de las raíces/)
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
    blocked('workspace-boundary', at(ops, '../acme-ops-tasks/people/beto/x.md'), /fuera de las raíces/)
  })
})
