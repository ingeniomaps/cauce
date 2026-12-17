'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')

// Los guards resuelven su raíz ops mirando el entorno antes que la entrada: `OPS_ROOT`, que exporta
// `run-hook.sh` para que un guard encuentre su motor desde cualquier carpeta, y `CLAUDE_PROJECT_DIR`,
// que pone el runner. Estas pruebas crean instancias temporales y esperan que el guard resuelva esa,
// así que heredar cualquiera de las dos las hace medir este repositorio en vez de lo que montaron.
//
// No es hipotético: el guard de verify corre la suite antes de cada commit de código y exporta la
// primera, y cinco pruebas de guards fallaban sólo por estar commiteando. Se limpia una vez, antes de
// que cualquier prueba se registre, y el resto del entorno llega intacto.
delete process.env.OPS_ROOT
delete process.env.CLAUDE_PROJECT_DIR
// Y la carpeta de Claude Code: puesta, manda sobre el `HOME` con que estas pruebas aíslan lo de Claude (caso 572).
delete process.env.CLAUDE_CONFIG_DIR

// Todo lo temporal de la suite cuelga de un solo directorio por corrida, por dos razones distintas.
//
// Nadie los borraba: cada prueba dejaba el suyo en el tmp del sistema, y después de unos meses eran
// cientos. Colgando de una sola raíz, se limpian con un borrado al salir.
//
// Y `os.tmpdir()` no es nuestro. `planning-drift` deja ahí el marcador de la sesión que ya bloqueó,
// `cauce-drift-<sesión>`, y una prueba que creaba `cauce-drift-XXXXXX` podía ocupar ese nombre: el
// guard lo encontraba, daba la sesión por avisada y dejaba de bloquear sin que nada fallara. Un nivel
// de anidamiento vuelve imposible el choque, que es mejor que acordarse de no repetir un prefijo.
//
// Por su ruta real, porque en macOS el temporal (`/var/folders/…`) y `/var/tmp` cuelgan de un enlace,
// `/var` → `/private/var`, y git y el motor devuelven la ruta real: una prueba que compara la ruta que
// armó con la que le contestan fallaba ahí y pasaba en Linux, donde no hay enlace. Eran 60 de las 64
// fallas de la puerta local en una Mac.
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `cauce-test-${process.pid}-`)))

process.on('exit', () => fs.rmSync(ROOT, { recursive: true, force: true }))

// La confianza de los hooks de Codex vive bajo el home, y `doctor . codex` la lee (caso 434). Sin esto, toda prueba que
// corre `doctor` leía el `~/.codex` de quien la corre (R23), y el resultado dependía de qué había confiado esa persona.
// Un `CODEX_HOME` vacío es el de una instalación recién hecha, que es lo que las pruebas miden.
process.env.CODEX_HOME = path.join(ROOT, 'codex-home')

// El candado de verify, de esta corrida y no de la máquina: por qué, en `engine/hooks/machine-lock.js`.
process.env.CAUCE_VERIFY_LOCK = path.join(ROOT, 'verify.lock')

// El nombre del banco es el que pidió la prueba más un contador, y **no** el sufijo aleatorio que
// agrega mkdtemp. La aleatoriedad no le servía a nadie —`ROOT` ya es único por proceso y el contador
// alcanza para no chocar dentro de él— y sí decidía si una prueba pasaba: la suite aísla lo que cada
// prueba mide filtrando la salida de `check` por substring, y esa salida empieza con la ruta del banco.
// `/adr\//` casó `…/cauce-test-3343382-w1cadr/` y dejó entrar un error de `integrations` a una prueba de
// ADR. Falla una vez cada muchas corridas y se lee como un hipo del entorno, que es lo caro: el error de
// `integrations` sale **siempre** en un banco que sólo copia `planning/`, y lo azaroso era el filtro.
//
// Lo que esto no cierra, y es visible: un nombre que la prueba elija y que contenga lo que ella misma
// filtra colisiona igual. Determinista y a la vista de quien lo escribe, que es otra cosa. Caso 085.
let banks = 0

function bank(base, name) {
  banks += 1
  const dir = path.join(base, `${name}${banks}`)
  fs.mkdirSync(dir)
  return dir
}

function tempRoot(name) {
  return bank(ROOT, name)
}

