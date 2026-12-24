'use strict'

// Que nada cambie la identidad con que se opera GitHub: bloquea un `gh auth` que cambie la cuenta, la credencial o el
// helper de git, también con el scope `workflow` de por medio, que no se pide nunca, y, donde la carpeta tiene
// `.envrc`, todo `gh` que no vaya por `direnv exec .`.
//
// La identidad no la elige este guard ni la nombra: la resuelve la máquina. El push la toma del remoto; `gh`, a secas
// si la carpeta no tiene `.envrc`. Si lo tiene, la toma de ahí, que direnv carga sólo en una shell interactiva: desde
// una sesión de agente va `direnv exec . gh …`, porque a secas cae en otra cuenta. Hasta el 2026-12-09 este guard
// exigía `GH_TOKEN` en cada `gh` y frenaba el SSH; hasta el 2026-12-12 dejaba pasar `gh` a secas en toda carpeta.
//
// Vive acá y no en `engine/hooks/` a propósito: es de ESTE repositorio, y un guard en el motor bajaría a toda empresa
// en su próximo `upgrade`. Lo prueba `test/repo/gh-identity.test.js`, que lo ejecuta como lo ejecuta el harness.

const fs = require('node:fs')
const path = require('node:path')

function commandOf() {
  let raw = ''
  try { raw = fs.readFileSync(0, 'utf8') } catch { /* sin stdin */ }
  if (!raw.trim()) return process.env.OPS_HOOK_COMMAND || ''
  let input
  // Un guard que no entiende su entrada bloquea, nunca permite: devolver '' acá lo dejaría pasar todo.
  try { input = JSON.parse(raw) } catch (error) { block(`la entrada del hook no es JSON válido (${error.message}).`) }
  const value = (input.tool_input && input.tool_input.command) || input.command || ''
  return Array.isArray(value) ? value.join(' ') : String(value)
}

function block(message) {
  console.error(`BLOQUEADO: ${message}`)
  process.exit(2)
}

const command = commandOf()

// Un separador dentro de comillas no separa nada. `grep "push\|gh pr\|force"` no invoca `gh`: ese `|`
// es texto que busca grep, y el guard lo leía como pipe y bloqueaba una lectura inocua. Pasó el
// 2026-08-31 leyendo este mismo workflow, y un guard que salta cuando no debe es el que se termina
// desactivando.
//
// Se vacía lo entrecomillado antes de buscar. El hueco que deja es un ejecutor que recibe su comando
// como cadena —`bash -c "gh api ..."`—, así que ahí se analiza la línea entera y se acepta el falso
// positivo: es la dirección barata de equivocarse.
// El ejecutor cuenta en posición de comando y no en cualquier parte del texto: `cat > deploy.sh`
// nombra un archivo, no corre un shell, y con un `\bsh\b` suelto ese punto alcanzaba para
// encender la excepción y bloquear una escritura inocua. Lo encontró la prueba del heredoc.
const EXECUTORS = 'bash|sh|zsh|dash|eval|xargs|env'
// Un separador, las asignaciones de entorno que puedan seguirlo, y recién ahí el ejecutor.
const AFTER_SEPARATOR = '(?:^|[\\n;&|(]|&&|\\|\\|)\\s*(?:[A-Za-z_][A-Za-z0-9_]*=[^\\s;&|]*\\s+)*'
const RUNS_A_STRING = new RegExp(`${AFTER_SEPARATOR}(?:${EXECUTORS})\\b`)

