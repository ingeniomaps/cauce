'use strict'

// Publicar: qué lo autoriza, qué no lo autoriza nunca, y quién puede escribir las llaves.

const { tempRoot, outsideTempRoot } = require('../support/environment')
const { blocked, git, chatSession, messageOf, pushRoot, WORK, LIVE } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { execute, executeAll } = require('../../engine/hooks/run')

const LIVE_ASK = /la rama viva[\s\S]*reintentá el mismo push/

test('un push que la persona ordena con su remoto y su rama pasa, y ningún otro', () => {
  const root = pushRoot('ops-hook-push-orden-')
  const push = (call, command) => call({ cwd: root, tool_input: { command } })
  const chat = chatSession()
  try {
    const asked = chat.says('Subí la rama: git push origin feat/x')
    assert.doesNotThrow(() => execute('destructive', push(asked, 'git push origin feat/x')))
    blocked('destructive', push(asked, 'git push origin feat/y'), WORK)
    blocked('destructive', push(asked, 'git push upstream feat/x'), WORK)
    blocked('destructive', push(asked, 'git push origin feat/x feat/y'), WORK)
    const withFlag = push(chat.says('subí feat/x a origin'), 'git push -u origin feat/x')
    assert.doesNotThrow(() => execute('destructive', withFlag))
    // El verbo no decide (caso 522): ordena la frase que nombra remoto y rama.
    for (const message of ['mandá feat/x a origin', 'llevá feat/x a origin', 'dale con feat/x en origin']) {
      const alone = chatSession()
      try { assert.doesNotThrow(() => execute('destructive', push(alone.says(message), 'git push origin feat/x')),
        message) } finally { alone.close() }
    }
    // Lo que frena: el basename, una negación en cualquier lugar del mensaje o la rama exceptuada, la pregunta, el
    // mensaje que arranca frenando, y un nombre dentro de otro.
    for (const [message, command] of [
      ['Arreglá el login y no subas nada', 'git push origin feat/login'],
      ['no subas feat/x a origin', 'git push origin feat/x'],
      ['no hay que subir feat/x a origin', 'git push origin feat/x'],
      ["don't push feat/x to origin", 'git push origin feat/x'],
      ['subí main a origin y feat/x no', 'git push origin feat/x'],
      ['subí a origin todo menos feat/x', 'git push origin feat/x'],
      ['subí main y feat/x a origin, pero no feat/x', 'git push origin feat/x'],
      ['feat/x a origin, no lo subas', 'git push origin feat/x'],
      ['feat/x a origin: no', 'git push origin feat/x'],
      ['subí feat/x a origin, no main', 'git push origin feat/x'],
      ['¿qué tiene origin feat/x?', 'git push origin feat/x'],
      ['pará, subí feat/x a origin después', 'git push origin feat/x'],
      ['subí feat/xy a origin2', 'git push origin feat/x'],
    ]) {
      // Cada frase en su sesión: lo que se mide es si la frase ordena, y con una sesión compartida el bloqueo
      // de la anterior queda pendiente y ésta lo confirmaría (caso 184) — otra pregunta, que es del chat.
      const alone = chatSession()
      try { blocked('destructive', push(alone.says(message), command), WORK) } finally { alone.close() }
    }
    // Sin persona no hay orden: un subagente, CI o el registro de otro mensaje.
    const order = chat.says('subí feat/x a origin')
    blocked('destructive', push((extra) => order({ ...extra, agent_id: 'sub' }), 'git push origin feat/x'),
      /desde un subagente/)
    blocked('destructive', push((extra) => order({ ...extra, prompt_id: 'otro' }), 'git push origin feat/x'), WORK)
    process.env.CI = '1'
    try { blocked('destructive', push(order, 'git push origin feat/x'), WORK) } finally { delete process.env.CI }
    // La orden no habilita el force, ni un push sin destino que comparar.
    blocked('destructive', push(chat.says('git push --force origin feat/x'), 'git push --force origin feat/x'),
      /R8 lo prohíbe/)
    blocked('destructive', push(chat.says('pusheá'), 'git push'), /nombralos/)
  } finally { chat.close() }
})

