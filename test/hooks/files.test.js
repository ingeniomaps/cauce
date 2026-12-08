'use strict'

// Qué archivo puede tocar una herramienta: secretos, plantillas, y la prueba que juzga el cambio.

const { tempRoot } = require('../support/environment')
const { blocked, git, initRepo, chatSession, messageOf } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { execute, guards } = require('../../engine/hooks/run')

// Qué frenan los dos guards de credenciales, con los nombres conocidos y con una identidad declarada (caso 092).
test('secrets y secrets-read frenan una credencial conocida o declarada, al escribirla y al leerla', () => {
  const root = tempRoot('ops-hook-secretos-')
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.mkdirSync(path.join(root, 'organization'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded',
    workspaceRoots: [{ name: 'main', path: '.' }] }))
  const identity = path.join(tempRoot('ops-hook-secretos-casa-'), 'local-dev.env')
  fs.writeFileSync(path.join(root, 'organization', 'secrets.json'), JSON.stringify({ schemaVersion: 1,
    identities: { 'local-dev': { account: 'principal', source: 'file', file: identity } } }))
  const at = (file) => ({ cwd: root, tool_input: { file_path: file } })

  blocked('secrets', at(identity), /identidad declarada/)
  for (const file of [path.join(root, '.env'), path.join(root, 'id_ed25519'), identity]) {
    blocked('secrets-read', at(file), /leerla/)
  }
  assert.doesNotThrow(() => execute('secrets-read', at(path.join(root, '.env.example'))))
  assert.doesNotThrow(() => execute('secrets-read', at(path.join(root, 'src', 'app.js'))))
  // Las herramientas de búsqueda nombran por comodín: el `glob` del Grep de Claude y el `include_pattern`
  // del `grep_search` de Gemini (caso 104).
  blocked('secrets-read', { cwd: root, tool_input: { pattern: '.', glob: '.env*' } }, /leerla/)
  blocked('secrets-read', { cwd: root, tool_input: { pattern: '.', include_pattern: '.env' } }, /leerla/)
  assert.doesNotThrow(() => execute('secrets-read', { cwd: root, tool_input: { pattern: '.', glob: '*.md' } }))
  // Sin declaración, un nombre que no parece credencial vuelve a ser un archivo cualquiera.
  fs.rmSync(path.join(root, 'organization', 'secrets.json'))
  assert.doesNotThrow(() => execute('secrets', at(identity)))

  // Declarada con `~`, que es como el molde enseña a escribirla, se la nombra con `~` o entera y es la misma
  // identidad; el guard comparaba sin expandir la virgulilla y la forma con `~` pasaba (caso 342). No se
  // escribe nada bajo el home: el guard sólo compara rutas.
  const home = `~/.config/cauce-prueba-${process.pid}/local-dev.env`
  fs.writeFileSync(path.join(root, 'organization', 'secrets.json'), JSON.stringify({ schemaVersion: 1,
    identities: { 'local-dev': { account: 'principal', source: 'file', file: home } } }))
  const runs = (command) => ({ cwd: root, tool_input: { command } })
  for (const command of [`cat ${home}`, `cat ${home.replace('~', require('node:os').homedir())}`]) {
    blocked('secrets-shell', runs(command), /lee .*cauce-prueba.*credencial/)
  }
  assert.doesNotThrow(() => execute('secrets-shell', runs(`cat ~/.config/cauce-prueba-${process.pid}/otro.env`)))
})

