'use strict'

// Caso 730: el reparto por línea de `engine/planning/line-findings.js`, por `check --by-line` y por `planning-drift`.

const { tempRoot, run, opsConfig, linkEngine } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { split } = require('../../engine/planning/line-findings')
const { execute } = require('../../engine/hooks/run')
const LS = require('../../engine/hooks/line-scope')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }

const EPICS = [
  { num: '001', file: 'epic-001-cobros.md', milestones: [{ slug: 'h-a', line: 'a' }] },
  { num: '002', file: 'epic-002-envios.md', milestones: [{ slug: 'h-b', line: 'b' }, { slug: 'h-p', line: '' }] },
  { num: '003', file: 'epic-003-suelta.md', milestones: [] },
  { num: '004', file: 'epic-004-sin-hitos.md' },
]
const MILESTONES = [
  { file: 'backlog/h-a.md', line: 'a', tasks: [{ slug: 'reembolsar', epic: '001' }, { slug: 'anular', epic: '004' }] },
  { file: 'backlog/h-p.md', line: '', tasks: [{ slug: 'principal', epic: '' }] },
]
const ERRORS = [
  'roadmap/epic-001-cobros.md: active sin historias pendientes; debe cerrar',
  'BACKLOG reembolsar: no existe en epic-001',
  'reembolsar: está en BACKLOG y DONE',
  'backlog/h-a.md hito h-a: no la lee nadie — el archivo no está en la cola',
  'roadmap/epic-002-envios.md: falta "## Contexto relevante"',
  'roadmap/epic-003-suelta.md: falta title',
  'BACKLOG principal: falta aceptación explícita o criterio heredado',
  'falta PROTOCOL.md',
  'roadmap/epic-004-sin-hitos.md: active sin historias pendientes; debe cerrar',
]

const DECLARED = { a: ['app'], b: ['app'] }
const cut = (errors, line, milestones = MILESTONES) => split(errors, { epics: EPICS, milestones, line,
  declared: DECLARED })

test('lo de otra línea sale como un aviso por línea; lo propio y lo sin dueño frenan', () => {
  const main = cut(ERRORS, '')
  assert.deepEqual(main.errors, [ERRORS[4], ERRORS[5], ERRORS[6], ERRORS[7]],
    'la principal: la épica que también es suya, la que no dice de quién es, su tarea y lo sin forma conocida')
  assert.deepEqual(main.warnings, [`de la línea a, frena sólo a su sesión: ${ERRORS[0]} (y 4 más)`],
    'también la épica sin «Hitos», por la línea de las tareas que la citan')
  const lineA = cut(ERRORS, 'a')
  assert.deepEqual(lineA.errors, [ERRORS[0], ERRORS[1], ERRORS[2], ERRORS[3], ERRORS[5], ERRORS[7], ERRORS[8]])
  assert.deepEqual(lineA.warnings, [
    `de la principal, frena sólo a su sesión: ${ERRORS[6]}`,
    `de la principal y la línea b, frena sólo a su sesión: ${ERRORS[4]}`,
  ])
  // Una tarea que no está en la cola no dice de qué línea es: frena a cualquiera.
  const ghost = 'BACKLOG fantasma: no existe en epic-009'
  assert.deepEqual(cut([ghost], 'a').errors, [ghost])
  const lineB = cut(ERRORS, 'b')
  assert.ok(lineB.errors.includes(ERRORS[4]), 'una épica de varias líneas frena a cada una')
})

test('lo de una línea sin declarar o mal escrita frena a todas; una tarea repetida es de sus dos líneas', () => {
  const odd = [
    { file: 'backlog/h-x.md', line: 'A', tasks: [{ slug: 'rara', epic: '' }] },
    { file: 'backlog/h-z.md', line: 'zz', tasks: [{ slug: 'vieja', epic: '' }] },
  ]
  const wrong = ['backlog/h-x.md: line «A» no es un nombre de línea (minúsculas y guiones)',
    'BACKLOG vieja: falta aceptación explícita o criterio heredado']
  for (const line of ['', 'a']) assert.deepEqual(cut(wrong, line, odd).errors, wrong, `desde «${line}»`)
  const twice = [{ file: 'backlog/h-a.md', line: 'a', tasks: [{ slug: 'doble', epic: '' }] },
    { file: 'backlog/h-b.md', line: 'b', tasks: [{ slug: 'doble', epic: '' }] }]
  const repeated = ['BACKLOG doble: repetida en la cola (h-a, h-b)']
  for (const line of ['a', 'b']) assert.deepEqual(cut(repeated, line, twice).errors, repeated, `frena a ${line}`)
  assert.deepEqual(cut(repeated, '', twice).errors, [], 'y no a la principal')
})

