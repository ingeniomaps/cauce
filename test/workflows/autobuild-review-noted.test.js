'use strict'

// Cuándo se escribe lo que Review deja anotado y con qué hechos (caso 607); el porqué está junto al pedido, en el
// recorrido. La otra mitad es la quita: cada parada entre Review y QA lo sigue escribiendo, como el orden viejo.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, ranToEnd, runFlow } = require('../support/autobuild-harness')

const NOTE = { detail: 'no comprobé el rojo previo: el sandbox no dejó correr la mutación', blocking: false }
const NOTED = { [KEY.review]: { verdict: 'aprobado', consulted: ['api/alta.go'], concerns: [NOTE] } }
const notedOf = (run) => (run.prompts.find((one) => one.key.endsWith('|review-noted')) || {}).prompt || ''
const RED_VERIFY = { passed: false, details: 'TestAltaDuplicada en rojo', uncovered: [],
  commands: [{ cmd: 'go test ./...', exitCode: 1 }] }

test('lo anotado se escribe después de QA y recibe el rojo de Build, lo que corrió Verify y la evidencia de QA',
  async () => {
    const run = await runFlow(NOTED)
    ranToEnd(run.result)
    const at = run.asked.findIndex((key) => key.endsWith('|review-noted'))
    const [qa, verify] = [run.asked.indexOf(KEY.qa), run.asked.indexOf(KEY.verify)]
    assert.ok(at >= 0 && qa >= 0 && verify >= 0, `falta una de las tres: ${run.asked.join(', ')}`)
    assert.ok(at > qa, `se escribió antes de QA: ${run.asked.join(', ')}`)
    assert.ok(at > verify, `se escribió antes de Verify: ${run.asked.join(', ')}`)
    const noted = notedOf(run)
    assert.match(noted, /want error, got nil/, 'sin el rojo que Build declaró')
    assert.match(noted, /go test \.\/\.\.\..*exitCode.*0/, 'sin lo que corrió Verify')
    assert.match(noted, /alta rechaza el duplicado contra la API real/, 'sin la evidencia de QA')
    assert.match(noted, /Descartá sólo la nota que afirma que algo no corrió o no se vio/, 'sin decir qué se descarta')
    assert.match(noted, /no comprobé el rojo previo/, 'la nota llega igual: la descarta el agente, no el recorrido')
  })

test('lo que QA corrió de las mutaciones de Build llega a quien escribe lo anotado', async () => {
  const run = await runFlow({ ...NOTED,
    [KEY.build]: { ...baseScript()[KEY.build],
      discovered: [{ kind: 'mutation', detail: 'cambiar === por !== en el alta', test: 'TestAltaDuplicada' }] },
    [KEY.qa]: { passed: true, evidence: 'alta rechaza el duplicado',
      mutations: [{ detail: 'cambiar === por !==', red: true, output: 'FAIL TestAltaDuplicada' }] } })
  ranToEnd(run.result)
  assert.match(notedOf(run), /FAIL TestAltaDuplicada/)
})

test('una corrida que para en verify-failed escribe igual lo anotado, y dice que QA no corrió', async () => {
  const run = await runFlow({ ...NOTED, [KEY.verify]: RED_VERIFY })
  assert.equal(run.result.reason, 'verify-failed')
  const noted = notedOf(run)
  assert.match(noted, /no comprobé el rojo previo/, `lo anotado se perdió: ${run.asked.join(', ')}`)
  assert.match(noted, /exitCode.*1/, 'sin lo que corrió Verify')
  assert.match(noted, /y no pasó \(TestAltaDuplicada en rojo\)/, 'Verify en rojo se lee como verde')
  assert.match(noted, /QA no llegó a correr/)
  assert.ok(run.asked.findIndex((key) => key.endsWith('|review-noted'))
    < run.asked.findIndex((key) => key.endsWith('|planning-block')), 'después del commit de la parada no entra en él')
})

