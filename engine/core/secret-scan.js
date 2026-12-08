'use strict'

// Formatos conocidos de credenciales en texto libre (caso 591): `scan(text)` dice qué formato y en qué línea, nunca
// el valor, que repetido en la salida quedaría en el transcript que se quería proteger. Protege contra el error de
// pegar una clave, no contra quien quiera filtrarla: partida, codificada o en un formato que no está acá, pasa.
//
// Cada fila lleva su fuente: si el proveedor cambia el formato, la fila vieja busca lo que ya no existe y nada falla.
// Un proveedor nuevo entra con su fuente abierta, no de memoria.

// `reach` es cuánto del cuerpo se mira para decidir si es relleno (abajo).
const RULES = [
  // Fuente: docs.github.com, «About authentication to GitHub», tabla de formatos de token, consultada el 2026-11-27.
  // Largo mínimo y no exacto: la misma página dice que `ghs_` pasa a `ghs_APPID_JWT`, sin largo fijo.
  { rule: 'github', label: 'un token de GitHub', reach: 30,
    pattern: /(?<![A-Za-z0-9_])(?:gh[pousr]_|github_pat_)([A-Za-z0-9_]{30,})/g },
  // Fuente: docs.gitlab.com, «GitLab token overview», tabla «Token prefixes», consultada el 2026-11-27.
  { rule: 'gitlab', label: 'un token de GitLab', reach: 20, pattern: new RegExp('(?<![A-Za-z0-9_-])(?:'
    + 'glpat|gldt|glrt|glrtr|glcbt|glptt|glft|glimt|glagent|glwt|glsoat|glffct|gloas)-([A-Za-z0-9_-]{20,})', 'g') },
  // Fuente: docs.aws.amazon.com, consultada el 2026-11-27. Prefijos: «IAM identifiers», «Understanding unique ID
  // prefixes». Largo: `AccessKeyId` en la referencia de API de STS (`Credentials`) y de IAM (`AccessKey`), «Minimum
  // length of 16. Maximum length of 128». Las dos dicen `[\w]`; se buscan sólo mayúsculas y dígitos para no marcar
  // un identificador como `ASIA_PACIFIC_REGION`. `reach` es el largo de los ejemplos de esa página
  // (`AIDACKCEVSQ6C2EXAMPLE`): 17 después del prefijo.
  { rule: 'aws', label: 'una clave de acceso de AWS', reach: 17,
    pattern: /(?<![A-Za-z0-9_])(?:AKIA|ASIA)([A-Z0-9]{12,})(?![A-Za-z0-9_])/g },
  // Fuente: docs.slack.dev, «Tokens», consultada el 2026-11-27: los prefijos, y que el token son secciones separadas
  // por `-` con el secreto al final. El largo de 20 es un mínimo propio: la página no da uno para el token entero.
  { rule: 'slack', label: 'un token de Slack', reach: 20,
    pattern: /(?<![A-Za-z0-9.-])(?:xoxb|xoxp|xapp|xoxe\.xapp|xwfp)-([A-Za-z0-9-]{20,})/g },
]

// Verificado el 2026-11-27 con OpenSSL 3.5.5 (openssl genpkey, genrsa -traditional, ecparam -genkey, genpkey -aes256)
// y OpenSSH 10.2p1 (ssh-keygen): `-----BEGIN [<tipo> ]PRIVATE KEY-----`. El encabezado solo, en prosa, no alcanza: el
// primer pedazo del cuerpo tiene 40 caracteres de base64 o más, y ninguna palabra de una oración los tiene.
const PEM = { rule: 'private-key', label: 'una clave privada', reach: 64,
  head: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/g }
const PEM_BODY = /^[A-Za-z0-9+/=]{40,}$/
// Para decidir alcanza el comienzo del cuerpo, y así un encabezado suelto no recorre el resto del archivo.
const PEM_REACH = 8192

// El relleno de un ejemplo no es una clave: `ghp_xxxx…`, la clave de ejemplo de AWS (`…EXAMPLE`) y su versión en
// español, que es como escriben los ejemplos este repositorio y sus instancias. Es relleno sólo si ningún tramo de
// `reach` caracteres del cuerpo está limpio: lo agregado antes o después de un valor real no lo vuelve ejemplo,
// porque el valor sigue ahí entero.
const EXAMPLE = /example|ejemplo/i
// El cuerpo de una clave real repite letras —el de OpenSSH trae `AAAAAAAA`—: ahí sólo cuenta cuántas distintas usa.
const clean = (part, pem) => !EXAMPLE.test(part)
  && (pem ? new Set(part).size >= 10 : !/(.)\1{7}/.test(part) && new Set(part).size >= 6)
function filler(body, reach, pem = false) {
  const size = Math.min(reach, body.length)
  for (let at = 0; at + size <= body.length; at += 1) if (clean(body.slice(at, at + size), pem)) return false
  return true
}

// El primer pedazo del cuerpo, en varias líneas o en una sola: citado en markdown (`>`), en una fila de tabla (`|`),
// en una lista de YAML (`-`) o dentro de un JSON, con los `\n` escritos o con cada línea entre comillas (`"MIIE…",`).
// Las cabeceras de una PEM tradicional cifrada (`Proc-Type: 4,ENCRYPTED`, `DEK-Info: …`) van antes, y se saltean con
// su valor.
function pemBody(text, end) {
  const words = text.slice(end, end + PEM_REACH).replaceAll('\\n', '\n').split(/\s+/)
    .map((one) => one.replace(/^["',]+|["',]+$/g, '')).filter(Boolean)
  for (let i = 0; i < words.length; i += 1) {
    if (/^[|>-]+$/.test(words[i])) continue
    if (words[i].endsWith(':')) { i += 1; continue }
    return words[i]
  }
  return ''
}

function scan(text) {
  const found = []
  for (const match of text.matchAll(PEM.head)) {
    const body = pemBody(text, match.index + match[0].length)
    if (PEM_BODY.test(body) && !filler(body, PEM.reach, true)) found.push({ rule: PEM.rule, at: match.index })
  }
  for (const { rule, reach, pattern } of RULES) {
    for (const match of text.matchAll(pattern)) {
      if (!filler(match[1], reach)) found.push({ rule, at: match.index })
    }
  }
  const starts = [...text.matchAll(/\n/g)].map((one) => one.index)
  const lineAt = (at) => starts.filter((one) => one < at).length + 1
  const seen = new Set()
  return found.map((one) => ({ rule: one.rule, line: lineAt(one.at) }))
    .filter((one) => !seen.has(`${one.rule}:${one.line}`) && seen.add(`${one.rule}:${one.line}`))
    .sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule))
}

const LABELS = Object.fromEntries([...RULES, PEM].map((one) => [one.rule, one.label]))
const label = (rule) => LABELS[rule]

// `ops mask` tapa los mismos formatos que esto encuentra (caso 672): una sola lista, para que no diverjan.
const PATTERNS = RULES.map(({ rule, pattern }) => ({ rule, pattern }))

module.exports = { scan, label, RULES: [...RULES.map((one) => one.rule), PEM.rule], PATTERNS }
