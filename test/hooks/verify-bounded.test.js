'use strict'

// El costo y el alcance de `verify` (caso 240, R26): un gate tiene tope y se corta con todo lo que lanzó,
// corre uno por vez en la máquina, y lo que escribe no corre sobre el árbol de quien commitea.

const { tempRoot } = require('../support/environment')
const { git, initRepo, messageOf } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { execute } = require('../../engine/hooks/run')
const { holdMachine, lockFile, memoryShort } = require('../../engine/hooks/machine-lock')
const C = require('../../engine/config/validate')

// Un repositorio embedded con todo staged y nada suelto, que es lo que hace correr los gates en el árbol;
// `planning/.verify-log` va ignorado como en el molde, porque si no la segunda corrida ya iría a la copia.
function repo(name, scripts, root = {}, runner = {}) {
  const dir = tempRoot(name)
  initRepo(dir)
  fs.mkdirSync(path.join(dir, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'planning', '.keep'), '')
  fs.writeFileSync(path.join(dir, '.gitignore'), 'planning/.verify-log\n')
  fs.writeFileSync(path.join(dir, 'ops.config.json'), JSON.stringify({
    project: 'x', mode: 'embedded', workspaceRoots: [{ name: 'app', path: '.', ...root }],
    runner: { allowPush: false, ...runner },
  }))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts }))
  fs.writeFileSync(path.join(dir, 'app.js'), 'module.exports = 1\n')
  git(['add', '-A'], dir)
  return dir
}
const commit = (dir) => ({ cwd: dir, tool_input: { command: 'git commit -m x' } })
const gates = (dir) => fs.readFileSync(path.join(dir, 'planning', '.verify-log'), 'utf8')
  .split('\n').filter(Boolean).map((line) => JSON.parse(line).gate)

