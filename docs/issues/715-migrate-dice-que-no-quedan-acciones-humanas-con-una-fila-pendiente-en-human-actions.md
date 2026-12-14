---
caso: 715
titulo: migrate dice que no quedan acciones humanas pendientes con una fila pendiente en HUMAN_ACTIONS.md
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 715 — `migrate` dice que no quedan acciones humanas pendientes con una fila pendiente en `HUMAN_ACTIONS.md`

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: la fila sigue bloqueando su tarea y `ops human` y `ops context`
la muestran, así que no se pierde trabajo ni se destraba nada que no debía. Lo que falla es lo que se le dice a quien migra.
Sube a **media** si una instancia que prende el árbol llega con filas pendientes en la tabla y alguien las da por migradas.

## Resumen

Con el modo de tareas prendido, `ops tasks migrate` lleva al árbol las acciones pendientes de `human/` y deja en ops
`HUMAN_ACTIONS.md`, como decidió el caso 638 (Fix, punto 2). Pero no lo dice:

- sin nada de `human/` por llevar, contesta «no tiene … ni acciones humanas pendientes: no hay nada que migrar»,
  con una fila `pendiente` en la tabla;
- la lista de lo que se queda a propósito (`stays`) cuenta las viñetas sin nombre, los archivos de inbox sin nombre y
  las acciones resueltas, y no esas filas;
- `check` no las nombra ni antes ni después de migrar. Eso sí es coherente con su aviso, que cuenta lo que `migrate`
  llevaría. Pero la guía del molde, `planning/delivery/tasks.md:75-76`, promete «Mientras quede algo, `check` lo avisa».

**Qué se pierde en una migración real.** No se pierde el bloqueo: `pendingHumanActions` (`engine/planning/state.js:29-38`)
lee todos los alcances, el de ops incluido (`engine/planning/view.js:126-137`), y `claim` la sigue respetando
(`engine/cli/claims.js:92`). Se pierden tres cosas:

1. **El aviso.** Quien migra lee que no queda nada, y `check` se queda en silencio. Nada lo lleva a esa fila.
2. **El destinatario.** La fila no tiene `for:`, porque la tabla no tiene esa columna. En `context` sale como
   `HUMAN  cobrar: …` sin «(para vos)», mientras la que vino de `human/` sale con él. Lo que el caso 611 agregó
   para el árbol, que la acción diga para quién es, no le llega.
3. **Dónde se resuelve.** Sigue en ops, en un agregado que la guía dice que en el árbol no existe
   (`tasks.md:98`). Se resuelve editando ops por PR, cosa que ninguna salida dice.

## Reproducción

Banco con el paquete publicado (`npm install @ingeniomaps/cauce@0.125.1` en `$B/pkg`, con `B=/var/tmp/cauce-case-715`), una
instancia sidecar con la clave `tasks` y una persona, armada como `machines()` de `test/support/tasks-bench.js`:

    git init -q --bare -b main $R/ops.git
    ops init $R/m1/acme-ops --name acme --mode sidecar --no-install
    # ops.config.json: "tasks": { "repo": "$R/ops.git", "branch": "tasks", "closing": "23:59" }
    # organization/people.json: { "people": { "ana": { "ids": ["ana@example.com"], "teams": ["pagos"] } } }
    git init -b main; commit; git remote add origin $R/ops.git; git push origin main
    ops tasks init $R/m1/acme-ops            # y un commit semilla empujado en acme-ops-tasks
    export CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1
    # planning/human/clave.md: task: cobrar, status: pendiente
    # planning/HUMAN_ACTIONS.md: | cobrar | pendiente | Ready | Abrir la cuenta del proveedor. |
    git commit
    ops human planning; ops check planning; ops tasks migrate . --to people/ana
    ops tasks migrate . --to people/ana --apply; git commit
    ops tasks migrate . --to people/ana; ops check planning; ops human planning; ops context planning

