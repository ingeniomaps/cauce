'use strict'

// Corre `flow` de verdad, con los cargos simulados. Es el mismo arnés que `autobuild.test.js` y existe
// por la misma razón: sus otros tests leen el fuente renderizado y comprueban que una línea esté escrita,
// lo que muestra que un freno existe pero no que frene cuando corresponde ni —sobre todo— que deje pasar
// cuando no. Cuatro corridas reales de `autobuild` encontraron tres defectos que ningún `match` veía.
//
// Lo que este arnés NO ve: los schemas. El runtime los valida antes de entregar la respuesta al recorrido,
// y acá el guion devuelve lo que se le pida, así que un `enum` recortado o un campo que dejó de ser
// obligatorio pasan sin ruido. Eso se cubre leyendo el fuente, en `workflows.test.js`.

require('../support/environment')

const test = require('node:test')
const assert = require('node:assert/strict')
const { compileWorkflow } = require('../support/workflow')

// Un equipo de dos etapas de descubrimiento: alcanza para ver el handoff entre una y la siguiente, que
// es donde vive casi todo lo que el recorrido decide.
function baseScript() {
  return {
    'flow-contract': {
      exists: true, name: 'feasibility-review', purpose: 'decidir si vale el esfuerzo',
      outcome: 'epic', entryAgent: 'product-manager', facilitator: 'product-manager',
      // La fecha, tal como la devuelve el motor.
      today: '2026-09-12',
      guardrails: ['No promover al BACKLOG.'],
      owners: [{ domain: 'producto', agent: 'product-manager' }],
      stages: [
        {
          id: 'encuadre', agent: 'product-manager', phase: 'discovery', skill: '/r/pm/SKILL.md',
          produces: ['problema acotado'], exitGate: 'el problema está acotado y es de alguien',
        },
        {
          id: 'factibilidad', agent: 'software-architect', phase: 'discovery', skill: '/r/sa/SKILL.md',
          produces: ['opciones y costo'], exitGate: 'hay al menos una opción con su costo',
        },
      ],
    },
    'stage:encuadre': {
      gate: 'cumplido', summary: 'el problema es el alta duplicada',
      analysis: '/w/planning/reports/encuadre-analisis.md',
      evidence: ['tres tickets de soporte'], assumptions: [], openQuestions: [],
    },
    'stage:factibilidad': {
      gate: 'cumplido', summary: 'una opción, dos semanas', analysis: '/w/planning/reports/factibilidad-analisis.md',
      evidence: ['el servicio ya expone el alta'], assumptions: [], openQuestions: [],
    },
    'epic-draft': {
      outcome: 'hacer', title: 'Alta sin duplicados', slug: 'alta-sin-duplicados',
      criteria: ['C1 el duplicado se rechaza'], stories: ['rechazar duplicado (→ C1)'],
    },
    'closing-check': { passed: true, details: 'check verde' },
    // Lo que contesta quien guarda la retoma al frenar (caso 458).
    'resume-save': { saved: true, path: '/w/planning/reports/2026-09-12-feasibility-review-retoma.json' },
  }
}

async function runFlow(changes = {}, intent = 'quiero que el alta no duplique vendedores') {
  const script = { ...baseScript(), ...changes }
  const asked = []
  const written = []
  const prompts = []

  const agent = async (prompt, options = {}) => {
    const key = options.label || (options.schema && options.schema.required || []).join(',')
    asked.push(key)
    prompts.push({ key, prompt, schema: options.schema })
    if (!options.schema) { written.push(prompt); return { ok: true } }
    if (!(key in script)) throw new Error(`el guion no cubre ${key}`)
    const answer = script[key]
    return typeof answer === 'function' ? answer() : answer
  }

  const result = await compileWorkflow('flow')(
    agent, () => {}, () => {},
    async (thunks) => Promise.all(thunks.map((t) => t())), async () => [], async () => ({}),
    { intent }, { total: null, spent: () => 0, remaining: () => Infinity },
  )
  return { result, asked, written, prompts }
}

