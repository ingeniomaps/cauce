// Implementación portable de planning/PROTOCOL.md para runners compatibles con workflows de Claude.
// Descubre proyecto, servicios y límites desde ops.config.json; no codifica rutas ni proveedores.
export const meta = {
  name: 'autobuild',
  description: 'Triage → Pick → Classify → Plan → WIP → Build → Review → Verify → QA → Commit → Done',
  whenToUse: 'Ejecutar un hito aprobado con recuperación por WIP y checkpoint humano entre hitos.',
  // Escritas una por una y no derivadas de una lista: el runtime exige que `meta` sea un literal puro
  // —sin llamadas, variables ni interpolación— y con un `.map` acá rechazaba el archivo entero antes de
  // la primera fase. Escribirlas también les da un detalle propio, que es lo que se lee al autorizar.
  phases: [
    { title: 'Triage', detail: 'Contrato del proyecto y estado de planning' },
    { title: 'Pick', detail: 'La próxima tarea del hito, y la reserva antes de construirla' },
    { title: 'Classify', detail: 'Carril y reparto de la tarea que no los declara' },
    { title: 'Ready', detail: 'Aceptación concreta y sin decisiones pendientes' },
    { title: 'Decompose', detail: 'Partir la tarea que no entra en el tope de horas' },
    { title: 'Plan', detail: 'El cambio más chico que satisface la aceptación' },
    { title: 'Critique', detail: 'El plan atacado antes de escribir código' },
    { title: 'WIP', detail: 'El plan aprobado persistido antes del primer cambio' },
    { title: 'Build', detail: 'Implementación con la prueba en rojo primero' },
    { title: 'Review', detail: 'El diff real revisado por el dueño de cada dominio' },
    { title: 'Verify', detail: 'Los gates del servicio y la aceptación que ninguna prueba codifica' },
    { title: 'QA', detail: 'El comportamiento ejercitado como lo ve quien lo usa' },
    { title: 'Commit', detail: 'Conventional Commits, uno por naturaleza del diff, sin push' },
    { title: 'Done', detail: 'Cierre atómico: evidencia escrita, cola y plan limpios, reserva suelta' },
    { title: 'Milestone review', detail: 'Los commits del hito, revisados juntos antes de su checkpoint' },
    { title: 'Closing', detail: 'Check de planning y checkpoint humano del hito' },
  ],
}

{{INCLUDE:shared/workflow-root.js}}
{{INCLUDE:shared/inbox.js}}
{{INCLUDE:shared/human.js}}
{{INCLUDE:shared/acceptance.js}}
const CONFIG = `${ROOT}/ops.config.json`
const P = `${ROOT}/planning`
const ORG = `${ROOT}/organization`
const BACKLOG = `${P}/BACKLOG.md`
// La cola entera: el archivo de siempre más uno por hito (caso 212). Lo que se protege es todo; lo que se
// clasifica, se parte o se cierra es el archivo de la tarea, que `context` dice cuál es. Clasificar toda la cola
// escribía en los hitos de otra línea de trabajo (caso 239).
const QUEUE = `${BACKLOG} y los archivos de ${P}/backlog/`
// Con árbol de tareas, la tarea de un hito propio vive en la carpeta de la persona y `context` dice cuál (caso 569).
const queueFile = () => `${(planning && planning.base) || P}/${(planning && planning.file) || 'BACKLOG.md'}`
// Una tarea cerrada escribe su propio archivo, así que dos corridas en paralelo no comparten ninguno.
const doneFile = (slug) => (planning && planning.doneFile) || `${P}/done/${slug}.md`
// `writeTo` de `context` (caso 569); `HUMAN`, `HUMAN_FORM` y `BASE` se rehacen con él en `readContext`.
const notes = () => (planning && planning.writeTo) || P
let HUMAN = humanWhere(P)
let HUMAN_FORM = humanForm(P)
// El checkpoint de un hito vive en su propio archivo; `GATE` es el de las instancias anteriores, que el motor
// sigue leyendo y que frena a todas las líneas. Por qué uno por hito está en `engine/planning/checkpoints.js`.
const GATE = `${P}/AWAITING_REVIEW.md`
const CHECKPOINTS = `${P}/checkpoints`

// Estado de planning tal como lo emite `ops context --json`; ningún modelo parsea BACKLOG ni WIP.
// De a pares, y sin regex: una comilla dentro de un literal de regex desincroniza a las dos puertas que
// leen este archivo sin parsearlo —caso 084—, y de a pares es además lo correcto, porque una comilla
// suelta no es un envoltorio. Por eso también la escapada en vez de alternar el estilo de comillas.
const QUOTES = ['\'', '"']

// Las acciones humanas pendientes, por su `task`. `context` sólo lista las pendientes, así
// que alcanza con saber cuáles hay. El agente las transcribe y la igualdad con el slug la hace el recorrido:
// pedirle «decí si hay una fila de esta tarea» dio que sí ante una celda que sólo la mencionaba (caso 349).
const HUMAN_ROW = {
  type: 'object', additionalProperties: false, required: ['readOk', 'tasks'],
  properties: { readOk: { type: 'boolean' }, tasks: { type: 'array', items: { type: 'string' } } },
}

// Si el checkpoint recién escrito frena a esta línea, leído de `context` y no del archivo.
const CHECKPOINT_HELD = {
  type: 'object', additionalProperties: false, required: ['readOk', 'blocked', 'checkpoints'],
  properties: { readOk: { type: 'boolean' }, blocked: { type: 'string' },
    checkpoints: { type: 'array', items: { type: 'string' } } },
}

// Lo que le queda abierto a un hito, de `context --hito`: `queued` cuenta también las manuales, y `manual` las nombra.
const MILESTONE_LEFT = {
  type: 'object', additionalProperties: false, required: ['readOk', 'queued', 'manual'],
  properties: { readOk: { type: 'boolean' }, queued: { type: 'integer' }, manual: { type: 'integer' } },
}

const CONTEXT = {
  type: 'object', additionalProperties: false,
  // `runner` y `wipFile` el motor los emite siempre. Opcionales, el transcriptor los podía omitir, y la corrida
  // dictaba sin id y nombraba el plan como `undefined` (caso 606).
  required: ['blocked', 'hasTask', 'wipActive', 'queued', 'cast', 'readOk', 'runner', 'wipFile'],
  properties: {
    // Si el comando salió con error no hay estado que reportar, y `hasTask: false, queued: 0` es
    // exactamente lo que un modelo completa cuando no tiene qué poner. Sin este campo esa invención se
    // lee igual que una cola terminada, y Pick la toma como permiso para promover.
    readOk: { type: 'boolean' },
    // Vocabulario cerrado, igual que `lane` acá abajo, y por la misma razón: el motor emite tres valores
    // y nada más —`ops context` los decide leyendo los checkpoints y con un conteo—, así que dejarlo como texto
    // libre le pedía a quien lo transcribe que acertara una convención invisible. Un modelo que rellena
    // «el valor vacío» puede escribir la cadena vacía o **escribir las comillas**, y las dos satisfacían
    // el esquema: medido en una instancia real, 3 de 24 lecturas llegaron como `"\"\""` (caso 083).
    blocked: { type: 'string', enum: ['', 'awaiting-review', 'blocked-on-human'] },
    // Cuál checkpoint frena, relativo al planning, cuando `blocked` es `awaiting-review`.
    checkpoint: { type: 'string' },
    hasTask: { type: 'boolean' }, wipActive: { type: 'boolean' },
    queued: { type: 'integer' }, slug: { type: 'string' }, hito: { type: 'string' },
    service: { type: 'string' }, acceptance: { type: 'string' }, epic: { type: 'string' },
    // El repositorio del servicio, absoluto, que resuelve el motor; vacío si no es uno solo (caso 736).
    home: { type: 'string' },
    // El archivo de la cola donde vive la tarea, relativo al planning: `BACKLOG.md` o `backlog/<hito>.md`.
    file: { type: 'string' },
    // Sólo con árbol de tareas (caso 569).
    base: { type: 'string' }, doneFile: { type: 'string' }, writeTo: { type: 'string' },
    // Sin declararlo acá no llega, igual que le pasó a `epicContext`: `additionalProperties: false` lo
    // descarta y las fases lo reciben vacío para siempre.
    description: { type: 'string' },
    // Sin declararlo acá no llega: `additionalProperties: false` lo descartaría, y el aplanado de la
    // épica a su número —dos líneas arriba— hace fácil creer que ya viene. La fase Plan lo pedía en su
    // prompt y planificaba contra el título; `readEpics` cuenta de dónde sale.
    epicContext: { type: 'string' },
    lane: { type: 'string', enum: ['', 'manual', 'express', 'directo', 'lite', 'full'] },
    // Las tareas de la cola que hace la sesión y `context` no ofrece (caso 380).
    manual: { type: 'array', items: { type: 'string' } },
    // Las de ésas que este runner tiene reclamadas o en su WIP: las está haciendo la sesión (caso 380).
    manualHeld: { type: 'array', items: { type: 'string' } },
    // Quién espera a quién: lo que la partición tiene que haber reapuntado se ve acá (caso 376).
    waiting: { type: 'array', items: { type: 'object', additionalProperties: false,
      properties: { slug: { type: 'string' }, dep: { type: 'string' }, owner: { type: 'string' } } } },
    // Lo tomado por otro, y de qué hito si lo tiene otra persona: lo de un hito ajeno no se suelta desde acá
    // (caso 592). `away`: el hito es mío, reclamado desde la máquina `machine` (caso 602).
    // `reserved`: la reservó este runner antes de que el hito pasara a otra máquina, y se suelta desde acá (caso 620).
    taken: { type: 'array', items: { type: 'object', additionalProperties: false,
      properties: { slug: { type: 'string' }, owner: { type: 'string' }, milestone: { type: 'string' },
        away: { type: 'boolean' }, machine: { type: 'string' }, reserved: { type: 'boolean' } } } },
    // El WIP de este runner sobre una tarea de un hito que se trabaja desde otra máquina: no está activo (caso 620).
    strandedWip: { type: 'object', additionalProperties: false,
      properties: { file: { type: 'string' }, task: { type: 'string' }, milestone: { type: 'string' },
        machine: { type: 'string' } } },
    // Quién entrega y quiénes miran, decidido al clasificar la tarea y escrito en su línea. Viene
    // siempre, aunque venga vacío: preguntar si el campo existe antes de leerlo es la clase de borde
    // que se olvida en una rama y revienta en la otra.
    cast: {
      type: 'object', additionalProperties: false, required: ['build', 'review'],
      properties: { build: { type: 'string' }, review: { type: 'array', items: { type: 'string' } } },
    },
    blockedTasks: { type: 'array', items: { type: 'string' } },
    // «Qué no se puede romper» como «nombre (dónde vive)», y si la tabla tiene algo sin declarar (caso 205).
    surfaces: { type: 'array', items: { type: 'string' } },
    surfacesPending: { type: 'boolean' },
    // Si la tarea que `context` devolvió ya está reservada a nombre de este runner. Libre no significa
    // que sea nuestra: significa que todavía la puede tomar cualquiera, y dos corridas en paralelo la
    // reciben las dos.
    claimed: { type: 'boolean' },
    // La fecha de hoy según el motor. Este recorrido no tiene reloj propio a propósito.
    today: { type: 'string' },
    // Dónde va el plan de este runner. El nombre sale de su id y el recorrido no lo deriva: lo
    // pregunta, igual que la fecha.
    wipFile: { type: 'string' },
    // Con qué id contestó, que el recorrido dicta después en cada comando (caso 606).
    runner: { type: 'string' },
    // De quién es la tarea si el WIP es una revisión que trajo `ops review-take` (caso 605); vacío si no.
    reviewOf: { type: 'string' },
    // La línea de trabajo de esta sesión, o vacío en el árbol principal. De ahí sale si la tarea se
    // construye en un árbol propio (caso 274).
    line: { type: 'string' },
    // Con los nombres que ya hay en el INBOX, Review no vuelve a anotar uno.
    inbox: { ...INBOX_HEADS },
    // Las reglas que rigen el proyecto, con los overrides ya resueltos por el motor (caso 105).
    rules: { type: 'array', items: { type: 'string' } },
    // Cuántos pasos del plan están tildados y cuántos no. Es lo único que separa «esta tarea viene de una
    // corrida que paró a mitad» de «esta tarea no empezó», y sin eso Build se lanzaba igual con los nueve
    // pasos hechos: el agente releía el WIP, miraba el disco y contestaba que no había nada pendiente —
    // medido en 893.000 tokens sobre tres corridas de una sola tarea (caso 154).
    //
    // Viene de `ops context --json`, que ya lo emite; acá sólo hacía falta declararlo, porque
    // `additionalProperties: false` lo descartaba aunque llegara. Es opcional: una instancia sin WIP
    // activo no lo trae, y pedirlo siempre obligaría a inventar ceros donde no hay plan.
    wip: {
      type: 'object', additionalProperties: false, required: ['complete', 'pending'],
      properties: {
        phase: { type: 'string' },
        complete: { type: 'integer' }, pending: { type: 'integer' },
      },
    },
  },
}
// `declined` es la tercera salida: no la tomó otro ni falló el comando, sino que quien lanzó la corrida pidió
// no seguir. Sin ella esa negativa sólo cabía en `claimed: false`, y la corrida terminaba en `claim-stuck`
// —una falla— después de haber cerrado bien lo que se le pidió (caso 293).
const CLAIM = {
  type: 'object', additionalProperties: false, required: ['claimed'],
  properties: { claimed: { type: 'boolean' }, declined: { type: 'boolean' }, details: { type: 'string' } },
}
// El árbol de trabajo de una tarea, como lo devuelve `ops worktree --json`.
const WORKTREE = {
  type: 'object', additionalProperties: false, required: ['ok'],
  properties: {
    ok: { type: 'boolean' }, path: { type: 'string' }, work: { type: 'string' }, branch: { type: 'string' },
    repo: { type: 'string' }, details: { type: 'string' },
    // El de una línea: no es de la tarea sino de la línea, y se commitea en su rama sin retirarlo (caso 394).
    line: { type: 'string' },
  },
}
// Lo que devuelve `ops review-take --json`: la tarea ajena en Review, traída y armada en un árbol suelto (caso 605).
const REVIEW_TAKEN = {
  type: 'object', additionalProperties: false, required: ['ok'],
  properties: { ok: { type: 'boolean' }, details: { type: 'string' }, ...Object.fromEntries(['slug', 'owner',
    'branch', 'pr', 'commit', 'repo', 'path', 'work'].map((name) => [name, { type: 'string' }])) },
}
const READY = {
  type: 'object', additionalProperties: false, required: ['ready', 'needsHuman'],
  properties: {
    ready: { type: 'boolean' }, needsHuman: { type: 'boolean' },
    reason: { type: 'string' }, refinedAcceptance: { type: 'string' },
  },
}
const ESTIMATE = {
  type: 'object', additionalProperties: false, required: ['hours', 'needsSplit'],
  properties: {
    hours: { type: 'number' }, needsSplit: { type: 'boolean' },
    subtasks: { type: 'array', items: { type: 'object', required: ['title', 'acceptance'], properties: {
      title: { type: 'string' }, acceptance: { type: 'string' }, service: { type: 'string' },
    } } },
  },
}
const GOVERNED = {
  type: 'object', additionalProperties: false, required: ['readOk', 'pending'],
  properties: {
    readOk: { type: 'boolean' }, pending: { type: 'array', items: { type: 'string' } },
    guarded: { type: 'array', items: { type: 'object', required: ['file', 'guard', 'reason'], properties: {
      file: { type: 'string' }, guard: { type: 'string' }, reason: { type: 'string' },
      needsPerson: { type: 'boolean' }, approve: { type: 'string' },
    } } },
  },
}
const PLAN = {
  type: 'object', additionalProperties: false, required: ['approach', 'steps', 'files', 'testStrategy', 'impact'],
  properties: {
    approach: { type: 'string' }, steps: { type: 'array', items: { type: 'string' } },
    files: { type: 'array', items: { type: 'string' } }, risks: { type: 'array', items: { type: 'string' } },
    testStrategy: { type: 'string' },
    // Quién usa lo que el plan cambia (caso 652). Un cambio de contrato rompe al consumidor que nadie listó, y eso
    // pasa la suite del servicio: por eso se busca antes de construir y quien revisa lo vuelve a buscar.
    impact: { type: 'array', items: { type: 'string' } },
  },
}
// Acompaña a todo prompt con schema PLAN. La forma de «ninguno» es la que `consumers` reconoce.
const IMPACT = ' En impact, por cada función, ruta, contrato o conducta que el plan cambia, quién la usa: cada '
  + 'llamador con su archivo:línea, buscado en todo el alcance y no sólo en los archivos del plan. Si nadie la usa, '
  + 'una sola entrada: «ninguno —» y qué buscaste.'
// Sólo la forma que el pedido dicta, «ninguno —»: cualquier otra frase cuenta como consumidor, que es el lado seguro.
const NOBODY = /^[\s«"'`*-]*ningun[oa]\b[»"'`*\s]*(?:[—–:-]|$)/i
const consumers = (plan) => (plan.impact || []).filter((one) => !NOBODY.test(String(one)))
// Acompaña a todo prompt con schema CRITIQUED (caso 654). Una crítica abierta encuentra lo que quien critica sabe
// mirar; los fallos caros —un reintento a mitad, el alcance recortado sin decirlo— no salen si nadie los pregunta.
const FAILURE_MODES = ' Buscá además, uno por uno, estos modos de fallo: alcance achicado —el plan entrega menos de '
  + 'lo que la aceptación pide—; una premisa sobre el código que el plan da por cierta y no abriste; un consumidor de '
  + 'lo que cambia que falta en impact; una prueba que no se pondría roja si se rompe lo que dice cuidar; si la tarea '
  + 'mueve estado, qué pasa cuando un reintento, otra instancia o un corte entran a mitad; un paso que la aceptación '
  + 'no pide; y una tarea que son dos resultados con vidas distintas.'
// Un veredicto sin manifiesto no se puede contrastar: `consulted` enumera lo que quien revisó abrió de
// verdad, y es lo único que separa al que miró del que aprobó de memoria. No prueba que lo haya leído bien
// —para eso habría que releerlo—, y esa asimetría es la que lo deja barato (R14).
//
// Tres estados porque hay tres cosas distintas que decir, y con un booleano dos se pisan: «no puedo
// aprobar esto» y «apruebo con algo que hay que corregir antes de entregar» caían las dos en el mismo
// `false`, así que la primera gastaba igual una vuelta de corrección sobre algo que la corrección no
// arregla. Y `blocking` separa lo que impide entregar de la mejora opinable, que hasta ahora mandaba a
// tocar código con la misma fuerza que un defecto.
const DECISION = {
  type: 'object', additionalProperties: false, required: ['verdict', 'concerns', 'consulted'],
  properties: {
    verdict: { type: 'string', enum: ['aprobado', 'con-condiciones', 'bloqueado'] },
    concerns: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['detail', 'blocking'],
      properties: { detail: { type: 'string' }, blocking: { type: 'boolean' } },
    } },
    consulted: { type: 'array', items: { type: 'string' } },
  },
}
// La crítica del plan tiene un destino que Review no tiene: la fase que sigue todavía puede cumplir lo que
// falta. Por eso su bloqueante dice además cuál de los dos es —`replan: true` si corregirlo cambia el plan y
// hay que volver a criticarlo, `false` si es una condición que cumple quien construye—. Sin el campo los dos
// eran `blocking: true`, y una condición de dos renombres paraba el recorrido como un plan sin salida
// (caso 248). Extiende el concern por la misma razón que `REVIEWED`.
const CRITIQUED = { ...DECISION,
  properties: { ...DECISION.properties,
    concerns: { ...DECISION.properties.concerns,
      items: { ...DECISION.properties.concerns.items,
        required: [...DECISION.properties.concerns.items.required, 'replan'],
        properties: { ...DECISION.properties.concerns.items.properties, replan: { type: 'boolean' } },
      } },
  },
}
// Qué superficie crítica toca una tarea `express`. Una sola cadena: la entrada de la lista tal cual, o vacía.
const CRITICAL = {
  type: 'object', additionalProperties: false, required: ['critical'],
  properties: { critical: { type: 'string' } },
}
// Lo mismo para las que el clasificador dejó manual en una pasada: puede marcar varias, y `context` no vuelve a
// ofrecer ninguna, así que es la única vez que el recorrido las ve (caso 380).
const CRITICAL_MANY = {
  type: 'object', additionalProperties: false, required: ['touched'],
  properties: { touched: { type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['slug', 'surface'], properties: { slug: { type: 'string' }, surface: { type: 'string' } } } } },
}
// Review nombra contra qué reglas revisó (caso 105): recibir las rutas no garantiza abrirlas, y esto es lo único
// que deja rastro de que se hizo. Critique no lo lleva porque no recibe la lista.
//
// Y `decision` es el tercer destino, el que R6 le da a lo que aparece y no le toca a este cargo: queda
// registrado con qué lo cierra y quién puede tomarlo. Las otras fases lo tienen —`ready-human`,
// `plan-human`, `verify-human`, y `open-decisions` en Build— y Review no, así que un revisor que
// encontraba una decisión elegía entre frenar la corrida o degradarla a propuesta con tope de tres.
// Elegía frenar, que de las dos es la correcta, y costaba la corrida entera sobre trabajo que estaba
// bien. Es la misma separación que `uncovered` hace en Verify, en el otro extremo del recorrido.
//
// Medido sobre un banco desechable el 2026-09-17, corridas `wf_99130468-2c4` y `wf_5dcc3828-a9f`: las dos
// terminaron en `review-failed` con la suite del producto en verde y los tres casos de la aceptación
// dando lo pedido, y las dos por un hallazgo que el propio revisor describió como una decisión que no le
// tocaba.
const REVIEWED = { ...DECISION, required: [...DECISION.required, 'rules', 'critical', 'callers'],
  properties: {
    ...DECISION.properties,
    rules: { type: 'array', items: { type: 'string' } },
    // Cuáles de los archivos del diff abrió, escritos igual que en la lista que recibe. Se cruza como conjunto y no
    // leyendo `consulted`, que es prosa libre: adivinar ahí qué se abrió fue lo que costó ocho revisiones en el 464.
    opened: { type: 'array', items: { type: 'string' } },
    // Qué superficie de las que la empresa declaró crítica toca el diff, o vacío. Viaja al hecho de
    // revisión, que llega a `done/`: es lo que dice después con qué rigor se miró la entrega (caso 205).
    critical: { type: 'string' },
    // Los llamadores de lo que el diff cambia, buscados por quien revisa y no copiados del plan (caso 652). Viajan al
    // hecho de revisión; vacío se anota como «sin declarar», que no es lo mismo que «ninguno».
    callers: { type: 'array', items: { type: 'string' } },
    // Extiende el concern de `DECISION` en vez de reescribirlo: copiado entero, un campo nuevo allá no
    // llegaría acá y ninguna prueba lo notaría.
    concerns: { ...DECISION.properties.concerns,
      items: { ...DECISION.properties.concerns.items,
        // `ref` y `verified` son del Review y no de Critique, que critica un plan sin diff que comprobar
        // (caso 206): de dónde sale cada hallazgo —una regla que rige o `criterio`—, y si el revisor
        // comprobó lo que afirma o lo supone.
        //
        // `proposes` separa, entre lo que no bloquea, lo que propone algo de la constancia de haber mirado
        // y encontrado bien. Sin el campo las dos iban al INBOX como propuestas: en una corrida real, dos de
        // las tres entradas eran «la revisión no encontró nada que corregir» (caso 262).
        //
        // `preExisting` dice de quién es el hallazgo (caso 653); qué hace el recorrido con eso está en `blockers`.
        required: [...DECISION.properties.concerns.items.required, 'ref', 'verified', 'proposes', 'preExisting'],
        // `fixable` es de la re-revisión: un bloqueante nuevo cuya corrección el revisor escribió entera compra
        // una corrección más en vez de parar (caso 343). Opcional y cerrado por defecto: sin el campo, para.
        properties: { ...DECISION.properties.concerns.items.properties, decision: { type: 'boolean' },
          ref: { type: 'string' }, verified: { type: 'boolean' }, proposes: { type: 'boolean' },
          fixable: { type: 'boolean' }, preExisting: { type: 'boolean' } },
      } },
  } }
// Lo que devuelve una corrección: qué notas de construcción dejó sin efecto, por su número, y cuáles agrega.
const AMENDED = {
  type: 'object', additionalProperties: false, required: ['dropped', 'added'],
  properties: {
    dropped: { type: 'array', items: { type: 'integer' } },
    added: { type: 'array', items: { type: 'string' } },
  },
}

// La re-revisión contesta por cada bloqueante que se mandó a corregir: sin esto `done/` registraba como corregido
// todo lo mandado, también lo que la segunda pasada no volvió a mirar (caso 484).
const REREVIEWED = { ...REVIEWED, required: [...REVIEWED.required, 'previous'],
  properties: { ...REVIEWED.properties,
    previous: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['id', 'fixed', 'evidence'],
      properties: { id: { type: 'string' }, fixed: { type: 'boolean' }, evidence: { type: 'string' } } } },
  } }
// Un exit code dice que el test corrió, no que pruebe lo que la tarea prometió: un test que asercia de
// menos —o que ni existe— sale verde igual, y el guard de verify tampoco lo ve porque también mira exit
// codes. Por eso `uncovered` se contrasta contra la aceptación leyendo el fuente, no la salida (R9).
const VERIFY = {
  type: 'object', additionalProperties: false, required: ['passed', 'commands', 'details', 'uncovered', 'covered'],
  properties: {
    passed: { type: 'boolean' }, details: { type: 'string' },
    // Tres causas que se leen igual en el resultado y piden cosas distintas: a una le falta trabajo que
    // el propio recorrido puede hacer, a otra le falta una decisión que no es suya, y la tercera no tiene
    // prueba posible porque su entregable no se ejecuta —un ADR, una política—. Sin separarlas, la corrida
    // frena por las tres, una persona resuelve lo que se resolvía solo y la tarea de decisión no cierra
    // nunca (caso 189). `reason` es lo que Done escribe en `tests: n/a — <razón>`.
    uncovered: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['criterion', 'cause'],
      properties: {
        criterion: { type: 'string' },
        cause: { type: 'string', enum: ['missing-test', 'ambiguous', 'no-surface'] },
        reason: { type: 'string' },
      },
    } },
    // El mapeo que Verify arma al contrastar y del que sale `tests: CN → prueba`. Sin viajar, Done lo
    // componía de memoria (hallazgo del 189). Viaja por partes y no como una frase: quien verifica sabe qué
    // archivo y qué prueba son, y escrito en prosa ese dato se pierde —después nadie puede distinguir el
    // nombre de la prueba de la aclaración que le sigue— (caso 331).
    covered: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['criterion', 'file', 'name'],
      properties: {
        criterion: { type: 'string' }, file: { type: 'string' }, name: { type: 'string' }, note: { type: 'string' },
      },
    } },
    commands: { type: 'array', items: { type: 'object', required: ['cmd', 'exitCode'], properties: {
      cmd: { type: 'string' }, exitCode: { type: 'integer' }, note: { type: 'string' },
      ranTests: { type: 'boolean' },
    } } },
    regressions: { type: 'array', items: { type: 'string' } },
    preExisting: { type: 'array', items: { type: 'string' } },
  },
}
const QA = {
  type: 'object', additionalProperties: false, required: ['passed', 'evidence'],
  properties: {
    passed: { type: 'boolean' }, evidence: { type: 'string' }, behavioral: { type: 'boolean' },
    bugs: { type: 'array', items: { type: 'string' } },
    // Lo que dio cada mutación que Build declaró sin correr. `red` es lo único que se decide con esto: una
    // que no se puso roja dice que la prueba no cuida lo que nombra (R29).
    mutations: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['detail', 'red'],
      properties: { detail: { type: 'string' }, red: { type: 'boolean' }, output: { type: 'string' } },
    } },
  },
}
// RED/GREEN sin registro es una intención: después nadie distingue el test que se vio fallar del que se
// escribió cuando el código ya andaba, y ese segundo no prueba su aserción, sólo que corre. Por eso
// `redFirst` trae el fallo literal de la corrida roja y no la afirmación de que la hubo (R14).
const BUILD = {
  type: 'object', additionalProperties: false,
  required: ['completed', 'summary', 'redFirst', 'discovered', 'closedTask'],
  properties: {
    completed: { type: 'boolean' }, summary: { type: 'string' }, closedTask: { type: 'boolean' },
    redFirst: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['test', 'failure'],
      properties: { id: { type: 'string' }, test: { type: 'string' }, failure: { type: 'string' } },
    } },
    blockers: { type: 'array', items: { type: 'string' } },
    // Estricto en el cómo, flexible en el qué: un `kind` por cada uno de los dos destinos que R6 le da a
    // lo que aparece y el plan no previó. Lo que agrega este recorrido es el enganche — el caso que esta
    // tarea puede fijar entra con la prueba que lo fija, y por eso su `test` tiene que estar en `redFirst`.
    discovered: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['kind', 'detail'],
      properties: {
        kind: { type: 'string', enum: ['edge', 'open', 'note', 'debt', 'mutation'] },
        detail: { type: 'string' }, test: { type: 'string' }, red: { type: 'string' },
      },
    } },
  },
}
const COMMIT = {
  type: 'object', additionalProperties: false, required: ['committed'],
  properties: {
    committed: { type: 'boolean' }, hash: { type: 'string' }, subject: { type: 'string' },
    // `live` lo contesta quien commiteó porque es el único que ve el remoto: la rama por defecto no es
    // siempre `main`, y el recorrido no corre git.
    branch: { type: 'string' }, live: { type: 'boolean' },
    // La raíz del repositorio del commit, con `git rev-parse --show-toplevel`: el servicio es un nombre de planning
    // y no una ruta, y la revisión del hito vuelve a ese commit después (caso 680).
    repo: { type: 'string' },
    leftovers: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' },
    needsApproval: { type: 'array', items: { type: 'string' } },
  },
}
// Lo que encontró el pedido `committed` (caso 753), con si el árbol estaba limpio: con algo sin commitear lo que falló
// es el commit, y entregar lo ya commiteado dejaría eso afuera.
const COMMITTED = { ...COMMIT, required: [...COMMIT.required, 'clean'],
  properties: { ...COMMIT.properties, clean: { type: 'boolean' } } }
// Acompaña a todo prompt que commitea. El guard que revisa un commit lee el índice antes de que el comando
// corra, así que `git add … && git commit` en una sola línea se frena siempre. Sin decirlo, el agente lo
// intentaba así, se frenaba y lo repetía en dos: pasó en cuatro de cinco corridas reales (caso 299).
const TWO_COMMANDS = ' Stageá en un comando y commiteá en otro aparte: juntos en la misma línea se frenan, '
  + 'porque el guard que revisa el commit lee el índice antes de que el comando corra.'
// Acompaña al commit de la tarea, el único cuyo mensaje escribe el agente. Un comando que escribía el archivo
// del mensaje y commiteaba se frenaba entero, y el reintento corría `git commit -F` sobre el archivo que había
// dejado la tarea anterior: dos commits salieron con su asunto y su `Task:` (caso 400). Con el id en el nombre,
// lo que quedó de otra tarea no se puede tomar por éste.
const MESSAGE_OF = (id) => ` Si escribís el mensaje en un archivo, hacelo con el nombre commit-${id}.txt y, antes `
  + `del commit, comprobá que su pie diga "Task: ${id}": un archivo de mensaje con otro nombre es de otra tarea.`
