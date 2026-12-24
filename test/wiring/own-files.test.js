'use strict'

// `workspace/` de una instancia sidecar, copiado donde se abre la sesión (caso 673). Lo que se mide: que `install`
// copie y retire, que no pise lo editado allá, lo que entrega Cauce, la instancia ni un repo de producto, que varios
// runners compartan la copia, que la sección propia no frene la actualización del texto de Cauce ni se cuente como
// suya, y que no copie nada donde git ya versiona la carpeta.

const { installedProject, discard, tempRoot, run, linkEngine } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const M = require('../../engine/core/manifest')
const { withoutOwn } = require('../../engine/automation/own-files')

const SKILL = '.claude/skills/mi-skill/SKILL.md'

function project(name) {
  const p = installedProject(name, 'claude')
  const source = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(p.target, 'workspace', rel)), { recursive: true })
    fs.writeFileSync(path.join(p.target, 'workspace', rel), body)
  }
  const live = (rel) => path.join(p.workspace, rel)
  const install = (runner = 'claude') => {
    const result = p.runCli(['automation', 'install', p.target, runner])
    assert.equal(result.status, 0, result.stderr)
    return result.stdout
  }
  const doctor = () => {
    const result = p.runCli(['automation', 'doctor', p.target, 'claude'])
    return result.stdout + result.stderr
  }
  return { ...p, source, live, install, doctor }
}

