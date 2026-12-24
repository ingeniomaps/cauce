'use strict'

// Qué máquina es ésta: un id generado la primera vez que hace falta y guardado en `ops.config.local.json`, que ya es
// por máquina y no se versiona (caso 602, decisión 1). No es `os.hostname()`: dos portátiles se llaman igual a menudo,
// y el nombre se publicaría a toda la organización con cada reclamo. Hay una sola función que lo lee y lo crea, para
// que el reclamo, la cola, `ops work` y `ops machine` no puedan discrepar sobre qué máquina es ésta.

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { LOCAL_CONFIG } = require('./paths')
const { isObject } = require('../core/values')

// Va en nombres de archivo (`notes/<máquina>.md`) y en el frontmatter del reclamo: minúsculas, dígitos y guiones.
const SHAPE = /^[a-z0-9][a-z0-9-]{2,39}$/
// Cuánto espera a otra sesión que está creando el id: escribir un archivo chico tarda milisegundos.
const LOCK_MS = 2000

function readFile(file) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (error) {
    return error.code === 'ENOENT' ? { local: null } : { error: error.message }
  }
  try {
    const local = JSON.parse(text)
    return isObject(local) ? { local } : { error: 'no es un objeto' }
  } catch (error) { return { error: error.message } }
}

// `{ id }` de esta máquina, `''` si todavía no tiene; con `create`, lo genera y lo guarda, y `created` dice si lo
// escribió esta llamada y no otra que esperaba el candado. `error` cuando el archivo no se puede leer o su `machine` no
// tiene forma: ahí no se escribe nada, porque reescribirlo perdería lo que declara.
function machine(instance, { create = false } = {}) {
  const file = path.join(instance, LOCAL_CONFIG)
  const read = readFile(file)
  if (read.error) return { id: '', error: `${LOCAL_CONFIG} no se puede leer (${read.error}): sin él no se sabe qué `
    + 'máquina es ésta, y no se reescribe para no perder lo que declara' }
  const declared = read.local ? read.local.machine : undefined
  if (declared !== undefined && !(typeof declared === 'string' && SHAPE.test(declared))) {
    return { id: '', error: `${LOCAL_CONFIG}: machine tiene que ser un id de minúsculas, dígitos y guiones; `
      + 'borrá la llave y se genera otro' }
  }
  if (declared || !create) return { id: declared || '' }
  // Dos sesiones que lo crean a la vez generarían dos ids, y el reclamo de la que pierde quedaría de «otra máquina».
  // Con el candado, la segunda espera y usa el que dejó la primera.
  const lock = `${file}.lock`
  const until = Date.now() + LOCK_MS
  for (;;) {
    try { fs.writeFileSync(lock, `${process.pid}\n`, { flag: 'wx' }); break } catch (error) {
      if (error.code !== 'EEXIST') return { id: '', error: unsaved(error) }
      if (Date.now() > until) {
        return { id: '', error: `otra sesión está creando el id de esta máquina (${lock}); si ya no corre ninguna, `
          + 'borrá ese archivo y volvé a correrlo' }
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
  try {
    const again = machine(instance)
    if (again.id || again.error) return again
    const local = readFile(file).local || {}
    // Por un temporal y `rename`, para que una lectura concurrente vea el archivo viejo o el nuevo, nunca a medias.
    const target = fs.existsSync(file) ? fs.realpathSync(file) : file
    const temp = `${target}.${process.pid}.tmp`
    fs.writeFileSync(temp, `${JSON.stringify({ ...local, machine: crypto.randomBytes(6).toString('hex') }, null, 2)}\n`)
    fs.renameSync(temp, target)
    return { ...machine(instance), created: true }
  } catch (error) { return { id: '', error: unsaved(error) } } finally { fs.rmSync(lock, { force: true }) }
}

const unsaved = (error) => `no se pudo guardar el id de esta máquina en ${LOCAL_CONFIG} (${error.message}): sin él no `
  + 'se puede reclamar un hito ni declarar dónde corre una función'

module.exports = { machine, SHAPE }
