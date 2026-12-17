'use strict'

// Elegir una tarea y reservarla, que es todo lo que pasa antes de planificar nada: la carrera con otra
// corrida, el reclamo que falla sobre el mismo slug, y la partición. Vive aparte de `autobuild.test.js`
// porque tiene otro reloj: allá se mide qué hace el recorrido construyendo y cerrando, y acá qué hace
// para conseguir —o soltar— una reserva, que cambia cuando cambian `claim` y `release`.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, runFlow } = require('../support/autobuild-harness')

// Dos corridas en paralelo preguntan y reservan por separado, así que entre las dos cosas otra puede
// haber tomado la tarea. Perder esa carrera no es un error del recorrido: se relee y se sigue con lo que
// quedó libre. Sin esta prueba, la rama que lo maneja se ve igual escrita bien que escrita mal — las dos
// terminan la corrida sin romper, y sólo una deja de construir lo que otro ya está construyendo.
test('perder la carrera por una tarea no rompe la corrida ni la construye igual', async () => {
  const { result, phases } = await runFlow({ [KEY.claim]: { claimed: false, details: 'la tomó otro' } })
  assert.equal(result.stopped, undefined, `frenó: ${JSON.stringify(result)}`)
  assert.deepEqual(result.done, [], 'no cerró ninguna tarea')
  assert.ok(phases.includes('Claim'), 'llegó a reservar')
  assert.ok(!phases.includes('Build'), 'y no construyó lo que otro ya tenía tomado')
})

// La mitad cara de perder la carrera: quedarse pegado sobre el mismo slug. El porqué del corte está en el
// recorrido, al lado de la condición; lo que se fija acá es que corte **a la primera** —una sola fase
// Claim— y que la parada arrastre lo que contestó el reclamo, que después es lo único que queda para
// diagnosticar.
//
// Las dos direcciones van juntas porque separadas no dicen nada: la prueba de arriba fija que perder la
// carrera **no** frena, y ésta que quedarse pegado **sí**. Un recorrido que frena siempre pasaría la
// segunda, y uno que no frena nunca pasaría la primera.
test('un reclamo que falla sobre la misma tarea para, en vez de reintentar sin fin', async () => {
  const stuck = { ...baseScript()[KEY.context], claimed: false }
  const { result, phases } = await runFlow(
    { [KEY.claim]: { claimed: false, details: 'T-1 no está en BACKLOG: sólo se toma trabajo ya promovido.' } },
    { contexts: [stuck, stuck, stuck] },
  )
  assert.equal(result.reason, 'claim-stuck', `no frenó: ${JSON.stringify(result).slice(0, 160)}`)
  assert.match(result.detail, /no está en BACKLOG/,
    'y la parada lleva lo que contestó el reclamo, que es lo que dice cuál de los dos defectos fue')
  assert.equal(phases.filter((one) => one === 'Claim').length, 1, 'reclamó una sola vez')
})

// Y la carrera perdida con la cola **todavía con trabajo**, que es la forma en que ocurre de verdad:
// quien la tomó ya la reclamó, así que `context` la saltea y ofrece la siguiente. Ahí el recorrido tiene
// que seguir, no frenar. Sin esta prueba, la condición que separa «perdí la carrera» de «me quedé
// pegado» se puede escribir de más y nada lo nota: el escenario de arriba deja la cola vacía, así que
// una parada que frenara siempre pasaría igual.
test('perder la carrera con cola pendiente sigue con la tarea que quedó libre', async () => {
  const base = baseScript()[KEY.context]
  const otherTask = { ...base, slug: 'T-2', claimed: false }
  const empty = { ...base, hasTask: false, queued: 0 }
  const { result, phases } = await runFlow(
    { [KEY.claim]: { claimed: false, details: 'la tomó otro' }, 'Claim|claim:T-2': { claimed: true } },
    // La primera lectura es la que arranca la corrida: T-1. La segunda es la de después del reclamo
    // perdido, y ahí la cola ya ofrece la que quedó libre.
    { contexts: [base, otherTask, empty, empty] },
  )
  assert.equal(result.reason, undefined, `frenó: ${JSON.stringify(result).slice(0, 140)}`)
  assert.equal(phases.filter((one) => one === 'Claim').length, 2,
    'reclamó la que perdió y después la que quedó libre')
})

