'use strict'

// Qué se le exige a un comentario de este repositorio: que sea una oración entera, que esté pegado al
// código que describe, que no cite algo que dejó de existir y que no repita una razón ya escrita en otro
// lado. Es el sujeto que R11 gobierna, y se separó de `repo.test.js` —que juzga la **forma** del código:
// largo de línea, tamaño de archivo, rutas absolutas— cuando aquél cruzó las 500 líneas con las dos
// mitades adentro.
//
// El corpus es el mismo para los dos y por eso `sourceFiles` vive en `test/support/`: copiarlo dejaría
// que una de las dos copias se quedara sin un directorio sin que nada fallara, que es lo que R7 llama
// peor que el archivo largo.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { inRepo, sourceFiles } = require('../support/environment')

// Un comentario cortado a la mitad no se detecta releyendo: se lee entero y quien lo escribió ya lo da
// por bueno. Los splits de archivo del 22 de agosto dejaron siete así —la mitad de una oración en
// `catalog.js` y la otra en `io.js`, la última línea del encabezado de `providerNames` dentro del
// párrafo de otra función— y los siete pasaron esta suite en verde.
//
// Lo que se comprueba es la oración y no la ubicación: un bloque que empieza en minúscula perdió su
// principio, y uno que no cierra perdió su final. La otra forma —el comentario entero que quedó lejos
// del código que describía— tiene la misma silueta que un encabezado de sección legítimo, así que no se
// comprueba acá: este verde no dice nada sobre ella.
const PROSE_END = /[.:;!?)»`'"\]—-]$/
// Dos formas que no son prosa y por eso no cierran oración: la regla de guiones que separa actos dentro
// de una prueba larga, y el bloque de uso que muestra cómo se invoca un script. Se reconocen por su
// forma —la línea decorativa por el guion de caja, la muestra por su sangría— y no por una lista de
// archivos, que envejecería sola.
const DECORATION = /─{3,}/
const SAMPLE = /^ {3,}\S/

test('ningún comentario empieza ni termina a mitad de una oración', () => {
  const root = path.resolve(__dirname, '..', '..')
  // `npm` se escribe en minúscula y encabeza dos comentarios que están completos. La excepción se
  // declara en vez de perdonarse: un nombre propio en minúscula no es una oración empezada por la mitad.
  const LOWERCASE_NAMES = new Set(['npm'])
  const cut = []
  let seen = 0
  for (const file of sourceFiles()) {
    const mark = file.endsWith('.sh') ? /^\s*#(?!!)/ : /^\s*\/\//
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    let i = 0
    while (i < lines.length) {
      if (!mark.test(lines[i])) { i += 1; continue }
      const start = i
      const body = []
      while (i < lines.length && mark.test(lines[i])) { body.push(lines[i].replace(mark, '').trimEnd()); i += 1 }
      const prose = body.filter((line) => line.trim() && !DECORATION.test(line) && !SAMPLE.test(line))
      if (!prose.length) continue
      seen += 1
      const where = `${path.relative(root, file)}:${start + 1}`
      const first = prose[0].trim()
      const last = prose[prose.length - 1].trim()
      if (/^[a-záéíóúñ]/.test(first) && !LOWERCASE_NAMES.has(first.split(/[\s,.:]/)[0])) {
        cut.push(`${where}: empieza a mitad de una oración — «${first.slice(0, 60)}…»`)
      }
      if (!PROSE_END.test(last)) cut.push(`${where}: no cierra la oración — «…${last.slice(-60)}»`)
    }
  }
  // Cero bloques inspeccionados también da verde, y ese verde diría que no hay comentarios partidos
  // sobre un recorrido que no encontró un solo archivo. El piso está muy por debajo de los que hay.
  assert.ok(seen > 300, `sólo se inspeccionaron ${seen} bloques de comentario`)
  assert.deepEqual(cut, [], `comentarios partidos:\n  ${cut.join('\n  ')}`)
})

// La otra mitad, la que la sonda de arriba declaraba no poder cubrir: el comentario entero que quedó
// lejos del código que describía. Cuando `catalog.js` se partió en tres, seis encabezados se quedaron
// atrás y ninguno se veía roto — cada uno encabezaba la función siguiente y se leía como suyo.
//
// Lo que los separa de un encabezado de archivo legítimo no es la forma sino el lugar: el encabezado
// vive en el preámbulo —hasta el último import anterior a la primera declaración que no lo es, o hasta
// el primer bloque si el archivo no importa nada—, y de ahí en adelante un comentario está pegado a lo
// que describe. Medido contra el árbol de antes de esta tanda, la regla nombra los ocho que había y no
// inventa ninguno.
//
// Lo que sigue afuera es el fragmento que aterrizó **dentro** de otro comentario, sin blanco que lo
// delate: así llegó un párrafo del merge de `AGENTS.md` a encabezar una prueba de `destroy`. Eso lo
// encontró comparar comentarios entre sí, no mirar su forma.
const IMPORT = /require\(|^\s*import /
const DECLARATION = /^\s*(?:async function |function |const |let |var |class |module\.exports|test\(|export )/

test('ningún comentario quedó separado del código que describe', () => {
  const root = path.resolve(__dirname, '..', '..')
  const stranded = []
  let seen = 0
  for (const file of sourceFiles().filter((name) => name.endsWith('.js'))) {
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    let firstDeclaration = lines.length
    for (let n = 0; n < lines.length; n += 1) {
      if (DECLARATION.test(lines[n]) && !IMPORT.test(lines[n])) { firstDeclaration = n; break }
    }
    let preamble = -1
    for (let n = 0; n < firstDeclaration; n += 1) if (IMPORT.test(lines[n])) preamble = n
    if (preamble < 0) {
      for (let n = 0; n < firstDeclaration; n += 1) {
        if (!/^\s*\/\//.test(lines[n])) continue
        let end = n
        while (end < lines.length && /^\s*\/\//.test(lines[end])) end += 1
        preamble = end
        break
      }
    }
    let i = 0
    while (i < lines.length) {
      if (!/^\s*\/\//.test(lines[i])) { i += 1; continue }
      const start = i
      while (i < lines.length && /^\s*\/\//.test(lines[i])) i += 1
      if (start <= preamble) continue
      seen += 1
      let next = i
      while (next < lines.length && lines[next].trim() === '') next += 1
      if (next > i && next < lines.length) {
        stranded.push(`${path.relative(root, file)}:${start + 1} describe algo que no es la línea ${next + 1}`)
      }
    }
  }
  // El mismo piso que la sonda de arriba, y por la misma razón: sin bloques que mirar, el verde diría
  // que no hay ninguno suelto sobre un recorrido que no encontró un archivo.
  assert.ok(seen > 300, `sólo se inspeccionaron ${seen} bloques fuera del preámbulo`)
  assert.deepEqual(stranded, [], `comentarios separados de su código:\n  ${stranded.join('\n  ')}`)
})

// Un comentario que cita algo por su nombre promete que ese algo existe, y cuando deja de existir la
// cita no falla: manda a buscar. Pasó cuatro veces en un solo repaso — una función retirada en un
// refactor, una opción reemplazada por una lista, `evaluationBench` mudada de archivo mientras el
// puntero seguía nombrando el viejo. Van sin backticks a propósito: acá un backtick promete que la
// cosa existe, y esta misma prueba se lo cobró al nombrarlas.
//
// Se comprueban las dos formas que se pudrieron, y ninguna más. Citar una ruta a secas no entra: se
// midió contra el árbol de antes de esta tanda y no encontró nada, porque las rutas que fallaron
// seguían existiendo y lo que se había movido era la función adentro. Eso es justo lo que sí atrapa
// `\`X\` (ruta)`.
//
// El corpus son las líneas de código, nunca los comentarios: leyéndolos, cada cita se respalda a sí
// misma y el control queda verde siempre. Se aprendió midiendo — `getcwd` daba por resuelto contra el
// único lugar donde aparece, que es el comentario que lo nombra.
const CITED = /`([a-z][A-Za-z0-9]{3,})(?:\(\))?`/g
const CITED_AT = /`([A-Za-z][A-Za-z0-9]*)`\s*\(([a-z][a-zA-Z0-9_/-]*\.(?:js|sh))\)/g

