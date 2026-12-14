'use strict'

// Caso 598: una prueba por cada fila de lo que `publishable` deja publicar, sin disco ni git.

const test = require('node:test')
const assert = require('node:assert/strict')
const { publishable, classify, ownerOfPath, consolidated, byHand, closesWhy, missingReview } =
  require('../../engine/planning/publishable')

const ANA = { key: 'ana', teams: ['pagos'], leads: [], roles: ['qa'] }
const LEAD = { ...ANA, leads: ['pagos'] }
const claim = (owner, started = '2026-11-20') => `---\nowner: ${owner}\nmachine: m1\nstarted: ${started}\n---\n`
const entry = (owner, reviewer = '') => `- [x] **cobrar** — Cobrar\n  acept: anda.\n  owner: ${owner}\n`
  + `${reviewer ? `  reviewer: ${reviewer}\n` : ''}`
const human = (status, forWho = 'ana') => `---\ntask: cobrar\nfor: ${forWho}\nstatus: ${status}\n---\n\n`
  + 'Firmá el contrato.\n'
const tree = (fields = {}) => ({ claims: new Map(), scopes: new Map(), holders: new Map(), ...fields })
const of = (rel, fields) => publishable(rel, { me: ANA, ...fields })

test('lo de la carpeta propia es own; lo de otra persona, lo de scratch y una ruta sin fila son foreign', () => {
  assert.equal(of('people/ana/notes/m1.md', { after: 'x' }), 'own')
  assert.equal(of('people/ana/notes/m1.md', { before: 'x' }), 'own', 'borrar lo propio')
  assert.equal(of('people/beto/notes/m1.md', { after: 'x' }), 'foreign')
  assert.equal(of('people/ana/scratch/borrador.md', { after: 'x' }), 'foreign')
  for (const rel of ['.gitignore', 'MOVED.md', 'roadmap/epic-001.md', 'teams/pagos/otra/ana.x.md', 'people/ana',
    'claims/sub/ana.h.md', 'people/ana/../beto/x']) {
    assert.equal(of(rel, { after: 'x' }), 'foreign', rel)
  }
  assert.equal(publishable('people/ana/x', { after: 'x' }), 'foreign', 'sin «yo» nada es propio')
  assert.equal(of('people/ana/x', {}), 'foreign', 'sin ningún lado no hay cambio')
})

test('lo compartido con la clave propia adelante es own; con otra clave, foreign', () => {
  for (const rel of ['teams/pagos/backlog/ana.cobros.md', 'teams/pagos/inbox/ideas/ana.una.md',
    'teams/pagos/human/ana.firma.md']) {
    assert.equal(of(rel, { after: 'x' }), 'own', rel)
    assert.equal(of(rel.replace('/ana.', '/beto.'), { after: 'x' }), 'foreign', rel)
  }
  assert.equal(of('teams/pagos/backlog/sin-clave.md', { after: 'x' }), 'foreign')
})

test('un hito global lo crea sólo quien lidera lo global; editar el propio ya creado sí se puede', () => {
  assert.equal(of('global/backlog/ana.plan.md', { after: 'x' }), 'foreign')
  assert.equal(publishable('global/backlog/ana.plan.md', { me: { ...ANA, leads: ['global'] }, after: 'x' }), 'own')
  assert.equal(of('global/backlog/ana.plan.md', { before: 'x', after: 'y' }), 'own')
})

test('el hito compartido que reclamé es exception:claimed-milestone; reclamado por otro, ni su dueño lo toca', () => {
  const rel = 'teams/pagos/backlog/beto.cobros.md'
  assert.equal(of(rel, { before: 'x', after: 'y', tree: tree({ claims: new Map([['beto.cobros', 'ana']]) }) }),
    'exception:claimed-milestone')
  assert.equal(of(rel, { before: 'x', after: 'y' }), 'foreign', 'sin reclamo es de quien lo planificó')
  assert.equal(of('teams/pagos/backlog/ana.cobros.md', { before: 'x', after: 'y',
    tree: tree({ claims: new Map([['ana.cobros', 'beto']]) }) }), 'foreign')
})

