'use strict'

// Caso 625: dentro del árbol de tareas, el guard de límites le pregunta a la tabla de §7 por la ruta (`byHand`, en
// `publishable.js`), y los dos guards contestan igual. Lo que la tabla abre y lo escriben sólo los comandos —reclamos,
// `archive/`, crear una entrada de `done/`, borrar lo ajeno— frena nombrando el comando (decisión 1). En embebido y en
// sidecar, que llegan al árbol por caminos distintos: una raíz que no lo contiene y la `..` que sí.

const { blocked, messageOf } = require('../support/hooks-harness')
const { write, instance, sidecar, withOwner, at } = require('../support/tree-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { execute } = require('../../engine/hooks/run')

const RUN = path.resolve(__dirname, '..', '..', 'engine', 'hooks', 'run.js')

const PEOPLE = { people: { ana: { ids: ['ana@example.com'], teams: ['pagos'] },
  beto: { ids: ['beto@example.com'], teams: ['pagos'] }, lidia: { ids: ['lidia@example.com'], teams: ['pagos'] },
  zoe: { ids: ['zoe@example.com'], teams: ['otro'] } }, leads: { pagos: ['lidia'] } }
const human = (forWho) => `---\ntask: cobrar\nstatus: pendiente\nfor: ${forWho}\n---\n\nDar acceso.\n`
const milestone = (id) => `---\norder: 1\nowner: ${id.split('.')[0]}\n---\n\n## Hito ${id} — H\n\n`
  + '- [ ] **cobrar** [lite] — Cobra. _Aceptación: anda._ (service: api)\n'
const claim = (id, owner) => `---\nmilestone: ${id}\nowner: ${owner}\nstarted: 2026-12-01\n---\n`

function bench(mode) {
  const made = mode === 'sidecar' ? sidecar(true, 'tree-table-sidecar') : instance('tree-table-embedded')
  write(path.join(made.ops, 'organization', 'people.json'), JSON.stringify(PEOPLE))
  const tree = path.join(made.root, 'acme-ops-tasks')
  const seed = {
    'people/ana/notes/x.md': 'nota\n',
    'teams/pagos/human/beto.dar-acceso.md': human('ana'),
    'teams/pagos/human/beto.otra.md': human('beto'),
    'teams/pagos/human/lidia.para-ana.md': human('ana'),
    'teams/pagos/human/ana.propia.md': human('beto'),
    'teams/pagos/backlog/beto.cobros.md': milestone('beto.cobros'),
    'teams/pagos/backlog/beto.liquidar.md': milestone('beto.liquidar'),
    'claims/beto.liquidar.md': claim('beto.liquidar', 'lidia'),
    'teams/pagos/inbox/ideas/beto.x.md': 'idea\n',
    'teams/otro/backlog/ana.viejo.md': milestone('ana.viejo'),
    'done/cobrar.md': '- [x] **cobrar** — Cobra\n  acept: anda.\n  owner: ana\n  fecha: 2026-12-01\n',
  }
  for (const [rel, text] of Object.entries(seed)) write(path.join(tree, rel), text)
  return { ...made, tree, rel: (rel) => path.join(tree, rel) }
}
const MODES = ['embedded', 'sidecar']
const IN_TREE = /dentro del árbol de tareas/
const as = (who, fn) => withOwner(`${who}@example.com`, fn)
const edit = (file) => ({ file_path: file, old_string: 'pendiente', new_string: 'hecha' })
const opens = (b, rel, input = { file_path: b.rel(rel), content: 'x\n' }) => assert.doesNotThrow(
  () => execute('workspace-boundary', { cwd: b.ops, tool_input: input }), rel)
const refuses = (b, rel, why) => {
  blocked('workspace-boundary', at(b.ops, b.rel(rel)), IN_TREE)
  blocked('workspace-boundary', at(b.ops, b.rel(rel)), why)
}
const shell = (b, command) => ({ cwd: b.ops, tool_input: { command: command.replace(/TREE/g, b.tree) } })
const shellOpens = (b, command) => assert.doesNotThrow(() => execute('shell-boundary', shell(b, command)), command)
const shellRefuses = (b, command, why) => blocked('shell-boundary', shell(b, command), why)

test('ana escribe su acción humana para beto en teams/pagos/human/ana.x.md, y lo que lleva su prefijo', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      for (const rel of ['teams/pagos/human/ana.x.md', 'teams/pagos/inbox/ideas/ana.una.md',
        'teams/pagos/backlog/ana.nuevo.md', 'global/human/ana.g.md', 'global/inbox/ideas/ana.g.md']) {
        opens(b, rel)
      }
      shellOpens(b, 'printf x > TREE/teams/pagos/human/ana.x.md')
      shellOpens(b, 'rm TREE/teams/pagos/human/ana.propia.md')
    })
  }
})

