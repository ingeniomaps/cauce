'use strict'

// El wiring que un runner o una integración dejan instalado en una instancia: `automation` e
// `integration` corridos por el CLI. Es la familia de comandos de `engine/cli/wiring.js`.
//
// Dos vecinos cubren las otras alturas del mismo tema: `runners.test.js` prueba los adaptadores como
// unidades, y `hooks.test.js` qué decide cada guard una vez invocado.

const { tempRoot, run, linkEngine } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { hookMetadata } = require('../../engine/hooks/run')

// Un interruptor que apaga un guard y que la documentación no nombra deja al lector en un punto muerto:
// el bloqueo le ofrece una llave y no hay dónde leer dónde va. Pasó con el de gobernanza, y se descubrió
// recién cuando otro arreglo hizo que el guard empezara a correr —hasta entonces la forma equivocada de
// escribirlo parecía funcionar, porque apagaba el guard en vez de autorizarlo.
//
// El patrón busca la comparación contra `'1'`, que es la forma de un interruptor: `OPS_ROOT` y las otras
// variables de entrada del hook no matchean, y no tienen por qué estar documentadas.
test('toda variable que apague un guard está nombrada en el molde', () => {
  const hooks = path.resolve(__dirname, '..', '..', 'engine', 'hooks')
  // La tabla de interruptores vive en la guía de operar la instancia desde el caso 704.
  const template = fs.readFileSync(path.resolve(__dirname, '..', '..', 'template', 'planning', 'OPERATING.md'), 'utf8')
  const switches = new Set()
  for (const file of fs.readdirSync(hooks).filter((one) => one.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(hooks, file), 'utf8')
    for (const hit of source.matchAll(/process\.env\.(OPS_[A-Z_]+)\s*===\s*'1'/g)) switches.add(hit[1])
  }

  assert.ok(switches.size >= 4, `sólo se encontraron ${switches.size} interruptores`)
  assert.deepEqual([...switches].filter((one) => !template.includes(one)), [],
    'el motor apaga un guard con una variable que el molde no nombra')
})

test('automation list-hooks explica los guards disponibles', () => {
  const result = run(['automation', 'list-hooks', path.resolve(__dirname, '..', '..')])
  assert.equal(result.status, 0, result.stderr)
  assert.ok(hookMetadata.some((hook) => hook.name === 'workspace-boundary'))
  assert.ok(hookMetadata.some((hook) => hook.name === 'migrations'))
  assert.ok(hookMetadata.some((hook) => hook.name === 'planning-drift'))
  assert.ok(hookMetadata.some((hook) => hook.name === 'engine'))

  // Cuántos guards hay se deriva del registro, no se escribe a mano. Estuvo hardcodeado como `11` en
  // el mensaje de `automation check` y quedó viejo al agregar uno: informaba once mientras el motor
  // registraba doce. Un número de auditoría que no sale de lo que describe envejece sin avisar, y
  // quien lo compare contra `list-hooks` no sabe cuál de los dos miente.
  const { guards } = require('../../engine/hooks/run')
  const A = require('../../engine/automation')
  assert.equal(A.GUARD_NAMES.length, Object.keys(guards).length, 'el conteo sale del registro')
  assert.equal(hookMetadata.length, Object.keys(guards).length, 'y cada guard está documentado')
  assert.deepEqual(
    hookMetadata.map((hook) => hook.name).sort(),
    Object.keys(guards).sort(),
    'sin guards sin documentar ni documentación de guards que no existen',
  )
  const report = run(['automation', 'check', path.resolve(__dirname, '..', '..')])
  assert.match(report.stdout, new RegExp(`${Object.keys(guards).length} guards`), 'y es lo que informa')
})

