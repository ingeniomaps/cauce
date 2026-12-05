---
caso: 588
titulo: el árbol de tareas no tiene cómo crearse ni montarse
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 588 — El árbol de tareas se arma a mano: no hay comando que lo cree ni lo monte

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la primera mitad del punto 5 de la fase 1b del plan de
equipos grandes (`docs/plans/large-teams.md`, secciones 4 y 13). Sin crear el árbol no hay nada que `ops tasks sync`
(punto 6) pueda publicar.

**Partido (R17).** Este caso traía además «`V.of` comprueba lo montado», que es un defecto de hoy y se entrega y se
prueba aparte: salió como el **603**. Acá queda crear y montar el árbol.

## Resumen

**Crear y montar el árbol no existe.** No hay ningún comando del grupo `ops tasks` (plan, sección 14). Lo que pide la
sección 4 —en sidecar, la rama huérfana `tasks` del repositorio de ops como worktree; en embebido, un repositorio
propio; en los dos, el commit inicial con su `.gitignore` y la comprobación de ramas `tasks/*` en el remoto y en el
clon— hoy se hace a mano o no se hace.

Que el motor acepte por árbol cualquier carpeta que exista es el 603.

## Medición (antes de escribir el caso)

**La tabla de la sección 4, repetida con git 2.53.0** (`git --version`), en `/var/tmp`, con un repositorio con un commit
en `main`:

```
[0]   git -C repo worktree add --orphan -b tasks ../t
[1]   git -C repo rev-parse --verify -q refs/heads/tasks          ← sin commit, la rama todavía no existe
[128] git -C repo branch work            (con work/ana creada)   :: cannot lock ref 'refs/heads/work': 'refs/heads/work/ana' existe
[0]   git -C repo branch tasks/x         (antes del primer commit en t)
[128] git -C t commit -m 'init tasks'    (con tasks/x ya creada) :: cannot lock ref 'HEAD': 'refs/heads/tasks/x' existe; no se puede crear 'refs/heads/tasks'
--- en otro repositorio, con el commit inicial hecho:
[0]   git -C t commit -qm 'init tasks'
[128] git -C repo branch tasks/y                                  :: cannot lock ref 'refs/heads/tasks/y': 'refs/heads/tasks' existe
[0]   git -C repo branch task/slug
[1]   git -C repo merge-base main tasks                           ← huérfana: sin historia común
```

La tabla sigue igual. Lo que no dice: **lo que choca es el commit inicial**. Con una `tasks/x` creada antes, el
`commit` del árbol nuevo falla con 128. Por eso la comprobación de `tasks/*` va antes de crear, y el commit va enseguida.

**Las ramas `tasks/*` en el remoto y en un clon** (remoto bare local):

```
[1]   git -C repo push origin tasks            (el remoto tiene tasks/x)  :: error: falló el empuje de algunas referencias
[0]   git -C repo ls-remote --heads origin 'tasks/*'                      :: e422f41… refs/heads/tasks/x
--- clon con origin/tasks/x de seguimiento; el remoto la borra y publica tasks:
[1]   git -C clone fetch origin   :: * [nueva rama] tasks -> origin/tasks
                                     error: algunos refs locales no pudieron ser actualizados; intenta ejecutar
                                     'git remote prune origin' para eliminar cualquier rama vieja o conflictiva
[0]   git -C clone fetch --prune origin
[0]   git -C clone worktree add ../ct tasks
--- clon con una rama local tasks/x:
[0]   git -C clone3 fetch origin
[255] git -C clone3 worktree add ../ct4 tasks :: cannot lock ref 'refs/heads/tasks': 'refs/heads/tasks/x' existe
      (no deja carpeta ni entrada en `git worktree list`)
```

Confirma la sección 4: una `origin/tasks/x` de seguimiento hace fallar el `fetch` con 1, y una `tasks/x` local hace
fallar el montaje con 255. Hay un matiz: `fetch --prune` sí resuelve la de seguimiento, si el remoto ya la borró. La
local no la resuelve nada.

