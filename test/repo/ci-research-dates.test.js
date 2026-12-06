'use strict'

// La fecha de un informe o de una propuesta nace una vez, cuando `learn` crea el archivo, y viaja con él.
// Los pasos que vienen después la recalculaban con `date -u`, y entre un paso y otro puede cambiar el
// día: la investigación del 2026-11-24 arrancó a las 23:00 UTC por un cron demorado y se perdieron los 28
// informes cuya corrida cruzó la medianoche —el archivo era `2026-11-24.md` y se lo buscaba como
// `2026-11-25.md`— (caso 647).

const { tempRoot, workflow, workflowStep, workflowCommand } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { fakeCommand } = require('../support/fakes')

const CREATED = '2099-01-07'

function bench(prefix) {
  const repo = tempRoot(prefix)
  const bin = path.join(repo, '.bin')
  // Un reloj que ya pasó al día siguiente: es la condición del defecto, y esperar a la medianoche no es
  // una prueba.
  fakeCommand(bin, 'date', '#!/usr/bin/env bash\necho 2099-01-08\n')
  const bash = (script, env = {}) => spawnSync('bash', ['-c', script], {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, AGENT: 'probe', PATH: `${bin}:${process.env.PATH}`, ...env },
  })
  fs.writeFileSync(path.join(repo, '.gitignore'), '.bin/\ngithub-output\n')
  bash('git init -q . && git add .gitignore && git -c user.email=t@t -c user.name=t commit -qm base')
  return { repo, bin, bash }
}

const REPORT = ['---', 'agent: probe', `date: ${CREATED}`, 'status: draft', 'propone: si', '---', '',
  '## Fuentes consultadas', '', '1. Una fuente.', '', '## Hallazgos', '', 'H1. Algo cambió.', '',
  '## Recomendación', '', 'Nada que tocar.', ''].join('\n')

test('un informe cuya corrida cruza la medianoche se recoge y se publica con su fecha', {
  skip: process.platform === 'win32',
}, () => {
  const source = workflow('agent-learning')
  const { repo, bin, bash } = bench('cauce-midnight-')
  const report = `agents/roles/system/probe/learning/reports/${CREATED}.md`
  const output = path.join(repo, 'github-output')

  // `Prepare report` toma la ruta de lo que `learn` dice haber creado, no de la hora.
  fakeCommand(bin, 'node', `#!/usr/bin/env bash\necho "+ ${report}"\n`)
  fs.writeFileSync(output, '')
  const prepared = bash(workflowStep(source, 'id: prepare'), { GITHUB_OUTPUT: output, OPS: 'ops.js' })
  assert.equal(prepared.status, 0, prepared.stderr)
  assert.match(fs.readFileSync(output, 'utf8'), new RegExp(`^report=${report}$`, 'm'))

  // `Collect report` recoge ese archivo aunque el reloj ya diga otro día.
  fs.mkdirSync(path.join(repo, path.dirname(report)), { recursive: true })
  fs.writeFileSync(path.join(repo, report), REPORT)
  fs.writeFileSync(output, '')
  const picked = bash(workflowStep(source, 'id: collect'), { GITHUB_OUTPUT: output, REPORT: report })
  assert.equal(picked.status, 0, `el informe existe y está completo: ${picked.stderr}`)
  assert.match(fs.readFileSync(output, 'utf8'), new RegExp(`^path=${report}$`, 'm'))

  // Y el job que abre el PR lo nombra por el archivo que le llegó, no por su propio reloj.
  const inbox = path.join(repo, 'inbox')
  fs.mkdirSync(inbox)
  fs.writeFileSync(path.join(inbox, `${CREATED}.md`), REPORT)
  const resolved = bash(`ARTIFACT_DIR=${JSON.stringify(inbox)}\n${workflowCommand(source, 'file')}\n`
    + `${workflowCommand(source, 'stamp')}\nprintf '%s' "$stamp"`)
  assert.equal(resolved.status, 0, resolved.stderr)
  assert.equal(resolved.stdout, CREATED, 'la rama, el destino y el título llevan la fecha del informe')
})

// La forma general del defecto, como ausencia: ningún job del ciclo vuelve a calcular la fecha del
// archivo que otro paso creó. Una prueba por paso cuidaría sólo los pasos que hoy existen.
test('ningún job del ciclo recalcula la fecha de lo que ya se creó', () => {
  const source = workflow('agent-learning')
  for (const job of ['research', 'research-pr', 'propose', 'propose-flows']) {
    const block = source.split(new RegExp(`^  ${job}:$`, 'm'))[1].split(/^  [a-z-]+:$/m)[0]
    assert.equal(/\bdate -u\b/.test(block), false, `${job} no calcula fechas: las lee del archivo`)
  }
})

// El job del PR toma la fecha del nombre del archivo, así que tiene que poder confiar en que hay uno solo y
// que su nombre es una fecha: otro `.md`, o ninguno, no se publica con una rama inventada.
test('el job del PR frena si el artifact no trae un solo <fecha>.md', { skip: process.platform === 'win32' }, () => {
  const step = workflowStep(workflow('agent-learning'), 'Open research pull request')
  // Hasta donde se resuelve la fecha: lo que sigue empuja y abre el PR.
  const guard = step.slice(0, step.indexOf('branch="automation/'))
  const { repo, bash } = bench('cauce-artifact-')
  const cases = { vacío: [], dos: [`${CREATED}.md`, '2099-01-08.md'], 'sin fecha': ['informe.md'] }
  for (const [name, files] of Object.entries(cases)) {
    const inbox = fs.mkdtempSync(path.join(repo, 'inbox-'))
    for (const file of files) fs.writeFileSync(path.join(inbox, file), REPORT)
    const result = bash(guard, { ARTIFACT_DIR: inbox })
    assert.notEqual(result.status, 0, `${name}: no hay una fecha de la que fiarse`)
    assert.match(result.stderr, /un solo <fecha>\.md/, `${name}: y lo dice: ${result.stderr}`)
  }
  const one = fs.mkdtempSync(path.join(repo, 'inbox-'))
  fs.writeFileSync(path.join(one, `${CREATED}.md`), REPORT)
  assert.equal(bash(guard, { ARTIFACT_DIR: one }).status, 0, 'uno solo y con fecha pasa')
})