test('en el carril directo, lo anotado dice que QA no corre ahí y, si las hay, que las mutaciones quedan sin correr',
  async () => {
    const run = await runFlow(NOTED, { lane: 'directo', vouched: true })
    ranToEnd(run.result)
    const noted = notedOf(run)
    assert.match(noted, /QA no corre en el carril directo\. /, `${run.asked.join(', ')}`)
    assert.doesNotMatch(noted, /QA pasó/)
    assert.doesNotMatch(noted, /quedan sin correr/, 'nombró mutaciones que Build no declaró')
    const declared = await runFlow({ ...NOTED, [KEY.build]: { ...baseScript()[KEY.build],
      discovered: [{ kind: 'mutation', detail: 'cambiar === por !== en el alta', test: 'TestAltaDuplicada' }] } },
    { lane: 'directo', vouched: true })
    assert.match(notedOf(declared),
      /QA no corre en el carril directo: las mutaciones que Build declaró quedan sin correr/)
  })

test('si la segunda pasada de Verify no contesta, lo anotado dice lo que corrió la primera', async () => {
  let turn = 0
  const run = await runFlow({ ...NOTED, [KEY.verify]: () => (turn++ ? null : { passed: true, details: 'verde',
    uncovered: [{ criterion: 'el alta rechaza un duplicado', cause: 'missing-test' }],
    commands: [{ cmd: 'go test ./...', exitCode: 0 }] }) })
  assert.equal(run.result.reason, 'agent-unavailable', JSON.stringify(run.result).slice(0, 200))
  const noted = notedOf(run)
  assert.match(noted, /Verify corrió \[\{"cmd":"go test \.\/\.\.\.","exitCode":0\}\]/, `${run.asked.join(', ')}`)
  assert.match(noted, /la pasada siguiente no devolvió resultado/)
  assert.doesNotMatch(noted, /Verify no llegó a correr/)
  const silent = await runFlow({ ...NOTED, [KEY.verify]: null })
  assert.match(notedOf(silent), /; a Verify se le preguntó y no devolvió resultado/,
    'y la primera pasada que no contesta, tampoco')
})

test('si a QA se le pregunta y no contesta, lo anotado no dice que no llegó a correr', async () => {
  const run = await runFlow({ ...NOTED, [KEY.qa]: null })
  assert.equal(run.result.reason, 'agent-unavailable', JSON.stringify(run.result).slice(0, 200))
  const noted = notedOf(run)
  assert.match(noted, /; a QA se le preguntó y no devolvió resultado/, `${run.asked.join(', ')}`)
  assert.doesNotMatch(noted, /QA no llegó a correr/)
})

test('una corrida que para en qa-failed escribe igual lo anotado, con lo que QA vio', async () => {
  const run = await runFlow({ ...NOTED, [KEY.qa]: { passed: false, evidence: 'el alta acepta el duplicado' } })
  assert.equal(run.result.reason, 'qa-failed')
  const noted = notedOf(run)
  assert.match(noted, /no comprobé el rojo previo/, `lo anotado se perdió: ${run.asked.join(', ')}`)
  assert.match(noted, /QA no pasó: el alta acepta el duplicado/, 'QA en rojo se lee como verde')
})

test('sin rojo declarado, lo anotado dice que Build no declaró ninguno', async () => {
  const run = await runFlow({ ...NOTED, [KEY.build]: { ...baseScript()[KEY.build], redFirst: [] } })
  const noted = notedOf(run)
  assert.match(noted, /Build no declaró ningún rojo;/, `${run.asked.join(', ')}`)
  assert.doesNotMatch(noted, /Build declaró en rojo/)
})

// La tercera es una parada después de QA, que ya no tiene nada que escribir.
test('lo anotado se escribe una sola vez', async () => {
  const stops = [{ [KEY.qa]: { passed: false, evidence: 'rojo' } }, { [KEY.commit]: { committed: false, reason: 'x' } }]
  for (const changes of [{}, ...stops]) {
    const run = await runFlow({ ...NOTED, ...changes })
    assert.equal(run.asked.filter((key) => key.endsWith('|review-noted')).length, 1, run.asked.join(', '))
  }
})

