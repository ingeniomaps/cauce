'use strict'

// `guards` de `ops.config.json` (caso 428). Qué garantiza y por qué, en el encabezado de
// `engine/hooks/project-guards.js`.

const { installedProject } = require('../support/environment')
const { chatSession } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { executeAll, hookGroups } = require('../../engine/hooks/run')
const PG = require('../../engine/hooks/project-guards')
const { validateOpsConfig, GUARD_EVENTS } = require('../../engine/config/validate')

// Una instancia con los guards dados, escritos como scripts ejecutables bajo `guards/`, y `OPS_ROOT` apuntando a ella
// mientras corre `fn`: es lo que exporta `run-hook.sh` y lo que pone el puente de Antigravity.
function withGuards(name, scripts, declared, fn, runner) {
  const project = installedProject(name, runner)
  fs.mkdirSync(path.join(project.target, 'guards'))
  for (const [file, body] of Object.entries(scripts)) {
    fs.writeFileSync(path.join(project.target, 'guards', file), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 })
  }
  const config = path.join(project.target, 'ops.config.json')
  fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), guards: declared }))
  const previous = process.env.OPS_ROOT
  process.env.OPS_ROOT = project.target
  try { return fn(project) } finally {
    if (previous === undefined) delete process.env.OPS_ROOT
    else process.env.OPS_ROOT = previous
  }
}

const shell = (cwd, command) => ({ cwd, tool_input: { command } })
const blockedBy = (fn, pattern) => assert.throws(fn, (error) => error.blocked === true && pattern.test(error.message))

// Lee la llamada de stdin como un hook de Claude Code y anota lo que recibió, para que la prueba mire el contrato.
const NO_NPX = 'input=$(cat)\nprintf \'%s\\n%s\\n%s\\n\' "$OPS_ROOT" "$CAUCE_HOOK_EVENT" "$input" > "$OPS_ROOT/seen"\n'
  + 'case "$input" in *npx*) echo "npx no corre en el host" >&2; exit 2;; esac\nexit 0'

test('un guard del proyecto frena con su mensaje y deja pasar lo demás, con la llamada por stdin', () => {
  withGuards('cauce-guards-frena-', { 'no-npx.sh': NO_NPX }, { 'pre-shell': ['guards/no-npx.sh'] }, ({ target }) => {
    blockedBy(() => executeAll(['pre-shell'], shell(target, 'npx husky')),
      /\[guards\/no-npx\.sh\] npx no corre en el host/)
    const [root, event, input] = fs.readFileSync(path.join(target, 'seen'), 'utf8').split('\n')
    assert.equal(root, target)
    assert.equal(event, 'pre-shell')
    assert.equal(JSON.parse(input).tool_input.command, 'npx husky')
    assert.doesNotThrow(() => executeAll(['pre-shell'], shell(target, 'ls')))
  })
})

// Por qué un nombre suelto cuenta como su grupo, y uno de un grupo más grande no, en `eventsOf`.
test('los guards del proyecto corren una vez por evento, lo llame el runner por el grupo o por su único guard', () => {
  assert.deepEqual(PG.eventsOf(['secrets-read'], hookGroups), ['pre-read'])
  assert.deepEqual(PG.eventsOf(['pre-read'], hookGroups), ['pre-read'])
  // Desde el caso 541 `pre-mcp` tiene dos guards, así que `jira-adf` solo ya no es el evento.
  assert.deepEqual(PG.eventsOf(['jira-adf'], hookGroups), [])
  assert.deepEqual(PG.eventsOf(['pre-mcp'], hookGroups), ['pre-mcp'])
  assert.deepEqual(PG.eventsOf(['planning-drift'], hookGroups), ['stop'])
  assert.deepEqual(PG.eventsOf(['pre-shell', 'pre-shell'], hookGroups), ['pre-shell'])
  assert.deepEqual(PG.eventsOf(['destructive'], hookGroups), [])
  assert.deepEqual(PG.eventsOf(['prompt'], hookGroups), [])
  const deny = { 'deny.sh': 'echo "frenado por el proyecto" >&2; exit 2' }
  withGuards('cauce-guards-evento-', deny, { 'pre-shell': ['guards/deny.sh'], 'pre-read': ['guards/deny.sh'] },
    ({ target }) => {
      assert.doesNotThrow(() => executeAll(['destructive'], shell(target, 'ls')), 'un guard suelto no es el evento')
      const read = { cwd: target, tool_input: { file_path: path.join(target, 'README.md') } }
      blockedBy(() => executeAll(['secrets-read'], read), /frenado por el proyecto/)
      blockedBy(() => executeAll(['pre-read'], read), /frenado por el proyecto/)
    })
})