test('guards de archivos protegen secretos y snapshots, pero permiten plantillas y drafts', () => {
  blocked('secrets', { tool_input: { file_path: '/project/.env.production' } }, /parece contener secretos/)
  blocked('secrets', { tool_input: { patch: '*** Begin Patch\n*** Add File: .env\n+TOKEN=x\n*** End Patch' } },
    /parece contener secretos/)
  blocked('secrets', { tool_input: { file_path: '/project/service-account.json' } }, /credenciales en texto plano/)
  assert.doesNotThrow(() => execute('secrets', { tool_input: { file_path: '/project/.env.example' } }))
  // Nombres que la herramienta escribe sola y que la lista original no cubría. Los encontró la
  // investigación semanal del cargo de seguridad corriendo el guard sobre trece nombres: `.env`
  // bloqueaba y `.npmrc`, `.netrc` e `id_rsa` pasaban, que es donde vive el token de publicación.
  for (const credential of ['.npmrc', '.netrc', 'id_rsa', 'id_ed25519', '.pypirc', 'credentials']) {
    blocked('secrets', { tool_input: { file_path: `/project/${credential}` } },
      /credenciales que su herramienta mantiene/)
  }
  // El nombre tiene que ser exacto: el límite que declara `engine/hooks/files.js`.
  assert.doesNotThrow(() => execute('secrets', { tool_input: { file_path: '/project/.npmrc.example' } }))
  blocked('integration-snapshot', { tool_input: { file_path: '/project/integrations/jira/staging/KEY-1/remote.json' } },
    /pertenece al sincronizador/)
  blocked('integration-snapshot', {
    tool_input: { file_path: '/project/integrations/jira/staging/stories/KEY-1/remote.json' },
  }, /pertenece al sincronizador/)
  const snapshotPatch = '*** Begin Patch\n'
    + '*** Update File: integrations/jira/staging/KEY-1/remote.json\n'
    + '*** End Patch'
  blocked('integration-snapshot', { tool_input: { patch: snapshotPatch } }, /pertenece al sincronizador/)
  const draft = { tool_input: { file_path: '/project/integrations/jira/staging/KEY-1/draft.md' } }
  assert.doesNotThrow(() => execute('integration-snapshot', draft))
  blocked('generated', { tool_input: { file_path: '/project/api/client_generated.go' } }, /parece código generado/)
  blocked('generated', { tool_input: { patch: '*** Begin Patch\n*** Update File: src/api.gen.ts\n*** End Patch' } },
    /parece código generado/)
  assert.doesNotThrow(() => execute('generated', { tool_input: { file_path: '/project/src/client.go' } }))
})

// Caso 565: el sufijo de plantilla detrás de un guion frenaba como un `.env` real, al editarla, al leerla y por el
// shell.
test('una plantilla .env con el sufijo tras un guion pasa, y el .env real sigue frenando', () => {
  const root = tempRoot('ops-hook-secretos-plantilla-')
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  const reads = (name) => ({ cwd: root, tool_input: { file_path: path.join(root, name) } })
  const runs = (command) => ({ cwd: '/project', tool_input: { command } })
  const templates = ['.env.local-template', '.env.production-template', '.env.production-example', '.env.local-sample']
  for (const name of templates) {
    assert.doesNotThrow(() => execute('secrets', { tool_input: { file_path: `/project/${name}` } }), name)
    assert.doesNotThrow(() => execute('secrets-read', reads(name)), name)
    assert.doesNotThrow(() => execute('secrets-shell', runs(`sed -i '/JWT/d' ${name}`)), name)
  }
  blocked('secrets-read', reads('.env.local'), /leerla/)
  for (const name of ['.env.local', '.env.production', '.env.local-templates', '.env.template-local']) {
    blocked('secrets', { tool_input: { file_path: `/project/${name}` } }, /parece contener secretos/)
  }
  blocked('secrets-shell', runs('sed -i /JWT/d .env.production'), /parece contener secretos/)
})

// Caso 577.
test('un comodín .env.* frena la lectura, por Grep y por el shell, y una plantilla con comodín sigue pasando', () => {
  const root = tempRoot('ops-hook-secretos-comodin-')
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  const search = (glob) => ({ cwd: root, tool_name: 'Grep', tool_input: { pattern: '.', glob } })
  const runs = (command) => ({ cwd: root, tool_input: { command } })
  for (const glob of ['.env.*', '**/.env.*']) blocked('secrets-read', search(glob), /es una credencial/)
  for (const command of ["rg -g '.env.*' SECRET", "grep -r SECRET --include='.env.*' ."]) {
    blocked('secrets-shell', runs(command), /credencial/)
  }
  for (const glob of ['.env.*.example', '*.md', '*']) {
    assert.doesNotThrow(() => execute('secrets-read', search(glob)), glob)
  }
  assert.doesNotThrow(() => execute('secrets-shell', runs("rg -g '*.md' SECRET")))
})