test('ningún comentario cita algo que dejó de existir',
  { skip: !inRepo() && 'sin `.git` no hay corpus trackeado que recorrer' }, () => {
  const root = path.resolve(__dirname, '..', '..')
  const tracked = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).stdout.trim().split('\n')
  // Los registros de evaluación transcriben lo que un cargo escribió y pueden nombrar cualquier cosa,
  // así que no respaldan nada. Misma razón que en el chequeo de comandos make.
  const corpus = tracked.filter((file) => /\.(js|sh|json|ya?ml)$/.test(file) && !file.includes('/results/'))
  const defined = new Set()
  for (const file of corpus) {
    const text = fs.readFileSync(path.join(root, file), 'utf8')
    const mark = file.endsWith('.sh') ? /^\s*#/ : /^\s*\/\//
    const code = /\.(js|sh)$/.test(file) ? text.split('\n').filter((line) => !mark.test(line)).join('\n') : text
    for (const word of code.match(/[A-Za-z_][A-Za-z0-9_]*/g) || []) defined.add(word)
  }
  // `getcwd` es la llamada al sistema que nombra el error de la terminal, no un identificador nuestro.
  // Se declara en vez de perdonarse: si mañana el comentario se borra, esta línea sobra y se ve.
  const FOREIGN = new Set(['getcwd'])
  const usedForeign = new Set()
  const dangling = []
  let cited = 0
  for (const file of tracked.filter((name) => /\.(js|sh)$/.test(name))) {
    const mark = file.endsWith('.sh') ? /^\s*#(?!!)/ : /^\s*\/\//
    fs.readFileSync(path.join(root, file), 'utf8').split('\n').forEach((line, i) => {
      if (!mark.test(line)) return
      for (const hit of line.matchAll(CITED)) {
        cited += 1
        if (!defined.has(hit[1]) && !FOREIGN.has(hit[1])) dangling.push(`${file}:${i + 1}: \`${hit[1]}\` no existe`)
        // Este archivo no cuenta: lo nombra al declararlo, y con eso la entrada no sobraría nunca.
        if (FOREIGN.has(hit[1]) && file !== 'test/repo/comments.test.js') usedForeign.add(hit[1])
      }
      for (const hit of line.matchAll(CITED_AT)) {
        const [, name, quote] = hit
        const target = tracked.includes(quote) ? quote : tracked.find((one) => one.endsWith(`/${quote}`))
        if (!target) { dangling.push(`${file}:${i + 1}: ${quote} no existe`); continue }
        const body = fs.readFileSync(path.join(root, target), 'utf8')
        if (!new RegExp(`\\b${name}\\b`).test(body)) dangling.push(`${file}:${i + 1}: ${name} ya no está en ${quote}`)
      }
    })
  }
  assert.ok(cited > 200, `sólo se contrastaron ${cited} citas`)
  for (const name of FOREIGN) if (!usedForeign.has(name)) dangling.push(`\`${name}\` está en FOREIGN y nadie lo cita`)
  assert.deepEqual(dangling, [], `citas que ya no resuelven:\n  ${dangling.join('\n  ')}`)
})