// Con `stop_hook_active` la sesión ya está siguiendo por un cierre frenado: frenarla otra vez es el bucle.
test('en stop, un guard del proyecto no vuelve a frenar a la sesión que ya sigue por un cierre frenado', () => {
  withGuards('cauce-guards-stop-', { 'frena.sh': 'echo no cierres >&2; exit 2' }, { stop: ['guards/frena.sh'] },
    ({ target }) => {
      blockedBy(() => executeAll(['planning-drift'], { cwd: target }), /no cierres/)
      assert.doesNotThrow(() => executeAll(['planning-drift'], { cwd: target, stop_hook_active: true }))
    })
})

// Caso 559: en `stop`, el guard que falla o no termina avisa y deja cerrar; en otro evento sigue frenando.
test('en stop, un guard del proyecto que no contesta avisa en vez de frenar el cierre', () => {
  const scripts = { 'falla.sh': 'echo roto >&2; exit 1', 'tarda.sh': 'sleep 5' }
  const previous = PG.limits.timeoutMs
  try {
    for (const [file, limit, pattern] of [['guards/falla.sh', 20000, /salió con 1: roto; en el cierre eso avisa/],
      // Con un plazo de evento más corto que el mínimo de stop, el aviso nombra el mínimo.
      ['guards/tarda.sh', 300, /no terminó en los 2 s que tiene un guard de stop .*; en el cierre eso avisa/],
      ['guards/no-esta.sh', 20000, /ENOENT/]]) {
      PG.limits.timeoutMs = limit
      withGuards('cauce-guards-stop-roto-', scripts, { stop: [file] }, ({ target }) => {
        const notices = executeAll(['planning-drift'], { cwd: target })
        assert.match(notices.join('\n'), pattern, file)
      })
    }
  } finally {
    PG.limits.timeoutMs = previous
  }
})

test('un guard del proyecto que no contesta frena, y dice por qué', () => {
  const scripts = { 'falla.sh': 'echo roto >&2; exit 1', 'muere.sh': 'kill -KILL $$', 'tarda.sh': 'sleep 5' }
  // El plazo corto es sólo para el que tarda a propósito: con la suite entera corriendo, lanzar un script puede llevar
  // más de unos cientos de milisegundos, y el que tenía que salir con 1 salía por el plazo.
  const cases = [
    ['guards/no-esta.sh', /\[guards\/no-esta\.sh\] .* no se pudo ejecutar \(ENOENT\)/, 20000],
    ['guards/falla.sh', /salió con 1: roto/, 20000],
    ['guards/muere.sh', /lo cortó SIGKILL/, 20000],
    ['guards/tarda.sh', /no terminó dentro de los 0\.3 s que tienen entre todos los guards del evento/, 300],
    ['guards/sin-permiso.sh', /no se pudo ejecutar \(EACCES\)/, 20000],
  ]
  const previous = PG.limits.timeoutMs
  try {
    for (const [file, pattern, limit] of cases) {
      PG.limits.timeoutMs = limit
      withGuards('cauce-guards-roto-', scripts, { 'pre-shell': [file] }, ({ target }) => {
        const locked = path.join(target, 'guards', 'sin-permiso.sh')
        fs.writeFileSync(locked, '#!/usr/bin/env bash\nexit 0\n', { mode: 0o644 })
        blockedBy(() => executeAll(['pre-shell'], shell(target, 'ls')), pattern)
        blockedBy(() => executeAll(['pre-shell'], shell(target, 'ls')), /un guard que no contesta frena/)
      })
    }
  } finally {
    PG.limits.timeoutMs = previous
  }
})

