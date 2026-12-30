'use strict'

// La gramática de la línea de comandos, en su propio módulo para poder probarla sin ejecutar el
// CLI: `tools/ops.js` invoca el comando haciendo `require` del motor, así que ops.js corre al ser
// requerido y no puede exportar nada sin dispararse.

// Banderas que consumen el argumento siguiente: su valor no es un posicional.
const VALUED_FLAGS = new Set([
  '--name', '--mode', '--fixture', '--payload', '--period', '--record', '--runner', '--integration',
  '--task', '--promote', '--hito', '--reason', '--service', '--line', '--hash', '--closed', '--fields', '--max-mb',
  '--files', '--label', '--session', '--case', '--pr', '--branch', '--runner-id', '--runner-root', '--resolve',
  '--sync-every', '--to', '--commit', '--older-than', '--rules', '--function', '--exit', '--phase', '--stop', '--usage',
])

// Las que pueden ir sin valor, cada una con su razón: el resto, sin valor, se niega (caso 710). `--record` a secas es
// «hoy», y así la dictan `agent-eval` y `flow-eval`.
const OPTIONAL_VALUE = new Set(['--record'])

// Las que valen en cualquier comando y por eso no declara ninguno. `--runner-id` fija el id del runner como
// `CAUCE_RUNNER` (caso 606): global para que quien la dicta no tenga que saber qué comandos lo leen. `--runner-root`
// es global por lo mismo (caso 608).
const GLOBAL_FLAGS = new Set(['--help', '--runner-id', '--runner-root'])

// Qué acepta cada comando, y a la vez qué comandos existen. Una bandera desconocida se rechaza en vez
// de ignorarse: `check --jsonn` imprimía la salida humana con código 0, así que quien esperaba JSON
// —un agente, típicamente— recibía texto sin ninguna señal de que su bandera no existía.
const FLAGS = {
  init: ['--name', '--mode', '--force', '--runner', '--integration', '--install', '--no-install'],
  scan: ['--json'],
  onboard: ['--json'],
  check: ['--json', '--skip-roots', '--closed', '--by-line', '--line'],
  tree: ['--json', '--no-color'],
  context: ['--json', '--hito', '--line', '--sync-every'],
  contract: ['--json'],
  bench: ['--force'],
  copy: ['--max-mb', '--commit', '--sweep', '--older-than', '--apply'],
  recurring: ['--json', '--promote'],
  lessons: ['--json'],
  debt: ['--json'],
  runs: ['--json', '--function', '--task', '--exit', '--phase', '--stop', '--usage', '--undelivered'],
  work: ['--json'],
  machine: ['--json'],
  inbox: ['--json'],
  human: ['--json'],
  'split-backlog': [],
  promote: [],
  'renumber-epic': [],
  line: ['--json', '--env'],
  lines: ['--json', '--apply'],
  claim: ['--json', '--line', '--here'],
  runners: ['--json'],
  worktree: ['--json', '--line'],
  tasks: ['--now', '--resolve', '--background', '--to', '--apply'],
  release: ['--line'],
  offboard: ['--to'],
  done: ['--fields', '--draft', '--line', '--skip-roots', '--reviewer'],
  review: ['--pr', '--branch'],
  'review-take': ['--json', '--line'],
  metrics: ['--json'],
  mask: [],
  'review-read': ['--files', '--label', '--rules', '--session', '--service'],
  governed: ['--json', '--service'],
  evidence: ['--json', '--task', '--hito', '--build', '--line'],
  upgrade: ['--check', '--force'],
  destroy: ['--force'],
  archive: [],
  adopt: [],
  agents: ['--json', '--own', '--system'],
  integration: ['--fixture', '--payload'],
  secrets: [],
  automation: ['--force'],
  learn: ['--flow', '--proposal', '--applied', '--unchanged', '--archived', '--period', '--reason',
    '--check-signature', '--not-applied', '--case'],
  evaluate: ['--cases', '--json', '--bench', '--force', '--record', '--flow'],
  flow: ['--json', '--hash'],
}

// Qué banderas acepta un comando, y `[]` si el comando no existe. `FLAGS[nombre]` a secas resuelve
// contra `Object.prototype`, así que `constructor` contestaba una función —que es verdadera, y el CLI
// daba el comando por bueno— y `toString` contestaba un método sin `.includes`, que reventaba acá
// mismo. No es un nombre exótico: es lo que sale de pasarle a `ops` una variable que vino vacía.
const accepted = (command) => (Object.hasOwn(FLAGS, command) ? FLAGS[command] : [])

// La línea de comandos, leída una sola vez. Antes cada función buscaba sus banderas en
// `process.argv`, veinticinco veces y a cualquier profundidad: `evaluationBench` sacaba `--force` de
// ahí en vez de recibirlo, así que su firma no decía de qué dependía y probar un comando exigía
// levantar un proceso. Acá se parsea al entrar y lo demás recibe el resultado.
function parse(argv) {
  const flags = new Set()
  const values = {}
  const positional = []
  const missing = []
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    // `-h` es la única bandera corta que el CLI anuncia, y como no empieza con `--` caía de posicional:
    // `ops check -h` tomaba `-h` por la raíz del planning y contestaba que ahí no había ninguno. Se
    // normaliza a `--help` para que adentro haya una sola grafía y nadie tenga que preguntar por las dos.
    if (value === '-h') { flags.add('--help'); continue }
    if (!value.startsWith('--')) { positional.push(value); continue }
    flags.add(value)
    if (!VALUED_FLAGS.has(value)) continue
    // Lo que sigue y empieza con `--` es otra bandera, no el valor: `--service --json` tomaba `--json` por servicio.
    const next = argv[index + 1]
    const given = next !== undefined && !next.startsWith('--')
    if (given) index += 1
    values[value] = given ? next : ''
    if (!values[value] && !OPTIONAL_VALUE.has(value) && !missing.includes(value)) missing.push(value)
  }
  return {
    positional,
    has: (flag) => flags.has(flag),
    value: (flag, fallback = '') => values[flag] || fallback,
    // Las banderas con valor que llegaron sin él. Leído como ausente, un vacío hacía caer al comando callado en su
    // conducta por defecto (caso 710).
    missing: () => [...missing],
    // Lo que el comando no declara en `FLAGS`. Se calcula sobre `flags` y no sobre argv crudo para
    // que el valor de una bandera con valor no se confunda con una bandera suelta. Sin la excepción de
    // las globales, pedir ayuda sería una bandera desconocida.
    unknown: (command) => [...flags]
      .filter((flag) => !GLOBAL_FLAGS.has(flag))
      .filter((flag) => !accepted(command).includes(flag)),
  }
}

module.exports = { FLAGS, OPTIONAL_VALUE, VALUED_FLAGS, parse }
