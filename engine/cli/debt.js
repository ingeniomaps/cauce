'use strict'

// `ops debt` (caso 721): los atajos que el código marca con `shortcut: <el límite>, <qué lo reabre>` en los
// repositorios de `workspaceRoots`, cada uno con lo que le falta: la condición que lo reabre y su entrada en
// «## Deuda». Es un informe y no una puerta: opinar sobre el repositorio del producto no le toca a la instancia (R26).

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const V = require('../planning/view')
const { fail, USAGE } = require('./io')
const { cleanEnv } = require('./destroy')

// Sólo una línea que es el comentario y empieza con la marca: «habla de un shortcut:» en medio de una frase, o un
// comentario al final de una línea de código, no lo es.
const PREFIX = '^[[:space:]]*(//+|#+|--|/\\*+|\\*+|<!--)[[:space:]]*shortcut:'
const MARK = /^\s*(?:\/\/+|#+|--|\/\*+|\*+|<!--)\s*shortcut:\s*(.*?)\s*(?:\*\/|-->)?\s*$/

// Un repositorio, o una carpeta que los contiene: el sidecar declara por defecto la de al lado, con un repo por
// servicio. La propia instancia no se recorre.
function reposUnder(dir, ops) {
  const isRepo = (one) => spawnSync('git', ['-C', one, 'rev-parse', '--show-toplevel'], { encoding: 'utf8',
    env: cleanEnv() }).stdout.trim() === fs.realpathSync(one)
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return []
  if (isRepo(dir)) return [{ dir, prefix: '' }]
  return fs.readdirSync(dir, { withFileTypes: true }).filter((one) => one.isDirectory())
    .map((one) => ({ dir: path.join(dir, one.name), prefix: `${one.name}/` }))
    .filter((one) => fs.realpathSync(one.dir) !== ops && isRepo(one.dir))
}

// Lo trackeado y nada más: `git grep` no escribe, y lo que no se commiteó todavía no es una decisión de nadie. Con
// `-z` y sin comillas, un nombre con `:` o con acento sale tal cual.
function marksIn(dir) {
  const found = spawnSync('git', ['-C', dir, '-c', 'core.quotePath=false', 'grep', '-z', '-nI', '--no-color', '-E',
    '-e', PREFIX], { encoding: 'utf8', env: cleanEnv(), maxBuffer: 64 * 1024 * 1024 })
  if (found.error) {
    return { error: found.error.code === 'ENOBUFS' ? 'devolvió más de 64 MB de marcas' : found.error.message }
  }
  if (found.status > 1) return { error: 'no es un repositorio de git' }
  return { marks: found.stdout.split('\n').filter(Boolean).flatMap((row) => {
    const [file, line, source] = row.split('\0')
    const text = (MARK.exec(source || '') || [])[1]
    return text === undefined ? [] : [{ relative: file, line: Number(line), text }]
  }) }
}

// Una entrada nombra el archivo si la ruta aparece entera: `schema.js` no nombra a `a.js`.
function names(text, relative) {
  const part = (char) => Boolean(char) && /[\w.-]/.test(char)
  for (let at = text.indexOf(relative); at !== -1; at = text.indexOf(relative, at + 1)) {
    if (!part(text[at - 1]) && !part(text[at + relative.length])) return true
  }
  return false
}

function debt(dir, cli) {
  const root = path.resolve(dir || '.')
  let config
  try {
    config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  } catch {
    return fail(`${root} (ruta resuelta) no es la raíz de una instancia: falta ops.config.json o no se lee.`, USAGE)
  }
  const planning = path.join(root, 'planning')
  if (!fs.existsSync(path.join(planning, 'INBOX.md'))) {
    return fail(`${planning} (ruta resuelta) no tiene INBOX.md: sin él, toda marca saldría sin entrada en Deuda.`,
      USAGE)
  }
  const debts = V.inboxSections(V.of(planning)).entries.deuda.map((one) => one.text)
  const ops = fs.realpathSync(root)
  const marks = []
  for (const declared of Array.isArray(config.workspaceRoots) ? config.workspaceRoots : []) {
    if (!declared || !declared.name || !declared.path) continue
    const repos = reposUnder(path.resolve(root, declared.path), ops)
    if (!repos.length) console.error(`! ${declared.name} (${declared.path}): no hay un repositorio de git, no se leyó`)
    for (const repo of repos) {
      const found = marksIn(repo.dir)
      if (found.error) console.error(`! ${declared.name}/${repo.prefix} (${declared.path}): ${found.error}, no se leyó`)
      for (const one of found.marks || []) {
        const relative = `${repo.prefix}${one.relative}`
        const signals = []
        // La condición es lo que va después de la última coma: sin coma, o con nada después, no dice qué la reabre.
        if (!/,\s*\S/.test(one.text)) signals.push('sin-condicion')
        if (!debts.some((text) => names(text, one.relative))) signals.push('sin-deuda')
        marks.push({ file: `${declared.name}/${relative}`, line: one.line, text: one.text, signals })
      }
    }
  }
  if (cli.has('--json')) return console.log(JSON.stringify({ marks }))
  if (!marks.length) return console.log('= ninguna marca `shortcut:` en lo trackeado de las raíces declaradas')
  const SAY = { 'sin-condicion': 'no dice qué la reabre', 'sin-deuda': 'sin entrada en «## Deuda»' }
  for (const one of marks) {
    console.log(`${one.file}:${one.line}  ${one.text}`)
    for (const signal of one.signals) console.log(`    · ${SAY[signal]}`)
  }
  const count = (signal) => marks.filter((one) => one.signals.includes(signal)).length
  console.log(`\n${marks.length} marca(s): ${count('sin-condicion')} sin condición, `
    + `${count('sin-deuda')} sin entrada en Deuda. Una entrada de Deuda cuenta si nombra el archivo.`)
}

module.exports = { debt, MARK }