// Un banco para lo que se mide **fuera** del temporal del sistema. `shell-boundary` exime `os.tmpdir()`
// por diseño —es donde el runner deja lo que no va al repositorio—, así que una prueba suya montada con
// `tempRoot` mide la exención y no la regla: pasa siempre y parece que el defecto no existe. Ya pasó al
// reproducir el 033, y volvió a pasar con el 041.
//
// Cuelga de `/var/tmp` y **no del home**, que es donde colgaba y lo que R23 prohíbe. `/var/tmp` cumple lo
// único que hacía falta —no ser `os.tmpdir()`— sin quedar en ninguna ruta que a alguien le importe (caso 080).
const OUTSIDE_BASE = '/var/tmp'
fs.mkdirSync(OUTSIDE_BASE, { recursive: true })
const OUTSIDE = fs.realpathSync(fs.mkdtempSync(path.join(OUTSIDE_BASE, `cauce-test-${process.pid}-`)))

process.on('exit', () => fs.rmSync(OUTSIDE, { recursive: true, force: true }))

function outsideTempRoot(name) {
  return bank(OUTSIDE, name)
}

// Qué se puede borrar, decidido **sin tocar el disco**. Es una función de cadenas a propósito, y ésa es
// la parte que importa: probarla con las rutas que jamás hay que borrar —`/`, la raíz de un repositorio,
// un home— no puede borrar nada, porque no hay `rmSync` en ninguna parte de este camino.
//
// La versión anterior de esta comprobación vivía adentro del borrado, así que la prueba que la ejercía le
// pasaba rutas reales y peligrosas a la función que borra. Con la comprobación apagada por una mutación,
// esa prueba **borró el repositorio**. Dos veces, el 2026-09-10. Separar decidir de borrar es lo que hace
// que apagar el decisor no destruya nada: lo peor que pasa es que una aserción falle (caso 080).
//
// Devuelve el motivo en vez de un booleano porque quien se niega tiene que poder decir qué iba a borrar y
// contra qué lo comparó: un rechazo mudo deja sin saber de qué se salvó ni por qué la ruta salió mal.
function undeletable(target, roots) {
  const resolved = path.resolve(String(target || ''))
  // Descendiente estricto: con el separador puesto, ninguna raíz desechable se borra a sí misma, y
  // `/tmp-de-otro` deja de parecer parte de `/tmp`.
  if (roots.some((base) => resolved.startsWith(path.resolve(base) + path.sep))) return null
  return `borrado abortado: ${resolved} no cuelga de ningún banco desechable.\n`
    + `Desechables: ${roots.join(' · ')}`
}

// Las raíces desechables de esta suite. Ninguna es un árbol de trabajo: el temporal del sistema, el
// scratch de `/var/tmp` y el banco que se recrea en cada corrida. El temporal va también por su ruta real,
// que en macOS es otra cadena y la misma carpeta.
const DISPOSABLE = [
  os.tmpdir(), fs.realpathSync(os.tmpdir()), OUTSIDE, path.join(path.resolve(__dirname, '..', '..'), '.cauce-eval'),
]

// Y el borrado, que es la otra mitad y no decide nada.
function discard(target) {
  const refusal = undeletable(target, DISPOSABLE)
  if (refusal) throw new Error(refusal)
  fs.rmSync(path.resolve(target), { recursive: true, force: true })
}

// La identidad de git de las pruebas que arman una instancia, sin el mantenimiento automático: `git commit` lo lanza
// suelto y reempaqueta el repositorio mientras la prueba lo clona, y en macOS el clon salía cortado. Es el mismo
// escritor de fondo que rompía el borrado del banco en `engine/cli/bench.js`, `seal`.
const QUIET_GIT = ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'maintenance.auto=false']

const CLI = path.resolve(__dirname, '..', '..', 'engine', 'cli', 'ops.js')

// El CLI se corre en un proceso aparte, que es como lo corre quien lo usa. `NODE_TEST_CONTEXT` no
// viaja: un hijo que carga `node:test` con esa variable puesta emite el reporte binario del runner en
// vez de su salida, y `verify` llega a correr el `npm run test` de la instancia que montó la prueba
// —`engine/hooks/run.js`, la rama de `package.json`—.
// `extra` existe para lo que el CLI lee del entorno y no de sus argumentos —hoy `CAUCE_OWNER` y
// `CAUCE_RUNNER`—: fijarlo desde el proceso de prueba lo dejaría puesto para todas las demás.
function run(args, cwd = path.dirname(CLI), extra = {}) {
  const env = { ...process.env, ...extra }
  delete env.NODE_TEST_CONTEXT
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env })
}

