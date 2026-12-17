'use strict'

// La cola partida por hito (caso 212), del lado de quien escribe en ella: clasificar, cerrar y partir una tarea
// se hace en el archivo donde vive, que `context` dice cuál es; proteger la cola mira todos.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, ranToEnd, runFlow } = require('../support/autobuild-harness')

const inFile = (file) => ({ [KEY.context]: { ...baseScript()[KEY.context], file } })
const doneOf = ({ written }) => written.find((one) => one.includes('Cerrá T-1 de forma atómica')) || ''

// Caso 538: dónde vive la tarea y si su hito queda vacío lo resuelve `ops done` desde el disco, que lo prueba
// `test/planning/done-command.test.js`; el prompt sólo nombra la instancia y la tarea, viva donde viva.
test('Done cierra por ops done viva la tarea en el archivo de su hito o en BACKLOG.md', async () => {
  for (const run of [await runFlow(inFile('backlog/h1.md')), await runFlow({})]) {
    ranToEnd(run.result)
    assert.match(doneOf(run), /&& node tools\/ops\.js done \.\/planning T-1 --fields /)
    assert.doesNotMatch(doneOf(run), /backlog\/h1\.md|BACKLOG\.md|borrá ese archivo/)
  }
})

// Caso 239, con la tarea en un hito: el prompt de Classify no nombra backlog/ y el de Build sí.
test('clasificar mira el archivo del hito, y proteger la cola mira BACKLOG.md y backlog/', async () => {
  const run = await runFlow(inFile('backlog/h1.md'), { lane: 'full', vouched: true })
  const prompt = (key) => (run.prompts.find((one) => one.key === key) || {}).prompt || ''
  assert.match(prompt(KEY.classify), /Clasificá en \.\/planning\/backlog\/h1\.md todas las tareas/)
  assert.doesNotMatch(prompt(KEY.classify), /los archivos de \.\/planning\/backlog\//)
  assert.match(prompt(KEY.build), /ni \.\/planning\/BACKLOG\.md y los archivos de \.\/planning\/backlog\//)
})

// Una fase que cambia la cola la reescribe, o lo que cambió no existe para nadie más (casos 376 y 378). Por
// qué el dependiente espera a todas las partes y no a la última está junto a la consigna que parte, en
// `autobuild.js`; acá se fija que la consigna lo pida.
test('partir una tarea reapunta a quien dependía de ella, a todas las partes', async () => {
  const base = baseScript()[KEY.context]
  const other = { ...base, slug: 'T-2', claimed: true }
  const empty = { ...base, hasTask: false, queued: 0 }
  const { prompts } = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [{ ...base, claimed: true }, other, empty, empty] },
  )
  const split = prompts.find((one) => one.key === 'Decompose|split')
  assert.ok(split, 'no hubo partición')
  assert.match(split.prompt,
    /toda tarea de la cola .*que declare \(depende: …\) nombrando a T-1 pasa a depender de todas las subtareas/)

  // Y si la relectura muestra a alguien esperando todavía a T-1, la consigna no se cumplió entera: la corrida
  // para ahí, no en el check del final.
  const dangling = await runFlow(
    { [KEY.decompose]: { hours: 12, needsSplit: true, subtasks: ['T-1a', 'T-1b'] } },
    { contexts: [{ ...base, claimed: true }, { ...other, waiting: [{ slug: 'T-2', dep: 'T-1', owner: '' }] }] },
  )
  assert.equal(dangling.result.reason, 'split-left-dependents', JSON.stringify(dangling.result))
  assert.match(dangling.result.detail, /T-2.*T-1/)
})

