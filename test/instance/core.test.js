'use strict'

// Lo que el motor sabe de sí mismo: qué archivo es suyo y cuál del proyecto, qué trae una versión, qué
// entregó en una instancia, y el esquema con el que valida su propia configuración.
//
// Son las piezas de las que dependen `upgrade` e `install` para no pisar trabajo ajeno, y se prueban acá
// como unidades. Que el comando las use bien es de `instance.test.js`.

const { opsConfig, tempRoot } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { validateOpsConfig } = require('../../engine/config/validate')
const P = require('../../engine/planning/parser')
const MF = require('../../engine/core/manifest')

test('valida el contrato completo de ops.config.json', () => {
  assert.deepEqual(validateOpsConfig(opsConfig()), [])
  const invalid = opsConfig()
  invalid.extra = true
  invalid.runner.allowPush = 'no'
  const errors = validateOpsConfig(invalid)
  assert.ok(errors.some((error) => error.includes('propiedad desconocida extra')))
  assert.ok(errors.some((error) => error.includes('allowPush debe ser boolean')))
})

// Caso 251. Por qué es opcional, junto a su validación en `validateOpsConfig` (`engine/config/validate.js`).
test('runner.commitToLiveBranch es opcional y sólo admite un booleano', () => {
  const errorsOf = (value) => {
    const config = opsConfig()
    if (value !== undefined) config.runner.commitToLiveBranch = value
    return validateOpsConfig(config).filter((error) => error.includes('commitToLiveBranch'))
  }
  for (const good of [undefined, true, false]) assert.deepEqual(errorsOf(good), [])
  assert.deepEqual(errorsOf('si'), ['ops.config.json: runner.commitToLiveBranch debe ser boolean'])
})

// Caso 680: opcional, porque una instancia anterior no la trae.
test('runner.milestoneReview es opcional y sólo admite un booleano', () => {
  const errorsOf = (value) => {
    const config = opsConfig()
    if (value !== undefined) config.runner.milestoneReview = value
    return validateOpsConfig(config).filter((error) => error.includes('milestoneReview'))
  }
  for (const good of [undefined, true, false]) assert.deepEqual(errorsOf(good), [])
  assert.deepEqual(errorsOf('si'), ['ops.config.json: runner.milestoneReview debe ser boolean'])
})

// El permiso por rama viva (caso 108) compara nombres tal cual, así que un patrón no publicaría en ninguna
// rama y parecería que en todas: se rechaza acá, donde se ve, y no se descubre al primer push frenado.
test('runner.pushToLiveBranches acepta nombres exactos y rechaza patrones', () => {
  const errorsOf = (value) => {
    const config = opsConfig()
    config.runner.pushToLiveBranches = value
    return validateOpsConfig(config).filter((error) => error.includes('pushToLiveBranches'))
  }
  assert.deepEqual(errorsOf(['main', 'release/2026']), [])
  assert.deepEqual(errorsOf([]), [])
  for (const bad of [['release/*'], ['ma in'], [''], ['rel?'], [3], 'main']) {
    assert.equal(errorsOf(bad).length, 1, `${JSON.stringify(bad)} tiene que rechazarse`)
  }
})

// Toda instancia creada antes de 0.16 lleva `planningDir`, y el campo nunca hizo nada. Al actualizar
// tiene que llegar la instrucción —«borrá la línea»— y no un «propiedad desconocida» que deja a la
// persona averiguando si perdió una función.
test('un campo retirado se nombra en vez de caer en propiedad desconocida', () => {
  const old = opsConfig()
  old.planningDir = 'planning'
  const errors = validateOpsConfig(old)
  assert.equal(errors.length, 1, 'un solo error, no dos por la misma línea')
  assert.match(errors[0], /planningDir ya no se usa/)
  assert.match(errors[0], /planning\/ en la raíz/, 'dice dónde busca el motor de verdad')
  assert.match(errors[0], /Borrá la línea/, 'y qué hacer con ella')
  assert.ok(!errors[0].includes('propiedad desconocida'))
})

