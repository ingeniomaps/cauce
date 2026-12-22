'use strict'

// Lo que la persona dijo en el chat, capturado por el runner y no contado por el modelo. Existe porque un
// guard sólo ve la llamada a la herramienta: frenaba igual lo que la persona pidió con todas las letras y
// lo que el agente decidió solo, y la única forma de decir «sí» era un archivo que el agente también
// podía escribirse (caso 098).
//
// El hook de mensaje del runner —`UserPromptSubmit` en Claude y Codex, `BeforeAgent` en Gemini— corre
// cuando la persona manda algo, y Claude y Codex le pasan a cada llamada el identificador del mensaje que
// la originó. Lo que llega por otro lado —un README, un ticket, el resultado de una herramienta— nunca
// pasa por acá, y ésa es toda la diferencia entre una orden y una sugerencia.
//
// No es un límite de seguridad, como ningún guard: un agente decidido a escribir este registro lo escribe
// con un script. Lo que se frena es la forma habitual, y la frenan los guards de límites.

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { opsRoot } = require('./input')
const TRAIL = require('./trail')

// Dónde queda anotado lo que se concedió. Cómo se escribe un rastro, en `trail.js`; por qué éste no
// viaja y quién más lo declara, en `core/trails.js`.
const LOG = require('../core/trails').GRANT

// El temporal y no la instancia: el texto de la persona no tiene por qué terminar en un commit, y una
// orden dura lo que dura la sesión.
const DIR = path.join(os.tmpdir(), 'cauce-chat')

// Los recorridos de Cauce, donde el que piensa es el agente y los guards contienen como siempre. Salen de
// los workflows que el paquete entrega, así que uno nuevo queda cubierto sin tocar esto; los de
// `integrations/` se invocan con ese prefijo. Claude y Gemini los llaman con `/`, Codex con `$`.
const WORKFLOWS = path.join(__dirname, '..', '..', 'automatization', 'workflows')
const scripts = (dir, prefix) => fs.readdirSync(dir).filter((one) => one.endsWith('.js'))
  .map((one) => `${prefix}${one.slice(0, -3)}`)
function flowCommand(text) {
  let names = []
  try { names = [...scripts(WORKFLOWS, ''), ...scripts(path.join(WORKFLOWS, 'integrations'), 'integration-')] }
  catch { return false }
  return names.length > 0 && new RegExp(`^\\s*[/$](?:cauce:)?(?:${names.join('|')})(?![\\w-])`).test(text)
}

// Claude lo llama `prompt_id` y Codex `turn_id`; Gemini no manda ninguno y ahí vale el último mensaje.
const idOf = (input) => String(input.prompt_id || input.turn_id || '')
const recordPath = (session) => path.join(DIR, `${String(session).replace(/[^a-zA-Z0-9_-]/g, '_')}.json`)

function load(session) {
  try { return JSON.parse(fs.readFileSync(recordPath(session), 'utf8')) } catch { return null }
}

// Nombrar no es pedir: «no toques el .env» nombra el .env. Cuenta la negación que está en la misma frase y
// antes del nombre; la coma corta, porque «leé el config, no el .env» son dos pedidos.
// En inglés la negación se escribe contraída, y de todas se conocía una sola: `don't`. «the tool doesn't
// read the .env» nombraba el archivo, traía un verbo de la lista y ninguna negación reconocida, así que una
// frase que **prohíbe** autorizaba (caso 120). Es el error en la dirección peligrosa, al revés que el 109.
// El auxiliar entra en la alternancia con el apóstrofo opcional, recto o tipográfico —el que pone un autocorrector—;
// `don't` sale de acá —`do` + `n't`—, así que no quedan dos reglas para lo mismo. Es la negación de todo el chat: la
// de la rama viva y la de la firma también (caso 657).
const CONTRACTED = String.raw`(?:do|does|did|is|are|was|were|ca|wo|would|should)n['’]?t`
const NEGATION = new RegExp(
  String.raw`(?:^|[^\p{L}])(?:no|nunca|jam[aá]s|tampoco|ni|sin|not|never|${CONTRACTED})(?![\p{L}])`, 'iu')
// Un punto corta sólo si cierra la oración: el de `x.js` es parte del nombre, y cortar ahí dejaba el verbo de
// «agregá src/x.js a .ops-approval» en otra frase que la del archivo.
const CLAUSE = /[,;:!?\n]|\.(?=\s|$)/