**Embebido**, repositorio propio al lado del producto:

```
git init -b tasks api-tasks && git -C api-tasks add .gitignore && git -C api-tasks commit -m init   → exit 0
```

**Lo que hace el motor hoy** (HEAD de `feat/large-teams`, `56245dc6`):

- `node tools/ops.js tasks init planning` → la ayuda general, exit 2: el grupo no existe.
- `ops lines .` con el árbol montado a mano no lo lista: el filtro del 567 está.

## Reproducción

Desde la raíz del checkout de Cauce (el despacho no llega a leer la instancia, así que cualquier raíz sirve):

```
node engine/cli/ops.js tasks init planning; echo "exit=$?"
```

## Síntoma

La ayuda general, 69 líneas, y exit 2:

```
Uso:
  ops init [destino] [--name <nombre>] [--mode embedded|sidecar] [--force]
           [--runner claude|codex|gemini|antigravity] [--integration <proveedor>] [--install|--no-install]
…
exit=2
```

Y la tabla de la medición de arriba es lo que hoy hace falta saber para armarlo a mano sin chocar con una `tasks/*`.

## Causa raíz

`engine/cli/ops.js:164-233` (la ayuda) y el despacho (desde `:258`) no tienen `tasks`.

## Fix propuesto

**`ops tasks init <ops-root>`**, un solo comando que crea y monta (decisión 1), dentro del grupo ya decidido (plan, sección 14):

- Antes de escribir nada: `git ls-remote --heads <tasks.repo> 'tasks/*'` y la rama `tasks.branch`. Lo del clon se mira
  con `git for-each-ref refs/heads/tasks/ refs/remotes/*/tasks/`. Si hay una `tasks/*`, se niega y nombra cada ref.
  También se niega sin `tasks` en `ops.config.json`, con el árbol ya montado o si la carpeta destino existe.
- **Sidecar**: si `tasks.branch` no está en el remoto, `git worktree add --orphan -b <branch> <ruta>`, el `.gitignore`
  (con `people/*/scratch/`, plan, sección 5) y el commit inicial en la misma corrida. Si ya está, `fetch` y
  `git worktree add <ruta> <branch>`, que es montarlo en otra máquina. La ruta es la de la convención, o
  `tasksPath` si la persona la declaró.
- **Embebido**: lo mismo con un repositorio propio (`git init -b <branch>`, `remote add origin <tasks.repo>`, commit
  inicial), o con `git clone -b <branch>` si ya existe.
- No empuja (decisión 2): la primera publicación es la de `ops tasks sync` (punto 6).
- La firma del commit inicial sigue la configuración, como `sync` (plan, sección 14, «`sync` firma cuando la
  configuración lo pide»).

**Pruebas** (una por camino, en un banco con remoto bare local, fuera de `/tmp`):

- `ops tasks init` en sidecar: crea la huérfana con un commit cuyo único archivo es `.gitignore`. `git merge-base main
  tasks` sale con 1. Correrlo otra vez se niega.
- Con `tasks/x` en el remoto, con `origin/tasks/x` y con una `tasks/x` local: se niega nombrando la ref y no deja
  carpeta, rama ni entrada en `git worktree list`.
- Segunda máquina (un clon del remoto bare): monta la rama que ya existe, sin commit nuevo.
- Embebido: repositorio propio en `<repo>-tasks`, con su commit inicial.
- Con un `tasks.repo` que no existe: se niega y no crea la huérfana.

**Mutaciones declaradas** (R29), cada una en una copia:

- Sacar la comprobación de `tasks/*` del clon: se pone roja «con una `tasks/x` local se niega».
- Mover el commit inicial después de la comprobación del remoto, dejando la rama sin commit: se pone roja «crea la
  huérfana con un commit».
- Tratar un `ls-remote` fallido como remoto vacío: se pone roja la del `tasks.repo` que no existe.