// Una razón repetida en dos archivos es una copia, y una de las dos se pudre sin que nada falle. En un
// solo repaso hubo cincuenta y cinco: un comentario de prueba que transcribía el porqué del código que
// cubría, dos módulos del motor con el mismo hecho escrito de dos maneras, dos suites explicando cada
// una dónde aterriza un runner. Ninguna rompió nada; simplemente dejaron de coincidir.
//
// El umbral es lo único de acá que no es un hecho. Fue 0.45, elegido en el hueco que los puntajes tenían
// entre 0.50 y 0.395, y por debajo se siguieron acumulando copias: la auditoría del 2026-11-23 encontró 97
// pares nuevos entre 0.30 y 0.45, casi todos una prueba que transcribía el porqué del código. Se bajó a
// 0.35 después de arreglarlos; lo que queda arriba y no es copia se acepta abajo con su razón.
//
// Y por eso el registro, con la misma forma que el piso de cobertura: un par nuevo falla hasta que
// alguien lo arregla o lo acepta **con su razón escrita**. Sin esa segunda salida el gate se apagaría el
// día que moleste, que es el día en que está funcionando; sin la razón, aceptar no dejaría rastro. Se
// cuenta cuántos pares hay entre cada dos archivos para que un segundo no entre a la sombra del primero.
const ACCEPTED_PAIRS = {
  'automatization/hooks/run-hook.sh::automatization/hooks/tasks-sync.sh':
    { pairs: 1, reason: 'La marca de cada copia de `packagePath`, como la de las secuencias de abajo.' },
  'automatization/hooks/run-hook.sh::automatization/runners/antigravity/hook.js':
    { pairs: 1, reason: 'La misma marca, entre la primera copia y el puente.' },
  'automatization/hooks/tasks-sync.sh::automatization/runners/antigravity/hook.js':
    { pairs: 1, reason: 'La misma marca, entre el lanzador del sync y el puente.' },
  'automatization/workflows/integrations/promote.js::automatization/workflows/integrations/sync.js':
    { pairs: 1, reason: 'Workflows gemelos: cada uno viaja y se lee solo, y difieren en el verbo que importa.' },
  'automatization/hooks/guard-files.sh::automatization/hooks/guard-shell.sh':
    { pairs: 1, reason: 'Los quince shims son una plantilla; lo que cambia es a qué guard delegan.' },
  'automatization/hooks/guard-files.sh::automatization/hooks/guard-mcp.sh':
    { pairs: 1, reason: 'Shims de la misma plantilla, como el par de arriba.' },
  'automatization/hooks/guard-mcp.sh::automatization/hooks/guard-shell.sh':
    { pairs: 1, reason: 'Shims de la misma plantilla, como el par de arriba.' },
  'engine/planning/promote.js::engine/planning/renumber.js':
    { pairs: 1, reason: 'Cada encabezado dice qué garantiza su propio `plan`; comparten el patrón, no la razón.' },
  'test/hooks/boundary-approval.test.js::test/hooks/chat-effects.test.js':
    { pairs: 1, reason: 'Dos salidas distintas de un bloqueo: declarar la ruta, y el «dale» de la persona.' },
  'engine/cli/line-env.js::engine/cli/lines.js':
    { pairs: 1, reason: 'El contrato de `copyInto` y por qué `lines` copia antes de avisar: razones distintas.' },
  'test/hooks/task-tree-boundary.test.js::test/planning/worktree.test.js':
    { pairs: 1, reason: 'El límite de escritura en el árbol de una tarea, y `ops worktree` reusando el checkout.' },
  'test/wiring/runners-contract.test.js::test/wiring/runners-contract.test.js':
    { pairs: 3, reason: 'El registro del número exacto: una entrada por cambio, cada una con su consigna.' },
  'test/wiring/shared-skills.test.js::test/wiring/shared-skills.test.js':
    { pairs: 1, reason: 'Dos enlaces distintos: uno dentro de la carpeta y la carpeta entera hacia afuera.' },
}
const SIMILAR = 0.35

