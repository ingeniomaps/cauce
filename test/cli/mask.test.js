'use strict'

// Caso 672: `ops mask` tapa lo que no tiene que quedar en una evidencia y deja lo que se prueba.

const { spawnSync } = require('node:child_process')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tempRoot } = require('../support/environment')
const { fakeSecrets } = require('../support/fakes')
const { mask } = require('../../engine/cli/mask')

const CLI = path.resolve(__dirname, '..', '..', 'engine', 'cli', 'ops.js')
const ops = (args, input) => spawnSync(process.execPath, [CLI, 'mask', ...args], { encoding: 'utf8', input })

test('tapa cada formato de credencial que conoce secret-scan y deja ver su prefijo y sus puntas', () => {
  const secrets = fakeSecrets()
  for (const token of [...secrets.github, ...secrets.gitlab, ...secrets.aws, ...secrets.slack]) {
    const out = mask(`clave: ${token}\n`)
    assert.ok(!out.includes(token), `quedó entera: ${token}`)
    assert.match(out, /\*\*\*/, token)
    assert.ok(out.includes(token.slice(0, 3)), `perdió el prefijo: ${out}`)
    assert.ok(out.includes(token.slice(-4)), `perdió el final: ${out}`)
  }
  for (const key of secrets['private-key']) {
    const out = mask(`antes\n${key}después\n`)
    const body = key.split('\n').find((line) => /^[A-Za-z0-9+/=]{40,}$/.test(line))
    assert.ok(!out.includes(body), 'quedó el cuerpo de la clave')
    assert.match(out, /PRIVATE KEY-----\n<clave privada omitida>\n-----END/)
    assert.match(out, /^antes$/m)
    assert.match(out, /^después$/m)
  }
})

test('tapa la cabecera Authorization, un JWT, una contraseña, un hash y los campos de token', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJhLWRlLXBydWViYQ'
  const out = mask([
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456',
    `token suelto ${jwt}`,
    '{"password":"hunter22","pwd":"x","access_token":"tok-1234567890abcdef","client_secret":"cs_9876543210"}',
    'user=ana&password=secreta123&next=/inicio',
    'hash: $2b$12$abcdefghijklmnopqrstuvABCDEFGHIJ0123456789./abcd',
  ].join('\n'))
  assert.match(out, /^Authorization: Bearer abcd\*\*\*3456$/m)
  assert.ok(!out.includes(jwt) && out.includes('eyJh***'), out)
  assert.match(out, /"password":"<omitida>","pwd":"<omitida>"/)
  assert.match(out, /"access_token":"tok-\*\*\*cdef","client_secret":"cs\*\*\*10"/)
  assert.match(out, /^user=ana&password=<omitida>&next=\/inicio$/m)
  assert.match(out, /^hash: <hash omitido>$/m)
})

test('tapa email, teléfono e identificador y deja montos, estados, fechas y códigos', () => {
  const kept = '"amount":120.50,"status":"PAID","date":"2026-12-08T10:00:00Z","code":"ERR_LIMIT"}\n'
    + 'HTTP/1.1 402 Payment Required\n'
  const input = '{"email":"maria.lopez@acme.com","phone":"+57 300 123 4567",'
    + `"id":"3f2a9c1e-1111-2222-3333-444455556666",${kept}`
  assert.equal(mask(input), `{"email":"ma***@acme.com","phone":"<omitido>","id":"3f2a9c1e-****-****-****",${kept}`)
})

test('un valor corto no deja ver ninguna punta', () => {
  assert.equal(mask('token=abc123'), 'token=***')
  assert.equal(mask('token=abcdefghij'), 'token=ab***ij')
})

test('ops mask filtra la entrada o un archivo, y sin poder leer no escribe nada', () => {
  const piped = ops([], 'contacto: ana.gomez@example.org\n')
  assert.equal(piped.status, 0, piped.stderr)
  assert.equal(piped.stdout, 'contacto: an***@example.org\n')
  const dir = tempRoot('cauce-mask-')
  const file = path.join(dir, 'salida.txt')
  fs.writeFileSync(file, 'Authorization: Basic dXN1YXJpbzpjbGF2ZQ==\n')
  const read = ops([file])
  assert.equal(read.stdout, 'Authorization: Basic dXN1***ZQ==\n')
  const missing = ops([path.join(dir, 'no-esta.txt')])
  assert.equal(missing.status, 2)
  assert.equal(missing.stdout, '')
  assert.match(missing.stderr, /No se pudo leer .*No se escribió nada/)
})

test('sin archivo y sin tubería no espera la entrada: dice cómo se usa', () => {
  // Una terminal como entrada no se puede pedir a spawnSync: se la declara antes de cargar el CLI.
  const script = `Object.defineProperty(process.stdin, 'isTTY', { value: true }); process.argv = [process.argv[0], `
    + `${JSON.stringify(CLI)}, 'mask']; require(${JSON.stringify(CLI)})`
  const result = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 10000 })
  assert.equal(result.status, 2)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /Falta qué enmascarar/)
})

