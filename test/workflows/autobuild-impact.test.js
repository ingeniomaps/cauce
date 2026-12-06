'use strict'

// Lo que el recorrido pregunta sobre el alcance de un cambio y sobre el origen de un hallazgo (casos 652 a 655); el
// porqué de cada pedido está junto a él, en el recorrido.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, ranToEnd, runFlow } = require('../support/autobuild-harness')

const promptOf = (run, label) => run.prompts.filter((one) => one.key.endsWith(`|${label}`))
  .map((one) => one.prompt).join('\n')
const schemaOf = (run, label) => run.prompts.find((one) => one.key.endsWith(`|${label}`)).schema
const withPlan = (impact) => ({ [KEY.plan]: { ...baseScript()[KEY.plan], impact } })
const CALLER = 'web/alta.ts:41 llama a POST /alta'
const OLD = { detail: 'el módulo vecino no valida el largo', blocking: true, ref: 'criterio', verified: true,
  proposes: false, preExisting: true }
const reviewed = (concerns, extra = {}) => ({
  [KEY.review]: { verdict: 'con-condiciones', consulted: ['api/alta.go'], concerns, ...extra } })
const SURFACE = 'Alta de pedido (api/orders)'
const critical = { [KEY.context]: { ...baseScript()[KEY.context], surfaces: [SURFACE], surfacesPending: false } }

test('el plan declara quién usa lo que cambia, y lo que declara viaja como condición a Build y a Review', async () => {
  const run = await runFlow(withPlan([CALLER]))
  ranToEnd(run.result)
  assert.ok(schemaOf(run, 'plan').required.includes('impact'))
  assert.match(promptOf(run, 'plan'), /En impact, por cada función, ruta, contrato o conducta que el plan cambia/)
  for (const label of ['wip', 'build', 'review']) {
    assert.ok(promptOf(run, label).includes(CALLER), `${label} no recibió el consumidor`)
  }
  assert.match(promptOf(run, 'review'), /cada uno queda funcionando igual o se actualiza en este mismo cambio/)
})

test('un plan que buscó y no encontró consumidores no suma ninguna condición', async () => {
  const run = await runFlow(withPlan(['ninguno — grep de "alta(" en api/ y web/']))
  ranToEnd(run.result)
  assert.doesNotMatch(promptOf(run, 'review'), /lo que el plan cambia lo usan/)
  const bare = await runFlow()
  assert.doesNotMatch(promptOf(bare, 'review'), /lo que el plan cambia lo usan/, 'sin impact tampoco')
  const quoted = await runFlow(withPlan(['«ninguna —» grep de alta( en web/']))
  assert.doesNotMatch(promptOf(quoted, 'review'), /lo que el plan cambia lo usan/, 'copiado con sus comillas')
  const counts = { ninguno: false, '**ninguno** – busqué en src/a.js:12 y no hay': false, 42: true,
    'web/checkout.ts usa alta(); fuera de eso, ninguno': true, 'Ninguno. Busqué alta( en web/': true }
  for (const [entry, expected] of Object.entries(counts)) {
    const plain = await runFlow(withPlan([entry]))
    assert.equal(/lo que el plan cambia lo usan/.test(promptOf(plain, 'review')), expected, entry)
  }
  const mixed = await runFlow(withPlan(['ninguno — busqué baja(', 'web/src/a.ts:4 llama a alta()']))
  assert.match(promptOf(mixed, 'review'), /lo usan web\/src\/a\.ts:4 llama a alta\(\): cada uno/)
  const phrase = await runFlow(withPlan([`ninguna de las rutas públicas cambia; sólo ${CALLER}`]))
  assert.ok(promptOf(phrase, 'review').includes(CALLER), 'una frase que empieza con «ninguna» nombra un consumidor')
})

test('en el carril lite, que no tiene crítica, el consumidor declarado viaja igual', async () => {
  const run = await runFlow(withPlan([CALLER]), { lane: 'lite' })
  ranToEnd(run.result)
  assert.ok(!run.asked.some((key) => key.endsWith('|critique')), 'el carril lite corrió la crítica')
  assert.ok(promptOf(run, 'review').includes(CALLER))
})

test('la crítica busca los modos de fallo nombrados, también al volver a criticar', async () => {
  let turn = 0
  const run = await runFlow({
    [KEY.critique]: () => (++turn === 1
      ? { verdict: 'con-condiciones', consulted: ['api/alta.go'],
        concerns: [{ detail: 'falta el reintento', blocking: true, replan: true }] }
      : { verdict: 'aprobado', consulted: ['api/alta.go'], concerns: [] }),
    [KEY.replan]: baseScript()[KEY.plan],
  })
  ranToEnd(run.result)
  const critiques = run.prompts.filter((one) => one.key.endsWith('|critique')).map((one) => one.prompt)
  assert.equal(critiques.length, 2)
  for (const prompt of critiques) {
    assert.match(prompt, /alcance achicado/)
    assert.ok(prompt.includes('Plan: {'), 'la crítica no recibió el plan')
    assert.match(prompt, /un reintento, otra instancia o un corte entran a mitad/)
    assert.match(prompt, /un consumidor de lo que cambia que falta en impact/)
  }
  assert.match(critiques[0], /correctitud, alcance, seguridad, pruebas y conflictos/, 'lo que ya pedía sigue')
  assert.match(promptOf(run, 'replan'), /En impact, por cada función/, 'el plan corregido vuelve a declararlo')
})

