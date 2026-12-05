---
caso: 636
titulo: los árboles de una revisión cerrada se acumulan y nada los nombra
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 636 — Los árboles de una revisión cerrada se acumulan y nada los nombra

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: no rompe nada, pero cada revisión deja un checkout entero
del repositorio. En un equipo grande son decenas por persona y por mes, y nadie los ve. Es la segunda mitad del
punto 18 de la fase 4 (`docs/plans/large-teams.md:723-725`).

## Resumen

`ops review-take` arma el árbol de la revisión al lado del repositorio, `<repo>-<tarea>`, con
`git worktree add --detach` (`engine/cli/review-take.js:106-122`). Cuando la revisión se cierra, el guard deja de
abrirlo (casos 605 y 627), pero el árbol queda en disco y registrado como worktree. Nada lo borra: el único
`worktree remove` del motor es el de las líneas (`engine/cli/lines-join.js:170-177`, `:354`, y
`engine/cli/worktree.js:82` para uno que ya no está en disco). Tampoco `context` ni `check` lo nombran.

## Reproducción

El banco de la sesión real del 634 (`/var/tmp/cauce-run-634`, dos máquinas en sidecar, motor del índice de
`2518d5ea`): beto revisó `multiplicar` con `/autobuild pagos --role review --task multiplicar`, y la revisión cerró
con `done/multiplicar.md` publicado. Después, en m2:

```
$ git -C m2/app worktree list
/var/tmp/cauce-run-634/m2/app             9ef6e74 [main]
/var/tmp/cauce-run-634/m2/app-multiplicar 753d548 (detached HEAD)
/var/tmp/cauce-run-634/m2/lines/pagos/app 9ef6e74 [line/beto-pagos]
$ ops context ops/planning | grep -i 'multiplicar\|app-'      # nada
$ ops check ops/planning | grep -i 'multiplicar\|app-'        # nada
```

El WIP de beto sigue en `phase: Review`, `status: IDLE`, con `tree: …/m2/app-multiplicar`.

## Causa raíz

Lo que arma la revisión no tiene contraparte que la desarme. El plan lo dejó escrito como pregunta abierta: «Y quién
borra los árboles `<repo>-<tarea>` que deja `ops review-take`: hoy nada» (`docs/plans/large-teams.md:723-725`).

## Fix propuesto

Es un borrado, así que rige R23: se decide y se destruye por separado, y sólo se borra lo que se comprueba
desechable.

1. **Quien cierra la revisión en su máquina, la desarma.** `ops done … --reviewer` es el acto que termina la
   revisión, en la máquina donde está su árbol. Ahí borra `<repo>-<tarea>` si se cumplen las cuatro: está
   registrado como worktree de ese repositorio, está al lado de un repositorio de `workspaceRoots`, está limpio
   (`git status --porcelain` vacío) y su HEAD es el `commit:` del WIP. Si falta una, no borra y dice cuál y con
   qué se retira a mano.
2. **Lo que cerró otra persona (627) lo avisa `check`**: «el árbol de la revisión de `<tarea>` sigue en `<ruta>`,
   y la tarea ya cerró; retiralo con `git -C <repo> worktree remove <ruta>`». No lo borra: la máquina no hizo el
   cierre, y el árbol puede tener trabajo de quien revisaba.
3. **La función que decide no borra** y se prueba con rutas peligrosas —el checkout principal, el home, la raíz—;
   la que borra recibe sólo lo que la primera aprobó.

## Decisiones

- **Decidido** (Manuel, 2026-12-03), como se recomendaba: el borrado va en `ops done --reviewer`, que es el acto que
  cierra y corre en la máquina del árbol, y no en el cierre del día. El cierre del día corre en un hook desprendido, donde un borrado
  que sale mal nadie lo ve.

## Tradeoffs

- Borrar en `ops done` suma un paso que puede fallar a un comando que hoy sólo escribe: la regla es que un árbol
  que no se puede borrar no impide cerrar, sólo avisa.
- Un árbol sucio queda para siempre si nadie hace caso del aviso. Se prefiere eso a borrar trabajo.

## Contexto de descubrimiento

La sesión real que cerró el 634, el 2026-12-03, mirando qué quedaba en disco después del cierre.

## Relacionados

- 605, 627: el guard cierra el árbol de una revisión cerrada.
- 634: la revisión dentro de una línea, que es donde se midió.
- 637, 638: la misma tanda de la fase 4.

## Cierre

Construido en `feat/large-teams` sobre `f2f17dfe` el 2026-12-03, en la misma tanda que el 637 y la reapertura del 634.

