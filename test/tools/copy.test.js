'use strict'

// Caso 536: cada prueba ejerce una de las garantías de `ops copy`, que enumera el encabezado de `engine/cli/copy.js`.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync, spawnSync } = require('node:child_process')

const ARGS = path.join(__dirname, '..', '..', 'engine', 'cli', 'args.js')
const COPY = path.join(__dirname, '..', '..', 'engine', 'cli', 'copy.js')

function repo(prefix) {
  const root = tempRoot(prefix)
  execFileSync('git', ['-C', root, 'init', '-q'])
  fs.writeFileSync(path.join(root, '.gitignore'), '.cache/\n')
  fs.mkdirSync(path.join(root, 'src'))
  fs.writeFileSync(path.join(root, 'src', 'app.js'), 'module.exports = 1\n')
  execFileSync('git', ['-C', root, 'add', '.gitignore', 'src/app.js'])
  fs.writeFileSync(path.join(root, 'src', 'app.test.js'), 'test("nuevo", () => {})\n')
  fs.mkdirSync(path.join(root, '.cache'))
  fs.writeFileSync(path.join(root, '.cache', 'big.bin'), Buffer.alloc(2 * 1024 * 1024))
  return root
}
const exists = (dir, rel) => fs.existsSync(path.join(dir, rel))

test('copia lo trackeado y lo nuevo no ignorado, sin lo ignorado ni el .git, y da la ruta sola', () => {
  const root = repo('cauce-copia-')
  const dest = path.join(tempRoot('cauce-copia-destino-'), 'copia')
  const out = run(['copy', path.join(root, 'src'), dest])
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout, `${dest}\n`, 'la ruta sale sola por stdout')
  for (const rel of ['.gitignore', 'src/app.js', 'src/app.test.js']) assert.ok(exists(dest, rel), rel)
  for (const rel of ['.cache', '.git']) assert.ok(!exists(dest, rel), rel)
  assert.match(out.stderr, /No vino lo que git ignora/)
  // Sin destino, va al temporal del sistema.
  const tmp = tempRoot('cauce-copia-tmp-')
  const free = run(['copy', root], undefined, { TMPDIR: tmp })
  assert.equal(free.status, 0, free.stderr)
  assert.ok(exists(free.stdout.trim(), 'src/app.test.js'))
  assert.ok(free.stdout.startsWith(`${tmp}${path.sep}cauce-copy-`), free.stdout)
})

test('no borra un destino ocupado, se niega pasado el tope y pide un repositorio', () => {
  const root = repo('cauce-copia-limites-')
  const dest = tempRoot('cauce-copia-ocupado-')
  fs.writeFileSync(path.join(dest, 'mio.txt'), 'no se toca\n')
  const busy = run(['copy', root, dest])
  assert.equal(busy.status, 1)
  assert.match(busy.stderr, /ya existe y no es una carpeta vacía; ops copy no borra nada/)
  assert.equal(fs.readFileSync(path.join(dest, 'mio.txt'), 'utf8'), 'no se toca\n')
  assert.deepEqual(fs.readdirSync(dest), ['mio.txt'])
  const empty = tempRoot('cauce-copia-vacio-')
  assert.equal(run(['copy', root, empty]).status, 0, 'una carpeta vacía sí sirve')
  const big = run(['copy', root, path.join(tempRoot('cauce-copia-tope-'), 'c'), '--max-mb', '0.00001'])
  assert.equal(big.status, 1)
  assert.match(big.stderr, /pesa .* MB sin lo ignorado, y el tope es/)
  assert.equal(run(['copy', root, '--max-mb', 'x']).status, 2)
  assert.equal(run(['copy', tempRoot('cauce-copia-sin-git-')]).status, 2)
  assert.equal(run(['copy']).status, 2)
})