// Cambiar de tarea a mitad de corrida es correcto —la cola es la fuente de verdad— y no puede ser mudo:
// quien autorizó la corrida pidió un hito y va a recibir el cierre de una tarea que no eligió. Las dos
// vueltas que lo hacen lo dicen, y por eso se miden juntas: cubrir una sola deja la otra en silencio.
test('cambiar de tarea a mitad de corrida se dice, en las dos vueltas que lo hacen', async () => {
  const base = baseScript()[KEY.context]
  const otherTask = { ...base, slug: 'T-2', claimed: false }
  const empty = { ...base, hasTask: false, queued: 0 }

  const race = await runFlow(
    { [KEY.claim]: { claimed: false, details: 'la tomó otro' }, 'Claim|claim:T-2': { claimed: true } },
    { contexts: [base, otherTask, empty, empty] },
  )
  assert.ok(race.said.some((text) => text.includes('T-1') && text.includes('sigue con T-2')),
    `la carrera perdida no dijo con qué sigue: ${JSON.stringify(race.said)}`)

  const split = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [{ ...base, claimed: true }, { ...otherTask, claimed: true }, empty, empty] },
  )
  assert.ok(split.said.some((text) => text.includes('T-1') && text.includes('sigue con T-2')),
    `la partición no dijo con qué sigue: ${JSON.stringify(split.said)}`)
})

// Por qué una tarea partida tiene que soltar su reserva está en la rama que la parte
// (automatization/workflows/autobuild.js). Lo que se fija acá son las dos cosas que ahí no se ven: que
// suelta **la partida** y no una subtarea —`T-1a` contiene a `T-1`, así que la aserción va por palabra
// entera—, y que lo hace después del reemplazo. La mitad de ausencia vive en la prueba de
// `split-not-applied`, que es donde el reemplazo no ocurre (caso 163).
test('una tarea partida suelta su reclamo antes de seguir', async () => {
  const base = baseScript()[KEY.context]
  const otherTask = { ...base, slug: 'T-2', claimed: true }
  const empty = { ...base, hasTask: false, queued: 0 }

  const { prompts, asked } = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [{ ...base, claimed: true }, otherTask, empty, empty] },
  )

  const release = prompts.find((one) => one.key.startsWith('Decompose|') && /\brelease\b/.test(one.prompt))
  assert.ok(release, `la partición no soltó el reclamo: ${JSON.stringify(asked)}`)
  assert.match(release.prompt, /\bT-1\b/, 'y suelta la tarea partida, no otra')

  // El orden se compara sobre `asked` y no sobre el fuente: las dos llamadas se leen seguidas en el
  // archivo y eso no dice cuál corrió primero si una queda dentro de una rama que no se tomó.
  assert.ok(asked.indexOf('Decompose|split') < asked.indexOf(release.key),
    `soltó antes de reemplazar el BACKLOG: ${JSON.stringify(asked)}`)
})

// Por qué la épica tiene que moverse con la partición está junto a la consigna que la parte
// (automatization/workflows/autobuild.js). Acá se fija lo que ahí no se ve: que la épica se nombra por su
// id y no en abstracto —el agente tiene que saber cuál abrir— y, en el espejo de abajo, que una tarea
// suelta no reciba una instrucción sobre un roadmap que no la contiene (caso 169).
test('partir una tarea de una épica actualiza también sus historias', async () => {
  const base = baseScript()[KEY.context]
  const empty = { ...base, hasTask: false, queued: 0 }
  const { prompts } = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [{ ...base, claimed: true }, { ...base, slug: 'T-2', claimed: true }, empty, empty] },
  )
  const split = prompts.find((one) => one.key === 'Decompose|split').prompt
  assert.match(split, /E1/, 'la consigna nombra la épica de la tarea que parte')
  assert.match(split, /[Hh]istoria/, 'y manda a reemplazar su historia, no sólo la línea del BACKLOG')
})

// Y el espejo, que es el que evita que la consigna mande a tocar una épica que no existe: una tarea
// suelta se parte sin nombrar ninguna.
test('partir una tarea sin épica no manda a tocar ningún roadmap', async () => {
  const base = { ...baseScript()[KEY.context], epic: '' }
  const empty = { ...base, hasTask: false, queued: 0 }
  const { prompts } = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [{ ...base, claimed: true }, { ...base, slug: 'T-2', claimed: true }, empty, empty] },
  )
  const split = prompts.find((one) => one.key === 'Decompose|split').prompt
  assert.doesNotMatch(split, /[Hh]istoria/, 'sin épica no hay lista de historias que arreglar')
})

