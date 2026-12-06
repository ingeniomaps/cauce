'use strict'

// Caso 619: el plan de la baja, sin disco ni git.

const test = require('node:test')
const assert = require('node:assert/strict')
const OB = require('../../engine/planning/offboard')

const plan = (files) => OB.plan({ files: Object.keys(files), text: (rel) => files[rel] ?? null, person: 'ana',
  to: 'beto', today: '2026-12-01' })
const written = (planned, rel) => planned.writes.find((one) => one.path === rel).text

test('el owner del hito que pasa a --to se cambia en el frontmatter y en ningún otro lado', () => {
  const declared = '---\norder: 1\nowner: ana\n---\n\n## Hito propio\n\nowner: ana\n'
  assert.equal(written(plan({ 'people/ana/backlog/propio.md': declared }), 'people/beto/backlog/propio.md'),
    '---\norder: 1\nowner: beto\n---\n\n## Hito propio\n\nowner: ana\n')
  const bare = '---\norder: 1\n---\n\n## Hito propio\n\nowner: ana\n'
  assert.equal(written(plan({ 'people/ana/backlog/propio.md': bare }), 'people/beto/backlog/propio.md'), bare,
    'sin owner en el frontmatter, el cuerpo no se toca')
})
