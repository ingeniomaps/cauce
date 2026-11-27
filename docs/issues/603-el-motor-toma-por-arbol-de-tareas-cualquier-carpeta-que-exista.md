---
caso: 603
titulo: el motor toma por árbol de tareas cualquier carpeta que exista
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 603 — El motor acepta por árbol de tareas un archivo, `/` o el home

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es un defecto de hoy, no una funcionalidad por construir. La
vista da el árbol por montado con sólo ver que la ruta existe, así que la carpeta de la persona que abre el guard (caso
570) puede caer en cualquier parte de la máquina, y `context` manda a escribir ahí. El 596 depende de éste.

Partido del 588 (R17): ahí queda crear y montar el árbol (`ops tasks init`), que es una funcionalidad nueva del punto 5
de la fase 1b (`docs/plans/large-teams.md`, secciones 4 y 13); acá, comprobar que lo montado sea el árbol. Se entregan y
se prueban por separado: esto vale aunque el árbol se monte a mano, y `init` no lo necesita para crear.

## Resumen

`V.of` (`engine/planning/view.js:47-79`) da el árbol por montado si la ruta existe (`:53`, `:79`). No mira si es una
carpeta, si es un repositorio git, si está en la rama de `tasks.branch` ni si es de ese repositorio. Con `tasksPath`
apuntando a un archivo, a una carpeta suelta, a la propia instancia, a `/`, al home o a un clon de ops en `main`,
`check` da verde y `context` manda a escribir ahí (`writeTo`). Y donde la ruta cae fuera de toda raíz declarada, el
guard de límites abre `<eso>/people/<yo>/`.

## Medición (antes de escribir el caso)

Motor de `feat/large-teams` en `56245dc6`. Instancia sidecar de `ops init` en `/var/tmp`, con
`tasks: { repo, branch: "tasks" }`, el registro con `ana` y `beto` y `CAUCE_OWNER=ana@example.com`. Para cada
`tasksPath` de `ops.config.local.json` se corrió `check`, `context --json` y `workspace-boundary` sobre
`<árbol>/people/ana/x.md` y `<árbol>/people/beto/x.md`:

| `tasksPath` | `check` | `context` `writeTo` | guard, ana | guard, beto |
|---|---|---|---|---|
| sin local, árbol sin montar | exit 1: `el árbol no está en …/acme-ops-tasks (convención)` | — | — | — |
| `/var/tmp/b588/nope` (no existe) | exit 1: `el árbol no está en …/nope` | — | — | — |
| un archivo | **exit 0, `✓ planning válido`** | `…/afile/people/ana` | [0] | [0] |
| una carpeta sin git | **exit 0** | `…/plain/people/ana` | [0] | [0] |
| `.` (la instancia) | **exit 0** | `…/acme-ops/people/ana` | [0] | [0] |
| `/` | **exit 0** | `/people/ana` | [0] | [2] |
| `~` | **exit 0** | `$HOME/people/ana` | [0] | [2] |
| un clon de ops en `main` | **exit 0** | `…/otroclon/people/ana` | [0] | [0] |
| la huérfana `tasks` de verdad | exit 0 | `…/acme-ops-tasks/people/ana` | [0] | [0] (596) |

**La columna del guard está mezclada con otro defecto, y hay que leerla así.** En una sidecar la raíz declarada es `..`,
que contiene el archivo, la carpeta, la instancia, el otro clon y el árbol: ahí beto pasa igual que ana, porque la ruta
cae dentro de una raíz, y eso es el 596, no `V.of`. Sólo las filas `/` y `~`, que caen fuera de toda raíz, muestran el
efecto de `V.of` en el guard: ana [0] y beto [2], o sea que el guard abre la carpeta de ana porque `V.of` le dijo que
`/` y el home eran el árbol. Salida del contraste, dos filas:

```
/var/tmp/c1b-gsG4/afile | check 0 | writeTo …/afile/people/ana | ana [0] beto [0]
/ | … | ana [0] beto [2]
```

Y además: `tasksPath` en `ops.config.json` en vez del local → `✗ ops.config.json: propiedad desconocida tasksPath`. Lo
versionado ya está cerrado (`engine/config/validate.js:60-62`), y no falta nada ahí.

