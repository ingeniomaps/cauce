'use strict'

// Lo que `check` juzga del árbol de tareas (caso 589; el plan de equipos grandes, secciones 7 y 10). Recorre el árbol
// entero y no la vista, que sólo lee los alcances de la persona, y reparte cada hallazgo por dueño: lo de quien corre
// `check` va a errores y frena; lo de otra persona sale como un solo aviso por dueño. `planning-drift` frena con
// cualquier error de `check`, así que un archivo roto de una persona frenaría las sesiones de todas.
//
// Lo que no tiene dueño legible —un archivo compartido sin la clave adelante, un agregado fuera de una carpeta de
// persona, una entrada de `done/` sin `owner`— es error para quien corre `check`: no hay a quién atribuírselo.

const fs = require('node:fs')
const path = require('node:path')
const P = require('./parser')
const BK = require('./backlog')
const SR = require('./structure')
const PC = require('./contracts')
const DE = require('./done-entry')
const HA = require('./human-actions')
const IB = require('./inbox')
const PE = require('./people')
const SS = require('../core/secret-scan')
const CL = require('./claims')

// Los agregados que en ops se escriben a mano y en el árbol se generan al leer (plan, sección 7, regla 5).
const AGGREGATES = new Set(['INBOX.md', 'HUMAN_ACTIONS.md', 'BACKLOG.md'])
// `<persona>.<nombre>.md`, el nombre de un archivo de `teams/` y `global/` (`SHARED_SLUG` en `contracts.js`).
const PREFIXED = /^([a-z0-9][a-z0-9_-]*)\.[^.].*\.md$/
// La tarea del árbol no se cruza con lo hecho como en ops: estar en su hito y en `done/` es el estado normal.
const NOTHING_DONE = { entries: [], set: new Set(), duplicates: [] }

const list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }) } catch { return [] } }
const files = (dir) => list(dir).filter((one) => one.isFile() && one.name.endsWith('.md') && one.name !== 'README.md')
  .map((one) => one.name).sort()
const folders = (dir) => list(dir).filter((one) => one.isDirectory()).map((one) => one.name).sort()

// Los alcances del árbol, todos: cada persona, cada equipo y lo global. `owner` es el de la carpeta, o null en uno
// compartido, donde cada archivo dice el suyo en el nombre.
function scopes(dir) {
  return [
    ...folders(path.join(dir, 'people')).map((key) => ({ rel: `people/${key}`, owner: key })),
    ...folders(path.join(dir, 'teams')).map((team) => ({ rel: `teams/${team}`, owner: null })),
    ...(fs.existsSync(path.join(dir, PE.GLOBAL)) ? [{ rel: PE.GLOBAL, owner: null }] : []),
  ].map((one) => ({ ...one, base: path.join(dir, one.rel) }))
}

// El dueño de un archivo de un alcance, por su carpeta o por el prefijo del nombre; '' si no se lee.
const ownerOf = (scope, name) => (scope.owner !== null ? scope.owner : (name.match(PREFIXED) || [])[1] || '')
const UNPREFIXED = (at) => `${at}: en un alcance compartido el nombre lleva adelante la clave de quien lo creó `
  + '(<persona>.<nombre>.md); sin ella no tiene dueño'

function aggregates(dir, rel = '') {
  return list(path.join(dir, rel)).flatMap((one) => {
    const at = rel ? `${rel}/${one.name}` : one.name
    // Lo archivado ya se cerró, y `.git` y `scratch/` no son del árbol que se publica.
    if (one.isDirectory()) return ['.git', 'archive', 'scratch'].includes(one.name) ? [] : aggregates(dir, at)
    if (!AGGREGATES.has(one.name)) return []
    const owner = at.startsWith('people/') ? at.split('/')[1] : ''
    return [{ owner, at, level: 'error', text: `${at}: el árbol de tareas no lleva ${one.name}; ese agregado se genera `
      + 'al leer y no se commitea: pasá cada entrada a su propio archivo y borralo' }]
  })
}

