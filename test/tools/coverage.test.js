'use strict'

// Sujeto: el temporal de `test/tools/coverage.sh` (caso 770), que se corre de verdad sobre un banco sin suite. Qué
// decide con los pisos y con una suite en rojo está en `test/repo/coverage-floors.test.js`.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { tempRoot } = require('../support/environment')
const { fakeCommand } = require('../support/fakes')
const { kept } = require('./sweep')

const skip = process.platform === 'win32'
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

async function launched(signal, extra = '') {
  const dir = tempRoot('cobertura-')
  const tmp = path.join(dir, 'tmp')
  fs.mkdirSync(path.join(dir, 'test/tools'), { recursive: true })
  fs.mkdirSync(tmp)
  fs.copyFileSync(path.join(__dirname, 'coverage.sh'), path.join(dir, 'test/tools/coverage.sh'))
  fs.writeFileSync(path.join(dir, 'test/tools/hooks-smoke.sh'), '')
  // Un `node` que hace de suite, porque la de verdad son minutos: anota su `TMPDIR`, espera a que la señal salga, y
  // prueba que esa carpeta siga ahí. Lo demás que el script le pide, barrido incluido, lo contesta sin hacerlo.
  fakeCommand(path.join(dir, 'bin'), 'node', `#!/usr/bin/env bash
printf '%s\\n' "$1" >> '${dir}/calls'
[ "$1" = -e ] && { echo 8; exit; }
[ "$1" = --test ] || exit 0
for a in "$@"; do case "$a" in --test-reporter-destination=/*) echo x > "\${a#*=}";; esac; done
echo "$TMPDIR" > '${dir}/started'
${extra}
for _ in $(seq 200); do [ -e '${dir}/go' ] && break; sleep 0.05; done
sleep 0.3
mktemp -d > '${dir}/finished'
`)
  const child = spawn('bash', ['test/tools/coverage.sh'], { cwd: dir, detached: true, stdio: 'ignore',
    env: { ...process.env, TMPDIR: tmp, NODE_OPTIONS: '', PATH: `${path.join(dir, 'bin')}:${process.env.PATH}` } })
  const ended = new Promise((done) => child.on('exit', (code, by) => done(code ?? by)))
  const read = (name) => { try { return fs.readFileSync(path.join(dir, name), 'utf8').trim() } catch { return '' } }
  for (let turn = 0; turn < 200 && !read('started'); turn += 1) await pause(50)
  assert.ok(read('started'), 'la suite arrancó')
  if (signal) child.kill(signal)
  fs.writeFileSync(path.join(dir, 'go'), '')
  return { code: await ended, tmp, own: read('started'), finished: read('finished'), calls: read('calls').split('\n'),
    pid: child.pid }
}

test('la suite corre en un temporal propio con su pid, que se va al terminar, y antes barre', { skip }, async () => {
  const { code, tmp, own, calls, pid } = await launched()
  assert.equal(code, 0)
  assert.equal(calls[0], 'test/tools/sweep.js')
  assert.equal(path.dirname(own), tmp)
  assert.ok(path.basename(own).startsWith(`cauce-suite-${pid}-`), own)
  assert.deepEqual(fs.readdirSync(tmp), [])
})

for (const signal of ['SIGTERM', 'SIGHUP']) {
  test(`${signal} sólo al script espera a la suite, y borra el temporal después`, { skip }, async () => {
    const { code, tmp, own, finished } = await launched(signal)
    assert.equal(code, 143)
    assert.ok(finished.startsWith(own), 'la suite encontró su temporal hasta el final')
    assert.deepEqual(fs.readdirSync(tmp), [])
  })
}

test('con SIGKILL queda el temporal, con el pid de una corrida muerta: es lo que barre la siguiente', { skip },
  async () => {
    const { tmp, own } = await launched('SIGKILL')
    assert.deepEqual(fs.readdirSync(tmp), [path.basename(own)])
    assert.equal(kept(own, tmp, Date.now() + 2 * 3600000), '')
  })

// Root borra igual lo que no tiene permisos, y ahí no hay nada que medir.
test('un resto que no se puede borrar no cambia el código con que sale la suite',
  { skip: skip || process.getuid() === 0 }, async () => {
    const { code, own } = await launched(null, 'mkdir "$TMPDIR/ro"; touch "$TMPDIR/ro/x"; chmod 555 "$TMPDIR/ro"')
    fs.chmodSync(path.join(own, 'ro'), 0o755)
    assert.equal(code, 0)
  })

// El gate del commit y del push corre `npm test` y no `coverage.sh`: ahí es donde más se corta una suite.
test('npm test también barre antes de correr', () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'))
  assert.match(scripts.test, /^node test\/tools\/sweep\.js && /)
})
