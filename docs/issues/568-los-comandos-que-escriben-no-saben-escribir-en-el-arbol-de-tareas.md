---
caso: 568
titulo: claim, release, done y worktree no saben escribir en el árbol de tareas
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.124.0
---

# 568 — `claim`, `release`, `done` y `worktree` escriben sólo en ops

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **alta**: es el punto 3 de la fase 1a del plan de equipos grandes
(`docs/plans/large-teams.md`, secciones 7 y 11); sin él, lo que la vista (caso 567) ofrece no se puede tomar ni cerrar.

## Resumen

Desde el 567 el motor lee el árbol, pero `ops context` cuenta sus tareas sin ofrecerlas, y `ops claim`, `ops worktree`
y `ops done` se niegan con ellas, porque escribirían en ops: el reclamo en `planning/claims/`, la entrada en
`planning/done/` y la edición del hito resuelta contra `planning/`.

## Reproducción

Con la instancia de la reproducción del 567, un hito personal en `<repo>-tasks/people/ana/backlog/propio.md` con la
tarea `ordenar-notas`, y `CAUCE_OWNER=ana@example.com`, la línea de base antes del primer cambio:

```
$ ops context planning
TASK   (sin tarea disponible)
TREE   2 tarea(s) del árbol de tareas: esta versión las lee y no las ofrece
$ ops claim planning ordenar-notas
ordenar-notas es del árbol de tareas (people/ana), y esta versión sólo lo lee: reclamarla, prepararla y cerrarla
desde el árbol todavía no se puede.          (exit 1)
$ ops runners planning
= ningún runner tiene trabajo abierto: arrancá con un id propio
$ ops release planning ordenar-notas
ordenar-notas no está tomada por nadie.      (exit 2)
$ ops done planning ordenar-notas --fields campos.txt
ordenar-notas es del árbol de tareas (people/ana), y esta versión sólo lo lee: …   (exit 1)
```

## Síntoma

La tarea propia del árbol se ve contada y no se puede trabajar.

## Causa raíz

`engine/cli/claims.js`, `engine/cli/done.js` y `engine/cli/worktree.js` escriben o leen con rutas armadas desde `root` (`CL.file(root, slug)`, el
`done/` de ops, `milestone.file` relativo a ops); el freno del 567 está en `V.fromTree` (`engine/planning/view.js`), y
`context` lo aplica a lo que ofrece.

## Fix propuesto

Lo que dice el plan para el punto 3 de la fase 1a, sin publicar todavía (publicar es la fase 1b), **sobre los hitos
personales** (`people/<yo>/backlog/`):

- **La reserva de una tarea** va a `people/<yo>/claims/<slug>.md`, con el formato de hoy y `owner` = la clave de la
  persona (caso 566). La cola y el invariante «un runner, una tarea» ya la leen por la vista; `runners` la lista.
- **`release`** la suelta desde donde vive.
- **`done`** escribe `done/<slug>.md` en la raíz del árbol con `owner`, y **no edita el hito ni cierra la épica**: las
  dos quitas de la sección 11 del plan, cada una con su aserción de ausencia vista en rojo. Lo hecho se lee de la unión
  (caso 567), así que la tarea deja de ofrecerse sin tocar el hito.
- **`context` vuelve a ofrecer** las tareas de los hitos personales, y `worktree` a prepararlas.
- Sin la clave `tasks`, la salida de cada comando es la de hoy, comparada lado a lado.

**Lo que no va acá**, con dónde va:

- Las tareas de un hito **de equipo o global** siguen sin ofrecerse ni tomarse: dos personas reservando tareas del
  mismo hito compartido no se verían entre sí (cada reserva vive en su carpeta), y lo que lo evita es reclamar el hito
  entero, `claims/<hito>.md`, que el plan pone en la fase 1b (punto 7) junto con `--here`, el cierre de quien revisa y
  quién espera.
- Los workflows que escriben inbox y acciones humanas en el alcance de la persona: caso 569, porque cambia lo que se le
  dicta a un agente y se prueba con una corrida real.
- «Está en BACKLOG y DONE» como aviso: lo dice `check`, que todavía no lee el árbol (fase 1b, punto 5).

## Tradeoffs

- Son dos quitas (sección 11): cada una lleva su comparación antes/después y su aserción de ausencia. La tarea cerrada
  queda en su hito hasta que alguien lo archive, y eso no la vuelve a ofrecer porque la cola filtra por la unión de
  `done/`.
- Hasta la fase 1b nada de esto sale de la máquina: el árbol se escribe y no se publica.

## Contexto de descubrimiento

Construcción de la fase 1a del plan de equipos grandes, 2026-11-24; el freno del 567 lo deja abierto a propósito.

## Relacionados

