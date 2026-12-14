'use strict'

// Cerrar una propuesta: los dos destinos que la sacan del ciclo y el historial que los registra.
//
// Vive aparte de `learning.js` porque son dos propósitos con vidas distintas: allá se **compone** una
// propuesta —leyendo informes y veredictos, decidiendo si hay algo que decir—, y acá se la **cierra**,
// que es un cambio de estado sobre un documento que ya existe. El umbral de 500 líneas fue lo que lo
// hizo mirar; lo que decidió la división es que ninguna de las dos mitades necesita a la otra.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { atomicWrite } = require('../core/files')
const {
  isoDate, proposalFiles, proposalState, assertWritable, lastOfPeriod, undecided, SIGNED, fingerprint, approval,
  inApproval, NOT_APPLIED, REASON_LINE,
} = require('./learning-files')
const { section } = require('../planning/parser')
const ownership = require('../core/ownership')
const changelog = require('../core/changelog')
// La misma identidad con la que se reclama una tarea: quién es la persona, no qué runner corre.
const { owner } = require('../planning/claims')

// El cuerpo sin sellar, en los dos estados que produce el ciclo: «pendiente» lo escribe el molde y
// «aprobada» la firma. Lo lee la guarda de más abajo y lo reemplaza el sello, así que vive una vez.
const UNSEALED = /^-[ \t]*Estado:[ \t]*(?:pendiente|aprobada)[ \t]*$/mi

// El estado terminal del ciclo. Existía la firma, la aplicación y el historial, y faltaba justo el
// paso que vuelve irrepetible lo ya hecho: `status:` nacía en `proposed` y nadie lo movía nunca.
//
// No era un dato desprolijo. `agent-promote` busca la propuesta más nueva y aplica si el estado dice
// aprobada con responsable — y «aprobada y aplicada» cumple eso—, así que volver a correrlo sobre una
// propuesta ya aplicada la aplicaba de nuevo. Como los cambios son aditivos por diseño, el resultado
// no es un error visible sino un contrato con cada viñeta y cada fuente duplicadas.
function seal(root, agent, period = '', kind = 'agent', { note = true } = {}) {
  const file = proposalFile(root, agent, period, kind)
  const dir = path.dirname(file)
  const text = fs.readFileSync(file, 'utf8')
  const state = proposalState(text)
  // Archivada ya se decidió: sellarla escribía `applied` sobre «Estado: archivada» y la sacaba de lo que el informe
  // siguiente lee como cerrado. `agent-promote` la corta antes; `ops learn --applied` a mano, de un cargo o un
  // recorrido, no (caso 716).
  if (state === 'archived') {
    const reason = ((approval(text).match(REASON_LINE) || [])[1] || 'sin motivo escrito').trim()
    throw new Error(`${path.basename(file)} está archivada (${reason}): no se aplica. Si se decidió aplicarla igual, `
      + 'es una propuesta nueva.')
  }
  // Sellado es el documento entero, no su frontmatter. Mirando sólo `status` la salida temprana daba
  // por hecho lo que faltaba: si algo movió el campo antes que el sello —quien aplica edita archivos, y
  // mover `status` se le parece a su trabajo— el cuerpo se quedaba en «aprobada» para siempre, que es
  // la contradicción que sellar existe para cerrar. Pasó con `growth-marketer/2026-09`.
  // Sellado ya, el cambio igual tiene que tener su entrada si lo selló esta misma aplicación: el agente de «Aplicar» a
  // veces deja el documento sellado él mismo, y salir acá dejaba al cargo sin entrada en la release (caso 500). Si el
  // sello ya está en `HEAD`, es una propuesta de otro ciclo, quizá anterior a la anotación automática, y no se anota.
  if (state === 'applied' && !UNSEALED.test(approval(text))) {
    const noted = sealedInHead(root, file)
      ? undefined : noteChange(root, { agent, kind, note, file, change: changeOf(text) })
    return noted ? { file, already: true, noted } : { file, already: true }
  }
  if (!/^status:[ \t]*\S+[ \t]*$/m.test(text)) throw new Error(`${file} no declara status en su frontmatter.`)
  // Un cargo llega acá después de `agent-promote`, que se niega si «Aprobación humana» no está firmada.
  // Un recorrido no tiene ese workflow, así que sin esta puerta `--applied` sellaba una propuesta con
  // «Estado: pendiente» y «Cambio propuesto: Por definir»: el frontmatter decía `applied` y el cuerpo
  // decía lo contrario, dentro del mismo documento. Se comprueba para los dos porque la contradicción
  // no depende de quién sea el sujeto, y para el cargo la puerta ya la pasó quien firmó.
  const responsible = (approval(text).match(/^-\s*Responsable:[ \t]*(.+)$/m) || [])[1] || ''
  const change = changeOf(text)
  if (undecided(responsible.trim()) || undecided(change)) {
    throw new Error(
      `${path.basename(file)} todavía no la decidió nadie: «Aprobación humana» necesita un responsable `
      + 'y «Cambio propuesto» tiene que decir qué cambia. Aplicar es un acto humano y esto lo registra.',
    )
  }
  // Sellar dice que se aplicó lo firmado: con la huella rota, una aplicación a mano o la de un recorrido —que no pasa
  // por `agent-promote`— quedaba sellada en silencio (revisión del caso 486).
  const print = printOf(text)
  if (!print.ok) throw new Error(mismatch(path.basename(file), print))
  const stamped = inApproval(text.replace(/^status:[ \t]*\S+[ \t]*$/m, 'status: applied'), (part) => part
    // `aprobada` además de `pendiente`: cuando `seal` corre, la firma ya pasó y `sign-proposal.yml`
    // dejó «aprobada», así que buscar sólo «pendiente» no reemplazaba nunca por el camino real. Las 24
    // propuestas aplicadas del repositorio quedaron con `status: applied` y «- Estado: aprobada»: la
    // contradicción entre frontmatter y cuerpo que la guarda de arriba dice evitar. La prueba no lo veía
    // porque su fixture firmaba dejando «pendiente», un estado que producción no produce.
    .replace(UNSEALED, '- Estado: aplicada')
    .replace(/^-[ \t]*Fecha:[ \t]*por definir[ \t]*$/mi, `- Fecha: ${isoDate(new Date())}`))
  atomicWrite(file, stamped)
  // El historial sólo lo escribe alguien para los cargos —`agent-promote`— y nadie para los recorridos,
  // así que el registro que la plantilla promete no existía nunca. Se escribe acá porque es determinista:
  // la fecha, el documento, quién aprobó y qué dice que cambia, todo sale de lo que se acaba de sellar.
  if (kind === 'flow') appendHistory(path.dirname(path.dirname(dir)), file, responsible.trim(), change)
  const noted = noteChange(root, { agent, kind, note, file, change })
  return noted ? { file, already: false, noted } : { file, already: false }
}

