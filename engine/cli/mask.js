'use strict'

// `ops mask [archivo]`: la evidencia sin lo que no tiene que quedar guardado (caso 672). Tapa lo que deja actuar en
// nombre de alguien —claves, tokens, contraseñas— y lo que lo identifica —email, teléfono, identificador—, y fuera de
// eso deja montos, estados, fechas y códigos, que suelen ser justo lo que se prueba. De cada valor conserva el
// comienzo y el final, para distinguir dos sin poder usar ninguno. Lee el archivo o la entrada y escribe en la salida;
// si algo falla no escribe nada, porque una salida a medias es una evidencia sin enmascarar.
//
// Tapa formatos, no intenciones: un secreto partido, codificado o en un campo con otro nombre pasa. Lo que se guarda
// se mira igual antes de publicarlo.

const fs = require('node:fs')
const { PATTERNS } = require('../core/secret-scan')
const { fail, USAGE } = require('./io')

// Las puntas distinguen dos valores; en uno corto, cuatro de cada lado ya serían buena parte del secreto.
function keep(value) {
  const side = value.length >= 16 ? 4 : (value.length >= 8 ? 2 : 0)
  return side ? `${value.slice(0, side)}***${value.slice(-side)}` : '***'
}

// Un valor: entre comillas, con sus escapes y sus espacios, o suelto hasta lo que lo corta en una cabecera, un JSON,
// una query o una variable. El separador no cruza líneas: un `password=` vacío no se lleva la palabra de abajo.
const QUOTED = String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'`
const TOKEN = String.raw`[^\s"',;&}<>]+`
// Una contraseña o un teléfono sueltos pueden traer espacios: siguen hasta lo que corta el campo, sin el blanco final.
const PHRASE = String.raw`[^\s"',;&}<>](?:[^\n"',;&}<>]*[^\s"',;&}<>])?`
const field = (name, bare = TOKEN) => new RegExp(
  String.raw`(["']?)(?<![A-Za-z0-9_-])(${name})\1([ \t]*[:=][ \t]*)(${QUOTED}|${bare})`, 'gi')
// Un nombre de campo es corto; acotarlo evita recorrer de nuevo una palabra larga por cada vez que trae la clave.
const WORD = '[A-Za-z0-9_-]{0,40}'
const PASSWORD = `${WORD}(?:password|passwd|pwd|contraseña|passphrase)${WORD}`
const SECRET = `${WORD}(?:secret|token|api[_-]?key|apikey|private[_-]?key|access[_-]?key|session|clave)${WORD}`
const PHONE = `${WORD}(?:phone|mobile|celular|tel[eé]fono|m[oó]vil)${WORD}|tel`

// Reemplaza el valor de un campo y conserva sus comillas. Lo ya tapado, un vacío, `null`, `true` y `false` quedan: que
// un token sea `null` puede ser justo lo que se prueba.
const replaceValue = (hide) => (whole, quote, name, sep, value) => {
  const wrap = /^["']/.test(value) ? value[0] : ''
  const inner = wrap ? value.slice(1, -1) : value
  if (!inner || /\*\*\*|<[a-z ]+omitid[ao]>/.test(inner) || /^(null|true|false)$/i.test(inner)) return whole
  return `${quote}${name}${quote}${sep}${wrap}${hide(inner)}${wrap}`
}

// Dónde termina el valor de una cabecera. En un JSON, en la comilla que lo abrió; citada dentro de un comando
// (`-H "Authorization: …"`) o de un texto, en la que abrió la cita; suelta, con la línea. Lo que sigue queda como está.
function header(name, transform) {
  const pattern = new RegExp(String.raw`(["']?)(?<![A-Za-z0-9_-])(${name})(["']?)([ \t]*[:=][ \t]*)`
    + String.raw`((?:\[[ \t]*)?)(["']?)`, 'gi')
  // A mano, para consumir sólo hasta donde termina el valor: lo que sigue en la línea puede traer otra cabecera.
  return (text) => {
    let out = ''
    let from = 0
    for (const match of text.matchAll(pattern)) {
      if (match.index < from) continue
      const [prefix, open, found, after, , bracket, wrap] = match
      const start = match.index + prefix.length
      // Suelto, el valor llegaría al fin de línea: en un JSON compacto, un `null` se llevaría el resto del objeto.
      const literal = /^(?:null|true|false)(?=[ \t]*(?:[,}\]\r\n]|$))/i
      if (!bracket && !wrap && literal.test(text.slice(start, start + 16))) continue
      // En un arreglo de JSON el valor sigue hasta el `]`, aunque `jq` lo parta en líneas: cada elemento es una cookie
      // propia. El tope es por un `[` sin cierre, que si no recorrería el resto de la entrada.
      const array = Boolean(bracket)
      const close = array ? ']' : wrap || (open && !after ? open : '')
      const limit = array ? Math.min(text.length, start + 65536) : text.length
      let end = start
      while (end < limit && (array || text[end] !== '\n') && text[end] !== close) end += text[end] === '\\' ? 2 : 1
      end = Math.min(end, limit)
      const value = text.slice(start, end)
      // Avanza igual: sin eso, cada cabecera siguiente de la línea vuelve a recorrerla hasta el final.
      if (!value.trim() || /\*\*\*|<[a-z ]+omitid[ao]>/.test(value)) {
        out += text.slice(from, end)
        from = end
        continue
      }
      out += text.slice(from, start) + transform(value, found, array ? wrap : null)
      from = end
    }
    return out + text.slice(from)
  }
}