// El campo que #110 agregó al schema para que un proyecto declare su puerta. Vive en dos listas que se
// leen en momentos distintos —el editor mira el schema, `check` corre el validador— y nada las ataba: el
// schema lo aceptaba y el validador lo rechazaba, así que la feature no pasaba su propia puerta.
test('una raíz que declara su puerta pasa el validador', () => {
  const config = opsConfig()
  config.workspaceRoots[0].verify = 'npm test'
  assert.deepEqual(validateOpsConfig(config), [])
})

test('una puerta declarada vacía se rechaza diciendo qué falta', () => {
  const config = opsConfig()
  config.workspaceRoots[0].verify = '   '
  const errors = validateOpsConfig(config)
  assert.equal(errors.length, 1, 'un solo error, no uno por lista')
  assert.match(errors[0], /workspaceRoots\[0\]\.verify debe ser el comando, o no estar/)
})

// El nombre repetido lo avisa `check` y no lo rechaza el validador (caso 113): una instancia que hoy
// repite un nombre funciona, y romperle la puerta al actualizar cuesta más que el nombre ambiguo. Esta
// prueba fija esa decisión por el lado que no se escribe solo — que el validador **no** lo trate como
// error—, porque devolverlo a `errors` no rompería ninguna otra prueba.
test('dos raíces con el mismo name no son un error de configuración', () => {
  const config = opsConfig()
  config.workspaceRoots = [
    { name: 'keycloak', path: '../initech/keycloak' },
    { name: 'keycloak', path: '../umbrella/keycloak' },
  ]
  assert.deepEqual(validateOpsConfig(config), [], 'el validador no opina del nombre repetido')
})

test('una ruta escribible fuera de las raíces pasa el validador, y una vacía no', () => {
  const config = opsConfig()
  config.writableOutsideRoots = ['~/.claude/projects/demo/memory', '../salidas']
  assert.deepEqual(validateOpsConfig(config), [])

  config.writableOutsideRoots = ['   ']
  const errors = validateOpsConfig(config)
  assert.equal(errors.length, 1, 'un solo error, no uno por lista')
  assert.match(errors[0], /writableOutsideRoots\[0\] debe ser una ruta no vacía/)

  config.writableOutsideRoots = '~/memoria'
  assert.match(validateOpsConfig(config)[0], /writableOutsideRoots debe ser una lista de rutas/)
})

// Ausente y vacía son lo mismo: casi ningún proyecto exenta nada, y reclamar el campo obligaría a todas
// las instancias que ya existen a escribir una lista vacía en su próximo `upgrade`.
test('no declarar ninguna ruta exenta es el caso normal', () => {
  const config = opsConfig()
  delete config.writableOutsideRoots
  assert.deepEqual(validateOpsConfig(config), [])
  config.writableOutsideRoots = []
  assert.deepEqual(validateOpsConfig(config), [])
})

// El molde le dice al proyecto que `runner.allowPush` es la autorización que R10 pide, así que ese
// nombre pasó a vivir en dos lugares que nadie ataba: la prosa que alguien lee para decidir y el schema
// contra el que el motor valida. Renombrar la llave dejaría a `AGENTS.md` mandando a escribir una que
// el validador rechaza, y el error saldría en `check` sin decir de dónde salió el nombre.
//
// Vale para la que haya: se leen del molde y se cruzan, en vez de fijar `allowPush` a mano, que es la
// forma de que la próxima llave que se documente entre sin atadura.
test('las llaves de runner que el molde nombra existen en el schema', () => {
  const schema = require('../../engine/schemas/ops-config.schema.json')
  const template = path.resolve(__dirname, '..', '..', 'template')
  // También las reglas: R10 nombra la llave al decir qué mitad de la publicación comprueba el motor, y
  // una regla viaja a cada consumidor igual que `AGENTS.md`. Mirar sólo uno de los dos dejaba la mitad
  // de las mencionas sin atar, que es la forma en que este hueco vuelve.
  const rules = path.join(template, 'planning', 'rules', 'system')
  // Y la guía de ramas, que desde el caso 704 lleva lo que `AGENTS.md` decía de publicar y de la rama viva.
  const texts = ['AGENTS.md', path.join('planning', 'delivery', 'branches.md')]
    .map((file) => fs.readFileSync(path.join(template, file), 'utf8'))
    .concat(fs.readdirSync(rules).map((file) => fs.readFileSync(path.join(rules, file), 'utf8')))
  const named = texts.flatMap((text) => [...text.matchAll(/`runner\.([a-zA-Z]+)`/g)].map((m) => m[1]))

  assert.ok(named.length, 'si el molde deja de nombrar llaves, esta atadura ya no cuida nada')
  assert.deepEqual(
    named.filter((key) => !(key in schema.properties.runner.properties)),
    [],
    'el molde nombra una llave de runner que el schema no declara',
  )
})

