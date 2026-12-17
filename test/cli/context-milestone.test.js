'use strict'

// Lo que `ops context --hito --json` dice cuando el hito no se aplica. Con un reclamo propio el filtro se salta y
// `queued` cuenta toda la cola; quien la lee para saber qué le queda a un hito tiene que enterarse (caso 754).

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEMPLATE_PLANNING = path.resolve(__dirname, '..', '..', 'template', 'planning')
const ANA = { CAUCE_OWNER: 'ana@acme.com', CAUCE_RUNNER: '/w/ana' }

test('el JSON de context dice cuándo --hito no se aplicó', () => {
  const dir = path.join(tempRoot('cauce-context-milestone-'), 'planning')
  fs.cpSync(TEMPLATE_PLANNING, dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'BACKLOG.md'), `# Backlog promovido

## Hito backend — Servicios

- [ ] **endpoint** [lite] — Endpoint. _Aceptación: responde._ (service: api)

## Hito frontend — Pantallas

- [ ] **boton** [lite] — Botón. _Aceptación: exporta._ (service: web)
`)
  const json = () => JSON.parse(run(['context', dir, '--hito', 'frontend', '--json'], undefined, ANA).stdout)
  const free = json()
  assert.equal(free.milestoneSkipped, '')
  assert.equal(free.queued, 1)
  assert.equal(run(['claim', dir, 'endpoint'], undefined, ANA).status, 0)
  const held = json()
  assert.equal(held.milestoneSkipped, 'frontend no se aplica: ya tenés endpoint tomada')
  assert.equal(held.queued, 2, 'el filtro se saltó: cuenta toda la cola')
})
