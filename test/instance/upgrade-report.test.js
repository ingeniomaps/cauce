'use strict'

// Lo que `upgrade` le dice a quien lo corrió. Las dos primeras se prueban sin tocar el disco —el
// consejo y el preview de `--check` son funciones puras, que es la razón por la que viven fuera del
// comando—; las que siguen montan una instancia porque miden la salida de una corrida real, y ahí
// pesan las aserciones de **ausencia**: la regresión del caso 048 entró por una prueba que comprobó
// que apareciera la línea nueva y nunca que desapareciera la vieja.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tempRoot, run } = require('../support/environment')

// Cada clase de archivo tiene una salida distinta, y decirle a alguien la ajena lo manda a buscar una
// configuración que no existe: quien editó el protocolo recibía cómo desactivar un guard. Se prueba
// sin tocar el disco porque la clasificación es lo que puede equivocarse, no el upgrade que la imprime.
test('el consejo de upgrade corresponde a quién posee cada archivo', () => {
  const { adviceFor } = require('../../engine/cli/upgrade-report')

  const rule = adviceFor(['planning/rules/system/process.md'])
  assert.match(rule, /escribí la tuya al/, 'una regla del sistema se sobrescribe al lado')
  assert.doesNotMatch(rule, /configuración de tu runner/, 'y no recibe el consejo del runtime')

  // Caso 573: una ADR del sistema no se reemplaza al lado, así que no recibe el consejo del override.
  const decision = adviceFor(['planning/adr/system/OPS-002-runtime-autocontenido-y-neutral-al-runner.md'])
  assert.match(decision, /ADR propia en planning\/adr\/ que documente la excepción/)
  assert.doesNotMatch(decision, /override explícito/)
  const both = adviceFor(['planning/adr/system/OPS-002-x.md', 'planning/rules/system/process.md'])
  assert.match(both, /escribí la tuya al/, 'con una regla además, la regla recibe el suyo')
  assert.match(both, /ADR propia en planning\/adr\//, 'y la ADR, el suyo')

  const guard = adviceFor(['automatization/hooks/guard-verify.sh'])
  assert.match(guard, /configuración de tu runner/)
  assert.doesNotMatch(guard, /override explícito/)

  const doc = adviceFor(['planning/PROTOCOL.md'])
  assert.match(doc, /delivery\/project\.md/, 'un doc del toolkit manda a donde sí es del proyecto')
  assert.doesNotMatch(doc, /configuración de tu runner/)
  assert.doesNotMatch(doc, /organization\/workspace\.md/, 'y no le habla de un archivo que no editó')

  // Caso 663: el Makefile dejó de estar entre los que no tienen adónde mudarse.
  const makefile = adviceFor(['Makefile'])
  assert.match(makefile, /van en `Makefile\.local`/)
  assert.match(makefile, /antes de repetir con --force/)
  assert.doesNotMatch(makefile, /no tienen contraparte/)
  assert.match(adviceFor(['planning/FLOW.md']), /no tienen contraparte/)

  // A quien completó AGENTS.md porque el README se lo mandaba, el consejo genérico le miente: le dice
  // que ese archivo no lleva una línea de la empresa. Lleva la suya, y hay que decirle a dónde va.
  const agents = adviceFor(['AGENTS.md'])
  assert.match(agents, /organization\/workspace\.md/)
  assert.match(agents, /antes de repetir con --force/, 'y cuándo moverlo, que es antes de perderlo')

  // Y las tres juntas llegan las tres: es el caso que dejaba a alguien sin su salida.
  const all = adviceFor([
    'planning/rules/system/process.md',
    'automatization/hooks/guard-verify.sh',
    'planning/PROTOCOL.md',
  ])
  for (const part of [/override explícito/, /configuración de tu runner/, /delivery\/project\.md/]) {
    assert.match(all, part)
  }
  assert.equal(adviceFor([]), '')

  // Y lo que se lee está en español entero: el consejo de las reglas decía «Las ruleFiles y decisiones
  // bajo system/», que es el nombre de una variable del motor metido en una frase. Se comprueba por la
  // forma y no por la palabra, porque lo que se cuela es siempre un identificador y nunca el mismo.
  const everything = adviceFor(['planning/rules/system/process.md', 'automatization/hooks/guard-verify.sh',
    'planning/PROTOCOL.md', 'AGENTS.md'])
  const camel = everything.match(/\b[a-z]+[A-Z][a-z]+\b/g) || []
  assert.deepEqual(camel, [], 'ningún identificador del motor en la prosa que lee una persona')
})

// `--check` mira y cuenta, y devuelve el código en vez de cortar el proceso, así que sus tres caminos
// se prueban sin montar nada. Antes vivían dentro del comando que sí muta y sólo se veían corriéndolo.
test('el preview de upgrade distingue sus tres respuestas', () => {
  const { previewUpgrade } = require('../../engine/cli/upgrade-report')
  const said = []
  const log = console.log
  console.log = (line) => said.push(String(line))
  try {
    // Al día y sin nada editado: no hay nada que resolver.
    assert.equal(previewUpgrade({ from: '1.0.0', to: '1.0.0', changed: [] }), 0)
    assert.ok(said.some((line) => /al día con el motor instalado/.test(line)))

    // Al día con algo editado: sale 1, porque hay algo que resolver antes de la próxima.
    said.length = 0
    assert.equal(previewUpgrade({ from: '1.0.0', to: '1.0.0', changed: ['AGENTS.md'] }), 1)
    assert.ok(said.some((line) => /editado localmente: AGENTS\.md/.test(line)))

    // Hacia adelante y hacia atrás dicen cosas distintas: volver no es «hay algo más nuevo».
    said.length = 0
    assert.equal(previewUpgrade({ from: '1.0.0', to: '2.0.0', changed: [] }), 1)
    assert.ok(said.some((line) => /hay una versión más nueva/.test(line)))

    said.length = 0
    assert.equal(previewUpgrade({ from: '2.0.0', to: '1.0.0', changed: [] }), 1)
    assert.ok(said.some((line) => /volvés a 1\.0\.0/.test(line)), 'y dice lo que se deja, no lo que se gana')
    assert.equal(said.some((line) => /hay una versión más nueva/.test(line)), false)
  } finally { console.log = log }
})

// El 048: la salida afirmaba un descarte que 0.67.0 dejó de hacer. Las aserciones que importan son las
// de **ausencia** —que la línea vieja ya no esté—, porque la regresión entró justo por ahí: la prueba
// del 044 comprobó que apareciera `= conservado` y nunca que desapareciera `− descartado`.
test('sin --force el informe no dice descartado, y dice que lo propio quedó intacto', () => {
  const base = tempRoot('cauce-informe-')
  const target = path.join(base, 'acme')
  assert.equal(run(['init', target, '--name', 'Acme', '--mode', 'sidecar']).status, 0)
  const guard = path.join(target, 'automatization', 'hooks', 'guard-verify.sh')
  fs.writeFileSync(guard, '#!/usr/bin/env bash\n# mío\n')

  const kept = run(['upgrade', target])
  assert.equal(kept.status, 0, kept.stderr)
  assert.equal(/descartado tu cambio/.test(kept.stdout), false,
    'no se descartó nada: afirmarlo es falso')
  assert.match(kept.stdout, /todo lo propio quedaron intactos/,
    'y es justo cuando hay que decirlo')

  const forced = run(['upgrade', target, '--force'])
  assert.equal(forced.status, 0, forced.stderr)
  assert.match(forced.stdout, /descartado tu cambio en automatization\/hooks\/guard-verify\.sh/,
    'con --force sí se descartó, y el rastro queda')
  assert.equal(/todo lo propio quedaron intactos/.test(forced.stdout), false)
})

// El 047: `upgrade` conservaba archivo por archivo lo editado y en la misma corrida borraba directorios
// retirados enteros, con lo que el proyecto hubiera puesto adentro.
test('una ruta retirada cuyo nombre el proyecto también usa no se borra sin --force', () => {
  const base = tempRoot('cauce-retirado-')
  const target = path.join(base, 'acme')
  assert.equal(run(['init', target, '--name', 'Acme', '--mode', 'sidecar']).status, 0)
  const own = path.join(target, 'automatization', 'workflows')
  fs.mkdirSync(own, { recursive: true })
  fs.writeFileSync(path.join(own, 'autobuild.js'), '// el loop propio del proyecto\n')

  const upgraded = run(['upgrade', target])
  assert.equal(upgraded.status, 0, upgraded.stderr)
  assert.equal(fs.existsSync(path.join(own, 'autobuild.js')), true, 'no se borra lo que no entregó')
  assert.match(upgraded.stdout, /automatization\/workflows: 1 archivo\(s\)/)
  assert.equal(/− retirado automatization\/workflows/.test(upgraded.stdout), false,
    'y no se afirma un retiro que no ocurrió')

  // Lo que sí es del toolkit sin ambigüedad se retira igual: el mecanismo no se apaga entero.
  const catalog = path.join(target, 'flows', 'system')
  fs.mkdirSync(catalog, { recursive: true })
  fs.writeFileSync(path.join(catalog, 'viejo.md'), '# copia vieja del catálogo\n')
  const other = run(['upgrade', target])
  assert.equal(fs.existsSync(catalog), false, 'flows/system no lleva contenido del proyecto')
  assert.match(other.stdout, /retirado flows\/system/)

  // Y con --force se limpia, que es la salida que la línea ofrece.
  const forced = run(['upgrade', target, '--force'])
  assert.equal(forced.status, 0, forced.stderr)
  assert.equal(fs.existsSync(own), false, '--force sí lo retira')
  assert.match(forced.stdout, /retirado automatization\/workflows/)
})

test('check cuenta las rutas retiradas que quedaron sin limpiar', () => {
  const base = tempRoot('cauce-restos-')
  const target = path.join(base, 'acme')
  assert.equal(run(['init', target, '--name', 'Acme', '--mode', 'sidecar']).status, 0)
  assert.equal(/ruta\(s\) retiradas/.test(run(['check', path.join(target, 'planning')]).stderr), false)

  fs.mkdirSync(path.join(target, 'automatization', 'workflows'), { recursive: true })
  fs.writeFileSync(path.join(target, 'automatization', 'workflows', 'propio.js'), '// mío\n')
  assert.equal(run(['upgrade', target]).status, 0)
  assert.match(run(['check', path.join(target, 'planning')]).stderr, /1 ruta\(s\) retiradas/)
})
