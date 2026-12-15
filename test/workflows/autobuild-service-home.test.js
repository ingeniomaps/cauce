'use strict'

// Casos 735 y 736: sin árbol de línea, los pedidos que buscan el repositorio del servicio nombran el que `ops context`
// resolvió.

const test = require('node:test')
const assert = require('node:assert/strict')
const { KEY, baseScript, ranToEnd, runFlow } = require('../support/autobuild-harness')

const withHome = (home) => ({ [KEY.context]: { ...baseScript()[KEY.context], service: 'api', home } })
const said = (run, key) => run.prompts.find((one) => one.key === key).prompt
const ASKED = ['Build|review-baseline', 'Review|review-diff', KEY.commit]

test('la corrida principal dice dónde está el repositorio del servicio al revisar y al commitear', async () => {
  const run = await runFlow(withHome('/srv/acme/productos/api'), { root: '/srv/acme/ops' })
  ranToEnd(run.result)
  const at = '/srv/acme/productos/api'
  for (const key of ASKED) {
    assert.ok(said(run, key).includes(`El repositorio git de api está en ${at}: todo git va con git -C ${at}.`), key)
  }
  // Declarado y pedido, o en una corrida real no llega: el porqué está en workflows.test.js.
  const read = run.prompts.find((one) => one.key === KEY.context)
  assert.ok(read.schema.properties.home)
  assert.match(read.prompt, /service, home, acceptance, [^]*home, base y doneFile vacíos si no vienen/)
})

test('sin una carpeta resuelta no inventa una ruta', async () => {
  const run = await runFlow(withHome(''))
  for (const key of ASKED) assert.doesNotMatch(said(run, key), /El repositorio git de api está en/, key)
})
