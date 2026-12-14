'use strict'

// R11 en la prosa: una razón vive en un solo lugar. `comments.test.js` lo comprueba entre comentarios del código;
// esto, en el markdown propio y entre el markdown y esos comentarios, con el mismo tokenizador y los mismos
// umbrales (`test/support/duplicates.js`). Una copia en dos documentos se pudre igual que en dos archivos de código,
// y además la lee una persona que no tiene cómo saber cuál de las dos es la vigente.
//
// Es un trinquete: lo que había cuando se escribió quedó contado en `prose-duplicates-baseline.json`, y el conteo
// sólo puede bajar. Una copia nueva falla hasta que se arregla o se acepta, y una arreglada falla hasta que su
// conteo baja: si no, dejaba el lugar libre para la próxima.

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { sourceFiles } = require('../support/environment')
const { similarWords, sequenceWords, jaccard, commentBlocks, markdownParagraphs } = require('../support/duplicates')

const root = path.resolve(__dirname, '..', '..')

// Todo el markdown trackeado entra, salvo lo que se declara acá con su razón (R27): un documento nuevo nace medido.
const EXCLUDED = [
  [/^docs\/issues\//, 'Los casos son registro: cada uno cita a los que lo preceden, y corregir uno viejo '
    + 'reescribe historia.'],
  [/^CHANGELOG\.md$/, 'Es un registro que sólo agrega, y una entrada repite a propósito el nombre de lo que cambió.'],
  [/^agents\//, 'Los cargos, también los del sistema, salen de una misma plantilla, y sus resultados de evaluación son '
    + 'lo que respondió un cargo. Son más de 1500 archivos: medidos acá, la comparación de pares no terminó en diez '
    + 'minutos.'],
  [/^flows\//, 'El catálogo de flujos sale de una plantilla, como el de cargos.'],
  [/^test\/support\/fixtures\//, 'Un fixture es la copia congelada de un documento publicado: repetirlo es su '
    + 'función.'],
]
const SIMILAR = 0.35
const SEQUENCE = 12

function markdownFiles() {
  const listed = spawnSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: root, encoding: 'utf8' })
  return listed.stdout.split('\0').filter(Boolean).filter((one) => !EXCLUDED.some(([pattern]) => pattern.test(one)))
}

// Un párrafo de cada lado: los del markdown, y los de los comentarios del código para el cruce.
function corpus() {
  const prose = []
  for (const name of markdownFiles()) {
    for (const { line, text } of markdownParagraphs(path.join(root, name))) prose.push({ name, line, text })
  }
  const comments = []
  for (const file of sourceFiles()) {
    const name = path.relative(root, file)
    for (const { line, text, paragraphs } of commentBlocks(file)) {
      for (const paragraph of paragraphs) comments.push({ name, line, text: paragraph })
      comments.push({ name, line, text, whole: true })
    }
  }
  return { prose, comments }
}

// Lo que se acepta vive en `prose-duplicates-baseline.json`: por cada dos archivos, cuántos pares y de qué clase.
// La razón está en la clase y no en cada entrada, porque son más de cien y escritas una por una habrían sido la
// misma frase copiada, que es lo que esta puerta existe para frenar. Una entrada nueva necesita una clase que la
// explique.
const KINDS = {
  form: 'Salen de una misma plantilla a propósito: el archivo de instrucciones de cada runner, que cada uno lee '
    + 'solo; las reglas de negocio del sistema; la plantilla de épica con su README; el enlace al formulario de '
    + 'issues; el aviso «Camino recomendado» de los documentos de entrega; las líneas de ejemplo del backlog.',
  summary: '`AGENTS.md` se carga en cada sesión y resume lo que vale aunque no se abra el procedimiento de '
    + '`docs/agents/`; `CONTRIBUTING.md` es la entrada de quien contribuye y repite las convenciones que le tocan. '
    + 'En el molde, lo que una instancia carga en cada agente —`AGENTS.md`, `PROTOCOL.md`— y los índices '
    + '—`rules/README.md`— resumen lo que otro documento explica entero, y lo nombran; el `README.md` del paquete es '
    + 'la entrada de quien lo instala y resume lo que el molde explica.',
  decision: 'Un ADR, o un plan de `docs/plans/`, registran lo que se diseñó y decidió y por qué; la guía viva lo '
    + 'explica para usarlo, y el comentario del código que lo cumple, para mantenerlo. Coinciden en la decisión y cada '
    + 'uno la dice para su lector; el registro no se mantiene al día cuando la guía o el código cambian después.',
  carried: 'Una regla que se carga en cada agente lleva a propósito lo esencial de otra que se abre sólo cuando hace '
    + 'falta, y lo declara: R9 con R29, y R17 con el criterio de R7.',
  audiences: 'Un documento y un comentario para dos lectores: el documento le dice a quien usa Cauce qué garantiza, '
    + 'y el comentario le dice a quien lo mantiene por qué el código lo cumple así.',
}
const BASELINE = require('./prose-duplicates-baseline.json')
const ACCEPTED_PAIRS = BASELINE.pairs
const ACCEPTED_SEQUENCES = BASELINE.sequences