// La misma atadura que la de abajo, un nivel más arriba, que es donde no existía: `verify` se probó como
// propiedad de una raíz, y el campo siguiente entró en el primer nivel, donde nada ataba las dos listas.
// Por qué la extensión se valida, en `engine/config/validate.js` (caso 077).
test('migrations.extensions se valida, y no declararlo es válido', () => {
  const errorsOf = (migrations) => validateOpsConfig({ ...opsConfig(), migrations })
    .filter((error) => error.includes('migrations'))

  assert.deepEqual(validateOpsConfig(opsConfig()).filter((e) => e.includes('migrations')), [],
    'no declararlo es el caso normal y no es un error')
  assert.deepEqual(errorsOf({ extensions: ['sql', 'ts'] }), [], 'lo declarado bien pasa')

  for (const bad of ['.ts', 'SQL', 'sql;', '*', '']) {
    const errors = errorsOf({ extensions: [bad] })
    assert.equal(errors.length, 1, `"${bad}" tiene que rechazarse: ${JSON.stringify(errors)}`)
    assert.match(errors[0], /sin el punto y en minúscula/)
  }
  assert.match(errorsOf({ extensions: [] })[0], /al menos una extensión/, 'declararlo vacío promete y no da')
  assert.match(errorsOf({ folders: ['x'] })[0], /no está permitido/, 'y la clave que no existe se nombra')
  assert.match(errorsOf('sql')[0], /debe ser un objeto/)
})

// Las carpetas entran en la misma expresión regular que las extensiones, así que se validan por lo mismo;
// y una ruta que sale de la raíz o arranca en `/` no nombra una carpeta que el guard pueda reconocer en la
// ruta relativa que recibe (caso 196).
test('migrations.paths se valida como carpetas relativas', () => {
  const errorsOf = (paths) => validateOpsConfig({ ...opsConfig(), migrations: { paths } })
    .filter((error) => error.includes('migrations'))
  assert.deepEqual(errorsOf(['migrations', 'alembic/versions', 'db/migrate', 'scripts/versions_2']), [])
  for (const bad of ['/abs', '../x', 'a/../b', './x', 'a//b', 'x/', '.*', 'a b', '', 3]) {
    const errors = errorsOf([bad])
    assert.equal(errors.length, 1, `${JSON.stringify(bad)} tiene que rechazarse: ${JSON.stringify(errors)}`)
    assert.match(errors[0], /carpeta relativa/)
  }
  assert.match(errorsOf([])[0], /al menos una carpeta/, 'declararlo vacío promete y no da')
  assert.match(errorsOf('migrations')[0], /al menos una carpeta/)
})

test('el validador conoce todas las propiedades que el schema declara en el primer nivel', () => {
  const schema = require('../../engine/schemas/ops-config.schema.json')
  for (const field of Object.keys(schema.properties)) {
    const config = opsConfig()
    if (config[field] === undefined) config[field] = 'algo'
    const unknown = validateOpsConfig(config).filter((error) => error.includes('propiedad desconocida'))
    assert.deepEqual(unknown, [], `el schema declara ${field} y el validador no lo conoce`)
  }
})

