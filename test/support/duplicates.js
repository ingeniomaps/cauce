'use strict'

// Cómo se reconoce una razón escrita dos veces, en un solo lugar para las dos puertas que lo preguntan:
// `comments.test.js`, entre comentarios del código, y `prose-duplicates.test.js`, en el markdown y entre el
// markdown y los comentarios. Si cada una tuviera su tokenizador, un cambio en uno dejaría a las dos midiendo
// cosas distintas con el mismo umbral, y ninguna fallaría por eso.

const fs = require('node:fs')

const plain = (text) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

// Las palabras que cuentan para el parecido: cinco letras o más, para que los artículos y los conectores no
// acerquen dos párrafos que no comparten nada. Con repetidas: el mínimo de palabras de un párrafo se cuenta así.
const similarWords = (text) => plain(text).match(/[a-z`][a-z`./_-]{4,}/g) || []

// Las palabras en orden, todas, para buscar una oración copiada entera.
const sequenceWords = (text) => plain(text).match(/[a-z0-9`]+/g) || []

function jaccard(one, other) {
  let shared = 0
  for (const word of one) if (other.has(word)) shared += 1
  return shared / (one.size + other.size - shared)
}

// Los bloques de comentario de un archivo de código, cada uno con la línea donde empieza y su texto. Un bloque
// es una corrida de líneas comentadas seguidas; sus párrafos se separan con una línea comentada vacía.
function commentBlocks(file) {
  const mark = file.endsWith('.sh') ? /^\s*#(?!!)/ : /^\s*\/\//
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  const blocks = []
  for (let i = 0; i < lines.length; i += 1) {
    if (!mark.test(lines[i])) continue
    const start = i
    const body = []
    while (i < lines.length && mark.test(lines[i])) { body.push(lines[i].replace(mark, '').trim()); i += 1 }
    blocks.push({ line: start + 1, text: body.join(' '), paragraphs: body.join(' ').split(/\s{2,}/) })
  }
  return blocks
}

// Los párrafos de prosa de un markdown, cada uno con la línea donde empieza. No son prosa los bloques de código,
// las tablas ni los títulos: un ejemplo de comando o una fila se repiten por forma, no por razón. Cada ítem de una
// lista es su propio párrafo: una lista sin líneas en blanco se leía entera, y en cuatrocientas palabras una viñeta
// copiada no llegaba al umbral.
function markdownParagraphs(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  const paragraphs = []
  let fenced = false
  let current = null
  const close = () => { if (current) paragraphs.push(current); current = null }
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; close(); return }
    if (fenced || !line.trim() || /^\s*(\||#)/.test(line)) { close(); return }
    if (/^\s*([-*+]|\d+\.)\s/.test(line)) close()
    if (!current) current = { line: i + 1, text: '' }
    current.text += ` ${line.trim()}`
  })
  close()
  return paragraphs
}

module.exports = { similarWords, sequenceWords, jaccard, commentBlocks, markdownParagraphs }