## Síntoma

    $ ops human planning   # antes
    | cobrar | pendiente | Ready | Abrir la cuenta del proveedor. | HUMAN_ACTIONS.md | ops |
    | cobrar | pendiente |  | Pedir la clave del proveedor. | human/clave.md | ops |
    $ ops check planning   # antes
    ⚠ el planning/ de ops tiene 1 acción(es) humana(s) pendiente(s) con el modo de tareas prendido: …
    $ ops tasks migrate --to people/ana
    1 elemento(s) del planning/ de ops irían al árbol:
      human/clave.md → people/ana/human/clave.md, con for: ana (no decía para quién)
    No se escribió nada. Para moverlos, el mismo comando con --apply.
    $ ops tasks migrate --to people/ana --apply
    ✓ 1 elemento(s) publicados en el árbol de tareas:
      human/clave.md → people/ana/human/clave.md, con for: ana (no decía para quién)
    Los saqué del planning/ de ops (planning/human/clave.md): commitealo en ops; el push es tuyo.
    $ ops tasks migrate --to people/ana   # después
    = el planning/ de ops no tiene hitos en cola, entradas de inbox ni acciones humanas pendientes: no hay nada que migrar
    exit=0
    $ ops check planning   # después
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
    $ ops human planning   # después
    | cobrar | pendiente | Ready | Abrir la cuenta del proveedor. | HUMAN_ACTIONS.md | ops |
    | cobrar | pendiente |  | Pedir la clave del proveedor. | people/ana/human/clave.md | people/ana |
    $ ops context planning
    HUMAN  cobrar: Abrir la cuenta del proveedor.
    HUMAN  cobrar: Pedir la clave del proveedor. (para vos)

Ninguna de las tres salidas de `migrate` nombra la fila: ni la vista previa ni el `--apply`, que tampoco la pone entre lo
que se queda.

## Causa raíz

- `engine/cli/tasks-migrate.js:62-70` (`notes`): lee `INBOX.md`, `inbox/` y los archivos de `human/`. La tabla no entra.
- `engine/cli/tasks-migrate.js:81-84` (`stays`): su comentario dice que existe «para que no parezca olvidado» y cuenta
  tres cosas, sin las filas pendientes de la tabla.
- `engine/cli/tasks-migrate.js:124-126`: sin movimientos, afirma «ni acciones humanas pendientes» sin haber mirado la
  tabla. Y `:145` repite `stays` después del `--apply`, con el mismo hueco.
- `engine/cli/validate.js:362`: `humanActions.filter((row) => row.file && …)`. Es a propósito: el aviso cuenta lo que
  `migrate` llevaría (comentario de `:357-358`), y la tabla no se lleva.
- `template/planning/delivery/tasks.md:75-76`: «Mientras quede algo, `check` lo avisa», sin decir que «algo» es lo que
  `migrate` mueve.

## Fix propuesto

1. `notes` cuenta las filas pendientes de la tabla: `HA.read(root)` filtrado por `!row.file && !row.resolved`.
2. `stays` suma una línea: «N fila(s) pendiente(s) de `HUMAN_ACTIONS.md` quedan en ops: siguen bloqueando y se resuelven
   ahí, por PR».
3. El mensaje de `:125-126` deja de afirmar lo que no miró: «no hay nada que migrar», y después `stays`.
4. `tasks.md:75-76`: «Mientras quede algo que `migrate` llevaría, `check` lo avisa; lo que se queda en ops a propósito,
   lo dice `migrate`».
5. `check` no cambia. Contar la tabla en su aviso lo dejaría prendido para siempre, porque `migrate` nunca la vacía, y ese
   aviso pide justamente migrar.

Mutación a declarar: quitar la línea nueva de `stays` tiene que poner roja una prueba de `tasks-migrate-notes.test.js` que
siembra una fila pendiente en la tabla y busca la línea en la salida de las dos variantes, con y sin `--apply`.

## Tradeoffs

- La salida de `migrate` suma una línea en las instancias que tengan la tabla con filas pendientes. Es la dirección del
  caso: hoy esa instancia no se entera.
- Quién depende: `tasks-migrate-notes.test.js` compara salidas con regex que no anclan el final, así que una línea más no
  las rompe. No se corrió. `MG.plan` (`engine/planning/migrate.js:69`) es puro y recibe lo que `notes` le da, así que el
  conteo puede ir por fuera de él sin tocarlo.
- `tasks.md` es de `SYSTEM_FILES` (`engine/core/ownership.js:45`), así que la corrección baja a todas las instancias con
  `upgrade`.

## Decisión

Decidido el 2026-12-11 con la recomendación del caso: `migrate` no convierte las filas de `HUMAN_ACTIONS.md` en archivos del árbol; las nombra en lo que queda en ops, y se corrige la guía.

Lo que se planteaba:

**¿`migrate` convierte las filas pendientes de la tabla en archivos del árbol?** Reabre el punto 2 del caso 638, que las
dejó en ops porque son un agregado. Llevarlas daría un `for:` y un alcance, que es lo único que de verdad se pierde. A
cambio, `migrate` tendría que reescribir `HUMAN_ACTIONS.md` sacándole filas, en un archivo que una fusión por unión ya
corrompió antes (`engine/planning/human-actions.js:6-10`).

**Recomendación: no.** El arreglo de arriba lo dice sin cambiar qué se mueve. Si una instancia quiere llevarlas, las pasa a
`human/` a mano y la próxima `migrate` las lleva. `template/planning/human/README.md:51` dice que «no hace falta
mudarlas», y sigue siendo cierto: bloquean igual. Lo que pierden en el árbol es el destinatario.

## Contexto de descubrimiento

Prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11), grupo de tareas y personas, al medir el caso 638.
Reproducido de nuevo para este caso en un banco propio, con la salida de arriba. El grupo lo midió además con prosa y una
viñeta sin nombre en `INBOX.md`, que también se quedan; esas sí las nombra `stays`.

## Relacionados

- 638: la migración del inbox y de las acciones humanas. Decidió que `HUMAN_ACTIONS.md` se queda.
- 717: la entrada del CHANGELOG del 638 («`check` las cuenta mientras queden») se lee como si contara esto.
- 611: el `for:` de una acción en el árbol, que una fila de la tabla no tiene.
- 351: el paso de la tabla a un archivo por acción.
## Cierre

- **Decisión, `migrate` no convierte las filas:** se cumplió. `HUMAN_ACTIONS.md` no se toca: la prueba comprueba que la
  fila sigue en la tabla después del `--apply`.
- **Fix 1, contar las filas pendientes de la tabla:** se hizo distinto, por fuera de `notes`. `planned`
  (`engine/cli/tasks-migrate.js`) cuenta `HA.read(root)` filtrado por `!row.file && !row.resolved` y lo
  devuelve como `table`. `MG.plan` no lo recibe. Es lo que el tradeoff del caso anticipaba: `notes` alimenta a `plan`,
  que es puro, y el conteo no es de lo que se mueve. Una fila con un estado fuera del vocabulario cuenta, porque
  bloquea igual (ver «Revisión independiente»).
- **Fix 2, la línea de `stays`:** se hizo, con el texto del caso: «N fila(s) pendiente(s) de HUMAN_ACTIONS.md quedan en
  ops: siguen bloqueando y se resuelven ahí, por PR». Sale en las tres salidas: la vista previa, el `--apply` y la que
  ya no tiene nada que mover.
- **Fix 3, el mensaje sin movimientos:** se hizo. Dice «= no hay nada que migrar del planning/ de ops» y después
  `stays`. `test/cli/tasks-migrate.test.js:136` fijaba el texto viejo: se actualizó, diciendo por qué.
- **Fix 4, la guía `tasks.md:75-76`:** se hizo. «Mientras quede algo que `migrate` llevaría, `check` lo avisa. Lo que se
  queda en ops a propósito lo dice `migrate`: las filas pendientes de `HUMAN_ACTIONS.md` siguen bloqueando y se
  resuelven ahí, por PR.» Baja a las instancias con `upgrade` (`SYSTEM_FILES`).
- **Fix 5, `check` no cambia:** no cambió. Con la fila pendiente, después de migrar sigue en «✓ planning válido».
- **Mutación declarada en el caso:** se corrió. Sin la línea nueva de `stays`, la prueba de `tasks-migrate-notes.test.js`
  se pone roja (`mut-715-1.txt`).
- **Tradeoff, una línea más en la salida:** se cumplió. Las pruebas de `tasks-migrate-notes.test.js` siguieron verdes,
  como anticipaba el caso, que no las había corrido. La única que fijaba un texto es la de `tasks-migrate.test.js`, que
  no era de las que nombraba.
- **Tradeoff, `MG.plan` puro:** no se tocó.
- **Tradeoff, `tasks.md` baja con `upgrade`:** sí, y es el texto de arriba.

Lo que el enunciado no preveía: `tasks-migrate.test.js:136` fijaba la frase que el caso corrige. No estaba entre los
dependientes que nombraba.

Probado:

- **Línea de base** (`base-715.txt` del scratchpad), con el motor de `1bec2843` en una instancia sidecar con la clave
  `tasks`: una fila `pendiente` en `HUMAN_ACTIONS.md` y una acción en `human/`. La vista previa y el `--apply` no nombran
  la fila. Después, `migrate` dice «no tiene hitos en cola, entradas de inbox ni acciones humanas pendientes», `check`
  pasa limpio, y `ops human` y `context` siguen mostrando la fila. Al final, las dos pruebas en rojo contra ese motor.