// Y la tercera lectura posible del mismo slug: la reserva **es nuestra** y quien la pidió contestó que
// no. Ahí frenar sería tirar una corrida por un error de reporte, y el estado lo desmiente — comprobado
// contra el motor: `context` devuelve `claimed: true` para el runner que reclamó, y otro slug para el que
// perdió la carrera. Por eso la parada mira las dos cosas y no sólo el slug.
test('un reclamo mal reportado no frena si el estado dice que la tarea es nuestra', async () => {
  const base = baseScript()[KEY.context]
  const ours = { ...base, claimed: true }
  const empty = { ...base, hasTask: false, queued: 0 }
  const { result, phases } = await runFlow(
    { [KEY.claim]: { claimed: false, details: 'no supe leer el exit code' } },
    { contexts: [{ ...base, claimed: false }, ours, empty] },
  )
  assert.equal(result.reason, undefined, `frenó: ${JSON.stringify(result).slice(0, 160)}`)
  assert.ok(phases.includes('Build'), 'y construyó la tarea que ya tenía reservada')
})

// Lo que se mide es la cola, no la escritura. Una escritura pedida a un agente siempre «sale bien», así
// que un corte escrito sobre ella pasaría en verde sin comprobar nada; el porqué está en el recorrido.
test('si el BACKLOG no cambió tras partir la tarea, el recorrido para', async () => {
  const big = { ...baseScript()[KEY.context], claimed: true }
  const { result, prompts } = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [big, big, big] },
  )
  assert.equal(result.reason, 'split-not-applied', `no frenó: ${JSON.stringify(result).slice(0, 160)}`)
  assert.match(result.detail, /la escritura no ocurrió como se pidió/)

  // Y no suelta el reclamo: la tarea sigue viva, así que su reserva sigue siendo la correcta. Es la
  // mitad de ausencia del caso 163 — soltar antes de comprobar que el reemplazo ocurrió deja la tarea
  // en la cola y sin reservar, que se lee igual de bien y es el estado contrario al que hace falta.
  assert.deepEqual(prompts.filter((one) => /\brelease\b/.test(one.prompt)).map((one) => one.key), [],
    'soltó una reserva sobre una tarea que sigue en la cola')
})

// Caso 385: partir pide slugs nuevos, y si una parte reusó el de la partida la parada lo dice. El porqué, en
// `autobuild.js`, junto a la relectura de la cola después de partir.
test('partir pide slugs nuevos, y si una parte reusó el de la partida la parada lo dice', async () => {
  const big = { ...baseScript()[KEY.context], claimed: true }
  const { result, prompts } = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [big, { ...big, queued: big.queued + 1 }] },
  )
  const split = prompts.find((one) => one.key === 'Decompose|split')
  assert.ok(split, 'no hubo partición')
  assert.match(split.prompt, /slug nuevo, distinto de T-1/)

  assert.equal(result.reason, 'split-not-applied', JSON.stringify(result).slice(0, 160))
  assert.match(result.detail, /reus[oó] el slug de T-1/)
  assert.doesNotMatch(result.detail, /la escritura no ocurrió/, 'la escritura sí ocurrió: la cola creció')

  // Y si la cola creció con todas las partes, el slug no lo reusó nadie: la partida quedó al lado de sus partes.
  const left = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [big, { ...big, queued: big.queued + 2 }] },
  )
  assert.match(left.result.detail, /T-1 quedó en ella: sacala/)
  assert.doesNotMatch(left.result.detail, /reus[oó]/)

  // Una cola que creció a medias no es «no ocurrió», y una estimación sin subtareas no revienta la corrida.
  const partial = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b', 'T-1c'] } },
    { contexts: [big, { ...big, queued: big.queued + 1 }] },
  )
  assert.match(partial.result.detail, /creció en 1 de 3/)
  const none = await runFlow({ [KEY.decompose]: { hours: 12, needsSplit: true } }, { contexts: [big, big] })
  assert.equal(none.result.reason, 'split-not-applied', JSON.stringify(none.result).slice(0, 160))
})
// Qué distingue una cola ocupada de una terminada, y por qué importa, está junto a la guarda que las
// separa (`automatization/workflows/autobuild.js`, la condición sobre `queued`).
//
// Las dos pruebas van juntas porque separadas no fijan nada: sin la segunda, un recorrido que frenara
// siempre pasaría la primera, y el modo de fallo que esto ataca es exactamente confundir los dos casos.
// Lo que la mutación deja ver es la conducta vieja entera — `phases: [Triage, Pick, Closing]` y
// `done: []`, una corrida que informa que no había nada que hacer.
test('una cola reclamada por otro runner se dice, en vez de cerrar como si estuviera vacía', async () => {
  const busy = { ...baseScript()[KEY.context], hasTask: false, queued: 2 }
  const { result } = await runFlow({}, { contexts: [busy] })
  assert.equal(result.reason, 'queue-unavailable', `no lo dijo: ${JSON.stringify(result).slice(0, 200)}`)
  assert.match(result.detail, /2/, 'y dice cuántas hay, que es lo que separa esto de una cola vacía')
})