// Los tres tenían la misma forma que `secrets-read` y ninguna de sus salidas: `secrets-read` consultaba la
// aprobación desde 0.80.0 y estos frenaban sin ofrecer nada, así que escribir una credencial no se podía
// autorizar ni pidiéndolo, mientras que leerla sí (caso 117).
test('los guards de archivo dejan pasar el archivo que la persona nombró, y la credencial que confirmó', () => {
  const at = (file) => ({ tool_input: { file_path: file } })

  // Y su bloqueo no ofrece ninguna variable, porque no tienen apagado por sesión; por qué no se anuncia, en
  // `engine/hooks/approval.js`. El contraste con `secrets-read`, que sí tiene una, prueba que es condicional.
  assert.doesNotMatch(messageOf('secrets', at('/project/.env.production')), /La variable/)
  assert.match(messageOf('secrets-read', at('/project/.env')), /OPS_SECRETS_READ_OVERRIDE/)
  const chat = chatSession()
  try {
    for (const [guard, file] of [
      ['generated', '/project/api/client_generated.go'],
      ['integration-snapshot', '/project/integrations/jira/staging/KEY-1/remote.json'],
    ]) {
      assert.doesNotThrow(() => execute(guard, chat.says(`editá ${file}`)(at(file))), guard)
    }
    // Una credencial no pasa por nombrarla: la confirma la respuesta al bloqueo (caso 658).
    const secret = '/project/.env.production'
    blocked('secrets', chat.says(`editá ${secret}`)(at(secret)), /parece contener secretos/)
    assert.doesNotThrow(() => execute('secrets', chat.says('dale')(at(secret))))
  } finally { chat.close() }

  // En sesión nueva, por lo mismo que en `destructive`: lo concedido arriba se hereda y taparía el negativo.
  const other = chatSession()
  try {
    // Nombrar sin pedir no autoriza, y la negación revoca: las dos mitades que el 109 y el 116 fijaron.
    blocked('secrets', other.says('¿el /project/.env.production tiene algo raro?')(at('/project/.env.production')),
      /parece contener secretos/)
    blocked('secrets', other.says('no toques /project/.env.production')(at('/project/.env.production')),
      /parece contener secretos/)
  } finally { other.close() }
})

// El guard decide sobre el contenido entrante, así que hay dos ejes que se pueden romper por separado:
// reconocer el archivo como prueba y reconocer la marca que la apaga. Se prueban los dos, y sobre todo
// que un archivo que no es de prueba pueda decir "skip" sin que nadie lo frene.
test('guard-test-evidence no deja apagar ni borrar la prueba que juzga el cambio', () => {
  const cases = [
    ['users_test.go', 'func TestAlta(t *testing.T) { t.Skip("flaky") }'],
    ['alta.test.ts', "describe.skip('alta', () => {})"],
    ['alta.spec.js', "it.only('alta', () => {})"],
    ['tests/alta.py', '@pytest.mark.skip\ndef test_alta(): pass'],
    ['test_alta.py', '@unittest.skip("wip")\ndef test_alta(): pass'],
    ['alta_spec.rb', 'xit "alta" do end'],
    // Las formas de node:test, el runner de un proyecto sin dependencias: la opción y el contexto.
    ['alta.test.js', "test('alta', { skip: true }, () => {})"],
    ['alta.test.js', "test('alta', { todo: 'falta el fixture' }, () => {})"],
    ['alta.test.js', "test('alta', (t) => { t.skip('flaky') })"],
    ['alta.spec.js', "it('alta', function () { this.skip() })"],
  ]
  for (const [name, content] of cases) {
    blocked('test-evidence', { tool_input: { file_path: `/project/${name}`, content } }, /apaga una prueba/)
  }
  // Borrar la prueba es la otra forma de que el verde deje de significar algo.
  blocked('test-evidence', { tool_input: {
    patch: '*** Begin Patch\n*** Delete File: internal/users/alta_test.go\n*** End Patch',
  } }, /borra una prueba/)
  // Escribir una prueba de verdad no se toca, y el mismo texto fuera de una prueba tampoco: el guard
  // mira qué archivo es antes que qué dice.
  assert.doesNotThrow(() => execute('test-evidence', { tool_input: {
    file_path: '/project/users_test.go', content: 'func TestAlta(t *testing.T) { want(t, 1, alta()) }',
  } }))
  assert.doesNotThrow(() => execute('test-evidence', { tool_input: {
    file_path: '/project/src/runner.ts', content: 'export const skip = (n) => n.only',
  } }))
  // Vaciarla con la herramienta de escribir es borrarla. Escribir vacío un archivo nuevo, o uno que ya estaba
  // vacío, no le quita nada a la suite.
  const dir = tempRoot('ops-hook-vaciar-')
  fs.writeFileSync(path.join(dir, 'alta.test.js'), "test('alta', () => {})\n")
  fs.writeFileSync(path.join(dir, 'vacia.test.js'), '')
  blocked('test-evidence', { cwd: dir, tool_input: { file_path: path.join(dir, 'alta.test.js'), content: '' } },
    /borra una prueba: escribirla vacía/)
  for (const name of ['nueva.test.js', 'vacia.test.js']) {
    assert.doesNotThrow(() => execute('test-evidence', { cwd: dir, tool_input: { file_path: path.join(dir, name),
      content: '' } }), name)
  }
  // Una opción que no apaga nada no frena.
  assert.doesNotThrow(() => execute('test-evidence', { tool_input: {
    file_path: '/project/alta.test.js', content: "test('alta', { skip: false, timeout: 500 }, () => {})",
  } }))
  // Apagar una prueba puede ser correcto; lo que no puede es ser invisible.
  process.env.OPS_TEST_EVIDENCE_OVERRIDE = '1'
  try {
    assert.doesNotThrow(() => execute('test-evidence', { tool_input: {
      file_path: '/project/users_test.go', content: 't.Skip("infra")',
    } }))
  } finally {
    delete process.env.OPS_TEST_EVIDENCE_OVERRIDE
  }
})

