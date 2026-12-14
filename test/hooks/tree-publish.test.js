'use strict'

// Caso 629: en modo de tareas, el árbol lo publica `ops tasks sync` y no un commit o un push a mano, y un subagente no
// corre un `ops` que lo publique fuera de su canal. Qué comprueba `sync` antes de empujar, en `tasks-publish.test.js`.

const { blocked, chatSession } = require('../support/hooks-harness')
const { instance, sidecar } = require('../support/tree-bench')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { execute, executeAll } = require('../../engine/hooks/run')
const { HELD, CHANNEL } = require('../../engine/hooks/tree-publish')

const BY_HAND = /a mano en el árbol de tareas .*ops tasks sync --now.*No lo destraba runner\.allowPush, ni una orden/s
const TO_KEY = /publica .*tasks del árbol de tareas/
const SUBAGENT = /un subagente no publica ahí/
const SUB = { agent_id: 'sub-1' }
const shell = (ops, command, extra = {}) => ({ cwd: ops, tool_input: { command }, ...extra })
const passes = (input) => assert.doesNotThrow(() => execute('tree-publish', input), input.tool_input.command)
const rewrite = (ops, change) => {
  const file = path.join(ops, 'ops.config.json')
  fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8')))))
}
const allowAll = (config) => ({ ...config, runner: { ...(config.runner || {}), allowPush: true,
  pushToLiveBranches: ['tasks', 'main'] } })

test('un commit o un push a mano en el árbol frena, de la sesión y de un subagente, por -C, cd o sh -c', () => {
  const { root, ops } = instance('tree-publish-hand')
  const tree = path.join(root, 'acme-ops-tasks')
  for (const extra of [{}, SUB]) {
    for (const command of [`git -C ${tree} commit -qm nota`, `cd ${tree} && git commit -m nota`,
      `git -C ${tree} commit --no-verify -m nota`, `bash -c "cd ${tree}; git commit -m nota"`,
      `git -C ${tree} push origin tasks`, `git -C ${tree} push --no-verify origin HEAD:tasks`,
      `git --git-dir=${tree}/.git push origin tasks`, `GIT_DIR=${tree}/.git git push origin tasks`,
      `git -C ${tree} pull origin tasks`, `git -C ${tree} merge origin/tasks`, `git -C ${tree} cherry-pick abc`,
      `f() { :; }; f; git -C ${tree} commit -m x`, `cd $X && GIT_DIR=${tree}/.git git push origin tasks`,
      // Caso 728: con el espacio escapado, el `#` es parte de la palabra y el commit de después corre.
      `git -C ${tree} status a\\ #b; git -C ${tree} commit -m x`,
      `git -C ${tree} status a\\ #b; git -C ${tree} pull`]) {
      blocked('tree-publish', shell(ops, command, extra), BY_HAND)
    }
  }
  // Desde la carpeta del árbol, sin -C: el repositorio sale del cwd, y la instancia de `OPS_ROOT`, que exporta el shim.
  const before = process.env.OPS_ROOT
  process.env.OPS_ROOT = ops
  try { blocked('tree-publish', shell(tree, 'git commit -m nota'), BY_HAND) } finally {
    if (before === undefined) delete process.env.OPS_ROOT
    else process.env.OPS_ROOT = before
  }
  // Lo que no publica pasa, y una carpeta que no se sabe (`cd $X`, `cd -`) no tiene repositorio que juzgar.
  for (const command of ['cd $REPO && git push origin feat', 'cd - && git commit -m x', 'f() { :; }; f; git push',
    `cd $X && git -C sub status`, `git -C ${tree} add -- people/ana/notes/x.md`, `git -C ${tree} reset --soft HEAD~1`,
    `git -C ${tree} status`, `git -C ${tree} rebase --abort`, `git -C ${tree} merge --quit`,
    'cd $X && git commit -m x']) passes(shell(ops, command))
})

test('con allowPush y la rama declarada viva, el push al árbol frena igual', () => {
  const { root, ops } = instance('tree-publish-allow')
  rewrite(ops, allowAll)
  blocked('tree-publish', shell(ops, `git -C ${path.join(root, 'acme-ops-tasks')} push origin tasks`), BY_HAND)
})

