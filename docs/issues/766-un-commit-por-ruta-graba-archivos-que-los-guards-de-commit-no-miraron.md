---
caso: 766
titulo: un commit por ruta graba archivos que los guards de commit no miraron
estado: resuelto
resuelto-en: 0.128.0
prioridad: alta
version-detectada: 0.127.0
---

# 766 — Un commit por ruta graba archivos que los guards de commit no miraron

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **alta**: `git commit -- <ruta>` es una forma corriente, y con ella un
commit entra sin que corra ninguna prueba y sin la aprobación que pide la gobernanza. No hace falta esconder nada.

## Resumen

Con rutas, `git commit` graba lo que esas rutas tienen **en disco** e ignora el resto del índice. Los guards que juzgan
un commit leen el índice entero e ignoran las rutas del comando. De ahí salen tres daños:

- **No se mira nada** si lo nombrado no estaba stageado: `verify`, `governance` y `dependencies` pasan en silencio.
- **Se mira otra versión** si en disco hay algo distinto de lo stageado: `verify` prueba una y git graba la otra.
- **Se mira lo ajeno** si hay otra cosa stageada: un commit de documentación paga la suite por el código de otra sesión,
  y puede frenar por un rojo que no lleva.

## Reproducción

Desde la raíz de un checkout de Cauce, con esto guardado como `repro.js`: `node repro.js .`

```js
// node repro766.js <raíz del motor>
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { spawnSync } = require('node:child_process')
const engine = path.join(process.argv[2], 'engine/hooks/run.js')
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'repro-766-'))
const runs = path.join(repo, '.git', 'runs')
const git = (...a) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a],
  { encoding: 'utf8' })
const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
  fs.writeFileSync(path.join(repo, file), `${text}\n`) }
const pkg = (extra) => JSON.stringify({ name: 'b', scripts: { test: `cat a.js >> ${runs}` }, ...extra })
git('init', '-q')
put('ops.config.json', JSON.stringify({ version: 1, name: 't', workspaceRoots: [{ name: 'b', path: '.' }] }))
put('package.json', pkg()); put('package-lock.json', '{}'); put('a.js', 'v1'); put('d.md', 'd1')
put('planning/rules/project/x.md', 'r1')
git('add', 'ops.config.json', 'package.json', 'package-lock.json', 'a.js', 'd.md', 'planning'); git('commit', '-qm', 'init')
const base = git('rev-parse', 'HEAD').stdout.trim()
function probe(label, guard, args) {
  fs.writeFileSync(runs, '')
  const env = { ...process.env, CLAUDE_PROJECT_DIR: repo, OPS_ROOT: repo, CAUCE_VERIFY_LOCK: path.join(repo, '.git/lk') }
  const done = spawnSync('node', [engine, guard], { env, encoding: 'utf8', input: JSON.stringify({ session_id: 's',
    agent_id: 'sub', cwd: repo, tool_name: 'Bash', tool_input: { command: ['git commit -m x', ...args].join(' ') } }) })
  const measured = fs.readFileSync(runs, 'utf8').trim() || 'nada'
  git('commit', '-qm', 'x', ...args)
  const wrote = git('diff', '--name-only', base, 'HEAD').stdout.trim() || 'nada'
  console.log(`${label}: ${guard} rc=${done.status}${guard === 'verify' ? ` midió=${measured}` : ''}`
    + ` | git grabó ${wrote}, a.js=${git('show', 'HEAD:a.js').stdout.trim()}`)
  git('reset', '-q', '--hard', base)
}
put('a.js', 'v2'); probe('1 sin stagear', 'verify', ['--', 'a.js'])
put('a.js', 'v2'); git('add', 'a.js'); put('a.js', 'v3'); probe('2 otra versión stageada', 'verify', ['--', 'a.js'])
put('a.js', 'v2'); put('d.md', 'd2'); git('add', 'a.js', 'd.md'); probe('3 código ajeno stageado', 'verify', ['--', 'd.md'])
put('a.js', 'v2'); git('add', 'a.js'); probe('4 control, sin rutas', 'verify', [])
put('planning/rules/project/x.md', 'r2'); probe('5 regla sin stagear', 'governance', ['--', 'planning/rules/project/x.md'])
put('planning/rules/project/x.md', 'r2'); git('add', 'planning'); probe('6 control, sin rutas', 'governance', [])
put('package.json', pkg({ dependencies: { z: '1' } })); probe('7 manifiesto sin stagear', 'dependencies', ['--', 'package.json'])
put('package.json', pkg({ dependencies: { z: '1' } })); git('add', 'package.json'); probe('8 control, sin rutas', 'dependencies', [])
fs.rmSync(repo, { recursive: true, force: true })
```