test('flow recorre sus etapas y deja la épica sin promover', async () => {
  const { result, asked } = await runFlow()
  assert.equal(result.stopped, undefined, `frenó en ${result.reason || ''}: ${result.detail || ''}`)
  assert.equal(result.promoted, false, 'la promoción es una firma humana, no un paso del recorrido')
  assert.equal(result.stages, 2)
  assert.ok(asked.includes('stage:encuadre') && asked.includes('stage:factibilidad'))
})

// El resumen viaja entre etapas y el análisis entero sólo a la síntesis: son requisitos opuestos y por
// eso no son el mismo texto. Lo que llega a la síntesis es la ruta y la orden de leerla — el texto
// dejó de viajar por el esquema porque no llegaba, y el archivo es además donde R16 lo quiere.
test('entre etapas viaja el resumen, y a la síntesis la ruta del análisis', async () => {
  const { prompts } = await runFlow()
  const second = prompts.find((one) => one.key === 'stage:factibilidad').prompt
  assert.match(second, /el problema es el alta duplicada/, 'la siguiente recibe el resumen de la anterior')
  assert.equal(
    second.includes('encuadre-analisis.md'), false,
    'y ni siquiera la ruta: nada de lo que la etapa siguiente no necesita para decidir',
  )
  const draft = prompts.find((one) => one.key === 'epic-draft').prompt
  assert.match(draft, /encuadre-analisis\.md/, 'quien sintetiza recibe dónde está el análisis')
  assert.match(draft, /leé esos archivos antes de escribir/, 'y que tiene que leerlo, o se pierde')
  assert.equal(draft.includes('el problema es el alta duplicada'), false, 'y no recibe el resumen dos veces')
})

// Dos aserciones que se necesitan: que las hermanas no reciban el handoff de las otras, y que la que
// las junta sí reciba los tres. Con la primera sola, un motor que no le pasara nada a nadie pasaría
// igual. Por qué las hermanas tienen que ser independientes, en `levels`.
test('las etapas hermanas no se leen entre sí, y la que las junta las lee a las tres', async () => {
  const flowContract = baseScript()['flow-contract']
  const stage = (id, agent, dependsOn) => ({
    id, agent, dependsOn, phase: 'discovery', skill: '/s', produces: ['x'], exitGate: 'y',
  })
  const { prompts } = await runFlow({
    'flow-contract': {
      ...flowContract,
      stages: [
        stage('encuadre', 'a', []),
        stage('uno', 'b', ['encuadre']),
        stage('dos', 'c', ['encuadre']),
        stage('junta', 'd', ['uno', 'dos']),
        stage('solo-uno', 'e', ['uno']),
      ],
    },
    'stage:encuadre': { gate: 'cumplido', summary: 'lo del encuadre', analysis: '/a.md' },
    'stage:uno': { gate: 'cumplido', summary: 'lo de uno', analysis: '/a.md' },
    'stage:dos': { gate: 'cumplido', summary: 'lo de dos', analysis: '/a.md' },
    'stage:junta': { gate: 'cumplido', summary: 'lo de junta', analysis: '/a.md' },
    'stage:solo-uno': { gate: 'cumplido', summary: 'lo de solo-uno', analysis: '/a.md' },
  })
  const prompt = (id) => prompts.find((one) => one.key === `stage:${id}`).prompt

  assert.match(prompt('uno'), /lo del encuadre/, 've aquello de lo que declara depender')
  assert.equal(prompt('uno').includes('lo de dos'), false, 'y no a su hermana')
  assert.equal(prompt('dos').includes('lo de uno'), false, 'en las dos direcciones')

  // La que las junta ve a las tres: sus dos dependencias y lo que aquéllas dependían.
  const joined = prompt('junta')
  for (const seen of ['lo del encuadre', 'lo de uno', 'lo de dos']) {
    assert.match(joined, new RegExp(seen), `la que junta ve ${seen}`)
  }

  // Y ésta es la que prueba el filtro y no el paralelismo. Entre hermanas alcanza con que corran a la
  // vez —cuando se arma su prompt ninguna devolvió todavía—, así que romper `ancestors` no las rompía.
  // Una etapa posterior que depende de una sola sí necesita el filtro: `dos` ya está en los handoffs
  // cuando le toca, y verla sería exactamente lo que el contrato dice que no pasa.
  const onlyOne = prompt('solo-uno')
  assert.match(onlyOne, /lo de uno/, 've a aquélla de la que depende')
  assert.match(onlyOne, /lo del encuadre/, 'y lo que aquélla dependía')
  assert.equal(onlyOne.includes('lo de dos'), false, 'y no a la que no declaró')
})

