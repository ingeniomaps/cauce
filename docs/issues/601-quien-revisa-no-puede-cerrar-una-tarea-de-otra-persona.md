---
caso: 601
titulo: quien revisa no puede cerrar una tarea del árbol que construyó otra persona
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 601 — El cierre de quien revisa no existe en el árbol, y la revisión sólo se ve desde la máquina de quien construyó

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es parte del punto 7 de la fase 1b del plan de equipos
grandes (`docs/plans/large-teams.md`, §13), y una decisión tomada (§14, «Quien revisa cierra con `reviewer`»). Sin él,
`autobuild --role review` entre dos personas no cierra nada.

## Resumen

§7 («El cierre de quien revisa») dice que quien revisa crea la entrada de `done/` de una tarea en Review con `owner` de
quien tiene el hito y `reviewer` propio, y la publica como excepción declarada. Hoy `ops done` sólo cierra lo que está en
la vista de quien lo corre, así que la tarea del hito personal de otra persona no existe para quien revisa; y la marca de
que una tarea está en Review vive en el `wip/` de quien construyó, que es local (§6: `wip/` queda local).

## Reproducción

La receta del banco del 592, sin agregados (`dividir` está en `people/ana/backlog/propio.md`), desde
`/var/tmp/cauce-b592/acme-ops`. Motor de `feat/large-teams` en `56245dc6`, repetido sobre esa receta el 2026-11-27.
`ana` reserva `dividir` de su hito personal, y `beto`, en la misma máquina y el mismo árbol, intenta cerrarla, soltarla
y tomarla:

```
$ CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r3 ops claim planning dividir
✓ dividir tomada por ana
$ CAUCE_OWNER=beto@example.com CAUCE_RUNNER=r3 ops done planning dividir --fields ../campos.txt
dividir no está en la cola ni en done/: no hay qué cerrar.                (exit 2)
$ CAUCE_OWNER=beto@example.com CAUCE_RUNNER=r3 ops release planning dividir
dividir no está tomada por nadie.                                         (exit 2)
$ CAUCE_OWNER=beto@example.com CAUCE_RUNNER=r3 ops claim planning dividir
dividir no está en BACKLOG: sólo se toma trabajo ya promovido.            (exit 2)
```

Y lo que `check` dice de una reserva que quedó sobre una tarea ya cerrada: `ana` cierra `dividir`
(`CAUCE_RUNNER=r3 ops done planning dividir --fields ../campos.txt`, que suelta su reserva), y se vuelve a escribir a
mano `people/ana/claims/dividir.md` (`task: dividir`, `owner: ana`, `runner: r3`), que es lo que quedaría si quien
cierra fuera otra persona:

```
$ CAUCE_OWNER=ana@example.com ops check planning
✓ planning válido: 1 épica(s), 0 tarea(s) en cola, 0 terminada(s)
(exit 0)
```

Con un hito de equipo pasa antes: `ops done` se niega con «es de un hito compartido del árbol de tareas … esta versión
todavía no lo hace» (`tree-writes.test.js:176-186`), lo que resuelve el 592. (Nota del cierre: el 592 ya está
resuelto, y hoy esa negativa es la de `V.HELD`, que suma «Si la revisaste, cerrala con --reviewer.».)

## Síntoma

Quien revisa la tarea de otra persona no la ve, ni para cerrarla ni para soltar su reserva.

## Causa raíz

- `engine/cli/done.js:68-72`: la tarea se busca en `state.milestones`, que es la vista de quien corre (`V.scopes`,
  `engine/planning/view.js:83-94`: sólo `people/<yo>/`, sus equipos y lo global).
- `engine/cli/done.js:104`: el `owner` de la entrada es `V.ownerOf(milestone)`, la carpeta del hito; no hay campo
  `reviewer` (no está en el vocabulario de la entrada que el 568 amplió con `owner`).
- `engine/cli/claims.js:153-157`: soltar una reserva de una tarea ya en DONE lo admite cualquiera (caso 412), pero sólo
  sobre las reservas que la vista lee (`view.js:121-126`), que no incluyen las de otra persona.
- La revisión: `autobuild --role review` toma la tarea que dejó en `phase: Review` el WIP de la misma sesión
  (`automatization/workflows/autobuild.js:1089-1106`: «Quien revisa usa el mismo id que quien construyó»), y ese WIP está
  en `planning/wip/` de la máquina de quien construyó.

## Fix propuesto

Lo decidido (§7 y §14):

1. **`ops done --reviewer`**, explícito (decisión 2), busca la tarea en el árbol entero, con el lector del
   593, y escribe `done/<slug>.md` con `owner` = quien tiene el hito (la carpeta de un hito personal, o el `owner` del
   reclamo de un hito compartido, caso 592) y `reviewer` = la clave de quien revisa. La comprobación de integridad es que
   `owner` sea quien tiene el hito, no quien escribió el archivo (§7).