// Una instancia sidecar con dos líneas, una épica de la línea `a` a medio cerrar y una tarea suya sin historia.
function instance(label) {
  const base = tempRoot(label)
  const ops = path.join(base, 'ops')
  fs.cpSync(path.join(TEMPLATE, 'planning'), path.join(ops, 'planning'), { recursive: true })
  fs.cpSync(path.join(TEMPLATE, 'integrations'), path.join(ops, 'integrations'), { recursive: true })
  fs.mkdirSync(path.join(base, 'app'), { recursive: true })
  write(path.join(ops, 'ops.config.json'), JSON.stringify({ ...opsConfig(), mode: 'sidecar',
    workspaceRoots: [{ name: 'app', path: '../app' }], lines: { a: ['app'], b: ['app'] } }))
  const planning = path.join(ops, 'planning')
  write(path.join(planning, 'roadmap', 'epic-001-cobros.md'), '---\nepic: 001\ntitle: Cobros\nstatus: active\n'
    + 'service: app\n---\n\n# Épica 001 — Cobros\n\n## Resultado\n\nSe cobra.\n\n## Criterios\n\n'
    + '- **C1** — Cuando se cobra 10, la app devuelve 200.\n\n## Contexto relevante\n\n- app/src/app.js.\n\n'
    + '## Historias\n\n- [ ] **cobrar** (→ C1) — Cobrar. _Aceptación: devuelve 200._ (service: app)\n\n'
    + '## Hitos\n\n- **h-a** (line: a) — Cobros\n  - cobrar\n')
  write(path.join(planning, 'backlog', 'h-a.md'), '---\norder: 1\nline: a\n---\n\n## Hito h-a — Cobros\n\n'
    + '- [ ] **reembolsar** [lite] — Reembolsar. _Aceptación: devuelve 200._ (epic: 001) (service: app)\n')
  write(path.join(planning, 'done', 'cobrar.md'), '- [x] **cobrar** (epic: 001) — Cobrar\n  acept: devuelve 200.\n'
    + '  fecha: 2026-12-14\n  done: cobra\n  qa: a mano\n  tests: C1 → app/test.js › «cobra» — 10\n'
    + '  commit: n/a — prueba\n  lane: lite\n  review: n/a — prueba\n  critique: n/a — lite\n')
  return { ops, planning }
}

test('check reparte sólo con --by-line, y con una línea que no está declarada juzga todo', () => {
  const { planning } = instance('line-findings-cli')
  const plain = run(['check', planning])
  assert.equal(plain.status, 1, 'a mano, todo es error')
  assert.match(plain.stderr, /✗ roadmap\/epic-001-cobros\.md: active sin historias pendientes/)
  assert.match(plain.stderr, /✗ BACKLOG reembolsar: no existe en epic-001/)
  for (const args of [['--by-line'], ['--by-line', '--line', 'b']]) {
    const other = run(['check', planning, ...args])
    assert.equal(other.status, 0, `${args.join(' ')}: ${other.stderr}`)
    assert.match(other.stderr, /⚠ de la línea a, frena sólo a su sesión: roadmap\/epic-001-cobros\.md: .* \(y 1 más\)/)
  }
  const own = run(['check', planning, '--by-line', '--line', 'a'])
  assert.equal(own.status, 1, 'a su propia línea la sigue frenando')
  const unknown = run(['check', planning, '--by-line', '--line', 'zeta'])
  assert.equal(unknown.status, 1, 'una línea que no está declarada no reparte')
  // La forma real de un hito mal escrito: su propio error no tiene sesión que lo arregle y frena a todas.
  write(path.join(planning, 'backlog', 'h-x.md'), '---\norder: 2\nline: A\n---\n\n## Hito h-x — Rara\n\n'
    + '- [ ] **rara** [lite] — Rara. _Aceptación: anda._ (service: app)\n')
  const typo = run(['check', planning, '--by-line'])
  assert.equal(typo.status, 1)
  assert.match(typo.stderr, /✗ backlog\/h-x\.md: line «A» no es un nombre de línea/)
})

