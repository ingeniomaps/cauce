'use strict'

// Los casos de `docs/issues/`: la cola de trabajo local. Lo que se mide acá no es el contenido —eso lo
// lee una persona— sino que cerrar uno sea un acto y no la consecuencia de que el código esté listo.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ISSUES = path.resolve(__dirname, '..', '..', 'docs', 'issues')

// Desde qué versión rige la convención. Los casos cerrados antes se quedan como están: retro-rellenar
// treinta cierres sería escribir de memoria lo que el contraste tenía que haber encontrado en su
// momento, que es justamente lo que la convención existe para no hacer.
const SINCE = [0, 65, 0]

const version = (raw) => String(raw || '').trim().split('.').map(Number)
// El piso es un parámetro porque las dos exigencias no empezaron el mismo día: el contraste rige desde
// 0.65.0 y la prueba nombrada desde 0.75.0. Retro-rellenar cualquiera de las dos sería escribir de
// memoria lo que en su momento no se hizo.
const reached = (v, from = SINCE) => v.length === 3 && !v.some(Number.isNaN)
  && (v[0] !== from[0] ? v[0] > from[0] : v[1] !== from[1] ? v[1] > from[1] : v[2] >= from[2])

function cases() {
  return fs.readdirSync(ISSUES).filter((name) => /^\d{3}-.*\.md$/.test(name)).sort().map((name) => {
    const text = fs.readFileSync(path.join(ISSUES, name), 'utf8')
    const field = (key) => ((text.match(new RegExp(`^${key}:\\s*(.+)$`, 'm')) || [])[1] || '').trim()
    return { name, text, caso: field('caso'), estado: field('estado'), resueltoEn: field('resuelto-en'),
      reabrirSi: field('reabrir-si') }
  })
}

// `resuelto-en` no es decoración: las dos comprobaciones de abajo arrancan comparando esa versión contra el
// piso desde el que rige cada convención, así que a un caso al que le falte la llave **no lo mira ninguna**
// —`version('')` da `[NaN]` y `alcanzado` devuelve `false`—. Queda exento de todo sin que nada avise, que es
// peor que fallar: una puerta que no ve algo no se distingue de una que lo aprobó.
//
// Ésta no lleva piso, al revés que las otras dos, y la diferencia está en qué se pide. `resuelto-en` es un
// dato que se puede mirar —el encabezado del propio caso ya dice en qué versión cerró—, y un cierre es un
// juicio que había que hacer en su momento. Rellenar el dato es leerlo; rellenar el cierre sería inventarlo.
test('un caso resuelto declara en qué versión se cerró', () => {
  const missing = cases()
    .filter((one) => one.estado === 'resuelto' && !one.resueltoEn)
    .map((one) => `${one.name}: estado resuelto y sin «resuelto-en»`)
  assert.deepEqual(missing, [], `casos cerrados que ninguna puerta mira:\n  ${missing.join('\n  ')}`)
})

// Un ítem del recorrido se escribe de dos formas y las dos dicen lo mismo: la viñeta, y el título en negrita
// seguido de su destino —«**El `await`** — hecho»—. Contar sólo la viñeta medía el formato y no el contraste:
// los cierres de 083, 084, 085 y 087 recorren su enumeración entera en la segunda forma y daban cero ítems.
const ITEM = /^- |^\*\*.+?\*\*\s+—/gm

