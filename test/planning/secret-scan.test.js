'use strict'

// El escaneo de credenciales por contenido (caso 591), a dos alturas: `scan` sobre el texto de una entrada de `done/`,
// una nota y una línea de inbox, y `check` en modo de tareas, que lo corre como aviso sobre lo propio del árbol. Los
// valores salen de `fakeSecrets`, armados al correr: ninguno está entero en un archivo trackeado.

const { outsideTempRoot, opsConfig, run, mountTaskTree } = require('../support/environment')
const { fakeSecrets } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const SS = require('../../engine/core/secret-scan')

const SECRETS = fakeSecrets()
const ALL = Object.values(SECRETS).flat()
const TEMPLATE = path.resolve(__dirname, '..', '..', 'template')
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text) }
// Los tres lugares donde se pega una clave, y la línea donde queda.
const PLACES = {
  done: (value) => [`- [x] **pegue** — Prueba\n  acept: x\n  done: probé con ${value} (exit 0)\n  owner: ana\n`, 3],
  note: (value) => [`# Notas\n\nel de hoy:\n${value}\n`, 4],
  inbox: (value) => [`- **clave** — probar con ${value}\n`, 1],
}
const rulesOf = (found) => found.map((one) => one.rule)

test('cada formato de la tabla se encuentra en done/, en una nota y en inbox, con su línea', () => {
  assert.deepEqual(Object.keys(SECRETS).sort(), [...SS.RULES].sort(), 'un positivo por fila de la tabla')
  for (const [rule, values] of Object.entries(SECRETS)) {
    for (const [place, of] of Object.entries(PLACES)) {
      values.forEach((value, i) => {
        const [text, line] = of(value)
        assert.deepEqual(SS.scan(text), [{ rule, line }], `${rule} #${i} en ${place}`)
      })
    }
  }
})

test('la salida dice el formato y la línea, nunca el valor ni un pedazo', () => {
  for (const value of ALL) {
    const found = SS.scan(PLACES.note(value)[0])
    assert.equal(found.length, 1)
    assert.deepEqual(Object.keys(found[0]).sort(), ['line', 'rule'])
    const said = JSON.stringify(found)
    for (const piece of value.split(/[\s_-]+/).filter((one) => one.length >= 8)) assert.ok(!said.includes(piece))
  }
})

test('una clave pegada desde un JSON, con los saltos escritos como \\n, también es una clave', () => {
  const pem = SECRETS['private-key'][0]
  assert.deepEqual(SS.scan(`{"private_key": "${pem.replaceAll('\n', '\\n')}"}\n`), [{ rule: 'private-key', line: 1 }])
})

test('el texto de ejemplo no es una clave: relleno, el ejemplo de AWS, el encabezado en prosa, lo recortado', () => {
  const dash = '-'.repeat(5)
  const body = SECRETS['private-key'][0].split('\n')[1]
  const examples = [
    `relleno: ${'gh'}p_${'x'.repeat(36)}`,
    `relleno a medias: ${'gh'}p_ABC123${'x'.repeat(30)}`,
    `GITHUB_TOKEN=${'gh'}p_<tu-token>`,
    `la de ejemplo: ${'AK'}IA${'IOSFODNN7'}EXAMPLE`,
    `en español: ${'AK'}IA${'EJEMPLO'}${'Q1W2E3R4S5'}`,
    `una clave privada empieza con ${dash}BEGIN PRIVATE KEY${dash} y sigue el cuerpo`,
    `y termina el archivo: ${dash}BEGIN PRIVATE KEY${dash}`,
    `${dash}BEGIN PRIVATE KEY${dash}\n${body.slice(0, 30)}...\n${dash}END PRIVATE KEY${dash}`,
    `${dash}BEGIN PRIVATE KEY${dash}\n${'A'.repeat(64)}\n${dash}END PRIVATE KEY${dash}`,
    `${'gh'}p_${'A1b2C3d4E5f6G7h8I9j0K1l2'}...`,
    `${'gl'}pat-${'ab'.repeat(12)}`,
    'ASIA_PACIFIC_REGION_CODE y ASIAPACIFIC en un identificador',
  ]
  for (const one of examples) assert.deepEqual(SS.scan(`# Ejemplos\n\n${one}\n`), [], one.slice(0, 20))
})

