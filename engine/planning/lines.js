'use strict'

// Qué trabajo es de qué línea, y qué reclamó cada una (caso 239).
//
// Un hito se declara de una línea con `line: <nombre>` en el frontmatter de su `backlog/<hito>.md`. Una línea
// ve sólo sus hitos, y la sesión principal ve los que no tienen línea. Lo que no se declara se comporta como
// antes.
//
// Desde el caso 394 una línea es un nombre y los repositorios que trabaja, declarados en `ops.config.json`
// (`engine/core/line-trees.js`), y la sesión dice cuál lleva con `--line`. Antes salía de la rama del árbol de
// la instancia, porque cada línea tenía su propio worktree de ella; con una sola instancia ese dato no existe.
// Olvidar el argumento no pisa a nadie: sin él la sesión es la principal, que nunca toma un hito de una línea.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const C = require('./claims')
const V = require('./view')
const LT = require('../core/line-trees')
const { shellWord } = require('../core/files')

const { BRANCH, NAME } = LT
const git = (cwd, ...args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })

// Deprecado: la línea leída de la rama del árbol, para las líneas armadas antes de 0.111.0 con su carpeta de
// sesión aparte. La reemplaza `--line`, y `ops lines migrate` pasa cada una a la disposición nueva; se borra
// en la 1.0.0.
function currentLine(root) {
  const head = git(root, 'symbolic-ref', '--short', '-q', 'HEAD')
  const branch = head.status === 0 ? head.stdout.trim() : ''
  return branch.startsWith(BRANCH) ? branch.slice(BRANCH.length) : ''
}

const real = (dir) => (fs.existsSync(dir) ? fs.realpathSync(dir) : dir)
// Si `top`, la raíz que git dio preguntando desde `dir`, es `dir` mismo. Si no lo es, `git -C dir` subió hasta el
// repositorio que contiene a la carpeta y contestó por él.
const ownRoot = (dir, top) => real(top) === real(dir)

// Dónde está de verdad el árbol de una línea: su rama ('' en HEAD separado) y su commit. La rama de una línea se deduce
// de su nombre, y eso dice dónde **debería** estar, no dónde está: un `git switch` adentro lo saca sin que nada se
// entere (caso 438). `null` si git no puede decir qué commit tiene: la carpeta no es un árbol por sí misma, o no tiene
// ninguno. Una sola llamada: corre por cada árbol de cada línea en `ops lines`.
function treeAt(tree) {
  const read = git(tree, 'rev-parse', '--show-toplevel', 'HEAD', '--symbolic-full-name', 'HEAD')
  const [top, commit, ref = ''] = (read.stdout || '').trim().split('\n')
  if (read.status !== 0 || !commit || !ownRoot(tree, top)) return null
  return { branch: ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : '', commit }
}

// Por qué git no dice qué tiene un árbol, y qué hacer: lo dicen el retiro, `ops lines` y `ops line`. Borrarla sólo
// destraba si lo que tenía ya llegó: si no, `ops line` se niega a rearmarla.
const UNREADABLE = 'no es un árbol, o no tiene commits. Si lo que tenía ya llegó a la rama viva, borrá la carpeta y '
  + '`ops line` la vuelve a armar'

// Si la rama viva contiene `ref`. Sin rama viva no hay contra qué, y no llega.
const reachedLive = (source, ref, live = startPoint(source)) => Boolean(live)
  && git(source, 'merge-base', '--is-ancestor', ref, live).status === 0