// R15 dice que la enumeración que más se pierde es la que escribió la propia unidad de trabajo: lo que
// es código se tacha solo, y la revisión pendiente o el borde que hay que mirar no dejan rastro de
// haberse hecho ni de no haberse hecho. Cerrar por el diff los deja adentro del caso, cerrado.
//
// Esto no comprueba que el cierre sea honesto —eso lo lee quien revisa— y sí que exista, que es lo
// único mecanizable. Vale lo mismo que dice R10 de sus seis: decir qué mide una puerta y qué no es
// parte de la puerta, porque una que se presenta como más fuerte de lo que es enseña a no creerle.
test('un caso resuelto trae el contraste contra lo que enumeró', () => {
  const missing = []
  let looked = 0
  for (const one of cases()) {
    if (one.estado !== 'resuelto' || !reached(version(one.resueltoEn))) continue
    looked += 1
    const closing = (one.text.match(/\n## Cierre\n([\s\S]*?)(?=\n## |$)/) || [])[1] || ''
    const items = (closing.match(ITEM) || []).length
    if (!items) missing.push(`${one.name}: sin «## Cierre» con qué pasó con cada cosa que enumeró`)
  }
  assert.ok(looked > 0, 'ningún caso alcanzó la convención: el recorrido no está midiendo nada')
  assert.deepEqual(missing, [], `casos cerrados sin contraste:\n  ${missing.join('\n  ')}`)
})

// Cerrar un caso es afirmar que algo que no funcionaba ahora funciona, y eso es una afirmación de
// mecanismo: lleva su registro. El cierre tiene que nombrar qué se corrió —la salida, la mutación vista
// en rojo, el número medido—, no sólo qué se decidió.
//
// Lo que atrapa es la mitad de arriba: que la sección exista y recorra su enumeración no dice que nadie
// haya ejecutado nada. Un arreglo comprobado a medias —se midió que lo nuevo aparecía y no que lo viejo
// se hubiera ido— pasó ese contraste, se publicó, y volvió como el caso siguiente.
//
// Y lo que **no** atrapa hay que decirlo: mide que la palabra esté, no que sea cierta. Igual que el
// contraste de arriba, la honestidad la sostiene quien cierra. Rige desde 0.75.0 y no antes, por lo
// mismo que el contraste rige desde 0.65.0: retro-rellenarlo sería escribir de memoria la prueba que en
// su momento no se corrió.
const NAMES_ITS_PROOF = /mutaci[óo]n|comprobad|medid|probad|se corrió|corrida real|ejecutad|en rojo/i
test('un caso resuelto dice qué se corrió para saber que funciona', () => {
  const missing = []
  let looked = 0
  for (const one of cases()) {
    if (one.estado !== 'resuelto' || !reached(version(one.resueltoEn), [0, 75, 0])) continue
    looked += 1
    const closing = (one.text.match(/\n## Cierre\n([\s\S]*?)(?=\n## |$)/) || [])[1] || ''
    if (!NAMES_ITS_PROOF.test(closing)) {
      missing.push(`${one.name}: el cierre no nombra qué se corrió`)
    }
  }
  assert.ok(looked > 0, 'ningún caso alcanzó la convención: el recorrido no está midiendo nada')
  assert.deepEqual(missing, [], `casos cerrados sin decir cómo se supo que funciona:\n  ${missing.join('\n  ')}`)
})

// Una frase suelta sobre lo que no se probó no se distingue de la cita de un tradeoff que el mismo cierre contesta,
// así que buscarlas fabrica huecos. Con una línea fija, «¿qué quedó sin probar?» se contesta con un grep. Mide que la
// línea esté, no que sea cierta.
const UNTESTED_LINE = /^\*\*Sin probar:\*\* \S/m
test('un caso resuelto dice qué quedó sin probar', () => {
  const resolved = cases()
    .filter((one) => one.estado === 'resuelto' && reached(version(one.resueltoEn), [0, 118, 0]))
  const missing = resolved
    .filter((one) => !UNTESTED_LINE.test((one.text.match(/\n## Cierre\n([\s\S]*?)(?=\n## |$)/) || [])[1] || ''))
    .map((one) => `${one.name}: el cierre no trae «**Sin probar:** …», aunque diga «nada»`)
  assert.ok(resolved.length > 0, 'ningún caso alcanzó la convención: no está midiendo nada')
  assert.deepEqual(missing, [], `cierres sin su línea:\n  ${missing.join('\n  ')}`)
})

// Una lista para leer no se cumplió: se cerraron casos con puntos sin hacer en la misma sesión que la escribió. Escrita
// punto por punto, saltearse uno se ve. Mide que cada punto tenga su línea, no que sea cierta. Rige por número de caso
// y no por versión, porque 458 y 460 ya salen en 0.118.0 y rellenarlos sería escribir de memoria.
const CLOSING_POINTS = 16
function closingListProblems(closing) {
  const opens = closing.indexOf('### Lista de cierre\n')
  if (opens < 0) return ['sin «### Lista de cierre»']
  const block = closing.slice(opens).split('\n**Sin probar:**')[0]
  const lines = [...block.matchAll(/^(\d+)\. (hecho|no aplica|pendiente): \S/gm)]
  const seen = new Map(lines.map((line) => [Number(line[1]), line[2]]))
  const problems = []
  for (let point = 1; point <= CLOSING_POINTS; point += 1) {
    if (!seen.has(point)) problems.push(`el punto ${point} no tiene su línea`)
    else if (seen.get(point) === 'pendiente') problems.push(`el punto ${point} está pendiente`)
  }
  return problems
}
test('un caso resuelto recorrió la lista de cierre punto por punto', () => {
  const missing = cases().filter((one) => one.estado === 'resuelto' && Number(one.caso) >= 464).flatMap((one) => {
    const closing = (one.text.match(/\n## Cierre\n([\s\S]*?)(?=\n## |$)/) || [])[1] || ''
    return closingListProblems(closing).map((problem) => `${one.name}: ${problem}`)
  })
  assert.deepEqual(missing, [], `cierres sin recorrer la lista:\n  ${missing.join('\n  ')}`)
})

// Lo que una prueba puede contrastar de un cierre sin leer su prosa: el punto 16 que afirma una entrada en el
// CHANGELOG la tiene en la sección de su versión, sola, en una lista o en un rango (`casos 487 a 490`). El que dice
// que no lleva entrada no se mira; lo demás —mutaciones, corridas reales— sólo se comprueba leyendo.
function changelogCases(section) {
  const found = new Set()
  for (const match of section.replace(/\s+/g, ' ').matchAll(/\bcasos? ((?:\d{3}(?:,| y| a|–|-| )*)+)/g)) {
    for (const range of match[1].matchAll(/(\d{3})(?:\s*(?:a|–|-)\s*(\d{3}))?/g)) {
      for (let n = Number(range[1]); n <= Number(range[2] || range[1]); n += 1) found.add(n)
    }
  }
  return found
}

test('un cierre que afirma su entrada en el CHANGELOG la tiene', () => {
  const changelog = fs.readFileSync(path.resolve(ISSUES, '..', '..', 'CHANGELOG.md'), 'utf8')
  const sectionOf = (open) => {
    const start = changelog.indexOf(`## [${open}]`)
    if (start < 0) return ''
    const end = changelog.indexOf('\n## [', start + 1)
    return changelog.slice(start, end < 0 ? undefined : end)
  }
  let claimed = 0
  const missing = cases().filter((one) => one.estado === 'resuelto' && Number(one.caso) >= 464).filter((one) => {
    const point = (one.text.match(/^16\. .*(?:\n {3}.*)*/m) || [''])[0]
    if (!/CHANGELOG/.test(point) || /no lleva entrada/i.test(point)) return false
    claimed += 1
    return !changelogCases(sectionOf(one.resueltoEn)).has(Number(one.caso))
  }).map((one) => `${one.name}: el punto 16 la afirma y la sección ${one.resueltoEn} no nombra el caso`)
  assert.ok(claimed > 30, `sólo ${claimed} cierres afirman su entrada`)
  assert.deepEqual(missing, [], `entradas que el cierre afirma y no están:\n  ${missing.join('\n  ')}`)
})

test('la lista que exige la puerta tiene tantos puntos como la que escribe docs/agents/casos.md', () => {
  const cases = fs.readFileSync(path.join(ISSUES, '..', 'agents', 'casos.md'), 'utf8')
  const start = cases.indexOf('### Qué tiene que estar para darlo por cerrado')
  assert.ok(start >= 0, 'docs/agents/casos.md perdió la sección de la lista de cierre')
  const section = cases.slice(start)
  assert.equal(new Set(section.match(/^\d+\. /gm)).size, CLOSING_POINTS)
})

// Un caso se cierra en la rama, antes de publicar, así que `resuelto-en` puede ir adelante del paquete. Sólo puede ser
// la versión abierta: otra es un número que ninguna release va a cumplir.
test('un resuelto-en más nuevo que el paquete es la versión abierta del CHANGELOG', () => {
  const root = path.resolve(ISSUES, '..', '..')
  const published = version(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version)
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')
  const open = (changelog.match(/^## \[(\d+\.\d+\.\d+)\]/m) || [])[1]
  assert.ok(open, 'el CHANGELOG no tiene ninguna versión que leer')
  const next = [published[0], published[1], published[2] + 1]
  const wrong = cases()
    .filter((one) => one.estado === 'resuelto' && reached(version(one.resueltoEn), next) && one.resueltoEn !== open)
    .map((one) => `${one.name}: resuelto-en ${one.resueltoEn}, y la versión abierta es ${open}`)
  assert.deepEqual(wrong, [], `versiones que no van a salir:\n  ${wrong.join('\n  ')}`)
})

// La tabla de `docs/issues/README.md`: los cuatro estados con el glifo que a cada uno le toca en el
// encabezado. Por qué uno fuera de ella se rechaza en vez de ignorarse está escrito allá, al pie de la
// tabla; acá sólo se comprueba.
const GLYPHS = {
  abierto: /^\*\*🔴 abierto\*\*/m,
  resuelto: /^\*\*🟢 resuelto en ([0-9.]+)\*\*/m,
  descartado: /^\*\*⚪ descartado\*\*/m,
  aplazado: /^\*\*⏸ aplazado\*\*/m,
}

// Aplazar es decir cuándo se hace, no dejarlo para nunca: sin la condición escrita, un aplazado es un abierto que dejó
// de aparecer, y no vuelve el día que hace falta. El porqué del estado, en `docs/issues/README.md`.
test('un caso aplazado dice cuándo se reabre', () => {
  const unconditional = cases().filter((one) => one.estado === 'aplazado' && one.reabrirSi.length < 20)
    .map((one) => `${one.name}: aplazado sin «reabrir-si» que diga cuándo`)
  assert.deepEqual(unconditional, [], `aplazados que no vuelven solos:\n  ${unconditional.join('\n  ')}`)
})

// Un caso dice su estado en dos lugares —el frontmatter y el encabezado que se lee primero— y quien
// cierra toca uno de los dos. Desincronizados, el que miente es el que se lee sin abrir el archivo.
test('el estado del frontmatter y el del encabezado dicen lo mismo', () => {
  const disagreements = []
  for (const one of cases()) {
    const expected = GLYPHS[one.estado]
    if (!expected) {
      disagreements.push(`${one.name}: estado «${one.estado}», que el README no define`)
      continue
    }
    const header = one.text.match(expected)
    if (!header) disagreements.push(`${one.name}: ${one.estado} y el encabezado no`)
    if (one.estado === 'resuelto' && header && one.resueltoEn && header[1] !== one.resueltoEn) {
      disagreements.push(`${one.name}: resuelto-en ${one.resueltoEn} y el encabezado dice ${header[1]}`)
    }
  }
  assert.ok(cases().length > 30, `sólo se leyeron ${cases().length} casos`)
  assert.deepEqual(disagreements, [], `estados que no coinciden:\n  ${disagreements.join('\n  ')}`)
})

// El número **es** el identificador del caso: lo citan los cierres, los mensajes de commit, los cuerpos de
// los PR y el CHANGELOG. Vivía sin comprobar nada, y las dos formas de romperlo son silenciosas.
//
// Dos archivos con el mismo número: pasó el 2026-09-16 con el 164, porque el README dice que el próximo es
// el siguiente al más alto «que haya acá» y dos sesiones que trabajan a la vez ven árboles distintos. La
// puerta pasaba en verde con los dos puestos, y a partir de ahí «el 164» deja de nombrar una cosa.
//
// Y el número escrito en dos lugares que se contradicen —el del nombre y el del frontmatter—, que es la
// misma situación que el estado y por la misma razón: el que se lee sin abrir el archivo es el del nombre,
// así que es el que miente.
test('el número de un caso es único, y el nombre dice el mismo que el frontmatter', () => {
  const claimed = new Map()
  const problems = []
  for (const one of cases()) {
    const inName = one.name.slice(0, 3)
    if (one.caso !== inName) {
      problems.push(`${one.name}: adentro se llama caso ${one.caso || '(sin caso:)'}`)
    }
    if (claimed.has(inName)) {
      problems.push(`${inName}: lo reclaman ${claimed.get(inName)} y ${one.name}`)
    } else claimed.set(inName, one.name)
  }
  assert.ok(cases().length > 30, `sólo se leyeron ${cases().length} casos`)
  assert.deepEqual(problems, [], `números que no identifican un caso:\n  ${problems.join('\n  ')}`)
})