// Acompaña al prompt de Commit. El repo de un servicio queda en su rama viva después de cada merge, que es
// justo donde arranca la corrida siguiente: sin esto el commit caía ahí, sin PR ni CI (caso 251). Cortar la
// rama no pide permiso a nadie —es lo que la persona iba a hacer a mano—; commitear en la viva sí, y ese
// pedido es `runner.commitToLiveBranch`. Se corta acá y no antes de Build porque `git switch -c` se lleva
// el árbol sin commitear, así que alcanza con un solo lugar.
//
// En un árbol de tarea la rama ya está cortada: es `task/<slug>`, que es el nombre con que `check` sigue si
// un reclamo se mueve. Al commitear se renombra a la forma de siempre, y el árbol se saca: la rama queda,
// que es lo que se lleva a un PR, y la carpeta de la línea no acumula un árbol por tarea cerrada.
//
// El árbol de una línea es la excepción: su rama es la de la línea, que junta las tareas que lleva y se mergea
// entera, y el árbol sigue después de la tarea (caso 394).
//
// Y una rama por tarea. «Si no es viva, commiteá ahí» apilaba la tarea siguiente del mismo servicio sobre la
// rama de la anterior: en una corrida real dos tareas terminaron en una rama con el nombre de la primera, y
// hubo que abrirlas en un solo PR (caso 307). Una rama que la persona eligió y no es de ninguna tarea se
// respeta como antes.
// Qué ramas son vivas, como las cuenta `live-commit`: las de siempre más las que el proyecto declara en
// `runner.liveBranches` (caso 533).
const LIVE = () => [...new Set(['main', 'master', ...(contract.liveBranches || [])])].join(', ')
  + ' o la rama por defecto del remoto'
const BRANCHED = (slug, tree, earlier = []) => (tree && tree.line
  ? ` El repositorio es el árbol de la línea ${tree.line}, ${tree.path}, en la rama ${tree.branch}: commiteá ahí y `
    + 'en esa rama, sin cortar otra ni renombrarla. El árbol no se saca: es de la línea y sigue después de esta '
    + `tarea. El checkout principal de ${tree.repo} no se toca.`
  : tree
  ? ` El repositorio es el árbol de trabajo ${tree.path}, en la rama ${tree.branch}: commiteá ahí, y no en el `
    + `checkout compartido. Antes de commitear renombrá esa rama con \`git branch -m <tipo>/${slug}\`, donde `
    + 'tipo es el del Conventional Commit. Cuando el commit esté verificado y el árbol limpio, sacalo con '
    + `\`git -C ${tree.repo} worktree remove ${tree.path}\`: la rama queda.`
  : contract.commitToLiveBranch
  ? ' Commiteá en la rama en la que esté el repositorio.'
  : ` Antes de stagear mirá en qué rama está el repositorio. Si es una rama viva —${LIVE()}— no commitees ahí ni `
    + 'lo consultes: cortá una con `git switch -c <tipo>/' + slug
    + '`, donde tipo es el del Conventional Commit, que se lleva los cambios sin commitear; si esa rama ya '
    + 'existe, pasate a ella. Si el repositorio ya está en una rama que no es viva, commiteá en ésa, salvo que '
    + `sea la rama de otra tarea: ${earlier.length ? `las que esta corrida ya usó —${earlier.join(', ')}—, o ` : ''}`
    + `una cuyo nombre termine en el identificador de una tarea con entrada en ${P}/done/. Ahí cortá igual `
    + '`git switch -c <tipo>/' + slug + '`, desde donde está: cada tarea queda en su rama, y la de la otra no '
    + 'se toca.')
  + ' Reportá en branch la rama donde quedó el commit y en live si es una rama viva.'
// Acompaña al commit del estado de planning. La rama no es por tarea, como la del producto: es una sola que
// se acumula con un PR abierto, así que antes de cortar una se busca la que ya exista.
const PLANNING_BRANCH = () => (contract.commitToLiveBranch
  ? ' Commiteá en la rama en la que esté ese repositorio.'
  : ` Antes de stagear mirá en qué rama está. Si es una rama viva —${LIVE()}— no commitees ahí ni lo consultes: `
    + 'pasate a la rama de trabajo de planning que ya exista —la '
    + 'que ya lleva commits de estado de planning sin mergear— y si no hay ninguna cortá `work/planning`. '
    + 'Es una sola rama que se acumula, nunca una por tarea. Si ya está en una rama que no es viva, '
    + 'commiteá en ésa.' + LINE_INSTANCE())
  + ' Reportá en branch la rama donde quedó el commit y en live si es una rama viva.'
// En una línea la instancia es la misma que tiene abierta la sesión principal, y `line-scope` frena ahí todo checkout
// porque le cambia la rama a la otra (caso 423). Cortar `work/planning` desde la línea no tiene salida: lo commitea la
// sesión principal, y la corrida para diciéndolo (caso 450).
const LINE_INSTANCE = () => (planning && planning.line
  ? ` Esta corrida lleva la línea ${unquoted(planning.line)}: si el repositorio está en una rama viva no cambies de `
    + 'rama ni commitees —la rama de la instancia es de la sesión principal—, y devolvé committed en false.'
  : '')
// Dueño por defecto de cada fase. Es determinista: no hace falta preguntarle a un modelo quién
// revisa la arquitectura o quién decide si la evidencia de calidad alcanza.
const OWNERS = {
  ready: 'product-manager',
  plan: 'software-architect',
  review: 'software-architect',
  verify: 'qa-engineer',
  qa: 'qa-engineer',
  commit: 'release-manager',
}

// Clasificar decide dos cosas de una: cuántas perspectivas merece la tarea —el lane— y cuáles —el
// cast—. El criterio va escrito porque sin él la clasificación es intuición, y la intuición se
// infla hacia arriba: toda tarea termina pareciendo `full`, que es el carril que no hay que
// justificar. Lo que decide es la superficie del cambio, no su tamaño en líneas: un `if` en el
// chequeo de permisos es `full`, y un componente entero de presentación puede ser `directo`.
const CLASSIFY_RULES = 'Clasificás quién trabaja y cuánta ceremonia merece la tarea; no decidís qué ' +
  'se hace ni lo hacés. Lane: `manual` si la hace más barato la sesión que lanzó la corrida que el ' +
  'recorrido: toca un solo servicio, la aceptación ya nombra el cambio y cómo se comprueba —con la ' +
  'mutación que tiene que ponerse en rojo—, no deja un borde ni una decisión de diseño por tomar, no ' +
  'espera a otra tarea abierta y cabe en una hora de trabajo; esa tarea no corre, vuelve a la sesión ' +
  'con tu motivo en reason, y ante la duda no es `manual`, porque devuelta pierde toda revisión. ' +
  '`express` si la aceptación nombra un valor literal y el resultado no ' +
  'lo mira nadie —un typo, un umbral interno, un renombre—; `directo` si es igual de mecánico pero ' +
  'cambia una superficie que alguien ve; `lite` si es comportamiento nuevo ' +
  'dentro de un servicio con superficie conocida; `full` si cruza contratos entre servicios, datos, ' +
  'autenticación o permisos, o si la aceptación tiene un borde sin decidir. Cast: quien implementa ' +
  'según la plataforma del servicio, y los revisores que la superficie realmente justifica ' +
  '—seguridad si toca autenticación, permisos, criptografía o datos sensibles; privacidad si toca ' +
  'datos personales; sre si toca disponibilidad, límites o despliegue; ux si cambia una superficie ' +
  'que usa una persona; el de datos o modelos si los toca—. Sumar un cargo que no aporta es ruido ' +
  'que diluye la revisión. No inventes slugs: usá sólo los que devuelve el CLI.'

const CLASSIFICATION = {
  type: 'object', additionalProperties: false, required: ['classified'],
  properties: {
    classified: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['slug', 'lane', 'build'],
      properties: {
        slug: { type: 'string' },
        lane: { type: 'string', enum: ['manual', 'express', 'directo', 'lite', 'full'] },
        build: { type: 'string' }, review: { type: 'array', items: { type: 'string' } },
        reason: { type: 'string' },
      },
    } },
  },
}

const CONTRACT = {
  type: 'object', additionalProperties: false,
  required: ['project', 'workspaceRoots', 'maxTaskHours', 'commitPerTask', 'humanCheckpoint', 'contracts',
    'rootOk'],
  properties: {
    // `ROOT` viaja escrito en el workflow y lo completa el instalador. Nada comprobaba que esa raíz se
    // pudiera leer, y el recorrido gastaba Triage entero sobre archivos ausentes antes de parar más abajo
    // por otra causa, nombrando el planning en vez de la raíz de la que ese planning cuelga.
    //
    // Lo que rompía era que fuera relativa: abierta la sesión en otra carpeta, todo resolvía a
    // `<raíz>/<raíz>/…` y nada existía. Desde 0.89.0 es absoluta y ese modo de fallo se fue, pero el campo
    // sigue haciendo falta — una raíz absoluta se rompe si alguien mueve el proyecto sin reinstalar.
    //
    // Se pregunta acá porque acá ya se leen los cuatro archivos: cuesta un campo y ningún agente más.
    rootOk: { type: 'boolean' },
    project: { type: 'string' }, workspaceRoots: { type: 'array', minItems: 1, items: { type: 'string' } },
    // La puerta que el proyecto declara, si la declara. Viaja con la raíz porque es de la base de código
    // y no del runner: un monorepo tiene una por servicio, y uno solo tiene una sola.
    gates: { type: 'array', items: { type: 'string' } },
    maxTaskHours: { type: 'number' }, commitPerTask: { type: 'boolean' },
    commitToLiveBranch: { type: 'boolean' },
    liveBranches: { type: 'array', items: { type: 'string' } },
    humanCheckpoint: { type: 'boolean' }, milestoneReview: { type: 'boolean' }, contracts: { type: 'string' },
    boundaries: { type: 'array', items: { type: 'string' } },
    // Qué archivos de un runner quedaron atrás del motor instalado; por qué importa, donde se lee.
    staleAdapter: { type: 'array', items: { type: 'string' } },
    // Las líneas declaradas; por qué, donde se decide la de esta corrida.
    lines: { type: 'array', items: { type: 'string' } },
    // El Mapa real de `workspace.md`, si el proyecto lo escribió; por qué, en `SCOPE`.
    map: { type: 'string' },
    // Lo que una revisión no tiene que abrir aunque el diff lo toque —lockfiles, snapshots—, declarado por el
    // proyecto y no deducido (R27, caso 485).
    reviewExempt: { type: 'array', items: { type: 'string' } },
  },
}
// La lista de archivos de un diff, que devuelve un clerk; para qué, donde se pide. `ran` separa «no hay nada» de «no
// pude mirar»: sin él, un comando denegado volvía como una lista vacía y el cruce de Review no pedía nada (caso 552).
const DIFFED = {
  type: 'object', additionalProperties: false, required: ['ran', 'files'],
  properties: {
    ran: { type: 'boolean' }, why: { type: 'string' }, files: { type: 'array', items: { type: 'string' } },
  },
}
// Lo que la transcripción de quien revisó muestra leído, contra lo que declaró en `opened` (caso 549). Por ahora sólo
// se anota en el hecho: frenar por esto se decide con los números de las corridas reales.
const REVIEW_READ = {
  type: 'object', additionalProperties: false, required: ['found', 'unread'],
  properties: {
    found: { type: 'boolean' }, why: { type: 'string' }, unread: { type: 'array', items: { type: 'string' } },
    rules_unread: { type: 'array', items: { type: 'string' } },
  },
}
// El pedido de archivos del diff, igual para la foto de antes de Build y para lo que juzga Review: si los dos se
// pidieran distinto, la resta compararía listas escritas de dos formas.
const DIFF_FILES = (what, how) => `Listá ${what}. ${how}, con git -C <raíz del repositorio> y no con cd. Devolvé en `
  + 'files cada ruta relativa a la raíz de ese repositorio, una vez cada una, sin comillas: de un renombre, sólo la '
  + 'ruta nueva; un archivo borrado no va. ran es true sólo si el comando corrió y files es su salida; si no corrió '
  + '—denegado, error, repositorio que no está—, ran es false, files va vacío y en why va qué pasó. No abras ningún '
  + 'archivo ni corras otra cosa.'
// Un glob de `reviewExempt` a expresión: `**` cruza carpetas, `*` y `?` no. El recorrido no tiene `require`, así que
// `path.matchesGlob` no está a mano.
const globbed = (pattern) => new RegExp(`^${String(pattern).trim().replace(/\/$/, '/**')
  .replace(/[.+^${}()|[\]\\]/g, '\\$&')
  .replace(/\*\*\//g, '\u0000').replace(/\*\*/g, '\u0001').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')
  .replace(/\u0000/g, '(?:.*/)?').replace(/\u0001/g, '.*')}$`)
// Dos pasadas de Review como una: lo que encontró cada una, lo que abrió cada una y el veredicto más severo.
const SEVERITY = ['aprobado', 'con-condiciones', 'bloqueado']
const joined = (first, second) => ({ ...first,
  verdict: SEVERITY[Math.max(SEVERITY.indexOf(first.verdict), SEVERITY.indexOf(second.verdict))] || first.verdict,
  concerns: [...first.concerns, ...second.concerns],
  consulted: [...new Set([...first.consulted, ...second.consulted])],
  opened: [...new Set([...(first.opened || []), ...(second.opened || [])])],
  rules: [...new Set([...(first.rules || []), ...(second.rules || [])])],
  callers: [...new Set([...(first.callers || []), ...(second.callers || [])])],
  critical: first.critical || second.critical || '' })

// Lo que R8 permite: corregir el commit propio que no salió de la máquina, nunca otro ni lo publicado (caso 481).
const NO_REWRITE = 'Nunca push; un amend, sólo para corregir el commit que acabás de crear en esta fase.'
// Preámbulo invariante: no depende del proyecto y nunca obliga a leer un archivo.
const baseText = () => `Nunca inventes credenciales ni decisiones; registrá los bloqueos externos en ${HUMAN}, un ` +
  `archivo por bloqueo. Nunca ` +
  `ejecutes INBOX por tu cuenta. Nunca hagas push, deploy, force, amend de lo publicado ni git add -A. ` +
  `No edites la gobernanza del proceso, y no toques la contabilidad de planning salvo que este recorrido te lo ` +
  `pida explícitamente.`