- 566, el registro que da la clave de `owner`.
- 567, la vista que ofrece las tareas que éste aprende a escribir.
- 569, los workflows que escriben inbox y acciones humanas.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **La reserva en `people/<yo>/claims/` con `owner` = la clave**: se hizo. La cola, el invariante «un runner, una
  tarea» (que une ops y árbol) y `runners` la leen por la vista.
- **`release` la suelta desde donde vive**: se hizo.
- **`done` en la raíz del árbol con `owner`, sin editar el hito ni cerrar la épica**: se hizo. `owner` entra al
  vocabulario de la entrada (`parser.js`, `close.js`), opcional y escrito sólo por el motor. La épica no se cierra
  porque `done` mira sólo lo hecho de ops; un guard propio sobre eso sobraba —su mutación sobrevivía— y se quitó: la
  razón quedó en esa lectura, que es la que se mutó.
- **`context` y `worktree` sobre los hitos propios**: se hizo.
- **Sin la clave, la salida de hoy**: se hizo, comparado lado a lado (abajo).
- **Lo que no va acá**: los hitos compartidos, al punto 7 de la fase 1b del plan; los workflows, al 569, que existe;
  «está en BACKLOG y DONE», con el `check` sobre el árbol de la fase 1b.
- **Tradeoffs**: las dos quitas tienen su aserción de ausencia (el hito y la épica, byte a byte iguales después de
  `done`), vista en rojo por mutación; la tarea cerrada queda en su hito y no se ofrece, comprobado.

Lo corrido, todo con el código final:

- La línea de base, pegada en «Reproducción», y el recorrido entero sobre la misma instancia, con dos runners de la
  misma persona: `context` ofrece `ordenar-notas`; `claim` la reserva en el árbol; desde `r2`, `context` la muestra
  como `TAKEN ordenar-notas (ana — vos, desde otro runner)` y `release` contesta «la tenés vos… desde el runner r1»;
  `runners` la lista; `done` escribe `../acme-ops-tasks/done/ordenar-notas.md` con `owner: ana`, suelta la reserva y
  sale con 0, con el hito igual; después `context` no la ofrece, `claim` y `worktree` responden «ya está cerrada», y
  `claim cobrar-tarjeta` (de `teams/pagos`) se niega.
- `worktree` sobre una tarea propia, con un repositorio real: arma `acme-limpiar` en `task/limpiar`, y `taskTrees`
  —lo que usan los guards— lo abre porque `claimed()` ve la reserva del árbol.
- Sin la clave, ocho comandos sobre el banco `tarea` con el motor de HEAD (`54540f0b`, extraído con `git archive`) y el
  final, cada uno en su copia: `context` en texto y JSON, `runners --json`, `tree --json`, `check`, `release` y `done`
  por su camino de éxito, y `claim` desde otro runner. Salidas y `planning/` resultantes idénticos. Una primera tanda
  de esta comparación usó por error el motor de antes del 567; se repitió contra HEAD.
- `test/planning/tree-writes.test.js`, 5 pruebas nuevas, y una de `view.test.js` reescrita a la frontera nueva.
- Mutaciones en una copia, sobre el código final: 25, las 25 rojas (dónde viven la reserva y la entrada de `done`, el
  dueño, la edición del hito contra la base del árbol, la lectura de lo hecho para la épica, `release`, `runners`, el
  reparto de `context`, el `owner` de la entrada en `close.js` y en el parser, los frenos de lo compartido en `claim`,
  `done` y `worktree`, el freno de lo cerrado en `claim` y `worktree`, `--closed` en `check`, `claimed()` de los
  guards, el «vos» de `context` y de `release`, las dos rutas de los mensajes y la ruta que imprime `done`). Tres de
  ellas las propuso el contraste del cierre y sobrevivían; se les sumó su caso.
- El contraste del cierre (2026-11-27, `contraste-566-568.md` del scratchpad) repitió la línea de base con el motor
  anterior (`0ca8e854`) y el recorrido entero con el actual, con el mismo resultado; `tree-writes.test.js` contra
  `0ca8e854` da 5 de 5 en rojo por conducta, no por carga (`null.slug`, exit 1 en vez de 0, el mensaje «es del
  árbol…»). De las 25 mutaciones rehízo 10, todas rojas.

Lo que el enunciado no preveía, y salió al probar:

- La prueba real encontró que `done` terminaba en exit 1: corre `check --closed <slug>`, y `check` buscaba la entrada
  sólo en ops. `--closed` lee ahora la unión.
- La revisión independiente encontró que `claim` y `worktree` tomaban una tarea propia ya cerrada (queda en su hito por
  diseño), que los guards no abrían el worktree de una tarea reservada en el árbol (`claimed()` de
  `engine/core/task-trees.js` leía sólo ops), y que `context` mostraba como ajena la reserva propia hecha desde otro
  runner (clave contra email). Los tres se arreglaron con su prueba. `claimed()` lee el árbol sólo con la clave, así
  que sin ella un guard no gasta nada más; con ella puede lanzar `git` para saber quién es «yo», y el encabezado de
  `task-trees.js` lo dice.