test('install copia lo propio y suma el texto propio al final de las instrucciones, una sola vez', () => {
  const p = project('cauce-propios-copia-')
  p.source(SKILL, '---\nname: mi-skill\ndescription: propio\n---\nHola\n')
  p.source('CLAUDE.md', 'Texto propio de la empresa.\n')
  const first = p.install()
  assert.equal(fs.readFileSync(p.live(SKILL), 'utf8'), '---\nname: mi-skill\ndescription: propio\n---\nHola\n')
  const instructions = fs.readFileSync(p.live('CLAUDE.md'), 'utf8')
  assert.match(instructions, /^# Cauce para Claude Code/, 'el texto de Cauce sigue arriba')
  const section = /<!-- cauce:propio inicio[^\n]*-->\n\nTexto propio de la empresa\.\n\n<!-- cauce:propio fin -->\n$/
  assert.match(instructions, section)
  assert.match(first, /propio workspace\/\.claude\/skills\/mi-skill\/SKILL\.md → /)
  const again = p.install()
  assert.doesNotMatch(again, /propio workspace|quedó al final/, 'reinstalar sin cambios no reescribe nada')
  assert.equal(fs.readFileSync(p.live('CLAUDE.md'), 'utf8'), instructions)
  assert.doesNotMatch(p.doctor(), /workspace\//, 'con todo copiado, doctor no avisa nada de lo propio')
  assert.ok(fs.existsSync(p.live('.cauce/own-files.json')), 'lo copiado se anota junto a lo copiado')
  assert.equal(fs.existsSync(path.join(p.target, '.cauce', 'own-files.json')), false, 'y no en la instancia, que viaja')
})

test('lo editado en vivo no se pisa y lo que entrega Cauce o es de otro runner no se copia', () => {
  const p = project('cauce-propios-respeta-')
  p.source(SKILL, 'uno\n')
  p.install()
  fs.appendFileSync(p.live(SKILL), 'editado ahí\n')
  p.source(SKILL, 'dos\n')
  p.source('.claude/agents/cauce-clerk.md', 'mío\n')
  p.source('GEMINI.md', 'para gemini\n')
  const out = p.install()
  assert.equal(fs.readFileSync(p.live(SKILL), 'utf8'), 'uno\neditado ahí\n')
  assert.match(out, /mi-skill\/SKILL\.md se editó en .* y no se pisó/)
  assert.match(p.doctor(), /mi-skill\/SKILL\.md se apartó de workspace\/.*reinstalar no lo pisa/)
  assert.doesNotMatch(fs.readFileSync(p.live('.claude/agents/cauce-clerk.md'), 'utf8'), /mío/)
  assert.match(out, /cauce-clerk\.md se llama como algo que entrega Cauce y no se copió/)
  assert.equal(fs.existsSync(p.live('GEMINI.md')), false, 'el archivo de instrucciones de Gemini es de su runner')
  // Un enlace no se sigue: podría traer a la carpeta del runner un archivo de fuera de la instancia.
  fs.writeFileSync(path.join(p.base, 'afuera.md'), 'de afuera\n')
  fs.symlinkSync(path.join(p.base, 'afuera.md'), path.join(p.target, 'workspace', 'enlace.md'))
  // Ni un destino con un enlace en el camino: escribiría fuera de la carpeta del runner.
  fs.mkdirSync(path.join(p.base, 'fuera'))
  fs.symlinkSync(path.join(p.base, 'fuera'), p.live('enlazada'))
  p.source('enlazada/x.md', 'x\n')
  // Ni un workflow propio, que ya tiene su fuente en `workflows/`.
  fs.mkdirSync(path.join(p.target, 'workflows'), { recursive: true })
  fs.writeFileSync(path.join(p.target, 'workflows', 'propio.js'), 'export const meta = {}\n')
  p.source('.claude/workflows/propio.js', 'otro\n')
  const later = p.install()
  assert.equal(fs.existsSync(p.live('enlace.md')), false)
  assert.match(later, /enlazada\/x\.md tiene un enlace simbólico en el camino y no se copió/)
  assert.deepEqual(fs.readdirSync(path.join(p.base, 'fuera')), [])
  assert.match(later, /\.claude\/workflows\/propio\.js se llama como algo que entrega Cauce/)
  assert.doesNotMatch(fs.readFileSync(p.live('.claude/workflows/propio.js'), 'utf8'), /otro/)
})

test('con la sección propia adentro, el texto de Cauce desactualizado se actualiza', () => {
  const p = project('cauce-propios-actualiza-')
  p.source('CLAUDE.md', 'Texto propio.\n')
  p.install()
  p.install() // la segunda vez el archivo ya tiene la sección cuando se anota
  // Lo que deja un motor anterior: el archivo con otro texto de Cauce, anotado tal cual lo entregó.
  const file = p.live('CLAUDE.md')
  const manifest = path.join(p.target, '.cauce', 'manifest.json')
  const all = JSON.parse(fs.readFileSync(manifest, 'utf8'))
  const key = Object.keys(all.runners).find((one) => one.endsWith('/CLAUDE.md'))
  const bare = withoutOwn(fs.readFileSync(file, 'utf8')).split(p.target).join('{{OPS_ROOT}}')
  assert.equal(all.runners[key], M.digestText(bare),
    'lo anotado no incluye la sección propia')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Los hooks de', 'Los hooks VIEJOS de'))
  all.runners[key] = M.digestRelocatable({ target: file, opsRoot: p.target }, '{{OPS_ROOT}}', withoutOwn)
  fs.writeFileSync(manifest, JSON.stringify(all, null, 2))
  assert.match(p.doctor(), /CLAUDE\.md: Cauce trae una versión más nueva y vos no lo tocaste/)
  assert.match(p.install(), /actualizado CLAUDE\.md/)
  const after = fs.readFileSync(file, 'utf8')
  assert.doesNotMatch(after, /VIEJOS/)
  assert.match(after, /Texto propio\./)
})

test('lo que se queda sin fuente se retira, y uninstall se lleva lo propio', () => {
  const p = project('cauce-propios-retira-')
  p.source(SKILL, 'uno\n')
  p.source('.claude/agents/mio.md', 'mío\n')
  p.source('CLAUDE.md', 'Texto propio.\n')
  p.source('.claude/agents/editado.md', 'mío\n')
  p.install()
  fs.appendFileSync(p.live('.claude/agents/editado.md'), 'y algo más\n')
  discard(path.join(p.target, 'workspace', '.claude', 'agents'))
  const retired = p.install()
  assert.match(retired, /retirado \.claude\/agents\/mio\.md/)
  assert.equal(fs.existsSync(p.live('.claude/agents/mio.md')), false)
  assert.match(retired, /conservado \.claude\/agents\/editado\.md, que se editó en vivo, aunque ya no tiene fuente/)
  assert.equal(fs.readFileSync(p.live('.claude/agents/editado.md'), 'utf8'), 'mío\ny algo más\n')
  // Vaciar `workspace/` entero también retira: no hay fuentes, pero sí lo copiado antes.
  fs.rmSync(path.join(p.target, 'workspace', 'CLAUDE.md'))
  discard(path.join(p.target, 'workspace', '.claude'))
  const out = p.install()
  assert.match(out, /retirado \.claude\/skills\/mi-skill\/SKILL\.md/)
  assert.match(out, /CLAUDE\.md sin la sección de workspace\/CLAUDE\.md/)
  assert.doesNotMatch(fs.readFileSync(p.live('CLAUDE.md'), 'utf8'), /cauce:propio|Texto propio/)
  p.source(SKILL, 'uno\n')
  p.install()
  p.runCli(['automation', 'uninstall', p.target, 'claude'])
  assert.equal(fs.existsSync(p.live(SKILL)), false)
  assert.equal(fs.existsSync(p.live('.cauce')), false, 'el registro de lo copiado se va con lo copiado')
})

test('donde git ya versiona la carpeta del runner no se copia nada, y se dice', () => {
  const p = project('cauce-propios-versionada-')
  assert.equal(spawnSync('git', ['init', '-q', p.workspace]).status, 0)
  p.source(SKILL, 'uno\n')
  assert.match(p.install(), /workspace\/ no se copia: .* ya lo versiona git/)
  assert.equal(fs.existsSync(p.live(SKILL)), false)
  assert.match(p.doctor(), /workspace\/ no se copia: .* ya lo versiona git/)
})

test('dentro de un repo que ignora la carpeta del runner, se copia', () => {
  const p = project('cauce-propios-ignorada-')
  assert.equal(spawnSync('git', ['init', '-q', p.base]).status, 0)
  fs.writeFileSync(path.join(p.base, '.gitignore'), 'repo/\n')
  p.source(SKILL, 'uno\n')
  p.install()
  assert.equal(fs.readFileSync(p.live(SKILL), 'utf8'), 'uno\n')
})

test('lo que caería en la instancia o en un repo de producto no se copia, y lo que ya estaba no se adopta', () => {
  const p = project('cauce-propios-ajenos-')
  fs.mkdirSync(p.live('app'))
  assert.equal(spawnSync('git', ['init', '-q', p.live('app')]).status, 0)
  p.source('app/NUEVO.md', 'no\n')
  const instance = path.join(path.relative(p.workspace, p.target), 'organization', 'workspace.md')
  const before = fs.readFileSync(p.live(instance), 'utf8')
  p.source(instance, before)
  fs.writeFileSync(p.live('notas.md'), 'ya estaba\n')
  p.source('notas.md', 'ya estaba\n')
  fs.writeFileSync(p.live('otra.md'), 'mía\n')
  p.source('otra.md', 'de la fuente\n')
  const out = p.install()
  assert.match(out, /otra\.md ya estaba en .* y no se pisó/)
  assert.equal(fs.readFileSync(p.live('otra.md'), 'utf8'), 'mía\n')
  assert.match(out, /workspace\/app\/NUEVO\.md cae dentro de un repositorio y no se copió/)
  assert.equal(fs.existsSync(p.live('app/NUEVO.md')), false)
  assert.match(out, /organization\/workspace\.md cae dentro de la instancia y no se copió/)
  p.runCli(['automation', 'uninstall', p.target, 'claude'])
  assert.equal(fs.readFileSync(p.live(instance), 'utf8'), before, 'desinstalar no borra un archivo de la instancia')
  assert.equal(fs.readFileSync(p.live('notas.md'), 'utf8'), 'ya estaba\n', 'ni uno que nadie copió')
})

test('varios runners comparten la copia: desinstalar uno no se la lleva a los otros', () => {
  const p = project('cauce-propios-varios-')
  p.source(SKILL, 'uno\n')
  p.install()
  p.install('codex')
  p.install() // reinstalar uno no le quita la copia al otro
  p.runCli(['automation', 'uninstall', p.target, 'claude'])
  assert.equal(fs.readFileSync(p.live(SKILL), 'utf8'), 'uno\n', 'codex la sigue usando')
  p.source(SKILL, 'dos\n')
  const out = p.install('codex')
  assert.doesNotMatch(out, /se editó/, 'la copia que hizo otro runner no es una edición')
  assert.equal(fs.readFileSync(p.live(SKILL), 'utf8'), 'dos\n')
  p.runCli(['automation', 'uninstall', p.target, 'codex'])
  assert.equal(fs.existsSync(p.live(SKILL)), false, 'sin runners que la usen, se retira')
})

test('la sección propia se cuenta como del proyecto en lo que carga la sesión', () => {
  const p = project('cauce-propios-carga-')
  const own = () => Number((p.doctor().match(/([\d.]+) del proyecto/) || [])[1].replace(/\./g, ''))
  const without = own()
  p.source('CLAUDE.md', `${'texto propio '.repeat(300)}\n`)
  p.install()
  assert.ok(own() - without >= 3900, `del proyecto pasó de ${without} a ${own()}`)
  // Editado a mano, el archivo se parte por bloques, y la sección propia sigue siendo del proyecto.
  fs.appendFileSync(p.live('CLAUDE.md'), 'una línea a mano\n')
  assert.ok(own() - without >= 3900, `editado, del proyecto pasó de ${without} a ${own()}`)
})

test('en modo embebido la carpeta del runner es la instancia, y se dice sin hablar de git', () => {
  const target = tempRoot('cauce-propios-embebido-')
  assert.equal(run(['init', target, '--name', 'P', '--mode', 'embedded', '--force', '--no-install']).status, 0)
  linkEngine(target)
  fs.mkdirSync(path.join(target, 'workspace'))
  fs.writeFileSync(path.join(target, 'workspace', 'x.md'), 'x\n')
  const out = run(['automation', 'install', target, 'claude']).stdout
  assert.match(out, /workspace\/ no se copia: la carpeta del runner es la instancia/)
})

test('doctor distingue la copia atrasada de la editada allá, también en la sección propia', () => {
  const p = project('cauce-propios-atras-')
  p.source(SKILL, 'uno\n')
  p.source('CLAUDE.md', 'Texto propio.\n')
  p.install()
  p.source(SKILL, 'dos\n')
  p.source('CLAUDE.md', 'Texto propio nuevo.\n')
  const behind = p.doctor()
  assert.match(behind, /mi-skill\/SKILL\.md quedó atrás de workspace\/.*reinstalá/)
  assert.match(behind, /CLAUDE\.md quedó atrás de workspace\/CLAUDE\.md/)
  assert.doesNotMatch(behind, /no lo pisa/)
  p.install()
  assert.equal(fs.readFileSync(p.live(SKILL), 'utf8'), 'dos\n')
  const file = p.live('CLAUDE.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Texto propio nuevo.', 'Editado allá.'))
  assert.match(p.doctor(), /CLAUDE\.md se apartó de workspace\/CLAUDE\.md y reinstalar no lo pisa/)
  assert.match(p.install(), /la sección propia de CLAUDE\.md se editó en .* y no se pisó/)
  assert.match(fs.readFileSync(file, 'utf8'), /Editado allá\./)
  discard(path.join(p.target, 'workspace', 'CLAUDE.md'))
  assert.match(p.install(), /conservado CLAUDE\.md, que se editó en vivo/)
  assert.match(fs.readFileSync(file, 'utf8'), /Editado allá\./, 'sin fuente, la sección editada tampoco se borra')
})

test('lo copiado que después queda dentro de un repositorio se olvida sin borrarlo', () => {
  const p = project('cauce-propios-olvida-')
  p.source('herr/x.md', 'x\n')
  p.install()
  assert.equal(spawnSync('git', ['init', '-q', p.live('herr')]).status, 0)
  assert.match(p.install(), /herr\/x\.md cae dentro de un repositorio/)
  p.runCli(['automation', 'uninstall', p.target, 'claude'])
  assert.equal(fs.readFileSync(p.live('herr/x.md'), 'utf8'), 'x\n')
})

test('un registro con una entrada a medias no rompe uninstall', () => {
  const p = project('cauce-propios-registro-')
  p.source(SKILL, 'uno\n')
  p.install()
  fs.writeFileSync(p.live('.cauce/own-files.json'), JSON.stringify({ 'a.md': { digest: 'x' } }))
  assert.equal(p.runCli(['automation', 'uninstall', p.target, 'claude']).status, 0)
})

test('una edición en la sección propia sobrevive al texto de Cauce desactualizado y a uninstall', () => {
  const p = project('cauce-propios-sobrevive-')
  p.source('CLAUDE.md', 'Texto propio.\n')
  p.install()
  const file = p.live('CLAUDE.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Texto propio.', 'Editado allá.')
    .replace('Los hooks de', 'Los hooks VIEJOS de'))
  const manifest = path.join(p.target, '.cauce', 'manifest.json')
  const all = JSON.parse(fs.readFileSync(manifest, 'utf8'))
  const key = Object.keys(all.runners).find((one) => one.endsWith('/CLAUDE.md'))
  all.runners[key] = M.digestRelocatable({ target: file, opsRoot: p.target }, '{{OPS_ROOT}}', withoutOwn)
  fs.writeFileSync(manifest, JSON.stringify(all, null, 2))
  const out = p.install()
  assert.match(out, /actualizado CLAUDE\.md/)
  assert.match(out, /la sección propia de CLAUDE\.md se editó/)
  const after = fs.readFileSync(file, 'utf8')
  assert.doesNotMatch(after, /VIEJOS/)
  assert.match(after, /Editado allá\./)
  assert.equal((after.match(/cauce:propio inicio/g) || []).length, 1)
  p.runCli(['automation', 'uninstall', p.target, 'claude'])
  assert.match(fs.readFileSync(file, 'utf8'), /Editado allá\./, 'desinstalar no se lleva la edición')
  // Y sin la sección, doctor habla de la sección y no de un archivo que está.
  const q = project('cauce-propios-sinseccion-')
  q.source('CLAUDE.md', 'Texto propio.\n')
  q.install()
  fs.writeFileSync(q.live('CLAUDE.md'), withoutOwn(fs.readFileSync(q.live('CLAUDE.md'), 'utf8')))
  assert.match(q.doctor(), /falta la sección propia de CLAUDE\.md/)
  discard(path.join(q.target, 'workspace', 'CLAUDE.md'))
  assert.doesNotMatch(q.install(), /conservado CLAUDE\.md/)
})

