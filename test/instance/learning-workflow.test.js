'use strict'

// Caso 677: con `runner.learningWorkflow`, `automation install` deja en la instancia un workflow que investiga sus
// cargos propios cada mes, compone la propuesta y abre un PR por cargo. Acá se prueba qué instala y retira, y qué
// hacen sus pasos corridos sobre una instancia de verdad.

const { installedProject, workflowStep, tempRoot, linkEngine, CLI } = require('../support/environment')
const { fakeCommand } = require('../support/fakes')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const LW = require('../../engine/automation/learning-workflow')
const O = require('../../engine/core/ownership')

const SOURCE = path.resolve(__dirname, '..', '..', 'automatization', 'github', 'cauce-learning.yml')
const yaml = fs.readFileSync(SOURCE, 'utf8')

function setKey(target, value) {
  const file = path.join(target, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  config.runner = { ...config.runner, learningWorkflow: value }
  if (value === undefined) delete config.runner.learningWorkflow
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`)
}

test('install escribe el workflow en la instancia sólo con la clave, no pisa lo ajeno y retira lo suyo', () => {
  const { target, workspace, runCli } = installedProject('cauce-learning-install-')
  const file = path.join(target, LW.TARGET)
  const install = () => runCli(['automation', 'install', target, 'claude', '--force'])
  assert.equal(install().status, 0)
  assert.equal(fs.existsSync(file), false, 'sin la clave no hay workflow')

  setKey(target, true)
  const first = install()
  assert.equal(first.status, 0, first.stderr)
  assert.equal(LW.state(file), 'ours')
  assert.equal(fs.existsSync(path.join(workspace, LW.TARGET)), false, 'en sidecar va al repositorio de la instancia')
  assert.match(first.stdout, /cauce-learning\.yml: el ciclo mensual/)
  assert.doesNotMatch(install().stdout, /cauce-learning\.yml/, 'sin cambios no lo vuelve a escribir')

  fs.appendFileSync(file, '# lo mío\n')
  assert.match(install().stdout, /cauce-learning\.yml fue editado y no se reemplaza/)
  assert.match(fs.readFileSync(file, 'utf8'), /# lo mío\n$/)
  setKey(target, false)
  assert.equal(install().status, 0)
  assert.ok(fs.existsSync(file), 'editado, apagar la clave tampoco lo borra')

  fs.rmSync(file)
  setKey(target, true)
  install()
  setKey(target, undefined)
  assert.match(install().stdout, /cauce-learning\.yml retirado/)
  assert.equal(fs.existsSync(file), false, 'el generado se va cuando la clave deja de estar en true')

  fs.writeFileSync(file, 'name: el nuestro\n')
  setKey(target, true)
  assert.match(install().stdout, /no lo generó Cauce y no se reemplaza/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'name: el nuestro\n')
})

test('en embedded va en el .github del mismo repositorio', () => {
  const target = path.join(tempRoot('cauce-learning-embedded-'), 'repo')
  const env = { ...process.env }
  for (const key of ['NODE_TEST_CONTEXT', 'OPS_ROOT', 'CLAUDE_PROJECT_DIR']) delete env[key]
  const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env })
  assert.equal(runCli(['init', target, '--name', 'P', '--mode', 'embedded', '--no-install']).status, 0)
  linkEngine(target)
  setKey(target, true)
  const done = runCli(['automation', 'install', target, 'claude'])
  assert.equal(done.status, 0, done.stderr)
  assert.equal(LW.state(path.join(target, LW.TARGET)), 'ours')
})

test('un bump de Dependabot no lo vuelve editado, y uno editado con la clave apagada se avisa', () => {
  const { target, runCli } = installedProject('cauce-learning-bump-')
  const file = path.join(target, LW.TARGET)
  const install = () => runCli(['automation', 'install', target, 'claude', '--force'])
  setKey(target, true)
  install()
  const text = fs.readFileSync(file, 'utf8')
  const bumped = `actions/checkout@${'f'.repeat(40)} # v9.0.0`
  fs.writeFileSync(file, text.replace(/actions\/checkout@[0-9a-f]+ # v[\d.]+/g, bumped))
  assert.equal(LW.state(file), 'ours', 'cambiar la versión de una acción no es editarlo')
  install()
  assert.equal(fs.readFileSync(file, 'utf8'), text, 'reinstalar vuelve a la versión de Cauce')
  fs.appendFileSync(file, '# lo mío\n')
  setKey(target, false)
  assert.match(install().stdout, /fue editado y no se retira[\s\S]*sigue corriendo/)
  fs.writeFileSync(file, '# Generado por Cauce, de una sola línea')
  assert.equal(LW.state(file), 'edited', 'un encabezado sin huella no rompe la lectura')
})

test('el workflow no se llama como el retirado, y usa la versión de Claude Code y el CLI de una instancia', () => {
  assert.ok(!O.RETIRED.includes(LW.TARGET), 'upgrade lo borraría')
  const toolkit = fs.readFileSync(path.resolve(__dirname, '..', '..', '.github', 'workflows', 'agent-learning.yml'),
    'utf8')
  const version = (text) => (text.match(/CLAUDE_CODE_VERSION: (\S+)/) || [])[1]
  assert.ok(version(yaml))
  assert.equal(version(yaml), version(toolkit), 'la misma versión que el ciclo del toolkit')
  assert.doesNotMatch(yaml, /engine\/cli\/ops\.js/, 'el CLI de una instancia es tools/ops.js')
  assert.match(yaml, /'Bash\(node tools\/ops\.js learn \*\)'/)
})

// Una instancia sidecar con `qa-engineer` como cargo propio, su repositorio commiteado y un remoto desnudo.
function bench(label, { own = true } = {}) {
  const at = installedProject(label)
  const git = (...args) => {
    const done = spawnSync('git', ['-C', at.target, ...args], { encoding: 'utf8' })
    assert.equal(done.status, 0, done.stderr)
    return done.stdout
  }
  if (own) assert.equal(at.runCli(['agents', 'fork', 'qa-engineer', at.target]).status, 0)
  if (!fs.existsSync(path.join(at.target, '.git'))) git('init', '-q', '-b', 'main')
  git('-c', 'user.name=P', '-c', 'user.email=p@example.com', 'add', '-A')
  git('-c', 'user.name=P', '-c', 'user.email=p@example.com', 'commit', '-qm', 'base')
  const remote = path.join(at.base, 'remote.git')
  assert.equal(spawnSync('git', ['init', '-q', '--bare', remote]).status, 0)
  git('remote', 'add', 'origin', remote)
  git('push', '-q', 'origin', 'HEAD:main')
  const bin = path.join(at.base, 'bin')
  // `claude` llama a un modelo con costo: el doble completa el informe como lo haría la investigación, o con
  // FAKE_RESEARCH=touch toca además otro archivo. Con /agent-propose no hace nada —la propuesta queda por definir—,
  // salvo con FAKE_PROPOSE=si|no, que la decide con ese `cambia`.
  fakeCommand(bin, 'claude', `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path')
fs.appendFileSync(${JSON.stringify(path.join(at.base, 'claude.log'))},
  JSON.stringify({ args: process.argv.slice(2), oauth: process.env.CLAUDE_CODE_OAUTH_TOKEN || '',
    key: process.env.ANTHROPIC_API_KEY || '' }) + '\\n')
if (process.argv.includes('/agent-propose ' + process.env.AGENT)) {
  if (!process.env.FAKE_PROPOSE) process.exit(0)
  const dir = path.join('agents', 'roles', process.env.AGENT, 'learning', 'proposals')
  const file = path.join(dir, fs.readdirSync(dir).sort().pop())
  const text = fs.readFileSync(file, 'utf8')
    .replace('status: proposed', 'status: proposed\\ncambia: ' + process.env.FAKE_PROPOSE)
    .replace(/Por definir tras revisar los hallazgos\.[^#]*/, '**En una línea:** sumar un caso.\\n\\n')
  fs.writeFileSync(file, text)
  process.exit(0)
}
const dir = path.join('agents', 'roles', process.env.AGENT, 'learning', 'reports')
const file = path.join(dir, fs.readdirSync(dir).sort().pop())
const fill = { 'Fuentes consultadas': '- https://example.com/notas (2026-12-01)', Hallazgos: '- H1: algo cambió.',
  Recomendación: 'Sumar un caso por H1.' }
let text = fs.readFileSync(file, 'utf8').replace('propone: por-completar', 'propone: si')
for (const [title, body] of Object.entries(fill)) {
  text = text.replace('## ' + title + '\\n', '## ' + title + '\\n\\n' + body + '\\n')
}
fs.writeFileSync(file, text)
if (process.env.FAKE_RESEARCH === 'touch') fs.appendFileSync('README.md', 'tocado\\n')
`)
  const ghLog = JSON.stringify(path.join(at.base, 'gh.log'))
  // `gh` abriría un PR de verdad: el doble anota con qué argumentos se lo llamó.
  fakeCommand(bin, 'gh', `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> ${ghLog}\n`)
  // `npm install -g` bajaría Claude Code del registro: el doble no hace nada.
  fakeCommand(bin, 'npm', '#!/usr/bin/env bash\nexit 0\n')
  const output = path.join(at.base, 'output')
  // Cada paso corre con lo que GitHub le da: su salida en GITHUB_OUTPUT, un temporal y los dobles delante en el PATH.
  const step = (name, env = {}) => {
    fs.writeFileSync(output, '')
    const body = workflowStep(yaml, `- name: ${name}\n`)
    assert.ok(body, `el paso «${name}» existe`)
    const done = spawnSync('bash', ['-e', '-c', body], { cwd: at.target, encoding: 'utf8', env: { ...at.env,
      GITHUB_OUTPUT: output, RUNNER_TEMP: at.base, PATH: `${bin}:${process.env.PATH}`, AGENT: 'qa-engineer',
      GIT_AUTHOR_NAME: 'P', GIT_AUTHOR_EMAIL: 'p@example.com', GIT_COMMITTER_NAME: 'P',
      GIT_COMMITTER_EMAIL: 'p@example.com', ...env } })
    const outputs = Object.fromEntries(fs.readFileSync(output, 'utf8').split('\n').filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
    return { ...done, outputs }
  }
  const log = (name) => {
    const file = path.join(at.base, name)
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  }
  return { ...at, git, remote, step, log }
}

test('sin cargos propios o sin credencial, discover no deja nada que correr', () => {
  const at = bench('cauce-learning-discover-')
  const empty = { OAUTH: '', APIKEY: '', AGENT: '' }
  const none = at.step('List own roles', empty)
  assert.equal(none.status, 0, none.stderr)
  assert.equal(none.outputs.agents, '[]', 'sin credencial no corre')
  assert.match(none.stdout, /Sin credencial/)
  const listed = at.step('List own roles', { OAUTH: 'tok', APIKEY: '', AGENT: '' })
  assert.equal(listed.outputs.agents, '[{"slug":"qa-engineer","dir":"agents/roles/qa-engineer"}]')
  assert.equal(at.step('List own roles', { OAUTH: 'tok', AGENT: 'architect' }).status, 1,
    'uno del catálogo no es propio')
  const own = bench('cauce-learning-none-', { own: false }).step('List own roles', { OAUTH: 'tok', AGENT: '' })
  assert.equal(own.outputs.agents, '[]')
  assert.match(own.stdout, /Sin cargos propios/)
})

test('un cargo propio investiga, compone y abre su PR con sólo su learning/', () => {
  const at = bench('cauce-learning-run-')
  // Una corrida de evaluación sin sellar en main: la propuesta la consume y el sello tiene que llegar al PR.
  const run = 'agents/roles/qa-engineer/evaluations/results/2026-12-01.md'
  fs.mkdirSync(path.dirname(path.join(at.target, run)), { recursive: true })
  fs.writeFileSync(path.join(at.target, run),
    '---\nagent: qa-engineer\n---\n\n# Corrida\n\n### 01-x\n\n- Veredicto: no pasa\nFalló porque sí.\n')
  at.git('-c', 'user.name=P', '-c', 'user.email=p@example.com', 'add', '--', run)
  at.git('-c', 'user.name=P', '-c', 'user.email=p@example.com', 'commit', '-qm', 'eval run')
  at.git('push', '-q', 'origin', 'HEAD:main')
  const prepared = at.step('Prepare report')
  assert.equal(prepared.status, 0, prepared.stderr)
  const { report } = prepared.outputs
  const dir = 'agents/roles/qa-engineer'
  assert.match(report, /^agents\/roles\/qa-engineer\/learning\/reports\/\d{4}-\d{2}-\d{2}\.md$/)

  const researched = at.step('Research', { OAUTH: 'tok', APIKEY: 'key', ANTHROPIC_API_KEY: 'del entorno' })
  assert.equal(researched.status, 0, researched.stderr)
  const [call] = at.log('claude.log').trim().split('\n').map((line) => JSON.parse(line))
  assert.deepEqual([call.oauth, call.key], ['tok', ''], 'con la suscripción, la API key no viaja')
  assert.ok(call.args.includes('Bash(node tools/ops.js learn *)'), 'cada regla llega entera a la invocación')

  const checked = at.step('Check report', { REPORT: report })
  assert.equal(checked.status, 0, checked.stderr)
  const composed = at.step('Compose proposal')
  assert.equal(composed.status, 0, composed.stderr)
  assert.match(composed.outputs.file, /learning\/proposals\/\d{4}-\d{2}\.md$/)
  const written = at.step('Write the concrete change', { OAUTH: 'tok', APIKEY: '' })
  assert.equal(written.status, 0, written.stderr)
  assert.match(at.log('claude.log'), /\/agent-propose qa-engineer/)
  assert.equal(at.step('Archive when nothing changes', { FILE: composed.outputs.file }).status, 0)

  const opened = at.step('Open pull request', { DIR: dir, BASE: 'main', GH_TOKEN: 'x' })
  assert.equal(opened.status, 0, opened.stderr)
  const branch = `cauce-learning/qa-engineer-${new Date().toISOString().slice(0, 7)}`
  const files = spawnSync('git', ['--git-dir', at.remote, 'diff', '--name-only', 'main', branch], { encoding: 'utf8' })
  assert.equal(files.status, 0, files.stderr)
  const changed = files.stdout.trim().split('\n')
  assert.ok(changed.includes(report) && changed.includes(composed.outputs.file), changed.join('\n'))
  assert.ok(changed.includes(run), 'el sello de la corrida consumida viaja en el PR')
  assert.deepEqual(changed.filter((one) => !one.startsWith('agents/roles/qa-engineer/learning/') && one !== run), [])
  assert.match(at.log('gh.log'), new RegExp(`pr create --base main --head ${branch} `))
  assert.match(at.log('gh.log'), /quedó por definir[\s\S]*no la firmes/, 'una propuesta vacía no pide firma')
  assert.doesNotMatch(at.log('gh.log'), /firmá «Aprobación humana»/)

  at.git('switch', '-q', 'main')
  const again = at.step('Open pull request', { DIR: dir, BASE: 'main', GH_TOKEN: 'x' })
  assert.equal(again.status, 1, 'relanzar en el mismo mes no empuja encima')
  assert.match(again.stderr, /Ya existe cauce-learning\/qa-engineer-/)
})

test('el informe no sale si la investigación tocó otro archivo o lo dejó vacío', () => {
  const at = bench('cauce-learning-reject-')
  const { report } = at.step('Prepare report').outputs
  const empty = at.step('Check report', { REPORT: report })
  assert.equal(empty.status, 1)
  assert.match(empty.stderr, /sin contenido en «Fuentes consultadas»/)
  at.step('Research', { OAUTH: 'tok', FAKE_RESEARCH: 'touch' })
  const touched = at.step('Check report', { REPORT: report })
  assert.equal(touched.status, 1)
  assert.match(touched.stderr, /Se esperaba sólo el informe de qa-engineer[\s\S]*README\.md/)
  const leaked = at.step('Open pull request', { DIR: 'agents/roles/qa-engineer', BASE: 'main', GH_TOKEN: 'x' })
  assert.equal(leaked.status, 1, 'lo de fuera de learning/ tampoco sale en el PR')
  assert.match(leaked.stderr, /Quedó algo fuera de agents\/roles\/qa-engineer\/learning[\s\S]*README\.md/)
  assert.equal(at.log('gh.log').trim(), '', 'no se abrió ningún PR')
})

// Los pasos del mes en orden, con los artifacts reemplazados por el mismo disco, hasta el PR.
function month(at, env = {}) {
  const { report } = at.step('Prepare report').outputs
  assert.equal(at.step('Research', { OAUTH: 'tok' }).status, 0)
  assert.equal(at.step('Check report', { REPORT: report }).status, 0)
  const { file } = at.step('Compose proposal').outputs
  assert.equal(at.step('Write the concrete change', { OAUTH: 'tok', ...env }).status, 0)
  const archived = at.step('Archive when nothing changes', { FILE: file })
  assert.equal(archived.status, 0, archived.stderr)
  const opened = at.step('Open pull request', { DIR: 'agents/roles/qa-engineer', BASE: 'main', GH_TOKEN: 'x' })
  assert.equal(opened.status, 0, opened.stderr)
  return at.log('gh.log')
}

test('el PR pide la firma sólo cuando la propuesta decide un cambio', () => {
  const pending = month(bench('cauce-learning-pending-'), { FAKE_PROPOSE: 'si' })
  assert.match(pending, /firmá «Aprobación humana» en ella antes de mergear y después corré \/agent-promote/)
  const archived = month(bench('cauce-learning-archived-'), { FAKE_PROPOSE: 'no' })
  assert.match(archived, /quedó archivada: no hay nada que firmar/)
  assert.doesNotMatch(archived, /firmá/)
})

test('el PR no miente sobre la propuesta: falta, sin archivar, dos o firmada por el modelo', () => {
  const open = (at) => at.step('Open pull request', { DIR: 'agents/roles/qa-engineer', BASE: 'main', GH_TOKEN: 'x' })
  const researched = (label) => {
    const at = bench(label)
    const { report } = at.step('Prepare report').outputs
    assert.equal(at.step('Research', { OAUTH: 'tok' }).status, 0)
    assert.equal(at.step('Check report', { REPORT: report }).status, 0)
    return at
  }

  const missing = researched('cauce-learning-missing-')
  fs.appendFileSync(path.join(missing.target, 'agents/roles/qa-engineer/learning/AUTOMATION.md'), '\nOtra fuente.\n')
  assert.equal(open(missing).status, 0)
  assert.match(missing.log('gh.log'), /recomienda un cambio y no trae propuesta/)
  const named = /Además toca, y conviene mirarlo: agents\/roles\/qa-engineer\/learning\/AUTOMATION\.md/
  assert.match(missing.log('gh.log'), named)
  const plain = researched('cauce-learning-plain-')
  assert.equal(open(plain).status, 0)
  assert.doesNotMatch(plain.log('gh.log'), /Además toca/, 'un mes corriente no nombra nada de más')

  const unarchived = researched('cauce-learning-unarchived-')
  unarchived.step('Compose proposal')
  unarchived.step('Write the concrete change', { OAUTH: 'tok', FAKE_PROPOSE: 'no' })
  assert.equal(open(unarchived).status, 0)
  assert.match(unarchived.log('gh.log'), /no se archivó: no la firmes/)

  const two = researched('cauce-learning-two-')
  const { file } = two.step('Compose proposal').outputs
  fs.copyFileSync(path.join(two.target, file), path.join(two.target, path.dirname(file), '2026-01.md'))
  const many = open(two)
  assert.equal(many.status, 1)
  assert.match(many.stderr, /Se esperaba una sola propuesta/)

  // Cualquier variante que un modelo leería como firma, y no sólo la forma exacta que escribe `sign-proposal`.
  const forms = [['- Estado: pendiente', '- Estado: Aprobada.'], ['- Estado: pendiente', '- **Estado:** aprobada'],
    ['## Aprobación humana', '## Aprobación Humana'], ['- Responsable: por definir', '- Responsable: @alguien']]
  for (const [from, to] of forms) {
    const signed = researched('cauce-learning-signed-')
    const proposal = path.join(signed.target, signed.step('Compose proposal').outputs.file)
    fs.writeFileSync(proposal, fs.readFileSync(proposal, 'utf8').replace(from, to))
    const forged = open(signed)
    assert.equal(forged.status, 1, to)
    assert.match(forged.stderr, /no trae «Aprobación humana» como la deja learn/)
    assert.equal(signed.log('gh.log'), '', 'no se abre ningún PR')
  }

  // Archivada no la vuelve firmable: ni una línea que diga aprobada ni un título alargado.
  const archivedWith = (change) => {
    const closed = researched('cauce-learning-closed-')
    const { file: shut } = closed.step('Compose proposal').outputs
    closed.step('Write the concrete change', { OAUTH: 'tok', FAKE_PROPOSE: 'no' })
    assert.equal(closed.step('Archive when nothing changes', { FILE: shut }).status, 0)
    const shutPath = path.join(closed.target, shut)
    fs.writeFileSync(shutPath, change(fs.readFileSync(shutPath, 'utf8')))
    return open(closed)
  }
  const plus = archivedWith((text) => text + '- Estado: aprobada\n')
  assert.equal(plus.status, 1, 'una archivada con «aprobada»')
  assert.match(plus.stderr, /como la deja learn/)
  const longer = archivedWith((text) => text.replace('## Aprobación humana', '## Aprobación humana firmada'))
  assert.equal(longer.status, 1, 'ni con el título alargado')
  assert.match(longer.stderr, /no trae «Aprobación humana» como la deja learn/)

  // `cambia: no` cuenta sólo en el frontmatter, que es donde lo lee el paso que archiva.
  const prose = researched('cauce-learning-prose-')
  const said = path.join(prose.target, prose.step('Compose proposal').outputs.file)
  fs.writeFileSync(said, fs.readFileSync(said, 'utf8').replace('## Evaluación', 'cambia: no\n\n## Evaluación'))
  assert.equal(open(prose).status, 0)
  assert.doesNotMatch(prose.log('gh.log'), /no se archivó/)

  // Otra «Aprobación humana» antes del molde —firmada, o dentro de un fixture— es la que lee el motor: no sale.
  for (const extra of ['## Aprobación humana\n\n- Estado: aprobada\n- Responsable: @modelo\n',
    '### Aprobación humana\n\n- Estado: aprobada\n',
    '```markdown\n## Aprobación humana\n\n- Estado: pendiente\n```\n',
    // Lo que un modelo también lee como título: doble espacio, uno duro, o negrita.
    '## Aprobación  humana\n\n- Estado: aprobada\n', '## Aprobación\u00a0humana\n\n- Estado: aprobada\n',
    '**Aprobación humana**\n\n- Estado: aprobada\n', 'Aprobación humana\n-----------------\n\n- Estado: aprobada\n',
    'Aprobación humana (firmada)\n===========================\n\n- Estado: aprobada\n']) {
    const before = researched('cauce-learning-before-')
    const own = path.join(before.target, before.step('Compose proposal').outputs.file)
    fs.writeFileSync(own, fs.readFileSync(own, 'utf8').replace('## Evaluación', extra + '\n## Evaluación'))
    const refused = open(before)
    assert.equal(refused.status, 1, extra)
    assert.match(refused.stderr, /como la deja learn/, extra)
  }

  // La prosa que nombra la sección no es un título: una línea cortada justo ahí, o que empieza nombrándola.
  const prosed = researched('cauce-learning-prosed-')
  const prosedPath = path.join(prosed.target, prosed.step('Compose proposal').outputs.file)
  fs.writeFileSync(prosedPath, fs.readFileSync(prosedPath, 'utf8').replace('## Evaluación',
    'Lo decide la\naprobación humana, retomando lo del mes pasado.\n\nAprobación humana: sigue siendo de una persona.\n'
    + '\n## Evaluación'))
  const mentioned = open(prosed)
  assert.equal(mentioned.status, 0, mentioned.stderr)

  // Lo agregado después del molde queda dentro del tramo que se lee como firma: tampoco sale.
  const after = researched('cauce-learning-after-')
  const afterPath = path.join(after.target, after.step('Compose proposal').outputs.file)
  fs.appendFileSync(afterPath, '\n## Notas\n\n- Estado: aprobada\n')
  const tailing = open(after)
  assert.equal(tailing.status, 1, 'texto después del molde')
  assert.match(tailing.stderr, /como la deja learn/)

  // Archivada en el frontmatter con el cuerpo sin archivar tampoco sale.
  const half = researched('cauce-learning-half-')
  const halfPath = path.join(half.target, half.step('Compose proposal').outputs.file)
  fs.writeFileSync(halfPath, fs.readFileSync(halfPath, 'utf8').replace('status: proposed', 'status: archived'))
  assert.equal(open(half).status, 1, 'archived sin «Estado: archivada»')
})
