'use strict'

// En qué repositorio vive un servicio, y cuándo se movió por última vez una rama. Vive acá porque lo
// preguntan dos cosas que no se conocen entre sí —preparar un árbol de trabajo y juzgar si un reclamo
// sigue vivo— y la resolución tiene que ser la misma en las dos: escrita dos veces, una copia envejece
// y las dos respuestas dejan de coincidir sin que nada falle.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { textOf, TOO_LARGE } = require('./readable')
const O = require('./ownership')
const { gitIn: git } = require('./git')

// Los repositorios cuyo árbol contiene el servicio, resuelto como lo resuelve `check` para juzgar si
// existe. Devuelve la raíz git de cada uno, que no siempre es la raíz declarada: `workspaceRoots` puede
// apuntar a un subdirectorio.
//
// Devuelve una lista y no el primero porque con varias raíces la respuesta puede ser ambigua: un
// `service: .` existe en todas, y un `src` puede existir en dos. Elegir el primero da una respuesta
// plausible y equivocada —un árbol de trabajo en el repositorio que no era— sin que nada lo diga.
function declaredRoots(opsRoot) {
  let config = {}
  try {
    config = JSON.parse(fs.readFileSync(path.join(opsRoot, 'ops.config.json'), 'utf8'))
  } catch { return [] }
  return (Array.isArray(config.workspaceRoots) ? config.workspaceRoots : [])
    .filter((one) => one && one.path)
    .map((one) => ({ name: one.name, dir: path.resolve(opsRoot, one.path) }))
}

// Un servicio se nombra de dos formas y las dos están en uso: como ruta dentro de una raíz que contiene
// varios repositorios —raíz `..`, `service: api`—, o con el nombre de una raíz que ya es el repositorio
// —raíz `api → ../api`, `service: api`—. Mirando sólo la primera, la segunda buscaba `../api/api` y decía
// que el repositorio no existía (caso 254).
const holds = (root, service) => fs.existsSync(path.join(root.dir, service || '.'))
  || service === root.name || service === path.basename(root.dir)

// Dónde vive el servicio tal como lo declara la instancia, sin resolver enlaces: la carpeta dentro de la raíz
// si existe, o la raíz misma cuando el servicio se llama como ella. Lo necesita quien arma un árbol de
// trabajo, que tiene que quedar al lado de lo que la sesión ve y no al lado de a dónde apunta un enlace.
function serviceDirs(opsRoot, service) {
  return declaredRoots(opsRoot).filter((root) => holds(root, service)).map((root) => {
    const inner = path.join(root.dir, service || '.')
    return fs.existsSync(inner) && fs.statSync(inner).isDirectory() ? inner : root.dir
  })
}

function reposFor(opsRoot, service) {
  return declaredRoots(opsRoot)
    .filter((root) => holds(root, service))
    // El repositorio se pregunta desde donde vive el servicio y no desde la raíz: una raíz puede ser una
    // carpeta con un repositorio por servicio adentro, y ahí la raíz no es ninguno. Preguntando en la raíz,
    // esa forma contestaba que el repositorio no existía teniéndolo adentro (caso 263).
    .map((root) => {
      const inner = path.join(root.dir, service || '.')
      const from = fs.existsSync(inner) && fs.statSync(inner).isDirectory() ? inner : root.dir
      const top = git(from, 'rev-parse', '--show-toplevel')
      return top.status === 0 ? top.stdout.trim() : ''
    })
    .filter(Boolean)
    // Dos raíces del mismo repositorio son un solo repositorio: lo ambiguo es a cuál pertenece el
    // servicio, no cuántas rutas lo contienen.
    .filter((repo, index, all) => all.indexOf(repo) === index)
}