test('un «dale» a un push frenado aprueba ese push y ningún otro', () => {
  const root = pushRoot('ops-hook-push-dale-')
  const push = (call, command) => call({ cwd: root, tool_input: { command } })
  const chat = chatSession()
  try {
    const stopped = messageOf('destructive', push(chat.says('subí la rama'), 'git push origin feat/x'))
    assert.match(stopped, /si lo que contesta es un sí, reintentá el mismo push/)
    // Una prohibición de publicar en otra oración retiene el push aunque no nombre la rama: leer sólo la
    // primera cláusula la perdía, y el «dale» siguiente publicaba lo que ella acababa de prohibir.
    for (const forbid of ['Seguí con el refactor. No hagas push todavía', 'dale con los tests, pero no subas nada']) {
      const one = chatSession()
      try {
        messageOf('destructive', push(one.says(forbid), 'git push origin feat/x'))
        blocked('destructive', push(one.says('dale'), 'git push origin feat/x'), WORK)
      } finally { one.close() }
    }
    // Frenado mientras ella decía que no, no se ofrece confirmar: un sí no lo aprobaría (caso 188).
    const denied = chatSession()
    try {
      const notHeld = messageOf('destructive', push(denied.says('no, esperá'), 'git push origin feat/x'))
      assert.match(notHeld, /no quedó esperando su confirmación/)
      assert.doesNotMatch(notHeld, /reintentá el mismo push/)
    } finally { denied.close() }
    assert.match(stopped, /\n {2}push origin feat\/x @ \S+\n/)
    const goAhead = chat.says('dale')
    assert.doesNotThrow(() => execute('destructive', push(goAhead, 'git push origin feat/x')))
    blocked('destructive', push(goAhead, 'git push origin feat/y'), WORK)
    // Un push sin destino que resolver también queda pendiente: no hay línea que aprobar, pero sí «dale».
    messageOf('destructive', push(chat.says('pusheá'), 'git push'))
    assert.doesNotThrow(() => execute('destructive', push(chat.says('dale'), 'git push')))
  } finally { chat.close() }
})

test('.ops-approval aprueba un push por su línea exacta, sin patrones', () => {
  const root = pushRoot('ops-hook-push-archivo-')
  const push = (command) => ({ cwd: root, tool_input: { command } })
  // Con el repositorio del que sale: `origin` se llama igual en todos (caso 446).
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'),
    'push origin feat/x\n')
  blocked('destructive', push('git push origin feat/x'), WORK)
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'),
    `push origin feat/x @ ${root}\npush origin main @ ${root}\npush origin feat/* @ ${root}\ngit push @ ${root}\n`)
  assert.doesNotThrow(() => execute('destructive', push('git push origin feat/x')))
  blocked('destructive', push('git push origin feat/y'), WORK)
  // La línea exacta alcanza la rama viva: la escribe una persona a mano, y el agente no puede.
  assert.doesNotThrow(() => execute('destructive', push('git push origin main')))
  blocked('destructive', push('git push origin master'), LIVE)
  // Una línea sin destino sería un permiso para cualquier rama.
  blocked('destructive', push('git push'), /nombralos/)
})

// Por qué la publicación es la salvedad de lo que se concede está en `publish`, sobre la llamada que lo
// decide.
test('la orden de publicar vale para esa operación y no para el mensaje siguiente', () => {
  const root = pushRoot('ops-hook-push-no-concede-')
  const push = (call, command) => call({ cwd: root, tool_input: { command } })
  const chat = chatSession()
  try {
    assert.doesNotThrow(() => execute('destructive',
      push(chat.says('subí feat/x a origin'), 'git push origin feat/x')))
    blocked('destructive', push(chat.says('gracias, seguí'), 'git push origin feat/x'), WORK)
  } finally { chat.close() }
})

