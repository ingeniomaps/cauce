'use strict'

// El gate que corre antes de un commit: qué versión del trabajo juzga, qué entorno recibe y qué no
// puede tocar mientras lo juzga.

const { tempRoot } = require('../support/environment')
const { blocked, git, initRepo, messageOf, DISARM } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { spawnSync } = require('node:child_process')
const { execute, guards } = require('../../engine/hooks/run')
const { fakeCommand } = require('../support/fakes')

test('la copia recibe la palanca que apaga la sincronización, y ya no la que desarma confirmaciones', () => {
  const root = tempRoot('ops-hook-ci-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  // El gate va en un archivo y no inline: tiene que quedar trackeado para que la copia lo materialice,
  // y anota fuera del árbol que se juzga para que las dos corridas escriban en el mismo lugar.
  const seen = path.join(tempRoot('ops-hook-ci-visto-'), 'visto.txt')
  fs.writeFileSync(path.join(root, 'gate.js'),
    `const d = ${JSON.stringify(DISARM)}\n`
    + `require('node:fs').appendFileSync(${JSON.stringify(seen)}, `
    + `'verify=' + (process.env.pnpm_config_verify_deps_before_run || 'vacio') `
    + `+ ' viejo=' + (process.env.npm_config_verify_deps_before_run || 'vacio') `
    + `+ ' desarmadas=' + Object.keys(d).filter((k) => process.env[k]).join(',') + '\\n')\n`)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node gate.js' } }))
  fs.writeFileSync(path.join(root, 'app.js'), 'module.exports = 1\n')
  fs.writeFileSync(path.join(root, 'planning', '.keep'), '')
  // Todo staged y nada suelto: es la única forma de que no haya copia, y cuesta decirlo porque un solo
  // archivo sin trackear ya la dispara — `git status` lo lista y la condición mira cualquier diferencia,
  // no sólo un cambio sin stagear.
  git(['add', '-A'], root)
  const commit = { cwd: root, tool_input: { command: 'git commit -m x' } }

  // Se despejan a mano para las dos mitades, porque lo que se mide es qué agrega el guard y no qué traía
  // el entorno. `CI` la exporta Actions: sin despejarla, la mitad de «no hay copia» pasaría en una laptop
  // y afirmaría en CI algo que ahí no es cierto. La otra la exporta el propio `verify` cuando esta suite
  // corre dentro de una copia, y sin despejarla la prueba frenaba todo commit con algo sin trackear
  // (caso 093).
  const ISOLATED = ['CI', 'npm_config_verify_deps_before_run', 'pnpm_config_verify_deps_before_run']
  const before = Object.fromEntries(ISOLATED.map((name) => [name, process.env[name]]))
  try {
    for (const name of ISOLATED) delete process.env[name]
    assert.doesNotThrow(() => execute('verify', commit))
    assert.match(fs.readFileSync(seen, 'utf8'), /^verify=vacio viejo=vacio desarmadas=$/m,
      'sin copia no se le cambia el entorno a nadie')

    // Y ahora sí hay copia, por lo más barato que la dispara.
    fs.writeFileSync(seen, '')
    fs.writeFileSync(path.join(root, 'suelto.txt'), 'no trackeado\n')
    assert.doesNotThrow(() => execute('verify', commit))
    const inCopy = fs.readFileSync(seen, 'utf8')
    // La segunda mitad es la aserción de ausencia que R29 pide para una quita: el nombre viejo no viaja.
    // Sin ella, exportar los dos a la vez pasaría, y lo que se quitó fue justamente el que no sirve.
    assert.match(inCopy, /^verify=false viejo=vacio/m,
      'la copia no sincroniza nada antes de correr el gate, y por el nombre que pnpm sí lee')
    assert.match(inCopy, /desarmadas=$/m,
      `y ninguna de éstas llega al gate:\n${Object.entries(DISARM)
        .map(([k, why]) => `  ${k}: ${why}`).join('\n')}`)
  } finally {
    for (const name of ISOLATED) {
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    }
  }
})

// La regresión del caso 070, medida como R29 pide que se mida una quita: por ausencia de daño. Poner
// `CI=true` en la copia no agregaba una conducta, **quitaba** una —la confirmación con la que pnpm frena
// antes de purgar— (el daño, en `engine/hooks/verify.js`); el gate igual termina en verde, así que nada
// lo dice.
//
// Se usa un `pnpm` de mentira porque el de verdad exige una instalación real, y lo que hay que fijar no es
// qué hace pnpm sino **qué le pedimos**: con la comprobación previa apagada no toca nada, y con cualquier
// otro valor empieza borrando.
//
// Pero el nombre por el que el falso pregunta no es libre, y ahí estuvo el agujero. Preguntaba por
// `npm_config_…`, que pnpm ignora, así que fabricaba un mecanismo inexistente y quedaba verde sobre una
// mitigación que nunca llegaba (caso 151). Pregunta por el mismo nombre que exporta `commitTree`, que es
// el que pnpm lee de verdad: un falso que preguntara por otro se queda verde haga lo que haga el motor.
test('un gate no puede purgar el node_modules del proyecto por el enlace', () => {
  const root = tempRoot('ops-hook-purga-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules/\n')
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node -e ""' } }))
  fs.writeFileSync(path.join(root, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n")
  fs.writeFileSync(path.join(root, 'app.js'), 'module.exports = 1\n')
  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true })
  fs.writeFileSync(path.join(root, 'node_modules', 'marca.txt'), 'el árbol del proyecto\n')
  git(['add', 'package.json', 'app.js', '.gitignore', 'pnpm-lock.yaml'], root)

  // El `pnpm` de mentira: reinstala —o sea, empieza borrando— salvo que se le haya apagado la
  // comprobación previa. Sigue el enlace, que es exactamente por donde ocurrió el daño.
  const fake = tempRoot('ops-hook-purga-bin-')
  fakeCommand(fake, 'pnpm', '#!/usr/bin/env bash\n'
    + 'if [ "${pnpm_config_verify_deps_before_run:-}" != "false" ]; then\n'
    + '  rm -f node_modules/marca.txt\n'
    + 'fi\n'
    + 'exit 0\n')

  // Árbol e índice difieren, que es cuando se materializa la copia y aparece el enlace.
  fs.writeFileSync(path.join(root, 'suelto.txt'), 'no trackeado\n')
  const before = process.env.PATH
  try {
    process.env.PATH = `${fake}${path.delimiter}${before}`
    assert.doesNotThrow(() => execute('verify', { cwd: root, tool_input: { command: 'git commit -m x' } }))
  } finally {
    process.env.PATH = before
  }

  // La aserción es de ausencia de daño: que el gate haya pasado no dice nada: en la regresión también
  // pasaba, y el árbol del proyecto ya no estaba.
  assert.equal(fs.existsSync(path.join(root, 'node_modules', 'marca.txt')), true,
    'el node_modules del proyecto sigue entero')
})

// La copia mide el índice, así que lo que un gate escriba en lo enlazado queda con la versión **staged**
// mientras el fuente en disco tiene otra — y nada lo dice. Medido con un `dist/` que pasaba de lo que el
// usuario editaba a lo que estaba en el índice (caso 069). Las dos mitades importan y por eso van
// juntas: dejar de enlazar la salida no vale nada si además se deja de enlazar la dependencia.
test('un gate no pisa lo que el usuario ya construyó, y sigue viendo sus dependencias', () => {
  const root = tempRoot('ops-hook-aislado-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'planning', '.keep'), '')
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  fs.writeFileSync(path.join(root, '.gitignore'), 'dist/\nnode_modules/\n')
  fs.writeFileSync(path.join(root, 'build.js'), 'const fs = require("node:fs")\n'
    + 'if (!fs.existsSync("node_modules/dep/marca.txt")) { console.error("falta la dependencia"); process.exit(1) }\n'
    + 'fs.mkdirSync("dist", { recursive: true })\n'
    + 'fs.copyFileSync("app.js", "dist/app.js")\n')
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'node build.js' } }))
  fs.writeFileSync(path.join(root, 'app.js'), 'VERSION = "staged"\n')
  fs.mkdirSync(path.join(root, 'node_modules', 'dep'), { recursive: true })
  fs.writeFileSync(path.join(root, 'node_modules', 'dep', 'marca.txt'), 'soy la dependencia\n')
  git(['add', '-A'], root)

  // El usuario sigue editando y ya había construido con lo suyo.
  fs.writeFileSync(path.join(root, 'app.js'), 'VERSION = "lo-que-estoy-editando"\n')
  fs.mkdirSync(path.join(root, 'dist'), { recursive: true })
  fs.copyFileSync(path.join(root, 'app.js'), path.join(root, 'dist', 'app.js'))

  // Que pase es la mitad que prueba que la dependencia sigue enlazada: sin ella el build sale en rojo.
  assert.doesNotThrow(() => execute('verify', { cwd: root, tool_input: { command: 'git commit -m x' } }),
    'la dependencia se enlaza igual, que es lo que el gate no puede fabricar')
  assert.equal(fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8').trim(),
    'VERSION = "lo-que-estoy-editando"', 'y la salida de build del usuario queda como estaba')
})

