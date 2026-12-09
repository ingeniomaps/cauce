'use strict'

// Cómo lee el guard de push lo que el shell le pasa a git: lo que el shell esconde, expande o parte, y lo que git
// entiende de una bandera que el guard no leía.

const { blocked, chatSession, messageOf, pushRoot } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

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
    blocked('destructive', call(root, command), /que expande el shell, que puede ser la rama viva/)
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
