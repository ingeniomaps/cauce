'use strict'

// Caso 587: la decisión de destino de un push, sin git ni chat. Por qué es aparte, en `push-destination.js`.

const test = require('node:test')
const assert = require('node:assert/strict')
const { decide } = require('../../engine/hooks/push-destination')

const OPS = '/b/ops.git'
const KEY = { repo: OPS, branch: 'tasks' }
const to = (remote, branch, url = remote === 'origin' ? OPS : `/b/${remote}.git`) =>
  ({ item: `push ${remote} ${branch}`, remote, url, branch })
const LIVE = new Set(['main'])

test('en el canal del guard, el veredicto es el de antes y no mira la clave', () => {
  const rows = [
    [[to('origin', 'tasks')], 'ask', 'allow', 'allow'],
    [[to('otro', 'tasks')], 'ask', 'allow', 'allow'],
    [[to('origin', 'main')], 'live', 'live', 'allow'],
    [[{ every: true }], 'live', 'live', 'live'],
    [[{ unreadable: true }], 'refuse', 'refuse', 'refuse'],
  ]
  for (const [destinations, ...expected] of rows) {
    const configs = [{ allowPush: false }, { allowPush: true }, { allowPush: true, listed: new Set(['main']) }]
    configs.forEach((config, at) => {
      for (const tasks of [null, KEY]) {
        const { verdict } = decide(destinations, { live: LIVE, tasks, ...config })
        assert.equal(verdict, expected[at], `${JSON.stringify(destinations)} ${JSON.stringify(config)}`)
      }
    })
  }
  assert.equal(decide([to('origin', 'tasks')], { subagent: true, allowPush: true }).reason, 'subagente')
  // La línea del archivo de aprobación cuenta sólo cuando el repositorio del comando se resolvió con certeza.
  const filed = new Set(['push origin main'])
  assert.equal(decide([to('origin', 'main')], { live: LIVE, filed, sure: true }).reason, 'archivo')
  assert.equal(decide([to('origin', 'main')], { live: LIVE, filed, sure: false }).verdict, 'live')
})

test('en sync, claim y done pasa sólo la pareja exacta de la clave, sin allowPush ni ramas vivas', () => {
  for (const channel of ['sync', 'claim', 'done']) {
    const ok = (destinations, extra = {}) => decide(destinations, { channel, tasks: KEY, live: LIVE, ...extra }).verdict
    assert.equal(ok([to('origin', 'tasks')]), 'allow', channel)
    assert.equal(ok([to('origin', 'tasks')], { allowPush: false }), 'allow', `${channel}: no mira allowPush`)
    assert.equal(decide([to('origin', 'main')], { channel, tasks: { repo: OPS, branch: 'main' }, live: LIVE }).verdict,
      'allow', `${channel}: la rama viva del repositorio propio`)
    assert.equal(ok([to('otro', 'tasks')]), 'refuse', `${channel}: otro remoto con la misma rama`)
    assert.equal(ok([to('origin', 'otra')]), 'refuse', `${channel}: la misma URL con otra rama`)
    assert.equal(decide([to('origin', 'tasks')], { channel, tasks: null }).reason, 'sin-clave', channel)
    assert.equal(decide([], { channel, tasks: KEY }).verdict, 'refuse', `${channel}: sin destinos no pasa nada`)
    assert.equal(ok([to('origin', 'tasks')], { subagent: true }), 'allow', `${channel}: el subagente no se lee`)
    const refused = decide([to('otro', 'tasks')], { channel, tasks: KEY })
    assert.deepEqual(refused.off.map((one) => one.url), ['/b/otro.git'], 'el rechazo nombra la URL que no coincide')
  }
})