let BASE = baseText()
// Lo que quien lanza la corrida le pide a la corrida: el texto de `args`, o su campo `note`. Hasta 0.100.0
// este recorrido no leía `args`, así que una instrucción dada ahí no llegaba a ninguna fase y nada lo decía
// (caso 252). Va a las tres fases que deciden cómo se hace el trabajo, y por debajo de la aceptación y de
// las reglas: es un pedido de quien opera, que no pasó por ninguna de sus compuertas.
//
// Y cuántas tareas, que es lo único de un pedido que el recorrido puede cumplir sin interpretarlo: `--max N`
// en el texto, o `max` si `args` es un objeto. «Sólo esta tarea» dicho con palabras lo entiende un agente y
// no este script, que seguía con la siguiente (caso 293).
const RAW = String((typeof args === 'string' ? args : (args || {}).note) || '')
const MAX_FLAG = /(?:^|\s)--max(?:=|\s+)(\d+)(?=\s|$)/
const LIMIT = Number((typeof args === 'object' && args && args.max) || (RAW.match(MAX_FLAG) || [])[1]) || 0
// La línea que lleva esta sesión (caso 394): `--line pagos` en el texto, `line` si `args` es un objeto, o el
// nombre solo —`/autobuild pagos`— cuando el contrato dice que es una línea declarada. Una palabra suelta que
// no lo es sigue siendo un pedido, como antes de que hubiera líneas. Sin línea la corrida es la principal.
const LINE_FLAG = /(?:^|\s)--line(?:=|\s+)([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/
const NAMED_LINE = String((typeof args === 'object' && args && args.line) || (RAW.match(LINE_FLAG) || [])[1] || '')
// El rol de esta sesión cuando la tarea la construye una y la revisa otra (caso 430): `--role build` o `--role review`
// en el texto, o `role` si `args` es un objeto. Sin rol, el recorrido entero. Qué corre cada uno lo dice el paso 12 de
// PROTOCOL.md. Un rol que no es ninguno de los dos para en vez de correr entero: con `--role reveiw` el programador se
// revisaba solo, que es justo lo que el rol existe para evitar.
const ROLE_FLAG = /(?:^|\s)--role(?:=|\s+)(\S+)(?=\s|$)/
const ROLE = String((typeof args === 'object' && args && args.role) || (RAW.match(ROLE_FLAG) || [])[1] || '')
// La tarea de otra persona que quien revisa toma en el árbol de tareas (caso 605): `--task <slug>` en el texto, o
// `task` si `args` es un objeto. Nombrada y no elegida, porque tomar cualquiera es decidir qué revisa una persona sin
// preguntarle; y sólo con `--role review`, que es lo único que se hace con una tarea ajena.
const TASK_FLAG = /(?:^|\s)--task(?:=|\s+)(\S+)(?=\s|$)/
const NAMED_TASK = String((typeof args === 'object' && args && args.task) || (RAW.match(TASK_FLAG) || [])[1] || '')
let ASKED = RAW.replace(MAX_FLAG, ' ').replace(LINE_FLAG, ' ').replace(ROLE_FLAG, ' ').replace(TASK_FLAG, ' ').trim()
const OPERATOR = () => (ASKED ? ` Quien lanzó esta corrida pidió, para todas sus tareas: «${ASKED}». Cumplilo `
  + 'en lo que le toque a esta fase. No reemplaza la aceptación ni las reglas: si las contradice mandan ellas, y '
  + 'lo decís.' : '')
// A quien critica el plan le llega como dato y no como pedido: en una corrida real la crítica encontró en el
// plan una decisión atribuida a «quien lanzó la corrida», no tuvo contra qué contrastarla y la dejó
// marcada como supuesto.
const OPERATOR_SAID = () => (ASKED ? ` Para que lo contrastes: quien lanzó esta corrida pidió «${ASKED}».` : '')
// A quien reclama el pedido le llega entero, porque es el único que puede declinar una tarea que la persona
// excluyó con palabras. Sin el pedido la instrucción de declinar no tenía contra qué decidir: una corrida real
// lanzada con «sólo esta tarea» reclamó la siguiente, la planificó y frenó en Build (caso 297).
//
// Y con cuántas tareas lleva cerradas la corrida, que sólo lo sabe este script. «Sólo la próxima tarea de la
// cola» describe siempre a la que toca reclamar: sin ese dato una corrida real cerró dos tareas y frenó en
// una tercera, 45 agentes para un pedido de una (caso 304).
const DECLINABLE = (closed) => (ASKED ? ` Quien lanzó esta corrida pidió: «${ASKED}». Esta corrida ya cerró `
  + `${closed.length} tarea(s)${closed.length ? ` —${closed.join(', ')}—` : ''}, y ésta sería la número `
  + `${closed.length + 1}. Si el pedido excluye esta tarea —pide parar antes, una cantidad que ya se cumplió, o `
  + 'que sea sólo otra—, no corras el comando: claimed=false, declined=true y en details la frase que lo pide. '
  + 'Si no dice qué tareas tomar ni cuántas, corré el comando.' : '')
// Acompaña a todo prompt con schema DECISION: el schema obliga a llenar `consulted`, y esto obliga a
// llenarlo con lo que se abrió en vez de con lo que se pensaba mirar.
const MANIFEST = ' Enumerá en consulted cada archivo, diff o comando que hayas abierto de verdad, con su ruta.'
// Acompaña a todo prompt con schema DECISION. Sin el criterio escrito los tres estados son tres nombres
// y el del medio se pierde primero; por qué son tres está donde se declaran.
const VERDICT = ' Cerrá con verdict=aprobado si no queda nada por corregir antes de entregar; ' +
  'verdict=con-condiciones si lo que falta se corrige dentro de este mismo cambio; y verdict=bloqueado ' +
  'si algo no se resuelve acá —el diseño no lo cubre, falta una decisión ajena, o la corrección excede el ' +
  'alcance—. Marcá blocking=true sólo en el hallazgo que impide entregar: el resto queda registrado y no ' +
  'manda a tocar código.'
// Acompaña a todo prompt con schema CRITIQUED.
const REPLANNED = ' En cada hallazgo con blocking=true, replan es true si corregirlo cambia el plan —su diseño, '
  + 'su alcance, sus pasos o cómo se prueba— y hay que volver a criticarlo; y false si el plan queda igual y '
  + 'alcanza con que quien construye lo cumpla al escribir —un nombre, un formato, una regla que aplicar—: ésa '
  + 'viaja como condición y la revisión comprueba que se cumplió. Ante la duda, true. En los demás, false.'
// Acompaña a todo prompt con schema REVIEWED. La aprobación que pide un guard queda fuera de las decisiones porque
// registrada por Review nombró una ruta que el guard no pidió, la de otro árbol (caso 448).
const RULED = ' En rules nombrá, por su ruta, cada una de las reglas que rigen contra la que revisaste'
  + ' el diff. Y marcá decision=true en el hallazgo que no te toca resolver a vos —una definición de'
  + ' producto, un contrato público, una autoridad que el cargo no tiene—: ése se registra para una'
  + ' persona y no manda a tocar código. La línea de .ops-approval que un guard va a pedir al commitear no es una'
  + ' decisión: la pide la parada del commit, con la ruta que da el guard. En cada hallazgo, ref es la regla que'
  + ' lo sostiene, con su ruta y su'
  + ' número —<ruta>#<número>— y una de las que rigen, o la palabra criterio si es juicio tuyo sin regla'
  + ' escrita; nunca presentes un criterio como regla. Y verified es true sólo si comprobaste lo que el hallazgo'
  + ' afirma —leíste el código que lo muestra, corriste el comando—; si lo suponés, false: un hallazgo sin'
  + ' comprobar no manda a corregir, se registra. Y en cada hallazgo con blocking=false, proposes es true si'
  + ' propone algo que alguien podría hacer —una mejora, una prueba que falta, una deuda— y false si sólo deja'
  + ' constancia de algo que miraste y está bien: ésa queda en el cierre de la tarea y no va al INBOX.'
  + ' Y marcá fixable=true sólo en el bloqueante comprobado cuya corrección escribiste entera en el'
  + ' hallazgo —qué cambiar y por qué—, de modo que quien corrige no tenga nada que decidir: en la'
  + ' re-revisión eso compra una corrección más en vez de parar. Y sólo si además comprobaste en el código'
  + ' que cada nombre, campo o valor que esa corrección usa existe y tiene valor en ese punto: quien corrige la'
  + ' aplica tal cual, sin rehacer tu análisis. Ante la duda, no lo marques.'
  + ' Y preExisting es true si lo que el hallazgo señala ya estaba antes de esta entrega y la entrega no lo'
  + ' empeoró —está fuera del diff, o en líneas que el diff no tocó—, y false si la entrega lo escribió o lo'
  + ' empeoró. Lo que ya estaba no manda a corregir: se registra como propuesta, salvo sobre una superficie crítica.'
  + ' En callers, los llamadores de lo que el diff cambia —una función, una ruta, un contrato— que encontraste'
  + ' buscando vos, cada uno con su archivo:línea. Si no hay, una sola entrada: «ninguno —» y qué buscaste.'
// También acompaña a todo prompt con schema REVIEWED, y es función porque las superficies se leen después.
const SURFACED = () => ((planning && (planning.surfaces || []).length)
  ? ` En critical poné la superficie de esta lista que el diff toca, tal cual, o vacío si no toca ninguna: `
    + `${JSON.stringify(planning.surfaces)}. Son las que la empresa declaró que no se pueden romper: un hallazgo `
    + 'de corrección o de seguridad sobre una de ellas bloquea, y por eso se comprueba antes de afirmarlo; '
    + 'sin comprobar no manda a corregir: frena la entrega y lo decide una persona.'
  : ' En critical poné la cadena vacía: la empresa no declaró superficies críticas.')
// Lo que hay que corregir antes de entregar. El resto de los hallazgos no desaparece: se registra.
// Una decisión no cuenta como bloqueante aunque venga marcada: su destino es la fila, no la corrección.
// Critique no la emite —no está en su esquema— así que para él `one.decision` es siempre `undefined`.
//
// Un hallazgo que el revisor no comprobó tampoco manda a corregir: es R14 —una hipótesis no sostiene una
// negativa— con mecanismo (caso 206). Se compara contra `false` y no por verdad porque Critique no
// declara el campo, y para él todo bloqueante sigue bloqueando; el esquema de Review lo exige.
//
// Y lo que ya estaba antes de la entrega tampoco (caso 653): mandarlo a corregir convertía cada tarea en una limpieza
// de lo que no tocó. Sobre una superficie crítica sí corrige: es lo que la empresa dijo que no se puede romper.
const inherited = (verdict, one) => one.preExisting === true && !verdict.critical
const fixes = (verdict) => verdict.concerns
  .filter((one) => one.blocking && !one.decision && one.verified !== false && !inherited(verdict, one))
const blockers = (verdict) => fixes(verdict).map(cite)
// Lo que la crítica del plan deja para después de aprobarlo, en sus dos clases. Se compara contra `false`
// igual que `verified` arriba: un bloqueante que no dice cuál es pide replan, que es el lado que frena.
const replans = (verdict) => verdict.concerns
  .filter((one) => one.blocking && one.replan !== false).map((one) => one.detail)
const carried = (verdict) => ({
  conditions: verdict.concerns.filter((one) => one.blocking && one.replan === false).map((one) => one.detail),
  noted: verdict.concerns.filter((one) => !one.blocking).map((one) => one.detail),
})
// Lo que la crítica objetó y qué hizo el plan con eso. Lo que pidió replan cambió el plan; lo demás quedó como
// condición o anotado. Sin ninguna objeción, dice sobre qué miró: «aprobado» a secas no se distingue de no mirar.
// Las objeciones se separan con « | », y un «;» dentro de una pasa a «,»: es el separador de los hechos del prompt de
// Done, y la línea viaja ahí sin comillas porque Done la copia tal cual: en JSON podría copiar también las comillas.
const unsplit = (items) => items.map((one) => String(one).replace(/\s*;\s*/g, ', ')).join(' | ')
const critiqueLine = (changed, { conditions, noted }, consulted) => [
  changed.length && `cambió el plan por: ${unsplit(changed)}`,
  conditions.length && `condiciones: ${unsplit(conditions)}`,
  noted.length && `anotó: ${unsplit(noted)}`,
].filter(Boolean).join(' · ') || `aprobado sin objeciones, sobre ${unsplit(consulted).replace(/ \| /g, ', ')}`
// El hallazgo con la regla que lo sostiene al lado: es lo que llega a quien corrige y a `done/`.
const cite = (one) => (one.ref ? `${one.detail} [${one.ref}]` : one.detail)
// Un `ref` que nombra una regla que no rige es una cita sin base. No se borra ni se corrige en silencio
// —R14: sigue viaje marcada—; pasa a criterio diciendo qué citó, y el hallazgo conserva su peso.
// La ruta se compara sin el `./` inicial y por sufijo, porque el revisor la escribe como la ve —con la raíz
// delante o sin ella— y marcar «no rige» una regla que sí rige sería afirmar algo falso en `done/`.
const governs = (ref) => {
  const file = ref.split('#')[0].replace(/^\.\//, '')
  return governing.some((rule) => file === rule || file.endsWith(`/${rule}`))
}
const grounded = (verdict) => {
  for (const one of verdict.concerns) {
    const ref = String(one.ref || '').trim()
    if (ref && !/^criterio\b/i.test(ref) && !governs(ref)) {
      one.ref = `criterio (citó ${ref}, que no rige)`
    }
  }
  return verdict
}
// Lo que una parada tiene que nombrar es todo lo que el revisor señaló, no sólo lo que manda a corregir:
// con `blockers` solo, un veredicto cuyo único hallazgo es una decisión paraba diciendo que nadie nombró
// ninguna condición. El motivo es lo único que queda para leer cuando la corrida terminó.
const named = (verdict) => verdict.concerns.filter((one) => one.blocking).map((one) => one.detail)
// El resultado de Build cuando no hubo nada que construir en esta corrida. Devuelve lo que de verdad
// pasó y nada más: `redFirst` y `discovered` van **vacíos** porque acá no hubo ningún rojo nuevo que
// mostrar ni ningún borde nuevo que fijar, y rellenarlos para que se parezca a una construcción sería
// fabricar la evidencia que este recorrido exige justamente para no tener que creerle a nadie.
//
// `completed: true` afirma que el plan no tiene pasos pendientes, que es lo que el WIP dice y lo único
// que se está usando. No afirma que lo construido esté bien: eso lo miran Review, Verify y QA sobre el
// diff real, que existe en disco venga de la corrida que venga.
const reusedBuild = (wip) => ({
  completed: true,
  closedTask: false,
  redFirst: [],
  discovered: [],
  summary: `sin construir en esta corrida: el WIP traía ${wip.complete} paso(s) tildado(s) y ninguno `
    + 'pendiente, así que lo que sigue revisa lo que ya estaba en disco',
})
// Atajo para reconocer un gate que corrió pruebas sin preguntarle a nadie. No alcanza solo y no
// pretende hacerlo: `mvn verify`, `gradle build`, `tox`, `bin/rails t` y cualquier `make` con nombre
// propio corren pruebas y no se parecen a esto, así que el que corrió el comando además lo declara en
// `ranTests` y vale cualquiera de los dos. Una lista de nombres siempre le va a faltar el siguiente;
// lo que no puede es frenar una corrida legítima por no conocerlo.
//
// El borde izquierdo va explícito en vez de `\b` porque `\b(?:` se lee igual que una llamada a `b()`
// y la comprobación de identificadores del paquete de pruebas la marca como función inexistente.
const RUNS_TESTS = /(?:^|[\s/:=-])(?:tests?|specs?|pytest|jest|vitest|mocha|rspec|phpunit|ci|check)\b/i
{{INCLUDE:shared/workflow-finish.js}}

// Por qué fases pasó esta corrida. Existe porque auditar una tarea no puede exigir leer este archivo:
// para saber si Review había corrido hubo que abrir el fuente y cruzarlo con los commits del día.
//
// Se envuelve `phase` en vez de anotar en sus quince llamadas: una que se olvidara de anotar dejaría
// un registro incompleto, que se lee igual que uno completo. Y se envuelve reasignando en vez de
// declarar, porque `phase` llega como parámetro del wrapper que arma el runner y redeclararlo con
// `const` es un SyntaxError; reasignar un parámetro sí es legal, y `announce` guarda el original.
const ran = []
const announce = phase
phase = (name) => { ran.push(name); announce(name) }

// El paso de oficina: correr un comando del CLI y devolver lo que imprimió. No decide nada, así que no
// necesita lo que carga un agente que sí trabaja. Medido sobre una instancia, la primera llamada de un agente
// del recorrido trae 73.159 tokens de entrada, y 40.782 son lo que la instancia importa; `cauce-clerk` —un
// agente propio con sólo Bash y sin las instrucciones del proyecto— arranca en unos 3.450 (caso 295). En una
// corrida real, nueve de veinticuatro agentes eran pasos así.
//
// Los guards corren igual: son de la sesión y no del tipo de agente, y se comprobó con éste.
//
// Por acá va sólo lo que no deja nada a criterio: un comando y su salida. Lo que redacta —una entrada, un
// commit— no, porque ahí rige lo que la empresa haya escrito, y este agente no lo carga. En 0.103.4 commiteó
// el estado de planning y el asunto salió en inglés donde la regla de la empresa pedía otro idioma (caso 302).
const clerk = (prompt, options = {}) => agent(prompt, { ...options, agentType: 'cauce-clerk' })
if (ROLE && !['build', 'review'].includes(ROLE)) {
  return stop('role-unknown', `--role ${ROLE} no es un rol: los que hay son build —construye, verifica, commitea `
    + 'y deja la tarea en phase: Review— y review —la juzga y la cierra o la devuelve—. Sin --role corre el recorrido '
    + 'entero.')
}
if (NAMED_TASK && (ROLE !== 'review' || !/^[a-z0-9][a-z0-9._-]*$/i.test(NAMED_TASK))) {
  return stop('task-unknown', `--task ${NAMED_TASK} ${ROLE === 'review' ? 'no es el slug de una tarea' : 'va con '
    + '--role review: nombra la tarea de otra persona que esta sesión revisa'}.`)
}
phase('Triage')
// El contrato se lee una sola vez por corrida y viaja como texto: ningún subagente relee AGENTS.md,
// workspace.md, ops.config.json ni PROTOCOL.md. `ops check` y el guard planning-drift siguen validando
// el resultado.
//
// Lo deriva `ops contract`, parseando esos cuatro archivos, y el paso sólo lo trae. Hasta 0.103.2 lo hacía un
// agente que los leía y los transcribía: el comando existía desde 0.91.0 y el cableado esperaba saber cuánto
// transcribía de verdad ese agente (caso 154). Medido sobre una instancia: los ocho campos de configuración
// salieron iguales, `contracts` igual salvo el `##` del título, y en `boundaries` el agente sumaba nueve
// frases del resto de `AGENTS.md` a los tres párrafos que enuncian los límites —2.079 bytes contra 732—. O sea
// que lo que viajaba a cada subagente era lo que alguien había elegido copiar. Y cuesta la décima parte.
const contract = await clerk(
  `Corré "node tools/ops.js contract ${ROOT} --json" desde ${ROOT} y copiá cada campo de su salida tal cual, ` +
  `sin resumir, reformular ni reordenar. Si el comando sale con un código distinto de 0, poné rootOk en ` +
  `false y el resto en sus valores vacíos, sin deducirlos de otra fuente ni abrir ningún archivo.`,
  { schema: CONTRACT, label: 'contract-digest' },
)
if (!contract) return stop('contract-unavailable', `no se pudo leer ${CONFIG} ni ${P}/PROTOCOL.md`)
// Falla acá y nombrando la raíz, que es lo que hace falta para arreglarlo: parar más abajo mandaba a
// revisar el planning, y el planning está bien — lo que no existe es la carpeta de la que cuelga.
if (!contract.rootOk) {
  return stop('root-unreadable', `${ROOT} no se pudo leer entero. Es la raíz absoluta que escribió `
    + `"automation install": comprobá que exista y, si moviste el proyecto de carpeta, reinstalá el adaptador.`)
}

// Después de `upgrade` hay que reinstalar el runner, y nada lo obligaba: `doctor` lo avisa como advertencia y
// la corrida anda igual, con el recorrido y los agentes de la versión anterior. Quien actualizó cree tener el
// arreglo y no lo tiene. Este script es justamente una de esas copias, así que el aviso llega con la versión
// siguiente a la que lo trae: una copia más vieja que ésta no sabe preguntar (caso 308).
// Los comandos que contestan por la sesión llevan su línea (ver `LINE_FLAG`): qué cola ve, con qué id reclama y
// dónde se construye.
const LINE = NAMED_LINE || ((contract.lines || []).includes(ASKED) ? ASKED : '')
if (LINE && LINE === ASKED) ASKED = ''
const ON_LINE = LINE ? ` --line ${LINE}` : ''
// El id de runner de la corrida, dictado con `--runner-id` en cada comando de `ops` desde que se conoce (caso 606).
// Cada agente corre en un shell propio y el `export` de `claim` no le llega a ninguno: sin el id, el comando lo
// deducía del `cd` que cada uno pusiera, y en sidecar la reserva propia se leía «desde otro runner». Bandera y no
// `CAUCE_RUNNER=` delante, porque un permiso `Bash(node:*)` no pasa esa asignación. Documentado y no verificado en una
// sesión: «An allow rule won't match past an assignment of any other variable» (code.claude.com/docs/en/permissions,
// leída 2026-11-28).
//
// Lo fija la primera lectura de planning, que ya resolvió la variable exportada y la línea (casos 394, 411 y 429), y
// la fija venga como venga: si llega vacía, la corrida sigue sin id. Esperar a una relectura que lo traiga dejaba
// fijarlo a una que pudo correr desde otra carpeta, que es el defecto que esto cierra. `null` es «todavía no se leyó».
//
// Sin id —esa primera lectura, o una que llegó vacía— se dicta de dónde deducirlo, `--runner-root` con la raíz: dos
// sesiones cuyo agente corrió la primera lectura desde carpetas distintas fijaban ids distintos (caso 608). Con el id
// fijado va sólo el id, que manda sobre la raíz: dictar las dos daría el mismo id y sólo agregaría una ruta más que
// validar.
let RUNNER = null
const shellArg = (value) => (/^[\w@%+=:,./-][\w@%+=:,./#-]*$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`)
const runnerFlag = () => (RUNNER ? ` --runner-id ${shellArg(RUNNER)}` : ` --runner-root ${shellArg(ROOT)}`)
// Cada `context` integra el árbol de tareas si la última vez fue hace más de este intervalo (caso 622, decisión 1):
// bajo autobuild, 10 minutos, y no en cada lectura de cada fase. Bandera y no variable, por lo mismo que `--runner-id`.
const SYNC_EVERY = ' --sync-every 10m'
// Un valor transcripto por un agente: el vacío a veces llega con sus comillas escritas (caso 083).
const unquoted = (value) => {
  let out = String(value || '').trim()
  while (out.length > 1 && QUOTES.includes(out[0]) && out[out.length - 1] === out[0]) out = out.slice(1, -1).trim()
  return out
}

const stale = (contract.staleAdapter || []).filter((file) => file.includes('.claude/'))
if (stale.length) {
  return stop('adapter-stale', `El motor se actualizó y el adaptador de Claude quedó en la versión anterior: `
    + `${stale.join(', ')}. Reinstalalo con "node tools/ops.js automation install . claude" desde ${ROOT} —o `
    + '"make install-claude"—, abrí una sesión nueva y volvé a lanzar.')
}

const bounds = contract.boundaries || []
const limits = bounds.length ? ` Límites del proyecto: ${bounds.join('; ')}.` : ''
// Las reglas que rigen el proyecto (caso 105). Las lista `context`, que se lee después del contrato, así que
// entran al preámbulo cuando esa lectura vuelve. Viajan las rutas y no el texto: el preámbulo se reenvía a cada
// subagente que toca código, y el texto de las reglas multiplicaría su tamaño por cada uno.
let governing = []
// `QA.md` no está entre las reglas que lista `effectiveRules` ni lo nombra el contrato del cargo, y el preámbulo
// le dice al subagente que no relea `PROTOCOL.md`, lo único que lo citaba: sin nombrarlo acá, no llegaba (caso 670).
// Por título y no por número: una instancia con un `QA.md` editado lo conserva al actualizar (caso 711), y ahí los
// números son otros pasos.
const QA_STEPS = ['Elegir el ambiente por donde entra el usuario', 'Saber qué datos se gastan',
  'Elegir el tipo de evidencia por el criterio', 'Ir por el camino real', 'Devolver lo que se tocó',
  'Escribir el veredicto', 'Contrastar contra la enumeración']
const QA_GUIDE = ` Antes de probar, leé ${P}/QA.md, si existe, y aplicá sus pasos ` +
  `${QA_STEPS.map((one) => `«${one}»`).join(', ')}. «Comprobar que el cambio está ahí» no aplica: se prueba sobre ` +
  'este árbol, que ya trae el cambio. No escribas en el WIP ni en el INBOX: lo que devolvés llega al cierre de la ' +
  'tarea, y de ahí lo lleva una persona. En evidence van, criterio por criterio, el tipo de evidencia, elegido antes ' +
  'de generarla —marcado [supuesto: …] si ninguna fila de su tabla encaja—, y el comando y la salida que lo prueba, ' +
  'sin recortar lo que el criterio afirma. Un criterio de esta aceptación que no se cumple hace fallar el QA aunque ' +
  'ya fallara antes del cambio. Otra cosa que falle igual sin el cambio va en evidence como preexistente y no hace ' +
  'fallar el QA; para saberlo se corre sin el cambio en una copia desechable, sin tocar donde está la entrega.'
// Alcance de escritura: para subagentes que tocan código o ejecutan gates del producto.
const SCOPE = () => `${BASE}\n\nProyecto ${contract.project}. workspaceRoots es el límite completo de escritura ` +
  `del producto: ${contract.workspaceRoots.join('; ')}.${limits} Este preámbulo ya trae el contrato; ` +
  `no vuelvas a leer ${ROOT}/AGENTS.md, ${ORG}/workspace.md, ${CONFIG} ni ${P}/PROTOCOL.md.` +
  (governing.length ? ` Las reglas que rigen este proyecto son éstas, relativas a ${ROOT}: ${governing.join(', ')}. ` +
    'Leé las que toquen tu fase antes de planificar, construir o revisar; donde una propia contradice a una del ' +
    'sistema, rige la propia.' : '') +
  // El Mapa real llega por acá o no llega (caso 409, en `workspaceMap`). Entrar por el mapa ahorra explorar el
  // repositorio para encontrar dónde va el cambio.
  (contract.map ? `\n\nDónde vive cada cosa, según el Mapa real del proyecto:\n${contract.map}` : '')
// Lo que una revisión declara haber abierto viene con la ruta de esta máquina, y `review` va textual a
// `done/`: no se le puede pedir a quien escribe que las acomode. Se les cambia el prefijo acá, a cada ruta
// que cuelga de una raíz del proyecto; lo demás —el motor, un temporal— queda como vino (caso 321).
//
// Angosto a propósito, porque el campo es lo que después se audita. Sólo sobre lo que se declaró abierto,
// nunca sobre lo que el revisor escribió en prosa: ahí una ruta puede ser justamente de lo que habla. Sólo
// una ruta entera —que empiece una palabra y termine en una barra o en el fin de un nombre—, para que otra
// carpeta que empieza igual, o una ruta que la contiene, no se toque. Y sólo con la raíz absoluta que escribe
// `automation install`: con una relativa no hay prefijo de máquina que sacar.
const resolved = (given) => (given.startsWith('/') ? given : `${ROOT}/${given}`).split('/')
  .reduce((out, part) => (part === '..' ? out.slice(0, -1) : part && part !== '.' ? [...out, part] : out), [])
  .join('/')
// De la más larga a la más corta, para que una raíz que contiene a otra no se lleve sus rutas. A igual largo
// va primero la que se declaró primero: planning, los servicios, y la instancia al final.
const homes = () => [[P, 'planning'], ...contract.workspaceRoots.filter((one) => one.includes(' → '))
  .map((one) => [`/${resolved(one.slice(one.lastIndexOf(' → ') + 3))}`, one.slice(0, one.lastIndexOf(' → '))]),
[ROOT, '']].filter(([from]) => from.length > 1).sort((a, b) => b[0].length - a[0].length)
const local = (text) => (ROOT.startsWith('/') ? homes().reduce((out, [from, to]) => out.replace(
  new RegExp(`(^|[\\s'"=(])${from.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')}(?:/|(?=$|[\\s'"):,;]))`, 'g'),
  (whole, lead) => `${lead}${whole.endsWith('/') ? to && `${to}/` : to || '.'}`), text) : text)
// Formatos de planning: sólo para subagentes que escriben roadmap, BACKLOG, WIP, DONE o gates.
const LEDGER = () => `${SCOPE()}\n\nContratos de planning, textuales de ${P}/PROTOCOL.md:\n${contract.contracts}`

// Un subagente puede morir —error terminal tras reintentos, o alguien que lo saltea— y entonces el
// runtime devuelve `null`. Sin comprobarlo, la primera propiedad que se le pide revienta el recorrido
// con un TypeError en la fase que sea, y lo que quedó a medias es una tarea con WIP escrito y código
// sin revisar. Cada llamada corta con su etapa puesta: «no contestó» no es lo mismo que «dijo que no»,
// y sólo la segunda significa que alguien juzgó algo.
//
// Y cada llamada lleva su `label`. Sin él el runtime muestra el arranque del prompt, que acá es el
// preámbulo compartido: en cinco corridas reales el journal repitió treinta veces la misma cadena
// —«Nunca inventes credenciales ni decisiones; registrá »— y un bucle de veintiocho agentes pidiendo
// la misma tarea se vio igual que trabajo. Al revés que `phase`, esto no se puede envolver: el nombre
// de la fase no alcanza —Critique planifica y critica, Review revisa y manda a corregir— y esa es
// justo la distinción que hace falta. Lo que evita el olvido es el arnés, que rechaza la llamada sin
// etiqueta en las cuatro suites del recorrido.
const read = (prompt, options = {}) => agent(`${BASE}\n\n${prompt}`, options)
const run = (prompt, options = {}) => agent(`${SCOPE()}\n\n${prompt}`, options)
const write = (prompt, options = {}) => agent(`${LEDGER()}\n\n${prompt}`, options)
// El paso de escritura: volcar en planning lo que el recorrido ya decidió —el plan aprobado en el WIP, la
// evidencia en `done/`, la compuerta del hito— y commitear ese estado. Lo corre `cauce-scribe`, un agente
// propio con pocas herramientas que **sí carga las instrucciones y las reglas del proyecto**: lo que redacta
// lo redacta como la empresa lo pide, y eso gana sobre lo que este recorrido dicte. En 0.103.4 no las cargaba,
// y lo que el agente de siempre hacía por tenerlas a la vista se fue sin que nadie lo notara (casos 301 y 302).
// Lo que juzga —Ready, Plan, Build, Review, Verify, QA— sigue con el agente de siempre.
const scribe = (prompt, options = {}) => write(prompt, { ...options, agentType: 'cauce-scribe' })
// Lo que el escriba cambia del asunto dictado sale de las reglas del proyecto, y al reescribirlo a veces se llevaba
// puesto el scope: en una corrida, dos de cinco commits de estado salieron sin él (caso 377). Viaja con todo pedido
// que dicta un `chore(planning)`, y no nombra qué puede cambiar la regla: eso es de la regla (caso 302).
const KEEP_SUBJECT = ' Si las reglas del proyecto cambian el asunto que te dicto, el scope `planning` y el slug se '
  + 'conservan tal cual, salvo que la regla fije otro scope.'
const scribeCommit = (prompt, options = {}) => run(`${prompt}${KEEP_SUBJECT}`,
  { ...options, agentType: 'cauce-scribe' })

// Las paradas que dejan una fila en HUMAN_ACTIONS delegan esa escritura a un agente, y esa fila es el
// único rastro de la parada: sin ella el recorrido informa un estado que el disco no tiene. Por eso se
// espera —lanzarla y volver en la línea siguiente la abandona— y por eso se mira si contestó (caso 087).
// Devuelve lo que hay que agregarle al detalle, vacío cuando la fila quedó como tiene que quedar.
//
// Contestar no alcanza: el agente que acaba de escribir el diagnóstico entero lo lee como ya resuelto, y
// en una corrida real escribió la fila `resuelta` y la firmó como «decidido por el dueño», desbloqueando
// la tarea sin que nadie decidiera nada (caso 180). Por eso cada pedido arranca diciendo que la fila nace
// pendiente, y cuando la fila es de la propia tarea se relee en `context`, que sólo lista las pendientes.
const HUMAN_ROW_STATE = 'La fila nace con estado `pendiente`, sin excepción: registrás el bloqueo, no lo '
  + 'resolvés —lo resuelve una persona—. No escribas una decisión ni se la atribuyas a nadie.'
// `task` es la clave con la que el motor bloquea, y quien escribe la fila imita las que ya hay: en una
// instancia con filas viejas de título largo, copia esa forma y la tarea se vuelve a ofrecer.
const HUMAN_ROW_KEY = (slug) => `En task va ${slug} solo, sin formato ni nada más: es la clave con la que el `
  + `motor bloquea la tarea. El archivo se llama ${slug}.md, o ${slug}-2.md si ése ya existe. El motivo, la `
  + 'épica y la decisión van en el cuerpo.'
const registerHuman = async (prompt, label, slug = '') => {
  const form = `${HUMAN_ROW_STATE} ${HUMAN_FORM}${slug ? ` ${HUMAN_ROW_KEY(slug)}` : ''}`
  if (!(await write(`${form}\n\n${prompt}`, { label }))) {
    return ` — la fila en ${HUMAN} no se pudo registrar: escribila a mano`
  }
  if (!slug) return ''
  const pending = async () => {
    const row = await clerk(
      `Corré "node tools/ops.js context ${P}${SYNC_EVERY}${ON_LINE}${runnerFlag()} ` +
      `--json" desde ${ROOT}. Copiá en tasks el campo task de cada `
      + 'fila de humanActions, entero y tal cual, sin recortarlo ni corregirlo; si no hay ninguna, tasks va '
      + 'vacío. Poné readOk en true sólo si el comando salió con código 0 y devolvió JSON. El comando es la '
      + 'fuente de verdad: no abras archivos de planning.',
      { schema: HUMAN_ROW, label: 'human-row' },
    )
    return row && row.readOk ? row.tasks || [] : null
  }
  let tasks = await pending()
  if (!tasks) return ` — no se pudo comprobar la fila de ${slug} en ${HUMAN}: revisala a mano`
  if (tasks.includes(slug)) return ''
  // La celda que empieza por el slug sin ser el slug solo: envuelto en formato, o seguido del motivo. Sólo
  // ésa se manda a corregir, porque corregir es reescribir una fila: la que nombra al slug más adelante, o
  // la de `T-1.1` cuando la tarea es `T-1`, es de otro, y pisarla sería peor que no corregir ninguna.
  const mentions = (cell) => {
    const bare = cell.replace(/^[`*«\s]+/, '')
    return bare.startsWith(slug) && /^(?:[`*»]|\s|:\s|$)/.test(bare.slice(slug.length))
  }
  const near = tasks.find(mentions)
  if (!near) {
    return ` — la fila de ${slug} en ${HUMAN} no quedó pendiente: la resuelve una persona, revisala a mano`
  }
  await write(`${HUMAN_ROW_STATE}\n\nLa fila de ${slug} en ${HUMAN} quedó con este task y así no bloquea `
    + `nada, porque el motor bloquea por el task exacto: ${near}. Dejá ${slug} solo en ese campo y pasá el `
    + 'resto al cuerpo. No toques ninguna otra fila ni ningún otro campo.',
  { label: `${label}-key` })
  tasks = await pending()
  if (!tasks) return ` — no se pudo comprobar la fila de ${slug} en ${HUMAN} después de corregirla: revisala a mano`
  if (tasks.includes(slug)) return ''
  return ` — la fila de ${slug} en ${HUMAN} no bloquea la tarea: su task quedó como «${near}» y `
    + `tiene que ser ${slug} solo. Corregila a mano`
}

// Una parada también escribe en planning —la fila, y antes el cargo que Classify anotó en la cola—, y sólo
// el cierre de una tarea lo commiteaba: la corrida que frenaba dejaba la instancia sucia (caso 279). Mismo
// interruptor y misma regla de ramas que el commit del cierre, y tampoco frena: la parada ya está dicha.
// Va después de soltar el reclamo cuando la parada lo suelta: commiteado antes, soltarlo volvía a ensuciar.
const commitBlocked = async (slug, subject = `block ${slug}`) => {
  if (!contract.commitPerTask) return
  const stated = await scribeCommit(
    `Commiteá el estado de planning que la parada de ${slug} dejó sin commitear en el repositorio que `
    + `contiene a ${P}: stageá por nombre sólo lo que cambió bajo ${P} —también lo que se borró—, nunca `
    + `archivos del producto, y creá un solo commit "chore(planning): ${subject}". ${NO_REWRITE}`
    + `${TWO_COMMANDS}${PLANNING_BRANCH()}`,
    { schema: COMMIT, label: 'planning-block' },
  )
  if (!stated || !stated.committed) {
    log(`el estado de planning de la parada de ${slug} quedó sin commitear: `
      + `${(stated && stated.reason) || 'sin respuesta'}`)
  }
}

// Toda parada con una tarea tomada commitea, no una lista de paradas. El 279 enumeró las cinco que registran
// una fila, y la primera corrida real que frenó por otra —`verify-hollow`— dejó sin commitear la fila, el
// reclamo y una propuesta (caso 289). Desde que la tarea se toma hay estado escrito, pare por lo que pare.
// `holding` es esa tarea; vuelve a vacío cuando el cierre la commitea.
let holding = ''
// La corrida terminó porque se le pidió, con el hito todavía abierto: no hay checkpoint de hito que escribir.
let cut = false
// Lo que el cierre de una tarea en una línea no pudo commitear (caso 450). Lo dice el final de la corrida, y también
// la parada que llegue antes, que si no lo taparía.
let stranded = ''
// Lo que Review dejó anotado y todavía no se escribió. Lo escribe cualquier parada, que si no lo perdía (caso 607), y
// antes de su commit, para que entre en él.
let unwritten = null
const halt = async (reason, detail = '', subject = '') => {
  if (unwritten) await unwritten()
  if (holding) await commitBlocked(holding, subject || undefined)
  return stop(reason, stranded ? `${detail} · ${stranded}` : detail,
    stranded ? { done: completed, count: completed.length } : {})
}

// Gate, mutex de WIP y selección de tarea salen de un comando determinista: AWAITING_REVIEW, BACKLOG,
// WIP y HUMAN_ACTIONS nunca entran al contexto de un modelo, y su tamaño deja de costar tokens.
const readContext = () => readPlanning().then((read) => {
  // En una sola línea: partido, cortaría cada comando que lo lleve.
  if (read && read.readOk && RUNNER === null) RUNNER = /[\r\n]/.test(unquoted(read.runner)) ? '' : unquoted(read.runner)
  if (read && read.writeTo) {
    HUMAN = humanWhere(read.writeTo)
    HUMAN_FORM = humanForm(read.writeTo, true)
    BASE = baseText()
  }
  return read
})
const readPlanning = () => clerk(
  `Corré "node tools/ops.js context ${P}${SYNC_EVERY}${ON_LINE}${runnerFlag()} --json" desde ${ROOT} ` +
  `y reportá sólo lo que imprimió. ` +
  // Sin nombrarlos, un agente los dedujo: con el WIP en phase: Review contestó `awaiting-review` sobre un comando que
  // había dicho `""`, y la corrida paró buscando un checkpoint que no existía (caso 430).
  `Copiá blocked y queued de sus campos, tal cual: no los deduzcas del WIP ni de su phase. Derivá hasTask ` +
  `de si task es null, wipActive de si wip es null, claimed del campo claimed, today, wipFile, runner, checkpoint y ` +
  `line de sus campos —line vacío si viene null—, rules del campo rules tal cual, wip con sus campos complete, ` +
  `pending y phase tal cual si viene —y ` +
  `omitilo entero si wip es null, sin inventar ceros—, y lane ` +
  `de task.tier; copiá slug, ` +
  `hito, service, home, acceptance, ` +
  `epic, cast, description, file, base y doneFile de task —home, base y doneFile vacíos si no vienen—, ` +
  `writeTo tal cual —vacío si no viene—, epicContext de epic.context —vacío si no hay épica—, ` +
  `reviewOf de review.owner —vacío si no viene—, waiting con slug, dep y owner de cada entrada, taken con slug, ` +
  `owner, milestone, away, machine y reserved `
  + `de cada entrada —milestone y machine vacíos y away y reserved false si no vienen—, strandedWip tal cual si viene `
  + `—omitilo si no—, manual, manualHeld e inbox tal `
  + `cual. surfaces sale de surfaces.declared, una entrada por fila con la forma "<surface> (<lives>)", y `
  + `surfacesPending de surfaces.pending. El comando es ` +
  `la fuente de ` +
  `verdad: no abras archivos de planning para completarlo. Poné readOk en true sólo si el comando salió ` +
  `con código 0 y devolvió JSON; si falló, readOk en false y el resto en sus valores vacíos, sin ` +
  `deducir el estado de ninguna otra fuente.`,
  { schema: CONTEXT, label: 'planning-context' },
)

let planning = await readContext()
// La línea es la de la carpeta donde corre y no cambia en la corrida: se toma acá porque la última lectura,
// con el hito ya terminado, es justo la que el cierre usa para escribir el checkpoint.
// Lo que no es un nombre de línea no se le dicta a quien escribe el checkpoint.
const runLine = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(unquoted((planning || {}).line)) ? unquoted(planning.line) : ''
if (!planning) return halt('context-unavailable', `no se pudo leer el estado de ${P}`)
// Que el agente conteste no significa que haya leído: el schema se completa igual con ceros. Parar acá
// cuesta una corrida; seguir sobre una lectura fallida escribe en el BACKLOG, y eso no se revierte solo.
if (!planning.readOk) {
  return halt('context-unavailable', `${P} no se pudo leer; revisá la ruta y el cwd`
    + (LINE ? `, y que ${LINE} sea una línea declarada: \`ops lines\` las lista` : ''))
}
// La fecha de la primera lectura, para lo que se escribe después de la última: la relectura que cierra la
// cola puede volver sin `today`, y una fila fechada `undefined` no se puede leer (caso 214).
const startedOn = planning.today
// `blocked` se lee por su valor y no por su verdad. Como verdad, **cualquier** cadena no vacía frenaba la
// corrida con el mismo motivo, y eso mentía dos veces: con `blocked-on-human` —la cola trabada por
// acciones humanas, que es otra cosa— mandaba a mirar un gate que no existe, y eso no era intermitente;
// y con la cadena `""` que a veces llega del transcriptor, frenaba sin que hubiera nada que resolver.
//
// El vacío se normaliza antes porque sus formas equivocadas no son ambiguas: dos comillas o unos espacios
// no son ningún bloqueo legítimo. Lo que no se reconoce **no se adivina**: para diciendo que el contexto
// llegó fuera del vocabulario, que es lo que esta familia de casos —056, 074, 075— pide para lo que no se
// pudo determinar.
let blocker = String(planning.blocked || '').trim()
while (blocker.length > 1 && QUOTES.includes(blocker[0]) && blocker[blocker.length - 1] === blocker[0]) {
  blocker = blocker.slice(1, -1).trim()
}
if (blocker === 'awaiting-review') {
  const held = String(planning.checkpoint || '').trim()
  return halt('awaiting-review', `${held ? `${P}/${held}` : GATE} tiene un checkpoint humano sin resolver`)
}
if (blocker === 'blocked-on-human') {
  return halt('blocked-on-human', `toda la cola espera una acción humana. "node tools/ops.js human ${P}" las lista`
    + `${(planning.blockedTasks || []).length ? `, sobre ${planning.blockedTasks.join(', ')}` : ''}`)
}
if (blocker) return halt('context-unavailable', `${P} contestó blocked=${JSON.stringify(planning.blocked)}, `
  + 'que no es del vocabulario. No se sabe si hay bloqueo, así que no se sigue como si no lo hubiera.')
governing = planning.rules || []

let currentMilestone = planning.wipActive ? planning.hito : ''
const completed = []
// Lo que contestó quien cerró cada tarea, por si su entrada no aparece.
const closers = new Map()
const commitsOf = []
const unlisted = []
// Las ramas donde esta corrida ya commiteó una tarea: la siguiente no se apila ahí (caso 307).
const usedBranches = []
// Tope de tareas por corrida. No protege de un hito grande —cincuenta tareas en un hito es un problema
// de planificación, no de ejecución— sino de un ciclo: una tarea que vuelve a quedar elegible corre
// para siempre. Se corta con motivo porque agotarlo en silencio se lee igual que haber terminado.
const MAX_TASKS = 50
let rounds = 0
// Lo dicen las dos vueltas que cambian de tarea a mitad de corrida —la carrera perdida y la partición—,
// que no son errores y por eso no salen por `stop`.
const nextUp = (state) => (state.hasTask ? state.slug : '(nada más en cola)')
// Tareas que ya pasaron por el clasificador en esta corrida. Sin esto, una que vuelve sin lane
// —porque la escritura falló o el modelo la salteó— se reclasifica en cada vuelta del bucle.
const classified = new Set()
// Las que el clasificador devolvió a la sesión en esta corrida, con su motivo: van en el resultado (caso 380).
const handedBack = new Map()
// Lo que contestó `ops review-take` sobre la tarea de `--task`: con él, la revisión es de otra máquina (caso 605).
let crossed = null

while (rounds++ < MAX_TASKS) {
  phase('Pick')
  // Una tarea manual reclamada por este runner, o en su WIP, la está haciendo la sesión: el reclamo siguiente
  // se negaría con «este runner ya tiene …», y un WIP sobre ella la haría construir por agentes en el carril
  // completo, sin reparto. No se suelta sola: soltarla le quitaría la tarea a quien la está haciendo.
  const sessionHolds = [...new Set([...(planning.manualHeld || []),
    ...(planning.hasTask && planning.lane === 'manual' ? [planning.slug] : [])])]
  // Quien revisa toma la tarea que quien construyó dejó en `phase: Review`, y sólo ésa (caso 430): reclamar otra de la
  // cola sería construirla, que no es su rol. Una vez cerrada, la corrida termina.
  // Y quien construye no retoma lo que ya entregó: Build se saltearía por los pasos tildados y el commit no tendría
  // nada que grabar. Es de quien revisa hasta que la devuelva.
  // Sin rol tampoco: la retomaría como una reanudación y revisaría un árbol limpio, sin el commit de quien la
  // construyó.
  if (ROLE !== 'review' && planning.wipActive && /^review$/i.test(unquoted((planning.wip || {}).phase))) {
    return halt('review-pending', `${planning.slug} ya está entregada, con el WIP en phase: Review: la revisa otra `
      + `sesión con /autobuild${LINE ? ` ${LINE}` : ''} --role review${planning.reviewOf
        ? ` --task ${planning.slug}` : ''}.`)
  }
  if (ROLE === 'review') {
    // Una revisión cierra una sola tarea, y el checkpoint frenaría a `ops work` después de cada una (caso 754). La
    // tarea que ofrece la cola no alcanza para saber si el hito terminó: deja afuera las que esperan una dependencia y
    // las reservadas por otro. Las manuales no cuentan, como sin rol: las cierra la sesión y ninguna revisión
    // llegaría a escribirlo. Si no se puede leer, se escribe: uno de más frena, uno de menos no revisa.
    if (completed.length) {
      const left = currentMilestone && contract.humanCheckpoint && !crossed
        ? await clerk(`Corré "node tools/ops.js context ${P}${SYNC_EVERY}${ON_LINE}`
          + `${runnerFlag()} --hito ${shellArg(currentMilestone)} --json" desde ${ROOT}. Si sale diciendo que el hito `
          + 'no existe, readOk=true, queued=0 y manual=0. Si imprime el JSON con su campo milestoneSkipped vacío, '
          + 'readOk=true, queued de su campo queued tal cual y manual con cuántos slugs trae su campo manual. Si '
          + 'milestoneSkipped no viene vacío, o falla por otra cosa, readOk=false.',
        { schema: MILESTONE_LEFT, label: 'milestone-left' }) : null
      cut = Boolean(left && left.readOk && left.queued > left.manual)
      break
    }
    // Un WIP que dejó `review-take` es la revisión de una tarea ajena, y sin --task no se toma nada ajeno (decisión 1
    // del caso): seguir por el camino de una sola máquina la cerraba sin --reviewer y devolvía escribiendo el WIP.
    if (!NAMED_TASK && unquoted(planning.reviewOf)) {
      return halt('review-not-ready', `${P}/${planning.wipFile} es la revisión de ${planning.slug} de `
        + `${unquoted(planning.reviewOf)}, traída de otra máquina: se retoma nombrándola, con `
        + `/autobuild${LINE ? ` ${LINE}` : ''} --role review --task ${planning.slug}.`)
    }
    // La tarea que otra persona publicó en Review la trae el comando, y lo que contesta es lo que se revisa: la rama
    // de su reserva, traída de origin, y el árbol suelto en ese commit (caso 605). Se corre en cada corrida, no sólo
    // la primera: si quien construyó empujó una corrección, lo que se revisa es lo nuevo.
    if (NAMED_TASK && !crossed) {
      phase('Take')
      crossed = await clerk(`Corré "node tools/ops.js review-take ${P} ${NAMED_TASK}${ON_LINE}${runnerFlag()} --json" `
        + `desde ${ROOT} y reportá sólo lo que imprimió: ok=true con exit 0, y slug, owner, branch, pr, commit, repo, `
        + 'path y work de sus campos. Si sale con otro código, ok=false y en details su mensaje tal cual. No escribas '
        + 'ni traigas nada vos: lo hace el comando.', { schema: REVIEW_TAKEN, label: `review-take:${NAMED_TASK}` })
      if (!crossed || !crossed.ok || !crossed.commit || !crossed.path || !crossed.work) {
        return halt('review-not-ready', `${NAMED_TASK}: ${(crossed && crossed.details) || 'ops review-take no '
          + 'devolvió resultado'}`)
      }
      planning = await readContext()
      if (!planning || !planning.readOk) return halt('context-unavailable', `no se pudo releer el estado de ${P}`)
      if (planning.slug !== NAMED_TASK) {
        return halt('review-not-ready', `ops review-take dejó ${NAMED_TASK} en ${P}/${planning.wipFile}, y context `
          + `devuelve ${planning.slug || 'ninguna tarea'}`)
      }
    }
    // El plan propio sobre un hito que se trabaja desde otra máquina no se revisa desde ésta (caso 620).
    if (planning.strandedWip && planning.strandedWip.file) {
      return halt('review-not-ready', `${P}/${planning.strandedWip.file} apunta a ${planning.strandedWip.task}, del `
        + `hito ${planning.strandedWip.milestone}, que se trabaja desde ${planning.strandedWip.machine
          ? `la máquina ${planning.strandedWip.machine}` : 'una máquina que el reclamo no dice'}: o se pasa el hito `
        + `a ésta con "ops claim <planning> ${planning.strandedWip.milestone} --here", o una persona escribe `
        + 'status: IDLE en ese plan.')
    }
    if (!planning.wipActive || !/^review$/i.test(unquoted((planning.wip || {}).phase))) {
      return halt('review-not-ready', `esta sesión no tiene una tarea en phase: Review en `
        + `${P}/${planning.wipFile || 'wip/'}: la deja ahí quien construye, con `
        + `/autobuild${LINE ? ` ${LINE}` : ''} --role build. Quien revisa usa el mismo id que quien construyó: `
        + `dentro de una línea, la misma línea; con ids propios, el de quien construyó, que lista "ops runners ${P}".`
        // En el árbol, la que construyó otra persona no está en el WIP de nadie de esta máquina: se nombra.
        + (planning.writeTo ? ` En el árbol de tareas, la que otra persona pasó a Review se nombra: `
          + `/autobuild${LINE ? ` ${LINE}` : ''} --role review --task <tarea>.` : ''))
    }
  }
  if (sessionHolds.length) {
    return halt('manual-held', `${sessionHolds.join(', ')} es manual y este runner la tiene tomada: la hace la `
      + 'sesión. Terminala y cerrala en done/, o soltala con "ops release", y volvé a lanzar la corrida.')
  }
  // Sin tarea y con la cola vacía, la corrida termina. **No expande la próxima épica**, y eso no es una
  // limitación sino la regla: el roadmap llama `open` a «candidata editable que aún no fue promovida al
  // backlog», así que pegarla en la cola es promoverla — y BR-OPS-002 deja una propuesta fuera de la cola
  // hasta que la apruebe una persona. El prompt que hacía esto pedía «la próxima épica abierta y
  // aprobada», y «aprobada» no correspondía a ningún dato: una épica declara `epic`, `title`, `status` y
  // `service`, y ninguno registra una aprobación.
  //
  // `context` nombra la que sigue, igual que nombra una recurrencia vencida y por el mismo motivo: la
  // máquina calcula y la persona encola.
  // Una cola con trabajo y sin tarea disponible no es una cola terminada. Romper el bucle igual deja la
  // corrida informando que no había nada que hacer sobre una cola que sí tiene tareas —reclamadas por otro
  // runner, o esperando una dependencia—, que es la forma del caso 075: una respuesta vacía que se lee
  // como un hecho del dominio. El dato ya venía: `queued` cuenta la cola entera, y `context` además la
  // nombra con su dueño en la línea TAKEN.
  //
  // Se paga sobre todo después de una parada que espera a una persona: ahí el reclamo se queda puesto a
  // propósito —quien paró va a volver, y `claim` le es idempotente—, así que cuando la persona contesta es
  // un runner distinto el que pregunta y el que se va sin nada.
  // Lo que la cola tiene para la sesión no cuenta (caso 380).
  if (!planning.hasTask && planning.queued > (planning.manual || []).length) {
    const onSession = (planning.waiting || []).filter((one) => (planning.manual || []).includes(one.dep))
    const taken = planning.taken || []
    const held = [...new Set(taken.filter((one) => one.milestone).map((one) => `${one.milestone}\t${one.owner}`))]
      .map((key) => {
        const [milestone, owner] = key.split('\t')
        const of = taken.filter((one) => one.milestone === milestone)
        return { milestone, owner, slugs: of.map((one) => one.slug), away: of.some((one) => one.away),
          machine: (of.find((one) => one.machine) || {}).machine || '',
          reserved: of.filter((one) => one.reserved).map((one) => one.slug) }
      })
    // El hito de otra persona lo suelta ella: mandar a `ops release` desde acá contestaba «no está tomada». El mío
    // desde otra máquina lo pasa una persona con `--here`, que sabe si allá sigue corriendo algo (caso 602).
    const foreign = held.map((one) => `${one.slugs.join(' y ')} ${one.slugs.length > 1 ? 'son' : 'es'} del hito `
      + `${one.milestone}, ${one.away ? `que tenés reclamado desde ${one.machine ? `la máquina ${one.machine}`
        : 'una máquina que el reclamo no dice'}: si se trabaja desde ésta, lo pasa una persona con "ops claim `
        + `<planning> ${one.milestone} --here"; esta corrida no lo mueve.`
        + (one.reserved.length ? ` Tu reserva de ${one.reserved.join(' y ')} `
          + `quedó en esta máquina: si no, soltala con "ops release <planning> ${one.reserved[0]}".` : '')
        : `que tiene ${one.owner}: lo suelta quien lo reclamó, no esta corrida.`}`)
      .join(' ')
    const loose = taken.length > held.reduce((total, one) => total + one.slugs.length, 0)
    const lost = planning.strandedWip && planning.strandedWip.file ? ` ${P}/${planning.strandedWip.file} apunta a `
      + `${planning.strandedWip.task}, del hito ${planning.strandedWip.milestone}: o se pasa el hito a ésta, o una `
      + 'persona escribe status: IDLE en ese plan para tomar otra tarea.' : ''
    return halt('queue-unavailable', `la cola tiene ${planning.queued} tarea(s) y ninguna disponible para `
      + `este runner.${foreign ? ` ${foreign}` : ''}${lost}`
      + (loose || !held.length ? ' Mirá la línea TAKEN de "ops context": lo reclamado por otro se suelta con '
        + '"ops release" o se retoma desde el runner que lo tiene; lo que espera una dependencia, no.' : '')
      + (onSession.length ? ` ${onSession.map((one) => `${one.slug} espera a ${one.dep}`).join(', ')}, que hace `
        + 'la sesión a mano.' : ''))
  }
  if (!planning.hasTask || (currentMilestone && planning.hito !== currentMilestone)) break
  if (LIMIT && completed.length >= LIMIT) {
    log(`La corrida cerró las ${LIMIT} tarea(s) que se le pidieron: sigue ${nextUp(planning)}, sin tomarla`)
    cut = true
    break
  }
  // Las decisiones que la línea ya tomó, dichas como lo que son. Sin ese rótulo se leen como contexto
  // opinable y el que planifica las re-decide igual, que es el defecto entero: la crítica abre el
  // BACKLOG por su cuenta y bloquea el plan citando la línea palabra por palabra (caso 177).
  const DECIDED = () => (task.description
    ? ` Lo que la línea de la tarea ya decidió, y no se re-decide acá: ${task.description}`
    : '')
  // Sobrevive al bloque del plan porque Build vive afuera —y porque una corrida que reanuda desde un WIP
  // no tiene plan en memoria—. Sin esto la estrategia no era que se descartara: es que no estaba en
  // alcance, que es la forma que ninguna prueba de la fase ve.
  let testStrategy = ''
  // Lo que la crítica aprobó con condiciones y lo que anotó sin bloquear: salen de Critique y los leen WIP,
  // Build y Review. Hasta 0.100.0 no pasaban de la crítica (caso 249).
  let approved = { conditions: [], noted: [] }
  // Y la crítica en una línea, que va al WIP y a `critique:` de `done/` (caso 433). Vacía si no corrió acá.
  let critiqued = ''
  // Lo que la crítica cambió del plan, que Review comprueba sobre el diff igual que las condiciones (caso 436).
  let critiqueChanges = []
  const task = {
    id: planning.slug, hito: planning.hito, service: planning.service, home: planning.home || '',
    acceptance: planning.acceptance, epic: planning.epic, epicContext: planning.epicContext || '',
    description: planning.description || '',
  }
  // Reservar antes de construir, y antes de fijar el hito de la corrida. Sin esto dos corridas en
  // paralelo trabajan la misma tarea: `context` sólo puede saltear lo que alguien ya reclamó, y el
  // primero en preguntar todavía no reclamó nada. La ventana entre preguntar y reservar existe igual, y
  // por eso perder la carrera no es un error: se relee y se sigue con la que quedó libre.
  if (!planning.claimed && !planning.wipActive) {
    phase('Claim')
    const claim = await clerk(
      `Corré "node tools/ops.js claim ${P} ${task.id}${ON_LINE}${runnerFlag()}" ` +
      `desde ${ROOT}. No escribas ningún archivo vos: lo ` +
      `escribe el comando. claimed=true sólo con exit 0; si falla porque la tomó otro, claimed=false y ` +
      `copiá el mensaje en details.${DECLINABLE(completed)}`,
      { schema: CLAIM, label: `claim:${task.id}` },
    )
    // No es una falla ni una carrera perdida: la corrida termina como cuando se queda sin tareas.
    if (claim && claim.declined) {
      log(`${task.id} no se tomó, a pedido de quien lanzó la corrida: ${claim.details || '(sin detalle)'}`)
      cut = true
      break
    }
    if (!claim || !claim.claimed) {
      planning = await readContext()
      if (!planning) return halt('context-unavailable', `no se pudo releer el estado de ${P}`)
      // Perder la carrera es legítimo y se ve en que la cola pasa a ofrecer **otra** tarea: quien la
      // tomó ya la reclamó, así que `context` la saltea. Que vuelva a ofrecer la misma significa lo
      // contrario — que nadie la tiene y el reclamo falló por su cuenta—, y eso no mejora repitiendo.
      //
      // Reintentar igual costó 28 de los 50 agentes de una corrida real, trece sobre un slug y quince
      // sobre otro, sin construir nada y sin que nada lo dijera: el único tope es `MAX_TASKS`, así que
      // el presupuesto de reintentos **es** el de tareas y una tarea irreclamable se lleva la corrida
      // (caso 071).
      //
      // La parada nombra las dos cosas que hacen falta para saber cuál de los dos defectos fue: el slug
      // que `context` entregó y lo que el reclamo contestó. Si el mensaje dice que ese slug no está en
      // BACKLOG, los dos comandos discrepan sobre la misma cola; si dice otra cosa, el comando se compuso
      // distinto del que se pidió.
      if (planning.hasTask && planning.slug === task.id && !planning.claimed) {
        return halt('claim-stuck', `${task.id} sigue siendo la próxima tarea y no se pudo reclamar. `
          + `context la ofrece y claim la rechaza, así que repetir no cambia nada. `
          + `El reclamo contestó: ${(claim && claim.details) || '(sin detalle)'}`)
      }
      // Con qué sigue, que es lo que cambia respecto de lo que esperaba quien autorizó la corrida: se
      // pidió un hito y se va a construir otra tarea de ese hito. Sin decirlo, el cambio sólo aparece al
      // final, en un cierre que nombra algo que nadie mandó a hacer.
      log(`${task.id} la tomó otro: la corrida sigue con ${nextUp(planning)}`)
      continue
    }
  }
  // El hito de la corrida lo fija la primera tarea que se construye: una devuelta a la sesión no lo fija.
  const milestoneBefore = currentMilestone
  currentMilestone = task.hito
  holding = task.id

  // Ver la tarea y, si no está clasificada, clasificarla antes de ejecutarla. Se hace una vez por
  // tarea y se escribe en su línea, así que la decisión sobrevive a la corrida y la puede corregir
  // una persona antes de que se ejecute nada — al revés que la fase Cast, que la tomaba en caliente,
  // costaba una llamada por tarea y la tiraba al terminar. Clasifica el hito entero de una sola
  // llamada: lo que cuesta una vez no debería costar una vez por tarea.
  //
  // Un WIP activo no se reclasifica: la tarea ya está en vuelo con las fases que le tocaron, y
  // cambiárselas a mitad de camino la deja con un plan aprobado bajo otro carril.
  const unclassified = !planning.lane || !planning.cast.build
  if (unclassified && !planning.wipActive && !classified.has(task.id)) {
    phase('Classify')
    classified.add(task.id)
    const classification = await write(
      `${CLASSIFY_RULES}${(planning.surfaces || []).length ? ` Una tarea que toca alguna de estas superficies, que la `
        + `empresa declaró que no se pueden romper, nunca va por manual ni por express: `
        + `${JSON.stringify(planning.surfaces)}.` : ''}`
        + `\n\nRun "node tools/ops.js agents list ${ROOT} --json" and choose only from the slugs ` +
      `it lists.\nClasificá en ${queueFile()} todas las tareas en cola que no declaren lane, o que no declaren ` +
      `cast salvo las [manual], que no se tocan, ` +
      `empezando por ${task.id} en ${task.service} —aceptación: ${task.acceptance}—. El lane va entre ` +
      `corchetes después del slug y el reparto al final de la línea, con la forma ` +
      `"(cast: quien-entrega → quien-revisa, otro)"; una tarea full lleva además qué cruza, una de estas cinco ` +
      `"(superficie: contrato|datos|autenticación|permisos|borde)"; una tarea manual no lleva reparto, ` +
      `porque no la toma ` +
      `ningún cargo. No toques nada más de la línea, ni el orden del hito, ` +
      `ni las tareas que ya declaran las dos cosas. Reportá lo que escribiste.`,
      { schema: CLASSIFICATION, label: 'classify' },
    )
    if (classification && classification.classified.length) {
      log(`Clasificadas: ${classification.classified
        .map((one) => `${one.slug} [${one.lane}] ${one.build}`).join(' · ')}`)
      planning = await readContext()
      if (!planning) return halt('context-unavailable', `no se pudo releer el estado de ${P}`)
      // Lo que decide es la cola, no el reporte: devuelta es la que quedó escrita `[manual]`, con el motivo que
      // el clasificador haya dado aunque haya reportado otro carril. La que el reporte dice manual y la línea no
      // corre como cualquier otra.
      const fresh = classification.classified.filter((one) => (planning.manual || []).includes(one.slug))
      for (const one of fresh) handedBack.set(one.slug, one.reason || '')
      // El piso de la superficie crítica sobre todas las que esta pasada dejó manual. Lo que no se puede
      // determinar cuenta como tocada, igual que en el piso de `express`: cuesta una revisión de más.
      if (fresh.length && (planning.surfaces || []).length) {
        phase('Surface')
        const slugs = fresh.map((one) => one.slug)
        const answer = await read(`¿Cuáles de estas tareas tocan alguna de las superficies que la empresa declaró `
          + `que no se pueden romper? Tareas: ${slugs.join(', ')}; sus líneas están en ${queueFile()}. Superficies: `
          + `${JSON.stringify(planning.surfaces)}. Contestá en touched una entrada por tarea que toque alguna, con `
          + 'la superficie tal cual; las que no tocan ninguna no van.',
        { schema: CRITICAL_MANY, label: 'critical-manual' })
        const touched = answer ? answer.touched.filter((one) => slugs.includes(one.slug))
          : slugs.map((slug) => ({ slug, surface: 'no se pudo determinar' }))
        if (touched.length) {
          await write(`En ${queueFile()}, estas tareas dicen [manual] y tocan una superficie que la empresa declaró `
            + `que no se puede romper: ${touched.map((one) => `${one.slug} (${one.surface})`).join(', ')}. En la línea `
            + 'de cada una cambiá [manual] por [directo] y agregá al final el reparto, con la forma "(cast: '
            + `quien-entrega → quien-revisa)", eligiendo sólo entre los slugs de "node tools/ops.js agents list `
            + `${ROOT} --json". No toques nada más.`, { label: 'manual-critical' })
          planning = await readContext()
          if (!planning) return halt('context-unavailable', `no se pudo releer el estado de ${P}`)
          const still = touched.filter((one) => (planning.manual || []).includes(one.slug))
          if (still.length) {
            return halt('manual-critical', `${still.map((one) => one.slug).join(', ')} quedó [manual] sobre una `
              + 'superficie que no se puede romper: cambiala a [directo] a mano antes de volver a lanzar la corrida')
          }
          touched.forEach((one) => handedBack.delete(one.slug))
          log(`no vuelven a la sesión, por tocar una superficie crítica: ${touched
            .map((one) => `${one.slug} (${one.surface})`).join(', ')}`)
        }
        phase('Classify')
      }
      // Devolverla no deja nada reservado: la reserva es de esta corrida, que ya no la va a hacer, y lo que el
      // clasificador escribió en la cola se commitea igual que en cualquier parada (caso 279). Si el release
      // falla, la relectura la trae en `manualHeld` y la vuelta siguiente para nombrándola.
      if ((planning.manual || []).includes(task.id)) {
        await clerk(
          `Corré "node tools/ops.js release ${P} ${task.id}${ON_LINE}${runnerFlag()}" ` +
          `desde ${ROOT}: la clasificaste manual, ` +
          `así que la ` +
          'hace la sesión y su reserva no reserva trabajo. No escribas ningún archivo vos: lo escribe el comando.',
          { label: `release:${task.id}` },
        )
        await commitBlocked(task.id, `hand ${task.id} back to the session`)
        holding = ''
        currentMilestone = milestoneBefore
        log(`${task.id} vuelve a la sesión, sin agentes: ${handedBack.get(task.id) || '(sin motivo)'}`)
      } else {
        handedBack.delete(task.id)
        continue
      }
      planning = await readContext()
      if (!planning) return halt('context-unavailable', `no se pudo releer el estado de ${P}`)
      continue
    }
    // Sin clasificación no se frena la tarea: `full` es el carril que no saltea nada, así que lo que
    // se pierde es tiempo y no evidencia. Frenar acá cobraría una interrupción por lo único que el
    // recorrido puede resolver solo.
    log(`${task.id} sigue sin clasificar: corre por el carril completo`)
  }

  // Quién puso el carril, que es lo que justifica saltear Ready y no el carril en sí: el clasificador
  // leyó la aceptación en esta corrida y dijo que nombra un valor literal. Escrito a mano en la línea,
  // ese lector no existió —`Classify` sólo corre si falta lane o cast—, y saltear la única fase que
  // pregunta si la tarea está lista quedaba apoyado en una premisa que nadie comprobó.
  const vouched = classified.has(task.id)
  // Una tarea que toca una superficie que la empresa declaró que no se puede romper no va por `express`,
  // que no convoca revisor (caso 205). El piso lo aplica el recorrido y no el clasificador: el carril
  // también se escribe a mano, y ahí nadie leyó la tabla. Se pregunta sólo cuando hay algo que
  // decidir —carril `express` y superficies declaradas—, y lo que no se puede determinar sube de carril:
  // un `null`, o cualquier respuesta no vacía aunque no esté en la lista, cuestan una revisión de más, y
  // suponer lo contrario costaría una entrega sin mirar sobre lo que no se puede romper.
  const surfaces = planning.surfaces || []
  let critical = ''
  if (planning.lane === 'express' && surfaces.length) {
    phase('Surface')
    const touched = await read(`¿La tarea ${task.id} toca alguna de estas superficies que la empresa declaró que `
      + `no se pueden romper? ${JSON.stringify(surfaces)}. Servicio: ${task.service}. Aceptación: `
      + `${task.acceptance}. ${task.description ? `Decisiones de la línea: ${task.description}. ` : ''}`
      + 'Contestá en critical la entrada de la lista tal cual si la toca, o la cadena vacía si no toca ninguna.',
    { schema: CRITICAL, label: 'critical-surface' })
    critical = !touched ? 'no se pudo determinar' : touched.critical.trim()
    if (critical) log(`${task.id} toca una superficie crítica (${critical}): sube de express a directo`)
  }
  const express = planning.lane === 'express' && !critical
  const direct = planning.lane === 'directo' || (planning.lane === 'express' && Boolean(critical))
  // El carril que corrió, que es el que va al WIP y a `done/`: decir `express` de una tarea que pasó por
  // Review deja un registro que contradice lo que pasó. Va el valor a secas —`check` sólo acepta los del
  // vocabulario— y el porqué viaja en el hecho de revisión, que nombra la superficie.
  const lane = critical ? 'directo' : planning.lane || 'sin clasificar'
  const lite = planning.lane === 'lite'
  // Lo mecánico no se planifica ni se pregunta si está listo: el clasificador ya leyó la aceptación y
  // dijo que nombra un valor literal. Volver a preguntarlo son dos llamadas para llegar al mismo lado.
  const mechanical = express || direct

  // Quién ejecuta cada fase. Los dueños por defecto son fijos y no gastan una llamada; quien
  // implementa y quiénes revisan por riesgo salen de la línea de la tarea. Los revisores valen en
  // todos los carriles: los nombró quien ya sabía cuál era el carril, y descartarlos acá sería un
  // segundo filtro que contradice al primero.
  const cast = { ...OWNERS, build: planning.cast.build }
  cast.review = [OWNERS.review, ...planning.cast.review].filter(Boolean).join(', ')
  log(`Cargos: build=${cast.build || '(sin asignar)'} · review=${cast.review} · qa=${cast.qa}`)
  // Nombrar el cargo no alcanza: hay que decir dónde está su contrato, y `agents/` no es la respuesta.
  // El catálogo no se copia a la instancia —viaja en el paquete— así que esa carpeta no existe en la raíz
  // y la instrucción anterior mandaba a leer una ruta ausente. El workflow tampoco puede resolverla por
  // su cuenta: su runtime no lee archivos. Lo que sí puede es decir con qué comando se resuelve, y el
  // agente la obtiene dentro de su propia vuelta, sin costar una llamada más.
  const asRole = (slugs) => (slugs
    ? `Actuá como ${slugs}, respetando el contrato de cada uno y sus límites: un cargo que no puede ` +
      `decidir solo, no decide solo.\n\n` +
      `Leé ese contrato antes de empezar, no lo supongas por el nombre del cargo. El catálogo no se copia ` +
      `a esta instancia, así que no hay carpeta \`agents/\` en la raíz: la ruta la da ` +
      `"node tools/ops.js agents list ${ROOT} --json" en el campo \`path\` del slug, y el contrato es ` +
      `\`<path>/SKILL.md\`.\n\n`
    : '')

  // Un plan que no sobrevive a la crítica deja de reintentarse a ciegas. Se registra la tarea como acción
  // humana, y eso hace dos cosas con un solo acto: `context` deja de ofrecerla —una acción pendiente saca
  // esa tarea de la cola y ofrece la siguiente, sin frenar la corrida— y alguien ve la fila.
  //
  // Antes, relanzar repetía **la corrida entera**: Ready y Decompose volvían a pasarla, porque su criterio
  // no cambió y la tarea tampoco, y Critique volvía a rechazarla. Medido en dos corridas consecutivas
  // sobre la misma tarea: idénticas, 9 agentes y ~780 k tokens cada una, sin escribir una línea (caso 081).
  //
  // Es el razonamiento de `claim-stuck`: si repetir no puede cambiar el resultado, no se repite. Y la
  // evidencia ya está completa dentro de una corrida —el rechazo llega después de una crítica, una
  // corrección y una segunda crítica—, así que no hace falta contar entre corridas ni inventar dónde
  // guardar ese contador: cuando esto ocurre, el WIP todavía no existe.
  //
  // Lo que la fila le pide a una persona lo dice R17: dos rechazos sobre lo mismo son el disparador
  // posterior de división. No se parte acá porque partir es una decisión, y ésa no le toca al recorrido.
  // Una parada que registra la fila **bloquea** la tarea: la fila pendiente la saca de la cola. Si además
  // el reclamo se queda puesto, el runner queda ocupado por algo que nadie puede tomar, y la corrida
  // siguiente —que hace bien en no reintentarla— muere reclamando la que sigue: `claim` le contesta «este
  // runner ya tiene …». Es la forma del 163 por la otra puerta, y la diferencia es que el estado lo creó
  // esta corrida, así que soltarlo también le toca (caso 176).
  //
  // Sólo las paradas de **antes** de construir. Las de después —`verify-regression`, `qa-failed`,
  // `commit-failed`— dejan el WIP en disco y es resumible: ahí el reclamo es lo único que dice de quién es
  // ese trabajo, y soltarlo lo abandonaría.
  //
  // Cuesta un agente, porque el recorrido no tiene con qué correr un comando. Un agente contra una
  // corrida entera.
  const releaseBlocked = async () => clerk(
    `Corré "node tools/ops.js release ${P} ${task.id}${ON_LINE}${runnerFlag()}" ` +
    `desde ${ROOT}: quedó bloqueada por la fila que `
    + 'acabás de registrar y todavía no hay nada construido, así que su reserva no reserva trabajo. No '
    + 'escribas ningún archivo vos: lo escribe el comando.',
    { label: `release:${task.id}` },
  )

  // Sobre una superficie que la empresa declaró que no se puede romper, una sospecha bloqueante sin comprobar
  // no se corrige —sería cambiar código por una hipótesis (R14)— ni se entrega —sería fallar abierto sobre lo
  // crítico (R27)—: frena y la decide una persona. Fuera de esas superficies va al INBOX como el resto. La
  // reserva no se suelta: hay trabajo construido, y otro runner tomaría la tarea sobre un árbol con cambios.
  const uncheckedOnCritical = async (verdict) => {
    if (!verdict.critical) return null
    const unchecked = verdict.concerns.filter((one) => one.blocking && !one.decision && one.verified === false)
    if (!unchecked.length) return null
    const detail = unchecked.map(cite).join('; ')
    const note = await registerHuman(`Registrá ${task.id} en ${HUMAN}: el diff toca la superficie crítica `
      + `${verdict.critical} y la revisión señaló sin poder comprobarlo: ${detail}. La acción humana es `
      + 'comprobarlo antes de reanudar: si es un defecto, se corrige antes de entregar; si no lo es, se deja '
      + 'escrito por qué.', 'critical-human', task.id)
    return halt('review-unverified', `${verdict.critical}: ${detail}${note}`)
  }

  // Las dos paradas no dicen lo mismo. Tras la corrección hubo dos planes y dos rechazos, que es la tercera
  // barra de R17. Un `bloqueado` en la primera crítica es un plan y un motivo que corregirlo no toca, y casi
  // siempre es una decisión que falta: ahí «nadie pudo escribir un plan» es falso y mandar a partir la unidad
  // pide lo que no era. La crítica no tiene otra salida para una decisión, y en una corrida real además la
  // había anotado ella, así que quedaron dos filas por un solo bloqueo (caso 278).
  const planRejected = async (reason, unit, found) => {
    const detail = found.join('; ') || 'sin condiciones nombradas'
    const note = await registerHuman(reason === 'plan-blocked'
      ? `Registrá ${unit.id} en ${HUMAN}: la crítica frenó el plan por algo que corregirlo no resuelve. `
        + `Motivo: ${detail}. La acción humana es resolver ese motivo: si es una decisión, tomarla; si es que `
        + 'la unidad son dos resultados con vidas distintas, partirla o dejarla entera con la razón escrita. '
        + `Es una sola fila: si ${unit.id} ya tiene una pendiente por este mismo motivo, completala en vez de `
        + 'agregar otra.'
      : `Registrá ${unit.id} en ${HUMAN}: nadie pudo escribir un plan que sobreviva a la crítica. `
      + `Motivo: ${detail}. La acción humana es revisar si la unidad son dos resultados con vidas `
      + `distintas y partirla, o dejarla entera con la razón escrita.`, 'plan-human', unit.id)
    await releaseBlocked()
    return halt(reason, `${detail}${note}`)
  }

  // En una línea de trabajo la tarea no se construye en el checkout principal. Una línea de antes compartía
  // por enlace ese checkout con las demás, así que cortar la rama ahí lo dejaba parado en la tarea de una para
  // todas (caso 274), y se arma un árbol por tarea. Una línea declarada tiene el suyo por repositorio, y el
  // comando lo entrega (caso 394). Fuera de una línea no hay con quién pisarse y se trabaja en la carpeta que
  // está: un árbol aparte es para cuando dos sesiones se tocan.
  //
  // `declared` es el servicio como lo nombra planning, que es lo que viaja al WIP y a `done/`; `task.service`
  // pasa a ser dónde se trabaja. El comando reusa el árbol si ya existe, así que retomar cae en el mismo.
  const declared = task.service
  let tree = null
  if (crossed) {
    tree = { path: crossed.path, work: crossed.work, repo: crossed.repo, branch: crossed.branch }
    task.service = tree.work
  } else if (planning.line) {
    phase('Worktree')
    tree = await clerk(
      `Corré "node tools/ops.js worktree ${P} ${task.id}${ON_LINE}${runnerFlag()} ` +
      `--json" desde ${ROOT} y reportá sólo lo que ` +
      `imprimió: ok=true con exit 0, y path, work, branch, repo y line de sus campos —line vacío si no viene—. ` +
      `Si falla, ok=false y el mensaje en ` +
      `details. No crees ni toques ningún archivo vos: el árbol lo arma el comando.`,
      { schema: WORKTREE, label: `worktree:${task.id}` },
    )
    if (!tree || !tree.ok || !tree.work) {
      return halt('worktree-failed', `${task.id}: ${(tree && tree.details) || 'el comando no devolvió el árbol'}`)
    }
    task.service = tree.work
  }
  // Acompaña a toda fase que mira o toca el trabajo: sin esto buscan el diff en el checkout compartido, que
  // en una línea no tiene nada.
  // Y git va con `-C`: un `cd <árbol> && git …` lo frena el permiso de Claude Code, «This command changes directory
  // before running a version-control command» (corrida real del caso 605, 2026-11-28).
  const GIT_HERE = () => ` Todo git va con git -C ${tree.path}, nunca con cd ${tree.path} && git.`
  // Sin árbol, el repositorio no está donde arranca el agente: en un sidecar el producto está al lado de ops, y los
  // pasos de Review lo buscaron en `ops/<servicio>` y cortaron la corrida (caso 735).
  const home = !tree && task.home
  const WHERE = crossed ? ` Lo que revisás de ${task.id} está en ${tree.work}, un árbol suelto de ${tree.repo} en el `
    + `commit ${crossed.commit} de la rama ${crossed.branch}, traído de origin: el diff, las pruebas y QA son ahí y no `
    + `en el checkout de esta máquina, y ahí no se commitea nada.${GIT_HERE()}`
    : tree ? ` El trabajo de ${task.id} está en ${tree.work}, un árbol de trabajo de ${tree.repo} en ` +
    `la rama ${tree.branch}: el diff, las pruebas y el commit son ahí y no en el checkout compartido, que no ` +
    `se toca.${GIT_HERE()}` : home ? ` El repositorio git de ${task.service} está en ${home}: todo git va con git -C `
    + `${home}.` : ''
  const resumedFromWip = Boolean(planning.wipActive)
  if (!planning.wipActive) {
    if (!mechanical || !vouched) {
      phase('Ready')
      const ready = await read(
        `${asRole(OWNERS.ready)}Revisá que ${task.id} tenga aceptación concreta, dependencias resueltas y ` +
        `ninguna decisión pendiente: ${task.acceptance}.${DECIDED()} Aclará la redacción y nada más; ` +
        `nunca amplíes el ` +
        `alcance. ` +
        // Lo que paró dos corridas en Verify con el trabajo hecho lo había agregado Ready al aclarar: una condición
        // a futuro en una, dos notas de fuera de alcance en la otra (caso 382). Verify ya respeta la marca.
        `Si al aclarar escribís algo que queda fuera de alcance o depende de algo que todavía no existe, eso no ` +
        `es una condición que se pueda probar: va como tramo propio, separado por «;», con la marca ` +
        `(fuera de verify: <razón>), o no va.`,
        { schema: READY, label: 'ready' },
      )
      if (!ready) return halt('agent-unavailable', 'Ready no devolvió resultado')
      if (!ready.ready) {
        const note = await registerHuman(
          `Registrá ${task.id} en ${HUMAN} con el motivo y una acción humana exacta: ${ready.reason}.`,
          'ready-human', task.id)
        await releaseBlocked()
            return halt('not-ready', `${ready.reason}${note}`)
      }
      // La corrección vivía sólo en memoria: el planificador recibía la refinada y, por `DECIDED()`, la
      // descripción de la línea con la vieja y la orden de no re-decidirla; y al parar la corrida la
      // corrección se perdía (caso 378). Se escribe en la línea de la tarea y se relee de ahí, con la misma
      // guarda que la partición: si la cola sigue con la anterior, la escritura no ocurrió.
      // Igualdad tolerante: medido con un agente real, escribió el texto pedido y le agregó un punto final, y
      // una comparación textual habría parado la corrida sobre una escritura correcta.
      const flat = (text) => String(text || '').trim().replace(/\s+/g, ' ').replace(/[.\s]+$/, '')
      const refined = String(ready.refinedAcceptance || '').replace(/\s+/g, ' ').trim()
      if (refined && flat(refined) !== flat(task.acceptance)) {
        // La aceptación cierra en el primer `_` que no sigue letra ni número: un texto que lo trae no cabe en la
        // línea y la relectura lo devolvería cortado. Se para antes de dictarlo, diciendo qué no cabe.
        if (/_(?![A-Za-z0-9])/.test(refined)) {
          return halt('refine-unwritable', `la aceptación corregida de ${task.id} trae un "_" suelto, que es lo `
            + 'que cierra la aceptación en la línea de la tarea: reescribila sin él antes de seguir.')
        }
        await write(`En ${queueFile()}, en la línea de ${task.id}, reemplazá el texto entre "_Aceptación:" y el ` +
          `"_" que lo cierra por: ${refined}. Si la descripción de esa misma línea repite lo que la corrección ` +
          'cambió, actualizala; no toques ninguna otra línea ni otro archivo.', { label: 'refine' })
        planning = await readContext()
        if (!planning) return halt('context-unavailable', `no se pudo releer el estado de ${P}`)
        // Misma guarda que Claim y la partición: si la cola ya no ofrece esta tarea, eso es lo que se dice.
        if (!planning.hasTask || planning.slug !== task.id) {
          return halt('refine-not-applied', `después de escribir la aceptación corregida de ${task.id} la cola `
            + `ofrece ${planning.hasTask ? planning.slug : 'nada'}: la línea no quedó como se pidió.`)
        }
        if (flat(planning.acceptance) !== flat(refined)) {
          return halt('refine-not-applied', `se pidió escribir la aceptación corregida de ${task.id} en `
            + `${queueFile()} y la cola sigue con la anterior: la escritura no ocurrió como se pidió.`)
        }
        task.acceptance = planning.acceptance
        task.description = planning.description || ''
      }
    }

    if (!mechanical && !lite) {
      phase('Decompose')
      const estimate = await run(
        `Inspeccioná ${task.service} y estimá ${task.id}. Partila sólo si supera ${contract.maxTaskHours} horas.`,
        { schema: ESTIMATE, label: 'estimate' },
      )
      if (!estimate) return halt('agent-unavailable', 'Decompose no devolvió resultado')
      if (estimate.needsSplit) {
        // Una tarea que viene de una épica es además una historia suya, y la lista de historias no se
        // actualizaba sola: quedaba nombrando un slug que ya no existe en ninguna parte. Medido sobre un
        // banco, eso rompe por los dos lados según qué escriba el agente — con las subtareas declarando
        // la épica, `check` se pone en rojo en el acto («BACKLOG <sub>: no existe en epic-NNN»); sin
        // declararla pasa en verde y la épica **no puede cerrar nunca**, porque `closed` exige evidencia
        // de cada historia y la original jamás la va a tener.
        //
        // Es lo que R25 pide al decir que la unidad partida se cierra diciendo en qué se partió, y el
        // lugar donde eso se dice es la épica: ahí es donde la unidad vivía. En `done/` no va —su README
        // declara que es la evidencia de lo que una tarea **entregó**, y una partida no entregó nada—
        // (caso 169).
        const storyNote = task.epic
          ? ` ${task.id} es una historia de la épica ${task.epic}: reemplazá también ahí su historia por `
            + 'las de las subtareas, con el mismo criterio y el mismo service que traía.'
          : ''
        const before = planning
        // Quien declaraba `(depende: <partida>)` quedaba esperando un slug que ya no iba a existir, y `check` lo
        // decía recién al terminar la corrida (caso 376). Pasa a esperar a **todas** las partes: si son
        // paralelas, esperar a una sola lo dejaría arrancar antes.
        await write(`Reemplazá sólo ${task.id} en ${queueFile()} por subtareas ordenadas y verificables de forma ` +
          `independiente: ${JSON.stringify(estimate.subtasks)}. Cada subtarea lleva un slug nuevo, distinto de ` +
          `${task.id}: las partes son unidades nuevas y la partida deja de existir.${storyNote} ` +
          'Y toda tarea de la cola —en ' +
          `${QUEUE}— que declare (depende: …) nombrando a ${task.id} pasa a depender de todas las subtareas ` +
          'nuevas, con los demás slugs que ya declaraba.', { label: 'split' })
        planning = await readContext()
        if (!planning) return halt('context-unavailable', `no se pudo releer el estado de ${P}`)
        // Misma forma que en Claim: si la cola sigue ofreciendo lo mismo, el estado no cambió y repetir
        // no lo va a cambiar. Acá lo que no cambió es una escritura que se le pidió a un agente, y darla
        // por hecha manda al bucle a partir la misma tarea otra vez.
        //
        // Con la cola más larga sí ocurrió, pero una parte se quedó con el slug de la partida: la corrida no puede
        // seguir con una tarea cuya aceptación ya no es la que tiene en memoria, y decir «no ocurrió» mandaba a
        // buscar una escritura que estaba hecha. Un agente real lo hizo citando justamente R25, que dice que las partes
        // son unidades nuevas (caso 385).
        if (planning.hasTask && planning.slug === task.id) {
          // Si una parte se quedó con el slug, la cola crece en una menos que las partes; si la partida quedó entera
          // al lado de todas, crece en todas, y ahí lo que falta es borrarla, no renombrar nada.
          const added = planning.queued - before.queued
          const parts = (estimate.subtasks || []).length
          const why = added <= 0 ? 'y la cola sigue ofreciéndola: la escritura no ocurrió como se pidió.'
            : parts > 1 && added === parts - 1
              ? `y la cola creció, pero una de ellas reusó el slug de ${task.id}: renombrala con uno nuevo antes `
                + 'de reanudar.'
              : added === parts
                ? `y la cola creció con todas, pero ${task.id} quedó en ella: sacala antes de reanudar.`
                : `y la cola creció en ${added} de ${parts} y sigue ofreciendo ${task.id}: revisá qué quedó `
                  + 'escrito.'
          return halt('split-not-applied', `se pidió reemplazar ${task.id} en ${queueFile()} por sus subtareas ${why}`)
        }
        // La otra mitad de la consigna se comprueba igual: quien siga esperando a la partida no fue reapuntado,
        // y descubrirlo en el `check` del final es lo que el caso 376 describe.
        const dangling = (planning.waiting || []).filter((one) => one.dep === task.id).map((one) => one.slug)
        if (dangling.length) {
          return halt('split-left-dependents', `${dangling.join(', ')} sigue dependiendo de ${task.id}, que ya `
            + 'no existe: se pidió reapuntarla a las subtareas y la escritura no lo hizo.')
        }
        // La tarea partida ya no existe, así que su reclamo no reserva nada: lo único que hace es dejar
        // al runner ocupado por un slug que no está ni en la cola ni en lo hecho. Ahí el Claim de la
        // primera subtarea se niega —«este runner ya tiene …»— y la corrida entera para con
        // `claim-stuck` sin construir nada. El reclamo lo puso esta corrida; soltarlo también le toca.
        //
        // Va **después** de la guarda de arriba y no antes de leer el contexto: si el reemplazo no
        // ocurrió, la tarea sigue viva y su reclamo tiene que seguir puesto (caso 163).
        await clerk(
          `Corré "node tools/ops.js release ${P} ${task.id}${ON_LINE}${runnerFlag()}" ` +
          `desde ${ROOT}: quedó partida y su reserva `
          + 'ya no aplica. No escribas ningún archivo vos: lo escribe el comando.',
          { label: `release:${task.id}` },
        )
        log(`${task.id} quedó partida: la corrida sigue con ${nextUp(planning)}`)
        continue
      }
    }

    // El plan de un cambio mecánico es el cambio, y la aceptación ya lo nombra. Pedirlo igual costaba
    // dos llamadas —planificar y criticar el plan— para llegar a lo que la línea de la tarea ya decía.
    let plan = { steps: [`Aplicar en ${task.service} lo que nombra la aceptación: ${task.acceptance}`] }
    if (!mechanical) {
    phase('Plan')
    plan = await run(
      `${asRole(OWNERS.plan)}Inspeccioná el código real, las instrucciones del repositorio, las convenciones ` +
      `vecinas y el git status de ${task.id}.` +
      `${task.epicContext ? ` Contexto de la épica: ${task.epicContext}` : ''}` +
      ` Producí el plan más chico que satisfaga ` +
      `${task.acceptance}.${DECIDED()} Un archivo de planning no puede ser un archivo de implementación. ` +
      `El plan cubre ` +
      `sólo el cambio dentro de ${task.service}: correr los gates del repositorio, hacer QA, commitear y ` +
      `cerrar la tarea son fases posteriores de este recorrido, cada una con su dueño, así que no van como ` +
      `pasos.${IMPACT}${OPERATOR()}`,
      { schema: PLAN, label: 'plan' },
    )
    if (!plan) return halt('agent-unavailable', 'Plan no devolvió resultado')
    if (!lite) {
      phase('Critique')
      let critique = await read(
        `Atacá este plan por correctitud, alcance, seguridad, pruebas y conflictos con el código ` +
        `existente, contra ${task.acceptance}.${FAILURE_MODES}${DECIDED()}${OPERATOR_SAID()}${MANIFEST}${VERDICT}`
        + `${REPLANNED} Plan: ${JSON.stringify(plan)}`,
        { schema: CRITIQUED, label: 'critique' },
      )
      if (!critique) return halt('agent-unavailable', 'Critique no devolvió resultado')
      // Un plan bloqueado no se corrige: lo que lo bloquea está fuera de lo que una segunda pasada puede
      // tocar, así que insistir gasta dos llamadas para llegar al mismo lugar.
      if (critique.verdict === 'bloqueado') {
        return planRejected('plan-blocked', task, blockers(critique))
      }
      // Sólo lo que cambia el plan compra la corrección: una condición para quien construye no necesita
      // otro plan ni otra crítica, y pedirlos costaba dos llamadas para volver al mismo plan.
      let kept = []
      const changed = replans(critique)
      if (changed.length) {
        const first = carried(critique)
        kept = first.conditions
        // La corrección recibe también lo que no la pidió. La primera crítica de una corrida real resolvió
        // una decisión que el plan había dejado abierta, sin bloquear; el replan no se enteró, repitió lo
        // mismo y la segunda crítica frenó por eso (caso 249). El límite va escrito porque lo anotado suele
        // traer más cosas que lo bloqueante, y sin él la corrección se vuelve una ampliación (R3).
        // Con la aceptación que rige: el replan recibía sólo los motivos y el plan, y cuando la crítica
        // rechazaba por divergir del criterio corregido, corregía contra el que tenía en la cabeza (caso 378).
        plan = await read(
          `Corregí el plan una vez por: ${replans(critique).join('; ')}. La aceptación que rige es: `
          + `${task.acceptance}.`
          + (first.noted.length
            ? ` La crítica anotó además esto sin bloquear: ${first.noted.join('; ')}. Aplicá lo que ahí ya `
              + 'venga decidido y no amplíes el plan por el resto.' : '')
          + `${IMPACT} Plan: ${JSON.stringify(plan)}`,
          { schema: PLAN, label: 'replan' },
        )
        critique = await read(
          `Volvé a criticar el plan corregido contra ${task.acceptance}.${FAILURE_MODES}${DECIDED()}` +
          `${OPERATOR_SAID()}${MANIFEST}` +
          `${VERDICT}` +
          `${REPLANNED} Plan: ${JSON.stringify(plan)}`,
          { schema: CRITIQUED, label: 'critique' },
        )
        if (!plan || !critique) return halt('agent-unavailable', 'la revisión del plan no devolvió resultado')
        if (critique.verdict === 'bloqueado' || replans(critique).length) {
          return planRejected('plan-rejected', task, replans(critique))
        }
      }
      // Lo anotado sale de la última crítica y no de las dos: lo de la primera ya viajó a la corrección, y
      // es sobre un plan que dejó de existir. Las condiciones de la primera sí se conservan: no cambian el
      // plan, así que la corrección no las recibe y la segunda crítica no tiene por qué repetirlas.
      approved = carried(critique)
      approved.conditions = [...kept, ...approved.conditions]
      // Acá el plan ya está aprobado por los dos caminos posibles, así que el contraste va una sola vez.
      if (!critique.consulted.length) return halt('critique-unbacked', 'aprobó el plan sin declarar qué inspeccionó')
      critiqued = critiqueLine(changed, approved, critique.consulted)
      critiqueChanges = changed
    }
    }
    // Lo que el guard de gobernanza va a frenar al commitear ya se sabe acá, con el plan aprobado. El commit de un
    // subagente no puede esperar a una persona, y enterarse ahí tiraba Build, Review, Verify y QA ya pagados
    // (caso 383). Si la pregunta no se pudo hacer se sigue: el guard frena igual al commitear, esto sólo adelanta
    // el aviso. Y un archivo que el plan no nombró sigue frenando allá, que es lo que el Commit reporta aparte.
    if ((plan.files || []).length) {
      const quoted = (one) => `'${String(one).replace(/'/g, `'\\''`)}'`
      const governed = await clerk(
        `Corré node tools/ops.js governed ${quoted(P)}${task.service ? ` --service ${quoted(task.service)}` : ''} `
        + `--json${runnerFlag()} `
        + `${plan.files.map(quoted).join(' ')} desde ${ROOT} y reportá lo que imprimió: readOk en true `
        + 'sólo si salió con código 0 y devolvió JSON, y pending y guarded tal cual. No escribas ningún archivo.',
        { schema: GOVERNED, label: 'governed' },
      )
      if (governed && governed.readOk && governed.pending.length) {
        const paths = governed.pending.join(', ')
        // Necesita a una persona, así que deja su fila como toda parada que la necesita (PROTOCOL), y suelta la
        // reserva como las otras paradas de antes de construir. El commit de planning dice qué espera y no «block».
        const note = await registerHuman(`Registrá ${task.id} en ${HUMAN}: su plan toca gobernanza protegida `
          + `(${paths}) y el commit de un subagente no puede esperar la aprobación. La acción humana es aprobar `
          + `esas rutas escribiéndolas en ${P}/.ops-approval, una por línea, y resolver esta fila.`,
        'governance-human', task.id)
        await releaseBlocked()
        return halt('governance-approval-needed', `el plan de ${task.id} toca gobernanza protegida: ${paths}. `
          + 'Para antes de construir porque el commit de esta corrida no puede esperar a una persona: aprobalas en '
          + `${P}/.ops-approval, una por línea, y reanudá.${note}`, `await governance approval for ${task.id}`)
      }
      // Lo mismo con los guards de archivos que juzgan la ruta sola (caso 650): una credencial frena a quien
      // construye, que es un subagente y no puede esperar la aprobación. Lo que se resuelve cambiando qué se edita
      // —un generado, una migración que ya viajó— no para: viaja como condición a quien construye. Lo que frena un
      // guard del proyecto no se aprueba en `.ops-approval`, que ese guard no lee: se dice aparte.
      const stopped = governed && governed.readOk ? governed.guarded || [] : []
      const told = (one) => `${one.file} (${one.guard}: ${one.reason})`
      const waits = stopped.filter((one) => one.needsPerson !== false)
      if (waits.length) {
        const named = waits.map(told).join('; ')
        const paste = waits.map((one) => one.approve).filter(Boolean)
        const how = [
          paste.length ? `aprobar en ${P}/.ops-approval, una por línea: ${paste.join(', ')}` : '',
          paste.length < waits.length ? 'lo que frena un guard del proyecto, resolverlo como dice su motivo' : '',
          'o cambiar la tarea para que no los toque',
        ].filter(Boolean).join('; ')
        const note = await registerHuman(`Registrá ${task.id} en ${HUMAN}: su plan edita archivos que un guard `
          + `frena (${named}) y quien construye no puede esperar a una persona. La acción humana es ${how}; y `
          + 'resolver esta fila.', 'guarded-human', task.id)
        await releaseBlocked()
        return halt('plan-needs-approval', `el plan de ${task.id} edita archivos que un guard frena: ${named}. `
          + `Para antes de construir porque quien construye no puede esperar a una persona. Lo que sigue: ${how}; `
          + `y reanudá.${note}`, `await file approval for ${task.id}`)
      }
      for (const one of stopped) {
        approved.conditions.push(`el plan nombra ${told(one)}: ese guard lo va a frenar, resolvelo como dice.`)
      }
    }
    // Lo que el plan declara que alguien usa viaja como condición: llega a quien construye por el WIP y a quien
    // revisa por el pedido, que es el camino que ya comprueba sobre el diff que cada una se cumplió (caso 652).
    if (consumers(plan).length) {
      approved.conditions.push(`lo que el plan cambia lo usan ${consumers(plan).join(', ')}: cada uno queda `
        + 'funcionando igual o se actualiza en este mismo cambio.')
    }
    testStrategy = plan.testStrategy || ''
    phase('WIP')
    // Esta llamada escribe un archivo y nada más, y hay que decirlo con todas las letras. En una corrida
    // real hizo el trabajo entero: leyó los pasos del plan como una orden, implementó, corrió RED/GREEN,
    // cerró la tarea en DONE y dejó el WIP en IDLE. Build encontró todo hecho y lo atribuyó a «una corrida
    // anterior», así que Review, Verify y QA nunca vieron ese código y el recorrido terminó reportando algo
    // distinto de lo que decía planning. El permiso venía del preámbulo de escritura; lo que faltaba era el
    // límite. `wipActive` es el contraste: si el WIP no quedó activo, esta fase hizo otra cosa.
    // La ruta va escrita. El archivo del WIP sale del id de la sesión, y sin nombrarlo quien lo escribe lo
    // buscaba en el fuente del motor: cuatro o cinco llamadas por corrida, medidas.
    const persisted = await scribe(
      `Escribí el WIP en ${P}/${planning.wipFile} y nada más: es el archivo de esta sesión, y su formato es ` +
      `el contrato de WIP de este preámbulo; no los busques en otro lado. ` +
      `No toques código, no corras pruebas, no cierres la tarea y no escribas ` +
      `en DONE. Los pasos van numerados y sin tildar, uno por línea —«1. [ ] paso»—, porque todavía no ` +
      `ocurrieron y porque así los cuenta el motor; nada más en el archivo lleva esa forma. task=${task.id}, ` +
      `hito=${JSON.stringify(task.hito)}, phase=Build, service=${declared}, ` +
      `acceptance=${JSON.stringify(task.acceptance)}, lane=${lane}, ` +
      `pasos sin tildar=${JSON.stringify(plan.steps)}, ` +
      // La estrategia de prueba es `required` en el plan y hasta acá se descartaba, así que un paso que
      // decía «correr la mutación declarada en testStrategy» apuntaba a un lugar que no existía: quien
      // revisa no podía distinguir la mutación corrida de la pensada, y la única salida que le quedaba
      // era rehacer la revisión. R29 pide la mutación **declarada**, y el WIP es donde queda escrita.
      //
      // Es la tercera vez que algo decidido no llega a quien decide después: el contexto de la épica
      // (027), la descripción de la tarea (177) y esto. Las tres se arreglan igual — que viaje.
      `testStrategy=${JSON.stringify(testStrategy)}. ` +
      // Van al WIP porque es lo que lee una corrida que se reanuda: ahí `approved` vuelve vacío.
      (approved.conditions.length ? `Anotá en las decisiones del WIP, como condiciones con las que la crítica ` +
        `aprobó el plan y que quien construye tiene que cumplir: ${JSON.stringify(approved.conditions)}. ` : '') +
      (approved.noted.length ? `Y aparte, como anotado por la crítica sin bloquear, que no manda a tocar ` +
        `código: ${JSON.stringify(approved.noted)}. ` : '') +
      // De ahí la saca Done cuando cierra otra sesión: quien revisa, o una corrida que se reanudó.
      (critiqued ? `Escribí en el WIP una sección ## Crítica con esto, tal cual: ${JSON.stringify(critiqued)}. ` : '') +
      `Registrá el reparto de cargos ${JSON.stringify(cast)} en las decisiones del WIP, para que después se ` +
      `pueda auditar quién revisó qué. Seguí el contrato de WIP exactamente. Al terminar corré ` +
      `"node tools/ops.js context ${P}${SYNC_EVERY}${ON_LINE}${runnerFlag()} ` +
      `--json" desde ${ROOT} y reportá con qué status quedó y, en steps, ` +
      `cuántos pasos pendientes cuenta ese comando en su campo wip. Tienen que ser ${plan.steps.length}: si ` +
      `cuenta otra cantidad, el formato de los pasos está mal; corregilo sin cambiar su texto y volvé a correrlo.`,
      { label: 'wip', schema: {
        type: 'object', additionalProperties: false, required: ['wipActive', 'steps'],
        properties: { wipActive: { type: 'boolean' }, steps: { type: 'integer' }, note: { type: 'string' } },
      } },
    )
    if (!persisted) return halt('agent-unavailable', 'la persistencia del WIP no devolvió resultado')
    if (!persisted.wipActive) {
      return halt('wip-not-persisted', `${task.id} entra a Build sin WIP activo: ${persisted.note || ''}`)
    }
    // Un WIP activo no alcanza: el motor cuenta los pasos por su forma, y uno escrito como lista sin
    // numerar se lee como un plan vacío. Pasó en una corrida real y lo descubrió un guard al cerrar el turno,
    // con la tarea ya construida sobre un plan que el motor no veía (caso 305).
    if (persisted.steps !== plan.steps.length) {
      return halt('wip-malformed', `${task.id}: el plan tiene ${plan.steps.length} paso(s) y el motor cuenta `
        + `${persisted.steps} en el WIP: ${persisted.note || 'sin nota'}`)
    }
  }

  // Un WIP que viene de una corrida anterior con todos sus pasos tildados no tiene nada que construir, y
  // lanzar el agente para que lo confirme cuesta lo mismo que construir. El recorrido delegaba la
  // reanudación en el prompt —«retomá en el primer paso pendiente»—, así que el agente hacía lo correcto
  // y lo caro era haberlo llamado (caso 154).
  //
  // **La fase no se saltea: se saltea la llamada.** Los cuatro contrastes de abajo —la tarea cerrada en
  // Build, el rojo sin su fallo literal, el borde sin prueba, las decisiones abiertas— son lo único que
  // vuelve a mirar el disco, y darlos por buenos porque el WIP dice que está todo hecho camina al modo de
  // fallo que registra la fase WIP acá arriba: alguien construyó todo y Review, Verify y QA no lo vieron.
  // Por eso lo que sigue no afirma que la construcción estuvo bien, sólo que en **esta** corrida no hubo
  // ninguna: lo que ya estaba en disco lo revisan igual las fases siguientes, sobre el diff real.
  // Y la fase se anuncia distinto, que es la otra mitad del caso: hoy «Build corrió y construyó» y «Build
  // corrió, miró y no hizo nada» se ven idénticos salvo por el costo, así que R21 —que manda comprobar la
  // reanudación en vez de suponerla— no se puede cumplir sobre este recorrido sin abrir el `.output` y
  // sumar tokens a mano. El nombre viaja por el mismo canal que las otras quince fases: entra en `ran`,
  // que va al resultado de la corrida y a la entrada de DONE.
  // En el rol de revisión la construcción ya pasó en otra sesión, y reconstruir es justo lo que no le toca (caso 430).
  const resumed = ROLE === 'review' || (planning.wip && planning.wip.pending === 0 && planning.wip.complete > 0)
  // Sin Build en la corrida, Verify leyó como ajeno el arreglo que un corte dejó sin commitear, y juzgó el último
  // commit (caso 752). Quien revisa no retoma nada: juzga commits; y sin commit por tarea no hay commit que juzgar.
  const RESUMED_TREE = resumed && ROLE !== 'review' && contract.commitPerTask ? 'Esta corrida retomó una '
    + 'construcción sin pasos pendientes: si hay algo sin commitear en el repositorio de la tarea, es su trabajo, y lo '
    + 'commitea la fase Commit que sigue. Juzgá el árbol de trabajo con los commits de la tarea, no sólo el último '
    + 'commit. ' : ''
  // Lo que una sesión le pasa a la otra cuando la tarea se reparte (caso 430). La evidencia de Build —qué prueba se vio
  // en rojo, qué mutación quedó declarada— vivía sólo en la memoria de la corrida, y las puertas que la leen no
  // tenían nada que juzgar en la sesión que revisa: viaja en el WIP, que es lo único que las dos comparten.
  const EVIDENCE = '## Evidencia de Build'
  // Quien revisa devuelve con los hallazgos y un paso sin tildar que los nombra. Sin ese paso el plan quedaba
  // completo, y la vuelta siguiente de quien construye se salteaba Build y no corregía nada.
  const handBack = async (findings, label) => {
    // Lo de otra máquina no se devuelve escribiendo: el WIP de quien construyó no está acá, y nada suyo se toca. Para,
    // y los hallazgos los lleva la persona al PR (caso 605, decisión 4).
    if (crossed) {
      return halt('review-findings', `${task.id} no se cierra: la revisión encontró ${findings.join('; ')}. No se `
        + `escribió nada de ${crossed.owner}: dejá estos hallazgos en el PR${crossed.pr ? ` ${crossed.pr}` : ''}, y `
        + `cuando empuje la corrección, volvé a correr /autobuild --role review --task ${task.id}.`)
    }
    await scribe(`Anotá en la sección "## Bloqueos" de ${P}/${planning.wipFile} —al final, si no está— estos `
      + `hallazgos de la revisión de ${task.id}, uno por renglón: ${JSON.stringify(findings)}`
      // Sobre qué commits se devolvió: lo que quien construye compara si al retomar no tiene nada que commitear (caso
      // 753). Una línea por devolución, y vale la última.
      + `${handed && handed.hash ? `, y después la línea "Devuelta sobre: ${handed.hash} (no es un hallazgo: los `
        + 'commits que miró esta revisión)"' : ''}. Agregá al final de `
      + '"## Plan aprobado" un paso sin tildar, numerado como el siguiente: "Corregir los hallazgos de ## Bloqueos". '
      + 'Dejá el phase de su frontmatter en Build. No toques el código, los otros pasos ni la reserva: la tarea '
      + 'sigue siendo de quien la construye.', { label })
    const returned = await readContext()
    if (!returned || !/^build$/i.test(unquoted((returned.wip || {}).phase)) || !((returned.wip || {}).pending > 0)) {
      return halt('wip-not-persisted', `la revisión devolvió ${task.id} y su WIP no quedó en phase: Build con un paso `
        + 'pendiente')
    }
    return halt('review-returned', `${task.id} volvió a quien la construye, con los hallazgos en ## Bloqueos del `
      + `WIP: ${findings.join('; ')}`, `return ${task.id} to build`)
  }
  phase(resumed ? 'Build (reanudado)' : 'Build')
  // Lo que ya estaba sin commitear antes de construir. Con `runner.commitPerTask` apagado, las tareas anteriores de la
  // corrida dejan su diff en el árbol, y Review no tiene que abrir lo que no es de ésta (revisión del caso 485). Al
  // retomar no se saca: el árbol ya tiene el trabajo de esta tarea, y restarlo lo sacaría de la revisión.
  const before = !express && !ROLE && !resumed && !resumedFromWip ? await clerk(DIFF_FILES(`lo que está sin commitear `
    + `ahora en el repositorio git dueño de ${task.service}, antes de que ${task.id} empiece: puede no haber nada`,
  `Corré "git status --porcelain --untracked-files=all" y dejá afuera lo que esté bajo ${P}`) + WHERE,
  { schema: DIFFED, label: 'review-baseline' }) : null
  // Los commits de una tarea por su pie. Git filtra por texto fijo, con el slug citado para el shell, y lo exacto se
  // compara sobre el valor de cada trailer. Un --grep de regex lee el slug como patrón —`Task: T-1` trae `T-10`, y
  // `check` acepta `t-1.2`—, y sin filtro el log entero de un repositorio grande no entra en lo que el agente lee. Un
  // commit con dos `Task:` trae los dos valores separados por coma.
  // Lo de otra máquina se busca en el commit traído, que no está en la rama de este checkout, con `-C` y el árbol
  // dictados: con «corrido en <árbol>» el agente armó `cd <árbol> && git log` y el permiso lo frenó (caso 605).
  const TASK_LOG = (from) => `"git${from ? ` -C ${from.path}` : ''} log --reverse -F --grep=`
    + `${`'${`Task: ${task.id}`.replace(/'/g, `'\\''`)}'`} `
    + `--format='%h %(trailers:key=Task,valueonly,separator=%x2C)'${from ? ` ${from.commit}` : ''}"`
  // El commit de quien construyó, que quien revisa juzga y que Done cita. Se busca antes de la revisión: lo que
  // hay que mirar es ese commit, no el árbol, que está limpio.
  let handed = null
  if (ROLE === 'review') {
    // Todos, del más viejo al más nuevo: después de una devolución la tarea tiene el commit original y el que corrige,
    // y mirando sólo el último se revisaba la corrección sin lo corregido, y `done/` citaba la mitad (R8).
    handed = contract.commitPerTask || crossed ? await clerk(`No commitees nada: ${task.id} la commiteó quien la `
      + 'construyó. '
      + `Encontrá sus commits en el repositorio git dueño de ${task.service} con ${TASK_LOG(crossed)}`
      + (crossed ? `, tal cual; su rama es ${crossed.branch}.`
        : ' y su rama con "git branch --show-current", los dos con git -C <raíz del repositorio> y no con cd.')
      + `${WHERE} Del log quedate con los hashes que, entre sus valores separados por coma, uno es exactamente `
      + `${task.id}: committed=true, en hash todos ésos en ese orden separados por "; ", branch, y en repo la `
      + 'salida de git rev-parse --show-toplevel en el repositorio donde los encontraste; si no hay '
      + 'ninguno, committed=false y en reason lo que devolvió.',
    { schema: COMMIT, label: 'commit-found' }) : { committed: true, reason: 'runner.commitPerTask está apagado' }
    if (!handed) return halt('agent-unavailable', 'la búsqueda del commit de quien construyó no devolvió resultado')
    if (!handed.committed || ((contract.commitPerTask || crossed) && !String(handed.hash || '').trim())) {
      return halt('review-not-ready', `no encontré el commit de ${task.id} con "Task: ${task.id}": `
        + `${handed.reason || ''}`)
    }
  }
  // La evidencia de Build de otra máquina no viaja: Verify y QA la rehacen acá, sobre el commit traído (caso 605).
  const build = crossed ? { completed: true, closedTask: false, redFirst: [], discovered: [],
    summary: `construida por ${crossed.owner} en otra máquina; la evidencia se rehace en esta revisión` }
    : ROLE === 'review' ? await clerk(
      `Corré "node tools/ops.js evidence ${P} --build --json${ON_LINE}${runnerFlag()}" desde ${ROOT} y copiá de su `
      + 'campo text lo que dejó quien construyó, tal cual: redFirst y discovered, con sus campos. Si found es false, '
      + `los dos vacíos. completed=true, closedTask=false y en summary «construida en otra sesión; `
      + `${planning.wip.complete} paso(s) tildado(s)». Si no salió con código 0, completed=false y en summary lo que `
      + 'devolvió. No abras ningún archivo ni corras nada más.', { schema: BUILD, label: 'build-evidence' })
    : resumed ? reusedBuild(planning.wip) : await run(
    `${asRole(cast.build)}Implementá sólo ${task.id} dentro de ${task.service}. Retomá en el primer paso ` +
    `pendiente del WIP; comprobá en el disco los pasos ya hechos y tildá cada uno que salga bien. Para cada ` +
    `comportamiento escribí primero la prueba, corréla y anotá en redFirst el test, el fallo literal que dio ` +
    `y un id corto —r1, r2…—; recién después implementá. Un test que pasa antes de que exista el código no ` +
    `asercia lo que dice aserciar: endurecelo y volvé a correr hasta verlo fallar. Corré las pruebas que ` +
    `necesites para ver ese ` +
    `rojo y ese verde, y nada más: los gates completos, el QA, el commit y el cierre son fases posteriores, ` +
    `así que no toques ${P}/done/ ni ${QUEUE} ni el status del WIP. ` +
    // En una devolución las notas de la entrega anterior se reemplazan por las de ésta (caso 511): la que no se repite
    // no llega a DONE, y una que la vuelta volvió falsa no se puede sacar de otra forma.
    (ROLE === 'build' ? `Si el WIP ya trae una sección "${EVIDENCE}" de una entrega anterior, repetí en discovered, ` +
      `con kind=note, sólo sus notas que sigan valiendo después de esta vuelta. ` : '') +
    `Lo que el plan no previó va en discovered y ` +
    `no en el código a secas: kind=edge si esta tarea lo puede fijar —y entonces entra con su prueba, que ` +
    `anotás en redFirst y nombrás en test, y citás en red el id de ese rojo—. Lo que notaste y no impide ` +
    `entregar la aceptación es una de ` +
    `tres cosas, y el recorrido sigue con las tres. kind=open sólo si es una decisión que le toca a una ` +
    `persona: elegir entre opciones que cambian el rumbo del producto, el gasto, una obligación externa o ` +
    `el riesgo; ésa va a una fila que alguien tiene que contestar, así que no la uses para lo demás. ` +
    `kind=debt si es trabajo identificado que no es de esta tarea —un archivo sobre el umbral, un ` +
    `dependiente fuera del servicio—: queda anotado como deuda. kind=mutation si es una mutación que ` +
    `declarás y no corriste: decí qué se rompe y qué prueba tiene que ponerse roja, y la corre QA. ` +
    `kind=note si no hay nada que decidir ni que hacer —una elección de redacción, un supuesto que ya ` +
    `tomaste, algo que se acepta como está—: queda escrito en el cierre de la tarea. Si dudás entre open y ` +
    `otra, es open: una pregunta de más cuesta menos que una decisión que nadie vio. Si de verdad no podés ` +
    `entregar sin esa decisión, eso no va en discovered: es completed=false con su blocker. ` +
    `Aceptación: ${task.acceptance}.${DECIDED()}`
    + (testStrategy ? ` Estrategia de prueba que el plan fijó: ${testStrategy}` : '')
    + (approved.conditions.length ? ` La crítica aprobó el plan con estas condiciones, que cumplís al `
      + `escribir: ${approved.conditions.join('; ')}.` : '')
    + OPERATOR() + WHERE,
    { schema: BUILD, label: 'build' },
  )
  if (!build) return halt('agent-unavailable', 'Build no devolvió resultado')
  if (ROLE === 'review' && !build.completed) {
    return halt('review-not-ready', `no pude leer la evidencia que dejó quien construyó ${task.id}: ${build.summary}`)
  }
  if (!build.completed) return halt('build-blocked', (build.blockers || []).join('; ') || build.summary)
  // Construir no es cerrar. Pasó en una corrida real: el plan traía «VERIFY», «QA» y «Cierre — commit» como
  // pasos, quien construyó los ejecutó, y la tarea salió del BACKLOG y entró a DONE sin que Review, Verify
  // ni QA la miraran. El plan ya no los pide; esto detecta que igual hayan ocurrido.
  if (build.closedTask) {
    return halt('build-closed-task', `${task.id} se cerró en Build, sin pasar por Review, Verify ni QA`)
  }
  // Nombrar el test sin traer su fallo es volver a afirmar que hubo rojo, que es lo que el campo evita.
  const unproven = build.redFirst.find((entry) => !entry.failure.trim())
  // En el rol de revisión la evidencia es la que dejó quien construyó: la que no se sostiene es suya, y se le devuelve.
  // Parar dejaba el WIP en phase: Review, que ninguno de los dos roles mueve (caso 430).
  if (unproven && ROLE === 'review') {
    return handBack([`${unproven.test} se declara en rojo sin el fallo que lo muestra`], 'build-return')
  }
  if (unproven) return halt('build-unproven', `${unproven.test} se declara en rojo sin el fallo que lo muestra`)
  // Lo que queda abierto no lo cierra quien lo encuentra, pero tampoco frena lo que sí se pudo entregar.
  // Tres corridas reales terminaron acá y las tres traían `completed: true`: el hueco nunca fue «no puedo»
  // sino «hay un borde que alguien tiene que decidir», y una aceptación escrita en prosa siempre tiene uno.
  // Frenar por eso frenaba siempre, que es el freno que R6 desaconseja. Lo que de verdad bloquea ya
  // tiene camino —`completed: false` con su blocker—; esto se registra y sigue.
  //
  // Y lo que se registra tiene tres destinos, los mismos que ya tenía Review. Con uno solo, todo lo que
  // Build notaba y no arreglaba era por definición una pregunta a una persona: en una instancia fueron 18
  // filas en dos días para 6 tareas, y 2 pedían el criterio de alguien (caso 250). El tope es el de
  // Review y por lo mismo; lo que no entra queda contado en el hecho que viaja a `done/`.
  const found = (kind) => [...new Set(build.discovered.filter((entry) => entry.kind === kind)
    .map((entry) => entry.detail))]
  const kept = (kind) => found(kind).slice(0, INBOX_CAP)
  const spilled = ['open', 'debt', 'note', 'mutation'].map((kind) => [kind, found(kind).length - kept(kind).length])
    .filter(([, extra]) => extra > 0).map(([kind, extra]) => `${extra} ${kind} sin volcar`)
  let buildNotes = kept('note')
  // Una mutación declarada y no corrida no es una pregunta ni deuda: es trabajo que un agente puede hacer
  // en una copia, y la fase que ya trabaja así es QA. Como fila se cerraba pidiendo que alguien la corriera
  // (caso 256).
  const unrun = kept('mutation')
  const buildFact = build.summary + (spilled.length ? ` · ${spilled.join(' · ')}` : '')
  if (kept('debt').length) {
    const origin = inboxOrigin('autobuild', task.id, planning.today)
    await write(`Registrá en ${inboxWhere(notes(), 'Deuda')} el trabajo que el build de ${task.id} identificó y ` +
      `no es de esta tarea, sin promover ninguno. ${INBOX_FILES} ` +
      `${inboxAsk(['Deuda'], planning.inbox, origin)} ` +
      // Entero y no recortado, a diferencia de lo que anota Review: aquello sigue completo en `done/`, y
      // esto no queda en ningún otro lado. Recortado, la entrada terminaba en «…» y la revisión siguiente
      // proponía completarla (caso 272).
      `Lo anotado: ${JSON.stringify(kept('debt').map((detail) => `${detail.split('\n')[0].trim()} ${origin}`))}`,
    { label: 'build-debt' })
  }
  const openDecisions = kept('open').map((detail) => ({ detail }))
  if (openDecisions.length) {
    // Y la fila no puede nombrar a la tarea que la produjo. El motor bloquea por esa primera celda
    // exacta, así que escribirla ahí registra «esto no impide entregar» y produce el bloqueo igual —lo
    // contrario de lo que este registro decidió dos líneas arriba—. No se nota mientras la corrida vive,
    // porque el WIP activo manda sobre la acción humana; aparece cuando el WIP cierra, y entonces la
    // tarea queda frenada por una pregunta que ya se había resuelto seguir sin contestar. En la corrida
    // que lo mostró la atrapó Review, tres fases después de escribirla.
    await write(`${HUMAN_FORM}\n\nRegistrá en ${HUMAN} una fila por cada decisión que ${task.id} dejó ` +
      `abierta, con qué la cierra y quién puede tomarla. El task nunca es ${task.id}: el motor bloquea por ese ` +
      `campo exacto y estas decisiones no impiden entregarla. Va la épica, el hito o el recorrido al que ` +
      `alcanza la decisión. No inventes responsables ni fechas: ` +
      `${JSON.stringify(openDecisions.map((entry) => entry.detail))}`, { label: 'open-decisions' })
  }
  // Y un caso que sí se fijó acá entra con su prueba o no entró: sin ella el comportamiento nuevo queda
  // sin nada que lo sostenga, y nadie sabe después que debía existir.
  //
  // Los dos campos salen de la misma respuesta pero se escriben por separado, así que pedirles la misma
  // cadena exacta frena una tarea correcta por haber nombrado el test de dos formas —`TestAlta` acá y
  // `users_test.go::TestAlta` allá—. Alcanza con que uno nombre al otro; lo que sigue frenando, que es de
  // lo que se trata, es el caso que no aparece en ningún rojo.
  //
  // Y la contención sola no alcanza, porque el caso que aparece no es que uno esté contenido en el otro:
  // los dos nombran el mismo test y cada uno le agrega **su propia** anotación entre paréntesis —dónde
  // está la línea de un lado, por qué se vio en rojo del otro—. Ahí ninguno contiene al otro y la puerta
  // frenaba una entrega correcta, que es lo que R26 dice que termina apagándola. Se compara sin esa
  // anotación final; una que esté en el medio se conserva, porque ahí sí es parte del nombre.
  //
  // Tampoco alcanzó, dos veces más y en corridas reales: los dos nombran el mismo caso con otra ruta hasta
  // él. Uno pone el `describe` en el medio —«archivo › Servicio.metodo › caso» contra «archivo › caso»— y el
  // otro junta dos casos del mismo archivo en un rojo —«archivo — 'caso A' y 'caso B'»— (caso 306).
  //
  // Se compara por tramos enteros: todo tramo con que el borde nombra su prueba tiene que estar, igual,
  // entre los del rojo. Buscar el nombre del caso como texto dentro del rojo era la salida fácil y daba verde
  // de más: «rechaza el token» está dentro de «no rechaza el token de servicio», y el mismo archivo en otra
  // carpeta pasaba por tener el mismo nombre. Un falso verde acá es un borde que entra sin prueba.
  const core = (name) => String(name || '').replace(/\s*\([^)]*\)\s*$/, '').trim()
  const bare = (part) => part.replace(/^['"`«]+|['"`»]+$/g, '').trim()
  const parts = (name) => core(name).split(/\s+(?:›|>|—)\s+|::/).map(bare).filter(Boolean)
  // En un rojo que junta varios casos, cada uno va entre comillas: también cuentan como tramos.
  const quoted = (name) => [...core(name).matchAll(/'([^']+)'|"([^"]+)"|`([^`]+)`|«([^»]+)»/g)]
    .map((found) => (found[1] || found[2] || found[3] || found[4]).trim())
  const sameCase = (red, item) => {
    const named = new Set([...parts(red.test), ...quoted(red.test)])
    return parts(item.test).every((part) => named.has(part))
  }
  const namesTest = (red, item) => Boolean(core(item.test))
    && (core(red.test).includes(core(item.test)) || core(item.test).includes(core(red.test)) || sameCase(red, item))
  // Y tampoco la tercera vez (caso 350): el borde nombró además el archivo de salida de su prueba y el rojo
  // traía el paréntesis en el medio. Dos textos libres siempre tienen una forma más de no coincidir, así
  // que el borde cita a su rojo por el id que Build le puso. El nombre queda como respaldo para quien no
  // lo cite, con las mismas reglas de arriba: no se aflojaron para dejar pasar esa forma. Y citar no
  // exime de nombrar la prueba del borde: sin ella no hay nada que el rojo citado esté fijando.
  const cites = (red, item) => Boolean(String(red.id || '').trim()) && Boolean(core(item.test))
    && String(red.id).trim() === String(item.red || '').trim()
  const loose = build.discovered.find((entry) => entry.kind === 'edge'
    && !build.redFirst.some((red) => cites(red, entry) || namesTest(red, entry)))
  // El motivo dice qué comprobó la puerta y no una conclusión sobre el trabajo: pegarle al detalle del
  // build un «entró sin la prueba que lo fija» producía una parada que se contradecía sola cuando el
  // detalle contaba que la prueba sí estaba —la frase del agente y la de la puerta hablaban de cosas
  // distintas y se leían como una—.
  if (loose && ROLE === 'review') {
    return handBack([`${loose.detail}: su prueba no es ningún rojo declarado`], 'build-return')
  }
  if (loose) {
    const reds = build.redFirst.map((red) => `${String(red.id || '').trim() ? `${red.id}: ` : ''}${red.test}`)
    return halt('edge-unproven', `${loose.detail} — su campo "red" (${loose.red || 'vacío'}) no es el id de `
      + `ningún rojo declarado y su campo "test" (${loose.test || 'vacío'}) no nombra ninguno: `
      + `${reds.join(' | ') || '(ninguno)'}`)
  }

  // Qué revisión hubo, para que el cierre no pueda inventar una. Nace diciendo que no hubo porque
  // `express` no convoca a nadie, y ése es el caso que se escribió como si un cargo hubiera aprobado.
  let reviewFact = 'no corrió (el carril express no convoca revisor)'
  if (express && planning.surfacesPending) reviewFact += ' · «Qué no se puede romper» tiene filas sin declarar'
  // Se declaran acá y no en su fase: lo que Review deja anotado los lee al escribirse, también desde una parada de
  // Verify, cuando QA todavía no corrió (caso 607).
  let verified = null
  let qa = null
  // Lo que contestó la última pasada de Verify que contestó, y si a Verify y a QA se les preguntó: una pasada sin
  // respuesta no vuelve «no llegó a correr» a lo que sí corrió.
  let gatesSeen = null
  const tried = { verify: false, qa: false }
  const ranAfterReview = () => {
    const reds = crossed ? 'la evidencia de Build no viaja desde otra máquina'
      : build.redFirst.length ? `Build declaró en rojo ${JSON.stringify(build.redFirst)}`
        : 'Build no declaró ningún rojo'
    const commands = gatesSeen
      && JSON.stringify((gatesSeen.commands || []).map(({ cmd, exitCode }) => ({ cmd, exitCode })))
    const gates = gatesSeen ? `Verify corrió ${commands} y `
      + (gatesSeen.passed ? 'pasó' : `no pasó (${gatesSeen.details})`)
      + (verified ? '' : ', y la pasada siguiente no devolvió resultado')
      : tried.verify ? 'a Verify se le preguntó y no devolvió resultado' : 'Verify no llegó a correr'
    // En el carril mecánico `qa` es el resultado que reemplaza a QA, no uno que QA haya dado.
    const checked = mechanical ? `QA no corre en el carril ${lane}`
      + (unrun.length ? ': las mutaciones que Build declaró quedan sin correr' : '')
      : qa ? `QA ${qa.passed ? 'pasó' : 'no pasó'}: ${qa.evidence}`
        + ((qa.mutations || []).length ? `, y de las mutaciones: ${JSON.stringify(qa.mutations)}` : '')
      : tried.qa ? 'a QA se le preguntó y no devolvió resultado' : 'QA no llegó a correr'
    return `Lo anotado se escribió en Review, antes de Verify y QA. Lo que corrió: ${reds}; ${gates}; ${checked}. `
      + 'Descartá sólo la nota que afirma que algo no corrió o no se vio —una prueba en rojo, una mutación, un gate— y '
      + 'estos hechos muestran que sí; las demás van todas, aunque hablen de lo mismo.'
  }
  // Con `--role build` la revisión es de otra sesión: correrla acá es revisarse solo (caso 430).
  if (!express && ROLE !== 'build') {
    phase('Review')
    // Qué archivos toca lo que se juzga, sacado por un clerk y no por quien revisa: es la lista contra la que se
    // cruza lo que ese revisor declara haber abierto (caso 485).
    const diffed = await clerk(DIFF_FILES(`los archivos que cambió ${task.id} en el repositorio git dueño de `
      + task.service, handed && handed.hash
      ? `Son los de sus commits: corré "git show --name-status --format= <hash>" para cada uno de ${handed.hash}`
      : 'Están sin commitear: corré "git status --porcelain --untracked-files=all", y dejá afuera lo que esté '
        + `bajo ${P}`)
      + WHERE, { schema: DIFFED, label: 'review-diff' })
    if (!diffed) return halt('agent-unavailable', 'la lista de archivos del diff no devolvió resultado')
    if (diffed.ran !== true) {
      return halt('agent-unavailable', 'la lista de archivos del diff no se pudo sacar '
        + `(${diffed.why || 'sin motivo'}), y sin ella Review no tiene contra qué cruzar lo que abrió quien revisa`)
    }
    const exempt = (contract.reviewExempt || []).map(globbed)
    const clean = (one) => String(one).trim().replace(/,$/, '').replace(/(?::\d+(?:[-:]\d+)*|#L\d+(?:-L?\d+)?)$/, '')
      .replace(/^["'`]+|["'`]+$/g, '').replace(/(?::\d+(?:[-:]\d+)*|#L\d+(?:-L?\d+)?)$/, '').replace(/^\.\//, '')
    // Una foto de antes que no se pudo sacar deja todo como del diff, que es pedir de más y no de menos.
    if (before && before.ran !== true) log(`la foto de antes de Build no se pudo sacar (${before.why || 'sin motivo'})`)
    const earlier = new Set(((handed && handed.hash) || !before || before.ran !== true ? [] : before.files).map(clean))
    const required = [...new Set(diffed.files.map(clean))]
      .filter((file) => file && !earlier.has(file) && !exempt.some((pattern) => pattern.test(file)))
    const unopened = (verdict) => required.filter((file) => !(verdict.opened || []).map(clean).includes(file))
    const OPEN = required.length ? ` El diff toca estos archivos: ${required.join(', ')}. En opened, cada uno que `
      + 'abriste de verdad, escrito igual que acá; el que no abriste no va.' : ''
    let review = await run(
      // La aceptación va en el prompt: es contra lo que se juzga el diff, y la del BACKLOG no trae lo que Ready
      // pudo haber refinado en esta corrida (caso 210).
      `${asRole(cast.review)}Revisá el diff real de ${task.id} contra su aceptación —${task.acceptance}— y por ` +
      `regresiones, seguridad, arquitectura, código ` +
      `generado, migraciones y alcance accidental. Cada cargo revisa su dominio, no el ajeno. El rojo previo lo ` +
      `comprueban Build y QA.${WHERE}` +
      (approved.conditions.length ? ` La crítica aprobó el plan con estas condiciones; comprobá sobre el ` +
        `diff que cada una se cumplió, y la que no, es un hallazgo: ${approved.conditions.join('; ')}.`
        // Una corrida que retoma no pasó por la crítica, así que no las trae en memoria: están en el WIP,
        // que Build lee y Review no. Sin esto quien tenía que comprobarlas no se enteraba (caso 267).
        : resumedFromWip ? ` Esta corrida retomó desde el WIP. Abrí ${P}/${planning.wipFile}: si registra ` +
          'condiciones con las que la crítica aprobó el plan, o su ## Crítica dice que el plan cambió por algo, ' +
          'comprobá sobre el diff que cada una se cumplió, y la que no, es un hallazgo.' : '') +
      (critiqueChanges.length ? ` La crítica cambió el plan por esto; comprobá sobre el diff que cada cambio ` +
        `está, y el que no, es un hallazgo: ${critiqueChanges.join('; ')}.` : '') +
      `${MANIFEST}${OPEN}` +
      (handed ? (handed.hash ? ` Quien construyó ya lo commiteó: el diff es el de ${handed.hash}` +
        `${handed.branch ? ` en la rama ${handed.branch}` : ''} —git show de cada uno, en ese orden—, ` +
        'no el del árbol, que está limpio.'
        : ' Quien construyó lo dejó sin commitear, porque runner.commitPerTask está apagado: el diff es el del árbol.')
        : '') +
      `${VERDICT}${RULED}${SURFACED()}`,
      { schema: REVIEWED, label: 'review' },
    )
    if (!review) return halt('agent-unavailable', 'Review no devolvió resultado')
    grounded(review)
    // Una pasada más sobre lo que faltaba, y no más. Se suma a la primera y no la reemplaza: reemplazarla perdía un
    // `bloqueado`, sus decisiones y las condiciones de la crítica que sólo su pedido llevaba (revisión del caso 485).
    if (unopened(review).length) {
      const missing = unopened(review)
      const conditions = [...approved.conditions, ...critiqueChanges]
      const extra = await run(`${asRole(cast.review)}En tu revisión de ${task.id} no declaraste haber abierto `
        + `${missing.join(', ')}, que el diff toca. Abrilos y revisalos con el mismo criterio, contra la aceptación `
        + `—${task.acceptance}—${conditions.length ? ` y lo que la crítica pidió: ${conditions.join('; ')}` : ''}. `
        + 'Devolvé lo que encuentres en esos archivos; lo de tu pasada anterior ya está registrado y no se repite. En '
        + 'opened, cada uno de ellos que abriste, escrito igual que acá.'
        + `${WHERE}${MANIFEST}${handed && handed.hash ? ` El diff es el de ${handed.hash}.` : ''}`
        + `${VERDICT}${RULED}${SURFACED()}`,
      { schema: REVIEWED, label: 'review' })
      if (!extra) return halt('agent-unavailable', 'Review no devolvió resultado')
      grounded(extra)
      review = joined(review, extra)
      if (unopened(review).length) {
        return halt('review-unbacked', `aprobó sin declarar que abrió ${unopened(review).join(', ')}, que el diff toca`)
      }
    }
    // Se junta apenas cada pasada contesta, y no al final: las paradas de abajo salen antes de llegar al
    // registro, y sin esto lo que el revisor señaló se iba con la corrida.
    const reviewDecisions = review.concerns.filter((one) => one.decision)
    // Lo que llega a `done/` como corregido (caso 207): sólo lo que una re-revisión confirmó con evidencia, no lo que
    // se mandó a corregir, porque de ahí cuentan las lecciones (caso 484).
    const fixed = []
    // Lo que esta pasada sospechó sin comprobar va al INBOX y no a corregir. Se guarda por lo mismo que
    // `fixed`: si la re-revisión no lo repite, sin esto no llegaba a ningún lado.
    const suspected = review.concerns.filter((one) => one.blocking && !one.decision && one.verified === false)
    // Y lo que ya estaba antes de la entrega: tampoco manda a corregir, y se guarda por lo mismo que `suspected`.
    const older = (verdict) => verdict.concerns
      .filter((one) => one.blocking && !one.decision && one.verified !== false && inherited(verdict, one))
    const heldOver = older(review)
    // Lo anotado sin bloquear de una pasada que después se re-revisa: `noted` lee sólo la última, y con dos vueltas
    // lo de las anteriores se perdía (revisión del caso 484).
    const passed = []
    let decidedNote = ''
    // Una revisión bloqueada no aprueba por algo que este cambio no resuelve (R3), así que no va a quien construye:
    // llevaría decisiones y sospechas como cosas a corregir, vuelta tras vuelta. Para, en los dos caminos. En el rol de
    // revisión el WIP queda en phase: Review, que es lo que `--role review` toma, y el mensaje dice cómo se retoma.
    if (review.verdict === 'bloqueado') {
      return halt('review-blocked', (named(review).join('; ') || 'sin condiciones nombradas') + (crossed
        ? `. No se escribió nada de ${crossed.owner}: lo que la bloquea va al PR${crossed.pr ? ` ${crossed.pr}` : ''}, `
          + `y resuelto, volvé a correr /autobuild --role review --task ${task.id}.`
        : ROLE === 'review'
        ? '. El WIP queda en phase: Review: resuelto lo que la bloquea, volvé a correr '
          + `/autobuild${LINE ? ` ${LINE}` : ''} --role review; si lo tiene que corregir quien la construyó, `
          + 'anotalo en ## Bloqueos y pasá el WIP a phase: Build.' : ''))
    }
    // Quien revisa no corrige: lo que hay que cambiar es de quien construye, que lo retoma desde el WIP (caso 430). Se
    // devuelve sólo lo que manda a corregir; lo anotado o decidido sin bloquear sigue como en una sesión sola, porque
    // devolverlo le dejaba a quien construye un paso sin nada que hacer.
    if (ROLE === 'review' && blockers(review).length) return handBack(blockers(review), 'review-return')
    const unproven = await uncheckedOnCritical(review)
    if (unproven) return unproven
    if (blockers(review).length) {
      // «Sólo estos hallazgos» acota el alcance (R6) y por sí solo deja un cabo suelto: una corrección
      // tiene dependientes y no se anuncian —el conteo que enumeraba lo que cambió, el comentario que
      // describía la forma vieja, la fila que la afirmaba—. Es R29 leído al derecho: lo que deja de valer
      // se lleva puesto a quien lo daba por cierto, y eso vive casi siempre en otro archivo.
      //
      // Sin pedirlo, la vuelta siguiente rechaza por la deriva que la corrección acabó de crear, y como
      // la vuelta es una sola eso termina en `review-failed` sobre trabajo correcto. Medido: una
      // corrección agregó una mutación y un caso de prueba, y la re-revisión frenó porque la fila de
      // acciones humanas seguía diciendo el número viejo y dos comentarios seguían contando los casos
      // anteriores —corrida `wf_99130468-2c4`, 2026-09-17, sobre un banco desechable—. Traerlos no
      // amplía el alcance: es terminar la corrección.
      //
      // Y la vuelta ya no es una sola: una re-revisión `con-condiciones` cuyos bloqueantes son nuevos,
      // comprobados y traen su corrección entera —`fixable`— compra una corrección más, con tope de dos por
      // tarea. Medido sobre los diarios de esta máquina: 24 de 40 correcciones terminaban en `review-failed`
      // con un bloqueante que la primera pasada no había visto, y en la corrida que originó el 343 lo que
      // faltaba era una frase de un comentario. Lo que no declara `fixable`, y `bloqueado`, paran como antes.
      // Desde el 484 compra vuelta también lo que la re-revisión no confirmó corregido, aunque apruebe: su
      // corrección ya estaba pedida, y lo que se vuelve a mirar es si ocurrió.
      const ROUNDS = 2
      // El id es por vuelta (`r2-B1`) y no se reinicia: con dos vueltas, `B1` nombraría dos hallazgos distintos.
      const tagged = (texts, round) => texts.map((text, index) => ({ id: `r${round}-B${index + 1}`, text }))
      const listed = (items) => items.map((one) => `${one.id}: ${one.text}`).join('; ')
      // Al que corrige le llega además por qué sigue: el revisor no lo repite en concerns, y el motivo nuevo
      // («falta X») queda sólo en su evidence.
      const toFix = (items) => items.map((one) => `${one.id}: ${one.text}${one.still ? ` (sigue: ${one.still})` : ''}`)
        .join('; ')
      let pending = tagged(blockers(review), 1)
      for (let round = 1; pending.length; round += 1) {
        passed.push(...review.concerns.filter((one) => !one.blocking && !one.decision))
        // Las notas de Build van a DONE como supuestos, y la corrección puede volverlas falsas: sin preguntarlo, DONE
        // afirmaba la versión que Review mandó a deshacer (caso 511).
        const amended = await write(`Corregí sólo estos hallazgos con evidencia y actualizá el WIP: ${toFix(pending)}. `
          + 'Traé también lo que tu propia corrección deje desactualizado —un conteo, un comentario que '
          + `describa la forma vieja, una fila que la enumere— y nada más que eso.${WHERE} `
          + 'Al terminar, devolvé en dropped el número de cada nota de construcción que tu corrección dejó sin efecto, '
          + 'y en added las que tu corrección deja como supuesto nuevo. '
          + (buildNotes.length ? `Las notas: ${buildNotes.map((note, index) => `${index}: ${note}`).join(' · ')}.`
            : 'Hoy no hay ninguna.'),
          { label: 'review-fix', schema: AMENDED })
        if (!amended) return halt('agent-unavailable', 'la corrección no devolvió qué notas cambió')
        const dropped = new Set(amended.dropped || [])
        buildNotes = [...new Set([...buildNotes.filter((_, index) => !dropped.has(index)), ...(amended.added || [])])]
          .slice(0, INBOX_CAP)
        review = await run(`Volvé a revisar el diff corregido de ${task.id} contra su aceptación `
          + `—${task.acceptance}—. Antes, contestá en previous por cada hallazgo que se mandó a corregir: `
          + 'su id, fixed=true sólo si comprobaste en el diff que ya no está, y en evidence la línea que lo '
          + 'muestra. Si sigue, o no lo pudiste comprobar, fixed=false, y no lo repitas en concerns: ya vuelve a '
          + `corregirse con su id. ${listed(pending)}.${WHERE}${MANIFEST}`
          + `${VERDICT}${RULED}`
          + `${SURFACED()}`,
          { schema: REREVIEWED, label: 'review' })
        if (!review) return halt('agent-unavailable', 'la re-revisión no devolvió resultado')
        grounded(review)
        const unprovenAgain = await uncheckedOnCritical(review)
        if (unprovenAgain) return unprovenAgain
        reviewDecisions.push(...review.concerns.filter((one) => one.decision))
        suspected.push(...review.concerns.filter((one) => one.blocking && !one.decision && one.verified === false))
        heldOver.push(...older(review))
        // El id se compara sin mayúsculas: `R1-B1` mal escrito no puede comprar una vuelta sobre trabajo correcto.
        const key = (id) => String(id || '').trim().toLowerCase()
        const answers = new Map((review.previous || []).map((one) => [key(one.id), one]))
        const ok = (one) => answers.has(key(one.id)) && answers.get(key(one.id)).fixed === true
          && Boolean(String(answers.get(key(one.id)).evidence || '').trim())
        fixed.push(...pending.filter(ok).map((one) => one.text))
        // Lo que no se confirmó sigue pendiente con su id: sin respuesta no es corregido, es no mirado.
        const unconfirmed = pending.filter((one) => !ok(one))
          .map((one) => ({ ...one, still: String((answers.get(key(one.id)) || {}).evidence || '').trim() }))
        const again = fixes(review)
        const buys = round < ROUNDS && again.every((one) => one.fixable === true)
          && (!again.length || review.verdict === 'con-condiciones')
        if (review.verdict === 'bloqueado' || ((again.length || unconfirmed.length) && !buys)) {
          const open = unconfirmed.map((one) => `${one.id} sin confirmar corregido: ${one.text}`)
          return halt('review-failed', [...named(review), ...open].join('; ') || 'sin condiciones nombradas')
        }
        pending = [...unconfirmed, ...tagged(blockers(review), round + 1)]
      }
    }
    // Con reglas que rigen, aprobar sin nombrar contra cuáles es la misma falla que la de abajo en otro eje.
    if (governing.length && !(review.rules || []).length) {
      return halt('review-unbacked', 'aprobó el diff sin nombrar contra qué reglas revisó')
    }
    if (governing.length) log(`Review contra: ${review.rules.join(', ')}`)
    // Aprobar sin declarar qué se abrió no se arregla mandando a tocar código: falló quien revisó.
    if (!review.consulted.length) return halt('review-unbacked', 'aprobó el diff sin declarar qué inspeccionó')
    // Contra qué reglas se revisó va también a la entrada de DONE, y no sólo al journal: el journal muere
    // con la corrida y la entrada queda, así que sin esto no había cómo reconstruir contra cuáles se
    // revisó cuando alguien audita la entrega meses después (caso 122).
    // Lo que la revisión encontró y no le toca resolver va a la fila que una persona lee. No al INBOX, que
    // es para propuestas: quien lo lea ahí puede promoverlo, y esto no se promueve, se decide.
    //
    // Se acumula desde la primera pasada y no se lee sólo de la última: al corrector se le pasa nada más
    // lo que manda a corregir, así que nunca se entera de la decisión y no la puede cerrar. Leyendo sólo
    // la re-revisión, una decisión que el agente no repitiera desaparecía sin dejar rastro, y el mismo
    // camino la perdía entera cuando la revisión paraba antes de llegar acá.
    //
    // El tope es el mismo del INBOX y por la misma razón: una revisión que deja treinta filas en una tabla
    // que lee una persona no está priorizando (caso 101). Lo que no entra queda contado en el hecho.
    const decided = [...new Set(reviewDecisions.map((one) => one.detail))]
    const filed = decided.slice(0, INBOX_CAP)
    if (filed.length) {
      // La nota que devuelve viaja al hecho: sin ella la entrega afirma una fila que el disco no tiene,
      // que es el caso 087 entrando por otra puerta.
      // Retomar vuelve a pasar por Review, así que lo que la corrida anterior ya registró llega otra vez, con otras
      // palabras: el `Set` de arriba no lo ve, y la forma de la fila manda el repetido a un `-2` (caso 448).
      const note = await registerHuman(`Registrá en ${HUMAN} una fila por cada decisión que la revisión de `
        + `${task.id} dejó abierta, con qué la cierra y quién puede tomarla. El task nunca es `
        + `${task.id} —el porqué es el mismo que en Build—: va la épica, el hito o el recorrido al que `
        + `alcanza. Antes corré "node tools/ops.js human ${P}${runnerFlag()}" `
        + `desde ${ROOT}: una decisión que ya tiene una fila `
        + 'pendiente no se vuelve a registrar, aunque esté dicha con otras palabras.'
        + `${WHERE} No inventes responsables ni fechas: ${JSON.stringify(filed)}`, 'review-human')
      decidedNote = `${note}`
    }
    // El árbol de la tarea primero, que puede colgar de la raíz: si no, la entrada nombraría uno que al
    // cerrar ya no existe (caso 277).
    const seated = (one) => [tree && tree.work, tree && tree.path]
      .reduce((out, from) => (from ? out.split(from).join(declared) : out), one)
    // La raíz va resuelta: el árbol de la tarea si lo hay, y si no la saca el comando del servicio (caso 656).
    const repoArg = tree && tree.path ? shellArg(tree.path) : `--service ${shellArg(declared || '.')}`
    // Las reglas que declaró también se contrastan, enteras (caso 684): nombrarlas no es haberlas leído.
    const declaredRules = (review.rules || []).length ? ` --rules ${shellArg(review.rules.join(','))}` : ''
    const contrasted = required.length ? await clerk(`Corré "node tools/ops.js review-read ${repoArg} `
      + `--files ${required.join(',')}${declaredRules}${runnerFlag()}" `
      + `desde ${ROOT} y copiá found, why, unread y rules_unread de lo que `
      + 'imprima, también si sale con 1. No abras ningún archivo ni corras otra cosa.' + WHERE,
    { schema: REVIEW_READ, label: 'review-read' }) : null
    reviewFact = `${review.verdict} por ${cast.review}, sobre `
      + review.consulted.map((one) => local(seated(one))).join(', ')
      + (filed.length ? ` · ${filed.length} decisión(es) registrada(s)${decidedNote}` : '')
      + (decided.length > filed.length ? ` · ${decided.length - filed.length} decisión(es) sin volcar` : '')
      + ((review.rules || []).length ? ` · reglas: ${review.rules.join(', ')}` : '')
      + ` · llamadores: ${(review.callers || []).length
        ? unsplit(review.callers.map((one) => local(seated(String(one))))) : 'sin declarar'}`
    if (required.length) {
      reviewFact += !contrasted ? ' · opened declarado, no comprobado (el contraste no devolvió resultado)'
        : !contrasted.found ? ` · opened declarado, no comprobado (${contrasted.why || 'sin transcripción'})`
          : contrasted.unread.length ? ` · la transcripción no muestra leídos: ${contrasted.unread.join(', ')}`
            : ' · la transcripción muestra leído todo el diff'
      if (contrasted && contrasted.found && (contrasted.rules_unread || []).length) {
        reviewFact += ` · la transcripción no muestra leídas enteras las reglas: ${contrasted.rules_unread.join(', ')}`
      }
    }
    // Qué superficie crítica tocó, dicho siempre: «no toca ninguna» también es lo que se miró. Y si la tabla
    // está sin declarar se dice acá, que es lo que llega a `done/`, en vez de suponer que no hay ninguna.
    reviewFact += review.critical ? ` · toca la superficie crítica ${review.critical}`
      : surfaces.length ? ' · no toca superficies críticas' : ''
    if (planning.surfacesPending) reviewFact += ' · «Qué no se puede romper» tiene filas sin declarar'
    // El tope y el conteo de lo que no entra son los del INBOX, más abajo, y por la misma razón.
    if (fixed.length) {
      reviewFact += ` · corregido: ${fixed.slice(0, INBOX_CAP).join(' | ')}`
        + (fixed.length > INBOX_CAP ? ` · y ${fixed.length - INBOX_CAP} más` : '')
    }
    // Lo que no impide entregar no manda a tocar código, y tampoco desaparece: la mejora opinable que se
    // corrige a las apuradas cuesta una vuelta y un riesgo que nadie pidió. Va a Propuestas y no a
    // Lecciones porque lo que la revisión anotó es un cambio del producto —su evidencia es la de la
    // tarea, que queda en `done/`—; Lecciones es sobre cómo trabajamos, y ahí el hallazgo queda
    // esperando una promoción que nadie va a hacer.
    // De qué vía salió cada una: este recorrido, la tarea que la dejó anotada y la fecha del motor. La
    // arma el recorrido, que es el único de los dos que sabe las tres cosas (caso 115).
    const origin = inboxOrigin('autobuild', task.id, planning.today)
    // Lo marcado como decisión ya tiene destino y no se duplica acá: escrito en los dos lados, además de
    // aparecer dos veces, le come una ranura del tope a una propuesta que sí lo era.
    // Un bloqueante sin comprobar cae acá y no en la corrección, marcado: quien lo lea sabe que es una
    // sospecha y no un defecto establecido.
    // La constancia —lo que se miró y dio bien— no propone nada: va al hecho de revisión y no al INBOX, donde
    // le comía una ranura del tope a lo que sí era una propuesta. Se compara contra `false` para que un
    // hallazgo que no lo declare siga yendo al INBOX, que es donde alguien lo lee.
    const isRecord = (one) => !one.blocking && !one.decision && one.proposes === false
    const records = [...new Set(review.concerns.filter(isRecord).map(cite))]
    if (records.length) {
      reviewFact += ` · constató: ${records.slice(0, INBOX_CAP).join(' | ')}`
        + (records.length > INBOX_CAP ? ` · y ${records.length - INBOX_CAP} más` : '')
    }
    // Lo heredado va primero: es un bloqueante que nadie va a corregir, y al final lo cortaba el tope.
    const noted = [...new Set([...heldOver.map((one) => withOrigin(`[ya estaba] ${cite(one)}`, origin)),
      ...[...review.concerns, ...suspected, ...passed]
        .filter((one) => !one.decision && !isRecord(one) && (!one.blocking || one.verified === false))
        .map((one) => withOrigin(`${one.blocking ? '[sin verificar] ' : ''}${cite(one)}`, origin))])]
    const kept = noted.slice(0, INBOX_CAP)
    // Lo que pasa del tope no se escribe y tampoco desaparece: queda contado en el hecho de revisión, que
    // viaja a `done/`. Una revisión que anota treinta y seis cosas no está priorizando, y el INBOX no las
    // iba a leer (caso 101).
    if (noted.length > kept.length) {
      reviewFact += ` · ${noted.length - kept.length} anotado(s) sin volcar al INBOX`
    }
    // Se escribe después de QA y no acá: «no se vio el rojo previo» salía publicado sobre un rojo que Build ya había
    // declarado o que QA corría minutos después (caso 607). Qué nota contestan los hechos lo decide quien escribe.
    if (kept.length) {
      unwritten = async () => {
        unwritten = null
        await write(`Registrá en ${inboxWhere(notes(), 'Propuestas')} lo que la revisión de ${task.id} dejó ` +
          `anotado sin frenar la entrega, sin promover ninguna. ${INBOX_FILES} ` +
          `${inboxAsk(['Propuestas'], planning.inbox, origin)} ${ranAfterReview()} ` +
          `Lo anotado: ${JSON.stringify(kept)}`, { label: 'review-noted' })
      }
    }
  }

  phase('Verify')
  // Lo declarado `(fuera de verify: …)` se separa acá y no se le explica a Verify: la aceptación es texto
  // conocido antes de preguntar, y dejar que el modelo reconozca la marca en la respuesta es apostar a que
  // enumere los criterios con el mismo corte. `check` ofrecía la marca y el recorrido la mandaba igual,
  // así que la condición terminaba en `uncovered` y la corrida en `verify-hollow` (caso 195).
  const conditions = acceptanceConditions(task.acceptance)
  const outOfVerify = conditions.filter((one) => OUT_OF_VERIFY.test(one))
  const checkable = outOfVerify.length
    ? conditions.filter((one) => !OUT_OF_VERIFY.test(one)).join('; ')
      || 'ninguna: todas se declararon fuera de verify'
    : task.acceptance
  // Lo declarado fuera de verify tampoco frena cuando Verify lo trae igual. No se le manda, pero la tarea
  // entera está en el WIP y en la cola, así que la lee de ahí y la devuelve sin cubrir: en una corrida real
  // `verify-hollow` paró por «el job e2e del CI queda en verde», que la aceptación marcaba fuera (caso 290).
  // Verify la reescribe a su modo —le pone número, le saca la marca—, así que se compara por palabras.
  const wordsIn = (text) => new Set(String(text).replace(OUT_OF_VERIFY, ' ').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 3))
  const sameWords = (one, other) => {
    const said = wordsIn(one)
    const declared = wordsIn(other)
    const shared = [...said].filter((word) => declared.has(word)).length
    return shared > 0 && shared >= 0.6 * Math.min(said.size, declared.size)
  }
  const declaredOut = (criterion) => outOfVerify.some((condition) => sameWords(criterion, condition))
  // La causa se pide por criterio. Atada al diff —`no-surface` sólo si la tarea no tocaba nada ejecutable—,
  // la condición que se cumple en un documento salía `missing-test` apenas viajaba con código: el rebote
  // pedía una prueba para prosa, y o la conseguía o la corrida paraba en `verify-hollow` (caso 345). Lo que
  // sigue sosteniendo que no se use para cerrar código sin pruebas es `check`, que juzga el `n/a` entero
  // contra lo que tocó el commit; en la tarea mixta, cada `n/a` queda en `done/` con su razón al lado.
  const VERIFY_ASK = `${asRole(cast.verify)}${RESUMED_TREE}Abrí el fuente de los tests que la tarea agregó o ` +
    `cambió y ` +
    `contrastá cada criterio ` +
    `de aceptación contra sus aserciones: en uncovered va el criterio que ningún test codifica, con su causa ` +
    `—missing-test si el test falta o no asercia la propiedad, ambiguous si el criterio no dice qué habría ` +
    `que aserciar, no-surface si ese criterio se cumple en un artefacto que no se ejecuta (un archivo que ` +
    `termina en ${NON_EXECUTABLE.join(', ')}, un comentario o una decisión escrita), y con reason diciendo ` +
    `cuál y dónde quedó—. La causa es de cada criterio y no de la tarea: que el diff toque código no vuelve ` +
    `missing-test al que se cumple en un documento, y el criterio que describe una conducta del código es ` +
    `missing-test aunque el resto de la tarea sea documentación. En ` +
    `covered va cada criterio que un test sí codifica, por partes: en file, la ruta del archivo de pruebas ` +
    `desde la raíz de ${task.service}; en name, el nombre de la prueba tal como está escrito en ese archivo ` +
    `—el texto de su it, test o función, sin los describe que la contienen ni lo que el runner le agrega al ` +
    `mostrarla—; y en note, sólo si hace falta, una aclaración corta. Una entrada por prueba: si dos pruebas ` +
    `cubren un criterio, van dos. Si lo que lo cubre no es un archivo de pruebas, file va vacío y name dice qué. ` +
    `Un test que pasa sin aserciarla no la cubre. Después corré los gates reales de ${task.service}.${WHERE} ` +
    // Descubrir la puerta es trabajo de modelo repetido en cada tarea sobre una respuesta que no cambia,
    // y encima adivinable: el proyecto la declara en `verify` y ahí deja de adivinarse. Cuando no la
    // declara se vuelve a descubrir, que es lo que pasaba siempre.
    (contract.gates && contract.gates.length
      ? `El proyecto las declara y no hay que descubrirlas —${contract.gates.join(' · ')}—: corré la de ` +
        `la raíz que contiene ese servicio, tal cual y desde esa raíz. Si falla por algo que la tarea no ` +
        `tocó, decilo en vez de arreglarlo. ` +
        // La puerta nombra al servicio por su ruta en la raíz, y en una línea esa ruta es el checkout que
        // comparten todas: corrida tal cual da verde sobre un código que no tiene la tarea (caso 276).
        (tree ? `Esa puerta nombra al servicio por su ruta en la raíz, que acá es el checkout compartido y ` +
          `no tiene este trabajo: corré el mismo comando con esa ruta cambiada por ${tree.work}, y reportá ` +
          `el comando como lo corriste. Un verde sobre el checkout compartido no cuenta. ` : '')
      : `El proyecto no declara con qué se verifica, así que descubrilo: primero las instrucciones del ` +
        `repositorio, después el test, lint, typecheck y build que apliquen. `) +
    `Leé los exit codes de verdad. ` +
    `passed=true exige comandos corridos y ninguna regresión causada por la tarea. Marcá ranTests en el ` +
    `comando que haya corrido las pruebas, sea cual sea su nombre. ` +
    `Aceptación: ${checkable}.`
  const askVerify = async () => {
    tried.verify = true
    const answer = await run(VERIFY_ASK, { schema: VERIFY, label: 'verify' })
    if (answer) gatesSeen = answer
    return answer
  }
  verified = await askVerify()
  if (!verified) return halt('agent-unavailable', 'Verify no devolvió resultado')
  // Un criterio que nadie sabe cómo aserciar no es trabajo que falta sino una definición que falta, y
  // definirla acá sería inventarla. Escribir la prueba que falta, en cambio, es trabajo del recorrido:
  // hacer parar a una persona por eso le cobra una interrupción por algo que se resolvía solo.
  const haltIfAmbiguous = async () => {
    const ambiguous = verified.uncovered
      .find((entry) => entry.cause === 'ambiguous' && !declaredOut(entry.criterion))
    if (!ambiguous) return null
    const note = await registerHuman(
      `Registrá ${task.id} en ${HUMAN}: el criterio "${ambiguous.criterion}" no dice qué habría ` +
      `que aserciar, y hace falta la decisión que lo fija.`, 'verify-human', task.id)
    // Con los gates además en rojo, eso viaja en la misma parada: quien define el criterio y relanza no
    // tiene por qué enterarse recién ahí.
    const red = verified.passed ? '' : ` · además los gates no pasaron: ${verified.details}`
    return halt('acceptance-ambiguous', `${ambiguous.criterion}${note}${red}`)
  }
  const vague = await haltIfAmbiguous()
  if (vague) return vague
  // Lo que no tiene superficie no frena ni rebota: viaja a Done, que lo escribe como `tests: n/a`. Se filtra
  // por exclusión y no por `missing-test` para que una causa que no se conozca siga frenando (R27).
  //
  // Salvo cuando es todo lo que hay y la tarea escribió pruebas: ahí `no-surface` en cada criterio contradice
  // al propio Build, y `check` lo rechazaría recién en Done, con el trabajo entero hecho. Frena acá.
  const allNoSurface = () => build.redFirst.length > 0 && !(verified.covered || []).length
    && verified.uncovered.every((entry) => entry.cause === 'no-surface')
  const lacking = () => verified.uncovered
    .filter((entry) => (entry.cause !== 'no-surface' || allNoSurface()) && !declaredOut(entry.criterion))
  // Cada pasada es un veredicto independiente sobre la misma aceptación, y la que sigue a las pruebas
  // faltantes puede traer sin cubrir un criterio que la anterior dio por cubierto. Frenar ahí paraba la
  // corrida por algo que nunca se le pidió a nadie: en los diarios de corridas, 12 de 39 segundas pasadas
  // (caso 346). Lo que aparece recién ahí compra una vuelta más, y una sola. Lo que ya se pidió y sigue
  // faltando no la compra —también cuando viene junto a uno nuevo—: esa prueba ya se intentó escribir. Y
  // tampoco la compra lo que no es una prueba que falte: un criterio ambiguo pide una definición, no un test,
  // y sale del bucle para parar como el de la primera pasada: antes de mirar si los gates pasaron, igual
  // que ahí. Con los gates en rojo además, lo que falta sigue siendo la definición.
  const VERIFY_ROUNDS = 2
  const asked = []
  const askedAlready = () => lacking().some((entry) => asked.some((one) => sameWords(one, entry.criterion)))
  const writable = (round) => round === 1 || lacking().every((entry) => entry.cause === 'missing-test')
  // Quien revisa no escribe pruebas ni arregla un gate: lo que falta es de quien construye, y escrito acá quedaba fuera
  // de todo commit. Se pregunta antes del bucle que las escribe, con los gates en rojo o en verde.
  if (ROLE === 'review' && (verified.passed === false || lacking().length)) {
    const red = verified.passed === false ? [`los gates no pasan sobre lo commiteado: ${verified.details}`] : []
    return handBack([...red,
      ...lacking().map((entry) => `sin prueba que lo codifique: ${entry.criterion}`)], 'verify-return')
  }
  for (let round = 1; round <= VERIFY_ROUNDS && lacking().length && !askedAlready() && writable(round); round += 1) {
    const missing = lacking().map((entry) => entry.criterion)
    await run(`${asRole(cast.build)}Escribí sólo las pruebas que faltan en ${task.id}, con el mismo rojo ` +
      `previo, y no toques el código de producción: ${missing.join('; ')}`,
      { label: 'missing-tests' })
    asked.push(...missing)
    verified = await askVerify()
    if (!verified) {
      return halt('agent-unavailable', 'la pasada de Verify que sigue a las pruebas faltantes no devolvió resultado')
    }
  }
  if (asked.length) {
    const vagueLater = await haltIfAmbiguous()
    if (vagueLater) return vagueLater
  }
  if (!verified.passed || !verified.commands.length) return halt('verify-failed', verified.details)
  // Verde por ausencia: los gates pasaron y ninguno corrió las pruebas que esta tarea escribió. El exit
  // code de lint o de build no dice nada del comportamiento, y la corrida cerraba igual.
  const ranTests = verified.commands.some((entry) => entry.ranTests || RUNS_TESTS.test(entry.cmd))
  if (build.redFirst.length && !ranTests && ROLE === 'review') {
    return handBack([`${task.id} declara pruebas en rojo y ningún gate corrió una`], 'verify-return')
  }
  if (build.redFirst.length && !ranTests) {
    return halt('verify-untested', `${task.id} escribió pruebas y ningún gate corrió una`)
  }
  if (lacking().length) {
    return halt('verify-hollow', `sin test que lo codifique: ${lacking().map((e) => e.criterion).join('; ')}`)
  }
  const noSurface = verified.uncovered.filter((entry) => entry.cause === 'no-surface')
  // La traza la arma el recorrido, siempre igual: `archivo › «nombre» — aclaración`. Así `ops evidence` lee el
  // archivo y el nombre sin adivinar dónde termina uno y empieza la prosa. Lo que partiría esa forma no viaja
  // adentro: el `;` separa trazas en `tests:`, `»` cierra el nombre, y `›` separa el archivo.
  const plain = (text) => String(text || '').replace(/\s+/g, ' ').replace(/;/g, ',').trim()
  // La ruta como está en disco desde su raíz: sin el prefijo de la máquina ni el del árbol de la tarea, y sin
  // cambiarlo por el nombre del servicio, que puede no ser el de su carpeta. `ops evidence` busca por cómo
  // termina la ruta.
  const roots = [tree && tree.work, tree && tree.path, ...(ROOT.startsWith('/') ? homes() : []).map(([from]) => from)]
  const fromRoot = (file) => roots.filter(Boolean)
    .reduce((out, from) => (out.startsWith(`${from}/`) ? out.slice(from.length + 1) : out), file)
  const covered = (verified.covered || []).map(({ criterion, file, name, note }) => {
    const where = fromRoot(plain(String(file || '').replace(/[›«»]/g, ''))).replace(/^\.\//, '')
    const what = plain(name).replace(/»/g, '"')
    // Una ruta con espacios no cabe en la forma, y sin nombre no hay prueba que buscar: van en la aclaración.
    const loose = where && (/\s/.test(where) || !what)
    const said = [loose ? `archivo: ${where}` : '', plain(note), `criterio: ${plain(criterion)}`]
      .filter(Boolean).join(' · ')
    return { criterion, trace: `${where && !loose ? `${where} › ` : ''}${what ? `«${what}» — ` : ''}${said}` }
  })
  const onlyDocument = noSurface.length > 0 && !covered.length

  // QA ejercita comportamiento, y lo mecánico no lo cambia: el valor literal que la aceptación nombra
  // ya lo comprobó Verify contra el test, y en `directo` además lo mira el revisor que nombra el cast.
  qa = { passed: true, evidence: 'carril mecánico: la aceptación queda comprobada en Verify' }
  if (!mechanical && ROLE !== 'build') {
    phase('QA')
    tried.qa = true
    qa = await run(onlyDocument
      ? `${asRole(cast.qa)}${task.id} no tiene superficie ejecutable: comprobá que el documento existe y cubre ` +
        `cada elemento que la aceptación enumera, y en evidence decí cuáles encontraste y dónde. ` +
        `Aceptación: ${checkable}.`
      : `${asRole(cast.qa)}${RESUMED_TREE}${lite
        ? 'Hacé la comprobación de aceptación real más barata'
        : 'Ejercitá el comportamiento real que ve quien lo usa'} para ` +
      `${task.id}. Las pruebas unitarias solas no son QA. Levantá el mínimo runtime necesario y bajalo ` +
      `después. Aceptación: ${checkable}.${WHERE}` + QA_GUIDE
      + (unrun.length ? ' El build declaró estas mutaciones y no las corrió. Corré cada una en una copia '
        + 'desechable del repositorio, nunca en el árbol de trabajo, y reportala en mutations con red=true si '
        + `la prueba que nombra se puso roja y la salida que lo muestra en output: ${JSON.stringify(unrun)}. `
        + 'Una que no se ponga roja no hace fallar el QA: se reporta con red=false.' : ''),
      { schema: QA, label: 'qa' },
    )
    if (!qa) return halt('agent-unavailable', 'QA no devolvió resultado')
    if (ROLE === 'review' && !qa.passed) return handBack([`QA en rojo: ${qa.evidence}`], 'qa-return')
    if (!qa.passed) return halt('qa-failed', qa.evidence)
  }
  if (unwritten) await unwritten()

  // Lo que pasó con cada mutación declarada, dicho siempre: la que se puso roja, la que sobrevivió y la que
  // nadie corrió —porque el carril no pasa por QA, o porque QA no la reportó— se leen distinto en `done/`.
  const ranMutations = (qa.mutations || []).slice(0, unrun.length)
  const mutationFact = unrun.length ? [
    ...ranMutations.map((one) => `${one.detail}: ${one.red ? 'roja' : 'SOBREVIVIÓ, la prueba no la ve'}`
      + (one.output ? ` (${one.output})` : '')),
    ...(unrun.length > ranMutations.length
      ? [`${unrun.length - ranMutations.length} declarada(s) sin correr`] : []),
  ].join(' | ') : ''

  phase('Commit')
  // En el rol de revisión el commit ya existe, y es el de quien construyó: Done lo cita (caso 430).
  let commit = handed || (contract.commitPerTask ? await run(
    `${asRole(OWNERS.commit)}Encontrá el repositorio git dueño de ${task.service}, inspeccioná status y diff, ` +
    `stageá por nombre los archivos de la tarea, creá un solo Conventional Commit con el footer ` +
    `"Task: ${task.id}" y después verificá log y status. ${NO_REWRITE} Reportá lo que quedó suelto ` +
    `y no era de la tarea. En repo, la salida de git rev-parse --show-toplevel en ese repositorio.` +
    `${tree ? '' : WHERE} Si un guard frena el commit pidiendo la aprobación de una persona, no la pidas ni la ` +
    `esquives: committed en false, y en needsApproval las rutas que nombra.` +
    `${TWO_COMMANDS}${MESSAGE_OF(task.id)}${BRANCHED(task.id, tree, usedBranches)}${OPERATOR()}`,
    { schema: COMMIT, label: 'commit' },
  ) : { committed: true, reason: 'runner.commitPerTask está apagado' })
  if (!commit) return halt('agent-unavailable', 'Commit no devolvió resultado')
  // Una aprobación pendiente no es un bloqueo: el trabajo está verificado y stageado, y lo único que falta es que
  // una persona apruebe. Es la única parada sin commit de planning, y a propósito: el índice tiene el trabajo de la
  // tarea, así que ese commit se lo llevaba puesto o lo frenaba el mismo guard, y el «block» que dejaba había que
  // deshacerlo al cerrar (caso 383). Tampoco deja fila: el WIP y el reclamo son el estado que se reanuda, y una fila
  // que nadie resuelve al reanudar queda pendiente sobre una tarea ya cerrada.
  if (!commit.committed && (commit.needsApproval || []).length) {
    return stop('commit-needs-approval', `el commit de ${task.id} toca ${commit.needsApproval.join(', ')}, que pide `
      + `la aprobación de una persona: aprobalas en ${P}/.ops-approval, una por línea, y reanudá. El trabajo quedó `
      + 'stageado.')
  }
  // Sin nada que commitear, el trabajo puede estar ya en commits de la tarea: el de una corrida cortada después del
  // commit, o el arreglo que una persona commiteó con el pie. Cuenta lo que la devolución no vio; sin pie no se
  // entrega, porque la revisión busca por él y juzgaría lo devuelto sin el arreglo (caso 753).
  if (!commit.committed && !handed && contract.commitPerTask) {
    const found = await clerk(`No commitees nada. En el repositorio git dueño de ${task.service} corré primero `
      + `"git status --porcelain --untracked-files=all": si trae algo fuera de ${P}, clean=false, committed=false y `
      + 'en reason lo que trae, y no sigas. Si no, clean=true, y corré '
      + `${TASK_LOG(null)} y "git branch --show-current", los dos con git -C <raíz del repositorio> y no con cd.`
      + `${WHERE} Del log quedate con los hashes que, entre sus valores separados por coma, uno es `
      + `exactamente ${task.id}. Leé ${P}/${planning.wipFile}: si su sección "## Bloqueos" trae líneas `
      + '"Devuelta sobre: …", sacá de esos hashes los que nombra la última, comparando por prefijo: un hash corto '
      + 'puede crecer un carácter entre una corrida y otra. Si queda alguno, committed=true, en hash '
      + 'los que quedan en ese orden separados por "; ", branch, en live si es una rama viva —'
      + `${LIVE()}—, y en repo la salida de git rev-parse --show-toplevel en ese repositorio; si no, committed=false `
      + 'y en reason lo que devolvió el log.', { schema: COMMITTED, label: 'committed' })
    if (!found) return halt('agent-unavailable', `la búsqueda de lo ya commiteado de ${task.id} no devolvió resultado`)
    if (found.clean && found.committed && String(found.hash || '').trim()) commit = found
    else if (found.clean) {
      return halt('commit-failed', `${commit.reason || 'no se commiteó nada'}. Tampoco hay un commit de ${task.id} `
        + `con el pie "Task: ${task.id}" que una devolución no haya visto: si el arreglo lo commiteaste vos, agregale `
        + 'ese pie y reanudá.')
    } else {
      return halt('commit-failed', `${commit.reason || 'no se commiteó nada'}. No se buscó lo ya commiteado de `
        + `${task.id} porque el árbol tiene cambios sin commitear: ${found.reason || 'sin detalle'}`)
    }
  }
  if (!commit.committed) return halt('commit-failed', commit.reason)
  // El commit ya existe, así que esto no lo evita: lo que evita es que la entrada de DONE lo dé por bueno
  // y la corrida siguiente arranque sobre una rama viva adelantada del remoto.
  if (commit.live && !contract.commitToLiveBranch) {
    return halt('commit-failed', `el commit ${commit.hash || ''} de ${task.id} quedó en la rama viva `
      + `${commit.branch || ''}: movelo a una rama propia antes de reanudar`)
  }

  // Quien construye entrega acá: verificado y commiteado, con el WIP en `phase: Review` para quien revisa (caso 430).
  // La reserva no se suelta y nada va a `done/`: la tarea sigue siendo suya hasta que la otra sesión la cierre.
  if (ROLE === 'build') {
    const evidence = { redFirst: build.redFirst,
      discovered: build.discovered.filter((one) => ['edge', 'mutation', 'note'].includes(one.kind)) }
    await scribe(`Dejá en Review el phase del frontmatter de ${P}/${planning.wipFile}, y agregá al final del archivo `
      + `una sección "${EVIDENCE}" con este JSON en un bloque de código, tal cual: ${JSON.stringify(evidence)}. Si ya `
      + 'hay una —la de una entrega anterior, antes de una devolución—, queda una sola: un JSON con los redFirst y los '
      + 'discovered de kind edge y mutation de la de antes seguidos de éstos, y con kind note sólo los de esta '
      + 'entrega. '
      + `Nada más: ni los pasos, ni el plan, ni ${P}/done/, ni `
      + `${queueFile()}, ni la reserva.`, { label: 'handoff' })
    const delivered = await readContext()
    if (!delivered || !/^review$/i.test(unquoted((delivered.wip || {}).phase))) {
      return halt('wip-not-persisted', `${task.id} quedó commiteada y su WIP no quedó en phase: Review`)
    }
    return halt('review-pending', `${task.id} quedó construida, verificada y `
      + `${commit.hash ? `commiteada (${commit.hash})` : `sin commit (${commit.reason || 'no devolvió hash'})`}, `
      + `con el WIP en phase: Review. La revisa otra sesión con /autobuild${LINE ? ` ${LINE}` : ''} --role review.`
      // En el árbol de tareas otra persona la revisa por el PR, que abre la persona después de empujar (caso 601).
      // La rama es la que se commiteó, que puede no ser task/<id>: la de una línea, o la viva. Sin commit no hay qué
      // empujar, y no se manda a hacerlo.
      + (planning.base && commit.hash ? ' Para que la revise otra persona: empujá '
        + `${commit.branch || `task/${task.id}`}, abrí el PR y publicalo con "ops review ${P} ${task.id}`
        + `${commit.branch ? ` --branch ${commit.branch}` : ''} --pr <url>".` : ''),
    `hand ${task.id} to review`)
  }

  phase('Done')
  // El árbol de la tarea ya no existe y su rama se renombró al commitear, pero la revisión y la verificación
  // los citan como los vieron. A `done/` va lo que quedó: el servicio como lo nombra la tarea y la rama del
  // commit. Si no, la entrada nombra una rama que el repositorio no tiene y una ruta de esta máquina
  // (caso 277).
  const settled = (text) => (tree ? [[tree.work, declared], [tree.path, declared], [tree.branch, commit.branch]]
    .reduce((out, [from, to]) => (from && to ? out.split(from).join(to) : out), text) : text)
  // La crítica corrió acá, o el carril no la corre, y entonces es un hecho. Si la corrió la sesión que construyó, está
  // en el WIP, y eso va como pedido aparte: entre los hechos, que se copian textuales, se lee como el valor a copiar.
  const critiqueFact = critiqued || (lite || mechanical ? `n/a — el carril ${lane} no corre Critique` : '')
  // `review` y `critique` se piden textuales: en una corrida real el agente resumió el hecho de revisión y
  // perdió las reglas, la decisión y la superficie crítica, mientras el prompt —lo que mide el arnés— sí
  // las traía (caso 211).
  //
  // El agente escribe lo que juzga y `ops done` hace el resto: la cola, el hito, la épica, el WIP en IDLE, la reserva
  // y `check --closed`, validando la entrada entera antes de escribir nada. Esa mecánica estaba acá en prosa,
  // implementada otra vez, y ya había divergido del comando (caso 538).
  //
  // El archivo de los campos lo ubica `--draft`, siempre en un directorio nuevo.
  const closer = await scribe(settled(
    `Cerrá ${task.id} de forma atómica con ops done. Primero corré "cd ${ROOT} && node tools/ops.js done ${P} ` +
    `${task.id} --draft${runnerFlag()}", que imprime la ruta de un archivo que todavía no existe, y escribilo con la ` +
    'herramienta de archivos, en esa ruta exacta, con lo que juzgás del cierre: cada campo en ' +
    'una sola línea «campo: valor», con las trazas de tests y las entradas de decisions separadas por «; ». Los ' +
    'campos son ' +
    'done, qa, tests, commit, review y critique, más decisions si corresponde; acept, fecha y lane no van, porque ' +
    `ops done los saca del disco. Después corré "cd ${ROOT} && node tools/ops.js done ${P} ${task.id} --fields <esa ` +
    `ruta>${ON_LINE}${crossed ? ' --reviewer' : ''}${runnerFlag()}", tal cual y en un solo comando: ` +
    `escribe ${doneFile(task.id)}${crossed ? ` con owner ${crossed.owner} y reviewer vos` : ''}, ` +
    `${planning.base ? 'deja la tarea en su hito del árbol de tareas sin tocar la épica' : 'saca la tarea de la cola, '
      + 'cierra el hito y la épica si corresponde'}, deja ${P}/${planning.wipFile} en status IDLE, ` +
    `${crossed ? `no toca la reserva de ${crossed.owner}` : 'suelta la reserva'} y ` +
    // El WIP que deja en IDLE es el de quien lo corre, y quién es sale de la carpeta: corrido desde otra, en una
    // corrida real cerró la tarea y dejó el WIP de esta sesión apuntándola, como de otra (caso 538).
    `corre check --closed. Si dice que ${planning.wipFile} es de otra sesión, lo corriste desde otra carpeta: volvé ` +
    `a correrlo desde ${ROOT}, que no reescribe la entrada y deja ese WIP en IDLE. ` +
    // En el árbol el comando publica lo que otra persona espera (caso 593); lo demás lo publica quien lanzó la corrida.
    (planning.base ? 'En el árbol de tareas, ops done publica solo el cierre que otra persona espera; si avisa que no '
      + 'se publicó o sugiere ops tasks sync --now, no lo corras ni lo arregles desde acá: decilo. ' : '') +
    'Si dice «No se ' +
    'escribió nada», corregí el campo que nombra, sin cambiar los hechos, y volvé a correrlo; si escribió y el ' +
    'check del final queda en rojo, no toques la entrada y decí qué marcó, que lo mira el cierre de la corrida; si ' +
    'se niega por otra razón —la tarea es de otra línea, o hay una entrada que no la cierra—, no lo fuerces y ' +
    'decilo; si sale con 2, el comando quedó mal armado: revisá la tarea y la ruta de --fields. ' +
    'review y critique van textuales, copiados de estos hechos sin ' +
    'resumir ni recortar: son lo que después se audita, y un resumen elige qué perder. ' +
    // `done` y `qa` no van textuales, y hay que decirlo: lo que llega se escribió con la tarea abierta. Sin
    // decirlo dependía de que quien escribe lo acomodara por su cuenta, y cuando en 0.103.4 cambió quién
    // escribe, la entrada pasó a decir «sin commit ni push» al lado de su commit, con la ruta de la máquina
    // (caso 301).
    'done y qa no van textuales: se escribieron con la tarea abierta y la entrada se lee con la tarea cerrada. ' +
    'En done decí qué quedó entregado —qué archivos cambiaron y qué hace cada cambio, y los comandos de verify ' +
    'con su salida—, sin lo que build contaba de su momento: que no había commit, en qué fase estaba, qué pasos ' +
    'del WIP tildó o qué no tocó. En qa, el veredicto y lo observado, sin presentar al cargo ni citar su ' +
    'contrato. En qa se conservan el tipo de evidencia de cada criterio, lo preexistente y cada [supuesto: …] tal ' +
    'cual: es lo que quien revisa tiene que confirmar. ' +
    `En done, qa, tests y decisions las rutas van relativas, empezando en ${declared}/, nunca la ruta ` +
    'absoluta de esta máquina. No agregues nada que no esté en estos hechos. ' +
    (critiqueFact ? '' : 'critique es la sección ## Crítica del WIP, copiada sin cambiarle nada; si el WIP no la '
      + 'tiene, n/a — no quedó registrada. ') +
    (buildNotes.length ? 'Cada entrada de notas-de-build va en decisions, con [supuesto: …]. ' : '') +
    `En decisions no nombres una fase ni un cargo ` +
    `que no figure en estos hechos. Hechos: ` +
    `review=${reviewFact}; ${critiqueFact ? `critique=${critiqueFact}; ` : ''}fases=${ran.join(' → ')}; ` +
    `build=${buildFact}; ` +
    (buildNotes.length ? `notas-de-build=${JSON.stringify(buildNotes)}; ` : '') +
    `verify=${JSON.stringify(verified.commands)}; cubiertos=${JSON.stringify(covered)}; ` +
    (noSurface.length ? `sin-superficie=${JSON.stringify(noSurface.map(({ criterion, reason }) => ({
      criterion, reason: reason || 'no se ejecuta' })))}; ` : '') +
    (outOfVerify.length ? `fuera-de-verify=${JSON.stringify(outOfVerify)}; ` : '') +
    `qa=${qa.evidence}${mutationFact ? ` · mutaciones: ${mutationFact}` : ''}; ` +
    // El sufijo es el del contrato de DONE, `(repo@rama)`: `check` saca de ahí en qué repositorio buscar el
    // commit, y escrito en prosa lo leía como si no nombrara ninguno. Con varios —los de una tarea devuelta—, cada
    // uno lleva el suyo, separados por «; » como pide R8.
    `commit=${commit.hash && commit.branch ? String(commit.hash).split(/;\s*/).map((hash) =>
      `${hash} (${declared}@${commit.branch})`).join('; ') : commit.hash || commit.reason}` +
    `${commit.branch ? `, con ${String(commit.hash || '').includes(';') ? 'cada' : 'ese'} sufijo copiado tal cual`
      : ''}. ` +
    `En tests rastreá cada criterio con lo que cubiertos le asigna: la etiqueta del criterio, « → » y su ` +
    `trace copiada tal cual, sin agregarle ni sacarle nada —ya trae el archivo, el nombre de la prueba y la ` +
    `aclaración—` +
    (noSurface.length ? ', y los de sin-superficie con tests: n/a — <razón>' : '') +
    (outOfVerify.length ? '; cada condición de fuera-de-verify queda cumplida en tests, qa o commit' : '') + '. ' +
    'Cada traza de tests empieza con «A →» o «C<n> →» y sigue con la prueba; la condición, si la nombrás, va ' +
    'después. Si ops done marca la entrada de otra ' +
    // En una corrida real quien cerraba una tarea «arregló» la entrada de otra y le sacó una condición de la
    // traza: evidencia ajena editada de paso, y commiteada con el cierre de la propia (caso 310).
    'tarea, no la toques: es evidencia que no escribiste, y la mira el cierre de la corrida.'),
    { label: 'done' },
  )
  closers.set(task.id, (typeof closer === 'string' ? closer : '').replace(/\s+/g, ' ').trim().slice(0, 400))
  // El cierre deja la cola, `done/`, las acciones humanas y el INBOX escritos, y nadie los commiteaba: cada
  // corrida terminaba con la instancia sucia y preguntándole a la persona dónde iba eso (caso 266). Va con
  // el mismo interruptor que el commit del producto y con la regla de ramas de planning: una sola rama de
  // trabajo que se acumula, nunca una por tarea.
  //
  // No frena: la tarea ya se entregó, y lo que quedó sin commitear se dice. Frenar acá dejaría una entrega
  // completa reportada como parada.
  if (contract.commitPerTask) {
    const stated = await scribeCommit(
      `Commiteá el estado de planning que el cierre de ${task.id} dejó sin commitear en el repositorio que ` +
      `contiene a ${P}: stageá por nombre sólo lo que cambió bajo ${P} —la cola, done/, las acciones humanas, ` +
      `el INBOX—, nunca archivos del producto, y creá un solo commit "chore(planning): close ${task.id}". ` +
      `${NO_REWRITE}${TWO_COMMANDS}${PLANNING_BRANCH()}`,
      { schema: COMMIT, label: 'planning-commit' },
    )
    if (!stated || !stated.committed) {
      log(`el estado de planning de ${task.id} quedó sin commitear: ${(stated && stated.reason) || 'sin respuesta'}`)
    } else if (stated.live && !contract.commitToLiveBranch) {
      log(`el estado de planning de ${task.id} quedó commiteado en la rama viva ${stated.branch || ''}: movelo`)
    }
    // Acá sí se frena, y es la excepción a lo de arriba: en una línea la rama de la instancia no la cambia nadie más
    // que la sesión principal, así que cada tarea siguiente sumaría otro cierre suelto (caso 450). No se toma otra
    // tarea, pero el hito cierra igual —su revisión humana se escribe— y la parada se dice al final.
    if (planning.line && stated && !stated.committed && stated.live && !contract.commitToLiveBranch) {
      stranded = `${task.id} quedó entregada y su estado de planning sin commitear: la instancia está en `
        + `${stated.branch || 'su rama viva'}, y desde la línea no se cambia esa rama. Lo commitea la sesión `
        + 'principal, en la rama de trabajo de planning; después se reanuda.'
    }
  }
  holding = ''
  // Sólo la rama que cortó el recorrido, que se llama por la tarea (`<tipo>/<slug>`): la que la persona dejó puesta
  // para el hito sirve para todas sus tareas, y anotarla repartía la entrega en una rama por tarea (caso 515).
  const taskBranch = commit && commit.branch && commit.branch.endsWith(`/${task.id}`)
  if (taskBranch && !usedBranches.includes(commit.branch)) usedBranches.push(commit.branch)
  completed.push(task.id)
  // Para la revisión del hito: los commits de cada tarea de esta corrida en su repositorio. Los de corridas anteriores
  // los suma `readMilestoneClosed`, de done/ (caso 755).
  const shas = String((commit && commit.committed && commit.hash) || '').split(/[;,\s]+/).filter(Boolean)
  // Con árbol, su checkout principal: `--show-toplevel` devuelve el árbol, que en una línea vieja ya se borró.
  const repo = (tree && tree.repo) || (commit && commit.repo)
  if (shas.length && repo) commitsOf.push({ id: task.id, repo, shas })
  else if (contract.commitPerTask) unlisted.push(task.id)
  planning = await readContext()
  if (!planning) return halt('context-unavailable', `no se pudo releer el estado de ${P}`)
  if (stranded) break
}

if (rounds > MAX_TASKS) {
  return halt('milestone-too-long', `la corrida agotó el tope de ${MAX_TASKS} tareas sin cerrar el hito`)
}

phase('Closing')
// Si el planning quedó válido lo dice `check`, y se lee de su salida: `ok`, los errores y los avisos. Hasta
// 0.103.5 lo contestaba un agente completo que corría el comando y contaba qué había visto: en treinta y un
// cierres reales treinta fueron eso y nada más, y el recorrido creía lo que el agente decía en vez de lo que
// el comando devolvió. Los avisos que no hacen fallar a `check` se perdían: el agente los comentaba y este
// script tiraba ese texto cuando el cierre pasaba (caso 310).
//
// El mismo paso trae las lecciones, y no uno aparte: es un comando más en la misma vuelta, y una llamada
// por corrida para una lista que casi siempre viene vacía no se paga (R16).
const CHECK_FIELDS = {
  ok: { type: 'boolean' },
  errors: { type: 'array', items: { type: 'string' } }, warnings: { type: 'array', items: { type: 'string' } },
}
const CHECKED = {
  type: 'object', additionalProperties: false, required: ['ok', 'errors', 'warnings', 'lessons'],
  properties: {
    ...CHECK_FIELDS,
    lessons: { type: 'array', items: { type: 'object', additionalProperties: true,
      required: ['name', 'ref', 'tasks'],
      properties: { name: { type: 'string' }, ref: { type: 'string' },
        tasks: { type: 'array', items: { type: 'string' } }, reopened: { type: 'boolean' } } } },
  },
}
// `--closed` le dice a check qué cerró esta corrida (caso 463). Y `--by-line` con la línea de la corrida, como el fin
// de turno (caso 734): lo que otra línea tiene a medias no la pone en rojo ni la manda a reparar lo ajeno.
const checkFlags = `${completed.length ? ` --closed ${completed.join(',')}` : ''} --by-line${ON_LINE}`
const checkedBy = `Corré "node tools/ops.js check ${P} --json${checkFlags}${runnerFlag()}" `
  + `desde ${ROOT} y copiá de su salida ok, `
  + 'errors y warnings tal cual, sin resumir ni reordenar. Que salga con un código distinto de 0 no es una falla tuya: '
  + 'es lo que hay que devolver.'
const readCheck = () => clerk(
  `${checkedBy} No arregles nada. Después corré "node tools/ops.js lessons ${P} --json${runnerFlag()}" ` +
  `y copiá su campo ` +
  'proposals tal cual en lessons, vacío si no hay.',
  { label: 'closing', schema: CHECKED },
)
let closing = await readCheck()
if (!closing) return halt('agent-unavailable', 'Closing no devolvió resultado')
// Sin su entrada en `done/`, el error supone un nombre cambiado; lo que pasó lo sabe quien cerraba (caso 781).
const closersOf = (verdict) => [...closers].filter(([id, said]) => said
  && (verdict.errors || []).some((one) => one.startsWith(`${id}: se dio por cerrada`)))
  .map(([id, said]) => ` · quien cerraba ${id} contestó: ${said}`).join('')
const failures = (verdict) => (verdict.errors || []).join(' | ') || 'check salió en rojo sin decir por qué'
// Reparar sí es juzgar —qué es estado derivado y qué no se toca—, y eso lo hace quien carga las reglas. Entra
// sólo cuando hay algo que reparar, que en esos treinta y un cierres fue una vez.
if (!closing.ok) {
  const broken = failures(closing)
  const repaired = await write(
    `"node tools/ops.js check ${P}${checkFlags}${runnerFlag()}" ` +
    `salió en rojo al cerrar la corrida, con estos errores: ${broken}. ` +
    'Reparás sólo estado derivado determinista —un formato, un campo que se deduce de otro, una referencia que quedó ' +
    'vieja—; nunca reescribas aceptación, evidencia ni decisiones para forzar el verde, y si un error pide eso ' +
    'lo dejás como está. En fixed, cada archivo que tocaste; vacío si ninguno.',
    { label: 'closing-repair', schema: {
      type: 'object', additionalProperties: false, required: ['fixed'],
      properties: { fixed: { type: 'array', items: { type: 'string' } }, note: { type: 'string' } },
    } },
  )
  if (!repaired) return halt('agent-unavailable', 'la reparación del cierre no devolvió resultado')
  // Si quedó en verde lo vuelve a decir el comando, no quien reparó: es la misma lectura de arriba, y de
  // paso trae las lecciones como quedaron después de la reparación.
  closing = await readCheck()
  if (!closing) return halt('agent-unavailable', 'Closing no devolvió resultado después de reparar')
  // Lo que no se pudo reparar necesita a una persona, y sin una fila la parada no dejaba rastro en disco: la
  // corrida terminaba, la sesión se cerraba y el planning seguía en rojo sin que nada dijera por qué.
  if (!closing.ok) {
    const left = failures(closing) + closersOf(closing)
    // El task es fijo: con el nombre del hito, `check` la rechaza cuando ese nombre contiene el
    // de una tarea en cola, y esta fila no frena ninguna.
    const noted = await registerHuman(
      `Registrá en ${HUMAN} una fila: al cerrar la corrida` +
      `${currentMilestone ? ` del hito ${currentMilestone}` : ''}, ` +
      `"node tools/ops.js check ${P}${checkFlags}${runnerFlag()}" ` +
      `quedó en rojo y repararlo pedía algo que no es estado derivado. ` +
      `Los errores, textuales: ${left}. El task es autobuild, nunca una tarea: esto no frena ninguna en ` +
      'particular. Decí qué lo cierra —quien pueda aportar lo que falta, o decidir qué se hace con la entrada— ' +
      'sin inventar responsables ni fechas.',
      'closing-human',
    )
    // Un solo commit para la parada: lo hace éste, que barre todo lo que cambió, y `halt` no lo repite.
    await commitBlocked('autobuild', 'record a closing check left red')
    holding = ''
    return halt('planning-check-failed', left + noted)
  }
  const touched = repaired.fixed || []
  // La reparación se commitea. El cierre corre después del commit de planning de cada tarea, así que lo que
  // se arreglaba acá quedaba suelto en la instancia: pasó, y lo commiteó a mano quien lo encontró.
  if (touched.length && contract.commitPerTask) {
    const kept = await scribeCommit(
      `Commiteá lo que la reparación del cierre dejó sin commitear en el repositorio que contiene a ${P}: ` +
      `stageá por nombre lo que cambió bajo ${P} —la reparación dice haber tocado ${touched.join(', ')}—, ` +
      'nunca archivos del producto, y creá un solo commit "chore(planning): repair closing state". ' +
      `${NO_REWRITE}${TWO_COMMANDS}${PLANNING_BRANCH()}`,
      { schema: COMMIT, label: 'closing-commit' },
    )
    if (!kept || !kept.committed) {
      log(`la reparación del cierre quedó sin commitear: ${(kept && kept.reason) || 'sin respuesta'}`)
    } else if (kept.live && !contract.commitToLiveBranch) {
      log(`la reparación del cierre quedó commiteada en la rama viva ${kept.branch || ''}: movela`)
    }
  } else if (touched.length) {
    log(`la reparación del cierre tocó ${touched.join(', ')} y quedó sin commitear: `
      + 'el proyecto no commitea por tarea')
  }
  log(`check salió en rojo al cerrar y se reparó: ${broken}`)
}
const warned = closing.warnings || []
// Lo que `check` avisa sin fallar llega a quien lanzó la corrida, textual. El tope es el del INBOX: una
// instancia con muchos avisos fijos no tapa el resto del registro, y lo que no entra queda contado.
warned.slice(0, INBOX_CAP).forEach((warning) => log(`check avisa: ${warning}`))
if (warned.length > INBOX_CAP) log(`check avisa ${warned.length - INBOX_CAP} cosa(s) más`)
// Una regla que la revisión mandó a corregir en varias tareas vuelve como lección, sin promover: es lo
// que el registro de lo corregido (caso 207) existe para alimentar (caso 214). El tope es el del INBOX.
const learned = (closing.lessons || []).slice(0, INBOX_CAP)
if (learned.length) {
  const day = planning.today || startedOn
  const origin = inboxOrigin('autobuild', 'lecciones', day)
  // La pregunta va antes que la lista de tareas: si la entrada no entra en una línea, lo que se recorta es
  // la lista, que sigue entera en la fila de `LESSONS.md`.
  const entries = learned.map((one) => withOrigin(`${one.name}: la revisión corrigió ${one.ref} en `
    + `${one.tasks.length} tareas${one.reopened ? ', con tareas nuevas desde que se rechazó' : ''}; ¿le falta `
    + `a la regla un ejemplo, claridad o visibilidad? (${one.tasks.join(', ')})`, origin))
  await write(`Registrá en ${inboxWhere(notes(), 'Lecciones')} una entrada por cada una de éstas, con el `
    + `nombre que trae antes de los dos puntos, sin promover ninguna. ${INBOX_FILES} `
    + `${inboxAsk(['Lecciones'], planning.inbox, origin)} `
    + `Y por cada una, una fila en la tabla de la sección Registro de ${P}/LESSONS.md —actualizando la que ya `
    + `tenga esa regla—: | <ref> | propuesta | <tareas separadas por coma> | ${day} |. Si el archivo `
    + 'no existe, crealo con un título «# Lecciones de lo que se corrige», una sección «## Registro» y la tabla '
    + `con encabezado | Regla | Estado | Tareas | Fecha |. Lecciones: ${JSON.stringify(learned)}. Entradas: `
    + `${JSON.stringify(entries)}`, { label: 'lessons-noted' })
}
// La revisión de los commits del hito juntos (caso 680). Review mira cada tarea sola, y lo que dos tareas rompen juntas
// no lo veía nadie antes del checkpoint. Corre sólo cuando hay checkpoint, porque sus hallazgos los decide una persona.
const MILESTONE_FILES = {
  type: 'object', additionalProperties: false, required: ['ran', 'files'],
  properties: { ran: { type: 'boolean' }, files: { type: 'array', items: { type: 'string' } },
    why: { type: 'string' } },
}
// Lo cerrado de un hito según done/, de `ops evidence --hito` (caso 755).
const MILESTONE_CLOSED = {
  type: 'object', additionalProperties: false, required: ['ran', 'tasks'],
  properties: { ran: { type: 'boolean' }, why: { type: 'string' }, tasks: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['slug', 'commits'],
    properties: { slug: { type: 'string' }, commits: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['sha', 'repo'],
      properties: { sha: { type: 'string' }, repo: { type: 'string' } } } } } } } },
}
// Las tareas del hito que esta corrida no cerró. Con el trabajo repartido cada corrida cierra una sola, así que mirando
// sólo la corrida el checkpoint y la revisión del hito nombraban la última (caso 755). Lo que no se pudo leer se dice.
const milestoneEarlier = []
let milestoneUnread = ''
async function readMilestoneClosed() {
  const read = await clerk(`Corré "node tools/ops.js evidence ${P} --hito ${shellArg(currentMilestone)} --json`
    + `${runnerFlag()}" desde ${ROOT} y copiá sus tasks tal cual: de cada una el slug y sus commits, cada uno con `
    + 'sha y repo, aunque repo venga vacío. ran=true si salió con código 0 y devolvió JSON; si no, ran=false y en '
    + 'why lo que devolvió.',
  { schema: MILESTONE_CLOSED, label: 'milestone-closed' })
  if (!read || !read.ran) {
    milestoneUnread = `No se pudo leer lo cerrado del hito en corridas anteriores (${read ? read.why || 'sin motivo'
      : 'sin respuesta'}).`
    return
  }
  for (const one of (read.tasks || []).filter((closed) => closed.slug && !completed.includes(closed.slug))) {
    milestoneEarlier.push(one.slug)
    const found = (one.commits || []).filter((commit) => commit.sha && commit.repo)
    for (const repo of [...new Set(found.map((commit) => commit.repo))]) {
      commitsOf.push({ id: one.slug, repo, shas: found.filter((commit) => commit.repo === repo).map((c) => c.sha) })
    }
    // Un commit que no aparece en ningún repositorio se nombra, aunque la tarea tenga otros que sí.
    const lost = (one.commits || []).filter((commit) => commit.sha && !commit.repo).map((commit) => commit.sha)
    if (!found.length) unlisted.push(one.slug)
    else if (lost.length) unlisted.push(`${one.slug} (${lost.join(', ')})`)
  }
}
const MILESTONE_REVIEW = {
  type: 'object', additionalProperties: false, required: ['findings', 'rules'],
  properties: {
    findings: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['detail', 'blocking', 'file', 'commit'],
      properties: { detail: { type: 'string' }, blocking: { type: 'boolean' }, file: { type: 'string' },
        commit: { type: 'string' } } } },
    rules: { type: 'array', items: { type: 'string' } },
  },
}
// Lo generado no lo revisa nadie; las pruebas y la infraestructura van aparte porque se juzgan con otra mirada.
const GENERATED = new RegExp(String.raw`(^|/)(vendor|node_modules|dist|__snapshots__)/`
  + String.raw`|(^|/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|go\.sum|[A-Za-z]+\.lock)$`
  + String.raw`|\.snap$|_gen\.go$|\.pb\.go$|\.generated\.`)
