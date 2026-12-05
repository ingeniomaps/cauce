'use strict'

// Lo que se juzga leyendo el disco: cómo están armados los directorios de planning —roadmap, BACKLOG,
// reglas y ADR— antes de que alguien componga un estado con ellos.
//
// Vive aparte de `contracts.js` porque es la otra mitad de una costura: aquéllas reciben el estado ya
// leído y se prueban sin tocar disco, éstas abren archivos. El archivo se partió al pasar de 500 líneas,
// pero el corte lo decidió la costura, no el número.

const fs = require('node:fs')
const path = require('node:path')
const P = require('./parser')
const BK = require('./backlog')
const AD = require('./adopted')

const EPIC_AUXILIARY_FILES = new Set(['notes.md', 'plan.md', 'research.md', 'spec.md'])

function validateRoadmapStructure(dir) {
  const roadmap = path.join(dir, 'roadmap')
  let entries = []
  try { entries = fs.readdirSync(roadmap, { withFileTypes: true }) } catch { return ['falta roadmap/'] }
  const errors = []
  for (const entry of entries) {
    // Un archivo que se llama como una épica y no cumple el patrón no lo lee nadie: ni `check`, ni
    // `tree`, ni el runner que busca trabajo. Ignorarlo en silencio es peor que rechazarlo, porque el
    // planning se reporta válido mientras la épica que alguien escribió no existe para el sistema. Pasó
    // en una corrida real con epic-001.md sin slug, y `check` respondía «planning válido: 0 épica(s)».
    if (/^epic-/.test(entry.name) && !/^epic-\d{3}-/.test(entry.name)) {
      errors.push(
        `roadmap/${entry.name}: nadie lo lee. Una épica se nombra epic-NNN-<slug>.md, `
        + 'o un directorio epic-NNN-<slug>/ con spec.md adentro.',
      )
      continue
    }
    if (!entry.isDirectory() || !/^epic-\d{3}-/.test(entry.name)) continue
    const epicDir = path.join(roadmap, entry.name)
    if (!fs.existsSync(path.join(epicDir, 'spec.md'))) {
      errors.push(`roadmap/${entry.name}: falta spec.md`)
    }
    for (const child of fs.readdirSync(epicDir, { withFileTypes: true })) {
      if (!child.isFile() || !EPIC_AUXILIARY_FILES.has(child.name)) {
        errors.push(`roadmap/${entry.name}/${child.name}: archivo auxiliar no permitido`)
      }
    }
  }
  return errors
}

// El BACKLOG es la única cola, y su lector descarta en silencio lo que no cumple el contrato: una
// viñeta mal escrita no está en cola, no aparece en `tree` y no la toma nadie, sin que nada falle.
// Se juzga sólo lo que vive bajo un hito —el encabezado del archivo es prosa— y sólo las viñetas,
// para no confundir con un error el texto que acompaña a una tarea.
function validateBacklogStructure(dir) {
  const errors = []
  const where = new Map()
  for (const file of BK.backlogFiles(dir)) {
    const label = file === 'BACKLOG.md' ? 'BACKLOG' : file
    const { slugs, lines, shape } = backlogFileErrors(dir, file, label)
    errors.push(...lines)
    for (const slug of slugs) {
      if (!where.has(slug)) { where.set(slug, label); continue }
      errors.push(`${label}: el hito ${slug} ya está en ${where.get(slug)}; un hito vive en un solo archivo`)
    }
    errors.push(...shape)
  }
  return errors
}

// Lo que se juzga de un archivo de la cola por sí solo, en dos partes: sus viñetas (`lines`) y su forma de un hito por
// archivo (`shape`). El árbol de tareas lo usa archivo por archivo (caso 589).
function backlogFileErrors(dir, file, label) {
  const lines = []
  const shape = []
  const text = P.withoutComments(P.read(path.join(dir, file)))
  const slugs = validateBacklogFile(text, label, lines)
  if (file === 'BACKLOG.md') return { slugs, lines, shape }
  // Un archivo, un hito, con su nombre: es lo que hace que dos líneas de trabajo no escriban el mismo
  // archivo, y lo que deja encontrar el hito sin abrirlo (caso 212).
  const expected = path.basename(file, '.md')
  if (slugs.length !== 1 || slugs[0] !== expected) {
    shape.push(`${label}: tiene que tener un solo hito, ## Hito ${expected} — <Título>; tiene `
      + `${slugs.length ? slugs.join(', ') : 'ninguno'}`)
  }
  if (P.frontmatter(text)('order') === '' || !Number.isFinite(Number(P.frontmatter(text)('order')))) {
    shape.push(`${label}: falta order en el frontmatter; partida la cola, el lugar de cada hito lo dice ese `
      + 'número y no la posición en un archivo')
  }
  return { slugs, lines, shape }
}