// `run` sin esperar, para lanzar dos comandos a la vez (caso 758).
function runAsync(args, cwd = path.dirname(CLI), extra = {}) {
  const env = { ...process.env, ...extra }
  delete env.NODE_TEST_CONTEXT
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, env })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk })
    child.on('error', (error) => resolve({ status: null, stdout, stderr: `${stderr}${error.message}` }))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

// El plan de un runner vive en `wip/<runner>.md`, así que una prueba tiene que fijar su runner y escribir
// donde el CLI lo va a buscar: sin fijarlo, el nombre saldría del árbol donde corre la prueba y cambiaría
// según dónde se la corra. Se fija acá y no en cada archivo porque son tres, y una razón repetida en tres
// lugares se pudre en dos de ellos.
const TEST_RUNNER = '/w/prueba'
process.env.CAUCE_RUNNER = TEST_RUNNER

const wipPath = (planning) => path.join(planning, 'wip',
  `${require('../../engine/planning/parser').wipName(TEST_RUNNER)}.md`)

function writeWip(planning, text) {
  fs.mkdirSync(path.join(planning, 'wip'), { recursive: true })
  fs.writeFileSync(wipPath(planning), text)
}

// Este repositorio puesto donde una instancia busca el paquete, que es de donde le llegan el motor y
// el catálogo. Lo que el enlace no prueba —que el tarball lleve todo— lo cubre `lifecycle.test.js`.
function linkEngine(target) {
  const scope = path.join(target, 'node_modules', '@ingeniomaps')
  fs.mkdirSync(scope, { recursive: true })
  fs.symlinkSync(path.resolve(__dirname, '..', '..'), path.join(scope, 'cauce'), 'dir')
}

// El motor un nivel arriba del target, que es el otro layout que una instancia puede tener. Existe porque
// `linkEngine` monta sólo el primero, y con un solo fixture posible la mitad de los casos no se puede
// escribir: cuál es cada layout y por qué hay dos lo dice `packagePath` (caso 158).
function linkEngineAbove(target) {
  linkEngine(path.dirname(target))
}

// Los workflows de GitHub Actions, leídos para poder **ejecutar** lo que declaran. Un paso que se
// afirma citando su texto vuelve a pasar con otra redacción igual de rota: lo que hay que fijar es
// qué hace el comando contra un repositorio de verdad.
const WORKFLOWS = path.resolve(__dirname, '..', '..', '.github', 'workflows')

function workflow(name) {
  return fs.readFileSync(path.join(WORKFLOWS, `${name}.yml`), 'utf8')
}

// El cuerpo de un paso `run: |`. El ancla es la línea que lo identifica —`id: changes`,
// `name: Open research pull request`—; con un `id` repetido entre jobs gana el primero, y son el
// mismo texto, así que probar uno prueba a los dos.
function workflowStep(source, anchor) {
  const start = source.indexOf(anchor)
  if (start < 0) return ''
  const lines = source.slice(source.indexOf('run: |', start)).split('\n').slice(1)
  const body = []
  // Diez espacios es la sangría del cuerpo de un `run: |` en estos YAML —`jobs`, el job, `steps`, el
  // paso—, así que una línea con menos ya es el paso siguiente. Es estructura del formato, no del texto.
  for (const line of lines) {
    if (line.trim() && !line.startsWith(' '.repeat(10))) break
    body.push(line.slice(10))
  }
  return body.join('\n')
}

// Una línea suelta de un paso: la que resuelve una ruta o arma una variable, con su asignación.
function workflowCommand(source, name) {
  const found = source.match(new RegExp('^\\s*' + name + '="[$][(].*[)]"$', 'm'))
  if (!found) throw new Error(`el workflow no tiene el comando que resuelve ${name}`)
  return found[0]
}

// Recorrer un árbol entero es lo que hace falta para preguntarle a una instancia qué quedó escrito, y
// lo preguntan dos suites distintas. Vive acá porque copiado se pudre una de las dos copias y nada falla.
function filesBelow(root) {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const current = path.join(root, entry.name)
    return entry.isDirectory() ? filesBelow(current) : [current]
  })
}