// Un guard que no lee stdin y sale antes de que la llamada termine de entrar deja a `spawnSync` con EPIPE, y además
// con el código y la señal del guard. Con una llamada más grande que el buffer del pipe pasa siempre; con una chica,
// a veces.
test('un guard que sale sin leer la llamada frena por lo que hizo, no por el EPIPE', () => {
  const scripts = { 'falla.sh': 'echo roto >&2; exit 1', 'muere.sh': 'kill -KILL $$', 'pasa.sh': 'exit 0' }
  const big = shell('', `echo ${'x'.repeat(1024 * 1024)}`)
  const cases = [['guards/falla.sh', /salió con 1: roto/], ['guards/muere.sh', /lo cortó SIGKILL/]]
  for (const [file, pattern] of cases) {
    withGuards('cauce-guards-epipe-', scripts, { 'pre-shell': [file] }, ({ target }) => {
      blockedBy(() => executeAll(['pre-shell'], { ...big, cwd: target }), pattern)
    })
  }
  withGuards('cauce-guards-epipe-', scripts, { 'pre-shell': ['guards/pasa.sh'] }, ({ target }) => {
    assert.doesNotThrow(() => executeAll(['pre-shell'], { ...big, cwd: target }))
  })
})

// Un EPIPE sin código ni señal no se reproduce con un proceso de verdad, así que el resultado va escrito a mano: es la
// forma en que `spawnSync` lo devolvería. Sin código ni señal, el EPIPE es lo único que queda para decir.
test('un EPIPE sin código ni señal se dice como EPIPE', () => {
  const pipe = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })
  assert.equal(PG.failureOf({ error: pipe, status: null, signal: null }), 'no se pudo ejecutar (EPIPE)')
  assert.equal(PG.failureOf({ error: pipe, status: 1, signal: null }, 'roto'), 'salió con 1: roto')
  assert.equal(PG.failureOf({ error: pipe, status: null, signal: 'SIGKILL' }), 'lo cortó SIGKILL')
  // Y las otras salidas, en la misma tabla: un error que no es EPIPE manda aunque haya código, y sin error lo dice el
  // código, con lo que escribió o sin nada.
  const timeout = Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' })
  assert.match(PG.failureOf({ error: timeout, status: null, signal: 'SIGTERM' }), /no terminó dentro de los/)
  const missing = Object.assign(new Error('spawnSync ENOENT'), { code: 'ENOENT' })
  assert.equal(PG.failureOf({ error: missing, status: 1, signal: null }), 'no se pudo ejecutar (ENOENT)')
  assert.equal(PG.failureOf({ status: 3, signal: null }), 'salió con 3')
})

// Por qué se comprueba al correrla y no sólo en `check`, en `declaredFor`.
test('una lista de guards mal escrita frena, en vez de dejar correr la herramienta', () => {
  const cases = [
    [{ 'pre-shell': 'guards/no-esta.sh' }, /guards\.pre-shell debe ser una lista de rutas relativas/],
    [{ 'pre-shell': [3] }, /guards\.pre-shell debe ser una lista de rutas relativas/],
    [{ pre_shell: ['guards/no-esta.sh'] }, /guards\.pre_shell no es un evento con guards/],
    [['guards/no-esta.sh'], /guards debe ser un objeto/],
    ['guards/no-esta.sh', /guards debe ser un objeto/],
  ]
  for (const [declared, pattern] of cases) {
    withGuards('cauce-guards-forma-', {}, declared, ({ target }) => {
      blockedBy(() => executeAll(['pre-shell'], shell(target, 'ls')), pattern)
    })
  }
})