- `engine/core/review-trees.js`:
  - `keepReason` decide sin tocar nada;
  - `remove` corre `git worktree remove` sin `--force`;
  - `retire` es lo que llama el cierre;
  - `leftover` arma el aviso de `check`.
- `ops done --reviewer` (`engine/cli/done-review.js`) llama a `retire` después de escribir el cierre, con el `service` y
  el `commit` del WIP que la revisión dejó.
- `check` (`engine/cli/validate.js`) avisa con `leftover` cuando hay árbol de tareas.

Recorrido del caso:

- **Prioridad, Resumen y Reproducción.** Hechos. Las citas de `review-take.js` y `lines-join.js` se abrieron. La
  reproducción es la del banco del 634, y se volvió a ver en `f4/probe636.out` antes del cierre, con los tres
  worktrees.
- **Causa raíz.** Cierta.
- **Fix, punto 1.** Hecho, con más condiciones que las cuatro del enunciado. El árbol tiene que:
  - estar en `treeOf(repo, tarea)` del repositorio del servicio, que es lo que «al lado de un repositorio de
    `workspaceRoots`» quería decir;
  - no ser un enlace;
  - no ser el checkout principal y estar registrado;
  - estar suelto;
  - tener su HEAD en el `commit` del WIP;
  - tener ese commit alcanzado por un ref;
  - y no tener cambios.

  Si falta una, no borra, dice cuál y da el comando.
- **Fix, punto 2.** Hecho. El aviso sale sólo para una tarea cerrada y un árbol suelto con el nombre `<repo>-<tarea>`.
- **Fix, punto 3.** Hecho. La prueba pasa a `keepReason` el repositorio, el home, `/`, otra carpeta,
  `<repo>-otra` y un worktree suelto con otro nombre, y comprueba que todo sigue en disco.
- **Decisión.** Aplicada: en `ops done --reviewer`.
- **Tradeoffs.** Un árbol que no se puede borrar no impide cerrar: el cierre sale con su aviso (prueba del árbol con
  cambios). Un árbol sucio se queda con su aviso.

Lo que el enunciado no preveía:

- **El cierre con `--line` no existía.** `ops done --reviewer` rechazaba `--line`, así que dentro de una línea no había
  cierre que desarmara nada. Es el hueco que reabre el 634, y se arregló junto.
- **Lo ignorado se va con el árbol** (1.ª revisión, comprobado con git 2.53.0: `status --porcelain` vacío y
  `worktree remove` borró un `.env` ignorado). Se dejó así: ahí viven las dependencias instaladas adentro, y exigir
  que no haya nada ignorado no lo retiraría nunca. Es lo mismo que hace `lines-join`. El comentario de `remove` decía
  lo contrario y se corrigió.
- **Un árbol que se movió del commit revisado** puede traer commits de quien revisaba sobre un HEAD suelto, y
  retirarlo los dejaría sin ref. El motivo ahora dice «mirá sus commits antes de retirarlo».
- **Opinables anotados, sin aplicar** (1.ª revisión):
  - `tops` no recorre una raíz declarada que sea subcarpeta de un repositorio ni un worktree enlazado, así que ese aviso
    se pierde, sin daño;
  - `retire` puede sacarle el árbol a una sesión que tenga ahí su carpeta de trabajo;
  - con la línea retirada después del `review-take`, `--line` falla. Sin él, el WIP de la línea queda activo y el árbol
    no se retira, y lo avisan `staleWips` y `leftover`.

Probado:

- Línea de base: la reproducción de arriba. Después del cierre, `app-multiplicar` seguía registrado y `context` y
  `check` no lo nombraban.
- Después: `f4/contrast/probe636.redo.out`, sobre el código final (`f4/probe636.out` era anterior al último cambio de
  `review-trees.js` y da lo mismo), en un banco nuevo de dos máquinas (`/var/tmp/cauce-run-636`) con la CLI instalada.
  - beto corre `review-take … --line pagos` y después `done … --line pagos --reviewer`;
  - el cierre dice «árbol de la revisión retirado: …/m2/app-multiplicar»;
  - `worktree list` ya no lo trae, y el WIP de la línea queda IDLE.
  - Lo viejo (el árbol que quedaba) se fue.
