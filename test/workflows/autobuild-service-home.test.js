'use strict'

// Caso 735: sin árbol de línea, los pedidos que buscan el repositorio del servicio nombran su raíz.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, ranToEnd, runFlow } = require('../support/autobuild-harness')

const byName = { [KEY.context]: { ...baseScript()[KEY.context], service: 'api' } }
const said = (run, key) => run.prompts.find((one) => one.key === key).prompt

test('la corrida principal dice dónde está el repositorio del servicio al revisar y al commitear', async () => {
  const run = await runFlow(byName)
  ranToEnd(run.result)
  const named = /El repositorio git de api está en \.\/\.\/api: todo git va con git -C \.\/\.\/api\./
  for (const key of ['Build|review-baseline', 'Review|review-diff', KEY.commit]) {
    assert.match(said(run, key), named, key)
  }
})

test('instalada, la raíz sale absoluta y resuelta, también la de un sidecar al lado de ops', async () => {
  const run = await runFlow({ ...byName,
    [KEY.contract]: { ...baseScript()[KEY.contract], workspaceRoots: ['api → ../api'] } }, { root: '/srv/acme/ops' })
  ranToEnd(run.result)
  const named = /El repositorio git de api está en \/srv\/acme\/api: todo git va con git -C \/srv\/acme\/api\./
  for (const key of ['Build|review-baseline', 'Review|review-diff', KEY.commit]) {
    assert.match(said(run, key), named, key)
  }
})

test('un servicio que no es una raíz declarada no inventa una ruta', async () => {
  const run = await runFlow({ [KEY.context]: { ...baseScript()[KEY.context], service: 'otro' } })
  for (const key of ['Build|review-baseline', 'Review|review-diff', KEY.commit]) {
    assert.doesNotMatch(said(run, key), /El repositorio git de otro está en/, key)
  }
})