test('un token entre marcas o con relleno agregado antes o detrás sigue siendo un token', () => {
  const [github] = SECRETS.github
  const [aws] = SECRETS.aws
  const [gitlab] = SECRETS.gitlab
  const [slack] = SECRETS.slack
  const cases = [
    [`<code>${github}</code>`, 'github'], [`| ${github}<br> |`, 'github'], [`usé ${github}... y anduvo`, 'github'],
    [`${github}_example`, 'github'], [`${github}_${'x'.repeat(8)}`, 'github'],
    [`${aws}EXAMPLE`, 'aws'], [`${aws}EJEMPLO`, 'aws'],
    // Y el relleno puesto adelante, entre el prefijo y un cuerpo real.
    [github.replace('_', '_EXAMPLE'), 'github'], [github.replace('_', `_${'x'.repeat(8)}`), 'github'],
    [github.replace('_', '_ejemplo_'), 'github'], [aws.replace('IA', 'IAEXAMPLE'), 'aws'],
    [gitlab.replace('-', `-${'x'.repeat(8)}`), 'gitlab'], [slack.replace('-', '-EXAMPLE-'), 'slack'],
  ]
  for (const [text, rule] of cases) assert.deepEqual(SS.scan(`${text}\n`), [{ rule, line: 1 }], text.slice(0, 8))
})

test('una clave privada en una sola línea, en una fila de tabla o citada, también es una clave', () => {
  for (const pem of SECRETS['private-key']) {
    const flat = pem.trim().split('\n').join(' ')
    const quoted = (open, close) => pem.trim().split('\n').map((one) => `${open}${one}${close}`).join('\n')
    for (const text of [flat, `| clave | ${flat} |`, quoted('> ', ''), quoted('  "', '",'), quoted("  - '", "'")]) {
      assert.deepEqual(SS.scan(`# Notas\n${text}\n`), [{ rule: 'private-key', line: 2 }], flat.slice(0, 24))
    }
  }
})

test('dos formatos en la misma línea salen los dos, y el mismo dos veces sale una', () => {
  const [github] = SECRETS.github
  const [aws] = SECRETS.aws
  assert.deepEqual(rulesOf(SS.scan(`a ${github} b ${aws} c ${github}\n`)), ['aws', 'github'])
})

function instance(label) {
  const root = outsideTempRoot(label)
  const ops = path.join(root, 'acme-ops')
  for (const dir of ['planning', 'integrations', 'organization']) {
    fs.cpSync(path.join(TEMPLATE, dir), path.join(ops, dir), { recursive: true })
  }
  write(path.join(ops, 'ops.config.json'),
    JSON.stringify({ ...opsConfig(), tasks: { repo: 'https://example.com/acme-ops.git', branch: 'tasks' } }))
  write(path.join(ops, 'organization', 'people.json'), JSON.stringify({ people: {
    ana: { ids: ['ana@example.com'], teams: ['pagos'] }, beto: { ids: ['beto@example.com'], teams: ['pagos'] } } }))
  write(path.join(ops, 'ops.config.local.json'), JSON.stringify({ tasksPath: '../acme-ops-tasks' }))
  const tree = path.join(root, 'acme-ops-tasks')
  mountTaskTree(tree, 'https://example.com/acme-ops.git')
  return { ops, planning: path.join(ops, 'planning'), tree }
}