## Síntoma

Corrido el 2026-12-22 sobre `8638f09f`, con git 2.53.0. Los guards que lee son los de 0.127.0:

```
1 sin stagear: verify rc=0 midió=nada | git grabó a.js, a.js=v2
2 otra versión stageada: verify rc=0 midió=v2 | git grabó a.js, a.js=v3
3 código ajeno stageado: verify rc=0 midió=v2 | git grabó d.md, a.js=v1
4 control, sin rutas: verify rc=0 midió=v2 | git grabó a.js, a.js=v2
5 regla sin stagear: governance rc=0 | git grabó planning/rules/project/x.md, a.js=v1
6 control, sin rutas: governance rc=2 | git grabó planning/.verify-log
planning/rules/project/x.md, a.js=v1
7 manifiesto sin stagear: dependencies rc=0 | git grabó package.json, a.js=v1
8 control, sin rutas: dependencies rc=2 | git grabó package.json, a.js=v1
```

Repetido al revisar el caso, el mismo día, sobre la rama de 0.128.0 (`925468b7`): la misma salida, línea por línea.

`comments` también, medido al revisar con `comments: {}` y un comentario nuevo en `a.js`: `git commit -m x -- a.js` sin
stagear da exit 0 y no lista nada, y el control con `a.js` stageado y sin ruta frena (exit 2) con el listado.

El 5 y el 7 graban lo mismo que el 6 y el 8, que frenan. El script commitea siempre después de preguntar, para mostrar
qué habría grabado git; el `.verify-log` del 6 lo dejaron las corridas de `verify` anteriores.

## Causa raíz

`engine/hooks/input.js:288`, `stagedForCommit`: devuelve `stagedFiles(dir)` (`:295`), que es
`git diff --cached --name-only` (`:257`) sobre todo el índice. El comando sólo se mira para saber de qué repositorio es
y si trae un `git add`. La usan los cuatro guards: `verify.js:256`, `governance.js:55`, `dependencies.js:64` y
`comments.js:189`.

La lista no es lo único que sale del índice. También el contenido: `commitTree` materializa el índice con
`checkout-index` (`verify.js:112`), `lockUnaffected` compara contra `git show :archivo` (`dependencies.js:39`) y
`comments` lee `diff --cached` (`comments.js:111` y `:192`). Corregir sólo la lista cierra el daño 1 y el 3, y deja el 2.

`git commit -a`, que tiene el mismo problema, ya lo frena `git-add`: medido, `-a -m x`, `-am x` y `--all -m x` dan exit
2. Con rutas no frena nada: `git commit -m x a.js`, `-o -m x a.js` e `-i -m x -- a.js` dan exit 0. Ningún otro guard
de commit lee el índice: `tree-publish`, `live-commit` y `ai-signature` miran el comando.

## Fix propuesto

Que los cuatro guards lean **el índice que el commit va a grabar**, y no el del repositorio:

1. Si el comando trae rutas, se arma un índice aparte: `GIT_INDEX_FILE=<temporal>`, `git read-tree HEAD` y
   `git add -- <rutas>`. Los globs los resuelve git, no el guard.
2. `stagedForCommit` devuelve la lista de ese índice y por dónde leerlo. Los cuatro guards pasan esa lectura a cada git
   que hoy usa el índice real, incluido el `write-tree` que sella el árbol.
3. Lo que no se pueda leer con certeza frena y pide stagear y commitear sin rutas: una ruta con una expansión del shell,
   `--pathspec-from-file`, `-p`, `--interactive`, `-i` (que suma las rutas a lo stageado), y un `commit` con rutas en
   medio de un merge.

Probado a mano en un repositorio desechable, con `a.js` en v2 stageado y v3 en disco, `d.md` stageado aparte y el glob
`'*.js'`: el índice aparte da `a.js` en v3, que es lo que git grabó después, y el índice real queda con el mismo hash.

Dos bordes, medidos con git 2.53.0 al revisar:

- **Una ruta que git no conoce**: `git commit -m x -- n.js` con `n.js` sin trackear falla («no concordó con ningún archivo
  conocido por git»). `git add` en el índice aparte sí lo sumaría, y el guard juzgaría un archivo que no entra. Se suma
  sólo lo que HEAD o el índice ya conocen, y lo demás se deja a git, que frena solo.