2. **La reserva ajena** (`people/<otro>/claims/<slug>.md`) no la toca quien revisa: no está en la tabla de §7 como
   excepción, y la tarea deja de ofrecerse por estar en `done/`. La suelta su dueño. Mientras tanto **nada lo dice**:
   `check` lee sólo las reservas de ops (`engine/cli/validate.js:199`, `CL.read(root)`), así que el aviso «ya está en
   DONE» (`engine/planning/claims.js:136-137`) no corre sobre las del árbol —medido arriba: `✓ planning válido`—; lo
   avisará `check` cuando lea el árbol (589). (Nota del cierre: lo avisa ya este caso, con su propio aviso en `check`.)
   La reserva tampoco bloquea al runner, porque `holding` excluye lo cerrado (`engine/cli/claims.js:66-67`).
3. **Se publica en el momento** por el canal del 593 (`publishOwn` del 598, `reason: 'waits'`: es una excepción
   declarada a la tabla de §7 y la está esperando quien construyó). La que deja pasar esa ruta es la excepción
   `done-reviewer` de `publishable` (598), y sólo con `reviewer` propio y `owner` de quien tiene el hito.
4. **`reviewer` entra al vocabulario de la entrada**, opcional y escrito sólo por el motor, como `owner` en el 568.
5. **Pasar a Review publica en el momento** (decisión 1): la reserva `people/<yo>/claims/<slug>.md` gana `phase: review`,
   la rama `task/<slug>` y el enlace al PR del producto (nota del cierre: lo escribe `ops review`, un comando nuevo, y
   la rama puede ser otra con `--branch`), y eso es una fila más de «algo que otro espera» en la tabla de «Cuándo
   publica» (§8). El código viaja como hoy: quien construyó empuja `task/<slug>` y abre el PR con la autorización de
   siempre (`runner.allowPush` o la orden de la persona, R10); no hay canal de push nuevo. Quien revisa lee el PR y, al
   aprobarlo, cierra con `ops done --reviewer`.
6. **Sin `--reviewer`**, una tarea ajena se niega diciendo de quién es (decisión 2).

**Sin la clave `tasks`**, `ops done` es el de hoy, lado a lado; `--reviewer` sin modo de tareas se niega con exit 2.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `owner` sale de quien escribe en vez de quien tiene el hito | «beto cierra la tarea de ana: la entrada dice `owner: ana` y `reviewer: beto`» |
| la búsqueda vuelve a la vista de quien corre | «beto ve la tarea del hito personal de ana para cerrarla» |
| `done-reviewer` deja pasar una entrada de `done/` ajena sin `reviewer` propio | «una entrada con `reviewer` de otra persona no se publica» |
| quien revisa borra la reserva ajena | aserción de presencia (no se quita nada): `people/ana/claims/dividir.md` sigue después del cierre de beto |

### Decisiones

1. **Decidido el 2026-11-27: una tarea en Review se ve desde otra máquina por la reserva y el PR del producto.** Pasar a
   Review publica en el momento: la reserva `people/<yo>/claims/<slug>.md` gana `phase: review`, la rama y el enlace al
   PR, y es una fila más de «algo que otro espera» en la tabla de §8. El código viaja como hoy: quien construyó empuja
   `task/<slug>` y abre el PR con la autorización de siempre (`allowPush` o la orden de la persona, R10). Quien revisa lee
   el PR y, al aprobarlo, cierra con `ops done --reviewer` (excepción `done-reviewer` del 598). La razón: publicar sólo
   `phase: review` y el nombre de la rama no le da a quien revisa el commit, porque la rama del producto es local y
   `autobuild` nunca empuja (`automatization/workflows/autobuild.js:23`, «sin push», y `:591`, «Nunca hagas push»); y
   dejar la revisión entre personas fuera del modo de tareas dejaría la decisión de §14 sin uso. **No se empuja solo**:
   eso abriría un push automático al repositorio del producto, que R10 y el plan cuidan. **Costo dicho:** sin PR, la
   revisión entre personas no se puede; queda local, como hoy. Cambia §8 y el `--role review` de `autobuild`.
2. **Decidido el 2026-11-27: `--reviewer` es explícito.** Deducirlo («quien cierra no es quien tiene el hito») haría que un
   `done` equivocado sobre una tarea ajena escribiera una entrada de revisión sin que nadie lo pidiera. Sin `--reviewer`,
   una tarea ajena se niega diciendo de quién es.

## Tradeoffs

- **Escritura sobre lo ajeno**: es la única excepción que este caso agrega a la tabla de §7, y se declara sola (R27).
  El riesgo es que el staging la deje pasar sin `reviewer`; lo cubre la tercera mutación.
- **Leer el árbol entero** en el cierre: el mismo costo que el 593, con el mismo lector.
- Retroceso posible en `autobuild --role review` dentro de una misma máquina, que hoy anda: se comprueba con
  `test/workflows/autobuild-roles.test.js` en verde y, por la decisión 1, con una corrida real (unos USD 7, preguntada
  antes).
- **Sin PR no hay revisión entre personas**: es el costo de la decisión 1, dicho; la revisión queda local, como hoy.

## Contexto de descubrimiento

Redacción de los casos de la fase 1b del plan de equipos grandes, 2026-11-27. Sale del 593 porque pide otra decisión
(cómo se ve una revisión entre máquinas) y otra prueba.

