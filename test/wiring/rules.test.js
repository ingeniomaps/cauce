'use strict'

// El conjunto de reglas vigentes, su render en cada adaptador, el aviso de lo desactualizado y la línea RULES
// (casos 099 y 105). El reparto a los subagentes vive en `autobuild-review.test.js`, junto a su arnés.

const { installedProject } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const O = require('../../engine/core/ownership')
const R = require('../../engine/automation/rules')
const { inline } = require('../../engine/automation/runners')

// El banco de los dos casos: una regla que sobrescribe una del sistema y una propia nueva.
function ownRules(target) {
  const rules = path.join(target, 'planning', 'rules')
  fs.writeFileSync(path.join(rules, 'code-shape.md'),
    '# Forma del cambio (propia)\n\n## P1 — Archivos de hasta 400 líneas\n\nRegla de la empresa.\n')
  fs.writeFileSync(path.join(rules, 'security.md'),
    '# Seguridad (propia)\n\n## P2 — Autenticación cerrada por defecto\n\nRegla de la empresa.\n')
}
// `installedProject` arma un sidecar: el runner se abre en el padre y las rutas llevan el prefijo `ops/`.
const OWN = ['ops/planning/rules/code-shape.md', 'ops/planning/rules/security.md']
const RETIRED = 'ops/planning/rules/system/code-shape.md'
const read = (file) => fs.readFileSync(file, 'utf8')

test('las reglas vigentes son las propias y las del sistema que el proyecto no sobrescribió', () => {
  const { target } = installedProject('cauce-rules-set-')
  ownRules(target)
  // Ni el índice ni lo que cuelga de un subdirectorio: `check` tampoco lee más allá del primer nivel.
  fs.mkdirSync(path.join(target, 'planning', 'rules', 'borradores'))
  fs.writeFileSync(path.join(target, 'planning', 'rules', 'borradores', 'x.md'), '# x\n')
  assert.deepEqual(O.effectiveRules(target), [
    'planning/rules/system/closing.md',
    'planning/rules/system/commits.md',
    'planning/rules/system/conduct.md',
    'planning/rules/system/process.md',
    'planning/rules/system/proof.md',
    'planning/rules/system/runs.md',
    'planning/rules/code-shape.md',
    'planning/rules/security.md',
  ])
})

// Reemplazar «pensar antes de editar» por la versión de la empresa es lo primero que hace cualquiera que
// adopta Cauce sobre su propio proceso, y el override es por nombre de archivo: se llevaba puesto el
// archivo entero. R16, R20, R21 y R22 —lo que cuesta una corrida, cuándo una medición vale, cómo se
// retoma, qué no se toca mientras se mide— dejaban de llegarle a todo agente sin que nadie lo decidiera.
// Una instancia real las declaró «adoptadas por referencia» en una tabla que el motor no lee, y
// dos de ellas no estaban rigiendo el día que le costaron una sesión (caso 160).
//
// Por eso viven en `runs.md`: la prueba no es que el override ande —eso ya se mide arriba— sino que el
// archivo que una empresa reemplaza no arrastre lo que nadie reemplaza.
test('sobrescribir el proceso propio no se lleva puesto lo que cuesta una corrida', () => {
  const { target } = installedProject('cauce-rules-proceso-')
  fs.writeFileSync(path.join(target, 'planning', 'rules', 'process.md'),
    '# Proceso (propio)\n\n## R1 — Pensar antes de codear\n\nLa versión de la empresa.\n')

  const current = O.effectiveRules(target)
  assert.equal(current.includes('planning/rules/system/process.md'), false, 'el override rige')
  assert.ok(current.includes('planning/rules/system/runs.md'), `se perdió runs.md: ${current.join(', ')}`)

  // Y llegan de verdad, no sólo en la lista: es el texto lo que un agente lee.
  const text = read(path.join(target, 'planning', 'rules', 'system', 'runs.md'))
  for (const id of ['R16', 'R20', 'R21', 'R22']) assert.match(text, new RegExp(`^## ${id} — `, 'm'), id)
})