test('ana no escribe teams/pagos/human/beto.otra.md ni la carpeta de beto, y lo dice', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      refuses(b, 'teams/pagos/human/beto.otra.md', /beto\.otra\.md.*es de beto/)
      refuses(b, 'people/beto/notes/x.md', /es de beto/)
      shellRefuses(b, 'printf x > TREE/teams/pagos/human/beto.otra.md', /es de beto/)
      shellRefuses(b, 'rm TREE/teams/pagos/human/beto.otra.md', /lo de beto lo borra su dueño/)
    })
  }
})

test('una ruta que ninguna fila nombra frena', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      for (const rel of ['inventado/x.md', '.gitignore', '.github/workflows/x.yml', 'teams/pagos/otra/ana.x.md']) {
        refuses(b, rel, /ninguna fila/)
      }
    })
  }
})

// Caso 726: `mkdir` crea una carpeta, y se juzga como carpeta: pasa la que forma una ruta que la tabla abre.
test('ana crea con mkdir las carpetas donde la tabla le abre algo, y no las demás', () => {
  const FOLDER = /es una carpeta que no forma ninguna ruta/
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      for (const rel of ['teams/envios/human', 'teams/pagos/human', 'global/human', 'people/ana/human', 'people',
        'teams/pagos/backlog', 'teams/pagos/inbox/deuda', 'global/inbox', 'teams/nuevo', 'teams', 'global']) {
        shellOpens(b, `mkdir -p TREE/${rel}`)
      }
      shellOpens(b, 'mkdir -p TREE/teams/envios/human && printf x > TREE/teams/envios/human/ana.p.md')
      shellOpens(b, 'cd TREE && mkdir -p teams/envios/human global/human')
      shellRefuses(b, 'cd TREE && mkdir -p teams/pagos/human people/beto/k', /es de beto/)
      // `claims/zz.md`, que esto también crea, sería un reclamo fantasma.
      shellRefuses(b, 'mkdir -p TREE/claims/zz.md/../../teams/pagos/human', /ninguna fila/)
      shellRefuses(b, 'mkdir -p TREE/people/beto/x', /es de beto/)
      shellRefuses(b, 'mkdir TREE/claims/x', /ops claim/)
      shellRefuses(b, 'mkdir TREE/archive/2026-12-01', /ops tasks sync/)
      shellRefuses(b, 'mkdir TREE/done/x', /ops done/)
      for (const rel of ['teams/pagos/otra', 'teams/pagos/human/ana.x.md', 'teams/pagos/inbox/deuda/x',
        'teams/pagos/human/x', 'global/otra', 'inventado']) {
        shellRefuses(b, `mkdir -p TREE/${rel}`, FOLDER)
      }
      shellRefuses(b, 'touch TREE/teams/pagos/human/x', /ninguna fila/)
      shellRefuses(b, 'mkdir -p TREE/teams/envios/human && printf x > TREE/teams/envios/human/beto.p.md', /es de beto/)
      // El consejo del inbox es para un hito ajeno, y no acompaña a lo demás.
      assert.doesNotMatch(messageOf('shell-boundary', shell(b, 'mkdir TREE/teams/pagos/otra')), /hito ajeno/)
      assert.doesNotMatch(messageOf('shell-boundary', shell(b, 'mkdir TREE/claims/x')), /hito ajeno/)
      shellRefuses(b, 'printf x > TREE/teams/pagos/backlog/beto.cobros.md', /es de beto.*hito ajeno/s)
    })
  }
})

test('ana no edita el hito de beto sin reclamo; con el reclamo de ana, sí', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      refuses(b, 'teams/pagos/backlog/beto.cobros.md', /es de beto/)
      refuses(b, 'teams/pagos/backlog/beto.liquidar.md', /el hito beto\.liquidar lo tiene reclamado lidia/)
      write(b.rel('claims/beto.cobros.md'), claim('beto.cobros', 'ana'))
      opens(b, 'teams/pagos/backlog/beto.cobros.md')
      shellOpens(b, 'printf x > TREE/teams/pagos/backlog/beto.cobros.md')
    })
  }
})

