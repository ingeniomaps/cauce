'use strict'

// Caso 680: la revisión de los commits del hito juntos, y lo que deja en su checkpoint.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, ranToEnd, runFlow } = require('../support/autobuild-harness')

// El repositorio es el que devolvió quien commiteó, no el servicio de planning (`./api` en el arnés).
const REPO = '/w/api'
const FILES = `Milestone review|milestone-files:${REPO}`
const REVIEWER = (kind) => `Milestone review|milestone-review:${kind}`
const BLOCKING = 'alta.go deja de validar el duplicado que T-1 agregó'
const OPTIONAL = 'el mensaje de error se repite en dos archivos'
const promptOf = (prompts, key) => prompts.filter((one) => one.key === key).map((one) => one.prompt).join('\n')
const gateOf = (prompts) => promptOf(prompts, 'Closing|human-checkpoint')
const contract = (changes) => ({ [KEY.contract]: { ...baseScript()[KEY.contract], humanCheckpoint: true,
  milestoneReview: true, ...changes }, [KEY.commit]: { committed: true, hash: 'abc123', repo: REPO } })
const listing = (files) => ({ [FILES]: { ran: true, files } })
const finding = (detail, blocking) => ({ detail, blocking, file: 'api/alta.go', commit: 'abc123' })
const reviewed = (findings = []) => ({ findings, rules: ['planning/rules/system/process.md'] })