// Si la propuesta ya estaba sellada en el último commit. Sin git o sin el archivo en `HEAD`, no: es de este ciclo.
function sealedInHead(root, file) {
  const shown = spawnSync('git', ['-C', root, 'show', `HEAD:./${path.relative(root, file).split(path.sep).join('/')}`],
    { encoding: 'utf8' })
  return shown.status === 0 && proposalState(shown.stdout) === 'applied' && !UNSEALED.test(approval(shown.stdout))
}

const changeOf = (text) => section(text, /Cambio propuesto/i).split('\n').slice(1).join('\n').trim()

// Sólo en el toolkit: ahí el cargo es del catálogo que se publica, y su cambio tiene que viajar en una
// versión. En una empresa el cargo es suyo y no hay CHANGELOG de Cauce que escribir. `note: false` es
// el mes revisado sin cambios, que se sella igual y no le cambia nada a quien actualiza.
function noteChange(root, { agent, kind, note, file, change }) {
  if (kind !== 'agent' || !note || ownership.mode(root) !== 'toolkit') return undefined
  return changelog.noteAgentChange(root, {
    agent, proposal: path.basename(file), summary: summarize(change), today: isoDate(new Date()),
  })
}

// La primera idea de «Cambio propuesto», en una línea: el documento entero está en el cargo, y el
// CHANGELOG lo lee quien actualiza antes de decidir, no quien aplica. La propuesta la escribe en su línea
// `**En una línea:**`; sin ella, el primer párrafo, que suele decir dónde y por qué y no qué cambia (caso 497).
const ONE_LINE = /^[ \t]*(?:[-*]\s+)?\*\*En una línea:\*\*[ \t]*(.+)$/m
function summarize(change, limit = 240) {
  const first = ((change.match(ONE_LINE) || [])[1] || change.split(/\n\s*\n/)[0])
    .replace(/^\s*(?:\d+\.|[-*])\s+/, '').replace(/\s+/g, ' ').trim()
  if (first.length <= limit) return first.replace(/[.:;]$/, '')
  return `${first.slice(0, first.lastIndexOf(' ', limit)).replace(/[.,:;]$/, '')}…`
}