test('ana edita (Edit) la acción de beto dirigida a ella; beto no edita la acción de lidia dirigida a ana', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    const rel = 'teams/pagos/human/beto.dar-acceso.md'
    as('ana', () => opens(b, rel, edit(b.rel(rel))))
    as('beto', () => refuses(b, 'teams/pagos/human/lidia.para-ana.md', /es de lidia/))
  }
})

test('ana escribe people/ana/scratch/x.md', () => {
  for (const mode of MODES) as('ana', () => opens(bench(mode), 'people/ana/scratch/x.md'))
})

test('ana no escribe claims/ana.h.md a mano; ops claim sí', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      refuses(b, 'claims/ana.h.md', /ops claim/)
      refuses(b, 'claims/beto.liquidar.md', /ops claim/)
      shellOpens(b, 'node tools/ops.js claim planning beto.cobros')
    })
  }
})

test('ana no mueve people/ana/notes/x.md a archive/<fecha>/ a mano', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      refuses(b, 'archive/2026-12-01/people/ana/notes/x.md', /ops tasks sync/)
      shellRefuses(b, 'mv TREE/people/ana/notes/x.md TREE/archive/2026-12-01/people/ana/notes/x.md', /ops tasks sync/)
    })
  }
})

test('lidia no borra teams/pagos/inbox/ideas/beto.x.md con rm', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('lidia', () => shellRefuses(b, 'rm TREE/teams/pagos/inbox/ideas/beto.x.md', /lo de beto lo borra su dueño/))
  }
})

test('ana edita done/cobrar.md con owner: ana, y no crea done/nueva.md a mano', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      opens(b, 'done/cobrar.md', edit(b.rel('done/cobrar.md')))
      refuses(b, 'done/nueva.md', /ops done/)
    })
    as('beto', () => refuses(b, 'done/cobrar.md', /es de ana/))
  }
})

test('en un equipo ajeno ana crea inbox y human, no un hito; el que ya era suyo lo sigue editando', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    as('ana', () => {
      refuses(b, 'teams/otro/backlog/ana.h.md', /en un equipo tuyo/)
      refuses(b, 'global/backlog/ana.global.md', /quien lidera lo global/)
      opens(b, 'teams/otro/inbox/ideas/ana.x.md')
      opens(b, 'teams/otro/human/ana.h.md')
      opens(b, 'teams/otro/backlog/ana.viejo.md')
    })
  }
})

test('un apply_patch que renombra la acción de beto dirigida a ana la borra, y eso no se abre', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    const from = b.rel('teams/pagos/human/beto.dar-acceso.md')
    const lines = ['*** Begin Patch', `*** Update File: ${from}`, `*** Move to: ${b.rel('people/ana/robada.md')}`,
      '@@', '-status: pendiente', '+status: hecha', '*** End Patch']
    for (const patch of [lines.join('\n'), lines.join('\r\n')]) {
      const input = { cwd: b.ops, tool_input: { patch } }
      as('ana', () => blocked('workspace-boundary', input, /lo de beto lo borra su dueño/))
    }
  }
})

// En un proceso aparte y con tope: si el guard vuelve a colgarse, se llevaría la suite.
test('un FIFO en la carpeta propia no cuelga al guard ni deja pasar la escritura ajena del mismo comando', () => {
  for (const mode of MODES) {
    const b = bench(mode)
    const fifo = b.rel('people/ana/f.md')
    assert.equal(spawnSync('mkfifo', [fifo]).status, 0)
    const command = `printf x > ${fifo}; printf y > ${b.rel('people/beto/notes/x.md')}`
    const env = { ...process.env, CAUCE_OWNER: 'ana@example.com' }
    delete env.CLAUDE_PROJECT_DIR
    const ran = spawnSync(process.execPath, [RUN, 'pre-shell'], { env, timeout: 10_000, encoding: 'utf8',
      input: JSON.stringify({ cwd: b.ops, tool_name: 'Bash', tool_input: { command } }) })
    assert.equal(ran.signal, null, `${mode}: el guard no terminó`)
    assert.equal(ran.status, 2, `${mode}: ${ran.stderr}`)
    assert.match(ran.stderr, /es de beto/)
  }
})
