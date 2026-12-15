'use strict'

// Caso 615: el hook de fin de sesión y de turno lanza `ops tasks sync --background` despegado y vuelve. Cada sync que
// una prueba lanza se espera por su pid con un tope y, si sigue vivo, se mata: un hijo despegado sobrevive a la prueba
// y, sin esto, a la suite.

const { linkEngine, outsideTempRoot, run } = require('../support/environment')
const { WHO, git, ok, signWith, write, machines } = require('../support/tasks-bench')
const { fakeCommand } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')

const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const PEOPLE = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] } } }
const HOOK = (ops) => path.join(ops, 'automatization', 'hooks', 'tasks-sync.sh')
const env = (extra = {}) => {
  const out = { ...process.env, ...WHO, ...ANA, ...extra }
  for (const name of ['NODE_TEST_CONTEXT', 'OPS_ROOT', 'CLAUDE_PROJECT_DIR', 'GEMINI_PROJECT_DIR']) delete out[name]
  return out
}
const gitPath = (dir, name) => git(dir, 'rev-parse', '--path-format=absolute', '--git-path', name).stdout.trim()
const record = (at) => {
  try { return JSON.parse(fs.readFileSync(gitPath(at.a, 'cauce-sync.background'), 'utf8')) } catch { return {} }
}
const launches = (at) => { try { return fs.readFileSync(gitPath(at.a, 'cauce-sync.log'), 'utf8').split('\n')
  .filter((line) => /^— \S+ (session-end|turn-end)$/.test(line)).length } catch { return 0 } }
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

const spawned = new Set()
// Espera a que `pid` termine, hasta `capMs`; si sigue vivo, lo mata. Devuelve si terminó solo.
function settle(pid, capMs = 60000) {
  if (!pid) return true
  spawned.add(pid)
  const until = Date.now() + capMs
  while (alive(pid) && Date.now() < until) pause(100)
  const ended = !alive(pid)
  if (!ended) try { process.kill(pid, 'SIGKILL') } catch { /* ya terminó */ }
  spawned.delete(pid)
  return ended
}
process.on('exit', () => { for (const pid of spawned) try { process.kill(pid, 'SIGKILL') } catch { /* terminó */ } })

// El banco de dos máquinas con el motor enganchado a la instancia de la primera, que es donde el hook lo busca.
function bench(label, people) {
  const at = machines(label, 'sidecar', people ? { people } : {})
  linkEngine(at.one)
  return at
}
const hook = (at, event, extra) => spawnSync('bash', [HOOK(at.one), event], { encoding: 'utf8', env: env(extra),
  input: '{"hook_event_name":"SessionEnd"}' })

// Un `upload-pack` que tarda `seconds` en contestar: el sync que lo trae tarda eso como mínimo.
function slow(at, seconds) {
  const pack = fakeCommand(path.join(at.root, 'bin'), 'upload-pack',
    `#!/bin/sh\nsleep ${seconds}\nexec git upload-pack "$@"\n`)
  for (const dir of [at.a, at.one]) ok(dir, 'config', 'remote.origin.uploadpack', pack)
}

// Todos los archivos bajo `dir`, con su tamaño y su fecha: lo que el hook no debe crear ni tocar.
function files(dir) {
  const out = {}
  const walk = (at) => {
    for (const one of fs.readdirSync(at, { withFileTypes: true })) {
      const full = path.join(at, one.name)
      if (one.isDirectory() && !one.isSymbolicLink()) walk(full)
      else out[path.relative(dir, full)] = `${fs.lstatSync(full).size} ${fs.lstatSync(full).mtimeMs}`
    }
  }
  walk(dir)
  return out
}

