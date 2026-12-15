'use strict'

// Lo del proyecto que Cauce entrega con texto sólo suyo —hoy `planning/QA.md`— se renueva mientras nadie lo editó, y
// si difiere se deja y se avisa (caso 711). Lo que se mide: qué queda en disco, qué anota el manifiesto y qué se dice.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const O = require('../../engine/core/ownership')
const M = require('../../engine/core/manifest')

const REPO = path.resolve(__dirname, '..', '..')
const QA = 'planning/QA.md'
const SHIPPED = fs.readFileSync(path.join(REPO, 'template', QA), 'utf8')

const git = (...args) => spawnSync('git', ['-C', REPO, ...args], { encoding: 'utf8' })
// El `QA.md` que recibieron las instancias de 0.100.0 a 0.124.x, copiado de `git show v0.124.0:template/planning/QA.md`
// el 2026-12-11. Va como fixture y no se lee del tag porque `verify` corre sobre una copia del índice sin historia.
const OLD = fs.readFileSync(path.join(__dirname, '..', 'support', 'fixtures', 'qa-0.124.0.md'), 'utf8')

function instance(name) {
  const target = path.join(tempRoot(name), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  return target
}

// Una instancia anterior a 0.126.0: su manifiesto no anota `QA.md`, y sale de 0.124.0 para que `upgrade` imprima las
// notas que lo nombran.
function asOlder(target, content) {
  fs.writeFileSync(path.join(target, QA), content)
  const file = path.join(target, '.cauce', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete manifest.files[QA]
  fs.writeFileSync(file, JSON.stringify(manifest))
  const config = JSON.parse(fs.readFileSync(path.join(target, 'ops.config.json'), 'utf8'))
  config.cauceVersion = '0.124.0'
  fs.writeFileSync(path.join(target, 'ops.config.json'), JSON.stringify(config))
}

test('upgrade renueva el QA.md que una versión anterior entregó y nadie editó', () => {
  const target = instance('cauce-renew-')
  asOlder(target, OLD)

  const upgraded = run(['upgrade', target])
  assert.equal(upgraded.status, 0, upgraded.stderr)
  assert.equal(fs.readFileSync(path.join(target, QA), 'utf8'), SHIPPED, 'llega el QA.md de esta versión')
  assert.match(upgraded.stdout, /↻ planning\/QA\.md: era el que entregó una versión anterior/)
  assert.equal(M.read(target)[QA], M.digestText(SHIPPED), 'y queda anotado como entregado')
  // Lo que decía antes y ya no es cierto: que todo lo de `planning/` quedó como estaba.
  assert.doesNotMatch(upgraded.stdout, /todo lo propio quedaron intactos\n/)
  assert.match(upgraded.stdout, /todo lo propio quedaron intactos, salvo planning\/QA\.md/)
})

test('upgrade deja el QA.md editado, y dice qué le trae esta versión y con qué comparar', () => {
  const target = instance('cauce-renew-edited-')
  const edited = `${OLD}\n## Paso propio\n\nProbar contra el staging de la empresa.\n`
  asOlder(target, edited)

  const upgraded = run(['upgrade', target])
  assert.equal(upgraded.status, 0, upgraded.stderr)
  assert.equal(fs.readFileSync(path.join(target, QA), 'utf8'), edited, 'lo editado no se pisa')
  assert.doesNotMatch(upgraded.stdout, /↻ planning\/QA\.md/)
  assert.match(upgraded.stdout, /= conservado planning\/QA\.md: tiene cambios tuyos/)
  assert.match(upgraded.stdout, /template\/planning\/QA\.md/, 'nombra el del paquete para comparar')
  // Qué cambió y no sólo que difiere: las notas que lo nombran, entre ellas la del 683.
  assert.match(upgraded.stdout, /·.*caso 683/)
  assert.equal(M.read(target)[QA], undefined, 'una edición no se anota como entregada')
  assert.match(upgraded.stdout, /todo lo propio quedaron intactos; planning\/QA\.md no recibió/)

  // Y se repite en la corrida siguiente: conservar no salda la diferencia.
  const again = run(['upgrade', target])
  assert.match(again.stdout, /= conservado planning\/QA\.md: tiene cambios tuyos/)
})

test('lo que el manifiesto anotó decide igual que la lista de huellas', () => {
  const target = instance('cauce-renew-manifest-')
  // `init` lo anota, así que desde acá alcanza el mecanismo de siempre.
  assert.equal(M.read(target)[QA], M.digestText(SHIPPED))

  // Una entrega que la lista no conoce —la de una versión futura, vista desde el motor que la reemplaza— pero que el
  // manifiesto anotó: se renueva.
  const delivered = '# QA de otra versión\n'
  fs.writeFileSync(path.join(target, QA), delivered)
  const file = path.join(target, '.cauce', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  manifest.files[QA] = M.digestText(delivered)
  fs.writeFileSync(file, JSON.stringify(manifest))
  assert.equal(run(['upgrade', target]).status, 0)
  assert.equal(fs.readFileSync(path.join(target, QA), 'utf8'), SHIPPED)

  // Editado después de anotado: se conserva, y la anotación sigue siendo la de lo entregado.
  fs.appendFileSync(path.join(target, QA), '\nlínea propia\n')
  const kept = run(['upgrade', target])
  assert.match(kept.stdout, /= conservado planning\/QA\.md/)
  assert.match(fs.readFileSync(path.join(target, QA), 'utf8'), /línea propia/)
  assert.equal(M.read(target)[QA], M.digestText(SHIPPED))

  // Al día y sin editar: no hay nada que decir.
  fs.writeFileSync(path.join(target, QA), SHIPPED)
  const quiet = run(['upgrade', target])
  assert.doesNotMatch(quiet.stdout, /planning\/QA\.md/)
})

test('upgrade crea el QA.md que falta y lo anota', () => {
  const target = instance('cauce-renew-absent-')
  fs.rmSync(path.join(target, QA))
  const upgraded = run(['upgrade', target])
  assert.equal(upgraded.status, 0, upgraded.stderr)
  assert.match(upgraded.stdout, /\+ planning\/QA\.md: lo agrega esta versión/)
  assert.equal(M.read(target)[QA], M.digestText(SHIPPED))
})

test('init --force no anota como entregado el QA.md propio que conservó', () => {
  const target = path.join(tempRoot('cauce-renew-force-'), 'demo-ops')
  fs.mkdirSync(path.join(target, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(target, QA), '# Nuestro QA\n')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install', '--force']).status, 0)
  assert.equal(fs.readFileSync(path.join(target, QA), 'utf8'), '# Nuestro QA\n')
  const upgraded = run(['upgrade', target])
  assert.equal(fs.readFileSync(path.join(target, QA), 'utf8'), '# Nuestro QA\n', 'el propio no se pisa')
  assert.match(upgraded.stdout, /= conservado planning\/QA\.md/)
})

// Un cambio a un archivo renovable falla acá hasta sumar la huella de la versión que se publicó antes.
test('las huellas de lo renovable son exactamente las de cada versión publicada', (t) => {
  const refs = git('tag', '--list', 'v*').stdout.split('\n').filter(Boolean)
  if (refs.length === 0) {
    if (process.env.GITHUB_ACTIONS) assert.fail('el checkout no trae los tags: hace falta fetch-depth: 0')
    t.skip('sin tags no hay versiones publicadas contra qué comparar')
    return
  }
  assert.equal(OLD, git('show', `v0.124.0:template/${QA}`).stdout, 'el fixture es el QA.md que publicó v0.124.0')
  for (const [relative, known] of Object.entries(O.RENEWABLE)) {
    const source = O.sourceOf(relative)
    const current = M.digest(path.join(REPO, source))
    const published = new Set()
    for (const ref of refs) {
      const shown = spawnSync('git', ['-C', REPO, 'show', `${ref}:${source}`])
      if (shown.status !== 0) continue
      assert.doesNotMatch(shown.stdout.toString(), /\{\{/, `${ref}:${source} no lleva marcadores`)
      published.add(M.digestText(shown.stdout))
    }
    published.delete(current)
    assert.deepEqual([...known].sort(), [...published].sort(), `${relative}: huellas de las versiones publicadas`)
  }
})

// `--check` ya nombra lo que `upgrade` conservaría —lo editado, lo que choca—, así que también esto, y sin escribir.
test('upgrade --check anticipa el QA.md que renovaría y el que conservaría', () => {
  const intact = instance('cauce-renew-check-')
  asOlder(intact, OLD)
  const renewing = run(['upgrade', intact, '--check'])
  assert.match(renewing.stdout, /se renovaría planning\/QA\.md/)
  assert.equal(fs.readFileSync(path.join(intact, QA), 'utf8'), OLD, '--check no escribe')

  const edited = instance('cauce-renew-check-edited-')
  asOlder(edited, `${OLD}\nlínea propia\n`)
  const keeping = run(['upgrade', edited, '--check'])
  assert.match(keeping.stdout, /planning\/QA\.md: tiene cambios tuyos y no recibiría lo nuevo/)
  assert.doesNotMatch(keeping.stdout, /se renovaría/)
})

test('un QA.md sin tocar pero con CRLF se reconoce como entregado', () => {
  const crlf = (text) => text.replace(/\n/g, '\r\n')
  const old = instance('cauce-renew-crlf-')
  asOlder(old, crlf(OLD))
  const renewing = run(['upgrade', old])
  assert.match(renewing.stdout, /↻ planning\/QA\.md/)
  assert.doesNotMatch(renewing.stdout, /tiene cambios tuyos/)
  assert.equal(fs.readFileSync(path.join(old, QA), 'utf8'), SHIPPED)

  const current = instance('cauce-renew-crlf-current-')
  fs.writeFileSync(path.join(current, QA), crlf(SHIPPED))
  const quiet = run(['upgrade', current])
  assert.doesNotMatch(quiet.stdout, /planning\/QA\.md/, 'el de esta versión con CRLF no es una edición')
})

test('una huella anotada sin CRLF reconoce la misma entrega con CRLF', () => {
  const target = instance('cauce-renew-crlf-manifest-')
  const delivered = '# QA de otra versión\n\nUn paso.\n'
  const file = path.join(target, '.cauce', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  manifest.files[QA] = M.digestText(delivered)
  fs.writeFileSync(file, JSON.stringify(manifest))
  fs.writeFileSync(path.join(target, QA), delivered.replace(/\n/g, '\r\n'))
  const upgraded = run(['upgrade', target])
  assert.doesNotMatch(upgraded.stdout, /conservado planning\/QA\.md/)
  assert.equal(fs.readFileSync(path.join(target, QA), 'utf8'), SHIPPED)
})

// Caso 725: el `backlog/README.md` de 0.108.0 explicaba las líneas de trabajo de antes de 0.111.0, y la instancia que
// lo tenía lo seguía leyendo después de actualizar. El fixture sale de `git show v0.108.0:template/planning/backlog/
// README.md`, el 2026-12-15, por la misma razón que el de QA.md.
test('upgrade renueva el backlog/README.md que una versión anterior entregó y nadie editó', () => {
  const BACKLOG = 'planning/backlog/README.md'
  const old = fs.readFileSync(path.join(__dirname, '..', 'support', 'fixtures', 'backlog-readme-0.108.0.md'), 'utf8')
  const target = instance('cauce-renew-backlog-')
  fs.writeFileSync(path.join(target, BACKLOG), old)
  const file = path.join(target, '.cauce', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete manifest.files[BACKLOG]
  fs.writeFileSync(file, JSON.stringify(manifest))

  const upgraded = run(['upgrade', target])
  assert.equal(upgraded.status, 0, upgraded.stderr)
  const shipped = fs.readFileSync(path.join(REPO, 'template', BACKLOG), 'utf8')
  assert.equal(fs.readFileSync(path.join(target, BACKLOG), 'utf8'), shipped, 'llega el de esta versión')
  assert.match(upgraded.stdout, /↻ planning\/backlog\/README\.md/)
  assert.doesNotMatch(fs.readFileSync(path.join(target, BACKLOG), 'utf8'), /el que\n?\s*arma `ops line`/,
    'y ya no describe las líneas de antes de 0.111.0')
})

// Lo que `upgrade` crea si falta y no se renueva, cada uno con su razón: un archivo nuevo de esa clase falla acá hasta
// que se decida de qué lado queda (R27, caso 725).
const KEPT = {
  'organization/workspace.md': 'lo completa el proyecto: el Mapa real y lo que no se toca',
  'planning/RECURRING.md': 'lo completa el proyecto, y su marcador lleva la fecha: no hay una forma publicada fija',
  '.gitattributes': 'el proyecto le suma líneas: renovarlo le daría un aviso en cada upgrade sin que nada esté mal',
  'planning/LESSONS.md': 'el cierre de autobuild le escribe el Registro: renovarlo avisaría en cada upgrade',
}

test('cada archivo que upgrade crea si falta se renueva o declara por qué no', () => {
  const unclassified = O.addedPaths().filter((one) => !(one in O.RENEWABLE) && !(one in KEPT))
  assert.deepEqual(unclassified, [], 'sumalo a RENEWABLE o a KEPT, con su razón')
  const stale = Object.keys(KEPT).filter((one) => !O.addedPaths().includes(one))
  assert.deepEqual(stale, [], 'KEPT nombra algo que upgrade ya no crea')
  assert.deepEqual(Object.keys(KEPT).filter((one) => one in O.RENEWABLE), [], 'un archivo no va en los dos lados')
})

test('las lecciones que escribió el cierre de autobuild no hacen avisar a upgrade', () => {
  const target = instance('cauce-renew-lessons-')
  fs.appendFileSync(path.join(target, 'planning/LESSONS.md'), '| R5 | propuesta | a, b | 2026-12-15 |\n')
  const upgraded = run(['upgrade', target])
  assert.equal(upgraded.status, 0, upgraded.stderr)
  assert.doesNotMatch(upgraded.stdout, /LESSONS\.md/, 'ni conservado ni sin recibir lo nuevo')
  assert.match(fs.readFileSync(path.join(target, 'planning/LESSONS.md'), 'utf8'), /\| R5 \| propuesta/)
})