function backlog(scope, milestones, context) {
  const found = []
  for (const name of files(path.join(scope.base, 'backlog'))) {
    const file = `backlog/${name}`
    const at = `${scope.rel}/${file}`
    const owner = ownerOf(scope, name)
    const add = (level, text) => found.push({ owner, at, level, text })
    if (!owner) add('error', UNPREFIXED(at))
    const { lines, shape } = SR.backlogFileErrors(scope.base, file, at)
    for (const text of [...lines, ...shape]) add('error', text)
    // `owner` en el frontmatter: obligatorio en lo compartido y, en la carpeta de una persona, la carpeta lo dice
    // (decisión 1 del caso): si está, coincide.
    const text = P.read(path.join(scope.base, file))
    const declared = P.frontmatter(text)('owner')
    if (scope.owner !== null && declared && declared !== owner) {
      add('error', `${at}: owner «${declared}» no es ${owner}, la carpeta donde vive`)
    } else if (scope.owner === null && !declared) {
      add('error', `${at}: falta owner en el frontmatter; en un alcance compartido el hito dice de quién es`)
    } else if (scope.owner === null && owner && declared !== owner) {
      add('error', `${at}: owner «${declared}» no es ${owner}, la clave del nombre`)
    }
    // Un `from` cuenta como dueña anterior lo que esa persona cerró: escrito a mano con otro nombre, apaga el error de
    // reuso y el freno de `consolidate` para las tareas de alguien que nunca tuvo el hito (caso 708).
    for (const name of scope.owner !== null ? BK.previousOwners(text) : []) {
      if (!context.departed.has(name)) {
        add('warning', `${at}: from «${name}» no es una persona de ${PE.FILE} con left; lo que cerró cuenta como de `
          + 'este hito: corregilo o sacalo')
      }
    }
    const own = milestones.filter((one) => one.file === file)
    const shared = scope.owner === null
    const contents = PC.milestoneErrors(own, { epics: context.epics, roles: context.roles, done: NOTHING_DONE, shared })
    for (const text of contents) add('error', `${at} — ${text}`)
    for (const text of PC.fullWithoutSurface(own)) add('warning', `${at} — ${text}`)
    // La que reusa el nombre de una consolidada ya tiene su error en `unique`: no es ella la que está cerrada.
    const closed = (one, slug) => context.closed.has(slug) && !context.reused(slug, holders(scope, one, context))
    for (const task of own.flatMap((one) => one.tasks.map((item) => ({ ...item, milestone: one })))
      .filter((one) => closed(one.milestone, one.slug))) {
      add('warning', `${at}: ${task.slug} está en su hito y en done/${task.slug}.md: cerrada, pendiente de archivar`)
    }
  }
  return found
}

function inbox(scope) {
  const found = []
  const sections = Object.keys(P.inboxHeads(scope.base))
  const shared = scope.owner === null
  for (const section of folders(path.join(scope.base, 'inbox'))) {
    if (!sections.includes(section)) {
      found.push({ owner: scope.owner || '', level: 'warning', text: `${scope.rel}/inbox/${section}/: no es una `
        + `sección (${sections.join(', ')}); lo que tiene no se lee` })
      continue
    }
    for (const name of list(path.join(scope.base, 'inbox', section)).filter((one) => one.isFile()
      && one.name.endsWith('.md')).map((one) => one.name).sort()) {
      const at = `${scope.rel}/inbox/${section}/${name}`
      const owner = ownerOf(scope, name)
      if (!owner) found.push({ owner, at, level: 'error', text: UNPREFIXED(at) })
      const names = P.entryNames(P.read(path.join(scope.base, 'inbox', section, name)))
      if (names.length !== 1) {
        found.push({ owner, at, level: 'error', text: `${at}: tiene ${names.length} entradas; va una por archivo` })
      }
      const misnamed = IB.misnamed(section, path.basename(name, '.md'), names, shared)
      if (misnamed) found.push({ owner, at, level: 'warning', text: `${scope.rel}/${misnamed}` })
    }
  }
  return found
}