// Una aprobación se consume sin dejar nada: el «dale» publicaba y un mensaje después no quedaba quién lo
// había autorizado, ni en el registro del chat ni en la instancia (caso 112).
test('un push que pasa por una aprobación deja su línea en el rastro de la instancia', () => {
  const root = pushRoot('ops-hook-push-rastro-')
  const log = path.join(root, 'planning', '.push-log')
  const trail = () => fs.readFileSync(log, 'utf8').trim().split('\n').map((one) => JSON.parse(one))
  const push = (call, command) => call({ cwd: root, tool_input: { command } })
  const chat = chatSession()
  try {
    // Lo que no publica no se anota: hasta que un push pasa, el archivo no existe.
    blocked('destructive', push(chat.says('revisá el repositorio'), 'git push origin feat/x'), WORK)
    assert.equal(fs.existsSync(log), false, 'un push frenado no dejó rastro de haberse autorizado')
    assert.doesNotThrow(() => execute('destructive',
      push(chat.says('subí feat/x a origin'), 'git push origin feat/x')))
    const [first] = trail()
    assert.deepEqual(Object.keys(first), ['authorizedAt', 'remote', 'branch', 'via', 'session'])
    // La fecha es la de la autorización y el nombre lo dice: el hook corre antes del comando.
    assert.match(first.authorizedAt, /^\d{4}-\d{2}-\d{2}T/)
    assert.equal(first.remote, 'origin')
    assert.equal(first.branch, 'feat/x')
    assert.ok(first.session, 'sin la sesión no se puede volver a la conversación que lo autorizó')
    // Las tres vías se distinguen, y el rastro sólo agrega.
    messageOf('destructive', push(chat.says('subí la rama'), 'git push origin feat/y'))
    assert.doesNotThrow(() => execute('destructive', push(chat.says('dale'), 'git push origin feat/y')))
    fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `push origin feat/z @ ${root}\n`)
    assert.doesNotThrow(() => execute('destructive', push(chat.says('seguí'), 'git push origin feat/z')))
    assert.deepEqual(trail().map((one) => [one.branch, one.via]),
      [['feat/x', 'orden'], ['feat/y', 'dale'], ['feat/z', '.ops-approval']])
    // El texto de la persona no sale del temporal.
    assert.equal(/subí feat\/x a origin/.test(fs.readFileSync(log, 'utf8')), false)
  } finally { chat.close() }
})

test('un push por allowPush no escribe el rastro: esa autorización ya está en la configuración', () => {
  const root = pushRoot('ops-hook-push-rastro-llave-', { allowPush: true })
  assert.doesNotThrow(() => execute('destructive',
    { cwd: root, tool_input: { command: 'git push origin feat/x' } }))
  assert.equal(fs.existsSync(path.join(root, 'planning', '.push-log')), false)
})

// Un repositorio sin Cauce no tiene dónde anotar, y eso no cambia lo que se decide.
test('un push ordenado fuera de una instancia pasa sin rastro que escribir', () => {
  const outside = outsideTempRoot('ops-hook-push-sin-raiz-')
  const chat = chatSession()
  try {
    assert.doesNotThrow(() => execute('destructive',
      chat.says('subí feat/x a origin')({ cwd: outside, tool_input: { command: 'git push origin feat/x' } })))
    assert.deepEqual(fs.readdirSync(outside), [], 'sin raíz no se escribió nada en ningún lado')
  } finally { chat.close() }
})

// La garantía de anotar desde un hook que corre antes del comando: cuando el rastro se escribe, el push ya
// estaba autorizado, así que no poder escribirlo no puede frenarlo.
test('un rastro que no se puede escribir no frena el push que ya estaba autorizado', () => {
  const root = tempRoot('ops-hook-push-rastro-roto-')
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ mode: 'embedded', runner: { allowPush: false } }))
  // `planning` como archivo y no como directorio: la raíz sigue resolviendo —lo que se pregunta es si
  // existe— y escribir adentro falla, que es lo único que hacía falta montar.
  fs.writeFileSync(path.join(root, 'planning'), '')
  const chat = chatSession()
  try {
    assert.doesNotThrow(() => execute('destructive',
      chat.says('subí feat/x a origin')({ cwd: root, tool_input: { command: 'git push origin feat/x' } })))
    assert.equal(fs.statSync(path.join(root, 'planning')).isFile(), true)
  } finally { chat.close() }
})

