'use strict'

// El contrato de `RECURRING.md`: cuándo vence una fila, qué la calla y qué línea emite.
//
// Las tres primeras no tocan disco —el módulo recibe el estado y la fecha— y por eso pueden fijar el
// día: un vencimiento probado contra `new Date()` sólo vale el día que se escribió.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const RC = require('../../engine/planning/recurring')

const TEMPLATE_PLANNING = path.resolve(__dirname, '..', '..', 'template', 'planning')

// El mínimo que `status` necesita, sin pasar por el archivo: una fila y lo que DONE haya cerrado.
function tableRow(extra = {}) {
  return {
    id: 'deps',
    cadence: 'mensual',
    since: '2026-01-01',
    task: 'Actualizar dependencias. _Aceptación: la puerta queda verde._ (service: .)',
    ...extra,
  }
}

const done = (...slugs) => ({ entries: slugs.map((slug) => ({ slug })), set: new Set(slugs) })

test('el vencimiento rueda desde el último cierre y no desde el ancla', () => {
  const rows = [tableRow()]
  const unclosedOne = RC.status({ rows, postponements: [], done: done(), today: '2026-01-01' })
  assert.equal(unclosedOne[0].due, '2026-01-01', 'sin ninguna vuelta cerrada manda la fecha declarada')
  assert.equal(unclosedOne[0].last, '')

  // Y una vuelta cerrada tarde corre la próxima: lo contrario —contar desde el ancla— dejaría debiendo
  // las vueltas que no se hicieron, que es justo lo que un vencimiento rodante no hace.
  const closedTask = RC.status({
    rows, postponements: [], done: done('deps-2026-05'), today: '2026-06-02',
  })
  assert.equal(closedTask[0].last, '2026-05')
  assert.equal(closedTask[0].due, '2026-06-01')
  assert.equal(closedTask[0].overdueDays, 1)
  assert.equal(closedTask[0].overdue, true)

  // La más nueva manda, no la última escrita: DONE se lee entero, incluido lo archivado.
  const several = RC.status({
    rows,
    postponements: [],
    // Y el slug de otra cosa no cuenta como vuelta de ésta, aunque empiece parecido.
    done: done('deps-2026-07', 'deps-2026-03', 'deps-web-2026-09', 'otra-2026-08'),
    today: '2026-07-15',
  })
  assert.equal(several[0].last, '2026-07')
  assert.equal(several[0].due, '2026-08-01')
  assert.equal(several[0].overdue, false)

  // El día del vencimiento ya cuenta como vencida, y se dice distinto: «hace 0 días» se lee como un error.
  const todayDate = RC.status({ rows, postponements: [], done: done('deps-2026-07'), today: '2026-08-01' })
  assert.equal(todayDate[0].overdue, true)
  assert.equal(todayDate[0].overdueDays, 0)
  assert.match(RC.warnings(todayDate)[0], /vence hoy/)
})

test('una postergación compra un período, y la anterior al cierre ya no cuenta', () => {
  const rows = [tableRow()]
  const postponements = [
    { id: 'deps', date: '2026-04-10', reason: 'x' },
    { id: 'deps', date: '2026-06-10', reason: 'y' },
    { id: 'otra', date: '2026-06-11', reason: 'z' },
  ]
  const state = RC.status({ rows, postponements, done: done('deps-2026-05'), today: '2026-06-20' })
  // Cerró en mayo, así que la de abril quedó absorbida por ese cierre y sólo cuenta la de junio: el
  // vencimiento se corre de 2026-06-01 a 2026-07-01, y hoy no está vencida.
  assert.equal(state[0].postponed, 1)
  assert.equal(state[0].due, '2026-07-01')
  assert.equal(state[0].overdue, false)

  const three = RC.status({
    rows,
    postponements: ['2026-01-05', '2026-02-05', '2026-03-05'].map((date) => ({ id: 'deps', date, reason: 'x' })),
    done: done(),
    today: '2026-04-10',
  })
  assert.equal(three[0].postponed, 3)
  assert.match(RC.warnings(three).join('\n'), /postergada 3 veces/, 'tres seguidas se avisan')
})

