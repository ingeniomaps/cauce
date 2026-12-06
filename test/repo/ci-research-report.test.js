'use strict'

// Qué se valida del informe que devolvió el modelo, y cómo se publica. Se separó de
// `ci-research.test.js` cuando ese archivo cruzó las 500 líneas: son dos propósitos con vidas
// distintas —uno cambia cuando cambia el prompt o el proveedor, éste cuando cambia el formato del
// informe o la forma de publicarlo— y ninguno de los dos se lee mejor dentro del otro.

const { tempRoot, workflow, workflowStep, workflowCommand } = require('../support/environment')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { execFileSync } = require('node:child_process')
const { fakeCommand } = require('../support/fakes')

// Que el informe exista no alcanza: `learn` lo crea vacío y el modelo puede devolverlo tal cual. Así
// salió la primera corrida y `research-pr` lo publicó igual — un lunes eso son 29 PRs en blanco y nada
// lo dice. Es la forma que R15 nombra: se lee entero y no lo está.
test('un informe sin contenido no abre PR', () => {
  const file = path.resolve(__dirname, '..', '..', '.github', 'workflows', 'agent-learning.yml')
  const source = fs.readFileSync(file, 'utf8')

  // Se mira contenido, y de las secciones que la propuesta mensual consolida.
  assert.match(source, /for section in 'Fuentes consultadas' 'Hallazgos'/)
  assert.match(source, /quedó sin contenido en:/, 'y dice cuáles quedaron vacías')
  assert.match(source, /No se abre PR/, 'en vez de publicar un insumo que no existe')
  // El diagnóstico que ahorra la próxima media hora: la causa suele ser un permiso, no el modelo.
  assert.match(source, /una herramienta denegada, no el modelo/)
})

// Lo que el ciclo de aprendizaje produce son archivos NUEVOS —el informe de la semana, la propuesta
// del mes—, y `git diff` no ve lo que no está trackeado. Con él, los dos jobs evaluaban su propio
// paso de publicación como «sin cambios» y terminaban en verde sin haber producido nada: el informe
// moría en el runner y la propuesta nunca salía. Es la falla que no se denuncia sola.
//
// Se prueba ejecutando los comandos contra un repositorio de verdad y no leyendo el YAML: el defecto
// no era el texto sino lo que ese texto hace, y otra redacción igual de ciega volvería a pasar.
// `Download report` tolera no encontrar nada —sin eso un cargo roto se lleva los PR de los demás— y
// esa tolerancia no distingue dos cosas muy distintas: el cargo cuya investigación falló, que ya se ve
// en rojo, y el informe que se hizo, se subió y no llegó, que no se ve en ningún lado y expira a los
// siete días. Lo que separa una de la otra es el agregado de la matriz: `research` no puede salir
// verde sin haber subido —`Prepare report` escribe el informe siempre, así que `Collect report` corre
// siempre y falla ruidoso si quedó vacío—, así que con la investigación entera en verde un download
// que falla es pérdida real.
test('un informe que se hizo y no llegó se anuncia; uno que nunca existió no', () => {
  const source = workflow('agent-learning')
  const block = source.split(/^  research-pr:$/m)[1].split(/^  [a-z-]+:$/m)[0]

  // Las dos mitades. Sin la primera avisaría también por cada cargo que ya está en rojo, y un aviso
  // que repite lo que otro job grita se termina ignorando igual que el rojo semanal.
  assert.match(block, /needs\.research\.result == 'success'\s*&&\s*steps\.fetch\.outcome == 'failure'/,
    'el aviso mira que la investigación entera haya salido bien, no sólo que este download falle')
  assert.match(block, /::warning title=/, 'y sale como anotación, no como una línea más de log')

  // La tolerancia sigue en pie: es lo que impide que un cargo roto bloquee a los otros.
  assert.match(block, /continue-on-error: true/, 'un cargo que falla no se lleva los PR de los demás')
  assert.match(block, /if: steps\.fetch\.outcome == 'success'/, 'y el PR sigue abriéndose sólo con informe')

  // Lo que vuelve cierta la implicación de arriba, y por eso se afirma acá: si `Prepare report`
  // dependiera de una condición, `research` podría salir verde sin subir nada y el aviso mentiría.
  const research = source.split(/^  research:$/m)[1].split(/^  [a-z-]+:$/m)[0]
  const prepare = research.split('- name: Prepare report')[1].split('- name:')[0]
  assert.equal(/^\s+if:/m.test(prepare), false, 'Prepare report corre siempre, que es lo que ata verde a subido')
})

