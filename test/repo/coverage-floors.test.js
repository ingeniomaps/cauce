'use strict'

// Sujeto: `test/tools/coverage-files.js`, la herramienta que juzga el piso de cobertura de cada archivo.
// Acá se mide qué hace con la **distancia** entre un piso y lo que el archivo mide: un piso muy por
// debajo de lo real deja pasar la pérdida de pruebas enteras y la puerta sigue en verde, que es
// exactamente lo que la puerta existía para evitar (caso 129).
//
// Nada de esto corre la suite ni mide cobertura de verdad. El lcov se arma acá dándole a cada archivo
// **exactamente su piso**, así que la única diferencia entre una corrida y otra es el número que mueve
// el caso. Medir de verdad costaría noventa segundos por caso y traería la varianza de V8 adentro de la
// aserción, que es lo contrario de lo que una prueba de esta regla necesita.
//
// Los cinco casos del final son las conductas que la herramienta ya tenía cuando el 129 le puso su
// primera prueba, y que esa prueba no aserciaba: se podían silenciar las cuatro con la suite en verde
// (caso 130). La razón no era el olvido de un caso suelto sino la forma de este arnés —cada archivo mide
// exactamente su piso, así que ninguna de esas situaciones ocurre por construcción—, y por eso `corrida`
// tiene dos mitades: `cambiar` mueve el piso después de escribir el lcov, y `medir` mueve lo medido antes.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { tempRoot, discard } = require('../support/environment')
const { fakeCommand } = require('../support/fakes')

const ROOT = path.resolve(__dirname, '..', '..')
const TOOL = path.join(ROOT, 'test', 'tools', 'coverage-files.js')
const REAL = path.join(ROOT, 'test', 'tools', 'coverage-baseline.json')

const floors = () => JSON.parse(fs.readFileSync(REAL, 'utf8'))

// Un lcov que hace medir a cada archivo su propio piso. Con cien como denominador el porcentaje sale
// exacto —`Math.floor(hit / 100 * 100)`—, así que no hay redondeo que confunda un caso con otro.
function lcovOf(recordFile) {
  const record = (file, metrics) => `SF:${file}\nLF:100\nLH:${metrics.lines}\n`
    + `BRF:100\nBRH:${metrics.branches}\nFNF:100\nFNH:${metrics.functions}\nend_of_record\n`
  return Object.entries(recordFile).map(([file, metrics]) => record(file, metrics)).join('')
}

// `cambiar` toca el registro **después** de escribir el lcov, así que mueve el piso y no lo medido, que
// es lo que hace aparecer una distancia. `medir` es la otra mitad y corre antes: lo que saque de ahí deja
// de estar en el lcov sin dejar de tener piso, que es el único caso que no se puede montar con el primero.
function run(change, measure = () => {}) {
  const dir = tempRoot('cauce-pisos-')
  const recordFile = floors()
  const measured = floors()
  measure(measured)
  const lcov = path.join(dir, 'medido.info')
  fs.writeFileSync(lcov, lcovOf(measured))
  change(recordFile)
  const baseline = path.join(dir, 'baseline.json')
  fs.writeFileSync(baseline, `${JSON.stringify(recordFile, null, 2)}\n`)
  const done = spawnSync(process.execPath, [TOOL, lcov, `--baseline=${baseline}`], { encoding: 'utf8' })
  discard(dir)
  return { code: done.status, out: `${done.stdout || ''}${done.stderr || ''}` }
}

test('con cada archivo en su piso exacto, la puerta pasa', () => {
  const { code, out } = run(() => {})
  assert.equal(code, 0, out)
  assert.match(out, /cobertura por archivo/)
})

// El lado que falla. Qué pérdida concreta quedaba pasando con un piso así de lejos —y con qué archivo se
// midió— está en el encabezado de `coverage-files.js`, donde vive el umbral.
test('un piso muy por debajo de lo que el archivo mide falla, y dice cuánto', () => {
  const { code, out } = run((recordFile) => { recordFile['engine/cli/ops.js'].branches -= 30 })
  assert.equal(code, 1, out)
  assert.match(out, /engine\/cli\/ops\.js: branches/)
  assert.match(out, /30 puntos por encima de su piso/)
})