test('un gate que pasa el tope se corta con lo que lanzó, y el bloqueo nombra el tope', () => {
  // Un nieto deja una marca a los 2,5 s. npm le reenvía el corte a su `sh`, no al nieto, así que si el tope
  // matara sólo a npm el nieto quedaría huérfano y la marca aparecería después.
  const late = 'node -e "setTimeout(() => require(\'fs\').writeFileSync(\'TARDE\', \'\'), 2500)"; true'
  const dir = repo('cauce-verify-tope-', { test: late }, {}, { gateTimeoutMinutes: 0.02 })
  // Lo que se mide es lo que duró el gate, no el reloj: con la suite entera, parte de la espera es el
  // candado que tiene otra prueba.
  const message = messageOf('verify', commit(dir))
  assert.match(message, /test \(cortado, [\d.]+ s\): pasó el tope de 0\.02 min \(runner\.gateTimeoutMinutes/)
  assert.ok(Number(message.match(/cortado, ([\d.]+) s/)[1]) < 2.5, 'cortó antes de que el gate terminara solo')
  spawnSync('sleep', ['3'])
  assert.equal(fs.existsSync(path.join(dir, 'TARDE')), false, 'no quedó nada del gate corriendo')
})

test('sobre el árbol no corren build ni un lint con --fix; el resto sí', () => {
  const dir = repo('cauce-verify-arbol-', {
    test: 'node -e 0', lint: 'touch LINT && true --fix', typecheck: 'node -e 0', build: 'touch BUILD',
  })
  assert.doesNotThrow(() => execute('verify', commit(dir)))
  assert.deepEqual(gates(dir), ['test', 'typecheck'])
  assert.equal(fs.existsSync(path.join(dir, 'BUILD')), false)
  assert.equal(fs.existsSync(path.join(dir, 'LINT')), false)
})

test('un build que la raíz declara en su verify corre también sobre el árbol', () => {
  const dir = repo('cauce-verify-declarado-', { test: 'node -e 0', build: 'touch BUILD' },
    { verify: 'npm test && npm run build' })
  assert.doesNotThrow(() => execute('verify', commit(dir)))
  assert.deepEqual(gates(dir), ['verify'])
  assert.ok(fs.existsSync(path.join(dir, 'BUILD')))
})

test('el verify que la raíz declara reemplaza a los gates del stack, y su rojo frena el commit', () => {
  const dir = repo('cauce-verify-propio-', { test: 'touch STACK' },
    { verify: 'node -e "console.error(\'gate propio en rojo\'); process.exit(3)"' })
  assert.throws(() => execute('verify', commit(dir)),
    (error) => /Verify falló en .*verify \(exit 3.*gate propio en rojo/s.test(error.message))
  assert.deepEqual(gates(dir), ['verify'])
  assert.equal(fs.existsSync(path.join(dir, 'STACK')), false)
})

test('el verify declarado corre también cuando la sesión entra a la raíz por un enlace', () => {
  const dir = repo('cauce-verify-propio-enlace-', { test: 'node -e 0' }, { verify: 'node -e "process.exit(3)"' })
  const link = `${dir}-enlace`
  fs.symlinkSync(dir, link)
  assert.throws(() => execute('verify', commit(link)), (error) => /verify \(exit 3/.test(error.message))
  assert.deepEqual(gates(dir), ['verify'])
})

test('el verify declarado corre sobre la copia del índice, y un rojo conocido como verify no frena', () => {
  const dir = repo('cauce-verify-propio-copia-', { test: 'node -e 0' }, { verify: 'test -f app.js && exit 4' })
  fs.writeFileSync(path.join(dir, 'suelto.txt'), 'dispara la copia\n')
  assert.throws(() => execute('verify', commit(dir)), (error) => /verify \(exit 4/.test(error.message))
  fs.writeFileSync(path.join(dir, 'planning', 'gate-known-red'), 'app: verify — roto desde antes · vence 2099-01-01\n')
  assert.doesNotThrow(() => execute('verify', commit(dir)))
})

test('cada corrida anota el árbol que juzgó, el mismo que el commit grabaría', () => {
  const dir = repo('cauce-verify-arbol-juzgado-', { test: 'node -e 0' })
  assert.doesNotThrow(() => execute('verify', commit(dir)))
  const tree = spawnSync('git', ['write-tree'], { cwd: dir, encoding: 'utf8' }).stdout.trim()
  const logged = fs.readFileSync(path.join(dir, 'planning', '.verify-log'), 'utf8').split('\n').filter(Boolean)
    .map((line) => JSON.parse(line).tree)
  assert.deepEqual(logged, [tree])
})

test('sobre la copia del índice corren todos, y el árbol no se entera', () => {
  const dir = repo('cauce-verify-copia-', { lint: 'touch LINT && true --fix', build: 'touch BUILD' })
  fs.writeFileSync(path.join(dir, 'suelto.txt'), 'dispara la copia\n')
  assert.doesNotThrow(() => execute('verify', commit(dir)))
  assert.deepEqual(gates(dir), ['lint', 'build'])
  assert.equal(fs.existsSync(path.join(dir, 'BUILD')), false)
})

test('sin la memoria que pide runner.gateMinFreeMb el gate no arranca, y fuera de Linux no se mira', () => {
  const mb = 1024 * 1024
  assert.match(memoryShort(4096, { free: 1000 * mb, platform: 'linux' }),
    /hay 1000 MB de memoria libre y runner\.gateMinFreeMb en ops\.config\.json pide 4096/)
  assert.equal(memoryShort(4096, { free: 4096 * mb, platform: 'linux' }), '')
  assert.equal(memoryShort(4096, { free: 10 * mb, platform: 'darwin' }), '')
  assert.equal(memoryShort(NaN, { free: 10 * mb, platform: 'linux' }), '')
})

test('verify frena el commit sin correr ningún gate cuando no hay la memoria declarada', { skip:
  process.platform !== 'linux' && 'el freno sólo lee la memoria en Linux' }, () => {
  const dir = repo('cauce-verify-memoria-', { test: 'touch STACK' }, {}, { gateMinFreeMb: Number.MAX_SAFE_INTEGER })
  assert.throws(() => execute('verify', commit(dir)),
    (error) => /Verify no arrancó: hay \d+ MB de memoria libre y runner\.gateMinFreeMb/.test(error.message))
  assert.equal(fs.existsSync(path.join(dir, 'planning', '.verify-log')), false)
  assert.equal(fs.existsSync(path.join(dir, 'STACK')), false)
  const free = repo('cauce-verify-memoria-sobra-', { test: 'node -e 0' }, {}, { gateMinFreeMb: 1 })
  assert.doesNotThrow(() => execute('verify', commit(free)))
  assert.deepEqual(gates(free), ['test'])
})

test('el candado espera a quien lo tiene vivo, toma el de un proceso muerto y suelta sólo el suyo', () => {
  const lock = path.join(tempRoot('cauce-verify-candado-'), 'verify.lock')
  const holder = spawn('sleep', ['30'])
  try {
    fs.writeFileSync(lock, String(holder.pid))
    const started = Date.now()
    assert.throws(() => holdMachine(600, lock), (error) => error.blocked
      && new RegExp(`otro verify corre en esta máquina \\(pid ${holder.pid}\\)`).test(error.message))
    assert.ok(Date.now() - started >= 600, 'esperó antes de rendirse')
  } finally { holder.kill() }

  const dead = spawnSync('node', ['-e', '0']).pid
  fs.writeFileSync(lock, String(dead))
  const release = holdMachine(600, lock)
  assert.equal(fs.readFileSync(lock, 'utf8'), String(process.pid), 'tomó el abandonado')
  fs.writeFileSync(lock, '1')
  release()
  assert.equal(fs.readFileSync(lock, 'utf8'), '1', 'no borra el de otro')
})

test('runner.gateTimeoutMinutes se valida, y check avisa un lint con --fix', () => {
  const config = (runner) => ({ project: 'x', mode: 'embedded', workspaceRoots: [{ name: 'a', path: '.' }],
    runner: { maxTaskHours: 4, humanCheckpointBetweenMilestones: true, commitPerTask: true, allowPush: false,
      ...runner } })
  assert.ok(C.validateOpsConfig(config({ gateTimeoutMinutes: 0 }))
    .includes('ops.config.json: runner.gateTimeoutMinutes debe ser mayor que cero'))
  assert.ok(!C.validateOpsConfig(config({ gateTimeoutMinutes: 15 })).some((one) => /gateTimeout/.test(one)))
  for (const bad of [0, -1, '4096']) {
    assert.ok(C.validateOpsConfig(config({ gateMinFreeMb: bad }))
      .includes('ops.config.json: runner.gateMinFreeMb debe ser un número de MB mayor que cero'), String(bad))
  }
  assert.ok(!C.validateOpsConfig(config({ gateMinFreeMb: 2048 })).some((one) => /gateMinFreeMb/.test(one)))

  const { run } = require('../support/environment')
  const target = path.join(tempRoot('cauce-verify-check-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const product = path.resolve(target, '..')
  const warned = () => JSON.parse(run(['check', path.join(target, 'planning'), '--json']).stdout).warnings
    .some((one) => /corre lint con --fix, y verify no lo corre sobre el árbol/.test(one))
  assert.equal(warned(), false, 'sin package.json no hay nada que avisar')
  fs.writeFileSync(path.join(product, 'package.json'), JSON.stringify({ scripts: { lint: 'eslint .' } }))
  assert.equal(warned(), false, 'un lint que sólo revisa no avisa')
  fs.writeFileSync(path.join(product, 'package.json'), JSON.stringify({ scripts: { lint: 'eslint . --fix' } }))
  assert.equal(warned(), true)
  // Con su verify declarado, la raíz corre ése y no el lint del stack: el aviso ya no es cierto (caso 547).
  const file = path.join(target, 'ops.config.json')
  const read = JSON.parse(fs.readFileSync(file, 'utf8'))
  read.workspaceRoots = read.workspaceRoots.map((one) => ({ ...one, verify: 'npm test' }))
  fs.writeFileSync(file, JSON.stringify(read))
  assert.equal(warned(), false, 'con verify declarado no avisa')

  // Un tope de gate que el plazo del hook no deja cumplir se avisa (caso 772).
  const over = (minutes) => {
    fs.writeFileSync(file, JSON.stringify({ ...read, runner: { ...read.runner, gateTimeoutMinutes: minutes } }))
    return JSON.parse(run(['check', path.join(target, 'planning'), '--json']).stdout).warnings
      .filter((one) => /gateTimeoutMinutes pide/.test(one))
  }
  assert.deepEqual(over(119), [])
  assert.match(over(120)[0], /pide 120 min y verify frena el commit a los 119\.5/)
})

test('sin CAUCE_VERIFY_LOCK el candado es el de la máquina', () => {
  const previous = process.env.CAUCE_VERIFY_LOCK
  try {
    delete process.env.CAUCE_VERIFY_LOCK
    assert.equal(lockFile(), path.join(require('node:os').tmpdir(), 'cauce-verify.lock'))
  } finally { process.env.CAUCE_VERIFY_LOCK = previous }
})

test('verify usa el candado que fija CAUCE_VERIFY_LOCK, no el de la máquina', () => {
  const lock = path.join(tempRoot('cauce-verify-candado-propio-'), 'verify.lock')
  const holder = spawn('sleep', ['30'])
  const previous = process.env.CAUCE_VERIFY_LOCK
  try {
    fs.writeFileSync(lock, String(holder.pid))
    process.env.CAUCE_VERIFY_LOCK = lock
    const dir = repo('cauce-verify-candado-env-', { test: 'node -e 0' }, {}, { gateTimeoutMinutes: 0.005 })
    const message = messageOf('verify', commit(dir))
    assert.ok(message.includes(`otro verify corre en esta máquina (pid ${holder.pid})`), message)
    assert.ok(message.includes(lock), 'nombra el archivo que espera')
  } finally {
    holder.kill()
    process.env.CAUCE_VERIFY_LOCK = previous
  }
})

// Caso 333: dos raíces declaradas, una con la suite roja; se commitea desde la raíz del repo y desde adentro
// de la raíz, y corren sólo los gates de las raíces tocadas. Por qué, en `gatePlaces` de verify.js.
test('verify corre los gates de cada raíz declarada que el commit toca, no sólo los de la raíz git', () => {
  const dir = tempRoot('cauce-verify-monorepo-')
  initRepo(dir)
  fs.mkdirSync(path.join(dir, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'planning', '.keep'), '')
  fs.writeFileSync(path.join(dir, '.gitignore'), 'planning/.verify-log\n')
  fs.writeFileSync(path.join(dir, 'ops.config.json'), JSON.stringify({
    project: 'x', mode: 'embedded', runner: { allowPush: false },
    workspaceRoots: [{ name: 'api', path: 'apps/api' }, { name: 'web', path: 'apps/web' }],
  }))
  for (const [service, test] of [['api', 'node -e "process.exit(1)"'], ['web', 'node -e 0']]) {
    fs.mkdirSync(path.join(dir, 'apps', service), { recursive: true })
    fs.writeFileSync(path.join(dir, 'apps', service, 'package.json'), JSON.stringify({ scripts: { test } }))
    fs.writeFileSync(path.join(dir, 'apps', service, 'app.js'), 'module.exports = 1\n')
  }
  git(['add', '-A'], dir)
  git(['commit', '-qm', 'base'], dir)

  // Sólo web: su suite pasa y la de api, que está roja, no se toca.
  fs.writeFileSync(path.join(dir, 'apps', 'web', 'app.js'), 'module.exports = 2\n')
  git(['add', 'apps/web/app.js'], dir)
  assert.doesNotThrow(() => execute('verify', commit(dir)))
  assert.deepEqual(gates(dir), ['test'])

  // La raíz api, desde la raíz del repo y desde adentro: el gate corre y nombra la raíz, no el repo.
  fs.writeFileSync(path.join(dir, 'apps', 'api', 'app.js'), 'module.exports = 2\n')
  git(['add', 'apps/api/app.js'], dir)
  for (const cwd of [dir, path.join(dir, 'apps', 'api')]) {
    assert.throws(() => execute('verify', { cwd, tool_input: { command: 'git commit -m x' } }),
      (error) => /Verify falló en api: test/.test(error.message))
  }

  // Y sobre la copia del índice, que es a donde va un árbol con algo suelto: la raíz se busca en su espejo
  // dentro del temporal, no en el árbol vivo.
  fs.writeFileSync(path.join(dir, 'suelto.txt'), 'dispara la copia\n')
  assert.throws(() => execute('verify', commit(dir)), (error) => /Verify falló en api: test/.test(error.message))
})

// Dos huecos que la revisión del conjunto encontró en el 333. Tocar una raíz declarada dejaba de correr la
// puerta del repositorio para lo staged fuera de toda raíz, que antes sí corría; y la copia del índice se
// materializaba desde el cwd del comando —`git -C apps/api checkout-index` escribe sólo `apps/api/`—, así que
// desde adentro de una raíz el espejo de la otra no existía y su gate se salteaba en silencio.
test('verify conserva la puerta del repo para lo que queda fuera de toda raíz, y copia el índice entero', () => {
  const dir = tempRoot('cauce-verify-fuera-')
  initRepo(dir)
  fs.mkdirSync(path.join(dir, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'planning', '.keep'), '')
  fs.writeFileSync(path.join(dir, '.gitignore'), 'planning/.verify-log\n')
  fs.writeFileSync(path.join(dir, 'ops.config.json'), JSON.stringify({
    project: 'x', mode: 'embedded', runner: { allowPush: false },
    workspaceRoots: [{ name: 'api', path: 'apps/api' }, { name: 'web', path: 'apps/web' }],
  }))
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node -e "process.exit(1)"' } }))
  for (const [service, test] of [['api', 'node -e 0'], ['web', 'node -e "process.exit(1)"']]) {
    fs.mkdirSync(path.join(dir, 'apps', service), { recursive: true })
    fs.writeFileSync(path.join(dir, 'apps', service, 'package.json'), JSON.stringify({ scripts: { test } }))
    fs.writeFileSync(path.join(dir, 'apps', service, 'app.js'), 'module.exports = 1\n')
  }
  fs.mkdirSync(path.join(dir, 'packages', 'shared'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'packages', 'shared', 'index.js'), 'module.exports = 1\n')
  git(['add', '-A'], dir)
  git(['commit', '-qm', 'base'], dir)

  // Con api verde y algo fuera de toda raíz, la puerta del repo, que está roja, sigue corriendo.
  fs.writeFileSync(path.join(dir, 'apps', 'api', 'app.js'), 'module.exports = 2\n')
  fs.writeFileSync(path.join(dir, 'packages', 'shared', 'index.js'), 'module.exports = 2\n')
  git(['add', 'apps/api/app.js', 'packages/shared/index.js'], dir)
  assert.throws(() => execute('verify', commit(dir)),
    (error) => /Verify falló en cauce-verify-fuera.*: test/.test(error.message))

  // Desde adentro de api, con web staged y algo suelto que fuerza la copia: el espejo de web existe y frena.
  git(['reset', '-q'], dir)
  git(['checkout', '-q', '--', '.'], dir)
  fs.writeFileSync(path.join(dir, 'apps', 'web', 'app.js'), 'module.exports = 2\n')
  git(['add', 'apps/web/app.js'], dir)
  fs.writeFileSync(path.join(dir, 'suelto.txt'), 'dispara la copia\n')
  const inside = { cwd: path.join(dir, 'apps', 'api'), tool_input: { command: 'git commit -m x' } }
  assert.throws(() => execute('verify', inside), (error) => /Verify falló en web: test/.test(error.message))
})

// Caso 564: un gate que muere por una señal salía como «exit null», y un 137 de npm como un exit más. Las dos son,
// casi siempre, falta de memoria, y el arreglo apuntaba al tope de tiempo.
test('un gate que muere por una señal lo dice, y un 137 sugiere memoria', () => {
  const killed = repo('cauce-verify-senal-', {}, { verify: 'kill -KILL $$' })
  assert.match(messageOf('verify', commit(killed)),
    /verify \(SIGKILL, [\d.]+ s\): lo mató SIGKILL antes del tope; casi siempre es falta de memoria/)
  const npm = repo('cauce-verify-137-', {}, { verify: 'exit 137' })
  assert.match(messageOf('verify', commit(npm)), /verify \(exit 137, [\d.]+ s\): 137 es SIGKILL antes del tope/)
  // Otra señal se nombra sin culpar a la memoria: un SIGTERM es alguien que la paró.
  // La señal queda también en la evidencia, no sólo en el mensaje.
  assert.match(fs.readFileSync(path.join(killed, 'planning', '.verify-log'), 'utf8'), /"signal":"SIGKILL"/)
  const stopped = messageOf('verify', commit(repo('cauce-verify-term-', {}, { verify: 'kill -TERM $$' })))
  assert.match(stopped, /verify \(SIGTERM, [\d.]+ s\): lo mató SIGTERM/)
  assert.doesNotMatch(stopped, /memoria/)
})

// Una suite que pasa y habla de más no es un gate en rojo: con el búfer de 1 MB, Node la mataba.
test('un gate que pasa con más de un megabyte de salida no frena', () => {
  const loud = repo('cauce-verify-ruidoso-', {}, { verify: 'head -c 2000000 /dev/zero | tr "\\0" a; exit 0' })
  assert.doesNotThrow(() => execute('verify', commit(loud)))
})

// Caso 564: al pasar el búfer, el bloqueo dice que fue el búfer, y lo que el gate lanzó muere con él.
test('un gate que pasa el búfer lo dice, y no deja nada corriendo', () => {
  const { limits } = require('../../engine/hooks/shell')
  const previous = limits.bufferBytes
  limits.bufferBytes = 64 * 1024
  try {
    const late = 'node -e "setTimeout(() => require(\'fs\').writeFileSync(\'TARDE\', \'\'), 2500)" & '
      + 'head -c 200000 /dev/zero | tr "\\0" a; wait'
    const dir = repo('cauce-verify-bufer-', {}, { verify: late })
    assert.match(messageOf('verify', commit(dir)), /verify \(SIG[A-Z]+, [\d.]+ s\): su salida pasó el búfer y lo cortó/)
    spawnSync('sleep', ['3'])
    assert.equal(fs.existsSync(path.join(dir, 'TARDE')), false, 'no quedó nada del gate corriendo')
  } finally {
    limits.bufferBytes = previous
  }
})
