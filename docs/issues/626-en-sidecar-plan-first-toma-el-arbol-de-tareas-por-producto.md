---
caso: 626
titulo: en una sidecar, plan-first toma el árbol de tareas por producto y frena la carpeta propia sin plan
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 626 — En una sidecar, `plan-first` toma el árbol de tareas por producto: `flow` no puede anotar en el inbox propio

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: en una instancia sidecar con la clave `tasks`, toda escritura
en el árbol sin un WIP con plan frena, también la de la carpeta propia. Es lo que hace `flow`, que corre sin tarea, y lo que
escriba una sesión después de dejar el WIP en IDLE. Lo encontró la sonda del punto 15 de la fase 2.
No es un punto del plan, pero frena el piloto en el modo que `init` siembra con la raíz `..`.

## Resumen

`plan-first` frena el cambio al producto cuando el WIP no tiene plan. Qué es producto lo decide `isProduct`, que
exime lo de ops y la configuración de la instancia, y cuenta como producto todo lo que cae dentro de una raíz
declarada. En sidecar la raíz es `..` y el árbol `<repo>-tasks/` cuelga de ahí, así que una nota, una entrada de inbox o
una acción humana en `people/<yo>/` cuentan como «cambia el producto sin plan». En embebido el árbol queda fuera de las
raíces y no frena.

## Reproducción

`fase2/probe-626.js` del scratchpad de la sesión. Corre sobre el banco de dos máquinas de `test/support/tasks-bench.js`,
en embebido y en sidecar. La persona es `ana`, con una tarea en `people/ana/backlog/propio.md` (sin tareas,
`plan-first` no corre: `engine/hooks/files.js:291` en `HEAD`, `:302` con el arreglo). La sonda va por el shim `guard-files.sh` instalado, con
`CAUCE_OWNER=ana@example.com` y `CAUCE_RUNNER=r1`, y escribe `people/ana/inbox/ideas/una-idea.md` en el árbol.

## Síntoma

```
embedded, WIP IDLE, sesión, sin pedido en el chat: exit=0
embedded, WIP IDLE, subagente (flow): exit=0
embedded, WIP con plan, subagente: exit=0
sidecar, WIP IDLE, sesión, sin pedido en el chat: exit=2
BLOQUEADO: <banco>/m1/acme-ops-tasks/people/ana/inbox/ideas/una-idea.md cambia el producto sin plan. WIP está en IDLE, así que el plan todavía no está escrito.
Escribí en tu planning/wip/<runner>.md la tarea y su plan aprobado —pasos numerados, cada uno con un estado verificable— y volvé al cambio. Si esto no es trabajo de una tarea, aprobá la ruta.
sidecar, WIP IDLE, subagente (flow): exit=2
BLOQUEADO: … cambia el producto sin plan. WIP está en IDLE …
sidecar, WIP con plan, subagente: exit=0
```

El mensaje manda a escribir un plan de tarea para anotar una idea en el inbox propio, o a que una persona apruebe la
ruta en `.ops-approval`.

Re-corrido en la revisión del 2026-12-01 por el mismo shim, con el payload por stdin (`cwd` y `tool_input`) y bancos en
`/var/tmp`: los seis exits iguales (0, 0, 0, 2, 2, 0) y el mismo mensaje. Y la misma escritura por shell pasa:
`printf x > <árbol>/people/ana/m.md` por `guard-shell.sh` en sidecar, con la misma tarea y el WIP en IDLE, salió con 0
(`fase2/probe-15a.js`). `plan-first` está sólo en `pre-files` (`engine/hooks/run.js:113-114`), así que el freno cae sobre
la herramienta de archivos y no sobre la forma de shell.

## Causa raíz

Abierto en `HEAD` `a878630c`:

- `engine/hooks/files.js:215-230` (`isProduct`): exime `opsOwned` y la configuración de la instancia (`:216`, `:221`).
  Después, lo que cae dentro de una raíz declarada es producto (`:228-229`). El árbol de tareas no está entre las
  exenciones.
- `engine/hooks/files.js:309-321` (`planFirst`): por cada archivo que `isProduct` llama producto y sin plan, frena.
- `engine/hooks/input.js:408-415` (`treeZone`): el motor ya sabe dónde está el árbol montado, por dónde cae de verdad.
  `plan-first` no lo pregunta.