// El borde, que es la mitad que nadie escribe: una prueba que sólo mirara el lado que falla dejaría pasar
// una puerta que frena de más, y ésa se apaga igual de rápido que la que no frena nunca. De dónde sale el
// número y contra qué se midió está en el encabezado de `coverage-files.js`, al lado de la constante.
test('una distancia de exactamente el umbral todavía pasa', () => {
  const { code, out } = run((recordFile) => { recordFile['engine/cli/ops.js'].branches -= 25 })
  assert.equal(code, 0, out)
})

// La distancia que tiene una causa conocida —subprocesos, `fail()`— no se cierra escribiendo pruebas, y
// obligarlo sería mandar a trabajar sobre algo que no va a moverse. Se acepta a mano y por escrito, al
// lado del piso que excusa, igual que `JUSTIFIED` en `repo.test.js`.
test('una razón escrita acepta la distancia', () => {
  const { code, out } = run((recordFile) => {
    recordFile['engine/cli/ops.js'].branches -= 30
    recordFile['engine/cli/ops.js'].far = { branches: 'sus ramas de error sólo se ejercitan lanzando el comando' }
  })
  assert.equal(code, 0, out)
})

// Por qué la razón escrita tiene que sobrevivir a `coverage:update` lo explica el propio `--update`, en
// `coverage-files.js`. Acá se fija esa conducta, que es lo único que aquel comentario no puede hacer: da
// por hecho que alguien la va a notar si se rompe, y el diff de un archivo generado no la delata.
test('actualizar el registro no se lleva puesta la razón escrita', () => {
  const dir = tempRoot('cauce-pisos-update-')
  const recordFile = floors()
  const lcov = path.join(dir, 'medido.info')
  fs.writeFileSync(lcov, lcovOf(recordFile))
  recordFile['engine/cli/ops.js'].far = { branches: 'sus ramas de error sólo se ejercitan lanzando el comando' }
  const baseline = path.join(dir, 'baseline.json')
  fs.writeFileSync(baseline, `${JSON.stringify(recordFile, null, 2)}\n`)

  const done = spawnSync(process.execPath, [TOOL, lcov, `--baseline=${baseline}`, '--update'], { encoding: 'utf8' })
  assert.equal(done.status, 0, `${done.stdout || ''}${done.stderr || ''}`)
  const after = JSON.parse(fs.readFileSync(baseline, 'utf8'))
  discard(dir)
  assert.deepEqual(after['engine/cli/ops.js'].far,
    { branches: 'sus ramas de error sólo se ejercitan lanzando el comando' })
  assert.equal(after['engine/cli/ops.js'].branches, recordFile['engine/cli/ops.js'].branches,
    'el piso no se movió: lo único que esta prueba mira es que la razón sobreviva')
})

// Y se cierra sola, por lo mismo que el registro de archivos largos retira una entrada que dejó de hacer
// falta —la razón está en `repo.test.js`, sobre `JUSTIFIED`, y ahí nombra a este registro como el caso
// análogo—. Acá se prueba esa conducta para el piso, que es lo que aquel comentario da por existente.
test('una razón que ya no hace falta falla, para que no quede anotada después de pagarla', () => {
  const { code, out } = run((recordFile) => {
    recordFile['engine/cli/ops.js'].far = { branches: 'una razón que quedó vieja' }
  })
  assert.equal(code, 1, out)
  assert.match(out, /engine\/cli\/ops\.js: branches/)
  assert.match(out, /sacá la razón del registro/)
})

// La razón de existir del archivo: una regresión de cobertura. `SLACK` vale 1, así que la caída tiene que
// pasarse de la holgura para contar.
test('un piso que baja más que la holgura falla, nombrando el archivo y los dos números', () => {
  const { code, out } = run(() => {}, (measured) => { measured['engine/cli/ops.js'].branches -= 2 })
  assert.equal(code, 1, out)
  assert.match(out, /engine\/cli\/ops\.js: branches bajó de \d+% a \d+%/)
})

