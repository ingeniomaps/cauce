'use strict'

// Caso 681: `check` avisa la rama `hotfix/*` que no volvió a una rama viva, y calla la que volvió por merge,
// cherry-pick o squash.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tempRoot, run } = require('../support/environment')
const { git, initRepo } = require('../support/hooks-harness')
const HF = require('../../engine/cli/hotfix-return')

const commit = (repo, file, text, message) => {
  fs.writeFileSync(path.join(repo, file), text)
  git(['add', file], repo)
  git(['commit', '-qm', message], repo)
}

// Un repositorio con `main` desplegado, `develop` declarado vivo y un hotfix cortado de `main` y mergeado ahí. Dos
// commits en el hotfix: con uno, su squash es equivalente por parche y no probaría la comparación de árboles.
function fixedRepo(name) {
  const repo = tempRoot(name)
  initRepo(repo)
  git(['checkout', '-q', '-b', 'main'], repo)
  commit(repo, 'app.txt', 'uno\n', 'base')
  git(['branch', 'develop'], repo)
  git(['checkout', '-q', '-b', 'hotfix/pago', 'main'], repo)
  commit(repo, 'pago.txt', 'arreglo\n', 'fix: pago')
  commit(repo, 'aviso.txt', 'aviso\n', 'fix: aviso')
  git(['checkout', '-q', 'main'], repo)
  git(['merge', '-q', '--no-ff', 'hotfix/pago', '-m', 'merge hotfix'], repo)
  fs.writeFileSync(path.join(repo, 'ops.config.json'), JSON.stringify({ runner: { liveBranches: ['develop'] } }))
  return repo
}

test('el hotfix mergeado a main y no a develop se avisa, y seguir lo que dice lo trae', () => {
  const repo = fixedRepo('cauce-hotfix-falta-')
  git(['tag', 'v1.0', 'main~1'], repo)
  const [warning, ...rest] = HF.warnings(repo, repo)
  assert.deepEqual(rest, [])
  assert.match(warning, /el hotfix hotfix\/pago no volvió a develop; /)
  assert.doesNotMatch(warning, /volvió a main|a main,/, 'main ya lo tiene')
  git(['checkout', '-q', 'develop'], repo)
  commit(repo, 'dev.txt', 'trabajo\n', 'feat: dev')
  const [, advice] = warning.match(/Se trae con `([^`]+)`/)
  assert.equal(advice, 'git merge hotfix/pago')
  git([...advice.split(' ').slice(1), '-q', '-m', 'back'], repo)
  assert.ok(fs.existsSync(path.join(repo, 'pago.txt')) && fs.existsSync(path.join(repo, 'aviso.txt')))
  assert.deepEqual(HF.warnings(repo, repo), [])
})

// La rama de release del molde: el hotfix se corta de su etiqueta y trae el cambio de versión, que no vuelve a main.
test('el hotfix cortado de una release vuelve a main por pick o por squash sin traer lo de la release', () => {
  for (const how of ['pick', 'squash']) {
    const repo = tempRoot(`cauce-hotfix-release-${how}-`)
    initRepo(repo)
    git(['checkout', '-q', '-b', 'main'], repo)
    fs.writeFileSync(path.join(repo, 'ops.config.json'), '{}')
    commit(repo, 'VERSION', '1.1.0\n', 'base')
    git(['checkout', '-q', '-b', 'release/v1.2'], repo)
    commit(repo, 'VERSION', '1.2.0\n', 'chore: release 1.2.0')
    git(['tag', 'v1.2.0'], repo)
    git(['checkout', '-q', 'main'], repo)
    commit(repo, 'VERSION', '1.3.0-dev\n', 'chore: start 1.3')
    git(['checkout', '-q', '-b', 'hotfix/pago', 'v1.2.0'], repo)
    commit(repo, 'pago.txt', 'arreglo\n', 'fix: pago')
    commit(repo, 'aviso.txt', 'aviso\n', 'fix: aviso')
    // Una parte del arreglo entra al hotfix por un merge, como un PR: el pick tiene que traerla igual.
    git(['checkout', '-q', '-b', 'parte', 'hotfix/pago'], repo)
    commit(repo, 'parte.txt', 'parte\n', 'fix: parte')
    git(['checkout', '-q', 'hotfix/pago'], repo)
    commit(repo, 'otra.txt', 'otra\n', 'fix: otra')
    git(['merge', '-q', '--no-ff', 'parte', '-m', 'merge parte'], repo)
    git(['branch', '-q', '-D', 'parte'], repo)
    // La etiqueta de su propia release: si contara como el punto de corte, el hotfix no traería nada.
    git(['tag', 'v1.2.1'], repo)
    git(['checkout', '-q', 'main'], repo)
    assert.equal(HF.warnings(repo, repo).length, 1, `${how}: antes de volver, avisa`)
    if (how === 'pick') {
      const [, advice] = HF.warnings(repo, repo)[0].match(/Se trae con `([^`]+)`/)
      assert.equal(advice, 'git cherry-pick -x --no-merges v1.2.0..hotfix/pago ^HEAD')
      git(advice.split(' ').slice(1), repo)
    }
    // El squash de los commits del hotfix y no de la rama: un `merge --squash` traería la versión de la release.
    else { git(['cherry-pick', '-n', '--no-merges', 'v1.2.0..hotfix/pago'], repo); git(['commit', '-qm', 'sq'], repo) }
    // Después main cambia las líneas del arreglo: el pick tiene que seguir contando por sus commits.
    if (how === 'pick') commit(repo, 'pago.txt', 'arreglo mejor\n', 'refactor: pago')
    assert.deepEqual(HF.warnings(repo, repo), [], `${how}: ya volvió`)
  }
})

