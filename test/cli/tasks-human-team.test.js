'use strict'

// Caso 685: una acción humana puede ser de un equipo, con `for: <equipo>` o, sin `for`, por vivir en el `human/` de
// ese equipo. Quien está en él la ve como suya, y `check` no avisa ese `for`.

const { run } = require('../support/environment')
const { WHO, write, machines, rev } = require('../support/tasks-bench')
const fs = require('node:fs')
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const TEAM = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] }, carla: { ids: ['carla@example.com'], teams: ['envios'] } },
roles: { aprueba: ['beto'], despacha: ['beto', 'carla'] } }
const ANA = { CAUCE_OWNER: 'ana@example.com', CAUCE_RUNNER: 'r1' }
const OTHER = { CAUCE_OWNER: 'beto@example.com', CAUCE_RUNNER: 'r2' }
const action = (task, to) => `---\ntask: ${task}\nstatus: pendiente\norigin: manual\n${to ? `for: ${to}\n` : ''}`
  + `---\nDecidir ${task}.\n`
const as = (who, ops, args) => run(args, ops, { ...WHO, ...who })
const said = (result) => `${result.stdout}\n${result.stderr}`

test('una acción para un equipo es de quien está en él, y check no la avisa', () => {
  const at = machines('human-team', 'sidecar', { people: TEAM })
  write(at.a, 'teams/pagos/human/ana.medio.md', action('medio', 'pagos'))
  write(at.a, 'teams/pagos/human/ana.sinfor.md', action('sinfor', ''))
  write(at.a, 'global/human/ana.global.md', action('global', ''))
  write(at.a, 'global/human/ana.envios.md', action('envios', 'envios'))
  write(at.a, 'teams/pagos/human/ana.firma.md', action('firma', 'aprueba'))
  write(at.a, 'people/ana/human/propia.md', action('propia', ''))
  const checked = as(ANA, at.one, ['check', path.join(at.one, 'planning')])
  assert.equal(checked.status, 0, said(checked))
  assert.doesNotMatch(said(checked), /for «pagos»|for «envios»/, 'un equipo del registro no es un for desconocido')
  const now = as(ANA, at.one, ['tasks', 'sync', at.one, '--now'])
  assert.equal(now.status, 0, said(now))
  assert.equal(as(OTHER, at.two, ['tasks', 'sync', at.two]).status, 0)
  const seen = as(OTHER, at.two, ['context', path.join(at.two, 'planning')])
  assert.equal(seen.status, 0, said(seen))
  assert.match(seen.stdout, /^HUMAN {2}medio: Decidir medio\. \(para vos, como pagos\)$/m)
  assert.match(seen.stdout, /^HUMAN {2}sinfor: Decidir sinfor\. \(para vos, como pagos\)$/m, 'sin for, la del equipo')
  assert.match(seen.stdout, /^HUMAN {2}global: Decidir global\.$/m, 'sin for en global no es de nadie en particular')
  assert.match(seen.stdout, /^HUMAN {2}envios: Decidir envios\.$/m, 'de otro equipo no es suya')
  assert.match(seen.stdout, /^HUMAN {2}firma: Decidir firma\. \(para vos, como aprueba\)$/m,
    'el for le gana a la carpeta')
  const json = JSON.parse(as(OTHER, at.two, ['context', path.join(at.two, 'planning'), '--json']).stdout)
  assert.equal(json.humanActions.find((one) => one.task === 'sinfor').for, 'pagos',
    'el asignado se lee igual en --json')
  assert.equal(json.humanActions.find((one) => one.task === 'global').for, undefined)
  // Quien la ve como suya la puede cerrar: el sync de su máquina publica el cambio de status.
  for (const rel of ['teams/pagos/human/ana.medio.md', 'teams/pagos/human/ana.sinfor.md']) {
    const file = path.join(at.b, rel)
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('status: pendiente', 'status: resuelta'))
  }
  const before = rev(at.remote, 'tasks')
  const closed = as(OTHER, at.two, ['tasks', 'sync', at.two, '--now'])
  assert.equal(closed.status, 0, said(closed))
  assert.notEqual(rev(at.remote, 'tasks'), before, 'el cierre salió')
  assert.doesNotMatch(said(closed), /ajen|foreign/, said(closed))
  const own = JSON.parse(as(ANA, at.one, ['context', path.join(at.one, 'planning'), '--json']).stdout)
  assert.equal(own.humanActions.find((one) => one.task === 'propia').for, undefined,
    'una carpeta personal no es equipo')
})

// Caso 713: con una persona, un rol y un equipo en for; lo resuelto y lo global no se avisan.
test('check avisa una acción en el human/ de un equipo que no lee nadie a quien va dirigida', () => {
  const at = machines('713-human-reader', 'sidecar', { people: TEAM })
  const warned = {
    'teams/pagos/human/ana.rutas.md': ['carla', 'carla no lee teams/pagos/human/: va en teams/envios/human/ o en '
      + 'global/human/'],
    'teams/envios/human/ana.firma.md': ['aprueba', 'nadie de «aprueba» lee teams/envios/human/: va en '
      + 'teams/pagos/human/ o en global/human/'],
    'teams/envios/human/ana.equipo.md': ['pagos', 'nadie de «pagos» lee teams/envios/human/: va en teams/pagos/human/ '
      + 'o en global/human/'],
  }
  const quiet = { 'teams/envios/human/ana.reparto.md': 'despacha', 'teams/envios/human/ana.bien.md': 'carla',
    'teams/envios/human/ana.mismo.md': 'envios', 'global/human/ana.g.md': 'carla', 'teams/pagos/human/ana.sin.md': '' }
  for (const [rel, [to]] of Object.entries(warned)) write(at.a, rel, action(path.basename(rel, '.md'), to))
  for (const [rel, to] of Object.entries(quiet)) write(at.a, rel, action(path.basename(rel, '.md'), to))
  write(at.a, 'teams/pagos/human/ana.hecha.md', action('hecha', 'carla').replace('pendiente', 'resuelta'))
  const checked = as(ANA, at.one, ['check', path.join(at.one, 'planning')])
  assert.equal(checked.status, 0, said(checked))
  for (const [rel, [, text]] of Object.entries(warned)) {
    assert.ok(said(checked).includes(`⚠ ${rel}: ${text}\n`), `${rel}\n${said(checked)}`)
  }
  for (const rel of [...Object.keys(quiet), 'teams/pagos/human/ana.hecha.md']) {
    assert.ok(!said(checked).includes(`⚠ ${rel}:`), `${rel}: alguien a quien va dirigida la lee`)
  }
  assert.equal((said(checked).match(/^⚠ .* lee (teams|global)\//gm) || []).length, 3, said(checked))
})