// Lo mismo para un árbol cuya carpeta ya no está y que git sigue teniendo registrado, o `null` si no lo tiene. Borrar
// la carpeta no se lleva lo que el árbol tenía: su HEAD sigue en el registro, y ése es el que hay que mirar.
function registeredAt(source, tree) {
  const where = (dir) => path.join(real(path.dirname(dir)), path.basename(dir))
  const listed = git(source, 'worktree', 'list', '--porcelain')
  const entry = (listed.stdout || '').split('\n\n').map((block) => block.split('\n'))
    .find((lines) => lines[0].startsWith('worktree ') && where(lines[0].slice('worktree '.length)) === where(tree))
  if (!entry) return null
  const field = (name) => (entry.find((line) => line.startsWith(`${name} `)) || '').slice(name.length + 1)
  // Un árbol sin commits figura con `HEAD 0000…`: no hay nada que perder, y se dice con el commit vacío. `path` es
  // como git lo tiene escrito, que es como hay que nombrarlo para sacarlo del registro.
  const head = field('HEAD')
  return { branch: field('branch').replace(/^refs\/heads\//, ''), commit: /^0+$/.test(head) ? '' : head,
    path: entry[0].slice('worktree '.length) }
}

// Cómo llegó el id declarado, para nombrarlo en un error tal como se lo escribió.
const declaredAs = (id) => (C.fromFlag() ? `--runner-id ${shellWord(id)}` : `CAUCE_RUNNER=${shellWord(id)}`)

// La línea de la sesión que pregunta: la que dice `--line`, que tiene que estar declarada, y sin argumento la
// principal. `root` es el planning. Una línea pedida que no existe se dice: contestar como la principal le
// daría a esa sesión el trabajo de otra.
//
// `id` es la línea que va en el id del runner, y la de antes no lleva: su árbol ya le daba uno propio, y
// cambiárselo dejaría sin dueño los reclamos que tiene en vuelo.
function sessionLine(root, asked) {
  // Un id que ya trae una línea manda sobre `--line` (`runner()`, caso 429): pedida otra, la sesión leería y escribiría
  // el WIP y los reclamos de ésa sin enterarse, así que se dice. Sin `--line`, la sesión es la de esa línea, que es lo
  // que también lee `line-scope`: contestarle como la principal con el id de una línea mezclaba las dos.
  const declared = String(process.env.CAUCE_RUNNER || '').trim()
  const held = LT.lineOfRunner(declared)
  if (held && asked && held !== asked) {
    const own = LT.runnerOf(declared.slice(0, declared.lastIndexOf(`#${LT.BRANCH}`)), asked)
    const fix = C.fromFlag() ? `sacá la bandera, o pasá el de ${asked}: --runner-id ${shellWord(own)}`
      : `sacá la variable, o exportá el de ${asked}: export CAUCE_RUNNER=${shellWord(own)}`
    return { error: `${declaredAs(declared)} es el id de la línea ${held}, y pediste --line ${asked}: ${fix}` }
  }
  const line = asked || held
  if (line) {
    if (!NAME.test(line)) return { error: `--line ${line} no es un nombre de línea (minúsculas y guiones)` }
    if (!LT.declared(path.join(root, '..'))[line]) {
      // Si la trajo la variable y no `--line`, el arreglo es otro: la sesión tiene exportado el id de una línea vieja.
      if (!asked) {
        const fix = C.fromFlag() ? 'sacá la bandera, o pasá' : 'sacá la variable, o exportá'
        return { error: `${declaredAs(declared)} trae la línea ${line}, que no está declarada en `
          + `${LT.home(path.join(root, '..'))}: `
          + `${fix} el id de una línea que exista.` }
      }
      return { error: `la línea ${line} no está declarada en ${LT.home(path.join(root, '..'))}. Se arma con `
        + `\`ops line <ops-root> ${line} <repo>...\`` }
    }
    return { line, id: line, legacy: false }
  }
  const legacy = currentLine(root)
  return { line: legacy, id: '', legacy: Boolean(legacy) }
}

// Cómo se retoma un plan propio que quedó bajo otro id. Casi siempre es exportar ese id, salvo en dos casos, porque
// exportarlo no los reproduce. Un id de otra línea frena contra el `--line` de ésta, así que se retoma desde la sesión
// de esa línea. Uno sin marca, visto desde una línea nueva, es de antes del 429: `runner()` le vuelve a agregar la
// línea. La salida ahí es la migración del CHANGELOG de 0.114.0, con el plan movido al WIP que esta sesión va a leer, y
// sólo si esa sesión no tiene ya el de otra tarea, que moverlo pisaría; si el que tiene es el de ésta, ya se movió.
// Una línea de antes de 0.111.0 lleva ids sin marca a propósito, y ahí el `export` sirve. En la prosa el WIP se nombra
// como en el resto de `context`, relativo al planning; en los comandos, relativo a donde se corre, para pegarlos.
function resumeAdvice(claim, session, root) {
  const held = LT.lineOfRunner(claim.runner)
  if (held && held !== session.line) return ` — es de la línea ${held}: se retoma desde esa sesión, con --line ${held}`
  if (held || !session.line || session.legacy) {
    return ` — retomalo con \`export CAUCE_RUNNER=${shellWord(claim.runner)}\``
  }
  const here = (file) => path.relative(process.cwd(), path.join(root, file)) || '.'
  const release = `\`${C.releaseCommand(claim.runner, root, claim.slug)}\``
  if (session.moved) {
    return `, de antes de que el id llevara la línea, y su plan ya está en ${session.wipFile}: falta soltarla `
      + `con ${release} y tomarla con --line ${session.line}`
  }
  if (session.busy) {
    return `, de antes de que el id llevara la línea, y esta sesión ya tiene su plan en ${session.wipFile}: `
      + 'cerrá ése antes de migrar éste, que moverlo lo pisaría'
  }
  return `, de antes de que el id llevara la línea: soltala con ${release}, tomala con --line ${session.line}, y mové `
    + `el plan con \`mv ${shellWord(here(`wip/${claim.wip}`))} ${shellWord(here(session.wipFile))}\``
}

// El aviso de una sesión que corre en una línea de antes, que sigue andando hasta que se la migre.
const LEGACY = (line) => `la línea ${line} sale de la rama de este árbol, que es la disposición de antes de `
  + `0.111.0. Pasala a la nueva con \`ops lines migrate <ops-root> ${line} <repo>...\`: deja de andar en la 1.0.0.`

// De dónde sale la rama de una línea nueva (caso 395). Sin punto de partida, `git worktree add -b` toma el
// `HEAD`, y el checkout suele estar en una rama de trabajo: la línea nacía con commits ajenos sin mergear.
// Primero la rama por defecto de un remoto, en lo último que se bajó de ella; después `main` o `master`
// locales. Sin ninguna, '' y queda el `HEAD`, que es lo único que hay. Es también contra qué se cuenta lo
// que una línea lleva hecho.
function startPoint(repo) {
  const refs = (git(repo, 'for-each-ref', '--format=%(refname)%09%(symref:short)', 'refs/remotes/').stdout || '')
    .split('\n').map((one) => one.split('\t'))
  const remote = refs.find(([name, target]) => name.endsWith('/HEAD') && target)
  if (remote) return remote[1]
  return ['main', 'master'].find((one) => git(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${one}`)
    .status === 0) || ''
}

// La rama que nombra un punto de partida: `main` y `master` no llevan barra; lo que la lleva es `<remoto>/<rama>`.
const branchOf = (point) => (point.includes('/') ? point.slice(point.indexOf('/') + 1) : point)

// Los hitos que esta línea puede tomar. Lo que ya tiene en curso no se esconde aunque sea de otra: un filtro
// elige dónde buscar trabajo nuevo, y esconder el propio dejaría un reclamo que nadie retoma.
function scope(milestones, line, keep = new Set()) {
  const mine = (one) => (one.line || '') === line || one.tasks.some((task) => keep.has(task.slug))
  return { milestones: milestones.filter(mine), hidden: milestones.filter((one) => !mine(one)) }
}

// Lo que se le dice a quien pide trabajo de otra línea: dónde se toma.
function whereToTake(milestone) {
  return milestone.line
    ? `es de la línea ${milestone.line}: se toma con --line ${milestone.line} (/autobuild ${milestone.line})`
    : 'no es de ninguna línea: se toma sin --line, desde la sesión principal'
}

function lineErrors(milestones) {
  return milestones.filter((one) => one.line && !NAME.test(one.line))
    .map((one) => `${one.file}: line «${one.line}» no es un nombre de línea (minúsculas y guiones)`)
}

// Los árboles de trabajo de la instancia, con su rama. git lista primero el principal, y ese orden es lo que
// `status` toma como base para contar commits. Un árbol borrado a mano sigue listado y se deja afuera.
function worktrees(root) {
  const listed = git(root, 'worktree', 'list', '--porcelain')
  if (listed.status !== 0) return []
  const trees = []
  for (const entry of listed.stdout.split('\n')) {
    if (entry.startsWith('worktree ')) trees.push({ tree: entry.slice('worktree '.length), branch: '' })
    else if (entry.startsWith('branch refs/heads/') && trees.length) {
      trees[trees.length - 1].branch = entry.slice('branch refs/heads/'.length)
    }
  }
  // El árbol de tareas es un worktree más del repositorio de ops en sidecar, y no es una línea: listado, salía como
  // una sin planning y con miles de commits de distancia a la base.
  // Unos llamadores pasan la raíz de la instancia y otros su `planning/`.
  const tasks = V.treeOf(fs.existsSync(path.join(root, 'ops.config.json')) ? path.join(root, 'planning') : root)
  const skip = tasks ? real(tasks.dir) : ''
  return trees.filter((one) => fs.existsSync(one.tree) && real(one.tree) !== skip)
}

// Dónde está la instancia dentro de su repositorio, para encontrar el mismo planning en cada árbol.
function placement(root) {
  const top = git(root, 'rev-parse', '--show-toplevel')
  if (top.status !== 0) return null
  const here = fs.realpathSync(top.stdout.trim())
  return { here, relative: path.relative(here, fs.realpathSync(root)) }
}

// Los reclamos que viven en los otros worktrees de la instancia. Cada línea commitea los suyos en su rama, así
// que desde acá no se veían, y dos líneas reclamaban la misma tarea sin enterarse. Se leen en el disco de cada
// árbol, sin mudarlos de lugar: siguen siendo los archivos versionados de siempre.
function claimsElsewhere(root) {
  const where = placement(root)
  if (!where) return []
  return worktrees(root).filter(({ tree }) => fs.realpathSync(tree) !== where.here)
    .flatMap(({ tree }) => C.read(path.join(tree, where.relative)).map((one) => ({ ...one, tree })))
}

// El estado de cada línea, leído del disco de su árbol: qué cola ve, qué reclamó, qué tiene en vuelo y qué
// checkpoint la frena, más los commits que la separan de la base y lo que todavía no commiteó. Es lo que una
// persona miraba abriendo una carpeta por línea, y lo que un recorrido necesita para proponer un reparto
// entre líneas que existen. Un árbol sin planning —una rama que nunca lo trajo— sale con `planning: false`.
// Aparte, las líneas declaradas y sus solapes, que salen del planning de la instancia (`declaredStatus`).
function status(root) {
  const where = placement(root)
  if (!where) return null
  const trees = worktrees(root)
  const base = trees.length ? trees[0].branch : ''
  const ST = require('./state')
  const CK = require('./checkpoints')
  // Las líneas declaradas (caso 394) van aparte y sólo si hay: sin líneas la salida es la de siempre.
  const lines = declaredStatus(root, where.here)
  return {
    base,
    ...(lines.declared.length ? lines : {}),
    trees: trees.map(({ tree, branch }) => {
      const planning = path.join(tree, where.relative)
      const line = branch.startsWith(BRANCH) ? branch.slice(BRANCH.length) : ''
      // `base...rama` con `--left-right`: lo que sólo está en la base es lo que falta traer, lo que sólo está
      // en la rama es lo que falta llevar. Sin base —el principal suelto— no hay número, y cero no es «no sé».
      let [behind, ahead] = [null, null]
      if (base && branch === base) [behind, ahead] = [0, 0]
      else if (base && branch) {
        const counted = git(root, 'rev-list', '--left-right', '--count', `${base}...${branch}`)
        ;[behind, ahead] = counted.stdout.trim().split(/\s+/).map((n) => Number(n) || 0)
      }
      const dirty = (git(tree, 'status', '--porcelain').stdout || '').split('\n').filter(Boolean).length
      const entry = { tree, branch, line, current: fs.realpathSync(tree) === where.here, ahead, behind, dirty }
      if (!fs.existsSync(path.join(planning, 'BACKLOG.md'))) {
        return { ...entry, planning: false, milestones: [], claims: [], wips: [], checkpoints: [] }
      }
      const state = ST.snapshot(planning)
      return {
        ...entry,
        planning: true,
        milestones: scope(state.milestones, line).milestones
          .map((one) => ({ slug: one.slug, tasks: one.tasks.length })),
        claims: state.claims.map((one) => ({ slug: one.slug, runner: one.runner, started: one.started })),
        wips: state.wips.map((one) => ({ task: one.task, runner: one.runner, phase: one.phase })),
        checkpoints: CK.holding(planning, line).map((one) => one.file),
      }
    }),
  }
}

// Lo que separa a una rama de la línea de aquello de donde salió, en su repositorio.
function measure(source, from, branch) {
  if (!from) return { ahead: null, behind: null, files: [] }
  const counted = git(source, 'rev-list', '--left-right', '--count', `${from}...${branch}`)
  if (counted.status !== 0) return { ahead: null, behind: null, files: [] }
  const [behind, ahead] = counted.stdout.trim().split(/\s+/).map((n) => Number(n) || 0)
  const files = (git(source, 'diff', '--name-only', `${from}...${branch}`).stdout || '').split('\n').filter(Boolean)
  return { ahead, behind, files }
}

// El estado de cada línea declarada: sus árboles, cuánto llevan contra la rama viva de su repositorio, lo que
// tienen sin commitear, y su parte del planning —que es uno solo, el de la instancia—. Y el solape: dos líneas
// sobre el mismo repositorio no se pisan, pero lo que cambien las dos choca al mergear, y eso se ve antes
// comparando los archivos que tocó cada rama.
//
// Las líneas salen de su declaración y no de sus árboles: una que todavía no trabaja ningún repositorio (caso 421) no
// tiene ninguno, y partiendo de ellos desaparecía del panorama con toda su cola (caso 426). Fuera de sidecar no hay
// árboles que armar —`ops line` se niega—, y una línea ahí no tiene nada que mostrar.
function declaredStatus(root, instance) {
  const ops = path.join(root, '..')
  const names = LT.sessionOf(ops) ? Object.keys(LT.declared(ops)) : []
  if (!names.length) return { declared: [], overlaps: [] }
  const trees = LT.trees(ops)
  const ST = require('./state')
  const CK = require('./checkpoints')
  const P = require('./parser')
  const state = ST.snapshot(root)
  const byRepo = new Map()
  const declared = names.map((name) => {
    const repos = trees.filter((one) => one.line === name).map(({ repo, source, tree }) => {
      const branch = LT.branchOf(ops, name)
      const exists = fs.existsSync(tree)
      const at = exists ? treeAt(tree) : registeredAt(source, tree)
      // Se cuenta lo que tiene el árbol, no la rama que debería tener: con el árbol en otra, la de la línea no dice
      // nada de su trabajo, y el solape se quedaba sin sus archivos. Lo que la rama de la línea tenga sin mergear
      // también entra al solape: el árbol se fue de ella, pero eso va a llegar a la viva igual.
      const from = startPoint(source)
      const moved = measure(source, from, at && at.commit ? at.commit : branch)
      const files = at && at.commit && at.branch !== branch
        ? [...new Set([...moved.files, ...measure(source, from, branch).files])].sort() : moved.files
      byRepo.set(repo, [...(byRepo.get(repo) || []), { line: name, files }])
      const dirty = exists && at
        ? (git(tree, 'status', '--porcelain').stdout || '').split('\n').filter(Boolean).length : 0
      return {
        repo, tree, branch, head: at ? at.branch : branch, commit: at ? at.commit : '', live: from,
        // Sólo lo lee el listado de un árbol borrado: para uno en disco sería una llamada a git que nadie usa.
        reached: !exists && Boolean(at && (!at.commit || reachedLive(source, at.commit, from))), broken: exists && !at,
        exists,
        ahead: moved.ahead, behind: moved.behind, dirty,
      }
    })
    const own = scope(state.milestones, name).milestones
    const slugs = new Set(own.flatMap((one) => one.tasks.map((task) => task.slug)))
    const id = P.wipName(LT.runnerOf(instance, name))
    return {
      name, repos,
      milestones: own.map((one) => ({ slug: one.slug, tasks: one.tasks.length })),
      claims: state.claims.filter((one) => slugs.has(one.slug))
        .map((one) => ({ slug: one.slug, runner: one.runner, started: one.started })),
      wips: state.wips.filter((one) => one.runner === id)
        .map((one) => ({ task: one.task, runner: one.runner, phase: one.phase })),
      checkpoints: CK.holding(root, name).map((one) => one.file),
    }
  })
  const overlaps = [...byRepo].filter(([, all]) => all.length > 1).map(([repo, all]) => ({
    repo, lines: all.map((one) => one.line),
    files: [...new Set(all.flatMap((one) => one.files))]
      .filter((file) => all.filter((one) => one.files.includes(file)).length > 1).sort(),
  }))
  return { declared, overlaps }
}

// Qué significa cada archivo en conflicto al juntar dos líneas, y qué hacer con él. Las reglas son las que
// `delivery/teamwork.md` y el `.gitattributes` del molde ya dicen; acá sólo se aplican a una lista de rutas,
// para que quien junta no tenga que acordarse de leerlas. `relative` es dónde está el planning dentro del
// repositorio.
const CONFLICT_KINDS = [
  ['lecciones', ['LESSONS.md'], 'quedate con las filas de las dos tablas; el conflicto es correcto'],
  ['decision', ['BACKLOG.md', 'INBOX.md', 'RECURRING.md'],
    'dos líneas decidieron sobre lo mismo: leé los dos lados y elegí'],
  ['union', ['HUMAN_ACTIONS.md', 'done/human-actions.md'],
    'tendría que fusionar por unión: falta merge=union en el .gitattributes'],
]
const UNIT_DIRS = ['backlog/', 'done/', 'claims/', 'checkpoints/', 'inbox/', 'human/', 'roadmap/', 'wip/']
function classifyConflicts(relative, files) {
  const prefix = relative ? `${relative}/` : ''
  return files.map((file) => {
    const inside = file.startsWith(prefix) ? file.slice(prefix.length) : null
    const named = inside && CONFLICT_KINDS.find(([, names]) => names.includes(inside))
    if (named) return { file, kind: named[0], advice: named[2] }
    if (inside && UNIT_DIRS.some((dir) => inside.startsWith(dir))) {
      return { file, kind: 'unidad', advice: 'las dos líneas editaron la misma unidad: se resuelve leyendo las dos' }
    }
    return { file, kind: 'conflicto', advice: 'no es un archivo que el motor reparta: se resuelve a mano' }
  })
}

// Dos épicas con el mismo número y distinto archivo no chocan en git y `check` las rechaza después de juntar
// (caso 217). Se ven antes comparando los nombres de `roadmap/` de los dos lados.
function duplicateEpics(targetFiles, sourceFiles) {
  const numOf = (file) => (path.basename(file).match(/^epic-(\d{3})-/) || [])[1]
  const byNum = new Map()
  for (const file of [...new Set([...targetFiles, ...sourceFiles])]) {
    const num = numOf(file)
    if (num) byNum.set(num, [...(byNum.get(num) || []), file])
  }
  return [...byNum].filter(([, files]) => files.length > 1).map(([num, files]) => ({ num, files: files.sort() }))
}

// La tabla de acciones humanas es de todas las líneas: sin `merge=union`, dos que le agreguen una fila chocan
// al juntarse. El molde entrega la regla, pero un `.gitattributes` propio en la raíz del repositorio —una
// instancia embebida— la deja afuera sin que nada lo diga. Sólo se avisa donde hay líneas —sin ellas no hay
// dos ramas escribiendo la tabla— y donde la tabla tiene filas: los recorridos ya no la escriben (caso 351),
// así que vacía no la toca nadie y el aviso pedía editar un archivo por otro que no se usa.
function mergeWarnings(root, milestones, tableRows) {
  if (!tableRows || (!currentLine(root) && !milestones.some((one) => one.line))) return []
  const attribute = git(root, 'check-attr', 'merge', '--', 'HUMAN_ACTIONS.md')
  if (attribute.status !== 0 || /: merge: union\s*$/.test(attribute.stdout)) return []
  const prefix = git(root, 'rev-parse', '--show-prefix').stdout.trim()
  return [`HUMAN_ACTIONS.md no fusiona por unión, así que dos líneas que registren una fila van a chocar al `
    + `juntarse. Agregá al .gitattributes de la raíz del repositorio: ${prefix}HUMAN_ACTIONS.md merge=union`]
}

module.exports = {
  BRANCH, NAME, real, currentLine, treeAt, registeredAt, reachedLive, ownRoot, UNREADABLE, sessionLine, LEGACY,
  startPoint, branchOf, scope, whereToTake, lineErrors, worktrees, placement, claimsElsewhere, status, resumeAdvice,
  classifyConflicts, duplicateEpics, mergeWarnings,
}
