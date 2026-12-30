'use strict'

// Lo que vale para los cuatro adaptadores a la vez, y para el que se agregue después: que ningún comando
// de hook quede relativo al workspace, que ninguna ruta dé por sentado dónde se instaló, que lo que un
// manifiesto anuncia exista.
//
// Vive aparte de `runners.test.js` —que mide un adaptador por caso— porque estos recorren la lista
// entera: partirlos por runner es justamente lo que no se puede hacer, y así el archivo donde viven lo
// dice solo.

const { MIN_ROLES } = require('../support/environment')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { shellWord } = require('../../engine/hooks/quoting')

const root = path.resolve(__dirname, '..', '..', 'automatization', 'runners')

test('cada runner declara un manifest instalable y fuentes existentes', () => {
  for (const name of ['claude', 'codex', 'gemini', 'antigravity']) {
    const dir = path.join(root, name)
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
    assert.equal(manifest.schemaVersion, 1)
    assert.equal(manifest.name, name)
    assert.equal(typeof manifest.capabilities.nativeHooks, 'boolean')
    assert.equal(fs.existsSync(path.resolve(dir, manifest.config.source)), true)
    for (const item of [...manifest.instructions, ...manifest.artifacts]) {
      assert.equal(fs.existsSync(path.resolve(dir, item.source)), true, `${name}: ${item.source}`)
    }
  }
})

// El nombre del recorrido es el mismo en todos los runners; el prefijo lo pone cada uno. Lo que no puede
// pasar es que un runner anuncie un recorrido que no instala: Gemini documentaba `/ops:onboard` y no
// existía ningún archivo detrás, así que el usuario lo buscaba en su lista y no estaba.
test('cada recorrido anunciado tiene un archivo que lo instala', () => {
  const expected = ['onboard', 'flow', 'autobuild', 'integration-sync', 'integration-promote']
  for (const name of ['claude', 'codex', 'gemini', 'antigravity']) {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, name, 'manifest.json'), 'utf8'))
    const commands = manifest.commands || { invocation: '', names: [] }
    if (!commands.invocation) {
      assert.deepEqual(commands.names, [], `${name}: anuncia nombres sin saber cómo se los invoca`)
      continue
    }
    assert.match(commands.invocation, /\{name\}/, `${name}: la invocación no dice dónde va el nombre`)
    // Y empieza por lo que la vuelve una invocación. Antigravity declaraba `cauce:{name}`, así que el
    // instalador imprimía `cauce:onboard` mientras la sesión real sólo respondía a `/cauce:onboard`:
    // un nombre pelado se lee como invocación y no lo es.
    assert.match(commands.invocation, /^[^a-z0-9]/, `${name}: ${commands.invocation} es un nombre, no una invocación`)
    assert.deepEqual(commands.names, expected, `${name}: no ofrece los mismos recorridos que el resto`)
    for (const command of commands.names) {
      const installed = manifest.artifacts.some((item) => item.target.includes(command))
      assert.equal(installed, true, `${name}: anuncia ${command} y no instala nada que lo provea`)
    }
    for (const alias of commands.aliases || []) {
      const file = `commands/${alias.replace(/^\W+/, '')}.toml`
      const installed = manifest.artifacts.some((item) => item.target.endsWith(file))
      assert.equal(installed, true, `${name}: anuncia ${alias} y no instala nada que lo provea`)
    }
  }
})

test('los runners con hooks nativos registran el grupo, no un hook por guard', () => {
  const { hookGroups } = require('../../engine/hooks/run')
  for (const name of ['claude', 'codex']) {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, name, 'manifest.json'), 'utf8'))
    const config = fs.readFileSync(path.resolve(root, name, manifest.config.source), 'utf8')
    assert.match(config, /guard-shell\.sh/, `${name}: falta el grupo de shell`)
    assert.match(config, /guard-files\.sh/, `${name}: falta el grupo de archivos`)
    for (const group of ['pre-shell', 'pre-files']) {
      for (const guard of hookGroups[group]) {
        assert.equal(config.includes(`guard-${guard}.sh`), false, `${name}: ${guard} quedó registrado suelto`)
      }
    }
  }
})