test('no copia adentro del repo, avisa lo que no copia y los enlaces que salen, y nombra una copia a medias', () => {
  const root = repo('cauce-copia-bordes-')
  const inside = run(['copy', root, path.join(root, 'copia')])
  assert.equal(inside.status, 1)
  assert.match(inside.stderr, /está dentro de .*: la copia quedaría en el árbol que copia/)
  assert.ok(!exists(root, 'copia'), 'no la crea')
  fs.symlinkSync(path.join(root, 'src', 'app.js'), path.join(root, 'vivo'))
  fs.symlinkSync('src/app.js', path.join(root, 'adentro'))
  const nested = path.join(root, 'anidado')
  fs.mkdirSync(nested)
  execFileSync('git', ['-C', nested, 'init', '-q'])
  const dest = path.join(tempRoot('cauce-copia-bordes-destino-'), 'c')
  const out = run(['copy', root, dest])
  assert.equal(out.status, 0, out.stderr)
  assert.match(out.stderr, /apuntan fuera de la copia, y lo que se escriba por ellos cae ahí: vivo$/m)
  assert.match(out.stderr, /No se copió lo que no es archivo —submódulos, repos anidados—: anidado\//)
  assert.match(out.stderr, /^5 archivo\(s\)/m, 'cuenta lo copiado')
  assert.ok(fs.lstatSync(path.join(dest, 'adentro')).isSymbolicLink())
  // Un archivo que no se puede leer corta la copia, y el mensaje dice dónde quedó.
  if (process.getuid && process.getuid() !== 0) {
    fs.chmodSync(path.join(root, 'src', 'app.test.js'), 0)
    const half = path.join(tempRoot('cauce-copia-media-'), 'c')
    const broken = run(['copy', root, half])
    fs.chmodSync(path.join(root, 'src', 'app.test.js'), 0o644)
    assert.equal(broken.status, 1)
    assert.match(broken.stderr, new RegExp(`La copia quedó a medias en ${half} \\(EACCES\\); ops copy no la borra`))
  }
  const linked = path.join(tempRoot('cauce-copia-enlace-'), 'repo')
  fs.symlinkSync(root, linked)
  assert.match(run(['copy', linked, path.join(linked, 'a', 'b', 'c')]).stderr, /está dentro de/)
  assert.ok(!exists(root, 'a'))
  // Un destino que no se puede crear se dice con el mensaje del comando.
  const flat = path.join(tempRoot('cauce-copia-plano-'), 'plano.txt')
  fs.writeFileSync(flat, 'x\n')
  assert.match(run(['copy', root, path.join(flat, 'c')]).stderr, /^No se pudo crear .* \(ENOTDIR\)\./m)
  // Un destino que es un enlace colgante se niega con el mensaje del comando, no con el error crudo.
  const dangling = path.join(tempRoot('cauce-copia-colgante-'), 'c')
  fs.symlinkSync('no-existe', dangling)
  assert.match(run(['copy', root, dangling]).stderr, /ya existe y no es una carpeta vacía/)
})

// Caso 651: la copia de un commit y el barrido de las copias que quedaron en el temporal.
test('con --commit copia lo que ese commit graba, sin tocar el índice ni el árbol', () => {
  const root = repo('cauce-copia-commit-')
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
    { encoding: 'utf8' })
  git('commit', '-qm', 'base')
  fs.writeFileSync(path.join(root, 'src', 'app.js'), 'module.exports = 2\n')
  git('add', 'src/app.js')
  const before = git('status', '--porcelain')
  const dest = path.join(tempRoot('cauce-copia-commit-destino-'), 'copia')
  const out = run(['copy', root, dest, '--commit', 'HEAD'])
  assert.equal(out.status, 0, out.stderr)
  assert.equal(out.stdout, `${dest}\n`)
  assert.equal(fs.readFileSync(path.join(dest, 'src', 'app.js'), 'utf8'), 'module.exports = 1\n', 'la del commit')
  assert.ok(!exists(dest, 'src/app.test.js'), 'lo que no está en el commit no viaja')
  assert.ok(!exists(dest, '.git'))
  assert.equal(git('status', '--porcelain'), before, 'el índice y el árbol quedan como estaban')
  assert.equal(fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8'), 'module.exports = 2\n')

  const bad = run(['copy', root, path.join(tempRoot('cauce-copia-commit-malo-'), 'copia'), '--commit', 'no-existe'])
  assert.equal(bad.status, 2)
  assert.match(bad.stderr, /no-existe no nombra un commit/)

  // Caso 710.
  for (const tail of [['--commit'], ['--commit', ''], ['--commit', '--max-mb', '50']]) {
    const empty = path.join(tempRoot('cauce-copia-commit-vacio-'), 'copia')
    const refused = run(['copy', root, empty, ...tail])
    assert.equal(refused.status, 2, JSON.stringify(tail))
    assert.match(refused.stderr, /--commit necesita un valor/)
    assert.ok(!fs.existsSync(empty), `${JSON.stringify(tail)} no deja una copia del árbol vivo`)
  }
  // Sin el CLI delante.
  const alone = path.join(tempRoot('cauce-copia-commit-solo-'), 'copia')
  const direct = spawnSync(process.execPath, ['-e', `const { parse } = require(${JSON.stringify(ARGS)})
    require(${JSON.stringify(COPY)}).copy(process.argv[1], process.argv[2], parse(['copy', '--commit']))`,
  root, alone], { encoding: 'utf8' })
  assert.equal(direct.status, 2, direct.stderr)
  assert.match(direct.stderr, /--commit necesita la ref de un commit/)
  assert.ok(!fs.existsSync(alone), 'no deja una copia del árbol vivo')
})

const HOURS = 3600000
// Una copia como la deja `ops copy`, con todo lo de adentro escrito hace `hours` horas.
function leftover(tmp, name, hours) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'x\n')
  const when = new Date(Date.now() - hours * HOURS)
  for (const one of [path.join(dir, 'src', 'app.js'), path.join(dir, 'src'), dir]) fs.utimesSync(one, when, when)
  return dir
}