**Sin la clave `tasks`**, `ops tasks init` se niega diciendo que el modo no está prendido, y ningún otro comando cambia de
salida: es un comando nuevo y nadie lo llama. La comparación va en la prueba: `ops context` y `ops check` sobre la misma
instancia sin la clave, antes y después del cambio, idénticos.

## Decisiones

1. **Decidido el 2026-11-27: un solo comando, `ops tasks init`, que crea si el remoto no tiene la rama y monta si la
   tiene.** El plan nombra `sync`, `move`, `repoint` y `leave`, y no dice cómo nace el árbol. Con uno solo, la persona
   hace lo mismo en la primera máquina y en la décima, y el caso «ya existe» no es un error que haya que explicar.
2. **Decidido el 2026-11-27: `init` no empuja.** Es un push (R10), y la sección 8 deja todo push del árbol en `sync`.
   Crea y commitea en local; la primera publicación es el primer `ops tasks sync`, que ya tiene la comprobación del
   remoto, la función de destino del 587 y la autorización. El costo es que hasta el primer sync otra máquina no lo puede
   montar, y en la fase 1b los dos salen juntos.

## Tradeoffs

- **Embebido con `tasks.repo` remoto:** comprobar `ls-remote` contra un remoto real pide red y credencial. El caso se
  mide con un bare local. El primer uso real puede encontrar el remoto pidiendo usuario: `init` tiene que fallar
  diciendo qué ref no pudo leer, nunca seguir como si el remoto estuviera vacío. Se comprueba con un `tasks.repo` que no
  existe: tiene que negarse y no crear la huérfana.
- **Que `init` monte no impide montar a mano**: quien lo haga en otra rama o con otro nombre lo descubre por el 603,
  que lo lee como sin montar y dice cómo montarlo con este comando.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b, 2026-11-27, midiendo en un banco de `ops init` en `/var/tmp` lo que la sección 4
afirma. Lo que medía qué hace la vista con un `tasksPath` raro pasó al 603.

## Relacionados

- 603, partido de éste: que lo montado sea el árbol. Es lo que comprueba, en cada máquina, lo que este comando monta.
- 567, la vista que resuelve dónde está el árbol; 570, el guard que abre la carpeta propia; 566, el registro; 568, 569 y
  571, sin cambio.
- 586 y 587, el punto 4: la clave `tasks` de la que `init` lee repositorio y rama, y la función de destino que usará el
  primer `sync`.
- 589, las reglas de `check` sobre el árbol, que corren sobre lo que este caso monta.
- 590, el primer `sync`, que es la primera publicación de lo que este comando crea.

## Cierre

Se hizo `ops tasks init <ops-root>` en `engine/cli/tasks.js`, cableado en `engine/cli/ops.js` (su línea en la ayuda y
el despacho) y en `engine/cli/args.js` (`tasks: []`). `local()` de `engine/planning/view.js` pasó a exportarse y se
reusa. Los dos mensajes del 603 en `view.js:91-96` nombran ahora el comando. El orden de las comprobaciones está en
`tasks.js:34-87`. Primero lee `ops.config.json`, y sin él sale con exit 2. Después se niega con exit 1, en este orden:

- sin la clave `tasks`, o sin `repo` y `branch` de texto;
- con el árbol ya montado (`V.of`) o con la carpeta destino existente;
- en sidecar, si `tasks.repo` no es un remoto de la instancia;
- si `ls-remote` falla;
- con una `tasks/*` en el remoto o en el clon;
- con una rama `tasks` local.

Recién ahí crea o monta. No empuja.

Contra el caso:

- **El comando, uno solo que crea y monta (decisión 1)**: se hizo. Crea si `ls-remote` no trae `refs/heads/<branch>` y
  monta si la trae (`tasks.js:81-83`).
- **Antes de escribir, `ls-remote` contra `tasks.repo`**: se hizo distinto. Se corre `git ls-remote --heads <url>` sin
  el patrón `'tasks/*'` y se filtra en el código, así la misma llamada dice si `tasks.branch` existe. Corre con
  `GIT_TERMINAL_PROMPT=0` y un tope de 60 s. Una URL local se resuelve contra la instancia.