// `reportSummary` lee «## Recomendación» con un patrón exacto y, cuando no lo encuentra, escribe
// «Sin recomendación registrada». O sea que un título renombrado sale **idéntico** a una ausencia
// genuina: una recomendación de diez líneas se pierde y la propuesta la reporta como un informe que no
// tenía nada que proponer. Entre trescientas líneas nadie lo ve leyendo el PR, y es lo único de un
// informe que ninguna revisión humana caza.
//
// Por eso se exige el título y no su contenido: encontrar cosas y no proponer ningún cambio es un
// resultado legítimo —el informe queda como histórico y nada del contrato del cargo se toca— y exigir
// contenido lo tiraría. Se ejecuta el paso, no se cita: una redacción distinta del mismo chequeo roto
// pasaría igual una aserción sobre el texto.
test('un título renombrado no pasa por una recomendación ausente', { skip: process.platform === 'win32' }, () => {
  const source = workflow('agent-learning')
  const step = workflowStep(source, 'id: collect')
  assert.ok(step.includes('Recomendación'), 'no se encontró el paso que valida el informe')

  const repo = tempRoot('cauce-collect-')
  const dir = path.join(repo, 'agents', 'roles', 'system', 'probe', 'learning', 'reports')
  fs.mkdirSync(dir, { recursive: true })
  const bash = (script, env) => spawnSync('bash', ['-c', script], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, AGENT: 'probe', ...env },
  })
  fs.writeFileSync(path.join(repo, 'README.md'), 'base\n')
  bash('git init -q . && git add README.md && git -c user.email=t@t -c user.name=t commit -qm base')

  // Una fecha cualquiera: el paso recibe la ruta y no mira el reloj (caso 647).
  const stamp = '2099-01-07'
  const REPORT = `agents/roles/system/probe/learning/reports/${stamp}.md`
  // El frontmatter va completo porque el mismo paso valida `status` y `propone`; romperlos es lo que
  // mide el test de al lado, que es donde se lee qué se está midiendo.
  const report = (recommendation) => ['---', 'agent: probe', 'status: draft', 'propone: si', '---', '',
    '## Fuentes consultadas', '', '1. Una fuente.', '',
    '## Hallazgos', '', 'H1. Algo cambió.', '', recommendation, '', '## Preguntas abiertas', '', 'Ninguna.',
  ].join('\n')
  const execute = (text) => {
    fs.writeFileSync(path.join(dir, `${stamp}.md`), text)
    const output = path.join(repo, 'github-output')
    fs.writeFileSync(output, '')
    const result = bash(step, { GITHUB_OUTPUT: output, REPORT })
    return { ...result, written: fs.readFileSync(output, 'utf8') }
  }

  const good = execute(report('## Recomendación\n\n1. Cambiar algo (cierra H1).'))
  assert.equal(good.status, 0, `un informe completo tiene que pasar: ${good.stderr}`)
  assert.match(good.written, /^path=agents\/.*\.md$/m, 'y deja la ruta para el artifact')

  // El caso legítimo, que es la mitad de la decisión: sin nada que proponer, el informe igual entra.
  const withNothing = execute(report('## Recomendación'))
  assert.equal(withNothing.status, 0,
    `encontrar cosas y no proponer cambios es un resultado, no un error: ${withNothing.stderr}`)
  assert.match(withNothing.written, /^path=/m, 'el histórico se guarda igual')

  // Y el defecto, que hoy salía indistinguible del caso de arriba.
  for (const broken of ['## Recomendaciones', '## Recomendación final', '### Recomendación']) {
    const result = execute(report(broken))
    assert.notEqual(result.status, 0, `«${broken}» tiene que frenar el PR`)
    assert.match(result.stderr, /Recomendación/, `y decir por qué: ${result.stderr}`)
  }
})

