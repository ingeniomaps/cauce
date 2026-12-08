'use strict'

// Se asercia la **forma** de cada campo y no sólo que haya algo, y ésa es la decisión de esta suite. Lo
// que el comando devuelve no lo lee una persona: el recorrido lo interpola en el preámbulo que reenvía a
// cada subagente, así que un campo con la forma cambiada —una ruta sin su nombre, un límite con el
// encabezado pegado— no rompe nada visible y altera lo que decenas de agentes leen como sus límites.
//
// Qué deriva y de dónde lo explica el módulo; acá no se repite.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Una instancia de verdad y no un directorio a mano: lo que este comando promete es leer lo que `init`
// deja, así que fabricar el fixture le sacaría al verde justamente lo que tiene que sostener.
function instance(prefix, mode = 'sidecar') {
  const base = tempRoot(prefix)
  const target = path.join(base, 'demo-ops')
  const created = run(['init', target, '--name', 'Demo', '--mode', mode])
  assert.equal(created.status, 0, created.stderr)
  return target
}

const contractOf = (root, extra = []) => {
  const result = run(['contract', root, '--json', ...extra])
  return { result, value: result.status === 0 ? JSON.parse(result.stdout) : null }
}

test('contract trae las ramas vivas que el proyecto declara, y ninguna si no declara (caso 533)', () => {
  const root = instance('cauce-contract-vivas-')
  assert.deepEqual(contractOf(root).value.liveBranches, [])
  const file = path.join(root, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  config.runner.liveBranches = ['develop', 'production']
  fs.writeFileSync(file, JSON.stringify(config, null, 2))
  assert.deepEqual(contractOf(root).value.liveBranches, ['develop', 'production'])
})

test('contract lee runner.commitToLiveBranch cuando el proyecto lo declara', () => {
  const root = instance('cauce-contract-live-')
  const file = path.join(root, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  config.runner.commitToLiveBranch = true
  fs.writeFileSync(file, JSON.stringify(config, null, 2))
  assert.equal(contractOf(root).value.commitToLiveBranch, true)
  // Y lo dice a quien lo lee sin `--json`, que es donde una persona comprueba qué quedó declarado.
  assert.match(run(['contract', root]).stdout, /commit por tarea, también en la rama viva/)
})

test('contract deriva del disco los diez campos que el recorrido pedía a un modelo', () => {
  const root = instance('cauce-contract-')
  const { result, value } = contractOf(root)
  assert.equal(result.status, 0, result.stderr)

  assert.equal(value.rootOk, true, 'los cuatro archivos están: init los deja')
  assert.equal(typeof value.project, 'string')
  assert.ok(value.project, 'el nombre del proyecto sale de ops.config.json')
  // La forma la fija el preámbulo que las consume —`workspaceRoots es el límite completo de escritura`—,
  // así que se asercia la forma y no sólo que haya algo.
  assert.ok(Array.isArray(value.workspaceRoots) && value.workspaceRoots.length >= 1)
  for (const entry of value.workspaceRoots) assert.match(entry, /^.+ → .+$/, entry)
  assert.equal(typeof value.maxTaskHours, 'number')
  assert.equal(typeof value.commitPerTask, 'boolean')
  assert.equal(typeof value.humanCheckpoint, 'boolean')
  assert.equal(value.commitToLiveBranch, false, 'el molde no pide commitear en la rama viva')
  assert.equal(value.milestoneReview, true, 'el molde prende la revisión del rango del hito (caso 680)')
  // Sin `verify` declarado no hay gate que nombrar, y la lista vacía significa eso y no «no lo miré».
  assert.deepEqual(value.gates, [], 'el molde no declara verify en ninguna raíz')
  assert.ok(value.contracts.includes('Contratos'), 'la sección de PROTOCOL.md viaja entera')
  assert.ok(Array.isArray(value.boundaries))
})

// Un límite es lo que el runner puede, debe o nunca hace. La sección trae además tres párrafos que
// **explican** —por qué una recurrencia vencida no es una excepción, dónde se decide publicar, que todo
// eso rige sin escribir nada—: prosa dirigida a una persona, que ningún agente puede obedecer.
//
// La diferencia importa porque `SCOPE()` une esta lista con `; ` y la reenvía a **cada** subagente. Partir
// por oración metía los seis y los conectores sueltos, y el preámbulo pasaba de una enumeración a dos mil
// caracteres de markdown. Se corta por el sujeto y no por la posición: los tres que enuncian empiezan
// nombrando al runner o su deber, que es vocabulario cerrado como el de `lane` (caso 154).
test('contract separa el límite que se obedece de la prosa que lo explica', () => {
  const root = instance('cauce-contract-limites-')
  const { result, value } = contractOf(root)
  assert.equal(result.status, 0, result.stderr)

  assert.equal(value.boundaries.length, 3,
    `enuncian tres; llegaron ${value.boundaries.length}:\n  ${value.boundaries.join('\n  ')}`)
  for (const one of value.boundaries) assert.match(one, /^(El runner|Debe|Nunca)/, one)
  const joined = value.boundaries.join(' ')
  assert.doesNotMatch(joined, /Eso rige sin que nadie/, 'un conector no es un límite')
  assert.doesNotMatch(joined, /^Autonomía/, 'el encabezado tampoco, y se pegaba al primero')
  assert.doesNotMatch(joined, /BR-OPS-002/, 'razonar sobre una regla no es enunciarla')
  // El tamaño es la mitad del punto: esto se reenvía por subagente, no se lee una vez.
  assert.ok(joined.length < 800, `tiene que caber en el preámbulo, y mide ${joined.length} B`)
})

// El molde no declara excepciones —su sección explica cómo escribirlas—, así que ninguna es el resultado
// correcto y no un vacío que haya que rellenar. El prompt que esto reemplaza lo decía igual: «si su
// sección sigue como la trae el molde, no inventes ninguna».
test('contract no toma por excepción del proyecto la instrucción del molde', () => {
  const root = instance('cauce-contract-molde-')
  const { value } = contractOf(root)
  const joined = value.boundaries.join(' ')
  assert.doesNotMatch(joined, /Acá va lo que este proyecto amplía/, 'eso le habla a quien escribe')
  assert.doesNotMatch(joined, /Eso no depende del proyecto/)
})

test('contract no inventa un gate ni lo omite: sale de las raíces que declaran verify', () => {
  const root = instance('cauce-contract-gates-')
  const config = path.join(root, 'ops.config.json')
  const value = JSON.parse(fs.readFileSync(config, 'utf8'))
  value.workspaceRoots = [
    { name: 'api', path: '../api', verify: 'npm test' },
    { name: 'web', path: '../web' },
  ]
  fs.writeFileSync(config, JSON.stringify(value, null, 2))

  const { result, value: contract } = contractOf(root)
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(contract.gates, ['../api → npm test'], 'sólo la raíz que lo declara')
  assert.deepEqual(contract.workspaceRoots, ['api → ../api', 'web → ../web'], 'las dos, declaren o no')
})

// Las dos mitades del criterio de falla, que el módulo justifica: acá se fija que sean dos y no una. Se
// asercia el texto del error y no sólo el código de salida, porque lo que vuelve accionable a este bloqueo
// es que nombre la sección — un «no se pudo derivar el contrato» manda a mirar los cuatro archivos.
test('contract falla nombrando la sección que falta, y sólo en lo que el motor garantiza', () => {
  const root = instance('cauce-contract-roto-')
  const agents = path.join(root, 'AGENTS.md')
  fs.writeFileSync(agents, fs.readFileSync(agents, 'utf8').replace(/^## Autonomía$/m, '## Otra cosa'))

  const { result } = contractOf(root)
  assert.notEqual(result.status, 0, 'entregar límites vacíos a cada subagente es peor que parar')
  assert.match(result.stderr, /Autonomía/, 'nombra la sección, que es lo que hace falta para arreglarlo')
  assert.match(result.stderr, /AGENTS\.md/, 'y en qué archivo')
})

// Caso 344. Un repositorio que ya traía su `AGENTS.md` —el que lee Codex— entra con `init --force`, que lo
// conserva. Eran tres comandos y ninguno decía la salida hasta el tercero: `init` terminaba en «creado»,
// `contract` mandaba a un `upgrade` que tampoco lo reponía, y recién ése nombraba `--force`.
test('adoptar un repositorio con AGENTS.md propio dice desde init cómo recuperar el contrato', () => {
  const root = path.join(tempRoot('cauce-contract-adoptado-'), 'producto')
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(path.join(root, 'AGENTS.md'), '# mío\n')

  const created = run(['init', root, '--name', 'Demo', '--mode', 'embedded', '--force', '--no-install'])
  assert.equal(created.status, 0, created.stderr)
  assert.match(created.stdout, /AGENTS\.md se conservó y no trae la sección ## Autonomía/)
  assert.match(created.stdout, /ops upgrade --force/, 'init nombra la salida')
  assert.match(created.stdout, /organization\/workspace\.md/, 'y dónde va lo propio antes de pisarlo')
  assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), '# mío\n', 'avisar no es pisar')

  const broken = run(['contract', root])
  assert.equal(broken.status, 2)
  assert.match(broken.stderr, /ops upgrade --force/)
  assert.match(broken.stderr, /organization\/workspace\.md/)
  // Lo que se quita: mandar a un `upgrade` a secas, que conserva el archivo y deja todo como estaba.
  assert.doesNotMatch(broken.stderr, /corrélo para restaurarlo/)

  // Y la salida que nombran funciona: después de ella el contrato sale.
  assert.equal(run(['upgrade', root, '--force']).status, 0)
  assert.equal(contractOf(root).result.status, 0)
})

test('un init sobre un directorio vacío no avisa nada de secciones', () => {
  const root = path.join(tempRoot('cauce-contract-limpio-'), 'demo-ops')
  const created = run(['init', root, '--name', 'Demo', '--mode', 'sidecar', '--no-install'])
  assert.equal(created.status, 0, created.stderr)
  assert.doesNotMatch(created.stdout, /se conservó y no trae la sección/)
})

test('contract tolera que el proyecto no declare excepciones, que es un estado legítimo', () => {
  const root = instance('cauce-contract-sin-excepciones-')
  const workspace = path.join(root, 'organization', 'workspace.md')
  fs.writeFileSync(workspace, '# Workspace\n\nSin excepciones declaradas.\n')

  const { result, value } = contractOf(root)
  assert.equal(result.status, 0, result.stderr)
  assert.ok(value.boundaries.length, 'los del toolkit siguen viajando: son los que rigen sin escribir nada')
})

test('contract dice qué archivo falta en vez de contestar un contrato a medias', () => {
  const root = instance('cauce-contract-sin-protocolo-')
  fs.unlinkSync(path.join(root, 'planning', 'PROTOCOL.md'))

  const { result } = contractOf(root)
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /PROTOCOL\.md/)
})

// Leer el contrato no puede cambiarlo: el comando lo corre un recorrido en cada arranque.
test('contract no escribe nada', () => {
  const root = instance('cauce-contract-solo-lectura-')
  const earlier = run(['contract', root, '--json'])
  assert.equal(earlier.status, 0, earlier.stderr)
  const footprint = fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8')
  const later = run(['contract', root, '--json'])
  assert.equal(later.stdout, earlier.stdout, 'dos lecturas seguidas dan lo mismo')
  assert.equal(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'), footprint)
})

// Un límite que el proyecto escribe y ningún agente recibe es el modo de fallo caro de este comando: la
// lista sale más corta y se lee igual de completa, así que nadie lo nota hasta que un agente hace lo que
// ese límite prohibía (caso 157). Se cierra por dos lados —una marca que se lee en vez de deducirse, y un
// aviso para lo que no entre por ninguno— y los dos se prueban acá.
const withException = (root, text) => {
  const file = path.join(root, 'organization', 'workspace.md')
  fs.writeFileSync(file, `${fs.readFileSync(file, 'utf8')}\n${text}\n`)
}

test('un límite declarado bajo ### Límites llega sin imitar la gramática del molde', () => {
  const root = instance('cauce-contract-marcado-')
  const earlier = contractOf(root).value.boundaries.length
  withException(root, '### Límites\n\n- En `api/` no se tocan migraciones sin aprobación de datos.')
  const { value } = contractOf(root)
  assert.equal(value.boundaries.length, earlier + 1, `llegó: ${value.boundaries.join(' | ')}`)
  assert.ok(value.boundaries.some((one) => /migraciones/.test(one)), 'y es el que el proyecto escribió')
})

// Un ejemplo que viaja al preámbulo de cada subagente como límite real es peor que no traer ninguno:
// nadie escribió esa regla y todos la obedecerían. Lo que lo evita es que el molde lo deje comentado, así
// que lo que se fija es eso —que el molde no declare ninguno vivo— y no el filtro que lo implementa.
test('el molde no declara ningún límite vivo, para que su ejemplo no se obedezca', () => {
  const root = instance('cauce-contract-ejemplo-')
  const { value } = contractOf(root)
  assert.equal(value.boundaries.some((one) => /migraciones/.test(one)), false,
    `el ejemplo se filtró: ${value.boundaries.join(' | ')}`)
  assert.equal(value.boundaries.length, 3, 'siguen siendo los tres que enuncia AGENTS.md')
  // Y el archivo del molde lo tiene comentado, que es lo único que lo sostiene: descomentarlo lo
  // convierte en un límite de verdad, y eso tiene que ser una decisión de quien lo escribe.
  const text = fs.readFileSync(path.join(root, 'organization', 'workspace.md'), 'utf8')
  assert.match(text, /<!--\s*-\s+En `api\/`/, 'el ejemplo vive comentado en el molde')
})

// La rama que nadie ejercía: un `ops.config.json` ilegible tiene que nombrar el error de JSON en vez de
// contestar un contrato a medias, que es lo que hace el resto del comando cuando algo falta.
test('contract dice qué tiene de malo un ops.config.json ilegible', () => {
  const root = instance('cauce-contract-json-')
  fs.writeFileSync(path.join(root, 'ops.config.json'), '{ "project": ')
  const { result } = contractOf(root)
  assert.notEqual(result.status, 0, 'no contesta un contrato sobre un archivo que no pudo leer')
  assert.match(result.stderr, /ops\.config\.json no se pudo leer como JSON/, result.stderr)
})

// Lo que no entra por ninguno de los dos caminos deja de perderse en silencio. Se asercia el párrafo
// citado y no sólo que haya un aviso: sin la cita, quien lo lee no sabe cuál de sus límites se perdió.
test('check nombra el párrafo del proyecto que no llega a los agentes', () => {
  const root = instance('cauce-contract-aviso-')
  withException(root, 'En `api/` no se tocan migraciones sin aprobación de datos.')
  // Los avisos de `check` salen por `stderr` —`console.warn`—, no por `stdout`, que lleva el veredicto.
  // Buscarlos en el canal equivocado deja la prueba en rojo sobre un aviso que sí se emitió.
  const done = run(['check', path.join(root, 'planning')])
  assert.match(done.stderr, /workspace\.md/, done.stderr)
  assert.match(done.stderr, /migraciones/, 'cita el párrafo perdido, no sólo su cantidad')
})

// Y no avisa del molde intacto, que es lo que lo vuelve un aviso y no ruido: uno que salta siempre se
// termina apagando, y con él se apaga el día que de verdad había algo.
test('check no avisa sobre la prosa que el molde trae', () => {
  const root = instance('cauce-contract-silencio-')
  const done = run(['check', path.join(root, 'planning')])
  assert.equal(/no llegan a los agentes/.test(done.stderr), false, done.stderr)
})

// Hacer lo que el 157 pide subía el aviso en dos en vez de bajarlo; por qué, en `marked()` y en el
// filtro de `warnings` (caso 159). Acá se fija el veredicto que se ve desde afuera.
//
// El orden de las aserciones no es decorativo: la primera es la que impide arreglar esto callando todo,
// y por eso la prosa de afuera se escribe antes del bloque, que es como queda cuando una persona agrega
// el suyo al final del archivo.
test('declarar un límite lo saca del aviso, y la prosa de afuera sigue entrando', () => {
  const root = instance('cauce-contract-declarado-')
  withException(root, 'Esto lo escribió el proyecto y es un límite que nadie declaró todavía.')
  withException(root, '### Límites\n\nLo de arriba es la razón, para una persona; esto es lo que viaja.\n\n'
    + '- En `api/` no se tocan migraciones sin aprobación de datos.\n- No se empuja a la rama viva.')
  const done = run(['check', path.join(root, 'planning')])

  assert.match(done.stderr, /Esto lo escribió el proyecto/, 'la prosa de afuera sigue avisando')
  assert.equal(/migraciones/.test(done.stderr), false, 'una viñeta declarada no es un límite perdido')
  assert.equal(/Lo de arriba es la razón/.test(done.stderr), false,
    'ni la prosa que presenta el bloque, que es la que sube el número al adoptarlo')
  assert.match(done.stderr, /1 párrafo\(s\)/, 'y queda contado el único que de verdad no llega')

  // La otra mitad del caso: el aviso mandaba a imitar la gramática, que es justo lo que el 157 existe
  // para no tener que hacer. Se asercia por ausencia porque cambiar el texto es una quita —el camino
  // viejo deja de recomendarse— y lo nuevo podría aparecer con lo viejo todavía puesto.
  assert.match(done.stderr, /va como viñeta bajo `### Límites`/, 'manda al camino declarado')
  assert.equal(/porque no arrancan con «El runner»/.test(done.stderr), false,
    'y ya no manda a imitar la gramática, que es el camino que el 157 vino a evitar')
})

// Por qué una viñeta es la viñeta entera está junto a `marked` (engine/cli/contract.js). Las dos mitades
// —lo que viaja y lo que se avisa— van en un caso solo porque arreglar una sin la otra deja la mentira
// del otro lado, y eso sólo se ve mirándolas juntas: el límite completo viajando con el aviso todavía
// pidiéndolo, o el aviso callado sobre un límite que sigue cortado (caso 168).
test('un límite escrito en dos líneas viaja entero y no vuelve como párrafo perdido', () => {
  const root = instance('cauce-contract-dos-lineas-')
  const earlier = contractOf(root).value.boundaries.length
  withException(root, '### Límites\n\n'
    + '- **Escrituras a la tienda real** —crear, editar o borrar productos, pedidos o\n'
    + '  configuración— no las hace un runner, aunque la tarea esté promovida.\n'
    + '- **Una viñeta de una línea** llega entera, como siempre.')
  const { value } = contractOf(root)

  assert.equal(value.boundaries.length, earlier + 2, `llegaron: ${value.boundaries.join(' | ')}`)
  const cut = value.boundaries.find((one) => /Escrituras a la tienda real/.test(one))
  assert.match(cut, /no las hace un runner, aunque la tarea esté promovida\.$/,
    'el límite llega hasta el final: lo que decide está en la segunda línea')

  // Y el aviso deja de reclamar la continuación de algo que sí se declaró.
  const done = run(['check', path.join(root, 'planning')])
  assert.doesNotMatch(done.stderr, /no llegan a los agentes/,
    `avisó sobre una viñeta declarada: ${done.stderr}`)
})

// Por qué se descuenta está junto a `limits` (caso 203). Entre las dos primeras listas sólo cambia cómo
// empieza la primera viñeta, que era lo que decidía la copia; la tercera cruza este caso con el 168.
test('una lista declarada llega una vez, empiece como empiece su primera viñeta', () => {
  for (const list of [
    '- El runner no toca migraciones en `api/` sin aprobación de datos.\n- Nunca publica en `main`.',
    '- En `api/` el runner no toca migraciones sin aprobación de datos.\n- Nunca publica en `main`.',
    '- El runner no toca migraciones en `api/` sin aprobación\n  de datos.\n- Nunca publica en `main`.',
  ]) {
    const root = instance('cauce-contract-lista-')
    const earlier = contractOf(root).value.boundaries.length
    withException(root, `### Límites\n\n${list}`)
    const { boundaries } = contractOf(root).value
    assert.equal(boundaries.length, earlier + 2, `llegaron:\n  ${boundaries.join('\n  ')}`)
    for (const one of boundaries) {
      assert.equal(boundaries.some((other) => other !== one && other.includes(one)), false,
        `«${one}» llegó también dentro de otro límite`)
    }
  }
})

// Plegar tiene un borde que no se escribe solo: una línea en blanco cierra la viñeta. Sin eso, la prosa
// que venga después queda pegada al último límite —y encima deja de avisarse, porque plegar la cuenta
// como declarada—, así que un párrafo que nadie declaró pasaría a regir sobre cada subagente.
test('una línea en blanco cierra la viñeta: lo que sigue no se pega al último límite', () => {
  const root = instance('cauce-contract-blanco-')
  withException(root, '### Límites\n\n'
    + '- En `api/` no se tocan migraciones sin aprobación de datos.\n'
    + '\n'
    + 'Esto es prosa que nadie declaró como límite.')
  const { value } = contractOf(root)

  const declared = value.boundaries.find((one) => /migraciones/.test(one))
  assert.ok(declared, `no llegó el declarado: ${value.boundaries.join(' | ')}`)
  assert.doesNotMatch(declared, /prosa que nadie declaró/, 'la prosa de abajo no es parte del límite')
  assert.equal(value.boundaries.some((one) => /prosa que nadie declaró/.test(one)), false,
    'ni llega como un límite propio')

  // Y sigue avisándose, que es la mitad que el plegado podría haber apagado sin que nada lo note.
  const done = run(['check', path.join(root, 'planning')])
  assert.match(done.stderr, /no llegan a los agentes/)
  assert.match(done.stderr, /prosa que nadie declaró/, 'y cita el párrafo que de verdad se pierde')
})

// Caso 394: lo que recibe el recorrido para leer `/autobuild <nombre>`, en los dos estados de la instancia.
test('contract lista las líneas declaradas, y sin líneas no trae el campo', () => {
  const root = instance('cauce-contract-lineas-')
  assert.equal('lines' in contractOf(root).value, false)
  assert.doesNotMatch(run(['contract', root]).stdout, /líneas/)
  const file = path.join(root, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, lines: { pagos: ['api'], auth: ['api', 'web'] } }, null, 2))
  assert.deepEqual(contractOf(root).value.lines, ['pagos', 'auth'])
  assert.match(run(['contract', root]).stdout, /^líneas {5}pagos, auth$/m)
})

// Caso 409: qué parte del Mapa real viaja y cuándo no viaja nada. El porqué está en `workspaceMap`.
test('contract lleva el Mapa real que escribió el proyecto, y nada si sigue siendo el del molde', () => {
  const root = instance('cauce-contract-mapa-')
  const { value: plain } = contractOf(root)
  assert.equal('map' in plain, false, 'el texto del molde no es un mapa')

  const file = path.join(root, 'organization', 'workspace.md')
  const text = fs.readFileSync(file, 'utf8')
  const start = text.indexOf('## Mapa real')
  const end = text.indexOf('\n## ', start + 1)
  fs.writeFileSync(file, `${text.slice(0, start)}## Mapa real\n\n<!-- nota para quien edita -->\n`
    + '- app → `../app`: Next.js. Estilos y tokens en `src/styles/_variables.scss`.\n'
    + '- api → `../api`: Go. Rutas en `cmd/api/routes.go`.\n'
    + text.slice(end))
  const { value } = contractOf(root)
  assert.equal(value.map, '- app → `../app`: Next.js. Estilos y tokens en `src/styles/_variables.scss`.\n'
    + '- api → `../api`: Go. Rutas en `cmd/api/routes.go`.', 'textual, sin el encabezado ni los comentarios')
  assert.match(run(['contract', root]).stdout, /^mapa {7}2 línea\(s\) de organization\/workspace\.md$/m)
})

test('contract lleva reviewExempt cuando el proyecto lo declara, y no lo inventa cuando no', () => {
  const root = instance('cauce-contract-exempt-')
  assert.equal(contractOf(root).value.reviewExempt, undefined)
  const file = path.join(root, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  config.reviewExempt = ['**/*.lock', '**/__snapshots__/**']
  fs.writeFileSync(file, JSON.stringify(config, null, 2))
  assert.deepEqual(contractOf(root).value.reviewExempt, ['**/*.lock', '**/__snapshots__/**'])
})

test('validate rechaza un reviewExempt que no es una lista de patrones', () => {
  const C = require('../../engine/config/validate')
  const base = { project: 'x', mode: 'embedded' }
  for (const bad of [['**/*.lock', ''], '**/*.lock', [3]]) {
    assert.ok(C.validateOpsConfig({ ...base, reviewExempt: bad }).some((one) => /reviewExempt/.test(one)),
      JSON.stringify(bad))
  }
  assert.ok(!C.validateOpsConfig({ ...base, reviewExempt: ['**/*.lock'] }).some((one) => /reviewExempt/.test(one)))
  for (const all of ['**', '**/*', '**/**', '**/**/**', ' ** ']) {
    assert.ok(C.validateOpsConfig({ ...base, reviewExempt: ['**/*.lock', all] })
      .some((one) => /no puede eximir todo el diff/.test(one)), `${all} eximió todo`)
  }
})
