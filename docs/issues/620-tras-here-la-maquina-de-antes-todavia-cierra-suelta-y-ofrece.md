---
caso: 620
titulo: después de un --here, la máquina de antes todavía cierra, suelta y ofrece las tareas del hito
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 620 — Un hito pasado a otra máquina con `--here` se sigue trabajando desde la de antes, y ésa hasta lo puede soltar

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la tercera parte del punto 11 de la fase 1c
(`docs/plans/large-teams.md:635-638`), lo que el 602 anotó como N3. Es alta por lo que midió la reproducción: desde la
máquina de antes, `ops release <hito>` **suelta y publica** el hito que la otra máquina está trabajando. Desde ahí otra
persona lo puede reclamar y tomar tareas que siguen reservadas, y una tarea cerrada por quien no tiene su hito es uno
de los criterios que refutan el plan (§2).

## Resumen

§7: «Un hito se trabaja desde una sola máquina a la vez». El 602 hizo que el reclamo diga desde cuál (`machine`), que
reservar desde otra se niegue, y `--here` para moverlo. Lo demás no mira la máquina. Desde la de antes:

- `context` le sigue ofreciendo su reserva;
- `ops done` cierra la tarea;
- `ops release <hito>` lo suelta y lo publica.

`--here` tampoco dice que en la máquina de antes quedaron reservas abiertas. `worktree` y el guard de límites no lo
miran.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

1. `ana` reclama `ana.cobros` en la máquina 1, reserva `cobrar` y publica.
2. `ana` integra en la máquina 2 y corre `ops claim ana.cobros --here`.
3. La máquina 1 integra y sigue trabajando.

## Síntoma

```
$ ana en m2: ops claim ana.cobros --here
✓ ana.cobros pasa a esta máquina (ca296544aeec) y se publicó en el árbol de tareas (db963d96): sus tareas se toman desde acá
(exit 0)
$ ana en m1: ops context (TAKEN/TASK)
TASK   cobrar [lite]  service: api  hito: ana.cobros
WIP    idle
TAKEN  cobrar (ana — vos, hito ana.cobros desde la máquina ca296544aeec: ops claim <planning> ana.cobros --here)
TAKEN  reembolsar (ana — vos, hito ana.cobros desde la máquina ca296544aeec: ops claim <planning> ana.cobros --here)
(exit 0)
$ ana en m1: ops claim reembolsar
reembolsar es del hito ana.cobros, que reclamaste desde la máquina ca296544aeec: un hito se trabaja desde una máquina a la vez. …
(exit 1)
$ ana en m1: ops done cobrar
✓ ../acme-ops-tasks/done/cobrar.md
✓ ../acme-ops-tasks/people/ana/claims/cobrar.md (reclamo soltado)
Queda en el árbol de tareas de esta máquina: nadie la espera, y sale con lo próximo que publiques (…)
…
(exit 0)
$ ana en m1: ops release ana.cobros
✓ ana.cobros soltado y publicado en el árbol de tareas (04d68219): sus tareas quedan libres
(exit 0)
```

Reservar desde la máquina 1 se niega, como dejó el 602. `context` ofrece `cobrar` como `TASK` y, en la línea
siguiente, la muestra en otra máquina. `done` la cierra y `release` suelta el hito entero. Ese `release` publicó además,
en el mismo commit, el cierre de `cobrar` que la máquina 1 tenía pendiente.

**El flujo por defecto termina con dos personas en la misma tarea.** Es el mismo banco, pero ahora la máquina 2 reserva
`reembolsar` después del `--here` y no publica la reserva, que sale en el cierre del día (610). Después la máquina 1
suelta el hito:

```
$ m2 --here
✓ ana.cobros pasa a esta máquina (bf695ddda7d9) y se publicó en el árbol de tareas (4a4d79ce): sus tareas se toman desde acá
$ m2 claim reembolsar
✓ reembolsar tomada por ana
  reservada en tu carpeta del árbol de tareas: … sale con lo próximo que publiques …
$ m1 release ana.cobros
✓ ana.cobros soltado y publicado en el árbol de tareas (c190bfd5): sus tareas quedan libres
(exit 0)
$ m2 sync
✓ árbol de tareas integrado: 4a4d79ce..c190bfd5, 1 ruta(s) al día
m2 todavía tiene claims/ana.cobros.md: false
$ m2 context (TASK/TAKEN/WIP)
TASK   reembolsar [lite]  service: api  hito: ana.cobros
WIP    idle
CLAIM  tuya desde el reclamo (ana@example.com)
$ beto (en m1) claim ana.cobros
✓ hito ana.cobros reclamado entero y publicado en el árbol de tareas (5488e47c): sus tareas son tuyas
$ beto (en m1) claim reembolsar
✓ reembolsar tomada por beto
```

El sync de la máquina 2 borra su reclamo y dice sólo «1 ruta(s) al día». Su `context` le sigue ofreciendo
`reembolsar`, y `beto` reclama el hito y reserva esa misma tarea, que `ana` está trabajando en la máquina 2.

Con la reserva de la máquina 2 ya publicada, en cambio, `releaseMilestone` se niega: «ana.cobros tiene reembolsar
tomada(s) por vos: soltalas o cerralas antes» (exit 1, `engine/cli/claims-tree.js:176-181`). El peligro es el flujo
por defecto, el de la reserva sin publicar.

## Causa raíz

Abierto en `HEAD` `a3ff0210`. La máquina se mira en dos lugares, `engine/cli/claims.js:61` (reservar) y
`engine/planning/state.js:68-72` (la cola marca `away`), y en ningún otro:

- `engine/cli/done.js:146`: `V.workable(milestone)` es «personal, o compartido y mío» (`engine/planning/view.js:227`),
  sin mirar `away`.