function human(scope, context) {
  const rows = HA.read(scope.base).filter((row) => row.file)
  const found = files(path.join(scope.base, HA.DIR)).filter((name) => !ownerOf(scope, name))
    .map((name) => ({ owner: '', at: `${scope.rel}/${HA.DIR}/${name}`, level: 'error',
      text: UNPREFIXED(`${scope.rel}/${HA.DIR}/${name}`) }))
  // Cada error de `human/` empieza por su archivo, y de ahí sale el dueño. El nombre se busca entre los archivos: uno
  // con espacios o `:` no se corta del texto, y sin su ruta el error escaparía del `check` acotado de `sync`.
  const names = files(path.join(scope.base, HA.DIR)).sort((a, b) => b.length - a.length)
  for (const text of HA.errors(scope.base, rows)) {
    const name = names.find((one) => text.startsWith(`${HA.DIR}/${one}`))
      || (text.match(/^human\/([^:\s/]+)/) || [])[1] || ''
    found.push({ owner: ownerOf(scope, name), at: `${scope.rel}/${HA.DIR}/${name}`, level: 'error',
      text: `${scope.rel}/${text}` })
  }
  return [...found, ...rows.flatMap((row) => forAndUrgent(scope, row, context))]
}

// `for` y `urgent` (caso 611; plan, secciones 3, 5 y 8). Una `urgent` publica en el momento, así que sólo vale la que
// bloquea a otra persona o rol desde un alcance compartido: en la carpeta propia o para uno mismo, dispararía un commit
// que nadie espera. Un `for` que el registro local no conoce es aviso, como un `owner`: el registro llega por PR.
function forAndUrgent(scope, row, { known, recipients }) {
  const name = row.file.slice(`${HA.DIR}/`.length)
  const owner = ownerOf(scope, name)
  const at = `${scope.rel}/${row.file}`
  const found = []
  const add = (level, text) => found.push({ owner, at, level, text: `${at}: ${text}` })
  if (row.for && !known.has(row.for)) {
    add('warning', `for «${row.for}» no es una persona, un rol ni un equipo de ${PE.FILE}`)
  }
  // Cada persona lee sólo los `human/` de sus equipos (`view.js` → `scopes`): la acción se publica y nadie a quien va
  // dirigida la ve (caso 713). Quien lidera un equipo sin estar en él tampoco lo lee, así que no cuenta.
  const team = scope.owner === null && scope.rel.startsWith('teams/') ? scope.rel.slice('teams/'.length) : ''
  const sent = team && row.for && known.has(row.for) && row.valid && !row.resolved ? recipients(row.for) : null
  if (sent && !sent.some((one) => one.teams.includes(team))) {
    const theirs = [...new Set(sent.flatMap((one) => one.teams))].map((one) => `teams/${one}/${HA.DIR}/`)
    const who = sent.length === 1 && sent[0].key === row.for ? `${row.for} no lee` : `nadie de «${row.for}» lee`
    add('warning', `${who} ${scope.rel}/${HA.DIR}/: va en ${[...theirs, `${PE.GLOBAL}/${HA.DIR}/`]
      .join(', ').replace(/, ([^,]*)$/, ' o en $1')}`)
  }
  if (!['', 'true', 'false'].includes(row.urgent)) add('error', `urgent «${row.urgent}» no es true ni false`)
  if (row.urgent !== 'true') return found
  if (scope.owner !== null) {
    add('error', 'urgent: true en una carpeta personal no le llega a nadie más; una acción para otra persona va en '
      + `el ${HA.DIR}/ de un equipo de quien la recibe o en ${PE.GLOBAL}/${HA.DIR}/, con for`)
  } else if (!row.for || row.for === owner) {
    add('error', 'urgent: true sin un for de otra persona, rol o equipo no bloquea a nadie y publicaría en el '
      + 'momento: poné en for a quien la tiene que hacer, o sacá urgent')
  }
  return found
}

