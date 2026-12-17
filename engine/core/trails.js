'use strict'

// Los rastros que Cauce escribe **dentro** de la instancia y que no viajan: son evidencia de una corrida
// local, de la máquina donde ocurrió, y committearlos sería historia que nadie lee y un conflicto por
// commit. Cada uno nace con su razón escrita en `template/gitignore`, al lado de su línea. Las aprobaciones
// que una persona escribe a mano no son un rastro, pero no viajan por lo mismo y se avisan igual (caso 445).
//
// Viven declarados acá y no en el módulo que escribe cada uno porque son cinco —`verify`, `push`, el
// chat, los frenos y las corridas— y hacían falta en un lugar más: el aviso de abajo. Escribir la lista
// ahí habría dejado otra copia de la misma ruta, que es la que se pudre cuando alguien renombra un archivo
// (caso 128).
const VERIFY = 'planning/.verify-log'
const PUSH = 'planning/.push-log'
const GRANT = 'planning/.grant-log'
const BLOCK = 'planning/.block-log'
const RUNS = 'planning/.run-log'
const WORK_LOCK = 'planning/.work-lock'

const LOCAL = [VERIFY, PUSH, GRANT, BLOCK, RUNS, WORK_LOCK, 'planning/.ops-approval']

const { spawnSync } = require('node:child_process')
const { mode } = require('./ownership')
const { shellWord } = require('./files')

// A quién le toca esta pregunta. Los rastros los escribe Cauce **dentro de una instancia**, así que en una
// raíz que no lo es no existen ni van a existir, y avisar ahí es hablar de algo imposible: el molde de este
// repositorio lo recibía una vez por corrida, con `check template/planning` (caso 133).
//
// Se mira el modo declarado y no el nombre de la carpeta, porque las tres formas de no ser una instancia
// son la misma pregunta: `toolkit` —acá se fabrica Cauce—, `{{MODE}}` sin renderizar —el molde, que es la
// raíz que dispara el falso positivo— y la ausencia de configuración. Un modo ilegible o fuera del enum
// también cae del lado silencioso, y eso no esconde nada: `check` ya los denuncia como error y sale 1.
const INSTANCE = new Set(['embedded', 'sidecar'])
const forInstance = (root) => {
  try { return INSTANCE.has(mode(root)) } catch { return false }
}

// Cuáles de esos rastros **git no está ignorando** en esta instancia.
//
// La línea que los cubre la trae `template/gitignore`, y `upgrade` la suma al bloque de Cauce del `.gitignore`
// de la instancia (casos 513 y 555). Este aviso queda para lo que el bloque todavía no cubre: una instancia que no
// pasó por `upgrade`, o un `.gitignore` que es un enlace y `upgrade` no escribe. El rastro ya versionado tiene su
// propio aviso, el de `rm --cached`.
//
// Se pregunta por el **efecto** y no por el texto del molde, y la diferencia importa en los dos
// sentidos: la empresa puede cubrirlo con una regla propia —y comparar líneas daría un falso positivo—,
// y en sidecar el `.gitignore` vive en la instancia mientras el repositorio es el workspace de arriba.
// Medido en las dos topologías: `check-ignore` contesta igual.
//
// Sin repositorio no hay a quién preguntarle —`check-ignore` sale 128— y ahí se calla: un aviso sobre
// lo que git haría en un repositorio que no existe sería inventado. Es la misma degradación que el 086
// eligió para las migraciones y el 121 para las filas resueltas: antes callar de más que avisar de más.
function unignored(root) {
  const asked = spawnSync('git', ['check-ignore', '--', ...LOCAL], { cwd: root, encoding: 'utf8' })
  // 0 = ignoró alguno, 1 = ninguno de los que preguntó; cualquier otro código es que no hay repositorio
  // o que git no pudo contestar, y entonces no hay nada que reportar.
  if (asked.status !== 0 && asked.status !== 1) return []
  const covered = new Set(asked.stdout.split('\n').map((one) => one.trim()).filter(Boolean))
  return LOCAL.filter((one) => !covered.has(one))
}

// Cuáles ya están versionados. La línea del `.gitignore` no los saca del índice, y `check-ignore` no nombra un
// archivo trackeado aunque una regla lo cubra —medido con git 2.53.0—, así que para éstos «agregá la línea» era
// una salida que no salía: hay que decir que se sacan del índice (caso 445).
function tracked(root) {
  const listed = spawnSync('git', ['ls-files', '--', ...LOCAL], { cwd: root, encoding: 'utf8' })
  if (listed.status !== 0) return []
  const found = new Set(listed.stdout.split('\n').map((one) => one.trim()).filter(Boolean))
  return LOCAL.filter((one) => found.has(one))
}

// El aviso, en la forma que `check` publica el resto: cuenta, nombra y no falla. Lleva las rutas porque
// son exactamente lo que hay que pegar, que es lo único accionable: fuera del bloque marcado del caso 513,
// el archivo es de la empresa y Cauce no lo edita.
function warnings(root) {
  if (!forInstance(root)) return []
  const kept = tracked(root)
  const missing = unignored(root).filter((one) => !kept.includes(one))
  const out = []
  if (missing.length) {
    out.push(`${missing.length} rastro(s) local(es) que git no ignora (${missing.join(', ')}); `
      + 'el próximo upgrade suma sus líneas al bloque de Cauce de tu .gitignore cuando puede; si no lo hace, '
      + 'agregalas vos, o van a entrar al repositorio')
  }
  if (kept.length) {
    // Con `-C`: en sidecar la sesión se abre en el workspace, y desde ahí la ruta relativa a la instancia no existe.
    out.push(`${kept.length} rastro(s) local(es) que git versiona (${kept.join(', ')}): sacalos del índice con `
      + `git -C ${shellWord(root)} rm --cached -- ${kept.join(' ')}, y que tu .gitignore los cubra`)
  }
  return out
}

module.exports = { VERIFY, PUSH, GRANT, BLOCK, RUNS, WORK_LOCK, forInstance, warnings }
