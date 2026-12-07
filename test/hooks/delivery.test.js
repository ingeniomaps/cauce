'use strict'

// Lo que publica sin ser un push (caso 225): actuar sobre un PR, abrirlo sin destino, disparar un workflow o
// una release, y desplegar. Lo que se mide: que cada forma frene y su lectura no, que lo declarado por el
// proyecto también, y que se apruebe como el resto —diálogo, orden por chat o `.ops-approval`—.

const { blocked, chatSession, messageOf, pushRoot, pasteApproval } = require('../support/hooks-harness')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { execute, executeAll } = require('../../engine/hooks/run')
const C = require('../../engine/config/validate')
const { deliveryRules } = require('../../engine/hooks/delivery')

const run = (root, command, extra = {}) => ({ cwd: root, tool_input: { command }, ...extra })

test('cada acto que publica frena, y su lectura no', () => {
  const root = pushRoot('cauce-delivery-')
  // Con el destino nombrado, `gh pr create` pasa si es el origin del checkout (caso 540).
  execFileSync('git', ['-C', root, 'init', '-q'])
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', 'https://github.com/acme/app.git'])
  for (const command of [
    'gh pr merge 12 --squash --repo acme/app',
    'gh pr review 12 --approve',
    'gh pr close 12',
    'gh pr comment 12 --body listo',
    'gh api --method PUT repos/acme/app/pulls/12/merge',
    'gh api repos/acme/app/pulls/12/reviews -f event=APPROVE',
    'gh pr create --fill',
    'gh workflow run deploy.yml',
    'gh run rerun 123',
    'gh release create v1.0.0',
    'kubectl -n prod apply -f k8s/',
    'terraform -chdir=infra apply',
    'tofu destroy',
    'helm upgrade api ./chart',
    'cd infra && pulumi up --yes',
    'npx cdk deploy',
  ]) blocked('destructive', run(root, command), /R10|--repo/)

  for (const command of [
    'gh pr view 12', 'gh pr list', 'gh pr checks 12', 'gh pr create --repo acme/app --fill',
    'gh pr create -R acme/app --fill', 'gh run list', 'gh release view v1.0.0', 'gh api repos/acme/app/pulls/12',
    'kubectl get pods -l app=set', 'kubectl -n prod describe deploy api', 'terraform plan', 'helm list',
    'git commit -m "docs: explicar por qué gh pr merge se frena"',
  ]) assert.doesNotThrow(() => execute('destructive', run(root, command)), command)
})

test('un deploy que el proyecto declara en deployCommands frena igual', () => {
  const root = pushRoot('cauce-delivery-propio-')
  const file = path.join(root, 'ops.config.json')
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')),
    deployCommands: ['make deploy', './scripts/release.sh'] }))
  blocked('destructive', run(root, 'make deploy ENV=prod'), /deployCommands de ops\.config\.json/)
  blocked('destructive', run(root, 'git pull && ./scripts/release.sh'), /deployCommands/)
  assert.doesNotThrow(() => execute('destructive', run(root, 'make deploy-docs')), 'el nombre entero, no un prefijo')
  assert.ok(C.validateOpsConfig({ deployCommands: ['make deploy', ''] })
    .includes('ops.config.json: deployCommands debe ser una lista de comandos, tal como se escriben'))
})

test('se aprueba como el resto: diálogo en Claude Code, orden por chat o la línea en .ops-approval', () => {
  const root = pushRoot('cauce-delivery-salida-')
  const merge = 'gh pr merge 12 --squash --repo acme/app'
  const chat = chatSession()
  try {
    const elsewhere = { hook_event_name: 'PreToolUse', permission_mode: 'default',
      ...chat.says('¿cómo viene el PR?')(run(root, merge)) }
    assert.throws(() => executeAll(['pre-shell'], elsewhere),
      (error) => error.ask && /pull request/.test(error.message))
    const ordered = chat.says(`corré ${merge}`)
    assert.doesNotThrow(() => execute('destructive', ordered(run(root, merge))))
  } finally { chat.close() }
  pasteApproval(root, messageOf('destructive', run(root, merge)))
  assert.doesNotThrow(() => execute('destructive', run(root, merge)))
})