- **`--amend` con ruta** parte de HEAD y no de su padre: el commit corregido conserva lo que HEAD ya cambiaba, más la ruta.
  `read-tree HEAD` es la base correcta también ahí, y la lista contra HEAD mira lo mismo que hoy sin rutas.

La alternativa es frenar todo commit por ruta. Es más simple, pero saca la única forma de commitear lo propio cuando dos
sesiones comparten el checkout, así que no la recomiendo.

## Tradeoffs

- **Frena commits que hoy pasan.** Es lo que se busca, y va al CHANGELOG: quien commitea reglas por ruta va a ver el
  bloqueo de gobernanza por primera vez.
- **El guard tiene que separar rutas de opciones** en el texto del comando: `git commit -m x a.js` no lleva `--`. Leer de
  más frena; leer de menos deja el hueco. Se mide contra el motor anterior sobre comandos reales, como pide `AGENTS.md`.
- **`git add` en el índice aparte escribe objetos** en `.git/objects`. No cambian el índice ni el árbol, y git los junta
  después. No se midió con archivos grandes ni con filtros como LFS.
- **`verify` pasa a materializar una copia** en casos en los que hoy corre en el árbol: con código ajeno sin commitear, el
  árbol ya no es lo que se graba. Hoy esa decisión sale de `git status`, y hay que rehacerla contra el índice aparte.
- **Lugar:** `verify.js` tiene 487 líneas e `input.js` 461, con tope de 500. Lo nuevo va en un módulo propio.
- **No está medido** si los hooks de los otros runners cambian algo: los cuatro guards son los mismos para todos.

Las pruebas que lo cuidan son los casos 1, 2, 3, 5 y 7 de la reproducción, más uno de `comments`. La mutación: devolver
`stagedFiles(dir)` del índice real pone rojos los cinco.

## Contexto de descubrimiento

Dos sesiones trabajaban en el mismo checkout de este repositorio. Una commiteó por ruta para no llevarse lo stageado de la
otra, y sus dos commits de documentación tardaron minutos corriendo la suite sobre código ajeno. Al buscar por qué apareció
lo contrario, que es más grave: sin nada stageado, el mismo comando no prueba nada.

## Relacionados

- 035 — el guard leía el índice antes de que el comando lo llenara. Misma función; cerró `add && commit`.
- 040 — `verify` corría sobre el árbol y el commit graba el índice. Acá el commit no graba el índice.
- 181 y 334 — `dependencies` y `governance` sobre el índice.
- 767 — cuándo corre cada comprobación en este repositorio. Es otra decisión, pero su gate lee el mismo índice: se
  construye después de éste y usa su índice aparte, o hereda los tres daños.

## Cierre

Se hizo lo que pedía el caso, con dos diferencias sobre el «Fix propuesto», y un defecto previo de `verify` que la
prueba nueva encontró y se arregló acá.

Recorrido del caso:

- **Fix 1, el índice aparte:** hecho en `engine/hooks/commit-index.js` (`build`). `GIT_INDEX_FILE` en un temporal,
  `read-tree HEAD` (o vacío sin `HEAD`), y las rutas se suman con `update-index` y no con `git add`: `git add` sumaba un
  archivo que git no conoce, que es el primer borde. Los globs los resuelve git (`ls-files` sobre el índice real y el de
  `HEAD`).
- **Fix 2, la lista y por dónde leerla:** hecho. `stagedForCommit` (`engine/hooks/input.js`) devuelve `staged` de ese
  índice e `index`, el entorno. `verify`, `dependencies` y `comments` lo pasan a cada git que lee el índice:
  `hiddenDelta`, `commitTree`, `usesSqlc`, `declaresOpenApi`, `changedOpenApiSpec` y `treeOf` —el `write-tree` que
  sella el árbol— en `verify.js`; `ls-files` y `lockUnaffected` en `dependencies.js`; `diff --cached` y `show` en
  `comments.js`. `governance` usa sólo la lista.
- **Fix 3, lo que no se puede leer con certeza frena:** hecho para una ruta que expande el shell (`$`, comillas
  invertidas, `~`, llaves y, desde la revisión, un glob sin comillas), `--pathspec-from-file`, `-p`, `--interactive`,
  una opción que el guard no conoce, el commit con rutas dentro de una cadena que corre un shell, y más de un commit en
  el comando con uno que trae rutas. **Dos diferencias:** `-i` no frena, se lee —el índice aparte parte del real y le
  suma las rutas, con prueba—; y el commit con rutas en medio de un merge no frena porque git lo rechaza solo («no se
  puede realizar un commit parcial durante una fusión», medido por la revisión con git 2.53.0).
