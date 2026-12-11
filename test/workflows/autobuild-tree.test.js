'use strict'

// Con árbol de tareas, `autobuild` escribe donde `ops context` dice (caso 569): el archivo de la tarea contra su
// carpeta del árbol, la entrada de `done/` en la raíz del árbol, y el inbox y las acciones humanas en la carpeta de
// la persona. Sin esos campos dicta el planning de siempre.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, runFlow } = require('../support/autobuild-harness')

const OWN = '/w/acme-ops-tasks/people/ana'
const TREE = {
  file: 'backlog/propio.md', base: OWN, doneFile: '/w/acme-ops-tasks/done/T-1.md', writeTo: OWN,
}
const DISCOVERED = {
  ...baseScript()[KEY.build], discovered: [{ kind: 'debt', detail: 'algo que no es de esta tarea' },
    { kind: 'open', detail: 'quién aprueba el límite de cobro' }],
}

const after = (prompts) => prompts.slice(prompts.findIndex((one) => one.key === KEY.context) + 1)

test('con árbol, las acciones humanas, el inbox, la cola y el cierre van a donde context dice', async () => {
  const context = { ...baseScript()[KEY.context], ...TREE }
  const { prompts } = await runFlow({ [KEY.context]: context, [KEY.build]: DISCOVERED }, { lane: 'lite',
    vouched: true, contexts: [{ ...context, lane: '' }, { ...context, lane: 'lite' }] })
  const later = after(prompts).map((one) => one.prompt).join('\n')
  assert.match(later, new RegExp(`registrá los bloqueos externos en ${OWN}/human/`), 'el preámbulo, rehecho')
  assert.match(later, new RegExp(`Clasificá en ${OWN}/backlog/propio\\.md`), 'la cola, contra su carpeta')
  assert.match(later, new RegExp(`Registrá en ${OWN}/inbox/deuda/`), 'el inbox de la persona')
  const closing = prompts.find((one) => one.key.startsWith('Done|')).prompt
  assert.match(closing, /escribe \/w\/acme-ops-tasks\/done\/T-1\.md, deja la tarea en su hito del árbol de tareas/)
  // Caso 593: el cierre que otra persona espera lo publica `ops done`, y su aviso no se ataca desde el agente.
  assert.match(closing, new RegExp('ops done publica solo el cierre que otra persona espera; si avisa que no se '
    + 'publicó o sugiere ops tasks sync --now, no lo corras ni lo arregles desde acá: decilo\\.'))
  assert.doesNotMatch(later, /planning\/human\/|planning\/inbox\//, 'nada al planning de ops')
  // Caso 611: una acción para otra persona va al alcance compartido, con for, y urgent sólo si la bloquea. Caso 713: el
  // equipo es uno de quien la recibe; el texto de antes decía el propio.
  const shared = '/w/acme-ops-tasks/teams/<un equipo de quien la recibe>/human/ —cada persona lee sólo los de sus '
    + 'equipos— o en /w/acme-ops-tasks/global/human/, '
  assert.ok(later.includes(`va en ${shared}`), 'el human/ de un equipo de quien la recibe o lo global')
  assert.doesNotMatch(later, /teams\/<tu equipo>\/human/, 'ya no el equipo de quien la escribe')
  assert.match(later, /\(ana\.<nombre>\.md\), y suma "for:" con la clave de esa persona o el nombre del rol/)
  assert.match(later, /Agregá "urgent: true" sólo si la acción bloquea a esa persona/)
  // El arnés no aplica el esquema; una corrida real sí, y un campo sin declarar no llega (`additionalProperties`).
  const schema = prompts.find((one) => one.key === KEY.context).schema
  assert.deepEqual(['base', 'doneFile', 'writeTo'].filter((one) => !schema.properties[one]), [])
})

test('sin árbol, dicta el planning de siempre', async () => {
  const { prompts } = await runFlow({ [KEY.build]: DISCOVERED }, { lane: 'lite', vouched: true })
  const later = after(prompts).map((one) => one.prompt).join('\n')
  assert.match(later, /registrá los bloqueos externos en \S+\/planning\/human\//)
  assert.match(later, /Registrá en \S+\/planning\/inbox\/deuda\//)
  assert.doesNotMatch(later, /"for:"|urgent/, 'sin árbol, la forma de siempre')
  const closing = prompts.find((one) => one.key.startsWith('Done|')).prompt
  assert.match(closing, /escribe \S+\/planning\/done\/T-1\.md, saca la tarea de la cola/)
  assert.doesNotMatch(closing, /publica solo el cierre que otra persona espera/)
})

// Caso 601: en el árbol, quien construye entrega para que la revise otra persona por el PR. La parada dice qué empujar
// y con qué publicarlo, y sin commit no manda a empujar nada.
test('con árbol, --role build nombra ops review con la rama del commit, y sin commit no manda a empujar', async () => {
  const context = { ...baseScript()[KEY.context], ...TREE }
  const delivered = { ...context, claimed: true, wipActive: true, wip: { phase: 'Review', complete: 1, pending: 0 } }
  const made = await runFlow({ [KEY.context]: context, [KEY.commit]: { committed: true, hash: 'abc123',
    branch: 'line/pagos/T-1' } }, { args: '--role build', contexts: [context, delivered] })
  assert.equal(made.result.reason, 'review-pending', JSON.stringify(made.result).slice(0, 200))
  assert.match(made.result.detail,
    /empujá line\/pagos\/T-1, abrí el PR y publicalo con "ops review .* T-1 --branch line\/pagos\/T-1 --pr <url>"/)
  const off = { [KEY.context]: context, [KEY.contract]: { ...baseScript()[KEY.contract], commitPerTask: false } }
  const none = await runFlow(off, { args: '--role build', contexts: [context, delivered] })
  assert.equal(none.result.reason, 'review-pending')
  assert.match(none.result.detail, /sin commit/)
  assert.doesNotMatch(none.result.detail, /empujá/)
})

// Caso 605: en el árbol, quien revisa nombra la tarea de otra persona con --task. La toma `ops review-take`, se revisa
// en el árbol suelto que arma, la evidencia se rehace y el cierre es `ops done --reviewer`. Con hallazgos no cierra ni
// escribe nada: para, para que la persona los lleve al PR.
const PR = 'https://forge.example.com/acme/api/pull/7'
const TAKEN = { ok: true, slug: 'T-1', owner: 'ana', branch: 'task/T-1', pr: PR, commit: 'c0ffee1234', repo: '/w/api',
  path: '/w/api-T-1', work: '/w/api-T-1' }
const REVIEWED = 'Build (reanudado)'
const crossing = (changes = {}, options = {}) => {
  const context = { ...baseScript()[KEY.context], ...TREE }
  const taken = { ...context, claimed: false, wipActive: true, wip: { phase: 'Review', complete: 1, pending: 0 } }
  return runFlow({ 'Take|review-take:T-1': TAKEN,
    [`${REVIEWED}|commit-found`]: { committed: true, hash: 'abc123', branch: 'task/T-1' }, ...changes },
  { args: '--role review --task T-1', contexts: [{ ...context, hasTask: false, queued: 0 }, taken], ...options })
}
const FINDING = { detail: 'divide por cero sin avisar', blocking: true, verified: true, decision: false, fixable: true }

test('con --task, quien revisa toma la tarea ajena, la revisa en el árbol traído y cierra con --reviewer', async () => {
  const run = await crossing()
  assert.equal(run.result.stopped, undefined, JSON.stringify(run.result).slice(0, 300))
  const take = run.prompts.find((one) => one.key === 'Take|review-take:T-1').prompt
  assert.match(take, /node tools\/ops\.js review-take \S+\/planning T-1(?: --runner-\S+ \S+)? --json/)
  assert.match(run.prompts.find((one) => one.key === `${REVIEWED}|commit-found`).prompt,
    /--format='%h %\(trailers:key=Task,valueonly,separator=%x2C\)' c0ffee1234", tal cual; su rama es task\/T-1/)
  assert.ok(!run.asked.includes(`${REVIEWED}|build-evidence`), 'copió la evidencia de otra máquina')
  for (const key of [KEY.review, KEY.verify, KEY.qa]) {
    assert.match(run.prompts.find((one) => one.key === key).prompt, /árbol suelto de \/w\/api en el commit c0ffee1234/)
  }
  const closing = run.prompts.find((one) => one.key === 'Done|done').prompt
  assert.match(closing,
    /tools\/ops\.js done \S+ T-1 --fields <ruta de \S+> --reviewer(?: --runner-\S+ \S+)?", tal cual/)
  assert.match(closing, /con owner ana y reviewer vos/)
  assert.match(closing, /no toca la reserva de ana/)
  assert.doesNotMatch(closing, /suelta la reserva/)
  for (const key of [KEY.claim, KEY.build, KEY.commit]) assert.ok(!run.asked.includes(key), key)
  // El hito es de ana: su checkpoint no se escribe acá.
  const gated = await crossing({ [KEY.contract]: { ...baseScript()[KEY.contract], humanCheckpoint: true } })
  assert.ok(!gated.asked.some((key) => key.endsWith('|human-checkpoint')), gated.asked.join(', '))
})

test('con --task, una revisión con hallazgos no cierra ni escribe: para con lo que va al PR', async () => {
  const cases = {
    review: { [KEY.review]: { verdict: 'con-condiciones', consulted: ['api/dividir.js'], concerns: [FINDING] } },
    verify: { [KEY.verify]: { passed: false, details: 'go test: 1 failed', uncovered: [],
      commands: [{ cmd: 'go test ./...', exitCode: 1 }] } },
    qa: { [KEY.qa]: { passed: false, evidence: 'divide por cero' } },
  }
  for (const [name, changes] of Object.entries(cases)) {
    const run = await crossing(changes)
    assert.equal(run.result.reason, 'review-findings', `${name}: ${JSON.stringify(run.result).slice(0, 200)}`)
    assert.match(run.result.detail, new RegExp(`dejá estos hallazgos en el PR ${PR.replace(/[./]/g, '\\$&')}`), name)
    assert.match(run.result.detail, /--role review --task T-1/, name)
    assert.ok(!run.asked.includes('Done|done'), `${name}: cerró`)
    assert.ok(!run.prompts.some((one) => /## Bloqueos/.test(one.prompt) && !one.schema), `${name}: escribió el WIP`)
  }
  const blocked = await crossing({ [KEY.review]: { verdict: 'bloqueado', consulted: ['api/dividir.js'],
    concerns: [{ ...FINDING, fixable: false }] } })
  assert.equal(blocked.result.reason, 'review-blocked')
  assert.match(blocked.result.detail, /No se escribió nada de ana: lo que la bloquea va al PR/)
  assert.doesNotMatch(blocked.result.detail, /pasá el WIP a phase: Build/)
})

// Caso 634: en una línea, la toma va con `--line`, como el resto de los comandos que la sesión corre.
test('con una línea, review-take se corre con --line', async () => {
  const run = await crossing({}, { args: '--line pagos --role review --task T-1' })
  const take = run.prompts.find((one) => one.key === 'Take|review-take:T-1').prompt
  assert.match(take, /node tools\/ops\.js review-take \S+\/planning T-1 --line pagos(?: --runner-\S+ \S+)? --json/)
})

test('con --task, si review-take no la toma, para con su motivo y no revisa nada', async () => {
  const run = await crossing({ 'Take|review-take:T-1': { ok: false,
    details: 'la rama task/T-1 no está en origin de /w/api' } })
  assert.equal(run.result.reason, 'review-not-ready')
  assert.match(run.result.detail, /la rama task\/T-1 no está en origin de \/w\/api/)
  assert.ok(!run.asked.includes(KEY.review))
})

test('--role review sin --task dice cómo nombrarla sólo en el árbol, y --task va con --role review', async () => {
  const tree = await runFlow({}, { args: '--role review', contexts: [{ ...baseScript()[KEY.context], ...TREE }] })
  assert.equal(tree.result.reason, 'review-not-ready')
  assert.match(tree.result.detail, /la que otra persona pasó a Review se nombra: \/autobuild --role review --task/)
  assert.ok(!tree.asked.some((key) => key.startsWith('Take|')))
  const plain = await runFlow({}, { args: '--role review' })
  assert.equal(plain.result.reason, 'review-not-ready')
  assert.doesNotMatch(plain.result.detail, /--task/)
  for (const args of ['--task T-1', '--role build --task T-1', '--role review --task ../x']) {
    const run = await runFlow({}, { args })
    assert.equal(run.result.reason, 'task-unknown', args)
    assert.deepEqual(run.asked, [], args)
  }
})

// Revisión independiente 1, C1: el WIP que dejó `ops review-take`, con una corrida sin --task.
test('un WIP de revisión ajena sin --task para nombrando --task, y review-pending lo nombra', async () => {
  const context = { ...baseScript()[KEY.context], ...TREE }
  const taken = { ...context, claimed: false, wipActive: true, reviewOf: 'ana',
    wip: { phase: 'Review', complete: 1, pending: 0 } }
  const run = await runFlow({}, { args: '--role review', contexts: [taken] })
  assert.equal(run.result.reason, 'review-not-ready', JSON.stringify(run.result).slice(0, 200))
  assert.match(run.result.detail, /revisión de T-1 de ana.*\/autobuild --role review --task T-1/)
  for (const key of [KEY.review, KEY.verify, KEY.qa, 'Done|done']) assert.ok(!run.asked.includes(key), key)
  const pending = await runFlow({}, { contexts: [taken] })
  assert.equal(pending.result.reason, 'review-pending')
  assert.match(pending.result.detail, /--role review --task T-1/)
  // El esquema lo declara: sin eso `additionalProperties: false` lo descarta en una corrida real.
  assert.ok(run.prompts.find((one) => one.key === KEY.context).schema.properties.reviewOf)
  assert.match(run.prompts.find((one) => one.key === KEY.context).prompt, /reviewOf de review\.owner/)
})

// Corrida real del 605: con «corrido en <árbol>», el agente armó `cd <árbol> && git log …` y Claude Code lo denegó.
test('en la revisión cruzada, los comandos de git se dictan con git -C <árbol> y ninguno con cd', async () => {
  const run = await crossing()
  const found = run.prompts.find((one) => one.key === `${REVIEWED}|commit-found`).prompt
  assert.match(found, /"git -C \/w\/api-T-1 log --reverse -F --grep='Task: T-1' --format='[^']*' c0ffee1234"/)
  assert.doesNotMatch(found, /corrido en/)
  for (const key of [`${REVIEWED}|commit-found`, 'Review|review-diff', KEY.review, KEY.verify, KEY.qa]) {
    const prompt = run.prompts.find((one) => one.key === key).prompt
    assert.doesNotMatch(prompt, /(?:corré|correlo)[^.]*\bcd \//i, key)
    assert.match(prompt, /git -C \/w\/api-T-1/, `${key}: no dicta git -C sobre el árbol`)
  }
})