test('sin la clave tasks, el hook sale con 0 y no crea ningún archivo', () => {
  const base = outsideTempRoot('launch-off')
  const ops = path.join(base, 'acme-ops')
  assert.equal(run(['init', ops, '--name', 'acme', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(ops)
  ok(ops, 'init', '-q', '-b', 'main')
  const before = files(base)
  for (const event of ['session-end', 'turn-end']) {
    const seen = spawnSync('bash', [HOOK(ops), event], { encoding: 'utf8', env: env(), input: '{}' })
    assert.deepEqual([seen.status, seen.stdout, seen.stderr], [0, '', ''], event)
  }
  assert.deepEqual(files(base), before)
})

test('con un sync que tarda 5 s, el hook vuelve en menos de 1,5 s y el sync termina después', () => {
  const at = bench('launch-slow')
  slow(at, 5)
  const started = Date.now()
  const seen = hook(at, 'session-end')
  const back = Date.now() - started
  assert.deepEqual([seen.status, seen.stdout, seen.stderr], [0, '', ''])
  assert.ok(back < 1500, `el hook tardó ${back} ms`)
  const { pid, event, launched } = record(at)
  assert.equal(event, 'session-end')
  assert.ok(launched >= started && pid, JSON.stringify(record(at)))
  assert.equal(alive(pid), true, 'el sync sigue corriendo cuando el hook ya volvió')
  assert.equal(settle(pid), true, 'el sync terminó solo')
  const { finished } = record(at)
  assert.ok(finished && ['current', 'integrated'].includes(finished.outcome), JSON.stringify(record(at)))
  assert.ok(finished.at - started >= 5000, `terminó ${finished.at - started} ms después de lanzarse`)
})

test('el sync sobrevive a que el proceso del hook muera con SIGHUP', async () => {
  const at = bench('launch-hup')
  slow(at, 3)
  const child = spawn('bash', [HOOK(at.one), 'session-end'], { env: env(), detached: true, stdio: 'ignore' })
  await new Promise((resolve) => child.on('exit', resolve))
  // El grupo del hook, como lo corta una terminal que se cierra: un hijo que no se despegó cae con él.
  try { process.kill(-child.pid, 'SIGHUP') } catch { /* el grupo ya no tiene a nadie */ }
  const { pid } = record(at)
  assert.ok(pid, JSON.stringify(record(at)))
  assert.equal(settle(pid), true)
  assert.ok(record(at).finished, `el sync no dejó su resultado: ${JSON.stringify(record(at))}`)
})

test('dos fines de turno en 30 minutos lanzan un solo sync, y el fin de sesión no espera', () => {
  const at = bench('launch-turns')
  const pids = []
  for (const event of ['turn-end', 'turn-end']) {
    assert.equal(hook(at, event).status, 0)
    pids.push(record(at).pid)
  }
  assert.equal(launches(at), 1, fs.readFileSync(gitPath(at.a, 'cauce-sync.log'), 'utf8'))
  assert.equal(hook(at, 'session-end').status, 0)
  pids.push(record(at).pid)
  assert.equal(launches(at), 2)
  for (const pid of new Set(pids)) settle(pid)
})

// Caso 611: la urgent propia sin publicar salta los 30 minutos; ya publicada, el fin de turno vuelve a esperarlos.
test('con una urgent pendiente, el fin de turno lanza aunque no pasaron 30 minutos, y sale con (someone waits)', () => {
  const at = bench('launch-urgent', { people: { ...PEOPLE.people, beto: { ids: ['beto@example.com'],
    teams: ['pagos'] } } })
  assert.equal(hook(at, 'turn-end').status, 0)
  settle(record(at).pid)
  write(at.a, 'teams/pagos/human/ana.permiso.md', '---\ntask: cobrar\nstatus: pendiente\norigin: manual\nfor: beto\n'
    + 'urgent: true\n---\nDarle a ana acceso a la cuenta de pagos.\n')
  assert.equal(hook(at, 'turn-end').status, 0)
  assert.equal(launches(at), 2, 'el segundo fin de turno lanzó, a segundos del primero')
  assert.equal(settle(record(at).pid), true)
  assert.equal(git(at.remote, 'log', '-1', '--format=%s', 'tasks').stdout.trim(),
    'publish ana: 1 human action (someone waits)')
  assert.deepEqual(record(at).urgentTried, [], 'el sync que la publicó olvidó haberla intentado')
  assert.equal(hook(at, 'turn-end').status, 0)
  assert.equal(launches(at), 2, 'ya publicada, el tercero espera los 30 minutos')
  // Una que ningún lanzamiento intentó y salió a mano tampoco lo hace lanzar: se mira el remoto, no sólo lo intentado.
  write(at.a, 'teams/pagos/human/ana.firma.md', '---\ntask: firmar\nstatus: pendiente\norigin: manual\nfor: beto\n'
    + 'urgent: true\n---\nFirmar.\n')
  assert.equal(run(['tasks', 'sync', at.one, '--now'], at.one, { ...WHO, ...ANA }).status, 0)
  assert.equal(hook(at, 'turn-end').status, 0)
  assert.equal(launches(at), 2, 'publicada a mano, el cuarto también espera')
})

test('una urgent que no puede salir lanza una vez, el turno siguiente espera, y editada vuelve a lanzar', () => {
  const at = bench('launch-urgent-stuck', { people: { ...PEOPLE.people, beto: { ids: ['beto@example.com'],
    teams: ['pagos'] } } })
  assert.equal(hook(at, 'turn-end').status, 0)
  settle(record(at).pid)
  const file = 'teams/pagos/human/ana.permiso.md'
  write(at.a, file, '---\ntask: cobrar\nstatus: pendiente\norigin: manual\nfor: beto\nurgent: true\n---\nDar acceso.\n')
  // Sin remoto, como sin red: la urgent no sale en ninguna vuelta.
  fs.renameSync(at.remote, `${at.remote}.lejos`)
  for (const expected of [2, 2, 2]) {
    assert.equal(hook(at, 'turn-end').status, 0)
    settle(record(at).pid)
    assert.equal(launches(at), expected, fs.readFileSync(gitPath(at.a, 'cauce-sync.log'), 'utf8'))
  }
  write(at.a, file, '---\ntask: cobrar\nstatus: pendiente\norigin: manual\nfor: beto\nurgent: true\n---\nOtra vez.\n')
  assert.equal(hook(at, 'turn-end').status, 0)
  settle(record(at).pid)
  assert.equal(launches(at), 3, 'editada, es otro contenido y vuelve a saltear los 30 minutos')
})

test('una urgent que salió, se resolvió y se reabre igual vuelve a saltear los 30 minutos', () => {
  const at = bench('launch-urgent-reopened', { people: { ...PEOPLE.people, beto: { ids: ['beto@example.com'],
    teams: ['pagos'] } } })
  assert.equal(hook(at, 'turn-end').status, 0)
  settle(record(at).pid)
  const file = 'teams/pagos/human/ana.permiso.md'
  const open = '---\ntask: cobrar\nstatus: pendiente\norigin: manual\nfor: beto\nurgent: true\n---\nDar acceso.\n'
  write(at.a, file, open)
  // El remoto la rechaza: el sync del turno la intenta y no sale, así que queda como intentada.
  const refuse = path.join(at.remote, 'hooks', 'pre-receive')
  fs.writeFileSync(refuse, '#!/bin/sh\nexit 1\n')
  fs.chmodSync(refuse, 0o755)
  assert.equal(hook(at, 'turn-end').status, 0)
  settle(record(at).pid)
  assert.equal(record(at).urgentTried.length, 1)
  // Sale a mano, y la resuelve: el turno siguiente saltea y olvida lo intentado que ya no está sin publicar.
  fs.rmSync(refuse)
  assert.equal(run(['tasks', 'sync', at.one, '--now'], at.one, { ...WHO, ...ANA }).status, 0)
  write(at.a, file, open.replace('pendiente', 'resuelta'))
  assert.equal(run(['tasks', 'sync', at.one, '--now'], at.one, { ...WHO, ...ANA }).status, 0)
  assert.equal(hook(at, 'turn-end').status, 0)
  assert.deepEqual(record(at).urgentTried, [])
  write(at.a, file, open)
  assert.equal(hook(at, 'turn-end').status, 0)
  settle(record(at).pid)
  assert.equal(launches(at), 3, 'reabierta con el mismo contenido, lanzó')
})

test('un sync despegado que falla deja su error, y context lo muestra hasta que algo propio sale', () => {
  const at = bench('launch-fails', PEOPLE)
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: '00:00' } }, null, 2))
  ok(at.one, 'commit', '-q', '-am', 'hora de cierre')
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  // La firma que falla como falla gpg, con la línea de estado de un pinentry lanzado si `launched`.
  const failing = (why, launched = false) => fakeCommand(path.join(at.root, 'bin'), 'gpg', `#!/bin/sh\n${launched
    ? 'echo "[GNUPG:] PINENTRY_LAUNCHED 1 gnome3 1.3.2 - xterm - - 1000/1000 -" >&2\n' : ''}`
    + `echo "gpg: signing failed: ${why}" >&2\nexit 2\n`)
  signWith(at.a, failing('No pinentry'))
  const context = () => run(['context', path.join(at.one, 'planning')], at.one, { ...WHO, ...ANA })
  const sync = () => {
    assert.equal(hook(at, 'session-end').status, 0)
    assert.equal(settle(record(at).pid), true)
    return context()
  }
  const SIGN = '^SYNC {3}el cierre de las \\d{2}:\\d{2} \\(fin de sesión\\) no se publicó porque no se pudo firmar '
    + '\\(error: gpg failed to sign the data: gpg: signing failed: '
  let seen = sync()
  const { result } = record(at)
  assert.equal(result && result.outcome, 'refused', JSON.stringify(record(at)))
  assert.match(result.reason, /\(commit\.gpgsign\): error: gpg failed to sign the data: gpg: signing failed/)
  assert.match(seen.stdout, new RegExp(`${SIGN}No pinentry\\): sin terminal, gpg no pudo pedir la frase\\. Firma si `
    + 'la frase está en la caché de gpg-agent, y con la clave en ssh-agent; corré ops tasks sync --now en una '
    + 'terminal$', 'm'), `${seen.stdout}\n${seen.stderr}`)
  assert.doesNotMatch(seen.stdout, /sólo con/)
  // Lanzado y sin terminal, gpg dice ioctl: es la frase que no se pudo pedir (medido con pinentry-curses).
  failing('Inappropriate ioctl for device', true)
  sync()
  assert.equal(record(at).result.passphrase, true, 'ioctl')
  // Un pinentry que se lanzó y la persona canceló pidió la frase: el estado solo no la marca (revisión 2).
  failing('Operation cancelled', true)
  seen = sync()
  assert.equal(record(at).result.passphrase, false, 'PINENTRY_LAUNCHED solo')
  assert.match(seen.stdout, new RegExp(`${SIGN}Operation cancelled\\); corré ops tasks sync --now en una terminal$`,
    'm'), seen.stdout)
  // Otro fallo de firma no es por estar despegado: la causa de gpg y nada sobre la caché.
  failing('No secret key')
  seen = sync()
  assert.match(seen.stdout, new RegExp(`${SIGN}No secret key\\); corré ops tasks sync --now en una terminal$`, 'm'),
    seen.stdout)
  // Un cierre en primer plano sale, y lo propio nuevo no despierta el aviso viejo (revisión 1).
  // En `false` y no borrada: borrada, rige la de la configuración global, que puede firmar (caso 733).
  ok(at.a, 'config', 'commit.gpgsign', 'false')
  assert.equal(run(['tasks', 'sync', at.one], at.one, { ...WHO, ...ANA }).status, 0)
  assert.doesNotMatch(context().stdout, /^SYNC/m)
  write(at.a, 'people/ana/notes/m2.md', 'otra\n')
  assert.equal(run(['tasks', 'sync', at.one], at.one, { ...WHO, ...ANA }).status, 0)
  seen = context()
  assert.doesNotMatch(seen.stdout, /^SYNC/m, seen.stdout)
  return undefined
})

