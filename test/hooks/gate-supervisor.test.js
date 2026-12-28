'use strict'

// Lo que pasa con un gate cuando muere quien lo lanzó, y que lanzarlo con supervisor no cambie nada de lo que `run`
// devuelve (caso 771).

const { tempRoot } = require('../support/environment')
const { git, initRepo } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { run } = require('../../engine/hooks/shell')

const SHELL = path.resolve(__dirname, '..', '..', 'engine', 'hooks', 'shell.js')
const skip = process.platform === 'win32' && 'Windows no reasigna el padre ni tiene grupos: ahí no hay supervisor'
const MINUTE = 60_000

const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
async function until(check, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) if (check()) return true
  return check()
}

// Un proceso aparte que corre `script` con `run`, como `verify` corre un gate, para poder matarlo. El script anota el
// pid de su shell y el de un hijo que ignora TERM y HUP; espera a que estén los dos.
async function launched(dir, copy) {
  const file = path.join(dir, 'pids')
  const script = `(trap '' TERM HUP; exec sleep 60) & echo "$$ $!" > '${file}'; wait`
  const code = `const [shell, script, dir, copy] = process.argv.slice(1)
    require(shell).run('sh', ['-c', script], dir, {}, { timeoutMs: ${MINUTE}, copy })`
  // En su propio grupo, para poder señalarlo entero sin alcanzar a esta prueba.
  const child = spawn(process.execPath, ['-e', code, SHELL, script, dir, copy],
    { env: { ...process.env, TMPDIR: dir }, stdio: 'ignore', detached: true })
  assert.ok(await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').endsWith('\n')), 'el gate arrancó')
  return { child, running: fs.readFileSync(file, 'utf8').trim().split(' ').map(Number) }
}

for (const [signal, whole] of [['SIGTERM'], ['SIGINT'], ['SIGKILL'], ['SIGKILL', 'y a todo su grupo']]) {
  const name = `si ${signal} mata a quien lo lanzó ${whole || ''}, el gate muere con lo que arrancó y su copia se borra`
  test(name, { skip }, async () => {
    const dir = tempRoot('cauce-supervisor-')
    const copy = fs.mkdtempSync(path.join(dir, 'ops-verify-'))
    fs.writeFileSync(path.join(copy, 'a.js'), '')
    const { child, running } = await launched(dir, copy)
    try {
      process.kill(whole ? -child.pid : child.pid, signal)
      assert.ok(await until(() => !running.some(alive)), 'el gate siguió corriendo sin nadie que lo corte')
      assert.ok(await until(() => !fs.existsSync(copy)), 'la copia quedó en el temporal')
    } finally { for (const pid of running) try { process.kill(pid, 'SIGKILL') } catch { /* ya no está */ } }
  })
}

// De punta a punta: cada gate anota cuándo empieza, y al segundo se le pregunta si el del primero seguía vivo.
test('cortado un verify, el siguiente no corre su gate a la vez que el huérfano, y no queda ninguna copia', { skip },
  async () => {
    const dir = tempRoot('cauce-supervisor-verify-')
    const [repo, tmp, log] = ['repo', 'tmp', 'log'].map((one) => path.join(dir, one))
    fs.mkdirSync(repo)
    fs.mkdirSync(tmp)
    initRepo(repo)
    const gate = path.join(dir, 'gate.sh')
    fs.writeFileSync(gate, `for one in $(cat '${log}' 2>/dev/null); do `
      + `kill -0 "$one" 2>/dev/null && touch '${dir}/A-LA-VEZ'; done\n`
      + `echo $$ >> '${log}'\n[ -f '${dir}/RAPIDO' ] || exec sleep 60\n`)
    fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: `sh '${gate}'` } }))
    fs.writeFileSync(path.join(repo, 'a.js'), '1\n')
    git(['add', 'package.json', 'a.js'], repo)
    fs.writeFileSync(path.join(repo, 'a.js'), 'distinto del índice\n')
    const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit -m x' }, cwd: repo })
    const verify = () => {
      const child = spawn(process.execPath, [path.join(path.dirname(SHELL), 'run.js'), 'verify'],
        { cwd: repo, env: { ...process.env, TMPDIR: tmp }, stdio: ['pipe', 'ignore', 'ignore'] })
      child.stdin.end(input)
      return child
    }
    const copies = () => fs.readdirSync(tmp).filter((one) => one.startsWith('ops-verify-'))

    const first = verify()
    assert.ok(await until(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8').endsWith('\n')))
    assert.equal(copies().length, 1, 'corrió sobre una copia')
    fs.writeFileSync(path.join(dir, 'RAPIDO'), '')
    first.kill('SIGKILL')
    assert.ok(await until(() => !copies().length), 'la copia del cortado quedó')
    const second = verify()
    assert.equal(await new Promise((resolve) => { second.on('exit', resolve) }), 0)
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 2, 'corrieron los dos gates')
    assert.equal(fs.existsSync(path.join(dir, 'A-LA-VEZ')), false, 'el huérfano seguía vivo')
    assert.deepEqual(copies(), [])
  })