// Una suite en rojo y un gestor que se negó a arrancar el script tienen que llegar con mensajes distintos;
// el porqué está en `engine/hooks/verify.js`.
test('un gate que falla dice cuánto tardó y qué dijo la herramienta', () => {
  const EV = require('../../engine/core/evidence')
  const root = tempRoot('ops-hook-mudo-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    scripts: { test: 'node -e "console.error(\'ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY\');process.exit(1)"' },
  }))
  fs.writeFileSync(path.join(root, 'app.js'), 'module.exports = 1\n')
  git(['add', 'package.json', 'app.js'], root)
  const commit = { cwd: root, tool_input: { command: 'git commit -m x' } }

  blocked('verify', commit, /ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY/)
  blocked('verify', commit, /test \(exit 1, \d+\.\d s\)/)
  // Y el número va con el hecho, no con un veredicto: un lint puede fallar rápido y de verdad.
  blocked('verify', commit, /no alcanza para correr una suite/)
  assert.equal(typeof EV.runs(root).slice(-1)[0].ms, 'number', 'la duración queda en el registro')
})

// npm 12 cambió el eco del script: `npm notice run <paquete> <script>` y `npm notice run <comando>` en lugar de
// `> …`. Copiado del job `ci (current)` del 2026-12-07, con npm 12.2.3: el resumen se quedaba con el eco.
test('el resumen de un gate salta el eco de npm 12', () => {
  const root = tempRoot('ops-hook-npm12-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node gate.js' } }))
  fs.writeFileSync(path.join(root, 'app.js'), 'module.exports = 1\n')
  git(['add', 'package.json', 'app.js'], root)
  // El `npm` de mentira: lo único que se necesita de npm 12 es su eco, y en esta máquina corre otro npm.
  const fake = tempRoot('ops-hook-npm12-bin-')
  fakeCommand(fake, 'npm', '#!/usr/bin/env bash\n'
    + 'echo "npm notice run x@1.0.0 test" >&2\n'
    + 'echo "npm notice run node gate.js" >&2\n'
    + 'echo "ROTO_EN_EL_INDICE" >&2\n'
    + 'exit 1\n')
  const before = process.env.PATH
  try {
    process.env.PATH = `${fake}${path.delimiter}${before}`
    const commit = { cwd: root, tool_input: { command: 'git commit -m x' } }
    blocked('verify', commit, /test \(exit 1, [\d.]+ s\): ROTO_EN_EL_INDICE/)
  } finally {
    process.env.PATH = before
  }
})

