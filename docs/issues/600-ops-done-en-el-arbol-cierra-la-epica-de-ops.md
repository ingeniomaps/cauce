---
caso: 600
titulo: ops done de una tarea del árbol cierra la épica de ops si sus historias ya están consolidadas
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 600 — `ops done` de una tarea del árbol todavía puede reescribir `roadmap/`

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: es un hueco de la quita «`ops done` deja de cerrar la épica
en `roadmap/`» (`docs/plans/large-teams.md`, §7 y §11), que el 568 dio por hecha en la versión abierta; el arreglo es
una condición y una prueba. No es alta porque no pierde datos: el estado de partida ya está rojo en `check`
(`✗ roadmap/epic-001-sumas.md: active sin historias pendientes; debe cerrar`, exit 1), así que lo que hace `done` es
cerrar algo que `check` ya exige cerrar, sólo que desde el lugar equivocado y fuera del PR de consolidación.

## Resumen

En modo de tareas, `ops done` no toca `roadmap/`: la épica se cierra en el PR que lleva su evidencia a ops (§7, «El
cierre de la épica pasa a la consolidación»). El 568 lo cumple cuando la tarea del árbol es una historia de la épica,
porque mira sólo el `done/` de ops y la tarea todavía no está ahí. Pero si la tarea del árbol **cita** la épica sin ser
una de sus historias, y todas las historias ya están en el `done/` de ops, `ops done` cierra la épica desde el árbol.
Y hay una variante: volver a correr `ops done` sobre una historia del árbol que ya está consolidada en ops y sigue en su
hito también la cierra.

## Reproducción

La receta del banco del 592, con dos preparaciones antes de empezar, desde `/var/tmp/cauce-b592/acme-ops`:

```bash
# 1. restar cita la épica sin ser una de sus historias
sed -i 's/^\(- \[ \] \*\*restar\*\* .*\) (service: api)$/\1 (epic: 001) (service: api)/' \
  ../acme-ops-tasks/people/ana/backlog/propio.md
# 2. la única historia de la épica, sumar, ya está consolidada en ops
cat > planning/done/sumar.md <<'M'
- [x] **sumar** (epic: 001) — Exportar sum
  acept: sum(2, 3) da 5.
  fecha: 2026-11-27
  done: api/sum.js exporta sum; npm test → exit 0, 1 passed
  qa: sum(2, 3) devolvió 5 por el camino del consumidor
  tests: C1 → api/sum.test.js › «suma dos números» — 2 + 3
  commit: n/a — prueba sin repositorio
  lane: lite
  review: n/a — prueba sin revisor
  critique: n/a — lite no corre crítica
M
```

La épica 001 tiene una sola historia, `sumar`, y sigue `status: active`. Motor de `feat/large-teams` en `56245dc6`, con
`CAUCE_OWNER=ana@example.com`. El estado de partida ya está rojo:

```
$ ops check planning
⚠ planning/done: sumar declara(n) un carril que convoca revisor y una revisión que no corrió: el carril reduce ceremonia, nunca evidencia
✗ roadmap/epic-001-sumas.md: active sin historias pendientes; debe cerrar

1 error(es), 1 advertencia(s)
(exit 1)
```

Y el cierre de `restar` desde el árbol:

```
$ CAUCE_RUNNER=r2 ops claim planning restar
$ CAUCE_RUNNER=r2 ops done planning restar --fields ../campos.txt
✓ ../acme-ops-tasks/done/restar.md
✓ roadmap/epic-001-sumas.md (cerrada)
✓ ../acme-ops-tasks/people/ana/claims/restar.md (reclamo soltado)
Queda en el árbol de tareas de esta máquina: publicarlo todavía no se puede.
⚠ planning/done: sumar declara(n) un carril que convoca revisor y una revisión que no corrió: el carril reduce ceremonia, nunca evidencia
✓ planning válido: 1 épica(s), 0 tarea(s) en cola, 1 terminada(s)
(exit 0)
$ grep '^status' planning/roadmap/epic-001-sumas.md
status: closed
```

**La variante**, sobre la receta con sólo la preparación 2: `sumar` está consolidada en ops y sigue en su hito del
árbol, y volver a cerrarla la cierra igual.

```
$ CAUCE_RUNNER=r1 ops done planning sumar --fields ../campos.txt
sumar ya tiene su entrada en done/; no se reescribe
✓ roadmap/epic-001-sumas.md (cerrada)
Queda en el árbol de tareas de esta máquina: publicarlo todavía no se puede.
⚠ planning/done: sumar declara(n) un carril que convoca revisor y una revisión que no corrió: el carril reduce ceremonia, nunca evidencia
✓ planning válido: 1 épica(s), 0 tarea(s) en cola, 1 terminada(s)
(exit 0)
$ grep '^status' planning/roadmap/epic-001-sumas.md
status: closed
```