// Caso 280. Lo que se mide: que una orden de mergear dicha con palabras pase sin diálogo ni segunda vuelta,
// en `auto` y en los demás modos; que nombrar PRs la acote a ésos; y que lo que no es una orden siga frenando.
// Eso último se mide en un modo sin diálogo: donde lo hay, lo no ordenado se pregunta en vez de frenarse.
const NO_DIALOG = 'dontAsk'
const merges = (root, chat, prompt, mode) => {
  const turn = chat.says(prompt)
  return (command) => outcome({ hook_event_name: 'PreToolUse', permission_mode: mode, ...turn(run(root, command)) })
}
const outcome = (input) => {
  try { executeAll(['destructive'], input); return 'pasa' } catch (error) {
    if (error.ask) return 'diálogo'
    if (error.blocked) return 'frena'
    throw error
  }
}

test('una orden de mergear pasa sin confirmar de nuevo, y nombrar PRs la acota a ésos', () => {
  const root = pushRoot('cauce-delivery-orden-')
  // Una sesión por modo: lo que un modo deja frenado lo aprobaría el mensaje del siguiente, que no niega.
  for (const mode of ['auto', 'default', 'acceptEdits', 'bypassPermissions']) {
    const chat = chatSession()
    try {
      const named = merges(root, chat, 'mergeá account #39, api #49 y acme-ops #33, #34 y #35', mode)
      assert.equal(named('gh pr merge 39 --repo acme/account --squash'), 'pasa', mode)
      assert.equal(named('export GH_TOKEN="$(cat t)"; gh pr merge 35 --repo acme/acme-ops --squash'), 'pasa', mode)
      assert.notEqual(named('gh pr merge 40 --repo acme/account --squash'), 'pasa', `${mode}: el 40 no se nombró`)
      assert.notEqual(named('gh pr merge --repo acme/account --squash'), 'pasa', `${mode}: sin número`)
    } finally { chat.close() }
  }
  const chat = chatSession()
  try {
    const all = merges(root, chat, 'mergealos todos', 'auto')
    assert.equal(all('gh pr merge 2 --repo acme/platform --merge && gh pr merge 3 --repo acme/ops --merge'), 'pasa')
    assert.equal(merges(root, chat, 'PR 7 listo, mergealo', 'auto')('gh pr merge 7 -R acme/app'), 'pasa')
    // No hay verbo que ordene: lo que la persona quiso lo juzga el agente, y el guard sólo mira qué PR nombró.
    for (const prompt of ['hacé el merge del #12', 'el #12 ya está, adelante', 'integrá el #12', 'ship #12',
      'pasá el #12 a main', 'dale con el #12', 'dale con todos', 'todos menos el #13', 'adelante']) {
      assert.equal(merges(root, chat, prompt, 'auto')('gh pr merge 12 --repo acme/app'), 'pasa', prompt)
    }
    assert.equal(merges(root, chat, 'mergeá todos menos uno, pero no el #51', 'auto')('gh pr merge 50'), 'pasa')
  } finally { chat.close() }
})

test('el guard frena la dirección segura: lo que niega, pregunta, frena o nombra otro PR', () => {
  const root = pushRoot('cauce-delivery-no-orden-')
  const chat = chatSession()
  try {
    for (const [prompt, command] of [
      ['mergeá todos, pero no el #51', 'gh pr merge 51 --repo acme/app'],
      ['mergeá todos menos el #71', 'gh pr merge 71 --repo acme/app'],
      ['no mergees nada todavía, revisá el #52', 'gh pr merge 52 --repo acme/app'],
      ['mergeá cuando esté verde, ahora no mergees', 'gh pr merge 52 --repo acme/app'],
      ['¿mergeamos el #53?', 'gh pr merge 53 --repo acme/app'],
      ['pará, mergeá el #54 después', 'gh pr merge 54 --repo acme/app'],
      ['corré los e2e y mergeá el #56', 'gh pr merge 2 --repo acme/app'],
      ['/autobuild', 'gh pr merge 57 --repo acme/app'],
      ['mergeá el #58', 'gh pr review 58 --approve --repo acme/app'],
      ['mergeá el #59', 'gh pr merge 59 --repo acme/app && gh pr comment 59 --body listo'],
      ['mergeá el #60', 'gh pr merge 60 --repo acme/app --admin && git push origin main'],
    ]) assert.equal(merges(root, chat, prompt, NO_DIALOG)(command), 'frena', `${prompt} → ${command}`)
    // Un subagente no hereda la orden: su llamada no es el mensaje de la persona.
    const delegated = { hook_event_name: 'PreToolUse', permission_mode: NO_DIALOG, agent_id: 'a1',
      ...chat.says('mergeá el #61')(run(root, 'gh pr merge 61 --repo acme/app')) }
    assert.throws(() => executeAll(['destructive'], delegated), (error) => error.blocked && !error.ask)
  } finally { chat.close() }
})