// Caso 592: lo tomado por el hito de otra persona no se suelta desde esta corrida ni con `ops release`.
test('una cola tomada por el hito de otra persona no manda a soltarla', async () => {
  const held = { ...baseScript()[KEY.context], hasTask: false, queued: 2,
    taken: [{ slug: 'cobrar', owner: 'ana', milestone: 'ana.cobros' }, { slug: 'reembolsar', owner: 'ana',
      milestone: 'ana.cobros' }] }
  const { result } = await runFlow({}, { contexts: [held] })
  assert.equal(result.reason, 'queue-unavailable')
  assert.match(result.detail, /cobrar y reembolsar son del hito ana\.cobros, que tiene ana: lo suelta quien lo reclamó/)
  assert.doesNotMatch(result.detail, /se suelta con/)
  const one = { ...held, queued: 1, taken: [held.taken[0]] }
  const single = await runFlow({}, { contexts: [one] })
  assert.match(single.result.detail, /cobrar es del hito ana\.cobros, que tiene ana/, 'una sola, en singular')
})

// Caso 602: lo de un hito mío reclamado desde otra máquina lo pasa una persona con `--here`, no esta corrida.
test('una cola tomada por un hito propio desde otra máquina manda a --here y no a quien lo reclamó', async () => {
  const away = { ...baseScript()[KEY.context], hasTask: false, queued: 1,
    taken: [{ slug: 'cobrar', owner: 'ana', milestone: 'ana.cobros', away: true, machine: '6d3e0f1d1a60' }] }
  const { result } = await runFlow({}, { contexts: [away] })
  assert.equal(result.reason, 'queue-unavailable')
  assert.match(result.detail, /cobrar es del hito ana\.cobros, que tenés reclamado desde la máquina 6d3e0f1d1a60: si /)
  assert.match(result.detail, /lo pasa una persona con "ops claim <planning> ana\.cobros --here"; esta corrida no lo/)
  assert.doesNotMatch(result.detail, /lo suelta quien lo reclamó|se suelta con/)
})

test('una cola vacía cierra en silencio, como antes', async () => {
  const empty = { ...baseScript()[KEY.context], hasTask: false, queued: 0 }
  const { result } = await runFlow({}, { contexts: [empty] })
  assert.notEqual(result.reason, 'queue-unavailable', 'sin cola no hay nada que avisar')
})

// Una parada que bloquea la tarea suelta lo que reclamó. Por qué, y por qué sólo estas dos, está junto
// al release en el recorrido.
//
// Se prueban juntas: sin la primera el reclamo queda sobre una tarea que nadie puede tomar; sin la segunda, soltarlo
// siempre abandonaría el trabajo que la corrida dejó a medias en disco, que es lo contrario de lo que el reclamo dice.
test('las paradas que bloquean antes de construir sueltan el reclamo, y las de después no', async () => {
  const released = (written) => written.some((text) => /ops\.js release/.test(text))

  const notReady = await runFlow({ [KEY.ready]: { ready: false, reason: 'falta decidir el proveedor' } })
  assert.equal(notReady.result.reason, 'not-ready')
  assert.ok(released(notReady.written), 'not-ready suelta: no hay WIP y la fila acaba de bloquear la tarea')

  // Por la otra puerta del mismo registro: un plan bloqueado no se corrige, así que para sin replan.
  const deadPlan = await runFlow({
    [KEY.critique]: {
      verdict: 'bloqueado', consulted: ['api/alta.go'],
      concerns: [{ detail: 'la aceptación pide dos resultados distintos', blocking: true }],
    },
  })
  assert.equal(deadPlan.result.reason, 'plan-blocked')
  assert.ok(released(deadPlan.written), 'y el plan que nadie aprueba también: Critique corre antes del WIP')

  // Y la de después: acá el WIP existe y el reclamo es lo que dice de quién es ese trabajo.
  const afterBuild = await runFlow({
    [KEY.verify]: {
      passed: false, commands: ['npm test'], details: 'rompió dos casos', uncovered: [],
    },
  })
  assert.equal(afterBuild.result.reason, 'verify-failed')
  assert.ok(!released(afterBuild.written), 'lo construido no se abandona soltando su reserva')
})