// Un archivo marcado `assume-unchanged` o `skip-worktree` no aparece en `git status`, así que el árbol
// parecía igual al índice y el gate corría sobre una versión que el commit no lleva (caso 648).
test('verify juzga el índice aunque git esconda la diferencia con el árbol', async (t) => {
  for (const flag of ['--assume-unchanged', '--skip-worktree']) {
    await t.test(flag, () => {
      const root = tempRoot('ops-hook-hidden-')
      initRepo(root)
      fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
      fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
      fs.writeFileSync(path.join(root, 'gate.js'),
        'if (require("./app.js") !== 1) { console.error("ROTO_EN_EL_INDICE"); process.exit(1) }\n')
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node gate.js' } }))
      fs.writeFileSync(path.join(root, 'app.js'), 'module.exports = 2\n')
      fs.writeFileSync(path.join(root, 'planning', '.keep'), '')
      // Como en una instancia: sin esto el registro de la corrida queda sin trackear y dispara la copia solo.
      fs.writeFileSync(path.join(root, '.gitignore'), 'planning/.verify-log\n')
      git(['add', '.gitignore', 'gate.js', 'package.json', 'app.js', 'ops.config.json', 'planning/.keep'], root)
      git(['update-index', flag, 'app.js'], root)
      const commit = { cwd: root, tool_input: { command: 'git commit -m x' } }

      // Mientras el árbol coincide con el índice la marca sola no cambia nada: el gate ve el 2 y frena.
      blocked('verify', commit, /ROTO_EN_EL_INDICE/)
      // El arreglo queda sólo en el árbol, donde git no lo muestra: el commit sigue llevando el 2.
      fs.writeFileSync(path.join(root, 'app.js'), 'module.exports = 1\n')
      const listed = spawnSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' }).stdout
      assert.deepEqual(listed.split('\n').filter((line) => line && line[1] !== ' '), [],
        'git no lista la diferencia')
      blocked('verify', commit, /ROTO_EN_EL_INDICE/)
      blocked('verify', commit, /git no te lo muestra en `status`: app\.js /)
    })
  }
})