// `claims/<hito>.md` y `done/<slug>.md` de la raíz dicen su dueño en el campo `owner`; el reclamo, además, su hito y
// desde cuándo (caso 592).
function root(dir, context) {
  const found = []
  for (const claim of CL.readMilestones(dir)) {
    for (const text of CL.validateMilestones([claim])) {
      found.push({ owner: claim.owner, at: claim.at, level: 'error', text })
    }
  }
  const done = context.tree
  for (const source of [...new Set(done.entries.map((one) => one.source))]) {
    const entries = done.entries.filter((one) => one.source === source)
    const owner = entries[0].owner
    const add = (text) => found.push({ owner, at: source, level: 'error', text })
    if (!owner) add(`${source}: falta owner, la clave de quien tiene el hito`)
    if (entries.length > 1) add(`${source}: tiene ${entries.length} entradas; va una por archivo`)
    for (const entry of entries) DE.doneEntryErrors(entry, context.epics).forEach(add)
  }
  return found
}

// Las claves que nombran los archivos de los alcances compartidos, estén sanos o no.
const prefixes = (all) => all.filter((one) => one.owner === null).flatMap((scope) => [
  ...files(path.join(scope.base, 'backlog')), ...files(path.join(scope.base, HA.DIR)),
  ...folders(path.join(scope.base, 'inbox')).flatMap((section) => files(path.join(scope.base, 'inbox', section))),
].map((name) => ownerOf(scope, name)))

// Quienes pueden haber cerrado una tarea de este hito: su dueño, quien lo tiene reclamado, que es el `owner` de su
// entrada de `done/` (plan, sección 7), y en uno personal quien lo tuvo antes de una baja (`from`, caso 708), como en
// `consolidate`: la baja no mueve hitos compartidos.
const holders = (scope, milestone, context) => [ownerOf(scope, path.basename(milestone.file)),
  context.claimed.get(milestone.slug), ...(scope.owner !== null ? milestone.from || [] : [])].filter(Boolean)

// Los nombres son únicos en todo el árbol, tareas e hitos entre sí, y contra el `done/` de ops (plan, secciones 5 y 7):
// una tarea con el slug de una consolidada nace hecha (`state.js:69`). El repetido entre dos personas es aviso para las
// dos; frenarlo es de `sync` (caso 598), que sabrá cuál no se publicó todavía (decisión del 2026-11-27). El de una sola
// persona es error suyo.
function unique(read, context) {
  const seen = new Map()
  for (const { scope, milestones } of read) {
    for (const one of milestones) {
      const at = `${scope.rel}/${one.file}`
      const owner = ownerOf(scope, path.basename(one.file))
      const holder = holders(scope, one, context)
      for (const [kind, name] of [['hito', one.slug], ...one.tasks.map((task) => ['BACKLOG', task.slug])]) {
        seen.set(name, [...(seen.get(name) || []), { kind, at, owner, holder }])
      }
    }
  }
  const found = []
  for (const [name, all] of seen) {
    const where = all.map((one) => (one.kind === 'hito' ? `${one.at} (hito)` : one.at)).join(', ')
    const level = new Set(all.map((one) => one.owner)).size > 1 ? 'warning' : 'error'
    for (const one of all) {
      const add = (text, as = 'error') => found.push({ owner: one.owner, at: one.at, rule: 'unique', level: as,
        text: `${one.at} — ${one.kind} ${text}` })
      if (all.length > 1) add(`${name}: ${one.kind === 'hito' ? 'repetido' : 'repetida'} en la cola (${where})`, level)
      const rename = one.kind === 'hito' ? 'renombralo' : 'renombrala'
      const closer = context.reused(name, one.holder) && context.consolidated.get(name).owner
      // La de quien tiene el hito es casi siempre la misma tarea, que ops trajo antes que el árbol (caso 616,
      // decisión 4): avisa con las dos salidas, y el reuso propio de un nombre lo sigue mostrando.
      if (closer && one.holder.includes(closer)) {
        add(`${name}: cerrada en ops por ${closer}: integrá el árbol (ops tasks sync); si es otra tarea, ${rename}`,
          'warning')
      } else if (context.reused(name, one.holder)) {
        add(`${name}: ya está cerrada en ops (planning/${context.consolidated.get(name).source}) y con ese nombre nace `
          + `hecha; ${rename}`)
      }
    }
  }
  return found
}