- Pruebas: `test/cli/review-tree-drop.test.js`, 5. Con el motor de HEAD el archivo no carga (`f4/contrast/base`).
- Mutaciones en una copia de `ops copy`: N2 a N5, N7, N8 y X2 a X6, rojas sobre el código final
  (`f4/mut-final2.out`). X2 a X6 (sin mirar el enlace, el registro, que esté suelto, el ref, y el filtro de suelto del
  aviso) las encontró el contraste: sobrevivían, y se contestaron con una prueba de los cuatro motivos y con el árbol
  en una rama en la del aviso. La primera vez sobrevivieron tres:
  - N5 y N8 sumaron casos: la ruta con otro nombre, y el aviso con la revisión abierta;
  - N6 mostró que la comprobación del checkout principal sobraba, porque `slice(1)` ya lo deja afuera, y se quitó.

**Sesión real de la tanda** (2026-12-03, USD 3,82, sesión `8b003fd9`, banco `/var/tmp/cauce-run-636` rehecho con el
motor final del índice; guion en `f4/run636.sh`, salidas en `f4/real/`): beto corrió
`claude -p '/autobuild pagos --role review --task multiplicar'` en m2.
- El cierre corrió `ops done … --line pagos --reviewer --runner-id …#line/pagos` una sola vez, y devolvió «✓ multiplicar
  cerrada como revisión de la tarea de ana» y «árbol de la revisión retirado: …/m2/app-multiplicar»
  (`f4/real/clerk-done.jsonl`). Hubo un intento antes que no llegó a correr: el permiso del banco frenó el
  `; echo "exit=$?"` que le había agregado el modelo. No lo frenó Cauce.
- Después, `worktree list` trae sólo el principal y el árbol de la línea (`f4/real/after.txt`), y el WIP de la línea
  queda `status: IDLE`.
- Lo viejo, la negativa «--reviewer no lleva --line», no aparece en ningún registro de la sesión.
- La corrida paró con `planning-uncommitted` por `.cauce/manifest.json` de ops, igual que en la sesión del 634: no es de
  esta tanda.

**Sin probar:** el retiro en Windows y macOS, y otro runner.

### Lista de cierre

1. hecho: la reproducción del banco del 634, con `worktree list`, `context` y `check`.
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: las pruebas, rojas antes de `review-trees.js` (el archivo no carga) y verdes después.
4. hecho: N2 a N8 y X2 a X6 en una copia, rojas sobre el código final (`f4/mut-final2.out`). Las que sobrevivieron se
   contestaron: N5, N8 y X2 a X6 con casos, y N6 quitando lo que sobraba.
5. hecho: lo que cambia es que el árbol se va, y la ausencia se asercia: no está en disco, `worktree list` no lo trae y
   el aviso deja de salir. Antes y después lado a lado: la reproducción y `f4/probe636.out`.
6. hecho: `f4/contrast/probe636.redo.out`, sobre el código final, en un banco sin dobles y por la CLI instalada.
7. hecho: la sesión real de la tanda (USD 3,82): el cierre de `autobuild` retiró el árbol de la revisión.
8. hecho: sidecar y embebido, el retiro, los siete motivos de quedarse (ruta, enlace, registro, rama, commit, ref y
   cambios), el aviso de un tercero con y sin rama, las rutas peligrosas y el cierre por `--line`.
9. hecho: dos máquinas y dos personas en `f4/contrast/probe636.redo.out`. El aviso de un tercero se prueba en una sola
   máquina, con el `done/` de otra persona escrito a mano: es lo que esa máquina ve cuando el cierre llega por el sync.
10. hecho: quien escribe el WIP de la revisión (`review-take`, sin cambios), `staleWips` de `check` y la suite de
    `done-reviewer`, en verde.
11. hecho: las pasadas de subagentes que no construyeron sobre la tanda 634-637 (informes en `f4/reviews.md`).
    - La 1.ª no encontró nada que impida entregar en el 636, y sus opinables están arriba.
    - La 3.ª revisó lo que cambió después (el comentario de `remove`, el motivo y `slice(1)`), y no encontró nada.
      Comprobó con git 2.53.0 que el principal sale primero también desde un worktree enlazado, con el principal
      borrado y en un repositorio bare. También comprobó que `worktree remove` sin `--force` se niega con un archivo
      sin rastrear y retira con `node_modules/` ignorado.
12. hecho: pasada de comentarios. Encabezado de `review-trees.js`, `keepReason`, `remove`, `tops`, y el del aviso de
    `validate.js`.
13. hecho: `npm run ci` sobre el estado final (`f4/ci5.log`).
14. hecho: recorre Prioridad, Resumen, Reproducción, Causa raíz, los tres puntos del Fix, la decisión y los dos
    Tradeoffs. Relacionados no pide nada.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` en el frontmatter y el encabezado, `resuelto-en: 0.125.0` y la entrada en «Agregado» de 0.125.0.
