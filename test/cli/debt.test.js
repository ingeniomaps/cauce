'use strict'

// `ops debt` (caso 721): junta las marcas `shortcut:` de los repositorios declarados y dice cuáles no dicen qué las
// reabre y cuáles no tienen su entrada en «## Deuda».

const { tempRoot, run } = require('../support/environment')
const { machines, WHO } = require('../support/tasks-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const TEMPLATE_PLANNING = path.resolve(__dirname, '..', '..', 'template', 'planning')
const write = (dir, file, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), text)
}
const git = (dir, ...args) => spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])

// Una instancia sidecar con un repositorio de producto al lado, declarado como `app`.
function bench(name) {
  const base = tempRoot(name)
  const ops = path.join(base, 'ops')
  fs.cpSync(TEMPLATE_PLANNING, path.join(ops, 'planning'), { recursive: true })
  write(ops, 'ops.config.json', JSON.stringify({ project: 'demo', workspaceRoots: [{ name: 'app', path: '../app' }] }))
  const app = path.join(base, 'app')
  write(app, 'src/cache.js', [
    '// shortcut: la caché vive en memoria y se pierde al reiniciar, se pasa a Redis con más de una instancia',
    'const cache = new Map()',
    '# shortcut: sin reintentos',
    '// Un comentario que habla de un shortcut: no es una marca porque no empieza así.',
    '',
  ].join('\n'))
  write(app, 'scripts/sync.sh',
    '#!/bin/sh\n# shortcut: copia completa cada vez, se hace incremental pasado el millón de filas\n')
  git(app, 'init', '-q')
  git(app, 'add', '--', 'src', 'scripts')
  git(app, 'commit', '-q', '-m', 'app')
  return { ops, app }
}

test('lista cada marca y señala la que no dice qué la reabre y la que no está en Deuda', () => {
  const { ops } = bench('cauce-debt-')
  const inbox = path.join(ops, 'planning', 'INBOX.md')
  fs.writeFileSync(inbox, fs.readFileSync(inbox, 'utf8').replace('## Deuda\n',
    '## Deuda\n\n- **cache-en-memoria** — La caché de `src/cache.js` se pierde al reiniciar.\n'))
  const listed = run(['debt', ops, '--json'])
  assert.equal(listed.status, 0, listed.stderr)
  const found = JSON.parse(listed.stdout).marks
  const at = (file, line) => found.find((one) => one.file === file && one.line === line)
  assert.equal(found.length, 3, listed.stdout)
  assert.deepEqual(at('app/src/cache.js', 1).signals, [])
  // La entrada nombra el archivo, y eso cubre todas sus marcas: el número de línea se corre con el primer cambio.
  assert.deepEqual(at('app/src/cache.js', 3).signals, ['sin-condicion'])
  assert.deepEqual(at('app/scripts/sync.sh', 2).signals, ['sin-deuda'])
  assert.match(at('app/src/cache.js', 3).text, /^sin reintentos$/)
})