// La forma real del caso: el fin de turno de cada sesión, con su línea anotada como la anota `line-scope`.
test('planning-drift frena a la sesión de la línea dueña y deja cerrar a la principal y a la otra línea', () => {
  const { ops } = instance('line-findings-drift')
  write(path.join(ops, 'tools', 'ops.js'), fs.readFileSync(path.join(TEMPLATE, 'tools', 'ops.js'), 'utf8'))
  linkEngine(ops)
  const before = process.env.OPS_ROOT
  process.env.OPS_ROOT = ops
  const stop = (line) => {
    const session = `line-findings-${process.pid}-${Math.random().toString(36).slice(2)}`
    const record = path.join(LS.DIR, `${session}.json`)
    if (line !== undefined) {
      fs.mkdirSync(LS.DIR, { recursive: true })
      fs.writeFileSync(record, JSON.stringify({ root: ops, line }))
    }
    try { execute('planning-drift', { cwd: ops, session_id: session }); return '' } catch (error) {
      return error.message
    } finally {
      for (const file of [record, path.join(os.tmpdir(), `cauce-drift-${session}`)]) fs.rmSync(file, { force: true })
    }
  }
  try {
    assert.equal(stop(), '', 'la principal')
    assert.equal(stop('b'), '', 'la otra línea')
    const own = stop('a')
    assert.match(own, /quedaron desalineados:[^]*✗ roadmap\/epic-001-cobros\.md: active sin historias pendientes/)
    assert.match(own, /✗ BACKLOG reembolsar: no existe en epic-001/)
    // La otra forma en que se sabe la línea: un id de runner que la lleva, sin nada anotado por la sesión.
    const runner = process.env.CAUCE_RUNNER
    try {
      process.env.CAUCE_RUNNER = `/w/prueba#line/b`
      assert.equal(stop(), '', 'con CAUCE_RUNNER de la línea b')
      process.env.CAUCE_RUNNER = `/w/prueba#line/a`
      assert.match(stop(), /✗ BACKLOG reembolsar/, 'con CAUCE_RUNNER de la línea a')
    } finally { process.env.CAUCE_RUNNER = runner }
  } finally {
    if (before === undefined) delete process.env.OPS_ROOT
    else process.env.OPS_ROOT = before
  }
})

// Caso 738: `ops done` termina con el `check` de la sesión que cierra, repartido como su fin de turno.
test('ops done de una línea no sale en rojo por lo que otra tiene a medias, y a la dueña la sigue frenando', () => {
  const { planning } = instance('line-findings-done')
  write(path.join(planning, 'backlog', 'h-b.md'), '---\norder: 2\nline: b\n---\n\n## Hito h-b — Restas\n\n'
    + '- [ ] **restar** [lite] — Restar. _Aceptación: devuelve 2._ (service: app)\n')
  const fields = path.join(planning, '..', 'fields.txt')
  write(fields, 'done: resta\nqa: a mano, exit 0\ntests: n/a — prueba\ncommit: n/a — prueba\nreview: n/a — prueba\n'
    + 'critique: n/a — lite\n')
  const other = run(['done', planning, 'restar', '--fields', fields, '--line', 'b'])
  assert.equal(other.status, 0, other.stderr)
  assert.match(other.stdout, /✓ done\/restar\.md/)
  assert.match(other.stderr, /⚠ de la línea a, frena sólo a su sesión: roadmap\/epic-001-cobros\.md: /)
  assert.doesNotMatch(other.stderr, /✗/)
  // La principal tampoco: lo de la línea `a` le sale como aviso, igual que en su fin de turno.
  write(path.join(planning, 'backlog', 'h-p.md'), '---\norder: 4\n---\n\n## Hito h-p — Principal\n\n'
    + '- [ ] **sumar** [lite] — Sumar. _Aceptación: devuelve 5._ (service: app)\n')
  const principal = run(['done', planning, 'sumar', '--fields', fields])
  assert.equal(principal.status, 0, principal.stderr)
  assert.match(principal.stderr, /⚠ de la línea a, frena sólo a su sesión: /)
  write(path.join(planning, 'backlog', 'h-a2.md'), '---\norder: 3\nline: a\n---\n\n## Hito h-a2 — Más cobros\n\n'
    + '- [ ] **anular** [lite] — Anular. _Aceptación: devuelve 200._ (service: app)\n')
  const own = run(['done', planning, 'anular', '--fields', fields, '--line', 'a'])
  assert.equal(own.status, 1, 'a la línea dueña la sigue frenando')
  assert.match(own.stderr, /✗ roadmap\/epic-001-cobros\.md: active sin historias pendientes/)
})

// Caso 734, reabierto: el modelo de cualquier runner cierra siguiendo estas instrucciones, y sin `--by-line` se le pide
// dejar en verde lo que otra línea tiene a medias.
test('las instrucciones de cierre que lee el modelo piden check --by-line', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8')
  const asks = [
    ['template/AGENTS.md', /^6\. `node tools\/ops\.js check planning --by-line` queda verde, con `--line <línea>`/m],
    ['template/AGENTS.md', /^- `node tools\/ops\.js check planning` — [^\n]*\n?[^\n]*Con `--by-line` juzga lo de tu/m],
    ['template/planning/PROTOCOL.md', /^14\. Cierre: `check --by-line` verde —con `--line` en una sesión de línea—/m],
    ['automatization/runners/codex/AGENTS.md',
      /^Antes de cerrar, corré `node \{\{OPS_DIR\}\}tools\/ops\.js check \S+planning --by-line`, más `--line`/m],
  ]
  for (const [file, form] of asks) assert.match(read(file), form, file)
})