## Relacionados

- 568 (`owner` en la entrada), 412 (soltar una reserva de una tarea ya cerrada), 430 (los roles de `autobuild`).
- 592 (de quién es un hito compartido, y la receta del banco), 593 (el lector del árbol y el canal de publicación), 598
  (`publishOwn` y la excepción `done-reviewer` de `publishable`), 589 (`check` sobre el árbol, que es quien va a avisar
  la reserva sobre una tarea cerrada).
- 600, de la misma tanda.

## Cierre

Se construyó con las decisiones del 2026-11-28 (abajo), sin red ni modelo, y se corrió `autobuild` de verdad al final.
El camino entre personas es a mano: `autobuild --role review` entre máquinas salió al caso 605.

- `engine/cli/review.js` (89 líneas), nuevo: `ops review <planning> <tarea> --pr <url> [--branch <rama>]`. Valida
  `--pr` sin red (`prProblem`, `:22`): http o https, con ruta, sin usuario, clave, query ni fragmento, de una línea y
  de 500 caracteres o menos, y ningún mensaje repite el valor. Valida `--branch` con `git check-ref-format`
  (`branchProblem`, `:37`). Exige la reserva propia en `people/<yo>/claims/` (`:59`). Escribe `phase: review`,
  `branch` y `pr` con `CL.withFields` (`:72`) y publica con `publishOwn`, `reason: 'waits'` y `atomic` (`:78`). No
  empuja nada al repositorio del producto ni consulta el PR.
- `engine/cli/done-review.js` (125 líneas), nuevo: `closeReviewed` (`:77`) es `ops done --reviewer`. Busca en el
  árbol entero con `DP.treeTasks`, exige la reserva ajena en `phase: review` leída de `refs/remotes/origin/<rama>`
  (`published`, `:39`), escribe la entrada con `owner` de quien tiene el hito y `reviewer` propio, y publica
  (`:119`). El desenlace lo dice `report` (`:50`), con `TRANSIENT` (`:47`) para separar lo que se arregla reintentando.
  `foreign` (`:32`) es la negativa sin `--reviewer`.
- `engine/cli/done.js`: `writeEntry` (`:68`), que comparten los dos cierres; el despacho de `--reviewer` (`:128`); la
  negativa de la tarea ajena (`:136-139`); y la de un hito compartido de otra persona, que suma «Si la revisaste,
  cerrala con --reviewer.» (`:142`).
- `engine/planning/publishable.js`: `own` al crear exige que el hito sea mío (`:49-53`); `done-reviewer` exige además
  la reserva del dueño en Review (`:55-60`); y `missingReview` (`:118-127`) da el motivo cuando falta. Lo leen
  `readHead` (`engine/cli/tasks-publish.js:48`, `:65`) y `whyForeign` (`:91`, usado en `:129` y `:176`).
- `engine/cli/validate.js`: el aviso de reserva propia sobre una tarea cerrada (`closedReservations`, `:57`); el WIP
  sobre una tarea del árbol deja de ser error (`:185-191`, con `contracts.js:268`); y `staleWips` contra la unión de
  `done/` (`:201`).
- `engine/planning/contracts.js:60-68` (`reviewerOf`, `REVIEWED_ADVICE`, `staleAdvice`) y
  `engine/cli/planning.js:98` (`leftClaim`) y `:244`: `context` y `check` dicen quién la cerró.
- `engine/planning/close.js:13-15` (`reviewer` en `OPTIONAL` y `ORDER`, no en `JUDGED`), `engine/planning/claims.js:147`
  (`withFields`), `engine/planning/dependents.js` (`treeTasks` devuelve la tarea), `engine/cli/args.js` y
  `engine/cli/ops.js` (banderas y uso), y `automatization/workflows/autobuild.js:2545-2551` (la parada
  `review-pending` de `--role build` en el árbol nombra `ops review`).
- Pruebas: `test/cli/done-reviewer.test.js` nuevo, 19 pruebas, con dos personas y dos checkouts del mismo bare, en
  sidecar y embebido. Se ampliaron `publishable.test.js`, `tasks-publish.test.js` y `autobuild-tree.test.js`. Pisos
  nuevos: `done-review.js` 100/47/100 y `review.js` 100/68/100, que en la suite miden 100/60/100 y 100/70/100.

Contra el caso:

- **Resumen, `ops done` sólo cierra lo de la vista de quien corre**: se hizo (Fix 1).
- **Resumen, la marca de Review vive en el `wip/` local**: se hizo distinto. La marca viaja en la reserva publicada,
  con `ops review` (decisión P1). El WIP sigue siendo local.
- **Reproducción**: se repitió el 2026-11-28 sobre la misma receta con `HEAD` `9ebdf919` congelado
  (`601-baseline-tree.txt` y `601-baseline-nokey.txt`, 11:57-11:58), y reproduce: las tres negativas con exit 2 y
  `check` con `✓ planning válido` sobre la reserva que quedó en una tarea cerrada. Con el motor final, a las 15:21
  (`601-after-tree-cierre.txt`):

