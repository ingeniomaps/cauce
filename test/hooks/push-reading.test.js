'use strict'

// Cómo lee el guard de push lo que el shell le pasa a git: lo que el shell esconde, expande o parte, y lo que git
// entiende de una bandera que el guard no leía.

const { blocked, chatSession, messageOf, pushRoot } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const { execute } = require('../../engine/hooks/run')

const call = (root, command) => ({ cwd: root, tool_input: { command } })

// Caso 691.
test('un push armado para esconder la rama viva no pasa con allowPush', () => {
  const root = pushRoot('ops-hook-push-armado-', { allowPush: true })
  for (const command of ["x='git push origin feat/x #' git push origin main", 'git push origin feat@(x #|y) main',
    'git push origin feat@(x|y) main', 'git push origin -- --rep main', 'git push origin -- --repo main']) {
    blocked('destructive', call(root, command), /main|expande el shell/)
  }
  // El comentario de un push encadenado, o con un prefijo de entorno entre comillas, sigue sin leerse como otra rama.
  for (const command of ['git commit -m "x" && git push origin feat/x # ok',
    'GIT_SSH_COMMAND="ssh -i k" git push origin feat/x # not main']) {
    const chat = chatSession()
    try {
      assert.doesNotThrow(() => execute('destructive', chat.says('subí feat/x a origin')(call(root, command))), command)
    } finally { chat.close() }
  }
})

// Caso 692.
test('un push que el shell expande o con un comodín no pasa con allowPush', () => {
  const root = pushRoot('ops-hook-push-expande-', { allowPush: true })
  for (const command of ['git push origin $B', 'git push origin "$(git branch --show-current)"',
    'git push origin `git branch --show-current`', 'git push $R main', 'git push origin ${B:-main}',
    'git push origin HEAD:"${B:-main}"', 'git push origin {feat/x,main}',
    'git push origin $(git branch --show-current)']) {
    blocked('destructive', call(root, command), /que expande el shell y puede ser la rama viva/)
  }
  // Cuando lo que expande es el remoto, el bloqueo lo nombra.
  blocked('destructive', call(root, 'git push "${R:-origin}" feat/x'), /en \$\{R:-origin\} feat\/x, que expande/)
  blocked('destructive', call(root, 'git push origin $(git branch --show-current)'),
    /en origin \$\(git branch --show-current\), que expande/)
  for (const command of ["git push origin 'refs/heads/*:refs/heads/*'", "git push origin feat/x:'refs/heads/ma*'"]) {
    blocked('destructive', call(root, command), /en todas las ramas/)
  }
  // Lo que no expande el destino sigue pasando: el origen de un refspec, comillas simples, un escape, un subshell.
  for (const command of ['git push origin $c:refs/heads/feat/x', "git push origin 'feat/$x'", 'git push origin \\$x',
    '(git push origin feat/x)']) assert.doesNotThrow(() => execute('destructive', call(root, command)), command)
})

// Caso 692: una línea aprobaría cualquier valor que tome el nombre, así que no se ofrece ni se acepta.
test('lo que el shell expande no se aprueba con una línea de .ops-approval', () => {
  const root = pushRoot('ops-hook-push-expande-linea-')
  const command = 'git push origin $B'
  const alone = messageOf('destructive', call(root, command))
  assert.doesNotMatch(alone, /estas líneas|pushToLiveBranches/)
  assert.match(alone, /escribiendo el remoto y la rama tal cual/)
  const chat = chatSession()
  try {
    assert.doesNotMatch(messageOf('destructive', chat.says('hola')(call(root, command))), /estas líneas/)
  } finally { chat.close() }
  // El sí de la persona lo destraba, y el bloqueo nombra la palabra entera.
  const yes = chatSession()
  try {
    const current = call(root, 'git push origin "$(git branch --show-current)"')
    assert.match(messageOf('destructive', yes.says('subí la rama actual')(current)),
      /en origin \$\(git branch --show-current\), que expande el shell/)
    assert.doesNotThrow(() => execute('destructive', yes.says('dale')(current)))
  } finally { yes.close() }
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `push origin $B @ ${root}\n`)
  blocked('destructive', call(root, command), /que expande el shell/)
})

// Caso 693.
test('el force y el borrado se ven dentro de banderas cortas juntas', () => {
  const root = pushRoot('ops-hook-push-cortas-force-', { allowPush: true })
  for (const command of ['git push -qf origin feat/x', 'git push -fq origin feat/x', 'git push -4f origin feat/x']) {
    blocked('destructive', call(root, command), /'git push --force' reescribe historia/)
  }
  const chat = chatSession()
  try {
    const root = pushRoot('ops-hook-push-cortas-borra-')
    const asked = chat.says('subí main a origin')(call(root, 'git push -4d origin main'))
    assert.match(messageOf('destructive', asked), /borra la rama viva\. Decile a la persona/)
  } finally { chat.close() }
})