// Con `guards` roto no corre ningún guard del proyecto, así que frenar también la escritura que lo arregla dejaba la
// sesión sin salida: la de `ops.config.json` pasa, y la siguen juzgando los guards de Cauce. Cualquier otra, no.
test('con guards roto, la escritura que arregla ops.config.json no la frena la forma rota', () => {
  withGuards('cauce-guards-arreglo-', {}, { pre_shell: ['guards/no-esta.sh'] }, ({ target }) => {
    const writing = (file) => ({ cwd: target, tool_input: { file_path: path.join(target, file), content: '{}' } })
    assert.doesNotThrow(() => PG.runProjectGuards(['pre-files'], writing('ops.config.json'), hookGroups))
    blockedBy(() => PG.runProjectGuards(['pre-files'], writing('README.md'), hookGroups), /no es un evento con guards/)
    blockedBy(() => PG.runProjectGuards(['pre-shell'], shell(target, 'ls'), hookGroups), /no es un evento con guards/)
  })
})

// Las decisiones que frenan, según el encabezado de `project-guards.js`, con su motivo y sin él, y lo que sale en 0
// sin decidir nada.
test('un guard que sale en 0 con una decisión de frenar en JSON frena', () => {
  const scripts = {
    'niega.sh': `echo '${JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny',
      permissionDecisionReason: 'npx no corre acá' } })}'`,
    'bloquea.sh': `echo '${JSON.stringify({ decision: 'block', reason: 'falta el ticket' })}'`,
    'pregunta.sh': `echo '${JSON.stringify({ hookSpecificOutput: { permissionDecision: 'ask',
      permissionDecisionReason: 'confirmá el borrado' } })}'`,
    'permite.sh': `echo '${JSON.stringify({ hookSpecificOutput: { permissionDecision: 'allow' } })}'`,
    'habla.sh': 'echo "todo en orden"',
    'numero.sh': 'echo 3',
    'bloquea-mudo.sh': `echo '${JSON.stringify({ decision: 'block' })}'`,
    'niega-mudo.sh': `echo '${JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny' } })}'`,
    'pregunta-mudo.sh': `echo '${JSON.stringify({ hookSpecificOutput: { permissionDecision: 'ask' } })}'`,
    'corta.sh': `echo '${JSON.stringify({ continue: false, stopReason: 'ventana congelada' })}'`,
    'corta-mudo.sh': `echo '${JSON.stringify({ continue: false })}'`,
  }
  const cases = [['guards/niega.sh', /\[guards\/niega\.sh\] npx no corre acá/],
    ['guards/bloquea.sh', /\[guards\/bloquea\.sh\] falta el ticket/],
    ['guards/pregunta.sh', /\[guards\/pregunta\.sh\] confirmá el borrado .*pide confirmación/],
    ['guards/bloquea-mudo.sh', /\[guards\/bloquea-mudo\.sh\] el guard del proyecto frenó sin decir por qué/],
    ['guards/niega-mudo.sh', /\[guards\/niega-mudo\.sh\] el guard del proyecto frenó sin decir por qué/],
    ['guards/pregunta-mudo.sh', /\[guards\/pregunta-mudo\.sh\] el guard del proyecto pide confirmar/],
    ['guards/corta.sh', /\[guards\/corta\.sh\] ventana congelada/],
    ['guards/corta-mudo.sh', /\[guards\/corta-mudo\.sh\] el guard del proyecto frenó sin decir por qué/]]
  for (const [file, pattern] of cases) {
    withGuards('cauce-guards-json-', scripts, { 'pre-shell': [file] }, ({ target }) => {
      blockedBy(() => executeAll(['pre-shell'], shell(target, 'ls')), pattern)
    })
  }
  for (const file of ['guards/permite.sh', 'guards/habla.sh', 'guards/numero.sh']) {
    withGuards('cauce-guards-json-', scripts, { 'pre-shell': [file] }, ({ target }) => {
      assert.doesNotThrow(() => executeAll(['pre-shell'], shell(target, 'ls')), file)
    })
  }
})