**Lo que ya está del guard:** `writableRoots` (`engine/hooks/input.js:360-371`) suma la carpeta propia con
`ownTreeFolder` (`:378-383`, caso 570), y ésta la abre sólo si `landing` la deja donde dice. Eso cubre los enlaces
adentro del árbol. **No** cubre que el árbol mismo sea otra cosa: la ruta sale de `V.of`, que acepta cualquier carpeta.
`withTaskTrees` (`:366`) es otra cosa, los árboles `task/<slug>` del caso 360, y no toca el árbol de tareas.

## Reproducción

Desde `/var/tmp/b588` vacío, con el motor enlazado en `node_modules/@ingeniomaps/cauce`:

```
ops init /var/tmp/b588/acme-ops --mode sidecar --no-install --name acme
git -C acme-ops init -b main && (commit inicial)
# ops.config.json: "tasks": { "repo": "../remote-ops.git", "branch": "tasks" }
# organization/people.json: ana (ana@example.com) y beto, equipo pagos
echo hi > /var/tmp/b588/afile
echo '{"tasksPath":"/var/tmp/b588/afile"}' > acme-ops/ops.config.local.json
CAUCE_OWNER=ana@example.com node tools/ops.js check planning
CAUCE_OWNER=ana@example.com node tools/ops.js context planning --json
```

## Síntoma

```
check exit=0 :: ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
context exit=0 :: writeTo=/var/tmp/b588/afile/people/ana
guard [0] /var/tmp/b588/afile/people/ana/x.md
```

Con `tasksPath: "~"`: `writeTo=$HOME/people/ana`, y el guard deja escribir en `$HOME/people/ana/` y frena
`$HOME/people/beto/`.

## Causa raíz

`engine/planning/view.js:26-34` (`treeDir`) resuelve la ruta y `:53`/`:79` deciden con `fs.existsSync`. Nada pregunta a
git qué es.

## Fix propuesto

**`V.of` comprueba lo montado**, y si no es el árbol lo trata como sin montar: `tree.me = null`, con un error que
`check` muestra. «Es el árbol» quiere decir que es un worktree de git cuya rama es `tasks.branch`. En sidecar, además,
que su `--git-common-dir` sea el del repositorio de la instancia. En embebido, que su `origin` sea `tasks.repo`. Es la
misma regla que ya aplica el 570 al árbol sin montar («sin el árbol montado tampoco hay yo»). Así `context` no manda a
escribir en cualquier parte, y el guard no abre `<cualquier cosa>/people/<yo>/` fuera de las raíces. Cuesta un
`git rev-parse` más, sólo con la clave.

Se decide acá, sin preguntar: que lo montado que no es el árbol se lea como sin montar. Es la regla del 570 extendida, y
la sección 12, paso 2, del plan ya pide que `sync` se niegue cuando el remoto o la rama no coinciden con la clave.

**Pruebas** (fuera de `/tmp`, como `test/hooks/tree-boundary.test.js`). Dos aserciones distintas según dónde cae la ruta,
porque en una sidecar de raíz `..` el guard no puede distinguir nada (596):

- **El guard, sólo sobre rutas fuera de toda raíz**: `tasksPath` en `/`, en `~` y en una carpeta fuera de la raíz, en
  una instancia con raíces por repositorio (no `..`). El guard frena `<eso>/people/ana/x.md`. Una prueba que pide que el
  guard frene `<la instancia>/people/ana/x.md` no puede cumplirse: la instancia es la raíz de ops, que siempre se puede
  escribir.
- **`check` y `writeTo`, en los demás**: `tasksPath` en un archivo, en una carpeta sin git, en `.` (la instancia), en un
  clon de ops en `main` y en un worktree de otro repositorio: `check` en rojo con el error de lo montado y `writeTo`
  ausente en `context --json`.
- Con la huérfana de verdad, igual que hoy.

**Mutaciones declaradas** (R29), cada una en una copia:

- Volver a `fs.existsSync` en `V.of`: se ponen rojas las aserciones de `check` y `writeTo` de las cinco rutas raras, y
  la del guard en `/`, `~` y la carpeta fuera de la raíz.