// Caso 695.
test('un valor entre comillas con espacios es una sola palabra', () => {
  const root = pushRoot('ops-hook-push-comillas-')
  for (const command of ['git push -o "ci.skip #now" origin feat/x', "git push -o 'a b' origin feat/x"]) {
    const chat = chatSession()
    try {
      assert.doesNotThrow(() => execute('destructive', chat.says('subí feat/x a origin')(call(root, command))), command)
    } finally { chat.close() }
  }
})

// Caso 696: el force se lee en las palabras del push, como las lee git.
test('el force de un push se lee en sus palabras, también entre comillas', () => {
  const root = pushRoot('ops-hook-push-force-palabras-', { allowPush: true })
  for (const command of ["git push origin '+feat/x'", 'git push origin "+feat/x"', 'git push -o "x;y" origin +feat/x',
    "git push origin -- '+feat/x'", 'git push --force-w origin feat/x', 'git push -qfo x origin feat/x',
    `bash -c "git push origin '+feat/x'"`, 'echo "$(git push origin +feat/x)"', 'git push origin -o x +feat/x',
    'git push origin -- -o +feat/x', 'git push origin $(echo +HEAD):feat/x', 'git push origin "$(echo +HEAD)":feat/x',
    'git push origin "`echo +HEAD`:feat/x"', 'git push origin feat/x -o $(echo x -f)',
    'git push origin $P"$(echo +HEAD)":feat/x', `git push origin ''"$(echo +HEAD)":feat/x`,
    'git push origin "${P}$(echo +HEAD)":feat/x']) {
    blocked('destructive', call(root, command), /'git push --force' reescribe historia/)
  }
  // Lo que es valor de una opción no fuerza nada; git lo confirma en el caso.
  for (const command of ['git push origin feat/x -o "t=$(date +%s)"', 'git push -of origin feat/x',
    'git push origin feat/x -o "ci -f"', 'git push -o "+x" origin feat/x', 'git push --forc origin feat/x']) {
    assert.doesNotThrow(() => execute('destructive', call(root, command)), command)
  }
  // Las alternativas de lo que va delante de una sustitución no se solapan: `""` repetido colgaba el hook.
  const start = Date.now()
  assert.doesNotThrow(() => execute('destructive', call(root, `git push origin ${'""'.repeat(40)}x:feat/x`)))
  assert.ok(Date.now() - start < 1000, `${Date.now() - start} ms`)
  // Y lo que se lee dentro de una palabra con sustitución es lineal: así, con 40.000, tardaba doce segundos.
  const inside = Date.now()
  blocked('destructive', call(root, `git push origin ${'""'.repeat(40000)}$(x)`), /expande el shell/)
  assert.ok(Date.now() - inside < 2000, `${Date.now() - inside} ms`)
})

// Caso 697: el shell que corre la cadena corta su comentario; el push de afuera se sigue leyendo.
test('el comentario de un push dentro de una cadena se corta como lo corta su shell', () => {
  const root = pushRoot('ops-hook-push-cadena-', { allowPush: true })
  for (const command of ["bash -c 'git push origin feat/x # main'", 'eval "git push origin feat/x # main"']) {
    assert.doesNotThrow(() => execute('destructive', call(root, command)), command)
  }
  for (const command of ["bash -c 'git push origin feat/x #' && git push origin main",
    "x='git push origin feat/x #' git push origin main", "bash -c 'git push origin feat/x' # main",
    `bash -c 'git push origin "$B" # x'`, `bash -c "git push origin feat/x # "$'\\n'"git push origin main"`,
    `bash -c "git push origin feat/x # $(printf '\\n ')git push origin main"`]) {
    blocked('destructive', call(root, command), /main|expande el shell/)
  }
})

// Caso 698.
test('una llave escapada no es una expansión', () => {
  const root = pushRoot('ops-hook-push-escapada-', { allowPush: true })
  assert.doesNotThrow(() => execute('destructive', call(root, 'git push origin \\{a,b\\}')))
  blocked('destructive', call(root, 'git push origin {a,b}'), /que expande el shell/)
})