// Archivar es el tercer destino de una propuesta, y hasta ahora no existía: aplicarla, dejarla
// esperando, o **mirarla y decidir que no cambia nada**. Ese tercero se venía haciendo mergeando el PR
// sin firmar, que deja el documento en `proposed` para siempre — indistinguible de una que espera
// trabajo. En septiembre quedaron dieciséis así, y el CLI iba a decir «1 sin aplicar» de cada una
// mientras nadie tuviera nada que hacer con ellas.
//
// Se niega sobre una propuesta firmada, y ésa es toda la guarda que hace falta: firmar es autorizar un
// cambio, así que lo que corresponde después es aplicarlo. Sin esto, archivar sería la vía para hacer
// desaparecer trabajo autorizado sin ejecutarlo ni decirlo, que es peor que el contador ruidoso.
// `--period 2026-08` nombra el período, no un archivo: con revisiones abiertas la que se resuelve es la
// vigente de ese período. Resolverlo siempre a `2026-08.md` devolvía «ya estaba aplicada» y dejaba la
// revisión sin sellar, que es justo el estado en que `agent-promote` la vuelve a aplicar. Una revisión
// concreta se nombra entera —`--period 2026-08-r2`— y entonces manda ésa.
function proposalFile(root, agent, period = '', kind = 'agent') {
  const dir = path.join(assertWritable(root, agent, kind), 'learning', 'proposals')
  const names = proposalFiles(dir)
  if (!names.length) throw new Error(`${agent} no tiene propuestas en learning/proposals/.`)
  const name = period
    ? (/^\d{4}-\d{2}$/.test(period) ? lastOfPeriod(dir, period) : `${period}.md`)
    : names[names.length - 1]
  if (!name || !names.includes(name)) throw new Error(`${agent} no tiene la propuesta ${period || name}.`)
  return path.join(dir, name)
}

// La evidencia de una «no aplicada»: un caso del cargo que la «Evaluación» firmada nombra. Sin eso, cualquier caso
// existente alcanzaba y la salida volvía a ser la vía para tirar una firmada que `archive` cierra.
function checkCondition(root, target, text, id) {
  if (!id) throw new Error('--not-applied pide --case <id>: el caso que se re-corrió y no pasó.')
  if (!fs.existsSync(path.join(target, 'evaluations', 'cases', `${id}.md`))) {
    throw new Error(`--case ${id}: no hay evaluations/cases/${id}.md en ${path.relative(root, target)}.`)
  }
  if (!printOf(text).ok) throw new Error('«Evaluación» cambió después de la firma: la condición no es la que se firmó.')
  if (!evaluation(text).includes(id)) {
    throw new Error(`--case ${id}: «Evaluación» no lo nombra, así que no era la condición que se firmó.`)
  }
}