- Quién escribe ahí sin WIP: `flow` le dicta al agente el inbox y las acciones humanas de `NOTES`, que en modo de tareas
  es `people/<yo>` (`automatization/workflows/flow.js:453`, `:568`, `:587`, `:628`, `:642`; `SHARED` se prende en
  `:266`). `onboard` escribe en el `planning/` de ops (`automatization/workflows/onboard.js:30`), no en el árbol.
  `autobuild` escribe en `notes()` (`autobuild.js:46`) la deuda del build (`:2072`), lo que deja la revisión (`:2469`)
  y las lecciones al cerrar la corrida (`:2986`). Las dos primeras corren con la tarea en el WIP. Las lecciones van
  después del cierre de la tarea, y `ops done` deja el WIP en IDLE (`:2751-2772`): por lectura, en sidecar esa
  escritura frena igual. No se corrió.
- `isProduct` lo llama sólo `planFirst` (`engine/hooks/files.js:311`): eximir el árbol no cambia ningún otro guard.

## Fix propuesto

`isProduct` devuelve `false` para una ruta que cae dentro del árbol de tareas montado, comparando por dónde cae
(`landing`), como `treeZone`. El árbol es planificación, no producto. Qué se puede escribir ahí lo decide el guard de
límites, con la carpeta propia hoy y con la tabla después del 625. Sin la clave `tasks` no hay árbol montado y nada
cambia.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `isProduct` no exime el árbol | «en sidecar, escribir en people/<yo>/ del árbol con el WIP en IDLE no frena plan-first» |
| la exención compara por la ruta escrita y no por dónde cae | «un enlace dentro de la raíz que lleva al árbol no lo exime; uno desde el árbol hacia el producto, tampoco» |
| la exención alcanza cualquier carpeta que se llame como el árbol | «sin la clave tasks, `<repo>-tasks/` sigue siendo producto» |

Y la ausencia: el mensaje «cambia el producto sin plan» ya no sale para la ruta del árbol. Se ve en rojo devolviendo
la línea quitada.

## Decisiones

Ninguna de producto: el árbol no es producto en ningún lugar del plan (§4, §5), y el cambio sólo quita un freno que
nadie pidió en un lugar que el guard de límites ya cuida.

## Tradeoffs

- **Retroceso**: `plan-first.test.js` e `instance-worktree.test.js` (465) siguen verdes. Una ruta del producto en
  sidecar, al lado del árbol, sigue frenando sin plan. Se prueba lado a lado sobre el mismo banco.
- **Lo que deja de frenar**: una escritura en el árbol sin plan. Lo que la cuida es el guard de límites (carpeta
  propia, y la tabla del 625), y lo que se publica, `sync`.

## Contexto de descubrimiento

Sonda del punto 15a de la fase 2 (`fase2/probe-15a.js`), 2026-12-01, sobre `a878630c`. `guard-files.sh` salió con 2
sobre `people/ana/n.md` en sidecar y con 0 en embebido, y el mensaje era el de `plan-first`, no el del guard de
límites. Las pruebas del 570 y el 596 corren sólo `workspace-boundary`, no el grupo entero, y por eso no lo vieron.

## Relacionados

- 570 y 596: la carpeta propia y la zona del árbol en una sidecar; abrieron `workspace-boundary` y no miraron
  `plan-first`.
- 569 y 611: los workflows que escriben inbox y acciones humanas en el árbol.
- 625: el guard por ruta y dueño. Toca el mismo reconocimiento del árbol (`treeZone`) y se puede construir junto, o
  éste antes, que es chico.
- 465: la instancia en otro árbol, la otra exención de `isProduct`.

## Cierre

Construido sobre `a878630c` en `feat/large-teams`, en un diff sin commitear de tres archivos:

- `engine/hooks/files.js`: `under` y `writtenInTree` (`:207-208`). `isProduct(root, file, zone, lands, resolveRoot)`
  (`:223`) exime lo que se escribió en el árbol y cae en él (`:225-227`). Lo que se escribió en el árbol y cae fuera,
  por un enlace, se juzga donde cae, contra la raíz real y contra cada raíz declarada pasada por `real`. `planFirst`
  pasa la zona y `landing(cwdOf(input), raw)` (`:320-323`).