// La otra mitad del 648: la marca sola no es una diferencia. Un archivo escondido que coincide con el
// índice, o un `skip-worktree` que no está en disco —un checkout parcial—, deja el gate en el árbol.
test('una marca que no esconde ninguna diferencia no dispara la copia', () => {
  const root = tempRoot('ops-hook-hidden-same-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  const seen = path.join(tempRoot('ops-hook-hidden-seen-'), 'where.txt')
  fs.writeFileSync(path.join(root, 'gate.js'),
    `require('node:fs').writeFileSync(${JSON.stringify(seen)}, process.cwd())\n`)
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node gate.js' } }))
  fs.writeFileSync(path.join(root, 'same.js'), 'module.exports = 1\n')
  fs.writeFileSync(path.join(root, 'absent.js'), 'module.exports = 1\n')
  fs.writeFileSync(path.join(root, 'planning', '.keep'), '')
  fs.writeFileSync(path.join(root, '.gitignore'), 'planning/.verify-log\n')
  // Un enlace marcado tampoco: `hash-object` lo seguiría y daría siempre distinto.
  fs.symlinkSync('same.js', path.join(root, 'link.js'))
  git(['add', '.gitignore', 'gate.js', 'package.json', 'same.js', 'absent.js', 'link.js', 'ops.config.json',
    'planning/.keep'], root)
  git(['update-index', '--assume-unchanged', 'same.js', 'link.js'], root)
  git(['update-index', '--skip-worktree', 'absent.js'], root)
  fs.rmSync(path.join(root, 'absent.js'))
  const commit = { cwd: root, tool_input: { command: 'git commit -m x' } }

  assert.doesNotThrow(() => execute('verify', commit))
  assert.equal(fs.realpathSync(fs.readFileSync(seen, 'utf8')), fs.realpathSync(root), 'el gate corrió en el árbol')
})

// Qué cita el bloqueo cuando el reporte trae pruebas verdes y rojas, en cada formato comprobado (caso 094).
test('el bloqueo de verify cita la prueba que falló, no una verde que dice error', () => {
  const root = tempRoot('ops-hook-cita-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  fs.writeFileSync(path.join(root, 'alta.test.js'), "const test = require('node:test')\n"
    + "const assert = require('node:assert')\n"
    + "test('el error de validación se informa', () => assert.ok(true))\n"
    + "test('el alta guarda el cliente', () => assert.equal(1, 2))\n")
  const commit = { cwd: root, tool_input: { command: 'git commit -m x' } }
  const cites = (script, expected) => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: script } }))
    git(['add', 'package.json', 'alta.test.js'], root)
    const cited = messageOf('verify', commit).split('\n')[0]
    assert.match(cited, expected)
    assert.doesNotMatch(cited, /✔|: ok \d|--- PASS| PASSED/, 'no cita una prueba en verde')
  }
  const prints = (...lines) => `node -e "${lines.map((line) => `console.log('${line}')`).join(';')};process.exit(1)"`

  cites('node --test', /✖ el alta guarda el cliente/)
  cites('node --test --test-reporter=tap', /not ok 2 - el alta guarda el cliente/)
  // La salida de `go test -v`, copiada de una corrida real con go 1.26, la escribe un script: la suite no
  // puede suponer que go esté instalado. La primera línea no tiene marca y dice «Error», así que es la
  // marca de fallo lo que evita citarla.
  cites(prints('=== RUN   TestElErrorSeInforma', '--- PASS: TestElErrorSeInforma (0.00s)',
    '=== RUN   TestElAltaGuarda', '    a_test.go:4: no', '--- FAIL: TestElAltaGuarda (0.00s)', 'FAIL'),
  /--- FAIL: TestElAltaGuarda/)
  // Jest, vitest, mocha y pytest, copiados de corridas reales entubadas —las versiones, en `shell.js`—. La
  // primera línea de cada uno es la que se citaba antes: el archivo, el resumen o la verde.
  cites(prints('FAIL ./alta.test.js', '  ● el alta guarda el cliente', '    expect(received).toBe(expected)'),
    /● el alta guarda el cliente/)
  cites(prints(' ❯ alta.test.mjs (2 tests | 1 failed) 7ms', '   × el alta guarda el cliente 4ms'),
    /× el alta guarda el cliente/)
  cites(prints('  ✔ el error de validación se informa al usuario', '  1) el alta guarda el cliente', '  1 failing'),
    /1\) el alta guarda el cliente/)
  cites(prints('test_alta.py::test_el_error_de_validacion_se_informa PASSED [ 50%]',
    'test_alta.py::test_el_alta_guarda_el_cliente FAILED [100%]', '=== FAILURES ===',
    'FAILED test_alta.py::test_el_alta_guarda_el_cliente - assert 1 == 2'), /FAILED test_alta\.py::test_el_alta/)
  // Sin marca de fallo sigue la búsqueda por palabra, que ya no puede quedarse con una verde.
  cites(prints('✔ el error se informa', 'Error: cannot connect'), /Error: cannot connect/)
  cites(prints('test_a.py::test_el_error_se_informa PASSED [ 50%]', 'ERROR: file not found'), /ERROR: file not found/)
})