```
$ beto: ops done planning dividir --fields ../campos.txt
dividir es de ana (people/ana/backlog/propio.md). Si la revisaste, cerrala con --reviewer.       (exit 1)
$ beto: ops done planning dividir --fields ../campos.txt --reviewer
dividir no está en Review: la reserva publicada de ana (people/ana/claims/dividir.md) no está. […]  (exit 1)
$ ana: ops check planning   (con la reserva escrita a mano sobre dividir cerrada)
⚠ people/ana/claims/dividir.md: dividir ya está en done/; soltala con `ops release`               (exit 0)
```

  `release` y `claim` de beto no cambian: la reserva ajena la suelta su dueño (Fix 2). La frase del hito de equipo
  quedó vieja, porque el 592 está resuelto, y lleva una nota en la sección.
- **Causa raíz**: las cuatro se cerraron con el Fix. Las citas son de `56245dc6`, y en el código de hoy quedaron así,
  abiertas en este cierre:
  - `done.js:68-72` pasó a `:103` en `HEAD`, y en el diff a `:132-133`. `done.js:104` pasó a `:142`, y en el diff a
    `:157`.
  - `view.js:83-94` (`scopes`) pasó a `:126-138`, y `view.js:121-126` (`claims`) a `:198-206`.
  - `engine/cli/claims.js:153-157` pasó a `:215-218`, y `:66-67` (`holding`) a `:100-101`.
  - `autobuild.js:1089-1106` pasó a `:1101-1112`; `:23` sigue en pie, y `:591` pasó a `:596`.
  - `validate.js:199` (`CL.read(root)`) pasó a `:214`, y `engine/planning/claims.js:136-137` a `:176-178`.
  - `tree-writes.test.js:176-186` ya no existe así: la negativa del hito compartido la resolvió el 592, y
    `test/planning/tree-writes.test.js:230` afirma su ausencia.
- **Fix 1, `ops done --reviewer` en el árbol entero**: se hizo, con `owner` de quien tiene el hito: la carpeta de un
  hito personal o quien reclamó uno compartido (prueba «en un hito compartido, owner es quien lo reclamó»). Se suma lo
  que el caso no pedía: exige la reserva en Review publicada (P1), y se niega con lo propio, con un hito compartido sin
  reclamar y con `--line`.
- **Fix 2, la reserva ajena no la toca quien revisa**: se hizo (M5, aserción de presencia). **Lo de «mientras tanto
  nada lo dice» se hizo distinto**: el caso lo mandaba al 589, ya resuelto, que no lee las reservas del árbol para ese
  aviso. Este caso sumó el aviso en `check` y, en `context`, quién la cerró y qué reserva soltar (P4, abajo). La cita
  de `holding` sigue valiendo: la reserva no bloquea al runner.
- **Fix 3, se publica en el momento**: se hizo, con `reason: 'waits'` y `atomic: ['done/<slug>.md']`. En el banco real
  sale `publish beto: 1 done` con sólo `done/dividir.md`. La excepción `done-reviewer` exige además la reserva en
  Review (abajo).
- **Fix 4, `reviewer` en el vocabulario de la entrada, escrito sólo por el motor**: se hizo (`close.js:13-15`). En
  `--fields` se rechaza (M16).
- **Fix 5, pasar a Review publica en el momento**: se hizo con `ops review`, que corre la persona después de empujar y
  abrir el PR (P1). En el banco real, `publish ana: 1 reservation`. La fila de «algo que otro espera» del plan ya la
  nombraba (§8). El handoff de `--role build` lo dice en su parada.
- **Fix 6, sin `--reviewer` una tarea ajena se niega diciendo de quién es**: se hizo, con exit 1 (M8, M18).
- **Sin la clave `tasks`**: se hizo. `601-nokey-before-after.diff` (13:27) cambia sólo las dos líneas de `--reviewer`,
  de «bandera desconocida» a «--reviewer es del modo de tareas…», las dos con exit 2. Como eso es anterior al último
  cambio al código (14:26), se repitió en este cierre (`601-after-nokey-cierre.txt`, 15:19) y da lo mismo. `ops review`
  sin la clave sale con exit 2 (M20).
- **Tabla de mutaciones**, las cuatro filas y la aserción de presencia: M1 a M5, rojas (punto 4 de la lista).
- **Decisión 1, una tarea en Review se ve desde otra máquina por la reserva y el PR**: se hizo con `ops review` y
  `--reviewer`, sin push automático: el comando no empuja y `autobuild` sigue sin empujar (corrida 2, abajo). La
  corrida real se hizo **dentro de una sola máquina**. La revisión entre máquinas con agente no se pudo, porque
  `autobuild --role review` desde otra máquina no existe: es el caso 605. Entre dos máquinas corrió el CLI, en el banco
  real y en las pruebas.