- `engine/hooks/input.js`: `treeZone` (`:409-416`) suma `named`, la ruta declarada del árbol, para cuando el árbol
  entero es un enlace.
- `test/hooks/tree-boundary.test.js`: cinco pruebas nuevas (`:374`, `:401`, `:413`, `:420` y `:442`). Corren el grupo
  `pre-files` entero, como el runner, y `planFirstAlone()` para ver que `plan-first` no frena lo ajeno del árbol. El
  helper `sidecar` del 596 subió a nivel de módulo, con dos parámetros opcionales.

Contra el caso:

- **Prioridad**: alta, porque frenaba el piloto en el modo que siembra `init`. Ese freno ya no ocurre: en sidecar, la
  carpeta propia con el WIP en IDLE pasa de 2 a 0, también desde un subagente.
- **Resumen**: los tres daños que nombra se fueron, medidos por el shim en sidecar con el WIP en IDLE: la nota o
  entrada de inbox (`inbox propio`), la acción humana (`human/cuenta.md`) y lo que escribe una sesión después de dejar
  el WIP en IDLE (`sesión`). Embebido seguía sin frenar y sigue igual, salvo lo que se dice abajo.
- **Reproducción y Síntoma**: la sonda del constructor (`c626/probe.js`, por el shim `guard-files.sh` instalado, con
  `CAUCE_OWNER` y `CAUCE_RUNNER`) repite la del caso en dos máquinas (ana en m1, beto en m2), en embebido y sidecar.
  Contra el motor de `HEAD`, sacado con `git archive` (`base.out`, 13:52), da los seis exits del Síntoma (0, 0, 0, 2,
  2, 0) con el mismo mensaje. Con el código final (`after-v5.out`, 14:41), las dos salidas completas normalizadas (`base-full.norm` y
  `after-v5.norm`) difieren, en sus líneas `exit=`, sólo en éstas:

  ```
  embedded m1 enlace árbol propio->producto, IDLE:     exit=0  ->  exit=2 «cambia el producto sin plan»
  sidecar m1 ana, inbox propio, IDLE, sesión:          exit=2  ->  exit=0
  sidecar m1 ana, inbox propio, IDLE, subagente:       exit=2  ->  exit=0
  sidecar m1 ana, lección de autobuild, IDLE, subag.:  exit=2  ->  exit=0
  sidecar m1 ana, acción humana, IDLE, subagente:      exit=2  ->  exit=0
  sidecar m2 beto, inbox propio, IDLE, subagente:      exit=2  ->  exit=0
  ```

  Todo lo demás de la sonda da lo mismo. El producto en sidecar, en m1 y m2, sigue frenando con «cambia el producto
  sin plan». La carpeta de beto y `done/` los sigue frenando el guard de límites. Con WIP con plan, pasa. El
  `printf x >` por shell al inbox propio da 0 antes y después.
- **Causa raíz**: las citas se contrastaron contra `a878630c` en la construcción, y el arreglo va donde el caso decía:
  `isProduct` deja de tomar el árbol por producto, comparando por dónde cae, como `treeZone`. `isProduct` lo sigue
  llamando sólo `planFirst`, así que ningún otro guard cambió. La lección de `autobuild` después de `ops done` («por
  lectura, en sidecar esa escritura frena igual. No se corrió») se midió como una escritura a
  `people/ana/inbox/lecciones/regla.md` por el shim con el WIP en IDLE: antes 2 y después 0. No se corrió `autobuild`.
- **Fix propuesto**: hecho, con dos agregados que pidió la revisión. `lands` sale de la ruta tal como llegó, y no de la
  ya normalizada. Y donde cae se compara contra las raíces reales. «Sin la clave `tasks` nada cambia»: medido. Las
  líneas «SIN tasks» de la sonda, con el mensaje entero (`FULL=1`), dan iguales a las de `HEAD` (`diff` vacío, 24
  líneas cada una). Lo mismo con la sonda final.
