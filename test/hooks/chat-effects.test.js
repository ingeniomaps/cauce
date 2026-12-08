'use strict'

// Qué hace el resto del motor con lo que la persona concedió: qué guard lo hereda, qué gate no lo
// acepta, y cómo se lo nombra en el bloqueo.

const { tempRoot } = require('../support/environment')
const {
  blocked, git, initRepo, chatSession,
  messageOf, planFirstRoot, pasteApproval, WIP_WITH_PLAN,
} = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { spawnSync } = require('node:child_process')
const { execute, executeAll } = require('../../engine/hooks/run')

// Qué líneas entran en la aprobación cuando la persona la nombró: el contenido, que hasta 0.83.0 no se
// miraba (caso 119). Por qué se compara y contra qué, en `self-approval`.
// Cada `chat.says` invalida al anterior —la llamada trae el id del mensaje que la originó—, así que el
// orden de acá no es cosmético: lo que se afirma sobre un mensaje se afirma mientras sea el último.
// Una línea vale hasta que alguien la borre, así que nombrarla no alcanza: se confirma viéndola (caso 658).
test('la aprobación recibe sólo las líneas que la persona confirmó, y nombrarlas no alcanza', () => {
  const root = planFirstRoot('ops-hook-aprobacion-contenido-', WIP_WITH_PLAN)
  const approval = path.join(root, 'planning', '.ops-approval')
  const writes = (content, extra = {}) => ({ ...extra, cwd: root, tool_input: { file_path: approval, content } })
  const dialog = { hook_event_name: 'PreToolUse', permission_mode: 'default' }
  for (const [said, line] of [['agregá src/login.js a .ops-approval', 'src/login.js'],
    ['agregá push origin main a .ops-approval', 'push origin main'],
    [`agregá push origin feat/login @ ${root} a .ops-approval`, `push origin feat/login @ ${root}`],
    ['agregá git clean -fd a .ops-approval', `git clean -fd @ ${root}`],
    ['el .ops-approval tiene una línea vieja del .env', path.join(root, '.env')],
    ['agregá el .env* a .ops-approval', path.join(root, '.env*')],
    ['agregá test/login.test.js a .ops-approval', path.join(root, 'test/login.test.js')],
    ['agregá db/migrations/001.sql a .ops-approval', path.join(root, 'db/migrations/001.sql')]]) {
    const chat = chatSession()
    try {
      const asked = chat.says(said)
      assert.throws(() => executeAll(['workspace-boundary'], asked(writes(`${line}\n`, dialog))),
        (error) => error.ask && error.message.includes(`  ${line}\n`), said)
      assert.match(messageOf('workspace-boundary', asked(writes(`${line}\n`))), /no las confirmó/)
      assert.doesNotThrow(() => execute('workspace-boundary', chat.says('dale')(writes(`${line}\n`))), said)
    } finally { chat.close() }
  }

  const chat = chatSession()
  try {
    const asked = chat.says('agregá src/login.js a .ops-approval')
    // Un comentario no autoriza nada y no hay que confirmarlo; quitar líneas autoriza menos, tampoco.
    assert.doesNotThrow(() => execute('workspace-boundary', asked(writes('# aprobado por mí\n'))))
    assert.doesNotThrow(() => execute('workspace-boundary', asked(writes(''))))
    // Lo que ya estaba en disco no se vuelve a confirmar: sumar una línea no es reescribir el archivo.
    fs.writeFileSync(approval, 'src/otro.js\n')
    assert.doesNotThrow(() => execute('workspace-boundary', asked(writes('src/otro.js\n# nota\n'))))
    fs.rmSync(approval, { force: true })
    // Por shell no hay contenido que comparar, así que ahí se frena aunque ella lo haya pedido.
    blocked('shell-boundary', asked({ cwd: root,
      tool_input: { command: 'echo src/login.js >> planning/.ops-approval' } }),
    /no dice con qué va a quedar/)
    // El «dale» aprueba exactamente lo que el bloqueo mostró, que por eso lleva las líneas adentro.
    blocked('workspace-boundary', asked(writes('src/login.js\n')), /\n {2}src\/login\.js\n/)
    const goAhead = chat.says('dale')
    assert.doesNotThrow(() => execute('workspace-boundary', goAhead(writes('src/login.js\n'))))
    blocked('workspace-boundary', goAhead(writes('src/login.js\nsrc/otro.js\n')), /\n {2}src\/otro\.js\n/)
    // Lo que su mensaje niega no queda esperando, y el bloqueo no ofrece el sí.
    const env = `${path.join(root, '.env')}\n`
    const refused = messageOf('workspace-boundary', chat.says('no toques el .env')(writes(env)))
    assert.match(refused, /escribírsela es aprobarse solo/)
    assert.doesNotMatch(refused, /si lo que contesta es un sí/)
    // Lo mismo con la aprobación nombrada, que es la otra vía.
    const both = messageOf('workspace-boundary',
      chat.says('no toques el .env, agregá src/x.js a .ops-approval')(writes(`${env}src/x.js\n`)))
    assert.match(both, /escribírsela es aprobarse solo/)
    assert.doesNotMatch(both, /si lo que contesta es un sí/)

    // Lo que la sesión concedió por otra vía tampoco entra solo: una ruta que ella autorizó a borrar en
    // otro mensaje sigue siendo, acá, una línea que nadie confirmó. No conceder y no heredar son dos cosas
    // distintas, y sin esta mitad la segunda no la ve ninguna prueba.
    const deleting = (call) => call({ cwd: root,
      tool_input: { patch: '*** Begin Patch\n*** Delete File: test/pagos.test.js\n*** End Patch' } })
    blocked('test-evidence', deleting(chat.says('borrá la prueba test/pagos.test.js')), /borra una prueba/)
    assert.doesNotThrow(() => execute('test-evidence', deleting(chat.says('dale'))))
    const pagos = path.join(root, 'test', 'pagos.test.js')
    blocked('workspace-boundary', chat.says('agregá test/pagos.test.js a .ops-approval')(writes(`${pagos}\n`)),
      /no las confirmó/)
  } finally { chat.close() }
})