test('el barrido lista sin borrar, y con --apply saca sólo las copias viejas de ops copy', () => {
  const tmp = tempRoot('cauce-barrido-')
  const old = leftover(tmp, 'cauce-copy-api-AAAA', 30)
  const fresh = leftover(tmp, 'cauce-copy-api-BBBB', 1)
  const other = leftover(tmp, 'otra-cosa', 30)
  const mine = leftover(tempRoot('cauce-barrido-ajeno-'), 'trabajo', 30)
  fs.symlinkSync(mine, path.join(tmp, 'cauce-copy-enlace'))

  const listing = run(['copy', '--sweep'], undefined, { TMPDIR: tmp })
  assert.equal(listing.status, 0, listing.stderr)
  assert.match(listing.stdout, new RegExp(`se borraría ${old} `))
  assert.match(listing.stdout, new RegExp(`se queda ${fresh}: lo último que se escribió adentro tiene menos de 6 h`))
  assert.match(listing.stdout, /Nada se borró: repetilo con --apply/)
  // Sin `--sweep`, las banderas del barrido no se aceptan calladas.
  const stray = run(['copy', tmp, '--apply'], undefined, { TMPDIR: tmp })
  assert.equal(stray.status, 2)
  assert.match(stray.stderr, /son del barrido/)
  assert.ok(fs.existsSync(old), 'sin --apply no se borra nada')

  const applied = run(['copy', '--sweep', '--apply'], undefined, { TMPDIR: tmp })
  assert.equal(applied.status, 0, applied.stderr)
  assert.match(applied.stdout, new RegExp(`borrada ${old}`))
  assert.ok(!fs.existsSync(old), 'la vieja se fue')
  for (const kept of [fresh, other, mine, path.join(mine, 'src', 'app.js')]) assert.ok(fs.existsSync(kept), kept)
  assert.match(applied.stdout, /cauce-copy-enlace: no es una carpeta/)

  // Con la carpeta de arriba vieja y un archivo recién tocado adentro, se queda.
  const working = leftover(tmp, 'cauce-copy-api-EEEE', 30)
  fs.writeFileSync(path.join(working, 'src', 'app.js'), 'mutado\n')
  const still = run(['copy', '--sweep', '--apply'], undefined, { TMPDIR: tmp })
  assert.match(still.stdout, new RegExp(`se queda ${working}: lo último que se escribió`))
  assert.ok(fs.existsSync(working))

  // El umbral se puede bajar, y una copia en la que un proceso está parado se queda igual.
  const S = require('../../engine/cli/copy-sweep')
  const busy = S.leftovers(tmp, 0, Date.now(), [path.join(fs.realpathSync(fresh), 'src')])
  assert.match(busy.find((one) => one.dir === fresh).keep, /un proceso está trabajando adentro/)
  assert.equal(S.leftovers(tmp, 0, Date.now(), []).find((one) => one.dir === fresh).keep, '')
})