test('cada par aceptado tiene una clase que lo explica', () => {
  // Por registro y no juntos: un mismo par de archivos puede estar en los dos, y juntarlos dejaba una entrada tapada.
  const unknown = Object.entries(BASELINE).flatMap(([group, entries]) => Object.entries(entries)
    .filter(([, entry]) => !KINDS[entry.kind]).map(([key, entry]) => `${group} ${key}: clase «${entry.kind}»`))
  assert.deepEqual(unknown, [], `entradas sin una clase declarada:\n  ${unknown.join('\n  ')}`)
})

const { prose, comments } = corpus()

test('ningún párrafo del markdown repite la razón de otro, o de un comentario, sin decir por qué', () => {
  const blocks = [...prose, ...comments.filter((one) => !one.whole)]
    .map((one) => ({ ...one, md: one.name.endsWith('.md'), words: similarWords(one.text) }))
    .filter((one) => one.words.length >= 8).map((one) => ({ ...one, words: new Set(one.words) }))
  const found = {}
  for (let a = 0; a < blocks.length; a += 1) {
    if (!blocks[a].md) continue
    for (let b = 0; b < blocks.length; b += 1) {
      if (b === a || (blocks[b].md && b < a)) continue
      const [one, other] = [blocks[a], blocks[b]]
      if (jaccard(one.words, other.words) <= SIMILAR) continue
      const key = [one.name, other.name].sort().join('::')
      found[key] = found[key] || []
      found[key].push(`${one.name}:${one.line} ↔ ${other.name}:${other.line}`)
    }
  }
  const unexplained = []
  for (const [key, hits] of Object.entries(found)) {
    const accepted = ACCEPTED_PAIRS[key]
    if (!accepted) unexplained.push(...hits.map((hit) => `${hit} — sin razón declarada`))
    else if (hits.length !== accepted.count) {
      unexplained.push(`${key}: ${hits.length} pares y el registro dice ${accepted.count}; se corrige el registro`)
    }
  }
  for (const key of Object.keys(ACCEPTED_PAIRS)) {
    if (!found[key]) unexplained.push(`${key}: aceptado en el registro y ya no existe`)
  }
  assert.ok(prose.length > 1000, `sólo se compararon ${prose.length} párrafos del markdown`)
  assert.deepEqual(unexplained, [], `razones repetidas en el markdown:\n  ${unexplained.join('\n  ')}`)
})

test('ningún párrafo del markdown repite doce palabras seguidas de otro, o de un comentario, sin decir por qué', () => {
  const where = new Map()
  for (const { name, line, text } of [...prose, ...comments.filter((one) => one.whole)]) {
    const words = sequenceWords(text)
    for (let at = 0; at + SEQUENCE <= words.length; at += 1) {
      const key = words.slice(at, at + SEQUENCE).join(' ')
      if (!where.has(key)) where.set(key, new Set())
      where.get(key).add(`${name}:${line}`)
    }
  }
  const found = {}
  for (const [sequence, spots] of where) {
    // Lo que se repite sólo entre comentarios ya lo juzga `comments.test.js`.
    if (spots.size < 2 || ![...spots].some((spot) => /\.md:\d+$/.test(spot))) continue
    const list = [...spots].sort()
    const files = [...new Set(list.map((one) => one.replace(/:\d+$/, '')))]
    const key = files.length > 1 ? files.join('::') : `${files[0]}::${files[0]}`
    found[key] = found[key] || { spots: new Set(), hits: new Map() }
    for (const spot of list) found[key].spots.add(spot)
    if (!found[key].hits.has(list.join(' ↔ '))) found[key].hits.set(list.join(' ↔ '), sequence)
  }
  const unexplained = []
  // Se cuentan lugares y no combinaciones de lugares: una tercera copia de una oración ya aceptada reemplaza la
  // combinación de dos por una de tres, y contadas así el número no se movía.
  for (const [key, { spots, hits }] of Object.entries(found)) {
    const accepted = ACCEPTED_SEQUENCES[key]
    if (!accepted) unexplained.push(...[...hits].map(([where, sequence]) => `${where} — «${sequence}»`))
    else if (spots.size !== accepted.count) {
      unexplained.push(`${key}: ${spots.size} lugares y el registro dice ${accepted.count}; se corrige el registro`)
    }
  }
  for (const key of Object.keys(ACCEPTED_SEQUENCES)) {
    if (!found[key]) unexplained.push(`${key}: aceptado en el registro y ya no existe`)
  }
  assert.deepEqual(unexplained, [], `párrafos que repiten doce palabras de otro:\n  ${unexplained.join('\n  ')}`)
})