test('una redirección en el push no es otra rama (caso 525)', () => {
  const root = pushRoot('ops-hook-push-redireccion-')
  for (const command of ['git push origin feat/x 2>&1', 'git push -u origin feat/x 2>&1; echo "exit=$?"',
    'git push origin feat/x > /tmp/push.log', 'git push origin feat/x 2>/dev/null',
    'git push origin feat/x 2> err.log', 'git push origin feat/x &> push.log',
    'git push origin feat/x >> push.log 2>&1', 'git push origin feat/x >& push.log',
  ]) {
    const chat = chatSession()
    try {
      assert.doesNotThrow(() => execute('destructive',
        chat.says('subí feat/x a origin')({ cwd: root, tool_input: { command } })), command)
    } finally { chat.close() }
  }
  // Sólo al final: lo que sigue a una redirección y no es otra no se lee —una rama, un `--force`, un `+`—, así que el
  // push frena entero en vez de aprobarse por una rama que no es la que se publica.
  for (const command of ['git push 2>&1 origin feat/y', 'git push &> push.log origin feat/y',
    'git push origin feat/x 2>&1 --force', 'git push origin feat/x 2>&1 -f', 'git push origin 2>&1 +feat/x',
    'git push origin >& feat/x', 'git push origin feat/x >|log main', "git push origin feat/x '>x:main'"]) {
    const chat = chatSession()
    try {
      const call = chat.says('subí feat/x a origin')({ cwd: root, tool_input: { command } })
      assert.doesNotMatch(messageOf('destructive', call), /\n {2}push origin (?:2>|feat\/x @)/, command)
    } finally { chat.close() }
  }
})

// Caso 687.
test('un comentario al final del push no es otra rama', () => {
  const root = pushRoot('ops-hook-push-comentario-')
  const commands = ['git push origin feat/x # ok', 'git push origin feat/x #main', 'git push origin feat/x 2>&1 # x']
  for (const command of commands) {
    const chat = chatSession()
    try {
      assert.doesNotThrow(() => execute('destructive',
        chat.says('subí feat/x a origin')({ cwd: root, tool_input: { command } })), command)
    } finally { chat.close() }
  }
  // Un `#` entre comillas es parte de la palabra: la rama sigue contando, y un valor con espacio no esconde la rama
  // que se publica de verdad, que la orden de otra no aprueba: frena nombrándola, o por lo que el shell expande.
  for (const command of ["git push origin feat/x '#main'", 'git push -o "ci.skip #now" origin main',
    "git push --push-option 'a #b' origin main", "git push -o $'it\\'s #x' origin main",
    'git push -o ${v/ #/y} origin main', 'git push -o ${v:- #x} origin main', 'git push -o \\#x origin main',
    'git push -o a\\ #b origin main', 'git push -o `echo a #b` origin main', 'git push origin feat/x\u00a0#y main']) {
    const chat = chatSession()
    try {
      const call = chat.says('subí feat/x a origin')({ cwd: root, tool_input: { command } })
      assert.match(messageOf('destructive', call), /main|expande el shell/, command)
    } finally { chat.close() }
  }
})

// Caso 690: el valor de la `o` al final de banderas cortas juntas, o de una larga abreviada, no es el remoto.
test('banderas cortas juntas o largas abreviadas no corren el remoto', () => {
  const root = pushRoot('ops-hook-push-cortas-')
  for (const [command, pass] of [['git push -uo ci origin feat/x', true], ['git push -uo ci origin main', false],
    ['git push --push ci origin feat/x', true], ['git push --push ci origin main', false]]) {
    const chat = chatSession()
    try {
      const call = chat.says('subí feat/x a origin')({ cwd: root, tool_input: { command } })
      if (pass) assert.doesNotThrow(() => execute('destructive', call), command)
      else assert.match(messageOf('destructive', call), /\n {2}push origin main @/, command)
    } finally { chat.close() }
  }
})

test('lo que no se puede leer detrás de una redirección no lo destraba ni allowPush ni un «dale» (caso 525)', () => {
  const root = pushRoot('ops-hook-push-ilegible-', { allowPush: true })
  for (const command of ['git push origin feat/x 2>/dev/null main', 'git push origin feat/x > log --all',
    'git push origin feat/x 2>&1 --tags']) {
    blocked('destructive', { cwd: root, tool_input: { command } }, /no se puede leer a dónde publica/)
  }
  const chat = chatSession()
  try {
    const call = { cwd: root, tool_input: { command: 'git push origin feat/x 2>/dev/null main' } }
    blocked('destructive', chat.says('subí feat/x a origin')(call), /no se puede leer a dónde publica/)
    blocked('destructive', chat.says('dale')(call), /no se puede leer a dónde publica/)
  } finally { chat.close() }
})