test('el barrido se niega donde el temporal no es un lugar desechable', () => {
  const S = require('../../engine/cli/copy-sweep')
  const work = tempRoot('cauce-barrido-trabajo-')
  execFileSync('git', ['-C', work, 'init', '-q'])
  const mine = leftover(work, 'cauce-copy-respaldo-a-mano', 30)
  for (const [tmp, why] of [[work, /está dentro del repositorio/], ['.', /es una ruta relativa/]]) {
    const out = run(['copy', '--sweep', '--older-than', '0', '--apply'], work, { TMPDIR: tmp })
    assert.equal(out.status, 1, out.stdout)
    assert.match(out.stderr, why)
    assert.ok(fs.existsSync(path.join(mine, 'src', 'app.js')), 'la carpeta de trabajo sigue')
  }
  assert.match(S.undisposable(require('node:os').homedir()), /es la raíz, el home/)
  assert.match(S.undisposable(path.parse(work).root), /es la raíz, el home/)
  assert.equal(S.undisposable(tempRoot('cauce-barrido-temporal-')), '')
})

test('el borrado del barrido se niega a todo lo que no sea una copia colgando del temporal', () => {
  const S = require('../../engine/cli/copy-sweep')
  const tmp = tempRoot('cauce-barrido-defensa-')
  const copyDir = leftover(tmp, 'cauce-copy-api-CCCC', 30)
  assert.equal(S.refusal(copyDir, tmp), '')
  assert.match(S.refusal(leftover(tmp, 'otra-cosa', 30), tmp), /no es una carpeta cauce-copy-\* colgando de/)
  assert.match(S.refusal(path.join(copyDir, 'src'), tmp), /no es una carpeta cauce-copy-\* colgando de/)
  assert.match(S.refusal(tmp, tmp), /no es una carpeta cauce-copy-\* colgando de/)
  assert.match(S.refusal(path.join(tmp, 'cauce-copy-no-esta'), tmp), /ya no está/)
  const elsewhere = leftover(tempRoot('cauce-barrido-defensa-otro-'), 'cauce-copy-api-DDDD', 30)
  assert.match(S.refusal(elsewhere, tmp), /no es una carpeta cauce-copy-\* colgando de/)
})

test('el tope del tmpfs y los directorios de trabajo salen de /proc, y sin /proc no hay ninguno', () => {
  const { tmpfsLimit } = require('../../engine/cli/copy')
  const { workingDirs } = require('../../engine/cli/copy-sweep')
  const proc = tempRoot('cauce-copia-proc-')
  fs.writeFileSync(path.join(proc, 'mounts'), '/dev/disk / ext4 rw 0 0\ntmpfs /memoria tmpfs rw 0 0\n')
  fs.writeFileSync(path.join(proc, 'meminfo'), 'MemTotal:  8192 kB\nMemAvailable:  4096 kB\n')
  assert.equal(tmpfsLimit('/memoria/copia', proc), 4096 * 1024 / 4, 'en un tmpfs, un cuarto de lo disponible')
  assert.equal(tmpfsLimit('/disco/copia', proc), Infinity, 'fuera de un tmpfs, sólo el tope fijo')
  const missing = path.join(proc, 'no-existe')
  assert.equal(tmpfsLimit('/memoria/copia', missing), Infinity)

  const working = tempRoot('cauce-copia-trabajando-')
  for (const pid of ['101', '202']) fs.mkdirSync(path.join(proc, pid))
  fs.symlinkSync(working, path.join(proc, '101', 'cwd'))
  fs.mkdirSync(path.join(proc, 'self'))
  assert.deepEqual(workingDirs(proc), [working], 'sin cwd que leer o sin número de proceso, no cuenta')
  assert.equal(workingDirs(missing), null)
})
