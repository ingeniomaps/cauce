'use strict'

// Cómo se mira un valor leído de un archivo que alguien escribió a mano: si es un objeto, si es una lista, si el JSON
// se lee. No supone la forma ni tira, y no depende de ningún otro módulo del motor, así que lo importa cualquiera.

const fs = require('node:fs')

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const list = (value) => (Array.isArray(value) ? value : [])
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }

module.exports = { isObject, list, readJson }