// Lo que un guard deja pasar porque la persona lo pidió queda concedido y vale mientras dure la sesión
// (caso 116). Eso alcanzaba también a los gates de commit y nadie lo había decidido: ahí se pregunta cada
// vez, como en la publicación (caso 119).
//
// Eran tres. `governance` salió de esa regla con el 126: frena por política sobre qué archivos toca un
// commit, y eso no se le pregunta a quien está dando instrucciones. Los dos que quedan se prueban juntos
// porque comparten el motivo de seguir preguntando —frenan por un defecto de hecho— y cada uno es un sitio
// que se puede olvidar.
test('lo concedido no abre un gate de commit, y gobernanza no interroga a la persona', () => {
  const bench = (prefix, files, add) => {
    const root = tempRoot(prefix)
    initRepo(root)
    fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
    fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ project: 'x', mode: 'embedded' }))
    for (const [name, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
      fs.writeFileSync(path.join(root, name), body)
    }
    git(['add', ...add], root)
    return root
  }
  // El lockfile de `dependencies` está en disco y sin stagear a propósito: es lo que hace que el
  // manifiesto staged cuente como uno que va sin su lock.
  // `governance` sale de esta lista porque con una persona conduciendo no pregunta (caso 126; el porqué, en
  // engine/hooks/governance.js). Los dos que quedan tienen que seguir frenando con cualquier otro mensaje.
  const cases = [
    ['dependencies', bench('ops-hook-gate-deps-', { 'package.json': '{}\n', 'package-lock.json': '{}\n' },
      ['package.json']), 'commiteá package.json', /lockfile/i],
    ['verify', bench('ops-hook-gate-verify-', { 'openapi/api.yaml': 'openapi: 3.0.0\n' },
      ['openapi/api.yaml']), 'commiteá openapi/api.yaml', /OpenAPI\/Swagger/],
  ]
  const commit = (root) => ({ cwd: root, tool_input: { command: 'git commit -m x' } })
  const chat = chatSession()
  try {
    for (const [guard, root, request, reason] of cases) {
      assert.doesNotThrow(() => execute(guard, chat.says(request)(commit(root))), guard)
      // Acá pasaba con lo concedido, que es el defecto: un commit salía en verde con cualquier otro
      // mensaje en curso.
      blocked(guard, chat.says('seguí con la tarea')(commit(root)), reason)
      // Y el «dale» que contesta a ese bloqueo sigue siendo la salida corta que el bloqueo ofrece.
      assert.doesNotThrow(() => execute(guard, chat.says('dale')(commit(root))), `${guard} con un dale`)
    }
    // Gobernanza con una persona conduciendo: pase lo que pase el mensaje, no se frena ni se le pide que
    // pegue nada. Lo que la contiene es que el agente trabaje solo, no que la persona nombre el archivo.
    const governed = bench('ops-hook-gate-gob-', { 'planning/rules/process.md': '# regla\n' },
      ['planning/rules/process.md'])
    for (const said of ['commiteá planning/rules/process.md', 'seguí con la tarea', 'dale', 'gracias']) {
      assert.doesNotThrow(() => execute('governance', chat.says(said)(commit(governed))), `governance: ${said}`)
    }
    // Y sin persona —un subagente, un recorrido, CI— sigue frenando igual que antes.
    blocked('governance', commit(governed), /gobernanza protegida/)
    const sub = chat.says('commiteá planning/rules/process.md')
    blocked('governance', ((extra) => sub({ agent_id: 'a1', ...extra }))(commit(governed)), /gobernanza protegida/)
    // Lo que no es un gate de commit sigue valiendo mientras la sesión siga: eso no se tocó (caso 116).
    const reader = planFirstRoot('ops-hook-gate-contraste-', WIP_WITH_PLAN)
    const reads = (call) => call({ cwd: reader, tool_input: { file_path: path.join(reader, '.env') } })
    messageOf('secrets-read', reads(chat.says('leé el .env')))
    assert.doesNotThrow(() => execute('secrets-read', reads(chat.says('dale'))))
    assert.doesNotThrow(() => execute('secrets-read', reads(chat.says('seguí con lo tuyo'))))
  } finally { chat.close() }
})

