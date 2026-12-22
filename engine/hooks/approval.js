'use strict'

// La aprobación de una operación: una lista de rutas que una persona escribió a mano para autorizar
// exactamente ese cambio. Existe porque la vía que había era una variable de entorno, y una variable es
// por sesión: prendida antes de lanzar el runner deja el guard apagado hasta que la sesión cierre.
//
// El archivo es uno solo para todos los guards, y por eso no se llama de gobernanza: lo que alguien
// escribe a mano son rutas, y quién las mira lo decide qué guard esté juzgando esa ruta. La
// contracara es que aprobar una migración y un borrado de prueba en la misma lista los autoriza a los
// dos — que es correcto, porque las escribió la misma persona en el mismo acto.
//
// El `Makefile` de este repositorio ya dice cuál es el alcance correcto —«la autorización de R10 es
// por operación y humana»—, y una llave que dura toda la sesión no lo es.
//
// **Se coteja, no se consume.** Borrar el archivo al leerlo daría el mismo alcance y traería dos cosas
// que no queremos: hoy ningún guard escribe en el repositorio, y `governance` corre antes que `verify`,
// así que un commit frenado por otra razón se habría llevado puesta la aprobación y habría que
// rehacerla. Cotejando, la aprobación vale para las rutas que nombra y para ninguna otra: lo que se sume
// al índice vuelve a frenar, que es «por operación» sin fecha ni contador.
//
// Queda a la vista porque `check` avisa mientras exista. Sin eso, un archivo olvidado sigue autorizando
// esas mismas rutas la próxima vez que alguien las stagee, que es la puerta abierta que esto evitaba.
//
// El archivo es la vía de cuando no hay chat. Con una persona hablando, lo que ella pidió ya está
// aprobado —cómo se sabe, en `chat.js`—, y escribir el archivo deja de ser necesario (caso 098).

const path = require('node:path')
const fs = require('node:fs')
const { opsRoot, cwdOf, toplevel, gitDirectory } = require('./input')
const CHAT = require('./chat')
const BT = require('./block-trail')
const CF = require('./confirm')

const APPROVAL = '.ops-approval'
// Con lo que abre el bloqueo que quien trabaja resuelve solo. `ops governed` lo busca para saber si espera a alguien.
const SELF_FIX = 'Esto lo corregís vos, con lo que dice arriba: no hace falta preguntarle a nadie. '