// Caso 369: un `.mjs`, un `.cy.` o un `.e2e.` fuera de `test/` no contaban como prueba, y borrarlos pasaba.
// Qué se midió y qué queda afuera a propósito, en `isTestFile`.
test('test-evidence reconoce los nombres de prueba corrientes fuera de una carpeta de pruebas', () => {
  const remove = (name) => ({ tool_input: {
    patch: `*** Begin Patch\n*** Delete File: ${name}\n*** End Patch`,
  } })
  for (const name of ['src/a.test.mjs', 'src/a.test.cjs', 'src/a.spec.mts', 'src/a.spec.cts',
    'cypress/e2e/a.cy.ts', 'src/a.cy.js', 'src/alta.e2e.ts', 'src/alta.e2e.jsx']) {
    assert.throws(() => execute('test-evidence', remove(name)), /borra una prueba/, name)
  }
  blocked('test-evidence', { tool_input: { file_path: '/project/src/a.cy.ts', content: "it.skip('alta')" } },
    /apaga una prueba/)
  for (const name of ['scripts/load-test.js', 'src/a.fake-spec.ts', 'src/a.double-spec.ts', 'src/cypress.ts',
    'src/e2e.ts', 'src/a.test.md']) {
    assert.doesNotThrow(() => execute('test-evidence', remove(name)), name)
  }
})

// El sobre de `apply_patch` que Codex manda como `tool_input.command`, sobre lo que pasó en una sesión real:
// reescribir una migración existente. El porqué de exigir el encabezado está en `patchOf` de `engine/hooks/input.js`.
test('guard-files lee el sobre de apply_patch aunque llegue como command', () => {
  const root = tempRoot('ops-hook-patch-')
  fs.mkdirSync(path.join(root, 'planning'))
  fs.mkdirSync(path.join(root, 'migrations'))
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ mode: 'embedded' }))
  fs.writeFileSync(path.join(root, 'migrations', '001_init.sql'), 'create table pedidos (id serial);\n')

  const envelope = (body) => ({
    cwd: root,
    tool_name: 'apply_patch',
    tool_input: { command: `*** Begin Patch\n${body}\n*** End Patch` },
  })
  blocked('migrations',
    envelope('*** Update File: migrations/001_init.sql\n@@\n+alter table pedidos add column x int;'),
    /no hay repositorio con el que saber/)
  blocked('secrets', envelope('*** Add File: .env\n+AWS_SECRET_ACCESS_KEY=AKIAIOSFODNN7EXAMPLE'),
    /parece contener secretos/)

  // Un comando de shell no es un parche: sin el encabezado, `command` no se lee como contenido.
  assert.doesNotThrow(() => execute('migrations', {
    cwd: root,
    tool_input: { command: 'grep -r "*** Update File: migrations/001_init.sql" .' },
  }))
})