// El plazo es del evento y no de cada guard: el tope del runner los cubre a todos juntos.
test('los guards de un evento comparten el plazo', () => {
  const previous = PG.limits.timeoutMs
  PG.limits.timeoutMs = 3000
  try {
    const slow = { 'lento.sh': 'sleep 2' }
    withGuards('cauce-guards-plazo-', slow, { 'pre-shell': ['guards/lento.sh'] }, ({ target }) => {
      assert.doesNotThrow(() => executeAll(['pre-shell'], shell(target, 'ls')), 'uno solo entra en el plazo')
    })
    withGuards('cauce-guards-plazo-dos-', slow,
      { 'pre-shell': ['guards/lento.sh', 'guards/lento.sh'] }, ({ target }) => {
        blockedBy(() => executeAll(['pre-shell'], shell(target, 'ls')), /no terminó dentro de los 3 s/)
      })
  } finally {
    PG.limits.timeoutMs = previous
  }
})

test('guards sólo acepta eventos que juzgan y rutas relativas a la raíz ops', () => {
  const base = { project: 'P', mode: 'sidecar', workspaceRoots: [{ name: 'app', path: '../app' }] }
  const errors = (guards) => validateOpsConfig({ ...base, guards }).filter((one) => one.includes('guards'))
  assert.deepEqual(errors({ 'pre-shell': ['guards/a.sh'], stop: ['../app/scripts/b.sh'] }), [])
  assert.match(errors(['guards/a.sh']).join('\n'), /guards debe ser un objeto/)
  assert.match(errors({ prompt: ['guards/a.sh'] }).join('\n'), /guards\.prompt no es un evento con guards/)
  for (const bad of ['guards/a.sh', [''], ['/abs/a.sh'], [3]]) {
    assert.match(errors({ 'pre-shell': bad }).join('\n'), /guards\.pre-shell debe ser una lista de rutas relativas/)
  }
})

test('cada grupo del motor está clasificado: admite guards del proyecto o está exento con su razón', () => {
  // Los dos de `prompt` registran el mensaje y le nombran las reglas a la sesión, y los tres `post-` anotan lo que ya
  // corrió: ninguno frena nunca.
  const exempt = ['prompt', 'prompt-notice', 'post-mcp', 'post-read', 'post-asked']
  assert.deepEqual([...GUARD_EVENTS, ...exempt].sort(), Object.keys(hookGroups).sort())
  const schema = require('../../engine/schemas/ops-config.schema.json')
  assert.deepEqual(Object.keys(schema.properties.guards.properties).sort(), [...GUARD_EVENTS].sort())
})

// El puente de Antigravity, lanzado como lo lanza `agy`: es el runner que no tenía dónde registrar un guard propio.
test('en Antigravity el guard del proyecto frena por el puente', () => {
  withGuards('cauce-guards-agy-', { 'no-npx.sh': NO_NPX }, { 'pre-shell': ['guards/no-npx.sh'] },
    ({ workspace, env }) => {
      const answer = (command) => JSON.parse(spawnSync(process.execPath,
        [path.join(workspace, '.agents', 'plugins', 'cauce', 'hook.js'), 'pre-shell'],
        { cwd: workspace, encoding: 'utf8', env,
          input: JSON.stringify({ toolCall: { args: { CommandLine: command, Cwd: workspace } } }) }).stdout.trim())
      const npx = answer('npx husky')
      assert.equal(npx.decision, 'deny')
      assert.match(npx.reason, /npx no corre en el host/)
      assert.deepEqual(answer('ls'), { decision: 'allow' })
    }, 'antigravity')
})