- **Después** (`real-715.txt`), y **repetido después del último cambio al código** (`real-715-final.txt`, 2026-12-11
  15:30 a 15:31, idéntico normalizando hashes y horas): las tres salidas de `migrate` traen «1 fila(s) pendiente(s) de
  HUMAN_ACTIONS.md quedan en ops: siguen bloqueando y se resuelven ahí, por PR». La última empieza por «= no hay nada
  que migrar del planning/ de ops». `check` sigue limpio, la fila sigue en `ops human` y en `context`, y la guía de la
  instancia lleva el texto nuevo.
- **Rojo y verde:** «migrate nombra las filas pendientes de HUMAN_ACTIONS.md que se quedan en ops, sin afirmar que no
  hay» (`test/cli/tasks-migrate-notes.test.js`) y «sin cola en ops no hay nada que migrar…»
  (`test/cli/tasks-migrate.test.js`). Las dos, rojas con el motor anterior y verdes con el nuevo.
- **Mutaciones**, en la copia verde, restauradas con respaldo y `diff`, todas en rojo (`mut-715-1.txt` a
  `mut-715-3.txt`): sin la línea de `stays`, que es la declarada; contando también las filas resueltas; y el mensaje
  viejo sin movimientos.

**Revisión independiente** (2026-12-11), lo que tocaba a este caso:

- **El conteo dejaba afuera una fila con un estado fuera del vocabulario**, que `pendingHumanActions` y `contracts.js`
  tratan como bloqueante. Ahora cuenta `!row.file && !row.resolved`. La prueba «migrate cuenta también la fila de
  HUMAN_ACTIONS.md con un estado fuera del vocabulario» (tabla con `pendiente`, `en espera` y `resuelta`, da 2) es roja
  con el motor anterior (`base-715.txt`, al final) y con la versión anterior de este arreglo (`rev715-rojo.txt`), y verde
  con el nuevo. La mutación 715-4, que vuelve a exigir `row.valid`, la pone roja. La 715-2 pasó a contar también las
  resueltas, y sigue roja.
- **Repetido después del último cambio al código:** `real-715-final.txt`, 2026-12-11 15:30, idéntico a `real-715.txt`
  normalizando hashes y horas.

**Sin probar:** nada de lo que el caso nombra.

### Lista de cierre

1. hecho: `base-715.txt`, el banco con el motor de `1bec2843`, con el rojo de las dos pruebas al final.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: las tres pruebas, rojas con el motor anterior y verdes con el nuevo.
4. hecho: cuatro mutaciones en una copia verde, la declarada incluida, todas en rojo y restauradas con respaldo y `diff`.
5. hecho: quita la afirmación «ni acciones humanas pendientes». La aserción de ausencia (`doesNotMatch(after.stdout, /ni
   acciones humanas pendientes/)`) se vio en rojo con la mutación 715-3. Y el banco de antes y de después, lado a lado.
6. hecho: el banco con el CLI y git reales, sin dobles. Se midió que la afirmación vieja se fue y que la fila sigue
   donde estaba.
7. no aplica: no depende de un modelo, de un runner ni de un sistema externo.
8. hecho: «Probado» dice qué corrió. La prueba real se repitió después del último cambio al código
   (`real-715-final.txt`).
9. no aplica: no coordina entre runners, raíces ni ramas. Es una instancia y su árbol.
10. hecho: `tasks-migrate.test.js:136` se actualizó. `tasks-migrate-notes.test.js` sigue verde. `MG.plan` no cambia.
    `validate.js` → `unmigrated` no cambia, como dice el punto 5. `human/README.md:51` sigue siendo cierto.
11. hecho: dos pasadas de revisión independiente; la primera halló un retroceso en 712 (borraba el aviso de ritmo de
    una urgent publicada) y cuatro menores, arreglados; la segunda, nada que impida entregar.
    Sondas: la primera, `p712.js`; la segunda, `p712b.js` y `rev-g4/` del scratchpad.
12. hecho: la pasada de comentarios, uno por uno: el del conteo en `planned` y los de las dos pruebas.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después de la última
    edición.
14. hecho: este cierre recorre la decisión, los cinco puntos del fix, la mutación declarada y los tres tradeoffs.
15. hecho: nombra lo que se corrió y lo que devolvió, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