// La otra mitad del borde, y la que nadie escribe: dentro de la holgura **pasa**. Sin este caso, subir
// `SLACK` a diez no rompería nada y la puerta dejaría de ver una regresión de nueve puntos.
test('una caída de exactamente la holgura todavía pasa', () => {
  const { code, out } = run(() => {}, (measured) => { measured['engine/cli/ops.js'].branches -= 1 })
  assert.equal(code, 0, out)
})

// Lo que evita que un módulo nuevo entre sin una sola prueba: está en el disco y nadie le registró piso.
test('un archivo del motor sin piso registrado falla', () => {
  const { code, out } = run((recordFile) => { delete recordFile['engine/cli/ops.js'] })
  assert.equal(code, 1, out)
  assert.match(out, /engine\/cli\/ops\.js: sin piso registrado/)
})

// Tiene piso y no aparece en la medición: o nadie lo carga, o el lcov se generó sobre otro árbol. Las dos
// son razones para frenar, porque un piso que nadie mide no protege nada.
test('un piso cuyo archivo no aparece en el lcov falla', () => {
  const { code, out } = run(() => {}, (measured) => { delete measured['engine/cli/ops.js'] })
  assert.equal(code, 1, out)
  assert.match(out, /engine\/cli\/ops\.js: tiene piso pero ningún test lo carga/)
})

// Y el huérfano: el archivo se borró y su piso quedó. `onDisk()` sólo devuelve `.js` bajo `engine/` y
// `automatization/`, así que este nombre no puede aparecer ahí por accidente.
test('un piso de un archivo que ya no existe falla', () => {
  const { code, out } = run((recordFile) => {
    recordFile['engine/borrado-hace-tiempo.js'] = { lines: 90, branches: 90, functions: 90 }
  })
  assert.equal(code, 1, out)
  assert.match(out, /engine\/borrado-hace-tiempo\.js: tiene piso y ya no existe/)
})