- **Decisión 2, `--reviewer` explícito**: se hizo (M8).
- **Decisiones de la persona del 2026-11-28**:
  - **P1, `ops review <planning> <tarea> --pr <url>`**, con `--branch` opcional y `task/<slug>` por defecto: se hizo.
    `--reviewer` exige esa reserva en Review en lo publicado.
  - **P2 y P3 a otro caso**: qué reserva toma `--role review`, el `fetch` de la rama, la evidencia y devolver
    hallazgos, con N5 de la primera revisión, salieron al caso 605. El prompt de cierre de `autobuild` sigue sin
    `--reviewer`, y va también ahí.
  - **Repetir la corrida con `CAUCE_RUNNER`** tras la corrida 1: se hizo (corrida 2), y la fragilidad salió al caso
    606.
- **Tradeoff, escritura sobre lo ajeno**: es la única excepción, y la cuida M3, roja. La exigencia de Review la cuidan
  M32 y M33.
- **Tradeoff, leer el árbol entero**: no se volvió a medir. Usa el mismo `DP.treeTasks` que el 593 midió en 42-60 ms
  sobre 7229 tareas.
- **Tradeoff, retroceso en `autobuild --role review` dentro de una máquina**: comprobado. `autobuild-roles.test.js` y
  `autobuild-tree.test.js` pasan dentro de `npm run ci`. Hubo dos corridas reales, autorizadas por la persona, con el
  motor `2b47e281` (`git stash create` sobre `9ebdf919`, igual al árbol antes y después, y al de hoy):
  - **Corrida 1** (14:37-14:40, USD 1,73): `--role build` en sidecar, con la sesión en la carpeta de afuera. Paró en
    Pick con `queue-unavailable` antes de construir. Un agente reintentó `ops context` sin el `cd` y el id de runner
    salió otro (caso 606). No hubo review.
  - **Corrida 2**, con `CAUCE_RUNNER` exportado. `--role build` (14:48-15:00, USD 5,30) llegó a Commit y paró con
    `review-pending` y el texto nuevo: «…Para que la revise otra persona: empujá work/sumas, abrí el PR y publicalo con
    "ops review …/planning sumar --branch work/sumas --pr <url>".». `--role review` (15:00-15:12, USD 4,43) revisó,
    pasó Verify y QA con una mutación roja, y cerró con `ops done` local sin `--reviewer`, una vez: «✓ …/done/sumar.md»,
    reserva soltada y «nadie la espera».
  - Ningún `git push`, ningún `ops review` y ningún `ops tasks sync` en los 32 agentes ni en las dos sesiones (`grep`
    sobre sus Bash: 0 en los dos; aparece sólo `ops review-read`, el lector de Review). El bare quedó igual en las
    tres lecturas, y en la corrida 1 también.
  - **En total, USD 11,45 contra unos USD 7 estimados**: USD 1,73 de la corrida que paró y USD 9,73 de la que
    terminó (1,7263 + 5,2976 + 4,4284 en los `total_cost_usd`).
- **Tradeoff, sin PR no hay revisión entre personas**: es el costo decidido. `ops review` sin `--pr` se niega con
  exit 2 y lo dice.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 568: `writeEntry` conserva su escritura, y `owner` sale igual.
  - 412: soltar una reserva de una tarea ya cerrada lo sigue haciendo su dueño. En el banco real: «✓ dividir soltada: ya
    estaba en DONE».
  - 430: los roles de `autobuild` no cambian dentro de una máquina, salvo el texto de la parada.
  - 592: la negativa del hito compartido suma `--reviewer`, y su receta fue el banco.
  - 593 y 598: el lector y `publishOwn`, sin cambiarlos. `treeTasks` devuelve además la tarea.
  - 589: resuelto. El aviso que el caso le dejaba lo sumó éste.
  - 600: resuelto, sin cambio acá.

Lo que el enunciado no preveía:

- **El hueco de `own` en `publishable`**, hallado en el paso 1. Con `HEAD`, una entrada con `owner: beto` sobre la tarea
  de ana salía como propia (`601-publishable-probe.txt`: «owner beto (quien escribe), sin reviewer → own»). Era la
  integridad que pedía §7, y la mutación 1 de la tabla no habría tenido qué romper. Ahora, al crear, `own` exige que el
  hito sea mío (M4). Lo ya publicado lo sigue editando su `owner` (prueba de `status: consolidated`).
- **La exigencia de Review pasada a `publishable`.** Era anterior al diff: la primera revisión publicó con
  `sync --now` una entrada escrita a mano, sin `ops review` (sonda `manual-entry`, 13:14). Ahora `readHead` lee las
  reservas en Review y `done-reviewer` las exige (M32, M33). La sonda da `foreign` en la segunda revisión, y con el
  motivo «no está en Review» en la tercera.
- **`check` y el WIP del árbol.** Con `HEAD`, `check` daba error «wip/r1.md: dividir no existe en BACKLOG ni DONE» ante
  cualquier WIP sobre una tarea del árbol: en el banco real, el `check` de ana sale con exit 1
  (`601-real-sidecar-head.txt`). Ahora busca también en la vista (M19).
- **P4: el WIP de quien construyó después de un cierre ajeno.** `context` ya lo trataba como `STALE`. Ahora dice quién
  la cerró y qué reserva soltar, sin «el cierre quedó a medias», que ahí era falso (C2 de la primera revisión; M14, M24,
  M25).