const KINDS = [
  ['pruebas', new RegExp(String.raw`(^|/)(test|tests|__tests__|e2e)/|\.(test|spec|e2e-spec|cy)\.[cm]?[jt]sx?$`
    + String.raw`|_test\.(go|py)$|(^|/)test_[^/]*\.py$|_spec\.rb$|[a-z0-9]Tests?\.(java|kt|cs)$`)],
  // Ni `infra/` ni `deploy/`: en una arquitectura por capas son código del producto.
  ['infraestructura', new RegExp(String.raw`(^|/)(Dockerfile[^/]*|(docker-)?compose(\.[^/]*)?\.ya?ml|Makefile)$`
    + String.raw`|\.tf$|(^|/)(\.github/workflows|k8s|helm)/`)],
]
const kindOf = (file) => (KINDS.find(([, pattern]) => pattern.test(file)) || ['productivo'])[0]

async function reviewMilestone() {
  const covered = `Cubre las tareas cerradas en esta corrida (${completed.join(', ')})` +
    (milestoneEarlier.length ? ` y las que done/ registra en el hito (${milestoneEarlier.join(', ')}).` : '.') +
    (milestoneUnread ? ` ${milestoneUnread}` : '') +
    (unlisted.length ? ` Sin commit que revisar: ${unlisted.join(', ')}.` : '')
  if (!commitsOf.length) {
    return `${covered} No se revisó: ${contract.commitPerTask ? 'ninguna tarea dejó su commit.'
      : 'runner.commitPerTask está apagado, así que no hay commits por tarea que leer.'}`
  }
  const repos = [...new Set(commitsOf.map((one) => one.repo))]
  const lists = await parallel(repos.map((repo) => () => clerk(
    `Corré exactamente "git -C ${repo} show --name-only --format= ` +
    `${[...new Set(commitsOf.filter((one) => one.repo === repo).flatMap((one) => one.shas))].join(' ')}" y devolvé ` +
    'en files cada ' +
    'ruta que imprime, una vez cada una, con ran=true. Si el comando falla, ran=false y en why lo que devolvió.',
    { schema: MILESTONE_FILES, label: `milestone-files:${repo}` },
  )))
  const parts = {}
  const unread = []
  let generated = 0
  repos.forEach((repo, at) => {
    const listed = lists[at]
    if (!listed || !listed.ran) {
      unread.push(`${repo}: ${listed ? listed.why || 'sin respuesta' : 'sin respuesta'}`)
      return
    }
    for (const file of [...new Set(listed.files || [])].filter(Boolean)) {
      if (GENERATED.test(file)) { generated += 1; continue }
      const kind = kindOf(file)
      parts[kind] = parts[kind] || {}
      parts[kind][repo] = parts[kind][repo] || []
      parts[kind][repo].push(file)
    }
  })
  const kinds = Object.keys(parts)
  const answers = await parallel(kinds.map((kind) => () => run(
    `Revisá los commits del hito ${currentMilestone}: lo que las ${new Set(commitsOf.map((one) => one.id)).size} ` +
    'tarea(s) del hito ' +
    `${currentMilestone} escribieron juntas. Cada una ya se revisó sola; lo que buscás es lo que una rompe de otra, ` +
    'lo que dos duplican y la regla que el conjunto cruza. Tu parte es el código ' +
    `${kind}: ${Object.entries(parts[kind]).map(([repo, files]) => `en ${repo}, ${files.join(', ')}, con los ` +
      `commits ${commitsOf.filter((one) => one.repo === repo).map((one) => `${one.shas.join(' ')} (${one.id})`)
        .join(', ')}`).join('; ')}. Mirá cada commit con git -C <repositorio> show y leé lo que haga falta para ` +
    'juzgarlo. Reportá sólo lo que esos commits escribieron: lo que ya estaba va sólo si lo empeoran. En findings, ' +
    'cada hallazgo con su archivo, el commit que lo introdujo y blocking=true si impide aprobar el hito. En rules, ' +
    'las reglas contra las que revisaste. No corrijas nada.',
    { schema: MILESTONE_REVIEW, label: `milestone-review:${kind}` },
  )))
  const said = unread.map((one) => `No se pudo listar lo que tocó ${one}.`)
  const blocking = []
  const optional = []
  const rules = new Set()
  kinds.forEach((kind, at) => {
    const answer = answers[at]
    if (!answer) { said.push(`${kind}: el revisor no contestó.`); return }
    for (const rule of answer.rules || []) rules.add(rule)
    for (const one of answer.findings || []) {
      (one.blocking ? blocking : optional).push(`${one.detail} (${one.file}, ${one.commit})`)
    }
  })
  const answered = kinds.filter((_, at) => answers[at])
  return [
    covered,
    ...(blocking.length ? [`Impide aprobar el hito: ${blocking.join('; ')}.`] : []),
    ...(optional.length ? [`Opinable: ${optional.join('; ')}.`] : []),
    ...(blocking.length || optional.length || !answered.length || unread.length ? []
      : [`Sin hallazgos en ${answered.join(', ')}.`]),
    ...(kinds.length || unread.length ? [] : [generated ? 'Todo lo que tocaron es generado: no hubo qué revisar.'
      : 'Sus commits no listaron ningún archivo: no hubo qué revisar.']),
    ...(rules.size ? [`Revisado contra: ${[...rules].join(', ')}.`] : []),
    ...said,
  ].join(' ')
}