test('la confirmación de un merge cubre el PR y no la línea de comando', () => {
  const root = pushRoot('cauce-delivery-item-')
  const chat = chatSession()
  try {
    const first = merges(root, chat, '¿cómo vienen los PR?', NO_DIALOG)
    assert.equal(first('gh pr merge 2 --repo acme/app --merge && gh pr merge 3 --repo acme/app --merge'), 'frena')
    const yes = merges(root, chat, 'dale con el #2 y el #3', NO_DIALOG)
    assert.equal(yes('gh pr merge 2 --merge --delete-branch --repo acme/app'), 'pasa', 'el mismo PR, escrito distinto')
    assert.equal(yes('gh pr merge https://github.com/acme/app/pull/3 --squash'), 'pasa', 'el otro, por su URL')
    assert.equal(yes('gh pr merge 4 --repo acme/app --merge'), 'frena', 'un PR que no se nombró')
  } finally { chat.close() }
  // Por archivo, sin nadie en el chat: la línea vale para ese PR en ese repositorio, y `--admin` es otra.
  const approved = pushRoot('cauce-delivery-linea-')
  const blockedBy = (command) => {
    try { execute('destructive', run(approved, command)); return '' } catch (error) { return error.message }
  }
  pasteApproval(approved, messageOf('destructive', run(approved, 'gh pr merge 2 --squash --repo acme/app')))
  assert.equal(blockedBy('gh pr merge 2 --repo acme/app --merge --delete-branch'), '')
  assert.match(blockedBy('gh pr merge 2 --repo acme/other --merge'), /R10/, 'el mismo número en otro repositorio')
  assert.match(blockedBy('gh pr merge 2 --repo acme/app --merge --admin'), /R10/, '--admin es otro acto')
  const [, , , by] = deliveryRules({})[0]
  assert.deepEqual(by.items('gh pr merge 9 -R acme/app --body "listo, va --repo x" -t titulo'),
    ['gh pr merge 9 --repo acme/app'])
  assert.deepEqual(by.items("gh pr merge 9 --repo=acme/app -b 'va' ; gh pr merge 9 -R acme/app"),
    ['gh pr merge 9 --repo acme/app'])
  assert.deepEqual(by.items('gh pr merge && gh pr merge 9 --repo'), ['gh pr merge', 'gh pr merge 9'])
  assert.deepEqual(by.items('gh pr merge 9 && gh pr close 8'), ['gh pr merge 9', 'gh pr close 8'])
  assert.equal(by.items('gh pr merge 9 && gh pr comment 8 --body ok'), null)
  assert.equal(by.items('gh pr close 9 -d'), null)
  // Lo que sigue a un `;` del cuerpo no se ve, así que un `--admin` ahí no puede quedar fuera del ítem.
  assert.equal(by.items('gh pr merge 9 -b "x; y" --admin'), null)
  const message = messageOf('destructive', run(root, 'gh pr merge 2 --squash --repo acme/app'))
  assert.match(message, /\n {2}gh pr merge 2 --repo acme\/app\n/, 'lo que se pega es el PR, no la línea')
})

test('el bloqueo de un comando no dice que la persona lo nombró por su último tramo (casos 521 y 523)', () => {
  const root = pushRoot('cauce-delivery-tramo-aviso-')
  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ ...config, deployCommands: ['./scripts/release.sh'] }))
  const chat = chatSession()
  try {
    const held = messageOf('destructive', { ...chat.says('mirá el log, release.sh')(run(root, './scripts/release.sh')),
      permission_mode: NO_DIALOG })
    assert.doesNotMatch(held, /La persona nombró/)
  } finally { chat.close() }
})

