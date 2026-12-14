'use strict'

// La puerta de entrada del CLI: cómo parsea sus argumentos, qué banderas rechaza y cuándo se niega a
// correr. Es `engine/cli/ops.js`, el despacho, antes de que ningún comando haga trabajo.
//
// Las familias que despacha viven aparte —`instance`, `planning` y `wiring`, cada una con su archivo—,
// y todas comparten el mismo arnés: el CLI en un proceso aparte, contra una instancia de verdad.

const { MIN_ROLES, tempRoot, run, linkEngine } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Una bandera antes del último posicional se comía su lugar: `agents list --json` tomaba `--json`
// como la raíz y devolvía `[]` sin error. Quien lo consumía —un agente, en el caso que lo destapó—
// no tenía forma de distinguir "no hay cargos" de "me contestaste con nada".
test('una bandera no ocupa el lugar de un argumento', () => {
  const repo = path.resolve(__dirname, '..', '..')
  const withRoot = run(['agents', 'list', repo, '--json'])
  const withoutRoot = run(['agents', 'list', '--json'], repo)
  assert.equal(withRoot.status, 0, withRoot.stderr)
  assert.ok(JSON.parse(withRoot.stdout).length >= MIN_ROLES, 'con raíz explícita antes de la bandera')
  assert.ok(JSON.parse(withoutRoot.stdout).length >= MIN_ROLES, 'y con la bandera sola')
})

// `upgrade` e `install` son para una empresa: reemplazan lo que el toolkit mantiene por lo que el
// toolkit trae. Corridos acá se llevarían puestos los archivos de la raíz —`AGENTS.md` entre ellos,
// donde vive esta misma regla—, y el catálogo se duplicaría en punteros a sí mismo. `fork` ya se
// negaba; estos dos entraban y hacían el daño en silencio.
test('los comandos de una instancia se niegan a correr contra el toolkit', () => {
  const root = tempRoot('cauce-toolkit-')
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ mode: 'toolkit' }))

  const upgraded = run(['upgrade', root])
  assert.equal(upgraded.status, 2)
  assert.match(upgraded.stderr, /es el toolkit/)

  const installed = run(['automation', 'install', root, 'claude'])
  assert.equal(installed.status, 2)
  assert.match(installed.stderr, /se fabrica Cauce/)

  // Y una instancia de verdad sigue pudiendo: la negativa mira el modo, no el comando.
  const demo = path.join(root, 'demo-ops')
  assert.equal(run(['init', demo, '--name', 'Demo', '--mode', 'sidecar']).status, 0)
  linkEngine(demo)
  assert.equal(run(['automation', 'install', demo, 'claude']).status, 0)
})

// Misma distinción que en los guards, un nivel más arriba: `mode()` devolvía '' ante una
// configuración rota, así que `upgrade` no reconocía el modo `toolkit` y seguía adelante — sobre el
// repo donde vive la regla que se lo prohíbe. Ausente sigue siendo ausente y da el error de siempre.
test('una configuración ilegible detiene el comando en vez de pasar por desconocida', () => {
  const root = tempRoot('cauce-config-')
  fs.mkdirSync(path.join(root, 'planning'))
  const config = path.join(root, 'ops.config.json')

  fs.writeFileSync(config, '{"project":"x",,"mode":"toolkit"}')
  for (const args of [['upgrade', root], ['automation', 'install', root, 'claude']]) {
    const result = run(args)
    assert.notEqual(result.status, 0, `${args[0]} siguió con la configuración rota`)
    assert.match(result.stderr, /ops\.config\.json no se puede leer/)
  }

  fs.rmSync(config)
  assert.match(run(['upgrade', root]).stderr, /falta ops\.config\.json/, 'ausente no es ilegible')
})