test('el registro del sync despegado guarda qué devolvió, y context dice sólo lo que hay que hacer', () => {
  const ST = require('../../engine/cli/tasks-state')
  const repo = outsideTempRoot('launch-record')
  ok(repo, 'init', '-q')
  const settle = (closed, warning) => { ST.settleBackground(repo, closed, warning, 1000); return ST.backgroundOf(repo) }
  const integrated = { outcome: 'integrated' }
  assert.deepEqual(ST.backgroundOf(repo), { launched: 0, event: '', pid: 0, finished: null, result: null,
    urgentTried: [] }, 'sin archivo, vacío')
  ST.noteBackground(repo, { launched: 5, event: 'turn-end', pid: 7 })
  const pick = (one) => [one.result.outcome, one.result.reason, one.result.closing]
  assert.deepEqual(pick(settle({ integrated, error: 'roto' })), ['error', 'roto', false])
  // Lo que no intentó publicar deja `finished`. Si no integró, no toca el `result` anterior; si integró, ya vio qué
  // publicaría, y un `error` anterior deja de ser cierto (revisión 3).
  const offline = settle({ integrated: { outcome: 'offline', reason: 'x' } })
  assert.deepEqual([...pick(offline), offline.finished.outcome], ['error', 'roto', false, 'offline'])
  for (const closed of [{ integrated, cause: 'hour', skipped: true }, { integrated }]) {
    settle({ integrated, error: 'roto' })
    const after = settle(closed)
    assert.equal(after.result, null, JSON.stringify(closed))
    assert.equal(after.finished.outcome, closed.skipped ? 'skipped' : 'integrated')
  }
  settle({ integrated, cause: 'hour', published: { outcome: 'refused', reason: 'r' } })
  for (const closed of [{ integrated: { outcome: 'busy', reason: 'y' } }, { integrated, cause: 'hour', skipped: true },
    { integrated }]) {
    assert.deepEqual(pick(settle(closed)), ['refused', 'r', true],
      `un cierre fallido se conserva: ${JSON.stringify(closed)}`)
  }
  // Un cierre perdido por no integrar (caso 642) pisa lo anterior: una publicación sana de la mañana lo callaría.
  const lost = settle({ integrated: { outcome: 'offline', reason: 'sin red' }, missed: true })
  assert.deepEqual(pick(lost), ['offline', 'sin red', true])
  // Caso 712: la `urgent` que espera sin red. `urgentWaiting` lo pone `closing`; sin él no se sabe, y no se borra nada.
  const offline712 = { outcome: 'offline', reason: 'sin red' }
  assert.equal(settle({ integrated: offline712, missed: true, urgentWaiting: 1 }).result.urgent, false)
  const waits = settle({ integrated: offline712, missed: false, urgentWaiting: 1 })
  assert.deepEqual([...pick(waits), waits.result.urgent], ['offline', 'sin red', true, true])
  assert.equal(settle({ integrated: offline712 }).result?.urgent, true, 'sin saber si espera, no se borra')
  assert.equal(settle({ integrated: offline712, urgentWaiting: 0 }).result, null, 'ya no espera ninguna')
  // Una `urgent` que salió no es un aviso de «no se publicó»: su `⚠` del commit de más sigue (revisión del 712).
  settle({ integrated, cause: 'urgent', urgentWaiting: 0, published: { outcome: 'published', commit: '' } }, '⚠ quinto')
  assert.equal(settle({ integrated, urgentWaiting: 0 }).result?.warning, '⚠ quinto', 'el sync vacío no lo borra')
  settle({ integrated, cause: 'hour', published: { outcome: 'refused', reason: 'r' } })
  const sent = settle({ integrated, cause: 'hour', published: { outcome: 'published', commit: '' } }, '⚠ quinto')
  assert.deepEqual([...pick(sent), sent.result.signed, sent.result.warning], ['published', '', true, false, '⚠ quinto'])
  assert.deepEqual([sent.launched, sent.event, sent.pid], [5, 'turn-end', 7], 'el resultado no pisa el lanzamiento')
  // El evento es del lanzamiento sólo si el lanzado es este proceso: un `--background` a mano no hereda el del hook.
  assert.equal(sent.result.event, '', 'lo lanzó otro pid')
  ST.noteBackground(repo, { pid: process.pid })
  assert.equal(settle({ integrated, error: 'x' }).result.event, 'turn-end', 'lo lanzó el hook a este proceso')
  const refused = { outcome: 'refused', reason: 'r', passphrase: true }
  assert.equal(settle({ integrated, cause: 'hour', published: refused }).result.passphrase, true)

  const now = new Date(2026, 10, 30, 18, 0)
  const at = (day) => new Date(2026, 10, day, 17, 42).getTime()
  const line = (result, paths = 1, event = 'session-end', published = 0) => ST.backgroundLines({
    result: { at: at(30), event, ...result } }, { paths, published }, now)
  assert.deepEqual(line({ outcome: 'error', reason: 'roto' }), ['SYNC   el sync despegado de las 17:42 (fin de '
    + 'sesión) no pudo ver qué publicaría el cierre: roto'])
  assert.deepEqual(line({ outcome: 'offline', reason: 'sin red', closing: true }, 1, 'turn-end'),
    ['SYNC   el cierre de las 17:42 (fin de turno) no se publicó: sin red; corré ops tasks sync --now'])
  assert.deepEqual(line({ outcome: 'refused', closing: true }, 1, ''), ['SYNC   el cierre de las 17:42 no se publicó: '
    + 'refused; corré ops tasks sync --now'], 'sin razón ni evento conocido')
  assert.deepEqual(line({ outcome: 'refused', reason: 'x', closing: true }, 0), [], 'sin nada pendiente, ya salió')
  assert.deepEqual(line({ outcome: 'refused', reason: 'x', closing: true }, 1, 'session-end', at(30) + 1), [],
    'una publicación propia posterior lo deja viejo')
  assert.deepEqual(line({ outcome: 'error', reason: 'x' }, 0), [])
  assert.deepEqual(line({ outcome: 'integrated', closing: false }), [], 'lo que no integró lo dice ÁRBOL')
  assert.deepEqual(line({ outcome: 'published', closing: true, warning: '⚠ quinto' }), ['SYNC   ⚠ quinto'])
  const unsigned = 'no se pudo hacer el commit firmado (commit.gpgsign): error: gpg: x; no se publicó nada'
  assert.deepEqual(line({ outcome: 'refused', reason: unsigned, closing: true, passphrase: true }), ['SYNC   el '
    + 'cierre de las 17:42 (fin de sesión) no se publicó porque no se pudo firmar (error: gpg: x): sin terminal, gpg '
    + 'no pudo pedir la frase. Firma si la frase está en la caché de gpg-agent, y con la clave en ssh-agent; corré ops '
    + 'tasks sync --now en una terminal'])
  assert.deepEqual(line({ outcome: 'refused', reason: unsigned, closing: true }), ['SYNC   el cierre de las 17:42 '
    + '(fin de sesión) no se publicó porque no se pudo firmar (error: gpg: x); corré ops tasks sync --now en una '
    + 'terminal'], 'otro fallo de firma no explica la caché')
  assert.deepEqual(ST.backgroundLines({ result: { at: at(29), outcome: 'published', warning: '⚠ quinto' } }, {}, now),
    [], 'el aviso de más de 3 es del día')
  assert.deepEqual(ST.backgroundLines({ result: { at: at(29), outcome: 'refused', reason: 'x', closing: true } },
    { paths: 1 }, now), ['SYNC   el cierre del 2026-11-29 de las 17:42 no se publicó: x; corré ops tasks sync --now'])
  assert.deepEqual(ST.backgroundLines({ result: null }, { paths: 1 }, now), [])
  assert.match(ST.nextClosing(repo, { closing: '17:00' }), /, como mucho cada 30 minutos, el de turno/)
})

