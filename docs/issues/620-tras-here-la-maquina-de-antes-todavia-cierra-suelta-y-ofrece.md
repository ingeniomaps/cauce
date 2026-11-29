---
caso: 620
titulo: después de un --here, la máquina de antes todavía cierra, suelta y ofrece las tareas del hito
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 620 — Un hito pasado a otra máquina con `--here` se sigue trabajando desde la de antes, y ésa hasta lo puede soltar

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es la tercera parte del punto 11 de la fase 1c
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