test('una orden en el chat no destraba el push al árbol, y el grupo dice éste y no el del chat', () => {
  const { root, ops } = instance('tree-publish-chat')
  const tree = path.join(root, 'acme-ops-tasks')
  const chat = chatSession()
  try {
    const asked = chat.says('Subí el árbol: git push origin tasks')
    const input = asked(shell(ops, `git -C ${tree} push origin tasks`))
    assert.throws(() => executeAll(['pre-shell'], input), (error) => {
      assert.match(error.message, BY_HAND)
      assert.doesNotMatch(error.message, /pidiéndolo en el chat/)
      return true
    })
  } finally { chat.close() }
  // Y sin orden en el chat, igual.
  assert.throws(() => executeAll(['pre-shell'], shell(ops, `git -C ${tree} push origin tasks`)), (error) => {
    assert.match(error.message, BY_HAND)
    assert.doesNotMatch(error.message, /pidiéndolo en el chat/)
    return true
  })
})

test('en sidecar, un push de la instancia a la rama del árbol frena; a su rama, y un commit, siguen como hoy', () => {
  const { ops } = sidecar(true, 'tree-publish-sidecar')
  const git = (...args) => spawnSync('git', ['-C', ops, ...args], { encoding: 'utf8' })
  assert.equal(git('remote', 'add', 'origin', 'https://example.com/ops.git').status, 0)
  rewrite(ops, allowAll)
  // Caso 687: el argv que lee este guard ya perdió las comillas, y un `#` adentro no es un comentario.
  for (const command of ['git push origin tasks', 'git push origin main:tasks', 'git push --all origin',
    `git -C ${ops} push origin +tasks`, "git push -o '#ci' origin tasks", "git push origin '#x' tasks",
    // Caso 689: un valor con espacio, o una redirección entre comillas, no corre el remoto ni la rama.
    "git push -o 'a b' origin tasks", "git push --push-option='a #b' origin tasks", 'git push -o ci --all origin',
    "git push origin '2>&1' tasks",
    // Caso 690: el valor de `--recurse-submodules`, o el de la `o` al final de banderas cortas juntas, no es el remoto.
    'git push --recurse-submodules check origin tasks', 'git push -uo ci origin tasks',
    'git push -quo ci origin tasks', 'git push -ouo origin tasks', 'git push --recurse check origin tasks',
    'git push --push ci origin tasks', 'git push --al origin', 'git push --mir origin', 'git push --all $R',
    // Caso 728: el blanco escapado no abre comentario, ni dentro del paso ni hasta el `;` que sigue.
    'git push -o a\\ #b origin tasks', 'git status a\\ #b; git push origin tasks',
    'git push -o a\\ #b origin main; git push origin tasks']) {
    blocked('tree-publish', shell(ops, command), TO_KEY)
  }
  // Caso 692: lo que el shell expande puede ser la rama o el remoto del árbol, y se sale escribiendo la rama.
  for (const command of ['git push origin $B', 'git push -u origin "$(git branch --show-current)"', 'git push $R tasks',
    'git push origin ${B:-tasks}', 'git push origin {feat/x,tasks}',
    // Caso 729: lee las palabras sin comillas, así que lo escapado frena de más, como decidió el 698 y dice el
    // CHANGELOG.
    'git push origin \\{a,b\\}', "git push origin 'feat/$x'", 'git push origin \\$x', "git push origin '{a,b}'"]) {
    blocked('tree-publish', shell(ops, command), /Escribí la rama tal cual/)
  }
  passes(shell(ops, 'git push origin \\(a\\)'))
  for (const command of ['git push origin main', 'git commit -m producto', 'git push otro tasks',
    'git push https://example.com/otro.git tasks', 'git push -o ci --all otro',
    'git push -ou ci origin tasks', 'git push --re ci origin tasks', 'git push otro $B',
    'git push origin $c:refs/heads/feat', 'git push -o a\\ #b origin main', 'git push origin main # tasks',
    'git status a\\\\ #b; git push origin tasks']) passes(shell(ops, command))
})

