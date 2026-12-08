'use strict'

// Caso 658. Un guard no exige que el mensaje traiga cierto verbo para dejar pasar (AGENTS.md, «Un guard no decide con
// una lista de palabras permitidas»). Esta prueba recorre las listas de palabras de los dos módulos que leen el mensaje
// y falla con cualquiera que no esté declarada acá con su dirección. Sólo se declara una que niega, frena o excluye.
//
// Lo que no ve: una lista armada en otro módulo, o una que no sea una constante con alternativas o un `Set` de
// palabras. Las listas de comandos —`git`, el shell— no leen a la persona y quedan fuera a propósito.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..', '..')
const READERS = ['engine/hooks/chat.js', 'engine/hooks/orders.js']

const DECLARED = {
  'chat.js CONTRACTED': 'niega: los auxiliares contraídos en inglés, dentro de NEGATION',
  'chat.js NEGATION': 'niega: la frase que lo trae no pide, y revoca lo concedido',
  'chat.js HALT': 'frena: la respuesta que arranca así no aprueba lo pendiente',
  'orders.js EXCEPT': 'excluye: lo que sigue a «menos» o «salvo» no se ordena',
  'orders.js PUSHES': 'niega: `refusesPush` lee «no subas»; no habilita ningún push',
  'orders.js ENCLITIC': 'niega: las formas con pronombre de PUSHES, para la misma negación',
}

function wordLists(file) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8')
  const found = []
  for (const match of src.matchAll(/^const (\w+) = ([\s\S]*?)(?=\n(?:const |function |\/\/|module|$))/gm)) {
    const body = match[2]
    const set = (body.match(/new Set\(\s*\(?\s*['`]([^'`]*)['`]/) || [])[1]
    const groups = [...body.matchAll(/\(\?:([^()]*)\)/g)]
      .map((group) => group[1].split('|').filter((one) => /\p{L}{2}/u.test(one) && !/[.+]\*?$|\\[sdw]/.test(one)))
    const size = Math.max(set ? set.trim().split(/\s+/).length : 0, ...groups.map((group) => group.length), 0)
    if (size >= 4) found.push(`${path.basename(file)} ${match[1]}`)
  }
  return found
}

test('las listas de palabras que leen el mensaje sólo niegan, frenan o excluyen, y están declaradas', () => {
  const found = READERS.flatMap(wordLists)
  assert.deepEqual(found.filter((one) => !DECLARED[one]), [], 'lista nueva: si habilita, no va; si niega, declarala')
  assert.deepEqual(Object.keys(DECLARED).filter((one) => !found.includes(one)), [], 'una declarada que ya no está')
})

// Las dos que habilitaban por palabras y salieron en el 658 y el 661: si vuelven, vuelve la lista.
test('ASKS y SCOPE no están, ni el verbo de publicar que exigía una orden de push', () => {
  const chat = fs.readFileSync(path.join(ROOT, 'engine/hooks/chat.js'), 'utf8')
  const orders = fs.readFileSync(path.join(ROOT, 'engine/hooks/orders.js'), 'utf8')
  assert.doesNotMatch(chat, /\b(?:ASKS|SCOPE|scopeAlive|scopes)\b/)
  assert.doesNotMatch(orders, /\bpublish\s*=|pushVerb\(clause\)\)/, 'ordersPush sin el verbo de publicar')
})