test('claims/<hito>.md con owner mío es exception:claim al crearlo, moverlo y borrarlo; con otro, foreign', () => {
  assert.equal(of('claims/beto.cobros.md', { after: claim('ana') }), 'exception:claim', 'crear')
  assert.equal(of('claims/beto.cobros.md', { before: claim('ana'), after: claim('ana').replace('m1', 'm2-otra') }),
    'exception:claim', 'editar machine con --here')
  assert.equal(of('claims/beto.cobros.md', { before: claim('ana').replace('machine: m1\n', ''),
    after: claim('ana').replace('m1', 'm2-otra') }),
    'exception:claim', 'sumar machine a un reclamo de antes del 602')
  // Editarlo es pasarlo de máquina y nada más (caso 602): otra fila cambiada, aun con la máquina, no sale.
  assert.equal(of('claims/beto.cobros.md', { before: claim('ana'), after: claim('ana', '2026-11-27') }), 'foreign',
    'cambiar started')
  const moved = claim('ana').replace('m1', 'm2-otra')
  assert.equal(of('claims/beto.cobros.md', { before: claim('ana'), after: `${moved}otro\n` }), 'foreign',
    'machine y el cuerpo')
  const mixed = claim('ana').replace('m1', 'm2-otra owner: beto')
  assert.equal(of('claims/beto.cobros.md', { before: claim('ana'), after: mixed }), 'foreign',
    'machine con otro texto adentro')
  const legacy = claim('ana').replace('machine: m1\n', '')
  assert.equal(of('claims/beto.cobros.md', { before: legacy, after: `${legacy}machine: zz\n` }), 'foreign',
    'una línea machine en el cuerpo')
  const noted = `${legacy}\nmachine: la del cuerpo no cuenta\n`
  const fronted = noted.replace('started:', 'machine: m2-otra\nstarted:')
  assert.equal(of('claims/beto.cobros.md', { before: noted, after: fronted }), 'exception:claim',
    'la del frontmatter se agrega aunque el cuerpo nombre otra')
  assert.equal(of('claims/beto.cobros.md', { before: claim('ana') }), 'exception:claim', 'soltar')
  assert.equal(of('claims/beto.cobros.md', { after: claim('beto') }), 'foreign')
  assert.equal(of('claims/beto.cobros.md', { before: claim('beto'), after: claim('ana') }), 'foreign', 'quitarlo')
  assert.equal(of('claims/beto.cobros.md', { before: claim('beto') }), 'foreign', 'soltar el ajeno')
})

test('sin la edad leída del árbol integrado, quien lidera el alcance no suelta el reclamo de otra persona', () => {
  // La fila es del caso 618 y juzga con `activity` (`publishable-leads.test.js`). Sin ella, aunque el árbol diga un
  // alcance liderado y una fecha vieja de otra forma, la cierra el defecto (R27).
  const old = { tree: tree({ scopes: new Map([['beto.cobros', 'teams/pagos']]) }), today: '2026-11-27' }
  assert.equal(publishable('claims/beto.cobros.md', { me: LEAD, ...old, before: claim('beto', '2026-01-01') }),
    'foreign')
})

test('done/ con owner mío es own; el cierre de quien revisa pasa sólo con owner de quien tiene el hito', () => {
  const holders = new Map([['cobrar', ['beto']]])
  const reviews = new Set(['beto/cobrar'])
  assert.equal(of('done/cobrar.md', { after: entry('ana') }), 'own')
  assert.equal(of('done/cobrar.md', { before: entry('ana'), after: `${entry('ana')}  status: consolidated\n` }), 'own')
  assert.equal(of('done/cobrar.md', { after: entry('beto', 'ana'), tree: tree({ holders, reviews }) }),
    'exception:done-reviewer')
  // Y sólo de una tarea que su dueño publicó en Review (caso 601).
  assert.equal(of('done/cobrar.md', { after: entry('beto', 'ana'), tree: tree({ holders }) }), 'foreign',
    'sin la reserva en Review')
  assert.equal(of('done/cobrar.md', { after: entry('beto', 'ana'), tree: tree({ holders,
    reviews: new Set(['carla/cobrar']) }) }), 'foreign', 'la reserva en Review es de otra persona')
  assert.equal(of('done/cobrar.md', { after: entry('carla', 'ana'), tree: tree({ holders }) }), 'foreign',
    'owner que no tiene el hito')
  assert.equal(of('done/cobrar.md', { after: entry('beto'), tree: tree({ holders }) }), 'foreign',
    'sin reviewer propio')
  assert.equal(of('done/cobrar.md', { after: entry('beto', 'carla'), tree: tree({ holders }) }), 'foreign')
  assert.equal(of('done/cobrar.md', { before: entry('beto', 'ana'), after: entry('beto', 'ana'),
    tree: tree({ holders }) }), 'foreign', 'después de crearla la edita su owner')
})

