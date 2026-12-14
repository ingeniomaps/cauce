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
    '---\norder: 1\nowner: beto\nfrom: ana\n---\n\n## Hito propio\n\nowner: ana\n')
  const bare = '---\norder: 1\n---\n\n## Hito propio\n\nowner: ana\n'
  assert.equal(written(plan({ 'people/ana/backlog/propio.md': bare }), 'people/beto/backlog/propio.md'),
    '---\norder: 1\nfrom: ana\n---\n\n## Hito propio\n\nowner: ana\n',
    'sin owner en el frontmatter, el cuerpo no se toca')
})

// Caso 708: `from` dice quién tuvo el hito antes de la baja, y `check` y `consolidate` lo cuentan como dueño anterior.
test('el hito que pasa dice de quién venía en from, sumado a los anteriores y sin repetir', () => {
  const moved = (text) => written(plan({ 'people/ana/backlog/propio.md': text }), 'people/beto/backlog/propio.md')
  const body = '## Hito propio\n\nfrom: nadie\n'
  assert.equal(moved(`---\norder: 1\nfrom: dani\n---\n\n${body}`), `---\norder: 1\nfrom: dani, ana\n---\n\n${body}`)
  assert.equal(moved(`---\norder: 1\nfrom: ana\n---\n\n${body}`), `---\norder: 1\nfrom: ana\n---\n\n${body}`)
  assert.equal(moved(`---\n---\n\n${body}`), `---\nfrom: ana\n---\n\n${body}`)
  assert.equal(moved(body), `---\nfrom: ana\n---\n\n${body}`)
  // Con blancos detrás del `---` de apertura, como lo acepta `core/frontmatter.js`: el mismo bloque, no uno nuevo.
  assert.equal(moved(`--- \norder: 1\nline: pagos\n---  \n\n${body}`),
    `--- \norder: 1\nline: pagos\nfrom: ana\n---  \n\n${body}`)
})
