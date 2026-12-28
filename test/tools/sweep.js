'use strict'

// Barre lo que dejó una corrida de la suite cortada por una señal (caso 770): los bancos `cauce-test-<pid>-*` de
// `test/support/environment.js` y el temporal `cauce-suite-<pid>-*` de `coverage.sh`. Los borra quien los creó al
// terminar, y a SIGKILL no lo atiende nadie. Corre al empezar `npm test` y `coverage.sh`, y nunca los frena: un resto
// que no se pudo borrar se dice y la suite sigue.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { refusal, undisposable } = require('../../engine/cli/copy-sweep')
const { alive } = require('../../engine/hooks/machine-lock')

const HOUR = 3600000
const OWNED = /^(cauce-(?:test|suite)-)(\d+)-/

// Por qué se queda `dir`, o '' si se puede borrar. No borra nada, así que se prueba con cualquier ruta (R23).
// La hora de quietud es por el temporal compartido con otro espacio de procesos —un contenedor—, donde el pid de una
// corrida viva se ve muerto: el tope de un gate son diez minutos.
function kept(dir, base, now = Date.now()) {
  const [, prefix, pid] = OWNED.exec(path.basename(dir)) || []
  if (!prefix) return `${dir} no es de una corrida de la suite`
  const why = refusal(dir, base, prefix)
  if (why) return why
  if (alive(Number(pid))) return `el proceso ${pid} sigue vivo`
  return now - fs.statSync(dir).mtimeMs < HOUR ? 'se escribió hace menos de una hora' : ''
}

// Devuelve las que borró. Dos barridos a la vez eligen lo mismo: lo que el otro ya se llevó no es un error.
function sweep(bases, { now, remove = fs.rmSync, warn = console.error } = {}) {
  const gone = []
  for (const base of new Set(bases)) {
    let names
    try { names = fs.readdirSync(base).filter((name) => OWNED.test(name)) } catch { continue }
    const unsafe = undisposable(base)
    if (unsafe) { warn(unsafe); continue }
    for (const dir of names.map((name) => path.join(base, name))) {
      try {
        if (kept(dir, base, now)) continue
        remove(dir, { recursive: true, force: true })
        gone.push(dir)
      } catch (error) { if (error.code !== 'ENOENT') warn(`no se pudo barrer ${dir}: ${error.code || error.message}`) }
    }
  }
  return gone
}

if (require.main === module) {
  const gone = sweep([os.tmpdir(), '/var/tmp'])
  if (gone.length) console.log(`barridos ${gone.length} temporales de corridas cortadas de la suite`)
}

module.exports = { kept, sweep }