// Lo que ató las dos listas. Sin esto, el próximo campo que entre al schema repite el hueco de #110 sin
// que nada lo diga: el editor lo acepta y `check` lo rechaza.
test('el validador acepta todo lo que el schema declara para una raíz', () => {
  const schema = require('../../engine/schemas/ops-config.schema.json')
  const declared = Object.keys(schema.properties.workspaceRoots.items.properties)
  for (const field of declared) {
    const config = opsConfig()
    config.workspaceRoots[0][field] = 'algo'
    const rejected = validateOpsConfig(config).filter((error) => error.includes('no está permitido'))
    assert.deepEqual(rejected, [], `el schema declara ${field} y el validador lo rechaza`)
  }
})

test('la frontera system/ separa lo del toolkit de lo del proyecto', () => {
  const O = require('../../engine/core/ownership')
  const root = tempRoot('cauce-ownership-')
  const rules = path.join(root, 'planning', 'rules')
  fs.mkdirSync(path.join(rules, 'system'), { recursive: true })
  fs.writeFileSync(path.join(rules, 'system', 'commits.md'), '# sistema\n')
  fs.writeFileSync(path.join(rules, 'system', 'process.md'), '# sistema\n')

  assert.deepEqual(O.overrides(root), [], 'sin archivos propios no hay override')

  // Una regla propia con otro nombre convive; con el mismo nombre, reemplaza.
  fs.writeFileSync(path.join(rules, 'acme-naming.md'), '# propia\n')
  assert.deepEqual(O.overrides(root), [], 'anexar no es sobrescribir')
  fs.writeFileSync(path.join(rules, 'commits.md'), '# propia\n')
  assert.deepEqual(
    O.overrides(root).map((entry) => [entry.collection, entry.id]),
    [['planning/rules', 'commits']],
  )

  // Las reglas de negocio se identifican por ID, no por nombre de archivo.
  const business = path.join(root, 'planning', 'business-rules')
  fs.mkdirSync(path.join(business, 'system'), { recursive: true })
  fs.writeFileSync(path.join(business, 'system', 'BR-OPS-002-propuestas.md'), '# sistema\n')
  fs.writeFileSync(path.join(business, 'BR-OPS-002-version-propia.md'), '# propia\n')
  assert.ok(
    O.overrides(root).some((entry) => entry.id === 'BR-OPS-002'),
    'un archivo con otro nombre pero el mismo ID sigue siendo un override',
  )

  // `upgrade` sólo puede tocar esto.
  const paths = O.systemPaths(root)
  assert.ok(paths.includes('planning/rules/system'))
  assert.ok(paths.includes('planning/business-rules/system'))
  assert.equal(paths.some((entry) => entry.includes('acme-naming')), false, 'nada propio es reemplazable')
})

test('el changelog dice qué trae una versión antes de reemplazar system/', () => {
  const CL = require('../../engine/core/changelog')
  const text = [
    '# Changelog', '',
    '## [0.3.0] - No publicado', '- lo que viene', '',
    '## [0.2.0] - 2026-08-14', '- cambió el protocolo', '',
    '## [0.1.0] - 2026-08-01', '- primera versión', '',
  ].join('\n')

  // Sólo lo estrictamente posterior a lo instalado y hasta la versión que se recibe: repetir lo ya
  // aplicado es ruido, y anunciar lo que el paquete todavía no trae sería mentir.
  assert.deepEqual(CL.between(text, '0.1.0', '0.2.0').map((entry) => entry.version), ['0.2.0'])
  assert.equal(CL.between(text, '0.1.0', '0.2.0')[0].body, '- cambió el protocolo')
  assert.deepEqual(CL.between(text, '0.2.0', '0.3.0').map((entry) => entry.version), ['0.3.0'])
  assert.deepEqual(CL.between(text, '0.3.0', '0.3.0'), [], 'al día no imprime nada')
  assert.deepEqual(
    CL.between(text, '', '0.2.0').map((entry) => entry.version), ['0.2.0', '0.1.0'],
    'sin versión previa se muestra todo lo que llega',
  )

  // Un encabezado sin número, como [Unreleased], no se puede ordenar: se muestra siempre.
  const unreleased = ['## [Unreleased]', '- en curso', '', '## [0.1.0] - 2026-08-01', '- vieja'].join('\n')
  assert.deepEqual(CL.between(unreleased, '0.1.0', '0.2.0').map((entry) => entry.version), ['Unreleased'])

  assert.ok(CL.compare('0.10.0', '0.9.0') > 0, 'compara por número, no por texto')
  assert.equal(CL.compare('1.2.3', '1.2.3'), 0)
})

