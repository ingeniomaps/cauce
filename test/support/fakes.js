'use strict'

// Comandos falsos para poner delante en el `PATH`. Es el único lugar donde una prueba escribe uno (R18):
// así se busca acá un falso parecido antes de escribir otro, y `doubles.test.js` puede exigir que cada uno
// diga por qué existe.

const fs = require('node:fs')
const path = require('node:path')

// Escribe `name` en `dir` como ejecutable, con el script entero —shebang incluido—, y devuelve su ruta.
function fakeCommand(dir, name, script) {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  fs.writeFileSync(file, script, { mode: 0o755 })
  return file
}

// Credenciales con la forma de cada formato que `secret-scan.js` busca, armadas al correr (caso 591): con la forma
// completa en un archivo trackeado, el escaneo de este repositorio daría positivo. `body` no tiene prefijo, así que
// solo no es ninguna; las claves privadas son reales y no salen de la corrida.
function fakeSecrets() {
  const { generateKeyPairSync, randomBytes } = require('node:crypto')
  const body = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'
  const pem = (type, options) => generateKeyPairSync(type, { modulusLength: 1024, namedCurve: 'prime256v1' })
    .privateKey.export(options)
  const lines = randomBytes(300).toString('base64').match(/.{1,70}/g).join('\n')
  const dash = '-'.repeat(5)
  return {
    github: ['ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_'].map((one) => `${one}${body}`),
    gitlab: ['glpat', 'gldt', 'glrt', 'glrtr', 'glcbt', 'glptt', 'glft', 'glimt', 'glagent', 'glwt', 'glsoat', 'glffct',
      'gloas'].map((one) => `${one}-${body.slice(0, 24)}`),
    aws: ['AK', 'AS'].map((one) => `${one}IAQWERTYUIOP234567`),
    slack: ['xoxb', 'xoxp', 'xapp', 'xoxe.xapp', 'xwfp'].map((one) => `${one}-1234567890-${body}`),
    'private-key': [
      pem('ed25519', { type: 'pkcs8', format: 'pem' }),
      pem('rsa', { type: 'pkcs1', format: 'pem' }),
      pem('ec', { type: 'sec1', format: 'pem' }),
      pem('ed25519', { type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'prueba' }),
      // La PEM tradicional cifrada, con `Proc-Type:` y `DEK-Info:` antes del cuerpo.
      pem('rsa', { type: 'pkcs1', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'prueba' }),
      // `export` no escribe el formato de OpenSSH: el encabezado de `ssh-keygen` sobre un cuerpo al azar.
      `${dash}BEGIN OPENSSH PRIVATE KEY${dash}\n${lines}\n${dash}END OPENSSH PRIVATE KEY${dash}\n`,
    ],
  }
}

// Un reloj quieto para los procesos de `ops` (caso 682): `claim`, `review` y `done` escriben en el árbol la hora del
// reloj, y una prueba necesita pasos separados por horas sin esperarlas. Devuelve el `NODE_OPTIONS` que lo carga; la
// hora de cada corrida va en su `FAKE_NOW`, y sin ella el reloj es el de siempre. Con `FAKE_SHIFT`, en milisegundos,
// el reloj camina corrido esa cantidad: la espera de medianoche necesita que la hora avance (caso 702).
function fakeClock(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'fake-clock.js')
  fs.writeFileSync(file, `'use strict'
const fixed = Date.parse(process.env.FAKE_NOW || '')
const shift = Number(process.env.FAKE_SHIFT || 0)
if (fixed || shift) {
  const Real = Date
  const now = () => fixed || Real.now() + shift
  global.Date = class extends Real {
    constructor(...args) { super(...(args.length ? args : [now()])) }
    static now() { return now() }
  }
}
`)
  return `--require ${file}`
}

// Dos procesos de `ops` que llegan juntos a su `fs.linkSync` (caso 775): ahí se decide cuál de dos cierres escribe la
// entrada, y sin esto la prueba dependía de que la máquina los hiciera coincidir. Cada uno se anota y espera al otro.
// Devuelve el `NODE_OPTIONS` que lo carga y cuántos llegaron, para que una carrera que no se dio no pase por medida; un
// directorio sirve para una sola. El que espera de más sale con 97, que no es ninguna salida de `ops`.
function fakeRace(dir) {
  const arrived = path.join(dir, 'arrived')
  fs.mkdirSync(arrived, { recursive: true })
  const file = path.join(dir, 'fake-race.js')
  fs.writeFileSync(file, `'use strict'
const fs = require('node:fs')
const link = fs.linkSync
fs.linkSync = (...args) => {
  fs.writeFileSync(${JSON.stringify(arrived)} + '/' + process.pid, '')
  const until = Date.now() + 30000
  while (fs.readdirSync(${JSON.stringify(arrived)}).length < 2) {
    if (Date.now() > until) { console.error('el otro proceso no llegó a linkSync'); process.exit(97) }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
  }
  return link(...args)
}
`)
  return { options: `--require ${JSON.stringify(file)}`, arrived: () => fs.readdirSync(arrived).length }
}

module.exports = { fakeClock, fakeCommand, fakeRace, fakeSecrets }