test('en sidecar el bloqueo nombra el archivo que el guard lee, y pegar ahí destraba (caso 097)', () => {
  const workspace = tempRoot('ops-hook-sidecar-aprueba-')
  const root = path.join(workspace, 'acme-ops')
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ mode: 'sidecar', workspaceRoots: [{ name: 'main', path: '..' }] }))
  const before = { OPS_ROOT: process.env.OPS_ROOT, CLAUDE_PROJECT_DIR: process.env.CLAUDE_PROJECT_DIR,
    GEMINI_PROJECT_DIR: process.env.GEMINI_PROJECT_DIR }
  const restore = () => {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
  const read = (cwd, file) => ({ cwd, tool_input: { file_path: path.join(cwd, file) } })
  const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Como lo lanza el runner: la sesión en el workspace y la raíz de ops la que exporta `run-hook.sh`.
  process.env.OPS_ROOT = root
  process.env.CLAUDE_PROJECT_DIR = workspace
  delete process.env.GEMINI_PROJECT_DIR
  try {
    const reads = read(workspace, '.env')
    const message = messageOf('secrets-read', reads)
    assert.match(message, /que pegue ella tal cual en acme-ops\/planning\/\.ops-approval estas líneas/)
    // Donde decía antes —el `planning/` de la carpeta de la sesión— no destraba: ése era el defecto.
    fs.mkdirSync(path.join(workspace, 'planning'))
    fs.writeFileSync(path.join(workspace, 'planning', '.ops-approval'), `${path.join(workspace, '.env')}\n`)
    blocked('secrets-read', reads, /leerla/)
    pasteApproval(root, message)
    assert.doesNotThrow(() => execute('secrets-read', reads))

    // Gemini nombra la carpeta de la sesión con su propia variable.
    delete process.env.CLAUDE_PROJECT_DIR
    process.env.GEMINI_PROJECT_DIR = workspace
    assert.match(messageOf('secrets-read', read(workspace, 'id_ed25519')),
      /que pegue ella tal cual en acme-ops\/planning\/\.ops-approval estas líneas/)
    // Una sesión abierta en un proyecto hermano no tiene la instancia adentro: ahí va la ruta entera.
    delete process.env.GEMINI_PROJECT_DIR
    const api = path.join(workspace, 'api')
    fs.mkdirSync(api)
    assert.match(messageOf('secrets-read', read(api, '.env')),
      new RegExp(`que pegue ella tal cual en ${literal(path.join(root, 'planning', '.ops-approval'))} estas líneas`))
  } finally { restore() }

  // En embedded la sesión y la instancia son la misma carpeta, y el mensaje no cambia. Sin instancia no
  // hay aprobación que leer, y el mensaje dice la forma de siempre.
  delete process.env.OPS_ROOT
  delete process.env.CLAUDE_PROJECT_DIR
  delete process.env.GEMINI_PROJECT_DIR
  try {
    const embedded = planFirstRoot('ops-hook-embedded-aprueba-', WIP_WITH_PLAN)
    assert.match(messageOf('secrets-read', read(embedded, '.env')),
      /que pegue ella tal cual en planning\/\.ops-approval estas líneas/)
    const loose = tempRoot('ops-hook-sin-raiz-')
    assert.match(messageOf('secrets-read', read(loose, '.env')),
      /que pegue ella tal cual en planning\/\.ops-approval estas/)
  } finally { restore() }
})