// Caso 719: `holders` trae todos los hitos de un slug, y basta uno de otra persona.
test('con el slug también en el hito de otra persona, la entrada nueva no es propia aunque esté en el mío', () => {
  const both = tree({ holders: new Map([['cobrar', ['ana', 'beto']]]), own: () => new Set(['cobrar']) })
  assert.equal(of('done/cobrar.md', { after: entry('ana'), tree: both }), 'foreign')
  const reversed = tree({ holders: new Map([['cobrar', ['beto', 'ana']]]) })
  assert.equal(of('done/cobrar.md', { after: entry('ana'), tree: reversed }), 'foreign',
    'el orden de las rutas no cuenta')
  assert.match(closesWhy('done/cobrar.md', { me: ANA, after: entry('ana'), tree: both }),
    /^cobrar está en un hito de beto: esta entrada la cerraría también ahí\. Si es otra tarea/)
  const why = (holders) => closesWhy('done/cobrar.md', { me: ANA, after: entry('ana'),
    tree: tree({ holders: new Map([['cobrar', holders]]) }) })
  assert.match(why(['beto', 'beto']), /^cobrar está en un hito de beto: /, 'cada persona una vez')
  assert.match(why(['ana', '']), /^cobrar está en un hito compartido que nadie reclamó: /)
  assert.match(why(['', 'beto']), /^cobrar está en un hito de beto y en un hito compartido que nadie reclamó: /)
  // Quien revisa con el choque: el motivo lo nombra y dice la salida, no un «es de beto» sin explicación.
  const reviewing = (holders) => closesWhy('done/cobrar.md', { me: ANA, after: entry('beto', 'ana'),
    tree: tree({ holders: new Map([['cobrar', holders]]), reviews: new Set(['beto/cobrar']) }) })
  const exit = 'este cierre la cerraría también ahí. Si son tareas distintas con el mismo nombre, hay que '
    + 'renombrarlas, en su hito y en done/, hasta que quede en un solo hito'
  assert.equal(reviewing(['beto', 'carla', 'dani']), `cobrar está en el hito de beto y en un hito de carla y en un `
    + `hito de dani: ${exit}`, 'con tres hitos no son «las dos»')
  assert.equal(reviewing(['beto', 'carla']), `cobrar está en el hito de beto y en un hito de carla: ${exit}`)
  assert.equal(reviewing(['ana', 'beto']), `cobrar está en el hito de beto y en un hito tuyo: ${exit}`)
  assert.equal(reviewing(['beto', '', '']), `cobrar está en el hito de beto y en un hito compartido que nadie `
    + `reclamó: ${exit}`)
  assert.equal(reviewing(['beto']), '', 'sin choque no hay motivo que dar')
  assert.equal(reviewing(['carla', 'dani']), '', 'ni cuando beto no tiene el hito')
  const mine = tree({ holders: new Map([['cobrar', ['ana', 'ana']]]) })
  assert.equal(of('done/cobrar.md', { after: entry('ana'), tree: mine }), 'own', 'dos hitos míos no frenan nada')
  const third = { holders: new Map([['cobrar', ['beto', 'carla']]]), reviews: new Set(['beto/cobrar']) }
  assert.equal(of('done/cobrar.md', { after: entry('beto', 'ana'), tree: tree(third) }), 'foreign',
    'quien revisa tampoco cierra la de un tercero')
  const shared = { holders: new Map([['cobrar', ['beto', '']]]), reviews: new Set(['beto/cobrar']) }
  assert.equal(of('done/cobrar.md', { after: entry('beto', 'ana'), tree: tree(shared) }), 'foreign',
    'ni la de un hito compartido que nadie reclamó')
  const nowhere = tree({ holders: new Map(), reviews: new Set(['beto/cobrar']) })
  assert.equal(of('done/cobrar.md', { after: entry('beto', 'ana'), tree: nowhere }), 'foreign',
    'ni la de una tarea que no está en ningún hito de su owner')
  assert.equal(missingReview('done/cobrar.md', { me: ANA, after: entry('beto', 'ana'), tree: tree({ ...third,
    reviews: new Set() }) }), '', 'y no dice que falta una Review que no la habilitaría')
})