// La entrada que deja un cargo aplicado va a la versión que todavía no salió: la abre si lo publicado es
// lo más nuevo, y si ya está abierta se suma a su sección de cargos. Anotar dos veces la misma propuesta
// no la repite, aunque la viñeta haya quedado partida en dos líneas.
test('un cargo aplicado entra en la versión que todavía no salió', () => {
  const CL = require('../../engine/core/changelog')
  const root = tempRoot('cauce-changelog-')
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '2.3.0' }))
  const changelog = path.join(root, 'CHANGELOG.md')
  fs.writeFileSync(changelog, '# Changelog\n\n## [2.4.0] - 2099-01-02\n\n### Corregido\n\n- un fix\n\n'
    + '## [2.3.0] - 2099-01-01\n\n- lo publicado\n')
  const long = 'Actualizar el nombre de la fuente y anotar su versión vigente en el comentario de la entrada, '
    + 'que es lo que la próxima corrida compara'
  const note = (agent, summary) => CL.noteAgentChange(root, { agent, proposal: '2099-02.md', summary, today: 'x' })

  assert.deepEqual(note('uno', long), { version: '2.4.0', already: false }, 'la abierta es la que va por delante')
  assert.deepEqual(note('dos', 'Otra cosa'), { version: '2.4.0', already: false })
  assert.deepEqual(note('uno', long), { version: '2.4.0', already: true }, 'partida en dos líneas, no se repite')
  const [open, published] = fs.readFileSync(changelog, 'utf8').split('## [2.3.0]')
  assert.equal(open.match(/### Cargos/g).length, 1, 'una sola sección de cargos')
  assert.match(open, /- un fix\n\n### Cargos\n\n- \*\*`uno`\*\*[^]*\n- \*\*`dos`\*\*: Otra cosa/,
    'después de lo que había')
  assert.doesNotMatch(published, /uno|dos/, 'lo publicado no se toca')
  assert.ok(open.split('\n').every((line) => line.length <= 110), 'al ancho del archivo')
  // Las dos marcas tienen que estar en la misma viñeta: los nombres de propuesta se repiten entre cargos (caso 500).
  const mixed = CL.noteAgentChange(root, { agent: 'uno', proposal: '2099-03.md', summary: 'Más', today: 'x' })
  assert.deepEqual(mixed, { version: '2.4.0', already: false }, 'otra propuesta del mismo cargo')
  assert.deepEqual(CL.noteAgentChange(root, { agent: 'dos', proposal: '2099-03.md', summary: 'X', today: 'x' }),
    { version: '2.4.0', already: false }, 'el cargo y la propuesta de dos viñetas distintas no son una entrada')
})