// Como corta Claude Code un hook que pasó su tope: la señal va a todo el árbol, y no se sabe a quién le llega primero.
for (const first of ['al supervisor', 'al gate']) {
  test(`si la señal le llega primero ${first}, y después a quien lo lanzó, la copia se borra igual`, { skip },
    async () => {
      const dir = tempRoot('cauce-supervisor-arbol-')
      const copy = fs.mkdtempSync(path.join(dir, 'ops-verify-'))
      const { child, running } = await launched(dir, copy)
      const asked = spawnSync('ps', ['-o', 'ppid=', '-p', String(running[0])], { encoding: 'utf8' })
      const supervisor = Number(asked.stdout)
      assert.ok(supervisor > 1)
      if (first === 'al gate') {
        running.forEach((one) => process.kill(one, 'SIGTERM'))
        await pause(20)
      }
      process.kill(supervisor, 'SIGTERM')
      child.kill('SIGTERM')
      assert.ok(await until(() => !running.some(alive) && !alive(supervisor)))
      assert.equal(fs.existsSync(copy), false)
    })
}

test('huérfano, no borra una carpeta que no es la copia de un verify', { skip }, async () => {
  const dir = tempRoot('cauce-supervisor-ajena-')
  const work = path.join(dir, 'trabajo')
  fs.mkdirSync(work)
  const { child, running } = await launched(dir, work)
  child.kill('SIGKILL')
  assert.ok(await until(() => !running.some(alive)))
  await pause(500)
  assert.ok(fs.existsSync(work))
})

test('mientras quien lo lanzó vive, la copia no se toca: la borra él', () => {
  const dir = tempRoot('cauce-supervisor-sana-')
  const copy = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ops-verify-'))
  try {
    assert.equal(run('true', [], dir, {}, { timeoutMs: MINUTE, copy }).ok, true)
    assert.ok(fs.existsSync(copy))
  } finally { fs.rmdirSync(copy) }
})

// El mismo comando sin tope va directo, sin supervisor: es la referencia de lo que `run` siempre devolvió.
test('con supervisor, el código, la señal y la salida de un gate llegan iguales', { skip }, () => {
  const dir = tempRoot('cauce-supervisor-igual-')
  const told = ({ ms, ...rest }) => rest
  for (const [program, ...args] of [
    ['sh', '-c', 'echo sale; echo error >&2; exit 0'], ['sh', '-c', 'exit 3'], ['sh', '-c', 'exit 137'],
    ...['TERM', 'KILL', 'ABRT', 'PIPE', 'USR1'].map((one) => ['sh', '-c', `echo antes; kill -${one} $$`]),
    ['sh', '-c', 'cat; echo leyó'], ['no-existe-este-programa'],
    ['sh', '-c', 'printf %s "$1"', 'x', 'dos  "palabras" $HOME'],
    ['sh', '-c', 'echo x >&3'],
  ]) {
    const plain = told(run(program, args, dir))
    assert.deepEqual(told(run(program, args, dir, {}, { timeoutMs: MINUTE })), plain, [program, ...args].join(' '))
  }
  assert.deepEqual(told(run('true', [], path.join(dir, 'no-está'), {}, { timeoutMs: MINUTE })),
    told(run('true', [], path.join(dir, 'no-está'))), 'una carpeta que no existe')
})

test('un gate que mata a su propio grupo no se lleva al supervisor', { skip }, () => {
  const dir = tempRoot('cauce-supervisor-grupo-')
  for (const kill of ['kill 0', 'kill -- -$$']) {
    const result = run('sh', ['-c', `trap '' TERM; ${kill}; echo sigue; exit 0`], dir, {}, { timeoutMs: MINUTE })
    assert.deepEqual([result.ok, result.signal, result.output], [true, null, 'sigue'], kill)
  }
})

test('si matan al supervisor, el gate no queda corriendo y sale en rojo', { skip }, async () => {
  const dir = tempRoot('cauce-supervisor-muerto-')
  const pid = path.join(dir, 'pid')
  // Suelta la salida heredada: si no, `spawnSync` espera al gate por el tubo que todavía tiene abierto.
  // Y espera antes de matarlo: con la máquina cargada llegaba antes de que el supervisor dijera el pid del gate.
  const script = `echo $$ > '${pid}'; exec >/dev/null 2>&1 </dev/null; sleep 1; kill -KILL $PPID; exec sleep 60`
  const result = run('sh', ['-c', script], dir, {}, { timeoutMs: MINUTE })
  assert.deepEqual([result.ok, result.status, result.signal], [false, null, 'SIGKILL'])
  assert.ok(await until(() => !alive(Number(fs.readFileSync(pid, 'utf8')))))
})

test('cortado por el tope, el gate recibe SIGTERM y alcanza a limpiar; el que lo ignora muere igual, en rojo', { skip },
  () => {
    const dir = tempRoot('cauce-supervisor-tope-')
    const cleaned = path.join(dir, 'LIMPIO')
    const script = `trap 'sleep 0.5; touch "${cleaned}"; exit 5' TERM; sleep 60 & wait`
    assert.equal(run('sh', ['-c', script], dir, {}, { timeoutMs: 1000 }).timedOut, true)
    assert.ok(fs.existsSync(cleaned))
    const deaf = run('sh', ['-c', "trap '' TERM; sleep 60; exit 0"], dir, {}, { timeoutMs: 1000 })
    assert.deepEqual([deaf.ok, deaf.timedOut, deaf.ms < 30_000], [false, true, true])
  })