test('sin nada copiado, uninstall no toca la carpeta del runner por lo propio', () => {
  const p = project('cauce-propios-nada-')
  fs.mkdirSync(p.live('.cauce'))
  assert.equal(p.runCli(['automation', 'uninstall', p.target, 'claude']).status, 0)
  assert.ok(fs.existsSync(p.live('.cauce')), 'un `.cauce/` vacío que no creó Cauce se queda')
})

test('un registro que dice null se lee vacío', () => {
  const p = project('cauce-propios-nulo-')
  p.source(SKILL, 'uno\n')
  fs.mkdirSync(p.live('.cauce'))
  fs.writeFileSync(p.live('.cauce/own-files.json'), 'null')
  p.install()
  assert.equal(fs.readFileSync(p.live(SKILL), 'utf8'), 'uno\n')
  assert.equal(p.runCli(['automation', 'uninstall', p.target, 'claude']).status, 0)
})

// Caso 761: una sidecar que ya copiaba su texto propio con un script suyo lo tiene en el archivo, sin marcas.
test('el texto propio que ya está sin marcas no se agrega otra vez, y install y doctor lo dicen', () => {
  const p = project('cauce-propios-duplicado-')
  p.source('CLAUDE.md', '# Reglas propias\n\nUsar pnpm en todos los repos.\n')
  fs.appendFileSync(p.live('CLAUDE.md'), '\n# Reglas propias\n\nUsar pnpm en todos los repos.\n')
  const said = p.install()
  const text = fs.readFileSync(p.live('CLAUDE.md'), 'utf8')
  assert.equal(text.split('Usar pnpm en todos los repos.').length - 1, 1, 'la regla queda una sola vez')
  assert.doesNotMatch(text, /cauce:propio inicio/)
  assert.match(said, /✗ claude: el texto de workspace\/CLAUDE\.md ya está en .*CLAUDE\.md sin marcas/)
  assert.match(p.doctor(), /workspace\/CLAUDE\.md ya está en CLAUDE\.md sin marcas/)
})