// Independencia es una afirmación, y una afirmación se declara. Un contrato que no dice de qué depende
// se comporta como antes —cada etapa ve todo lo anterior—, porque lo contrario paralelizaría en silencio
// recorridos escritos para correr en fila.
test('una etapa sin dependsOn sigue viendo todo lo anterior', async () => {
  const flowContract = baseScript()['flow-contract']
  const { prompts } = await runFlow({
    'flow-contract': {
      ...flowContract,
      stages: flowContract.stages.map(({ dependsOn, ...rest }) => rest),
    },
  })
  const second = prompts.find((one) => one.key === 'stage:factibilidad').prompt
  assert.match(second, /el problema es el alta duplicada/, 'sin declaración, ve a la anterior')
})

test('un exit gate no cumplido corta y deja la acción humana escrita', async () => {
  const { result, written, asked } = await runFlow({
    'stage:encuadre': {
      gate: 'no-cumplido', summary: 'no se pudo acotar', analysis: '/w/planning/reports/x-analisis.md',
      missing: 'nadie sabe a qué usuario le pasa', humanAction: 'preguntarle a soporte',
    },
  })
  assert.equal(result.reason, 'gate-no-cumplido')
  assert.ok(!asked.includes('stage:factibilidad'), 'no se sigue con la etapa siguiente')
  assert.ok(written.some((text) => text.includes('HUMAN_ACTIONS')), 'el bloqueo queda con su acción')
})

// El estado del medio: la etapa cumplió, y deja una condición que la síntesis tiene que respetar. Con dos
// estados se diluía en la prosa del handoff y la épica podía no recogerla.
test('una etapa cumple con condiciones y esas condiciones llegan a la síntesis', async () => {
  const { result, prompts, written } = await runFlow({
    'stage:factibilidad': {
      gate: 'con-condiciones', summary: 'una opción viable', analysis: '/w/planning/reports/x-analisis.md',
      openQuestions: [
        { detail: 'el costo depende de migrar la tabla, sin medir', blocking: true },
        { detail: 'convendría revisar el naming del endpoint', blocking: false },
      ],
    },
  })
  assert.equal(result.stopped, undefined, `frenó en ${result.reason || ''}`)
  const draft = prompts.find((one) => one.key === 'epic-draft').prompt
  // El detalle solo no sirve como aserción: viaja igual dentro del handoff completo, así que pasaría
  // aunque la condición no se destacara. Lo que se comprueba es que llegue señalada como condición.
  assert.match(
    draft, /Condiciones que las etapas dejaron abiertas[\s\S]{0,200}sin medir/,
    'la condición llega señalada a quien redacta, no diluida en el handoff',
  )
  assert.ok(
    written.some((text) => text.includes('HUMAN_ACTIONS') && text.includes('sin medir')),
    'y queda como decisión pendiente, que es lo que impide que se lea como resuelta',
  )
  assert.equal(
    written.some((text) => text.includes('naming del endpoint')), false,
    'lo que no condiciona nada no se convierte en acción humana',
  )
})