// Una ruta se aprueba absoluta, que es la única forma que nombra un checkout. Relativa, `package.json` era el
// manifiesto de todos los repositorios de un sidecar y de todos los árboles de sus líneas de trabajo, así que
// la línea que una persona escribió para uno aprobaba los demás (caso 445). `at` es para la ruta que trae una
// herramienta —relativa al cwd de la llamada si viene así, como la de un parche—, e `inRepo` para la del
// índice, relativa a la raíz real de su repositorio.
const at = (input, raw) => path.resolve(cwdOf(input), raw)
// Dónde corre un comando, para el lugar que lleva su aprobación (caso 446): el primer `git -C` o `cd`, como lo lee
// `gitDirectory`. Con dos destinos distintos, o uno que el shell expande, ese lugar sería una suposición y una línea
// sobre él valdría donde no debe: `sure` lo dice, y quien lo usa no ofrece línea. Para `gh`, que corre en la carpeta
// del shell, el `-C` de un `git` del mismo comando no cuenta.
function locate(raw, input, { shell = false } = {}) {
  const text = shell ? raw.replace(/(^|\s)git(?:\s+-C\s+\S+)+/g, '$1git') : raw
  const targets = [...text.matchAll(/(?:\s-C\s+|(?:^|[;&|\n]\s*)cd\s+)(['"]?)([^\s'";&|]+)\1/g)].map((one) => one[2])
  const sure = new Set(targets).size <= 1 && !targets.some((one) => /[$`*?~]/.test(one))
  return { dir: gitDirectory(text, cwdOf(input), input), sure }
}

function inRepo(dir) {
  // La raíz se pide recién al primer uso: un commit que no frena nada no paga el `rev-parse`.
  let top = ''
  return (file) => path.join(top || (top = toplevel(dir)), file)
}

// Una ruta por línea, y la que empieza con `#` es un comentario: un `#` más adentro es parte de la línea, porque el
// bloqueo ofrece comandos enteros y uno puede traerlo (caso 676). El archivo ausente y el vacío son lo mismo: no hay
// nada aprobado, que es el estado normal. Un push se aprueba igual, con la línea `push <remoto> <rama> @ <repo>`
// tal cual y sin patrones: `feat/*` convertiría una aprobación puntual en un permiso (caso 103).
//
// El texto se lee aparte del archivo porque `self-approval` compara lo que se está por escribir contra lo
// que ya está en disco: con dos parsers, una línea podría contar de un lado y no del otro (caso 119).
const lines = (text) => text.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'))

function read(root) {
  try { return lines(fs.readFileSync(path.join(root, 'planning', APPROVAL), 'utf8')) } catch { return [] }
}

// Qué queda sin aprobar de lo que un guard está por bloquear. Se reporta sólo eso: mandar a revisar lo
// que ya se aprobó es lo que hace que la próxima vez nadie lea el mensaje. Cuenta también lo que la
// persona pidió en el chat.
const left = (root, files, input) => {
  const approved = filedSet(root, input)
  return files.filter((file) => !approved.has(file))
}

// El archivo, para cotejar: cada línea que coincide con lo que un guard iba a frenar lo destrabó, y queda en el rastro
// de concesiones (caso 674). El push no pasa por acá: lo que el archivo le aprueba ya va a `.push-log`.
function filedSet(root, input) {
  const approved = new Set(root ? read(root) : [])
  return { has: (item) => {
    const hit = approved.has(item)
    if (hit) BT.filed(root, input, [item])
    return hit
  } }
}

function pending(root, files, input, asked) {
  return CHAT.unauthorized(input, left(root, files, input), asked)
}

// Lo mismo para leer una credencial, que se concede como lectura (`CHAT.readOf`). Lo concedido antes para la ruta —una
// escritura confirmada— la sigue abriendo.
function readPending(root, files, input) {
  const filed = filedSet(root, input)
  const unfiled = left(root, files, input).filter((file) => !filed.has(CHAT.readOf(file)))
  const confirmed = (items, inherit) => CHAT.authorized(input, items, { asked: CHAT.confirmedOnly, inherit })
    .map((one) => one.item)
  const asRead = (items, inherit) => items.filter((file) => confirmed([CHAT.readOf(file)], inherit).length)
  const now = [...new Set([...asRead(unfiled, false), ...confirmed(unfiled, false)])]
  if (now.length) CHAT.grantRan(input, now.map(CHAT.readOf), 'dale')
  const rest = unfiled.filter((file) => !now.includes(file))
  const before = new Set([...asRead(rest, true), ...confirmed(rest, true)])
  return rest.filter((file) => !before.has(file))
}

// Lo mismo sin heredar lo que la sesión venía concediendo: pregunta cada vez y no concede nada. Lo usan los gates
// de commit —`governance`, `verify`, `comments` y `dependencies`— y los guards que tampoco heredan: los límites,
// la línea y la configuración.
//
// Commitear está del lado de publicar y no del de leer, y por qué esa diferencia decide quién hereda está
// en `push.js`. Lo propio de un commit es que el objeto del permiso se mueve solo: lo que autoriza uno no
// dice nada del siguiente, porque el índice ya es otro. Nadie lo había decidido para los gates —heredaban
// por venir todos de `pending`—, y se midió: con otro mensaje en curso, un commit de gobernanza pasaba
// (caso 119).
function pendingNow(root, files, input, asked, options) {
  return CHAT.unauthorizedNow(input, left(root, files, input), asked, options)
}

// El archivo que el guard va a leer, nombrado desde la carpeta en la que está la sesión. En sidecar la
// sesión se abre en el workspace y la instancia es una subcarpeta, así que `planning/` a secas nombraba
// otro directorio y pegar ahí no destrababa nada (caso 097).
function where(input) {
  const root = opsRoot(input)
  if (!root) return `planning/${APPROVAL}`
  const file = path.join(root, 'planning', APPROVAL)
  const session = process.env.CLAUDE_PROJECT_DIR || process.env.GEMINI_PROJECT_DIR || cwdOf(input)
  const relative = path.relative(session, file)
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : file
}

// Lo que el último mensaje de la persona negaba no quedó esperando su confirmación, así que un «dale» no
// lo aprobaría: ofrecerlo sería mandarla a contestar para volver a frenar (caso 188). Pedirlo de nuevo lo vuelve a
// frenar, y ahí sí queda esperando su sí.
function REFUSED(items, input = {}) {
  return `Lo último que dijo la persona niega o frena ${items.join(', ')}, así que no quedó esperando su `
    + 'confirmación y un sí no lo aprobaría: no reintentes. '
    + (input.agent_id
      ? 'Devolvele el bloqueo a quien te lanzó. '
      : 'Si lo quiere, que lo pida en el chat. ')
}

// Cómo se toma la salida angosta, dicho una vez porque lo dicen todos los bloqueos que la tienen. Lleva
// las líneas exactas porque lo que se coteja no siempre es lo que se escribiría a mano —una ruta resuelta,
// un comando entero, un ítem que no es una ruta— y una línea en otra forma no pega: sin decirla, lo que
// quedaba a mano era la variable (caso 089). Nombra también la variable: sigue existiendo, y esconderla
// haría que quien la necesite la descubra sin saber su alcance.
//
// Con una persona en el chat, además, deja anotado lo que se frenó —para eso llama a `hold`— y lo dice
// primero: contestar es más corto que editar un archivo, y es lo que la persona ya está haciendo. El
// archivo queda como cosa de ella: dicho en imperativo, el agente leía «aprobalo» como una orden para él
// e intentaba escribírselo en vez de reintentar, medido en una sesión real de Claude Code.
//
// `pasteable` es lo que se puede aprobar por archivo, y por defecto es todo: un guard lo angosta cuando lo
// que tiene a mano no sirve para pegar —por qué, en `secrets-shell.js` (caso 118)—. Lo frenado se anota
// igual, así que el «dale» sigue cubriendo todo.
// `turn` lo pasa el guard que no hereda —los de límites, el de la configuración y lo que publica—: decirle a la
// persona que su confirmación «sigue valiendo en los mensajes siguientes» cuando vale el turno era una afirmación
// falsa en el bloqueo, vista en una sesión real de Gemini (caso 370).
function HOW(variable, lines, input, pasteable = lines,
  { durable = false, fixable = false, turn = false, unpasteable = '', command = false, reading = false } = {}) {
  // Con diálogo no se anota nada para el chat: lo que se aprobaría con el mensaje siguiente lo aprueba el
  // diálogo, y un pendiente que sobreviviera lo podría aprobar un mensaje sobre otra cosa (caso 221).
  // Sin nada que aprobar no hay diálogo: `plan-first` con un plan a la vista pide escribir el plan, no un sí.
  //
  // Y tampoco lo hay para lo que el agente puede corregir solo (`fixable`): el mensaje del guard ya dice la
  // otra forma de hacerlo, así que no hay nada que una persona tenga que decidir. Preguntárselo costaba una
  // espera por algo que se arreglaba en segundos (caso 285). La salida por confirmación y por archivo se
  // conserva, para el caso en que la otra forma no exista y la persona quiera dejarlo pasar igual.
  const native = !fixable && lines.length > 0 && CF.native(input)
  if (native) CF.askPerson(input)
  const asHeld = reading ? lines.map(CHAT.readOf) : lines
  const held = native ? false : CHAT.hold(input, asHeld)
  const dropped = held ? held.dropped.map((one) => lines[asHeld.indexOf(one)]) : []
  const chat = held && dropped.length < lines.length
  const stuck = lines.filter((one) => !pasteable.includes(one))
  // Y por archivo también: la línea de la ruta abriría además escribirla, para siempre.
  const shown = reading ? pasteable.map(CHAT.readOf) : pasteable
  // El alcance del «dale» va con la oferta y no después. La rama del pegado ya decía el suyo —«valen para
  // ese conjunto»— y la del chat no decía ninguno, siendo la que se ofrece primero. Las dos mitades que
  // faltaban no son la misma: que **cubre lo frenado y nada más** explica por qué un archivo nuevo vuelve a
  // frenar, que desde afuera se lee como que el guard se olvidó; y que **sigue valiendo en los mensajes
  // siguientes** es la dirección permisiva, la que nadie nota porque lo que no ocurre es un bloqueo.
  // `check` la muestra al final de la corrida —es lo que trajo el 117—, y al concederla no la decía nadie
  // (caso 170).
  // Un subagente no puede esperar la respuesta —su turno termina antes—, así que lo que le toca es
  // devolver el bloqueo: preguntar lo hace quien lo lanzó, y el reintento pasa aunque vuelva a ser delegado
  // (caso 186).
  const fix = SELF_FIX
  const lead = fixable
    ? fix + (input.agent_id
      // Lo mismo que la rama del subagente de abajo: sin decir quién confirma, la frase siguiente —«esa confirmación
      // cubre…»— hablaba de una confirmación que el texto nunca ofreció (caso 424).
      ? 'Si no hay forma de hacerlo así, devolvele el bloqueo a quien te lanzó, para que se lo pregunte a la persona: '
        + 'si ella lo confirma, el mismo cambio pasa aunque lo reintente un subagente. '
      : 'Si la persona quiere dejarlo pasar igual, alcanza con que lo confirme con sus palabras. ')
    : input.agent_id
    ? 'Sos un subagente y no podés esperar la respuesta: devolvele a quien te lanzó qué se frenó y por qué, '
      + 'para que se lo pregunte a la persona. Si ella lo confirma, el mismo cambio pasa aunque lo reintente '
      + 'un subagente. '
    : 'Decile a la persona qué se frenó y por qué, y pedile que lo confirme con sus palabras: un «dale» '
      + 'alcanza, pero no hace falta esa palabra. Si lo que contesta es un sí, reintentá el mismo cambio y '
      + 'pasa; si duda, pregunta o dice que no, no reintentes. Juzgarlo te toca a vos: el guard sólo frena la '
      + 'respuesta que niega, frena o pregunta. '
  // Sin esto, frenar lo que ella acababa de nombrar se leía como que el guard la había ignorado (caso 521).
  const unasked = chat ? CHAT.namedUnasked(input, lines.filter((one) => !dropped.includes(one)), { command }) : []
  const named = unasked.length ? `La persona nombró ${unasked.map(CHAT.spokenOf).join(', ')} en su mensaje, pero `
    + 'en una pregunta, y el guard no la toma como pedido; tampoco es un no. ' : ''
  const by = chat ? CHAT.misread(input, asHeld) : ''
  const again = by ? `La persona ya contestó este bloqueo, pero el guard no tomó su respuesta como un sí: leyó ${by}, `
    + 'y frena la respuesta que niega o pregunta aunque hable de otra cosa. '
    // Lo que el agente corrige solo no espera un sí: la instrucción de preguntar contradiría la de corregirlo.
    + (fixable ? '' : input.agent_id ? 'Pasáselo así a quien te lanzó, para que se lo explique a ella. '
      : 'Si era un sí, decíselo y que lo confirme de nuevo; si dudaba o se negaba, no reintentes. ') : ''
  const ask = native ? CF.LEAD : chat
    ? again + named + lead + 'Esa confirmación cubre lo que se frenó y nada más —algo nuevo vuelve a frenar— y '
      + (turn ? 'vale para este turno, o para el del mensaje siguiente si todavía no se usó; después vuelve a '
        + 'preguntarse. '
        : 'sigue valiendo en los mensajes siguientes hasta que ella lo niegue. ')
    : (fixable ? fix : '')
  const refused = dropped.length ? REFUSED(dropped, input) : ''
  const keep = chat && durable ? KEEP(input, shown.filter((one, at) => !dropped.includes(pasteable[at]))) : ''
  // Sin chat la salida es la misma, y también se dice como cosa de ella: el imperativo que el párrafo de
  // arriba sacó de la rama con chat seguía acá, y es lo único que ve quien no tiene a nadie en el chat
  // (caso 194). A quien corre el guard le toca otra cosa, y se le dice cuál. Vale también cuando hay persona
  // pero no se le ofrece contestar, porque su último mensaje negaba todo lo frenado.
  // Sin nadie que conteste en esta sesión pero con alguien que la lanzó —un subagente, o un rol lanzado con
  // `CAUCE_DELEGATED`—, las líneas son para quien la lanzó: si las agrega con su herramienta de edición y tiene a la
  // persona delante, `self-approval` se lo pregunta con un clic. Mandar a la persona a editar el archivo a mano era lo
  // único que ofrecía el bloqueo de un rol, también para lo que el agente corregía solo (caso 660).
  // Lo que la persona ya negó no se le ofrece a quien la lanzó: ahí queda `REFUSED`.
  const handsBack = !chat && !native && !dropped.length && (CHAT.delegated() || Boolean(input.agent_id))
  const root = opsRoot(input)
  const listed = shown.map((line) => `  ${line}\n`).join('')
  const back = fixable ? 'Si no hay forma de hacerlo así, devolvele'
    : 'Esto lo aprueba una persona, y acá no hay quien conteste: devolvele'
  const paste = handsBack
    ? `${back} el bloqueo a quien te lanzó` + (pasteable.length
      ? `, que agrega tal cual en ${root ? path.join(root, 'planning', APPROVAL) : where(input)} estas líneas:\n`
        + listed + 'Que las agregue con su herramienta de edición: con la persona delante, su runner se lo pregunta '
        + 'con un clic, o le pide que lo confirme; si no hay nadie, las pega ella. Cada línea vale hasta que alguien '
        + 'la borre, y lo que no esté ahí vuelve a frenar. Vos no las escribas —un guard lo frena—: reintentá cuando '
        + 'estén. '
      : '. ')
    : pasteable.length
    ? (chat || native ? 'Si prefiere aprobarlo a mano, que pegue ella'
      : fixable ? 'Si no hay forma de hacerlo así, lo aprueba una persona: que pegue ella'
        : 'Esto lo aprueba una persona: que pegue ella')
      + ` tal cual en ${where(input)} estas líneas:\n` + listed
      + 'Cada línea vale hasta que alguien la borre, y lo que no esté ahí vuelve a frenar. '
      + (chat ? '' : 'Vos no lo escribas —un guard lo frena—: decí qué se frenó y dónde, y reintentá cuando esté. ')
    : ''
  // Por qué no hay línea lo dice el guard cuando no es la expansión del shell, que es el caso de siempre.
  const unresolved = stuck.length
    ? `Por archivo no hay línea que pegar para ${stuck.join(', ')}: ` + (unpasteable
      || 'la ruta llegó con una expansión del shell sin resolver, y la aprobación compara texto, así que esa '
        + 'línea sólo valdría para un comando escrito igual. Volvé a correrlo con la ruta escrita y el bloqueo '
        + 'va a decir qué pegar.') + ' '
    : ''
  // Sin variable no se nombra ninguna. Un guard que no tiene apagado por sesión no debería anunciar uno, y
  // los que estrenan salida angosta con el 117 no lo tienen a propósito: ofrecer el permiso más ancho
  // cuando alcanza el más angosto es lo que hizo que la variable fuera la vía que quedaba a mano (caso 089).
  const off = variable
    ? `La variable ${variable}=1 sigue existiendo y apaga el guard para toda la sesión, que es por lo que no `
      + 'es la vía recomendada.'
    : ''
  // Sólo donde hay una ruta que aprobar, que es lo que esa sección explica, y sólo si la instancia ya la tiene: una
  // que todavía no corrió `upgrade` la nombraría sin poder abrirla (caso 704).
  const guide = pasteable.length && root && fs.existsSync(path.join(root, 'planning', 'OPERATING.md'))
    ? `Qué ruta aprueba qué y cómo funciona cada salida: ${path.join(root, 'planning', 'OPERATING.md')}, en «Cuando un `
      + 'guard te frena con razón». '
    : ''
  return ask + keep + refused + paste + unresolved + guide + off
}

// La lectura que un proyecto necesita siempre —el token con que su regla manda autenticar— se preguntaba en
// cada sesión, porque el «dale» dura la sesión y la línea del archivo la tenía que pegar la persona a mano:
// «pon esa línea» o «acepto que leas» no le alcanzaban al agente para escribírsela (caso 202).
//
// La pregunta va entera al agente, y no se le pide a la persona ninguna frase: cuál de las dos cosas quiso la
// juzga él, igual que el «dale» (caso 184). Lo que hace el guard es dejar anotados, además de lo frenado, el
// archivo de aprobación, así que la misma confirmación que habilita leer habilita escribir **esas líneas y
// ninguna otra** —cuáles, lo compara `self-approval`—. Sólo lo ofrece un guard de lectura: una lectura
// frena siempre la misma ruta, y ahí una línea permanente es lo que la persona está pidiendo; para un
// commit, lo frenado cambia con el índice y dejarlo escrito no le ahorra nada a nadie.
function KEEP(input, lines) {
  const root = opsRoot(input)
  if (!root || !lines.length) return ''
  const held = CHAT.hold(input, [path.join(root, 'planning', APPROVAL)])
  if (!held || held.dropped.length) return ''
  return 'Preguntale también si quiere dejarlo aprobado para siempre, para no volver a preguntarlo en otra '
    + `sesión. Si esa es su intención, agregá a ${where(input)} las líneas de abajo, con un comentario arriba que `
    + 'diga quién lo aprobó, cuándo y para qué: la misma confirmación te deja escribirlas. Si sólo quiso que '
    + 'leas ahora, no las escribas y vale para esta sesión. '
}

// Las dos exenciones que sobreviven a un bloqueo, para que `check` las muestre juntas: la lista que una
// persona escribió a mano, y lo que la sesión fue concediendo sola a medida que los guards dejaban pasar.
// Ninguna de las dos caduca por su cuenta, así que lo único que las cierra es verlas en cada corrida.
//
// La segunda no se veía en ninguna parte hasta 0.86.0. El 116 la trajo para que la persona no tuviera que
// repetir la autorización en cada mensaje —y eso está bien—, pero quedó del lado que nadie audita: vive en
// el temporal del sistema, mientras que por una sola línea del archivo `check` sí avisaba. Una exención que
// no se ve es un límite que ya no existe (caso 117).
//
// Una credencial aprobada se nombra aparte, y no como algo «sin borrar». Está ahí a propósito —la dejó
// escrita la persona para no volver a autorizar la misma lectura en cada sesión (caso 202)—, y contada
// junto a lo que quedó de un commit se leía como un olvido que había que limpiar. Sigue saliendo en cada
// corrida, igual que `writableOutsideRoots`: una exención deliberada también se ve.
function warnings(root) {
  const out = []
  const { credential } = require('./files')
  const all = read(root)
  // Una nota es un `#` después de un blanco, como en el shell: `c#/`, `feat#1` o `nuevo#1.txt` son nombres. Mata la
  // línea detrás del lugar, o sin lugar cuando lo que queda antes es una ruta, una palabra o un push. Un comando de
  // varias palabras puede traer su propio `#`, el que ofreció el bloqueo, y no se marca.
  const noted = (line) => {
    const at = line.lastIndexOf(' @ ')
    if (at >= 0 && path.isAbsolute(line.slice(at + 3))) return /\s#/.test(line.slice(at + 3))
    const head = line.match(/^(.*?)\s#/)
    if (!head) return false
    const before = head[1].trim()
    return !/\s/.test(before) || path.isAbsolute(before.replace(/^(?:read|escribe|declara) /, ''))
      || /^push \S+ \S+$/.test(before)
  }
  const commented = all.filter(noted)
  const approved = all.filter((line) => !commented.includes(line))
  // Una ruta relativa es la forma de antes del 445: ya no aprueba nada, y sin nombrarla se leía como una aprobación
  // vigente. Una línea de una palabra puede ser también el comando que `workers` aprueba —`vitest`, `./vitest`—, que
  // sigue valiendo: ésas las reconoce el propio guard.
  const { launches } = require('./workers')
  // La línea de lectura de una credencial (`read <ruta>`) se juzga por su ruta.
  const bare = (line) => line.replace(/^read /, '')
  const relative = (one) => !/\s/.test(one) && !path.isAbsolute(one) && !launches(one)
  const stale = approved.filter((line) => relative(bare(line)))
  // Lo mismo para un comando cuyo efecto depende de dónde corre y que se aprobó sin lugar (caso 446).
  const { unplaced } = require('./shell')
  const placeless = unplaced(root, approved.filter((line) => /\s/.test(line)))
  const { rewrittenPull } = require('./delivery')
  const { takenWhole } = require('./shell')
  const reshaped = approved
    .filter((line) => !placeless.includes(line) && rewrittenPull(line) && !takenWhole(root, line))
  const old = [...stale, ...placeless, ...reshaped]
  const secret = approved.filter((line) => !old.includes(line) && credential({ cwd: root }, bare(line)))
  const rest = approved.filter((line) => !old.includes(line) && !secret.includes(line))
  if (commented.length) {
    out.push(`planning/${APPROVAL}: ${commented.length} línea(s) con un comentario al final, que ya no aprueban nada: `
      + `${commented.join(', ')}. El comentario va en su propia línea, empezando con \`#\`, y la línea como la `
      + 'nombra el bloqueo')
  }
  if (stale.length) {
    out.push(`planning/${APPROVAL}: ${stale.length} línea(s) con una ruta relativa, que ya no aprueba nada: `
      + `${stale.join(', ')}. Una ruta se aprueba entera, como la nombra el bloqueo; si todavía hace falta, que `
      + 'la vuelva a aprobar una persona con esa línea')
  }
  if (placeless.length) {
    out.push(`planning/${APPROVAL}: ${placeless.length} línea(s) sin el lugar donde valen, que ya no aprueban nada: `
      + `${placeless.join(', ')}. Un comando que depende de dónde corre se aprueba con el repositorio o la carpeta `
      + 'que nombra el bloqueo, y uno de `gh` nombrando --repo')
  }
  if (reshaped.length) {
    out.push(`planning/${APPROVAL}: ${reshaped.length} línea(s) de un PR escritas con el comando entero, que ya no `
      + `aprueban nada: ${reshaped.map((line) => `${line} → ${rewrittenPull(line)}`).join('; ')}. Se escriben como `
      + 'las muestra el bloqueo, una por línea')
  }
  if (secret.length) {
    out.push(`planning/${APPROVAL}: ${secret.length} credencial(es) aprobadas hasta que se borre su línea: `
      + secret.join(', '))
  }
  if (rest.length) {
    out.push(`planning/${APPROVAL}: ${rest.length} ruta(s) aprobadas y sin borrar; `
      + 'el archivo sigue autorizándolas')
  }
  const granted = CHAT.grantedIn(root)
  if (granted.length) {
    out.push(`${granted.length} concedido(s) en el chat de esta sesión: ${granted.join(', ')}`)
  }
  return out
}

module.exports = {
  APPROVAL, at, inRepo, locate, placed: CHAT.placed, spokenOf: CHAT.spokenOf, isPush: CHAT.isPush, lines, read,
  namedCommand: CHAT.namedCommand,
  filedSet, pending, pendingNow, readPending, where, HOW, REFUSED, SELF_FIX, warnings,
}