- `engine/cli/claims-tree.js:165-172` (`releaseMilestone`): mira que sea mío, y no desde qué máquina.
- `engine/cli/worktree.js:59-60`: mira `heldByOther` y si está cerrada, no `elsewhere`.
- `context` ofrece la reserva propia del runner (`state.js:54-62`, `currentTask`: lo que reservó este runner es `mine` y no `others`), aunque su hito esté `away`.
- `moveHere` (`claims-tree.js:201-260`) reescribe el reclamo y no lista las reservas propias de otras máquinas que el
  árbol integrado ya tiene en `people/<yo>/claims/`.
- El guard de límites (`engine/hooks/boundary.js`) no lee el árbol: decide por rutas.

## Fix propuesto

1. **Lo que trabaja una tarea, se niega desde la máquina de antes** con el mensaje `V.AWAY` que ya da `claim`:
   - `ops done` sobre una tarea de un hito `elsewhere`. El cierre de quien revisa (`--reviewer`) no, porque no es mío;
   - `ops worktree` sobre esa tarea;
   - `ops release <hito>` sobre un hito `elsewhere`. Soltarlo desde la máquina que no lo trabaja deja sin hito a la
     que sí.
2. **Soltar una reserva propia desde la máquina de antes se deja**: `ops release <tarea>` libera, no toma, y es la
   salida para lo que quedó atrás.
3. **`context` en la máquina de antes** no ofrece como `TASK` una tarea de un hito `elsewhere`. La muestra en `TAKEN`
   como hoy, y agrega «tu reserva quedó en esta máquina: soltala con ops release <planning> cobrar, o pasá el hito con
   --here».
4. **`--here` lista lo que deja atrás**: «quedan reservadas desde la máquina <id>: cobrar (r1). Se sueltan desde allá,
   o pasá el hito de vuelta». Sale de las reservas de `people/<yo>/claims/` del árbol integrado cuyo `runner` no es de
   esta máquina. Hoy una reserva no dice su máquina; con el 602, el reclamo sí. Lo que se agrega es `machine:` en la
   reserva, escrito al reservar. **La lista sale incompleta justo en el caso peligroso:** `--here` lee sólo lo
   publicado, y en el flujo por defecto las reservas de la otra máquina todavía no salieron (arriba). Es un aviso, no
   la protección. La protección es el fix 1, que niega `release <hito>` desde la máquina que no trabaja el hito.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `done` no mira `elsewhere` | «tras el --here de m2, `ops done cobrar` en m1 se niega y no escribe `done/cobrar.md`» |
| `release <hito>` no mira `elsewhere` | «tras el --here de m2, `ops release ana.cobros` en m1 se niega y el bare no se mueve» |
| `worktree` no mira `elsewhere` | «`ops worktree cobrar` en m1 se niega» |
| `release <tarea>` se niega también | «m1 suelta su reserva de cobrar» |
| `context` ofrece la tarea | «m1 no recibe `TASK cobrar`» |
| `--here` no lista lo que queda | «el --here de m2 nombra cobrar (r1)» |
| `--reviewer` queda negado | las de `test/cli/done-reviewer.test.js` del 601, que tienen que seguir verdes |

## Decisiones

1. **Decidido el 2026-11-29: las reservas que conserva la máquina de antes se listan en el `--here`, y desde ella sólo
   se pueden soltar (opción c).** No toca trabajo en curso de otra máquina, como harían soltarlas (a) o moverlas con un
   `runner` que en esta máquina no existe (b), y lo hace visible en los dos lados. Tiene un límite, y es parte de lo
   decidido: lista sólo las reservas ya publicadas, y en el flujo por defecto las de la máquina de antes no lo están.
   Lo que impide el choque de dos personas en una tarea es el fix 1, no esta lista.
2. **Decidido el 2026-11-29: el guard de límites no mira la máquina.** `done` y `worktree` negados alcanzan para que
   nada de la máquina de antes llegue a cerrarse. El guard decide por rutas, sin estado del árbol, y sumárselo cuesta
   en cada escritura (el 605 midió de 26,6 a 39,7 ms sólo por el WIP de revisión). Se revisa si el piloto muestra
   cambios hechos desde la máquina de antes que nadie cerró.

## Tradeoffs

- **Quien se olvida del `--here`** y cierra desde la máquina de antes recibe una negativa, y la salida es un
  `--here` de vuelta, que es barato.
- **`machine:` en la reserva** es un campo más en un formato que el 568 y el 601 leen. Leerlo como opcional no cambia
  lo que leían, y las reservas viejas sin el campo se tratan como hoy.
- **Retroceso posible**: `done`, `release` y `worktree` son de uso diario. Sin `--here` de por medio, su salida tiene
  que ser la de hoy, con una máquina y con dos; `claims-machine.test.js` (602) y `done-waits.test.js` (593) siguen
  verdes.

## Contexto de descubrimiento

Anotado como N3 en el `## Cierre` del 602 y puesto en el punto 11 de la 1c. Reproducido en la redacción de los casos
de la 1c, 2026-11-29, sobre `a3ff0210`. Que el `release` publique el hito desde la máquina de antes no lo decía N3, que
mencionaba sólo `ops release cobrar` con exit 0.

## Relacionados

- 602, `machine` y `--here`, del que esto es el resto.
- 592, el reclamo de hito y `release <hito>`.
- 605, el costo medido de leer estado del árbol en el guard.
- 618, dueño del estado de la reserva huérfana (su fix 5): la que deja la máquina 2 cuando la 1 suelta el hito.

## Cierre

Se construyó el fix con las dos decisiones del 2026-11-29: 620.1 en la opción c y 620.2 en no. Desde la máquina de
antes se niegan `done`, `worktree`, `review` y `release <hito>`, y `release <tarea>` se deja. `context` no ofrece la
tarea y dice qué hacer, y `--here` lista lo que quedó atrás. Hubo tres rondas: la del constructor, la de las
correcciones de la revisión 1 y la de los detalles de la revisión 2. Después vino una corrida real de `autobuild`. El
contraste del cierre (`contraste-620.md`) encontró una mutación que sobrevive, Y2, y una tercera salida que todavía
decía «otra máquina» con un reclamo sin `machine`. Los dos se arreglaron con su prueba (lo no previsto, abajo), y el
caso se cerró después de aplicar el contraste y de `npm run ci` sobre el código final.