test('el hotfix que volvió por merge, por cherry-pick o por squash no se avisa', () => {
  const back = {
    merge: (repo) => git(['merge', '-q', '--no-ff', 'hotfix/pago', '-m', 'back'], repo),
    pick: (repo) => git(['cherry-pick', 'main~1..hotfix/pago'], repo),
    squash: (repo) => { git(['merge', '-q', '--squash', 'hotfix/pago'], repo); git(['commit', '-qm', 'sq'], repo) },
  }
  for (const [how, bring] of Object.entries(back)) {
    const repo = fixedRepo(`cauce-hotfix-${how}-`)
    // Un commit propio de develop: sin él, el pick sale idéntico al original —mismo padre, mismo segundo— y cada forma
    // de volver sería un ancestro que no probaría la suya.
    git(['checkout', '-q', 'develop'], repo)
    commit(repo, 'dev.txt', 'trabajo\n', 'feat: dev')
    assert.equal(HF.warnings(repo, repo).length, 1, `${how}: antes de volver, avisa`)
    bring(repo)
    assert.deepEqual(HF.warnings(repo, repo), [], `${how}: ya volvió`)
  }
})

test('el cherry-pick cuyas líneas el tronco cambió después sigue contando', () => {
  const repo = fixedRepo('cauce-hotfix-editado-')
  git(['checkout', '-q', 'develop'], repo)
  commit(repo, 'dev.txt', 'trabajo\n', 'feat: dev')
  git(['cherry-pick', 'main~1..hotfix/pago'], repo)
  commit(repo, 'pago.txt', 'arreglo mejor\n', 'refactor: pago')
  assert.deepEqual(HF.warnings(repo, repo), [])
})

test('el cherry-pick con -x que cambió el parche cuenta por el commit que nombra', () => {
  const repo = fixedRepo('cauce-hotfix-x-')
  git(['checkout', '-q', 'develop'], repo)
  commit(repo, 'pago.txt', 'otro\n', 'feat: choca')
  const first = spawnOut(repo, 'rev-parse', 'hotfix/pago~1')
  commit(repo, 'pago.txt', 'arreglo y más\n', `fix: pago\n\n(cherry picked from commit ${first})`)
  git(['cherry-pick', '-x', 'hotfix/pago'], repo)
  assert.deepEqual(HF.warnings(repo, repo), [])
})