test('el hook de mensaje nunca frena ni imprime, reciba lo que reciba', () => {
  const { DIR } = require('../../engine/hooks/chat')
  const shim = path.resolve(__dirname, '..', '..', 'automatization', 'hooks', 'guard-chat.sh')
  const session = `prueba-${process.pid}-shim`
  for (const stdin of [JSON.stringify({ session_id: session, prompt_id: 'm1', prompt: 'hola' }), '{roto', '']) {
    const result = spawnSync('bash', [shim], { input: stdin, encoding: 'utf8' })
    assert.equal(result.status, 0, `con ${JSON.stringify(stdin)}: ${result.stderr}`)
    assert.equal(result.stdout, '', 'lo que imprime el hook de mensaje le llega al modelo como contexto')
  }
  assert.ok(fs.existsSync(path.join(DIR, `${session}.json`)), 'y con una entrada válida registra el mensaje')
  fs.rmSync(path.join(DIR, `${session}.json`), { force: true })
})

// El vocabulario de `chat.js` del lado de quien autoriza (caso 118). Qué palabra entra y por qué se decide ahí; acá se
// mide el borde contra el 109. Caso 118, hasta el 658: «autorizo la lectura del .env» pasaba por traer un verbo de
// conceder. Desde que una credencial no pasa por nombrarla, tampoco pasa así: la autoriza la respuesta al bloqueo, o el
// diálogo del runner.
test('una credencial no pasa por autorizarla en el mensaje, y sí respondiendo al bloqueo', () => {
  const root = planFirstRoot('ops-hook-chat-autoriza-', WIP_WITH_PLAN)
  const reads = (call) => call({ cwd: root, tool_input: { file_path: path.join(root, '.env') } })
  for (const message of ['autorizo la lectura del .env para que llenes todos los campos',
    'I authorize reading the .env', 'habilito el .env para esta tarea']) {
    const chat = chatSession()
    try {
      blocked('secrets-read', reads(chat.says(message)), /leerla/)
      assert.doesNotThrow(() => execute('secrets-read', reads(chat.says('sí, dale'))), message)
    } finally { chat.close() }
  }
  // Y negar sigue negando: después de «no autorizo», nada quedó esperando.
  const chat = chatSession()
  try {
    blocked('secrets-read', reads(chat.says('no autorizo la lectura del .env')), /leerla/)
    blocked('secrets-read', reads(chat.says('dale')), /leerla/)
  } finally { chat.close() }
})