- `engine/cli/done.js:146`: `V.elsewhere` niega con `V.AWAY`, después de `UNCLAIMED`. `--reviewer` sale antes
  (`:128`) y no pasa por ahí.
- `engine/cli/worktree.js:60` y `engine/cli/review.js:69-71`: la misma negativa.
- `engine/cli/claims-tree.js:173-180`: `releaseMilestone` se niega sobre un hito `elsewhere`. Nombra la máquina que lo
  trabaja y las dos salidas. Un reclamo sin `machine` tiene su propio texto (lo no previsto, abajo).
- `engine/cli/claims-tree.js:266-268`: `moveHere` publica y después llama a `leftBehind` (`:274-296`). Esa función lista
  las reservas abiertas de `people/<yo>/claims/` de los hitos movidos con `machine` distinta de ésta, y nombra aparte
  las que no traen `machine`. Siempre avisa que la lista es de lo publicado.
- `engine/cli/claims.js:116-119`: la reserva de una tarea de un hito compartido lleva `machine:`. Es la del reclamo, o
  la que se acaba de crear si se está reclamando. `engine/planning/claims.js:118` la lee, y `:127-131` la escribe sólo
  si viene. Sin el campo, el cuerpo es el de antes byte por byte.
- `engine/planning/state.js:54-58` (`strandedOf`), `:90-93` (`stuck`), `:108-112` y `:127`: una tarea de un hito
  `elsewhere` no se ofrece como `task`, ni por la reserva de este runner ni por su WIP. Con una reserva o un WIP así no
  se ofrece otra tarea. La entrada de `taken` de su reserva lleva `reserved: true`, y el WIP varado sale como
  `stranded`.
- `engine/cli/planning.js:207-210`, `:291-295` y `:333-337`: `report.wip` es `null` con el WIP varado, que va aparte
  en `strandedWip`. `TAKEN` dice «tu reserva quedó en esta máquina: soltala con ops release <planning> cobrar, o pasá
  el hito con …», y sin tarea sale una línea `WIP` que nombra el plan, el hito, la máquina y las dos salidas.
- `automatization/workflows/autobuild.js:117-124` y `:1071-1073`: el esquema y el prompt del transcriptor suman
  `reserved` y `strandedWip`. `:1189-1197`: `--role review` con el plan varado para con `review-not-ready` y lo nombra.
  `:1237-1258`: `queue-unavailable` suma «Tu reserva de cobrar quedó en esta máquina…» y la frase del plan varado, y
  con un reclamo sin `machine` dice «una máquina que el reclamo no dice» (`:1246-1248`).
- Pruebas: `test/cli/claims-away.test.js`, nueva, con 6 pruebas. La primera recorre sidecar y embebido.
  `test/workflows/autobuild-away.test.js`, nueva, con 3, aparte porque `autobuild-claim.test.js` habría pasado las 500
  líneas. En `test/cli/claims-machine.test.js:306-327` se adaptó una prueba del 602 (lo no previsto, abajo).

Contra el caso:

- **Prioridad**, alta: no se movió. Lo que la sostenía era que desde la máquina de antes `release <hito>` suelta y
  publica. Eso ya no pasa por el camino del caso: sale con exit 1 y el bare queda quieto (Síntoma, abajo).
- **Resumen**: se hizo, en sus cuatro puntos. `context` no ofrece la reserva, `done` y `release <hito>` se niegan, y
  `--here` dice lo que quedó atrás. «`worktree` y el guard de límites no lo miran»: `worktree` se niega, y el guard
  quedó como estaba por la decisión 2.
- **Reproducción y Síntoma**: se repitieron sin modelo con `620-repro.js` (escenarios A, B y C, en sidecar y
  embebido). La línea de base es `620-baseline.txt` (16:08), con el motor de `HEAD` `28cd990e`. Las citas del caso,
  escritas sobre `a3ff0210`, se contrastaron contra `28cd990e` en el plan (`620-plan.md`, 16:09) y seguían en pie. La
  base de la reproducción es más chica que la del 610: `ana` y `beto`, sin `carla` ni `leads`, y para lo que se mide da
  lo mismo. Al cerrar se repitió sobre el código final (`620-close-repro.txt`, 17:32-17:33). Normalizando ids, hashes,
  fechas y rutas, sale idéntica a la de la ronda 2 (`620-after-2.txt`). En sidecar:

```
                           28cd990e                                   final
A  m1 context              TASK cobrar + TAKEN cobrar                 TASK (sin tarea disponible); TAKEN cobrar
                                                                      (… tu reserva quedó en esta máquina: soltala…)
A  m1 worktree cobrar      ✓ …/api-cobrar (exit 0)                    cobrar es del hito ana.cobros, que reclamaste
                                                                      desde la máquina …  (exit 1)
A  m1 done cobrar          ✓ done/cobrar.md (exit 0)                  la misma negativa (exit 1); done/cobrar.md: false
A  m1 release ana.cobros   ✓ soltado y publicado (exit 0);            ana.cobros lo trabaja la máquina …: soltarlo
                           bare se movió: true                        desde ésta dejaría sin hito… (exit 1); false
B  m1 release ana.cobros   ✓ soltado y publicado (exit 0)             la misma negativa (exit 1)
B  m2 tasks sync           integrado …, 1 ruta(s) al día; reclamo:    ya estaba al día; reclamo: true
                           false
B  beto claim ana.cobros   ✓ reclamado entero (exit 0)                lo tiene ana desde …, y lo trabaja desde la
                                                                      máquina … (exit 1)
B  beto claim reembolsar   ✓ tomada por beto (exit 0)                 la misma negativa (exit 1)
C  m2 --here               no lista nada                              ⚠ quedan reservadas desde otra máquina: cobrar
                                                                      (r1, máquina …). … La lista es de lo publicado…
C  m1 release cobrar       exit 0                                     exit 0 (se queda)
```

