'use strict'

// Si un `git push` se publica, y con qué autorización. R10 pide «la autorización configurada para el
// proyecto», y hasta 0.81.0 era un solo interruptor: `runner.allowPush` dejaba pasar cualquier push —a la
// rama viva, y de un subagente igual que de la persona— y, apagado, frenaba también el que la persona
// acababa de pedir con todas las letras (casos 103 y 108).
//
// Lo que garantiza, en orden:
//
// - Un subagente no publica, con ningún permiso: es trabajo que el agente delegó, dos pasos más lejos de
//   la persona que la sesión. El push sale de la sesión principal.
// - Una rama viva —`main`, `master`, la rama por defecto de cada remoto y las de `runner.liveBranches`— no la
//   alcanza ni `allowPush` ni una orden del chat: se confirma siempre, con el clic o con la respuesta de la persona al
//   bloqueo, y vale hasta su mensaje siguiente. Sin persona que conteste, o si publica todas las ramas, borra la viva o
//   no deja leer a dónde va, la alcanzan sólo `runner.pushToLiveBranches` y la línea exacta en `.ops-approval`, con el
//   repositorio del que sale: la escribe una persona a mano y los guards de límites no dejan que el agente se la
//   escriba.
// - A una rama de trabajo, o a una viva ya nombrada, la alcanzan `allowPush`, la línea exacta en
//   `.ops-approval`, un mensaje de la persona que ordena ese push con su remoto y su rama, o un «dale» al
//   push que quedó frenado. Qué cuenta como orden lo decide `chat.js`.
//
// El `--force` no llega hasta acá: lo frena `destructive` antes, sin override (R8).

const path = require('node:path')
const { block, commandOf, opsRoot, configOf, toplevel } = require('./input')
const AP = require('./approval')
const { SAME_COMMAND, masked, shellWord, unquoted } = require('./quoting')
const CHAT = require('./chat')
const { ordersPush } = require('./orders')
const CF = require('./confirm')
const TRAIL = require('./trail')
const { decide } = require('./push-destination')
// Lecturas locales e inocuas del repositorio: ninguna de estas consultas habla con el remoto.
const { gitText: git } = require('../core/git')

// Lo que va entre `git push` y el fin del comando.
const PUSH = new RegExp(String.raw`\bgit\s+push\b(${SAME_COMMAND}*)`, 'g')
// Una redirección no es un refspec: `2>` salía como una rama más y la orden del chat no la nombraba nunca. Con el
// operador solo —también `>&` sin descriptor—, su destino es la palabra siguiente.
const REDIRECT = /^(?:\d*|&)(?:>\||>>?|<)(&\d*-?)?(.*)$/
// Las banderas que llevan su valor en la palabra siguiente: sin saltearlo, el valor se leía como remoto.
// Contrastadas con `git push -h` de git 2.53.0; `--force-with-lease` y `--signed` sólo lo aceptan con `=`.
const VALUED = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec', '--recurse-submodules'])
// Banderas cortas juntas, como `-uo`: la primera `o` toma lo que le sigue en la palabra, o la palabra siguiente si es
// la última letra. Es la única corta de `git push` que lleva valor.
const SHORT_VALUED_LAST = /^-[a-np-zA-Z0-9]*o$/
// Las opciones largas de `git push -h` en git 2.53.0, que acepta cualquier prefijo que nombre una sola. Un prefijo
// ambiguo git lo rechaza sin publicar, y se deja como está. Las formas `no-` no llevan valor ni publican de más.
const LONG = ['all', 'atomic', 'branches', 'delete', 'dry-run', 'exec', 'follow-tags', 'force', 'force-if-includes',
  'force-with-lease', 'ipv4', 'ipv6', 'mirror', 'porcelain', 'progress', 'prune', 'push-option', 'quiet',
  'receive-pack', 'recurse-submodules', 'repo', 'set-upstream', 'signed', 'tags', 'thin', 'verbose', 'verify']
