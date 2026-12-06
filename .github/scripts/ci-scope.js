'use strict'

// Qué corre el CI por un cambio: `docs`, `data` o `full`, la suite entera. Cada clase nombra los archivos que deja
// pasar, la zona donde viven y las carpetas de pruebas que la leen; lo que no está en ninguna —una ruta nueva, ningún
// archivo, un diff que no se pudo leer— es `full` (R27). Un cambio con archivos de dos clases corre la más amplia,
// y cada una incluye las pruebas de la anterior.
//
// Quién lee cada zona se mide en cada corrida de la suite entera: `test/tools/coverage.sh` la corre con
// `test/support/read-trace.js` puesto y falla si una prueba de otra carpeta abre algo de una zona.
// Lo que se lee y no corre, de una sola ruta. El CHANGELOG queda afuera: decide la versión y lo leen otras carpetas.
const LOOSE = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'AGENTS.md', 'CLAUDE.md', 'LICENSE', 'test/README.md',
  '.github/CODEOWNERS', '.github/dependabot.yml']
const literal = (text) => text.replace(/[.\/]/g, '\\$&')
const loose = LOOSE.map(literal).join('|')

const CLASSES = [
  {
    // El markdown de `template/`, `automatization/`, `agents/`, `flows/` e `integrations/` no entra: es producto, y
    // lo leen las pruebas de casi todas las carpetas.
    scope: 'docs',
    files: [/^docs\/.+\.md$/, /^\.github\/ISSUE_TEMPLATE\/[^/]+\.yml$/, new RegExp(`^(${loose})$`)],
    area: new RegExp(`^(docs(\\/|$)|\\.github\\/ISSUE_TEMPLATE(\\/|$)|(${loose})$)`),
    roots: ['docs', '.github/ISSUE_TEMPLATE', ...LOOSE],
    // `test/instance` empaqueta el repositorio, y el npm de alguna versión de Node recorre `docs/` al hacerlo.
    tests: ['test/repo', 'test/instance'],
  },
  {
    // Lo que escribe el ciclo de aprendizaje y deja una evaluación: nunca el contrato de un cargo ni sus casos.
    scope: 'data',
    files: [
      /^(agents|flows)\/.+\/learning\/(reports|proposals)\/[^/]+\.md$/,
      /^(agents|flows)\/.+\/learning\/HISTORY\.md$/,
      /^(agents|flows)\/.+\/evaluations\/results\/[^/]+\.md$/,
    ],
    area: /^(agents|flows)\/(.+\/)?(learning|evaluations\/results)(\/|$)/,
    roots: ['agents', 'flows'],
    tests: ['test/repo', 'test/agents', 'test/flows', 'test/instance'],
  },
]

// El PR de release cambia sólo el número, y la suite entera corre igual antes de publicar.
const VERSION_LINE = /^[+-] {2}"version": "\d+\.\d+\.\d+",$/

function versionOnly(patch) {
  const lines = patch.split('\n').filter((line) => /^[+-](?![+-]{2} )/.test(line))
  return lines.length === 2 && lines.every((line) => VERSION_LINE.test(line))
}

function scopeOf({ files, versionOnly: bump = false }) {
  if (!files.length) return 'full'
  let widest = 0
  for (const file of files) {
    const at = file === 'package.json' && bump ? 0
      : CLASSES.findIndex((one) => one.files.some((pattern) => pattern.test(file)))
    if (at < 0) return 'full'
    widest = Math.max(widest, at)
  }
  return CLASSES[widest].scope
}

// El alcance de lo que cambió entre dos commits, leído de git en la carpeta actual.
function scopeBetween(base, head) {
  const { execFileSync } = require('node:child_process')
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  try {
    const files = git('diff', '--name-only', base, head).split('\n').filter(Boolean)
    const bump = files.includes('package.json') && versionOnly(git('diff', '-U0', base, head, '--', 'package.json'))
    return scopeOf({ files, versionOnly: bump })
  } catch {
    return 'full'
  }
}

if (require.main === module) {
  const [base, head] = process.argv.slice(2)
  process.stdout.write(`${base && head ? scopeBetween(base, head) : 'full'}\n`)
}

module.exports = { scopeOf, versionOnly, scopeBetween, CLASSES }