test('los runners con skills nativas exponen el catálogo completo de cargos', () => {
  const A = require('../../engine/automation')
  const repoRoot = path.resolve(__dirname, '..', '..')
  const slugs = require('../../engine/agents/catalog').list(repoRoot).map((role) => role.slug)
  assert.ok(slugs.length >= MIN_ROLES, 'el catálogo debería tener decenas de cargos')

  // Los cuatro tienen skills. Codex se sumó último: su adaptador lo daba por incapaz desde 0.39.0 y el
  // CLI ya las descubría en `.agents/skills/`, así que operaba el protocolo a mano sin necesidad.
  for (const name of A.RUNNER_NAMES) {
    const manifest = A.runnerManifest(path.resolve(__dirname, '..', '..'), name)
    assert.equal(manifest.capabilities.nativeSkills, true, `${name}: declara skills nativas`)
    assert.ok(manifest.roleSkills, `${name}: declara dónde instalarlas`)
  }
})

// Un comando de hook se ejecuta con el cwd que el runner elija, y ninguno promete cuál. Codex usa el
// de la sesión y su propia guía pide resolver desde la raíz del git; Antigravity lo resuelve contra la
// carpeta del plugin, que ni siquiera está en el proyecto. Una ruta relativa al workspace sólo funciona
// si el CLI se abrió exactamente ahí: desde un subdirectorio el script no existe, el guard no corre, y
// como no hay error visible la instalación sigue diciendo que está operativa. Cada runner ancla como
// puede —`$CLAUDE_PROJECT_DIR`, `$GEMINI_PROJECT_DIR`, `{{OPS_ROOT}}` o una ruta propia del plugin—,
// pero ninguno puede no anclar.
test('ningún comando de hook queda relativo al workspace', () => {
  const A = require('../../engine/automation')
  const REPO = path.resolve(__dirname, '..', '..')
  const automation = path.join(REPO, 'automatization')
  const loose = []
  for (const name of A.RUNNER_NAMES) {
    const runner = A.runnerManifest(REPO, name)
    const dir = path.join(automation, 'runners', name)
    // Con los marcadores puestos: lo que se comprueba es que el comando declare su ancla, no el
    // valor que toma en una instalación concreta.
    const sourceFile = path.resolve(dir, runner.config.source)
    const config = A.render(sourceFile, '{{OPS_DIR}}', automation, '{{OPS_ROOT}}')
    for (const hit of config.matchAll(/"command":\s*("(?:[^"\\]|\\.)+")/g)) {
      const command = shellWord(JSON.parse(hit[1]))
      const anchored = /^\$[A-Z_]+\//.test(command)          // variable de proyecto del runner
        || /\{\{OPS_ROOT\}\}/.test(command)                  // ruta absoluta escrita al instalar
        || /^\S+ [^/]*$/.test(command)                       // relativo a la carpeta del propio plugin
      if (!anchored) loose.push(`${name}: ${command}`)
    }
  }
  assert.deepEqual(loose, [])
})

// El nombre del recorrido es el mismo en los cuatro y el prefijo lo pone cada uno, así que un archivo
// puede nombrar una invocación que en su runner no existe y nada falla: el usuario la escribe, no pasa
// nada, y no tiene cómo saber si se equivocó él o el toolkit. Pasó dos veces. `GEMINI.md` siguió
// diciendo `/ops:autobuild` después de que los comandos se mudaran a `/cauce:`, y el manifest de
// Antigravity anunciaba `cauce:onboard` sin la barra mientras la sesión real usaba `/cauce:onboard`.
test('ningún archivo instalable nombra una invocación que su runner no tiene', () => {
  const A = require('../../engine/automation')
  const REPO = path.resolve(__dirname, '..', '..')
  const automation = path.join(REPO, 'automatization')
  const FLOWS = ['onboard', 'flow', 'autobuild', 'integration-sync', 'integration-promote']
  // Precedido por `/` o `$` y no por parte de una ruta: `.claude/workflows/autobuild.js` no es una
  // invocación, y `integration-sync jira` sin prefijo tampoco.
  const invoked = new RegExp(
    String.raw`(?<![\w./-])([/$][a-z]*:?)(${FLOWS.join('|')})(?![\w./-])`, 'g',
  )
  const foreign = []
  for (const name of A.RUNNER_NAMES) {
    const runner = A.runnerManifest(REPO, name)
    const ownFiles = new Set(FLOWS.map(
      (pass) => ((runner.commands && runner.commands.invocation) || '').replace('{name}', pass),
    ))
    const dir = path.join(automation, 'runners', name)
    const copied = [
      runner.config.source,
      ...(runner.instructions || []).map((item) => item.source),
      ...(runner.artifacts || []).map((item) => item.source),
    ]
    for (const relative of copied) {
      const file = path.resolve(dir, relative)
      if (!fs.existsSync(file)) continue
      for (const hit of A.render(file, '', automation).matchAll(invoked)) {
        if (!ownFiles.has(hit[0])) foreign.push(`${name}:${relative} → ${hit[0]}`)
      }
    }
  }
  assert.deepEqual(foreign, [])
})