test('el contraste de evidencia separa lo que existe de lo que no se puede buscar', () => {
  const EV = require('../../engine/core/evidence')
  const root = tempRoot('ops-hook-contraste-')
  fs.mkdirSync(path.join(root, 'api'), { recursive: true })
  fs.writeFileSync(path.join(root, 'api', 'alta_test.go'), 'func TestAltaResponde201(t *testing.T) {}\n')
  const roots = [path.join(root, 'api')]

  const verdictsOf = (tests) => EV.contrast(tests, roots).map((trace) => trace.verdict)
  assert.deepEqual(verdictsOf('C1 → TestAltaResponde201'), ['encontrado'])
  // La prueba inventada es lo que este contraste existe para atrapar.
  assert.deepEqual(verdictsOf('C1 → TestQueNoExiste'), ['ausente'])
  // Y la descrita en prosa no se da por ausente: el molde admite «nombre de prueba o comando», así que
  // confundir «no lo encontré» con «no existe» convertiría la forma documentada en un error.
  assert.deepEqual(verdictsOf('C1 → prueba de alta de cliente'), ['inbuscable'])
  assert.deepEqual(verdictsOf('n/a — no hay superficie ejecutable'), [])
  // El tercer veredicto, con su razón en `core/evidence.js`: acá se ejerce la lista vacía de raíces.
  assert.deepEqual(EV.contrast('C1 → TestAltaResponde201', []).map((t) => t.verdict), ['inbuscable'])
})