test('allowPush no alcanza la rama viva sin su permiso, ni a un subagente con ningún permiso', () => {
  const root = pushRoot('ops-hook-push-viva-', { allowPush: true })
  const push = (command, extra = {}) => ({ cwd: root, tool_input: { command }, ...extra })
  const declare = (runner) => fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ mode: 'embedded', runner }))
  assert.doesNotThrow(() => execute('destructive', push('git push origin feat/x')))
  for (const command of ['git push origin main', 'git push origin master', 'git push origin HEAD:main',
    'git push origin :main', 'git push origin --delete main', 'git push --all origin',
    'git push origin feat/x refs/heads/main']) {
    blocked('destructive', push(command), LIVE)
  }
  const stopped = messageOf('destructive', push('git push origin main'))
  assert.match(stopped, /runner\.pushToLiveBranches/)
  assert.match(stopped, /\n {2}push origin main @ \S+\n/)
  blocked('destructive', push('git push origin feat/x', { agent_id: 'sub' }), /desde un subagente/)

  // Nombrada, la rama viva queda como una de trabajo: la alcanza la llave, y la otra sigue afuera.
  declare({ allowPush: true, pushToLiveBranches: ['main'] })
  assert.doesNotThrow(() => execute('destructive', push('git push origin main')))
  blocked('destructive', push('git push origin master'), LIVE)
  blocked('destructive', push('git push origin main', { agent_id: 'sub' }), /desde un subagente/)
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `push origin feat/x @ ${root}\n`)
  blocked('destructive', push('git push origin feat/x', { agent_id: 'sub' }), /desde un subagente/)
  fs.rmSync(path.join(root, 'planning', '.ops-approval'))

  // La orden del chat sola tampoco la alcanza: se confirma, nombrarla no alcanza (casos 522, 658 y 668), porque «main
  // está detrás de origin» la nombra igual que un pedido.
  const unlisted = chatSession()
  try {
    declare({ allowPush: false })
    assert.match(messageOf('destructive', unlisted.says('subí main a origin')(push('git push origin main'))),
      /la rama viva[\s\S]*reintentá el mismo push/)
  } finally { unlisted.close() }
  const chat = chatSession()
  try {
    declare({ allowPush: false, pushToLiveBranches: ['main'] })
    blocked('destructive', chat.says('subí main a origin')(push('git push origin main')), LIVE_ASK)
    assert.doesNotThrow(() => execute('destructive', chat.says('dale')(push('git push origin main'))))
    for (const message of ['main está detrás de origin', 'revisá main en origin']) {
      const alone = chatSession()
      const dialog = { hook_event_name: 'PreToolUse', permission_mode: 'default' }
      try {
        // Primero con diálogo, que no deja nada pendiente: al revés, el segundo mensaje sería la respuesta al bloqueo.
        assert.throws(() => executeAll(['destructive'], alone.says(message)(push('git push origin main', dialog))),
          (error) => error.ask === true, message)
        blocked('destructive', alone.says(message)(push('git push origin main')), LIVE_ASK)
      } finally { alone.close() }
    }
  } finally { chat.close() }
})

test('la rama por defecto del remoto es viva, y un push sin argumentos se resuelve por su upstream', () => {
  const base = tempRoot('ops-hook-push-git-')
  git(['init', '-q', '--bare', '-b', 'develop', 'remote.git'], base)
  const root = path.join(base, 'work')
  git(['clone', '-q', 'remote.git', 'work'], base)
  git(['config', 'user.email', 'prueba@ejemplo'], root)
  git(['config', 'user.name', 'Prueba'], root)
  git(['commit', '-q', '--allow-empty', '-m', 'x'], root)
  // Publicar de verdad, contra un remoto que es un directorio del banco: es lo que deja el upstream puesto.
  git(['push', '-q', '-u', 'origin', 'HEAD:develop'], root)
  git(['remote', 'set-head', 'origin', 'develop'], root)
  git(['switch', '-q', '-c', 'feat/x'], root)
  git(['push', '-q', '-u', 'origin', 'feat/x'], root)
  fs.mkdirSync(path.join(root, 'planning'))
  const declare = (allowPush) => fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ mode: 'embedded', runner: { allowPush } }))
  declare(true)
  const push = (command, call = (one) => one) => call({ cwd: root, tool_input: { command } })

  blocked('destructive', push('git push origin develop'), /develop, la rama viva/)
  assert.doesNotThrow(() => execute('destructive', push('git push')), 'en feat/x publica en origin feat/x')
  assert.doesNotThrow(() => execute('destructive', push('git push origin')))
  git(['switch', '-q', 'develop'], root)
  blocked('destructive', push('git push'), /develop, la rama viva/)
  blocked('destructive', push('git push origin HEAD'), /develop, la rama viva/)

  git(['switch', '-q', 'feat/x'], root)
  declare(false)
  const chat = chatSession()
  try {
    assert.doesNotThrow(() => execute('destructive', push('git push', chat.says('subí feat/x a origin'))))
    blocked('destructive', push('git push', chat.says('subí feat/y a origin')), WORK)
  } finally { chat.close() }
})