- **Tabla de pruebas y mutaciones**, fila por fila, sobre una copia de `ops copy` en `/var/tmp/cauce-626-mut`, en verde
  antes de mutar (24 de 24) (`mutations3-final.out`, 14:40):
  - *`isProduct` no exime el árbol*: M1, roja en «en una sidecar, el árbol no es producto para plan-first y el
    producto sí» y en la del árbol enlazado.
  - *Compara por la ruta escrita y no por dónde cae*: M2 (`lands` de la ruta ya normalizada, que es el retroceso 1) y
    M6 (sólo por dónde cae, sin pedir que se haya escrito en el árbol), rojas.
  - *Alcanza cualquier carpeta que se llame como el árbol*: M3, roja en «sin la clave tasks, la carpeta <repo>-tasks
    de una sidecar sigue siendo producto». Esa prueba está verde antes y después, a propósito. M3 se repitió a mano en
    una forma limpia y se puso roja por la aserción.
  - *La ausencia*: M7 (`planFirst` sin la zona, que devuelve el freno quitado), roja. La prueba afirma que «cambia el
    producto sin plan» ya no sale para la carpeta propia.
  - Las que no estaban en la tabla, todas rojas:
    - M4: sin la ruta nombrada, con el árbol entero enlazado.
    - M5: lo que sale del árbol no se juzga donde cae.
    - M8: donde cae, contra la raíz sin resolver. Es el retroceso 2.
    - M9: no pide que caiga en el árbol.
    - M10: las raíces declaradas, sin resolver en la recursión. Es el retroceso 3.

  Esas diez se pusieron rojas. El contraste del cierre encontró una undécima que sobrevivía: `writtenInTree` sin
  `under(zone.dir, file)`, con el árbol entero enlazado y la escritura por su ruta real (`real-tasks/...`), volvía a
  frenar sin que ninguna prueba lo viera. Se sumó esa aserción a la prueba del árbol enlazado y la mutación, en una
  copia de `ops copy`, dio 14 de 15 con esa prueba roja; con el código, 15 de 15.
- **Decisiones**: el caso no tenía ninguna de producto, y el cambio de conducta en embebido (abajo) tampoco la pide.
  Cierra en la dirección segura algo que la fila 2 de la tabla ya pedía.
- **Tradeoffs**:
  - *Retroceso*: medido. `tree-boundary`, `plan-first` e `instance-worktree` dan 36 de 36. El producto en sidecar, al
    lado del árbol, sigue frenando sin plan, lado a lado sobre el mismo banco, en m1 y m2.
  - *Lo que deja de frenar*: una escritura en el árbol sin plan, y nada más. Lo ajeno del árbol (carpeta de otra
    persona, `done/`, la raíz del árbol, `.git`, una persona desconocida) lo sigue frenando el guard de límites con
    «fuera de tu carpeta». Lo mide la sonda de la revisión (G a J, en 2 antes y después) y `planFirstAlone()`.
- **Contexto de descubrimiento**: no aplica, es historia. La prueba nueva corre el grupo entero, que es lo que les
  faltaba a las del 570 y el 596.
- **Relacionados**:
  - 570 y 596: sus pruebas siguen en verde. El helper `sidecar` del 596 se movió sin cambiar su llamada.
  - 569 y 611: lo que escriben en el árbol ya no lo frena `plan-first`. Se midió por el shim, sin correr los workflows.
  - 625: no se tocó. `treeZone` sumó sólo `named`, y `beyond` (`boundary.js`) no lo lee.
  - 465: la otra exención de `isProduct` sigue en verde (`instance-worktree.test.js`).

**Los tres retrocesos de la revisión independiente** (`revision-626.md`), cerrados en dos vueltas más:

1. *Un enlace seguido de `..` abría el producto.* `lands` se calculaba con `landing(path.sep, file)` sobre la ruta que
   `path.resolve` ya había colapsado, así que `people/ana/al-producto/../z.js` salía con 0, y el kernel escribe
   `<raíz>/z.js`. Ahora `lands` es `landing(cwdOf(input), raw)`, como en el guard de límites. Las sondas D y D2 de la
   revisión daban 2 en `HEAD`, 0 en la vuelta 1 y 2 al final. La prueba es `:396` y la mutación, M2.