// Una entrada del árbol, activa o archivada, que dice `status: consolidated` y que ops no tiene ni en el checkout ni en
// lo que dé `remote` (el `origin/<main>` traído, que es contra lo que se marcó): un PR revertido (caso 617). `remote`
// se pide sólo si hace falta, porque lee git en cada `check`.
function unconsolidated(done, consolidated, remote) {
  const marked = done.filter((one) => one.scope !== 'ops').flatMap((source) => source.entries
    .filter((one) => P.doneField(one.raw, 'status') === 'consolidated' && !consolidated.has(one.slug))
    .map((one) => ({ ...one, at: source.scope === 'tree' ? one.source : `${source.scope}/${one.source}` })))
  if (!marked.length) return []
  const there = (remote && remote()) || { slugs: new Set(), name: '' }
  return marked.filter((one) => !there.slugs.has(one.slug)).map((one) => ({ owner: one.owner, at: one.at,
    level: 'warning', text: `${one.at}: dice status: consolidated y ops no tiene ${one.slug} en done/ (ni el checkout`
      + `${there.name ? ` ni ${there.name}` : ''}): si se revirtió el PR que la llevó, sigue contando como hecha por `
      + 'el árbol; llevala de nuevo a ops' }))
}

// `done` son las lecturas de `V.doneSources` que `check` ya hizo para la vista.
function findings(dir, { epics = [], roles = new Set(), registry = {}, done, remote } = {}) {
  const tree = done.find((one) => one.scope === 'tree')
  // Lo cerrado en el árbol, activo o archivado, es contra lo que se mira la tarea pendiente de archivar.
  const closed = new Set(done.filter((one) => one.scope !== 'ops').flatMap((one) => [...one.set]))
  const consolidated = new Map(done.find((one) => one.scope === 'ops').entries.map((one) => [one.slug, one]))
  // Una consolidada en ops es la misma tarea viva sólo si el árbol tiene su entrada, activa o archivada, de quien tiene
  // el hito: archivar la entrada antes que el hito no la vuelve otra, y la de otra persona es otra tarea con el nombre.
  const closers = new Map()
  for (const one of done.filter((source) => source.scope !== 'ops').flatMap((source) => source.entries)) {
    closers.set(one.slug, [...(closers.get(one.slug) || []), one.owner])
  }
  const reused = (slug, holder) => consolidated.has(slug)
    && !(closers.get(slug) || []).some((owner) => owner && holder.includes(owner))
  const claimed = new Map(files(path.join(dir, 'claims'))
    .map((name) => [path.basename(name, '.md'), P.frontmatter(P.read(path.join(dir, 'claims', name)))('owner')]))
  const people = registry && typeof registry.people === 'object' && registry.people ? registry.people : {}
  const named = registry && typeof registry.roles === 'object' && registry.roles ? registry.roles : {}
  const teams = Object.values(people).flatMap((one) => (one && Array.isArray(one.teams) ? one.teams : []))
  const known = new Set([...Object.keys(people), ...Object.keys(named), ...teams])
  // Las personas a las que llega un `for`, con sus equipos: la persona, los miembros del rol o los del equipo.
  const everyone = Object.entries(people).map(([key, one]) => ({ key,
    teams: one && Array.isArray(one.teams) ? one.teams : [] }))
  const recipients = (name) => everyone.filter((one) => (people[name] ? one.key === name
    : Object.hasOwn(named, name) ? [].concat(named[name] || []).includes(one.key) : one.teams.includes(name)))
  const context = { epics, roles, closed, tree, consolidated, reused, claimed, known, recipients,
    departed: PE.departed(registry) }
  const all = scopes(dir)
  const read = all.map((scope) => ({ scope, milestones: BK.readBacklog(scope.base) }))
  const found = [...aggregates(dir), ...root(dir, context), ...unique(read, context),
    ...unconsolidated(done, consolidated, remote),
    ...read.flatMap(({ scope, milestones }) => [...backlog(scope, milestones, context), ...inbox(scope),
      ...human(scope, context)])]
  // Una clave que el registro no conoce es aviso, no error (plan, sección 10), también si lo suyo está sano.
  const owners = [...found.map((one) => one.owner), ...all.map((one) => one.owner), ...prefixes(all)]
  const unknown = [...new Set(owners.filter((one) => one && !Object.hasOwn(people, one)))].sort()
  return [...unknown.map((owner) => ({ owner, level: 'warning', text: `no está en ${PE.FILE}, y el árbol tiene `
    + 'archivos suyos' })), ...found]
}