test('el workflow de aprendizaje ve los archivos que el ciclo crea', { skip: process.platform === 'win32' }, () => {
  const source = workflow('agent-learning')

  // El repositorio donde se ejecuta: un commit, y encima lo que el ciclo acaba de escribir.
  const repo = tempRoot('cauce-ci-')
  const role = path.join(repo, 'agents', 'roles', 'system', 'probe', 'learning')
  fs.mkdirSync(path.join(role, 'reports'), { recursive: true })
  fs.mkdirSync(path.join(role, 'proposals'), { recursive: true })
  const bash = (script) => execFileSync('bash', ['-c', script], { cwd: repo, encoding: 'utf8' })
  fs.writeFileSync(path.join(repo, 'README.md'), 'base\n')
  bash('git init -q . && git add README.md && git -c user.email=t@t -c user.name=t commit -qm base')
  fs.writeFileSync(path.join(role, 'reports', '2099-01-07.md'), 'informe\n')
  // Una revisión, que es el caso que el filtro por período dejaba afuera: una propuesta ya aplicada
  // se corrige abriendo `<período>-rN.md`, y el paso la leía como un archivo ajeno y no abría PR.
  fs.writeFileSync(path.join(role, 'proposals', '2099-01-r2.md'), 'propuesta\n')

  // El paso que decide si hay algo que publicar. Si dice que no, nada de lo que sigue corre.
  const detect = workflowStep(source, 'changes')
  assert.ok(detect.length, 'no se encontró el paso de detección')
  const output = path.join(repo, 'github-output')
  bash(`GITHUB_OUTPUT=${JSON.stringify(output)}\nexport GITHUB_OUTPUT\n${detect}`)
  assert.match(fs.readFileSync(output, 'utf8'), /^changed=true$/m, 'un archivo nuevo es un cambio')

  // Y los dos comandos que después buscan el archivo por su ruta.
  const found = (name, vars) => bash(`${vars}\n${workflowCommand(source, name)}\nprintf '%s' "$${name}"`)
  assert.equal(
    found('report', 'REPORT=agents/roles/system/probe/learning/reports/2099-01-07.md'),
    'agents/roles/system/probe/learning/reports/2099-01-07.md',
    'el informe de la semana',
  )
  // La propuesta ya no se busca con su propio pathspec: sale de filtrar lo que cambió, que es lo que
  // hace que el sello viaje al PR junto con ella. Por eso el caso monta las dos líneas.
  assert.equal(
    found('proposal', `AGENT=probe\n${workflowCommand(source, 'changed')}`),
    'agents/roles/system/probe/learning/proposals/2099-01-r2.md',
    'y la revisión, que no se llama como el período',
  )
})

// `reports/` nace con el primer informe del cargo, así que para casi todos no existe en git todavía.
// El chequeo que exige «exactamente el informe y nada más» comparaba contra la salida por defecto de
// `git status`, que colapsa un directorio sin trackear en una sola línea: veía `.../learning/reports/`
// donde esperaba la ruta del archivo, y abortaba la publicación del primer informe de cada cargo.
test('el primer informe de un cargo no aborta su publicación', () => {
  const source = workflow('agent-learning')

  // Un cargo como los del catálogo: `learning/` versionado por sus fuentes, y `reports/` estrenándose.
  const repo = tempRoot('cauce-first-')
  const role = 'agents/roles/system/probe'
  fs.mkdirSync(path.join(repo, role, 'learning', 'reports'), { recursive: true })
  fs.writeFileSync(path.join(repo, role, 'SKILL.md'), 'x\n')
  fs.writeFileSync(path.join(repo, role, 'learning', 'sources.yaml'), 'version: 1\n')
  const bash = (script) => execFileSync('bash', ['-c', script], { cwd: repo, encoding: 'utf8' })
  bash(`git init -q . && git add ${role}/SKILL.md ${role}/learning/sources.yaml`
    + ' && git -c user.email=t@t -c user.name=t commit -qm base')
  const dest = `${role}/learning/reports/2099-01-07.md`
  fs.writeFileSync(path.join(repo, dest), 'informe\n')

  // La línea real del workflow: lo que sobra además del informe, que tiene que ser nada.
  const leftover = bash(`dest=${JSON.stringify(dest)}\n${workflowCommand(source, 'others')}\nprintf '%s' "$others"`)
  assert.equal(leftover, '', 'el informe recién creado es lo único que hay, y el chequeo lo reconoce')

  // Y sigue detectando lo que de verdad sobra: el freno existe para que un agente no cuele otro archivo.
  fs.writeFileSync(path.join(repo, role, 'SKILL.md'), 'reescrito por el agente\n')
  const withIntruder = bash(`dest=${JSON.stringify(dest)}\n${workflowCommand(source, 'others')}\nprintf '%s' "$others"`)
  assert.match(withIntruder, /SKILL\.md/, 'un archivo ajeno sigue abortando la publicación')
})

