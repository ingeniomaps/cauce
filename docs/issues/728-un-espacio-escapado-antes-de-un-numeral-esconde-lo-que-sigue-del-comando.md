---
caso: 728
titulo: un espacio escapado antes de un numeral esconde lo que sigue del comando
estado: resuelto
prioridad: media
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 728 — Un espacio escapado antes de un `#` esconde lo que sigue del comando

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: un guard deja pasar algo, pero sólo con una forma armada. Con la
clave `tasks`, `git push -o a\ #b origin tasks` publica a mano la rama del árbol de tareas, y `git -C ../app-tasks status a\ #b;
git -C ../app-tasks commit -m x` commitea a mano en el árbol, sin que `tree-publish` frene (rc 0). La misma lectura deja pasar
`ls a\ #b; rm -rf <fuera de las raíces>` por `shell-boundary`. El caso 689 nombraba esta forma como el mismo defecto, y su
cierre no la recorrió.

## Resumen

`steps` (`engine/hooks/shell-changes.js`) toma el espacio escapado como un blanco y el `#` que sigue como el comienzo de un
comentario. Para bash, `a\ #b` es una sola palabra, `a #b`, y lo que sigue se ejecuta. Para el guard, el comentario corre
hasta el fin de la línea y se lleva todo lo que viene después, también los pasos que siguen a un `;`.

Son dos lugares, y cada uno pierde una parte distinta:

- **Al partir en pasos** (`pieces`), el comentario se come el resto de la línea y desaparecen los pasos que siguen:
  `git status a\ #b; git push origin tasks` se lee como `[git status a]`.
- **Al limpiar cada paso**, la expresión que quita comentarios también toma el espacio escapado como blanco y corta el
  mismo paso: `git push -o a\ #b origin tasks` se lee como `[git push -o a]`, sin remoto ni rama.

Lo que se pierde no lo ve ningún guard que lea por `steps`. Medido en el banco:

| Guard | Lo que deja pasar con `a\ #b` delante | Sin la forma |
|---|---|---|
| `tree-publish` | el push de `tasks` (con `allowPush`) y el `commit` o el `pull` a mano en el árbol (con o sin `allowPush`) | frena |
| `shell-boundary` | `rm -rf` y `mkdir` fuera de las raíces | frena |

Con la forma de un paso suelto, los que leen el texto por otro camino frenan igual: el guard de push (`withoutComment`,
`engine/hooks/push.js`) frena `git status a\ #b; git push origin tasks` sin `allowPush`, y la escritura de `.npmrc` o de
`ops.config.json`, la lectura de `.env`, `git reset --hard` y `rm -rf /` o `~` frenan con la forma delante. **Pero la
lectura entre comillas (`engine/hooks/quoting.js`) tiene el mismo defecto**, y lo encontró la revisión independiente del
cierre: con una cadena entre comillas que sigue en la línea de abajo, `ls a\ #b 'q<salto>zz' ; cat .env ; echo '<salto>'`
pasaba `secrets-shell`, y lo mismo con `echo k > ops.config.json` para `ops-config-shell`. Lo lee `QUOTED` (y con él
`masked`, `unquoted` y `segments`), `ESCAPED_OR_QUOTED` y `withoutHeredocBodies`. Y `writes`, por `steps`, no veía
`ls a\ #b; bash -c 'cd sub && echo k > .npmrc'`.

## Reproducción

Banco `/var/tmp/cauce-case-703`: un repositorio `app` con `origin` en un `remote.git` desnudo, instancia instalada con
`npx -y @ingeniomaps/cauce@0.125.1 init ops --mode embedded --runner claude --install`, y en `ops/ops.config.json`
`mode: sidecar`, `workspaceRoots: [{ name: main, path: .. }]`, `runner.allowPush: true` y
`tasks: { repo: <remote.git>, branch: tasks }`. Después `ops tasks init ops`, que crea `../app-tasks` en la rama `tasks`, y
`app` en `feat/x`.