- **Causa raíz**: las citas, en el código de hoy.
  - `claims.js:61` sigue igual.
  - `state.js:68-72` es `:74-80`.
  - `done.js:146` es `:149`, el `V.workable`, y la negativa nueva quedó en `:146`. `view.js:227` sigue igual.
  - `claims-tree.js:165-172` es `:165-180`, con la negativa en `:173-180`, y la de las reservas abiertas, `:176-181`,
    es `:184-189`.
  - `worktree.js:59-60` es `:59-61`.
  - `state.js:54-62` (`currentTask`) empieza ahora en `:60`, y lo de `mine` está en `:68`.
  - `moveHere`, `:201-260`, es `:209-269`.
  - `engine/hooks/boundary.js` no se tocó.
- **Fix 1, negar desde la máquina de antes**: se hizo para `done`, `worktree` y `release <hito>`, con `V.AWAY` en los
  dos primeros. `release <hito>` tiene un mensaje propio, porque `V.AWAY` habla de una tarea, y éste nombra lo que se
  rompe y las dos salidas. `--reviewer` no se niega: sus pruebas del 601 siguen verdes y M7 las pone rojas. También se
  niega `review` (B2, abajo).
- **Fix 2, `release <tarea>` se deja**: hecho como dice. La primera prueba suelta la reserva de m1 con exit 0, y M4 la
  pone roja.
- **Fix 3, `context`**: se hizo, con el texto del caso. Además, con una reserva o un WIP varados no se ofrece otra
  tarea: `claim` la negaría con «este runner ya tiene cobrar», y es la incoherencia entre `context` y `claim` que el
  239 evita. Ya regía «un runner, una tarea», así que no cambia el producto. El WIP varado se hizo distinto (B1, abajo).
- **Fix 4, `--here` lista lo que deja atrás**: se hizo, con `machine:` en la reserva, escrita al reservar. El texto
  cambió: «⚠ quedan reservadas desde otra máquina: cobrar (r1, máquina …). Se sueltan desde allá con ops release
  <planning> <tarea>, o pasá el hito de vuelta con --here. La lista es de lo publicado: lo que esa máquina reservó y no
  publicó no aparece.» Sin ninguna, sale una línea `=` que dice lo mismo de lo no publicado. Lo que el caso anticipaba
  se midió en el escenario B: la reserva sin publicar no se lista, y lo que protege es la negativa de `release <hito>`.
- **Pruebas y mutaciones declaradas**: las siete filas de la tabla tienen su mutación, M1 a M7. Todas salieron rojas
  sobre la versión de la ronda 1 (`620-mutations.txt`) y otra vez sobre la de la ronda 2 (`620-mutations-2.txt`), en
  copias de `ops copy` verificadas en verde antes de mutar. El 38 de 38 y el 63 de 63 constan sólo en el informe del
  constructor, no en una salida. Y `620-mutate-2.py`, tal como quedó en disco, corre `autobuild-claim.test.js`,
  mientras `620-mutations-2.txt` muestra pruebas de `autobuild-away.test.js` (B1c y N5): el script guardado no es
  exactamente el que produjo esa salida.
  - M5 sobrevivió en falso dos veces, por una mutación mal escrita, y la válida (`const stuck = false`) da rojo.
  - M7 pone rojas tres de `done-reviewer.test.js`.
  - Al cerrar se repitieron dos sobre el código final (`620-close-mutations.txt`, 17:34-17:36), en una copia de `ops
    copy` en `/var/tmp`, ya borrada. El 22 de 22 en verde antes de mutar se vio en la sesión, y la salida registra
    sólo el de después de restaurar. X1, `done` sin `elsewhere`, pone
    roja la primera prueba. X2, `release <hito>` sin `elsewhere`, pone rojas la primera y la del flujo por defecto.
- **Decisión 1**: se construyó tal cual, con su límite a la vista: el aviso de `--here` lo dice en cada salida.
- **Decisión 2**: el guard de límites no se tocó, y la revisión 1 no encontró un cierre que lo necesitara. La
  condición de reapertura, que el piloto muestre cambios hechos desde la máquina de antes que nadie cerró, queda escrita
  en la decisión del caso. La sección 14 del plan registra la decisión (`docs/plans/large-teams.md:810-811`).
- **Tradeoff 1, quien se olvida del `--here`**: se hizo. La negativa nombra el `--here` de vuelta, y la primera prueba
  lo comprueba con el texto entero.
- **Tradeoff 2, `machine:` en la reserva**: se hizo. La revisión 1 comprobó que `read` lo lee como opcional, que
  `validate`, `check`, `taskBranch` y `withFields` no se tocan, y que `review` agrega campos y conserva el resto. La
  quinta prueba recorre `review` y `done --reviewer` sobre una reserva con el campo. «Las reservas viejas sin el campo
  se tratan como hoy» vale para todo menos `--here`, que ahora las nombra aparte (N1, abajo).
- **Tradeoff 3, el retroceso**: se hizo. Sin `--here` de por medio y con reclamos con `machine`, la salida es la de
  hoy. Lo prueba «con una sola máquina, done, worktree y release del hito siguen como antes», verde contra `HEAD`
  (`620-red-head.txt`) y sobre el código final. Sin la clave `tasks`, `620-nokey.sh` da salida idéntica con `HEAD` y
  con el árbol en las dos rondas (`620-nokey-head-2.txt` contra `620-nokey-after-2.txt`). `claims-machine.test.js` y
  `done-waits.test.js` siguen verdes, salvo por la prueba del 602 adaptada (abajo). La excepción es un reclamo sin
  `machine` (N3, abajo).
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 602: el N3 de su cierre queda cerrado por este caso, y se anotó allá.
  - 592: `releaseMilestone` suma una negativa antes de la suya.
  - 605: su medición sostuvo la decisión 2.
  - 618: su fix 5 sigue siendo el dueño de la reserva huérfana. Ese estado ya no lo arma la máquina de antes: lo arma la
    que trabaja el hito cuando lo suelta con reservas sin publicar en la otra.