test('check rechaza la fila que no se puede leer y la que emitiría una tarea inválida', () => {
  const errors = RC.validate({
    exists: true,
    rows: [
      tableRow({ cadence: 'semanal' }),
      tableRow({ id: 'Deps Mal' }),
      tableRow({ id: 'accesos', since: '2026-1-1' }),
      tableRow({ id: 'costos', task: 'Mirar el gasto. (service: .)' }),
      tableRow({ id: 'inbox', task: 'Recorrerlo. _Aceptación: nada queda sin decidir._' }),
      tableRow({ id: 'deps' }),
    ],
    postponements: [
      { id: '', date: '', reason: '', raw: '- me olvidé de deps' },
      { id: 'fantasma', date: '2026-05-01', reason: 'x', raw: '' },
      { id: 'accesos', date: '1 de mayo', reason: 'x', raw: '' },
    ],
  })
  const says = (pattern) => errors.some((error) => pattern.test(error))
  assert.ok(says(/cadencia "semanal" fuera de/), 'la cadencia es vocabulario cerrado')
  assert.ok(says(/identificador va en minúsculas/), 'el identificador es un slug')
  assert.ok(says(/Desde debe ser AAAA-MM-DD/), 'la fecha tiene una sola forma')
  assert.ok(says(/no declara _Aceptación/), 'sin aceptación la línea emitida no pasa BACKLOG')
  assert.ok(says(/no declara \(service/), 'y sin service tampoco')
  assert.ok(says(/identificador duplicado deps/), 'dos filas con el mismo nombre comparten historia')
  assert.ok(says(/una postergación se escribe/), 'una postergación sin forma no se cuenta y hay que verlo')
  assert.ok(says(/postergación de fantasma, que la tabla no declara/))
  assert.ok(says(/postergación de accesos: la fecha va en AAAA-MM-DD/))

  assert.deepEqual(RC.validate({ exists: false, rows: [], postponements: [] }), [],
    'sin el archivo no hay nada que juzgar')
})

// La prueba que ata las dos mitades: lo que `--promote` emite es lo que `check` acepta. Sin esto el
// emisor puede producir para siempre una línea que la cola rechaza, y el error aparece un mes después
// con la tarea ya pegada.
test('la línea que se promueve la acepta el check de BACKLOG', () => {
  const planning = path.join(tempRoot('cauce-recurring-'), 'planning')
  fs.cpSync(TEMPLATE_PLANNING, planning, { recursive: true })
  const row = tableRow()
  const line = RC.taskLine(row, '2026-09')
  fs.writeFileSync(path.join(planning, 'BACKLOG.md'), `# Backlog promovido\n
## Hito mantenimiento — Mantenimiento de setiembre\n\n${line}\n`)

  const errors = JSON.parse(run(['check', planning, '--json']).stdout).errors
    .filter((error) => /BACKLOG|deps/.test(error))
  assert.deepEqual(errors, [], `la línea emitida no pasa la cola: ${line}`)

  // Y que la lea, no sólo que no se queje: una línea que el lector descarta no produce ningún error,
  // así que un check en silencio también es lo que se ve cuando el emisor escribe algo ilegible.
  const task = JSON.parse(run(['context', planning, '--json']).stdout).task
  assert.equal(task && task.slug, 'deps-2026-09', `la cola no lee la línea emitida: ${line}`)
  assert.match(task.acceptance, /la puerta queda verde/)
})

// Las de arriba le pasan el estado al módulo; ésta comprueba que ese estado salga del archivo. Sin
// ella la forma de una postergación no está probada en ningún lado: el log se lee con su propio regex y
// una viñeta que no encaja se cuenta como fila rota, que es lo único que hace visible el error.
test('las dos listas se leen de su sección, y la viñeta que no encaja se ve', () => {
  const planning = path.join(tempRoot('cauce-recurring-lee-'), 'planning')
  fs.cpSync(TEMPLATE_PLANNING, planning, { recursive: true })
  const file = path.join(planning, RC.FILE)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8')
    .replace(/\|---\|---\|---\|---\|---\|\n/,
      '|---|---|---|---|---|\n| deps | mensual | 2026-01-01 | Actualizar. _Aceptación: verde._ (service: .) |\n')
    .replace(/## Postergaciones/,
      '## Postergaciones\n\n- **deps** 2026-02-10 — Esperando el release.\n- me olvidé de deps\n'))

  const read = RC.read(planning)
  assert.equal(read.exists, true)
  // `inbox` es la fila que el molde trae activa desde el caso 106; la prosa sigue sin entrar.
  assert.deepEqual(read.rows.map((row) => row.id), ['deps', 'inbox'], 'la prosa de arriba no entra como fila')
  assert.deepEqual(read.postponements.map((one) => one.id), ['deps', ''],
    'y las viñetas que explican las columnas no entran como postergaciones')
  assert.equal(read.postponements[0].reason, 'Esperando el release.')

  assert.match(RC.validate(read).join('\n'), /una postergación se escribe/)
  // La bien escrita corre el vencimiento un mes: sin leerla, deps vencía el 2026-01-01.
  const state = RC.status({ ...read, done: { entries: [], set: new Set() }, today: '2026-02-15' })
  assert.equal(state[0].postponed, 1)
  assert.equal(state[0].due, '2026-02-01')
})