test('el changelog del paquete cubre la versión que se publica', () => {
  const CL = require('../../engine/core/changelog')
  const repoRoot = path.resolve(__dirname, '..', '..')
  const version = require(path.join(repoRoot, 'package.json')).version
  const versions = CL.entries(CL.read(repoRoot)).map((entry) => entry.version)

  assert.ok(versions.length, 'el paquete lleva su changelog')
  assert.ok(
    versions.some((entry) => entry.startsWith(version)),
    `la versión ${version} no está documentada en CHANGELOG.md`,
  )

  // Una versión, una entrada. Resolver a mano el conflicto de cinco ramas que agregaban su renglón a
  // la misma versión dejó dos encabezados `## [0.49.0]` con fechas distintas, y `entries()` devuelve
  // uno por encabezado: quien actualizara habría visto la versión dos veces, con la mitad de las
  // novedades en cada una. El archivo se lee entero y bien formado, que es justo lo que R15 nombra.
  const repeated = versions.filter((entry, index) => versions.indexOf(entry) !== index)
  assert.deepEqual([...new Set(repeated)], [], 'ninguna versión aparece dos veces')

  // Y dentro de una versión, una sección por tipo: la misma resolución dejó dos `### Corregido`.
  for (const entry of CL.entries(CL.read(repoRoot))) {
    const sections = [...entry.body.matchAll(/^###\s+(\S+)/gm)].map((hit) => hit[1])
    assert.deepEqual(
      sections.filter((one, index) => sections.indexOf(one) !== index), [],
      `${entry.version} repite una sección`,
    )
  }
})

test('toda ruta declarada del sistema existe en el paquete', () => {
  const O = require('../../engine/core/ownership')
  const repoRoot = path.resolve(__dirname, '..', '..')

  // Un archivo del sistema que el mapeo no sabe encontrar nunca llega, y falla en silencio:
  // upgrade lo saltea con un `continue` y nadie se entera.
  const lost = O.SYSTEM_FILES
    .map((file) => ({ file, source: O.sourceOf(file) }))
    .filter(({ source }) => !fs.existsSync(path.join(repoRoot, source)))
  assert.deepEqual(lost, [], 'hay rutas del sistema que no resuelven contra el paquete')

  // Lo mismo para lo que una versión agrega, que entra por el mismo `continue` silencioso y no estaba
  // cubierto: `.gitattributes` vive sólo en el molde, así que sin su entrada en `TEMPLATE_FILES` la
  // instancia que actualiza no lo recibía y `upgrade` terminaba en verde igual.
  const missingAdded = O.addedPaths()
    .map((file) => ({ file, source: O.sourceOf(file) }))
    .filter(({ source }) => !fs.existsSync(path.join(repoRoot, source)))
  assert.deepEqual(missingAdded, [], 'una versión agrega rutas que no resuelven contra el paquete')

  for (const relative of O.RUNTIME_PATHS.concat(O.SYSTEM_COLLECTIONS)) {
    const source = O.sourceOf(relative)
    // `.ops/*` sólo existe en una instancia en modo copia; en el paquete es su origen real.
    if (relative.startsWith('.ops/')) {
      assert.equal(fs.existsSync(path.join(repoRoot, source)), true, `${relative} → ${source}`)
    }
  }
})

// El mismo texto entrando por las dos puertas, que es lo único que comprueba que quedó una sola
// lectura. `draft.md` es la superficie que una persona edita a mano: ahí se veía la diferencia.
test('el frontmatter se lee igual desde planning y desde integraciones', () => {
  const FM = require('../../engine/core/frontmatter')
  const S = require('../../engine/integrations/state')

  assert.deepEqual(FM.frontmatter('---\nepic: 001\nstatus: open\n---\n# Título\n'),
    { epic: '001', status: 'open' })
  assert.deepEqual(FM.frontmatter('---\n2fa: si\n---\n'), { '2fa': 'si' }, 'la clave admite lo que admite YAML')
  assert.deepEqual(FM.frontmatter('---\ntitle: "Con comillas"\n---\n'), { title: 'Con comillas' })

  // Frontmatter es lo que encabeza el documento: un `---` en el medio es una línea horizontal.
  assert.deepEqual(FM.frontmatter('# Título\n\n---\nepic: 001\n---\n'), {})
  assert.deepEqual(FM.frontmatter('sin frontmatter'), {})
  assert.deepEqual(FM.frontmatter(undefined), {}, 'no explota con lo que no es texto')

  // Las dos formas de llamarlo leen lo mismo; sólo cambia qué devuelven.
  const text = '---\ntask: alta\nphase: Build\n---\n'
  assert.equal(P.frontmatter(text)('phase'), 'Build')
  assert.equal(P.frontmatter(text)('inexistente'), '', 'el contrato de planning devuelve vacío, no undefined')
  assert.deepEqual(S.frontmatter(text), { task: 'alta', phase: 'Build' })
})

test('el manifiesto ausente se lee vacío y el ilegible se niega a ser leído', () => {
  const root = tempRoot('manifest-')
  // Ausente es legítimo: una instancia recién creada todavía no lo tiene, y leerlo vacío es correcto.
  assert.deepEqual(MF.read(root), {})
  assert.deepEqual(MF.readRunners(root), {})

  // Ilegible no. Vacío afirmaría que la empresa no editó nada, y `upgrade` decide con eso qué pisar.
  const file = path.join(root, '.cauce', 'manifest.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{"version":1,"files":{"AGENTS.m')
  assert.throws(() => MF.read(root), /manifest\.json: no se puede leer/)
  assert.throws(() => MF.readRunners(root), /manifest\.json: no se puede leer/, 'por cualquiera de sus lecturas')

  // Lo que sí parsea pero trae una sección de otro tipo se lee vacío en esa sección y no rompe: el
  // registro creció por versiones, y una instancia vieja no tiene todas las que hoy existen.
  fs.writeFileSync(file, JSON.stringify({ version: 1, files: { 'AGENTS.md': 'abc' }, runners: null }))
  assert.deepEqual(MF.read(root), { 'AGENTS.md': 'abc' })
  assert.deepEqual(MF.readRunners(root), {})
})

// Caso 101. Por qué sólo un entero positivo está en `validateInbox`.
test('inbox.warnLines se valida, y no declararlo es válido', () => {
  const errorsOf = (inbox) => validateOpsConfig({ ...opsConfig(), inbox }).filter((error) => error.includes('inbox'))
  assert.deepEqual(errorsOf(undefined), [], 'no declararlo es el caso normal')
  assert.deepEqual(errorsOf({ warnLines: 500 }), [])
  for (const bad of [0, -1, 2.5, '300']) {
    assert.match(errorsOf({ warnLines: bad })[0] || '', /entero mayor que cero/, `${JSON.stringify(bad)} se rechaza`)
  }
  assert.match(errorsOf({ lines: 3 })[0], /no está permitido/)
  assert.match(errorsOf([])[0], /debe ser un objeto/)
})

// Caso 394.
test('lines declara cada línea con sus repositorios, y lo que no tiene la forma se nombra', () => {
  const errorsOf = (lines) => validateOpsConfig({ ...opsConfig(), lines })
  assert.deepEqual(errorsOf({ pagos: ['backend-pagos'], auth: ['servicios/auth', 'backend-pagos'] }), [])
  assert.deepEqual(errorsOf(undefined), [], 'sin líneas es lo de siempre')
  assert.match(errorsOf(['pagos']).join('\n'), /lines debe ser un objeto/)
  assert.match(errorsOf({ Pagos: ['x'] }).join('\n'), /lines\.Pagos no es un nombre de línea/)
  assert.deepEqual(errorsOf({ pagos: [] }), [], 'una línea que todavía no trabaja ningún repositorio (caso 421)')
  assert.match(errorsOf({ pagos: 'x' }).join('\n'), /lines\.pagos debe ser una lista de repositorios/)
  for (const repo of ['../afuera', '/abs', '.', 'lines/otra', '', 3]) {
    assert.match(errorsOf({ pagos: [repo] }).join('\n'), /no es un repositorio de la carpeta de sesión/, String(repo))
  }
  assert.match(errorsOf({ pagos: ['x', 'x'] }).join('\n'), /lines\.pagos repite un repositorio/)
})