// El cuerpo de un heredoc es lo que se escribe en un archivo, no lo que corre —`cat > msg <<EOF` con
// prosa que cita un comando es el caso común— salvo cuando quien lo recibe es un shell: en
// `bash <<EOF` ese cuerpo sí se ejecuta. Lo decide la línea que abre el heredoc, que es donde está el
// comando que lo consume; los demás se sacan del análisis.
//
// Se resuelve antes que las comillas, porque adentro puede haber cualquier cosa. Lo destapó el commit
// que arregló el caso del ejecutor: su mensaje explicaba esa forma, la palabra `bash` del texto
// encendió la excepción de abajo, y el guard bloqueó su propio `git commit`.
const HEREDOC = /(^|\n)([^\n]*?)<<-?[ \t]*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\3[\s\S]*?\n[ \t]*\4[ \t]*(?=\n|$)/g
const withoutHeredocs = (text) => text.replace(
  HEREDOC,
  (whole, before, opening) => (RUNS_A_STRING.test(opening) ? whole : `${before}${opening}<<HEREDOC`),
)

const withoutQuoted = (text) => text.replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""')
const body = withoutHeredocs(command)
const analyzed = RUNS_A_STRING.test(body) ? body : withoutQuoted(body)

// Cambiar la cuenta de `gh` o el helper de git es cambiar de identidad: con o sin `GH_TOKEN`, estos no pasan.
const SWITCHES_IDENTITY = new RegExp(String.raw`(?:^|[\n;&|("']|&&|\|\|)\s*(?:[A-Za-z_][A-Za-z0-9_]*=[^\s;&|]*\s+)*`
  + String.raw`gh\s+auth\s+(?:login|refresh|switch|setup-git|logout)\b`)
const project = process.env.CLAUDE_PROJECT_DIR || process.cwd()
const declaresIdentity = fs.existsSync(path.join(project, '.envrc'))
if (SWITCHES_IDENTITY.test(analyzed)) {
  const way = declaresIdentity
    ? '`direnv exec . gh <subcomando>` opera con la cuenta que declara el `.envrc` de la carpeta'
    : '`gh <subcomando>` va a secas, porque la carpeta no tiene `.envrc`'
  block('`gh auth` cambia la cuenta o la credencial de `gh`, y acá la identidad la resuelve la máquina: '
    + `${way}, y el scope \`workflow\` no se pide nunca. ` + 'Si algo falla, se para y se dice; no se busca otra vía.')
}

// `gh` toma la cuenta del `.envrc`, y en una sesión de agente sólo la carga `direnv exec .`: a secas opera con la
// cuenta activa de `gh`, que en esta máquina es otra. Se frena todo `gh` en posición de comando —también detrás de un
// envoltorio que lo corre igual, o nombrado por su ruta—, lea o escriba, porque frenar sólo lo que escribe pediría una
// lista de subcomandos y cada uno nuevo nacería sin freno. Un `direnv exec` hacia otra carpeta carga la identidad de
// esa carpeta.
//
// Sólo donde la carpeta del proyecto tiene `.envrc`: el repositorio es público, y quien lo clona no tiene el de esta
// máquina —a veces ni direnv—, así que su `gh` opera con su cuenta y exigirle `direnv exec` lo dejaría sin `gh`.
const COMMAND_START = String.raw`(?:^|[\n;&|("'\x60]|&&|\|\|)\s*(?:[A-Za-z_][A-Za-z0-9_]*=[^\s;&|]*\s+)*`
const WRAPPERS = String.raw`(?:(?:env|command|exec|time|nohup|xargs)(?:\s+-\S+)*\s+)*`
const BARE_GH = new RegExp(`${COMMAND_START}${WRAPPERS}(?:\\S*/)?gh(?:\\s|$)`)
const DIRENV_ELSEWHERE = /\bdirenv\s+exec\s+(?!\.\/?\s)\S+\s+gh(?:\s|$)/
if (declaresIdentity && (BARE_GH.test(analyzed) || DIRENV_ELSEWHERE.test(analyzed))) {
  block('`gh` sin `direnv exec .` no carga el `.envrc` de esta carpeta y opera con la cuenta activa de `gh`, que '
    + 'puede ser otra. Corrélo como `direnv exec . gh <subcomando>`, desde la raíz del proyecto. Si algo falla, se '
    + 'para y se dice; no se busca otra vía.')
}