test('una contraseña no sale nunca: con espacios, con comillas escapadas, en español, en una URL o en curl -u', () => {
  const out = mask([
    '{"password": "correct horse battery", "next": 1}',
    '{"password":"a\\"b","ok":1}',
    'contraseña: hunter22',
    'https://user:Sup3rSecret@host.test/path',
    'curl -u admin:S3cretPass https://api.test/x',
  ].join('\n'))
  for (const secret of ['correct horse', 'battery', 'a\\"b', 'hunter22', 'Sup3rSecret', 'S3cretPass']) {
    assert.ok(!out.includes(secret), `quedó ${secret}: ${out}`)
  }
  assert.match(out, /^\{"password": "<omitida>", "next": 1\}$/m)
  assert.match(out, /^\{"password":"<omitida>","ok":1\}$/m)
  assert.match(out, /^https:\/\/user:<omitida>@host\.test\/path$/m)
  assert.match(out, /^curl -u admin:<omitida> https:\/\/api\.test\/x$/m)
})

test('tapa cookies, cabeceras propias, Authorization en un JSON y los nombres corrientes de un secreto', () => {
  const out = mask([
    '> Cookie: sessionid=abcdef1234567890; csrftoken=zyxwvu9876543210',
    '< Set-Cookie: session=abcdef1234567890abcd; Path=/; HttpOnly',
    'Cookie: _gh_x=qwertyuiop123456; id=zxcvbnmasdf98765',
    'X-API-Key: k_abcdefghijklmnop1234',
    '{"Authorization": "Bearer abcdefghijklmnopqrstuvwxyz", "n": 1}',
    'Authorization: Digest username="u", response="6629fae49393a05397450978507c4ef1"',
    '{"secret_key":"abcdefghijklmnop","accessToken":"tok_1234567890abcdef"}',
    'STRIPE_SECRET_KEY=sk_live_abcdefghijklmnop1234',
    // Armado en partes: escrito entero, el escaneo de lo trackeado lo marcaría como un token real.
    `{"token":"${['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_')}"}`,
  ].join('\n'))
  assert.match(out, /^> Cookie: sessionid=abcd\*\*\*7890; csrftoken=zyxw\*\*\*3210$/m)
  assert.match(out, /^< Set-Cookie: session=abcd\*\*\*abcd; Path=\/; HttpOnly$/m)
  assert.match(out, /^Cookie: _gh_x=qwer\*\*\*3456; id=zxcv\*\*\*8765$/m)
  assert.match(out, /^X-API-Key: k_ab\*\*\*1234$/m)
  assert.match(out, /^\{"Authorization": "Bearer abcd\*\*\*wxyz", "n": 1\}$/m)
  assert.match(out, /^Authorization: Digest <credencial omitida>$/m)
  assert.match(out, /"secret_key":"abcd\*\*\*mnop","accessToken":"tok_\*\*\*cdef"/)
  assert.match(out, /^STRIPE_SECRET_KEY=sk_l\*\*\*1234$/m)
  assert.match(out, /^\{"token":"ghp_abcd\*\*\*6789"\}$/m, 'el prefijo del token se perdió al taparlo dos veces')
})

test('no tapa de más: la línea de abajo, null, un paquete con versión, lo que sigue a una clave citada', () => {
  const kept = 'git@github.com:org/repo.git typescript@5.6.2\n-----BEGIN PRIVATE KEY----- en prosa\nresultado: OK 200\n'
  const input = `password=\nnext line stays\n{"token": null, "phone_number": "+57 300 1234567"}\n${kept}`
  assert.equal(mask(input), `password=\nnext line stays\n{"token": null, "phone_number": "<omitido>"}\n${kept}`)
})

test('una entrada larga y hostil no lo cuelga', () => {
  // En otro proceso y con tope: una expresión que se cuelga no devuelve el control, y la prueba se colgaría con ella.
  const MB = 1e6
  for (const [name, input] of Object.entries({
    hex: 'ab12'.repeat(MB / 4), puntos: 'a.'.repeat(MB / 2), arrobas: 'a@'.repeat(MB / 2),
    cookie: `Cookie: ${'x'.repeat(MB)}`, clave: 'token'.repeat(MB / 5), dominio: `a@${'b.'.repeat(MB / 2)}1:`,
    jwt: 'eyJ-'.repeat(MB / 4), pem: '-----BEGIN PRIVATE KEY-----\n'.repeat(MB / 28),
    tapado: 'authorization: *** '.repeat(MB / 19), nulo: 'authorization: null '.repeat(MB / 20),
    escapes: `"authorization": ["${'\\"'.repeat(30000)}]\n`.repeat(16),
  })) {
    const result = spawnSync(process.execPath, [CLI, 'mask'], { input, encoding: 'utf8', timeout: 5000 })
    assert.equal(result.status, 0, `${name}: no terminó en 5 s`)
  }
})