// El permiso de push dentro de `ops.config.json` (caso 114). Qué protege y qué deja pasar a propósito lo
// explica su módulo.
const BASE_CONFIG = {
  mode: 'embedded',
  workspaceRoots: [{ name: 'app', path: '.' }],
  runner: { maxTaskHours: 4, allowPush: false },
}
const KEYS = /runner\.allowPush, runner\.pushToLiveBranches y runner\.liveBranches/

function configRoot(prefix, runner = {}) {
  const root = tempRoot(prefix)
  fs.mkdirSync(path.join(root, 'planning'), { recursive: true })
  const config = { ...BASE_CONFIG, runner: { ...BASE_CONFIG.runner, ...runner } }
  fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify(config, null, 2))
  return { root, file: path.join(root, 'ops.config.json'), config }
}

test('las llaves del push no se escriben desde una herramienta, y el resto del archivo sí', () => {
  const { root, file, config } = configRoot('ops-hook-config-escritura-')
  const write = (content, target = file) => ({
    cwd: root, tool_input: { file_path: target, content: JSON.stringify(content, null, 2) },
  })
  // Lo que proteger sólo esos campos conserva: el archivo sigue siendo la salida que el límite de
  // raíces recomienda, y frenarlo entero repondría el candado que el 090 sacó. Una raíz nueva frena (caso 373,
  // en el encabezado de `ops-config.js`); el resto del archivo pasa, y la entrada confirmada también.
  const roots = { ...config, workspaceRoots: [{ name: 'app', path: '../app' }] }
  const outsideRoots = { ...config, writableOutsideRoots: ['../notas'] }
  assert.doesNotThrow(() => execute('ops-config', write(config)))
  assert.doesNotThrow(() => execute('ops-config', write({ ...config, runner: { ...config.runner, maxTaskHours: 2 } })))
  assert.doesNotThrow(() => execute('ops-config', write({ x: 1 }, path.join(root, 'package.json'))))
  const widens = /ensancha lo que el límite de raíces deja escribir/
  blocked('ops-config', write(roots), widens)
  blocked('ops-config', write(outsideRoots), widens)
  assert.doesNotMatch(messageOf('ops-config', write(roots)), KEYS, 'y no se confunde con las llaves del push')

  // Las tres formas de tocarlas: prender la llave, nombrar la rama viva, y sacar lo que estaba puesto.
  const withKey = { ...config, runner: { ...config.runner, allowPush: true } }
  const withLiveBranch = { ...config, runner: { ...config.runner, pushToLiveBranches: ['main'] } }
  blocked('ops-config', write(withKey), KEYS)
  blocked('ops-config', write(withLiveBranch), KEYS)
  const previous = configRoot('ops-hook-config-quita-', { pushToLiveBranches: ['main'] })
  blocked('ops-config', {
    cwd: previous.root,
    tool_input: { file_path: previous.file, content: JSON.stringify(BASE_CONFIG, null, 2) },
  }, KEYS)

  // El mensaje deja el permiso como cosa de la persona y dice qué **no** frena, que es la mitad que
  // evita que el guard se lea como el candado del 090.
  const stopped = messageOf('ops-config', write(withKey))
  assert.match(stopped, /Lo decide una persona/)
  assert.match(stopped, /El resto del archivo no lo frena este guard/)

  // Un fragmento no es el archivo, así que no hay dos contenidos que comparar.
  blocked('ops-config', { cwd: root, tool_input: { file_path: file, new_string: '"allowPush": true' } },
    /no puede verificar no autoriza/)
})