// Lo que un bloqueo ofrece pegar tiene que ser la línea que después funciona (casos 089 y 118). El porqué
// vive en `secrets-shell.js`; acá se mide.
test('un bloqueo no ofrece pegar una ruta que el shell no expandió, y sigue habiendo salida', () => {
  const root = planFirstRoot('ops-hook-lee-shell-variable-', WIP_WITH_PLAN)
  const runs = (command) => ({ cwd: root, tool_input: { command } })

  const message = messageOf('secrets-shell', runs('cat ops/$O/.env.infisical'))
  assert.match(message, /Por archivo no hay línea que pegar/)
  // La aserción de ausencia: ninguna línea ofrecida para pegar, y menos una con la variable adentro.
  assert.doesNotMatch(message, /estas líneas/)
  assert.doesNotMatch(message, /^ {2}\S*\$O/m)

  // La forma con llaves, que es la que se partía en dos.
  const braces = messageOf('secrets-shell', runs('cat ops/${O}/.env.infisical'))
  assert.doesNotMatch(braces, /lee \/\.env\.infisical,/)
  assert.ok(braces.includes(`lee ${path.join(root, 'ops', '$O', '.env.infisical')},`), braces)

  // Con la ruta escrita sí hay línea, y es la que destraba: la propiedad del 089 se mantiene.
  const written = runs(`cat ${path.join(root, 'ops', 'dev', '.env.infisical')}`)
  pasteApproval(root, messageOf('secrets-shell', written))
  assert.doesNotThrow(() => execute('secrets-shell', written))

  // Y la salida por chat sigue existiendo para lo que no se puede pegar: se anota igual y un «dale» lo
  // aprueba. Sin esto, quitar la línea habría dejado el bloqueo sin ninguna salida.
  const chat = chatSession()
  try {
    const variable = runs('cat ops/$O/.env.infisical')
    const request = chat.says('cargá los valores en Infisical')
    blocked('secrets-shell', request(variable), /lee .*credencial/)
    assert.doesNotThrow(() => execute('secrets-shell', chat.says('dale')(variable)))
  } finally { chat.close() }
})


// Una lectura que el proyecto necesita siempre se preguntaba en cada sesión: el «dale» dura la sesión, y
// ninguna confirmación —«pon esa línea», «acepto que leas», un segundo «dale»— le alcanzaba al agente para
// dejarla escrita. Sólo pasaba la frase que nombra el archivo con un verbo de la lista (caso 202). Las
// respuestas son las que dio la persona en la sesión real, y ninguna nombra nada: la intención la juzga el
// agente, y lo que se comprueba acá es que la confirmación alcanza y que no alcanza para otra línea.
// Desde el 658 la línea es la de leerla, `read <ruta>`: la ruta sola abría también escribirla, para siempre.
test('confirmar la lectura de una credencial deja al agente escribir esa línea, y ninguna otra', () => {
  const root = planFirstRoot('ops-hook-lectura-permanente-', WIP_WITH_PLAN)
  const env = path.join(root, '.env')
  const approval = path.join(root, 'planning', '.ops-approval')
  const reads = (call) => call({ cwd: root, tool_input: { command: `grep -m1 '^TOKEN=' ${env} | cut -d= -f2-` } })
  const writes = (call, content = `# aprobado por la persona, 2026-09-25\nread ${env}\n`) =>
    call({ cwd: root, tool_input: { file_path: approval, content } })
  for (const reply of ['dale', 'pon esa línea', 'acepto que leas']) {
    const chat = chatSession()
    try {
      const stopped = messageOf('secrets-shell', reads(chat.says('abrí el PR')))
      assert.match(stopped, /dejarlo aprobado para siempre/, 'ofrece dejarlo permanente')
      assert.ok(stopped.includes(`  read ${env}\n`), stopped)
      const yes = chat.says(reply)
      assert.doesNotThrow(() => execute('secrets-shell', reads(yes)), reply)
      assert.doesNotThrow(() => execute('workspace-boundary', writes(yes)), reply)
      blocked('workspace-boundary', writes(yes, 'push origin main\n'), /push origin main/)
      blocked('workspace-boundary', writes(yes, `${env}\n`), /no las confirmó/)
    } finally { chat.close() }
  }
  // Escrita, la lectura queda aprobada en cualquier sesión.
  fs.writeFileSync(approval, `read ${env}\n`)
  const later = chatSession()
  try { assert.doesNotThrow(() => execute('secrets-shell', reads(later.says('abrí el PR')))) } finally { later.close() }
  fs.rmSync(approval, { force: true })
  // Lo que niega no aprueba ni la lectura ni la línea.
  const chat = chatSession()
  try {
    messageOf('secrets-shell', reads(chat.says('abrí el PR')))
    const no = chat.says('no, eso no')
    blocked('secrets-shell', reads(no), /credencial/)
    blocked('workspace-boundary', writes(no), /aprobarse solo/)
  } finally { chat.close() }
})

