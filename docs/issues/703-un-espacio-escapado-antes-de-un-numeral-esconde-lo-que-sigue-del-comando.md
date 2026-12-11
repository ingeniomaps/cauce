---
caso: 703
titulo: un espacio escapado antes de un numeral esconde lo que sigue del comando
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 703 — Un espacio escapado antes de un `#` esconde lo que sigue del comando

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: un guard deja pasar algo, pero sólo con una forma armada. Con la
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

No se ven afectados los que leen el texto por otro camino: el guard de push (`withoutComment`, `engine/hooks/push.js:114-118`)
frena `git status a\ #b; git push origin tasks` sin `allowPush`; la escritura de una credencial (`echo k > .npmrc`), la
escritura de `ops.config.json`, la lectura de `.env`, `git reset --hard` y `rm -rf /` o `~` frenan igual con la forma delante.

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
- 704: otra diferencia entre lo que `tree-publish` lee y lo que lee el guard de push.