test('ninguna razón está escrita en dos lugares sin decir por qué', () => {
  const root = path.resolve(__dirname, '..', '..')
  const blocks = []
  for (const file of sourceFiles()) {
    const name = path.relative(root, file)
    const mark = file.endsWith('.sh') ? /^\s*#(?!!)/ : /^\s*\/\//
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    let i = 0
    while (i < lines.length) {
      if (!mark.test(lines[i])) { i += 1; continue }
      const start = i
      const body = []
      while (i < lines.length && mark.test(lines[i])) { body.push(lines[i].replace(mark, '').trim()); i += 1 }
      // Se compara párrafo por párrafo y no bloque entero: un encabezado largo diluye la copia que lleva
      // adentro, y fue así como varias transcripciones pasaron por debajo del umbral.
      for (const paragraph of body.join(' ').split(/\s{2,}/)) {
        const words = paragraph.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
          .match(/[a-z`][a-z`./_-]{4,}/g) || []
        if (words.length >= 8) blocks.push({ name, line: start + 1, words: new Set(words) })
      }
    }
  }
  const found = {}
  for (let a = 0; a < blocks.length; a += 1) {
    for (let b = a + 1; b < blocks.length; b += 1) {
      const one = blocks[a]
      const other = blocks[b]
      let shared = 0
      for (const word of one.words) if (other.words.has(word)) shared += 1
      if (shared / (one.words.size + other.words.size - shared) <= SIMILAR) continue
      const key = [one.name, other.name].sort().join('::')
      found[key] = found[key] || []
      found[key].push(`${one.name}:${one.line} ↔ ${other.name}:${other.line}`)
    }
  }
  const unexplained = []
  for (const [key, hits] of Object.entries(found)) {
    const accepted = ACCEPTED_PAIRS[key]
    if (!accepted) { unexplained.push(...hits.map((hit) => `${hit} — sin razón declarada`)); continue }
    if (hits.length > accepted.pairs) {
      unexplained.push(`${key}: ${hits.length} pares y el registro acepta ${accepted.pairs}`)
    }
  }
  // Un registro que nombra un par que ya no existe manda a cuidar algo que nadie escribió, y la razón
  // que lo acompaña deja de poder contrastarse. Se retira igual que un piso de cobertura huérfano.
  for (const key of Object.keys(ACCEPTED_PAIRS)) {
    if (!found[key]) unexplained.push(`${key}: aceptado en el registro y ya no existe`)
  }
  assert.ok(blocks.length > 300, `sólo se compararon ${blocks.length} párrafos`)
  assert.deepEqual(unexplained, [], `razones repetidas:\n  ${unexplained.join('\n  ')}`)
})

