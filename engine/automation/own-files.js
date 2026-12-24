'use strict'

// Lo propio de la empresa en la carpeta del runner, con fuente en la instancia (caso 673). En una sidecar al lado
// de los repos esa carpeta no es un repositorio: un skill, un subagente o un párrafo escrito ahí se perdía al
// reinstalar y no llegaba a la máquina de nadie más. La fuente vive en `workspace/` de la instancia y `install` copia
// su árbol a la misma ruta relativa, salvo:
// - el archivo de instrucciones del runner, cuya fuente va al final del entregado, entre marcas que el estado de
//   entrega descuenta;
// - lo que se llama como algo que entrega Cauce, que no se copia;
// - lo que cae dentro de la instancia o de un repositorio de producto, que ya tienen su propia fuente;
// - lo que ya estaba ahí, o alguien editó después de copiarlo, que no se pisa.
// Lo copiado se anota en `.cauce/own-files.json` de esa carpeta, con los runners que lo usan: es de la máquina, como
// las copias, y el árbol es uno solo para todos, así que se retira cuando se queda sin fuente o sin runners.
//
// Sólo corre donde git no versiona la carpeta del runner: dentro de un repo, la copia sería una segunda fuente.

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const F = require('../core/files')
const M = require('../core/manifest')
const catalog = require('../agents/catalog')
const { runnerManifest, RUNNER_NAMES } = require('./runners')

const SOURCE = 'workspace'
const RECORD = path.join('.cauce', 'own-files.json')
const start = (rel) => `<!-- cauce:propio inicio — se edita en ${SOURCE}/${rel}, no acá -->`
const END = '<!-- cauce:propio fin -->'

// El texto sin la sección propia: el estado de entrega lo mide así, para que agregarla no vuelva ajeno el archivo.
function withoutOwn(text) {
  const from = text.indexOf('<!-- cauce:propio inicio')
  const until = from === -1 ? -1 : text.indexOf(END, from)
  if (until === -1) return text
  const after = text.slice(until + END.length).replace(/^\n/, '')
  return `${text.slice(0, from).replace(/\n+$/, '\n')}${after}`
}

// La sección tal como está escrita, marcas incluidas, o vacío.
function rawSection(text) {
  const from = text.indexOf('<!-- cauce:propio inicio')
  const until = from === -1 ? -1 : text.indexOf(END, from)
  return until === -1 ? '' : text.slice(from, until + END.length)
}
const hasOwn = (target) => fs.existsSync(target) && Boolean(rawSection(fs.readFileSync(target, 'utf8')))

// El texto nuevo de Cauce con la sección que ya tenía el archivo: reescribirlo entero se llevaba una edición de allá.
function keepOwn(target, text) {
  const section = fs.existsSync(target) ? rawSection(fs.readFileSync(target, 'utf8')) : ''
  return section ? `${text.trimEnd()}\n\n${section}\n` : text
}

const ownSection = (text, rel) => {
  const from = text.indexOf(start(rel))
  const until = from === -1 ? -1 : text.indexOf(END, from)
  return until === -1 ? null : text.slice(from + start(rel).length, until).trim()
}

// Si git versiona la carpeta: está en un árbol de trabajo y no la ignora. El entorno se limpia por lo mismo que en
// `inRepository` de `engine/secrets/index.js`.
function versioned(dir) {
  const env = { ...process.env }
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  const git = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8', env })
  const inside = git(['rev-parse', '--is-inside-work-tree'])
  return inside.status === 0 && inside.stdout.trim() === 'true' && git(['check-ignore', '-q', '.']).status !== 0
}

function sources(root) {
  const base = path.join(root, SOURCE)
  if (!fs.existsSync(base)) return []
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) return []
    return entry.isDirectory() ? walk(full) : [path.relative(base, full).split(path.sep).join('/')]
  })
  return walk(base).sort()
}