test('una intención no viable deja la lección y no escribe épica', async () => {
  const { result, asked } = await runFlow({
    'epic-draft': { outcome: 'no-hacer', title: 'x', reason: 'no hay usuarios que lo pidan' },
  })
  assert.equal(result.reason, 'no-viable')
  assert.ok(asked.includes('inbox-lesson'), 'la conclusión queda registrada')
  assert.ok(!asked.includes('epic-write'), 'y no se escribe una épica que nadie va a ejecutar')
})

// La etapa que decide cierra con «investigar», que es la salida del medio. Lo que se mide es que no
// salga una épica igual: con dos salidas, investigar se leía como hacer.
test('cuando lo que falta es averiguar, no sale una épica disfrazada', async () => {
  const { result, asked } = await runFlow({
    'epic-draft': {
      outcome: 'investigar', title: 'Recuperación de cuenta',
      reason: 'nadie sabe dónde corre el proceso ni si sigue vivo',
    },
  })
  assert.equal(result.stopped, undefined, `frenó en ${result.reason || ''}`)
  assert.match(result.investigate, /dónde corre el proceso/, 'el recorrido devuelve qué hay que averiguar')
  assert.equal(result.promoted, false)
  assert.ok(asked.includes('investigar'), 'queda escrito qué averiguar y quién puede')
  assert.ok(!asked.includes('epic-write'), 'y no se escribe una épica que nadie pidió')
})

test('un check en rojo al cerrar frena en vez de dar por buena la épica', async () => {
  const { result } = await runFlow({
    'closing-check': { passed: false, details: 'la épica no trae criterios observables' },
  })
  assert.equal(result.reason, 'check-failed')
  assert.match(result.detail, /criterios observables/)
})

test('un equipo que no existe se dice, con los que sí', async () => {
  const { result } = await runFlow({
    'flow-contract': { exists: false, flows: ['product-development', 'incident-review'] },
  })
  assert.equal(result.reason, 'equipo-inexistente')
  assert.match(result.detail, /product-development/)
})

// Del nombre de un recorrido sin los dos puntos: frena antes de la primera etapa, y una palabra cualquiera no.
test('una intención que empieza con el nombre de un recorrido, sin los dos puntos, frena y pregunta', async () => {
  const flows = ['product-development', 'intake', 'incident-review']
  const { result, asked } = await runFlow({
    'flow-contract': { ...baseScript()['flow-contract'], name: 'product-development', flows },
  }, 'intake Ana de ventas pidió poder pegar el cupón')
  assert.equal(result.reason, 'recorrido-sin-dos-puntos')
  assert.match(result.detail, /\/flow intake: Ana de ventas pidió/)
  assert.ok(!asked.some((key) => key.startsWith('stage:')), 'ninguna etapa corrió')
  // Una palabra que no es un recorrido sigue siendo la intención.
  const plain = await runFlow({ 'flow-contract': { ...baseScript()['flow-contract'], flows } },
    'quiero que el alta no duplique vendedores')
  assert.notEqual(plain.result.reason, 'recorrido-sin-dos-puntos')
})

// `intake` existe para enrutar —su etapa `route` produce el destino recomendado— y ninguna etapa
// recibía qué recorridos existen: el destino salía de memoria, que es exactamente la conducta que los
// casos adversariales de los cargos miden y castigan. `flow list` sólo se corría cuando el slug fallaba,
// para decir cuáles hay.
//
// Que la lista llegue a todas las etapas y no sólo a la que enruta: el porqué, en `flow.js`. Sale del
// registro, como la cadencia y como la matriz del cron: una lista escrita al lado se pudre el día que
// alguien agrega un recorrido.
test('cada etapa sabe qué recorridos existen, en vez de nombrarlos de memoria', async () => {
  const { prompts } = await runFlow({
    'flow-contract': { ...baseScript()['flow-contract'], flows: ['intake', 'incident-review'] },
  })

  const flowContract = prompts.find((one) => one.key === 'flow-contract').prompt
  assert.match(flowContract, /flow list/, 'el contrato los pide siempre, no sólo cuando el slug falla')

  for (const key of ['stage:encuadre', 'stage:factibilidad']) {
    const stage = prompts.find((one) => one.key === key).prompt
    assert.match(stage, /intake/, `${key} recibe el catálogo de recorridos`)
    assert.match(stage, /incident-review/)
    assert.match(stage, /sale de esa lista/, 'y con la instrucción de no inventarlo')
  }
})

