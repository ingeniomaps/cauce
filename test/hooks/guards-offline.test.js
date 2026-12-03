'use strict'

// Caso 625, punto 15a del plan: ningún grupo de guards habla con un remoto (§8: los guards leen sin integrar). Cada
// grupo de `hookGroups` corre como lo corre un shim, recorrido desde el registro para que uno nuevo nazca medido (R27),
// en un banco con una revisión en curso (605). `tasks-sync.sh` no es un guard e integra a propósito: no se mide acá.
// Y N5: una escritura que no puede caer en el árbol de una revisión no paga leerla.

const { fakeCommand } = require('../support/fakes')
const { REVIEWER, as, reviewBench } = require('../support/review-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { hookGroups } = require('../../engine/hooks/run')

const RUN = path.resolve(__dirname, '..', '..', 'engine', 'hooks', 'run.js')
const REAL_GIT = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()
const NETWORK = /(^|\s)(fetch|pull|push|ls-remote|clone)(\s|$)/
// Lo que lee `reviewing`: la reserva como está publicada.
const REVIEW_READ = /(^|\s)show refs\/remotes\/origin\//

function reviewing(label, mode) {
  const at = reviewBench(label, mode)
  assert.equal(as(REVIEWER, at.two, ['review-take', at.p2, 'dividir']).status, 0)
  const log = path.join(at.root, 'git.log')
  const bin = path.join(at.root, 'bin')
  // Un git que anota sus argumentos y delega en el real: lo que se mide es qué le pide cada guard, no qué contesta.
  fakeCommand(bin, 'git', `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${REAL_GIT}' "$@"\n`)
  const env = { ...process.env, ...REVIEWER, PATH: `${bin}:${process.env.PATH}`, OPS_ROOT: at.two }
  // Con la carpeta de la sesión que corre la suite, el guard de la instancia no sería el más cercano y no juzgaría.
  delete env.CLAUDE_PROJECT_DIR
  const asked = (group, input) => {
    fs.writeFileSync(log, '')
    spawnSync(process.execPath, [RUN, group], { input: JSON.stringify({ cwd: at.two, ...input }), env })
    return fs.readFileSync(log, 'utf8').split('\n').filter(Boolean)
  }
  return { at, asked, reviewed: path.join(at.tree, at.rel), planning: path.join(at.two, 'planning', 'notas.md') }
}

test('ningún grupo de guards pide fetch, pull, push, ls-remote ni clone, con una revisión en curso', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const { asked, reviewed } = reviewing(`625-offline-${mode}`, mode)
    const input = { session_id: `s-${mode}`, hook_event_name: 'Stop', prompt: 'seguí',
      tool_name: 'mcp__jira__createIssue',
      tool_input: { file_path: reviewed, content: 'x\n', command: `printf x > ${reviewed}` } }
    let total = 0
    for (const group of Object.keys(hookGroups)) {
      const calls = asked(group, input)
      total += calls.length
      assert.deepEqual(calls.filter((one) => NETWORK.test(one)), [], `${mode} ${group}`)
    }
    assert.ok(total > 0, `${mode}: el git que anota no se llamó nunca, así que no midió nada`)
    assert.ok(asked('pre-files', input).some((one) => REVIEW_READ.test(one)), `${mode}: la revisión se leyó`)
  }
})

test('una escritura a planning/ con un WIP de revisión no lee la revisión; una a su árbol, sí', () => {
  for (const mode of ['sidecar', 'embedded']) {
    const { asked, reviewed, planning } = reviewing(`625-n5-${mode}`, mode)
    const reads = (group, toolInput) => asked(group, { tool_input: toolInput }).filter((one) => REVIEW_READ.test(one))
    assert.deepEqual(reads('pre-files', { file_path: planning, content: 'x\n' }), [], mode)
    assert.deepEqual(reads('pre-shell', { command: `printf x > ${planning}` }), [], mode)
    assert.notDeepEqual(reads('pre-files', { file_path: reviewed, content: 'x\n' }), [], mode)
    assert.notDeepEqual(reads('pre-shell', { command: `printf x > ${reviewed}` }), [], mode)
  }
})