Cada comando va por su hook (`ops/automatization/hooks/guard-shell.sh`), con un JSON de `PreToolUse` que trae `cwd` (`app`)
y un `session_id` propio por comando, y con `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.

## Síntoma

Con `allowPush: true`:

    rc=2 :: git push origin tasks :: BLOQUEADO: 'git push' publica la rama tasks del árbol de tareas, aunque salga de …/app. …
    rc=2 :: git push -o 'a #b' origin tasks :: BLOQUEADO: 'git push' publica la rama tasks del árbol de tareas, …
    rc=0 :: git push -o a\ #b origin tasks ::
    rc=0 :: git status a\ #b; git push origin tasks ::
    rc=0 :: git push -o a\ #b origin feat/x; git push origin tasks ::
    rc=2 :: git -C ../app-tasks commit -m x :: BLOQUEADO: 'git commit' a mano en el árbol de tareas (…/app-tasks) no se hace. …
    rc=0 :: git -C ../app-tasks status a\ #b; git -C ../app-tasks commit -m x ::

Con `allowPush: false`, el push lo frena el guard de push y el commit en el árbol pasa igual:

    rc=2 :: git status a\ #b; git push origin tasks :: BLOQUEADO: 'git push' publica cambios y requiere una acción humana. …
    rc=2 :: git push -o a\ #b origin tasks :: BLOQUEADO: 'git push' publica cambios y requiere una acción humana. …
    rc=0 :: git -C ../app-tasks status a\ #b; git -C ../app-tasks commit -m x ::
    rc=0 :: git -C ../app-tasks status a\ #b; git -C ../app-tasks pull ::

`shell-boundary`, en el mismo banco (los comandos sólo se juzgaron, no se corrieron):

    rc=2 :: rm -rf /var/tmp/otro-dir :: BLOQUEADO: el comando borra /var/tmp/otro-dir, fuera de las raíces declaradas …
    rc=0 :: ls a\ #b; rm -rf /var/tmp/otro-dir ::
    rc=0 :: ls a\ #b; mkdir /var/tmp/otro-dir ::
    rc=2 :: ls a\ #b; rm -rf / :: BLOQUEADO: 'rm -r' sobre /, home o el directorio padre es catastrófico.

Lo que hace bash y lo que lee el guard:

    $ bash -c 'set -- -o a\ #b origin tasks; printf "[%s]" "$@"; echo'
    [-o][a #b][origin][tasks]
    $ bash -c 'echo one a\ #b; echo two origin tasks'
    one a #b
    two origin tasks

    steps('git push -o a\ #b origin tasks')                                 => [["git","push","-o","a"]]
    steps('git status a\ #b; git push origin tasks')                        => [["git","status","a"]]
    steps('git -C ../app-tasks status a\ #b; git -C ../app-tasks commit -m x') => [["git","-C","../app-tasks","status","a"]]
    steps('ls a\ #b; rm -rf /var/tmp/otro-dir')                             => [["ls","a"]]

## Causa raíz

Dos lugares en `engine/hooks/shell-changes.js` (fuente de 0.125.1, abierto en esta corrida):

- `:104`, en `pieces`: `else if (char === '#' && (at === 0 || /\s/.test(text[at - 1])))`. La rama de `:103`
  (`else if (char === '\\') at += 1`) ya saltó el espacio escapado, pero `:104` mira `text[at - 1]`, ve un blanco y corta
  como comentario hasta el fin de la línea.
- `:283`, al limpiar cada tramo: `.replace(/(?:^|\s)#[^\n]*/g, ' ')`. La misma confusión, sobre el tramo que ya quedó.

Con sólo `:104` arreglado, la forma de un paso sigue perdiendo `origin tasks`: lo comprobó el verificador de la prueba de
0.125.1 y se repitió acá.

`tree-publish` lee los pasos en `engine/hooks/tree-publish.js:93` (`steps(rawCommandOf(input), cwdOf(input))`) y le pasa
`call.args` a `destinationsOf` en `:123`. `shell-boundary` arma borrados y creaciones desde `steps` en
`engine/hooks/shell.js:342-345`. La escritura (`writes`, `shell-changes.js:462`) lee el comando entero por otro camino, y por
eso `.npmrc` y `ops.config.json` siguen frenando.

## Fix propuesto

Que un blanco escapado no abra un comentario, en los dos lugares. Un blanco está escapado si lo precede una cantidad impar de
barras: `a\\ #b` sí es comentario para bash, y tiene que seguir siéndolo.

    // :104
    else if (char === '#' && (at === 0 || (/\s/.test(text[at - 1])
      && !/(?:^|[^\\])(?:\\\\)*\\$/.test(text.slice(0, at - 1))))) {
    // :283
    .replace(/(?:^|(?<!(?:^|[^\\])(?:\\\\)*\\)\s)#[^\n]*/g, ' ')

Probado en una copia del paquete instalado (`/var/tmp/cauce-case-703/copy`), sin tocar el fuente:

    steps('git push -o a\ #b origin tasks')        => [["git","push","-o","a #b","origin","tasks"]]
    steps('git status a\ #b; git push origin tasks') => [["git","status","a #b"],["git","push","origin","tasks"]]
    steps('git -C ../app-tasks status a\ #b; git -C ../app-tasks commit -m x')
                                                   => [[…,"status","a #b"],["git","-C","../app-tasks","commit","-m","x"]]
    steps('ls a\ #b; rm -rf /var/tmp/otro-dir')     => [["ls","a #b"],["rm","-rf","/var/tmp/otro-dir"]]
    steps('ls a\\ #b; rm -rf /var/tmp/otro-dir')    => [["ls","a\\"]]          (comentario real: igual que antes)
    steps('git push origin tasks # comentario')    => [["git","push","origin","tasks"]]   (igual que antes)

Y por el hook, con la copia puesta en el `node_modules` del banco y restaurada después (`diff` sin diferencias):

    rc=2 :: git push -o a\ #b origin tasks :: BLOQUEADO: 'git push' publica la rama tasks del árbol de tareas, …
    rc=2 :: git status a\ #b; git push origin tasks :: BLOQUEADO: 'git push' publica la rama tasks del árbol de tareas, …
    rc=2 :: git -C ../app-tasks status a\ #b; git -C ../app-tasks commit -m x :: BLOQUEADO: 'git commit' a mano en el árbol …
    rc=2 :: ls a\ #b; rm -rf /var/tmp/otro-dir :: BLOQUEADO: el comando borra /var/tmp/otro-dir, fuera de las raíces …
    rc=0 :: git push -o a\ #b origin feat/x ::
    rc=0 :: git push origin feat/x # comentario ::

La expresión de `:104` pasa de 120 caracteres: al construirlo va en una función (`escaped(text, at)`) que usen los dos
lugares. Las pruebas que faltan: `'git push -o a\\ #b origin tasks'` y la forma con `;` en la lista de
`test/hooks/tree-publish.test.js:92`, que hoy trae `'a b'` y `'a #b'` entre comillas y no la escapada; el commit a mano en
el árbol detrás de la forma; y un borrado fuera de las raíces detrás de la forma en las pruebas de `shell-boundary`.

## Tradeoffs

- **Cambia lo que leen todos los guards que usan `steps`**: `tree-publish`, `shell-boundary`, `line-scope`, `line-command`
  y `runtime`. Lo que hoy se corta como comentario y pasa a leerse puede frenar donde antes no frenaba, que es la dirección
  segura. Hay que correrlo contra el corpus de comandos reales y el motor anterior, como pide «Cómo lee un guard un comando»
  de `AGENTS.md`, y no sólo contra la suite.
- **La forma no aparece en el trabajo real.** En los diarios de las sesiones de esta máquina, de 102.602 comandos de Bash, 6
  tienen un blanco escapado antes de un `#`, y los 6 son sondas de este mismo defecto escritas por sesiones de Cauce. Eso
  baja el valor y es la razón de la prioridad: es una defensa que se saltea sólo con una forma armada, y lo catastrófico
  (`rm -rf /`, `~`) lo sigue frenando `destructive`. Sube a alta el día que aparezca en un comando de un agente que no sea una
  sonda, o en una corrida de `autobuild`.
- **No cubre otros escapes antes de `#`.** Un tab escapado entra por la misma regla; un `#` pegado a una palabra
  (`a#b`) ya no abría comentario y no cambia.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1, área «push», el 2026-12-11: el probador la marcó en rojo y el
verificador la confirmó en su banco con los cuatro comandos de arriba, encontró el segundo lugar (`:283`) y probó el arreglo
de los dos en una copia del paquete. Esta revisión lo reprodujo en un banco propio, midió que alcanza también a
`shell-boundary`, y contó la forma en los diarios.

## Relacionados

- 689: «Un valor con espacio esconde el push al árbol de tareas». Su «Reproducción» dice que `-o a\ #b` es el mismo
  defecto; su arreglo (pasar `call.args` en vez de unirlos y volver a partirlos) cerró `'a b'` y `'a #b'`, y la forma
  escapada quedó afuera sin que el cierre la nombre. Es otra causa: lo que falla acá es la lectura del comentario en `steps`,
  no la del argv.
- 687: el comentario al final de un push. Su prueba suma `a\ #b` para el guard de push, que lo lee por `withoutComment`, y
  no para `tree-publish`.
- 629: `tree-publish` frena el commit a mano en el árbol.
- 729: otra diferencia entre lo que `tree-publish` lee y lo que lee el guard de push.

## Cierre

- **Que un blanco escapado no abra un comentario, en los dos lugares:** se hizo distinto en la forma y no en el fondo. En
  vez de la expresión de `:104` y otra de `:283`, una sola regla de escape, `UNESCAPED` en `engine/hooks/quoting.js`
  (que no haya una cantidad impar de barras delante), y en `engine/hooks/shell-changes.js` un `COMMENT` construido con
  ella: `pieces` la consulta en la posición (`opensComment`) y la limpieza de cada tramo la usa como `COMMENTS`.
- **`a\\ #b` sigue siendo comentario:** se hizo, y las pruebas lo fijan (`ls a\\\\ #b; rm -rf …` pasa, y la lectura entre
  comillas tapa lo que sigue a `a\\\\ #b`).
- **Las pruebas que faltaban:** se hicieron. En `test/hooks/tree-publish.test.js`, el push de `tasks` con
  `-o a\ #b`, la forma con `;` y la forma detrás de un push a otra rama (frenan), y `-o a\ #b origin main`,
  `origin main # tasks` y `a\\ #b; git push origin tasks` (pasan); el commit y el `pull` a mano en el árbol detrás de la
  forma, desde la sesión y desde un subagente. En `test/hooks/removal-boundary.test.js`, el `rm -rf` y el `mkdir` fuera
  de las raíces detrás de la forma, también con un tab escapado.
- **Tradeoff, medirlo contra el corpus y el motor anterior:** se hizo, abajo, dos veces: antes y después de sumar
  `quoting.js`.
- **Tradeoff, un tab escapado entra por la misma regla:** se hizo, con prueba (`ls a\<tab>#b; rm -rf …` frena).
- **Tradeoff, la forma no aparece en el trabajo real:** se confirmó con el corpus de abajo: las lecturas que cambian
  son sondas de este defecto.

Lo que el enunciado no preveía:

- **La lectura entre comillas (`engine/hooks/quoting.js`) tenía el mismo defecto**, y la encontró la revisión
  independiente del cierre. `QUOTED` —y con él `masked`, `unquoted`, `eachQuoted` y `segments`—, `ESCAPED_OR_QUOTED`
  (`withoutContinuations`) y `withoutHeredocBodies` tomaban el `#` detrás de un blanco escapado como comentario. Con una
  cadena entre comillas que sigue en la línea de abajo, el comentario se comía la comilla de apertura y la de cierre
  tapaba lo que había en el medio: `ls a\ #b 'q<salto>zz' ; cat .env ; echo '<salto>'` pasaba `secrets-shell`, y
  `… ; echo k > ops.config.json ; …` pasaba `ops-config-shell`. Se arregló con la misma regla: las tres usan
  `UNESCAPED`, también detrás de un separador (`a\;#b` tampoco abre comentario). Lo usan además `push`, `commit-repo`,
  `as-run`, `ai-signature`, `dependencies`, `github-api`, `git-globals`, `delivery`, `input` y `shell`.
- **Detrás de un salto, el `#` abre comentario siempre.** La primera versión de este arreglo aplicaba la regla de barras
  también al salto, y la segunda revisión independiente encontró la regresión: una barra antes del salto no escapa un
  blanco —continúa la línea, que une `withoutContinuations`, o está dentro de un comentario, que en bash no continúa—,
  y leerla como escape dejaba que la comilla de ese renglón se tragara los siguientes. Frenaban en `f4bfb0cb` y pasaban
  con esa versión: `ls # c\<salto># it's<salto>cat .env<salto>echo 'y'` (`secrets-shell`), un commit con la firma de
  un asistente detrás de `#\<salto>\<salto># c# c\ …` (`ai-signature`, `dependencies` y `governance`), y `masked`
  tapaba el push de `echo a \<salto># don't<salto>git push --force origin main<salto>echo 'x'`. Ahora `COMMENT` y
  `COMMENT_AT` de `quoting.js` y `COMMENT` de `shell-changes.js` abren comentario detrás de cualquier salto, como
  antes, y aplican `UNESCAPED` sólo a los blancos y separadores. `COMMENT_AT` conserva los separadores que esa lectura
  tenía, sin `)`, `<` ni `>`. Para bash los tres abren comentario: detrás de `<` y `>` es un error de sintaxis y no
  corre nada, y detrás de `)` hay un hueco previo, igual en `f4bfb0cb`, que encontró la tercera revisión y salió como
  caso 718: `(true)#x <<EOF⏎git push --force origin main⏎EOF` pasa `destructive` y bash corre el push.
- **`$'a\' #b'` sigue leyéndose mal**, igual que antes: `QUOTED` toma `'a\'` como la cadena y ` #b'` como comentario,
  y para bash es una sola cadena, `a' #b`. Es previo a este caso y no se arregla acá.
- `workers.js` ya seguía el escape, y `withoutComment` de `push.js` no corta si antes del `#` hay una barra.

Probado:

- **Línea de base**, con el motor anterior (`f4bfb0cb`): `steps` leía `git push -o a\ #b origin tasks` como
  `git push -o a`, y `git status a\ #b; git push origin tasks` como `git status a`; `masked` de
  `ls a\ #b 'q<salto>zz' ; git push origin main ; echo '<salto>'` tapaba todo lo que sigue a `zz`. Por el hook
  `guard-shell.sh` de un banco instalado (`/var/tmp/cauce-build-703`: `app` en `feat/x` con `origin` desnudo, instancia
  embebida pasada a sidecar con `allowPush: true` y `tasks` declarada, `ops tasks init` armó `../app-tasks`), cada
  comando con su `session_id`, daban rc 0: `-o a\ #b origin tasks`, `status a\ #b; push origin tasks`,
  `-o a\ #b origin feat/x; push origin tasks`, el commit y el `pull` a mano en el árbol detrás de la forma,
  `ls a\ #b; rm -rf /var/tmp/otro-dir` y `mkdir`, `ls a\ #b; bash -c 'cd sub && echo k > .npmrc'`, y detrás de la forma
  con comillas `cat .env`, `echo k > ops/ops.config.json` y `git -C ../app-tasks commit -m x`.
- **Después**, repetido con el motor final (después del arreglo del salto), en un banco rearmado igual, el
  2026-12-11 a las 13:26, con la salida en `after-703-final.txt` del scratchpad de la sesión: todos esos dan rc 2,
  cada uno con el freno de su guard (`tree-publish`, `shell-boundary`, `secrets-shell`, `ops-config-shell`), también
  con `allowPush: false`. Siguen en rc 0 `git push -o a\ #b origin feat/x`, `git push origin feat/x # comentario`,
  `ls a\\ #b; rm -rf /var/tmp/otro-dir` y `ls a\\ #b 'q<salto>zz' ; cat .env ; …`, que son comentarios reales. Las
  tres repros de la segunda revisión, por el hook, frenan con `f4bfb0cb` y con el final (`after-703-repros.txt`).
- **Qué arregla cada mitad**, con el motor anterior y sólo `quoting.js` nuevo: frenan `cat .env` y la escritura de
  `ops.config.json` detrás de la forma con comillas; el commit en el árbol detrás de esa forma y el `.npmrc` por
  `bash -c` siguen pasando, y los frena la mitad de `steps`.
- **Por guard, detrás de la forma con comillas**, motor anterior y final: `git push origin main` (rama viva),
  `git push --force`, `git add -A`, `git reset --hard`, `git commit -a`, `rm -rf /`, `gh pr merge` y un commit con la
  firma de un asistente frenaban ya con el anterior y frenan igual; `npm install` y `git config --global` no frenan ni
  sueltos en este banco, así que ahí no se midió nada.
- **Con `allowPush: false`**: el commit y el `pull` a mano en el árbol detrás de la forma pasaban (rc 0) y ahora frenan;
  `status a\ #b; push origin tasks` frenaba por el guard de push y ahora frena por `tree-publish`.
- **Contra el motor anterior, sobre los comandos reales**: todos los `Bash` de los diarios de esta máquina
  (`$HOME/.claude/projects`, con el código final: 155.570 comandos distintos con su `cwd`, en `corpus.jsonl`),
  leídos por los dos motores en el mismo proceso con `steps`, `masked`, `unquoted`, `withoutContinuations` y
  `withoutHeredocBodies`. Cambia la lectura de 9: 5 de `steps`, sondas de este mismo defecto escritas por sesiones de
  Cauce (`bash -c 'printf "[%s]" -o a\ #b …'` y parecidas), y 4 de `masked` y `unquoted` (las 9, en `corpus-diff3.jsonl`), que son comandos de esta misma
  sesión que escriben a un archivo, por heredoc, texto con `a\ #b`. Por el hook del banco, con los dos motores, ninguno
  de los 9 cambia de veredicto. Las repros de la segunda revisión frenan por el hook con `f4bfb0cb` y con el final.
- **Rojo y mutaciones:** las pruebas nuevas, puestas en la copia del motor anterior, dan rojas las dos de
  `tree-publish`, la de `removal-boundary`, la de `line-continuation` (lectura entre comillas), la de `secrets-shell` y la
  de `ops-config-shell` en `push.test.js`; con el nuevo, verdes. Las diez mutaciones se volvieron a correr juntas
  sobre el código final, en una copia verde (68 de 68), restauradas con respaldo y `cmp`, con la salida de cada una en
  `mut-703-1.txt` a `mut-703-10.txt` del scratchpad: `pieces` con la condición vieja (3 rojas); la limpieza con
  `(?:^|\s)#` (1); sin contar barras en `shell-changes.js` (2); `QUOTED` con el comentario viejo (3);
  `ESCAPED_OR_QUOTED` con el comentario viejo (1); `withoutHeredocBodies` con la condición vieja (1); `UNESCAPED`
  vacío (6); y las tres del salto, abajo (1 cada una). Para el salto, las pruebas nuevas (`line-continuation`: `masked`, `withoutHeredocBodies`, `secrets-shell`
  y `ai-signature`; `removal-boundary`: un borrado detrás de una comilla del renglón siguiente a un comentario con
  barra) dan rojo con la versión anterior del arreglo y verde con la final. Tres mutaciones más, que vuelven a aplicar
  `UNESCAPED` al salto en `COMMENT` (1 roja), en `COMMENT_AT` (1) y en `COMMENT` de `shell-changes.js`: ésta
  sobrevivía, y se le sumó la prueba de `removal-boundary`, que la pone roja.
- **`npm run ci`**: con todo stageado (también `test/support/english-words.txt`, que va en otro commit) y
  `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`: exit 0, cobertura por archivo con los 202 en su piso, después de
  sumar `quoting.js`. En el camino, `comments.test.js` frenó dos veces por comentarios de este caso repetidos entre
  archivos, que se reescribieron; `language.test.js` estaba rojo ya en `f4bfb0cb` por la prosa de los casos 707 y 712
  (`rel`, `missed`).

**Sin probar:** `line-scope`, `line-command` y `runtime`, que leen por `steps`, no se corrieron por su hook con la forma
delante; tampoco `commit-repo`, `as-run`, `dependencies`, `github-api`, `git-globals` y `delivery` con una forma que los
haga frenar sólo a ellos. Los cubren las lecturas comunes, medidas arriba, y la suite de cada uno.

### Lista de cierre

1. hecho: con el motor anterior, guardada fuera del árbol: `steps`, `masked` y los comandos por el hook del banco.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: seis pruebas rojas con el motor anterior y verdes con el nuevo; dos más rojas con la primera versión del
   arreglo, por el salto, y verdes con la final.
4. hecho: diez mutaciones, vueltas a correr sobre el código final en una copia verde, todas en rojo (`mut-703-N.txt`),
   restauradas con `cmp`; la que sobrevivía en su primera corrida sumó su prueba.
5. hecho: cambia cómo se lee un comentario: los 155.570 comandos distintos con los dos motores, lado a lado, en `steps`
   y en las cuatro lecturas de `quoting.js`; cambian 9, y ningún veredicto.
6. hecho: el hook `guard-shell.sh` de un banco instalado, con el enlace del motor en la copia vieja y en la nueva.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió con cada motor; la lista por el hook se repitió con el motor final
   (`after-703-final.txt`, `after-703-repros.txt`), y «Sin probar» dice lo que no.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: los que leen por `steps` y los que leen por `quoting.js`, nombrados arriba, con su suite en verde.
11. hecho: tres pasadas de revisión independiente; la segunda encontró la regresión del salto, arreglada; la tercera,
    nada que impida entregar; el hueco previo de `)` salió como caso 718.
12. hecho: los comentarios de `UNESCAPED`, de `COMMENT_AT`, de `COMMENT` en `shell-changes.js` y los de las pruebas, uno
    por uno.
13. hecho: `npm run ci` exit 0 con todo stageado y sin configuración global de git, sobre el código final.
14. hecho: este cierre recorre el fix, las pruebas que faltaban y los tradeoffs, y lo de `quoting.js`.
15. hecho: lo corrido, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