// El 149, cuya razón vive en `coverage-files.js` junto al guard. Acá sólo lo que el caso mide: se saca
// **un** archivo del lcov y se deja todo lo demás intacto, porque con la cantidad como criterio un
// registro de 68 que baja a 67 pasaría y el defecto seguiría entrando por ahí.
test('actualizar con un archivo sin medir se niega en vez de borrarlo del registro', () => {
  const dir = tempRoot('cauce-pisos-perdido-')
  const recordFile = floors()
  const measured = floors()
  const lost = 'engine/cli/ops.js'
  delete measured[lost]
  const lcov = path.join(dir, 'medido.info')
  fs.writeFileSync(lcov, lcovOf(measured))
  const baseline = path.join(dir, 'baseline.json')
  fs.writeFileSync(baseline, `${JSON.stringify(recordFile, null, 2)}\n`)

  const done = spawnSync(process.execPath, [TOOL, lcov, `--baseline=${baseline}`, '--update'], { encoding: 'utf8' })
  const out = `${done.stdout || ''}${done.stderr || ''}`
  const after = JSON.parse(fs.readFileSync(baseline, 'utf8'))
  discard(dir)

  assert.equal(done.status, 1, out)
  assert.match(out, new RegExp(lost.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'y nombra el archivo perdido')
  assert.doesNotMatch(out, /✓ piso registrado/, 'sin anunciar un registro que habría perdido pisos')
  // Lo que de verdad importa: el registro sigue entero. Negarse y escribir igual sería peor que no mirar.
  assert.equal(Object.keys(after).length, Object.keys(recordFile).length,
    'el registro no se tocó: la negativa ocurre antes de escribir')
})

// La otra mitad del guard, y la que decide que no necesite escapatoria: un archivo que tenía piso y ya
// **no está en disco** es un retiro legítimo, así que registrar tiene que seguir funcionando. Sin el
// filtro por `onDisk()` esta negativa se volvería imposible de satisfacer al borrar un archivo del motor.
test('actualizar tras retirar un archivo del motor sigue registrando', () => {
  const dir = tempRoot('cauce-pisos-retiro-')
  const recordFile = floors()
  // Un piso de un archivo que no existe en `engine/` ni en `automatization/`: el retiro ya ocurrido.
  recordFile['engine/se-retiro-de-verdad.js'] = { lines: 90, branches: 80, functions: 90 }
  const measured = floors()
  const lcov = path.join(dir, 'medido.info')
  fs.writeFileSync(lcov, lcovOf(measured))
  const baseline = path.join(dir, 'baseline.json')
  fs.writeFileSync(baseline, `${JSON.stringify(recordFile, null, 2)}\n`)

  const done = spawnSync(process.execPath, [TOOL, lcov, `--baseline=${baseline}`, '--update'], { encoding: 'utf8' })
  const out = `${done.stdout || ''}${done.stderr || ''}`
  const after = JSON.parse(fs.readFileSync(baseline, 'utf8'))
  discard(dir)
  assert.equal(done.status, 0, out)
  assert.equal(after['engine/se-retiro-de-verdad.js'], undefined,
    'y el piso huérfano sale del registro, que es para lo que se corre --update tras un retiro')
})

// El contraste, que es lo que separa una negativa útil de una que molesta siempre: una corrida completa
// —cada archivo del registro medido— sigue registrando sin ruido.
test('actualizar con todo medido sigue registrando', () => {
  const dir = tempRoot('cauce-pisos-completo-')
  const recordFile = floors()
  const lcov = path.join(dir, 'medido.info')
  fs.writeFileSync(lcov, lcovOf(recordFile))
  const baseline = path.join(dir, 'baseline.json')
  fs.writeFileSync(baseline, `${JSON.stringify(recordFile, null, 2)}\n`)

  const done = spawnSync(process.execPath, [TOOL, lcov, `--baseline=${baseline}`, '--update'], { encoding: 'utf8' })
  const out = `${done.stdout || ''}${done.stderr || ''}`
  discard(dir)
  assert.equal(done.status, 0, out)
  assert.match(out, /✓ piso registrado/, 'la corrida sana no se ve afectada por el guard nuevo')
})

// Que `--update` se niegue cuando no midió nada. Por qué esa negativa existe lo explica `coverage-files.js`,
// junto al `if` que la aplica; acá se fija que ocurra, con el lcov vacío que la dispara.
test('actualizar sobre un lcov sin archivos se niega en vez de anunciar éxito', () => {
  const dir = tempRoot('cauce-pisos-vacio-')
  const lcov = path.join(dir, 'vacio.info')
  fs.writeFileSync(lcov, '')
  const baseline = path.join(dir, 'baseline.json')
  fs.writeFileSync(baseline, `${JSON.stringify(floors(), null, 2)}\n`)
  const done = spawnSync(process.execPath, [TOOL, lcov, `--baseline=${baseline}`, '--update'], { encoding: 'utf8' })
  const out = `${done.stdout || ''}${done.stderr || ''}`
  discard(dir)
  assert.equal(done.status, 1, out)
  assert.match(out, /ningún archivo/, 'dice por qué se niega')
  assert.doesNotMatch(out, /✓ piso registrado/, 'y no se felicita sobre cero archivos')
})

// La otra mitad del 144, en el script: al **registrar** un piso las corridas existen para producir el
// lcov y su veredicto no decide, pero eso no puede volverse «ignorar el exit y seguir». Lo que se
// comprueba es el contenido, que es lo único que distingue una suite que falló de una que no llegó a
// correr.
//
// Esta prueba miraba el texto del script y por eso no vio el 148: exigía el `|| true` escrito, que es
// justo lo que dejaba `npm run ci` en verde con la suite en rojo. Lo que se mira ahora es que la
// tolerancia esté **acotada al modo que la necesita**; que el veredicto sea el correcto en cada uno lo
// mide la prueba de abajo, ejecutando el script.
test('coverage.sh mide por el contenido del lcov, y sólo al registrar ignora el exit', () => {
  const script = fs.readFileSync(path.join(ROOT, 'test', 'tools', 'coverage.sh'), 'utf8')
  assert.match(script, /\|\|\s*status=\$\?|set \+e/, 'el exit de node --test se captura en vez de cortar')
  assert.match(script, /-s\s+"\$lcov"|\[ -s /, 'y se exige que el lcov traiga contenido')
  assert.match(script, /-z "\$recording" \] && \[ "\$status" -ne 0/,
    'y fuera de --update una suite en rojo corta la corrida')
  // El `trap` se lleva los lcov al abortar, así que hoy ni siquiera queda el material para reintentar a
  // mano desde donde murió. Lo que se conserva es lo que ya se midió.
  assert.doesNotMatch(script, /trap limpiar EXIT/, 'la limpieza deja de correr en el camino de error')
})

// Lo que se controla es el exit de la suite, que es la única variable que este arreglo mira. Un `node`
// interpuesto en el `PATH` lo finge y escribe un lcov mínimo; todo lo que no es `--test` lo delega al
// node real, así que la puerta de pisos que corre después sigue siendo la de verdad y no una maqueta.
//
// La otra forma era un banco de juguete, y se descartó con números: `coverage.sh` abre con
// `hooks-smoke.sh`, que baja por `run-hook.sh` a `engine/hooks/run.js` y sus seis módulos —unas 1.900
// líneas del motor— sólo para que la línea 9 no reviente. Mediría peor y costaría más.
const withSuite = (repo, output, reader = 'test/repo/repo.test.js') => {
  const bin = path.join(repo, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  fakeCommand(bin, 'node', [
    '#!/usr/bin/env bash',
    'for a in "$@"; do [ "$a" = "--test" ] && suite=1; done',
    `if [ -z "\${suite:-}" ]; then exec ${JSON.stringify(process.execPath)} "$@"; fi`,
    // Con qué se lanzó la suite, para quien quiera mirarlo: los argumentos y lo que viajó por el entorno.
    'printf \'%s\\n%s\\n\' "$*" "${NODE_OPTIONS:-}" > "$(dirname "$0")/seen"',
    'dest=""; prev=""',
    'for a in "$@"; do',
    '  case "$prev" in --test-reporter-destination) dest="$a";; esac',
    '  case "$a" in --test-reporter-destination=*) dest="${a#*=}";; esac',
    '  prev="$a"',
    'done',
    // El lcov tiene que cubrir **todo** el registro, no un archivo suelto: desde el 149, registrar con
    // archivos sin medir se niega, y un lcov corto haría fallar a `--update` por esa otra razón. Lo que
    // esta prueba controla es el exit de la suite, así que todo lo demás se deja sano.
    `[ -n "$dest" ] && cat > "$dest" <<'LCOV'`,
    lcovOf(floors()).trimEnd(),
    'LCOV',
    // La puerta exige además que el rastreo de lecturas haya anotado algo: sin esta línea frena por eso.
    `printf '${reader}\\tdocs\\n' >> "$CAUCE_READ_TRACE"`,
    `exit ${output}`,
    '',
  ].join('\n'))
  return `${bin}${path.delimiter}${process.env.PATH}`
}

// El 148: `npm run ci` salía en verde con seis pruebas en rojo, porque la suite entra a la puerta sólo
// por acá y el `|| true` la tapaba. Esto ejecuta el script en vez de leerlo: lo roto era su efecto y no
// su redacción, y otra igual de ciega volvería a pasar.
//
// Se distingue por el **mensaje** y no por el código de salida: con la suite en verde el script sigue de
// largo hasta la puerta de pisos, que sobre un lcov de un solo archivo falla por su cuenta. Los dos
// caminos terminan en 1 y lo que los separa es cuál de los dos rojos se anuncia.
test('una prueba en rojo frena la puerta, y al registrar un piso no', { skip: process.platform === 'win32' }, () => {
  // Se corre dentro de una copia y no sobre el árbol de trabajo (R23): el script resuelve todo por rutas
  // relativas al cwd y sólo propaga su primer argumento, así que no hay forma de apuntarle un registro
  // desechable desde acá y `--update` escribiría el del repositorio. Sin la copia, esta prueba mutila
  // `coverage-baseline.json` de 68 archivos a 1 y las otras cuatro de este archivo empiezan a fallar por
  // un registro que nadie tocó a mano.
  //
  // Y la copia se arma con `git ls-files`, que es lo que define el árbol, así que hace falta un `.git`:
  // corrida dentro de una copia que no lo tenga no hay de dónde copiar, y el salto lo dice en vez de
  // fallar por el entorno. Son **siete** las suites de este repositorio que no corren sin `.git`, ésta
  // incluida, y es la única que lo declara: las otras seis fallan con un mensaje que habla de otra cosa.
  const inRepository = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8' })
  if (inRepository.status !== 0) return
  const repo = tempRoot('cauce-148-')
  // La lista va a `tar` por stdin y no por `xargs`: con más rutas que el límite de argumentos, `xargs` parte
  // en dos `tar` y el `tar xf` de este lado sólo extrae el primero. Pasó al sumar veinte casos de una vez, y
  // la copia salió sin `test/tools/coverage.sh`.
  const copied = spawnSync('bash', ['-c',
    `cd ${JSON.stringify(inRepository.stdout.trim())} && git ls-files -z | tar --null -T - -cf - `
    + `| (cd ${JSON.stringify(repo)} && tar xf -)`],
  { encoding: 'utf8' })
  assert.equal(copied.status, 0, `no se pudo copiar el árbol trackeado: ${copied.stderr}`)
  // El job que no rastrea trae la variable puesta: se limpia para que cada corrida de acá declare la suya.
  // `NODE_OPTIONS` se vacía por lo mismo que en `stray`, más abajo.
  const run = (output, ...args) => spawnSync('bash', ['test/tools/coverage.sh', ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '', CAUCE_SKIP_READ_TRACE: '', PATH: withSuite(repo, output) },
  })
  const output = (done) => `${done.stdout || ''}${done.stderr || ''}`

  // Suite en rojo, comprobando: corta antes de mirar cobertura, y dice de qué es el rojo.
  const red = run(1)
  assert.notEqual(red.status, 0, 'con la suite en rojo la puerta tiene que frenar')
  assert.match(output(red), /pruebas en rojo/, 'y nombrar la suite, no la cobertura')
  assert.doesNotMatch(output(red), /piso de cobertura/, 'sin llegar a juzgar pisos sobre una suite rota')

  // Suite en verde: el corte nuevo no se mete en el camino y la puerta de pisos decide como siempre.
  const green = run(0)
  assert.doesNotMatch(output(green), /pruebas en rojo/, 'una suite verde no dispara el corte')
  assert.match(output(green), /cobertura por archivo/, 'y el veredicto vuelve a ser el de los pisos')
  assert.equal(green.status, 0, `con la suite verde y los pisos en su lugar, la puerta pasa: ${output(green)}`)

  // Una prueba de otra carpeta que lee los casos frena, salvo en la corrida que declara que no rastrea.
  const stray = (env) => spawnSync('bash', ['test/tools/coverage.sh'], {
    cwd: repo,
    encoding: 'utf8',
    // Sin el `NODE_OPTIONS` de la corrida que lanza esta prueba, que ya trae su propio rastreo.
    env: { ...process.env, NODE_OPTIONS: '', ...env, PATH: withSuite(repo, 0, 'test/hooks/a.test.js') },
  })
  const caught = stray({ CAUCE_SKIP_READ_TRACE: '' })
  assert.notEqual(caught.status, 0, 'con el rastreo prendido, la lectura ajena frena')
  assert.match(output(caught), /test\/hooks\/a\.test\.js/)
  // Lo que ahorra el apagado es no cargar el rastreo en cada proceso, y lo que baja la suite es cuántos archivos van
  // a la vez: las dos cosas se miran en cómo llegó lanzada la suite.
  const launched = () => fs.readFileSync(path.join(repo, 'bin', 'seen'), 'utf8').split('\n')
  assert.match(launched()[1], /--require ".*test\/support\/read-trace\.js"/)
  assert.ok(Number(/--test-concurrency=(\d+)/.exec(launched()[0])?.[1]) >= 8, launched()[0])
  const unseen = stray({ CAUCE_SKIP_READ_TRACE: '1' })
  assert.doesNotMatch(launched()[1], /read-trace/)
  assert.equal(unseen.status, 0, `apagado, no la juzga: ${output(unseen)}`)
  assert.match(output(unseen), /rastreo de lecturas apagado por CAUCE_SKIP_READ_TRACE/)
  assert.doesNotMatch(output(green), /rastreo de lecturas apagado/)

  // La mitad que el 144 ganó y que este arreglo no puede perder: registrar sigue siendo posible con la
  // suite en rojo. Por qué, en `test/tools/coverage.sh`.
  const recording = run(1, '--update')
  assert.equal(recording.status, 0, `registrar un piso con la suite en rojo: ${output(recording)}`)
  assert.match(output(recording), /piso registrado/, 'y el registro ocurre de verdad')

  // Partida en shards (caso 700). Un shard corre su parte sin umbrales y frena si tiene pruebas en rojo.
  const shard = run(1, '--shard', '2/3', 'part')
  assert.notEqual(shard.status, 0)
  assert.match(output(shard), /el shard 2\/3 terminó en 1: hay pruebas en rojo/)
  assert.match(launched()[0], /--test-shard=2\/3 /)
  assert.match(launched()[1], /read-trace/)
  assert.doesNotMatch(launched()[0], /--test-coverage-lines/)
  // En verde, sin cobertura que mandar también frena: el `node` falso no deja ninguna.
  const bare = run(0, '--shard', '1/3', 'part')
  assert.notEqual(bare.status, 0)
  assert.match(output(bare), /no trae cobertura de engine, automatization/)
  // La mezcla juzga con los umbrales, sobre la cobertura de los shards y no sobre la suite, y suma su rastreo.
  const merged = run(0, '--merge', 'part')
  assert.equal(merged.status, 0, output(merged))
  assert.match(launched()[0], /--test-coverage-lines=88 .*test\/tools\/coverage-gather\.js$/)
  assert.doesNotMatch(launched()[0], /test\/\*\*/)
  assert.doesNotMatch(launched()[1], /read-trace/)
  assert.match(output(merged), /cobertura por archivo/)
  assert.match(output(run(1, '--merge', 'part')), /pruebas en rojo/)
  assert.notEqual(run(0, '--merge', 'missing').status, 0, 'un shard que no llegó frena la mezcla')
  discard(repo)
})

// Un punto porcentual es menos que una rama en un archivo chico: con cincuenta, perder una baja de 100 a 98, y una
// rama que una corrida no cuenta tiraba la puerta (el release de 0.124.0). La holgura es la mayor de las dos: un
// punto, o una unidad. En uno grande sigue mandando el punto.
test('a una sola unidad de su piso un archivo chico pasa, a dos no, y en uno grande manda el punto', () => {
  // Cada corrida es `[ramas, alcanzadas]` del archivo; con varias, la puerta toma el mínimo.
  const verdict = (file, ...runs) => {
    const dir = tempRoot('cauce-pisos-unidad-')
    const recordFile = floors()
    const lcovs = runs.map(([branches, hit], at) => {
      const lcov = path.join(dir, `medido-${at}.info`)
      fs.writeFileSync(lcov, Object.entries(recordFile).map(([one, metrics]) => `SF:${one}\nLF:100\n`
        + `LH:${metrics.lines}\n${one === file ? `BRF:${branches}\nBRH:${hit}` : `BRF:100\nBRH:${metrics.branches}`}\n`
        + `FNF:100\nFNH:${metrics.functions}\nend_of_record\n`).join(''))
      return lcov
    })
    const baseline = path.join(dir, 'baseline.json')
    recordFile[file].branches = file === FEW_BRANCHES ? 100 : 90
    fs.writeFileSync(baseline, `${JSON.stringify(recordFile, null, 2)}\n`)
    const done = spawnSync(process.execPath, [TOOL, ...lcovs, `--baseline=${baseline}`], { encoding: 'utf8' })
    discard(dir)
    return done.status
  }
  const FEW_BRANCHES = 'engine/planning/done-entry.js'
  const MANY_BRANCHES = 'engine/cli/ops.js'
  assert.equal(verdict(FEW_BRANCHES, [50, 49]), 0, 'una rama de cincuenta, 98 contra 100')
  assert.equal(verdict(FEW_BRANCHES, [50, 48]), 1, 'dos ramas, 96 contra 100')
  assert.equal(verdict(MANY_BRANCHES, [1000, 890]), 0, 'un punto en mil ramas, 89 contra 90')
  assert.equal(verdict(MANY_BRANCHES, [1000, 880]), 1, 'dos puntos, aunque cada uno sean diez ramas')
  assert.equal(verdict(FEW_BRANCHES, [50, 48], [100, 99]), 1,
    'las unidades salen de la corrida del mínimo, no de la última')
})
