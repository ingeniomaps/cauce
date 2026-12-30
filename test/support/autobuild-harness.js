'use strict'

// El arnés con el que se corre `autobuild` de verdad, con los subagentes simulados. El runtime de
// workflows no es del toolkit —`agent`, `phase`, `log` los inyecta el harness del runner—, así que acá
// se inyectan a mano sobre el archivo renderizado: lo que se ejecuta es el mismo texto que recibe una
// instancia, con `{{INCLUDE:}}` ya resuelto.
//
// Vive aparte porque lo usan las cuatro suites del recorrido. Copiado, el guion base de una se
// despegaría del de otra y las dos seguirían en verde midiendo recorridos distintos.

const assert = require('node:assert/strict')
const { compileWorkflow } = require('./workflow')

// Las claves del guion, tal como las arma `runFlow`: la fase y el `label` de la llamada. Nombrarlas es
// lo que hace que un tipeo se note: escrita a mano y mal, la clave se suma sin pisar nada y el guion
// base contesta el camino feliz, así que un escenario que espera que el recorrido siga queda verde sin
// haber cambiado lo que dice cambiar.
const KEY = {
  contract: 'Triage|contract-digest',
  context: 'Triage|planning-context',
  claim: 'Claim|claim:T-1',
  classify: 'Classify|classify',
  ready: 'Ready|ready',
  decompose: 'Decompose|estimate',
  plan: 'Plan|plan',
  critique: 'Critique|critique',
  wip: 'WIP|wip',
  replan: 'Critique|replan',
  build: 'Build|build',
  review: 'Review|review',
  verify: 'Verify|verify',
  qa: 'QA|qa',
  commit: 'Commit|commit',
  // La única que no corresponde a ninguna llamada: `autobuild` dejó de expandir la próxima épica en
  // 0.72.0 y un caso comprueba que nunca vuelva a pedirse. Sale del guion cuando salga ese caso.
  pick: 'Pick|expand-epic',
  closing: 'Closing|closing',
  // La relectura de la fila que registra cada parada de la propia tarea (caso 180), una por fase.
  planRow: 'Critique|human-row',
  readyRow: 'Ready|human-row',
  verifyRow: 'Verify|human-row',
  planningCommit: 'Done|planning-commit',
}

// Respuestas del camino que llega hasta el final. Cada escenario cambia una sola y asercia el efecto:
// así lo que se mide es esa pieza y no el recorrido entero.
function baseScript() {
  return {
    [KEY.contract]: {
      // `rootOk: true` porque el camino feliz arranca con la raíz legible. El escenario que no la
      // encuentra lo contesta al revés, y ahí el recorrido tiene que parar antes de gastar nada más.
      rootOk: true,
      project: 'acme', workspaceRoots: ['api → ./api'], contracts: '## Contratos',
      maxTaskHours: 4, commitPerTask: true, humanCheckpoint: false, boundaries: [],
    },
    // Primera lectura: hay tarea. La segunda sale de `options.contexts`, ya sin tarea, para que el
    // bucle cierre en vez de repetir la misma para siempre.
    [KEY.context]: {
      blocked: '', hasTask: true, wipActive: false, queued: 1, lane: 'full', readOk: true,
      today: '2026-09-08', wipFile: 'wip/w-uno.md',
      cast: { build: 'backend-engineer', review: [] },
      slug: 'T-1', hito: 'H1', service: './api', acceptance: 'el alta rechaza un duplicado', epic: 'E1',
    },
    // La reserva sale bien en el camino feliz; el escenario que la pierde la contesta al revés.
    [KEY.claim]: { claimed: true },
    [KEY.classify]: { classified: [{ slug: 'T-1', lane: 'full', build: 'backend-engineer', review: [] }] },
    [KEY.ready]: { ready: true, needsHuman: false },
    [KEY.decompose]: { hours: 2, needsSplit: false },
    [KEY.plan]: {
      approach: 'validar en el repositorio', steps: ['1'], files: ['api/alta.go'], testStrategy: 'unit',
    },
    [KEY.critique]: { verdict: 'aprobado', concerns: [], consulted: ['api/alta.go'] },
    [KEY.wip]: { wipActive: true, steps: 1 },
    [KEY.build]: {
      completed: true, summary: 'alta con rechazo de duplicado',
      redFirst: [{ test: 'TestAltaDuplicada', failure: 'want error, got nil' }],
      discovered: [], closedTask: false,
    },
    [KEY.review]: { verdict: 'aprobado', concerns: [], consulted: ['api/alta.go'] },
    [KEY.verify]: {
      passed: true, details: 'verde', uncovered: [],
      commands: [{ cmd: 'go test ./...', exitCode: 0 }],
    },
    [KEY.qa]: { passed: true, evidence: 'alta rechaza el duplicado contra la API real' },
    [KEY.commit]: { committed: true, hash: 'abc123' },
    [KEY.pick]: { expanded: false },
    [KEY.closing]: { ok: true, errors: [], warnings: [], lessons: [] },
    [KEY.planRow]: { readOk: true, tasks: ['T-1'] },
    [KEY.readyRow]: { readOk: true, tasks: ['T-1'] },
    [KEY.verifyRow]: { readOk: true, tasks: ['T-1'] },
    [KEY.planningCommit]: { committed: true, hash: 'def456', branch: 'work/planning', live: false },
  }
}