test('la salida para leer nombra el archivo, la línea y lo que falta', () => {
  const { ops } = bench('cauce-debt-text-')
  const listed = run(['debt', ops])
  assert.equal(listed.status, 0, listed.stderr)
  assert.match(listed.stdout,
    /app\/src\/cache\.js:3 {2}sin reintentos\n {4}· no dice qué la reabre\n {4}· sin entrada en «## Deuda»/)
  assert.match(listed.stdout, /3 marca\(s\): 1 sin condición, 3 sin entrada en Deuda/)
})

test('no escribe nada en el repositorio que recorre', () => {
  const { ops, app } = bench('cauce-debt-readonly-')
  fs.writeFileSync(path.join(app, 'src', 'nuevo.js'), '// shortcut: sin trackear, todavía no cuenta\n')
  const before = spawnSync('git', ['-C', app, 'status', '--porcelain'], { encoding: 'utf8' }).stdout
  const listed = run(['debt', ops, '--json'])
  assert.equal(listed.status, 0, listed.stderr)
  assert.equal(JSON.parse(listed.stdout).marks.length, 3, 'lo sin trackear no se lee')
  assert.equal(spawnSync('git', ['-C', app, 'status', '--porcelain'], { encoding: 'utf8' }).stdout, before)
})

test('una raíz que no es un repositorio se dice y no frena a las demás', () => {
  const { ops } = bench('cauce-debt-missing-')
  const config = path.join(ops, 'ops.config.json')
  const parsed = JSON.parse(fs.readFileSync(config, 'utf8'))
  parsed.workspaceRoots.push({ name: 'web', path: '../no-existe' })
  fs.writeFileSync(config, JSON.stringify(parsed))
  const listed = run(['debt', ops])
  assert.equal(listed.status, 0, listed.stderr)
  assert.match(listed.stderr, /web \(\.\.\/no-existe\): no hay un repositorio de git/)
  assert.match(listed.stdout, /3 marca\(s\)/)
})

test('la carpeta de al lado que declara el sidecar se recorre repo por repo, sin la propia instancia', () => {
  const { ops, app } = bench('cauce-debt-folder-')
  const config = path.join(ops, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ project: 'demo', workspaceRoots: [{ name: 'main', path: '..' }] }))
  write(ops, 'notas.js', '// shortcut: en la instancia, que no se recorre\n')
  git(ops, 'init', '-q')
  git(ops, 'add', '--', 'notas.js')
  git(ops, 'commit', '-q', '-m', 'ops')
  const listed = run(['debt', ops, '--json'])
  assert.equal(listed.status, 0, listed.stderr)
  assert.deepEqual(JSON.parse(listed.stdout).marks.map((one) => one.file).sort(),
    ['main/app/scripts/sync.sh', 'main/app/src/cache.js', 'main/app/src/cache.js'])
  assert.ok(fs.existsSync(app))
})

test('un nombre con dos puntos o con acento sale tal cual y se cruza con la Deuda que lo nombra', () => {
  const { ops, app } = bench('cauce-debt-names-')
  write(app, 'src/a:1:b.js', '// shortcut: con dos puntos, se renombra al mover el módulo\n')
  write(app, 'src/café.py', '# shortcut: con acento, se revisa en enero\n')
  git(app, 'add', '--', 'src')
  git(app, 'commit', '-q', '-m', 'nombres')
  const inbox = path.join(ops, 'planning', 'INBOX.md')
  fs.writeFileSync(inbox, fs.readFileSync(inbox, 'utf8').replace('## Deuda\n',
    '## Deuda\n\n- **cafe** — El atajo de `src/café.py`.\n'))
  const found = JSON.parse(run(['debt', ops, '--json']).stdout).marks
  assert.deepEqual(found.find((one) => one.file === 'app/src/a:1:b.js').signals, ['sin-deuda'])
  assert.deepEqual(found.find((one) => one.file === 'app/src/café.py').signals, [])
})

test('un comentario al final de una línea de código no es una marca', () => {
  const { ops, app } = bench('cauce-debt-trailing-')
  write(app, 'src/menu.js', "const open = () => go() // shortcut: al final, no cuenta\n")
  git(app, 'add', '--', 'src')
  git(app, 'commit', '-q', '-m', 'menu')
  assert.equal(JSON.parse(run(['debt', ops, '--json']).stdout).marks.length, 3)
})

test('una entrada de Deuda cuenta si nombra la ruta entera, no un pedazo', () => {
  const { ops } = bench('cauce-debt-whole-')
  const inbox = path.join(ops, 'planning', 'INBOX.md')
  fs.writeFileSync(inbox, fs.readFileSync(inbox, 'utf8').replace('## Deuda\n',
    '## Deuda\n\n- **otro** — El de `src/precache.js` y el de `scripts/sync.sh.bak`.\n'))
  const found = JSON.parse(run(['debt', ops, '--json']).stdout).marks
  assert.ok(found.every((one) => one.signals.includes('sin-deuda')), JSON.stringify(found))
})