// La fuga que el caso 045 nombra: `verify` corría los gates con `GIT_DIR` del repositorio real, así que
// un gate que escribe con git —la suite de un proyecto levantando repos de prueba, típicamente— escribía
// en el repositorio que el guard estaba juzgando. Se mide por el efecto y no por el entorno: lo que
// importa no es qué variable se exporta sino que el repo de verdad no gane nada.
test('verify no deja que un gate escriba en el repositorio que juzga', () => {
  const root = tempRoot('ops-hook-fuga-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    scripts: { test: 'git commit --allow-empty -m fuga-desde-el-gate || true' },
  }))
  fs.writeFileSync(path.join(root, 'app.js'), 'module.exports = true\n')
  git(['add', 'package.json', 'app.js'], root)
  // Sin esto el árbol está limpio, `commitTree` no materializa nada y la fuga no se puede ejercer.
  fs.writeFileSync(path.join(root, 'sucio.txt'), 'algo sin stagear\n')

  // El caso enumera tres daños y el commit es sólo uno: también aparecieron archivos trackeados que
  // nadie agregó, y un `git add` sin commit no toca el log. Se compara el estado entero contra el de
  // antes en vez de enumerar lo esperado: enumerar deja pasar lo que uno no pensó en escribir.
  // Se descuenta `planning/`: es donde `verify` deja su propio registro de gates, que sí es una
  // escritura suya y esperada. Todo lo demás tiene que quedar idéntico.
  const worktreeState = () => spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' })
    .stdout.split('\n').filter((line) => !/planning\//.test(line)).join('\n')
  const before = worktreeState()

  assert.doesNotThrow(() => execute('verify', { cwd: root, tool_input: { command: 'git commit -m x' } }))

  const log = spawnSync('git', ['log', '--oneline'], { cwd: root, encoding: 'utf8' }).stdout
  assert.equal(/fuga-desde-el-gate/.test(log), false, 'el gate commiteó en el repositorio de verdad')
  assert.equal(worktreeState(), before, 'el índice o el árbol del repositorio de verdad cambiaron durante el gate')
  const config = spawnSync('git', ['config', '--local', '--get', 'core.worktree'],
    { cwd: root, encoding: 'utf8' }).stdout.trim()
  assert.equal(config, '', 'el repositorio quedó apuntando a un árbol que ya no existe')
})

// Los layouts de los casos 187 y 192, uno por repositorio. `prior` va commiteado antes, así que cuenta como
// trackeado y no como parte de lo que se juzga.
test('el guard de sqlc reconoce la consulta y el generado donde el proyecto los puso', async (t) => {
  const scenarios = [
    { name: 'monorepo con el generado fuera de sqlc/', prior: ['api/sqlc.yaml'],
      staged: ['api/db/queries/x.sql', 'api/internal/platform/pgdb/x.sql.go'], blocks: false },
    // `backend/` y no `api/`: así esta tabla no depende de cómo el guard de OpenAPI lee esa carpeta.
    { name: 'monorepo sin generado', staged: ['backend/sqlc.yaml', 'backend/db/queries/x.sql'],
      blocks: true },
    { name: 'out en internal/platform/pgdb', prior: ['sqlc.yml'],
      staged: ['db/queries/x.sql', 'internal/platform/pgdb/x.sql.go', 'internal/platform/pgdb/models.go'],
      blocks: false },
    { name: 'config en json y consulta anidada', prior: ['sqlc.json'], staged: ['db/queries/sub/x.sql'],
      blocks: true },
    { name: 'commit desde un subdirectorio', prior: ['sqlc.yaml'], staged: ['db/queries/x.sql'],
      from: 'db', blocks: true },
    { name: 'queries/ sin sqlc', staged: ['queries/x.sql'], blocks: false },
    { name: 'db/queries/ sin sqlc', staged: ['db/queries/x.sql'], blocks: false },
  ]
  for (const scenario of scenarios) await t.test(scenario.name, () => {
    const root = tempRoot('ops-hook-sqlc-')
    initRepo(root)
    const stage = (files) => {
      for (const file of files) {
        fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), '-- x\n')
      }
      git(['add', ...files], root)
    }
    if (scenario.prior) {
      stage(scenario.prior)
      git(['commit', '-qm', 'previo'], root)
    }
    stage(scenario.staged)
    const input = { cwd: path.join(root, scenario.from || '.'), tool_input: { command: 'git commit -m x' } }
    if (!scenario.blocks) {
      assert.doesNotThrow(() => execute('verify', input))
      return
    }
    // «Ejecutá el generador» a quien ya lo ejecutó no tiene cómo desbloquear: el mensaje dice qué buscó.
    const message = messageOf('verify', input)
    assert.match(message, /consulta SQL fuente/)
    assert.match(message, /\*\.sql\.go/)
    assert.doesNotMatch(message, /Ejecuta el generador\./)
  })
})