2. *Con el espacio de trabajo detrás de un enlace, el enlace del árbol al producto dejaba de frenar.* `lands` es real
   y las raíces eran léxicas. Ahora se compara contra `real(root)`. C2 (banco abierto por un alias) dio 2, 0 y 2. S2
   (lo mismo en embebido) dio 0, 0 y 2. La prueba es `:420` y la mutación, M8.
3. *Con una raíz declarada que es un enlace, escribir por el árbol hacia ella dejaba de frenar.* Ahora cada raíz
   declarada pasa por `real` en la recursión (`resolveRoot`). V2 y V3 dieron 2, 0 y 2, e Y4 (embebido) dio 0, 0 y 2.
   La prueba es `:442` y la mutación, M10.

La pasada 3 corrió sobre `resolveRoot`, que es el nombre final, y no encontró nada que impida entregar. Sumó cinco
bancos nuevos (`probe3.js`, R1 a R5), con raíces que contienen el árbol, enlazadas a `/`, inexistentes, alias de otra,
o de ops igual a la de producto. Ninguno dio 2 → 0 fuera de la carpeta propia y de ops en sidecar.

Lo que el enunciado no preveía:

- **En embebido, un enlace del árbol al producto ahora frena**, y antes pasaba. Es un cambio de conducta. En `HEAD`,
  `people/ana/al-producto -> <ops>/src` daba 0, porque `isProduct` juzgaba la ruta escrita, y en embebido el árbol cae
  fuera de las raíces. Ahora se juzga donde cae, y da 2 con «cambia el producto sin plan», igual que escribir directo.
  Lo miden la sonda del constructor y las de la revisión (S, S2, Y4, R1b, R4b, R5b), con 0 antes y 2 después. Es la
  fila 2 de la tabla aplicada también a embebido. Va en el CHANGELOG.
- **En sidecar, un enlace del árbol a `planning/` de ops, o a `src/` de la instancia, ahora pasa** (X3 y X4, de 2 a
  0). Es lo mismo que escribir ahí directo (X7 da 0 antes y después): en sidecar la instancia nunca es producto. Lo
  que frenaba era el mismo defecto del 626, no una protección. Por eso se descartó «producto si lo es la ruta escrita
  o donde cae», que la revisión ofrecía como alternativa: volvía a frenar eso.
- **Un enlace desde la raíz hacia el árbol** (`../atajo/ana/n.md`) sigue frenando por `plan-first`. Es lo que pide la
  tabla: la exención exige las dos cosas, que la ruta esté escrita en el árbol y que caiga en él. Frena de más, en la
  dirección segura.
- **El árbol entero enlazado** (`tasksPath` apuntando a un enlace) necesitaba comparar también por la ruta declarada.
  De ahí salió `named` en `treeZone`, que cubre M4.
- **El hueco que ya existía, anotado sin caso propio.** Un enlace desde una ruta fuera de las raíces (por ejemplo, una
  de `writableOutsideRoots`) hacia el producto esquiva `plan-first`. Pasa porque `isProduct` compara la ruta escrita
  contra las raíces, y lo que cae fuera de toda raíz no es producto (089 y 090). Este cambio no lo empeora: lo cierra
  sólo para el camino que pasa por el árbol. No sale como caso porque no agrega una vía. `plan-first` no está en
  `pre-shell` (`engine/hooks/run.js:113-114`), y la sonda K muestra que un `printf` por shell a la misma carpeta ya
  pasa sin plan. Quien quiere escribir producto sin plan lo tiene más directo que crear un enlace.
- **`approval-chat-name.test.js:17` falló una vez**, y no depende de este diff. Fue en la cadena de ci a mano sobre el
  código final (`ci6.out`, 14:46): `coverage` dio exit 1, con 2481 de 2482 y el test «un archivo nombrado por su
  nombre no se aprueba en todos los repositorios que lo tienen». Por lectura, ese test usa el `sidecar()` de
  `hooks-harness`, sin la clave `tasks` (así `treeZone` da null y `named` no se lee). Corre sólo `workspace-boundary`,
  nunca `plan-first`, y `boundary.js` no cambió. Corrido solo tres veces, pasó 4 de 4 cada vez. La suite con
  `TZ=Asia/Kolkata` de esa misma tanda dio 2482 de 2482, y la cadena siguiente (`ci7.out`, 14:50) dio `coverage` con 0
  y 2482 de 2482. Hipótesis, sin comprobar: concurrencia bajo `coverage.sh`, con el temporal del sistema o el
  registro de chat compartidos con otra corrida.