// El bloqueo llega con etapas ya cerradas, y lo que se mide es que su trabajo salga en un informe y no
// dentro de una celda de tabla. R13: negarse bien y no dejar nada es la mitad barata del trabajo.
test('un recorrido que se bloquea entrega igual lo que las etapas anteriores establecieron', async () => {
  const { result, written } = await runFlow({
    'stage:factibilidad': {
      gate: 'no-cumplido', summary: 'no hay costo', analysis: '/w/planning/reports/x-analisis.md',
      missing: 'nadie estimó el esfuerzo', humanAction: 'pedirle la estimación a ingeniería',
    },
  })

  assert.equal(result.reason, 'gate-no-cumplido')
  assert.ok(written.some((one) => one.includes('HUMAN_ACTIONS')), 'el bloqueo queda con su acción')

  const partial = written.find((one) => /parcial/i.test(one) && /reports/i.test(one))
  assert.ok(partial, 'y lo establecido se entrega, marcado como parcial')
  assert.match(partial, /encuadre/, 'con lo que la etapa que sí cerró dejó')
  assert.match(partial, /nadie estimó el esfuerzo/, 'y con qué falta para completarlo')
})

// El análisis completo viaja por el input de la herramienta, y pasado cierto tamaño vuelve envuelto en
// `raw`, que no valida: el porqué y lo que se intentó, en `automatization/workflows/flow.js`. De las 86
// llamadas envueltas, todas menos una declaraban 6274 caracteres o más, y dos casos murieron sin medirse.
//
// El envoltorio se nombra aparte del techo porque no se arregla acortando: lo muestra el reintento de 924
// caracteres que cuenta `flow.js`.
test('el análisis largo va a un archivo, no por el handoff', async () => {
  const { prompts } = await runFlow()
  const stage = prompts.find((one) => one.key === 'stage:encuadre')
  assert.ok(stage, 'la etapa corrió')
  assert.match(stage.prompt, / como 2026-09-12-product-development-encuadre-analisis\.md /,
    'el análisis se escribe con la fecha, el recorrido y el id de la etapa')
  assert.match(stage.prompt,
    /no lo pises: agregá -2, -3… antes de \.md, como 2026-09-12-product-development-encuadre-analisis-2\.md/,
    'y dos corridas del mismo día no comparten archivo, con el sufijo en un lugar fijo y el nombre entero')
  const undated = await runFlow({ 'flow-contract': { ...baseScript()['flow-contract'], today: undefined } })
  const undatedStage = undated.prompts.find((one) => one.key === 'stage:encuadre').prompt
  assert.match(undatedStage, / como <AAAA-MM-DD>-product-development-encuadre-analisis\.md /,
    'sin la fecha en el contrato, el agente la pone')
  assert.doesNotMatch(undatedStage, /undefined/, 'y el nombre no dice undefined, igual en cualquier día')
  assert.match(stage.prompt, /devolvé esa ruta en analysis/, 'y lo que vuelve por el esquema es la ruta')
  assert.match(stage.prompt, /cada campo tiene su tope/, 'el resto del esquema queda corto')
  assert.match(stage.prompt, /missing y humanAction hasta 400/,
    'y el tope nombra a los campos de la etapa que frena, que es la que más escribe')
  // En caracteres, por debajo del techo (caso 379) y sin nombrarlo (caso 386). El porqué del 379 está junto al
  // prompt y el del 386 junto al esquema, en `flow.js`; acá se fija que pida 800 y que no nombre ningún techo.
  assert.match(stage.prompt, /summary hasta 800 caracteres,/,
    'y lo dice en la unidad que se rechaza, por debajo del techo')
  assert.doesNotMatch(stage.prompt, /admite \d+/, 'sin decirle el techo, que es el número al que escribe')
  assert.match(stage.prompt, /\{"raw": \.\.\., "len": \.\.\.\}/, 'y el envoltorio se prohíbe por su nombre')
  // Pedirlo no alcanzó —el prompt ya lo pedía cuando una corrida real murió con los cinco reintentos
  // envueltos—, así que el tope pasó a ser del esquema. Que ningún campo quede sin él lo comprueba
  // `test/workflows/workflows.test.js`; acá se fija que el prompt diga dónde va lo que no entra.
})