test('quien revisa busca los llamadores por su cuenta y lo que encontró llega al hecho de revisión', async () => {
  const run = await runFlow({ [KEY.review]: { ...baseScript()[KEY.review], callers: [CALLER] } })
  ranToEnd(run.result)
  assert.ok(schemaOf(run, 'review').required.includes('callers'))
  assert.match(promptOf(run, 'review'), /En callers, los llamadores de lo que el diff cambia/)
  assert.ok(run.prompts.some((one) => one.prompt.includes(`llamadores: ${CALLER}`)), 'no llegó a ningún pedido')
  assert.ok(!run.prompts.some((one) => one.prompt.includes('llamadores: sin declarar')))
  const silent = await runFlow()
  assert.ok(silent.prompts.some((one) => one.prompt.includes('llamadores: sin declarar')),
    'una lista vacía se lee como «ninguno»')
})

test('un bloqueante que ya estaba antes de la entrega no manda a corregir: va al INBOX, marcado', async () => {
  const run = await runFlow(reviewed([OLD]))
  ranToEnd(run.result)
  assert.ok(!run.asked.some((key) => key.endsWith('|review-fix')), run.asked.join(', '))
  assert.match(promptOf(run, 'review-noted'), /\[ya estaba\] el módulo vecino no valida el largo/)
  assert.ok(schemaOf(run, 'review').properties.concerns.items.required.includes('preExisting'))
  assert.match(promptOf(run, 'review'), /preExisting es true si lo que el hallazgo señala ya estaba/)
})

test('lo heredado no lo corta el tope del INBOX, y lo que es sospecha o decisión conserva su destino', async () => {
  const notes = Array.from({ length: 12 }, (_, index) => ({ detail: `nota ${index}`, blocking: false, ref: 'criterio',
    verified: true, proposes: true, preExisting: false }))
  const run = await runFlow(reviewed([...notes, OLD,
    { ...OLD, detail: 'sospecha vieja', verified: false }, { ...OLD, detail: 'decisión vieja', decision: true }]))
  ranToEnd(run.result)
  const noted = promptOf(run, 'review-noted')
  assert.match(noted, /\[ya estaba\] el módulo vecino/)
  assert.doesNotMatch(noted, /\[ya estaba\] sospecha vieja/, 'una sospecha no es un defecto heredado')
  assert.doesNotMatch(noted, /decisión vieja/, 'una decisión va a su fila, no al INBOX')
})

test('dos pasadas de Review juntan los llamadores de las dos', async () => {
  let turn = 0
  const run = await runFlow({
    'Review|review-diff': { ran: true, files: ['api/alta.go', 'api/baja.go'] },
    [KEY.review]: () => (++turn === 1
      ? { ...baseScript()[KEY.review], opened: ['api/alta.go'], callers: [CALLER] }
      : { ...baseScript()[KEY.review], opened: ['api/baja.go'], callers: ['web/baja.ts:7 llama a DELETE /alta'] }) })
  ranToEnd(run.result)
  assert.ok(run.prompts.some((one) => one.prompt.includes(`llamadores: ${CALLER} | web/baja.ts:7`)),
    'la segunda pasada pisó a la primera')
})

test('el mismo bloqueante escrito o empeorado por la entrega sigue mandando a corregir', async () => {
  const run = await runFlow(reviewed([{ ...OLD, preExisting: false }]))
  assert.ok(run.asked.some((key) => key.endsWith('|review-fix')), run.asked.join(', '))
  const undeclared = await runFlow(reviewed([{ ...OLD, preExisting: undefined }]))
  assert.ok(undeclared.asked.some((key) => key.endsWith('|review-fix')), 'sin declarar origen, corrige')
})

test('sobre una superficie crítica, lo que ya estaba manda a corregir igual', async () => {
  const run = await runFlow({ ...critical, ...reviewed([OLD], { critical: SURFACE }) })
  assert.ok(run.asked.some((key) => key.endsWith('|review-fix')), run.asked.join(', '))
})

test('en la re-revisión, un bloqueante que ya estaba no hace fallar una corrección confirmada', async () => {
  let turn = 0
  const NEW = { ...OLD, detail: 'el alta no devuelve 409', preExisting: false }
  const run = await runFlow({ [KEY.review]: () => (++turn === 1
    ? { verdict: 'con-condiciones', consulted: ['api/alta.go'], concerns: [NEW] }
    : { verdict: 'con-condiciones', consulted: ['api/alta.go'], concerns: [OLD],
      previous: [{ id: 'r1-B1', fixed: true, evidence: 'api/alta.go:12 devuelve 409' }] }) })
  ranToEnd(run.result)
  assert.match(promptOf(run, 'review-noted'), /\[ya estaba\] el módulo vecino/)
})

test('fixable pide haber comprobado la corrección contra el código, no sólo haberla escrito', async () => {
  const run = await runFlow()
  assert.match(promptOf(run, 'review'),
    /comprobaste en el código que cada nombre, campo o valor que esa corrección usa existe y tiene valor/)
})