// El contrato no le sirve a una empresa si sólo lo reciben las instancias nuevas, y en el mapa de
// propiedad las dos vías se ven igual de razonables. Lo que las separa es esto: una instancia anterior
// a la versión que agrega el archivo no lo tiene, y `init` no vuelve a correr nunca.
test('una instancia que ya existe recibe el contrato al actualizar', () => {
  const base = tempRoot('cauce-recurring-upgrade-')
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const file = path.join(target, 'planning', RC.FILE)
  fs.rmSync(file)

  const upgraded = run(['upgrade', target])
  assert.equal(upgraded.status, 0, upgraded.stderr)
  assert.ok(fs.existsSync(file), 'la instancia anterior a esta versión lo recibe')
  assert.match(upgraded.stdout, new RegExp(`\\+ planning/${RC.FILE}`), 'y se dice, porque hay que llenarlo')
  // Con la fecha de la fila del INBOX resuelta: sin resolver, el marcador no vence nunca y nadie lo ve.
  assert.match(RC.read(path.join(target, 'planning')).rows.find((one) => one.id === 'inbox').since,
    /^\d{4}-\d{2}-\d{2}$/)

  // Llega vacío, así que no le cambia el estado a nadie: `check` sigue igual de verde que antes.
  assert.equal(JSON.parse(run(['check', path.join(target, 'planning'), '--json']).stdout).ok, true)

  // Y lo que la empresa escriba adentro sobrevive a la próxima actualización.
  fs.writeFileSync(file, '# Nuestras\n\n## Recurrencias\n\n| Qué | Cada | Desde | Tarea |\n|---|---|---|---|\n')
  assert.equal(run(['upgrade', target]).status, 0)
  assert.match(fs.readFileSync(file, 'utf8'), /Nuestras/)
})

test('sin el archivo, ni check ni context dicen una palabra', () => {
  const planning = path.join(tempRoot('cauce-recurring-mudo-'), 'planning')
  fs.cpSync(TEMPLATE_PLANNING, planning, { recursive: true })
  fs.rmSync(path.join(planning, RC.FILE))

  const check = JSON.parse(run(['check', planning, '--json']).stdout)
  assert.deepEqual([...check.errors, ...check.warnings].filter((one) => /RECURRING/.test(one)), [])
  const context = run(['context', planning])
  assert.doesNotMatch(context.stdout, /DUE/)
  assert.equal(run(['recurring', planning]).status, 0, 'y el comando propio se explica en vez de romper')
})