- Aceptar cualquier rama (sin comparar con `tasks.branch`): se pone roja la del clon en `main`.
- En sidecar, no comparar el `--git-common-dir`: se pone roja la del worktree de otro repositorio.

**Es una quita en el sentido de R29**, porque `V.of` deja de aceptar lo que hoy acepta. Su aserción de ausencia es
`writeTo` ausente y el guard frenando fuera de las raíces, y tiene que verse en rojo devolviendo el `existsSync`.

**Sin la clave `tasks`** la salida de `check`, `context` y los dos guards de límites es la de hoy: `V.of` no llega a
lanzar git (`view.js:41`). Va como prueba con el antes y el después lado a lado sobre la misma instancia sin la clave.

## Tradeoffs

- **`V.of` más estricto apaga el árbol a quien lo montó a mano** en otra rama o con otro nombre. Hoy no hay instancias en
  modo de tareas (el modo no se anunció; caso 567, «Tradeoffs»), así que no rompe a nadie, y el error dice cómo
  montarlo (`ops tasks init`, 588).
- **Un proceso más por escritura con la clave:** el 570 ya midió hasta cuatro por escritura sin `CAUCE_OWNER`, y esto
  suma un `rev-parse`. Se mide con el mismo recuento.
- **Dependientes**: `test/hooks/tree-boundary.test.js`, `test/planning/view.test.js`,
  `test/planning/tree-writes.test.js`, `test/workflows/autobuild-tree.test.js` y `test/flows/flow.test.js` arman el
  árbol como carpeta suelta, sin git (`instance()` en `tree-boundary.test.js:18-31`). Con este arreglo quedan sin árbol.
  Hay que pasarlas a un worktree de verdad o a un ayudante compartido, y eso se mide contando las pruebas antes y
  después. Que baje el total es la señal de que se pisó algo.
- **En una sidecar de raíz `..` este caso solo no cierra el guard**: lo que la raíz contiene sigue abierto hasta el 596.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b, 2026-11-27, midiendo en un banco de `ops init` en `/var/tmp` qué hace la vista con
un `tasksPath` raro. El contraste independiente de la tanda mostró que la columna del guard mezclaba este defecto con el
596, y de ahí salió partirlo del 588.

## Relacionados

- 588, del que se partió: crear y montar el árbol. El mensaje de error de este caso apunta a su comando.
- 596, el árbol entero abierto cuando la raíz declarada lo contiene: depende de éste, porque sin saber qué es el árbol no
  hay qué cerrar.
- 567, la vista que resuelve dónde está el árbol; 570, el guard que abre la carpeta propia; 566, el registro; 568, 569 y
  571, sin cambio.
- 589, las reglas de `check` sobre el árbol, que corren sobre lo que esto acepta como montado.

## Cierre

Se hizo lo propuesto, más estricto en dos puntos que la revisión encontró. `engine/planning/view.js` suma
`notTheTree(instance, dir, config)`, que devuelve por qué lo montado no es el árbol, o nada si lo es: la clave sin `repo`
o `branch` de texto; no es una carpeta; no es un repositorio git; no es la raíz de un worktree (`--show-toplevel` contra
la ruta real); está en otra rama que `tasks.branch` o en un HEAD suelto (`symbolic-ref`); en sidecar, su
`--git-common-dir` no es el de la instancia; en embebido, su `origin` no es `tasks.repo`. El `origin` se lee como está
escrito (`git config --get-all remote.origin.url`, no `get-url`, que aplica `insteadOf`), más de uno es motivo, y una
ruta local se resuelve contra la carpeta que la declara. `of()` agrega `mounted` y deja `me = null` si no está montado,
con el error en `tree.errors`, que `check` muestra; `done()` no lee el `done/` de un árbol sin montar.

Contra el caso:

- **Fix, `V.of` comprueba lo montado y lo trata como sin montar**: se hizo, con el error «… no es el árbol de tareas:
  <motivo>; hasta montarlo, el árbol no se lee».
- **Fix, worktree en la rama de la clave; en sidecar el common-dir; en embebido el `origin`**: se hizo, y además la raíz
  del worktree (una subcarpeta de otro repositorio pasaba por git), la URL escrita (con `insteadOf` el modo se apagaba),
  más de un `url` (`--get` daba el último y el fetch usa el primero) y la clave sin `repo` con un `origin` local (caía).
