'use strict'

// `template/planning/OPERATING.md` (casos 578 y 580). Los subcomandos de `ops` que cita ya los contrasta
// `ops-commands.test.js`; acá, lo demás que nombra y puede quedar viejo sin que nada falle.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tempRoot } = require('../support/environment')

const ROOT = path.join(__dirname, '..', '..')
const doc = fs.readFileSync(path.join(ROOT, 'template', 'planning', 'OPERATING.md'), 'utf8')
const section = (title) => doc.split(`\n## ${title}\n`)[1].split('\n## ')[0]

// Lo inverso —que cada límite decidido esté acá— no tiene puerta: saber qué cierre decide un límite que una instancia
// choca pide leerlo, y una lista a mano de esos casos sería otra lista que alguien tiene que acordarse de ampliar.
test('cada límite de «Lo que Cauce no cubre» nombra el caso que lo decidió, y ese caso está cerrado', () => {
  const entries = section('Lo que Cauce no cubre').split('\n- ').slice(1)
  assert.ok(entries.length, 'la sección no tiene entradas')
  const cases = fs.readdirSync(path.join(ROOT, 'docs', 'issues'))
  for (const entry of entries) {
    // «(caso 393)» o «(casos 187, 192 y 193)»: una entrada puede juntar las decisiones de varios casos.
    const group = (entry.match(/\(casos?\s+([\d,\sy]+)\)/) || [])[1]
    assert.ok(group, `sin caso: ${entry.slice(0, 60)}`)
    for (const cited of group.match(/\d{3}/g)) {
      const file = cases.find((name) => name.startsWith(`${cited}-`))
      assert.ok(file, `el caso ${cited} no existe`)
      const state = fs.readFileSync(path.join(ROOT, 'docs', 'issues', file), 'utf8').match(/^estado: (\S+)/m)[1]
      assert.ok(['resuelto', 'descartado'].includes(state), `el caso ${cited} está ${state}`)
    }
  }
})

test('los campos y archivos que el documento nombra son los que lee el motor', () => {
  const schema = require(path.join(ROOT, 'engine', 'schemas', 'ops-config.schema.json'))
  for (const [, field] of doc.matchAll(/`runner\.(\w+)`/g)) {
    assert.ok(Object.hasOwn(schema.properties.runner.properties, field), `runner.${field}`)
  }
  const { GUARD_EVENTS } = require(path.join(ROOT, 'engine', 'config', 'validate'))
  const events = [...section('Guards propios').split('\n\n')[0].matchAll(/`([a-z-]+)`/g)].map((one) => one[1])
  assert.deepEqual(events.filter((one) => one !== 'guards'), GUARD_EVENTS)
  const named = {
    'planning/gate-known-red': `planning/${require(path.join(ROOT, 'engine', 'core', 'known-red')).FILE}`,
    'planning/.adoption-baseline': `planning/${require(path.join(ROOT, 'engine', 'planning', 'adoption')).BASELINE}`,
  }
  for (const [written, real] of Object.entries(named)) {
    assert.ok(doc.includes(`\`${written}\``), written)
    assert.equal(written, real)
  }
})

test('AGENTS.md nombra el documento, y upgrade lo trata como del toolkit', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'template', 'AGENTS.md'), 'utf8'), /`planning\/OPERATING\.md`/)
  const { SYSTEM_FILES, sourceOf } = require(path.join(ROOT, 'engine', 'core', 'ownership'))
  assert.ok(SYSTEM_FILES.includes('planning/OPERATING.md'))
  assert.ok(fs.existsSync(path.join(ROOT, sourceOf('planning/OPERATING.md'))), sourceOf('planning/OPERATING.md'))
})