// Un `ops.config.json` que pasa el validador, para que cada caso escriba encima sólo el campo que mide.
// Es una fábrica y no una constante: dos suites lo usan y una lo muta, así que compartir el objeto haría
// que el orden de las pruebas cambiara lo que la otra ve.
function opsConfig() {
  return {
    $schema: '.ops/engine/schemas/ops-config.schema.json',
    project: 'Demo',
    mode: 'embedded',
    workspaceRoots: [{ name: 'main', path: '.' }],
    runner: {
      maxTaskHours: 4,
      humanCheckpointBetweenMilestones: true,
      commitPerTask: true,
      allowPush: false,
    },
  }
}

// Piso de cargos que tiene que resolver el catálogo. Está deliberadamente por debajo de los que hay
// porque lo que estas pruebas cuidan es que el catálogo llegue **entero**, no cuántos cargos
// tiene: un número exacto obligaría a tocar seis suites cada vez que se agrega uno, y
// ninguna de ellas mide eso. Estaba copiado como `40` en diez lugares, sin nada que dijera por qué.
const MIN_ROLES = 40

// Una instancia sidecar con el motor enganchado y el adaptador puesto: es el montaje de casi todo lo
// que prueba el wiring de un runner. Devuelve también `runCli`, porque el entorno limpio es parte del
// montaje: heredar `OPS_ROOT` o `CLAUDE_PROJECT_DIR` hace que el CLI mida este repositorio en vez de
// la instancia recién creada.
//
// Vive acá y no en `runners.test.js` desde que lo comparten dos suites: quién puede sumar wiring propio
// se prueba aparte de qué instala cada adaptador, y copiar el montaje lo dejaría divergir sin que nada
// fallara.
function installedProject(name, runner) {
  const base = tempRoot(name)
  const workspace = path.join(base, 'repo')
  const target = path.join(workspace, 'ops')
  fs.mkdirSync(workspace)
  const env = { ...process.env }
  for (const key of ['NODE_TEST_CONTEXT', 'OPS_ROOT', 'CLAUDE_PROJECT_DIR']) delete env[key]
  const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })
  assert.equal(runCli(['init', target, '--name', 'P', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(target)
  if (runner) assert.equal(runCli(['automation', 'install', target, runner]).status, 0)
  return { base, workspace, target, runCli, env }
}

// Hay pruebas que juzgan **el repositorio** y para eso preguntan qué está trackeado: lo que define al
// árbol es el índice de git, no lo que haya en el disco —ahí conviven los temporales de otras pruebas—.
// Corridas donde no hay `.git` no pueden contestar esa pregunta, y hasta el caso 150 fallaban con un
// mensaje que hablaba del repositorio en vez del entorno: «la suite declara 0 pruebas y el piso es 505».
//
// El caso más común no es exótico: R23 manda ejercitar en una copia lo que las pruebas invocan, y la
// copia barata —`git ls-files | tar`, `git archive`— no lleva `.git`. Con esto el salto se declara, que
// es lo que separa «acá no se puede medir» de «esto está roto».
function inRepo(at = path.resolve(__dirname, '..', '..')) {
  return spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: at, encoding: 'utf8' }).status === 0
}

// Los archivos de código del repositorio, que varias pruebas recorren igual. Vive acá y no dentro de
// cada una porque copiado se pudre una de las copias —se queda sin un directorio— y nada falla. Lo
// comparten `repo.test.js`, que juzga la forma del código, y `comments.test.js`, que juzga lo que se le
// exige a un comentario: son dos sujetos distintos sobre el mismo corpus.
function sourceFiles() {
  const root = path.resolve(__dirname, '..', '..')
  const below = (dir, out = []) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') below(file, out); continue }
      if (/\.(js|sh)$/.test(entry.name)) out.push(file)
    }
    return out
  }
  return ['engine', 'automatization', 'test', 'template'].flatMap((dir) => below(path.join(root, dir)))
}

// Un árbol de tareas montado como lo pide el modo embebido; qué cuenta como árbol, en `notTheTree` de `view.js`.
function mountTaskTree(dir, repo, branch = 'tasks') {
  fs.mkdirSync(dir, { recursive: true })
  for (const args of [['init', '-q', '-b', branch], ['remote', 'add', 'origin', repo]]) {
    const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
  }
}

module.exports = {
  TEST_RUNNER, mountTaskTree,
  wipPath,
  writeWip,
  MIN_ROLES, opsConfig, filesBelow, tempRoot, outsideTempRoot, undeletable, discard, CLI, run, runAsync,
  linkEngine, linkEngineAbove, installedProject, inRepo, sourceFiles, QUIET_GIT,
  workflow, workflowStep, workflowCommand,
}