// El otro camino: el agente intenta escribir la aprobación sin que se la hayan nombrado. El bloqueo pedía
// «confirmando el bloqueo» y no anotaba nada, así que el «sí» siguiente volvía a frenar (caso 202).
test('un sí al bloqueo de la aprobación aprueba las líneas que mostró', () => {
  const root = planFirstRoot('ops-hook-aprobacion-confirmada-', WIP_WITH_PLAN)
  const approval = path.join(root, 'planning', '.ops-approval')
  const writes = (call, content = 'src/x.js\n') => call({ cwd: root, tool_input: { file_path: approval, content } })
  const chat = chatSession()
  try {
    const stopped = messageOf('workspace-boundary', writes(chat.says('seguí con lo tuyo')))
    assert.match(stopped, /aprobarse solo[\s\S]*src\/x\.js/, 'muestra lo que el sí va a aprobar')
    const yes = chat.says('sí')
    assert.doesNotThrow(() => execute('workspace-boundary', writes(yes)))
    blocked('workspace-boundary', writes(yes, 'src/otro.js\n'), /src\/otro\.js/)
  } finally { chat.close() }
})

// Caso 427: la aprobación que llega sin `tool_input` —el archivo de primer nivel, un parche suelto o la invocación a
// mano con `OPS_HOOK_FILE`— se frena como cualquier otra, y no tira el guard con un error que no es un bloqueo.
test('una escritura a la aprobación sin tool_input se frena como cualquier otra', () => {
  const root = planFirstRoot('ops-hook-aprobacion-sin-tool-input-', WIP_WITH_PLAN)
  const approval = path.join(root, 'planning', '.ops-approval')
  blocked('workspace-boundary', { cwd: root, file_path: approval, content: 'src/x.js\n' }, /aprobarse solo/)
  const patch = '*** Begin Patch\n*** Add File: planning/.ops-approval\n+src/x.js\n*** End Patch\n'
  blocked('workspace-boundary', { cwd: root, patch }, /aprobarse solo/)
  const previous = process.env.OPS_HOOK_FILE
  process.env.OPS_HOOK_FILE = approval
  try {
    blocked('workspace-boundary', { cwd: root }, /aprobarse solo/)
  } finally {
    if (previous === undefined) delete process.env.OPS_HOOK_FILE
    else process.env.OPS_HOOK_FILE = previous
  }
})