// «Evaluación» como la lee `fingerprint`: la primera, sin cortarla en un título dentro de un bloque de código (caso
// 505) y nunca más allá de «Aprobación humana». Otra sección con ese título no está firmada y no cuenta.
function evaluation(text) {
  const out = []
  let fenced = false
  let inside = false
  for (const line of String(text).split('\n')) {
    if (/^## Aprobación humana/.test(line)) break
    if (/^```/.test(line)) fenced = !fenced
    else if (!fenced && /^## /.test(line)) {
      if (inside) break
      inside = /^## Evaluación/.test(line)
    }
    if (inside) out.push(line)
  }
  return out.join('\n')
}

function archive(root, agent, period = '', kind = 'agent', reason = '', { notApplied = false, caseId = '' } = {}) {
  const file = proposalFile(root, agent, period, kind)
  const text = fs.readFileSync(file, 'utf8')
  const state = proposalState(text)
  if (state === 'archived') return { file, already: true }
  if (state === 'applied') {
    throw new Error(`${path.basename(file)} ya está aplicada: archivarla la borraría del ciclo. Si su condición `
      + 'falló, revertí lo que escribió aplicarla —el cambio, la fila, el sello y su entrada en el CHANGELOG— y '
      + 'cerrala con --not-applied.')
  }
  // Una firmada se aplica, no se archiva: la decisión ya se tomó y archivarla la tiraría. Salvo que no
  // haya ninguna decisión que tirar. Siete propuestas del 2026-09 llegaron firmadas con el molde intacto
  // y quedaron sin salida —no se podían aplicar porque no deciden nada, ni archivar porque estaban
  // firmadas— y de paso bloqueaban la siguiente de su cargo (caso 142). Archivar es lo que corresponde:
  // no hubo nada que aprobar, y la firma se gastó sobre un documento vacío.
  const change = section(text, /Cambio propuesto/i).split('\n').slice(1).join('\n').trim()
  const binding = SIGNED.test(approval(text)) && !undecided(change)
  // La otra salida de una firmada: se aplicó, se re-corrió el caso que su «Evaluación» ponía como condición, y no la
  // cumplió. No aplicarla es cumplir lo firmado, no tirarlo, y por eso pide el caso que lo midió (caso 632).
  if (notApplied && !binding) {
    throw new Error(`${path.basename(file)} no está firmada con un cambio decidido: --not-applied es para una firmada `
      + 'cuya condición falló. Lo que no se firmó se descarta con --archived --reason.')
  }
  if (binding && !notApplied) {
    throw new Error(
      `${path.basename(file)} está firmada: lo que sigue es aplicarla con agent-promote, no archivarla. `
      + 'Archivar es para lo que se miró y no cambia nada. Si se aplicó y el caso que «Evaluación» ponía como '
      + 'condición no la cumplió: --archived --not-applied --case <id> --reason "<qué mostró>".',
    )
  }
  const target = path.dirname(path.dirname(path.dirname(file)))
  const id = caseId.replace(/\.md$/, '')
  if (notApplied) checkCondition(root, target, text, id)
  // Quién archivó, que es la mitad que faltaba. Sellar saca el responsable del documento —lo escribió la
  // firma— y archivar no pasa por firma, así que sale de la identidad de quien corre el comando: la misma
  // que `claim` usa para decir de quién es una tarea. Sin esto la propuesta quedaba en «por definir» y no
  // había forma de distinguir una decisión de un olvido.
  const responsible = owner(root) || 'sin identificar'
  // Descartar lo que alguien decidió exige decir por qué, y el motivo va al documento porque es lo que lee
  // el informe siguiente (`discardedProposals`). Sin él el hallazgo volvía cada semana: nada distinguía
  // «se miró y no va» de «nadie lo miró», y el cargo no tenía cómo saber que ya estaba contestado. Una
  // propuesta con el molde intacto no lo exige: ahí no hubo decisión que explicar, y lo que traía sigue
  // vivo para la próxima — a menos que quien archiva sí haya mirado los hallazgos y lo diga.
  const given = reason.replace(/\s+/g, ' ').trim()
  if (notApplied && !given) throw new Error('--not-applied pide --reason "<qué mostró la re-corrida>".')
  const detail = `\`${id}\` no cumplió la condición de «Evaluación»: ${given}`
  const why = notApplied ? `${NOT_APPLIED}${detail}` : given
  const blank = undecided(change)
  if (!blank && !why) {
    throw new Error(
      `${path.basename(file)} decide un cambio: descartarlo pide --reason "<por qué no va>". `
      + 'El motivo es lo que evita que el próximo informe lo vuelva a recomendar.',
    )
  }
  const stamped = inApproval(text.replace(/^status:[ \t]*\S+[ \t]*$/m, 'status: archived'), (part) => {
    const done = part
      // `UNSEALED` y no sólo «pendiente»: desde que se puede archivar una firmada sin decidir, el cuerpo
      // llega diciendo «aprobada» y se quedaba así con el frontmatter en `archived`. Es la contradicción
      // que el comentario de `seal` nombra, por el otro destino.
      .replace(UNSEALED, '- Estado: archivada')
      .replace(/^-[ \t]*Responsable:[ \t]*por definir[ \t]*$/mi, `- Responsable: ${responsible}`)
      .replace(/^-[ \t]*Fecha:[ \t]*por definir[ \t]*$/mi, `- Fecha: ${isoDate(new Date())}`)
    return why ? done.replace(/^(-[ \t]*Estado:[ \t]*archivada[ \t]*)$/m, `$1\n- Motivo: ${why}`) : done
  })
  atomicWrite(file, stamped)
  // La fila va para los dos tipos, y no sólo para los recorridos como en `seal`: allá los cargos los
  // registra `agent-promote` al aplicar, y archivar no pasa por ningún workflow que lo haga.
  // La raíz del cargo, que es `<cargo>/learning/proposals/<archivo>` sin sus tres últimos tramos:
  // `appendHistory` agrega `learning/` por su cuenta.
  //
  // La celda del cambio lleva el criterio y no queda vacía, para que la fila no se lea como un registro a
  // medias. Son dos y dicen cosas distintas: descartar con motivo **es** decidir, y archivar un documento
  // que nadie decidió es tirar el andamio — la firma se gastó sobre el molde intacto y no hubo nada que
  // aprobar. Escribir el primero sobre el segundo pondría en el historial que se miró algo que nadie
  // miró, y ese archivo es lo que alguien lee dentro de seis meses.
  const discarded = why ? `Descartada: ${why}` : 'Se archivó sin decidir: el documento quedó con el molde.'
  const verdict = notApplied ? detail : discarded
  appendHistory(target, file, responsible, verdict, notApplied ? 'no aplicada' : 'archivada', why ? 'Motivo' : '')
  // `blank` sale acá y no lo recalcula quien imprime: son la misma pregunta, y dos lecturas de la misma
  // sección se separan sin que nada falle.
  return { file, already: false, blank, reason: notApplied ? detail : why, notApplied }
}

// Una fila por propuesta cerrada, cualquiera sea el destino. El cambio va en una línea: el documento
// entero está a un enlace, y una tabla que lo repite entero deja de leerse.
//
// La decisión es un parámetro y no la constante `aplicada` porque la columna de la tabla se llama
// «Decisión» y hay dos: aplicar y archivar. Archivar no dejaba fila, así que una propuesta mirada y
// descartada era indistinguible de una que nadie miró — y eso lo pagaban los informes siguientes, que
// gastaban su recomendación explicando el estado en vez de su profesión.
const HISTORY_HEADER = '| Fecha | Propuesta | Decisión | Aprobó | Cambio aplicado |\n|---|---|---|---|---|\n'
const HISTORY_CELL = 160

// La celda corta en el último espacio antes del tope y marca el corte: cortada en un carácter cualquiera, la
// fila terminaba en «y el» y se leía como entera (caso 646). `rest` nombra la sección del documento donde sigue.
function historyCell(line, rest) {
  if (line.length <= HISTORY_CELL) return line
  const space = line.lastIndexOf(' ', HISTORY_CELL)
  const kept = line.slice(0, space > 0 ? space : HISTORY_CELL).replace(/[\s,;:]+$/, '')
  return `${kept} …${rest ? ` (sigue en «${rest}»)` : ''}`
}

function appendHistory(target, file, responsible, change, decision = 'aplicada', rest = '') {
  const history = path.join(target, 'learning', 'HISTORY.md')
  if (!fs.existsSync(history)) return
  const previous = fs.readFileSync(history, 'utf8')
  const line = change.split('\n').map((one) => one.trim()).filter(Boolean)[0] || ''
  const row = `| ${isoDate(new Date())} | \`${path.basename(file)}\` | ${decision} | ${responsible} `
    + `| ${historyCell(line, rest)} |\n`
  // Dieciséis de los cincuenta y tres cargos tienen el archivo sin la tabla, sólo con su párrafo de
  // encabezado, y la fila quedaba pegada ahí: en markdown eso no es una tabla sino texto con barras, y
  // nadie lo veía porque el archivo se lee dos veces al año. Se agrega la cabecera antes de la primera
  // fila en vez de exigir que ya esté, que es pedirle a cada cargo que se acuerde.
  const header = /^\|\s*Fecha\s*\|/m.test(previous) ? '' : `\n${HISTORY_HEADER}`
  fs.appendFileSync(history, `${previous.endsWith('\n') ? '' : '\n'}${header}${row}`)
}

// Si lo que se aplica —«Cambio propuesto» y «Evaluación»— sigue siendo lo que se firmó. Una propuesta firmada antes
// de que existiera la huella no la trae y se acepta como estaba, porque exigirla dejaría sin aplicar lo ya decidido
// (caso 486).
function checkSignature(root, agent, period = '', kind = 'agent') {
  const file = proposalFile(root, agent, period, kind)
  return { file, ...printOf(fs.readFileSync(file, 'utf8')) }
}

// Por qué no se aplica, y cómo se vuelve a firmar: aprobar otra vez no alcanza, porque `sign-proposal.yml` sólo
// firma una propuesta en «pendiente».
function mismatch(name, print) {
  return `${name}: «Cambio propuesto» o «Evaluación» cambió después de la firma `
    + `(firmado sha256:${print.signed.slice(0, 12)}…, ahora sha256:${print.current.slice(0, 12)}…). `
    + 'Lo que se aplicaría no es lo que se aprobó: revertí el cambio, o devolvé «Aprobación humana» al molde '
    + '—Estado: pendiente, Responsable y Fecha: por definir—, borrá la línea Huella y aprobá el PR otra vez para que '
    + 'se firme lo nuevo.'
}

function printOf(text) {
  // Sólo es una firma vieja si no hay línea de huella: una presente y mal escrita se niega, o romperla alcanzaría.
  const block = approval(text)
  if (!/^-[ \t]*Huella:/mi.test(block)) return { ok: true, legacy: true }
  const signed = (block.match(/^-[ \t]*Huella:[ \t]*sha256:([0-9a-f]{64})[ \t]*$/m) || [])[1] || ''
  const current = fingerprint(text)
  return { ok: current === signed, signed, current }
}

module.exports = { seal, archive, checkSignature, mismatch }