function validateBacklogFile(text, label, errors) {
  const slugs = []
  let milestone = ''
  for (const line of text.split('\n')) {
    const heading = line.match(P.MILESTONE_HEADING)
    if (heading) { milestone = heading[1]; slugs.push(milestone); continue }
    if (/^##\s+Hito\b/.test(line)) {
      errors.push(`${label} "${line.trim()}": encabezado inválido; se escribe ## Hito <slug> — <Título>, `
        + 'y sin él las tareas que vienen abajo quedan huérfanas')
      milestone = ''
      continue
    }
    if (/^##\s+/.test(line)) { milestone = ''; continue }
    if (!milestone || !/^\s*[-*]\s+\S/.test(line) || P.TASK_LINE.test(line)) continue
    const lane = line.match(P.TASK_LINE_ANY_LANE)
    if (lane) {
      errors.push(`${label} ${lane[1].trim()}: lane "${lane[2]}" no existe; usá ${P.LANES.join(' | ')}, `
        + 'o dejá la tarea sin clasificar')
      continue
    }
    const at = `${label} hito ${milestone}: no la lee nadie`
    if (/^-\s+\[[xX]\]/.test(line)) {
      errors.push(`${at} — ${line.trim().slice(0, 60)}. Una tarea terminada se mueve a DONE.md, no se tilda acá.`)
      continue
    }
    errors.push(`${at} — ${line.trim().slice(0, 60)}. Una tarea se escribe `
      + '`- [ ] **slug** [lane] — descripción`, con `(→ CN) (epic: NNN)` o `_Aceptación:_` después del guión.')
  }
  return slugs
}

// El número de una regla es su identificador, y lo cita todo el sistema: cargos, workflows, plantillas
// y entradas de DONE. El override se declara escribiendo un archivo con el mismo nombre que el del
// sistema —ahí redefinir sus números es el punto—; en cualquier otro archivo, reusar un `R` crea una
// segunda definición que nadie declaró y que ninguna herramienta veía. Las propias se numeran `P`.
function ruleIds(file) {
  return [...P.read(file).matchAll(/^##[ \t]+([A-Z]\d+)[ \t]+[—-]/gm)].map((match) => match[1])
}

// Qué IDs deja de regir un override por nombre: los que definía el archivo del sistema y el propio no
// redefine. Reemplazar el archivo entero es la función del override y está documentada; lo que no se
// veía es la consecuencia, porque la advertencia nombraba el par de archivos y no la diferencia. El
// caso caro es una regla que el motor sigue exigiendo —R17 lo hace—: queda exigida y sin estar escrita
// en ningún lado, y quien la vea fallar la va a buscar en `rules/`, donde ya no está.
// Dos secciones de una épica que compiten por el mismo rol. El parser prefiere la exacta, así que
// resuelve —y en silencio: quien escribió las dos no se entera de que una se ignora entera. La
// promoción dejó de generarlas cuando lo importado empezó a bajar un nivel; a mano se siguen pudiendo
// escribir, y ahí el aviso es lo único que lo dice.
function competingSections(dir) {
  const roadmap = path.join(dir, 'roadmap')
  const warnings = []
  let files = []
  try { files = fs.readdirSync(roadmap).filter((file) => /^epic-\d{3}-/.test(file)) } catch { return [] }
  for (const file of files.sort()) {
    const text = P.read(path.join(roadmap, file))
    const titles = [...text.matchAll(/^##[ \t]+(.+)$/gm)].map((hit) => hit[1].trim())
    for (const role of [/Criterios/i, /Historias/i]) {
      const matching = titles.filter((title) => role.test(title))
      if (matching.length < 2) continue
      const exact = new RegExp(`^${role.source}$`, role.flags)
      const winner = matching.find((title) => exact.test(title)) || matching[0]
      const ignored = matching.filter((title) => title !== winner)
      warnings.push(`roadmap/${file}: "## ${winner}" convive con "## ${ignored.join('", "## ')}"; `
        + 'sólo se lee la primera y el resto se ignora entero')
    }
  }
  return warnings
}

// Una viñeta de «Historias» con otra casilla que `[ ]` o `[x]` —`[~]` para una cancelada— no abre historia: el parser
// la pega como texto a la de arriba, que hereda sus `(→ CN)`, y una épica cerrada pasa sin pedir su evidencia (caso
// 519). La casilla no significa nada en la gramática, así que esto dice cuál se lee en vez de leer otra. Recorre las
// épicas como `readEpics` —también la graduada, por su `spec.md`, y sin la plantilla— para no avisar de otras.
function unreadStories(dir) {
  return P.epicFiles(dir).flatMap(({ name, file }) => {
    const text = P.read(file)
    const field = P.frontmatter(text)
    if (field('status') === 'template' || field('epic') === '000') return []
    return [...P.section(text, /Historias/i).matchAll(/^[-*]\s+\[(?![ xX]\])[^\]\n]*\]\s+\*\*([^*]+)\*\*/gm)]
      .map((hit) => `roadmap/${name}: «${hit[0]}» parece una historia y no se lee; la casilla es [ ] o [x], y `
        + `\`${hit[1].trim()}\` no cuenta hasta que la tenga`)
  })
}

// Un encabezado que numera una regla y no tiene la forma `## <letra><número> —` no existe para `check`: ni
// cuenta como definida ni choca con otra, así que una propia escrita `## Regla 8` contradecía a R8 en silencio
// (caso 224). Detectar la contradicción misma pide juicio; esto dice que la regla no se está leyendo.
const RULE_LIKE = new RegExp(String.raw`^##[ \t]+((?:Regla|Rule)[ \t]*[-.]?[ \t]*\d+\b.*`
  + String.raw`|[A-Z][-.][ \t]*\d+\b.*|[A-Z]\d+\b(?![ \t]+[—-]).*)$`, 'gm')
function looseRuleHeadings(dir) {
  const rules = path.join(dir, 'rules')
  let files = []
  try { files = fs.readdirSync(rules).filter((file) => file.endsWith('.md') && file !== 'README.md').sort() } catch {
    return []
  }
  return files.flatMap((file) => [...P.read(path.join(rules, file)).matchAll(RULE_LIKE)]
    .map((hit) => `rules/${file}: «## ${hit[1].trim()}» parece una regla y check no la lee; se escribe `
      + `«## P${hit[1].match(/\d+/)[0]} — título» (o con el número del sistema en el archivo que lo reemplaza)`))
}

function retiredByOverride(dir, name) {
  const rules = path.join(dir, 'rules')
  const system = path.join(rules, 'system', name)
  if (!fs.existsSync(system)) return []
  const redefined = ruleIds(path.join(rules, name))
  // Las que adopta siguen rigiendo, desde `rules/adopted/` (caso 545).
  const adopted = AD.adoptedIds(rules, name)
  return ruleIds(system).filter((id) => !redefined.includes(id) && !adopted.includes(id))
}

function validateRules(dir) {
  const rules = path.join(dir, 'rules')
  const owner = new Map()
  const errors = []
  const files = (sub) => {
    try {
      return fs.readdirSync(path.join(rules, sub), { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md')
        .map((entry) => entry.name).sort()
    } catch { return [] }
  }
  const system = new Set(files('system'))
  for (const name of system) {
    for (const id of ruleIds(path.join(rules, 'system', name))) {
      if (owner.has(id)) errors.push(`rules/system/${name}: ${id} ya lo define ${owner.get(id)}`)
      else owner.set(id, `rules/system/${name}`)
    }
  }
  for (const name of files('')) {
    // El override se declara por nombre: redefinir los números del archivo que reemplaza es su función.
    if (system.has(name)) continue
    for (const id of ruleIds(path.join(rules, name))) {
      const definedBy = owner.get(id)
      if (!definedBy) { owner.set(id, `rules/${name}`); continue }
      errors.push(definedBy.startsWith('rules/system/')
        ? `rules/${name}: ${id} ya lo define ${definedBy}; una regla propia se numera P1..Pn, `
          + 'o vive en un archivo con el mismo nombre para declarar el override'
        : `rules/${name}: ${id} ya lo define ${definedBy}`)
    }
  }
  errors.push(...AD.errorsOf(rules))
  return errors
}

// Una decisión que no dice si rige no decide nada, y el molde traía el menú entero en la línea de estado:
// casi una de cada cinco decisiones escritas con este modelo se publicó con el menú intacto. Presentar
// las opciones no obliga a elegir; esto sí. Las secciones son las cuatro que se escriben siempre —las
// alternativas quedan en el molde sin exigirse, porque pedirlas rechazaría a casi todas las que existen—.
const ADR_STATES = ['Propuesto', 'Aceptado', 'Obsoleto']
const ADR_SUPERSEDED = /^Reemplazada por \[[^\]]+\]\([^)]+\)(?: \(\d{4}-\d{2}-\d{2}\))?$/
const ADR_SECTIONS = ['Contexto', 'Decisión', 'Consecuencias', 'Estado de implementación']

function validateAdrFile(at, text) {
  const errors = []
  const declared = ((text.match(/^\*\*Estado:\*\*[ \t]*(.+?)\s*$/m) || [])[1] || '').trim()
  if (!declared) errors.push(`${at}: falta **Estado:**`)
  else if (declared.includes('|')) errors.push(`${at}: el estado sigue siendo el menú de la plantilla; elegí uno`)
  else if (!ADR_STATES.includes(declared) && !ADR_SUPERSEDED.test(declared)) {
    errors.push(`${at}: estado "${declared}" fuera de ${ADR_STATES.join(' | ')} `
      + '| Reemplazada por [NNN](NNN-slug.md)')
  }
  for (const section of ADR_SECTIONS) {
    if (!new RegExp(`^##\\s+${section}\\s*$`, 'm').test(text)) errors.push(`${at}: falta ## ${section}`)
  }
  return errors
}

// El nombre lleva el id porque una decisión se cita por número. Sin él, el archivo existe y no lo alcanza ninguna
// referencia.
function validateAdr(dir) {
  const adr = path.join(dir, 'adr')
  const errors = []
  const numbers = new Map()
  const scan = (sub, pattern) => {
    let entries = []
    try { entries = fs.readdirSync(path.join(adr, sub), { withFileTypes: true }) } catch { return }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      if (entry.name === 'README.md' || entry.name === '000-template.md') continue
      const at = `adr/${sub ? `${sub}/` : ''}${entry.name}`
      const id = entry.name.match(pattern)
      if (!id) {
        // Con la forma de una del sistema fuera de `system/`, es una copia para reemplazarla, y eso no se ofrece.
        const copied = !sub && /^[A-Z][A-Z0-9]*-\d{3}-/.test(entry.name)
          ? ' Para apartarte de una del sistema, escribí una ADR propia que documente la excepción.' : ''
        errors.push(`${at}: nadie lo lee como decisión. Una ADR se nombra NNN-<slug>.md, `
          + `y la del sistema <ID>-NNN-<slug>.md en system/.${copied}`)
        continue
      }
      if (numbers.has(id[1])) errors.push(`${at}: ${id[1]} ya lo usa ${numbers.get(id[1])}`)
      else numbers.set(id[1], at)
      errors.push(...validateAdrFile(at, P.read(path.join(adr, sub, entry.name))))
    }
  }
  scan('', /^(\d{3})-[a-z0-9-]+\.md$/)
  scan('system', /^([A-Z][A-Z0-9]*-\d{3})-[a-z0-9-]+\.md$/)
  return errors
}

module.exports = {
  looseRuleHeadings,
  validateRoadmapStructure,
  validateBacklogStructure,
  backlogFileErrors,
  competingSections,
  unreadStories,
  retiredByOverride,
  validateRules,
  validateAdr,
}