Lo que el enunciado no preveía:

- **B1. Un WIP varado dejaba `context` mudo** (revisión 1, P7 en `620-rev-wip.txt`). Pasaba con un plan sobre `cobrar`
  y la reserva ya soltada (que es lo que el `TAKEN` nuevo manda hacer), después del `--here` de la otra máquina.
  `context` daba `TASK (sin tarea disponible)` sin nombrar el plan, y la tarea reservada después no se ofrecía. Además,
  `autobuild` habría recibido `wipActive: true` con `task: null`. Ahora `stranded` sale aparte, `report.wip` es `null`
  y la línea `WIP` nombra el plan y las dos salidas. La parada `queue-unavailable` hace lo mismo. Prueba «con el plan de
  m1 en vuelo sobre cobrar…», que con el plan en IDLE vuelve a ofrecer `enviar`. B1a, B1b y B1c dan rojo
  (`620-mutations-2.txt`). La revisión 2 comprobó que el único consumidor de `wip` del JSON es `autobuild`.
- **B2. `ops review` publicaba desde la máquina de antes** (revisión 1, P1). La tarea pasaba a Review, quien revisa la
  cerraba y salía publicada. El caso no lo enumeraba, y contradecía la decisión 1: desde la máquina de antes sólo se
  suelta. Ahora se niega con `V.AWAY` antes de escribir la reserva. La primera prueba lo afirma en los dos modos, con
  el bare quieto y la reserva sin `phase: review`. B2 da rojo, y también la mutación propia de la revisión 2.
- **`machine:` en la reserva** era la mitad del fix 4 que el caso nombraba de pasada. Sólo la lleva la reserva de un
  hito compartido; en ops y en un hito personal no va. M8 da rojo.
- **La prueba del 602 adaptada es una quita a la vista.** «Soltar desde m1 un hito que m2 ya soltó…» soltaba el hito
  desde la máquina que no lo trabajaba, que es lo que la decisión prohíbe. Fue el único rojo del retroceso (237 de 238,
  `620-regression-1.txt`). Se le sumó `claim <hito> --here` en m2 antes de cada `release`, en sus dos mitades. Lo que
  mide sigue igual: m1 sin integrar contesta «ya estaba soltado» o nombra a quien lo tiene. La revisión 1 comprobó que
  no se aflojó.
- **El reclamo sin `machine` niega `release <hito>` desde cualquier máquina hasta un `--here`.** Lo decidió el
  constructor y lo aceptó la coordinación. Sigue lo que el 602 eligió para `claim`, que es el lado seguro. El 592 no
  salió en ninguna versión (`package.json` en 0.124.0), así que esos reclamos existen sólo en bancos. El texto no
  inventa máquina: «se reclamó antes de que el reclamo dijera desde qué máquina, así que no se sabe si ésta lo trabaja:
  pasalo a ésta con … --here y soltalo después» (P2, `620-rev2-after.txt`). La revisión 2 hizo que la línea `WIP` y
  `review-not-ready` digan «una máquina que el reclamo no dice», como `TAKEN` y `AWAY` (M1 y M2 de esa revisión).
- **`review-not-ready` no nombraba el plan varado** (M2 de la revisión 2). Con `--role review` y el plan propio en
  Review sobre un hito de otra máquina, decía «esta sesión no tiene una tarea en phase: Review», y era engañoso: la hay,
  sólo que varada. Ahora nombra el plan, el hito, su máquina y las dos salidas. Prueba «con --role review y el plan
  propio varado…», que además afirma que el mensaje viejo no sale. Rojo devolviendo la línea de la ronda 2
  (`620-mutations-3.txt`).
- **`done` sobre una tarea ya cerrada de un hito `elsewhere` también se niega** (N4 de la revisión 1, P5). Antes
  contestaba «ya tiene su entrada; no se reescribe». No hace daño, porque lo publicado ya salió. La salida es `release
  <tarea>` o un `--here`.
- **La parada de `autobuild` con la reserva atrás no nombraba soltarla** (N5 de la revisión 1). Ahora la nombra, con
  la prueba de `autobuild-away.test.js`, y N5 da rojo.
- **Un filtro de `leftBehind` sobrevivía a su mutación** (N2 de la revisión 1). Ahora la quinta prueba ejerce el ida y
  vuelta de `--here` y la reserva cerrada por quien revisa. N2a, N2b y N2c dan rojo.
- **Y2, una reserva cerrada por quien revisa dejaba a m1 sin cola si se quitaba su filtro** (contraste del cierre).
  Quitar `&& !done.set.has(slug)` de `stuck` (`engine/planning/state.js:93`) dejaba verdes las 54 pruebas, y la rama
  es observable: si quien revisa cerró la reserva de m1 y después m2 hace `--here`, la reserva sigue en m1, y con la
  mutación `context` da `TASK (sin tarea disponible)` sin decir por qué (`contraste-620-y2-mutated.txt`), mientras el
  código final ofrece `TASK enviar` (`contraste-620-y2-final.txt`). La quinta prueba de `claims-away` suma esa
  aserción (`test/cli/claims-away.test.js:196-203`), y Y2 ahora la pone roja (`620-mutations-4.txt`, 17:59, en una
  copia con 31 de 31 en verde antes de mutar y después de restaurar).
- **`queue-unavailable` decía «otra máquina» con un reclamo sin `machine`** (contraste del cierre, ítem 6; la
  revisión 2 lo había marcado como «ya pasaba antes»). La ronda 3 había igualado la línea `WIP` y `review-not-ready` a
  «una máquina que el reclamo no dice», y esta tercera salida quedaba como estaba. Ahora la dice igual
  (`automatization/workflows/autobuild.js:1246-1248`). Prueba «con un reclamo sin machine, queue-unavailable no dice
  que el hito es de otra máquina» (`test/workflows/autobuild-away.test.js:36-44`), que además afirma que «desde otra
  máquina» ya no sale. Y6, que devuelve el texto viejo, la pone roja (`620-mutations-4.txt`).