test('context nombra la recurrencia vencida, y sólo la vencida', () => {
  const planning = path.join(tempRoot('cauce-recurring-due-'), 'planning')
  fs.cpSync(TEMPLATE_PLANNING, planning, { recursive: true })
  const file = path.join(planning, RC.FILE)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
    /\|---\|---\|---\|---\|---\|\n/,
    '|---|---|---|---|---|\n'
      + '| deps | mensual | 2026-01-01 | Actualizar. _Aceptación: verde._ (service: .) |\n'
      + '| lejana | anual | 2999-01-01 | Mirar. _Aceptación: verde._ (service: .) |\n',
  ))

  const context = run(['context', planning])
  assert.match(context.stdout, /^DUE {4}deps: vencida hace \d+ día\(s\)$/m)
  assert.doesNotMatch(context.stdout, /lejana/, 'la que no venció no tiene nada que decir')

  const json = JSON.parse(run(['context', planning, '--json']).stdout)
  assert.deepEqual(json.recurring.map((one) => one.id), ['deps'])

  const promote = run(['recurring', planning, '--promote', 'deps'])
  assert.match(promote.stdout, /^- \[ \] \*\*deps-\d{4}-\d{2}\*\* — Actualizar\./m)
  assert.equal(promote.status, 0)
})