// Los tres de afuera son las formas en que el SQL aparece sin ser una migración: el ADR que la cita, el
// comentario que advierte que eso no se hace, el runbook que lo lista. Van los tres porque lo que se
// cuida no es una extensión sino el alcance —el porqué, en `migrations`—, y con un solo caso el próximo
// que se escriba entra igual.
test('el SQL destructivo se juzga sobre una migración, no sobre cualquier archivo', () => {
  const root = tempRoot('ops-hook-migrations-alcance-')
  fs.mkdirSync(path.join(root, 'migrations'))
  for (const outside of [
    { file_path: 'docs/adr/003-particionar-pedidos.md', content: 'La migración corre `DROP TABLE pedidos;`.' },
    { file_path: 'src/repo.js', content: '// nunca hacer DELETE FROM pedidos;' },
    { file_path: 'docs/runbook.md', content: 'Paso 4: TRUNCATE sesiones;' },
  ]) {
    assert.doesNotThrow(() => execute('migrations', { cwd: root, tool_input: outside }), outside.file_path)
  }
  // Y el guard sigue haciendo su trabajo donde le toca. Se asercia el nombre del archivo dentro del
  // mensaje y no sólo el motivo: es lo que separa este bloqueo de los tres de arriba.
  blocked('migrations', {
    cwd: root, tool_input: { file_path: 'migrations/004_drop.sql', content: 'DROP TABLE pedidos;' },
  }, /migrations\/004_drop\.sql contiene SQL destructivo/)
  // El borde que trae el alcance compartido, aserciado para que no se pierda de vista; por qué es
  // deliberado, en `migrations`.
  assert.doesNotThrow(() => execute('migrations', {
    cwd: root, tool_input: { file_path: 'sql/004_drop.sql', content: 'DROP TABLE pedidos;' },
  }))
})

// `verify` es el único cuyo objeto no es un archivo sino el commit entero: lo que se aprueba es el
// conjunto staged, o sea «autorizo commitear exactamente esto aunque el gate esté en rojo». Stagear una
// cosa más lo invalida, que es lo que lo vuelve una operación y no un permiso abierto.
test('verify se aprueba por el conjunto staged, no por un archivo', () => {
  const root = tempRoot('ops-hook-approval-verify-')
  initRepo(root)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  fs.writeFileSync(path.join(root, 'package.json'),
    JSON.stringify({ scripts: { test: 'node -e "process.exit(1)"' } }))
  fs.writeFileSync(path.join(root, 'app.js'), 'module.exports = true\n')
  git(['add', 'package.json', 'app.js'], root)
  const approve = (...files) => fs.writeFileSync(path.join(root, 'planning', '.ops-approval'),
    `${files.map((one) => path.join(fs.realpathSync(root), one)).join('\n')}\n`)
  const commit = { cwd: root, tool_input: { command: 'git commit -m x' } }

  blocked('verify', commit, /Verify falló/)
  // Aprobar una parte no alcanza: el objeto es el conjunto, no cada archivo por separado.
  approve('app.js')
  blocked('verify', commit, /Verify falló/)
  approve('app.js', 'package.json')
  assert.doesNotThrow(() => execute('verify', commit), 'el conjunto entero aprobado pasa')
  // Y en cuanto se suma un archivo, la aprobación deja de cubrirlo.
  fs.writeFileSync(path.join(root, 'otro.js'), 'module.exports = 1\n')
  git(['add', 'otro.js'], root)
  blocked('verify', commit, /Verify falló/)

  // La otra mitad del guard, que también es sobre el conjunto: una fuente cambiada sin regenerar.
  const api = tempRoot('ops-hook-approval-verify-api-')
  git(['init', '-q'], api)
  fs.mkdirSync(path.join(api, 'planning'), { recursive: true })
  fs.mkdirSync(path.join(api, 'openapi'), { recursive: true })
  fs.writeFileSync(path.join(api, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
  fs.writeFileSync(path.join(api, 'openapi', 'api.yaml'), 'openapi: 3.0.0\n')
  git(['add', 'openapi/api.yaml'], api)
  const commitApi = { cwd: api, tool_input: { command: 'git commit -m x' } }
  blocked('verify', commitApi, /OpenAPI\/Swagger/)
  fs.writeFileSync(path.join(api, 'planning', '.ops-approval'),
    `${path.join(fs.realpathSync(api), 'openapi', 'api.yaml')}\n`)
  assert.doesNotThrow(() => execute('verify', commitApi))
})