Anotado, sin arreglar. Ninguno impide entregar.

- **N3, un reclamo sin `machine` con una sola máquina cambia la salida sin `--here` de por medio** (revisión 1, P2).
  `done` y `release <hito>` se niegan, y `context` no ofrece nada. Se sale con un `--here`, y después todo anda
  (medido en P2). Contradice la letra del Tradeoff 3, y vale sólo para reclamos de bancos (arriba).
- **La negativa de `release <hito>` con un reclamo sin `machine` no tiene prueba.** La ejercen sólo las sondas P2 de
  las dos revisiones. Su texto podría cambiar sin que nada se ponga rojo.
- **M3 de la revisión 2, ya pasaba antes**: con un plan varado, `claim` de otra tarea sale bien, y esa tarea no se
  ofrece hasta poner el plan en IDLE. `context` ahora lo explica.
- **`--here` puede listar una reserva que la máquina de antes soltó sin publicar** (P7). El aviso dice «de lo
  publicado», pero no que pueda estar vieja.
- **Para otro runner de m1, `TAKEN` sale «ana — vos, desde otro runner» sin la máquina** (P4). Ya pasaba con el 592 y
  el 602.
- **`engine/cli/planning.js` tiene 498 líneas**, a dos del tope.
- **La corrida real gastó en Triage**: cada agente corrió su comando 4 veces, dos con `echo EXIT` y dos sin. Es sólo
  lectura.
- **Bancos ajenos**: en `/var/tmp` quedan `r620rev`, de las dos revisiones (102 MB), y 26 `cauce-test-*` de días
  anteriores, que no son de este caso.

Lo corrido (scratchpad de la sesión, archivos `620-*`, `contraste-620-*` y `620-autobuild/`). El último cambio al
código es de las 17:57:54, en `autobuild.js`, con las dos pruebas a las 17:57:19 y 17:57:27: son los arreglos de Y2 y
del ítem 6 del contraste. Antes, el último era de las 17:11:58, en la ronda 3 (`planning.js` y las dos pruebas).

- **La línea de base**, `620-baseline.txt` a las 16:08. El plan es `620-plan.md`, de las 16:09, y el primer archivo
  del diff es de las 16:11.
- **El rojo**: las tres pruebas de la ronda 1 contra `HEAD` (`620-red-head.txt`) dieron 2 de 3 en rojo. La tercera es
  la de retroceso y pasa con `HEAD`, como tiene que pasar. La del WIP vio su rojo con M10, que es el código de `HEAD`
  en ese punto. Las de la ronda 2 dieron rojo restituyendo la ronda 1 (B1a a N5), y las de la ronda 3 restituyendo la
  ronda 2 (`620-mutations-3.txt`, 17:13, en una copia con 8 de 8 en verde antes de mutar, según el informe del
  constructor). En el contraste del cierre, las 8 pruebas nuevas y la adaptada del 602 corrieron contra `HEAD`: 7
  rojas, y verdes sólo la de retroceso y la del 602 adaptada, como corresponde (`contraste-620-red-head.txt`, 24
  pruebas, 17 pasan y 7 fallan).
- **Las mutaciones**: 10 en la ronda 1, 19 en la ronda 2 y 2 en la ronda 3, todas rojas. Al cerrar, X1 y X2 sobre el
  código final, rojas. El contraste del cierre corrió además M3, M4, M5, M6, B2, Y1 (`reserved` sin marcar) e Y3 en una
  copia con 54 de 54 en verde antes y después, todas rojas (`contraste-620-mutations.txt`). **Sobrevive una, Y2**:
  quitar `&& !done.set.has(slug)` de `stuck` (`engine/planning/state.js:93`) deja las 54 en verde, y es observable. Si
  quien revisa cerró la reserva de m1 y después m2 hace `--here`, la reserva sigue en m1. Con el código final, `context`
  de m1 ofrece `TASK enviar` (`contraste-620-y2-final.txt`), y con Y2, `TASK (sin tarea disponible)` sin decir por qué
  (`contraste-620-y2-mutated.txt`). Se sumó el caso, y con él Y2 da rojo; Y6 también (`620-mutations-4.txt`, 17:59).
- **Las sondas sin modelo**: las de las dos revisiones (P1 a P9, `620-rev-after-2.txt` y `620-rev2-after.txt`). El
  arnés de `autobuild` de la revisión 2 (`620-rev2-harness.txt`, 17:09): `build` con reserva y plan, lo mismo con un
  reclamo sin `machine`, y `--role review` con el plan varado. Esa salida es anterior a la ronda 3, y en `--role
  review` muestra el mensaje viejo. El contraste del cierre lo repitió sobre el código final
  (`contraste-620-harness-final.txt`), y ahí sale «review-not-ready: ./planning/wip/r1.md apunta a cobrar… desde la
  máquina m2: o se pasa el hito a ésta con…». La reproducción sobre el código final (`620-close-repro.txt`).