// Una ruta que no es una instancia —que no existe, o el runner puesto donde va la raíz— listaba 42 faltantes que
// mandaban a correr `npm install`, cuando lo que estaba mal era la invocación.
test('automation sobre algo que no es una instancia lo dice en una línea', () => {
  const missing = path.join(tempRoot('cauce-auto-sin-'), 'no-existe')
  for (const args of [['check', missing], ['doctor', missing, 'claude'], ['install', missing, 'claude']]) {
    const result = run(['automation', ...args])
    assert.equal(result.status, 2, args.join(' '))
    assert.match(result.stderr, /no es una instancia de Cauce: falta ops\.config\.json/)
    assert.doesNotMatch(result.stderr, /npm install/)
  }
})

// Se mide contra una instancia recién creada, sin tareas, y contra la misma con una: el aviso sale en la
// primera y no en la segunda, porque un aviso que sale siempre no informa nada.
test('automation check avisa cuando plan-first está inerte', () => {
  const target = path.join(tempRoot('cauce-inerte-'), 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar']).status, 0)
  linkEngine(target)
  assert.match(run(['automation', 'check', target]).stdout, /plan-first: inerte/)

  const backlog = path.join(target, 'planning', 'BACKLOG.md')
  fs.appendFileSync(backlog, '\n## Hito primero — Primer resultado\n\n'
    + '- [ ] **alta-de-cliente** [lite] — Alta. _Aceptación: responde 201._ (service: api)\n')
  const withTask = run(['automation', 'check', target])
  assert.equal(withTask.stdout.includes('plan-first: inerte'), false, 'con una tarea deja de estarlo')
})

// La lista de scripts que `check` exige se deriva del registro de guards, no se copia a mano: una
// copia comprueba lo que nombra y un guard nuevo del motor no entra en la cuenta. Y se mira en una
// sola dirección a propósito — un `.sh` de más es cómo una empresa agrega el suyo, que es justo lo
// que `upgrade` le recomienda hacer.
test('automation check exige los guards del motor y respeta los de la empresa', () => {
  const base = tempRoot('cauce-hooks-')
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar']).status, 0)
  linkEngine(target)
  assert.equal(run(['automation', 'check', target]).status, 0)

  const own = path.join(target, 'automatization', 'hooks', 'guard-acme.sh')
  fs.writeFileSync(own, '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 })
  assert.equal(run(['automation', 'check', target]).status, 0, 'un guard de la empresa no es un error')

  const verify = path.join(target, 'automatization', 'hooks', 'guard-verify.sh')
  fs.rmSync(verify)
  const missing = run(['automation', 'check', target])
  assert.notEqual(missing.status, 0, 'uno del motor que falta sí lo es')
  assert.match(missing.stderr, /falta automatization\/hooks\/guard-verify\.sh/)

  // Y la lista sale del registro: cada guard del motor tiene su script exigido, sin repetir.
  const A = require('../../engine/automation')
  const { guards, hookGroups } = require('../../engine/hooks/run')
  const groups = Object.values(hookGroups).filter((names) => names.length > 1).length
  assert.equal(A.GUARD_NAMES.length + groups + 2, fs.readdirSync(
    path.resolve(__dirname, '..', '..', 'automatization', 'hooks'),
  ).filter((name) => name.endsWith('.sh')).length, 'guards + wrappers de grupo + run-hook.sh + tasks-sync.sh')
  assert.equal(A.GUARD_NAMES.length, Object.keys(guards).length)
})

test('en embebido las instrucciones del runner conviven con las de la empresa', () => {
  const base = tempRoot('cauce-embebido-')
  const repo = path.join(base, 'app')
  fs.mkdirSync(repo)
  fs.writeFileSync(path.join(repo, 'package.json'), '{"scripts":{"test":"x"}}')
  assert.equal(run(['init', repo, '--mode', 'embedded', '--force', '--name', 'App', '--no-install']).status, 0)
  linkEngine(repo)
  assert.equal(run(['automation', 'install', repo, 'codex']).status, 0)

  const agents = path.join(repo, 'AGENTS.md')
  const withBlock = fs.readFileSync(agents, 'utf8')
  assert.match(withBlock, /## Cargos disponibles/, 'lo que ya estaba sigue')
  assert.match(withBlock, /## El arranque/, 'y lo del runner llegó')

  // Reinstalar no duplica, y lo que la empresa escriba sobrevive.
  fs.appendFileSync(agents, '\n## Nuestra sección\n\nAlgo nuestro.\n')
  assert.equal(run(['automation', 'install', repo, 'codex']).status, 0)
  const again = fs.readFileSync(agents, 'utf8')
  assert.equal(again.split('## El arranque').length - 1, 1, 'una sola copia del bloque')
  assert.match(again, /Nuestra sección/)

  // Borrarlo a mano es un error, no un silencio: el runner queda sin instrucciones y nada lo decía. Se
  // saca el bloque y nada más, que es lo que haría alguien limpiando lo que no reconoce.
  const from = again.indexOf('<!-- cauce:codex inicio')
  const end = '<!-- cauce:codex fin -->'
  fs.writeFileSync(agents, again.slice(0, from) + again.slice(again.indexOf(end) + end.length))
  const broken = run(['automation', 'doctor', repo, 'codex'])
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /no tiene las instrucciones de Cauce/)

  // Y el desinstalador saca el bloque sin llevarse el archivo.
  assert.equal(run(['automation', 'install', repo, 'codex']).status, 0)
  assert.equal(run(['automation', 'uninstall', repo, 'codex']).status, 0)
  const after = fs.readFileSync(agents, 'utf8')
  assert.doesNotMatch(after, /## El arranque/)
  assert.match(after, /## Cargos disponibles/)
  assert.match(after, /Nuestra sección/)
})

test('automation uninstall saca lo del toolkit y deja lo del usuario', () => {
  const base = tempRoot('cauce-uninst-')
  const workspace = path.join(base, 'mono')
  const target = path.join(workspace, 'ops')
  fs.mkdirSync(workspace)
  assert.equal(run(['init', target, '--name', 'Mono', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(target)
  assert.equal(run(['automation', 'install', target, 'claude']).status, 0)

  // Lo del usuario, en los mismos lugares que usa el toolkit.
  const settingsFile = path.join(workspace, '.claude', 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
  settings.env = { MI_VAR: '1' }
  settings.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo mio' }] })
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2))
  fs.writeFileSync(path.join(workspace, '.claude', 'workflows', 'mio.js'), '// mío\n')
  fs.mkdirSync(path.join(workspace, '.claude', 'skills', 'mi-cargo'), { recursive: true })
  fs.writeFileSync(path.join(workspace, '.claude', 'skills', 'mi-cargo', 'SKILL.md'), 'propio\n')
  fs.appendFileSync(path.join(workspace, 'CLAUDE.md'), '\n# mi contexto\n')

  const result = run(['automation', 'uninstall', target, 'claude'])
  assert.equal(result.status, 0, result.stderr)

  assert.equal(fs.existsSync(path.join(workspace, '.claude', 'workflows', 'autobuild.js')), false)
  assert.equal(fs.existsSync(path.join(workspace, '.claude', 'skills', 'product-manager')), false)
  assert.equal(fs.readFileSync(path.join(workspace, '.claude', 'workflows', 'mio.js'), 'utf8'), '// mío\n')
  assert.equal(fs.readFileSync(path.join(workspace, '.claude', 'skills', 'mi-cargo', 'SKILL.md'), 'utf8'), 'propio\n')

  // El archivo llega editado, que es la única forma de separar «se conserva» de «no se tocó nunca».
  assert.match(result.stdout, /conservado CLAUDE\.md/)
  assert.match(fs.readFileSync(path.join(workspace, 'CLAUDE.md'), 'utf8'), /# mi contexto/)

  const left = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
  assert.deepEqual(left.env, { MI_VAR: '1' }, 'lo suyo intacto')
  assert.deepEqual(left.hooks.PreToolUse, [
    { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo mio' }] },
  ], 'y de los hooks sólo queda el suyo')

  // La instancia no se toca: borrarla es otra decisión.
  assert.equal(fs.existsSync(path.join(target, 'planning', 'PROTOCOL.md')), true)
  // Y desinstalar dos veces no es un error ni deja rastro.
  assert.equal(run(['automation', 'uninstall', target, 'claude']).status, 0)
})

// Por qué la configuración se lee antes de borrar está donde se la lee (engine/automation/index.js).
// Acá se fija lo que esa lectura promete y el mensaje no alcanza a decir: que el disco quede como
// estaba. Se comprueba contra la lista de antes y no contra un archivo puntual, porque «no borró
// **esto**» pasa igual si borró otra cosa.
test('uninstall no borra nada si la configuración del runner no se puede leer', () => {
  const base = tempRoot('cauce-uninst-roto-')
  const workspace = path.join(base, 'mono')
  const target = path.join(workspace, 'ops')
  fs.mkdirSync(workspace)
  assert.equal(run(['init', target, '--name', 'Roto', '--mode', 'sidecar', '--no-install']).status, 0)
  linkEngine(target)
  assert.equal(run(['automation', 'install', target, 'claude']).status, 0)

  const settingsFile = path.join(workspace, '.claude', 'settings.json')
  fs.writeFileSync(settingsFile, '{ "hooks": { ,,, ')
  const earlier = fs.readdirSync(path.join(workspace, '.claude', 'workflows'))
  assert.ok(earlier.length, 'el banco tiene qué perder')

  const broken = run(['automation', 'uninstall', target, 'claude'])
  assert.equal(broken.status, 2)
  assert.match(broken.stderr, /settings\.json/, 'y el error nombra el archivo que no se pudo leer')
  assert.deepEqual(fs.readdirSync(path.join(workspace, '.claude', 'workflows')), earlier,
    'nada borrado: se para antes de tocar el disco')
  assert.equal(fs.existsSync(path.join(workspace, '.claude', 'skills', 'product-manager')), true)

  // Y arreglando el archivo el comando vuelve a funcionar, que es lo que lo vuelve una parada y no un
  // callejón: lo que hay que hacer para salir es leer el JSON que el error nombró.
  fs.writeFileSync(settingsFile, '{}')
  assert.equal(run(['automation', 'uninstall', target, 'claude']).status, 0)
  assert.equal(fs.existsSync(path.join(workspace, '.claude', 'workflows', 'autobuild.js')), false)
})

test('install reemplaza el wiring por guard suelto y conserva lo que no es suyo', () => {
  const base = tempRoot('cauce-migrate-')
  const target = path.join(base, 'project')
  assert.equal(run(['init', target, '--name', 'Migrate', '--mode', 'sidecar']).status, 0)
  linkEngine(target)
  const workspace = base
  const settings = path.join(workspace, '.claude', 'settings.json')
  const guard = (name) => `$CLAUDE_PROJECT_DIR/automatization/hooks/guard-${name}.sh`
  fs.mkdirSync(path.dirname(settings), { recursive: true })
  fs.writeFileSync(settings, JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: 'Bash', hooks: ['destructive', 'git-add', 'dependencies', 'governance', 'verify']
          .map((name) => ({ type: 'command', command: guard(name) })) },
        { matcher: 'Edit|Write', hooks: [
          { type: 'command', command: guard('secrets') },
          { type: 'command', command: '$CLAUDE_PROJECT_DIR/scripts/mi-hook.sh' },
        ] },
      ],
    },
    env: { MI_VARIABLE: 'no-tocar' },
    // Dos de las reglas que Cauce entregaba hasta 0.80.0, junto a una de la empresa.
    permissions: { deny: ['Read(./privado/**)', 'Read(.env)', 'Read(id_rsa)'] },
  }))

  const result = run(['automation', 'install', target, 'claude'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /reemplazado .*guard-verify\.sh.* por guard-shell\.sh/)

  const config = JSON.parse(fs.readFileSync(settings, 'utf8'))
  const commands = JSON.stringify(config)
  for (const name of ['destructive', 'git-add', 'dependencies', 'governance', 'verify', 'secrets']) {
    assert.equal(commands.includes(`guard-${name}.sh`), false, `${name} quedó registrado dos veces`)
  }
  assert.match(commands, /guard-shell\.sh/)
  assert.match(commands, /guard-files\.sh/)
  assert.match(commands, /mi-hook\.sh/, 'el hook del usuario sobrevive')
  // La entrada de antes del caso 772, sin argumento ni tope: vuelve con los dos, y no se anuncia como obsoleta.
  const shell = config.hooks.PreToolUse.flatMap((group) => group.hooks).find((one) => /guard-shell/.test(one.command))
  assert.equal(shell.timeout, 7200)
  const old = { ...shell, command: shell.command.replace(/ 7200$/, '') }
  delete old.timeout
  fs.writeFileSync(settings, JSON.stringify(config).replace(JSON.stringify(shell), JSON.stringify(old)))
  assert.doesNotMatch(run(['automation', 'install', target, 'claude']).stdout, /obsoleta|reemplazado/)
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, 'utf8')), config)
  assert.equal(config.env.MI_VARIABLE, 'no-tocar', 'la configuración ajena no se toca')
  // Reinstalar retira las reglas de lectura que Cauce entregaba y conserva la de la empresa (caso 104).
  assert.deepEqual(config.permissions.deny, ['Read(./privado/**)'], 'se van las nuestras y queda la del usuario')
  assert.match(result.stdout, /quitadas las reglas que Cauce ya no entrega/)
  // `doctor` también comprueba que el CLI del runner esté en PATH, que es un hecho de la máquina y no
  // del wiring: acá pasaba porque el dev tiene `claude` instalado y fallaba en el runner de CI, que no.
  // Lo que este test mide es que la instalación no dejara nada que reportar.
  const warnings = run(['automation', 'doctor', target, 'claude']).stderr
    .split('\n')
    .filter((line) => line.trim() && !/CLI no encontrado en PATH/.test(line))
  assert.deepEqual(warnings, [], 'doctor no reporta nada del wiring')

  const second = run(['automation', 'install', target, 'claude'])
  assert.equal(second.status, 0, second.stderr)
  assert.equal(/reemplazado/.test(second.stdout), false, 'la segunda instalación no tiene nada que podar')
})

test('Jira sincroniza ADF, preserva curación y promueve sin escribir remoto', () => {
  const base = tempRoot('cauce-jira-')
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Jira demo', '--mode', 'sidecar']).status, 0)
  fs.mkdirSync(path.join(base, 'app'))

  const registryFile = path.join(target, 'integrations', 'config.json')
  const registry = JSON.parse(fs.readFileSync(registryFile, 'utf8'))
  registry.providers.jira.enabled = true
  fs.writeFileSync(registryFile, `${JSON.stringify(registry, null, 2)}\n`)
  assert.equal(run(['integration', 'enable', target, 'jira']).status, 0)
  const jiraFile = path.join(target, 'integrations', 'jira', 'config.json')
  const jira = JSON.parse(fs.readFileSync(jiraFile, 'utf8'))
  jira.enabled = true
  jira.baseUrl = 'https://example.atlassian.net'
  jira.jql = 'project = DEMO'
  fs.writeFileSync(jiraFile, `${JSON.stringify(jira, null, 2)}\n`)

  const fixture = path.resolve(__dirname, '..', 'support', 'fixtures', 'jira-search.json')
  assert.equal(run(['integration', 'sync', target, 'jira', '--fixture', fixture]).status, 0)
  const staged = path.join(target, 'integrations', 'jira', 'staging', 'stories', 'DEMO-42')
  const draftFile = path.join(staged, 'draft.md')
  let draft = fs.readFileSync(draftFile, 'utf8')
  assert.match(draft, /La fecha del último sync es visible/)
  assert.match(draft, /service: "app"/)

  draft = draft.replace('state: pending', 'state: ready')
    .replace('promotionKind: ""', 'promotionKind: epic')
    .replace('- Definir destino de promoción.', '- La incidencia se convertirá en épica local.')
  fs.writeFileSync(draftFile, draft)
  assert.equal(run(['integration', 'sync', target, 'jira', '--fixture', fixture]).status, 0)
  assert.match(fs.readFileSync(draftFile, 'utf8'), /incidencia se convertirá/)
  assert.equal(run(['integration', 'check', target, 'jira']).status, 0)
  assert.equal(run(['integration', 'promote', target, 'jira', 'DEMO-42']).status, 0)

  const promoted = fs.readdirSync(path.join(target, 'planning', 'roadmap')).find((file) => /^epic-001-/.test(file))
  assert.ok(promoted)
  const spec = fs.readFileSync(path.join(target, 'planning', 'roadmap', promoted), 'utf8')
  assert.match(spec, /source: jira/)
  assert.match(spec, /remote: DEMO-42/)
  assert.match(fs.readFileSync(draftFile, 'utf8'), /state: promoted/)

  const interrupted = fs.readFileSync(draftFile, 'utf8')
    .replace('state: promoted', 'state: ready')
    .replace(/^promotedAt:.*$/m, 'promotedAt: ""')
  fs.writeFileSync(draftFile, interrupted)
  assert.equal(run(['integration', 'promote', target, 'jira', 'DEMO-42']).status, 0)
  const matchingEpics = fs.readdirSync(path.join(target, 'planning', 'roadmap'))
    .filter((file) => {
      const content = fs.readFileSync(path.join(target, 'planning', 'roadmap', file), 'utf8')
      return content.includes('remote: DEMO-42')
    })
  assert.equal(matchingEpics.length, 1)
  assert.match(fs.readFileSync(draftFile, 'utf8'), /state: promoted/)

  // Las tres reconciliaciones y el plan de escritura comparten este staging y no tenían prueba por
  // CLI: el despachador las declara en una tabla, y una entrada mal escrita ahí no se nota hasta que
  // alguien la usa. `reset` va último porque reescribe el draft desde el snapshot.
  const plan = run(['integration', 'writeback-plan', target, 'jira'])
  assert.equal(plan.status, 0, plan.stderr)
  assert.equal(JSON.parse(plan.stdout).writeBack, false, 'no hay ejecutor remoto aprobado')

  // DEMO-42 está promovido: `rebase` pasa, y `reconcile` y `reset` se niegan (caso 228). Los tres siguen
  // llegando al despachador, que es lo que esto cuida.
  const rebased = run(['integration', 'rebase', target, 'jira', 'DEMO-42'])
  assert.equal(rebased.status, 0, rebased.stderr)
  assert.match(rebased.stdout, /rebase aplicado a DEMO-42/)
  for (const operation of ['reconcile', 'reset']) {
    const result = run(['integration', operation, target, 'jira', 'DEMO-42'])
    assert.notEqual(result.status, 0, operation)
    assert.match(`${result.stdout}${result.stderr}`, /DEMO-42 ya se promovió/)
  }
  assert.notEqual(run(['integration', 'reset', target, 'jira', 'NO-EXISTE']).status, 0)

  // Un item que desaparece del remoto cambia el staging, y `sync` lo contaba sin decirlo. Con
  // curación queda marcado; sin ella se borra. Las dos cosas se avisan porque las dos son pérdidas
  // potenciales de trabajo, y la única señal era mirar el directorio.
  const blank = path.join(base, 'vacio.json')
  fs.writeFileSync(blank, '{"issues":[]}')
  // Se le pone algo propio para probar la rama que conserva.
  fs.writeFileSync(draftFile, `${fs.readFileSync(draftFile, 'utf8')}\n- Nota local.\n`)
  const curated = run(['integration', 'sync', target, 'jira', '--fixture', blank])
  assert.equal(curated.status, 0, curated.stderr)
  assert.match(curated.stdout, /1 con curación ya no están en el remoto/)

  // La rama que borra pide un draft sin promover y sin curar: se lo devuelve a pending a mano, como arriba con
  // la promoción interrumpida, y `reset` lo deja igual al snapshot.
  fs.writeFileSync(draftFile, fs.readFileSync(draftFile, 'utf8').replace('state: promoted', 'state: pending')
    .replace(/^promotedAt:.*$/m, 'promotedAt: ""'))
  assert.equal(run(['integration', 'reset', target, 'jira', 'DEMO-42']).status, 0)
  const deleted = run(['integration', 'sync', target, 'jira', '--fixture', blank])
  assert.equal(deleted.status, 0, deleted.stderr)
  assert.match(deleted.stdout, /1 sin curar se fueron del remoto y se borraron/)
  assert.equal(fs.existsSync(staged), false, 'y el directorio efectivamente ya no está')
})

// Por qué un JSON roto se propagaba como archivos que faltan está junto a la lectura que ahora lo corta
// (engine/automation/check.js). Lo que el caso fija son las dos ausencias: que no aparezca `npm install`
// —la acción que no arregla nada— ni la enumeración de ausencias que salen de esa misma causa. Sin ellas,
// un mensaje que nombre el JSON **y además** siga enumerando pasaría igual (caso 174).
test('automation check nombra la config ilegible en vez de culpar al motor', () => {
  const base = tempRoot('cauce-config-rota-')
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar']).status, 0)
  linkEngine(target)
  assert.equal(run(['automation', 'check', target]).status, 0, 'con la config sana pasa')

  fs.writeFileSync(path.join(target, 'ops.config.json'), '{ "project": ')
  const broken = run(['automation', 'check', target])
  assert.notEqual(broken.status, 0)
  assert.match(broken.stderr, /ops\.config\.json no se puede leer/, 'nombra la causa')
  assert.doesNotMatch(broken.stderr, /npm install/,
    'y no manda a bajar una segunda copia de un motor que está instalado')
  assert.doesNotMatch(broken.stderr, /falta engine/, 'ni enumera ausencias que salen de esa misma causa')
})

// Las dos salidas de `integration` que caían del lado equivocado del corte que define `engine/cli/io.js`:
// un registro ilegible y un proveedor que no está en él. Las dos son «no se llegó a la pregunta» —se
// arreglan cambiando la invocación o el archivo que la nombra—, y las dos contestaban el código que dice
// que el proyecto se negó. Sus hermanos ya contestaban USAGE: `contract` sobre un `ops.config.json`
// ilegible, y `enable` sobre un proveedor que Cauce no trae.
test('un registro ilegible y un proveedor inexistente salen como mala invocación', () => {
  const base = tempRoot('cauce-registro-')
  const target = path.join(base, 'demo-ops')
  assert.equal(run(['init', target, '--name', 'Demo', '--mode', 'sidecar']).status, 0)
  linkEngine(target)
  assert.equal(run(['integration', 'list', target]).status, 0, 'con el registro sano, list pasa')

  const missing = run(['integration', 'disable', target, 'no-existe'])
  assert.equal(missing.status, 2, missing.stderr)
  assert.match(missing.stderr, /no está en integrations\/config\.json/)

  fs.writeFileSync(path.join(target, 'integrations', 'config.json'), '{ "providers": ')
  const unreadable = run(['integration', 'list', target])
  assert.equal(unreadable.status, 2, unreadable.stderr)
  assert.match(unreadable.stderr, /integrations\/config\.json ilegible/)
})