// Las dos preguntas que se le hacen al recorrido. `reached` mira todo lo que se pidió; `writesTo`
// cuenta sólo las escrituras, que ahora también llevan etiqueta y por la clave ya no se distinguen de
// una consulta — por eso `runFlow` devuelve sus claves aparte, en `wrote`.
const reached = (asked, phase) => asked.some((key) => key.startsWith(`${phase}|`))
const writesTo = (wrote, phase) => wrote.filter((key) => key.startsWith(`${phase}|`)).length

// Un escenario que espera que el recorrido llegue al final. Si frenó, lo que hay que ver es dónde.
function ranToEnd(result) {
  assert.equal(result.stopped, undefined, `frenó en ${result.reason || ''}: ${result.detail || ''}`)
}

// Lleva `readOk: true` porque el escenario es una cola de verdad terminada. El planning que no se pudo
// leer es otro y contesta al revés: sin ese campo los dos se veían igual, que es lo que el campo cierra.
const NO_TASK = {
  blocked: '', hasTask: false, wipActive: false, queued: 0, lane: '', readOk: true,
  cast: { build: '', review: [] },
}

// Ejecuta el recorrido y devuelve lo que devolvió, más las fases y las claves que pidió. La clave sale
// de la fase y del `label`, y una llamada sin etiqueta se rechaza acá: es lo que sostiene que el
// journal de una corrida real diga qué hace cada agente en vez del arranque del preámbulo compartido,
// que es igual en todas. Las cuatro suites del recorrido pasan por este arnés, así que el olvido en
// cualquiera de las veinticuatro llamadas se ve en la primera que la ejerza.
async function runFlow(changes = {}, options = {}) {
  const script = { ...baseScript(), ...changes }
  // Se lee acá porque más abajo `options` pasa a ser el de cada llamada a un agente.
  const runArgs = options.args === undefined ? {} : options.args
  if (options.lane) {
    script[KEY.context] = { ...script[KEY.context], lane: options.lane }
  }
  // Un carril llega de dos formas y el recorrido las distingue: escrito a mano en la línea de la tarea,
  // o puesto por el clasificador, que para ponerlo leyó la aceptación. `vouched` monta la segunda —una
  // primera lectura sin lane, el clasificador contestando ese carril, y la relectura ya con él—, que es
  // la única en la que saltear Ready tiene quien lo respalde. Vive acá y no en cada caso porque el
  // montaje es de tres piezas que tienen que coincidir entre sí.
  if (options.vouched) {
    const lane = options.lane || script[KEY.context].lane
    const build = script[KEY.context].cast.build
    script[KEY.classify] = { classified: [{ slug: script[KEY.context].slug, lane, build, review: [] }] }
    options = {
      ...options,
      contexts: options.contexts || [
        { ...script[KEY.context], lane: '', cast: { build: '', review: [] } },
        { ...script[KEY.context], lane },
      ],
    }
  }
  const phases = []
  const asked = []
  const written = []
  const wrote = []
  const said = []
  const prompts = []
  let phase = ''
  // Cada lectura de planning devuelve el siguiente de la lista, y al agotarse ya no hay tarea. Es lo
  // que cierra el bucle, y lo que deja escribir una expansión o un cambio de hito entre dos lecturas.
  const contexts = options.contexts || [script[KEY.context]]
  let reads = 0

  const silent = options.silent || []
  // Lo que contesta, en texto, un agente sin esquema.
  const replies = options.replies || {}

  const agent = async (prompt, callOptions = {}) => {
    const options = { ...callOptions, silent }
    if (!options.label) throw new Error(`la fase ${phase} llamó a un agente sin label`)
    const key = `${phase}|${options.label}`
    // Un agente de verdad tarda, y el arnés tiene que tardar también. Registrando la llamada en el mismo
    // tick en que se la hace, **una llamada que nadie espera se ve idéntica a una esperada**: el
    // recorrido la lanza, vuelve en la línea siguiente y el arnés ya la anotó. Así fue como una prueba
    // en verde aserció durante una versión entera la fila de HUMAN_ACTIONS que en una corrida real nunca
    // llegaba al disco — la precondición que medía no ocurre por el camino de producción, que es lo que
    // R29 nombra de la precondición de un caso. Caso 087.
    await new Promise((resolve) => { setImmediate(resolve) })
    asked.push(key)
    prompts.push({ key, prompt, agentType: options.agentType || '', schema: options.schema })
    // `silent` simula el agente que se lanza y no contesta. Sin él no hay forma de medir qué hace el
    // recorrido cuando la escritura que deja el rastro de una parada no ocurre, que es la mitad del
    // caso 087 que no se ve mirando la corrida feliz.
    if (!options.schema) {
      written.push(prompt)
      wrote.push(key)
      return (options.silent || []).includes(options.label) ? null : replies[options.label] || { ok: true }
    }
    if (options.label === 'planning-context') {
      const answer = reads < contexts.length ? contexts[reads] : NO_TASK
      reads += 1
      return typeof answer === 'function' ? answer() : answer
    }
    // El commit de planning de una parada ocurre en la fase que frenó, así que su clave cambia con ella: se
    // contesta por etiqueta, y un guion lo pisa con su clave cuando quiere otra respuesta.
    if (options.label === 'planning-block' && !(key in script)) {
      return silent.includes(options.label) ? null : { committed: true, hash: 'b10c', branch: 'work/planning' }
    }
    // La pregunta a `ops governed` después del plan: en el camino feliz nada pide aprobación. Se contesta por
    // etiqueta porque su fase es la última del plan —Plan o Critique según el carril—, y un guion la pisa con su clave.
    if (options.label === 'governed' && !(key in script)) return { readOk: true, pending: [] }
    // Los archivos que toca el diff que Review juzga, contra los que se cruza lo que dice haber abierto (caso 485).
    // Vacío por defecto: el cruce lo ejerce la prueba que lo mide, y el resto no tiene que contestar `opened`.
    if (options.label === 'review-diff' && !(key in script)) return { ran: true, files: [] }
    // Lo que la transcripción del revisor muestra leído (caso 549): por defecto, todo.
    if (options.label === 'review-read' && !(key in script)) return { found: true, unread: [] }
    // La corrección de Review (caso 511): por defecto no descarta ni suma notas.
    if (options.label === 'review-fix' && !(key in script)) return { dropped: [], added: [] }
    // Y lo que ya estaba sin commitear antes de construir: en el camino feliz, nada.
    if (options.label === 'review-baseline' && !(key in script)) return { ran: true, files: [] }
    // Lo que le queda al hito cuando una revisión cierra su tarea (caso 754): por defecto nada, el hito terminó.
    if (options.label === 'milestone-left' && !(key in script)) return { readOk: true, queued: 0, manual: 0 }
    // Lo cerrado del hito en corridas anteriores (caso 755): por defecto, nada.
    if (options.label === 'milestone-closed' && !(key in script)) return { ran: true, tasks: [] }
    // Lo ya commiteado de la tarea cuando Commit no tuvo nada que commitear (caso 753): por defecto, nada.
    if (options.label === 'committed' && !(key in script)) {
      return { committed: false, clean: true, reason: 'el log no trae ninguno' }
    }
    // La relectura del checkpoint recién escrito, que en el camino feliz dice que frena.
    if (options.label === 'checkpoint-held' && !(key in script)) {
      return { readOk: true, blocked: 'awaiting-review', checkpoints: ['checkpoints/H1.md'] }
    }
    if (!(key in script)) throw new Error(`el guion no cubre ${key}`)
    // Una respuesta puede ser una función cuando el escenario necesita contestar distinto en cada vuelta.
    const answer = script[key]
    return typeof answer === 'function' ? answer() : answer
  }

  const result = await compileWorkflow('autobuild', options.root)(
    agent, (title) => { phase = title; phases.push(title) }, (text) => said.push(text),
    async (thunks) => Promise.all(thunks.map((t) => t())), async () => [], async () => ({}),
    runArgs, { total: null, spent: () => 0, remaining: () => Infinity },
  )
  return { result, phases, asked, written, wrote, said, prompts }
}

module.exports = { KEY, baseScript, ranToEnd, NO_TASK, runFlow, reached, writesTo }