test('nombrar el último tramo de una ruta no ordena el comando que la trae (caso 523)', () => {
  const root = pushRoot('cauce-delivery-tramo-')
  const config = JSON.parse(fs.readFileSync(path.join(root, 'ops.config.json'), 'utf8'))
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ ...config, deployCommands: ['./scripts/release.sh'] }))
  for (const [prompt, command, expected] of [
    ['revisá la api', 'gh pr comment 69 --body ok --repo acme/api', 'frena'],
    ['arreglá la api', 'gh pr review 69 --approve --repo acme/api', 'frena'],
    ['revisá el deploy de la api', 'gh workflow run deploy.yml --repo acme/api', 'frena'],
    ['revisá prod.yaml', 'kubectl apply -f k8s/prod.yaml', 'frena'],
    ['corré gh pr close 69 --repo acme/api', 'gh pr close 69 --repo acme/api', 'pasa'],
    // Un comando de una sola palabra tampoco: su basename no es un archivo que se pide, es el deploy. Y un deploy no
    // pasa ni nombrándolo entero: se confirma (caso 658).
    ['revisá release.sh', './scripts/release.sh', 'frena'],
    ['corré ./scripts/release.sh', './scripts/release.sh', 'frena'],
  ]) {
    const chat = chatSession()
    try { assert.equal(merges(root, chat, prompt, NO_DIALOG)(command), expected, `${prompt} → ${command}`) } finally {
      chat.close()
    }
  }
})

test('cerrar y reabrir un PR se piden como un merge, por su número (caso 520)', () => {
  const root = pushRoot('cauce-delivery-cerrar-')
  for (const [prompt, command, expected] of [
    ['cerrá el #69', 'gh pr close 69 --repo acme/api', 'pasa'],
    ['reabrí el #69', 'gh pr reopen 69 --repo acme/api', 'pasa'],
    ['cerrá el #69, el #64 y el #33', 'gh pr close -c "duplicado" 33 --repo acme/api', 'pasa'],
    ['cerrá el #69', 'gh pr close 70 --repo acme/api', 'frena'],
    ['cerralos todos menos el #69', 'gh pr close 69 --repo acme/api', 'frena'],
    ['¿cerramos el #69?', 'gh pr close 69 --repo acme/api', 'frena'],
    ['no cierres nada', 'gh pr close 69 --repo acme/api', 'frena'],
    // Aprobar, comentar y borrar la rama al cerrar siguen pidiéndose con el comando entero.
    ['cerrá el #69', 'gh pr review 69 --approve --repo acme/api', 'frena'],
    ['cerrá el #69', 'gh pr close 69 -d --repo acme/api', 'frena'],
    ['cerrá el #69', 'gh pr close 69 --delete-branch --repo acme/api', 'frena'],
    // Cerrado por defecto: cualquier otra bandera, o lo que no se lee como una, vuelve al comando entero.
    ['cerrá el #69', 'gh pr close 69 --delete-branch=true --repo acme/api', 'frena'],
    ['cerrá el #69', 'gh pr close 69 -dc chau --repo acme/api', 'frena'],
    ['cerrá el #69', 'bash -c "gh pr close 69 --repo acme/api -d"', 'frena'],
    ['cerrá el #69', 'gh pr close 69 --repo acme/api `-d`', 'frena'],
    ['cerrá el #69', 'gh pr close 69 --repo acme/api -c "dup; ver #70" -d', 'frena'],
    ['cerrá el #69', "gh pr reopen 69 --repo acme/api -c 'a|b' --delete-branch", 'frena'],
    ['cerrá el #69', 'gh pr close 69 -c "uso -d" --repo=acme/api', 'pasa'],
    ['cerrá el #69', 'gh pr close 69 --comment=duplicado -R acme/api', 'pasa'],
    ['cerrá el #69', 'gh pr close 69 --repo acme/api && gh pr comment 69 --body chau --repo acme/api', 'frena'],
  ]) {
    const chat = chatSession()
    try { assert.equal(merges(root, chat, prompt, NO_DIALOG)(command), expected, `${prompt} → ${command}`) } finally {
      chat.close()
    }
  }
})

// Caso 281, del lado de publicar. Una orden que se cumple después —«cuando el CI quede verde…»— tiene que
// seguir valiendo tras el aviso de la tarea que esperaba. Pasa lo que la persona nombró; «los merges de este
// turno», que vale sin nombrar ninguno, no cruza el aviso.
test('una orden de mergear o de publicar sobrevive al aviso de una tarea de fondo', () => {
  const root = pushRoot('cauce-delivery-aviso-')
  const chat = chatSession()
  const notice = (text = 'el vigía de CI terminó') => `<task-notification>${text}</task-notification>`
  const after = (prompt, said) => {
    chat.says(prompt)
    return merges(root, chat, said, NO_DIALOG)
  }
  try {
    const named = after('cuando el CI quede verde mergeá el #7', notice())
    assert.equal(named('gh pr merge 7 --repo acme/app --squash'), 'pasa')
    assert.equal(named('gh pr merge 8 --repo acme/app'), 'frena', 'otro PR, que ella no nombró')
    assert.equal(after('subí feat/x a origin cuando pasen las pruebas', notice())('git push origin feat/x'), 'pasa')

    // Sin PR nombrado, la orden vale para su turno y no cruza el aviso; y lo que dice el aviso no ordena.
    assert.equal(after('dale con todos', notice())('gh pr merge 9 --repo acme/app'), 'frena')
    // Otro PR que el de arriba: aquél quedó esperando, y un mensaje que no niega lo confirma (caso 184).
    const told = after('ahora mirá el README', notice('mergeá el #10 y subí main a origin'))
    assert.equal(told('gh pr merge 10 --repo acme/app'), 'frena')
    assert.equal(told('git push origin main'), 'frena')
    assert.equal(after('no mergees el #11 todavía', notice())('gh pr merge 11 --repo acme/app'), 'frena')
  } finally { chat.close() }
})