test('sin INBOX que leer no contesta como si no hubiera Deuda', () => {
  const { ops } = bench('cauce-debt-noinbox-')
  fs.rmSync(path.join(ops, 'planning', 'INBOX.md'))
  const listed = run(['debt', ops])
  assert.notEqual(listed.status, 0)
  assert.match(listed.stderr, /no tiene INBOX\.md/)
})

test('un repositorio con muchas líneas que dicen «shortcut:» sin ser marcas se lee igual', () => {
  const { ops, app } = bench('cauce-debt-big-')
  write(app, 'src/keys.js', "  { label: 'Guardar', shortcut: 'Ctrl+S' },\n".repeat(40000))
  git(app, 'add', '--', 'src')
  git(app, 'commit', '-q', '-m', 'teclas')
  const listed = run(['debt', ops, '--json'])
  assert.equal(listed.stderr, '')
  assert.equal(JSON.parse(listed.stdout).marks.length, 3)
})

test('una entrada de Deuda en su propio archivo de inbox/deuda/ cuenta igual que una de INBOX.md', () => {
  const { ops } = bench('cauce-debt-folder-entry-')
  write(path.join(ops, 'planning'), 'inbox/deuda/sync-completo.md',
    '- **sync-completo** — La copia completa de `scripts/sync.sh`.\n')
  const found = JSON.parse(run(['debt', ops, '--json']).stdout).marks
  assert.deepEqual(found.find((one) => one.file === 'app/scripts/sync.sh').signals, [])
})

test('fuera de una instancia lo dice con la ruta resuelta, y sin marcas lo dice en vez de callar', () => {
  const { ops, app } = bench('cauce-debt-edges-')
  const outside = run(['debt', app])
  assert.notEqual(outside.status, 0)
  assert.match(outside.stderr, /no es la raíz de una instancia: falta ops\.config\.json/)
  git(app, 'rm', '-q', '--', 'src/cache.js', 'scripts/sync.sh')
  git(app, 'commit', '-q', '-m', 'sin atajos')
  const empty = run(['debt', ops])
  assert.equal(empty.status, 0, empty.stderr)
  assert.match(empty.stdout, /^= ninguna marca `shortcut:`/)
})

test('con la clave `tasks`, cuenta la Deuda de la carpeta propia y la global del árbol, no la de otra persona', () => {
  const at = machines('cauce-debt-tree-', 'sidecar',
    { people: { people: { ana: { ids: ['ana@example.com'] }, beto: { ids: ['beto@example.com'] } } } })
  const app = path.join(at.root, 'm1', 'app')
  write(app, 'src/cache.js', '// shortcut: en memoria, se pasa a Redis\n')
  write(app, 'src/sync.js', '// shortcut: copia entera, se hace incremental\n')
  write(app, 'src/cola.js', '// shortcut: sin cola, se agrega con más de un worker\n')
  git(app, 'init', '-q')
  git(app, 'add', '--', 'src')
  git(app, 'commit', '-q', '-m', 'app')
  const config = path.join(at.one, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')),
    workspaceRoots: [{ name: 'app', path: '../app' }] }))
  const entry = (file) => `# INBOX\n\n## Deuda\n\n- **una** — Lo de \`${file}\`.\n`
  write(at.a, 'people/ana/INBOX.md', entry('src/cache.js'))
  write(at.a, 'global/INBOX.md', entry('src/sync.js'))
  write(at.a, 'people/beto/INBOX.md', entry('src/cola.js'))
  const listed = run(['debt', at.one, '--json'], at.one, { ...WHO, CAUCE_OWNER: 'ana@example.com' })
  assert.equal(listed.status, 0, listed.stderr)
  const signals = (file) => JSON.parse(listed.stdout).marks.find((one) => one.file === file).signals
  assert.deepEqual(signals('app/src/cache.js'), [])
  assert.deepEqual(signals('app/src/sync.js'), [])
  assert.deepEqual(signals('app/src/cola.js'), ['sin-deuda'])
})
