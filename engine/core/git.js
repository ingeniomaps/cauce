'use strict'

// Las formas de llamar a git que el motor repite. Son dos y no una: `git` pasa la carpeta con `-C`, y si no existe
// git sale con 128 y lo dice en stderr; `gitIn` la pasa como `cwd`, y ahí falla `spawnSync`, con `status` null y
// `error` puesto. Quien llama mira una cosa o la otra, así que juntarlas cambiaría lo que ve.

const { spawnSync } = require('node:child_process')

const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
const gitIn = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' })

// La salida recortada, o vacío si git falló: para quien sólo quiere el dato y trata el fallo como «no hay».
function gitText(dir, args) {
  const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : ''
}

const short = (sha) => sha.slice(0, 8)

module.exports = { git, gitIn, gitText, short }
