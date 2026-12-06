'use strict'

// Se carga con `--require` en la corrida de cobertura y anota, por archivo de prueba, qué zonas de
// `.github/scripts/ci-scope.js` abrió: es lo que deja a esa lista decir «esto lo leen sólo estas pruebas». El dueño
// viaja por el entorno, así que cuenta también lo que lee un comando que la prueba lanza. No ve al proceso que se
// lanza con un entorno armado de cero: ése pierde `NODE_OPTIONS` y con él este archivo.

const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..', '..')
const OUT = process.env.CAUCE_READ_TRACE
const SCOPE = path.join(ROOT, '.github', 'scripts', 'ci-scope.js')
const { CLASSES } = require(SCOPE)
// Se suelta de la caché: cargado desde acá, una prueba que lo corre como comando lo encontraría ya leído y sin entrada.
delete require.cache[SCOPE]

const entry = path.relative(ROOT, path.resolve(process.argv[1] || ''))
if (!process.env.CAUCE_READ_OWNER && /^test\/[^*]+\.test\.js$/.test(entry)) process.env.CAUCE_READ_OWNER = entry
const owner = process.env.CAUCE_READ_OWNER
const seen = new Set()
const append = fs.appendFileSync

function note(target, recursive) {
  let relative
  try {
    relative = path.relative(ROOT, path.resolve(String(target instanceof URL ? target.pathname : target)))
  } catch {
    return
  }
  if (relative.startsWith('..') || path.isAbsolute(relative)) return
  for (const one of CLASSES) {
    // Un listado o una copia recursiva que pasa por una zona la lee sin nombrarla.
    const across = recursive && one.roots.some((root) => !relative || `${root}/`.startsWith(`${relative}/`)
      || `${relative}/`.startsWith(`${root}/`))
    if ((!across && !one.area.test(relative)) || seen.has(one.scope)) continue
    seen.add(one.scope)
    try {
      append(OUT, `${owner}\t${one.scope}\n`)
    } catch {
      // Sin dónde anotar no hay nada que hacer acá: `read-scope.js` falla por el archivo vacío.
    }
  }
}

const deep = (args) => [...args].some((one) => one && typeof one === 'object' && one.recursive === true)

const SYNC = ['readFileSync', 'readdirSync', 'statSync', 'lstatSync', 'existsSync', 'openSync', 'opendirSync',
  'accessSync', 'cpSync', 'copyFileSync', 'realpathSync', 'createReadStream']
const CALLBACK = ['readFile', 'readdir', 'stat', 'lstat', 'open', 'opendir', 'access', 'cp', 'copyFile']

if (OUT && owner) {
  for (const name of [...SYNC, ...CALLBACK]) {
    const real = fs[name]
    fs[name] = Object.assign(function traced(target) {
      note(target, deep(arguments))
      return real.apply(this, arguments)
    }, real)
  }
  for (const name of CALLBACK) {
    const real = fs.promises[name]
    fs.promises[name] = function traced(target) {
      note(target, deep(arguments))
      return real.apply(this, arguments)
    }
  }
}