- La puerta de cobertura marcó la rama nueva de los mensajes «borrá … a mano» sin prueba; la tiene.
- El contraste del cierre encontró sin prueba `release` desde otro runner sobre una reserva propia, la ruta que imprime
  `done` y el invariante con reservas en ops y en el árbol a la vez; los tres la tienen.

- **Corregido después por el 600** (resuelto en 0.125.0): «`done` … sin editar el hito ni cerrar la épica» y «la épica
  no se cierra porque `done` mira sólo lo hecho de ops» valían sólo para una tarea del árbol que es una historia todavía
  no consolidada en ops. Con las historias ya consolidadas, una tarea del árbol que cita la épica sin ser una de sus
  historias —o volver a cerrar una historia ya consolidada— la cerraba desde el árbol. La mutación del guard sobrevivía
  por falta de ese caso, no porque el guard sobrara. El 600 suma `!tree` a la condición, con su prueba.

Queda anotado, sin peso para un caso propio: en `worktree`, una reserva ajena sobre una tarea propia cerrada responde
«la tomó X» antes que «ya está cerrada»; `runners` muestra el dueño como clave en lo del árbol y como email en lo de
ops; `context` dice `CLAIM tuya desde el reclamo (<email>)` aunque la reserva guarde la clave; y `check` todavía no
valida las reservas del árbol ni avisa las viejas, que es del `check` sobre el árbol de la fase 1b.

**Sin probar:** nada.

### Lista de cierre

1. hecho: la línea de base sobre la tarea propia, pegada en «Reproducción», guardada antes del primer cambio.
2. hecho: rama `feat/large-teams`.
3. hecho: de otra forma que la pedida, sin rojo previo para las pruebas nuevas, escritas junto al código; el rojo que
   muestra que miran lo que nombran es el de las 25 mutaciones, y el de `--closed` lo vio primero la prueba real.
   Contra el motor anterior (`0ca8e854`), `tree-writes.test.js` da 5 de 5 en rojo por conducta (contraste del cierre).
4. hecho: 25 mutaciones en una copia sobre el código final, las 25 rojas; de las que sobrevivieron en el camino, el
   guard de la épica sobraba y se quitó, y las tres del contraste sumaron su caso.
5. hecho: las dos quitas con su aserción de ausencia, roja por mutación; y ocho comandos lado a lado sin la clave,
   idénticos en salida y en lo que escriben, contra el motor de HEAD.
6. hecho: el recorrido entero en una instancia real con el motor final, sin dobles; lo viejo (la negativa sobre lo
   propio) ya no está.
7. no aplica: no depende de un modelo, un runner ni un sistema externo; los workflows, que sí, son el 569. El cambio
   vuelve a ofrecerle tareas del árbol a `autobuild` (`context`, después `claim` y `done`), y ese camino por el
   workflow no se corrió acá: lo cubre el 569, con `autobuild-tree.test.js` y su corrida real.
8. hecho: pruebas, mutaciones, comparación y recorrido real corrieron con el código final; el primer recorrido real y
   la primera comparación fueron anteriores y se repitieron.
9. hecho: dos runners de la misma persona sobre una reserva (`claim`, `release` y `context` la reconocen como propia),
   reservas en ops y en el árbol a la vez para el invariante «un runner, una tarea», y una reserva con el dueño de otra
   persona en la carpeta propia. Dos personas escribiendo sobre el mismo árbol no se ejerció, y es correcto: lo
   compartido se niega, y publicar es de la fase 1b.
10. hecho: dependían `claimed()` de los guards (corregido), `check --closed` (corregido), `readDone` y sus consumidores
    del campo nuevo (ninguno serializa la entrada entera), `runners`, `context` y los mensajes de `claim`/`release`.
    `check` sigue validando sólo las reservas de ops (`CL.read` en `validate.js`), declarado para la fase 1b.
11. hecho: dos pasadas de revisión independiente; la segunda, sin nada que impida entregar. Después sólo se sumaron
    pruebas (los mensajes y lo que encontró el contraste) y se corrigió el comentario que la segunda señaló; el código
    no cambió.
12. hecho: pasada de comentarios sobre el diff: un guard sobrante salió con su comentario, y el encabezado de
    `task-trees.js` se corrigió; la puerta de comentarios pasa.
13. hecho: `npm run ci` con los archivos nuevos stageados, 2015 de 2015 al cerrar; y sobre el árbol final del 2026-11-27, terminado a las 15:06 UTC después del último cambio de código, 2060 de 2060, exit 0 (`ci-final-1127.txt` y `.rc` del scratchpad).
14. hecho: este cierre recorre el Fix propuesto, lo que no va acá, los Tradeoffs y lo que agregaron la prueba real y
    las revisiones.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.125.0.