test('signed reconoce la firma de un commit en un repositorio SHA-256', () => {
  const ST = require('../../engine/cli/tasks-state')
  const repo = outsideTempRoot('launch-sha256')
  ok(repo, 'init', '-q', '--object-format=sha256')
  const tree = git(repo, 'write-tree').stdout.trim()
  // La cabecera tal como la escribe git en SHA-256; el cuerpo no se verifica acá, sólo que la firma está.
  const body = `tree ${tree}\nauthor t <t@e> 1 +0000\ncommitter t <t@e> 1 +0000\ngpgsig-sha256 -----BEGIN SSH `
    + 'SIGNATURE-----\n x\n -----END SSH SIGNATURE-----\n\nfirmado\n'
  const commit = spawnSync('git', ['-C', repo, 'hash-object', '-t', 'commit', '-w', '--stdin'], { input: body,
    encoding: 'utf8' }).stdout.trim()
  assert.ok(commit, 'git aceptó el commit')
  ST.settleBackground(repo, { integrated: { outcome: 'integrated' }, cause: 'hour',
    published: { outcome: 'published', commit } })
  assert.equal(ST.backgroundOf(repo).result.signed, true)
})

test('launch dice qué hizo: evento desconocido, sin árbol, fin de turno reciente o el pid que lanzó', async () => {
  const { launch } = require('../../engine/hooks/sync-launch')
  const off = outsideTempRoot('launch-unit-off')
  assert.equal(run(['init', off, '--name', 'acme', '--mode', 'sidecar', '--no-install']).status, 0)
  assert.deepEqual(launch(off, 'session-end'), { skipped: 'off' })
  const at = bench('launch-unit')
  assert.deepEqual(launch(at.one, 'otro'), { skipped: 'event' })
  const names = Object.keys({ ...WHO, ...ANA })
  Object.assign(process.env, WHO, ANA)
  try {
    const first = launch(at.one, 'session-end')
    assert.ok(first.launched, JSON.stringify(first))
    // Hijo de este proceso: hasta que el bucle de eventos lo cosecha queda zombi, y `kill -0` lo da por vivo.
    const until = Date.now() + 60000
    while (alive(first.launched) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(settle(first.launched, 0), true, 'el sync terminó solo')
    assert.deepEqual(launch(at.one, 'turn-end'), { skipped: 'recent' })
  } finally { for (const name of names) delete process.env[name] }
})

// Sesiones reales del 2026-11-30: con `-p`, Claude Code y Gemini lanzan `turn-end` y `session-end` con 300 ms de
// diferencia. El primer sync publica; el segundo, que esperaba al azar, encuentra el día cerrado y no hace nada.
test('un segundo sync despegado que no publica no pisa lo que dejó el que publicó', () => {
  const C = require('../../engine/cli/tasks-closing')
  const at = bench('launch-twice', PEOPLE)
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: '00:00' } }, null, 2))
  ok(at.one, 'commit', '-q', '-am', 'hora de cierre')
  // Tres commits del día antes del cierre: el cuarto trae el aviso de más de 3 (caso 613).
  for (const one of ['n1', 'n2', 'n3']) {
    write(at.a, `people/ana/notes/${one}.md`, `${one}\n`)
    assert.equal(run(['tasks', 'sync', at.one, '--now'], at.one, { ...WHO, ...ANA }).status, 0)
  }
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  const names = Object.keys({ ...WHO, ...ANA })
  Object.assign(process.env, WHO, ANA)
  let first = null
  try {
    // El segundo decide cerrar, y mientras espera al azar el primero publica el cierre.
    const second = C.closing(at.one, { background: true, random: () => 0, sleep: () => {
      first = run(['tasks', 'sync', at.one, '--background'], at.one, { ...WHO, ...ANA })
    } })
    assert.equal(second.skipped, true, JSON.stringify(second))
  } finally { for (const name of names) delete process.env[name] }
  assert.equal(first && first.status, 0, first && first.stderr)
  const { result } = record(at)
  assert.equal(result && result.outcome, 'published', JSON.stringify(record(at)))
  assert.match(result.warning, /es tu 4\.º commit del día/)
  const seen = run(['context', path.join(at.one, 'planning')], at.one, { ...WHO, ...ANA })
  assert.match(seen.stdout, /^SYNC {3}⚠ es tu 4\.º commit del día/m, seen.stdout)
  return undefined
})