// Caso 559: el puente descartaba el aviso en `stop` y respondía `{ decision: 'stop' }` a secas.
test('en Antigravity, un guard de cierre roto deja cerrar y dice por qué', () => {
  withGuards('cauce-guards-agy-stop-', { 'falla.sh': 'echo roto >&2; exit 1', 'bien.sh': 'exit 0' },
    { stop: ['guards/falla.sh'] }, ({ workspace, env, target, runCli }) => {
      const answer = () => JSON.parse(spawnSync(process.execPath,
        [path.join(workspace, '.agents', 'plugins', 'cauce', 'hook.js'), 'stop'],
        { cwd: workspace, encoding: 'utf8', env, input: JSON.stringify({ workspacePaths: [workspace] }) })
        .stdout.trim())
      const broken = answer()
      assert.equal(broken.decision, 'stop')
      assert.match(broken.reason, /falla\.sh.*salió con 1: roto/)
      const config = path.join(target, 'ops.config.json')
      const declared = JSON.parse(fs.readFileSync(config, 'utf8'))
      fs.writeFileSync(config, JSON.stringify({ ...declared, guards: { stop: ['guards/bien.sh'] } }))
      assert.deepEqual(answer(), { decision: 'stop' })
      // `doctor` corre de verdad los guards de `stop` al sondear el puente: uno que avisa no es un puente roto.
      fs.writeFileSync(config, JSON.stringify({ ...declared, guards: { stop: ['guards/falla.sh'] } }))
      assert.doesNotMatch(runCli(['automation', 'doctor', target, 'antigravity']).stderr, /hook\.js stop desde/)
    }, 'antigravity')
})

test('doctor avisa el guard que no está y el que el runner también registra', () => {
  withGuards('cauce-guards-doctor-', { 'no-npx.sh': NO_NPX },
    { 'pre-shell': ['guards/no-npx.sh'], 'pre-files': ['guards/no-esta.sh'] }, ({ workspace, target, runCli }) => {
      const settings = path.join(workspace, '.claude', 'settings.json')
      const installed = JSON.parse(fs.readFileSync(settings, 'utf8'))
      const registered = JSON.stringify(installed)
      // Las formas en que se registra un comando: suelto, la variable entre comillas, detrás de un intérprete, de `env`
      // o de una bandera.
      const forms = ['$CLAUDE_PROJECT_DIR/ops/guards/no-npx.sh', '"$CLAUDE_PROJECT_DIR"/ops/guards/no-npx.sh',
        'bash ops/guards/no-npx.sh', '/usr/bin/env bash "$CLAUDE_PROJECT_DIR"/ops/guards/no-npx.sh',
        'bash -e ops/guards/no-npx.sh']
      for (const command of forms) {
        const copy = JSON.parse(registered)
        copy.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [{ type: 'command', command }] })
        fs.writeFileSync(settings, JSON.stringify(copy))
        const doctor = runCli(['automation', 'doctor', target, 'claude'])
        const said = `${doctor.stdout}${doctor.stderr}`
        assert.match(said, /guards\.pre-files: guards\/no-esta\.sh no existe o no es ejecutable/, command)
        assert.match(said, /guards\/no-npx\.sh también está registrado acá, y con guards\.pre-shell .* corre dos veces/,
          command)
        assert.notEqual(doctor.status, 0, 'un guard que no está es un error, no una advertencia')
      }
      // Un intérprete sin script no es el guard de nadie: no se confunde con uno registrado dos veces.
      const bare = JSON.parse(registered)
      bare.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [{ type: 'command', command: 'bash' }] })
      fs.writeFileSync(settings, JSON.stringify(bare))
      const alone = runCli(['automation', 'doctor', target, 'claude'])
      assert.doesNotMatch(`${alone.stdout}${alone.stderr}`, /también está registrado acá/)
    }, 'claude')
})

// El aviso de un guard que deja pasar llega a la sesión (caso 466): con un 0 se perdía todo lo que había dicho.
const WARNS = 'cat >/dev/null\necho "falta el sello" >&2\nexit 0'
const hookRun = (target, command, group = 'pre-shell') => spawnSync(process.execPath,
  [path.join(__dirname, '..', '..', 'engine', 'hooks', 'run.js'), group], {
    input: JSON.stringify(shell(target, command)), encoding: 'utf8', env: { ...process.env, OPS_ROOT: target },
  })