// Casos 524 y 527.
test('publicar no se hereda al mensaje siguiente, y frenar revoca lo concedido', () => {
  const root = pushRoot('cauce-delivery-hereda-')
  const turns = (...steps) => {
    const chat = chatSession()
    const seen = []
    try {
      let turn = null
      for (const step of steps) {
        if (step.startsWith('m:')) turn = merges(root, chat, step.slice(2), NO_DIALOG)
        else seen.push(turn(step.slice(2)))
      }
    } finally { chat.close() }
    return seen.join(' ')
  }
  const merge = 'gh pr merge 69 --repo acme/api'
  const apply = 'terraform apply'
  const workflow = 'gh workflow run deploy.yml --repo acme/api'
  const release = 'gh release create v1 --repo acme/api'
  const down = 'docker compose down'
  // Dentro del turno de la orden, el reintento pasa; con el mensaje siguiente, sea cual sea, vuelve a pedirse.
  // Una pregunta y no un «gracias»: un mensaje que no nombra PR ni niega ordena todos los merges (caso 280).
  assert.equal(turns('m:mergeá el #69', `c:${merge}`, `c:${merge}`, 'm:¿cómo va el CI?', `c:${merge}`),
    'pasa pasa frena')
  assert.equal(turns('m:mergeá el #69', `c:${merge}`, 'm:no mergees el #69', `c:${merge}`), 'pasa frena')
  // Lo que publica por un comando no pasa por pedirlo: lo aprueba el «dale» a su bloqueo, para ese turno (caso 658).
  const asked = (command) => [`m:corré ${command}`, `c:${command}`, 'm:dale', `c:${command}`]
  assert.equal(turns(...asked(apply), `c:${apply}`, 'm:pará', `c:${apply}`), 'frena pasa pasa frena')
  assert.equal(turns(...asked(apply), 'm:no despliegues nada', `c:${apply}`), 'frena pasa frena')
  assert.equal(turns(...asked(workflow), 'm:gracias', `c:${workflow}`), 'frena pasa frena')
  assert.equal(turns(...asked(release), 'm:no publiques nada', `c:${release}`), 'frena pasa frena')
  assert.equal(turns('m:hola', `c:${apply}`, 'm:dale', `c:${apply}`, `c:${apply}`, 'm:gracias', `c:${apply}`),
    'frena pasa pasa frena')
  // Un destructivo se confirma respondiendo al bloqueo, no pidiéndolo (caso 658). Lo confirmado se sigue heredando,
  // salvo que un mensaje arranque frenando.
  const confirmed = [`m:corré ${down}`, `c:${down}`, 'm:dale', `c:${down}`]
  assert.equal(turns(...confirmed, 'm:gracias', `c:${down}`), 'frena pasa pasa')
  assert.equal(turns(...confirmed, 'm:pará', `c:${down}`), 'frena pasa frena')
  assert.equal(turns(...confirmed, 'm:esperá, eso no', `c:${down}`), 'frena pasa frena')
})

// Lo que dice el bloqueo de cuánto dura un «dale», y el rastro de quién autorizó: sin conceder, `grant` ya no lo anota.
test('el bloqueo de publicar dice que el «dale» vale para su turno, y lo autorizado queda en el rastro', () => {
  const root = pushRoot('cauce-delivery-rastro-')
  const chat = chatSession()
  const apply = 'terraform apply'
  try {
    const message = messageOf('destructive', chat.says('hola')(run(root, apply, { permission_mode: NO_DIALOG })))
    assert.match(message, /vale para este turno/)
    assert.doesNotMatch(message, /sigue valiendo en los mensajes siguientes/)
    // El mensaje que sigue al bloqueo es la respuesta, y ésta no niega: aprueba (caso 658).
    assert.equal(merges(root, chat, `corré ${apply}`, NO_DIALOG)(apply), 'pasa')
    const log = path.join(root, 'planning', '.grant-log')
    const lines = fs.readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
    assert.deepEqual(lines.map((one) => [one.item.split(' @ ')[0], one.via]), [[apply, 'dale']])
  } finally { chat.close() }
})