- **Borde, una ruta que git no conoce:** hecho. Se suma sólo lo que `HEAD` o el índice conocen; la prueba comprueba que
  la lista queda vacía y que git rechaza el commit.
- **Borde, `--amend` con ruta:** hecho; la prueba compara el árbol con el que git graba.
- **Alternativa, frenar todo commit por ruta:** no se tomó, por la razón del caso.
- **Tradeoff, frena commits que hoy pasan:** va en el CHANGELOG de 0.128.0, con lo que frena y la salida.
- **Tradeoff, separar rutas de opciones, medido contra el motor anterior:** hecho sobre 2246 commits reales de las
  transcripciones de esta máquina, en proceso: 2223 sin rutas se leen igual que antes, 18 traen rutas legibles y 5
  frenan, todos por una expansión del shell (`$(cat …)`, `$D/…`, `"$@"`). El motor anterior no tenía este freno: los
  5 pasaban sin que nadie mirara lo que grababan.
  Repetido después de los arreglos de la revisión: igual.
- **Tradeoff, `update-index` escribe objetos en `.git/objects`:** medido con un archivo de 300 MB, en «Probado»; LFS
  va en «Sin probar».
- **Tradeoff, `verify` materializa una copia con rutas:** hecho; `commitTree` decide con el índice del commit.
- **Tradeoff, lugar:** módulo propio. `verify.js` quedó en 491 líneas e `input.js` en 469.
- **Tradeoff, los hooks de los otros runners:** los cuatro guards son el mismo código para todos y entran por el mismo
  `run.js`; no se corrió un runner que no fuera Claude Code. Va en «Sin probar».
- **Las pruebas que lo cuidan:** `test/hooks/commit-index.test.js`, siete pruebas: el árbol igual al de git en 16 formas,
  la ruta desconocida, lo ilegible, los tres guards que frenan lo que antes pasaba, `verify` sobre lo que se graba, los
  generados por el índice del commit, y el lockfile y la marca que sólo están en el índice del repositorio.
- **Lo que no se preveía:**
  - **`verify` corría sobre el árbol cuando el único cambio era uno sin stagear.** `run` recorta la salida, y la
    primera línea de `git status` perdía el espacio que dice «sólo en disco»: el cambio se leía stageado, no había
    delta y el gate corría sobre el árbol con el cambio adentro. Pasaba antes de este caso. Se arregló en `commitTree`
    con su prueba, roja con el código anterior (medía `v9`, lo de disco) y verde después (`v2`, lo que se graba).
  - Un mensaje de varias líneas se partía en rutas; un commit escrito como dato para otro programa (`node -e`, `echo`)
    frenaba. Los dos salieron de medir el corpus y se arreglaron antes de la revisión.
  - De la revisión: `(git commit … a.js)` leía la ruta `a.js)`; una redirección en medio cortaba la lectura; un glob sin
    comillas lo expande el shell; faltaban `--allow-empty` y `--allow-empty-message`; y el mensaje de dos commits decía
    «con rutas» cuando sólo uno las traía. Arreglados, con caso en la prueba.
  - Queda sin arreglo, y ya pasaba: `echo a.js | xargs git commit -m x --`. Las rutas no están en el comando; no tiene
    solución leyéndolo, y va en «Sin probar».
- **Relacionados, 767:** su gate lee el mismo índice: `.claude/hooks/tests.js` toma `index` de `stagedForCommit`.

**Probado:**

- **Línea de base:** la reproducción del caso, guardada antes de tocar nada; después del arreglo cambian los casos 1, 2,
  3, 5 y 7, y los controles quedan igual. La prueba nueva, en una copia con `input.js`, `verify.js`, `dependencies.js` y
  `comments.js` de `HEAD`: 4 de 5 en rojo (la de la ruta desconocida ya pasaba). Repetido en el contraste con la
  prueba final y también `git-globals.js` de `HEAD`: 5 de 6 (la de los generados se suma).
- **Banco real** (en `/var/tmp/cauce-bench-766`, desechable), con los guards instalados por el shim en dos instancias, una con 0.127.0 de npm y otra con el paquete
  de `npm pack` del árbol: con 0.127.0 todo sale con exit 0; con el nuevo, el commit por ruta de reglas sin stagear y el
  del lockfile salen con exit 2 (gobernanza protegida; lockfile), `-- $F` con exit 2 («no se puede saber»), y sin rutas
  ni nada stageado los dos dan exit 0.