test('con la sección puesta y además el texto afuera, doctor avisa el duplicado', () => {
  const p = project('cauce-propios-doble-')
  p.source('CLAUDE.md', 'Usar pnpm en todos los repos.\n')
  p.install()
  fs.appendFileSync(p.live('CLAUDE.md'), '\nUsar pnpm en todos los repos.\n')
  assert.match(p.doctor(), /workspace\/CLAUDE\.md ya está en CLAUDE\.md sin marcas/)
  // La sección ya puesta se sigue manteniendo: install sólo se abstiene de agregarla.
  assert.doesNotMatch(p.install(), /no se agregó/)
})

test('una fuente vacía no se lee como texto que ya estaba', () => {
  const p = project('cauce-propios-vacio-')
  p.source('CLAUDE.md', '\n')
  assert.doesNotMatch(p.install(), /sin marcas/)
  assert.doesNotMatch(p.doctor(), /sin marcas/)
})

test('el texto de afuera cuenta en líneas enteras, y un fin de línea CRLF no lo esconde', () => {
  const p = project('cauce-propios-lineas-')
  p.source('CLAUDE.md', 'pnpm\n')
  fs.appendFileSync(p.live('CLAUDE.md'), '\nUsar pnpm siempre.\n')
  assert.doesNotMatch(p.install(), /sin marcas/, 'una palabra dentro de otra línea no es el texto propio')
  const q = project('cauce-propios-crlf-')
  q.source('CLAUDE.md', '# Reglas propias\n\nUsar pnpm.\n')
  fs.appendFileSync(q.live('CLAUDE.md'), '\r\n# Reglas propias\r\n\r\nUsar pnpm.\r\n')
  assert.match(q.install(), /✗ claude: el texto de workspace\/CLAUDE\.md ya está en/)
})