test('lo que dice por stderr un guard que sale 0 le llega a la sesión sin frenar', () => {
  withGuards('cauce-guards-aviso-', { 'avisa.sh': WARNS }, { 'pre-shell': ['guards/avisa.sh'] }, ({ target }) => {
    assert.deepEqual(executeAll(['pre-shell'], shell(target, 'ls')), ['[guards/avisa.sh] falta el sello'])
    const result = hookRun(target, 'ls')
    assert.equal(result.status, 0)
    const said = JSON.parse(result.stdout)
    assert.equal(said.hookSpecificOutput.hookEventName, 'PreToolUse')
    assert.match(said.hookSpecificOutput.additionalContext, /falta el sello/)
    assert.match(said.systemMessage, /falta el sello/)
    assert.equal(said.hookSpecificOutput.permissionDecision, undefined, 'avisar no decide nada')
  })
})

test('un guard que sale 0 callado no agrega nada a la salida del hook', () => {
  const silent = 'cat >/dev/null\nexit 0'
  withGuards('cauce-guards-calla-', { 'calla.sh': silent }, { 'pre-shell': ['guards/calla.sh'] }, ({ target }) => {
    assert.deepEqual(executeAll(['pre-shell'], shell(target, 'ls')), [])
    assert.equal(hookRun(target, 'ls').stdout, '', 'Claude Code lee esta salida como la decisión del hook')
  })
})

test('el aviso se recorta: un guard ruidoso no se lleva el contexto de la sesión', () => {
  const noisy = 'cat >/dev/null\nhead -c 9000 /dev/zero | tr "\\0" x >&2\nexit 0'
  withGuards('cauce-guards-ruido-', { 'r.sh': noisy }, { 'pre-shell': ['guards/r.sh'] }, ({ target }) => {
    const [notice] = executeAll(['pre-shell'], shell(target, 'ls'))
    assert.ok(notice.length < 2100, `midió ${notice.length}`)
    assert.match(notice, /recortado/)
  })
})

test('un guard que frena gana sobre el aviso de otro', () => {
  const scripts = { 'avisa.sh': WARNS, 'frena.sh': 'cat >/dev/null\necho no >&2\nexit 2' }
  withGuards('cauce-guards-gana-', scripts, { 'pre-shell': ['guards/avisa.sh', 'guards/frena.sh'] }, ({ target }) => {
    const result = hookRun(target, 'ls')
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /\[guards\/frena\.sh\] no/)
  })
})

test('el aviso viaja junto con el diálogo que abre otro guard, en un solo JSON', () => {
  const { askOutput } = require('../../engine/hooks/run')
  const said = JSON.parse(askOutput('¿seguro?', ['[g] falta el sello']))
  assert.equal(said.hookSpecificOutput.permissionDecision, 'ask')
  assert.equal(said.hookSpecificOutput.permissionDecisionReason, '¿seguro?')
  assert.match(said.hookSpecificOutput.additionalContext, /falta el sello/)
  assert.equal(JSON.parse(askOutput('¿seguro?')).hookSpecificOutput.additionalContext, undefined)
})

test('el puente de Antigravity inyecta el aviso antes del siguiente turno, una vez y por conversación', () => {
  withGuards('cauce-guards-agy-turno-', { 'avisa.sh': WARNS }, { 'pre-shell': ['guards/avisa.sh'] },
    ({ workspace, env }) => {
      const call = (event, input) => JSON.parse(spawnSync(process.execPath,
        [path.join(workspace, '.agents', 'plugins', 'cauce', 'hook.js'), event],
        { cwd: workspace, encoding: 'utf8', env, input: JSON.stringify(input) }).stdout.trim())
      const id = `prueba-${process.pid}`
      const args = { CommandLine: 'ls', Cwd: workspace }
      assert.deepEqual(call('pre-shell', { conversationId: id, toolCall: { args } }), { decision: 'allow' })
      assert.deepEqual(call('pre-invocation', { conversationId: `otra-${id}` }), {})
      const [step] = call('pre-invocation', { conversationId: id }).injectSteps
      assert.match(step.ephemeralMessage, /falta el sello/)
      assert.deepEqual(call('pre-invocation', { conversationId: id }), {}, 'ya entregado')
      call('pre-shell', { toolCall: { args: { CommandLine: 'ls', Cwd: workspace } } })
      assert.deepEqual(call('pre-invocation', {}), {}, 'sin conversación no se le entrega a otra sesión')
      const broken = spawnSync(process.execPath,
        [path.join(workspace, '.agents', 'plugins', 'cauce', 'hook.js'), 'pre-invocation'],
        { cwd: workspace, encoding: 'utf8', env, input: '{roto' })
      assert.deepEqual(JSON.parse(broken.stdout.trim()), {}, 'un turno no se niega por una entrada rota')
    }, 'antigravity')
})