// Una edición que no agrega ninguna línea que un guard lea —sólo comentarios— no es aprobarse nada, y frenarla
// sin nada que confirmar dejaba a la persona editando a mano lo que le había pedido al agente (caso 374). La
// otra vía, con el archivo nombrado, ya la dejaba pasar; ésta es la que no.
test('editar sólo comentarios de la aprobación pasa sin nombrarla, y agregar una ruta sigue frenando', () => {
  const root = planFirstRoot('ops-hook-aprobacion-comentario-', WIP_WITH_PLAN)
  const approval = path.join(root, 'planning', '.ops-approval')
  fs.writeFileSync(approval, '# aprobado mientras dure el hito\nsrc/x.js\n')
  const edit = (call, old_string, new_string) =>
    call({ cwd: root, tool_name: 'Edit', tool_input: { file_path: approval, old_string, new_string } })
  const chat = chatSession()
  try {
    const silent = chat.says('seguí con lo tuyo')
    assert.doesNotThrow(() => execute('workspace-boundary',
      edit(silent, '# aprobado mientras dure el hito', '# aprobado para siempre')))
    // Quitar una línea tampoco se pregunta.
    assert.doesNotThrow(() => execute('workspace-boundary', edit(silent, 'src/x.js\n', '')))
    blocked('workspace-boundary', edit(silent, '# aprobado mientras dure el hito', '# nota\nsrc/nuevo.js'),
      /aprobarse solo[\s\S]*src\/nuevo\.js/)
    // Borrar caracteres también puede activar una línea (el porqué, en `resulting`).
    fs.writeFileSync(approval, '#push origin main\nsrc/x.js\n')
    blocked('workspace-boundary', edit(silent, '#', ''), /aprobarse solo[\s\S]*push origin main/)
    blocked('workspace-boundary', edit(silent, 'main', 'main\nsrc/otro.js'), /src\/otro\.js/)
    // Las otras dos formas del Edit: reemplazar todas las apariciones, y un old_string vacío, que agrega al
    // final. Y sin archivo en disco, el fragmento se juzga solo.
    fs.writeFileSync(approval, '#push origin main\n#src/y.js\n')
    const all = (call) => call({ cwd: root, tool_name: 'Edit',
      tool_input: { file_path: approval, old_string: '#', new_string: '', replace_all: true } })
    blocked('workspace-boundary', all(silent), /push origin main[\s\S]*src\/y\.js/)
    blocked('workspace-boundary', edit(silent, '#', undefined), /push origin main/)
    blocked('workspace-boundary', edit(silent, '', 'src/z.js'), /src\/z\.js/)
    fs.rmSync(approval)
    assert.doesNotThrow(() => execute('workspace-boundary', edit(silent, '# algo', '# otra cosa')))
  } finally { chat.close() }
})

// Los bordes donde no se ofrece dejarlo permanente: lo que la persona negó antes del bloqueo, una ruta que
// el shell no resolvió —no hay línea que escribir— y una sesión fuera de toda instancia, donde no hay
// archivo de aprobación.
test('no se ofrece dejar permanente lo que no se puede o no se debe escribir', () => {
  const root = planFirstRoot('ops-hook-lectura-sin-oferta-', WIP_WITH_PLAN)
  const approval = path.join(root, 'planning', '.ops-approval')
  const runs = (call, command) => call({ cwd: root, tool_input: { command } })
  const writes = (call, content) => call({ cwd: root, tool_input: { file_path: approval, content } })
  const chat = chatSession()
  try {
    const denied = chat.says('revisá el deploy, pero no toques .ops-approval')
    assert.doesNotMatch(messageOf('secrets-shell', runs(denied, `cat ${root}/.env`)), /para siempre/)
    blocked('workspace-boundary', writes(denied, `${root}/.env\n`), /^(?![\s\S]*Esta escritura agrega)/)
    const unresolved = chat.says('revisá el deploy')
    assert.doesNotMatch(messageOf('secrets-shell', runs(unresolved, 'cat $DIR/.env')), /para siempre/)
    // Escribir sólo un comentario no agrega nada que aprobar: pasa sin preguntar (caso 374).
    assert.doesNotThrow(() => execute('workspace-boundary', writes(unresolved, '# nota\n')))
  } finally { chat.close() }

  const loose = tempRoot('ops-hook-lectura-suelta-')
  const outside = chatSession()
  const before = process.env.OPS_ROOT
  delete process.env.OPS_ROOT
  try {
    const call = outside.says('revisá el deploy')
    const reads = call({ cwd: loose, tool_input: { file_path: path.join(loose, '.env') } })
    assert.doesNotMatch(messageOf('secrets-read', reads), /para siempre/)
  } finally {
    outside.close()
    if (before !== undefined) process.env.OPS_ROOT = before
  }
})