// El esquema queda. Un valor de una pieza deja sus puntas y lo que lo sigue; uno de varias —Digest, la firma de AWS—
// se tapa entero, porque sus partes sueltas también sirven.
function credential(value) {
  const [, scheme = '', rest] = value.match(/^((?:bearer|basic|token|digest|aws4-hmac-sha256|negotiate)[ \t]+)?(.*)$/is)
  if (/^(digest|aws4|negotiate)/i.test(scheme)) return `${scheme}<credencial omitida>`
  const [one] = rest.match(/^[^\s,]*/)
  return one ? `${scheme}${keep(one)}${rest.slice(one.length)}` : value
}

// En un arreglo cada elemento entre comillas es una credencial. `quote` es la comilla que abrió el primero, que el
// recorrido ya dejó atrás: se le devuelve para encontrarlo como a los demás.
function authorization(value, _, quote) {
  if (quote === null) return credential(value)
  // Sin elementos entre comillas el arreglo es la forma de Go (`Authorization:[Bearer …]`): el valor es la credencial.
  if (!/["']/.test(`${quote}${value}`)) return credential(value)
  // La alternativa `\\.` consume cada escape suelto de una vez: sin ella, cada `\"` abriría un intento hasta el final.
  const masked = `${quote}${value}`.replace(/(["'])((?:\\.|(?!\1)[^\\\n])*)\1|\\./g,
    (whole, mark, inner) => (mark && inner ? `${mark}${credential(inner)}${mark}` : whole))
  return masked.slice(quote.length)
}

// En `Cookie` todos los valores son de sesión; en `Set-Cookie` sólo el primero: lo que sigue son atributos —`Path`,
// `Expires`— que no se usan para entrar y pueden ser lo que se prueba.
function cookie(value, name) {
  const pair = /(?<![^;\s])([^=;\s]+)=([^;\s]+)/
  const hide = (part, which) => part.replace(which, (_, key, one) => `${key}=${keep(one)}`)
  if (!/^set-/i.test(name)) return hide(value, new RegExp(pair.source, 'g'))
  // En un arreglo cada elemento es un `Set-Cookie` propio, con su primer par.
  return value.split(/(["']\s*,\s*["'])/).map((part, at) => (at % 2 ? part : hide(part, pair))).join('')
}

// El orden importa: lo que contiene a otro va antes —una clave privada, una cabecera con un JWT—, y la contraseña de
// una URL antes que el email, que tomaría `usuario:clave@host` por una dirección. Cada patrón que podría recorrer una
// entrada larga una vez por carácter lleva un ancla a la izquierda o una cota.
const RULES = [
  [/(-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----)(?:(?!-----BEGIN )[\s\S])*?(-----END [A-Z0-9 ]*PRIVATE KEY-----)/g,
    (_, head, end) => `${head}\n<clave privada omitida>\n${end}`],
  // Sin su `END` se tapan sólo las líneas de base64 que siguen: una cabecera citada en prosa no borra el resto.
  [/(-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----)(?:\r?\n[A-Za-z0-9+/=]{16,})+/g,
    (_, head) => `${head}\n<clave privada omitida>`],
  header('(?:proxy-)?authorization', authorization),
  header('(?:set-)?cookie', cookie),
  [/(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, (token) => keep(token)],
  ...PATTERNS.map(({ pattern }) => [new RegExp(pattern.source, pattern.flags),
    (whole, body) => `${whole.slice(0, whole.length - body.length)}${keep(body)}`]),
  [/\$2[aby]\$\d{2}\$[A-Za-z0-9./]{20,}/g, () => '<hash omitido>'],
  [/((?<![A-Za-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*):([^\s@/]+)@/gi, '$1:<omitida>@'],
  [/((?:^|\s)(?:-u|--user)[ \t]+)(["']?)([^\s:"']+):([^\s"']+)\2/g, '$1$2$3:<omitida>$2'],
  // La contraseña no deja ni las puntas: con pocas letras, dos de cada lado ya son media clave.
  [field(PASSWORD, PHRASE), replaceValue(() => '<omitida>')],
  [field(SECRET), replaceValue(keep)],
  [field(PHONE, PHRASE), replaceValue(() => '<omitido>')],
  // El dominio termina en letras y no sigue con `:`: `paquete@1.2.3` y `git@github.com:org/repo` no son direcciones.
  [new RegExp(String.raw`(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@`
    + String.raw`([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})(?![A-Za-z0-9.:-])`, 'g'), '$1***@$2'],
  [/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '$1-****-****-****'],
]

const mask = (text) => RULES.reduce((out, rule) => (typeof rule === 'function' ? rule(out) : out.replace(...rule)),
  String(text))

// La entrada se lee como flujo: `readFileSync(0)` sobre una tubería falla con EAGAIN cuando lo que llega no entró
// entero en el primer pedazo, que es lo que pasa con la respuesta grande de un `curl`.
async function readInput(file) {
  if (file) return fs.readFileSync(file, 'utf8')
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

async function maskCommand(file, extra = []) {
  if (extra.length) return fail(`ops mask lee un solo archivo; sobra: ${extra.join(' ')}.`, USAGE)
  if (!file && process.stdin.isTTY) {
    return fail('Falta qué enmascarar: `ops mask <archivo>`, o la salida de un comando por tubería: `<comando> | ops '
      + 'mask`.', USAGE)
  }
  let input
  try { input = await readInput(file) } catch (error) {
    return fail(`No se pudo leer ${file || 'la entrada'}: ${error.message}. No se escribió nada.`, USAGE)
  }
  process.stdout.write(mask(input))
}

module.exports = { mask, maskCommand }