// Dónde vale un comando aprobado: el ítem lleva el lugar al final, porque el mismo texto en otro repositorio u
// otra carpeta es otra operación (caso 446). Va pegado y no en un campo aparte para que todo lo que guarda y
// compara ítems —lo pendiente, lo concedido, la línea de `.ops-approval`— lo distinga sin saber de lugares. Lo
// que no lo lleva es lo que se lee como palabras: con el lugar adentro, el último tramo de la ruta sería el nombre
// del repositorio, y «arreglá la api» contaría como pedir el comando.
const PLACE = ' @ '
const placed = (item, where) => (where ? `${item}${PLACE}${where}` : item)
function spokenOf(item) {
  const at = item.lastIndexOf(PLACE)
  return at >= 0 && path.isAbsolute(item.slice(at + PLACE.length)) ? item.slice(0, at) : item
}
// Si un ítem es un destino de push, `push <remoto> <rama>`, con su lugar o sin él.
const isPush = (item) => /^push\s+\S+\s+\S+$/.test(spokenOf(item))

// Cada aparición del nombre en el texto: si va negada y si su frase pregunta. Un nombre tiene que estar
// entero: `.env` no aparece en «el .env.example», y un punto sólo lo cierra si termina la frase.
//
// Nombrar el ítem entero, sin negarlo ni preguntar, es pedirlo: qué quiso la persona lo lee el agente, y una lista de
// verbos frenaba «dale con…» y dejaba pasar «mirá … y decime qué hace» (caso 658). Lo que no se deshace no pasa por
// nombrarlo: `confirmedOnly`.
function mentions(text, given, { command = false } = {}) {
  const item = spokenOf(given)
  const lower = String(text).toLowerCase()
  const found = []
  // El basename pide sólo si el ítem es una ruta, sola o tras su verbo (`escribe <ruta>`): el de un comando es su
  // último tramo —`api` en `gh pr comment 69 --repo o/api`—, y «revisá la api» lo ordenaba (caso 523). Negar sí cuenta.
  const file = !command && (!/\s/.test(item) || path.isAbsolute(item) || /^\S+\s+\//.test(item))
  for (const name of new Set([item, path.basename(item)].map((one) => one.toLowerCase()))) {
    if (name.length < 3) continue
    for (let at = lower.indexOf(name); at !== -1; at = lower.indexOf(name, at + 1)) {
      const before = lower[at - 1]
      const rest = lower.slice(at + name.length)
      if (before && !/[\s'"`(/]/.test(before)) continue
      if (rest && !/^(?:[\s'"`),;:!?]|\.(?:\s|$)|$)/.test(rest)) continue
      const clause = lower.slice(0, at).split(CLAUSE).pop()
      const tail = rest.split(CLAUSE)[0]
      const whole = file || name === item.toLowerCase()
      // «¿para qué sirve el .env?» lo nombra sin pedirlo (caso 109): la frase que lo nombra no puede preguntar.
      const asking = clause.includes('¿') || rest[tail.length] === '?'
      found.push({ denied: NEGATION.test(clause), whole, asked: whole && !asking })
    }
  }
  return {
    named: found.some((one) => one.asked && !one.denied),
    seen: found.some((one) => one.whole),
    denied: found.some((one) => one.denied),
  }
}

// Quien contesta a un bloqueo que quedó pendiente lo confirma con sus palabras, y juzgar si lo que dijo
// es un sí le toca al agente que lo lee. Antes el guard exigía que el mensaje **empezara** con una de once
// formas —«dale», «sí», «ok»…—, así que «listo», «claro», «confirmo» o «bueno dale» volvían a frenar lo
// que la persona acababa de aprobar (caso 184). Lo único que el guard sigue decidiendo es la dirección
// segura: un mensaje que niega, que arranca frenando o que pregunta no aprueba nada. Si eso se equivoca,
// el costo es volver a preguntar; si se equivocara al revés, un «no» o un «¿para qué sirve?» ejecutaría lo
// que la persona no aprobó.
const HALT = /^\s*(?:par[aá]|deten\p{L}*|esper[aá]|cancel\p{L}*|stop|wait|hold on)(?![\p{L}])/iu
// Qué del mensaje se leyó como negativa, para decírselo a quien reintenta (caso 631). La lectura es la del 184 y no
// se afina: un «no» sobre otra cosa y un «dale, mejor no» no se separan por dónde está la palabra (caso 659).
function refusal(text) {
  const halt = HALT.exec(text)
  if (halt) return `«${halt[0].trim()}», que frena`
  const no = NEGATION.exec(text)
  if (no) return `la negación «${no[0].replace(/^[^\p{L}]/u, '')}»`
  return /[?¿]/.test(text) ? 'una pregunta' : ''
}
const refuses = (text) => Boolean(refusal(text))

// Lo que no se deshace no pasa porque el mensaje lo nombre: «el .env tiene algo raro» o «el ci de main está roto» lo
// nombran sin pedirlo (casos 109 y 658). Lo aprueba el diálogo, la respuesta a su bloqueo, una línea de
// `.ops-approval` o lo concedido antes en la sesión.
const confirmedOnly = () => false

// Una lectura confirmada —con un clic o con la respuesta al bloqueo— se concede con su propio ítem: lo que se mostró
// fue «leer», y con la ruta sola abría también escribirla el resto de la sesión. La negación y el «pará» la revocan
// igual que a la ruta.
const readOf = (item) => `read ${item}`

// El hook de mensaje. Nunca frena: un mensaje de la persona no se bloquea, y sin registro los guards
// deciden como antes. Un texto que empieza con una etiqueta no lo escribió una persona —Claude avisa así
// que terminó un subagente, con `<task-notification>`—, y en CI no hay persona.
//
// Lo concedido es lo único que cruza de un mensaje al siguiente, y se hereda aunque este mensaje no lo
// haya escrito una persona: un aviso del runner en el medio no le quita a nadie lo que ya autorizó. La
// negación que nombra el ítem se aplica venga de donde venga, porque revocar es la dirección segura.
function record(input) {
  try {
    if (!input.session_id) return
    const text = String(input.prompt || '')
    const human = !process.env.CI && !/^\s*</.test(text)
    const previous = load(input.session_id)
    // Lanzar un recorrido no es contestar el bloqueo: para la sesión principal ya no valía —`said` descarta un
    // mensaje `flow`—, pero lo aprobado sí les llegaba a los subagentes del recorrido (`confirmed`), así que
    // escribir `/autobuild` aprobaba lo que estaba esperando una respuesta.
    const answers = human && previous && !refuses(text) && !flowCommand(text)
    const answered = answers ? previous.pending.filter((item) => !mentions(text, item).denied) : []
    // Un mensaje que arranca frenando se lleva todo lo concedido, que lo nombre o no: «pará» no dice qué seguía
    // valiendo, y lo que queda en pie se vuelve a pedir (caso 527).
    const halted = HALT.test(text)
    // Lo que aprobó su mensaje anterior vale también en el siguiente, si éste no lo niega ni frena: corregir el sí
    // cuatro segundos después, o un aviso del runner en texto plano, lo borraban antes de que el agente reintentara
    // (caso 763). Un mensaje y nada más, y sólo lo que ningún guard dejó pasar todavía: lo ya usado se vuelve a
    // confirmar (R10). Negarlo por nombre ya lo deja afuera `answers`, porque niega el mensaje entero.
    const carried = answers ? (previous.answered || []).filter((item) => !(previous.used || []).includes(item)) : []
    // Lo que ella confirmó también sobrevive al aviso, porque quien lo usa puede ser un subagente que
    // reintenta mientras ella no escribe nada (caso 186). A la sesión principal no le cambia nada: su
    // lectura, `said`, exige un mensaje de la persona.
    const approved = human || !previous ? [...new Set([...answered, ...carried])] : previous.approved || []
    const granted = previous && !halted ? (previous.granted || []).filter((one) => !mentions(text, one).denied) : []
    // Que haya alguien a quien preguntarle es de la sesión y no de este mensaje. Una notificación de una
    // tarea de fondo entra por este mismo hook —es un `UserPromptSubmit` con el texto
    // `<task-notification>…`, medido sobre los registros reales— así que se anota con `human: false`, y
    // sin esto borraba del registro a la persona que está mirando el bloqueo en ese instante. Se arrastra
    // igual que `granted` y por la misma razón: un aviso del runner en el medio no se lleva puesto lo que
    // ya era cierto. Lo vuelve a decidir el mensaje humano siguiente (caso 166).
    const flow = flowCommand(text)
    const askable = human ? !flow : Boolean(previous && previous.askable)
    // Con la persona se arrastra también lo que dijo y lo que quedó esperando su respuesta. `hold` lee su
    // negación en `spoken` y no en `text`, que en un aviso es la etiqueta del runner: sin esto, su «no
    // toques el .env» dejaba de retener lo que se frenaba después del aviso, y el «seguí» siguiente lo
    // aprobaba (caso 191). Y lo frenado en su turno sigue pendiente aunque el aviso llegue antes que ella.
    // Un registro de antes de 0.99.0 no trae `spoken`: si lo escribió la persona, lo que dijo es su `text`.
    const last = previous ? previous.spoken ?? (previous.human ? previous.text : '') : ''
    const spoken = human ? text : String(last || '')
    const pending = human || !previous ? [] : previous.pending
    // Un mensaje que la persona escribe mientras el turno anterior cierra entra por la cola, y Claude Code lo anota
    // con el id de ese turno; las llamadas que lo contestan llevan uno nuevo (caso 764). Se lo deja sin id, y sólo
    // el turno viejo no lo lee como suyo.
    const id = idOf(input)
    const queued = human && previous && id && text !== previous.text && (previous.id === id || previous.stale === id)
    // La respuesta a un bloqueo que no aprobó nada, y por qué: el reintento lo dice en vez de repetir que un sí pasa.
    const read = human && previous && (previous.pending || []).length && !flow ? refusal(text) : ''
    const unconfirmed = human ? read && { items: previous.pending, by: read }
      : (previous && previous.unconfirmed) || ''
    fs.mkdirSync(DIR, { recursive: true })
    // Sobre qué instancia se está hablando, que es lo que después deja filtrar lo concedido: por qué hace
    // falta, en `grantedIn`.
    fs.writeFileSync(recordPath(input.session_id), JSON.stringify(
      { id: queued ? '' : id, stale: queued ? id : '', text, spoken, human, askable, flow, root: opsRoot(input),
        approved, answered: human ? answered : (previous && previous.answered) || [],
        used: human ? [] : (previous && previous.used) || [], granted, pending, unconfirmed }))
  } catch { /* registrar es un extra: si falla, los guards siguen frenando lo que frenaban */ }
}

// Un rol que otro agente lanza con un pedido en texto libre no tiene detrás a la persona, aunque el runner lo registre
// como su mensaje: quien lo lanza exporta `CAUCE_DELEGATED=1` y ningún mensaje de esa sesión cuenta como de ella. Sólo
// quita permisos. Sin la variable, un coordinador que lanzaba a un programador así le apagaba `plan-first` a toda la
// sesión (caso 415). `CI` ya lo decía de hecho, pero es una variable con otro significado.
const delegated = () => process.env.CAUCE_DELEGATED === '1'

// El mensaje de la persona que originó esta llamada, o nada. Nada cuando no hay persona, cuando la sesión es
// delegada, cuando lo que pidió es un recorrido de Cauce, cuando la llamada la hace un subagente —trabajo que el
// agente delegó, y Claude lo marca con `agent_id`— o cuando el registro es de otro mensaje.
//
// Un aviso del runner en el medio no corta el turno de la persona. «Cuando el CI quede verde mergeá el #7» se
// cumple después, y el aviso de que el CI terminó entra por el mismo hook como un mensaje que no escribió
// ella: desde ahí la orden no contaba, y el merge que había pedido se frenaba (caso 281). Lo que se lee es lo
// último que **ella** dijo —`spoken`—, nunca el texto del aviso, que es contenido que llega de afuera y no
// ordena nada (R19). Por eso quien lee una orden pregunta por `wordsOf` y no por `text`.
function said(input) {
  if (process.env.CI || delegated() || input.agent_id || !input.session_id) return null
  const saved = load(input.session_id)
  if (!saved || saved.flow) return null
  const current = idOf(input)
  if (current && saved.id && current !== saved.id) return null
  if (current && saved.stale && current === saved.stale) return null
  // El primer turno que lee un mensaje en cola se lo queda: el siguiente ya no lo toma como suyo (caso 764).
  if (current && !saved.id && saved.stale) save(input, Object.assign(saved, { id: current }))
  if (saved.human) return saved
  const spoken = String(saved.spoken || '')
  return spoken && !flowCommand(spoken) ? saved : null
}
const wordsOf = (saved) => (saved.human ? saved.text : String(saved.spoken || ''))
// Lo que el último mensaje nombró sin que la frase que lo nombra lo pida: «leé .env, .env.local» pide el primero
// (caso 521). Un último tramo que no pide —`api` en un comando, desde el 523— tampoco nombra.
function namedUnasked(input, items, { command = false } = {}) {
  const saved = said(input)
  if (!saved) return []
  return items.filter((item) => {
    const read = mentions(wordsOf(saved), item, { command })
    return read.seen && !read.named
  })
}

// Hay una persona en esta sesión a quien preguntarle, que no es lo mismo que «este mensaje lo escribió
// ella». `said` contesta la segunda porque de ella depende **conceder**; ésta contesta la primera, que es
// todo lo que hace falta para decidir si el bloqueo ofrece contestar «dale» o manda a pegar líneas en un
// archivo. Preguntar no es conceder, y fundir las dos preguntas le cobraba un copiar y pegar a la persona
// justo cuando estaba mirando (caso 166).
//
// Un registro escrito antes de que `askable` existiera no lo trae y queda afuera: la sesión pierde la
// salida por chat hasta el mensaje siguiente, que la vuelve a escribir. Es la dirección barata del error.
//
// Un subagente también tiene a quién preguntarle: la persona es de la sesión, no de la llamada, y el
// subagente hereda la sesión. Excluirlo acá cerraba la salida por chat en todo trabajo delegado —Build en
// cada `autobuild`— y la persona decía que sí sin que llegara a ningún lado (caso 186).
function present(input) {
  if (process.env.CI || delegated() || !input.session_id) return null
  const saved = load(input.session_id)
  return saved && saved.askable ? saved : null
}

// Qué leyó el guard como negativa en la respuesta de la persona a lo que vuelve a frenar, o vacío.
function misread(input, items) {
  const { unconfirmed } = present(input) || {}
  return unconfirmed && items.some((item) => unconfirmed.items.includes(item)) ? unconfirmed.by : ''
}

// Con qué autorización pasa un ítem, o vacío si no pasa: lo pidió este mensaje, un «dale» aprobó lo que
// había quedado frenado, o se lo concedieron antes en esta sesión. Qué cuenta como pedirlo depende de qué
// se frena: un archivo se nombra, un push se ordena con su remoto y su rama.
const named = (text, item) => mentions(text, item).named
// Lo que el guard sabe que es un comando se pide nombrándolo entero: por la forma, `./deploy.sh` parece una ruta y su
// basename lo ordenaba (caso 523).
const namedCommand = (text, item) => mentions(text, item, { command: true }).named

function why(input, saved, item, asked, inherit) {
  const via = asked(wordsOf(saved), item, { relayed: !saved.human }) ? 'orden'
    : saved.approved.includes(item) ? 'dale' : inherit && (saved.granted || []).includes(item) ? 'concedido' : ''
  return via && used(input, saved, item, via)
}

// Lo que este mensaje aprobó y pasó, por la vía que sea, queda usado y ya no se arrastra al mensaje siguiente (caso
// 763); y deja de esperar respuesta, o el mensaje siguiente lo volvería a aprobar (184). Si quien pregunta no lo deja
// pasar, se pierde el arrastre y se vuelve a preguntar: la dirección barata.
function used(input, saved, item, via) {
  const fresh = (saved.answered || []).includes(item) && !(saved.used || []).includes(item)
  const waiting = (saved.pending || []).includes(item)
  if (!fresh && !waiting) return via
  if (fresh) saved.used = [...(saved.used || []), item]
  saved.pending = (saved.pending || []).filter((one) => one !== item)
  save(input, saved)
  return via
}

// Escribe el registro sin perder lo que otra llamada en paralelo marcó como usado: esa marca es la que impide que un sí
// se use dos veces, y perderla es la dirección cara.
function save(input, saved) {
  try {
    const now = load(input.session_id)
    // Se compara el texto y no el id, que el turno que lee un mensaje en cola fija después. Dos mensajes iguales
    // seguidos suman marcas de más, que es la dirección barata.
    if (now && now.text === saved.text) saved.used = [...new Set([...(saved.used || []),
      ...(now.used || [])])]
    fs.writeFileSync(recordPath(input.session_id), JSON.stringify(saved))
    return true
  } catch { return false /* sin anotarlo, se vuelve a pedir o, si era `used`, el mensaje siguiente lo arrastra */ }
}

// Lo que un guard dejó pasar queda anotado, que es la contracara de `hold`: hasta 0.82.0 sólo se anotaba
// lo frenado, así que una autorización usada moría con el mensaje y lo mismo se frenaba una y otra vez.
// Ahí la salida barata era apagar el guard para toda la sesión con una variable, o sea el permiso más
// ancho de los dos (caso 116).
//
// Se anota el ítem **como el guard lo nombró** —la ruta en la forma que ese guard tiene a mano— y no el
// archivo que hay detrás: es el mismo alcance que tiene una línea de `.ops-approval`, angosto de más
// antes que de menos.
function grant(input, saved, entries) {
  const before = saved.granted || []
  const added = entries.filter((one) => !before.includes(one.item))
  if (!added.length) return
  const grantedAt = new Date().toISOString()
  saved.granted = [...before, ...added.map((one) => one.item)]
  save(input, saved)
  // Y queda el rastro, que es lo que el registro de la sesión no puede dar: muere con ella, y lo que una
  // auditoría pregunta es quién concedió qué y con qué alcance, meses después (caso 127).
  trail(saved.root, input, added, grantedAt)
}

// Lo que corrió después de que un guard lo pidiera queda concedido el resto de la sesión: si corrió, alguien lo aprobó
// —el diálogo, que no le avisa al guard, el chat o `.ops-approval`—. Lo usa un `PostToolUse` (caso 541).
function grantRan(input, items, via) {
  const saved = input.session_id && load(input.session_id)
  if (saved) grant(input, saved, items.map((item) => ({ item, via })))
}

const trail = (root, input, entries, grantedAt = new Date().toISOString()) => TRAIL.append(root, LOG, entries.map(
  (one) => ({ grantedAt, item: one.item, via: one.via, session: input.session_id || null })))

// Con qué autorización pasa cada uno de los que pasan. Lo pregunta quien necesita el porqué y no sólo el
// qué —el rastro de un push lo anota (caso 112)—, y no concede nada. Sí deja usado lo que pasa (caso 763): quien
// pregunta sin dejarlo pasar le quita el arrastre al mensaje siguiente, que es la dirección barata.
//
// Conceder y heredar son dos cosas distintas y hasta 0.83.0 se movían juntas: conceder es escribir en el
// registro, heredar es leer lo que escribió un mensaje anterior. Quien decide algo que vuelve a tener
// consecuencia cada vez que ocurre apaga lo segundo con `inherit: false`, y ahí vale lo que la persona pidió
// en el mensaje en curso o aprobó con un «dale» (caso 119).
function authorized(input, items, { asked = named, inherit = true } = {}) {
  const saved = said(input)
  if (!saved) return confirmed(input, items).map(({ item, via }) => ({ item, via }))
  return items.map((item) => ({ item, via: why(input, saved, item, asked, inherit) })).filter((one) => one.via)
}

// Lo que la persona confirmó y un subagente puede usar: eso y nada más. Una orden no, porque la da el mensaje
// y la llamada de un subagente no es ese mensaje —es lo que `said` cuida—; lo concedido antes tampoco. Lo
// confirmado sí: son los ítems exactos que un bloqueo nombró y ella aprobó al contestarle (caso 186). Sin
// la comparación de `id`, porque el subagente puede reintentar después del mensaje en que ella contestó.
function confirmed(input, items) {
  if (process.env.CI || !input.agent_id || !input.session_id) return []
  const saved = load(input.session_id)
  const approved = (saved && saved.approved) || []
  return items.filter((item) => approved.includes(item))
    .map((item) => ({ item, via: used(input, saved, item, 'dale'), saved }))
}

// Lo que la persona no autorizó de lo que un guard está por frenar; lo que sí, queda concedido.
function unauthorized(input, items, asked = named) {
  const saved = said(input)
  if (!saved) {
    const passed = confirmed(input, items)
    if (passed.length) {
      const record = passed[0].saved
      grant(input, record, passed.map((one) => ({ item: one.item, via: one.via })))
    }
    const cleared = new Set(passed.map((one) => one.item))
    return items.filter((item) => !cleared.has(item))
  }
  const passed = items.map((item) => ({ item, via: why(input, saved, item, asked, true) })).filter((one) => one.via)
  grant(input, saved, passed)
  const cleared = new Set(passed.map((one) => one.item))
  return items.filter((item) => !cleared.has(item))
}

// Lo mismo sin conceder y sin heredar: lo que no está en el mensaje en curso queda pendiente aunque la
// sesión lo haya dejado pasar antes. Con `logged`, lo que pasa por la persona va al rastro de las concesiones, que
// es donde lo buscaba el 127: lo que publica dejó de concederse (caso 527).
function unauthorizedNow(input, items, asked = named, { logged = false } = {}) {
  const passed = authorized(input, items, { asked, inherit: false })
  if (logged) trail((load(input.session_id) || {}).root || opsRoot(input), input, passed)
  const cleared = new Set(passed.map((one) => one.item))
  return items.filter((item) => !cleared.has(item))
}

// Lo que quedó frenado, para que la confirmación del mensaje siguiente apruebe exactamente eso y nada más.
// Devuelve `false` si no hay persona a quien preguntarle, y si la hay, qué de lo frenado no quedó
// esperando: qué dice el bloqueo con eso, en `REFUSED` (approval.js).
//
// Si el último mensaje de la persona niega o frena, lo que se ataje después no queda esperando: ya contestó
// que no antes de que el agente lo intentara, y un aviso del runner en el medio no cambia eso. Desde que
// confirmar no exige una palabra (caso 184), dejarlo pendiente hacía que un «seguí con lo tuyo» aprobara
// el `.env` o el push que ella acababa de prohibir. Se mira el mensaje, y no sólo el ítem, porque un push
// no se nombra como un archivo.
//
// Pero el mensaje se mira en su primera cláusula, que es donde está la respuesta: lo que viene después
// puede negar otra cosa, y «dale, fijate si esto no es un defecto» dejaba sin anotar lo que ella estaba
// aprobando (caso 188). Lo que niega nombrando el ítem se respeta en cualquier cláusula —«dale, pero no el
// .env»—. Queda afuera la prohibición que no nombra nada después de la coma, «dale, pero no toques nada
// más»: ninguna lectura de palabras la separa de una negación sobre otro tema.
function hold(input, items) {
  const saved = present(input)
  if (!saved) return false
  try {
    const spoken = String(saved.spoken ?? saved.text ?? '')
    const head = spoken.split(CLAUSE)[0]
    const dropped = NEGATION.test(head) || HALT.test(head)
      ? items
      : items.filter((item) => mentions(spoken, item).denied
        || (item.startsWith('push ') && require('./orders').refusesPush(spoken)))
    const open = items.filter((item) => !dropped.includes(item))
    saved.pending = [...new Set([...saved.pending, ...open])]
    return save(input, saved) && { dropped }
  } catch { return false }
}

// Lo que quedó concedido en esta máquina para una instancia, para que `check` pueda mostrarlo. Se filtra
// por la raíz que anotó el mensaje: el directorio es uno solo por máquina, así que sin filtrar una
// instancia reportaría las exenciones de la de al lado, que es peor que no reportar ninguna.
//
// Un registro anterior a que la raíz se anotara no trae el campo y queda afuera, igual que uno escrito
// fuera de toda instancia —ahí `opsRoot` devuelve vacío—: decir «concedido» sin saber dónde es exactamente
// lo que este filtro existe para evitar (caso 117).
function grantedIn(root) {
  let names = []
  try { names = fs.readdirSync(DIR) } catch { return [] }
  const found = new Set()
  for (const name of names) {
    let saved = null
    try { saved = JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8')) } catch { continue }
    if (!saved || !saved.root || saved.root !== root) continue
    for (const one of saved.granted || []) found.add(one)
  }
  return [...found].sort()
}

module.exports = { DIR, record, recordPath, delegated, said, present, wordsOf, authorized, unauthorized,
  unauthorizedNow, hold, grantedIn, grantRan, placed, spokenOf, isPush, refuses, misread, namedUnasked, namedCommand,
  CLAUSE, HALT, NEGATION, confirmedOnly, readOf }