// Caso 578: `doctor` repite el límite mientras la instancia declare un repo con git propio.
test('doctor avisa el límite de los repos con git propio, y sólo cuando los hay', () => {
  const { hookGapWarnings } = require(path.join(ROOT, 'engine', 'automation', 'hook-gap'))
  const base = tempRoot('cauce-hook-gap-')
  const ops = path.join(base, 'ops')
  fs.mkdirSync(path.join(base, 'api'), { recursive: true })
  fs.mkdirSync(ops)
  fs.writeFileSync(path.join(ops, 'ops.config.json'),
    JSON.stringify({ workspaceRoots: [{ name: 'api', path: '../api' }] }))
  const claude = { command: 'claude', capabilities: { nativeHooks: true } }
  const paths = { install: ops }
  assert.deepEqual(hookGapWarnings(ops, paths, claude), [], 'sin git propio no hay nada que avisar')
  fs.mkdirSync(path.join(base, 'api', '.git'))
  const [warning] = hookGapWarnings(ops, paths, claude)
  assert.match(warning, /sesión abierta en \.\.\/api no corre los guards/)
  assert.match(warning, /«Lo que Cauce no cubre», en planning\/OPERATING\.md/, 'instalado en la raíz ops')
  assert.doesNotMatch(warning, /--add-dir/)
  const agy = { command: 'agy', addDir: '--add-dir', capabilities: { nativeHooks: true } }
  assert.match(hookGapWarnings(ops, paths, agy)[0], new RegExp(`agy --add-dir ${ops}`))
  assert.deepEqual(hookGapWarnings(ops, paths, { capabilities: {} }), [], 'sin hooks nativos no aplica')
  assert.deepEqual(hookGapWarnings(ops, { install: path.join(base, 'api') }, claude), [], 'instalado en el repo')
})

// Caso 580: los avisos de `done/` que cuentan entradas viejas remiten a la sección que dice qué hacer, y esa sección
// existe con ese nombre.
test('los avisos de done que cuentan deuda remiten a una sección que existe', () => {
  const { doneCeremonyWarnings } = require(path.join(ROOT, 'engine', 'planning', 'done-entry'))
  const entries = [{ slug: 'vieja', lane: 'full', fecha: '2026-01-01' }, { slug: 'sin-carril', fecha: '2026-01-02' }]
  const warnings = doneCeremonyWarnings({ entries })
  const pointed = warnings.filter((one) => /planning\/OPERATING\.md, «/.test(one))
  for (const kind of [/sin lane:/, /sin review:/, /full sin critique: cerradas antes/]) {
    assert.ok(pointed.some((one) => kind.test(one)), `${kind} no remite`)
  }
  for (const one of pointed) {
    const title = one.match(/planning\/OPERATING\.md, «(.+?)»/)[1]
    assert.ok(doc.includes(`\n## ${title}\n`), `no hay sección «${title}»`)
  }
})

// Qué PR deja pasar un mensaje del chat se dijo en dos lugares del documento, y cada uno contaba la mitad: uno «los de
// ese turno», el otro «cualquiera», y ninguno que un aviso del runner corta la orden (caso 703). Vive en un lugar.
test('qué PR deja pasar el chat se dice una vez, en «Aprobar por el chat», con el aviso del runner', () => {
  const rule = 'dale con todos'
  assert.equal(doc.split(rule).length - 1, 1, `«${rule}» aparece fuera de un solo lugar`)
  const chat = doc.split('\n### Aprobar por el chat\n')[1].split('\n### ')[0]
  assert.ok(chat.includes(rule), 'la regla no está en «Aprobar por el chat»')
  assert.match(chat, /aviso del runner/)
})

// Lo que un límite de `.ops-approval` necesita explicar ya lo explica la guía de bloqueos: la entrada dice el límite y
// remite, en vez de contar otra vez cómo se escribe la línea (caso 703).
test('los límites de `.ops-approval` remiten a la guía de bloqueos en vez de repetirla', () => {
  const limits = section('Lo que Cauce no cubre').split('\n- ').slice(1)
  for (const head of ['**`.ops-approval`**', '**Leer un secreto**']) {
    const entry = limits.find((one) => one.startsWith(head))
    assert.ok(entry, `no está la entrada ${head}`)
    const flat = entry.replace(/\s+/g, ' ')
    assert.ok(flat.includes('«Cuando un guard te frena con razón»'), `${head} no remite a la guía`)
  }
  const branches = fs.readFileSync(path.join(ROOT, 'template', 'planning', 'delivery', 'branches.md'), 'utf8')
  assert.match(branches, /Reescribir historia publicada[^.]*\(R10\)/)
})