// La comparación de arriba no ve una oración copiada dentro de un párrafo que cambió alrededor: el párrafo entero se
// parece poco. Doce palabras seguidas iguales en dos comentarios no son casualidad. El 2026-11-23 había 127 lugares
// así por debajo del umbral, casi todos la razón del código transcrita en su prueba. Lo que se repite a propósito se
// acepta abajo, con su razón y cuántas veces, igual que arriba.
const SEQUENCE = 12
const ACCEPTED_SEQUENCES = {
  'automatization/hooks/run-hook.sh::automatization/hooks/tasks-sync.sh::automatization/runners/antigravity/hook.js':
    { pairs: 1, reason: 'La marca de cada copia de `packagePath`, puesta a propósito para que apunte al original.' },
}
// Los shims salen de una misma plantilla y su línea repetida es la forma: reescritos por separado divergirían.
const SHIM = /^automatization\/hooks\/guard-[\w-]+\.sh:\d+$/

function commentRuns(file) {
  const mark = file.endsWith('.sh') ? /^\s*#(?!!)/ : /^\s*\/\//
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  const runs = []
  for (let i = 0; i < lines.length; i += 1) {
    if (!mark.test(lines[i])) continue
    const start = i
    const body = []
    while (i < lines.length && mark.test(lines[i])) { body.push(lines[i].replace(mark, '').trim()); i += 1 }
    runs.push({ line: start + 1, words: body.join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .match(/[a-z0-9`]+/g) || [] })
  }
  return runs
}

test('ningún comentario repite doce palabras seguidas de otro sin decir por qué', () => {
  const root = path.resolve(__dirname, '..', '..')
  const where = new Map()
  for (const file of sourceFiles()) {
    const name = path.relative(root, file)
    for (const { line, words } of commentRuns(file)) {
      for (let at = 0; at + SEQUENCE <= words.length; at += 1) {
        const key = words.slice(at, at + SEQUENCE).join(' ')
        if (!where.has(key)) where.set(key, new Set())
        where.get(key).add(`${name}:${line}`)
      }
    }
  }
  const found = {}
  for (const [sequence, spots] of where) {
    if (spots.size < 2 || [...spots].every((spot) => SHIM.test(spot))) continue
    const list = [...spots].sort()
    const files = [...new Set(list.map((one) => one.replace(/:\d+$/, '')))]
    const key = files.length > 1 ? files.join('::') : `${files[0]}::${files[0]}`
    found[key] = found[key] || new Map()
    if (!found[key].has(list.join(' ↔ '))) found[key].set(list.join(' ↔ '), sequence)
  }
  const unexplained = []
  for (const [key, hits] of Object.entries(found)) {
    const accepted = ACCEPTED_SEQUENCES[key]
    if (!accepted) unexplained.push(...[...hits].map(([spots, sequence]) => `${spots} — «${sequence}»`))
    else if (hits.size > accepted.pairs) unexplained.push(`${key}: ${hits.size} y el registro acepta ${accepted.pairs}`)
  }
  for (const key of Object.keys(ACCEPTED_SEQUENCES)) {
    if (!found[key]) unexplained.push(`${key}: aceptado en el registro y ya no existe`)
  }
  assert.ok(where.size > 50000, `sólo se miraron ${where.size} secuencias`)
  assert.deepEqual(unexplained, [], `comentarios que repiten doce palabras de otro:\n  ${unexplained.join('\n  ')}`)
})