// Lo que una copia a mano cambia sin querer —espacios al final, líneas en blanco en los bordes, la sangría de la
// primera línea, un BOM— no esconde que el texto ya estaba.
test('el texto de afuera se reconoce aunque la copia cambie espacios finales, bordes en blanco, sangría o BOM', () => {
  for (const [name, source, copy] of [
    ['bordes', '\n\nUsar pnpm.\n\n\n', '\nUsar pnpm.\n'],
    ['finales', 'Usar pnpm.\nSiempre.\n', '\nUsar pnpm.  \nSiempre.\t\n'],
    ['sangria', '  - Usar pnpm.\n  - Siempre.\n', '\n  - Usar pnpm.\n  - Siempre.\n'],
    ['bom', '\uFEFFUsar pnpm.\n', '\nUsar pnpm.\n']]) {
    const p = project(`cauce-propios-copia-${name}-`)
    p.source('CLAUDE.md', source)
    fs.appendFileSync(p.live('CLAUDE.md'), copy)
    assert.match(p.install(), /✗ claude: el texto de workspace\/CLAUDE\.md ya está en/, name)
  }
  // La sangría sí cuenta: el mismo texto con otra sangría es otra línea.
  const q = project('cauce-propios-otra-sangria-')
  q.source('CLAUDE.md', '- Usar pnpm.\n- Siempre.\n')
  fs.appendFileSync(q.live('CLAUDE.md'), '\n  - Usar pnpm.\n  - Siempre.\n')
  assert.doesNotMatch(q.install(), /sin marcas/)
})