// Cada archivo que un adaptador copia se lee desde donde se abre la herramienta, que en modo sidecar
// no es la raíz ops. Una ruta sin `{{OPS_DIR}}` apunta a un lugar que no existe, y el modelo que la
// sigue no encuentra el protocolo ni el catálogo. Se escapó tres veces revisando de a un archivo:
// esto lo declara de una vez para todo lo instalable, incluido lo que se agregue después.
test('ninguna ruta de un adaptador da por sentado dónde se instala', () => {
  const REPO = path.resolve(__dirname, '..', '..')
  const A = require('../../engine/automation')
  const root = new RegExp(
    String.raw`(?<!\{\{OPS_DIR\}\}(?:\\")?|\/\\"|\.|\/)\b(planning\/|organization\/|integrations\/`
    + String.raw`|flows\/|automatization\/|tools\/ops\.js|ops\.config\.json)`,
    'g',
  )
  const looseOnes = []
  for (const name of A.RUNNER_NAMES) {
    const runner = A.runnerManifest(REPO, name)
    const dir = path.join(REPO, 'automatization', 'runners', name)
    const copied = [
      runner.config.source,
      ...(runner.instructions || []).map((item) => item.source),
      ...(runner.artifacts || []).map((item) => item.source),
    ]
    for (const relative of copied) {
      const file = path.resolve(dir, relative)
      // Los `.js` quedan afuera, y por qué **está medido** (caso 145): correr este regex sobre los nueve
      // recorridos da 52 coincidencias y **ninguna** es un defecto. Se reparten en tres familias, todas
      // legítimas: prosa de comentarios, comandos dictados que ya anclan —«corré X **desde `${ROOT}`**»,
      // y desde 0.89.0 esa raíz es absoluta— y código que compara rutas en disco, que no viaja a nadie.
      //
      // Lo que este regex sabe buscar es una ruta suelta en prosa. En un `.js` no distingue la que se le
      // dicta a un agente de la que vive en una expresión, así que incluirlos daría 52 avisos y cero
      // hallazgos: una puerta que nace apagada. Lo que separa un dictado sano de uno roto no es la ruta
      // sino si la consigna dice desde dónde, y eso lo cuida `workflows-build.test.js` sobre `ROOT`.
      if (!fs.existsSync(file) || file.endsWith('.js')) continue
      // Renderizado con el marcador por prefijo: resuelve los `INCLUDE` sin tocar los `{{OPS_DIR}}`,
      // así lo compartido se revisa una vez por cada adaptador que lo enmarca y no queda afuera.
      const text = A.render(file, '{{OPS_DIR}}', path.join(REPO, 'automatization'))
      for (const hit of text.matchAll(root)) {
        looseOnes.push(`${name}:${relative} → ${hit[1]}`)
      }
    }
  }
  assert.deepEqual(looseOnes, [])
})

