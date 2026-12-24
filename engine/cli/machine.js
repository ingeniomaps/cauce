'use strict'

// `ops machine` (caso 759): el id de esta máquina, creado si falta. Es con lo que se nombra
// `organization/machines/<id>.json` antes de declarar una función.

const fs = require('node:fs')
const path = require('node:path')
const { machine } = require('../config/machine')
const { fail, useRoot, USAGE } = require('./io')

function machineCommand(dir, cli) {
  useRoot(dir)
  const root = path.resolve(dir || '.')
  // Fuera de una instancia dejaría un `ops.config.local.json` suelto con un id que nadie lee.
  if (!fs.existsSync(path.join(root, 'ops.config.json'))) {
    fail(`${root} no es una instancia de Cauce: falta ops.config.json.`, USAGE)
  }
  const here = machine(root, { create: true })
  if (here.error) fail(here.error, USAGE)
  const out = { id: here.id, created: Boolean(here.created) }
  if (cli.has('--json')) return console.log(JSON.stringify(out))
  console.log(out.id)
  console.log(`  ${out.created ? 'creado y guardado' : 'ya estaba'} en ops.config.local.json; una función que `
    + `corre acá la declara organization/machines/${out.id}.json`)
}

module.exports = { machineCommand }