// Caso 197. Una carpeta `api/` no hace de un `.yaml` una especificación: lo hace declarar `openapi:` o
// `swagger:`, o ser un fragmento de una carpeta que tiene una. `prior` va commiteado antes.
test('el guard de OpenAPI dispara con una especificación, no con cualquier yaml de su carpeta', async (t) => {
  const SPEC = 'openapi: 3.0.0\ninfo:\n  title: x\n'
  const scenarios = [
    { name: 'la raíz de una especificación', staged: { 'api/openapi.yaml': SPEC }, blocks: true },
    { name: 'swagger 2 en la raíz del repo', staged: { 'swagger.yaml': 'swagger: "2.0"\n' }, blocks: true },
    { name: 'la config de sqlc bajo api/', staged: { 'api/sqlc.yaml': 'version: "2"\n' }, blocks: false },
    { name: 'un compose bajo api/', staged: { 'api/docker-compose.yml': 'services: {}\n' }, blocks: false },
    { name: 'un fixture bajo spec/', staged: { 'spec/fixtures/config.yaml': 'a: 1\n' }, blocks: false },
    { name: 'un fragmento de una especificación partida', prior: { 'api/openapi.yaml': SPEC },
      staged: { 'api/paths/users.yaml': 'get:\n  summary: x\n' }, blocks: true },
    { name: 'el fragmento, commiteado desde un subdirectorio', prior: { 'api/openapi.yaml': SPEC },
      staged: { 'api/paths/users.yaml': 'get:\n  summary: x\n' }, from: 'api/paths', blocks: true },
    { name: 'borrar la especificación', prior: { 'api/openapi.yaml': SPEC }, deleted: ['api/openapi.yaml'],
      blocks: true },
    { name: 'borrar la config de sqlc', prior: { 'api/sqlc.yaml': 'version: "2"\n' }, deleted: ['api/sqlc.yaml'],
      blocks: false },
    { name: 'la especificación ya regenerada',
      staged: { 'api/openapi.yaml': SPEC, 'client_generated.go': 'package c\n' }, blocks: false },
  ]
  for (const scenario of scenarios) await t.test(scenario.name, () => {
    const root = tempRoot('ops-hook-openapi-')
    initRepo(root)
    const stage = (files) => {
      for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), text)
      }
      git(['add', ...Object.keys(files)], root)
    }
    if (scenario.prior) {
      stage(scenario.prior)
      git(['commit', '-qm', 'prior'], root)
    }
    stage(scenario.staged || {})
    if (scenario.deleted) git(['rm', '-q', ...scenario.deleted], root)
    const input = { cwd: path.join(root, scenario.from || '.'), tool_input: { command: 'git commit -m x' } }
    if (scenario.blocks) blocked('verify', input, /OpenAPI\/Swagger/)
    else assert.doesNotThrow(() => execute('verify', input))
  })
})

// Lo que la persona pidió en el chat, visto por los guards (caso 098). El registro lo escribe el hook de
// mensaje y lo lee cada guard con la sesión y el mensaje de la llamada. Cada prueba abre una sesión propia
// para no leer el registro de otra, y saca `CI` del entorno: en la puerta está puesta, y ahí no hay persona.
let sessions = 0

