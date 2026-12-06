'use strict'

// `ops governed` contesta antes de construir lo que el guard de gobernanza va a frenar al commitear (caso 383).
// Lo que se mide es que conteste lo mismo que el guard: las mismas rutas, juzgadas desde la raíz ops, y con la
// aprobación de `planning/.ops-approval` descontada. Lo que el guard frena y cómo se aprueba está en
// `test/hooks/commit.test.js`.

const { tempRoot, run } = require('../support/environment')
const { git, initRepo } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template', 'planning')

function instance(name) {
  const root = tempRoot(name)
  initRepo(root)
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ mode: 'embedded', workspaceRoots: [{ name: 'main', path: '.' }], runner: {} }))
  fs.cpSync(TEMPLATE, path.join(root, 'planning'), { recursive: true })
  fs.mkdirSync(path.join(root, 'automatization', 'tests'), { recursive: true })
  fs.mkdirSync(path.join(root, 'app'), { recursive: true })
  return root
}

const pending = (root, args) => {
  const result = run(['governed', 'planning', '--json', ...args], root)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout).pending
}
// Las rutas como las coteja el guard: enteras desde la raíz real del repositorio (caso 445).
const at = (root, ...files) => files.map((file) => path.join(fs.realpathSync(root), file))

test('governed nombra lo que el guard frenaría, y no lo que está fuera de la gobernanza', () => {
  const root = instance('ops-governed-')
  assert.deepEqual(pending(root, ['automatization/tests/regresion.test.js', 'app/alta.js', 'planning/FLOW.md']),
    at(root, 'automatization/tests/regresion.test.js', 'planning/FLOW.md'))
})

test('governed descuenta lo que una persona ya aprobó en planning/.ops-approval', () => {
  const root = instance('ops-governed-approved-')
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `${at(root, 'planning/FLOW.md')}\n`)
  assert.deepEqual(pending(root, ['automatization/tests/regresion.test.js', 'planning/FLOW.md']),
    at(root, 'automatization/tests/regresion.test.js'))
  // La forma relativa ya no descuenta nada: es la que el guard dejó de aceptar.
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), 'planning/FLOW.md\n')
  assert.deepEqual(pending(root, ['planning/FLOW.md']), at(root, 'planning/FLOW.md'))
})

// Las dos lecturas de una ruta, desde la raíz y desde el servicio; el porqué, en `readings`.
test('governed resuelve una ruta escrita desde el servicio de la tarea', () => {
  const root = instance('ops-governed-service-')
  assert.deepEqual(pending(root, ['--service', 'automatization', 'tests/nueva.test.js']),
    at(root, 'automatization/tests/nueva.test.js'))
})

// Un archivo nuevo en el primer nivel del servicio (revisión del caso 383, en `readings`).
test('governed resuelve desde el servicio un archivo nuevo en su primer nivel', () => {
  const root = instance('ops-governed-top-')
  assert.deepEqual(pending(root, ['--service', 'automatization', 'nueva.test.js']),
    at(root, 'automatization/nueva.test.js'))
  // Y una ruta escrita desde la raíz, que ya nombra al servicio, sigue resolviendo desde la raíz.
  assert.deepEqual(pending(root, ['--service', 'automatization', 'automatization/otra.test.js']),
    at(root, 'automatization/otra.test.js'))
  // Y la que es gobernanza vista desde la raíz no se pierde porque el servicio sea otro.
  assert.deepEqual(pending(root, ['--service', 'app', 'planning/rules/nueva.md']), at(root, 'planning/rules/nueva.md'))
})

// Un enlace simbólico en la ruta del plan (el porqué, en `real`).
test('governed nombra la ruta del índice aunque el plan llegue por un enlace simbólico',
  { skip: process.platform === 'win32' }, () => {
  const root = instance('ops-governed-link-')
  fs.symlinkSync(path.join(root, 'planning'), path.join(root, 'planning-enlace'))
  assert.deepEqual(pending(root, ['planning-enlace/FLOW.md']), at(root, 'planning/FLOW.md'))
})

// Los guards de archivos que juzgan la ruta sola (caso 650): lo que frenaría la edición se sabe con el plan.
const guarded = (root, args, extra) => {
  const result = run(['governed', 'planning', '--json', ...args], root, extra)
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout).guarded.map((one) => `${one.file} ${one.guard} ${one.needsPerson}`)
}

test('governed nombra lo que un guard de archivos frenaría al editar, y si espera a una persona', () => {
  const root = instance('ops-governed-guards-')
  fs.mkdirSync(path.join(root, 'app', 'migrations'), { recursive: true })
  fs.writeFileSync(path.join(root, 'app', 'migrations', '001_alta.sql'), 'CREATE TABLE alta (id int);\n')
  git(['add', 'app/migrations/001_alta.sql'], root)
  git(['commit', '-qm', 'migration'], root)
  assert.deepEqual(
    guarded(root, ['.env.staging', 'app/api.generated.ts', 'app/migrations/001_alta.sql',
      'app/migrations/002_nueva.sql', 'app/alta.js']),
    ['.env.staging secrets true', 'app/api.generated.ts generated false',
      'app/migrations/001_alta.sql migrations false'])
})