- **La corrida real de `autobuild`** (`620-autobuild/report.md`), una sola, autorizada por la persona:
  - Motor: `07b6f339`, de `git stash create`. `git diff 07b6f339` contra el árbol dio 0 líneas antes y después de la
    corrida. Después de la corrida cambiaron sólo la rama de `queue-unavailable` para un reclamo sin `machine` y las
    dos pruebas (arreglos del contraste). En el código, `git diff 07b6f339` da sólo eso. La corrida tenía un reclamo
    con `machine`, así que su parada es la misma con el código final.
  - Banco: sidecar en `/var/tmp/cauce-620-run`, con ana en dos checkouts del mismo bare. m1 reservó `cobrar` sin
    publicar y escribió su WIP en Build; m2 hizo `--here`, y m1 integró.
  - `context` de m1, antes de la corrida: `TASK (sin tarea disponible)`, la línea `WIP` y `TAKEN cobrar (… tu reserva
    quedó en esta máquina…)`. En el JSON, `strandedWip` y `reserved: true`.
  - `claude -p` en m1 costó USD 0,74 y tardó 57 s, de 17:28:57 a 17:29:54. Exit 0. El journal tiene sólo Triage.
  - El transcriptor copió `strandedWip` y `reserved` igual que `context --json`.
  - La parada, literal: «la cola tiene 2 tarea(s) y ninguna disponible para este runner. cobrar y reembolsar son del
    hito ana.cobros, que tenés reclamado desde la máquina maquina-dos: si se trabaja desde ésta, lo pasa una persona
    con "ops claim <planning> ana.cobros --here"; esta corrida no lo mueve. Tu reserva de cobrar quedó en esta
    máquina: si no, soltala con "ops release <planning> cobrar". …/wip/var-tmp-cauce-620-run-m1-ops.md apunta a
    cobrar, del hito ana.cobros: o se pasa el hito a ésta, o una persona escribe status: IDLE en ese plan para tomar
    otra tarea.»
  - El bare y m1 quedaron iguales antes y después (`bare-before.txt` contra `bare-after.txt`, y `m1-before.txt` contra
    `m1-after.txt`, `diff` vacío). No quedaron procesos huérfanos y el banco se borró. La sesión queda en
    `$HOME/.claude/projects/-var-tmp-cauce-620-run-m1/`, copiada como `run.session.jsonl`.
- **Dos revisiones independientes**, de subagentes que no construyeron. La 1 (`620-review-1.md`, 16:43): aprobar con
  correcciones, B1 y B2, más N1 a N5. La 2 (`620-review-2.md`, 17:10): aprobar, más M1 a M3. La ronda 3 la revisó
  quien cierra (punto 11).
- **La cadena de ci a mano**, sin `npm`, con lo nuevo stageado (`620-ci.txt`, 17:16:48): `check`, `automation check`,
  `integration check`, `dead-code` y cobertura con exit 0. Dio 2314 de 2314 y 175 archivos en su piso, e incluye las
  dos pruebas de la ronda 3 (`:190` y `:1998` de la salida).

**Sin probar:** lo que sigue.

- `/autobuild --role review` con modelo real. La parada `review-not-ready` del plan varado corrió sólo con el arnés.
- `/autobuild` con modelo en el modo embebido. La corrida real fue en sidecar; el embebido corrió sin modelo, en la
  primera prueba y en la reproducción.
- Otros runners (Codex, Gemini, Antigravity), y red real con credenciales: todo el transporte fue contra bares locales.
- `--role review` con `--task` sobre el plan varado: `review-take` corre antes del freno nuevo y no se ejerció ese
  orden.
- Un piloto real con dos máquinas, que es la condición de reapertura de la decisión 2.

### Lista de cierre

1. hecho: `620-baseline.txt` (16:08), con el motor de `HEAD` `28cd990e` en sidecar y embebido. Ahí m1 recibe `TASK
   cobrar`, y `worktree`, `done` y `release ana.cobros` salen con exit 0, y el bare se mueve. En B, beto reclama y
   reserva `reembolsar`. En C, `--here` no lista nada.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo, 2 de 3 contra `HEAD` en la ronda 1 (`620-red-head.txt`), con la de retroceso verde a propósito.
   En el contraste, las 8 nuevas y la adaptada del 602 contra `HEAD` dieron 7 rojas, y verdes sólo la de retroceso y
   la del 602 (`contraste-620-red-head.txt`). Las pruebas de
   cada ronda se vieron rojas contra la ronda anterior (`620-mutations-2.txt` y `620-mutations-3.txt`). En verde, 2314
   de 2314 en la cadena de ci (`620-ci.txt`, 17:16:48), con las pruebas de la ronda 3 adentro, y 22 de 22 en la copia
   del cierre después de restaurar.
4. hecho: las siete declaradas, M1 a M7, rojas en la ronda 1 y en la 2. M8 a M10, B1a a B1c, B2, N1, N2a a N2c y N5
   también, y M1 y M2 de la ronda 3 (17:13). Al cerrar, X1 (`done`) y X2 (`release <hito>`) sobre el código de la ronda
   3 (`620-close-mutations.txt`), y en el contraste M3, M4, M5, M6, B2, Y1 e Y3, todas rojas
   (`contraste-620-mutations.txt`). La que sobrevivía, Y2, se contestó sumando el caso
   (`test/cli/claims-away.test.js:196-203`), y ahora da rojo. Y6, la del texto de `queue-unavailable`, también.
   Están en `620-mutations-4.txt` (17:59), en una copia con 31 de 31 en verde antes de mutar y después de restaurar.
   Ninguna sobrevive.
5. hecho: lo que se quita es que la máquina de antes cierre, arme árbol, pase a Review, suelte el hito y reciba la
   tarea, y que `wip` del JSON cuente el plan varado. Las aserciones de ausencia son `done/cobrar.md` que no existe, el
   bare quieto, la reserva sin `phase: review`, `doesNotMatch TASK cobrar` y `json.wip === null`. Y en
   `autobuild-away`, que el mensaje viejo de `review-not-ready` no sale. Se vieron rojas contra `HEAD` y con M1, M2,
   M5, M10, B1a y B2, y la de `autobuild-away` con M2 de la ronda 3. Lado a lado está la tabla de «Reproducción»,
   `HEAD` contra el código final. Sin la clave, la salida es idéntica (`620-nokey-*-2.txt`). La prueba del 602
   adaptada es la quita a la vista, declarada arriba.