- **N2: dos personas que cierran la misma tarea.** La que llega segunda recibía la promesa de que salía. Ahora sale con
  exit 1, «ya la cerró carla…», y su archivo vuelve a lo publicado (M27, M28).
- **Los fallos pasajeros.** Sin red, con el candado o con la carrera, el aviso promete el reintento y sale con exit 0.
  Lo demás sale con exit 1 y «Reintentar no lo cambia». Si la entrada quedó afuera, decide su código (M34, M35, M37).
- **Lo que la primera revisión pidió corregir**: C1, `--pr` con credenciales en el query (M12, M23); N1, `--reviewer`
  leía el `HEAD` local (M26); N3, la rama fija (M29, M30); N4, textos que decían más de lo comprobado (M31). La segunda
  pidió tres mensajes, que se corrigieron (M36 a M38).

Anotado, sin arreglar. Ninguno impide entregar.

- **Una reserva soltada y vuelta a pasar a Review** (tercera revisión). Si ana suelta la reserva antes de que salga el
  cierre de beto, la entrada de beto queda en su máquina. Si ana la vuelve a tomar y la pasa a Review, esa entrada
  saldría en el `sync` siguiente, sobre una revisión que beto no hizo. Y el consejo «Si ana la pasa con ops review,
  sale» queda corto, porque `ops review` exige que ana la vuelva a reservar.
- **`tree-check` no coteja `owner` contra quien tiene el hito.** Lo decidió quien construyó: `check` no sabe cuándo se
  creó una entrada, y daría errores falsos al reclamar un hito con tareas cerradas sin archivar.
- **`raced` y `busy`** tienen sólo prueba unitaria (`done-reviewer.test.js:243-250`), y no se corrieron en un banco.
  La de `busy` la sumó el contraste del cierre, que encontró que su mutación sobrevivía (abajo, punto 4).
- **`template/`** (`PROTOCOL.md`, `claims/README.md`) no tiene `ops review` ni los campos nuevos de la reserva. Está
  en la fase 5 del plan, en la guía del piloto.
- **De la segunda revisión**: `%3Ftoken=x` pasa en `--pr` como texto de la ruta, y `--branch refs/heads/x` se acepta,
  que es un nombre de rama legal. Los dos son cosméticos.
- **De las corridas de `autobuild`**, menores. El `; echo "EXIT:$?"` lo frenó el permiso en todos los agentes, y en la
  corrida 1 el reintento causó el 606. Dos copias de mutación quedaron en `/tmp` porque el `rm` de los agentes pidió
  aprobación, igual que en el 592 y el 593, y las borró después quien corrió. En Ready, el agente que afina la
  aceptación la reescribió en el hito, como en el 593. La sesión de build ofreció empujar, y no lo hizo.
- **Opinable, de la pasada de comentarios**: el de `reviewerOf` (`contracts.js:59`) repite el nombre que tiene al lado.
  `tasks-publish.test.js` y `done-reviewer.test.js:178` transcriben el porqué de `readHead`. Y el título de la prueba de
  `done-reviewer.test.js:230` dice «ya no está en Review» y el mensaje, a propósito, «no está».

Lo corrido (scratchpad de la sesión, archivos `601-*` y `601-autobuild/`):

- **La línea de base** con `HEAD` `9ebdf919` congelado, en el paso 1 (11:57-11:58).
- **El rojo**: arriba y en el punto 3.
- **El banco real sin modelo**, `601-real.sh`, con `ops init` y `tasks init` reales, `git` y el CLI reales, ana en
  `m1` y beto en `m2`, sidecar y embebido. Con `HEAD` (`601-real-*-head.txt`, 12:45): beto recibe «no está en la cola»
  y «bandera desconocida», el bare no se mueve y el `check` de ana sale con exit 1. Con el motor final
  (`601-real-*-cierre.txt`, 15:19, igual salvo los sha a la corrida de las 14:24):

```
$ ana: ops review planning dividir --pr https://forge.example.com/acme/api/pull/7
✓ dividir publicada en Review: tu reserva dice rama task/dividir y PR https://forge.example.com/acme/api/pull/7
bare tasks: publish ana: 1 reservation
$ beto: ops done planning dividir --fields ../../campos.txt --reviewer
✓ ../acme-ops-tasks/done/dividir.md (owner ana, reviewer beto)
✓ dividir cerrada como revisión de la tarea de ana: se publicó en el momento
bare tasks: se movió: publish beto: 1 done; done/dividir.md
$ git show tasks:people/ana/claims/dividir.md (sigue): owner: ana · phase: review · pr: …
$ ana, después del sync: ops context
STALE  wip/r1.md apunta a dividir, que ya está en done/. La cerró beto, que la revisó: no quedó nada a medias. […]
$ ana: ops check planning → ⚠ people/ana/claims/dividir.md: … soltala con `ops release` (exit 0)
$ ana: ops release planning dividir → ✓ dividir soltada: ya estaba en DONE, el reclamo no reservaba nada
```