function longOption(word) {
  const match = /^--([^=]+)(=.*)?$/.exec(word)
  if (!match) return word
  const named = LONG.filter((name) => name.startsWith(match[1]))
  return named.length === 1 ? `--${named[0]}${match[2] || ''}` : word
}
// Publican todas las ramas, así que entre ellas la viva: no hay una rama que nombrar ni que aprobar.
const EVERY = new Set(['--all', '--branches', '--mirror'])

// La rama por defecto de un remoto es la que git anota en `refs/remotes/<remoto>/HEAD`: la escribe el
// `clone` y la cambia `git remote set-head`, así que el proyecto la declara sin un campo nuevo. `main` y
// `master` cuentan siempre, porque un remoto agregado a mano no la anota. Y las que el proyecto declara en
// `runner.liveBranches`: con GitFlow, `develop`, `staging` o `production` son tan vivas como `main` (caso 533).
function liveBranches(dir, root) {
  const declared = root ? (configOf(root).runner || {}).liveBranches : null
  const live = new Set(['main', 'master', ...(Array.isArray(declared) ? declared : [])])
  const refs = git(dir, ['for-each-ref', '--format=%(refname)%09%(symref)', 'refs/remotes/'])
  for (const line of refs.split('\n')) {
    const [name, target] = line.split('\t')
    if (!target || !name.endsWith('/HEAD')) continue
    live.add(target.slice(name.length - 'HEAD'.length))
  }
  return live
}

// A dónde publicaría un `git push` sin rama: lo que git resuelve como `@{push}`, que ya aplica
// push.default y el remoto de publicación que declare la rama. Sin upstream no resuelve, y git mismo
// tampoco sabría a dónde ir.
function pushTarget(dir, current) {
  if (!current) return null
  const remote = git(dir, ['for-each-ref', '--format=%(push:remotename)', `refs/heads/${current}`])
  const full = git(dir, ['rev-parse', '--symbolic-full-name', '@{push}'])
  const prefix = `refs/remotes/${remote}/`
  return remote && full.startsWith(prefix) ? { remote, branch: full.slice(prefix.length) } : null
}

// Los pushes de un comando con sus argumentos crudos. Los de afuera de las comillas se buscan con lo entrecomillado
// tapado: un `;` en un valor no los corta, y un `git push` escrito en una cadena no se come al que sigue a la cadena
// (casos 696 y 697). Los de adentro de una cadena —`bash -c '…'`, `eval "…"`— los parte otro shell, y llevan `quoted`.
function pushesOf(command) {
  const hidden = masked(command)
  const outer = [...hidden.matchAll(PUSH)].map((match) => {
    const end = match.index + match[0].length
    return { index: match.index, args: command.slice(end - match[1].length, end) }
  })
  const inner = [...command.matchAll(PUSH)].filter((match) => hidden[match.index] === '\u0000')
    .map((match) => ({ index: match.index, args: match[1], quoted: true }))
  return [...outer, ...inner].sort((one, other) => one.index - other.index)
}

