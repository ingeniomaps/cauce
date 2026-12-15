'use strict'

// Caso 736: el repositorio del servicio que `ops context` le pasa a `autobuild`, con las dos formas de declararlo.

const { tempRoot, run, opsConfig } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { repoOf } = require('../../engine/core/repos')

const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')

// Una instancia sidecar con `roots` declaradas, los repositorios de producto al lado y carpetas que no lo son.
function instance(label, roots, repos, plain = []) {
  const base = tempRoot(label)
  const ops = path.join(base, 'ops')
  for (const dir of [...repos, ...plain]) fs.mkdirSync(path.join(base, dir), { recursive: true })
  for (const dir of repos) assert.equal(spawnSync('git', ['init', '-q', path.join(base, dir)]).status, 0)
  fs.cpSync(path.join(TEMPLATE, 'planning'), path.join(ops, 'planning'), { recursive: true })
  fs.cpSync(path.join(TEMPLATE, 'integrations'), path.join(ops, 'integrations'), { recursive: true })
  fs.writeFileSync(path.join(ops, 'ops.config.json'), JSON.stringify({ ...opsConfig(), mode: 'sidecar',
    workspaceRoots: roots }))
  return { base, ops }
}

test('el repositorio del servicio sale igual con su nombre de raíz o adentro de una raíz con varios', () => {
  const named = instance('service-home-named', [{ name: 'api', path: '../api' }], ['api'])
  assert.equal(repoOf(named.ops, 'api'), path.join(named.base, 'api'))
  const grouped = instance('service-home-grouped', [{ name: 'productos', path: '..' }], ['api', 'web'], ['notas'])
  assert.equal(repoOf(grouped.ops, 'api'), path.join(grouped.base, 'api'), 'el repositorio de adentro')
  assert.equal(repoOf(grouped.ops, 'otro'), '', 'un servicio que ninguna raíz tiene')
  assert.equal(repoOf(grouped.ops, 'notas'), '', 'una carpeta que no es un repositorio no se nombra')
  const twice = instance('service-home-twice', [{ name: 'api', path: '../api' }, { name: 'otra', path: '../otra' }],
    ['api', 'otra'], ['otra/api'])
  assert.equal(repoOf(twice.ops, 'api'), '', 'dos repositorios lo tienen: no se elige uno')
  // Las dos diferencias del arreglo de 735 por nombre: la carpeta de adentro gana, y un nombre repetido no elige.
  const inner = instance('service-home-inner', [{ name: 'api', path: '../api' }], ['api', 'api/api'])
  assert.equal(repoOf(inner.ops, 'api'), path.join(inner.base, 'api', 'api'), 'la de adentro')
  const same = instance('service-home-same', [{ name: 'api', path: '../api' }, { name: 'api', path: '../api2' }],
    ['api', 'api2'])
  assert.equal(repoOf(same.ops, 'api'), '', 'dos raíces con el mismo nombre')
})

test('ops context --json trae el repositorio del servicio de la tarea', () => {
  const { base, ops } = instance('service-home-context', [{ name: 'productos', path: '..' }], ['api'])
  fs.writeFileSync(path.join(ops, 'planning', 'BACKLOG.md'), '# Backlog promovido\n\n## Hito h-p — Principal\n\n'
    + '- [ ] **alta** [lite] — Alta. _Aceptación: devuelve 201._ (service: api)\n')
  const read = run(['context', path.join(ops, 'planning'), '--json'])
  assert.equal(read.status, 0, read.stderr)
  assert.equal(JSON.parse(read.stdout).task.home, path.join(base, 'api'))
  const plain = instance('service-home-plain', [{ name: 'productos', path: '..' }], [], ['api'])
  fs.copyFileSync(path.join(ops, 'planning', 'BACKLOG.md'), path.join(plain.ops, 'planning', 'BACKLOG.md'))
  const none = run(['context', path.join(plain.ops, 'planning'), '--json'])
  assert.equal(JSON.parse(none.stdout).task.home, '', 'una carpeta que no es un repositorio no se nombra')
})