// Caso 293. «Sólo esta tarea» se le pidió a una corrida real y el recorrido siguió con la siguiente: el agente
// que iba a reclamarla se negó, y la corrida terminó en `claim-stuck`, una falla, habiendo cerrado bien lo
// pedido. Hay dos formas de no seguir y ninguna es una parada: el tope que el recorrido cuenta solo, y la
// negativa de quien reclama, que es quien puede leer el pedido.
test('una corrida acotada a N tareas, o cuyo reclamo se declina a pedido, termina como una que cerró', async () => {
  const first = baseScript()[KEY.context]
  const second = { ...first, slug: 'T-2' }
  const two = { contexts: [first, second, { ...first, hasTask: false, queued: 0 }] }
  const T2 = { 'Claim|claim:T-2': { claimed: true } }

  const all = await runFlow(T2, two)
  assert.deepEqual(all.result.done, ['T-1', 'T-2'], 'sin tope cierra las dos')

  for (const args of ['--max 1', 'sin push ni PR --max=1', { max: 1, note: 'sin push ni PR' }]) {
    const capped = await runFlow(T2, { ...two, args })
    assert.equal(capped.result.stopped, undefined, JSON.stringify(capped.result))
    assert.deepEqual(capped.result.done, ['T-1'], JSON.stringify(args))
    assert.ok(!capped.asked.includes('Claim|claim:T-2'), 'ni llega a reclamar la segunda')
    assert.ok(capped.said.some((line) => /cerró las 1 tarea\(s\) que se le pidieron: sigue T-2/.test(line)))
    assert.ok(capped.asked.some((one) => one.startsWith('Closing|')), 'y cierra como siempre')
  }
  // Lo que no hace al cerrar: la compuerta del hito. Quedan tareas suyas en la cola, y escribirla frenaba
  // la corrida siguiente diciendo que el hito había terminado.
  const gated = (changes, options) => runFlow({ ...changes,
    [KEY.contract]: { ...baseScript()[KEY.contract], humanCheckpoint: true } }, options)
  const wroteGate = (out) => out.asked.some((one) => one.endsWith('|human-checkpoint'))
  assert.equal(wroteGate(await gated(T2, two)), true, 'con el hito terminado sí')
  assert.equal(wroteGate(await gated(T2, { ...two, args: '--max 1' })), false, 'cortada por el tope no')
  assert.equal(wroteGate(await gated({ 'Claim|claim:T-2': { claimed: false, declined: true } }, two)), false,
    'ni cortada porque el reclamo se declinó')
  // El tope no viaja a las fases como parte del pedido.
  const noted = await runFlow({}, { args: 'sin push ni PR --max 3' })
  const plan = noted.prompts.find((one) => one.key === KEY.plan).prompt
  assert.match(plan, /pidió, para todas sus tareas: «sin push ni PR»/)

  const declined = await runFlow({ 'Claim|claim:T-2': { claimed: false, declined: true,
    details: '«Sólo la tarea T-1; al cerrarla, parar»' } }, two)
  assert.equal(declined.result.stopped, undefined, 'no es claim-stuck')
  assert.deepEqual(declined.result.done, ['T-1'])
  assert.ok(declined.said.some((line) => /T-2 no se tomó, a pedido de quien lanzó la corrida: «Sólo la/.test(line)))
  assert.ok(!declined.phases.slice(declined.phases.lastIndexOf('Claim')).includes('Build'), 'no la construye')
  assert.doesNotMatch(declined.prompts.find((one) => one.key === 'Claim|claim:T-2').prompt, /declined=true/,
    'sin pedido no hay contra qué declinar')
  // Con pedido, el prompt de Claim lo trae entero (caso 297).
  const asked = await runFlow(T2, { ...two, args: 'Sólo la tarea T-1; al cerrarla, parar. --max 5' })
  // Y la cuenta de cerradas avanza de una tarea a la siguiente: cero para T-1, una para T-2 (caso 304).
  const counted = { 'T-1': /ya cerró 0 tarea\(s\), y ésta sería la número 1\./,
    'T-2': /ya cerró 1 tarea\(s\) —T-1—, y ésta sería la número 2\./ }
  for (const id of ['T-1', 'T-2']) {
    const prompt = asked.prompts.find((one) => one.key === `Claim|claim:${id}`).prompt
    assert.match(prompt, /pidió: «Sólo la tarea T-1; al cerrarla, parar\.»\. Esta corrida ya cerró/, id)
    assert.match(prompt, counted[id], id)
    assert.match(prompt, /una cantidad que ya se cumplió/)
    assert.match(prompt, /declined=true/)
  }
})

