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
  ...baseScript()[KEY.build], discovered: [{ kind: 'debt', detail: 'algo que no es de esta tarea' }],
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
  // El arnés no aplica el esquema; una corrida real sí, y un campo sin declarar no llega (`additionalProperties`).
  const schema = prompts.find((one) => one.key === KEY.context).schema
  assert.deepEqual(['base', 'doneFile', 'writeTo'].filter((one) => !schema.properties[one]), [])
})

test('sin árbol, dicta el planning de siempre', async () => {
  const { prompts } = await runFlow({ [KEY.build]: DISCOVERED }, { lane: 'lite', vouched: true })
  const later = after(prompts).map((one) => one.prompt).join('\n')
  assert.match(later, /registrá los bloqueos externos en \S+\/planning\/human\//)
  assert.match(later, /Registrá en \S+\/planning\/inbox\/deuda\//)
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