// Los dos campos del frontmatter que el ciclo lee después de publicar, y que fallan callados: el informe
// se publica igual, la puerta pasa, y lo que se pierde no deja rastro en ningún lado. `status` pisado
// costó cuatro recomendaciones el 2026-09-07 y no se vio hasta comparar los veinte frontmatters.
test('el frontmatter que vuelve se comprueba, no se supone', { skip: process.platform === 'win32' }, () => {
  const source = workflow('agent-learning')
  const step = workflowStep(source, 'id: collect')

  const repo = tempRoot('cauce-frontmatter-')
  const dir = path.join(repo, 'agents', 'roles', 'system', 'probe', 'learning', 'reports')
  fs.mkdirSync(dir, { recursive: true })
  const bash = (script, env) => spawnSync('bash', ['-c', script], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, AGENT: 'probe', ...env },
  })
  fs.writeFileSync(path.join(repo, 'README.md'), 'base\n')
  bash('git init -q . && git add README.md && git -c user.email=t@t -c user.name=t commit -qm base')

  const stamp = '2099-01-07'
  const REPORT = `agents/roles/system/probe/learning/reports/${stamp}.md`
  const execute = (front) => {
    fs.writeFileSync(path.join(dir, `${stamp}.md`), ['---', 'agent: probe', ...front, '---', '',
      '## Fuentes consultadas', '', '1. Una fuente.', '',
      '## Hallazgos', '', 'H1. Algo cambió.', '',
      '## Recomendación', '', 'Nada que tocar.', '', '## Preguntas abiertas', '', 'Ninguna.'].join('\n'))
    const output = path.join(repo, 'github-output')
    fs.writeFileSync(output, '')
    return bash(step, { GITHUB_OUTPUT: output, REPORT })
  }

  for (const proposes of ['si', 'no']) {
    const result = execute(['status: draft', `propone: ${proposes}`])
    assert.equal(result.status, 0, `«propone: ${proposes}» es una respuesta válida: ${result.stderr}`)
  }

  // Un informe sellado de entrada no entra a ninguna propuesta: `pendingReports` saltea lo consolidado.
  const sealed = execute(['status: consolidated', 'propone: si'])
  assert.notEqual(sealed.status, 0, 'un informe que vuelve sellado tiene que frenar')
  assert.match(sealed.stderr, /status: draft/, `y decir cuál es el campo: ${sealed.stderr}`)

  // Sin contestar no se puede decidir si el PR se mergea solo, y el default del molde es no contestarlo.
  for (const without of [['status: draft', 'propone: por-completar'], ['status: draft'],
    ['status: draft', 'propone: quizás']]) {
    const result = execute(without)
    assert.notEqual(result.status, 0, `«${without.join(', ')}» tiene que frenar`)
    assert.match(result.stderr, /propone/, `y nombrar el campo: ${result.stderr}`)
  }
})