// Lo que escribe Cauce en la carpeta de cualquier runner, y no sólo en la de éste: un `GEMINI.md` copiado al
// instalar Claude chocaría con el que entrega Gemini. Los workflows propios también: tienen su fuente en `workflows/`.
function reserved(root) {
  const instructions = new Map()
  const taken = new Set([RECORD.split(path.sep).join('/')])
  const skills = []
  const ownWorkflows = fs.existsSync(path.join(root, 'workflows')) ? fs.readdirSync(path.join(root, 'workflows')) : []
  for (const name of RUNNER_NAMES) {
    const runner = runnerManifest(root, name)
    for (const one of runner.instructions || []) instructions.set(one.target, name)
    const artifacts = (runner.artifacts || []).map((item) => item.target)
    for (const one of [runner.config && runner.config.target, runner.subfolderConfig,
      runner.sandbox && runner.sandbox.target, ...artifacts]) {
      if (one) taken.add(one)
    }
    const flows = artifacts.find((one) => /(^|\/)workflows\//.test(one))
    for (const file of flows ? ownWorkflows : []) taken.add(`${path.posix.dirname(flows)}/${file}`)
    if (runner.roleSkills) skills.push(runner.roleSkills.replace(/\/$/, ''))
  }
  const slugs = catalog.list(root).map((role) => role.slug)
  const isRole = (rel) => skills.some((dir) => slugs.some((slug) => rel.startsWith(`${dir}/${slug}/`)))
  return { instructions, isCauce: (rel) => taken.has(rel) || isRole(rel) }
}

// Por qué un destino no se puede escribir, o vacío. Dentro de la instancia o de un repo de producto el archivo ya
// tiene fuente, y copiarlo ahí lo volvería borrable al retirarlo.
function blocked(root, install, rel) {
  const target = path.join(install, rel)
  if (!path.relative(root, target).startsWith('..')) return 'cae dentro de la instancia'
  let dir = path.dirname(target)
  while (dir !== install && !fs.existsSync(dir)) dir = path.dirname(dir)
  if (dir !== install && versioned(dir)) return 'cae dentro de un repositorio'
  try { F.assertNoSymlinkPath(install, target) } catch { return 'tiene un enlace simbólico en el camino' }
  return ''
}

const readRecord = (install) => {
  try { return JSON.parse(fs.readFileSync(path.join(install, RECORD), 'utf8')) || {} } catch { return {} }
}
function writeRecord(install, record) {
  if (Object.keys(record).length) F.atomicWriteJson(path.join(install, RECORD), record)
  else F.removeFile(path.join(install, RECORD), install)
}

const isActive = (root, paths) => paths.install !== path.resolve(root) && !versioned(paths.install)
const skipReason = (root, paths) => (paths.install === path.resolve(root)
  ? `${SOURCE}/ no se copia: la carpeta del runner es la instancia, y lo propio se versiona ahí`
  : `${SOURCE}/ no se copia: ${paths.install} ya lo versiona git, y lo propio va ahí`)
const read = (file) => fs.readFileSync(file, 'utf8')
const using = (entry, name) => [...new Set([...((entry && entry.runners) || []), name])].sort()

function placeInstruction(target, rel, text) {
  const body = withoutOwn(fs.existsSync(target) ? read(target) : '').trimEnd()
  const section = `${start(rel)}\n\n${text.trim()}\n\n${END}\n`
  F.atomicWrite(target, body ? `${body}\n\n${section}` : section)
}

// El hash que se compara: el del archivo, o el de la sección propia en el de instrucciones. Vacío si no está.
const want = (source, instruction) => M.digestText(instruction ? source.trim() : source)
function liveDigest(target, rel, instruction) {
  if (!fs.existsSync(target)) return ''
  if (!instruction) return M.digest(target)
  const section = ownSection(read(target), rel)
  return section === null ? '' : M.digestText(section)
}

// Si el texto de la fuente ya está en el archivo fuera de las marcas, en líneas enteras (caso 761): una sidecar que lo
// copiaba con un script propio lo tendría dos veces. Sólo se avisa; lo de afuera lo escribió alguien y no se toca. Se
// compara sin lo que una copia a mano cambia sin querer: el BOM, los espacios finales y las líneas en blanco del borde.
const asLines = (text) => `\n${text.replace(/^\uFEFF/, '').split(/\r?\n/).map((line) => line.trimEnd()).join('\n')
  .replace(/^\n+|\n+$/g, '')}\n`
const outside = (target, source) => Boolean(source.trim()) && fs.existsSync(target)
  && asLines(withoutOwn(read(target))).includes(asLines(source))

function install(root, name, paths, runner, output) {
  const files = sources(root)
  const record = readRecord(paths.install)
  if (!files.length && !Object.keys(record).length) return
  if (!isActive(root, paths)) {
    if (files.length) output.log(`  ${name}: ${skipReason(root, paths)}`)
    return
  }
  const { instructions, isCauce } = reserved(root)
  const own = new Set((runner.instructions || []).map((one) => one.target))
  for (const rel of files) {
    const source = read(path.join(root, SOURCE, rel))
    const target = path.join(paths.install, rel)
    const entry = record[rel]
    const instruction = instructions.has(rel)
    if (instruction && !own.has(rel)) continue
    const why = instruction ? ''
      : isCauce(rel) ? 'se llama como algo que entrega Cauce' : blocked(root, paths.install, rel)
    if (why) {
      output.log(`✗ ${name}: ${SOURCE}/${rel} ${why} y no se copió`)
      delete record[rel] // se olvida sin borrarlo: lo que hay ahí ya tiene otra fuente
      continue
    }
    const wanted = want(source, instruction)
    const live = liveDigest(target, rel, instruction)
    if (instruction && !live && outside(target, source)) {
      output.log(`✗ ${name}: el texto de ${SOURCE}/${rel} ya está en ${target} sin marcas y no se agregó: borralo de `
        + 'ahí para que lo mantenga Cauce')
      continue
    }
    const what = instruction ? `la sección propia de ${rel}` : rel
    if (live && live !== wanted && (!entry || live !== entry.digest)) {
      output.log(entry
        ? `✗ ${name}: ${what} se editó en ${paths.install} y no se pisó: llevá el cambio a ${SOURCE}/${rel}, `
          + 'o borralo ahí para recibir la fuente'
        : `✗ ${name}: ${what} ya estaba en ${paths.install} y no se pisó: borralo ahí para recibir ${SOURCE}/${rel}`)
      if (entry) record[rel] = { ...entry, runners: using(entry, name) }
      continue
    }
    // Lo que ya estaba, igual a la fuente, no se anota: anotado, retirarlo borraría un archivo que nadie copió.
    if (live === wanted && !entry) continue
    if (live !== wanted && instruction) {
      placeInstruction(target, rel, source)
      output.log(`✓ ${name}: ${SOURCE}/${rel} quedó al final de ${rel}`)
    } else if (live !== wanted) {
      F.atomicWrite(target, source)
      output.log(`✓ ${name}: propio ${SOURCE}/${rel} → ${rel}`)
    }
    record[rel] = instruction ? { digest: wanted, runners: [name], instruction }
      : { digest: wanted, runners: using(entry, name) }
  }
  for (const rel of Object.keys(record).filter((one) => !files.includes(one))) {
    retire(name, paths, rel, record[rel], `ya no tiene fuente en ${SOURCE}/`, output)
    delete record[rel]
  }
  writeRecord(paths.install, record)
}

// Lo copiado se retira si sigue como se copió; editado en vivo, se conserva y se dice.
function retire(name, paths, rel, entry, reason, output) {
  const target = path.join(paths.install, rel)
  if (!fs.existsSync(target)) return
  const text = read(target)
  const section = ownSection(text, rel)
  if (section === null && entry.instruction) return // sin sección no hay nada propio que retirar
  if (section !== null && M.digestText(section) === entry.digest) {
    F.atomicWrite(target, withoutOwn(text))
    output.log(`✓ ${name}: ${rel} sin la sección de ${SOURCE}/${rel}: ${reason}`)
  } else if (section === null && M.digest(target) === entry.digest) {
    F.removeFile(target, paths.install)
    output.log(`✓ ${name}: retirado ${rel}: ${reason}`)
  } else output.log(`= ${name}: conservado ${rel}, que se editó en vivo, aunque ${reason}`)
}

// Al desinstalar un runner, se retira sólo lo que ningún otro instalado sigue usando.
function remove(paths, name, output) {
  const record = readRecord(paths.install)
  if (!Object.keys(record).length) return // sin nada copiado no se toca la carpeta: ni un `.cauce/` vacío
  for (const [rel, entry] of Object.entries(record).filter(([, one]) => (one.runners || []).includes(name))) {
    const runners = entry.runners.filter((one) => one !== name)
    if (runners.length) record[rel] = { ...entry, runners }
    else {
      retire(name, paths, rel, entry, 'ningún runner instalado lo usa', output)
      delete record[rel]
    }
  }
  writeRecord(paths.install, record)
}

// Lo que no va a llegar: una copia que falta, que quedó atrás de su fuente o que se editó ahí.
function warnings(root, paths, runner) {
  const files = sources(root)
  if (!files.length) return []
  if (!isActive(root, paths)) return [skipReason(root, paths)]
  const { instructions, isCauce } = reserved(root)
  const own = new Set((runner.instructions || []).map((one) => one.target))
  const record = readRecord(paths.install)
  const found = []
  const copied = (one) => !isCauce(one) && !blocked(root, paths.install, one)
  for (const rel of files.filter((one) => (instructions.has(one) ? own.has(one) : copied(one)))) {
    const instruction = instructions.has(rel)
    const wanted = want(read(path.join(root, SOURCE, rel)), instruction)
    const live = liveDigest(path.join(paths.install, rel), rel, instruction)
    const what = instruction && fs.existsSync(path.join(paths.install, rel)) ? `la sección propia de ${rel}` : rel
    if (instruction && outside(path.join(paths.install, rel), read(path.join(root, SOURCE, rel)))) {
      found.push(`${SOURCE}/${rel} ya está en ${rel} sin marcas: borralo de ahí para que lo mantenga Cauce`)
    } else if (!live) found.push(`falta ${what}, con fuente en ${SOURCE}/${rel}; reinstalá el adaptador`)
    else if (live !== wanted && record[rel] && live === record[rel].digest) {
      found.push(`${rel} quedó atrás de ${SOURCE}/${rel}; reinstalá el adaptador para recibirla`)
    } else if (live !== wanted) {
      found.push(`${rel} se apartó de ${SOURCE}/${rel} y reinstalar no lo pisa: llevá el cambio a la fuente, `
        + 'o borralo ahí para recibirla')
    }
  }
  return found
}

module.exports = { install, remove, warnings, withoutOwn, keepOwn, hasOwn }