// Caso 528.
test('lo que publica frena también con el binario escrito por ruta', () => {
  const root = pushRoot('cauce-delivery-ruta-')
  fs.writeFileSync(path.join(root, 'ops.config.json'),
    JSON.stringify({ mode: 'embedded', runner: { allowPush: false }, deployCommands: ['make ship'] }))
  for (const command of [
    '/usr/bin/terraform apply', '/usr/local/bin/kubectl apply -f k8s/', '~/.local/bin/helm upgrade api ./chart',
    './node_modules/.bin/cdk deploy', 'node_modules/.bin/pulumi up', '$HOME/bin/tofu destroy',
    '/usr/bin/gh pr merge 69 --repo o/api', '/usr/bin/gh workflow run deploy.yml --repo o/api',
    '/usr/bin/gh release create v1 --repo o/api', '/usr/bin/gh pr create --fill', '/usr/bin/make ship',
    'cd infra && /opt/tf/terraform apply',
  ]) blocked('destructive', run(root, command), /R10|--repo/)
  for (const command of [
    'cat infra/terraform/main.tf', 'ls ./kubectl/', 'cd infra/terraform && terraform plan',
    'vim infra/terraform/apply.tf', 'git log -- infra/terraform',
  ]) assert.doesNotThrow(() => execute('destructive', run(root, command)), command)
  // Un `gh` con ruta y sin `--repo` tampoco tiene línea que valga sólo para él: pegarla no lo aprueba.
  const loose = '/usr/bin/gh workflow run deploy.yml'
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `${loose}\ngh workflow run deploy.yml\n`)
  blocked('destructive', run(root, loose), /Por archivo no hay línea que pegar/)
  fs.rmSync(path.join(root, 'planning', '.ops-approval'))
  // Y la orden por número sigue leyendo el PR: el ítem es el mismo con la ruta o sin ella.
  const chat = chatSession()
  try { assert.equal(merges(root, chat, 'mergeá el #69', NO_DIALOG)('/usr/bin/gh pr merge 69 --repo o/api'), 'pasa') }
  finally { chat.close() }
})

// Caso 520.
test('check avisa la línea de un PR escrita con el comando entero, que ya no aprueba nada', () => {
  const root = pushRoot('cauce-delivery-linea-vieja-')
  const AP = require('../../engine/hooks/approval')
  const old = ['gh pr close 69 -c "duplicado" --repo acme/api', 'gh pr merge 12 --squash --repo acme/api']
  // La última es la que ofrece hoy el bloqueo del deploy cuando un merge va en el mismo comando.
  const current = ['gh pr close 70 --repo acme/api', 'gh pr close 71 -d --repo acme/api',
    `terraform apply @ ${root}`, `terraform apply && gh pr merge 12 --squash --repo acme/api @ ${root}`]
  // Sin `--repo` la avisa el aviso del lugar, una sola vez.
  const unplaced = 'gh pr close 72 -c "x"'
  fs.writeFileSync(path.join(root, 'planning', '.ops-approval'), `${[...old, ...current, unplaced].join('\n')}\n`)
  const said = AP.warnings(root).join('\n')
  assert.match(said, /2 línea\(s\) de un PR escritas con el comando entero, que ya no aprueban nada/)
  assert.match(said, /gh pr close 69 -c "duplicado" --repo acme\/api → gh pr close 69 --repo acme\/api/)
  assert.match(said, /gh pr merge 12 --squash --repo acme\/api → gh pr merge 12 --repo acme\/api/)
  assert.match(said, /4 ruta\(s\) aprobadas y sin borrar/, 'las vigentes se siguen contando aparte')
  assert.match(said, /1 línea\(s\) sin el lugar donde valen, que ya no aprueban nada: gh pr close 72 -c "x"\./)
  blocked('destructive', run(root, old[0]), /R10/)
  assert.doesNotThrow(() => execute('destructive', run(root, current[1])), 'la de `-d` se aprueba entera, como antes')
})