test('si git no puede comparar, el hotfix no se da por vuelto', () => {
  const repo = fixedRepo('cauce-hotfix-error-')
  assert.equal(HF.holds(repo, 'refs/heads/no-existe', spawnOut(repo, 'rev-parse', 'hotfix/pago')), false)
})

test('develop cuenta si lo tiene la copia de un remoto, aunque la local esté atrasada', () => {
  const origin = fixedRepo('cauce-hotfix-origen-')
  git(['checkout', '-q', 'develop'], origin)
  git(['merge', '-q', '--no-ff', 'hotfix/pago', '-m', 'back'], origin)
  git(['checkout', '-q', 'main'], origin)
  const clone = tempRoot('cauce-hotfix-clon-')
  git(['clone', '-q', origin, clone], clone)
  git(['config', 'user.email', 'prueba@ejemplo'], clone)
  git(['config', 'user.name', 'Prueba'], clone)
  git(['branch', 'develop', 'origin/develop~1'], clone)
  git(['branch', 'hotfix/pago', 'origin/hotfix/pago'], clone)
  fs.writeFileSync(path.join(clone, 'ops.config.json'), JSON.stringify({ runner: { liveBranches: ['develop'] } }))
  assert.deepEqual(HF.warnings(clone, clone), [], 'origin/develop ya lo tiene')
  git(['checkout', '-q', 'hotfix/pago'], clone)
  commit(clone, 'otro.txt', 'más\n', 'fix: más')
  assert.equal(HF.warnings(clone, clone).length, 1, 'la local adelantada trae algo que no está en ninguna rama viva')
  git(['update-ref', 'refs/remotes/origin/develop', 'develop'], clone)
  const [warning, ...rest] = HF.warnings(clone, clone)
  assert.deepEqual(rest, [], 'la rama local y la del remoto, con puntas distintas, son el mismo hotfix: un solo aviso')
  assert.match(warning, /hotfix\/pago no volvió a main, develop/, 'su commit nuevo tampoco está en main')
})