test('una cabecera dentro de un comando o de un mensaje tapa su valor y deja el resto', () => {
  const input = [
    'curl -s -H "Authorization: Bearer abcdefghijklmnopqrstuvwxyz" -H "Accept: text/csv" https://a.test/1?status=paid',
    'curl -H "Cookie: sid=abcdef1234567890" -d amount=100 -d currency=COP https://api.test/pay',
    '{"message":"Authorization: Bearer token is invalid","code":"E_AUTH","status":401}',
    '{"set-cookie": ["connect.sid=s%3Aabcdef1234567890xyz; Path=/"], "Cookie": "_app=qwertyuiop12345678"}',
    'Password: correct horse battery',
    'phone: +57 300 1234567',
    'DB_PASSWORD=pa ss',
    'redis://:S3cretPass@cache.test:6379/0',
  ].join('\n')
  assert.equal(mask(input), [
    'curl -s -H "Authorization: Bearer abcd***wxyz" -H "Accept: text/csv" https://a.test/1?status=paid',
    'curl -H "Cookie: sid=abcd***7890" -d amount=100 -d currency=COP https://api.test/pay',
    '{"message":"Authorization: Bearer *** is invalid","code":"E_AUTH","status":401}',
    '{"set-cookie": ["connect.sid=s%3A***0xyz; Path=/"], "Cookie": "_app=qwer***5678"}',
    'Password: <omitida>',
    'phone: <omitido>',
    'DB_PASSWORD=<omitida>',
    'redis://:<omitida>@cache.test:6379/0',
  ].join('\n'))
})

test('en un arreglo de cookies tapa cada elemento, y un booleano o null en Authorization queda', () => {
  const input = '{"set-cookie": ["XSRF-TOKEN=abcdef1234567890xx; Path=/", "PHPSESSID=qwertyuiop12345678; HttpOnly"]}\n'
    + '{"authorization": true}\n{"authorization":null,"n":1}\n'
  assert.equal(mask(input), '{"set-cookie": ["XSRF-TOKEN=abcd***90xx; Path=/", "PHPSESSID=qwer***5678; HttpOnly"]}\n'
    + '{"authorization": true}\n{"authorization":null,"n":1}\n')
})

test('un arreglo de cookies partido en líneas se tapa entero, y un [ sin cierre no alcanza lo que está lejos', () => {
  const pretty = '{\n  "set-cookie": [\n    "sid=abcdef1234567890; Path=/",\n    "csrf=qwertyuiop1234567890"\n  ],\n'
  assert.equal(mask(`${pretty}  "status": 200\n}\n`), '{\n  "set-cookie": [\n    "sid=abcd***7890; Path=/",\n'
    + '    "csrf=qwer***890"\n  ],\n  "status": 200\n}\n')
  assert.equal(mask('{"authorization": "null-abcdefghijklmnop1234"}'), '{"authorization": "null***1234"}')
  assert.equal(mask('authorization: null-abcdefghijklmnop1234'), 'authorization: null***1234')
  const auth = { authorization: ['Bearer abcdefghijklmnopqrstuvwxyz', 'Basic dXNlcjpwYXNzd29yZA=='], status: 200 }
  for (const shown of [JSON.stringify(auth), JSON.stringify(auth, null, 2)]) {
    const out = mask(shown)
    assert.ok(!out.includes('abcdefghijklmnopqrstuvwxyz') && !out.includes('dXNlcjpwYXNzd29yZA=='), out)
    assert.match(out, /"Bearer abcd\*\*\*wxyz",\s*"Basic dXNl\*\*\*ZA=="\s*\],\s*"status": ?200/)
  }
  assert.equal(mask('map[Accept:[*/*] Authorization:[Bearer abcdefghijklmnopqrstuvwxyz] User-Agent:[Go]]'),
    'map[Accept:[*/*] Authorization:[Bearer abcd***wxyz] User-Agent:[Go]]')
  assert.equal(mask('{"authorization": [null, "Bearer abcdefghijklmnopqrstuvwxyz"]}'),
    '{"authorization": [null, "Bearer abcd***wxyz"]}')
  const far = `"cookie": [ "a=abcdef1234567890"\n${'x\n'.repeat(40000)}amount=100\n`
  assert.match(mask(far), /\namount=100\n$/)
})

test('ops mask lee un solo archivo', () => {
  const result = ops(['a.txt', 'b.txt'])
  assert.equal(result.status, 2)
  assert.equal(result.stdout, '')
  assert.match(result.stderr, /un solo archivo; sobra: b\.txt/)
})