// La exclusión de arriba se justificó con un número, y un número envejece. Esto lo vuelve a medir: si
// algún día un recorrido trae una ruta que el regex marcaría **y** que no sea una de las tres familias
// inofensivas, este conteo se mueve y hay que volver a mirar si la exclusión sigue valiendo.
//
// Cuenta en vez de exigir cero porque cero es imposible: los 52 son legítimos y seguirán ahí. Lo que se
// vigila es que no crezcan sin que nadie lo note, que es cómo una exclusión medida se vuelve una supuesta.
test('lo que el guard de rutas se saltea en los recorridos sigue siendo inofensivo', () => {
  const REPO = path.resolve(__dirname, '..', '..')
  const A = require('../../engine/automation')
  const automation = path.join(REPO, 'automatization')
  const root = new RegExp(
    String.raw`(?<!\{\{OPS_DIR\}\}(?:\\")?|\/\\"|\.|\/)\b(planning\/|organization\/|integrations\/`
    + String.raw`|flows\/|automatization\/|tools\/ops\.js|ops\.config\.json)`,
    'g',
  )
  let hits = 0
  for (const name of A.RUNNER_NAMES) {
    const runner = A.runnerManifest(REPO, name)
    const dir = path.join(automation, 'runners', name)
    const copied = [
      runner.config.source,
      ...(runner.instructions || []).map((item) => item.source),
      ...(runner.artifacts || []).map((item) => item.source),
    ]
    for (const relative of copied) {
      const file = path.resolve(dir, relative)
      if (!fs.existsSync(file) || !file.endsWith('.js')) continue
      hits += [...A.render(file, '{{OPS_DIR}}', automation).matchAll(root)].length
    }
  }
  // El número exacto del 2026-09-14, clasificado a mano una por una. Se mueve al agregar un recorrido o
  // una consigna, y entonces toca clasificar las nuevas antes de actualizarlo.
  //
  // 53 desde el 2026-09-16: la consigna que suelta la reserva de una tarea partida nombra
  // `tools/ops.js release`, que es la misma familia —y la misma forma literal— que el `tools/ops.js
  // claim` que la fase Claim ya dictaba trescientas líneas antes. Un comando que el recorrido le dicta a
  // un agente para que lo corra desde la raíz, no una ruta que el guard tenga que juzgar (caso 163).
  //
  // 54 desde el 2026-09-17: una cuarta consigna con la misma forma literal, del release que sueltan las
  // dos paradas que bloquean una tarea antes de construirla (caso 176). Clasificada igual que la
  // anterior y por la misma razón: es el mismo comando dictado desde la misma raíz.
  //
  // 55 desde el 2026-09-23: la relectura de la fila que registra una parada (caso 180) dicta
  // `tools/ops.js context`, el mismo comando y la misma raíz que la lectura de Triage.
  //
  // 56 desde el 2026-10-01: el cierre dicta `tools/ops.js lessons` para traer las lecciones (caso 214),
  // en la misma vuelta y desde la misma raíz que el `tools/ops.js check` que ya dictaba.
  //
  // 57 desde el 2026-10-05: en una línea de trabajo el recorrido dicta `tools/ops.js worktree` para armar
  // el árbol de la tarea (caso 274). Misma forma literal y misma raíz que el `claim` de la fase anterior.
  //
  // 58 desde el 2026-10-06: quien escribe la entrada de `done/` corre `tools/ops.js check` antes de terminar
  // (caso 301). Es el mismo comando, dictado desde la misma raíz, que `closing` ya corría más abajo.
  //
  // 59 desde el 2026-10-07: quien escribe el WIP corre `tools/ops.js context` para contar los pasos que el
  // motor lee (caso 305). El mismo comando y la misma raíz que la lectura de Triage.
  //
  // 60 desde el 2026-10-07: la parada por un adaptador que quedó atrás le dicta a la persona el comando que
  // lo reinstala, `tools/ops.js automation install` (caso 308). Es texto de un mensaje, desde la misma raíz.
  //
  // 62 desde el 2026-10-07: la reparación del cierre y la fila que deja cuando no alcanza citan
  // `tools/ops.js check` (caso 310). El cierre ya lo dictaba; sólo cambió cuántas veces aparece.
  //
  // 63 desde el 2026-10-09: otra consigna de `context`, la que comprueba que el checkpoint del hito frene
  // (caso 347). Clasificada como la del 180.
  //
  // 64 desde el 2026-10-09: la parada por una cola que espera a una persona le dicta `tools/ops.js human`,
  // el comando que lista esas acciones (caso 351). Texto de un mensaje, como el del 308.
  //
  // 66 desde el 2026-10-14: `flow` pide las líneas de trabajo con `tools/ops.js lines`, anclado a `${WORKDIR}`
  // como los otros cuatro comandos del manifiesto, y su cierre le dicta a la persona `tools/ops.js promote`,
  // texto de un mensaje como el del 308.
  //
  // 68 desde el 2026-10-15: la tarea que el clasificador devuelve a la sesión suelta su reserva con
  // `tools/ops.js release` (caso 380), la misma consigna y la misma raíz que la del 163; y la que no puede
  // devolver por tocar una superficie crítica recibe su reparto de `tools/ops.js agents list`, como Classify.
  //
  // 69 desde el 2026-10-16: después del plan, el recorrido dicta `tools/ops.js governed` para saber qué va a frenar
  // el guard de gobernanza (caso 383). Misma forma literal y misma raíz que el `release` del 163.
  //
  // 70 desde el 2026-10-25: quien registra las decisiones de Review lee antes las pendientes con `tools/ops.js human`
  // (caso 448), el mismo comando que la parada del 351 le dicta a la persona, ahora dictado al agente desde la raíz.
  //
  // 74 desde el 2026-10-29: la retoma de `flow` (caso 458) dicta `tools/ops.js flow resume show` en el contrato y
  // `tools/ops.js flow resume save` al frenar, los dos anclados a `${WORKDIR}` como el resto del manifiesto; el
  // rechazo de una retoma ilegible le dicta `show` a la persona, texto de un mensaje como el del 308; y el encabezado
  // del include nombra `planning/reports/` en prosa.
  //
  // 75 desde el 2026-11-13: `agent-promote` corre `tools/ops.js learn --check-signature` antes de aplicar (caso 486),
  // con el mismo respaldo `signature.cli || 'tools/ops.js'` y la misma raíz que el `learn --applied` que ya dictaba.
  //
  // 74 desde el 2026-11-22: el cierre de `/autobuild` dicta un solo comando, `tools/ops.js done` (caso 538), en vez del
  // `tools/ops.js release` y el `tools/ops.js check` que dictaba; misma raíz, uno menos.
  //
  // 75 desde el 2026-11-22: Review dicta `tools/ops.js review-read` desde `${ROOT}` (caso 549), la misma familia y la
  // misma raíz que el `done` de arriba.
  //
  // 74 desde el 2026-11-23: un comentario de `agent-promote` dejó de repetir lo que `agent-eval` ya explica sobre
  // `tools/ops.js` (R11). Era prosa, no una ruta que el guard juzgue: una menos.
  //
  // 75 desde el 2026-11-28: quien revisa la tarea de otra persona la toma con `tools/ops.js review-take` desde
  // `${ROOT}` (caso 605). Misma familia y misma raíz que el `claim` de la fase Claim.
  //
  // 76 desde el 2026-12-16: la revisión que cierra una tarea cuenta lo que le queda al hito con `tools/ops.js context
  // --hito` desde `${ROOT}` (caso 754). Clasificada como la del 180.
  //
  // 77 desde el 2026-12-16: el cierre del hito lee lo cerrado del hito con `tools/ops.js evidence --hito` desde
  // `${ROOT}` (caso 755). Clasificada como la del 180.
  //
  // 78 desde el 2026-12-30: quien revisa pide la evidencia de Build con `tools/ops.js evidence --build` desde `${ROOT}`
  // (caso 780), en vez de leer el WIP. Clasificada como la del 180.
  //
  // 79 desde el 2026-12-30: quien cierra pide dónde escribir sus campos con `tools/ops.js done --draft` desde `${ROOT}`
  // (caso 781). La misma familia y la misma raíz que el `done` que va detrás.
  assert.equal(hits, 79, 'cambió lo que el guard se saltea: clasificá las coincidencias nuevas')
})
