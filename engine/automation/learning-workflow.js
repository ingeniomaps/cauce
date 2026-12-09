'use strict'

// El ciclo mensual de aprendizaje de los cargos propios de una instancia (caso 677): un workflow de GitHub Actions que
// `automation install` escribe en `.github/workflows/` de la instancia cuando `runner.learningWorkflow` está en `true`,
// y retira cuando deja de estarlo. Va en la raíz de la instancia y no en la del runner: en sidecar la del runner es la
// carpeta de arriba, y GitHub lee los workflows del repositorio que los contiene.
//
// Lo generado lleva la huella de su cuerpo en el encabezado. Así se distingue el archivo de Cauce, que se reemplaza en
// cada instalación, del que la empresa editó o escribió con el mismo nombre, que no se toca.

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { packagedAutomation } = require('./runners')

// No `agent-learning.yml`: ése es el del toolkit, y `upgrade` lo borra por estar en `RETIRED`.
const TARGET = '.github/workflows/cauce-learning.yml'
const SOURCE = path.join('github', 'cauce-learning.yml')
const MARK = '# Generado por Cauce con `automation install` (runner.learningWorkflow); se reemplaza al reinstalar.'
// Se reconoce por el comienzo y no por la línea entera: si otra versión cambia la frase, lo que generó la anterior
// sigue siendo de Cauce.
const OURS = '# Generado por Cauce'
// Sin la versión de cada acción: el `dependabot.yml` que siembra `init` la sube en todos los workflows, y con ella en
// la huella el archivo quedaría «editado» para siempre después del primer bump.
const unpinned = (body) => body.replace(/^([ \t]*-?[ \t]*uses:[ \t]*[^@\s]+)@\S+.*$/gm, '$1')
const print = (body) => crypto.createHash('sha256').update(unpinned(body)).digest('hex').slice(0, 16)

// El archivo que hay en disco: `none`, `ours` (generado y sin tocar), `edited` (generado y cambiado) o `foreign`.
function state(file) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch { return 'none' }
  const [first, second = '', ...rest] = text.split('\n')
  if (!first.startsWith(OURS)) return 'foreign'
  const recorded = (second.match(/^# huella: ([0-9a-f]+)$/) || [])[1]
  return recorded === print(rest.join('\n')) ? 'ours' : 'edited'
}

function rendered(root) {
  const body = fs.readFileSync(path.join(packagedAutomation(root), SOURCE), 'utf8')
  return `${MARK}\n# huella: ${print(body)}\n${body}`
}

function wanted(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8')).runner.learningWorkflow === true
  } catch { return false }
}

function install(root, output) {
  const file = path.join(root, TARGET)
  const now = state(file)
  if (!wanted(root)) {
    if (now === 'edited') {
      output.log(`⚠ ${TARGET} fue editado y no se retira aunque runner.learningWorkflow esté apagada: sigue corriendo `
        + 'cada mes hasta que lo borres')
    }
    if (now !== 'ours') return
    fs.rmSync(file)
    output.log(`✓ ${TARGET} retirado: runner.learningWorkflow no está en true`)
    return
  }
  if (now === 'foreign' || now === 'edited') {
    output.log(`⚠ ${TARGET} ${now === 'foreign' ? 'no lo generó Cauce' : 'fue editado'} y no se reemplaza: lo tuyo va `
      + 'en otro workflow. Para recibir el de esta versión, borralo y reinstalá.')
    return
  }
  const text = rendered(root)
  if (now === 'ours' && fs.readFileSync(file, 'utf8') === text) return
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
  output.log(`✓ ${TARGET}: el ciclo mensual de tus cargos propios corre en GitHub Actions con la credencial de Claude `
    + 'que cargues en los secretos del repositorio (CLAUDE_CODE_OAUTH_TOKEN o ANTHROPIC_API_KEY)')
}

module.exports = { TARGET, install, state }