// Lo mismo con la aceptación que Ready corrige: por qué se escribe en la línea y se relee está junto a ese
// paso. Acá se fija la escritura, la relectura que la confirma y que plan y replan reciban la corregida.
test('la aceptación que Ready corrige se escribe en la línea de la tarea y la corrida sigue con ella', async () => {
  const base = baseScript()[KEY.context]
  const refined = 'el alta rechaza un email duplicado'
  const ready = { [KEY.ready]: { ready: true, needsHuman: false, refinedAcceptance: refined } }
  // Con el punto final que un agente real le agregó al escribirla: sigue siendo la corregida.
  const run = await runFlow(ready, { contexts: [base, { ...base, acceptance: `${refined}.` }] })
  ranToEnd(run.result)
  const refine = run.prompts.find((one) => one.key === 'Ready|refine')
  assert.ok(refine, `no se escribió la corrección: ${JSON.stringify(run.asked)}`)
  assert.match(refine.prompt, /en la línea de T-1/)
  assert.match(refine.prompt, /_Aceptación:/)
  assert.ok(refine.prompt.includes(refined))
  assert.ok(run.prompts.find((one) => one.key === KEY.plan).prompt.includes(refined), 'el plan recibe la corregida')

  // Y el replan también: recibía sólo los motivos de la crítica y el plan, y corregía contra el criterio viejo.
  let turn = 0
  const replanned = await runFlow({
    ...ready,
    [KEY.critique]: () => (++turn === 1
      ? { verdict: 'con-condiciones', consulted: ['api/alta.go'],
        concerns: [{ detail: 'el plan sigue con el criterio viejo', blocking: true, replan: true }] }
      : baseScript()[KEY.critique]),
    [KEY.replan]: { approach: 'corregido', steps: ['1'], files: ['api/alta.go'], testStrategy: 'unit' },
  }, { contexts: [base, { ...base, acceptance: refined }] })
  ranToEnd(replanned.result)
  const replan = replanned.prompts.find((one) => one.key === KEY.replan)
  assert.ok(replan, 'no hubo replan')
  assert.match(replan.prompt, new RegExp(`La aceptación que rige es: ${refined}`))

  // Si la relectura sigue trayendo la vieja, la escritura no ocurrió y seguir sería planificar contra dos textos.
  const stuck = await runFlow(ready, { contexts: [base, base] })
  assert.equal(stuck.result.reason, 'refine-not-applied', JSON.stringify(stuck.result))
  assert.match(stuck.result.detail, /T-1/)
  // Y si la cola ya no ofrece la misma tarea, se dice eso y no «sigue con la anterior».
  const mangled = await runFlow(ready, { contexts: [base, { ...base, slug: 'T-2', acceptance: refined }] })
  assert.equal(mangled.result.reason, 'refine-not-applied')
  assert.match(mangled.result.detail, /ofrece T-2/)
  // Un texto que la línea no puede llevar —un `_` suelto cierra la aceptación— no se dicta: se para antes.
  const unwritable = await runFlow(
    { [KEY.ready]: { ready: true, needsHuman: false, refinedAcceptance: 'rechaza en `users_` y loguea' } },
    { contexts: [base, base] },
  )
  assert.equal(unwritable.result.reason, 'refine-unwritable', JSON.stringify(unwritable.result))
  assert.equal(unwritable.prompts.some((one) => one.key === 'Ready|refine'), false, 'no se escribió nada')
  // La primera crítica también juzga contra la aceptación que rige, como ya hacía la segunda.
  assert.match(run.prompts.find((one) => one.key === KEY.critique).prompt, new RegExp(`contra ${refined}`))
})

// Caso 382: Ready escribe lo que no se puede probar con la marca del 140. El porqué, en la consigna de Ready.
test('Ready escribe lo que no se puede probar como un tramo fuera de verify, no como condición', async () => {
  const run = await runFlow({})
  const ready = run.prompts.find((one) => one.key === KEY.ready)
  assert.ok(ready, 'no hubo Ready')
  assert.match(ready.prompt, /fuera de alcance o depende de algo que todavía no existe/)
  assert.match(ready.prompt, /tramo propio, separado por «;», con la marca \(fuera de verify: <razón>\)/)
})

// Casos 756 y 757: el nombre y el directorio del temporal de `fieldsFile`, con y sin commit por tarea.
test('el archivo de campos del cierre se nombra con el commit de la tarea y va en un directorio nuevo', async () => {
  assert.match(doneOf(await runFlow({})), /un archivo done-[^ ]*-T-1-abc123\.md con lo que juzgás/)
  const several = await runFlow({ [KEY.commit]: { committed: true, hash: 'abc123; fed987' } })
  assert.match(doneOf(several), /un archivo done-[^ ]*-T-1-fed987\.md con lo que juzgás/)
  // Lo que no es un hash no entra al nombre, que va dentro de un comando de shell.
  const odd = await runFlow({ [KEY.commit]: { committed: true, hash: 'abc123 (api@main)' } })
  assert.match(doneOf(odd), /un archivo done-[^ ]*-T-1-abc123\.md con lo que juzgás/)
  const none = await runFlow({ [KEY.contract]: { ...baseScript()[KEY.contract], commitPerTask: false } })
  assert.match(doneOf(none), /un archivo done-[^ ]*-T-1\.md con lo que juzgás/)
  assert.match(doneOf(none), /creá un directorio nuevo con "mktemp -d" y escribí en él/)
  assert.doesNotMatch(doneOf(none), /reemplazalo entero|si no el del sistema/)
})