- **Fix, «cuesta un `git rev-parse` más»**: se hizo distinto: cuesta 6 `git` más por llamada. Medido por el contraste
  del cierre con un shim de `git` en el `PATH` sobre una llamada a `workspace-boundary`: el motor de HEAD lanza 3 con
  `CAUCE_OWNER` y 5 sin él; el actual, 9 y 11. Suma 6 porque `notTheTree` corre dos veces, una por `viewOf` y otra por
  el `V.of` sin caché de `claimed()` (`engine/core/task-trees.js`). Queda anotado: darle a `claimed()` la misma vista es
  lo que lo baja a 3 por llamada.
- **Pruebas, el guard sobre rutas fuera de toda raíz**: se hizo con `/` y el home (`<eso>/people/ana/x.md` frena «fuera
  de las raíces»). La carpeta fuera de la raíz no tiene fila propia: `/` y el home son dos rutas fuera de toda raíz de
  la instancia de la prueba, y cubren esa forma.
- **Pruebas, `check` y `writeTo` en los demás**: se hizo, en `test/hooks/tree-boundary.test.js`, «lo montado que no es el
  árbol se lee como sin montar»: un archivo, una carpeta suelta, una subcarpeta de otro repositorio, un clon en otra
  rama, el home y `/`, cada uno con `check` exit 1 y su motivo y `writeTo` ausente; además HEAD suelto, sin `origin`,
  `origin` local resuelto, otro `origin`, `insteadOf`, dos `url`, la clave sin `repo`, el `done/` de un árbol sin montar
  que no cierra una tarea de ops, y el árbol de verdad que abre la carpeta propia. La instancia (`ops`) tiene su fila: `check`
  exit 1 «no es un repositorio git», que es lo que mide (en esa prueba la instancia no es un repositorio), y sin
  `writeTo`; la aserción del guard no va en esa fila porque la instancia es la raíz de
  ops, y el comentario de la prueba lo dice.
  El worktree de otro repositorio en sidecar, en «en sidecar, el árbol tiene que ser un worktree del repositorio de la
  instancia».
- **Pruebas, la huérfana de verdad igual que hoy**: se hizo; el árbol de verdad sigue abriendo la carpeta propia, en la
  misma prueba y en las de antes, pasadas a un repositorio montado.
- **Mutaciones declaradas**: se hicieron las tres y cinco más (abajo), todas rojas.
- **Es una quita (R29)**: su aserción de ausencia es `writeTo` ausente y el guard frenando en `/` y el home, roja con la
  mutación que vuelve a `existsSync`.
- **Sin la clave, la salida de hoy lado a lado**: se hizo, con los dos motores sobre la misma sidecar sin la clave:
  `check`, `context` y el guard de archivos dan lo mismo (abajo, en «Lo corrido»). Las pruebas de siempre, «sin la
  clave tasks, el árbol sigue fuera de las raíces» y «sin la clave tasks, cada lector devuelve lo de siempre y el árbol
  no se lee», siguen en verde.
- **Tradeoff, el árbol montado a mano en otra rama se apaga**: es lo que la prueba del clon en otra rama mide, con el
  motivo en el error.
- **Tradeoff, un proceso más por escritura**: medido, arriba: 6 más por llamada (de 3 y 5 a 9 y 11).
- **Tradeoff, dependientes que arman el árbol como carpeta suelta**: se hizo con un ayudante compartido,
  `mountTaskTree(dir, repo, branch)` en `test/support/environment.js` (`git init` en la rama y `origin`). Contado:
  `tree-boundary` 6 → 6 antes de sumar las nuevas, `view` 7 → 7, `tree-writes` 5 → 5 (+1 del 600). Con el cambio y sin el
  ayudante caían 4 de 6, 5 de 7 y 6 de 6. `test/workflows/autobuild-tree.test.js` y `test/flows/flow.test.js` no arman
  un árbol en disco: usan rutas fijas (`/w/acme-ops-tasks/…`) como datos del prompt, y no se tocaron.
- **Tradeoff, la sidecar de raíz `..`**: lo cerró el 596, construido en la misma tanda.