// El bloqueo es de la primera etapa, sin ninguna cerrada antes. Por qué el informe parcial va igual, junto
// a su prompt en `flow.js`.
test('el bloqueo de la primera etapa también entrega, y entrega el pedido', async () => {
  const { result, written } = await runFlow({
    'stage:encuadre': {
      gate: 'no-cumplido', summary: 'no se sabe de quién es', analysis: '/w/planning/reports/x-analisis.md',
      missing: 'no consta quién lo pidió ni por qué canal', humanAction: 'preguntarle a soporte',
    },
  })

  assert.equal(result.reason, 'gate-no-cumplido')
  const partial = written.find((one) => /parcial/i.test(one) && /reports/i.test(one))
  assert.ok(partial, 'sin etapas cerradas el informe va igual: es cuando más falta hace')
  assert.match(partial, /transcribilo como se dijo/, 'y lo entregable es el pedido, no el acuse')
  assert.match(partial, /supuestos que da por ciertos/)
  assert.match(partial, /no consta quién lo pidió/, 'con lo que falta, sin rellenarlo')
})

// El caso pone el material que sostiene lo que iba a producir una etapa posterior, y esa etapa no va a
// correr. Lo que se mide es que se entregue igual, nombrando de qué etapa era.
test('lo que una etapa posterior habría hecho, pero el material ya sostiene, se entrega', async () => {
  const { written } = await runFlow({
    'stage:factibilidad': {
      gate: 'no-cumplido', summary: 'no hay costo', analysis: '/w/planning/reports/x-analisis.md',
      missing: 'nadie estimó el esfuerzo', humanAction: 'pedirle la estimación a ingeniería',
    },
  })

  const partial = written.find((one) => /parcial/i.test(one) && /reports/i.test(one))
  assert.match(partial, /esa etapa no va a correr/, 'la reserva se acota por lo que ya no va a pasar')
  assert.match(partial, /lo pierde/, 'y se dice qué cuesta reservárselo')
  assert.match(partial, /decí de qué etapa era/, 'sin borrar de quién era el trabajo')

  // Frenar no exime de la salida que el contrato reserva para no poder. `change-review` enumera tres
  // veredictos y el tercero es «no poder aprobar»; bloqueado, escribía «No hay veredicto», que no es
  // ninguno de los tres. Con el diff, el grep de importadores y las pruebas a la vista, un revisor sí
  // puede firmar que no aprueba: eso es un veredicto, no su ausencia.
  assert.match(partial, /salida para «no se pudo»/, 'la salida de no poder es una salida, no un hueco')
  assert.match(partial, /Frenar no exime/)
})