Lo corrido (scratchpad de la sesión: `evidencia-626.md`, `revision-626.md`, y las salidas en `c626/` y `rev626/`).
Todo el 2026-12-01, en hora local (UTC−5):

- **La línea de base**: `c626/probe.js` con el motor de `HEAD` por `git archive` en `/var/tmp/cauce-626-base`
  (`base.out` y `base-full.out`, de 13:52 a 13:55).
- **El rojo**: las tres primeras pruebas contra el motor sin el arreglo (`red.out`, 13:54) dieron exit 1, con dos rojas
  y la de «sin la clave tasks» en verde, a propósito. Contra la vuelta 1 (`red2.out`, 14:15) dieron dos rojas: `:396`
  y `:420`. Contra la vuelta 2 (`red3.out`, 14:30), una roja: `:442`. En embebido solo, en la copia, la aserción dio
  `AssertionError`.
- **Las vueltas**: 13 de 13, después 14 de 14, y al final las 15 de `tree-boundary`. Con `plan-first` e
  `instance-worktree`, 34, 35 y 36 de 36, con la hora local y con `TZ=Asia/Kolkata`.
- **El último cambio de código**: `engine/hooks/files.js` a las 14:39:11 (por `stat`), por el renombre a `resolveRoot`
  que pidió `language.test.js`. Después de ese cambio se corrieron:
  - las mutaciones (`mutations3-final.out`, 14:40:45);
  - la sonda (`after-v5.out`, 14:41), igual a la de la vuelta anterior, y sin la clave igual a `HEAD`;
  - las sondas de la revisión (`rev-v5.out` y `rev2-v5.out`, 14:40), con los mismos exits que la versión anterior;
  - la cadena de ci a mano (`check`, `automation`, `integration`, `dead-code`, `coverage` y Kolkata) en `ci6.out`
    (14:46). Dio todo 0, salvo el fallo aislado de arriba. En `ci7.out` (14:50), `coverage` dio 0 con 2482 de 2482.
- **La revisión independiente**, de un subagente que no construyó, en tres pasadas por el shim instalado, con el motor
  de `HEAD` y el del árbol de trabajo. Las pasadas 1 y 2 están arriba. La 3, sobre el código final, dio «Nada impide
  entregar».
- **Límites**: `files.js` tiene 407 líneas, `input.js` 482 y `tree-boundary.test.js` 464. Ninguna línea pasa de 120
  caracteres. Los bancos de las sondas se borraron después de leer la ruta resuelta. Quedan `/var/tmp/cauce-626-base`
  y `/var/tmp/cauce-626-mut`.
- **La pasada de comentarios de quien cierra**, sobre los tres comentarios que el diff agrega o cambia en `engine` y
  los siete de la prueba. Todos dan un porqué o lo que garantiza la prueba. Un solapamiento, anotado y sin cambio: el encabezado
  de la prueba de `:374` («`plan-first` tomaba el árbol por producto en una sidecar, porque cuelga de la raíz `..`»)
  repite la razón del comentario de `files.js:205`. La revisión ya lo había recortado a su primera oración, y
  `comments.test.js` pasa. Si quien coordina lo quiere en un solo lugar, el encabezado de la prueba se puede quedar en
  qué afirma.
- `node --test test/repo/issues.test.js`, después de escribir este cierre, con el caso todavía `abierto`: 11 de 11. Los
  puntos pendientes no frenan mientras no esté `resuelto`.