// Caso 699: la rama viva y lo que expande el shell se nombran aparte, y cada uno con la salida que lo destraba.
test('el mensaje separa la rama viva de lo que expande el shell', () => {
  const root = pushRoot('ops-hook-push-mensaje-')
  const both = messageOf('destructive', call(root, 'git push origin $B main'))
  assert.match(both, /en main, la rama viva, y origin \$B, que expande el shell y puede ser la rama viva —origin main/)
  assert.match(both, /\n {2}push origin main @ [^\n]*\nLo que expande el shell se reintenta escribiendo el remoto/)
  // Un remoto que expande y ninguna rama: antes salía «en undefined», y la salida, dos veces.
  const unnamed = messageOf('destructive', call(root, 'git push $c'))
  assert.match(unnamed, /en un destino que el comando no nombra, que expande/)
  assert.equal(unnamed.split('`git push origin <rama>`').length, 2, unnamed)
  const chat = chatSession()
  try {
    const alone = messageOf('destructive', chat.says('hola')(call(root, 'git push origin $B')))
    assert.doesNotMatch(alone, /nombrando el remoto y la rama|pushToLiveBranches|nombralos|permiso permanente/)
    assert.match(alone, /no tiene línea que aprobar: sale con su sí, o se reintenta escribiendo el remoto y la rama/)
    const mixed = messageOf('destructive', chat.says('hola')(call(root, 'git push origin $B feat/y')))
    assert.match(mixed, /A una rama de trabajo también pasa si lo pide nombrando/)
    assert.match(mixed, /push origin feat\/y @ [^\n]*\nLo que expande el shell no tiene línea/)
    const live = messageOf('destructive', chat.says('hola')(call(root, 'git push origin $B main')))
    assert.match(live, /en main, la rama viva, y origin \$B, [^—]*—origin main de [^,]*, origin \$B de/)
  } finally { chat.close() }
  // `--all` no se declara en pushToLiveBranches: su salida es publicar rama por rama.
  const every = messageOf('destructive', call(root, 'git push origin --all'))
  assert.match(every, /en todas las ramas, entre ellas la rama viva, .*reintentar rama por rama/)
  assert.doesNotMatch(every, /pushToLiveBranches/)
  const allMain = messageOf('destructive', call(root, 'git push origin --all main'))
  assert.match(allMain, /Todas las ramas se reintentan rama por rama/)
})

// Caso 762: un push escrito como dato dentro de un `node -e` frena, pero no tiene remoto ni rama que aprobar.
test('un push cuyo destino no tiene forma de remoto y rama frena sin ofrecer una línea para pegar', () => {
  const root = pushRoot('ops-hook-push-ilegible-')
  const command = `node -e 'require("fs").writeFileSync("x.json", JSON.stringify(["Bash(git push:*)"]))'`
  const message = messageOf('destructive', call(root, command))
  assert.match(message, /publica cambios/)
  assert.doesNotMatch(message, /pegue ella tal cual/)
  assert.match(message, /no tiene forma de remoto y rama/)
  // Con el remoto bien, alcanza con que la rama no pueda ser un nombre de git.
  for (const name of ['a..b', 'x.lock', '.x', 'x.lock/y', 'a//b', 'a.', '/a', 'a/b.']) {
    const branch = messageOf('destructive', call(root, `git push origin ${name}`))
    assert.doesNotMatch(branch, /pegue ella tal cual/, name)
    assert.match(branch, /no tiene forma de remoto y rama/, name)
  }
  const plain = messageOf('destructive', call(root, 'git push origin feat/x'))
  const offered = /pegue ella tal cual[^\n]*\n {2}push origin feat\/x @ /
  assert.match(plain, offered, 'un destino legible sigue ofreciendo su línea')
  // Un remoto puede ser una URL o una ruta, aun con espacios o paréntesis, y `--tags` no es una rama: no pierden la
  // línea.
  for (const [command, line] of [['git push origin --tags', 'push origin --tags'],
    ['git push git@github.com:a/b.git feat/x', 'push git@github.com:a/b.git feat/x'],
    ['git push ../other feat/x', 'push ../other feat/x'],
    ['git push "../my repo(1)" feat/x', 'push ../my repo(1) feat/x'],
    ['git push "../a @ b" feat/x', 'push ../a @ b feat/x']]) {
    assert.ok(messageOf('destructive', call(root, command)).includes(`\n  ${line} @ `), command)
  }
})

// Caso 765: para git, `@` sola es `HEAD`, y desde la rama viva publica la rama viva.
test('git push origin @ se lee como la rama actual, igual que HEAD', () => {
  for (const [branch, live] of [['main', true], ['feat/x', false]]) {
    const root = pushRoot(`ops-hook-push-arroba-${live ? 'viva' : 'otra'}-`, { allowPush: true })
    execFileSync('git', ['init', '-q', '-b', branch, root])
    execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty',
      '-m', 'x'])
    for (const command of ['git push origin HEAD', 'git push origin @', 'git push origin @:@']) {
      if (live) blocked('destructive', call(root, command), /en main, la rama viva/)
      else assert.doesNotThrow(() => execute('destructive', call(root, command)), command)
    }
    if (live) continue
    // Como origen, y como destino si el remoto ya tiene `main`, git completa `heads/main` a `refs/heads/main`: publica
    // `main` desde cualquier rama.
    for (const command of ['git push origin heads/main', 'git push origin HEAD:heads/main']) {
      blocked('destructive', call(root, command), /en main, la rama viva/)
    }
  }
})