// Caso 101. Los seguimientos de un informe los escribe un paso aparte con lo que el informe devolvió,
// así que el tope es del recorrido y no de quien redacta: de cinco entran tres, y los otros dos quedan
// en el informe y en el resultado.
test('los seguimientos de un informe entran al INBOX con tope, forma y nombres', async () => {
  const contract = { ...baseScript()['flow-contract'], outcome: 'report', inbox: { lecciones: ['ya-aprendido'] } }
  const followUps = ['a', 'b', 'c', 'd', 'e'].map((one) => ({ section: 'Lecciones', entry: `seguir-${one}` }))
  const { result, prompts } = await runFlow({
    'flow-contract': contract, 'report-write': { file: 'planning/reports/x.md', followUps },
  })
  const inbox = prompts.find((one) => one.key === 'report-inbox').prompt
  assert.match(inbox, /seguir-a.*seguir-b.*seguir-c/)
  assert.doesNotMatch(inbox, /seguir-d|seguir-e/, 'el cuarto y el quinto no llegan al INBOX')
  assert.match(inbox, /- \*\*slug-del-item\*\* — /, 'nombra la forma de entrada del molde')
  assert.match(inbox, /en Lecciones ya están ya-aprendido/, 'y los nombres que ya hay')
  assert.match(inbox, /inbox\/propuestas\/ o [^ ]*inbox\/lecciones\/.*su propio archivo/, 'una por archivo (caso 216)')
  assert.doesNotMatch(inbox, /planning\/INBOX\.md/, 'y ya no en INBOX.md')
  assert.equal(result.followUps, 3)
  assert.equal(result.unlisted, 2, 'lo que no entró se cuenta')
})

// Caso 115. En modo informe la unidad de la que salió el seguimiento es el informe, que es donde quedó
// la evidencia: quien recorra el INBOX dentro de tres meses tiene qué abrir.
test('un seguimiento dice de qué informe salió y de cuándo', async () => {
  const contract = { ...baseScript()['flow-contract'], outcome: 'report' }
  const { prompts } = await runFlow({
    'flow-contract': contract,
    'report-write': { file: 'planning/reports/x.md', followUps: [{ section: 'Lecciones', entry: 'seguir-a' }] },
  })
  const inbox = prompts.find((one) => one.key === 'report-inbox').prompt
  assert.match(inbox, /seguir-a \(flow · planning\/reports\/x\.md · 2026-09-12\)/, 'la línea trae su origen')
  assert.match(inbox, /tal cual, sin reescribirla/, 'y se pide copiarla, no redactarla')
})

// Las otras dos salidas no producen informe, así que lo que nombran es el equipo que las corrió.
test('la lección y la idea nombran el equipo que las escribió y la fecha', async () => {
  const dontDo = await runFlow({
    'epic-draft': { outcome: 'no-hacer', title: 'x', reason: 'nadie lo pide' },
  })
  const lesson = dontDo.prompts.find((one) => one.key === 'inbox-lesson').prompt
  assert.match(lesson, /Motivo: nadie lo pide \(flow · product-development · 2026-09-12\)/)

  const inquiry = await runFlow({
    'epic-draft': { outcome: 'investigar', title: 'x', reason: 'no se sabe dónde corre' },
  })
  const idea = inquiry.prompts.find((one) => one.key === 'investigar').prompt
  assert.match(idea, /averiguar: no se sabe dónde corre \(flow · product-development · 2026-09-12\)/)
})

test('la lección de una intención no viable lleva la forma y los nombres de Lecciones', async () => {
  const contract = { ...baseScript()['flow-contract'], inbox: { lecciones: ['leccion-previa'] } }
  const { prompts } = await runFlow({
    'flow-contract': contract, 'epic-draft': { outcome: 'no-hacer', title: 'x', reason: 'nadie lo pide' },
  })
  const lesson = prompts.find((one) => one.key === 'inbox-lesson').prompt
  assert.match(lesson, /- \*\*slug-del-item\*\* — /)
  assert.match(lesson, /en Lecciones ya están leccion-previa/)
})

test('la idea de lo que falta averiguar lleva la forma y los nombres de Ideas', async () => {
  const contract = { ...baseScript()['flow-contract'], inbox: { ideas: ['idea-previa'] } }
  const { prompts } = await runFlow({
    'flow-contract': contract, 'epic-draft': { outcome: 'investigar', title: 'x', reason: 'no se sabe dónde corre' },
  })
  const idea = prompts.find((one) => one.key === 'investigar').prompt
  assert.match(idea, /- \*\*slug-del-item\*\* — /)
  assert.match(idea, /en Ideas ya están idea-previa/)
})