// Revisión 3: un error al ver qué publicaría el cierre no queda a la vista después de un sync que sí pudo verlo.
test('un sync despegado sano borra el error de uno anterior', () => {
  const at = bench('launch-error', PEOPLE)
  const gitDir = (name) => git(at.a, 'rev-parse', '--path-format=absolute', '--git-path', name).stdout.trim()
  const background = () => run(['tasks', 'sync', at.one, '--background'], at.one, { ...WHO, ...ANA })
  const context = () => run(['context', path.join(at.one, 'planning')], at.one, { ...WHO, ...ANA }).stdout
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  assert.equal(background().status, 0)
  // Una carpeta donde va `cauce-sync.pending`: el sync no puede escribir lo que vio y lo da por error.
  const pending = gitDir('cauce-sync.pending')
  const saved = fs.readFileSync(pending)
  fs.rmSync(pending)
  fs.mkdirSync(pending)
  fs.writeFileSync(path.join(pending, 'x'), 'x')
  background()
  assert.equal(record(at).result && record(at).result.outcome, 'error', JSON.stringify(record(at)))
  fs.rmSync(path.join(pending, 'x'))
  fs.rmdirSync(pending)
  fs.writeFileSync(pending, saved)
  assert.match(context(), /^SYNC {3}el sync despegado de las \d{2}:\d{2} no pudo ver qué publicaría el cierre/m)
  assert.equal(background().status, 0)
  assert.equal(record(at).result, null, JSON.stringify(record(at)))
  assert.doesNotMatch(context(), /^SYNC/m)
})

