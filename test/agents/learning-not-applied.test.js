'use strict'

// Una propuesta firmada cuya propia condición de aplicar falló al re-correr: se cierra archivada como «no
// aplicada», con el caso que lo midió (caso 632). Archivar una firmada sin esa marca sigue negado.

const { run, tempRoot } = require('../support/environment')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const learning = require('../../engine/agents/learning')
const { discardedProposals, fingerprint } = require('../../engine/agents/learning-files')
const { installedProject, writeSkill } = require('../support/agents-fixtures')

// Firmada, con un cambio decidido y un caso que lo mide: el estado en que queda cuando la condición falla.
function signedProposal(title, slug) {
  const target = installedProject(title)
  const own = writeSkill(path.join(target, 'agents', 'roles', slug), slug, 'x')
  const reports = path.join(own, 'learning', 'reports')
  fs.mkdirSync(reports, { recursive: true })
  fs.writeFileSync(path.join(reports, '2099-01-07.md'),
    `---\nagent: ${slug}\ndate: 2099-01-07\nstatus: draft\n---\n\n## Recomendación\n\nAgregar la fuente X.\n`)
  fs.mkdirSync(path.join(own, 'evaluations', 'cases'), { recursive: true })
  fs.writeFileSync(path.join(own, 'evaluations', 'cases', '07-el-caso.md'), '# 07\n')
  const history = path.join(own, 'learning', 'HISTORY.md')
  fs.writeFileSync(history,
    '# Historial\n\n| Fecha | Propuesta | Decisión | Aprobó | Cambio aplicado |\n|---|---|---|---|---|\n')
  const { file } = learning.prepareProposal(target, slug, new Date('2099-02-01T13:17:00Z'), '2099-01')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8')
    .replace('- Estado: pendiente', '- Estado: aprobada')
    .replace('- Responsable: por definir', '- Responsable: @quien')
    .replace(/(\n## Cambio propuesto\n)[\s\S]*?(?=\n## )/, '$1\nAgregar la fuente X a sources.yaml.\n')
    .replace(/(\n## Evaluación\n)[\s\S]*?(?=\n## )/, '$1\nCondición para aplicar: re-correr `07-el-caso`.\n'))
  fs.writeFileSync(path.join(own, 'evaluations', 'cases', '08-otro.md'), '# 08\n')
  return { target, own, file, history }
}

const rows = (history) => fs.readFileSync(history, 'utf8').split('\n').filter((one) => /^\| 2\d{3}-/.test(one))

test('una firmada cuya condición falló se cierra como no aplicada, con su caso', () => {
  const { target, own, file, history } = signedProposal('No aplicada', 'probe1')
  assert.equal(learning.evaluate(target, 'probe1').warnings.filter((one) => /firmada/.test(one)).length, 1,
    'antes de cerrarla, `evaluate` pide aplicarla')

  const done = run(['learn', 'probe1', '--archived', '--not-applied', '--case', '07-el-caso', '--period', '2099-01',
    '--reason', 'la re-corrida siguió sin nombrar X'], target, { CAUCE_OWNER: 'quien@acme.test' })
  assert.equal(done.status, 0, `${done.stdout}${done.stderr}`)
  assert.match(done.stdout, /no aplicada/, `la salida dice cuál de los cierres fue: ${done.stdout}`)

  const doc = fs.readFileSync(file, 'utf8')
  assert.match(doc, /^status: archived$/m, 'queda cerrada')
  assert.match(doc, /^- Estado: archivada$/m, 'y el cuerpo no se queda en «aprobada»')
  assert.match(doc, /^- Motivo: No aplicada: `07-el-caso` .*la re-corrida siguió sin nombrar X$/m,
    'el motivo nombra el caso que lo midió')
  assert.match(doc, /^- Responsable: @quien$/m, 'la firma sigue diciendo quién la aprobó')

  const [row] = rows(history)
  assert.match(row, /\| no aplicada \|/, `la fila dice que no se aplicó, no que se descartó: ${row}`)
  assert.equal(/Descartada/.test(row), false, 'y no la presenta como un descarte')
  assert.equal(/No aplicada:/.test(row), false, `la decisión ya dice «no aplicada»; repetirla gasta la celda: ${row}`)

  assert.deepEqual(discardedProposals(path.join(own, 'learning', 'proposals')).map((one) => one.name),
    ['2099-01.md'], 'el informe siguiente la lee con su motivo')
  assert.equal(learning.evaluate(target, 'probe1').warnings.filter((one) => /firmada/.test(one)).length, 0,
    '`evaluate` deja de pedir que se aplique')
})

test('no aplicada exige un caso que exista en el cargo y el motivo, y si falta no toca nada', () => {
  const { target, file } = signedProposal('No aplicada sin evidencia', 'probe2')
  const tries = [
    [['--reason', 'no movió'], /pide --case <id>/],
    [['--case', '99-no-existe', '--reason', 'no movió'], /99-no-existe/],
    [['--case', '07-el-caso'], /--reason/],
    [['--case', '08-otro', '--reason', 'no movió'], /«Evaluación» no lo nombra/],
    [['--case', '../probe2/SKILL', '--reason', 'no movió'], /no hay evaluations\/cases/],
  ]
  for (const [extra, message] of tries) {
    const out = run(['learn', 'probe2', '--archived', '--not-applied', '--period', '2099-01', ...extra], target)
    assert.notEqual(out.status, 0, `${extra.join(' ')} no debía cerrar nada`)
    assert.match(out.stderr, message, `y dice qué falta: ${out.stderr}`)
    assert.match(fs.readFileSync(file, 'utf8'), /^status: proposed$/m, 'el documento queda intacto')
  }
})

test('no aplicada es sólo para una firmada que decide un cambio', () => {
  const { target, file } = signedProposal('No aplicada sin firma', 'probe3')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- Estado: aprobada', '- Estado: pendiente'))
  const out = run(['learn', 'probe3', '--archived', '--not-applied', '--case', '07-el-caso', '--period', '2099-01',
    '--reason', 'no movió'], target)
  assert.notEqual(out.status, 0, 'sin firma no hubo nada que aplicar: es un descarte')
  assert.match(out.stderr, /no está firmada/, out.stderr)
  assert.match(fs.readFileSync(file, 'utf8'), /^status: proposed$/m)
})

test('archivar una firmada sin la marca sigue negado, y el mensaje nombra la salida', () => {
  const { target, file } = signedProposal('Firmada sin marca', 'probe4')
  const out = run(['learn', 'probe4', '--archived', '--period', '2099-01', '--reason', 'no va'], target)
  assert.notEqual(out.status, 0)
  assert.match(out.stderr, /está firmada/)
  assert.match(out.stderr, /--not-applied --case/, `nombra la salida para una condición que falló: ${out.stderr}`)
  assert.match(fs.readFileSync(file, 'utf8'), /^status: proposed$/m)
})

test('--not-applied y --case sueltas no hacen otra cosa en silencio', () => {
  const { target, file } = signedProposal('Banderas sueltas', 'probe5')
  for (const extra of [['--not-applied'], ['--case', '07-el-caso'], ['--archived', '--case', '07-el-caso']]) {
    const out = run(['learn', 'probe5', '--period', '2099-01', '--reason', 'no movió', ...extra], target)
    assert.notEqual(out.status, 0, `${extra.join(' ')} no debía hacer nada`)
    assert.match(out.stderr, /van juntas y con --archived/, out.stderr)
    assert.match(fs.readFileSync(file, 'utf8'), /^status: proposed$/m)
  }
})

test('el caso se acepta con o sin .md, y la salida no repite «no aplicada»', () => {
  const { target } = signedProposal('Caso con extensión', 'probe6')
  const out = run(['learn', 'probe6', '--archived', '--not-applied', '--case', '07-el-caso.md', '--period', '2099-01',
    '--reason', 'no movió'], target)
  assert.equal(out.status, 0, `${out.stdout}${out.stderr}`)
  assert.equal((out.stdout.match(/no aplicada/gi) || []).length, 1, out.stdout)
})

test('una ya aplicada no se archiva, y el mensaje dice cómo volver atrás', () => {
  const { target, file } = signedProposal('Ya aplicada', 'probe7')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^status: proposed$/m, 'status: applied'))
  const out = run(['learn', 'probe7', '--archived', '--not-applied', '--case', '07-el-caso', '--period', '2099-01',
    '--reason', 'no movió'], target)
  assert.notEqual(out.status, 0)
  const revert = /revertí lo que escribió aplicarla —el cambio, la fila, el sello y su entrada en el CHANGELOG/
  assert.match(out.stderr, revert, out.stderr)
  assert.match(fs.readFileSync(file, 'utf8'), /^status: applied$/m)
})

// Lo que lee el que investiga: una «no aplicada» no se le presenta como un descarte que no debe recomendar.
test('el informe siguiente separa la no aplicada de lo descartado', () => {
  const { target } = signedProposal('Informe con no aplicada', 'probe8')
  learning.archive(target, 'probe8', '2099-01', 'agent', 'siguió sin nombrar X',
    { notApplied: true, caseId: '07-el-caso' })
  const report = fs.readFileSync(learning.prepareReport(target, 'probe8', new Date('2099-02-08T13:17:00Z')).file,
    'utf8')
  assert.match(report, /se firmaron y no se aplicaron/, report)
  assert.match(report, /2099-01\.md: No aplicada: `07-el-caso`/)
  assert.equal(/Ya se decidió no aplicar/.test(report), false, 'no la mezcla con lo descartado')
  assert.equal(/No vuelvas a recomendar/.test(report), false, 'ni le pide no recomendarla')
})

// Un recorrido firmado con su propio caso: el sujeto que se cierra con --flow.
function flowProposal(title) {
  const root = tempRoot(`cauce-flow-${title}-`)
  const dir = path.join(root, 'flows', 'probe')
  fs.mkdirSync(path.join(dir, 'evaluations', 'cases'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'learning', 'proposals'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'FLOW.md'), '# Probe\n')
  const history = path.join(dir, 'learning', 'HISTORY.md')
  fs.writeFileSync(history,
    '# Historial\n\n| Fecha | Propuesta | Decisión | Aprobó | Cambio aplicado |\n|---|---|---|---|---|\n')
  fs.writeFileSync(path.join(dir, 'evaluations', 'cases', '03-el-caso.md'), '# 03\n')
  fs.writeFileSync(path.join(dir, 'flow.json'), JSON.stringify({
    schemaVersion: 1, slug: 'probe', name: 'Probe', purpose: 'x', outcome: 'report',
    entryAgent: 'qa-engineer', facilitator: 'qa-engineer',
    stages: [{ id: 'uno', phase: 'discovery', agent: 'qa-engineer', dependsOn: [], produces: ['x'], exitGate: 'y' }],
    guardrails: ['x'], completion: ['x'],
  }))
  const file = path.join(dir, 'learning', 'proposals', '2099-01.md')
  fs.writeFileSync(file, '---\nflow: probe\nperiod: 2099-01\nstatus: proposed\n---\n\n# Propuesta\n\n'
    + '## Cambio propuesto\n\nUn párrafo en FLOW.md.\n\n## Evaluación\n\nRe-correr `03-el-caso`.\n\n'
    + '## Aprobación humana\n\n- Estado: aprobada\n- Responsable: @quien\n- Fecha: 2099-01-31\n')
  return { root, dir, file, history }
}

// Un recorrido cierra igual, con --flow: su carpeta tiene sus propios casos.
test('un recorrido firmado cuya condición falló se cierra con --flow', () => {
  const { root, file, history } = flowProposal('no-aplicada')
  const out = run(['learn', 'probe', '--flow', '--archived', '--not-applied', '--case', '03-el-caso',
    '--period', '2099-01', '--reason', 'no movió'], root)
  assert.equal(out.status, 0, `${out.stdout}${out.stderr}`)
  assert.match(fs.readFileSync(file, 'utf8'), /^status: archived$/m)
  assert.match(fs.readFileSync(history, 'utf8'), /\| no aplicada \|/)
})

// Caso 716: una archivada —no aplicada o descartada— no se sella, ni en un recorrido ni en un cargo.
function refusesToSeal(root, args, { file, history, proposals, reason }) {
  const doc = fs.readFileSync(file, 'utf8')
  const table = history ? fs.readFileSync(history, 'utf8') : ''
  assert.equal(discardedProposals(proposals).length, 1, 'antes de sellar, el informe siguiente la lee cerrada')
  const out = run([...args, '--applied', '--period', '2099-01'], root, { CAUCE_OWNER: '@quien' })
  assert.equal(out.status, 2, `${out.stdout}${out.stderr}`)
  assert.match(out.stderr, /2099-01\.md está archivada/, out.stderr)
  assert.ok(out.stderr.includes(reason), `nombra lo que se había decidido: ${out.stderr}`)
  assert.doesNotMatch(out.stdout, /queda aplicada/)
  assert.equal(fs.readFileSync(file, 'utf8'), doc, 'el documento queda como lo dejó archivar')
  if (history) assert.equal(fs.readFileSync(history, 'utf8'), table, 'sin una fila «aplicada» nueva')
  assert.equal(discardedProposals(proposals).length, 1, 'y el informe siguiente la sigue leyendo cerrada')
}

test('un recorrido archivado como no aplicado no se sella como aplicado', () => {
  const { root, dir, file, history } = flowProposal('no-aplicada-sellada')
  const closed = run(['learn', 'probe', '--flow', '--archived', '--not-applied', '--case', '03-el-caso',
    '--period', '2099-01', '--reason', 'la re-corrida perdió el disenso'], root, { CAUCE_OWNER: '@quien' })
  assert.equal(closed.status, 0, `${closed.stdout}${closed.stderr}`)
  refusesToSeal(root, ['learn', 'probe', '--flow'], { file, history, proposals: path.join(dir, 'learning', 'proposals'),
    reason: 'No aplicada: `03-el-caso` no cumplió la condición de «Evaluación»: la re-corrida perdió el disenso' })
})

test('un recorrido descartado sin firmar no se sella como aplicado, aunque archivar le puso responsable', () => {
  const { root, dir, file, history } = flowProposal('descartada-sellada')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- Estado: aprobada', '- Estado: pendiente')
    .replace('- Responsable: @quien', '- Responsable: por definir'))
  const closed = run(['learn', 'probe', '--flow', '--archived', '--period', '2099-01', '--reason', 'no cambia nada'],
    root, { CAUCE_OWNER: '@quien' })
  assert.equal(closed.status, 0, `${closed.stdout}${closed.stderr}`)
  assert.match(fs.readFileSync(file, 'utf8'), /^- Responsable: @quien$/m, 'archivar le escribió quién la archivó')
  refusesToSeal(root, ['learn', 'probe', '--flow'], { file, history, proposals: path.join(dir, 'learning', 'proposals'),
    reason: 'no cambia nada' })
})

test('un cargo archivado como no aplicado no se sella como aplicado', () => {
  const { target, own, file, history } = signedProposal('No aplicada sellada', 'probe11')
  const closed = run(['learn', 'probe11', '--archived', '--not-applied', '--case', '07-el-caso', '--period', '2099-01',
    '--reason', 'no pasó'], target, { CAUCE_OWNER: '@quien' })
  assert.equal(closed.status, 0, `${closed.stdout}${closed.stderr}`)
  refusesToSeal(target, ['learn', 'probe11'], { file, history, proposals: path.join(own, 'learning', 'proposals'),
    reason: 'No aplicada: `07-el-caso` no cumplió la condición de «Evaluación»: no pasó' })
})

// La condición que cuenta es la firmada: con huella, una «Evaluación» editada después ya no habilita la salida. Y un
// título dentro de un bloque —el fixture de un caso nuevo— no corta la sección antes del caso que nombra.
test('la condición es la que se firmó, leída como la lee la huella', () => {
  const { target, file } = signedProposal('Condición firmada', 'probe9')
  const fenced = fs.readFileSync(file, 'utf8').replace(/(\n## Evaluación\n)[\s\S]*?(?=\n## )/,
    '$1\n```markdown\n## Enunciado\n\nUn caso nuevo.\n```\n\nCondición: re-correr `07-el-caso`.\n')
  const sealed = (text) => text.replace(/(- Responsable: @quien)/, `$1\n- Huella: sha256:${fingerprint(text)}`)
  fs.writeFileSync(file, sealed(fenced))
  const edited = fs.readFileSync(file, 'utf8').replace('Condición: re-correr `07-el-caso`.', 'Re-correr `08-otro`.')
  fs.writeFileSync(file, edited)
  const args = ['learn', 'probe9', '--archived', '--not-applied', '--period', '2099-01', '--reason', 'no movió']
  const changed = run([...args, '--case', '08-otro'], target)
  assert.notEqual(changed.status, 0, 'una «Evaluación» editada tras la firma no habilita nada')
  assert.match(changed.stderr, /cambió después de la firma/, changed.stderr)

  // Otra sección «Evaluación» queda fuera de la huella: lo que nombre no se firmó.
  const later = '\n## Evaluación posterior\n\nRe-correr `08-otro`.\n\n## Aprobación humana'
  fs.writeFileSync(file, sealed(fenced).replace('\n## Aprobación humana', later))
  const added = run([...args, '--case', '08-otro'], target)
  assert.notEqual(added.status, 0, 'una «Evaluación» agregada después no habilita su caso')
  assert.match(added.stderr, /«Evaluación» no lo nombra/, added.stderr)

  fs.writeFileSync(file, sealed(fenced))
  const ok = run([...args, '--case', '07-el-caso'], target)
  assert.equal(ok.status, 0, `el título del bloque no corta la sección: ${ok.stdout}${ok.stderr}`)
})

// Un bloque sin cerrar en «Evaluación» no la estira hasta «Aprobación humana», que la firma reescribe después.
test('lo que se escribe bajo la aprobación no cuenta como condición', () => {
  const { target, file } = signedProposal('Bloque sin cerrar', 'probe10')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8')
    .replace('Condición para aplicar: re-correr `07-el-caso`.', '```\nSin cerrar.')
    .replace(/(- Responsable: @quien)/, '$1\n\nNota: se re-corrió `08-otro`.'))
  const out = run(['learn', 'probe10', '--archived', '--not-applied', '--case', '08-otro', '--period', '2099-01',
    '--reason', 'no movió'], target)
  assert.notEqual(out.status, 0, out.stdout)
  assert.match(out.stderr, /«Evaluación» no lo nombra/, out.stderr)
})

// El motivo de una no aplicada empieza con unos 70 caracteres de prefijo, así que el corte de la celda es el caso
// habitual: tiene que caer entre palabras y decir dónde sigue, no terminar en «y el» como si fuera entera (caso 646).
test('la fila de un motivo largo corta entre palabras y dice que sigue en «Motivo»', () => {
  const { target, file, history } = signedProposal('Motivo largo', 'probe9')
  // Con este motivo el carácter 160 cae dentro de «lo»: un corte por carácter no pasa por casualidad.
  const reason = 'el escalamiento sigue sin nombrar a Security (nombra a Privacy, Legal y los dueños de los datos), '
    + 'que es lo que la refuta. El cambio se revirtió.'
  const done = run(['learn', 'probe9', '--archived', '--not-applied', '--case', '07-el-caso', '--period', '2099-01',
    '--reason', reason], target, { CAUCE_OWNER: 'quien@acme.test' })
  assert.equal(done.status, 0, `${done.stdout}${done.stderr}`)

  const written = fs.readFileSync(file, 'utf8').match(/^- Motivo: No aplicada: (.+)$/m)[1]
  const cell = rows(history)[0].split(' | ').at(-1).replace(/ \|$/, '')
  assert.match(cell, / … \(sigue en «Motivo»\)$/, `la fila dice que sigue y dónde: ${cell}`)
  const kept = cell.replace(/ … \(sigue en «Motivo»\)$/, '')
  assert.ok(kept.length <= 160, `lo que queda entra en la celda: ${kept.length}`)
  assert.ok(written.startsWith(kept), `y es el principio del motivo: ${kept}`)
  const after = written.slice(kept.length)
  assert.match(after, /^[\s,;:]/, `cortado entre palabras: «${after.slice(0, 20)}»`)
  assert.equal(written.slice(kept.length, 160).trim().includes(' '), false,
    `y en el último espacio antes del tope: ${kept}`)
})

test('un motivo que entra en la celda va entero y sin marca de corte', () => {
  const { target, history } = signedProposal('Motivo corto', 'probe10')
  const done = run(['learn', 'probe10', '--archived', '--not-applied', '--case', '07-el-caso', '--period', '2099-01',
    '--reason', 'la re-corrida siguió sin nombrar X'], target, { CAUCE_OWNER: 'quien@acme.test' })
  assert.equal(done.status, 0, `${done.stdout}${done.stderr}`)
  const [row] = rows(history)
  assert.match(row, /la re-corrida siguió sin nombrar X \|$/, `entero: ${row}`)
  assert.equal(/…|sigue en/.test(row), false, `sin marca: ${row}`)
})
