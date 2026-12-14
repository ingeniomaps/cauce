'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Las reglas de `automatization/` existen en dos versiones (caso 703): la del toolkit, para quien mantiene runners y
// workflows, y la del molde, para una instancia, cuya carpeta tiene sólo `hooks/`. Las dos mandaban a correr pruebas
// que ya no existían, y la del molde le hablaba a la instancia de carpetas que no recibe.
test('las reglas de automatization nombran rutas que existen, y la de la instancia sólo lo que ella tiene', () => {
  const repo = path.resolve(__dirname, '..', '..')
  const docs = { toolkit: 'automatization/AGENTS.md', instance: 'template/automatization/AGENTS.md' }
  for (const doc of Object.values(docs)) {
    const text = fs.readFileSync(path.join(repo, doc), 'utf8')
    for (const [, named] of text.matchAll(/(?:`|\s)((?:\.\.\/|test\/|engine\/)[\w./*-]+\.(?:md|js))/g)) {
      // `../` es relativo al documento; `test/` y `engine/`, a la raíz. `*.test.js` pide que la carpeta exista.
      const base = named.startsWith('../') ? path.join(repo, path.dirname(doc)) : repo
      const resolved = path.resolve(base, named.replace(/\*\.test\.js$/, ''))
      assert.ok(fs.existsSync(resolved), `${doc} nombra ${named}, que no existe`)
    }
  }
  const instance = fs.readFileSync(path.join(repo, docs.instance), 'utf8')
  for (const absent of ['`runners/', '`shared/', 'toolkit']) {
    assert.ok(!instance.includes(absent), `la versión de la instancia nombra ${absent}`)
  }
})