// El archivo nace con su estado escrito porque la compuerta lo lee de ahí —R28, y el porqué vive junto a
// esa lectura—. Sin decirlo acá la fase escribe prosa sin `status`, y la instancia queda con una compuerta
// que sólo se destraba borrando: la forma que la regla prohíbe, escrita por el propio recorrido.
//
// Sólo cuando el hito terminó. Cortada a pedido, la corrida deja tareas del mismo hito en la cola: escribir
// la compuerta ahí decía «hito terminado» sobre uno que no lo estaba, y frenaba la corrida siguiente hasta
// que alguien la destrabara a mano —visto en la primera corrida real con `--max 1` (caso 293)—.
// El frontmatter se dicta campo por campo porque es lo que el motor lee: el nombre del archivo y `hito:` dicen
// cuál es, y `line:` a quién frena. Sin `line:` frenaría a todas las líneas, que es el defecto del caso 347.
//
// Y después se relee. El archivo lo escribe un agente, y un `line:` mal escrito deja el checkpoint pendiente
// sin frenar a su propia línea: con el archivo único eso no podía pasar, porque frenaba sin depender de
// ningún valor. Lo que se comprueba es que `context` frene, no que el archivo esté — y que frene por éste:
// con otro checkpoint pendiente la línea está frenada igual, y resuelto aquél arrancaría sin esta revisión.
let checkpointNote = ''
// El hito de una revisión de otra máquina es de otra persona: su checkpoint no es de esta instancia (caso 605).
if (completed.length && contract.humanCheckpoint && !cut && !crossed) {
  let rangeReview = ''
  await readMilestoneClosed()
  if (contract.milestoneReview) {
    phase('Milestone review')
    rangeReview = await reviewMilestone()
    phase('Closing')
  }
  const file = `${CHECKPOINTS}/${currentMilestone}.md`
  const front = `"status: pendiente", "hito: ${currentMilestone}" y `
    + (runLine ? `"line: ${runLine}"` : '"line:" a secas, sin valor')
  // El checkpoint también es estado de planning, y se escribe después del último commit de planning: sin
  // esto cada hito terminaba con ese archivo suelto en la instancia (caso 271).
  const committing = (message) => (contract.commitPerTask
    ? ` Después commiteá ese archivo, y sólo ése, con el mensaje "${message}".${KEEP_SUBJECT}${TWO_COMMANDS}`
      + PLANNING_BRANCH()
    : '')
  await scribe(
    `Creá ${file} con el hito terminado, las tareas ${[...milestoneEarlier, ...completed].join(', ')}, la ` +
    `evidencia —la de ${milestoneEarlier.length ? `${milestoneEarlier.join(', ')} está en su entrada de done/` +
      `, y la de ` : ''}${completed.join(', ')} es la de esta corrida—, las acciones ` +
    `humanas pendientes y las instrucciones exactas para continuar. Arrancá el archivo con un frontmatter de ` +
    `tres campos, uno por renglón y en este orden: ${front}. Decí que se destraba cambiando status a ` +
    `"resuelta" —no borrando el archivo, que es lo que deja leer después qué se revisó—. Nunca hagas push ni ` +
    `deploy.` +
    (rangeReview ? ' Agregá una sección «## Revisión del hito» con lo que dio la revisión de sus commits juntos, ' +
      `tal cual, ` +
      `primero lo que impide aprobar: ${rangeReview}` : '') +
    `${committing(`chore(planning): await review of ${currentMilestone}`)}`,
    { label: 'human-checkpoint' },
  )
  const holds = async () => {
    const read = await clerk(
      `Corré "node tools/ops.js context ${P}${SYNC_EVERY}${ON_LINE}${runnerFlag()} ` +
      `--json" desde ${ROOT}. Copiá blocked y checkpoints de ` +
      `sus campos, ` +
      'tal cual. Poné readOk en true sólo si el comando salió con código 0 y devolvió JSON. El comando es la ' +
      'fuente de verdad: no abras archivos de planning.',
      { schema: CHECKPOINT_HELD, label: 'checkpoint-held' },
    )
    if (!read || !read.readOk) return null
    return unquoted(read.blocked) === 'awaiting-review'
      && (read.checkpoints || []).some((one) => unquoted(one) === `checkpoints/${currentMilestone}.md`)
  }
  let held = await holds()
  if (held === false) {
    await scribe(
      `${file} quedó escrito y no frena a esta línea, así que la corrida siguiente arrancaría sin la revisión. ` +
      `Corregí sólo su frontmatter: tres campos, uno por renglón y en este orden, ${front}; sin comillas ni ` +
      `nada más en esos renglones.${committing(`chore(planning): fix the checkpoint of ${currentMilestone}`)}`,
      { label: 'human-checkpoint-fix' },
    )
    held = await holds()
  }
  if (held === null) checkpointNote = `no se pudo comprobar que ${file} frene a esta línea: revisalo a mano`
  else if (!held) checkpointNote = `${file} no quedó frenando a esta línea: revisá su frontmatter a mano`
}
// Lo que quedó para la sesión según la última lectura de la cola, con el motivo del clasificador si lo devolvió
// esta corrida (caso 380). Es lo único que le dice a quien lanzó la corrida que la cola no terminó.
const manual = ((planning && planning.manual) || []).filter((slug) => !completed.includes(slug))
  .map((slug) => ({ slug, reason: handedBack.get(slug) || 'declarada [manual] en la cola' }))
manual.forEach((one) => log(`${one.slug} la hace la sesión: ${one.reason}`))
const delivered = { done: completed, count: completed.length, hito: currentMilestone, phases: ran,
  ...(manual.length ? { manual } : {}), ...(checkpointNote ? { checkpoint: checkpointNote } : {}) }
if (stranded) return stop('planning-uncommitted', stranded, delivered)
return finish(delivered)