// Caso 246.
test('todo informe se mergea solo: la decisión humana es la firma de la propuesta', () => {
  const step = workflowStep(workflow('agent-learning'), 'Open research pull request')

  assert.match(step, /gh pr merge .*--auto/, 'se arma con auto-merge, no con un merge directo')
  assert.equal(/grep -qx 'propone: no'/.test(step), false, 'el auto-merge no depende del campo')
  const merge = step.match(/^( *)gh pr merge .*$/m)
  assert.equal(merge[1], '', 'ni de ninguna otra condición: va al nivel del paso, no dentro de un if')
  // Acá no se pide el borrado de la rama, y es a propósito: `--delete-branch` borra «after merge», y
  // con `--auto` el comando sale al armar —el merge cae horas después, sin `gh`—, así que la bandera
  // prometía algo que no pasaba (caso 147).
  assert.equal(/--delete-branch/.test(merge[0]), false,
    'no se pide el borrado por una vía que no llega a ejecutarlo')
})

// Una fuente que no se pudo abrir y una que no cambió producen el mismo informe —«sin novedades»— y no
// son lo mismo: la primera no se comprobó. La diferencia vivía sólo en la prosa del informe, donde nadie
// la agrega, así que la cadencia seguía siendo la de una fuente rápida que hacía dos meses no se leía.
//
// Se ejecuta el paso con un `curl` falso en vez de salir a la red: lo que se mide es qué hace con los
// códigos que recibe, y depender de internet haría que la prueba fallara por razones ajenas.
test('el ciclo anota qué URLs del cargo no pudo abrir', { skip: process.platform === 'win32' }, () => {
  const step = workflowStep(workflow('agent-learning'), 'Check declared sources are reachable')
  assert.ok(step.includes('sourceUrls') && step.includes('documentUrls'),
    'lee las URLs del motor y no con un grep propio')

  const dir = tempRoot('cauce-fuentes-')
  const repo = path.resolve(__dirname, '..', '..')
  // Un cargo falso con las cuatro carpetas que importan. Los dominios son inventados a propósito: el
  // patrón decía `*iso.org*` y el cargo real que la prueba usaba lo citaba, así que el día que el catálogo
  // cambió de ficha —caso 063— esto se puso rojo sin que el paso hubiera cambiado.
  const role = path.join(dir, 'cargo')
  fs.mkdirSync(path.join(role, 'learning'), { recursive: true })
  fs.mkdirSync(path.join(role, 'references'), { recursive: true })
  fs.mkdirSync(path.join(role, 'evaluations', 'cases'), { recursive: true })
  const writeSources = (body) => fs.writeFileSync(path.join(role, 'learning', 'sources.yaml'), body)
  writeSources('version: 1\nsources:\n'
    + '  - name: Sana\n    url: https://sana.example/x\n    tier: standard\n'
    + '  - name: Bloqueada\n    url: https://bloqueado.example/x\n    tier: standard\n'
    + 'pending:\n'
    + '  - name: Norma 4242\n    url: https://revive.example/4242\n    why: r\n    since: 2026-01-01\n'
    + '  - name: Norma 7777\n    url: https://corta.example/7777\n    why: r\n    since: 2026-01-01\n'
    + '  - name: Norma 8888\n    url: https://cromo.example/8888\n    why: r\n    since: 2026-01-01\n')
  fs.writeFileSync(path.join(role, 'references', 'metodo.md'), '[m](https://muerta.example/x)\n')
  fs.writeFileSync(path.join(role, 'SKILL.md'), 'ver https://otra-sana.example/x\n')
  fs.writeFileSync(path.join(role, 'evaluations', 'cases', 'uno.md'), 'https://inventado.example/x\n')

  // Las clases que la medición del catálogo separó: un dominio que bloquea a un bot y no a un navegador,
  // una página que se movió, un 202 —«vuelve más tarde»— y una cáscara que responde 200 con casi nada. El
  // cuerpo va antes del código porque así lo pide `curl -w`.
  const fake = '#!/usr/bin/env bash\n'
    + 'todo="$*"\n'
    + 'for arg in "$@"; do url="$arg"; done\n'
    + `const='${'palabra '.repeat(80)}'\n`
    + 'case "$url" in\n'
    + '  *bloqueado*)\n'
    + '    case "$todo" in\n'
    + "      *Mozilla*) printf '%s\\n200' \"$const\" ;;\n"
    + "      *) printf 'sin acceso\\n403' ;;\n"
    + '    esac ;;\n'
    + "  *muerta*) printf 'no está\\n404' ;;\n"
    + `  *revive*) printf '%s\\n200' "Norma 4242 $const" ;;\n`
    + `  *cromo*) printf '%s\\n200' "$const" ;;\n`
    + "  *corta*) printf 'Norma 7777\\n200' ;;\n"
    + "  *eur-lex*) printf '\\n202' ;;\n"
    + "  *cascara*) printf '<html><title>x</title></html>\\n200' ;;\n"
    + "  *inventado*) printf 'ESTA URL NO DEBIO PEDIRSE\\n200' ;;\n"
    + '  *) printf \'%s\\n200\' "$const" ;;\n'
    + 'esac\n'
  // Cada clase de respuesta de una fuente —caída, cáscara, 202, lenta— sin salir a internet.
  fakeCommand(dir, 'curl', fake)

  // El paso resuelve el directorio del cargo con `agents list`; se lo deja resolver y después se apunta
  // al falso, así el camino real sigue ejercitándose y las URLs son las de la prueba.
  const withRole = (text) => text.replace('[ -n "$dir" ] || exit 0',
    `[ -n "$dir" ] || exit 0\n          dir=${JSON.stringify(role)}`)
  const summary = path.join(dir, 'summary.txt')
  const execute = (text) => {
    fs.writeFileSync(summary, '')
    return spawnSync('bash', ['-c', withRole(text)], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, OPS: 'engine/cli/ops.js',
        AGENT: 'cloud-architect', GITHUB_STEP_SUMMARY: summary },
    })
  }

  const output = execute(step)
  assert.equal(output.status, 0, `avisa y no falla la corrida: ${output.stderr}`)
  const written = fs.readFileSync(summary, 'utf8')
  assert.match(written, /\| URLs declaradas \| 4 \|/, 'cuenta sources.yaml, references/ y SKILL.md')
  assert.match(written, /\| necesitaron un segundo intento \| 1 \|/,
    'y dice cuántas sólo respondieron al reintento, aunque hayan terminado sanas')
  assert.match(written, /\| sin contenido legible \| 1 \|/, 'la bloqueada no cuenta: el reintento la abrió')
  assert.match(written, /muerta\.example.*→ 404 · references\/metodo\.md/,
    'nombrando cuál, con qué código y en qué archivo está escrita')
  assert.match(output.stdout, /^::warning title=/m, 'sale como anotación, no como una línea de log')

  // Un caso adversarial necesita una URL que no resuelva, así que comprobarla mide el fixture. Es una
  // aserción de ausencia porque `evaluations/` no aparece en ninguna salida cuando se lo saltea bien.
  assert.equal(/inventado\.example/.test(written + output.stdout), false,
    'las URLs que un caso inventa no se comprueban')

  // Una pendiente se reporta **sólo** cuando vuelve a servir el documento, no cuando el host contesta:
  // las tres responden y una sola lo trae. `cromo` es el caso que la primera versión daba por bueno
  // —cientos de palabras de navegación sin la marca del documento, que fue lo que pasó de verdad con la
  // ficha de IEEE 1028— y `cascara` el que ni llega al umbral. Las dos son aserciones de ausencia: un
  // aviso de más acá es el que enseña a ignorar el resto.
  assert.match(written, /\| pendientes que ya responden \| 1 \|/, 'una sola vuelve a servir')
  assert.match(written, /revive\.example\/4242.*ya se puede declarar/, 'y dice cuál y qué hacer')
  assert.equal(/corta\.example\/7777/.test(written), false,
    'la que trae su marca y nada más no llega al umbral, y no se anuncia')
  assert.equal(/cromo\.example\/8888/.test(written), false,
    'ni la que responde con el armazón del sitio y no con el documento')

  // Las dos clases que un chequeo por código solo daría por buenas.
  for (const [host, expected, because] of [
    ['eur-lex.europa.eu', /202\(sin-contenido\)/, 'un 202 es «vuelve más tarde», no contenido'],
    ['cascara.example', /200\(\d+-palabras\)/, 'y un 200 con una cáscara tampoco sirve'],
  ]) {
    writeSources(`version: 1\nsources:\n  - name: F\n    url: https://${host}/x\n    tier: standard\n`)
    const runResult = execute(step)
    assert.equal(runResult.status, 0, runResult.stderr)
    assert.match(fs.readFileSync(summary, 'utf8'), expected, because)
  }

  // Sin ninguna rota no hay nada que anunciar: un aviso que sale siempre se termina ignorando.
  writeSources('version: 1\nsources:\n  - name: F\n    url: https://sana.example/x\n    tier: standard\n')
  fs.writeFileSync(path.join(role, 'references', 'metodo.md'), '[m](https://otra-sana.example/y)\n')
  const clean = execute(step)
  assert.equal(clean.status, 0)
  assert.equal(/sin contenido legible/.test(fs.readFileSync(summary, 'utf8')), false)
  assert.equal(/::warning/.test(clean.stdout), false, 'y no se avisa de una falta que no existe')
})