// El repositorio anidado que el de la instancia registra como enlace de git —lo que deja un `git add` que lo
// incluye— y que toca a una raíz declarada: es la raíz, está debajo de ella, o la contiene. En el árbol
// principal no se nota. Una línea de trabajo es un worktree, y un worktree no puebla ese enlace: la carpeta
// nace vacía, `ops line` no la enlaza porque ya existe, y quien pregunta de qué repositorio es recibe el de la
// instancia. Todo en verde (caso 352).
//
// Un submódulo declarado en `.gitmodules` queda afuera: ése sí se puebla, con `git submodule update`. Y las
// rutas se comparan resueltas, porque git contesta la real y la instancia puede nombrarse por un enlace.
function nestedRootWarnings(opsRoot) {
  const top = git(opsRoot, 'rev-parse', '--show-toplevel')
  if (top.status !== 0) return []
  const repo = fs.realpathSync(top.stdout.trim())
  const inside = (dir) => path.relative(repo, fs.existsSync(dir) ? fs.realpathSync(dir) : dir).split(path.sep).join('/')
  const declared = declaredRoots(opsRoot).map((root) => inside(root.dir))
  // La raíz que es el repositorio entero, o que lo contiene, tiene debajo a todos sus enlaces: es la de una
  // instancia embebida que declara `.` o `..`, y filtrada junto con las de afuera no avisaba nunca.
  const whole = declared.some((one) => one.split('/').every((part) => part === '' || part === '..'))
  const roots = declared.filter((one) => one && !one.startsWith('..'))
  if (!whole && !roots.length) return []
  // Con `-z` los nombres llegan enteros: un espacio en la ruta o en el nombre del submódulo no los parte.
  const clean = (one) => one.replace(/^\.\//, '').replace(/\/+$/, '')
  const modules = new Set((git(repo, 'config', '-z', '-f', '.gitmodules', '--get-regexp', '\\.path$').stdout || '')
    .split('\0').map((entry) => clean(entry.slice(entry.indexOf('\n') + 1))).filter(Boolean))
  const links = (git(repo, 'ls-files', '-s', '-z').stdout || '').split('\0')
    .filter((entry) => entry.startsWith('160000 ')).map((entry) => entry.slice(entry.indexOf('\t') + 1))
  const touches = (link) => whole || roots.some((root) => root === link || root.startsWith(`${link}/`)
    || link.startsWith(`${root}/`))
  return links.filter((link) => !modules.has(link) && touches(link))
    .map((link) => `workspaceRoots: ${link} es un repositorio que el de la instancia registra como enlace de `
      + 'git, así que en una línea de trabajo esa carpeta queda vacía. Desde la raíz del repositorio, sacalo del '
      + `índice —git rm --cached "${link}"— e ignoralo, o movelo afuera`)
}

// El repositorio del servicio cuando no hay duda. Sin ninguno o con varios devuelve vacío, y quien
// pregunta decide qué decir: para `check` es la degradación ya declarada —mirar sólo la fecha—, y para
// `worktree` es un error que tiene que nombrar los candidatos.
function repoOf(opsRoot, service) {
  const repos = reposFor(opsRoot, service)
  return repos.length === 1 ? repos[0] : ''
}

// La fecha del último commit **propio** de una rama, en AAAA-MM-DD, o vacío si no tiene ninguno. Vacío no
// es un error: una tarea recién tomada todavía no tiene rama, la rama recién creada no tiene commits, y
// un proyecto puede nombrar sus ramas de otra forma. Quien pregunta decide qué hacer con la ausencia.
//
// Lo que hay que excluir es el tronco. Una rama nueva hereda su historia entera, así que preguntar por su
// último commit a secas devuelve el del tronco y **toda rama parece haber avanzado el día que se creó** —
// que es justo lo contrario de lo que esta función existe para medir. El tronco es la rama en la que está
// el árbol principal: los worktrees se crean desde ahí y ahí se queda.
//
// `--end-of-options` es la segunda defensa de `taskBranch` (`planning/claims.js`): una rama `--output=<ruta>` no se lee
// como opción ni vacía un archivo desde el guard que corre `check` (caso 609).
function lastCommit(repo, branch) {
  if (!repo) return ''
  const head = git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')
  const trunk = head.status === 0 ? head.stdout.trim() : ''
  const args = trunk && trunk !== branch
    ? ['log', '-1', '--format=%cs', '--end-of-options', branch, `^${trunk}`, '--']
    : ['log', '-1', '--format=%cs', '--end-of-options', branch, '--']
  const shown = git(repo, ...args)
  return shown.status === 0 ? shown.stdout.trim() : ''
}

// La fecha del último commit de cada tarea tomada, por slug; la que no tiene ninguno no entra. Se busca por su trailer
// `Task:` en todos los refs, con el mismo filtro que commit-found de `autobuild` —texto fijo y valor exacto—: la rama
// de la tarea no tiene un nombre fijo (caso 609). Sin `--not`: el trailer ya es propio de la tarea, y el tronco de HEAD
// es a menudo la rama de la tarea. La rama por nombre se mira igual y gana la fecha mayor: un arreglo a mano sin
// trailer encima de un commit viejo con trailer también es avance, y la mayor no depende del orden de `git log`.
//
// Una sola pasada por repositorio y no una por reserva: `--all` recorre la historia entera, unos 300 ms sobre 100.000
// commits, y por reserva eso eran seis segundos más en cada `check` con veinte tomadas.
//
// `since` (AAAA-MM-DD) corta la búsqueda por trailer en ese día a las 00:00 UTC, con la hora explícita: una fecha sola,
// git la lee con la hora de ahora y deja afuera la mañana de ese día. Quien lo pasa pone el margen de zonas horarias.
// La rama no se corta: `log -1` ya para en el primer commit, y cortarla no se midió más barato.
function taskActivity(opsRoot, claims, branchOf, since = '') {
  const cut = since ? [`--since=${since}T00:00:00Z`] : []
  const byRepo = new Map()
  for (const claim of claims) {
    const repo = repoOf(opsRoot, claim.service)
    if (repo) byRepo.set(repo, [...(byRepo.get(repo) || []), { slug: claim.slug, branch: branchOf(claim) }])
  }
  const activity = new Map()
  for (const [repo, tasks] of byRepo) {
    const wanted = new Set(tasks.map(({ slug }) => slug))
    const shown = git(repo, 'log', '--all', ...cut, '-F', ...tasks.map(({ slug }) => `--grep=Task: ${slug}`),
      '--format=%cs %(trailers:key=Task,valueonly,separator=%x2C)')
    const found = (shown.status === 0 ? shown.stdout.split('\n') : []).flatMap((line) => {
      const [day, values = ''] = line.split(/ (.*)/)
      return values.split(',').map((value) => value.trim()).filter((value) => wanted.has(value))
        .map((slug) => [slug, day])
    })
    const named = tasks.map(({ slug, branch }) => [slug, lastCommit(repo, branch)])
    for (const [slug, day] of [...found, ...named]) {
      if (day > (activity.get(slug) || '')) activity.set(slug, day)
    }
  }
  return activity
}

// Cuánto del trabajo que entró al repositorio quedó registrado. Devuelve, por raíz, los commits que
// ninguna entrada de DONE nombra desde la fecha que se le pase.
//
// Existe porque el número no se podía tener: sacarlo pedía cruzar a mano los `commit:` de `planning/done`
// contra la historia de cada repositorio. Hecho así sobre una instancia real dio **312 commits y 75
// registrados**, y el desglose de los que faltaban no era trabajo suelto: 69 `feat` y 51 `fix` de 173
// (caso 082).
//
// Se cuenta desde la fecha que elige quien llama; por qué `check` usa la de la última tarea cerrada está
// en `coverageWarnings`.
//
// Los merges quedan afuera: no son trabajo, son la forma de integrarlo.
function unrecordedCommits(repo, since, recorded, skip = [], born = { at: 0, sha: '' }) {
  if (!repo || !since) return []
  // La fecha se compara acá y no con `--since`, y eso lo encontró una prueba: `--since` **poda la
  // caminata**, así que un commit con fecha vieja en la punta esconde todo lo que tiene detrás. Con un
  // historial reescrito o un `commit --date` la cuenta daba cero sobre un repositorio lleno.
  // Un commit que sólo toca el planning no es trabajo que el planning tenga que nombrar: es el planning. En
  // una instancia embebida vive en el mismo repositorio, y desde que el recorrido commitea su estado al
  // cerrar cada tarea, ese commit aparecía acá como trabajo sin registrar (caso 270).
  const skipped = [].concat(skip).filter(Boolean)
  const paths = skipped.length ? ['--', '.', ...skipped.map((one) => `:(exclude)${one}`)] : []
  const log = git(repo, 'log', '--no-merges', '--date=short', '--format=%h %ad %ct %s', ...paths)
  if (log.status !== 0) return []
  const known = new Set([...recorded].map((sha) => String(sha).slice(0, 7)))
  // El hash y la fecha se leen partiendo por espacios y no por columna: `%h` mide 7 por default y git lo
  // sube solo cuando el repositorio crece —en éste mide 8—, así que una posición fija leía un espacio en
  // vez de la fecha y ningún commit pasaba el filtro. El aviso quedaba mudo sin decirlo, que es la peor
  // forma de que una puerta falle (caso 169).
  return log.stdout.split('\n').map((line) => line.trim()).filter(Boolean)
    .map((line) => {
      const [sha, date, at, ...subject] = line.split(/\s+/)
      return { line: [sha, date, ...subject].join(' '), sha, date, at: Number(at) }
    })
    .filter((one) => one.date >= since && one.at >= born.at && !(born.sha && born.sha.startsWith(one.sha)))
    .filter((one) => !known.has(one.sha.slice(0, 7)))
    .map((one) => one.line)
}

const NAMED = 5

// Desde cuándo existe la instancia, en segundos: el commit que agregó su `ops.config.json`, o la fecha del archivo si
// todavía no se commiteó. La ventana del aviso es por día, y sin esto el commit anterior a instalar Cauce —el «initial»
// del mismo día— se contaba como trabajo sin registrar; salió en las dos corridas a ciegas.
// Devuelve también el commit que la instala, que tampoco es trabajo que DONE deba nombrar.
function bornAt(opsRoot) {
  const added = git(opsRoot, 'log', '--diff-filter=A', '--format=%ct %H', '--', 'ops.config.json')
  const first = added.status === 0 ? added.stdout.split('\n').filter(Boolean).pop() : ''
  if (first) return { at: Number(first.split(' ')[0]), sha: first.split(' ')[1] }
  try {
    const stat = fs.statSync(path.join(opsRoot, 'ops.config.json'))
    return { at: Math.floor((stat.birthtimeMs || stat.mtimeMs) / 1000), sha: '' }
  } catch { return { at: 0, sha: '' } }
}

// Lo que es de la instancia dentro de un repositorio: un commit que sólo toca eso es su propio estado, no trabajo que
// DONE tenga que nombrar (caso 270, que miraba sólo `planning/`). En sidecar dentro del repositorio es la carpeta
// entera; en embebido, lo que el molde trae y el registro, porque la instancia comparte la raíz con el producto.
function instancePaths(repo, opsRoot) {
  const relative = path.relative(repo, opsRoot)
  if (relative.startsWith('..') || path.isAbsolute(relative)) return []
  if (relative) return [relative]
  return [...O.TEMPLATE_PREFIXES, 'ops.config.json', '.cauce/', 'AGENTS.md']
}

// El aviso de `check` sobre `unrecordedCommits`, contado desde la última tarea cerrada. Avisa y no falla, por lo mismo
// que el resto de esta familia: es un hecho del pasado que no se arregla editando nada, y el único camino al verde
// sería escribir entradas de memoria.
//
// La ventana arranca en la entrada más reciente y no en la primera: contar toda la historia da una deuda
// que nunca baja y que se lee como decorado. Así el número vuelve a cero cada vez que se cierra una tarea,
// y lo que queda a la vista es la deriva de ahora. Comprobado sobre una instancia real: **0 desde la
// última tarea cerrada, 54 desde dos semanas antes** — el día que tuvo 64 commits y ninguna entrada.
//
// Y no dice cuántos *deberían* tener entrada, porque eso no se sabe desde acá: lo dice el desglose, y en
// la instancia medida 120 de 173 eran `feat` o `fix` (caso 082).
function coverageWarnings(opsRoot, done) {
  const dates = done.entries.map((entry) => entry.fecha).filter(Boolean).sort()
  const since = dates[dates.length - 1]
  if (!since) return []
  const recorded = new Set()
  for (const entry of done.entries) {
    for (const sha of String(entry.commit || '').matchAll(/\b[0-9a-f]{7,40}\b/g)) recorded.add(sha[0])
  }
  const warnings = []
  const born = bornAt(opsRoot)
  for (const repo of reposFor(opsRoot, '.')) {
    const unrecorded = unrecordedCommits(repo, since, recorded, instancePaths(repo, opsRoot), born)
    if (!unrecorded.length) continue
    // Cuáles, no sólo cuántos: sin el hash, salir del aviso era buscarlos a mano en `git log` (caso 504). Son los más
    // nuevos, sin su fecha: el aviso ya dice desde cuándo cuenta.
    const named = unrecorded.slice(0, NAMED).map((line) => line.replace(/^(\S+)\s+\S+\s*/, '$1 ').trim())
    const rest = unrecorded.length > NAMED ? `; y ${unrecorded.length - NAMED} más` : ''
    warnings.push(`${path.basename(repo)}: ${unrecorded.length} commit(s) desde ${since} que ninguna `
      + `entrada de DONE nombra, así que ese trabajo no está en planning/ (OPS-001): ${named.join('; ')}${rest}`)
  }
  return warnings
}

// La fila de `HUMAN_ACTIONS.md` que figura resuelta sin que ningún commit la haya tocado. Ready la rechaza
// —una decisión que nadie dejó escrita es una aprobación autoservida— y `check` no la miraba, así que el
// defecto se descubría en la fase 4 de un recorrido: 1,21 M de tokens en tres paradas, con la puerta en
// verde las tres veces (caso 121).
//
// Se pregunta si **esa** fila, con ese estado, está en el archivo de `HEAD`, línea por línea, y no por la
// palabra `resuelta`. Una que pasó a resuelta sólo en el árbol de trabajo no está ahí.
//
// No se pregunta con el pickaxe, que era la primera forma: `git log -S` busca con una tabla de saltos de
// un byte (`kwset.c`), que con una aguja de más de 256 bytes se desborda y salta por encima de una fila que
// sí está en el commit. Una fila resuelta de verdad es justo la larga, porque lleva la decisión adentro
// (caso 204).
//
// `clean` es la limpieza que ya sufrieron las filas: el parser las lee sin comentarios, así que el archivo
// commiteado tiene que pasar por la misma o una fila con un `<!-- -->` adentro no coincide con su línea.
//
// Sin repositorio, o con el archivo todavía sin commitear, no dice nada: no hay historia contra la cual
// preguntar y el aviso sería inventado. Degrada como el 086 con las migraciones — antes callar de más que
// avisar de más, porque un aviso que salta siempre se termina apagando.
function unrecordedHumanActions(opsRoot, rows, clean) {
  const file = path.join(opsRoot, 'planning', 'HUMAN_ACTIONS.md')
  const top = git(path.dirname(file), 'rev-parse', '--show-toplevel')
  if (top.status !== 0) return []
  const repo = top.stdout.trim()
  const relative = path.relative(repo, file).split(path.sep).join('/')
  const committed = git(repo, 'show', `HEAD:${relative}`)
  if (committed.status !== 0) return []
  const lines = new Set(clean(committed.stdout).split('\n'))
  return rows.filter((row) => row.resolved && !lines.has(row.raw))
    .map((row) => `HUMAN_ACTIONS.md: ${row.task} figura resuelta y ningún commit la registró`)
}

// Qué archivos tocó un commit, buscado en todos los repositorios declarados: una entrada de DONE nombra
// el sha y no el repositorio. Devuelve null si ninguno lo conoce, y quien pregunta decide qué significa.
// `--root` es para que el primer commit de un repositorio también liste lo suyo.
function commitFiles(opsRoot) {
  const repos = reposFor(opsRoot, '.')
  return (sha) => {
    for (const repo of repos) {
      const shown = git(repo, 'diff-tree', '--no-commit-id', '--name-only', '-r', '--root', sha)
      if (shown.status === 0) return shown.stdout.split('\n').map((line) => line.trim()).filter(Boolean)
    }
    return null
  }
}

// Si cada commit citado existe (caso 243): un runner cerró una tarea con un hash fabricado, y el formato lo dejaba
// pasar. Cada ítem trae el sha y, si la traza lo nombra, su repositorio —`(backend-auth@rama)`—, que se busca
// dentro de las raíces: una raíz puede ser una carpeta con varios repositorios, y ahí la raíz no es ninguno.
// Sin nombre, se busca en las raíces que son repositorios. Devuelve, en orden, `found`, `missing` o
// `unchecked` —el repositorio no está en esta máquina, o no hay dónde buscar—: no poder mirar no es lo mismo
// que no encontrar.
//
// Una llamada por repositorio con todos sus shas, porque `check` corre seguido: `rev-list` con cada uno pelado
// a commit sale con 0 sólo si todos lo son, que es el caso de siempre. Si alguno no lo es, recién ahí se
// pregunta de a uno. Un sha abreviado sirve, y un blob no cuenta como commit.
//
// Los shas van como argumentos y no por stdin. Dentro del sandbox de Codex un hijo de Node que recibe `input`
// no termina nunca —ni `cat`—, así que `check` se colgaba sin salida al cerrar cada tarea (caso 283).
const isCommit = (repo, sha) => {
  const shown = spawnSync('git', ['-C', repo, 'cat-file', '-t', sha], { encoding: 'utf8' })
  return shown.status === 0 && shown.stdout.trim() === 'commit'
}
// Bien por debajo del largo máximo de una línea de comandos, con shas completos.
const SHAS_PER_CALL = 400
function commitsAmong(repo, shas) {
  const found = new Set()
  for (let start = 0; start < shas.length; start += SHAS_PER_CALL) {
    const batch = shas.slice(start, start + SHAS_PER_CALL)
    // `--ignore-missing` saltea el que no existe en vez de fallar la tanda entera, y lo que no es un commit
    // no sale. Sin eso, un solo sha ausente mandaba a preguntar de a uno: con una carpeta de repositorios
    // por raíz casi todos faltan en casi todos, y eran un proceso por sha y por repositorio.
    const all = spawnSync('git', ['-C', repo, 'rev-list', '--no-walk', '--ignore-missing',
      ...batch.map((sha) => `${sha}^{commit}`)], { encoding: 'utf8' })
    const listed = (all.stdout || '').split('\n').filter(Boolean)
    for (const sha of batch) {
      if (all.status === 0 ? listed.some((full) => full.startsWith(sha)) : isCommit(repo, sha)) found.add(sha)
    }
  }
  return found
}

// En qué repositorios buscar cada commit citado: el que la traza nombra, o las raíces que ya son uno.
// El repositorio de la propia instancia y los nombres por los que se lo cita. En sidecar vive al lado de las
// raíces de código y no es una de ellas, así que el commit de una tarea de planning o de documentos —que es
// ahí donde se commitea— no se encontraba en ningún lado, y el aviso no tenía cómo apagarse (caso 356). No
// entra en `declaredRoots` a propósito: de ahí cuelgan la puerta y el límite de escritura. El segundo nombre
// es el del árbol principal, porque en una línea de trabajo la carpeta se llama distinto.
function instanceRepo(opsRoot) {
  const top = git(opsRoot, 'rev-parse', '--show-toplevel')
  if (top.status !== 0) return null
  const common = git(opsRoot, 'rev-parse', '--path-format=absolute', '--git-common-dir').stdout.trim()
  const dir = top.stdout.trim()
  return { dir, names: [path.basename(dir), path.basename(path.dirname(common))] }
}

// Cuántos repositorios se miran dentro de una raíz contenedora: una carpeta con más no es de servicios.
const HELD = 60

function commitPlaces(opsRoot, items) {
  const roots = declaredRoots(opsRoot)
  const own = instanceRepo(opsRoot)
  const named = new Map()
  // El nombre es una carpeta dentro de una raíz o el de una raíz que ya es el repositorio: las dos formas
  // de `holds`, y por lo mismo (caso 254).
  //
  // Y si no es ninguna de las dos, se prueba como servicio: en una instancia embebida un servicio es una
  // carpeta del repositorio, y el recorrido cita el commit con ese nombre —`(src@rama)`—. Sin esto el commit
  // quedaba «sin comprobar» en cada tarea cerrada, con el repositorio a la vista (caso 362).
  // Sólo si la carpeta trae archivos de ese repositorio. Una que existe y no trae ninguno —vacía, o un
  // enlace de git a otro repositorio que no está poblado— es el lugar de otro: buscar ahí su commit lo
  // daría por inexistente, cuando lo que pasa es que no hay dónde mirar.
  const serviceRepo = (name) => {
    const repo = repoOf(opsRoot, name)
    const dir = repo && serviceDirs(opsRoot, name).find((one) => fs.existsSync(one))
    if (!dir) return ''
    const inside = path.relative(repo, fs.realpathSync(dir))
    const tracked = (git(repo, 'ls-files', '-s', '--', inside || '.').stdout || '').split('\n')[0]
    return tracked && !tracked.startsWith('160000 ') ? repo : ''
  }
  const repoOfName = (name) => {
    if (!named.has(name)) {
      named.set(name, roots
        .map((root) => (name === root.name || name === path.basename(root.dir) ? root.dir : path.join(root.dir, name)))
        // Contra la ruta real: en la carpeta de una línea el repositorio es un enlace al original, y git
        // contesta con la ruta de verdad. Comparando contra el enlace, el commit quedaba «sin comprobar» con
        // el repositorio a la vista (caso 273).
        .find((dir) => fs.existsSync(dir)
          && git(dir, 'rev-parse', '--show-toplevel').stdout.trim() === fs.realpathSync(dir))
        || (own && own.names.includes(name) ? own.dir : '') || serviceRepo(name))
    }
    return named.get(name)
  }
  // Una raíz que es la carpeta que contiene a los repositorios no es ninguno, y antes una cita sin nombre no
  // tenía ahí dónde buscarse. Se miran los que cuelgan directo de ella, que es la forma que esa disposición
  // tiene. Los de más adentro no, y por eso con una carpeta de por medio no encontrar el commit no dice que
  // no exista: queda «sin comprobar», no «inexistente».
  const loose = roots.filter((root) => fs.existsSync(root.dir)
    && git(root.dir, 'rev-parse', '--show-toplevel').status !== 0)
  const held = loose.flatMap((root) => {
    try {
      return fs.readdirSync(root.dir, { withFileTypes: true })
        .filter((one) => one.isDirectory() || one.isSymbolicLink())
        .map((one) => path.join(root.dir, one.name)).filter((dir) => fs.existsSync(path.join(dir, '.git')))
        .slice(0, HELD)
    } catch { return [] }
  })
  const plain = [...new Set([...reposFor(opsRoot, '.'), ...held, ...(own ? [own.dir] : [])])]
  const places = items.map((item) => (item.repo ? [repoOfName(item.repo)].filter(Boolean) : plain))
  places.partial = loose.length > 0
  return places
}

function commitStatus(opsRoot, items) {
  const where = commitPlaces(opsRoot, items)
  const known = new Map()
  for (const repo of [...new Set(where.flat())]) {
    const asked = [...new Set(items.filter((_, index) => where[index].includes(repo)).map((item) => item.sha))]
    for (const sha of commitsAmong(repo, asked)) known.set(`${repo}\0${sha}`, true)
  }
  return items.map((item, index) => {
    if (!where[index].length) return 'unchecked'
    if (where[index].some((repo) => known.has(`${repo}\0${item.sha}`))) return 'found'
    return !item.repo && where.partial ? 'unchecked' : 'missing'
  })
}

// El árbol de cada commit citado que algún repositorio conoce, para quien necesita leer lo que el disco no
// tiene (caso 353). `tree` son las rutas como se verían en disco, `read` trae el contenido de ese commit, y
// `scan` son los archivos que el commit tocó: ahí se busca lo que una traza no ubica en ningún archivo. Buscar
// en el árbol entero era un `git show` por archivo del repositorio, y encontraba la palabra en cualquier lado.
//
// Del árbol queda afuera lo mismo que del disco: `skip` —el `planning/` de la instancia, que viaja en el
// commit cuando vive en el repositorio del producto, y ahí la entrada se encontraba a sí misma (caso 316)—,
// `node_modules` y lo que empieza con punto. `skip` se compara contra la ruta real del repositorio, que puede
// haberse nombrado por un enlace.
//
// De un merge, lo tocado es lo que trajo respecto de su primer padre: `diff-tree` a secas no lista nada. Y
// `scan` tiene tope, porque es un `git show` por archivo: un commit que toca más que eso no es el de una tarea.
const BIG = { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
const SCANNED = 500
const hidden = (file) => file.split('/').some((part) => part === 'node_modules' || part.startsWith('.'))
// El repositorio donde está cada commit, o '' si no aparece en ninguno de los que puede nombrar.
function commitRepos(opsRoot, items) {
  const where = commitPlaces(opsRoot, items)
  return items.map((item, index) => where[index].find((one) => isCommit(one, `${item.sha}^{commit}`)) || '')
}

function commitSources(opsRoot, items, skip = [], stats = {}) {
  const where = commitPlaces(opsRoot, items)
  stats.skipped = stats.skipped || { binary: 0, large: 0 }
  return items.flatMap((item, index) => {
    const repo = where[index].find((one) => isCommit(one, `${item.sha}^{commit}`))
    if (!repo) return []
    const slashed = (dir) => `${dir.split(path.sep).join('/')}/`
    const prefix = slashed(repo)
    const truly = slashed(fs.realpathSync(repo))
    const kept = (file) => !hidden(file) && !skip.some((dir) => `${truly}${file}`.startsWith(slashed(dir)))
    const list = (...args) => (spawnSync('git', ['-C', repo, ...args], BIG).stdout || '').split('\0')
      .filter(Boolean).filter(kept).map((one) => prefix + one)
    const merge = (git(repo, 'rev-list', '--parents', '-n', '1', item.sha).stdout || '').trim().split(/\s+/).length > 2
    const touched = merge ? list('diff', '--name-only', '-z', `${item.sha}^1`, item.sha)
      : list('diff-tree', '--no-commit-id', '--name-only', '-r', '--root', '-z', item.sha)
    // Un solo pedido por archivo, con el tope de lo que se lee puesto en lo que se acepta recibir: lo que lo
    // pasa se corta ahí y cuenta como enorme. Preguntar antes el tamaño eran dos procesos por archivo, y
    // pedirlos todos con el listado —`ls-tree -l`— hace resolver cada blob del commit: 0,30 s contra 0,01 s
    // en un repositorio de 3.126 archivos, por cada commit citado.
    const texts = new Map()
    const read = (file) => {
      if (!texts.has(file)) {
        const shown = spawnSync('git', ['-C', repo, 'show', `${item.sha}:${file.slice(prefix.length)}`],
          { maxBuffer: TOO_LARGE })
        const cut = shown.error && shown.error.code === 'ENOBUFS'
        if (cut) stats.skipped.large += 1
        texts.set(file, !cut && shown.status === 0 ? textOf(shown.stdout, stats.skipped) : '')
      }
      return texts.get(file)
    }
    return [{ sha: item.sha, read, tree: list('ls-tree', '-r', '--name-only', '-z', item.sha),
      scan: touched.slice(0, SCANNED) }]
  })
}

module.exports = {
  declaredRoots,
  serviceDirs, reposFor, repoOf, lastCommit, taskActivity, coverageWarnings, unrecordedHumanActions, commitFiles,
  commitStatus,
  nestedRootWarnings, commitSources, commitRepos,
}