El mismo cierre con `sumar` sin consolidar deja la épica `status: active`: es el camino que cubre la prueba del 568
(`test/planning/tree-writes.test.js:120-151`). Cuando la tarea ya salió de todo hito, `tree` da falso y la épica se
cierra: ése es el camino de ops de hoy, y está bien.

## Síntoma

Una tarea cerrada en el árbol edita el checkout de ops de la persona, fuera del PR de consolidación, y la épica queda
cerrada sin que la evidencia de esa tarea haya llegado a ops.

## Causa raíz

`engine/cli/done.js:126-135`: la condición del cierre de la épica no mira si la tarea es del árbol. `closed` es el
`done/` de ops (`:128`), y la épica se elige por `epic.stories.some(story.slug === slug) || task.epic === one.num`
(`:129-130`): con la tarea citando la épica y las historias ya consolidadas, `every(closed.has)` da verdadero. El cierre
del 568 cuenta que «un guard propio sobre eso sobraba —su mutación sobrevivía— y se quitó»: sobrevivía porque ninguna
prueba tenía historias ya consolidadas, que es el caso de arriba.

## Fix propuesto

- La condición de `done.js:131` suma `!tree`: en modo de tareas, una tarea del árbol no toca `roadmap/`, sea historia o
  no, y vuelva a cerrarse o no: `!tree` cubre la tarea que cita la épica y la variante. Una tarea de ops sigue como hoy, también con la clave `tasks` (lo decidió el 568: el árbol cambia lo que vive en el
  árbol).
- **Prueba:** las dos de arriba, con la épica byte a byte igual después del cierre y sin la línea `roadmap/… (cerrada)`
  en la salida. Es aserción de ausencia y se ve en rojo sobre el motor de hoy, que es la reproducción.
- **Mutación declarada:** quitar `!tree` de `done.js:131` pone rojas esas dos pruebas.
- **Sin la clave `tasks`**, la salida de `ops done` es la de hoy: el cierre de la épica sobre una tarea de ops,
  lado a lado (`✓ roadmap/epic-001-sumas.md (cerrada)` en los dos).

## Tradeoffs

- **`check` está rojo antes y sigue rojo después**: con el arreglo la épica queda `active` con todas sus historias
  consolidadas, y `✗ roadmap/epic-001-sumas.md: active sin historias pendientes; debe cerrar` sale hasta el PR de
  consolidación (fase 1c, punto 10) o hasta que alguien la cierre a mano. Es el comportamiento que el plan decidió —la
  épica la cierra quien lleva su evidencia a ops—, y hasta que ese punto exista es lo mismo que hoy cuando `done` avisa
  «cerrala a mano». Se comprueba en la prueba: después del cierre, `check` sigue con ese error y la épica igual.
- **Retroceso posible**: ninguno fuera del árbol, porque la condición nueva sólo es falsa con `tree`. Se comprueba con
  `done-command.test.js` en verde.
- **Dependientes que hoy afirman lo que el defecto desmiente**, y vuelven a ser ciertos con el arreglo: el prompt de
  cierre de `autobuild` (`automatization/workflows/autobuild.js:2551-2553`, «deja la tarea en su hito del árbol de
  tareas sin tocar la épica») y el CHANGELOG de 0.125.0 (`CHANGELOG.md:46-47`, «sin editar el hito ni cerrar la
  épica»). Como la versión está abierta, no hace falta una entrada nueva.

## Decisiones

1. **Decidido el 2026-11-27: el 568 queda cerrado, y en su `## Cierre` se anota la corrección citando el 600.** Lo anota
   quien construya este caso, al cerrarlo. El cierre del 568 dice, sin condición, «`done` … sin editar el hito ni cerrar
   la épica» y «La épica no se cierra porque `done` mira sólo lo hecho de ops; un guard propio sobre eso sobraba —su
   mutación sobrevivía— y se quitó» (`568-*.md:99-101`, y `:165`). Vale sólo cuando la tarea del árbol es una historia no
   consolidada; la mutación sobrevivía por falta de un caso, no porque el guard sobrara. Está resuelto en 0.125.0, que
   todavía no salió.

## Contexto de descubrimiento

Midiendo, para el 593, si las quitas de §11 de `ops done` ya estaban hechas, 2026-11-27. Sale como caso propio porque es
otro defecto y otra prueba, sin decisión que tomar.

## Relacionados

- 568, cuyo cierre dejó este hueco (ver la decisión 1).
- 593, que lo encontró.
- 592, cuya receta de banco usa; 601, de la misma tanda.
- 598: no lo llama. Este caso no publica nada, deja de tocar `roadmap/`.