// Las dos devoluciones de quien revisa en otra sesión (caso 430) y la parada de la revisión cruzada (caso 605): las
// tres salen por handBack, entre Review y QA.
const REBUILT = 'Build (reanudado)'
const inPhase = (phase, pending = 0) => ({ ...baseScript()[KEY.context], claimed: true, wipActive: true,
  wip: { phase, complete: 1, pending } })
const FOUND = {
  [`${REBUILT}|commit-found`]: { committed: true, hash: 'abc123', branch: 'task/T-1' },
  [`${REBUILT}|build-evidence`]: { completed: true, closedTask: false, summary: 'construida en otra sesión',
    redFirst: [{ id: 'r1', test: 'TestAltaDuplicada', failure: 'want error, got nil' }], discovered: [] },
}

test('quien revisa en otra sesión y devuelve por Verify o por QA escribe igual lo anotado', async () => {
  const qaRed = { [KEY.qa]: { passed: false, evidence: 'acepta el duplicado' } }
  for (const changes of [{ [KEY.verify]: RED_VERIFY }, qaRed]) {
    const run = await runFlow({ ...FOUND, ...NOTED, ...changes },
      { args: '--role review', contexts: [inPhase('Review'), inPhase('Build', 1)] })
    assert.equal(run.result.reason, 'review-returned', JSON.stringify(run.result).slice(0, 200))
    assert.match(notedOf(run), /no comprobé el rojo previo/, `lo anotado se perdió: ${run.asked.join(', ')}`)
    assert.match(notedOf(run), /want error, got nil/, 'sin el rojo que viajó en el WIP')
  }
})

test('en la revisión cruzada, lo anotado dice que la evidencia de Build no viaja y se escribe al parar en QA',
  async () => {
    const TREE = { file: 'backlog/propio.md', base: '/w/acme-ops-tasks/people/ana',
      doneFile: '/w/acme-ops-tasks/done/T-1.md', writeTo: '/w/acme-ops-tasks/people/ana' }
    const context = { ...baseScript()[KEY.context], ...TREE }
    const taken = { ...context, claimed: false, wipActive: true, wip: { phase: 'Review', complete: 1, pending: 0 } }
    const run = await runFlow({ ...NOTED, [KEY.qa]: { passed: false, evidence: 'divide por cero' },
      'Take|review-take:T-1': { ok: true, slug: 'T-1', owner: 'ana', branch: 'task/T-1', commit: 'c0ffee1234',
        repo: '/w/api', path: '/w/api-T-1', work: '/w/api-T-1' },
      [`${REBUILT}|commit-found`]: { committed: true, hash: 'abc123', branch: 'task/T-1' } },
    { args: '--role review --task T-1', contexts: [{ ...context, hasTask: false, queued: 0 }, taken] })
    assert.equal(run.result.reason, 'review-findings', JSON.stringify(run.result).slice(0, 200))
    const noted = notedOf(run)
    assert.match(noted, /no comprobé el rojo previo/, `lo anotado se perdió: ${run.asked.join(', ')}`)
    assert.match(noted, /la evidencia de Build no viaja/)
    assert.match(noted, /divide por cero/)
  })

test('sin nada anotado no se pide escribir nada, tampoco al parar', async () => {
  for (const changes of [{}, { [KEY.verify]: RED_VERIFY }]) {
    const run = await runFlow(changes)
    assert.ok(!run.asked.some((key) => key.endsWith('|review-noted')), run.asked.join(', '))
  }
})

// La frase de la salida B, que la decisión suma a A.
test('el pedido de Review dice que el rojo previo lo comprueban Build y QA', async () => {
  const run = await runFlow()
  assert.match(run.prompts.find((one) => one.key === KEY.review).prompt, /El rojo previo lo comprueban Build y QA\./)
})