// Caso 295. Los pasos que sólo corren un comando del CLI van con el agente de oficina, que no carga las
// instrucciones del proyecto: 3.450 tokens de entrada contra 73.159. Las dos mitades van juntas, porque
// mandar todo por ahí daría el mismo verde: lo que planifica, construye, revisa o commitea necesita las
// reglas, y sigue con el agente de siempre.
test('los pasos de oficina van con el agente liviano, y los que trabajan no', async () => {
  const blocked = { verdict: 'bloqueado', consulted: ['api/alta.go'],
    concerns: [{ detail: 'falta una decisión', blocking: true, replan: true }] }
  const line = { ...baseScript()[KEY.context], line: 'admin' }
  const gate = { [KEY.contract]: { ...baseScript()[KEY.contract], humanCheckpoint: true } }
  const runs = [await runFlow(gate), await runFlow({ [KEY.critique]: blocked }),
    await runFlow({ [KEY.context]: line, 'Worktree|worktree:T-1': { ok: true, path: '/l/api-T-1',
      work: '/l/api-T-1', branch: 'task/T-1', repo: '/o/api' },
    [KEY.commit]: { committed: true, hash: 'abc123', branch: 'feat/T-1', live: false } })]
  const seen = new Map()
  const texts = new Map()
  for (const { prompts } of runs) {
    for (const one of prompts) {
      seen.set(one.key.split('|')[1], one.agentType)
      texts.set(one.key.split('|')[1], one.prompt)
    }
  }

  const clerical = ['contract-digest', 'planning-context', 'claim:T-1', 'human-row', 'release:T-1', 'worktree:T-1',
    'closing', 'checkpoint-held', 'governed', 'review-diff', 'review-baseline', 'milestone-closed']
  for (const label of clerical) assert.equal(seen.get(label), 'cauce-clerk', label)
  // Lo que redacta —una entrada o un commit de planning— va con el de escritura, que carga las reglas del
  // proyecto. Con el de oficina el commit ignoraba la convención de la empresa (caso 302).
  const scribes = ['wip', 'done', 'human-checkpoint', 'planning-commit', 'planning-block']
  for (const label of scribes) assert.equal(seen.get(label), 'cauce-scribe', label)
  for (const label of ['wip', 'done', 'human-checkpoint']) {
    assert.match(texts.get(label), /Contratos de planning, textuales de/, `${label} recibe los formatos`)
  }
  assert.match(texts.get('wip'), /Escribí el WIP en \S+\/wip\/w-uno\.md y nada más/, 'el WIP se nombra por su ruta')
  const working = [...seen].filter(([label]) => !clerical.includes(label) && !scribes.includes(label))
  assert.ok(working.length >= 10, `se vieron ${working.length} pasos que trabajan`)
  for (const [label, type] of working) assert.equal(type, '', `${label} carga las reglas del proyecto`)
  for (const label of ['ready', 'qa', 'plan', 'critique', 'build', 'review', 'verify', 'commit',
    'plan-human']) assert.ok(working.some(([one]) => one === label), `la prueba no llegó a ver ${label}`)
})