// Caso 106, sobre una instancia de verdad. Por qué la fecha va un período después está en `sinceValues`.
test('una instancia recién creada trae la recurrencia del INBOX activa y sin vencer', () => {
  const target = path.join(tempRoot('cauce-recurring-inbox-'), 'acme')
  assert.equal(run(['init', target, '--name', 'Acme', '--mode', 'embedded', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const row = RC.read(planning).rows.find((one) => one.id === 'inbox')
  assert.ok(row, 'la fila está fuera del comentario')
  assert.match(row.since, /^\d{4}-\d{2}-\d{2}$/, 'con la fecha resuelta')
  assert.ok(row.since > new Date().toISOString().slice(0, 10), 'y posterior al día de init')
  const check = JSON.parse(run(['check', planning, '--json']).stdout)
  assert.equal(check.ok, true, JSON.stringify(check.errors))
  assert.deepEqual(check.warnings.filter((one) => /RECURRING/.test(one)), [], 'y no nace vencida')
})

// Las filas de ejemplo existen para descomentarlas, y descomentadas rompían `check` porque no declaraban
// dónde se trabaja: lo que se promueve es una línea de BACKLOG, y BACKLOG exige `service` (caso 106).
test('cada fila de ejemplo del molde, descomentada, deja check sin errores', () => {
  for (const id of ['deps', 'accesos', 'costos']) {
    const planning = path.join(tempRoot(`cauce-recurring-ejemplo-${id}-`), 'planning')
    fs.cpSync(TEMPLATE_PLANNING, planning, { recursive: true })
    const file = path.join(planning, RC.FILE)
    const text = fs.readFileSync(file, 'utf8')
    const row = text.match(new RegExp(`^\\| ${id} .*$`, 'm'))[0]
    const rule = '|---|---|---|---|---|\n'
    fs.writeFileSync(file, text.replace(`${row}\n`, '').replace(rule, `${rule}${row}\n`))
    // Sólo las de RECURRING: la copia suelta del molde no trae `integrations/`, y eso es del montaje.
    assert.ok(RC.read(planning).rows.some((one) => one.id === id), `${id} quedó en la tabla`)
    const check = JSON.parse(run(['check', planning, '--json']).stdout)
    assert.deepEqual(check.errors.filter((one) => /RECURRING/.test(one)), [], `${id} descomentada no rompe check`)
  }
})

// El marcador del molde se tolera sólo como marcador: una fecha mal escrita sigue siendo un error. Y la
// fecha que lo reemplaza recorta el día al último del mes, como cualquier vencimiento.
test('Desde admite el marcador del molde y nada más, y se resuelve un trimestre después', () => {
  const task = 'Recorrer. _Aceptación: nada sin decidir._ (service: planning)'
  const row = (since) => ({ id: 'inbox', cadence: 'trimestral', since, task })
  assert.deepEqual(RC.validate({ exists: true, rows: [row('{{INBOX_SINCE}}')], postponements: [] }), [])
  assert.match(RC.validate({ exists: true, rows: [row('pronto')], postponements: [] })[0], /Desde debe ser AAAA-MM-DD/)
  assert.equal(RC.sinceValues('2026-11-30')['{{INBOX_SINCE}}'], '2027-02-28')
})

// Las dos salidas de `validate` que ninguna fila del archivo alcanza: la fila sin nombre se nombra igual,
// y la celda vacía no arma línea. Conducta anterior al caso 106; se fija acá porque desde ese cambio la
// cobertura las cuenta como ramas y ninguna prueba las recorría.
test('una fila sin nombre y una celda vacía se rechazan diciendo cuál es', () => {
  const task = 'Recorrer. _Aceptación: nada sin decidir._ (service: planning)'
  const errors = (row) => RC.validate({
    exists: true, rows: [{ id: 'x', cadence: 'mensual', since: '2026-01-01', task, ...row }], postponements: [],
  })
  assert.deepEqual(errors({ id: '' }),
    ['RECURRING.md (fila sin nombre): el identificador va en minúsculas, sin espacios'])
  assert.deepEqual(errors({ task: '' }), ['RECURRING.md x: la celda no arma una línea de tarea'])
})

// Caso 664: la quinta celda, opcional, viaja a cada línea que nombra la fila.
test('quien mira una fila sale con ella en lo que la avisa, y sin la celda no sale nada', () => {
  const planning = path.join(tempRoot('cauce-recurring-owner-'), 'planning')
  fs.cpSync(TEMPLATE_PLANNING, planning, { recursive: true })
  const file = path.join(planning, RC.FILE)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(
    /\| Tarea y aceptación observable \| Quién \|\n\|---\|---\|---\|---\|---\|\n/,
    '| Tarea y aceptación observable | Quién |\n|---|---|---|---|---|\n'
      + '| deps | mensual | 2026-01-01 | Actualizar. _Aceptación: verde._ (service: .) | quien lidera backend |\n'
      + '| costos | mensual | 2026-01-01 | Mirar. _Aceptación: verde._ (service: .) |\n'
      + '| lejana | anual | 2999-01-01 | Mirar. _Aceptación: verde._ (service: .) | quien lleva producto | otra |\n',
  ))
  assert.equal(RC.read(planning).rows.find((one) => one.id === 'deps').owner, 'quien lidera backend')

  const check = JSON.parse(run(['check', planning, '--json']).stdout)
  assert.deepEqual(check.errors.filter((one) => /RECURRING/.test(one)), [])
  assert.ok(check.warnings.some((one) => /deps vencida .* — la mira quien lidera backend$/.test(one)))
  assert.ok(check.warnings.some((one) => /costos vencida .*\)$/.test(one)), 'sin la celda, la línea de antes')

  const context = run(['context', planning])
  assert.match(context.stdout, /^DUE {4}deps: vencida hace \d+ día\(s\) — la mira quien lidera backend$/m)
  assert.match(context.stdout, /^DUE {4}costos: vencida hace \d+ día\(s\)$/m)
  const listed = run(['recurring', planning]).stdout
  assert.match(listed, /deps .* — la mira quien lidera backend$/m)
  assert.doesNotMatch(listed.split('\n').find((one) => /costos/.test(one)), /la mira/)
  // La que no venció también la nombra, y con una sexta celda manda la quinta.
  assert.match(listed, /^OK {3}lejana .* — la mira quien lleva producto$/m)
  const json = JSON.parse(run(['recurring', planning, '--json']).stdout)
  assert.deepEqual(json.map((one) => one.owner), ['quien lidera backend', '', 'quien lleva producto'])
  const seen = JSON.parse(run(['context', planning, '--json']).stdout).recurring
  assert.deepEqual(seen.map((one) => one.owner), ['quien lidera backend', ''])
})