test('el inbox ajeno lo borra quien lidera el alcance o quien lo promueve a un hito que publica', () => {
  const rel = 'teams/pagos/inbox/ideas/beto.cobrar-en-cuotas.md'
  assert.equal(publishable(rel, { me: LEAD, before: 'x' }), 'exception:inbox-lead')
  assert.equal(publishable(rel, { me: LEAD, before: 'x', after: 'y' }), 'foreign', 'editarlo no')
  assert.equal(of(rel, { before: 'x' }), 'foreign')
  const promoted = [{ path: 'teams/pagos/backlog/ana.cobros.md',
    after: '- [ ] **cobrar-en-cuotas** [lite] — Cobra. _Aceptación: anda._ (service: api)\n' }]
  assert.equal(of(rel, { before: 'x', edited: promoted }), 'exception:inbox-promote')
  assert.equal(of(rel, { before: 'x', edited: [{ ...promoted[0], path: 'teams/otro/backlog/ana.cobros.md' }] }),
    'foreign', 'promovida a otro alcance')
  assert.equal(of(rel, { before: 'x', edited: [{ ...promoted[0], before: promoted[0].after }] }), 'foreign',
    'el nombre ya estaba en el hito: no es lo que se agregó')
  assert.equal(of(rel, { before: 'x', edited: [{ ...promoted[0], after: 'cobrar-en-cuotas, dicho en prosa\n' }] }),
    'foreign', 'nombrarla no es sumarla como tarea')
  const rows = [{ path: rel, before: 'x', after: null },
    { path: promoted[0].path, before: null, after: promoted[0].after }]
  assert.equal(classify(rows, { me: ANA }).get(rel), 'exception:inbox-promote', 'classify ve el hito de la misma tanda')
  assert.equal(classify([rows[0]], { me: ANA }).get(rel), 'foreign')
})

test('human/ ajeno: la persona o el rol de for: cambia sólo status; cualquier otro cambio es foreign', () => {
  const rel = 'teams/pagos/human/beto.firma.md'
  assert.equal(of(rel, { before: human('pendiente'), after: human('resuelta') }), 'exception:human-status')
  assert.equal(of(rel, { before: human('pendiente', 'qa'), after: human('resuelta', 'qa') }), 'exception:human-status',
    'por el rol')
  assert.equal(of(rel, { before: human('pendiente', 'carla'), after: human('resuelta', 'carla') }), 'foreign')
  assert.equal(of(rel, { before: human('pendiente'), after: `${human('resuelta')}Y algo más.\n` }), 'foreign')
  assert.equal(of(rel, { before: human('pendiente'), after: human('pendiente').replace('for: ana', 'for: beto') }),
    'foreign')
  assert.equal(of(rel, { before: human('pendiente') }), 'foreign', 'borrarla no')
})

test('human/ ajeno de un equipo: quien está en él cambia su status, con for del equipo o sin for (caso 685)', () => {
  const rel = 'teams/pagos/human/beto.firma.md'
  const bare = (status) => human(status).replace('for: ana\n', '')
  assert.equal(of(rel, { before: human('pendiente', 'pagos'), after: human('resuelta', 'pagos') }),
    'exception:human-status')
  assert.equal(of(rel, { before: bare('pendiente'), after: bare('resuelta') }), 'exception:human-status', 'sin for')
  assert.equal(of(rel, { before: human('pendiente', 'envios'), after: human('resuelta', 'envios') }), 'foreign')
  assert.equal(of('global/human/beto.firma.md', { before: bare('pendiente'), after: bare('resuelta') }), 'foreign',
    'sin for en global no es de nadie')
  assert.equal(of('teams/envios/human/beto.firma.md', { before: bare('pendiente'), after: bare('resuelta') }),
    'foreign', 'sin for en otro equipo')
  assert.equal(of(rel, { before: bare('pendiente'), after: `${bare('resuelta')}Y algo más.\n` }), 'foreign')
  const marked = (status) => `\uFEFF${human(status, 'carla')}`.replace(/\n/g, '\r\n')
  assert.equal(byHand(rel, { me: ANA, before: marked('pendiente') }), 'foreign',
    'a mano, con BOM y CRLF, el for de otra persona sigue mandando')
  assert.equal(byHand(rel, { me: ANA, before: bare('pendiente') }), 'exception:human-status', 'a mano, sin for')
  const twice = human('pendiente', 'carla').replace('for: carla\n', 'for: carla\nfor: pagos\n')
  assert.equal(byHand(rel, { me: ANA, before: twice }), 'foreign', 'con dos for manda el primero, como en context')
  assert.equal(byHand(rel, { me: ANA, before: human('pendiente', 'carla').replace(/^---\n/, '--- \n') }), 'foreign',
    'un frontmatter que no se lee no se le da al equipo')
})