// Caso 307. La tarea siguiente del mismo servicio no se apila en la rama donde esta corrida commiteó la
// anterior: la primera no tiene nada que evitar, la segunda nombra la rama de la primera.
test('cada tarea queda en su rama, también cuando el repositorio quedó en la de la anterior', async () => {
  const first = baseScript()[KEY.context]
  const two = { contexts: [first, { ...first, slug: 'T-2' }, { ...first, hasTask: false, queued: 0 }] }
  const commit = { committed: true, hash: 'abc123', branch: 'feat/T-1', live: false }
  const { prompts, result } = await runFlow({ 'Claim|claim:T-2': { claimed: true }, [KEY.commit]: commit }, two)
  assert.deepEqual(result.done, ['T-1', 'T-2'])
  const [one, other] = prompts.filter((item) => item.key === KEY.commit).map((item) => item.prompt)
  assert.match(one, /salvo que sea la rama de otra tarea: una cuyo nombre termine en el identificador/)
  assert.doesNotMatch(one, /las que esta corrida ya usó/)
  assert.match(other, /salvo que sea la rama de otra tarea: las que esta corrida ya usó —feat\/T-1—, o una cuyo/)
  assert.match(other, /Ahí cortá igual `git switch -c <tipo>\/T-2`, desde donde está/)
})

// Caso 515: la rama donde estaba parado el repositorio —la que la persona cortó para todo el hito— no es la de otra
// tarea. Sólo cuenta como usada la que el recorrido cortó, que se llama por la tarea.
test('la rama que eligió la persona sirve para todas las tareas de la corrida', async () => {
  const first = baseScript()[KEY.context]
  const two = { contexts: [first, { ...first, slug: 'T-2' }, { ...first, hasTask: false, queued: 0 }] }
  const commit = { committed: true, hash: 'abc123', branch: 'feat/entrega', live: false }
  const { prompts, result } = await runFlow({ 'Claim|claim:T-2': { claimed: true }, [KEY.commit]: commit }, two)
  assert.deepEqual(result.done, ['T-1', 'T-2'])
  const [, other] = prompts.filter((item) => item.key === KEY.commit).map((item) => item.prompt)
  assert.doesNotMatch(other, /las que esta corrida ya usó/, 'feat/entrega no la cortó ninguna tarea')
  assert.match(other, /Si el repositorio ya está en una rama que no es viva, commiteá en ésa/)
  // Una rama de la persona que termina en el id sin ser `<tipo>/<id>` tampoco es de la tarea.
  const suffixed = { ...commit, branch: 'feat/entrega-T-1' }
  const again = await runFlow({ 'Claim|claim:T-2': { claimed: true }, [KEY.commit]: suffixed }, two)
  const [, second] = again.prompts.filter((item) => item.key === KEY.commit).map((item) => item.prompt)
  assert.doesNotMatch(second, /las que esta corrida ya usó/)
})

// Caso 400: cada tarea nombra su propio archivo de mensaje, y el pie se comprueba antes de commitear. El porqué,
// junto a `MESSAGE_OF` en `autobuild.js`.
test('el commit de la tarea ata el mensaje a su id, tarea por tarea', async () => {
  const first = baseScript()[KEY.context]
  const two = { contexts: [first, { ...first, slug: 'T-2' }, { ...first, hasTask: false, queued: 0 }] }
  const commit = { committed: true, hash: 'abc123', branch: 'feat/T-1', live: false }
  const { prompts } = await runFlow({ 'Claim|claim:T-2': { claimed: true }, [KEY.commit]: commit }, two)
  const [one, other] = prompts.filter((item) => item.key === KEY.commit).map((item) => item.prompt)
  assert.match(one, /con el nombre commit-T-1\.txt/)
  assert.match(one, /comprobá que su pie diga "Task: T-1"/)
  assert.match(other, /con el nombre commit-T-2\.txt/)
  assert.doesNotMatch(other, /commit-T-1|Task: T-1/, 'el commit de la segunda tarea lleva el mensaje de la primera')
})