Línea de base: las pruebas de árbol contadas antes del cambio (las de arriba), y la prueba real con el motor de antes.

Lo corrido:

- Las dos pruebas nuevas, rojas con `view.js` de HEAD y verdes después.
- Mutaciones en copias, verdes antes, todas rojas: volver a sólo `existsSync`; aceptar cualquier rama; en sidecar no
  comparar el common-dir (medida dos veces: la primera caía por otro motivo, el `origin` de embebido, y se rehízo dejando
  la rama sidecar aceptando todo); no comparar el `origin`; `done()` leyendo el árbol sin montar; sin el chequeo de la
  clave (sobrevivía hasta que la prueba usó un `origin` local, que es donde caía); volver a `get-url`; y sin el rechazo
  de varios `url`.
- La cobertura de ramas de `view.js` bajó de 96 % a 93 % con el primer arreglo; se sumaron casos (HEAD suelto, sin
  `origin`, `origin` local) en vez de bajar el piso, y volvió a pasar.
- Prueba real, `596-603-real.sh` y `596-603-real.out` del scratchpad: banco sidecar de `ops init`, adaptador de Claude
  instalado, la entrada por el shim real `guard-files.sh`, motor de antes (`git archive HEAD`) y árbol, repetida sobre
  el código final. No se creó `$HOME/people`, comprobado. Extracto, con las líneas de este caso; los `##` de la salida van como `==`, para no cortar esta sección.

```
== motor head
  603  tasksPath=$HOME: check exit 0 · Write $HOME/people/ana/x.md: [0]
== motor arbol
  603  tasksPath=$HOME: check exit 1 · Write $HOME/people/ana/x.md: [2]
```

- Sin la clave, lado a lado: `sin-clave-real.sh` y `sin-clave-real.out` del scratchpad, banco sidecar de `ops init`
  con el adaptador de Claude, motor de HEAD y árbol, idénticos: `check` «✓ planning válido: 0 épica(s), 1 tarea(s) en
  cola, 0 terminada(s)» exit 0; `context` `{"task":"pulir"}` sin `writeTo`; Write a `../acme-ops-tasks/people/beto/x.md`
  [2] en los dos, que frena `plan-first` («cambia el producto sin plan») y no los límites, medido aparte; y `done pulir`
  «✓ done/pulir.md» sin tocar `roadmap/`.
- `npm run ci` sobre el árbol final, después del último cambio de código: rc=0, 2064 de 2064, terminado 17:21 UTC
  (`ci-retrocesos.txt` del scratchpad).
- Las corridas reales se repitieron sobre el código final y dieron idéntico: `diff` vacío contra los `.out` guardados
  (`600-real.sh` y `596-603-real.sh`).

Lo que el enunciado no preveía: que «es un repositorio git» no alcanzara —una subcarpeta de otro repositorio lo es—; que
la URL de `get-url` viniera reescrita por `insteadOf`, que suele estar en la configuración global y apagaba el modo; que
un `origin` pudiera declarar más de un `url`; y que una clave sin `repo` con un `origin` local hiciera caer a `check`.
Anotado por la revisión, falla cerrado y sin peso para un caso propio: un `origin` `file://` contra una clave relativa se
compara literal y no coincide.

**Sin probar:** ninguna sesión real con modelo: el caso es del motor y de los guards, y el banco real se corrió por la
entrada del hook de Claude Code. Codex, Gemini y Antigravity no se corrieron con este arreglo.

### Lista de cierre

1. hecho: las pruebas de árbol contadas antes del cambio (6, 7 y 5), y la prueba real con el motor de antes: `check`
   exit 0 y la escritura en `$HOME/people/ana/` con 0.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: las dos pruebas nuevas, rojas con `view.js` de HEAD y verdes después.
4. hecho: ocho mutaciones en copias, verdes antes, todas rojas; la del common-dir se rehízo porque la primera caía por
   otro motivo, y la de la clave sobrevivía hasta sumar el `origin` local.
5. hecho: es una quita (`V.of` deja de aceptar cualquier carpeta) con su aserción de ausencia —`writeTo` ausente y el
   guard frenando en `/` y el home—, roja al volver a `existsSync`; y el antes y el después lado a lado en la prueba
   real.