- **Las sondas de las tres revisiones** (`601-rv-*`, `601-rv2-*`, `601-rv3.txt`), y la de `reviewer-wip` repetida a
  las 15:25 con el motor final, igual que a las 13:17 (`601-cierre-rwip.txt`), que es la reproducción del 605.
- **Las mutaciones**: en el punto 4.
- **Las dos corridas de `autobuild`**: arriba, con su costo.
- **Tres revisiones independientes**, de subagentes que no construyeron: la primera (13:19), «aprobar con
  correcciones»; la segunda (14:06), «aprobar», con tres mensajes para anotar que se corrigieron; la tercera (14:31),
  sobre lo que cambió, «aprobar».
- **`npm run ci`**: en el punto 13.

**Sin probar:** lo que sigue.

- La revisión entre máquinas con agente: no existe hasta el 605. Entre máquinas corrió sólo el CLI.
- Un PR de verdad en un forge: `ops review` no lo consulta, y en el banco el enlace es inventado.
- Red real y credenciales. Todo el transporte corrió contra remotos bare locales.
- `raced` y `busy` en un banco, y dos revisores en carrera real con dos procesos a la vez.
- Codex, Gemini y Antigravity. Sólo se corrió Claude Code.
- Windows y `autocrlf`.

### Lista de cierre

1. hecho: `601-baseline-tree.txt` y `601-baseline-nokey.txt` (11:57-11:58), con `HEAD` `9ebdf919` congelado sobre la
   receta del 592. Reproducen las negativas con exit 2 y el `✓ planning válido` sobre la reserva que quedó en una tarea
   cerrada.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo, por vuelta. Las 8 pruebas del primer rojo previo contra `HEAD`, 8 de 8 (`601-red-head.txt`, 12:00);
   las 13 de la primera versión contra `HEAD`, 13 de 13 (`601-red-head-final.txt`, 12:37); las de las correcciones de
   la primera revisión contra la versión anterior, 5 rojas (`601-red-v1-vs-corrections.txt`, 13:27); y las de la
   tercera tanda con sus tres arreglos revertidos juntos, 4 rojas (`601-mutations-3.txt`, 14:24). El verde es el punto
   13.
4. hecho: M1 a M38, todas rojas sobre el código final. Las del constructor (`601-mutations-final.txt`, 13:57;
   `-extra.txt`, 14:00; `-3.txt`, 14:24) eran anteriores al último cambio al código (14:26), así que se repitieron en
   este cierre en una copia nueva de `ops copy`, igual al árbol en el código y en verde antes (55 de 55). M36 a M38
   dieron rojas, y también sus tres arreglos revertidos juntos (`601-cierre-mutations.txt`, 15:25-15:28). M1 a M35
   dieron rojas (`601-cierre-mutations-2.txt`, 15:29-15:53). Tres se reescribieron para el código final, con la misma
   mutación: M3 con un ancla única, porque `missingReview` repite la de antes, y M34 y M35 sobre el `TRANSIENT` nuevo.
   Entre ellas están las cuatro filas de la tabla (M1 a M4) y la aserción de presencia de la reserva (M5). **El
   contraste del cierre encontró una que sobrevivía**: sacar `result.outcome === 'busy' ||` de `TRANSIENT`
   (`done-review.js:48`) daba verde, porque ninguna prueba nombraba `busy`. Se sumó
   `assert.equal(TRANSIENT({ outcome: 'busy' }), true)` en `done-reviewer.test.js:247`, que pasa en verde, y en una
   copia de `ops copy` la misma mutación la pone roja (`601-busy-mutation.txt`, 16:08). Ninguna sobrevive.
5. hecho: lo que se quita o reemplaza.
   - «no está en la cola ni en done/» sobre una tarea ajena: roja con M18, que lo devuelve.
   - El error de `check` ante un WIP sobre una tarea del árbol: rojo con M19.
   - «el cierre quedó a medias» cuando la cerró quien revisó: rojo con M24 y M25.
   - `own` y `done-reviewer` de `publishable`, más angostos: rojos con M4, M32 y M33.
   - El motivo «es de ana» de una entrada sin Review: rojo con M36.
   - Sin la clave, lado a lado con `HEAD`: sólo las dos líneas de `--reviewer` (`601-nokey-before-after.diff`),
     repetido con el motor final a las 15:19.
   - Con la clave, `HEAD` y el motor final lado a lado: `601-real-*-head.txt` contra `601-real-*-cierre.txt`, y
     `601-baseline-tree.txt` contra `601-after-tree-cierre.txt`.
6. hecho: el banco real de dos máquinas sin dobles, en sidecar y embebido, repetido a las 15:19, después del último
   cambio al código (14:26). Lo viejo se fue: con `HEAD`, el bare quieto y el `check` de ana con exit 1; con el nuevo,
   las dos publicaciones y `check` con exit 0. La corrida anterior del constructor, de las 14:24, era anterior al
   renombre de `reviewWithdrawn` a `missingReview` y da la misma salida.