test('el aviso guardado por el puente se entrega una vez, y sin conversación no se guarda', () => {
  const { keepNotices, pendingNotices } = require('../../automatization/runners/antigravity/hook')
  const call = { conversationId: `directa-${process.pid}` }
  keepNotices(call, ['[g] uno'])
  keepNotices(call, ['[g] dos'])
  assert.match(pendingNotices(call).injectSteps[0].ephemeralMessage, /uno\n\[g\] dos/)
  assert.deepEqual(pendingNotices(call), {})
  keepNotices({}, ['[g] suelto'])
  assert.deepEqual(pendingNotices({}), {})
  assert.deepEqual(pendingNotices(null), {})
})

// Caso 556: un guard del proyecto que carga el motor y pide confirmar con `HOW`. Dentro de su proceso la llamada
// parece tener diálogo, pero nadie lo abre, así que lo frenado queda esperando el sí del mensaje siguiente.
const ASKING = `const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'))
const A = require(${JSON.stringify(path.resolve(__dirname, '..', '..', 'engine', 'hooks', 'approval.js'))})
const C = require(${JSON.stringify(path.resolve(__dirname, '..', '..', 'engine', 'hooks', 'chat.js'))})
const item = 'release push api line/acme:line/acme'
if (!C.unauthorizedNow(input, [item]).length) process.exit(0)
process.stderr.write(A.HOW(null, [item], input))
process.exit(2)`

test('un guard del proyecto que pide confirmar deja lo frenado esperando el sí, sin prometer un diálogo', () => {
  withGuards('cauce-guards-pide-', { 'pide.sh': 'exec node "$OPS_ROOT/guards/pide.cjs"' },
    { 'pre-shell': ['guards/pide.sh'] }, ({ target }) => {
      fs.writeFileSync(path.join(target, 'guards', 'pide.cjs'), ASKING)
      const call = (said) => ({ hook_event_name: 'PreToolUse', permission_mode: 'auto', ...said(shell(target, 'ls')) })
      for (const [answer, passes] of [['dale', true], ['no, esperá', false]]) {
        const chat = chatSession()
        try {
          assert.throws(() => executeAll(['pre-shell'], call(chat.says('revisado'))), (error) => error.blocked
            && !error.ask && /release push api/.test(error.message) && !/diálogo/.test(error.message))
          const next = () => executeAll(['pre-shell'], call(chat.says(answer)))
          if (passes) assert.doesNotThrow(next, answer)
          else blockedBy(next, /niega o frena/)
        } finally { chat.close() }
      }
    })
})


// Uno lento que agota el plazo no deja sin el suyo al que viene detrás: el que frena con 2 sigue frenando.
test('en stop, un guard lento no le quita el plazo al que frena', () => {
  const scripts = { 'lento.sh': 'sleep 1', 'frena.sh': 'echo no cierres >&2; exit 2' }
  const previous = PG.limits.timeoutMs
  PG.limits.timeoutMs = 300
  try {
    withGuards('cauce-guards-stop-orden-', scripts, { stop: ['guards/lento.sh', 'guards/frena.sh'] }, ({ target }) => {
      blockedBy(() => executeAll(['planning-drift'], { cwd: target }), /no cierres/)
    })
  } finally {
    PG.limits.timeoutMs = previous
  }
})