- **Mutaciones**, con respaldo y `diff`, en copias hechas con `ops copy` que corrían en verde: 20 antes de la revisión y
  8 después (paréntesis, redirección, glob, `allow-empty`, dos commits, OpenAPI y sqlc con el índice real, la salida
  recortada). Las 28 en rojo; dos más, quitar el `index` en `hiddenDelta` y en el `ls-files` de `dependencies`,
  sobrevivían, y se saldan abajo. La que declara el caso, devolver `stagedFiles(dir)` del índice real, pone 4 de las 6
  pruebas en rojo (repetida en el contraste).
- **Revisión independiente**, con git real: el árbol que juzga el guard es igual al que graba git en unas 34 formas
  (`cd sub &&`, `git -C`, commit inicial, `-o`, exclusiones, renombres, `add -N`, submódulo, sparse-checkout); el
  entorno nuevo no llega a la suite; no quedan temporales.
- **Huecos saldados después del cierre:** las dos mutaciones que sobrevivían tienen prueba («con rutas, un lockfile o
  una marca que sólo están en el índice del repositorio no cuentan»): un lockfile stageado y borrado de disco, y un
  archivo `assume-unchanged` que no debe sacar el gate del árbol. Las dos en rojo en una copia; la de sólo `-v` en
  `hiddenDelta`, sin la de `-s`, queda en verde y es equivalente para el veredicto: el hash sale del índice del commit,
  que coincide con el disco. Sólo cambiaría el mensaje de falla, que nombraría como oculto el archivo marcado en el
  índice real. Un archivo de 300 MB trackeado y cambiado, en un banco en `/var/tmp`: el guard juzga el mismo árbol que
  graba git, tarda 5,8 s y el commit después 1,1 s, contra 6,4 s del commit solo; el guard escribe el blob que git
  reusa. Sin trackear, git rechaza el commit y el guard no lo juzga.

**Sin probar:** lo que sigue, cada uno con qué lo reabre.

- LFS: `git-lfs` no está en esta máquina. Lo reabre un repositorio con LFS que use commits por ruta.
- Los hooks de un runner que no sea Claude Code. Lo reabre el primer guard de commit que se mida en otro runner.
- Un commit que el guard frena deja escritos los blobs de sus rutas, sueltos hasta el próximo `gc`. Lo reabre un
  `.git` que crezca por eso.
- Las rutas que llegan por otro programa, `echo a.js | xargs git commit -m x --`: el guard juzga lo stageado y git
  graba `a.js`. No se resuelve leyendo el comando; lo reabre un commit que se escape así.

### Lista de cierre

1. hecho: línea de base: la reproducción guardada, la prueba nueva en rojo con el código de `HEAD`, y el banco con
   0.127.0.
2. hecho: rama `fix/cases-759-762`, la de la tanda que todavía no salió, para que entre en 0.128.0.
3. hecho: la prueba nueva se vio en rojo antes del cambio (4 de 5, y 5 de 6 con la final; la de `verify` sin stagear,
   contra el `commitTree` anterior) y está en verde.
4. hecho: 30 mutaciones en rojo en copias en verde, restauradas con `diff`; las dos que sobrevivían ya tienen prueba, y
   la de sólo `-v` es equivalente y se dice por qué.
5. hecho: el arreglo del recorte es una quita —el gate deja de correr sobre el árbol en ese caso— y su aserción de
   ausencia (no mide lo de disco) se vio en rojo con el código anterior.
6. hecho: banco real con los guards instalados y los dos motores lado a lado.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» enumera la base, el banco, el corpus, la revisión y las mutaciones.
9. hecho: el índice aparte vive en un temporal por llamada, con un solo limpiador al salir; no se comparte entre
   procesos ni toca el índice real. Los otros runners quedan en «Sin probar».
10. hecho: quién dependía del índice real: los cuatro guards, revisados uno por uno; ningún documento afirma qué índice
    se lee, y `runs.md` sigue siendo cierto.
11. hecho: una revisión independiente, con git real; sus hallazgos del 766 se arreglaron o se declararon arriba. El
    contraste corrigió números de este cierre (16 formas, 5 de 6) y pidió el caso de `--allow-empty-message` y del
    mensaje de dos commits, que se agregaron.
12. hecho: la pasada de comentarios sobre lo nuevo; la puerta de duplicados encontró uno de la prueba que repetía el de
    `commitTree`, reescrito.
13. hecho: `npm run ci` con todo stageado y las variables del job.
14. hecho: este cierre recorre los tres puntos del fix, los dos bordes, la alternativa y los seis tradeoffs.
15. hecho: lo corrido, lo que no se preveía y «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y dos entradas en el CHANGELOG.