- **Lo del clon, `for-each-ref`**: se hizo distinto. Se leen `refs/heads/` y `refs/remotes/` enteros y se filtran las
  que cuelgan de `<branch>/` (`tasks.js:66-71`). Sólo en sidecar: en embebido la carpeta del árbol no existe (se comprobó
  antes), así que no hay clon que mirar. El rechazo nombra cada ref, y la prueba lo afirma con
  `/hay ramas que chocan con tasks.*tasks\/x/`.
- **Se niega sin la clave, con el árbol montado o con la carpeta destino existente**: se hizo, las tres con prueba.
  - Sin la clave: `tasks-init.test.js:97`.
  - Montado: la segunda corrida de `:37`.
  - Carpeta existente (`tasks.js:50`): `:210`. Se niega con «ya existe y no es el árbol» y deja adentro lo que había.
- **Sidecar, crear**: se hizo. `worktree add --orphan -b`, el `.gitignore` con `people/*/scratch/` y el commit inicial
  `tasks: init`, en la misma corrida. Si el commit falla, se deshace con `worktree remove --force` y `branch -D`.
- **Sidecar, montar en otra máquina**: se hizo. `fetch` de `refs/heads/<b>:refs/heads/<b>` sin `+` y `worktree add`. Si
  el `worktree add` falla, se borra la rama que bajó. Se sumó un rechazo que el caso no enumeraba: una rama `tasks` local
  no se pisa (abajo).
- **La ruta, la de la convención o `tasksPath`**: se hizo por la vista. `init` usa `tree.dir` de `V.of`, y `treeDir`
  (`view.js:26-34`) lee `tasksPath` del archivo local. Las dos se prueban: la convención en todas las pruebas, y
  `tasksPath: '../arbol'` en `:210`, que crea el árbol ahí.
- **Embebido**: se hizo. Para crear: `git init -b`, `remote add origin` con la URL resuelta y el commit inicial. Si algo
  falla, se deshace sacando sólo `.git`, `.gitignore` y la carpeta, que no existía (R23). Para montar: `git clone -b`.
- **No empuja (decisión 2)**: se hizo. La prueba afirma que `ls-remote --heads origin tasks` sale vacío. El mensaje dice
  «Queda en esta máquina: Cauce todavía no lo publica.».
- **La firma del commit inicial sigue la configuración**: se hizo en el código. `git commit` va sin `-S` ni
  `--no-gpg-sign`, y sólo se sacan las variables de `git rev-parse --local-env-vars`. Con `commit.gpgsign` no se midió
  (Sin probar).
- **Prueba, sidecar crea la huérfana**: se hizo (`tasks-init.test.js:37`). Afirma:
  - sólo `.gitignore` y un commit;
  - `merge-base main tasks` sale con 1;
  - no empuja;
  - la segunda corrida se niega.
- **Prueba, `tasks/x` en el remoto, en el seguimiento y local**: se hizo (`:51`). Las tres se niegan nombrando la ref y
  no dejan carpeta, ref ni worktree.
- **Prueba, segunda máquina**: se hizo en los dos modos. En sidecar monta sin commit nuevo, con el mismo `HEAD` (`:72`).
  En embebido clona (`:128`), y eso no estaba en el caso.
- **Prueba, embebido crea un repositorio propio en `<repo>-tasks`**: se hizo (`:87`). Afirma la rama `tasks`, el
  `origin` resuelto y un commit.
- **Prueba, `tasks.repo` que no existe**: se hizo distinto, en los dos modos.
  - En embebido, con `no-esta.git` (`:97`): se niega y no crea carpeta ni rama.
  - En sidecar no se llega a `ls-remote`, porque una clave que no es un remoto de la instancia se rechaza antes
    (`:151`). Por eso el remoto ilegible se prueba con el `origin` apuntando a `caido.git` (`:185`), y no crea la huérfana.