// Caso 694: sin remoto escrito, `--all` va al remoto de publicación que git resuelve, no a `origin`.
test('en sidecar, un --all sin remoto frena si git lo publica al árbol', () => {
  const { ops } = sidecar(true, 'tree-publish-push-default')
  const git = (...args) => spawnSync('git', ['-C', ops, ...args], { encoding: 'utf8' })
  assert.equal(git('remote', 'add', 'origin', 'https://example.com/otro.git').status, 0)
  assert.equal(git('remote', 'add', 'tree', 'https://example.com/ops.git').status, 0)
  assert.equal(git('config', 'remote.pushDefault', 'tree').status, 0)
  rewrite(ops, allowAll)
  blocked('tree-publish', shell(ops, 'git push --all'), TO_KEY)
  passes(shell(ops, 'git push --all origin'))
})

test('sin la clave tasks, el árbol (aunque la carpeta exista) no se juzga', () => {
  const { root, ops } = instance('tree-publish-off', { tasks: false })
  const tree = path.join(root, 'acme-ops-tasks')
  passes(shell(ops, `git -C ${tree} commit -m nota`))
  passes(shell(ops, `git -C ${tree} push origin tasks`))
  passes(shell(ops, 'node tools/ops.js tasks sync .', SUB))
})

test('desde un subagente, un ops que publica todo lo propio frena; su canal pasa, y desde la sesión pasa todo', () => {
  const { ops } = instance('tree-publish-sub')
  for (const command of ['node tools/ops.js tasks sync .', 'node tools/ops.js tasks sync . --now',
    'npm run ops -- tasks sync .', 'npx cauce tasks sync .', 'node tools/ops.js tasks consolidate .',
    'node tools/ops.js release planning beto.cobros', 'node tools/ops.js offboard . beto',
    'node tools/ops.js tasks migrate . --to people/ana --apply', 'timeout 60 node tools/ops.js tasks sync .',
    'node tools/ops.js tasks init .']) {
    blocked('tree-publish', shell(ops, command, SUB), SUBAGENT)
    passes(shell(ops, command))
  }
  for (const command of ['node tools/ops.js claim planning ana.hito', 'node tools/ops.js done planning ordenar',
    'node tools/ops.js review planning ordenar --pr https://example.com/pr/1', 'node tools/ops.js context planning',
    'node tools/ops.js tasks sync . --resolve people/ana/x.md',
    // Sin `--apply` sólo muestra el plan.
    'node tools/ops.js tasks migrate . --to people/ana']) {
    passes(shell(ops, command, SUB))
  }
})

// R27: lo que publica el árbol nace en rojo hasta que se decide si un subagente lo corre.
test('cada comando del CLI que publica el árbol está clasificado: frenado desde un subagente, o su canal', () => {
  const BY_FILE = {
    'claims-tree.js': ['claim', 'release'], 'done.js': ['done'], 'done-review.js': ['done'], 'review.js': ['review'],
    'tasks-closing.js': ['tasks sync'], 'tasks-consolidate.js': ['tasks consolidate'], 'offboard.js': ['offboard'],
    'tasks-migrate.js': ['tasks migrate'],
  }
  // `init` no pasa por `publishOwn`: empuja él mismo el commit inicial del árbol que crea (caso 643).
  const DIRECT = ['tasks init']
  const cli = path.join(__dirname, '..', '..', 'engine', 'cli')
  const calling = fs.readdirSync(cli).filter((name) => name !== 'tasks-publish.js' && name.endsWith('.js'))
    .filter((name) => /\bpublishOwn\(/.test(fs.readFileSync(path.join(cli, name), 'utf8')))
  assert.deepEqual(calling.sort(), Object.keys(BY_FILE).sort(), 'un archivo nuevo publica el árbol: clasificalo')
  const named = [...new Set([...Object.values(BY_FILE).flat(), ...DIRECT])]
  assert.deepEqual(named.filter((one) => !HELD.includes(one) && !CHANNEL.includes(one)), [])
  assert.deepEqual([...HELD, ...CHANNEL].filter((one) => !named.includes(one)), [])
})