6. hecho: banco sidecar real de `ops init` por el shim instalado, sin dobles: lo viejo (`check` 0 y la escritura en el
   home con 0) se fue, y no se creó `$HOME/people`.
7. no aplica: no depende de un modelo; el runner entra sólo como la entrada del hook de Claude Code, que se corrió por
   su shim. Los otros runners comparten la vista y no se corrieron.
8. hecho: corrieron por prueba las formas de lo montado de arriba, la instancia incluida, y el sidecar de otro
   repositorio; por el banco real, el home, repetido sobre el código final; y sin la clave, `check`, `context`, el guard
   de archivos y `done` lado a lado con los dos motores, idénticos.
9. hecho: dos motores sobre el mismo banco, dos repositorios en sidecar (el de la instancia y otro, los dos con rama
   `tasks`), un árbol en la rama de la clave y otro en `main`, y el
   mismo árbol pasado a otra rama para el `done/` sin montar.
10. hecho: dependían las pruebas que armaban el árbol como carpeta suelta (pasadas a `mountTaskTree`, contadas antes y
    después), `done()` de la vista (ya no lee un árbol sin montar), `ownTreeFolder` (sin `me` no abre nada, la
    dirección segura), y el 596, que resta sólo un árbol `mounted`. `autobuild-tree` y `flow` no arman árbol
    en disco y no dependían.
11. hecho: dos revisiones independientes, sobre el diff de los tres casos juntos (la primera se pidió como «revisión
    de 603, 596 y 600»). La primera, «no aprobar todavía»: la caída con `tasks` sin `repo` y `origin` local, dos
    mutaciones que sobrevivían (otro `origin`, `done()` sin montar), `insteadOf` apagando el modo, líneas largas y un
    comentario repetido; todo se corrigió. La segunda, «aprobar con una cosa»: varios `url` (`--get` daba el último),
    que ahora se rechaza, y re-envolver el CHANGELOG, hecho. Lo cambiado después de la segunda —rechazar más de un `url`, re-envolver el CHANGELOG, la
    fila de la instancia en la prueba del 603, dos comentarios y el de `mountTaskTree`— lo revisó el contraste del
    cierre (`contraste-600-603-596.md` del scratchpad), sin nada que impida entregar; el cambio de los `url` se vio en
    rojo con su mutación. El contraste encontró además, y se arregló el 2026-11-27: el `git` de `notTheTree` heredaba
    las `GIT_*` del entorno (con el `GIT_DIR` del árbol, una carpeta suelta pasaba por árbol), y ahora corre sin ellas,
    como `sourceRoots` de `boundary.js`, con una aserción nueva en «lo montado que no es el árbol…» vista en rojo con
    su mutación (quitar el `env`); el encabezado de `notTheTree` volvió encima de la función; el mensaje del `origin`
    ya no dice «se comparan escritos igual»; y la fila de la instancia espera «no es un repositorio git», que es lo que
    mide. Una pasada acotada a esos cambios (2026-11-27) los aprobó sin nada que impida entregar: la mutación que quita el `env` se puso roja en la aserción nueva, y filtrar las `GIT_*` sólo puede endurecer la comprobación. Anotó, opinable: el filtro quita también `GIT_CONFIG_GLOBAL`, así que un árbol cuyo `safe.directory` viva en un config global redirigido se leería «no es un repositorio git», un falso negativo visible; `sourceRoots` hace lo mismo.
12. hecho: pasada de comentarios uno por uno sobre todos los que agrega el diff: se quitaron dos repeticiones (el
    encabezado de `notTheTree` repetía la historia de la prueba del 603; la prueba de `insteadOf` repetía el porqué
    del código) y el comentario de `mountTaskTree` ahora remite a `notTheTree`. La puerta de comentarios pasa.
13. hecho: `npm run ci`, rc=0, 2064 de 2064, terminado 17:21 UTC después del último cambio de código
    (`ci-retrocesos.txt`). No hay archivos nuevos que stagear: el diff sólo modifica archivos trackeados.
14. hecho: este cierre recorre el Fix, las pruebas, las mutaciones, la quita, el lado a lado sin la clave y los cuatro
    Tradeoffs.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; el CHANGELOG de 0.125.0 nombra
    el 603 en la entrada del modo de tareas.