- **Pruebas que el caso no enumeraba**, salidas de la revisión y del contraste del cierre:
  - el commit inicial que falla deja todo como estaba, en los dos modos (`:114`);
  - un subcomando desconocido o una raíz sin instancia dan exit 2 (`:143`);
  - una rama `tasks` local no se pisa, y una clave con otro repositorio se rechaza (`:151`);
  - el árbol creado se lee como montado aun con `GIT_DIR` heredado (`:174`);
  - el montaje que falla después del `fetch` no deja la rama (`:185`). Para que falle usa `chmod 0o555` sobre la
    carpeta de la segunda máquina, y como root eso no frena: ahí la prueba no ejercería lo que nombra. Hoy la suite
    corre como usuario (`whoami` → `manuel`, en el contraste);
  - `tasksPath` y la carpeta existente (`:210`).
- **Mutación 1, sin mirar las `tasks/*` del clon**: se hizo, roja. En el contraste (`blocking` sólo con `heads`) dio
  `fail 1`: cae «con una rama tasks/* en el remoto, en el seguimiento o local…».
- **Mutación 2, sin el commit inicial en sidecar**: se hizo, roja con 2 fallos. La evidencia no los nombra.
- **Mutación 3, un `ls-remote` fallido tomado por vacío**: se hizo, roja. En el contraste dio `fail 2`: caen «un remoto
  que no se puede leer…» y «en sidecar, un montaje que falla…, y un origin caído…».
- **Sin la clave**: se hizo distinto. `ops tasks init` se niega con «el modo de tareas no está prendido: falta la clave
  tasks en ops.config.json», exit 1. La comparación de `ops context` y `ops check` no quedó en una prueba: una prueba no
  puede correr el motor de antes. Se corrió en el cierre y en el contraste, en un banco sidecar sin la clave, con el
  motor de `HEAD` y el nuevo, y salen idénticos. Lo único que cambia es la ayuda general, que suma su línea
  `ops tasks init <ops-root>`. Eso es el comando mismo, no otro comando que cambie de salida (abajo).
- **Decisión 1**: se hizo (el primer punto).
- **Decisión 2**: se hizo, y el costo que nombra sigue en pie: hasta el primer `sync` otra máquina no lo puede montar.
  Las pruebas de segunda máquina empujan a mano antes de montar (`ok(first.tree, 'push', …)`).
- **Tradeoff, un remoto real pide red y credencial**: se hizo lo que el caso pide medir: el bare local y el `tasks.repo`
  que no existe, que se niega y no crea la huérfana. Contra un remoto real o uno HTTP que pide usuario no se corrió (Sin
  probar).
- **Tradeoff, montar a mano lo descubre el 603, «que dice cómo montarlo con este comando»**: se hizo, en los dos
  mensajes de `view.js:91-96`.
  - Sin la carpeta: «el árbol no está en … ; montalo ahí con ops tasks init o declará tasksPath en …».
  - Con una carpeta que no es el árbol: «… hasta montarlo, el árbol no se lee (movelo o declará otra tasksPath, y ops
    tasks init lo crea o lo monta)».
  - El segundo empezó como «(ops tasks init lo crea o lo monta)». El contraste midió que con la carpeta existente `init`
    se niega, así que el consejo mandaba a un comando que no podía cumplirlo, y se corrigió.
  - Cada mensaje tiene su aserción en `test/hooks/tree-boundary.test.js`: el primero en «sin el árbol montado no se
    abre…», vista roja contra `HEAD` en el contraste; el segundo en «lo montado que no es el árbol se lee como sin
    montar», vista roja con el texto anterior por la sesión y en el contraste.
- **Dependientes**:
  - `test/repo/ops-commands.test.js` acepta `ops tasks` porque está en `FLAGS`.
  - Los dos mensajes del 603 cambian de texto, y `tree-boundary.test.js` los afirma.
  - El paso 5 del 598 suma que el árbol montado queda sin upstream.
  - El CHANGELOG de 0.125.0 nombra el 588 en la entrada del modo de tareas.
- **Prioridad**: la primera mitad del punto 5 de la fase 1b existe. `sync` (590 y 598) tiene qué publicar.

Lo corrido:

- La prueba real, `588-real.sh` del scratchpad. Es un banco sidecar de `ops init` con remoto bare local, en
  `/var/tmp`, que corre el motor de `HEAD` (de `git archive`) y el árbol. La repitió el contraste con el mismo
  resultado, y se volvió a correr sobre el código final: la salida es de las 20:18:04 UTC, después del último cambio
  (`view.js` y `tree-boundary.test.js`, 20:16:12 UTC). Los `##` van como `==`:

```
== motor head
  Uso:
    ops init [destino] [--name <nombre>] [--mode embedded|sidecar] [--force]
             [--runner claude|codex|gemini|antigravity] [--integration <proveedor>] [--install|--no-install]
    ops scan [workspace] [--json]
== motor arbol
  ✓ árbol de tareas creado en $BANCO/arbol/acme-ops-tasks (rama tasks, con su commit inicial)
  Queda en esta máquina: Cauce todavía no lo publica.
    exit=0
  árbol: tasks, .gitignore · check: 0 líneas «no es el árbol»
```

- En el cierre, `588-cierre.sh` del scratchpad (`588-cierre.out`). Primero corre `tasks-init.test.js` contra una copia
  de `git archive HEAD`. Después compara, en un banco sidecar sin la clave, `help`, `context`, `check` y `tasks init`
  entre `HEAD` y el árbol. El `.out` es de cuando había once pruebas. El contraste lo repitió con las doce (`tests 12`,
  `pass 0`, `fail 12`), y lo demás salió igual:

```
== (a) tasks-init.test.js contra HEAD
ℹ tests 11
ℹ pass 0
ℹ fail 11
== (b) sin la clave, HEAD contra el árbol
-- tasks init (árbol):
el modo de tareas no está prendido: falta la clave tasks en ops.config.json
exit=1
-- tasks init (HEAD): 70 líneas, exit=2
context: idéntico (3 líneas, exit=0)
check: idéntico (2 líneas, exit=0)
help: distinto
>   ops tasks init <ops-root>
```

  Todas cayeron con el motor de antes, también la de «subcomando desconocido o raíz sin instancia». En esa, la primera
  mitad (exit 2) pasaría con la ayuda de `HEAD`, y la segunda no. Las 70 líneas de `HEAD` son la ayuda de 69 que pega
  el Síntoma más la de `exit`.
- `git rev-parse --local-env-vars` con git 2.53.0 da las mismas 15 variables, y en el mismo orden, que `BOUND`
  (`tasks.js:19-21`). Se corrió en este cierre y en el contraste.
- Las mutaciones se corrieron en copias de `ops copy`, que estaban en verde antes de mutar, y salieron todas rojas:
  - las tres del caso;
  - pisar la rama local, sin el freno y con `+` en el `fetch`;
  - no exigir que `tasks.repo` sea un remoto de la instancia;
  - heredar `GIT_DIR`;
  - no borrar la rama bajada cuando falla el montaje;
  - M4, del contraste: sin el freno de la carpeta existente (`tasks.js:50`), `fail 1`, cae «respeta la tasksPath…».
    Cae por el mensaje: sin el freno, `worktree add` igual se niega sobre una carpeta no vacía.

  M1 y M3 las repitió el contraste con su salida (arriba, en el recorrido). Las de la revisión constan en la evidencia de
  la sesión sin su salida, y de la 2 sólo dice cuántos fallos dio.
- En el contraste, sobre una copia de `ops copy` del árbol, `tasks-init`, `tree-boundary`, `view` y `ops-commands` dan
  `tests 29`, `pass 29` y `fail 0`.
- `npm run ci` final (`ci-588.txt`): rc=0, `tests 2079`, `pass 2079`, `fail 0`, y «161 archivo(s) en su piso o por
  encima». `tasks.js` mide 96.50/61.76/100 (líneas, ramas y funciones), sin cubrir 46-47 y 137-139. Su piso, agregado
  a mano en `coverage-baseline.json`, es 94/58/100. La corrida terminó a las 20:18:03 UTC, después del último cambio de
  código.

Lo que el enunciado no preveía:

- Que en sidecar `tasks.repo` tenga que ser un remoto de la instancia. Si no, la rama se preguntaría en un repositorio
  y se crearía en otro. Lo encontró la primera revisión.
- Que un `fetch` con `+` pisara sin aviso una rama `tasks` local con trabajo propio. La primera revisión lo midió con el
  reflog (`forced-update`). Ahora se niega.
- Que un `GIT_DIR` heredado de un hook mandara todo a otro repositorio. Se limpia con la lista de
  `--local-env-vars`, y la identidad y la configuración de la persona se respetan.
- Que un `worktree add` que falla después del `fetch` dejara la rama bajada.
- Que el consejo «ops tasks init lo crea o lo monta» no sirviera justo cuando la carpeta existe, porque ahí `init` se
  niega. Lo midió el contraste.
- Que la ayuda general cambie, aunque sea con la línea del comando nuevo.
- Que el árbol montado quede sin upstream. Se anotó en el paso 5 del 598.
- Que `coverage:update` reescribiera `coverage-baseline.json` entero. El piso de `tasks.js` se agregó a mano.
- Que la puerta de idioma marcara `undo` y `fetched`. Se declararon en `test/support/english-words.txt`.
- Que la prueba del montaje que falla dependa de `chmod 0o555`, que como root no frena.
- Anotado sin arreglar, de la revisión:
  - Un remoto con barra en el nombre (`refs/remotes/a/b/tasks/x`) no se ve como choque. No choca de verdad con
    `refs/heads/tasks`.
  - Las URL relativas de los remotos se resuelven contra la instancia y no contra la raíz del repositorio. Difieren si
    la instancia está en una subcarpeta. No se midió.

**Sin probar:** lo que sigue.

- Ningún remoto real, por red y credencial.
- `GIT_TERMINAL_PROMPT=0` y el tope de 60 s contra un remoto HTTP que pide autenticación.
- La firma del commit inicial con `commit.gpgsign`.
- Una instancia en una subcarpeta con remotos relativos.
- La prueba del montaje que falla corrida como root, donde `chmod 0o555` no frena.
- Ninguna sesión con modelo y ningún runner: Codex, Gemini y Antigravity no aplican, porque es un comando del CLI.

### Lista de cierre

1. hecho: la línea de base es el Síntoma del caso, la ayuda y exit 2. Se repitió con el motor de `HEAD` en
   `588-real.out` (`== motor head`) y en `588-cierre.out` (70 líneas, exit 2).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo, en tres momentos.
   - En la construcción, con el `ops.js` de `HEAD`, las cinco primeras pruebas fallaron, 5 de 5.
   - En el cierre, las once que había, contra una copia de `git archive HEAD`: `fail 11`.
   - En el contraste, las doce: `fail 12`. Las dos aserciones nuevas de `tree-boundary.test.js` se vieron rojas, la
     primera contra `HEAD` en el contraste y la segunda con el texto anterior.

   El verde: `npm run ci`, 2079 de 2079.
4. hecho: las tres mutaciones del caso, las cuatro de la revisión y M4 del contraste, en copias de `ops copy` en verde
   antes, todas rojas. No sobrevivió ninguna. Las aserciones que caen:
   - M1: «con una rama tasks/* en el remoto, en el seguimiento o local…».
   - M3: «un remoto que no se puede leer…» y «en sidecar, un montaje que falla…, y un origin caído…».
   - M4: «respeta la tasksPath…».

   De la 2 consta que dio 2 fallos, sin nombrarlos. De las de la revisión no consta la aserción.
5. hecho: no quita nada. Reemplaza la salida de `ops tasks …`, que era la ayuda con exit 2, y el texto de los dos
   mensajes del 603. Lo de antes y lo de después del comando están lado a lado en `588-real.out` y `588-cierre.out`, y
   sin la clave `context` y `check` salen idénticos entre los dos motores. Los mensajes del 603, con su texto anterior
   y el nuevo en el recorrido, tienen aserción vista en rojo.
6. hecho: un banco sidecar real de `ops init` con remoto bare local y git real, sin dobles. Con el motor de antes, la
   ayuda; con el nuevo, el árbol creado, y `check` lo reconoce (0 líneas «no es el árbol»). Embebido y montaje corren por
   el CLI real en las pruebas, también sin dobles.
7. no aplica: no depende de un modelo ni de un runner. El sistema externo es git, y el caso pide medirlo con un bare
   local (Tradeoffs). Un remoto real va en «Sin probar».
8. hecho: lo que corrió y lo que no.
   - Corrieron:
     - sidecar crear y montar, y embebido crear y clonar;
     - los tres choques `tasks/*`;
     - el remoto ilegible y el commit fallido, en los dos modos;
     - la rama local, la clave con otro repositorio y `GIT_DIR` heredado;
     - el montaje fallido, `tasksPath`, la carpeta existente y sin la clave.
   - No corrieron un remoto real o HTTP, `gpgsign`, ni el montaje fallido como root.

   La prueba real y `npm run ci` corrieron sobre el código final, después del último cambio.
9. hecho: dos de cada cosa.
   - Dos máquinas en los dos modos.
   - Dos remotos distintos de la clave: `otro.git` y `caido.git`.
   - El choque en tres lugares: remoto, seguimiento y local.
   - Dos motores, `HEAD` y el árbol.
   - Dos rutas del árbol: la convención y `tasksPath`.
10. hecho: los dependientes.
    - `ops-commands.test.js` acepta `ops tasks` por `FLAGS`.
    - `view.js` suma una exportación, y sus dos mensajes nombran el comando, con su aserción en `tree-boundary.test.js`.
    - La ayuda general suma una línea.
    - El 598 suma el upstream.
    - El CHANGELOG de 0.125.0 nombra el 588.
11. hecho: tres pasadas.
    - La primera revisión dio «no aprobar», y se corrigió todo lo que impedía entregar: las puertas, el `fetch` con `+`,
      la rama bajada, `tasks.repo`, `GIT_DIR`, `remote add` y el mensaje.
    - La segunda dio «aprobar» con opinables. Después se movió un comentario y se sumaron dos pruebas con su mutación.
    - El contraste del cierre revisó lo posterior a la segunda: el comentario movido, las pruebas nuevas, los
      comentarios recortados y los mensajes de `view.js`. Pidió corregir el segundo mensaje, que mandaba a un comando
      que ahí se niega. El arreglo, de una línea, se vio en rojo con su aserción, y el contraste lo vio rojo con el texto anterior y no halló nada más.
12. hecho: la pasada se hizo uno por uno sobre los comentarios que agrega el diff.
    - `BOUND` se contrastó con `git rev-parse --local-env-vars`.
    - Dos de la prueba repetían el nombre de la prueba que encabezan. El de `:185` se quitó, y el de `:113` quedó en
      «Acá el commit falla por falta de identidad de git.».
    - Los demás son ciertos para el código de al lado, y ninguno repite una razón escrita en otro archivo.
    - Opinable, sin cambio: el de `tasks.js:15` está sobre `NETWORK_MS`, y la mitad «sin pregunta de credenciales»
      describe `GIT_TERMINAL_PROMPT` en `:23`.
13. hecho: `npm run ci` sobre el árbol final, rc=0, 2079 de 2079, terminado a las 20:18 UTC, después del último cambio
    de código. Los dos archivos nuevos están stageados (`A`).
14. hecho: el cierre recorre el comando, cada camino, las pruebas, las tres mutaciones, «sin la clave», las decisiones 1
    y 2, los dos tradeoffs, los dependientes y la prioridad.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de su segunda vuelta; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