// Una bandera con un typo se ignoraba (el ejemplo, en `FLAGS`). Es la misma familia que el bug ya
// documentado en `parse()` (engine/cli/args.js) —`--json` tomado como raíz—: ahí se arreglaron los posicionales y no
// las banderas. Y `--help` sólo valía como primer argumento.
test('el CLI rechaza una bandera que no existe en vez de ignorarla', () => {
  const planning = path.resolve(__dirname, '..', '..', 'template', 'planning')

  const typo = run(['check', planning, '--jsonn'])
  assert.equal(typo.status, 2)
  assert.match(typo.stderr, /bandera desconocida --jsonn/)
  assert.match(typo.stderr, /Acepta: --json/, 'y dice cuáles sí valen')

  // Una bandera real pero de otro comando tampoco pasa.
  assert.equal(run(['check', planning, '--force']).status, 2)
  assert.match(run(['archive', planning, '001', '--json']).stderr, /No acepta banderas/)

  // Lo que sí existe sigue funcionando, incluidas las banderas que consumen su valor.
  assert.equal(run(['check', planning, '--json']).status, 0)
  assert.equal(run(['tree', planning, '--json', '--no-color']).status, 0)

  // Y `--help` explica el comando en vez de ejecutarlo contra el directorio actual.
  const help = run(['check', '--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /^Uso:/)

  assert.equal(run(['inventado']).status, 2, 'un comando desconocido sigue fallando')
})

// Por qué estos cuatro nombres y no otros está junto a `accepted` (engine/cli/args.js). Acá se fija lo
// que el usuario ve: cualquiera de ellos falla como comando desconocido, con y sin banderas, en vez de
// salir en silencio con 0 o morir con un TypeError. Se recorren los cuatro porque cada uno rompía por
// un camino distinto según tuviera o no `.includes`.
test('un nombre heredado de Object.prototype no es un comando', () => {
  for (const inherited of ['constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
    const without = run([inherited])
    assert.equal(without.status, 2, `${inherited} sin banderas tiene que fallar, no salir en silencio`)
    assert.match(without.stderr, new RegExp(`Comando desconocido: ${inherited}`))

    // Con una bandera se recorría `FLAGS[command].includes`, que acá no existe.
    const withIt = run([inherited, '--json'])
    assert.equal(withIt.status, 2, `${inherited} con bandera tiene que fallar por desconocido`)
    assert.doesNotMatch(withIt.stderr, /is not a function/, 'y no reventar leyendo el método heredado')
  }
})

// `-h` se anunciaba en el uso y no llegaba a ninguna bandera: `parse` sólo reconoce lo que empieza con
// `--`, así que caía de posicional y `ops check -h` lo tomaba por la raíz del planning —«no existe el
// planning en …/-h»— y encima salía con 0. Pedir ayuda y recibir un error sobre un directorio inventado
// es la peor forma de contestar, porque parece que el comando corrió.
test('-h pide el uso en vez de hacerse pasar por un argumento', () => {
  const short = run(['check', '-h'])
  assert.equal(short.status, 0)
  assert.match(short.stdout, /^Uso:/)
  assert.doesNotMatch(short.stderr, /-h/, 'no queda como ruta ni como bandera desconocida')

  // Y vale solo, igual que `--help`.
  assert.match(run(['-h']).stdout, /^Uso:/)

  const { parse } = require('../../engine/cli/args')
  assert.equal(parse(['check', '-h']).has('--help'), true, 'se normaliza a una sola grafía')
  assert.deepEqual(parse(['check', '-h']).positional, ['check'])
  assert.deepEqual(parse(['check', '-h']).unknown('check'), [], 'y no cuenta como bandera del comando')

  // `unknown` es la otra puerta que consultaba `FLAGS[command]`: el CLI la llama con un comando ya
  // validado, pero el módulo se exporta y se prueba solo, así que tiene que contestar por sí misma.
  assert.deepEqual(parse(['--json']).unknown('constructor'), ['--json'], 'un heredado no acepta nada')
})

// La línea de comandos se leía de `process.argv` en veinticinco puntos, así que nada de esto se podía
// comprobar sin levantar un proceso y `evaluationBench` sacaba `--force` de una variable global en vez
// de recibirlo. Ahora se parsea una vez al entrar y esto es una función pura.
test('la línea de comandos se parsea una vez y se puede probar sin proceso', () => {
  const { parse } = require('../../engine/cli/args')

  const simple = parse(['check', 'planning', '--json'])
  assert.deepEqual(simple.positional, ['check', 'planning'])
  assert.equal(simple.has('--json'), true)
  assert.equal(simple.has('--force'), false)

  // Una bandera con valor se lleva el argumento siguiente: no es un posicional.
  const withValue = parse(['init', 'destino', '--name', 'Demo', '--mode', 'sidecar'])
  assert.deepEqual(withValue.positional, ['init', 'destino'], 'el valor no se cuela como posicional')
  assert.equal(withValue.value('--name'), 'Demo')
  assert.equal(withValue.value('--mode'), 'sidecar')
  assert.equal(withValue.value('--fixture', 'por defecto'), 'por defecto', 'ausente cae al fallback')

  // Y una sin valor declarado no se lleva nada: el caso de `--bench` queda de posicional.
  const bench = parse(['evaluate', 'qa-engineer', '--bench', '01-caso'])
  assert.deepEqual(bench.positional, ['evaluate', 'qa-engineer', '01-caso'])
  assert.equal(bench.has('--bench'), true)

  assert.deepEqual(parse(['check', '--jsonn']).unknown('check'), ['--jsonn'])
  assert.deepEqual(parse(['check', '--json']).unknown('check'), [])
  assert.deepEqual(parse(['archive', 'planning', '001']).unknown('archive'), [])
})

// Caso 710.
test('una bandera con valor sin valor, vacía o seguida de otra bandera falta, salvo las declaradas', () => {
  const { parse, VALUED_FLAGS, OPTIONAL_VALUE } = require('../../engine/cli/args')
  for (const flag of OPTIONAL_VALUE) assert.ok(VALUED_FLAGS.has(flag), `${flag} no es una bandera con valor`)
  for (const flag of VALUED_FLAGS) {
    for (const argv of [['x', flag], ['x', flag, ''], ['x', flag, '--json']]) {
      assert.deepEqual(parse(argv).missing(), OPTIONAL_VALUE.has(flag) ? [] : [flag], JSON.stringify(argv))
    }
    assert.deepEqual(parse(['x', flag, 'v']).missing(), [], `${flag} con valor no falta`)
  }
  const next = parse(['governed', 'planning', '--service', '--json', '.env.production'])
  assert.equal(next.has('--json'), true, 'la bandera que sigue es una bandera, no el valor')
  assert.deepEqual(next.positional, ['governed', 'planning', '.env.production'])
  const record = parse(['evaluate', 'x', '--record', '--json'])
  assert.equal(record.has('--json'), true)
  assert.equal(record.value('--record'), '')
  assert.deepEqual(record.missing(), [], 'y no falta')

  const refused = run(['governed', 'planning', '--service', '--json', '.env.production'])
  assert.equal(refused.status, 2)
  assert.equal(refused.stderr.trim(), 'governed: --service necesita un valor.')
  assert.equal(refused.stdout, '', 'ni la lectura inventada ni la salida en texto')
})

// `implicitTarget` ya sabe que una carpeta llamada `ops` o terminada en `-ops` **es** la instancia, y
// resuelve `.` para ella. El modo, en cambio, se decidía por la presencia del argumento: en el mismo
// directorio, `init` daba sidecar e `init .` daba embedded. No es cosmético — en embedded la raíz del
// workspace pasa a ser la carpeta ops misma, así que los repos hermanos dejan de reconocerse y el
// wiring del runner se escribe adentro en vez de al lado, donde el dev abre su herramienta.
test('init e init . eligen el mismo modo en el mismo directorio', () => {
  const base = tempRoot('cauce-punto-')
  const mode = (label, args) => {
    const dir = path.join(base, label, 'acme-ops')
    fs.mkdirSync(dir, { recursive: true })
    const result = run(['init', ...args, '--no-install'], dir)
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(fs.readFileSync(path.join(dir, 'ops.config.json'), 'utf8'))
  }
  const implicit = mode('sin-punto', [])
  const explicit = mode('con-punto', ['.'])
  assert.equal(implicit.mode, 'sidecar')
  assert.equal(explicit.mode, implicit.mode, 'escribir el punto no cambia el modo')
  assert.equal(explicit.workspaceRoots[0].path, implicit.workspaceRoots[0].path)

  // Y el caso embebido sigue disponible donde el README lo documenta: pedido explícito.
  const forced = mode('forzado', ['.', '--mode', 'embedded'])
  assert.equal(forced.mode, 'embedded')

  // Una carpeta que no nombra al toolkit sigue siendo embedded por defecto, igual que antes.
  const dir = path.join(base, 'apps', 'web')
  fs.mkdirSync(dir, { recursive: true })
  assert.equal(run(['init', dir, '--name', 'Web', '--no-install']).status, 0)
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'ops.config.json'), 'utf8')).mode, 'embedded')
})