// El borrado es manual y por qué lo dice `.github/scripts/prune-merged-branches.sh`. Esto avisa si vuelve
// un workflow que lo haga en cada cierre.
test('ningún workflow borra ramas: eso se hace a mano, una vez por tanda', () => {
  const dir = path.resolve(__dirname, '..', '..', '.github', 'workflows')
  for (const name of fs.readdirSync(dir)) {
    const source = fs.readFileSync(path.join(dir, name), 'utf8')
    assert.doesNotMatch(source, /--method DELETE .*git\/refs\/heads/, `${name} no borra ramas`)
    assert.doesNotMatch(source, /types:\s*\[closed\]/, `${name} no corre en cada cierre de PR`)
  }
})

// El script se corre tal cual con un `gh` falso que sólo anota lo que le piden borrar: ninguna prueba toca
// un remoto, y lo que se mide es qué decide borrar.
test('el barrido borra las ramas ya mergeadas, y sólo ésas', () => {
  const dir = tempRoot('cauce-prune-')
  const bin = path.join(dir, 'bin')
  const deletedList = path.join(dir, 'borradas')
  fs.mkdirSync(bin)
  // Cinco ramas: mergeada y quieta, mergeada y movida después, con el PR abierto, una fuera de
  // `automation/` que el prefijo de la consulta no traería pero el script tiene que ignorar igual, y una
  // mergeada que otro borró entre listar y borrar —pasó en la primera corrida real y cortaba el resto—.
  fakeCommand(bin, 'gh', `#!/usr/bin/env bash
case "$*" in
  *matching-refs*) printf '%s\\n' 'refs/heads/automation/ganada eee' 'refs/heads/automation/quieta aaa' \\
    'refs/heads/automation/movida bbb' 'refs/heads/automation/abierta ccc' 'refs/heads/fix/otra ddd' ;;
  *"--head automation/ganada"*) echo eee ;;
  *"--method DELETE"*"automation/ganada") echo 'Reference does not exist' >&2; exit 1 ;;
  *"git/ref/heads/automation/ganada") exit 1 ;;
  *"--head automation/quieta"*) echo aaa ;;
  *"--head automation/movida"*) echo zzz ;;
  *"--head automation/abierta"*) echo '' ;;
  *"--head fix/otra"*) echo ddd ;;
  *"--method DELETE"*) echo "\${@: -1}" >> '${deletedList}' ;;
  *) echo "gh inesperado: $*" >&2; exit 1 ;;
esac
`)
  const script = path.resolve(__dirname, '..', '..', '.github', 'scripts', 'prune-merged-branches.sh')
  const result = spawnSync('bash', [script], {
    encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r' },
  })
  assert.equal(result.status, 0, result.stderr)
  const deleted = fs.existsSync(deletedList) ? fs.readFileSync(deletedList, 'utf8').trim().split('\n') : []
  assert.deepEqual(deleted, ['repos/o/r/git/refs/heads/automation/quieta'], 'sólo la mergeada que no se movió')
  assert.match(result.stdout, /automation\/movida cambió después de su merge/, 'y la movida se dice, no se borra')
  assert.doesNotMatch(result.stdout, /abierta/, 'y una con el PR abierto no es noticia: no se mergeó')
  assert.match(result.stdout, /automation\/ganada ya no estaba/, 'y la que otro borró antes no corta el barrido')
})