// Caso 299. En cada corrida real medida, el agente que commitea stageó y commiteó en una línea, lo frenó el
// guard y repitió. Los cuatro pasos que commitean lo dicen de antemano, y los que no commitean no lo llevan.
test('todo paso que commitea avisa que stagear y commitear van en comandos separados', async () => {
  const blocked = { verdict: 'bloqueado', consulted: ['api/alta.go'],
    concerns: [{ detail: 'falta una decisión', blocking: true, replan: true }] }
  const gate = { [KEY.contract]: { ...baseScript()[KEY.contract], humanCheckpoint: true } }
  const runs = [await runFlow(gate), await runFlow({ [KEY.critique]: blocked })]
  const seen = new Map()
  for (const { prompts } of runs) for (const one of prompts) seen.set(one.key.split('|')[1], one.prompt)

  const commits = ['commit', 'planning-commit', 'planning-block', 'human-checkpoint']
  for (const label of commits) {
    assert.ok(seen.has(label), `la prueba no llegó a ver ${label}`)
    assert.match(seen.get(label), /Stageá en un comando y commiteá en otro aparte/, label)
  }
  for (const [label, prompt] of seen) {
    if (!commits.includes(label)) assert.doesNotMatch(prompt, /commiteá en otro aparte/, label)
  }
  // Ningún prompt dicta idioma ni firma: eso lo fijan las reglas del proyecto, que quien commitea carga. Un
  // pedido que lo dictara le ganaría a la empresa justo donde ella escribió otra cosa (caso 302).
  for (const label of commits) assert.doesNotMatch(seen.get(label), /Co-Authored-By|idioma|git log -8/, label)
  // Caso 301. `done` y `qa` se escribieron con la tarea abierta: el cierre los acomoda, y lo dice el prompt
  // en vez de depender de que quien escribe la entrada lo haga por su cuenta.
  const done = seen.get('done')
  assert.match(done, /review y critique van textuales/)
  assert.match(done, /done y qa no van textuales/)
  assert.match(done, /sin lo que build contaba de su momento: que no había commit/)
  assert.match(done, /las rutas van relativas, empezando en \S*api\/, nunca la ruta absoluta de esta máquina/)
  assert.match(done, /Cada traza de tests empieza con «A →» o «C<n> →»/)
  // Caso 538: la mecánica del cierre la hace `ops done`, y el prompt ya no la dicta en prosa.
  // El archivo de campos lleva el nombre de la sesión, el del WIP, y el commit de la tarea (caso 756).
  assert.match(done, new RegExp('corré "cd \\S+ && node tools/ops\\.js done \\S+ T-1 --fields '
    + '<ruta de done-w-uno-T-1-abc123\\.md>(?: --runner-\\S+ \\S+)?"'))
  assert.match(done, /es de otra sesión, lo corriste desde otra carpeta: volvé a correrlo desde \S+, que no reescribe/)
  assert.match(done, /Si dice «No se escribió nada», corregí el campo que nombra, sin cambiar los hechos/)
  assert.match(done, /si escribió y el check del final queda en rojo, no toques la entrada/)
  assert.match(done, /Si ops done marca la entrada de otra tarea, no la toques: es evidencia que no escribiste/)
  for (const gone of [/sacala junto con sus notas/, /«status: IDLE» en su frontmatter/, /soltá la reserva corriendo/,
    /tools\/ops\.js release/, /tools\/ops\.js check \S+ --closed/, /cerrá su épica sólo si/]) {
    assert.doesNotMatch(done, gone)
  }
})

// Caso 377: todo pedido que dicta un `chore(planning)` dice qué parte del asunto no es de la regla. El porqué,
// junto a `KEEP_SUBJECT` en `autobuild.js`.
test('todo commit de planning conserva el scope y el slug aunque la regla cambie el asunto', async () => {
  const blocked = { verdict: 'bloqueado', consulted: ['api/alta.go'],
    concerns: [{ detail: 'falta una decisión', blocking: true, replan: true }] }
  const gate = { [KEY.contract]: { ...baseScript()[KEY.contract], humanCheckpoint: true } }
  const runs = [await runFlow(gate), await runFlow({ [KEY.critique]: blocked })]
  const dictating = runs.flatMap(({ prompts }) => prompts).filter((one) => /chore\(planning\)/.test(one.prompt))
  const labels = new Set(dictating.map((one) => one.key.split('|')[1]))
  for (const label of ['planning-commit', 'planning-block', 'human-checkpoint']) {
    assert.ok(labels.has(label), `la prueba no llegó a ver ${label}`)
  }
  for (const one of dictating) {
    assert.match(one.prompt, /el scope `planning` y el slug se conservan tal cual/, one.key)
  }
})