6. hecho: bancos de dos máquinas sobre un bare, `git` y el CLI reales, sin dobles, en sidecar y embebido, sobre el
   código final (`620-close-repro.txt`, 17:32). Lo viejo se fue: `release ana.cobros` desde m1 pasó de exit 0 con el
   bare movido a exit 1 con el bare quieto, y el `claim reembolsar` de beto pasó de exit 0 a exit 1. Lo nuevo aparece:
   la negativa y la lista de `--here`.
7. hecho: la corrida real de `/autobuild` con Claude Code, autorizada por la persona, con el motor `07b6f339` igual al
   árbol final. Costó USD 0,74 y tardó 57 s. Paró en Triage con `queue-unavailable`, nombrando el hito, la máquina, el
   `--here`, el `ops release` y el `status: IDLE`. El transcriptor copió `strandedWip` y `reserved`, y el bare y m1 no
   cambiaron. `--role review` y el modo embebido con modelo están en «Sin probar».
8. hecho: lo que corrió y lo que no.
   - Corrieron sidecar y embebido, con la clave y sin ella, y una máquina y dos. También la reserva publicada y la sin
     publicar, el WIP varado, el WIP en Review, la reserva sin `machine` y el reclamo sin `machine`, el ida y vuelta de
     `--here` y la reserva cerrada por quien revisa. Y beto, otro runner de m1, el arnés de las tres paradas (repetido
     sobre el código final en `contraste-620-harness-final.txt`) y una sesión real de `autobuild`.
   - No corrió lo de «Sin probar».
   - Son posteriores al último cambio al código (17:57:54) `620-mutations-4.txt` (17:59) y `npm run ci` (18:03).
     Anteriores son la corrida real (17:28-17:29), lo corrido al cerrar (17:32-17:36) y el contraste (17:41-17:58).
     Lo que cambió después es la rama de `queue-unavailable` sin `machine` y una aserción de `context`: ninguna toca la
     reproducción, las negativas ni la parada de la corrida real, que tenía `machine`. Por eso no se repitieron. Las
     sondas de las revisiones son anteriores a la ronda 3, que cambió sólo dos textos con prueba propia, y de ellas se
     repitieron la reproducción y el arnés (`contraste-620-harness-final.txt`).
9. hecho: dos de cada cosa. Dos máquinas de ana con dos ids, dos personas (ana y beto), dos runners en m1 (P4), dos
   modos y dos motores (`HEAD` y el final). Dos hitos en la prueba del 602 adaptada, y en la corrida real dos entradas
   en `taken`, una reservada y otra no.
10. hecho: los dependientes.
    - `V.elsewhere` lo leen ahora `done`, `worktree`, `review`, `release <hito>` y `currentTask`. Con una máquina y
      sin la clave no cambia nada (prueba 3 y `620-nokey.sh`).
    - `wip` del JSON: su único consumidor es `autobuild`, que ahora lee `strandedWip` (revisión 2).
    - El formato de la reserva: `read`, `validate`, `check`, `taskBranch`, `withFields` y `review` (revisión 1).
    - `releaseMilestone` del 592: su negativa de reservas abiertas sigue después de la nueva.
    - La prueba del 602, adaptada. `done-reviewer` del 601 sigue verde y tiene a M7.
    - El plan, y el N3 del 602, se actualizaron en este cierre.
11. hecho: dos revisiones de subagentes que no construyeron. La 1 trajo B1 y B2, que impedían entregar, más N1 a N5.
    Se corrigieron B1, B2, N1, N2 y N5, y N3 y N4 quedaron declarados. La 2 revisó eso y aprobó, con M1 a M3. La ronda
    3, que corrigió M1 y M2, es posterior a la revisión 2: los cambios son de las 17:11, y la revisión, de las 17:10.
    La revisó quien cierra, leyendo `planning.js:333-337` y `autobuild.js:1189-1197`, con sus mutaciones de la ronda 3
    en rojo. Y la revisó también el contraste del cierre, independiente (`contraste-620.md`): leyó
    `planning.js:332-337`, `autobuild.js:1190-1197` y las dos pruebas nuevas, repitió el arnés sobre el código final
    (`contraste-620-harness-final.txt`) y corrió Y3 (quitar la rama `strandedWip` de `review-not-ready`), que da rojo.
    Fuera de Y2 (punto 4), ninguno encontró nada que impida entregar. Los arreglos de Y2 y del ítem 6 los revisó la
    coordinación, que no los construyó. Lo que no se ejerció está en «Sin probar».
12. hecho: el constructor hizo la pasada en cada ronda, y reescribió el comentario de `releaseMilestone` y el
    encabezado de `leftBehind`. Quien cierra recorrió los comentarios del diff final uno por uno, en los nueve archivos
    del motor y del workflow y en las tres pruebas. Ninguno es falso ni repite otro. `claims.js:116` y
    `planning/claims.js:125-126` hablan los dos de `machine` en la reserva, pero para destinos distintos: qué valor
    lleva y para qué existe el campo. La puerta de comentarios pasó en la cadena de ci.
13. hecho: `npm run ci` real sobre el árbol final, con los arreglos del contraste y lo nuevo stageado, a las 18:03:
    exit 0, 2315 de 2315 y 175 archivos en su piso (`620-npm-ci-2.txt`). Antes habían pasado la cadena a mano
    (`620-ci.txt`, 17:16:48, 2314 de 2314) y `npm run ci` real a las 17:43 (`620-npm-ci.txt`, 2314 de 2314). Después
    cambió sólo este cierre, y sobre él corrieron `issues.test.js`, `language.test.js` y `foreign-names.test.js`.
14. hecho: el cierre recorre el caso entero: Prioridad, Resumen, Reproducción y Síntoma, las citas de Causa raíz, los
    cuatro puntos del Fix, la tabla de mutaciones, las dos Decisiones, los tres Tradeoffs, Contexto y Relacionados. Lo
    que no se hizo dice dónde queda, en «Anotado» y en «Sin probar».
15. hecho: nombra lo corrido con su salida y su hora, la corrida real con su costo, lo que el enunciado no preveía, lo
    anotado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Corregido» de 0.125.0.