// Salida real de `node --test` 24 con tres rojas, una dentro de un grupo, recortada (2026-12-23).
const NODE_THREE_RED = ['✖ uno (0.9ms)', '✖ dos (0.1ms)', '✔ tres (0.1ms)', '▶ grupo', '  ✖ cuatro (85.7ms)',
  '✖ grupo (86.0ms)', 'ℹ tests 4', 'ℹ pass 1', 'ℹ fail 3', '✖ failing tests:', 'test at a.test.js:2:1', '✖ uno (0.9ms)',
  'test at a.test.js:3:1', '✖ dos (0.1ms)', 'test at a.test.js:5:28', '✖ cuatro (85.7ms)'].join('\n')

test('el freno dice cuántas pruebas quedaron en rojo, no sólo la primera', () => {
  const { failure } = require('../../engine/hooks/verify')
  const at = (output) => failure('test', { status: 1, ms: 10, output }).line
  assert.equal(at(NODE_THREE_RED), '✖ uno (0.9ms) (y 2 más en rojo)')
  assert.equal(at('✖ uno (0.9ms)\nℹ fail 1'), '✖ uno (0.9ms)', 'con una sola no agrega nada')
  assert.equal(at('FAILED a.py::uno\nFAILED a.py::dos\nFAILED a.py::uno'), 'FAILED a.py::uno (y 1 más en rojo)',
    'sin resumen del runner cuenta las distintas')
  assert.equal(at('✔ a\nℹ fail 0\n✖ b\n✖ c\nℹ fail 2'), '✖ b (y 1 más en rojo)', 'dos suites seguidas se suman')
  assert.equal(at('--- FAIL: TestX\n--- FAIL: TestX/sub'), '--- FAIL: TestX', 'el subtest de go no es otra roja')
  assert.equal(at('1) hace x\n1) grupo\n2) hace y'), '1) hace x (y 1 más en rojo)', 'mocha repite el número')
})

// Recortada de una salida real de `node --test` 24, en spec y en TAP, con `test()` padres de `t.test()` rojos
// (2026-12-23): cinco hojas rojas y `fail 7`. El spec trae además una salida TAP pegada en un mensaje.
const NESTED_SPEC = ['✖ uno (0.9ms)', '  ✖ hijo (6.5ms)', '✖ padre (6.9ms)', '  ✖ a (0.1ms)', '  ✖ b (0.2ms)',
  '✖ padre2 (0.7ms)', 'ℹ fail 7', '✖ failing tests:', 'test at n.test.js:2:1', '✖ uno (0.9ms)',
  'test at n.test.js:3:33', '✖ hijo (6.5ms)', "failureType: 'x'", 'test at n.test.js:4:28', '✖ cuatro (0.3ms)',
  'test at n.test.js:5:34', '✖ a (0.1ms)', 'test at n.test.js:5:73', '✖ b (0.2ms)'].join('\n')
const NESTED_TAP = ['TAP version 13', 'not ok 1 - uno', "  failureType: 'testCodeFailure'", '    not ok 1 - hijo',
  "      failureType: 'testCodeFailure'", 'not ok 2 - padre', "  failureType: 'subtestsFailed'",
  '    not ok 1 - cuatro', "      failureType: 'testCodeFailure'", 'not ok 3 - grupo',
  "  failureType: 'subtestsFailed'", '    not ok 1 - a', "      failureType: 'testCodeFailure'", '    not ok 2 - b',
  "      failureType: 'testCodeFailure'",
  'not ok 4 - padre2', "  failureType: 'subtestsFailed'", '# fail 7'].join('\n')

test('el conteo del freno cuenta hojas: el padre de un t.test() rojo no es otra roja', () => {
  const { failure } = require('../../engine/hooks/verify')
  const at = (output) => failure('test', { status: 1, ms: 10, output }).line
  assert.equal(at(NESTED_SPEC), '✖ uno (0.9ms) (y 4 más en rojo)')
  assert.equal(at(NESTED_TAP), 'not ok 1 - uno (y 4 más en rojo)')
  assert.equal(at("✖ a\nfailureType: 'x',\nfailureType: 'y',"), '✖ a', 'sin cabecera no es TAP')
})