test('por shell se frena toda escritura sobre ops.config.json, que es lo único decidible ahí', () => {
  const { root, file } = configRoot('ops-hook-config-shell-')
  const sh = (command) => ({ cwd: root, tool_input: { command } })
  blocked('ops-config-shell', sh(`sed -i 's/"allowPush": false/"allowPush": true/' ${file}`), KEYS)
  blocked('ops-config-shell', sh(`echo '{}' > ${file}`), KEYS)
  blocked('ops-config-shell', sh(`cp /tmp/otra.json ${file}`), KEYS)
  // La ruta relativa se resuelve contra el cwd, igual que en el límite de raíces.
  blocked('ops-config-shell', sh('sed -i s/false/true/ ops.config.json'), KEYS)
  // Caso 703: detrás de un blanco escapado, el `#` no es comentario ni esconde las comillas y la escritura que siguen.
  blocked('ops-config-shell', sh(`ls a\\ #b 'q\nzz' ; echo k > ops.config.json ; echo '\n'`), KEYS)
  const stopped = messageOf('ops-config-shell', sh(`sed -i s/false/true/ ${file}`))
  assert.match(stopped, /no dice con qué va a quedar el archivo/)

  // Leerlo, nombrarlo o escribir al lado no es escribirlo: el guard no se come el trabajo corriente.
  assert.doesNotThrow(() => execute('ops-config-shell', sh(`cat ${file}`)))
  assert.doesNotThrow(() => execute('ops-config-shell', sh(`grep allowPush ${file}`)))
  assert.doesNotThrow(() => execute('ops-config-shell', sh(`sed -i s/a/b/ ${path.join(root, 'otro.json')}`)))
  assert.doesNotThrow(() => execute('ops-config-shell', sh('echo hola')))
})

// Por la herramienta de edición, que trae el contenido; por shell, desde la revisión del 373, no. El porqué, en
// `asked` (`engine/hooks/ops-config.js`).
test('lo que la persona pide nombrando ops.config.json pasa por la herramienta de edición, no por shell', () => {
  const { root, file, config } = configRoot('ops-hook-config-chat-')
  const withKey = JSON.stringify({ ...config, runner: { ...config.runner, allowPush: true } }, null, 2)
  const chat = chatSession()
  try {
    const asked = chat.says('cambiá ops.config.json para habilitar el push')
    assert.doesNotThrow(() => execute('ops-config',
      asked({ cwd: root, tool_input: { file_path: file, content: withKey } })))
    blocked('ops-config-shell', asked({ cwd: root, tool_input: { command: `sed -i s/false/true/ ${file}` } }),
      /no dice con qué/)
    // En el mensaje siguiente vuelve a preguntar: lo que se escribe acá es el permiso de push, así que
    // vale lo que ella pidió en el mensaje en curso y no lo que la sesión venía concediendo (caso 119).
    // Esta prueba afirmó lo contrario dos veces —primero porque el permiso moría con el mensaje, después
    // porque el 116 lo hizo durar la sesión—: lo que decide no es cuánto dura sino qué se escribe.
    const other = chat.says('seguí con la tarea')
    blocked('ops-config', other({ cwd: root, tool_input: { file_path: file, content: withKey } }), KEYS)
    // Lo que sí frena: que ella lo niegue, y que otra sesión no haya pedido nada. Las dos mitades son las
    // que este guard existe para sostener —sin pedido de una persona, las llaves no se escriben—.
    const denial = chat.says('no toques ops.config.json')
    blocked('ops-config', denial({ cwd: root, tool_input: { file_path: file, content: withKey } }), KEYS)
  } finally { chat.close() }
  const stranger = chatSession()
  try {
    const askedNothing = stranger.says('seguí con la tarea')
    blocked('ops-config', askedNothing({ cwd: root, tool_input: { file_path: file, content: withKey } }), KEYS)
  } finally { stranger.close() }
})

test('el guard de ops.config.json corre en los dos grupos, que es por donde llegan las dos vías', () => {
  const { root, file, config } = configRoot('ops-hook-config-grupos-')
  const withKey = JSON.stringify({ ...config, runner: { ...config.runner, allowPush: true } }, null, 2)
  const byGroup = (group, toolInput) => assert.throws(
    () => executeAll([group], { cwd: root, tool_input: toolInput }),
    (error) => {
      assert.equal(error.blocked, true, `${group} lanzó algo que no es un bloqueo: ${error.message}`)
      assert.match(error.message, KEYS, `${group} bloqueó por otro motivo`)
      return true
    },
  )
  byGroup('pre-files', { file_path: file, content: withKey })
  byGroup('pre-shell', { command: `sed -i s/false/true/ ${file}` })
})