// Lo que sigue a un comentario no le llega a git (caso 687). Se corta sólo si antes del `#` no hay nada que lo pueda
// esconder —comillas, `$`, backticks, barras—: leer eso como el shell es otro léxico, y un corte de más escondería la
// rama que se publica. Si lo hay, se lee todo, y lo que no es una rama frena. Vale igual para un push escrito en una
// cadena, cuyo shell corta el `#` de adentro (caso 697), salvo que después del `#` haya un `$` o un backtick: el shell
// de afuera puede meter ahí un salto de línea, y detrás, otro push. Sólo sobre el texto crudo: un argv ya leído y
// unido perdió las comillas, y ahí un `#` puede ser parte de una rama.
function withoutComment({ args, quoted }) {
  const comment = args.search(/(?:^|[ \t])#/)
  if (comment < 0 || (quoted && /[$`]/.test(args.slice(comment)))) return args
  return /['"`$\\]/.test(args.slice(0, comment)) ? args : args.slice(0, comment)
}

// Si un push reescribe historia (R8), leído como git lee sus palabras: un refspec con `+` —también entre comillas—,
// `--force` en cualquiera de sus formas, o una `f` en banderas cortas juntas antes de la `o`, que toma el resto como
// valor. Lo que es valor de una opción no fuerza nada: `-o "t=$(date +%s)"` y `-of` (caso 696). Un push que no se lee
// por palabras —en una cadena, en `"$(…)"`, en el valor de otro— se lee como texto, como antes. Y como texto también
// la palabra que una sustitución puede partir o empezar —sin comillas, o con sólo comillas vacías o variables delante—,
// porque lo que produce no está escrito: `$(echo +HEAD):x`, `$P"$(echo +HEAD)":x`.
const FORCED = String.raw`(?:(?:-[a-zA-Z0-9]*f[a-zA-Z0-9]*|--force(?:-with-lease|-if-includes)?)\b|(?:\\?['"])*\+\S)`
const FORCE_TEXT = new RegExp(String.raw`^git\s+push\b${SAME_COMMAND}*\s${FORCED}`)
// Lo mismo dentro de una palabra, que puede ser larga: un tramo de comillas se lee desde su comienzo, y uno de letras,
// entero y sin retroceder. Con `FORCED` cada intento retrocedía sobre el tramo, y era cuadrático.
const FORCE_INSIDE = new RegExp(String.raw`(?:^|[\s($\`'"])(?:-(?=[a-zA-Z0-9]*f)(?=([a-zA-Z0-9]*))\1\b`
  + String.raw`|--force(?:-with-lease|-if-includes)?\b)|(?:^|[\s($\`]|(?<![\\'"])['"])(?:\\?['"])*\+\S`)
const substituted = (raw) => /[`]|\$\(/.test(masked(raw))
  || /^(?:''|"|\$\w+|\$\{[^}]*\})*(?:\$\(|`)/.test(raw)
function forces(command) {
  const outer = pushesOf(command).filter((push) => !push.quoted)
  const starts = new Set(outer.map((push) => push.index))
  const nested = [...command.matchAll(/\bgit\s+push\b/g)]
    .some((match) => !starts.has(match.index) && FORCE_TEXT.test(command.slice(match.index)))
  return nested || outer.some((push) => {
    const raw = push.args.match(WORD) || []
    return raw.some((word) => substituted(word) && FORCE_INSIDE.test(word)) || forcedWords(raw.map(shellWord))
  })
}
function forcedWords(words) {
  let ended = false
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at]
    if (ended || !word.startsWith('-')) {
      if (word.startsWith('+')) return true
    } else if (word === '--') ended = true
    else {
      const long = longOption(word)
      if (/^--force(?:-with-lease|-if-includes)?(?:=|$)/.test(long) || /^-[a-np-zA-Z0-9]*f/.test(word)) return true
      if (VALUED.has(long) || SHORT_VALUED_LAST.test(word)) at += 1
    }
  }
  return false
}

// Las palabras de un push como las parte el shell: una cadena entre comillas con espacios es una sola (caso 695).
// Un `$(…)` sin comillas también, aunque lleve espacios.
const WORD = /(?:\$\([^)]*\)|[^\s'"\\$]+|\$|\\.|'[^']*'|"(?:[^"\\]|\\.)*")+/g
// Lo que el shell expande antes de que git lo vea: el nombre que llega no es el que está escrito (caso 692). Un
// paréntesis sin comillas es un patrón (`@(x|y)`, con `extglob`) o un error de sintaxis, y el `|` de adentro además
// corta el comando antes de la rama que sigue (caso 691).
// Las llaves con coma o `..` son la expansión de llaves: `{feat/x,main}` publica las dos.
const EXPANDS = /[$`]/
const BRACES = /\{[^}]*(?:,|\.\.)/
const PATTERN = new RegExp(String.raw`\(|${BRACES.source}`)
// El `:` que separa origen y destino de un refspec: el último que no está dentro de `${…}` ni de `$(…)`, donde
// `${B:-main}` lleva el suyo.
const colonOf = (spec) => spec.replace(/\$\{[^}]*\}|\$\([^)]*\)/g, (inner) => '_'.repeat(inner.length)).lastIndexOf(':')
// Lo que el shell expande de una palabra cruda: entre comillas, o tras una barra, ni una llave ni un paréntesis
// (caso 698); entre comillas simples, tampoco un `$`. De un refspec cuenta sólo el destino: `$c:refs/x` publica a un
// nombre que está escrito.
const expanded = (word) => {
  const destination = word.slice(colonOf(word) + 1)
  return EXPANDS.test(destination.replace(/'[^']*'|\\./g, ''))
    || PATTERN.test(unquoted(destination).replace(/\\[\s\S]/g, '__'))
}
// Un comodín en el destino de un refspec publica varias ramas, y git no admite `*`, `?` ni `[` en una rama (caso 692).
const WILDCARD = /[*?[]/

// Los destinos de un push: `{ item, remote, branch }` con el ítem que se aprueba, `push <remoto> <rama>`.
// El que no se puede resolver lleva por ítem el comando mismo, que no nombra ninguna rama: lo aprueba un
// «dale» a ese bloqueo y nada en `.ops-approval`. `args` es el texto crudo, o las palabras que el shell ya leyó: ésas
// no se vuelven a partir ni traen redirecciones, y unirlas corría el remoto con un valor con espacio (caso 689).
function destinationsOf(args, dir) {
  const parsed = Array.isArray(args)
  const raw = parsed ? args : args.match(WORD) || []
  const words = parsed ? args : raw.map(shellWord)
  const positional = []
  const found = []
  const options = []
  // Después de `--` no hay opciones: todo es remoto o rama, aunque empiece con guion (caso 691).
  let ended = false
  const expands = []
  // Las redirecciones se aceptan sólo al final, que es como las escribe un agente (`… 2>&1`). Algo que no lo es detrás
  // de una —otra rama, un `--all`, un `--force`— no se adivina: el push queda ilegible y `publish` lo frena entero.
  let redirected = false
  for (let at = 0; at < words.length; at += 1) {
    const redirect = parsed || /^['"]/.test(raw[at]) ? null : REDIRECT.exec(words[at])
    if (redirect) {
      redirected = true
      if (!redirect[2] && (!redirect[1] || redirect[1] === '&')) at += 1
    } else if (redirected) return [{ unreadable: true }]
    else if (ended || !words[at].startsWith('-')) {
      const destination = words[at].slice(colonOf(words[at]) + 1)
      expands.push(parsed ? EXPANDS.test(destination) || BRACES.test(destination) : expanded(raw[at]))
      positional.push(words[at])
    }
    else if (words[at] === '--') ended = true
    else {
      const word = longOption(words[at])
      options.push(word)
      if (EVERY.has(word)) found.push({ every: true })
      else if (VALUED.has(word) || SHORT_VALUED_LAST.test(word)) at += 1
      else if (word === '--tags') found.push({ tags: true })
    }
  }
  const current = git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  const target = pushTarget(dir, current)
  const [remote, ...refspecs] = positional
  const unknown = { item: 'git push', branch: current }
  const one = (to, branch) => (branch ? { item: `push ${to} ${branch}`, remote: to, branch } : unknown)
  // Borrar una rama en el remoto —`:main`, `--delete main`, `-qd`— se marca: borrar la rama viva sin declarar no se
  // confirma por el chat.
  const deleting = options.some((word) => word === '--delete' || /^-[a-z0-9]*d[a-z0-9]*$/i.test(word))
  // Lo que el shell expande puede ser la rama viva: se marca, y la decide la persona (caso 692).
  const mark = (to, at) => (!to.every && (expands[0] || expands[at]) ? { ...to, expands: true } : to)
  const named = refspecs.map((spec, at) => mark(refspecOf(spec), at + 1))
  function refspecOf(spec) {
    const bare = spec.replace(/^\+/, '')
    // Si la rama existe, git completa `heads/x` a `refs/heads/x`, también como destino (caso 765). Si no existe, es
    // otra rama, y leerla como `x` frena de más.
    const destination = bare.slice(colonOf(bare) + 1).replace(/^(?:refs\/)?heads\//, '')
    if (WILDCARD.test(destination)) return { every: true, ...(remote && { pushedTo: remote }) }
    // Para git, `@` sola es `HEAD` (caso 765).
    const to = one(remote, destination === 'HEAD' || destination === '@' ? current : destination)
    // El origen vacío borra aunque venga entre comillas: el shell entrega `"":main` como `:main`.
    const empty = colonOf(bare) >= 0 && !bare.slice(0, colonOf(bare)).replace(/['"]/g, '')
    return deleting || empty ? { ...to, deletes: true } : to
  }
  // El remoto de `--all` va aparte: `publish` lee un `remote` como una rama con nombre.
  // Sin remoto escrito, `--all` publica al remoto de publicación de la rama actual, que git resuelve con
  // `branch.<rama>.pushRemote` y `remote.pushDefault` aunque la rama no tenga upstream (caso 694).
  const to = remote || (current && found.some((flag) => flag.every)
    && git(dir, ['for-each-ref', '--format=%(push:remotename)', `refs/heads/${current}`]))
  const rest = found.map((flag) => (flag.every ? { every: true, ...(to && { pushedTo: to }) }
    : one(remote || (target && target.remote) || 'origin', '--tags')))
  if (named.length || found.length) return [...named, ...rest.map((to) => mark(to, 0))]
  if (remote) return [mark(one(remote, target && target.remote === remote ? target.branch : current), 0)]
  return [target ? one(target.remote, target.branch) : unknown]
}

// Sin salida por el chat ni por `allowPush`: lo que no se leyó puede ser la rama viva o todas, y corregirlo es del
// agente.
const UNREADABLE = "'git push' trae algo después de una redirección, así que no se puede leer a dónde publica: puede "
  + 'ser la rama viva, todas las ramas o un force. Escribí el push con la redirección al final —`git push origin '
  + '<rama> 2>&1`— y reintentá; no hace falta preguntarle a nadie.'

const SUBAGENT = "'git push' desde un subagente no se publica, con ningún permiso: publicar lo decide una "
  + 'persona (R10), y un subagente es trabajo que el agente delegó. Devolvé el resultado a la sesión '
  + 'principal, que es la que publica.'

// Un destino se aprueba con el repositorio del que sale, porque `origin` se llama igual en todos y `push origin main`
// aprobado para uno publicaba el `main` de cualquiera (caso 446). Vale para la línea del archivo y para el «dale».
const filedAs = (to, top) => AP.placed(to.item, top)

// Cómo lo lee la persona: `origin main de app`, para que confirme sabiendo a qué remoto y desde qué repositorio.
const shown = (item) => item.replace(/^push /, '').replace(/ @ (.*)$/, (_, top) => ` de ${path.basename(top)}`)

// Lo que no tiene salida por el chat: no hay persona que conteste —un rol lanzado, CI, un recorrido, que `present`
// deja afuera; el subagente ya frenó antes—; el push borra la viva, que no es un cambio que se confirme de pasada; o no
// se sabe a qué remoto o desde qué repositorio sale —`--all` tampoco nombra uno—, y el sí no tendría qué aprobar
// (caso 446). Devuelve el motivo con la salida que le toca, porque dos de ellos los corrige el agente.
function stranded(unlisted, input, sure) {
  if (!sure) {
    return 'el comando no deja saber de qué repositorio sale —dos destinos distintos, o uno que el shell expande— y un '
      + 'sí no sabría cuál aprueba. Corré cada push por separado, con la ruta escrita, y ahí se confirma.'
  }
  if (unlisted.some((to) => !to.remote && !to.every)) {
    return 'el comando no dice a qué remoto publica. Escribí el remoto y la rama —`git push origin <rama>`— y '
      + 'reintentá: ahí se confirma.'
  }
  const why = unlisted.some((to) => to.every) ? 'publica todas las ramas'
    : unlisted.some((to) => to.deletes) ? 'borra la rama viva'
      : CHAT.present(input) ? '' : 'no hay una persona en esta sesión que lo conteste'
  return why && `${why}. Decile a la persona qué se frenó y esperá.`
}

// Lo que es la rama viva y lo que puede serlo, nombrados aparte: «main» lo es, y lo que expande el shell, quizá
// (caso 699).
const liveNames = (fixed, shifting, every) => [fixed.length && `${fixed.join(', ')}, la rama viva`,
  every && 'todas las ramas, entre ellas la rama viva',
  shifting.length && `${shifting.join(', ')}, que expande el shell y puede ser la rama viva`]
  .filter(Boolean).join(', y ')
// La salida de lo que expande el shell: no tiene línea que aprobar ni nombre que declarar.
const WRITTEN = 'escribiendo el remoto y la rama tal cual —`git push origin <rama>`—'
const AGAIN = ', y ahí se decide como cualquier push'

function liveMessage(live, input, top, sure, why) {
  const lines = sure ? live.filter((to) => to.remote && !to.deletes && !to.expands).map((to) => filedAs(to, top)) : []
  const fixed = [...new Set(live.filter((to) => !to.expands && !to.every).map((to) => to.branch))]
  const every = live.some((to) => to.every)
  const shifting = [...new Set(live.filter((to) => to.expands)
    .map((to) => [to.remote, to.branch].filter(Boolean).join(' ') || 'un destino que el comando no nombra'))]
  const where = sure ? [...live.filter((to) => !to.expands), ...live.filter((to) => to.expands)]
    .filter((to) => to.remote).map((to) => shown(filedAs(to, top))) : []
  // Le habla al agente y deja el permiso como cosa de la persona, por lo mismo que `AP.HOW`: medido en
  // una sesión real, con «pegando tal cual» a secas el agente se ofreció a escribirse la aprobación.
  const which = where.length ? ` —${where.join(', ')}—` : ''
  // Todas las ramas no se declaran en pushToLiveBranches (`push-destination.js`): cada una sale con su push.
  const also = fixed.length ? ' También lo da ella nombrando la rama en runner.pushToLiveBranches de ops.config.json, '
    + 'que la deja como una rama de trabajo'
    : why.includes('`git push origin <rama>`') ? ''
      : ` También se puede reintentar ${every ? 'rama por rama, ' : ''}${WRITTEN}${AGAIN}`
  const rewrite = [fixed.length && every && `Todas las ramas se reintentan rama por rama, ${WRITTEN}${AGAIN}.`,
    fixed.length && shifting.length && `Lo que expande el shell se reintenta ${WRITTEN}${AGAIN}.`]
    .filter(Boolean).join(' ')
  return `'git push' publica cambios en ${liveNames(fixed, shifting, every)}${which}, y requiere una acción humana `
    + `que acá no se confirma por el chat ni con un clic: ${why}${also}`
    + (lines.length ? `, o pegando ella tal cual en ${AP.where(input)} estas líneas:\n`
      + lines.map((line) => `  ${line}\n`).join('') + rewrite : `${also && '.'}${rewrite && ` ${rewrite}`}`)
}

// La rama de un ítem `push <remoto> <rama> @ <lugar>`, y con su remoto, que puede ser lo que expande, si algo lo
// expande el shell.
const nameOf = (item) => item.replace(/^push \S+ /, '').replace(/ @ .*$/, '')
const fullNameOf = (item) => item.replace(/^push /, '').replace(/ @ .*$/, '')

// Un destino que no puede ser un push (caso 762): `:*)` sale de leer como push un texto que no lo era, y una línea
// con eso no aprobaría nada. La rama sigue las reglas principales de `git check-ref-format`; el remoto puede ser
// una URL o una ruta —con espacios o paréntesis—, así que sólo se le niega lo que ninguna de las dos lleva, y se
// corta en el último espacio, que la rama no puede tener. La raíz va tras el último ` @ `: el remoto puede tenerlo.
const UNNAMEABLE = /[\s~^:?*[\\\x00-\x1f\x7f]|\.\.|@\{|^[-./]|\/[./]|[/.]$|\.lock(\/|$)/
const UNREACHABLE = /^:|[*?[\\\x00-\x1f\x7f]/
function nameable(item) {
  const name = item.slice('push '.length, item.lastIndexOf(' @ '))
  const cut = name.lastIndexOf(' ')
  const remote = name.slice(0, cut)
  const branch = name.slice(cut + 1)
  return cut > 0 && !UNREACHABLE.test(remote) && (branch === '--tags' || !UNNAMEABLE.test(branch))
}

function workMessage(items, input, sure, lives, expanded = new Set()) {
  // Lo que el shell expande no se aprueba pegando una línea: la línea aprobaría cualquier valor que tome.
  const pushes = sure ? items.filter((item) => item.startsWith('push ') && !expanded.has(item)) : []
  const lines = pushes.filter(nameable)
  const live = items.filter((item) => lives.has(item))
  const native = CF.native(input)
  if (native) CF.askPerson(input)
  const held = native ? false : CHAT.hold(input, items)
  const dropped = held ? held.dropped : []
  const chat = held && dropped.length < items.length
  // Pedirlo por el chat destraba sólo una rama de trabajo con nombre: la viva y lo que expande el shell piden el sí.
  const orderable = items.some((item) => !lives.has(item))
  const how = (dropped.length ? AP.REFUSED(dropped, input) : '') + (native ? CF.LEAD : chat
    ? 'Decile a la persona qué se frenó y pedile que lo confirme con sus palabras: si lo que contesta es un '
      + 'sí, reintentá el mismo push y pasa; si duda, pregunta o dice que no, no reintentes.'
      + (orderable ? ' A una rama de trabajo también pasa si lo pide nombrando el remoto y la rama, como «subí '
        + 'feat/x a origin».' : '')
    : held ? 'Lo destraba una persona en el chat: a una rama de trabajo, pidiéndolo con el remoto y la rama.'
      : 'No hay una persona en esta sesión que lo conteste por el chat.')
  const rewrite = expanded.size
    ? ` Lo que expande el shell no tiene línea que aprobar: sale con su sí, o se reintenta ${WRITTEN}.\n` : ''
  const paste = lines.length
    ? `\n${held || native ? 'Si prefiere aprobarlo a mano, que pegue' : 'Lo aprueba una persona: que pegue'} ella `
      + `tal cual en ${AP.where(input)} estas líneas:\n`
      + lines.map((line) => `  ${line}\n`).join('') + rewrite.trimStart()
    : !sure ? ' El comando no deja saber de qué repositorio sale —dos destinos distintos, o uno que el shell expande—, '
        + 'así que no hay línea que aprobar: corré cada push por separado, con la ruta escrita.\n'
      : rewrite || (pushes.length ? ' Lo que el comando da como remoto y rama no tiene forma de remoto y rama, así que '
        + 'no hay línea que aprobar: si es texto y no un push, escribilo desde un archivo.\n'
        : ' Sin remoto y rama que se puedan leer del comando no hay línea que aprobar: nombralos.\n')
  const fixed = live.filter((item) => !expanded.has(item)).map(nameOf)
  const shifting = live.filter((item) => expanded.has(item)).map(fullNameOf)
  const ordered = [...live.filter((item) => !expanded.has(item)), ...live.filter((item) => expanded.has(item))]
  const what = live.length ? ` en ${liveNames(fixed, shifting)} —${ordered.map(shown).join(', ')}—,` : ''
  // El permiso permanente que corresponde a lo que se frenó; lo que expande el shell no tiene ninguno.
  const lasting = fixed.length ? 'El permiso permanente para la rama viva es nombrarla en runner.pushToLiveBranches de '
    + 'ops.config.json, y lo decide una persona.'
    : items.every((item) => expanded.has(item)) ? ''
      : 'El permiso permanente es runner.allowPush en ops.config.json, y lo decide una persona.'
  return `'git push' publica cambios${what} y requiere una acción humana. ${how}${paste}${lasting}`.trimEnd()
}

// El rastro de las aprobaciones que publicaron: una línea por push que pasó porque alguien lo autorizó.
// Una aprobación se consume sin dejar nada —un «dale» publica y al mensaje siguiente ya no queda quién lo
// autorizó— y un push no vuelve atrás, así que «quién, a qué rama y cuándo» no tenía de dónde salir
// (caso 112). Qué garantiza el archivo —que sólo agrega, que no frena si falla— está en `trail.js`.
//
// Acá se decide una sola cosa, y es del push: anota la autorización, no el resultado. Este hook corre
// antes del comando, así que un push que después falla queda registrado igual. Por eso la fecha se llama
// `authorizedAt` y no `at`: leer la línea como «esto se publicó» afirmaría algo que el hook no puede saber.
const LOG = require('../core/trails').PUSH

function trail(root, session, entries) {
  const authorizedAt = new Date().toISOString()
  TRAIL.append(root, LOG, entries.map((one) => ({ authorizedAt, ...one, session: session || null })))
}

// Un destino en la forma en que se anota. Sin remoto ni rama resolubles va `null`, que es exactamente lo
// que el comando dejó ver.
const entryOf = (to, via) => ({ remote: to.remote || null, branch: to.branch || null, via })

function publish(input, command) {
  const pushes = pushesOf(command)
  if (!pushes.length) return
  if (input.agent_id) block(SUBAGENT)
  // El repositorio sale del comando como llegó: `command` ya no trae el `-C` —lo saca `withoutGitGlobals`—, y sin
  // él `git -C /a push` se resolvía en la carpeta de la sesión, para la rama viva y para el lugar (caso 446).
  const { dir, sure } = AP.locate(commandOf(input), input)
  let top = ''
  const topOf = () => top || (top = toplevel(dir))
  const root = opsRoot(input)
  const runner = (root && configOf(root).runner) || {}
  const listed = new Set(Array.isArray(runner.pushToLiveBranches) ? runner.pushToLiveBranches : [])
  const filed = new Set(root ? AP.read(root) : [])
  const live = liveBranches(dir, root)
  const destinations = pushes.flatMap((push) => destinationsOf(withoutComment(push), dir))
  const decided = decide(destinations, { sure, live, listed, filed, allowPush: runner.allowPush === true,
    keyOf: (to) => filedAs(to, topOf()) })
  if (decided.reason === 'ilegible') block(UNREADABLE)
  // La rama viva sin declarar se confirma como la declarada (caso 522) cuando hay a quién preguntarle.
  const why = decided.verdict === 'live' ? stranded(decided.unlisted, input, sure) : ''
  if (why) block(liveMessage(decided.unlisted, input, topOf(), sure, why))
  // Con la llave puesta no hizo falta ninguna aprobación, así que no hay ninguna que anotar: la
  // autorización ya está escrita en `ops.config.json`, y repetirla en cada push sería registrar el archivo
  // del proyecto contra sí mismo.
  if (decided.reason === 'allowPush') return
  const { byFile, left } = decided
  const items = [...new Set(left.map((to) => filedAs(to, topOf())))]
  // Se pregunta sin conceder, a diferencia de lo que pasa por `AP.pending`: volver a leer lo que ya se
  // leyó no agrega consecuencia y volver a publicar sí, así que la autorización de un push vale para esa
  // operación y no para el mensaje siguiente (R10).
  // Una rama viva habilitada sigue siendo la que otros usan, y «main está detrás de origin» la nombra igual que un
  // pedido (caso 522): se confirma.
  const lives = new Set(left.filter((to) => live.has(to.branch) || to.expands).map((to) => filedAs(to, topOf())))
  const expanded = new Set(left.filter((to) => to.expands).map((to) => filedAs(to, topOf())))
  // Con la llave puesta, lo que no es la rama viva pasa sin preguntar también cuando el push lleva la viva.
  const free = new Set(runner.allowPush === true ? items.filter((item) => !lives.has(item)) : [])
  const asked = (text, item) => !lives.has(item) && ordersPush(text, item)
  const cleared = CHAT.authorized(input, items.filter((item) => !free.has(item)), { asked })
  const unordered = items.filter((item) => !free.has(item) && !cleared.some((one) => one.item === item))
  if (unordered.length) block(workMessage(unordered, input, sure, lives, expanded))
  const destination = new Map(destinations.map((to) => [filedAs(to, topOf()), to]))
  trail(root, input.session_id, [
    ...new Map(byFile.map((to) => [filedAs(to, topOf()), entryOf(to, AP.APPROVAL)])).values(),
    ...cleared.map((one) => entryOf(destination.get(one.item), one.via)),
  ])
}

module.exports = { publish, liveBranches, destinationsOf, forces }