test('archivar: la copia en archive/<fecha>/ vale lo que la ruta original', () => {
  assert.equal(of('archive/2026-11-27/done/cobrar.md', { after: entry('ana') }), 'own')
  assert.equal(of('archive/2026-11-27/done/cobrar.md', { after: entry('beto') }), 'foreign')
  assert.equal(of('archive/no-es-fecha/done/cobrar.md', { after: entry('ana') }), 'foreign')
  // Un hito global de quien ya no lidera: crearlo de nuevo no puede, moverlo a archive/ sí.
  const original = { path: 'global/backlog/ana.plan.md', before: 'x', after: null }
  const copy = { path: 'archive/2026-11-27/global/backlog/ana.plan.md', before: null, after: 'x' }
  assert.equal(classify([original, copy], { me: ANA }).get(copy.path), 'own')
  assert.equal(classify([original, { ...copy, after: 'otro' }], { me: ANA }).get(copy.path), 'foreign',
    'con otro contenido no es mover')
  assert.equal(classify([copy], { me: ANA }).get(copy.path), 'foreign', 'sin el original borrado es crear')
})

// Caso 617: archivar una entrada ya consolidada es moverla con la marca sumada.
test('archivar la entrada marcada consolidated vale lo que el original, aunque el hito lo tenga otra persona', () => {
  const holders = tree({ holders: new Map([['cobrar', ['beto']]]) })
  const original = { path: 'done/cobrar.md', before: entry('ana'), after: null }
  const copy = { path: 'archive/2026-11-30/done/cobrar.md', before: null, after: consolidated(entry('ana')) }
  assert.match(copy.after, /^ {2}owner: ana\n {2}status: consolidated\n$/m)
  assert.equal(classify([original, copy], { me: ANA, tree: holders }).get(copy.path), 'own')
  assert.equal(classify([copy], { me: ANA, tree: holders }).get(copy.path), 'foreign', 'sin el original es crear')
  assert.equal(classify([original, { ...copy, after: `${copy.after}  qa: otra\n` }], { me: ANA, tree: holders })
    .get(copy.path), 'foreign', 'con algo más que la marca no es mover')
  const milestone = { path: 'global/backlog/ana.plan.md', before: 'x\n', after: null }
  assert.equal(classify([milestone, { path: `archive/2026-11-30/${milestone.path}`, before: null,
    after: consolidated('x\n') }], { me: ANA }).get(`archive/2026-11-30/${milestone.path}`), 'foreign',
  'la marca vale sólo para done/')
})

test('ownerOfPath dice a quién le toca lo que no se publica', () => {
  assert.equal(ownerOfPath('people/beto/notes/m1.md', null, 'x'), 'beto')
  assert.equal(ownerOfPath('teams/pagos/human/beto.firma.md', 'x', null), 'beto')
  assert.equal(ownerOfPath('claims/h.md', claim('beto'), null), 'beto')
  assert.equal(ownerOfPath('done/cobrar.md', null, entry('carla')), 'carla')
  assert.equal(ownerOfPath('.gitignore', 'x', 'y'), '')
})

// Caso 625, decisión 3: la pertenencia mira la creación de un hito, no su edición.
test('ana no crea teams/otro/backlog/ana.h.md; el inbox y human de otro equipo sí, y el hito que ya era suyo lo edita',
  () => {
    assert.equal(of('teams/otro/backlog/ana.h.md', { after: 'x' }), 'foreign')
    assert.equal(of('teams/pagos/backlog/ana.h.md', { after: 'x' }), 'own')
    assert.equal(of('teams/otro/inbox/ideas/ana.x.md', { after: 'x' }), 'own')
    assert.equal(of('teams/otro/human/ana.h.md', { after: 'x' }), 'own')
    assert.equal(of('teams/otro/backlog/ana.viejo.md', { before: 'x', after: 'y' }), 'own')
    assert.equal(of('teams/otro/backlog/ana.viejo.md', { before: 'x' }), 'own', 'borrarlo')
  })

// Caso 625, decisión 3: liderar un equipo cuenta como ser de él para crear hitos (decidido el 2026-12-02).
test('quien lidera otro sin ser miembro crea un hito ahí; liderar pagos no abre global', () => {
  const me = { ...ANA, teams: [], leads: ['otro'] }
  assert.equal(publishable('teams/otro/backlog/ana.h.md', { me, after: 'x' }), 'own')
  assert.equal(publishable('teams/pagos/backlog/ana.h.md', { me, after: 'x' }), 'foreign')
  assert.equal(publishable('global/backlog/ana.g.md', { me: LEAD, after: 'x' }), 'foreign')
})