const check = (planning, email) => {
  const result = run(['check', planning], undefined, { CAUCE_OWNER: email })
  return { status: result.status, said: `${result.stdout}${result.stderr}` }
}
const warned = (said) => said.split('\n').filter((one) => /tiene lo que parece/.test(one))
  .map((one) => one.replace(/^⚠ /, '').split(': tiene lo que parece ').join(' → ').replace(/;.*$/, ''))

test('check en modo de tareas avisa de lo propio, sin el valor y sin frenar; lo de otra persona no lo lee', () => {
  const { planning, tree } = instance('secret-scan-check')
  const [github] = SECRETS.github
  const [aws] = SECRETS.aws
  const [gitlab] = SECRETS.gitlab
  const [slack] = SECRETS.slack
  const [pem] = SECRETS['private-key']
  write(path.join(tree, 'done', 'pegue.md'), PLACES.done(github)[0])
  write(path.join(tree, 'people', 'ana', 'notes', 'maquina.md'), PLACES.note(pem)[0])
  write(path.join(tree, 'people', 'ana', 'inbox', 'ideas', 'clave.md'), PLACES.inbox(slack)[0])
  write(path.join(tree, 'teams', 'pagos', 'inbox', 'ideas', 'ana.compartida.md'), `- **compartida** — ${aws}\n`)
  const claim = (id, owner, token) => `---\nmilestone: ${id}\nowner: ${owner}\nstarted: 2026-11-20\n---\n\n${token}\n`
  write(path.join(tree, 'claims', 'hito.md'), claim('hito', 'ana', gitlab))
  // Lo privado de ana no se commitea, y lo de beto lo corrige beto.
  write(path.join(tree, 'done', 'de-beto.md'), PLACES.done(aws)[0].replace('owner: ana', 'owner: beto'))
  write(path.join(tree, 'claims', 'de-beto.md'), claim('de-beto', 'beto', slack))
  write(path.join(tree, 'people', 'ana', 'scratch', 'mio.md'), `${github}\n`)
  write(path.join(tree, 'people', 'beto', 'notes', 'otra.md'), `${github}\n`)
  write(path.join(tree, 'teams', 'pagos', 'inbox', 'ideas', 'beto.suya.md'), `- **suya** — ${gitlab}\n`)
  const ana = check(planning, 'ana@example.com')
  assert.deepEqual(warned(ana.said), [
    'claims/hito.md:7 → un token de GitLab',
    'done/pegue.md:3 → un token de GitHub',
    'people/ana/inbox/ideas/clave.md:1 → un token de Slack',
    'people/ana/notes/maquina.md:4 → una clave privada',
    'teams/pagos/inbox/ideas/ana.compartida.md:1 → una clave de acceso de AWS',
  ], ana.said)
  assert.doesNotMatch(ana.said, /✗ .*parece/)
  const other = check(planning, 'beto@example.com')
  assert.deepEqual(warned(other.said), ['claims/de-beto.md:7 → un token de Slack',
    'done/de-beto.md:3 → una clave de acceso de AWS', 'people/beto/notes/otra.md:1 → un token de GitHub',
    'teams/pagos/inbox/ideas/beto.suya.md:1 → un token de GitLab'], other.said)
  for (const said of [ana.said, other.said]) {
    for (const value of ALL) {
      for (const piece of value.split(/[\s_-]+/).filter((one) => one.length >= 8)) assert.ok(!said.includes(piece))
    }
  }
})

test('sin la clave tasks, check no escanea: la misma entrada en done/ de ops no dice nada', () => {
  const { planning } = instance('secret-scan-off')
  write(path.join(planning, '..', 'ops.config.json'), JSON.stringify(opsConfig()))
  write(path.join(planning, 'done', 'pegue.md'), PLACES.done(SECRETS.github[0])[0].replace('  owner: ana\n', ''))
  const off = check(planning, 'ana@example.com')
  assert.deepEqual(warned(off.said), [], off.said)
  assert.doesNotMatch(off.said, /credencial|parece un|parece una/)
})