// Lo propio y lo de nadie, con su nivel; lo de cada otra persona, en una sola línea con su dueño adelante y el conteo:
// con sesenta personas, una por archivo se terminaría ignorando (R26).
function split(found, me) {
  const errors = []
  const warnings = []
  const others = new Map()
  for (const one of found) {
    if (one.owner && one.owner !== me) others.set(one.owner, [...(others.get(one.owner) || []), one])
    else (one.level === 'error' ? errors : warnings).push(one.text)
  }
  for (const [owner, items] of [...others].sort(([a], [b]) => a.localeCompare(b))) {
    const more = items.length > 1 ? ` (y ${items.length - 1} más suyo(s) en el árbol de tareas)` : ''
    // El titular es lo que frena a su dueño, si hay algo: un aviso delante lo escondía en «y N más».
    const lead = items.find((one) => one.level === 'error') || items[0]
    warnings.push(`${owner}: ${lead.text}${more}`)
  }
  return { errors, warnings }
}

// Lo que publica quien corre `check`: su carpeta menos `scratch/`, que no se commitea; lo suyo con su clave adelante en
// lo compartido, y sus entradas de `done/` y reclamos de la raíz. Lo de otra persona no se lee: lo corrige su dueño,
// que lo ve en su propio `check`, y leer el árbol entero en cada `check` no tiene tope (R26). Lo archivado ya salió.
function published(dir, me, context) {
  const walk = (rel) => list(path.join(dir, rel)).flatMap((one) => {
    const at = `${rel}/${one.name}`
    if (one.isDirectory()) return one.name === 'scratch' && rel === `people/${me}` ? [] : walk(at)
    return one.isFile() ? [at] : []
  })
  const shared = scopes(dir).filter((one) => one.owner === null).flatMap((one) => walk(one.rel))
    .filter((at) => ownerOf({ owner: null }, path.basename(at)) === me)
  const claims = files(path.join(dir, 'claims'))
    .filter((name) => P.frontmatter(P.read(path.join(dir, 'claims', name)))('owner') === me)
  const done = context.done.find((one) => one.scope === 'tree').entries.filter((one) => one.owner === me)
  return [...new Set([...walk(`people/${me}`), ...shared, ...claims.map((name) => `claims/${name}`),
    ...done.map((one) => one.source)])].sort()
}

// Una clave pegada en lo propio es aviso y no frena en `check`; `sync` la deja sin publicar (caso 598). Sin el valor.
const secretsIn = (dir, paths) => paths.flatMap((at) => SS.scan(P.read(path.join(dir, at))).map((one) => ({ at,
  text: `${at}:${one.line}: tiene lo que parece ${SS.label(one.rule)}; una credencial no se publica: sacala de la `
    + 'línea, o si es un ejemplo, escribila con relleno (ghp_xxxx…)' })))

// `only`, las rutas que `sync` va a commitear: lo que se juzga es eso y nada más, y `failed` dice por qué se queda
// afuera cada una (`check`, `repeated` o `secret`). Ahí no se reparte por dueño: lo que sale lo publica esta máquina.
function check(dir, me, context, { only = null } = {}) {
  if (!only) {
    const { errors, warnings } = split(findings(dir, context), me)
    return { errors, warnings: [...warnings, ...secretsIn(dir, published(dir, me, context)).map((one) => one.text)] }
  }
  const failed = new Map()
  const fail = (at, code, text) => { if (!failed.has(at)) failed.set(at, { code, text }) }
  for (const one of findings(dir, context).filter((found) => only.has(found.at))) {
    if (one.rule === 'unique') fail(one.at, 'repeated', one.text)
    else if (one.level === 'error') fail(one.at, 'check', one.text)
  }
  for (const one of secretsIn(dir, [...only].filter((at) => fs.existsSync(path.join(dir, at))))) {
    fail(one.at, 'secret', one.text)
  }
  return { errors: [], warnings: [], failed }
}

module.exports = { check }
