'use strict'

// El push a la rama viva sin declarar (caso 668): cuándo lo destraba la persona y cuándo sólo la llave y el archivo.

const { blocked, chatSession, git, messageOf, pushRoot } = require('../support/hooks-harness')

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { execute, executeAll } = require('../../engine/hooks/run')

const ASK = /reintentá el mismo push/
const HARD = /requiere una acción humana que acá no se confirma por el chat ni con un clic/
const dialog = { hook_event_name: 'PreToolUse', permission_mode: 'default' }
const session = (fn) => {
  const chat = chatSession()
  try { fn(chat) } finally { chat.close() }
}

test('la rama viva se confirma con el sí o el clic, para ese push, nombrando remoto y repositorio', () => {
  const root = pushRoot('ops-hook-push-viva-sí-')
  const push = (command, extra = {}) => ({ cwd: root, tool_input: { command }, ...extra })
  session((chat) => {
    const stopped = messageOf('destructive', chat.says('subí main a origin')(push('git push origin main')))
    assert.match(stopped, ASK)
    assert.match(stopped, new RegExp(`en main, la rama viva —origin main de ${path.basename(root)}—`))
    assert.doesNotThrow(() => execute('destructive', chat.says('de una')(push('git push origin main'))))
    // El sí no se hereda: el mensaje siguiente vuelve a preguntar.
    assert.match(messageOf('destructive', chat.says('gracias, seguí')(push('git push origin main'))), ASK)
  })
  session((chat) => assert.throws(() => executeAll(['destructive'],
    chat.says('subí main a origin')(push('git push origin main', dialog))), (error) => error.ask === true))
  // No hace falta haberlo pedido con ciertas palabras: lo que publica es el sí al bloqueo.
  session((chat) => {
    assert.match(messageOf('destructive', chat.says('seguí con lo tuyo')(push('git push origin main'))), ASK)
    assert.doesNotThrow(() => execute('destructive', chat.says('ok')(push('git push origin main'))))
  })
  // El sí aprueba lo que el bloqueo nombró y nada más: otra rama viva vuelve a preguntar.
  session((chat) => {
    messageOf('destructive', chat.says('subí master a origin')(push('git push origin master')))
    assert.match(messageOf('destructive', chat.says('dale')(push('git push origin main'))), ASK)
  })
  // Lo que niega no queda esperando, y el sí siguiente no lo aprueba.
  session((chat) => {
    assert.doesNotMatch(messageOf('destructive', chat.says('no subas main a origin')(push('git push origin main'))),
      ASK)
    blocked('destructive', chat.says('dale')(push('git push origin main')), /la rama viva/)
  })
})

test('un push con la rama viva y otras queda esperando en un solo bloqueo, y allowPush sigue cubriendo las de trabajo',
  () => {
    const root = pushRoot('ops-hook-push-viva-junta-')
    const push = (command) => ({ cwd: root, tool_input: { command } })
    session((chat) => {
      const stopped = messageOf('destructive', chat.says('subí todo')(push('git push origin main master feat/x')))
      assert.match(stopped, /en main, master, la rama viva —origin main de [^,]+, origin master de /)
      assert.doesNotThrow(() => execute('destructive', chat.says('dale')(push('git push origin main master feat/x'))))
    })
    const config = { mode: 'embedded', runner: { allowPush: true } }
    fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify(config))
    session((chat) => {
      messageOf('destructive', chat.says('subí main y feat/x a origin')(push('git push origin main feat/x')))
      assert.doesNotThrow(() => execute('destructive', chat.says('sí')(push('git push origin main feat/x'))))
      assert.doesNotThrow(() => execute('destructive', chat.says('seguí')(push('git push origin feat/x'))))
    })
  })

test('sin persona que conteste, o si publica todas las ramas o borra la viva, no hay salida por el chat ni el clic',
  () => {
    const root = pushRoot('ops-hook-push-viva-dura-')
    const push = (command, extra = {}) => ({ cwd: root, tool_input: { command }, ...extra })
    // Un recorrido no tiene salida mientras corre; el mensaje siguiente de la persona ya no es el recorrido.
    const hard = (chat, said, command, { answered = true } = {}) => {
      assert.match(messageOf('destructive', chat.says(said)(push(command))), HARD, `${said} · ${command}`)
      if (answered) blocked('destructive', chat.says('dale')(push(command)), HARD)
      assert.throws(() => executeAll(['destructive'], chat.says(said)(push(command, dialog))),
        (error) => error.ask !== true && HARD.test(error.message), `${said} · ${command} con diálogo`)
    }
    session((chat) => hard(chat, '/autobuild pagos', 'git push origin main', { answered: false }))
    // Borrar la viva, con cualquier forma de la bandera; un destino sin resolver; y dos repositorios en un comando,
    // donde un sí no sabría de cuál aprueba (caso 446).
    const other = pushRoot('ops-hook-push-viva-otro-')
    for (const command of ['git push --all origin', 'git push origin :main', 'git push origin --delete main',
      'git push -d origin main', 'git push -qd origin main', 'git push -ud origin main', 'git push origin "":main',
      `git -C ${root} push origin main && git -C ${other} push origin main`]) {
      session((chat) => hard(chat, 'subí main a origin', command))
    }
    // En `main` sin upstream, `git push` no dice a dónde publica.
    git(['init', '-q', '-b', 'main'], root)
    git(['-c', 'user.email=p@e', '-c', 'user.name=P', 'commit', '-q', '--allow-empty', '-m', 'x'], root)
    session((chat) => hard(chat, 'subí main a origin', 'git push'))
    // Y el motivo es el de cada caso, con su salida: los dos primeros los corrige el agente sin esperar a nadie.
    session((chat) => {
      const says = (command) => messageOf('destructive', chat.says('subí main a origin')(push(command)))
      assert.match(says('git push'), /no dice a qué remoto publica\. Escribí el remoto y la rama/)
      const two = says(`git -C ${root} push origin main && git -C ${other} push origin main`)
      assert.match(two, /no deja saber de qué repositorio sale[\s\S]*Corré cada push por separado/)
      assert.doesNotMatch(two, /origin main de /)
      assert.match(says('git push -qd origin main'), /borra la rama viva\. Decile a la persona/)
      // Caso 690: git acepta un nombre largo abreviado.
      assert.match(says('git push origin --del main'), /borra la rama viva\. Decile a la persona/)
      assert.match(says('git push --all origin'), /publica todas las ramas\. Decile a la persona/)
      // Caso 689: si `--all` trajera su remoto en `remote`, el mensaje lo leería como una rama con nombre.
      assert.match(says('git push --all origin'), /en todas las ramas, entre ellas la rama viva, y requiere/)
    })
    session((chat) => blocked('destructive', chat.says('subí main a origin')(push('git push origin main',
      { agent_id: 'sub' })), /desde un subagente/))
    for (const [key, value] of [['CAUCE_DELEGATED', '1'], ['CI', '1']]) {
      session((chat) => {
        const order = chat.says('subí main a origin')
        process.env[key] = value
        try {
          blocked('destructive', order(push('git push origin main')), HARD)
          assert.throws(() => executeAll(['destructive'], order(push('git push origin main', dialog))),
            (error) => error.ask !== true, key)
        } finally { delete process.env[key] }
      })
    }
  })