test('un cierre despegado que no pudo integrar lo dice context cuando vuelve la red, y uno sano lo borra', () => {
  const at = bench('launch-offline', PEOPLE)
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: '00:00' } }, null, 2))
  ok(at.one, 'commit', '-q', '-am', 'hora de cierre')
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  const background = () => run(['tasks', 'sync', at.one, '--background'], at.one, { ...WHO, ...ANA })
  const context = () => run(['context', path.join(at.one, 'planning'), '--sync-every', '1s'], at.one,
    { ...WHO, ...ANA }).stdout
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  try { background() } finally { fs.renameSync(away, at.remote) }
  pause(1100)
  const left = record(at).result
  assert.equal(left && left.closing, true, JSON.stringify(record(at)))
  // Con la red de vuelta `context` integra bien: sin la línea, nadie diría que el cierre de hoy no salió.
  const seen = context()
  assert.doesNotMatch(seen, /^ÁRBOL/m, seen)
  assert.match(seen, /^SYNC {3}el cierre de las \d{2}:\d{2} no se publicó: .+; corré ops tasks sync --now$/m, seen)
  assert.notEqual(git(at.remote, 'cat-file', '-e', 'tasks:people/ana/notes/m1.md').status, 0, 'no salió')
  assert.equal(background().status, 0)
  assert.equal(git(at.remote, 'cat-file', '-e', 'tasks:people/ana/notes/m1.md').status, 0, 'el siguiente lo publica')
  assert.doesNotMatch(context(), /^SYNC/m)
})

test('antes de la hora de cierre, un sync despegado sin red no deja ningún aviso de cierre', () => {
  const at = bench('launch-offline-early', PEOPLE)
  const file = path.join(at.one, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({ ...config, tasks: { ...config.tasks, closing: '23:58' } }, null, 2))
  ok(at.one, 'commit', '-q', '-am', 'hora de cierre')
  write(at.a, 'people/ana/notes/m1.md', 'nota\n')
  const away = `${at.remote}-fuera`
  fs.renameSync(at.remote, away)
  try { run(['tasks', 'sync', at.one, '--background'], at.one, { ...WHO, ...ANA }) } finally {
    fs.renameSync(away, at.remote)
  }
  assert.equal(record(at).result, undefined, JSON.stringify(record(at)))
  const seen = run(['context', path.join(at.one, 'planning')], at.one, { ...WHO, ...ANA }).stdout
  assert.doesNotMatch(seen, /^SYNC/m, seen)
})