test('cada runner instala las reglas vigentes y ninguna que el proyecto retiró', () => {
  const { workspace, target, runCli } = installedProject('cauce-rules-runners-')
  ownRules(target)
  const files = {
    claude: 'CLAUDE.md',
    gemini: 'GEMINI.md',
    antigravity: '.agents/plugins/cauce/rules/cauce.md',
    codex: 'AGENTS.md',
  }
  for (const [runner, file] of Object.entries(files)) {
    const result = runCli(['automation', 'install', target, runner])
    assert.equal(result.status, 0, result.stderr)
    const text = read(path.join(workspace, file))
    for (const rule of OWN) assert.ok(text.includes(rule), `${runner}: ${file} no nombra ${rule}`)
    assert.equal(text.includes(RETIRED), false, `${runner}: ${file} sigue nombrando la regla sobrescrita`)
    // La prosa de antes mandaba a leer la carpeta entera, que incluye la sobrescrita.
    assert.equal(/planning\/rules\/system\/`/.test(text), false, `${runner}: ${file} manda a leer system/ entero`)
  }
  // Donde la herramienta carga con `@`, van como import: nombrada en prosa, una regla no la carga nadie.
  for (const file of ['CLAUDE.md', 'GEMINI.md']) {
    for (const rule of OWN) assert.match(read(path.join(workspace, file)), new RegExp(`^@${rule}$`, 'm'), file)
  }
})

test('una regla escrita después de instalar hace avisar a check y a doctor hasta reinstalar', () => {
  const { target, runCli } = installedProject('cauce-rules-stale-', 'claude')
  const planning = path.join(target, 'planning')
  const fresh = runCli(['check', planning])
  assert.equal(fresh.status, 0, fresh.stderr)
  assert.doesNotMatch(fresh.stderr, /claude: CLAUDE\.md/, 'recién instalado no hay nada que avisar')

  ownRules(target)
  const stale = runCli(['check', planning])
  assert.equal(stale.status, 0, 'avisa, no frena: la instancia sigue siendo válida')
  assert.match(stale.stderr, new RegExp('claude: CLAUDE\\.md no carga planning/rules/code-shape\\.md, '
    + 'planning/rules/security\\.md y carga planning/rules/system/code-shape\\.md, que ya no rige'))
  const doctor = runCli(['automation', 'doctor', target, 'claude'])
  assert.match(doctor.stderr, /CLAUDE\.md no carga planning\/rules\/code-shape\.md/)
  assert.doesNotMatch(doctor.stderr, /CLAUDE\.md: Cauce trae una versión más nueva/, 'el aviso genérico calla')

  // Una regla que trae un `upgrade` llega por el mismo lado: al `system/` de la instancia, sin reinstalar.
  fs.writeFileSync(path.join(planning, 'rules', 'system', 'nueva.md'), '# Nueva\n\n## R99 — Nueva\n\nX.\n')
  assert.match(runCli(['check', planning]).stderr, /no carga .*planning\/rules\/system\/nueva\.md/)

  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)
  assert.doesNotMatch(runCli(['check', planning]).stderr, /claude: CLAUDE\.md/, 'reinstalado, calla')
  assert.doesNotMatch(runCli(['automation', 'doctor', target, 'claude']).stderr, /reglas|no carga/)
})

test('un CLAUDE.md con cambios propios recibe las reglas vigentes sin perder lo suyo', () => {
  const { workspace, target, runCli } = installedProject('cauce-rules-own-', 'claude')
  const file = path.join(workspace, 'CLAUDE.md')
  fs.appendFileSync(file, '\n## Lo nuestro\n\nNunca toques la carpeta legacy/.\n')
  ownRules(target)
  const result = runCli(['automation', 'install', target, 'claude'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /CLAUDE\.md conserva tus cambios y recibió las reglas vigentes/)
  const check = (text) => {
    assert.match(text, /Nunca toques la carpeta legacy/, 'lo propio sigue ahí')
    for (const rule of OWN) assert.match(text, new RegExp(`^@${rule}$`, 'm'))
    assert.equal(text.includes(RETIRED), false, 'y la sobrescrita se fue')
  }
  check(read(file))

  // Uno editado antes de que existiera el bloque: los imports fijos se reemplazan donde estaban.
  const legacy = ['process', 'code-shape', 'commits', 'conduct'].map((one) => `@ops/planning/rules/system/${one}.md`)
  fs.writeFileSync(file, read(file).replace(/<!-- cauce:reglas inicio[\s\S]*<!-- cauce:reglas fin -->/,
    legacy.join('\n')))
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)
  check(read(file))
  assert.equal(read(file).split('@ops/planning/rules/system/process.md').length, 2, 'el import quedó una vez')

  // Y uno que es de la empresa sin nada de Cauce no se toca: `check` dice qué le falta y cómo dárselo.
  fs.writeFileSync(file, '# Propio\n\nSin imports.\n')
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)
  assert.equal(read(file), '# Propio\n\nSin imports.\n')
  assert.match(runCli(['check', path.join(target, 'planning')]).stderr,
    /CLAUDE\.md no carga las reglas vigentes; .*marcá dónde va el bloque/)
})

test('context dice qué reglas rigen, en texto y en --json', () => {
  const { target, runCli } = installedProject('cauce-rules-context-')
  ownRules(target)
  const planning = path.join(target, 'planning')
  const json = runCli(['context', planning, '--json'])
  assert.equal(json.status, 0, json.stderr)
  const { rules } = JSON.parse(json.stdout)
  assert.ok(Array.isArray(rules), 'context --json no trae rules')
  for (const rule of ['planning/rules/code-shape.md', 'planning/rules/security.md']) assert.ok(rules.includes(rule))
  assert.equal(rules.includes('planning/rules/system/code-shape.md'), false, 'la sobrescrita no rige')
  assert.match(runCli(['context', planning]).stdout, /^RULES {2}.*planning\/rules\/security\.md/m)
})

// Las cuatro propiedades de una regla declarada por superficie, y la quinta que protege a las demás: que
// una sin declarar no cambie. Por qué se decidió así lo explica `engine/automation/rules.js`, junto a la
// partición; acá se mide que las cinco se cumplan a la vez, que es lo que ninguna sola asegura.
test('una regla que declara su superficie se nombra sin cargarse, y una sin declarar no cambia', () => {
  const { workspace, target, runCli } = installedProject('cauce-rules-superficie-', 'claude')
  const rules = path.join(target, 'planning', 'rules')
  fs.writeFileSync(path.join(rules, 'pagos.md'),
    '---\naplica: pagos\n---\n\n# Pagos (propia)\n\n## P3 — Conciliar antes de cerrar\n\nRegla de la empresa.\n')
  // La vecina sin frontmatter: el default de hoy, que este cambio no puede tocar.
  fs.writeFileSync(path.join(rules, 'security.md'),
    '# Seguridad (propia)\n\n## P2 — Autenticación cerrada por defecto\n\nRegla de la empresa.\n')
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)
  const text = read(path.join(workspace, 'CLAUDE.md'))

  // 1. No se carga: es el token que se ahorra.
  assert.doesNotMatch(text, /^@ops\/planning\/rules\/pagos\.md$/m, 'la condicional no entra como import')
  // 2. Pero se ve, y con qué la dispara: nombrarla es lo único que la separa de no existir.
  assert.match(text, /^- .*ops\/planning\/rules\/pagos\.md.*\(aplica: pagos\)/m, 'nombrada, con su superficie')
  // 3. Y la que no declara nada sigue cargándose igual que antes de este cambio.
  assert.match(text, /^@ops\/planning\/rules\/security\.md$/m, 'sin `aplica:` se carga como siempre')

  // 4. `context` las devuelve las dos: es por donde el recorrido arma qué reglas rigen.
  const { rules: apply } = JSON.parse(runCli(['context', path.join(target, 'planning'), '--json']).stdout)
  assert.ok(apply.includes('planning/rules/pagos.md'), 'la condicional sigue rigiendo')
  assert.ok(apply.includes('planning/rules/security.md'))

  // 5. Y el aviso de deriva calla, que es lo que evita que una instancia con una regla condicional pida
  // reinstalar para siempre. Lo sostiene `listed`, que lee del bloque tanto los imports como las líneas
  // nombradas, así que el audit ve la condicional y no la extraña.
  assert.doesNotMatch(runCli(['check', path.join(target, 'planning')]).stderr, /claude: CLAUDE\.md/,
    'recién instalado, nada que avisar')
  assert.doesNotMatch(runCli(['automation', 'doctor', target, 'claude']).stderr, /no carga/,
    'doctor no reporta como faltante la que a propósito no se carga')
})

// Por qué se dice lo que pesa una regla propia, en `engine/automation/index.js` (caso 141). Las dos
// mitades de decirlo son distintas — `install` lo declara cuando se elige, `check` avisa cuando ya pesa—
// y las dos cuentan lo mismo: lo que el bloque **carga**. Una regla con `aplica:` no suma, porque si
// sumara declararla no serviría de nada.
// ~33,4 KB cada una, elegido midiendo: con las dos, lo propio llega a 66,9 KB y cruza el umbral de 64;
// quitando una queda en 33,4 y no. Los márgenes son anchos de los dos lados a propósito.
//
// Y desde que el aviso mide **lo propio** en vez del total, este número deja de envejecer: no depende del
// piso del toolkit, así que agregar una regla del sistema ya no lo mueve. Antes sí — se recalibró dos
// veces, de 18,6 a 13,0 KB, y la segunda porque quitar una dejaba 64,5 y cruzaba por medio KB.
const heavyRule = (n) => `# Propia ${n}\n\n## P${n} — Regla de la empresa\n\n${'Texto de la regla. '.repeat(1800)}\n`

test('install declara lo que el bloque de reglas va a pesar en cada agente', () => {
  const { target, runCli } = installedProject('cauce-rules-peso-')
  const output = runCli(['automation', 'install', target, 'claude'])
  assert.equal(output.status, 0, output.stderr)
  // En bytes y no en tokens: los bytes los mide el motor, y la equivalencia en tokens depende del
  // modelo. Un número inventado en la salida es peor que uno exacto, porque se cita para decidir.
  // Cinco desde que `runs.md` salió de `process.md` (caso 160). Los KB del total se mueven cuando el
  // toolkit enseña algo nuevo —39,1 con cuatro archivos, 45,9 con R24..R28, 50,7 con lo agregado a R3,
  // R8..R10 y R17, 49,1 al retirar lo que una medición mostró que R6 ya lograba, y 50,3 con el comparador
  // que R27 nombra para cuando cerrar por defecto rompe el uso diario, 51,2 con la decisión que R17 manda a
  // HUMAN_ACTIONS (caso 234), 52,3 con la comparación de antes y después que R9 pide al cambiar quién
  // hace algo (caso 324), 51,8 al llevar al README la nota de por qué `runs.md` existe (caso 439), 47,2 al
  // nombrar en vez de cargar la doctrina de cómo se prueba, R29 (caso 440), 45,9 al llevar al README el relato de
  // los incidentes (caso 441), 46,3 al devolverle a R9 las tres exigencias de R29 que no admiten excepción, 45,6
  // al llevar también el relato de `process.md` (caso 443), 45,7 al sumarle a R9 el antes y el después de cambiar
  // quién hace algo, 45,9 al sumarle que una confirmación que estorba está cuidando algo, 46,0 al decir en R10
  // que la API de GitHub y el destino de un PR también se comprueban (casos 539 y 540), y 46,3 al decir en R12
  // dónde se frena lo que se escribe por MCP (caso 541), y 48,0 al decir en R15 que lo devuelto nombra su unidad, en
  // R16 que un informe se escribe al volver (caso 562) y en R10 que lo cuidado se intenta antes de preguntar (caso
  // 563), y 49,7 al decir en R14 que el estado de lo que corre no se afirma leyendo código, en R24 qué ancla aguanta y
  // en R18 de dónde sale el doble de un sistema externo (caso 662), y 48,2 al nombrar en vez de cargar cómo se
  // recorre al cerrar lo que la unidad enumeró, R30 (caso 731)— y la ventana se deja
  // angosta a propósito: que esta prueba falle en cada edición de una regla **es** la función, y es lo único que
  // obliga a medir lo que cada agente paga antes de moverla.
  //
  // Y las propias son 0,0 acá, que es la propiedad que compra medir lo propio: una instancia recién
  // creada no puede cruzar el umbral por más que nuestro piso crezca. Antes era una consecuencia
  // aritmética que había que recalcular; ahora es una invariante y por eso se asercia.
  assert.match(output.stdout,
    /claude: el bloque de reglas carga 5 archivo\(s\), 48\.\d KB en cada agente \(0\.0 KB propias\)/,
    'declara cuántas, cuánto pesan y cuánto de eso puso el proyecto')
})

// Por qué R16, R20..R22 y R26 viven en `runs.md` le sirve a quien mantiene las reglas, no a quien las cumple: va al
// README de reglas, que no se carga, y no a un archivo que paga cada agente (caso 439).
test('la nota de por qué una regla vive en su archivo no viaja en lo que carga cada agente', () => {
  const { target } = installedProject('cauce-rules-nota-')
  // La prosa se envuelve a 120 columnas: la frase puede quedar partida en dos líneas.
  const note = /adoptadas\s+por\s+referencia/
  const loaded = O.effectiveRules(target).filter((file) => note.test(read(path.join(target, file))))
  assert.deepEqual(loaded, [], 'la nota sigue en una regla que se carga')
  assert.match(read(path.join(target, 'planning', 'rules', 'README.md')), note, 'y no llegó al README')
})

// El incidente que originó cada regla le sirve a quien la mantiene: la regla se queda con su instrucción y su
// argumento, y el relato vive en el README de reglas, que no se carga (casos 441 y 443).
test('el relato de los incidentes no viaja en lo que carga cada agente', () => {
  const { target } = installedProject('cauce-rules-relato-')
  const incidents = [/siete\s+millones\s+de\s+tokens/, /24,2\s+GB/, /de\s+la\s+línea\s+555\s+a\s+la\s+733/,
    /cuatro\s+cargos\s+independientes/, /un\s+webhook\s+abría\s+acceso/, /fallaron\s+uno\s+al\s+día\s+siguiente/,
    // Los de `process.md`, que el 441 no cubría (caso 443).
    /un\s+número\s+con\s+unidades/, /de\s+432\s+tareas\s+cerradas/, /594k\s+tokens/, /a\s+42k\s+tokens/]
  const readme = read(path.join(target, 'planning', 'rules', 'README.md'))
  for (const incident of incidents) {
    const loaded = R.split(target).loaded.filter((file) => incident.test(read(path.join(target, file))))
    assert.deepEqual(loaded, [], `${incident} sigue en una regla que se carga`)
    assert.match(readme, incident, 'y no llegó al README')
  }
})

// Lo que no admite excepción no puede quedar en un archivo que se lee sólo si el disparador se reconoce: al escribir
// una prueba no se abrió nunca (0/3, caso 440), y una quita casi nunca se ve como una. Esas exigencias viajan
// cargadas en R9; R29 explica cómo cumplirlas.
test('R9 carga las exigencias de R29 que no admiten excepción', () => {
  const { target } = installedProject('cauce-rules-r9-')
  const loaded = R.split(target).loaded.map((file) => read(path.join(target, file))).join('\n')
  for (const [rule, pattern] of [
    ['la mutación se declara', /la\s+mutación\s+se\s+declara\s+por\s+escrito/],
    ['una quita sin su aserción de ausencia no se entrega',
      /una\s+quita\s+no\s+se\s+entrega\s+sin\s+su\s+aserción\s+de\s+ausencia/],
    ['una quita casi nunca se ve como una', /una\s+quita\s+casi\s+nunca\s+se\s+ve\s+como\s+una\s+quita/],
    ['una confirmación que estorba se calla sólo sabiendo qué protege',
      /una\s+confirmación\s+que\s+estorba\s+casi\s+siempre\s+está\s+cuidando\s+algo/],
    ['cambiar quién hace algo se compara antes y después',
      /cambiar\s+quién\s+hace\s+algo[\s\S]{0,80}antes\s+y\s+(la\s+)?de\s+después/],
  ]) {
    assert.match(loaded, pattern, `no se carga: ${rule}`)
  }
})

// La doctrina de cómo se prueba se lee al probar, no en cada arranque: queda nombrada con su momento, y R9 —que sí
// se carga— dice dónde está (caso 440).
test('R29 se nombra en el bloque y no se carga, y R9 la señala', () => {
  const { target } = installedProject('cauce-rules-r29-')
  const { named, loaded } = R.split(target)
  const proof = named.find((one) => one.file === 'planning/rules/system/proof.md')
  assert.ok(proof, 'no se nombra')
  assert.match(proof.surface, /al escribir o revisar una aceptación, una prueba/)
  assert.ok(!loaded.includes('planning/rules/system/proof.md'), 'la carga en cada agente')
  assert.match(read(path.join(target, 'planning', 'rules', 'system', 'commits.md')),
    /viven\s+en\s+R29\s+\(`proof\.md`\)/)
})

// Cómo se recorre al cerrar lo que la unidad enumeró se lee al cerrar, no en cada arranque (caso 731). Lo que no
// admite excepción sigue cargado en R15, por la misma razón que R9 carga lo de R29.
test('R30 se nombra en el bloque y no se carga, y R15 carga lo que no admite excepción', () => {
  const { target } = installedProject('cauce-rules-r30-')
  const { named, loaded } = R.split(target)
  const closing = named.find((one) => one.file === 'planning/rules/system/closing.md')
  assert.ok(closing, 'no se nombra')
  assert.match(closing.surface, /al cerrar una unidad de trabajo/)
  assert.ok(!loaded.includes('planning/rules/system/closing.md'), 'la carga en cada agente')

  const text = loaded.map((file) => read(path.join(target, file))).join('\n')
  assert.match(text, /no\s+se\s+cierra\s+sin\s+recorrer\s+lo\s+que\s+ella\s+misma\s+enumeró/,
    'no se carga: una unidad no se cierra sin recorrer su enumeración')
  assert.match(text, /lo\s+que\s+se\s+manda\s+a\s+otra\s+parte\s+nombra\s+la\s+unidad\s+que\s+lo\s+lleva/,
    'no se carga: lo mandado a otra parte nombra su unidad')
  assert.match(text, /viven\s+en\s+R30\s+\(`closing\.md`\)/, 'R15 no dice dónde está R30')
  // La mitad de ausencia: el porqué largo ya no viaja en el arranque.
  assert.doesNotMatch(text, /Una\s+línea\s+del\s+tipo\s+«vale\s+la\s+pena\s+mirar\s+si…»\s+es\s+una\s+dimensión/,
    'el recorrido sigue en una regla que se carga')
})

test('check avisa cuando el bloque se pasa del umbral, y calla en una instancia limpia', () => {
  const { target, runCli } = installedProject('cauce-rules-umbral-', 'claude')
  const planning = path.join(target, 'planning')
  assert.doesNotMatch(runCli(['check', planning]).stderr, /bloque de reglas/,
    'recién creada no avisa: el piso que trae Cauce no es deuda de nadie')

  const rules = path.join(target, 'planning', 'rules')
  for (const n of [1, 2]) fs.writeFileSync(path.join(rules, `P${n}-propia.md`), heavyRule(n))
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)
  const warns = runCli(['check', planning])
  assert.equal(warns.status, 0, 'avisa y no frena: la instancia sigue siendo válida')
  assert.match(warns.stderr,
    /el bloque de reglas carga 7 archivo\(s\), \d+\.\d KB en cada agente \(6[6-9]\.\d KB propias\)/,
    'dice cuánto pesa en total y cuánto de eso es del proyecto, que es lo que cruzó')
  assert.match(warns.stderr, /P1-propia\.md/, 'y nombra las más grandes, que es lo accionable')

  // La mitad de ausencia: el piso del toolkit **no** cuenta para el umbral. Tiene que medirse con una
  // sola regla propia y no con cero, y la diferencia es lo único que la vuelve una prueba: con cero, el
  // total queda en ~50 KB —debajo de 64— y volver a medir el total daría el mismo verde. Con una, lo
  // propio son 33 KB y el total ~84: el que mide lo propio calla y el que mide el total avisa.
  fs.rmSync(path.join(rules, 'P2-propia.md'))
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)
  const alone = runCli(['check', planning])
  assert.doesNotMatch(alone.stderr, /bloque de reglas/,
    'una sola regla propia no cruza, aunque con el piso del sistema el total sí')
  fs.writeFileSync(path.join(rules, 'P2-propia.md'), heavyRule(2))
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)

  // Y una regla declarada por superficie no cuenta: es justamente lo que se apartó del arranque.
  fs.writeFileSync(path.join(rules, 'P1-propia.md'), `---\naplica: pagos\n---\n\n${heavyRule(1)}`)
  assert.equal(runCli(['automation', 'install', target, 'claude']).status, 0)
  assert.doesNotMatch(runCli(['check', planning]).stderr, /bloque de reglas/,
    'declarada por superficie, deja de pesar y el aviso calla')
})

// Un prompt que cita una regla por su número la exige aunque el proyecto la haya retirado, y a quien lee la
// fila le promete un texto que en su instancia no existe (caso 105). Se mira lo que un runner instala, con los
// includes resueltos; los comentarios de un workflow quedan afuera porque no los lee ningún agente.
test('ningún texto que un runner instala cita una regla por número', () => {
  const automation = path.resolve(__dirname, '..', '..', 'automatization')
  const found = []
  for (const name of ['claude', 'codex', 'gemini', 'antigravity']) {
    const dir = path.join(automation, 'runners', name)
    const manifest = JSON.parse(read(path.join(dir, 'manifest.json')))
    for (const item of [...manifest.instructions, ...manifest.artifacts]) {
      const source = path.resolve(dir, item.source)
      inline(read(source), automation).split('\n').forEach((line, index) => {
        if (source.endsWith('.js') && /^\s*\/\//.test(line)) return
        if (/\bR\d{1,2}\b/.test(line)) found.push(`${name} ${item.target}:${index + 1}: ${line.trim()}`)
      })
    }
  }
  assert.deepEqual(found, [], `citas por número:\n${found.join('\n')}`)
})