test('con dos ramas vivas sin el hotfix, una sin la etiqueta de corte, el pick sirve para las dos', () => {
  const repo = tempRoot('cauce-hotfix-dos-vivas-')
  initRepo(repo)
  git(['checkout', '-q', '-b', 'main'], repo)
  fs.writeFileSync(path.join(repo, 'ops.config.json'), JSON.stringify({ runner: { liveBranches: ['staging'] } }))
  commit(repo, 'VERSION', '1.1.0\n', 'base')
  git(['checkout', '-q', '-b', 'release/v1.2'], repo)
  commit(repo, 'VERSION', '1.2.0\n', 'chore: release 1.2.0')
  git(['tag', 'v1.2.0'], repo)
  git(['branch', 'staging'], repo)
  git(['checkout', '-q', 'main'], repo)
  commit(repo, 'VERSION', '1.3.0-dev\n', 'chore: start 1.3')
  git(['checkout', '-q', '-b', 'hotfix/pago', 'v1.2.0'], repo)
  commit(repo, 'pago.txt', 'arreglo\n', 'fix: pago')
  const [warning] = HF.warnings(repo, repo)
  assert.match(warning, /no volvió a main, staging; .*Se trae con `git cherry-pick -x --no-merges /)
  const [, advice] = warning.match(/Se trae con `([^`]+)`/)
  for (const live of ['main', 'staging']) {
    git(['checkout', '-q', live], repo)
    git(advice.split(' ').slice(1), repo)
  }
  assert.deepEqual(HF.warnings(repo, repo), [])
})

test('el squash a develop de un hotfix que se puso al día con main no avisa', () => {
  const repo = tempRoot('cauce-hotfix-al-dia-')
  initRepo(repo)
  git(['checkout', '-q', '-b', 'main'], repo)
  fs.writeFileSync(path.join(repo, 'ops.config.json'), JSON.stringify({ runner: { liveBranches: ['develop'] } }))
  commit(repo, 'VERSION', '1.0\n', 'v1.0')
  git(['tag', 'v1.0'], repo)
  git(['checkout', '-q', '-b', 'develop'], repo)
  commit(repo, 'VERSION', '1.1-dev\n', 'start 1.1')
  git(['checkout', '-q', '-b', 'hotfix/pago', 'v1.0'], repo)
  commit(repo, 'pago.txt', 'arreglo\n', 'fix: pago')
  commit(repo, 'aviso.txt', 'aviso\n', 'fix: aviso')
  // Mientras el hotfix sigue abierto sale la 1.1 por su rama de release, que va a main y vuelve a develop.
  git(['checkout', '-q', '-b', 'release/1.1', 'develop'], repo)
  commit(repo, 'VERSION', '1.1\n', 'release 1.1')
  git(['checkout', '-q', 'main'], repo)
  git(['merge', '-q', '--no-ff', 'release/1.1', '-X', 'theirs', '-m', 'release 1.1'], repo)
  git(['tag', 'v1.1'], repo)
  git(['checkout', '-q', 'develop'], repo)
  git(['merge', '-q', '--no-ff', 'release/1.1', '-m', 'vuelve 1.1'], repo)
  commit(repo, 'VERSION', '1.2-dev\n', 'start 1.2')
  git(['checkout', '-q', 'hotfix/pago'], repo)
  git(['merge', '-q', 'main', '-m', 'al día con main'], repo)
  git(['checkout', '-q', 'main'], repo)
  git(['merge', '-q', '--no-ff', 'hotfix/pago', '-m', 'merge hotfix'], repo)
  git(['checkout', '-q', 'develop'], repo)
  git(['cherry-pick', '-n', 'v1.0..hotfix/pago~1'], repo)
  git(['commit', '-qm', 'squash del hotfix'], repo)
  assert.deepEqual(HF.warnings(repo, repo), [])
})

test('si la copia del remoto va adelantada, el consejo la nombra a ella y seguirlo lo trae', () => {
  const origin = fixedRepo('cauce-hotfix-adelante-')
  const clone = tempRoot('cauce-hotfix-atras-')
  git(['clone', '-q', origin, clone], clone)
  git(['config', 'user.email', 'prueba@ejemplo'], clone)
  git(['config', 'user.name', 'Prueba'], clone)
  git(['branch', 'hotfix/pago', 'origin/hotfix/pago'], clone)
  git(['checkout', '-q', 'hotfix/pago'], origin)
  commit(origin, 'otro.txt', 'más\n', 'fix: más')
  git(['checkout', '-q', 'main'], origin)
  git(['merge', '-q', '--no-ff', 'hotfix/pago', '-m', 'más'], origin)
  git(['fetch', '-q', 'origin'], clone)
  git(['checkout', '-q', '-b', 'develop', 'origin/develop'], clone)
  fs.writeFileSync(path.join(clone, 'ops.config.json'), JSON.stringify({ runner: { liveBranches: ['develop'] } }))
  const [, advice] = HF.warnings(clone, clone)[0].match(/Se trae con `([^`]+)`/)
  assert.equal(advice, 'git merge origin/hotfix/pago')
  git([...advice.split(' ').slice(1), '-q', '-m', 'back'], clone)
  assert.deepEqual(HF.warnings(clone, clone), [])
})

test('con la copia local y la del remoto divergidas, avisa una vez y nombra la local', () => {
  const origin = fixedRepo('cauce-hotfix-remoto-')
  const clone = tempRoot('cauce-hotfix-divergido-')
  git(['clone', '-q', origin, clone], clone)
  git(['config', 'user.email', 'prueba@ejemplo'], clone)
  git(['config', 'user.name', 'Prueba'], clone)
  git(['checkout', '-q', '-b', 'hotfix/pago', 'origin/hotfix/pago'], clone)
  commit(clone, 'local.txt', 'local\n', 'fix: local')
  git(['checkout', '-q', 'hotfix/pago'], origin)
  commit(origin, 'remoto.txt', 'remoto\n', 'fix: remoto')
  git(['fetch', '-q', 'origin'], clone)
  git(['checkout', '-q', '-b', 'develop', 'origin/develop'], clone)
  fs.writeFileSync(path.join(clone, 'ops.config.json'), JSON.stringify({ runner: { liveBranches: ['develop'] } }))
  const found = HF.warnings(clone, clone)
  assert.equal(found.length, 1)
  assert.match(found[0], /Se trae con `git merge hotfix\/pago`/)
})

test('el pick que aconseja deja afuera el merge con que el hotfix se puso al día, y seguirlo lo trae', () => {
  const repo = tempRoot('cauce-hotfix-pick-merge-')
  initRepo(repo)
  git(['checkout', '-q', '-b', 'main'], repo)
  fs.writeFileSync(path.join(repo, 'ops.config.json'), JSON.stringify({ runner: { liveBranches: ['develop'] } }))
  commit(repo, 'app.txt', 'app\n', 'base')
  git(['branch', 'develop'], repo)
  // La etiqueta queda en el merge de la release a main, que develop no tiene.
  for (const [version, next] of [['1.0', '1.1-dev'], ['1.1', '1.2-dev']]) {
    git(['checkout', '-q', '-b', `release/${version}`, 'develop'], repo)
    commit(repo, 'VERSION', `${version}\n`, `bump ${version}`)
    git(['checkout', '-q', 'main'], repo)
    git(['merge', '-q', '--no-ff', `release/${version}`, '-X', 'theirs', '-m', `release ${version}`], repo)
    git(['tag', `v${version}`], repo)
    git(['checkout', '-q', 'develop'], repo)
    git(['merge', '-q', '--no-ff', `release/${version}`, '-m', `vuelve ${version}`], repo)
    commit(repo, 'VERSION', `${next}\n`, `start ${next}`)
    if (version === '1.0') {
      git(['checkout', '-q', '-b', 'hotfix/pago', 'v1.0'], repo)
      commit(repo, 'pago.txt', 'arreglo\n', 'fix: pago')
      commit(repo, 'aviso.txt', 'aviso\n', 'fix: aviso')
      git(['checkout', '-q', 'develop'], repo)
    }
  }
  git(['checkout', '-q', 'hotfix/pago'], repo)
  git(['merge', '-q', 'main', '-m', 'al día con main'], repo)
  git(['checkout', '-q', 'main'], repo)
  git(['merge', '-q', '--no-ff', 'hotfix/pago', '-m', 'merge hotfix'], repo)
  git(['checkout', '-q', 'develop'], repo)
  const [, advice] = HF.warnings(repo, repo)[0].match(/Se trae con `([^`]+)`/)
  assert.equal(advice, 'git cherry-pick -x --no-merges v1.0..hotfix/pago ^HEAD')
  git(advice.split(' ').slice(1), repo)
  assert.deepEqual(HF.warnings(repo, repo), [])
})

test('check lo avisa por cada raíz declarada y sigue en cero', () => {
  const repo = fixedRepo('cauce-hotfix-check-')
  fs.rmSync(path.join(repo, 'ops.config.json'))
  assert.equal(run(['init', repo, '--no-install', '--force']).status, 0)
  const file = path.join(repo, 'ops.config.json')
  const config = JSON.parse(fs.readFileSync(file, 'utf8'))
  const planning = path.join(repo, 'planning')
  const before = run(['check', planning])
  assert.equal(before.status, 0, before.stderr)
  assert.doesNotMatch(before.stdout + before.stderr, /hotfix/, 'sin develop declarado, main ya lo tiene')
  fs.writeFileSync(file, JSON.stringify({ ...config, runner: { ...config.runner, liveBranches: ['develop'] } }))
  const after = run(['check', planning])
  assert.equal(after.status, 0, after.stderr)
  assert.match(after.stdout + after.stderr, /⚠ .*: el hotfix hotfix\/pago no volvió a develop/)
})

function spawnOut(repo, ...args) {
  return require('node:child_process').execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim()
}
