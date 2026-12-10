'use strict'

// Qué dice `check` de las líneas de `.ops-approval` que una nota al final dejó sin efecto.

const { tempRoot, run } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Caso 676. Una nota con ` @ ` o un email no se confunde con un lugar, y ni el `#` propio de un comando sin lugar ni el
// de un nombre que todavía no existe se dan por muertos.
test('check nombra la línea con un comentario al final, que ya no aprueba nada', () => {
  const base = tempRoot('cauce-aprobacion-comentario-')
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar', '--no-install']).status, 0)
  const planning = path.join(target, 'planning')
  const file = path.join(planning, 'rules', 'system', 'conduct.md')
  const dead = [`${file} # pedido por @ ana`, `push origin feat @ ${target} # ok de ana@x.com`, `read ${file} # nota`,
    'src/x.js # nota', 'push origin feat # ok', `escribe ${file} # ok`]
  const live = [`git reset --hard HEAD~1 # token=x @ ${target}`, 'kubectl apply -f k8s/ # canary', file,
    `push origin feat/x#1 @ ${target}`,
    `git reset --hard HEAD~1 # ver @ /tmp # otro @ ${target}`, `escribe ${path.join(planning, 'c#', 'nuevo#1.md')}`]
  fs.writeFileSync(path.join(planning, '.ops-approval'), `# aprobado por X\n${[...dead, ...live].join('\n')}\n`)
  const said = run(['check', planning])
  const stated = said.stderr + said.stdout
  const quoted = dead.join(', ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  assert.equal(said.status, 0)
  assert.match(stated, new RegExp(`6 línea\\(s\\) con un comentario al final, que ya no aprueban nada: ${quoted}\\.`))
  assert.match(stated, /ops-approval: 6 ruta\(s\) aprobadas y sin borrar/)
})