test('al cerrar el hito, sus commits se revisan juntos por tipo de archivo y lo hallado va al checkpoint', async () => {
  const { result, asked, prompts } = await runFlow({
    ...contract(),
    ...listing(['api/alta.go', 'api/alta_test.go', 'Dockerfile', 'package-lock.json', 'api/alta.go']),
    [REVIEWER('productivo')]: reviewed([finding(BLOCKING, true), finding(OPTIONAL, false)]),
    [REVIEWER('pruebas')]: reviewed(),
    [REVIEWER('infraestructura')]: reviewed(),
  })
  ranToEnd(result)
  assert.ok(asked.indexOf(FILES) < asked.findIndex((one) => one.endsWith('|human-checkpoint')), 'antes del checkpoint')
  // El comando que lista se dicta entero, con el repositorio y el commit que guardó el recorrido, no los de done/.
  assert.match(promptOf(prompts, FILES), /Corré exactamente "git -C \/w\/api show --name-only --format= abc123"/)
  const product = promptOf(prompts, REVIEWER('productivo'))
  assert.match(product, /en \/w\/api, api\/alta\.go, con los commits abc123 \(T-1\)/)
  assert.ok(!product.includes('alta_test.go') && !product.includes('Dockerfile'), 'cada uno recibe sólo su tipo')
  assert.match(product, /lo que las 1 tarea\(s\) del hito H1 escribieron juntas/)
  assert.match(product, /Reportá sólo lo que esos commits escribieron/)
  assert.match(product, /No corrijas nada/)
  assert.match(promptOf(prompts, REVIEWER('pruebas')), /api\/alta_test\.go/)
  assert.match(promptOf(prompts, REVIEWER('infraestructura')), /Dockerfile/)
  assert.ok(!prompts.some((one) => one.key.startsWith('Milestone review|milestone-review')
    && one.prompt.includes('package-lock.json')), 'lo generado no va a ningún revisor')
  const gate = gateOf(prompts)
  assert.match(gate, /## Revisión del hito/)
  assert.match(gate, /Cubre las tareas cerradas en esta corrida \(T-1\)\./)
  assert.ok(gate.indexOf(BLOCKING) > 0 && gate.indexOf(BLOCKING) < gate.indexOf(OPTIONAL), 'lo que impide, primero')
  assert.match(gate, /Impide aprobar el hito: .*abc123/)
  assert.match(gate, /Revisado contra: planning\/rules\/system\/process\.md/)
})

test('un tipo sin archivos no lanza revisor, y sin hallazgos el checkpoint lo dice', async () => {
  const { result, asked, prompts } = await runFlow({ ...contract(), ...listing(['api/alta.go']),
    [REVIEWER('productivo')]: reviewed() })
  ranToEnd(result)
  assert.ok(!asked.includes(REVIEWER('pruebas')) && !asked.includes(REVIEWER('infraestructura')))
  assert.match(gateOf(prompts), /## Revisión del hito[^]*Sin hallazgos en productivo/)
})

test('apagada, o sin checkpoint humano, no corre', async () => {
  for (const changes of [{ milestoneReview: false }, { humanCheckpoint: false }, { milestoneReview: undefined }]) {
    const { result, asked, prompts } = await runFlow(contract(changes))
    ranToEnd(result)
    assert.ok(!asked.some((one) => one.startsWith('Milestone review|')), JSON.stringify(changes))
    assert.doesNotMatch(gateOf(prompts), /Revisión del hito/)
  }
})

test('lo que no se pudo revisar queda dicho en el checkpoint con su causa, y el cierre sigue', async () => {
  const noCommit = await runFlow({ ...contract(), [KEY.commit]: { committed: true } })
  assert.ok(!noCommit.asked.some((one) => one.startsWith('Milestone review|')), 'sin commits no lista nada')
  assert.match(gateOf(noCommit.prompts), /## Revisión del hito[^]*No se revisó: ninguna tarea dejó su commit/)
  assert.match(gateOf(noCommit.prompts), /Sin commit que revisar: T-1\./)

  // Sin la raíz del repositorio no se adivina desde el servicio: la tarea queda nombrada.
  const noRepo = await runFlow({ ...contract(), [KEY.commit]: { committed: true, hash: 'abc123' } })
  assert.ok(!noRepo.asked.some((one) => one.startsWith('Milestone review|')))
  assert.match(gateOf(noRepo.prompts), /Sin commit que revisar: T-1\./)

  const empty = await runFlow({ ...contract(), ...listing([]) })
  assert.match(gateOf(empty.prompts), /Sus commits no listaron ningún archivo/)
  assert.doesNotMatch(gateOf(empty.prompts), /generado/)

  const off = await runFlow({ ...contract({ commitPerTask: false }), [KEY.commit]: { committed: true } })
  assert.match(gateOf(off.prompts), /No se revisó: runner\.commitPerTask está apagado/)

  const unlisted = await runFlow({ ...contract(), [FILES]: { ran: false, files: [], why: 'fatal: bad object' } })
  ranToEnd(unlisted.result)
  assert.match(gateOf(unlisted.prompts), /No se pudo listar lo que tocó \/w\/api: fatal: bad object/)
  assert.doesNotMatch(gateOf(unlisted.prompts), /Sin hallazgos/, 'lo que no se miró no se da por limpio')

  const generated = await runFlow({ ...contract(), ...listing(['package-lock.json']) })
  ranToEnd(generated.result)
  assert.match(gateOf(generated.prompts), /Todo lo que tocaron es generado/)

  const mute = await runFlow({ ...contract(), ...listing(['api/alta.go']), [REVIEWER('productivo')]: null })
  ranToEnd(mute.result)
  assert.match(gateOf(mute.prompts), /productivo: el revisor no contestó/)
  assert.doesNotMatch(gateOf(mute.prompts), /Sin hallazgos/)
})

test('los tipos de archivo reconocen las convenciones de otros lenguajes', async () => {
  const files = ['spec/foo_spec.rb', 'src/FooTest.java', 'web/login.cy.ts', 'k8s/api.yaml', 'helm/values.yaml',
    'Cargo.lock', 'scripts/seed.sh', 'internal/infra/repo.go', 'src/ABTest.java', 'api/spec/openapi.yaml',
    'composer.yaml']
  const { prompts } = await runFlow({ ...contract(), ...listing(files),
    [REVIEWER('productivo')]: reviewed(), [REVIEWER('pruebas')]: reviewed(),
    [REVIEWER('infraestructura')]: reviewed() })
  const tests = promptOf(prompts, REVIEWER('pruebas'))
  for (const one of ['spec/foo_spec.rb', 'src/FooTest.java', 'web/login.cy.ts']) assert.ok(tests.includes(one), one)
  const infra = promptOf(prompts, REVIEWER('infraestructura'))
  for (const one of ['k8s/api.yaml', 'helm/values.yaml']) assert.ok(infra.includes(one), one)
  const product = promptOf(prompts, REVIEWER('productivo'))
  for (const one of ['scripts/seed.sh', 'internal/infra/repo.go', 'src/ABTest.java', 'api/spec/openapi.yaml',
    'composer.yaml']) assert.ok(product.includes(one), `${one} es del producto`)
  assert.ok(!prompts.some((one) => one.prompt.includes('Cargo.lock') && one.key.includes('milestone-review')))
})

test('con dos repositorios, uno sin listar, lo revisado no se da por limpio', async () => {
  const first = baseScript()[KEY.context]
  const two = { contexts: [first, { ...first, slug: 'T-2' }, { ...first, hasTask: false, queued: 0 }] }
  const answers = [{ committed: true, hash: 'abc123', repo: REPO }, { committed: true, hash: 'def456', repo: '/w/web' }]
  const { result, prompts } = await runFlow({ ...contract(), 'Claim|claim:T-2': { claimed: true },
    [KEY.commit]: () => answers.shift(), ...listing(['api/alta.go']),
    'Milestone review|milestone-files:/w/web': { ran: false, files: [], why: 'fatal: bad object def456' },
    [REVIEWER('productivo')]: reviewed() }, two)
  assert.deepEqual(result.done, ['T-1', 'T-2'])
  const gate = gateOf(prompts)
  assert.match(gate, /No se pudo listar lo que tocó \/w\/web: fatal: bad object def456/)
  assert.doesNotMatch(gate, /Sin hallazgos/)
})

// Fuera de una línea, la raíz sale sólo de quien commitea o de quien encuentra el commit: si se deja de pedir, o el
// schema deja de admitirla, la revisión queda en «Sin commit que revisar» sin que nada falle.
test('quien commitea y quien encuentra el commit devuelven la raíz del repositorio', async () => {
  const own = await runFlow({ ...contract(), ...listing([]) })
  const asked = own.prompts.find((one) => one.key === KEY.commit)
  assert.match(asked.prompt, /En repo, la salida de git rev-parse --show-toplevel/)
  assert.deepEqual(asked.schema.properties.repo, { type: 'string' })

  const REBUILT = 'Build (reanudado)'
  const review = { ...baseScript()[KEY.context], claimed: true, wipActive: true,
    wip: { phase: 'Review', complete: 1, pending: 0 } }
  const done = { ...baseScript()[KEY.context], hasTask: false, queued: 0 }
  const theirs = await runFlow({ ...contract(), [`${REBUILT}|commit-found`]: { committed: true, hash: 'abc123',
    branch: 'task/T-1', repo: REPO }, [`${REBUILT}|build-evidence`]: { completed: true, closedTask: false,
    summary: 'construida en otra sesión', redFirst: [{ id: 'r1', test: 'T', failure: 'f' }], discovered: [] },
  ...listing([]) }, { args: '--role review', contexts: [review, done] })
  ranToEnd(theirs.result)
  const found = theirs.prompts.find((one) => one.key === `${REBUILT}|commit-found`)
  assert.match(found.prompt, /en repo la salida de git rev-parse --show-toplevel en el repositorio donde/)
  assert.match(promptOf(theirs.prompts, FILES), /git -C \/w\/api show --name-only --format= abc123/)
})

// Caso 755: lo que `readMilestoneClosed` trae de done/ entra en la revisión y en el checkpoint, la tarea sin commit
// se nombra, y lo que no se pudo leer se dice.
test('la revisión del hito y su checkpoint suman las tareas que done/ registra en el hito', async () => {
  const CLOSED = 'Closing|milestone-closed'
  const earlier = { [CLOSED]: { ran: true, tasks: [
    { slug: 'T-0', commits: [{ sha: 'old111', repo: REPO }, { sha: 'old222', repo: REPO },
      { sha: 'lost33', repo: '' }] },
    { slug: 'T-1', commits: [{ sha: 'abc123', repo: REPO }] },
    { slug: 'T-9', commits: [{ sha: 'gone99', repo: '' }] },
    { slug: 'T-5', commits: [{ sha: 'old222', repo: REPO }, { sha: 'web555', repo: '/w/web' }] }] } }
  const { result, prompts } = await runFlow({ ...contract(), ...earlier, ...listing(['api/alta.go']),
    'Milestone review|milestone-files:/w/web': { ran: true, files: ['web/panel.js'] },
    [REVIEWER('productivo')]: reviewed() })
  ranToEnd(result)
  assert.match(promptOf(prompts, CLOSED), /node tools\/ops\.js evidence \.\/planning --hito H1 --json/)
  // Un sha que citan dos tareas se lista una vez, y una tarea con dos repositorios cuenta una.
  assert.match(promptOf(prompts, FILES), /--format= abc123 old111 old222"/)
  assert.match(promptOf(prompts, 'Milestone review|milestone-files:/w/web'), /--format= web555"/)
  assert.match(promptOf(prompts, REVIEWER('productivo')), /lo que las 3 tarea\(s\) del hito H1/)
  const gate = gateOf(prompts)
  assert.match(gate, /las tareas T-0, T-9, T-5, T-1, la evidencia —la de T-0, T-9, T-5 está en su entrada de done\//)
  assert.match(gate, /Cubre las tareas cerradas en esta corrida \(T-1\) y las que done\/ registra en el hito/)
  assert.match(gate, /registra en el hito \(T-0, T-9, T-5\)/)
  assert.match(gate, /Sin commit que revisar: T-0 \(lost33\), T-9/)
  const unread = await runFlow({ ...contract(), [CLOSED]: { ran: false, why: 'exit 2' }, ...listing(['api/alta.go']),
    [REVIEWER('productivo')]: reviewed() })
  assert.match(gateOf(unread.prompts), /No se pudo leer lo cerrado del hito en corridas anteriores \(exit 2\)/)
})
