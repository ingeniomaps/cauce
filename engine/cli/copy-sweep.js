'use strict'

// `ops copy --sweep`: las copias que `ops copy` dejó en el temporal del sistema y nadie borró (caso 651). Cada
// mutación deja una, de hasta el tope de la copia, y en una máquina con el temporal en memoria eso es RAM.
//
// Decidir y borrar van separados (R23): `leftovers` recibe una carpeta y devuelve qué hay y por qué se queda, sin
// tocar nada; `refusal` dice por qué una ruta no se borra, y es lo único que hay entre la lista y `rmSync`. Sin
// `--apply` sólo lista.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { fail, REFUSED, USAGE } = require('./io')

const PREFIX = 'cauce-copy-'
const DEFAULT_HOURS = 6
const HOUR = 3600000

// Los directorios de trabajo de los procesos de esta máquina. Sale de `/proc`, que es de Linux; en otro sistema
// devuelve null y la edad queda como única señal. `proc` se recibe por lo mismo que en `tmpfsLimit` de `copy.js`.
function workingDirs(proc = '/proc') {
  let pids
  try { pids = fs.readdirSync(proc).filter((one) => /^\d+$/.test(one)) } catch { return null }
  return pids.map((pid) => {
    try { return fs.readlinkSync(path.join(proc, pid, 'cwd')) } catch { return '' }
  }).filter(Boolean)
}

// Lo más nuevo que hay adentro: una mutación en curso escribe hondo y no mueve la fecha de la carpeta de arriba.
function newest(dir) {
  let latest = 0
  const pending = [dir]
  while (pending.length) {
    const at = pending.pop()
    let stat
    try { stat = fs.lstatSync(at) } catch { continue }
    latest = Math.max(latest, stat.mtimeMs)
    if (!stat.isDirectory()) continue
    try { for (const name of fs.readdirSync(at)) pending.push(path.join(at, name)) } catch { /* se fue mientras */ }
  }
  return latest
}

// Por qué no se barre en `tmp`, o '' si es un temporal: R23 pide que el destino cuelgue de algo desechable, y el
// prefijo de una carpeta no lo prueba. Un `TMPDIR` relativo, el home, la raíz o una carpeta dentro de un repositorio
// son lugares de trabajo.
function undisposable(tmp) {
  if (!path.isAbsolute(tmp)) return `no se barre en ${tmp}: el temporal es una ruta relativa.`
  let real
  try { real = fs.realpathSync(tmp) } catch { return `no se barre en ${tmp}: no existe.` }
  const home = (() => { try { return fs.realpathSync(os.homedir()) } catch { return os.homedir() } })()
  if (real === path.parse(real).root || real === home || home.startsWith(real + path.sep)) {
    return `no se barre en ${real}: es la raíz, el home ${home} o una carpeta que lo contiene.`
  }
  for (let at = real; at !== path.dirname(at); at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, '.git'))) return `no se barre en ${real}: está dentro del repositorio ${at}.`
  }
  return ''
}

// Por qué no se borra `target`, o '' si se puede: tiene que ser una carpeta de verdad, hija directa del temporal,
// con el prefijo de quien la creó. Se compara por ruta real para que un enlace no lleve el borrado a otro lado.
function refusal(target, tmp, prefix = PREFIX) {
  const base = fs.realpathSync(tmp)
  let stat
  try { stat = fs.lstatSync(target) } catch { return `no se borra ${target}: ya no está.` }
  if (!stat.isDirectory()) return `no se borra ${target}: no es una carpeta —un enlace se sigue hasta otro lado—.`
  // En un temporal compartido, la copia de otra persona es trabajo suyo.
  if (process.getuid && stat.uid !== process.getuid()) return `no se borra ${target}: es de otro usuario.`
  const real = fs.realpathSync(target)
  if (path.dirname(real) !== base || !path.basename(real).startsWith(prefix)) {
    return `no se borra ${target}: resuelve a ${real}, que no es una carpeta ${prefix}* colgando de ${base}.`
  }
  return ''
}

// Qué copias hay en `tmp` y cuáles se pueden ir: `{ dir, hours, keep }`, con `keep` vacío en las que se borran.
function leftovers(tmp, hours, now = Date.now(), cwds = workingDirs()) {
  let names
  try { names = fs.readdirSync(tmp) } catch { return [] }
  return names.filter((name) => name.startsWith(PREFIX)).map((name) => {
    const dir = path.join(tmp, name)
    const why = refusal(dir, tmp)
    if (why) return { dir, hours: 0, keep: why }
    let real
    try { real = fs.realpathSync(dir) } catch { return { dir, hours: 0, keep: `no se borra ${dir}: ya no está.` } }
    const age = (now - newest(dir)) / HOUR
    const busy = (cwds || []).some((one) => one === real || one.startsWith(real + path.sep))
    const keep = busy ? 'un proceso está trabajando adentro'
      : age < hours ? `lo último que se escribió adentro tiene menos de ${hours} h` : ''
    return { dir, hours: Math.max(age, 0), keep }
  })
}

function sweep(cli, remove = fs.rmSync) {
  const hours = Number(cli.value('--older-than', DEFAULT_HOURS))
  if (!Number.isFinite(hours) || hours < 0) return fail('--older-than lleva una cantidad de horas, cero o más.', USAGE)
  const tmp = os.tmpdir()
  const unsafe = undisposable(tmp)
  if (unsafe) return fail(unsafe, REFUSED)
  const found = leftovers(tmp, hours)
  if (!found.length) return console.log(`✓ no hay copias de ops copy en ${tmp}`)
  const apply = cli.has('--apply')
  for (const one of found) {
    if (one.keep) { console.log(`  se queda ${one.dir}: ${one.keep}`); continue }
    if (!apply) { console.log(`  se borraría ${one.dir} (${one.hours.toFixed(1)} h sin escribirse)`); continue }
    // Otra vez, pegado al borrado: entre listar y borrar la ruta pudo cambiar.
    const why = refusal(one.dir, tmp)
    if (why) { console.log(`  ${why}`); continue }
    let failed = ''
    try { remove(one.dir, { recursive: true, force: true }) } catch (error) { failed = error.code || error.message }
    console.log(failed || fs.existsSync(one.dir) ? `  no se pudo borrar entero ${one.dir}${failed && ` (${failed})`}`
      : `  borrada ${one.dir}`)
  }
  if (!apply && found.some((one) => !one.keep)) console.log('Nada se borró: repetilo con --apply.')
}

module.exports = { leftovers, refusal, sweep, undisposable, workingDirs }