**Sin probar:** una sesión real de un runner que escriba en el árbol: Claude Code o Codex, `flow` y `autobuild` de
verdad. Aquí se midió el guard por su shim, con el payload del runner. Si cada runner normaliza `file_path` antes de
escribir, que la revisión dejó abierto. El motor ya no lo supone. Un parche de Codex (`apply_patch`) que escriba en el
árbol. Ya pasaba antes y no es de este caso: con la sesión abierta por un alias del banco, escribir la carpeta propia
por su ruta real lo frena `workspace-boundary` («fuera de las raíces declaradas»), igual en `HEAD`. macOS, donde `/var -> /private/var` se simuló con un banco abierto por un alias, y Windows.

### Lista de cierre

1. hecho: `c626/probe.js` con el motor de `HEAD` por `git archive`, en embebido y sidecar y en m1 y m2 (`base.out`,
   13:52). El plan es el «Fix propuesto», más los agregados de la revisión.
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: rojo contra el motor sin el arreglo (`red.out`), contra la vuelta 1 (`red2.out`) y contra la vuelta 2
   (`red3.out`). Verde: 36 de 36 en los tres archivos, y 2482 de 2482 en `ci7.out`.
4. hecho: M1 a M10, rojas sobre una copia de `ops copy` en verde antes de mutar (24 de 24), después del último cambio
   de código (`mutations3-final.out`, 14:40:45). La M11 que sobrevivía (contraste) se contestó con una aserción y
   quedó roja.
5. hecho: se quita el freno de `plan-first` sobre el árbol. La aserción de ausencia (que «cambia el producto sin plan»
   no sale para la carpeta propia) la pone roja M7, que devuelve lo quitado. La sonda de `HEAD` y la final, lado a
   lado, normalizadas, difieren en sus exits sólo en las seis líneas de arriba. Sin la clave `tasks`, el mensaje entero es idéntico.
6. hecho: el shim `guard-files.sh` instalado en bancos de dos máquinas, en embebido y sidecar, con el payload por
   stdin. Lo viejo se fue: el mensaje «cambia el producto sin plan» ya no sale para la carpeta propia en sidecar.
7. no aplica: la conducta es de un guard, que no depende de un modelo. Se midió por su shim con la entrada que le da el
   runner (`cwd`, `tool_name`, `tool_input`). El caso no pedía una corrida real: su reproducción es esa misma sonda
   por el shim. La sesión real queda en «Sin probar».
8. hecho: corrieron embebido y sidecar, sesión y subagente, WIP en IDLE y con plan, sin la clave, shell, enlaces en las
   dos direcciones, `..` tras un enlace, el árbol entero enlazado, un banco por alias, raíces enlazadas, inexistentes y
   alias, y `TZ=Asia/Kolkata`. No corrió una sesión real ni otro sistema operativo. Mutaciones, sondas y la cadena de
   ci son posteriores al último cambio de código (14:39:11).
9. hecho: dos máquinas (m1 y m2), dos personas (ana y beto, cada una con tareas), dos modos y dos motores (`HEAD` y el
   final), en los mismos bancos.
10. hecho: `isProduct` lo llama sólo `planFirst`, y su firma suma parámetros opcionales. `treeZone` lo leen
    `boundary.js` (`beyond`, que no lee `named`) y `planFirst`, y ninguna prueba compara el objeto entero. El helper
    `sidecar` del 596 sigue llamándose igual. `plan-first.test.js` e `instance-worktree.test.js` siguen en verde.
11. hecho: la revisión independiente hizo tres pasadas. La 1 encontró dos retrocesos y la 2, uno, todos cerrados con
    prueba y mutación (M2, M8 y M10). La 3, sobre el código final, no encontró nada que impida entregar.
12. hecho: la pasada de quien cierra sobre los comentarios del diff entero, con un solapamiento anotado arriba, sin
    cambiar código.
13. hecho: `npm run ci` de quien coordina sobre el código final, el 2026-12-01: de 15:01 a 15:04 dio 2481 de 2482,
    con el único rojo en este mismo punto y el 16 pendientes; escritos los dos, de 15:04 a 15:08 dio 2482 de 2482.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, Causa raíz, Fix, la tabla, Decisiones,
    Tradeoffs, Contexto y Relacionados, más los tres retrocesos de la revisión.
15. hecho: nombra lo corrido, con su salida y su hora, lo que el enunciado no preveía, el hueco anotado, el fallo
    aislado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Corregido» de 0.125.0.