test('governed descuenta de los guards de archivos lo aprobado y lo que su variable apaga', () => {
  const root = instance('ops-governed-guards-approved-')
  assert.deepEqual(guarded(root, ['.env.staging']), ['.env.staging secrets true'])
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `${at(root, '.env.staging')}\n`)
  assert.deepEqual(guarded(root, ['.env.staging']), [])
  fs.mkdirSync(path.join(root, 'app', 'migrations'), { recursive: true })
  fs.writeFileSync(path.join(root, 'app', 'migrations', '001_alta.sql'), 'CREATE TABLE alta (id int);\n')
  git(['add', 'app/migrations/001_alta.sql'], root)
  git(['commit', '-qm', 'migration'], root)
  assert.deepEqual(guarded(root, ['app/migrations/001_alta.sql'], { OPS_MIGRATIONS_OVERRIDE: '1' }), [])
})

// La lectura desde el servicio es la que existe, y es la que dice que la migración ya viajó.
test('governed pregunta a los guards por las dos lecturas de la ruta', () => {
  const root = instance('ops-governed-guards-service-')
  fs.mkdirSync(path.join(root, 'app', 'migrations'), { recursive: true })
  fs.writeFileSync(path.join(root, 'app', 'migrations', '001_alta.sql'), 'CREATE TABLE alta (id int);\n')
  git(['add', 'app/migrations/001_alta.sql'], root)
  git(['commit', '-qm', 'migration'], root)
  assert.deepEqual(guarded(root, ['--service', 'app', 'migrations/001_alta.sql']),
    ['migrations/001_alta.sql migrations false'])
})

// En un sidecar el servicio es un nombre y vive al lado de la instancia: la ruta a aprobar es la de ahí.
test('governed pregunta a los guards por el servicio donde la instancia lo declara', () => {
  const base = tempRoot('ops-governed-sidecar-')
  const root = path.join(base, 'ops')
  fs.mkdirSync(path.join(base, 'app'), { recursive: true })
  fs.mkdirSync(root)
  initRepo(root)
  initRepo(path.join(base, 'app'))
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ mode: 'sidecar', workspaceRoots: [{ name: 'app', path: '../app' }], runner: {} }))
  fs.cpSync(TEMPLATE, path.join(root, 'planning'), { recursive: true })
  const result = run(['governed', 'planning', '--json', '--service', 'app', '.env.production', 'src/app.js'], root)
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).guarded.map((one) => one.approve),
    [path.join(fs.realpathSync(root), '.env.production'), path.join(fs.realpathSync(base), 'app', '.env.production')])
  const named = run(['governed', 'planning', '--json', '--service', 'app', 'app/.env.production'], root)
  assert.deepEqual(JSON.parse(named.stdout).guarded.map((one) => one.approve),
    ['ops/app', 'app'].map((dir) => path.join(fs.realpathSync(base), dir, '.env.production')))
  const absent = run(['governed', 'planning', '--json', '--service', 'web', '.env.production'], root)
  assert.equal(JSON.parse(absent.stdout).guarded.length, 2)
})

test('governed pregunta también a los guards de archivos que declara el proyecto', () => {
  const root = instance('ops-governed-guards-project-')
  fs.mkdirSync(path.join(root, 'guards'))
  fs.writeFileSync(path.join(root, 'guards', 'no-templates.sh'),
    '#!/usr/bin/env bash\ngrep -q \'plantilla\\.env\' && { echo "las plantillas de entorno las edita una persona" >&2; '
    + 'exit 2; }\nexit 0\n', { mode: 0o755 })
  const config = path.join(root, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')),
    guards: { 'pre-files': ['guards/no-templates.sh'] } }))
  assert.deepEqual(guarded(root, ['app/plantilla.env', 'app/alta.js']), ['app/plantilla.env project true'])
  const [own] = JSON.parse(run(['governed', 'planning', '--json', 'app/plantilla.env'], root).stdout).guarded
  assert.match(own.reason, /^\[guards\/no-templates\.sh\] las plantillas de entorno las edita una persona$/)
  assert.equal(own.approve, '', 'un guard del proyecto no lee .ops-approval')
  // Y lo que sí se aprueba ahí trae la ruta que se pega, que es la que después lo descuenta.
  const [secret] = JSON.parse(run(['governed', 'planning', '--json', '.env.staging'], root).stdout).guarded
  assert.equal(secret.approve, at(root, '.env.staging')[0])
})