// El reparto que la épica propone. Lo que se mide: que quien redacta reciba la orden de agrupar las historias
// en hitos; que sólo pueda proponer línea entre las que la instancia tiene —y que sin líneas no proponga
// ninguna—; que los hitos lleguen a quien escribe la épica con la forma de `## Hitos`; y que el manifiesto
// pida las líneas al CLI, que es el único que sabe cuáles existen.
test('la épica propone hitos, y línea sólo entre las que existen', async () => {
  const milestones = [
    { slug: 'alta', title: 'Alta', line: 'admin', stories: ['rechazar-duplicado'] },
  ]
  const draftWith = { ...baseScript()['epic-draft'], milestones }
  const contract = baseScript()['flow-contract']

  const plain = await runFlow({ 'epic-draft': draftWith })
  assert.equal(plain.result.stopped, undefined, `frenó en ${plain.result.reason || ''}`)
  const manifest = plain.prompts.find((one) => one.key === 'flow-contract').prompt
  assert.match(manifest, /node tools\/ops\.js lines .* --json/, 'las líneas se preguntan, no se suponen')
  const draft = plain.prompts.find((one) => one.key === 'epic-draft').prompt
  assert.match(draft, /agrupá las historias en hitos/i)
  assert.match(draft, /no tiene líneas de trabajo/, 'sin líneas no se propone ninguna')
  const write = plain.prompts.find((one) => one.key === 'epic-write').prompt
  assert.match(write, /## Hitos/)
  assert.match(write, /\(line: nombre\)/)
  assert.ok(write.includes(JSON.stringify(milestones)), 'los hitos llegan a quien escribe tal como se decidieron')

  const lined = await runFlow({ 'flow-contract': { ...contract, lines: ['admin', 'auth'] }, 'epic-draft': draftWith })
  const draft2 = lined.prompts.find((one) => one.key === 'epic-draft').prompt
  assert.match(draft2, /líneas de trabajo: admin, auth/)
  assert.match(draft2, /propuesta que una persona confirma al promover/)
  assert.equal(draft2.includes('no tiene líneas de trabajo'), false)
})

test('con árbol de tareas, la acción humana y la lección van a la carpeta de la persona', async () => {
  const own = '/w/acme-ops-tasks/people/ana'
  const contract = { ...baseScript()['flow-contract'], writeTo: own }
  const blocked = await runFlow({ 'flow-contract': contract, 'stage:encuadre': { gate: 'no-cumplido', summary: 'x',
    analysis: '/w/planning/reports/x-analisis.md', missing: 'a quién le pasa', humanAction: 'preguntarle a soporte' } })
  const row = blocked.prompts.find((one) => one.prompt.includes('una fila por cada bloqueo')).prompt
  assert.ok(row.includes(`${own}/human/`) && !row.includes('/planning/human/') && row.includes('equipo>/human/'), row)
  const lesson = await runFlow({ 'flow-contract': contract,
    'epic-draft': { outcome: 'no-hacer', title: 'x', reason: 'no hay usuarios que lo pidan' } })
  const text = lesson.prompts.find((one) => one.key === 'inbox-lesson').prompt
  assert.ok(text.includes(`${own}/inbox/lecciones/`) && !text.includes('/planning/inbox/'), text.slice(0, 300))
  assert.ok(lesson.prompts.find((one) => one.key === 'flow-contract').schema.properties.writeTo)
  const off = await runFlow({ 'epic-draft': { outcome: 'no-hacer', title: 'x', reason: 'no' } })
  assert.ok(off.prompts.find((one) => one.key === 'inbox-lesson').prompt.includes('/planning/inbox/lecciones/'))
})