7. hecho: lo que el caso pedía correr con agente, el retroceso de `autobuild --role review` dentro de una máquina, se
   corrió con Claude Code, autorizado por la persona, con el motor igual al árbol: dos corridas, USD 11,45 contra unos
   USD 7. La revisión entre máquinas con agente no la pedía este caso: es del 605, y está en «Sin probar».
8. hecho: lo que corrió y lo que no.
   - Corrieron: sidecar y embebido; con la clave y sin ella; hito personal, compartido reclamado por ana y por una
     tercera persona, y compartido sin reclamar; lo propio con `--reviewer`; `--line`; sin red, con la publicación
     posterior; un rechazo de `origin`; dos revisores; el commit local forjado; la entrada escrita a mano; la reserva
     soltada antes de que salga el cierre; las formas de `--pr` y `--branch`; y las dos corridas de `autobuild`.
   - No corrieron: lo de «Sin probar».
   - Son posteriores al último cambio al código (14:26) `601-ci-final.txt` (14:28), la tercera revisión, las dos
     corridas de `autobuild` y lo repetido en este cierre: el banco real, sin la clave y la reproducción (15:19 y
     15:21), la sonda `reviewer-wip` (15:25), las mutaciones del punto 4 y la de `busy` (16:08). Son anteriores las
     mutaciones del constructor, el banco de las 14:24 y las sondas de las dos primeras revisiones: lo que el cierre
     necesitaba de ellas se repitió.
9. hecho: dos de cada cosa. Dos máquinas y dos personas sobre el mismo bare, y una tercera en las pruebas de dos
   revisores y del hito de otra persona. Dos modos, dos motores (`HEAD` y el nuevo) y dos sesiones de `autobuild`, una
   por rol.
10. hecho: los dependientes.
    - De `publishable`: `publishable.test.js` y `tasks-publish.test.js`, que armaban la excepción sin reserva en
      Review. Cambió la regla, no la aserción. `sync` y `claim` leen `outcome` y `reason`, sin cambio.
    - De `withMachine`, que pasa a usar `withFields`: las pruebas del 602, verdes en `npm run ci`.
    - De `writeEntry` y de `treeTasks`: `done-waits.test.js` y `tree-writes.test.js`, verdes.
    - De `STALE_ADVICE`, que deja de exportarse: nadie afuera lo usa (`dead-code` en `npm run ci`).
    - Del texto de la parada de `autobuild`: `verdicts.test.js` y `autobuild-roles.test.js`, verdes, y la corrida 2.
    - Lo que no se tocó y queda viejo: `template/` (fase 5 del plan) y el prompt de cierre de `autobuild` (605).
    - `coverage-baseline.json` con los dos pisos; `english-words.txt` con `reservations`; el plan, con el punto 7 y la
      guía de la fase 5; el CHANGELOG.
11. hecho: tres revisiones de subagentes que no construyeron. La primera aprobó con correcciones, que se aplicaron; la
    segunda aprobó y dejó tres mensajes, que se corrigieron; la tercera revisó esos cambios y aprobó, a las 14:31,
    después del último cambio al código (14:26), y después no cambió código. Lo que dejaron sin corregir está en
    «Anotado».
12. hecho: el constructor hizo la pasada en cada tanda. Se rehízo en este cierre, uno por uno, sobre los comentarios que
    agrega el diff final: `autobuild.js:2546-2548`, los encabezados y comentarios de `review.js` y `done-review.js`,
    `done.js:5-6`, `:66-67`, `:82`, `:136-137` y `:141`, `planning.js:96-97`, `validate.js:55-56`, `:185` y `:200`,
    `tasks-publish.js:40-41`, `:64` y `:89-90`, `claims.js:145-146`, `close.js:11-12`, `contracts.js:59` y `:61-62`,
    `dependents.js:5-6` y `:29`, `publishable.js:9-11`, `:49-50`, `:55-56` y `:118-120`, y los de las cuatro pruebas.
    Ninguno es falso. Los opinables están en «Anotado».
13. hecho: `npm run ci` del constructor después del último cambio al código, con los tres archivos nuevos stageados:
    exit 0, 2234 de 2234 y 172 archivos en su piso (`601-ci-final.txt`, 14:28). Después cambiaron sólo el caso, los
    dos casos nuevos, el plan y el CHANGELOG, y sobre eso corrieron `test/repo/issues.test.js`,
    `test/repo/language.test.js` y `test/repo/foreign-names.test.js`. Después del ci cambió también una prueba:
    la aserción de `busy` en `done-reviewer.test.js` (16:08, punto 4). El `ci` entero se repite antes del commit.
14. hecho: el cierre recorre el caso entero, cada ítem con su destino: Resumen, Reproducción, Causa raíz y sus citas,
    los seis pasos del Fix, «Sin la clave», la tabla de mutaciones, las dos decisiones y las tres de la persona, los
    cuatro tradeoffs, Contexto y Relacionados. Lo que manda a otra parte nombra dónde: P2, P3, N5 y el prompt de cierre
    al 605, la fragilidad del id al 606, y `template/` a la fase 5 del plan.
15. hecho: nombra lo corrido con su salida, las dos corridas de `autobuild` con su costo, lo que el enunciado no
    preveía, lo anotado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
