'use strict'

// Caso 620: lo que el recorrido dice cuando la cola no le da nada porque este runner dejó una reserva o un plan en un
// hito que ahora se trabaja desde otra máquina. Aparte de `autobuild-claim.test.js`, que ya está en su tope de líneas.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, runFlow } = require('../support/autobuild-harness')

test('con la reserva o el plan atrás en un hito de otra máquina, la parada nombra soltarla y el plan', async () => {
  const away = { ...baseScript()[KEY.context], hasTask: false, queued: 2, wipActive: false,
    taken: [{ slug: 'cobrar', owner: 'ana', milestone: 'ana.cobros', away: true, machine: 'm2', reserved: true },
      { slug: 'reembolsar', owner: 'ana', milestone: 'ana.cobros', away: true, machine: 'm2' }],
    strandedWip: { file: 'wip/r1.md', task: 'cobrar', milestone: 'ana.cobros', machine: 'm2' } }
  const { result } = await runFlow({}, { contexts: [away] })
  assert.equal(result.reason, 'queue-unavailable')
  assert.match(result.detail, /Tu reserva de cobrar quedó en esta máquina: si no, soltala con "ops release <planning> /)
  assert.match(result.detail, /\/wip\/r1\.md apunta a cobrar, del hito ana\.cobros: o se pasa el hito a ésta, o una /)
  const plain = { ...away, taken: away.taken.map(({ reserved, ...one }) => one), strandedWip: undefined }
  const quiet = (await runFlow({}, { contexts: [plain] })).result.detail
  assert.doesNotMatch(quiet, /Tu reserva|status: IDLE/, 'sin reserva ni plan atrás, la parada de antes')
})

test('con --role review y el plan propio varado en otra máquina, la parada lo nombra con sus dos salidas', async () => {
  const stranded = { ...baseScript()[KEY.context], hasTask: false, queued: 1, wipActive: false,
    taken: [{ slug: 'cobrar', owner: 'ana', milestone: 'ana.cobros', away: true, machine: '' }],
    strandedWip: { file: 'wip/r1.md', task: 'cobrar', milestone: 'ana.cobros', machine: '' } }
  const { result } = await runFlow({}, { args: '--role review', contexts: [stranded] })
  assert.equal(result.reason, 'review-not-ready')
  assert.match(result.detail, /\/wip\/r1\.md apunta a cobrar, del hito ana\.cobros, que se trabaja desde una /)
  assert.match(result.detail, /desde una máquina que el reclamo no dice: o se pasa el hito a ésta con "ops claim /)
  assert.match(result.detail, /ana\.cobros --here", o una persona escribe status: IDLE en ese plan\.$/)
  assert.doesNotMatch(result.detail, /esta sesión no tiene una tarea en phase: Review/)
})

test('con un reclamo sin machine, queue-unavailable no dice que el hito es de otra máquina', async () => {
  const legacy = { ...baseScript()[KEY.context], hasTask: false, queued: 1,
    taken: [{ slug: 'cobrar', owner: 'ana', milestone: 'ana.cobros', away: true, machine: '' }] }
  const { result } = await runFlow({}, { contexts: [legacy] })
  assert.equal(result.reason, 'queue-unavailable')
  assert.match(result.detail, /que tenés reclamado desde una máquina que el reclamo no dice: si se trabaja desde /)
  assert.match(result.detail, /lo pasa una persona con "ops claim <planning> ana\.cobros --here"; esta corrida no lo/)
  assert.doesNotMatch(result.detail, /desde otra máquina/)
})
