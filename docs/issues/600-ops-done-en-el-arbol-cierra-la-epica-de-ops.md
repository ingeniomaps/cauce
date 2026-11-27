---
caso: 600
titulo: ops done de una tarea del árbol cierra la épica de ops si sus historias ya están consolidadas
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 600 — `ops done` de una tarea del árbol todavía puede reescribir `roadmap/`

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un hueco de la quita «`ops done` deja de cerrar la épica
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
   mutación sobrevivía— y se quitó» (`568-*.md:99-101`, y `:171`). Vale sólo cuando la tarea del árbol es una historia no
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

## Cierre

Se hizo lo propuesto: la condición del cierre de la épica en `engine/cli/done.js` suma `!tree`
(`const epic = !tree && P.readEpics(root).find(…)`), y el comentario de encima dice por qué: la épica se cierra en el
PR que lleva su evidencia a ops, una tarea cerrada en el árbol no la cierra —tampoco con sus historias ya
consolidadas— y lo hecho que cuenta es sólo el de ops.

Contra el caso:

- **Fix, `!tree` en la condición**: se hizo. Cubre la tarea que cita la épica y la variante de volver a cerrar una
  historia consolidada.
- **Fix, una tarea de ops sigue como hoy, también con la clave**: se hizo, y con una prueba que el caso no pedía: una
  tarea de ops (`pulir`, en `BACKLOG.md`) que cita la épica, con `sumar` hecha sólo en el `done/` del árbol, no la
  cierra, porque lo hecho que cuenta es el de ops. La pidió la revisión independiente (abajo).
- **Prueba, las dos de arriba con la épica byte a byte igual y sin la línea `roadmap/… (cerrada)`**: se hizo, en
  `test/planning/tree-writes.test.js`, «cerrar en el árbol no cierra la épica, aunque sus historias ya estén hechas en
  ops», con tres escenarios: (a) `restar` cita la épica y `sumar` está consolidada; (b) la variante, volver a cerrar
  `sumar`; (c) la tarea de ops de arriba.
- **Mutación declarada, quitar `!tree`**: se hizo, roja (abajo).
- **Sin la clave, la salida de `done` lado a lado**: se hizo, en la P4 del contraste del cierre
  (`contraste/probes.out` del scratchpad): sin la clave, el motor de HEAD y el actual dan lo mismo, «✓ done/sumar.md
  ✓ roadmap/epic-001-sumas.md (cerrada) rc=0 · status: closed». `sin-clave-real` no tiene épica y no cubre esto.
- **Tradeoff, `check` rojo antes y después**: comprobado en la prueba: después del cierre `check` sigue con
  «✗ … active sin historias pendientes; debe cerrar» y la épica igual. En la prueba real `done` sale ahora con 1 por ese
  `check` del final; antes salía con 0 porque había cerrado la épica.
- **Tradeoff, retroceso fuera del árbol**: ninguno; la condición sólo es falsa con `tree`, y `done-command.test.js` en
  verde.
- **Tradeoff, dependientes**: el prompt de cierre de `autobuild` (`automatization/workflows/autobuild.js` ~2551-2560)
  dice «sin tocar la épica», que vuelve a ser cierto, y además «si escribió y el check del final queda en rojo, no
  toques la entrada y decí qué marcó», que cubre el exit 1 nuevo. `CS.closedEpic` sólo se usa en `done.js`. La entrada
  del modo de tareas del CHANGELOG de 0.125.0 nombra ahora el 600, sin entrada nueva porque la versión está abierta.
- **Decisión 1, anotar la corrección en el cierre del 568**: se hizo, en «Lo que el enunciado no preveía» de ese
  cierre, sin cambiar su estado ni su lista.

Línea de base: `node --test test/planning/tree-writes.test.js`, 5 de 5 antes del cambio; y la prueba nueva, contra el
motor sin el arreglo, roja con `✓ roadmap/epic-001-sumas.md (cerrada)` en `restar`.

Lo corrido:

- `tree-writes.test.js`, roja antes del arreglo y verde después.
- Mutaciones en copias de `ops copy`, verdes antes de mutar: quitar `!tree`, roja en `restar`; con el loop sólo en la
  variante, también roja, en `sumar`; y leer lo hecho de la vista unida (`closed = ST.snapshot(root).done.set`), roja en
  (c). Esa última sobrevivía antes de sumar (c).
- Prueba real, `600-real.sh` y `600-real.out` del scratchpad: la receta del banco del 592 (`600-recipe.sh`), con las dos
  preparaciones del caso, el motor de antes (`git archive HEAD`) y el árbol, lado a lado, con las líneas que filtra el script (los `##` de la salida van como `==`, para no cortar esta sección):

```
== motor old, cita (done restar)
  ✓ ../acme-ops-tasks/done/restar.md
  ✓ roadmap/epic-001-sumas.md (cerrada)
  exit=0 · épica: status: closed
== motor old, variante (done sumar)
  sumar ya tiene su entrada en done/; no se reescribe
  ✓ roadmap/epic-001-sumas.md (cerrada)
  exit=0 · épica: status: closed
== motor arbol, cita (done restar)
  ✓ ../acme-ops-tasks/done/restar.md
  ✗ roadmap/epic-001-sumas.md: active sin historias pendientes; debe cerrar
  exit=1 · épica: status: active
== motor arbol, variante (done sumar)
  sumar ya tiene su entrada en done/; no se reescribe
  ✗ roadmap/epic-001-sumas.md: active sin historias pendientes; debe cerrar
  exit=1 · épica: status: active
```

- Sin la clave, lado a lado, la P4 del contraste del cierre (`contraste/probes.out`), una épica que se cierra por una
  tarea de ops:

```
  old: ✓ done/sumar.md ✓ roadmap/epic-001-sumas.md (cerrada)  rc=0 · status: closed
  cur: ✓ done/sumar.md ✓ roadmap/epic-001-sumas.md (cerrada)  rc=0 · status: closed
```

- `npm run ci` sobre el árbol final, después del último cambio de código: rc=0, 2064 de 2064, terminado 17:21 UTC
  (`ci-retrocesos.txt` del scratchpad).
- Las corridas reales se repitieron sobre el código final y dieron idéntico: `diff` vacío contra los `.out` guardados
  (`600-real.sh` y `596-603-real.sh`).

Lo que el enunciado no preveía: que la propiedad «lo hecho que cuenta es sólo el de ops» tampoco tuviera prueba; la
mutación a la vista unida sobrevivía, y la encontró la revisión independiente. El comentario de la prueba quedó en
«Caso 600.», porque la puerta de comentarios lo vio repetido con el del código. Y la puerta de idioma estaba en rojo
desde `e8208acd` por la prosa de los casos de la 1b (`Boolean`, `loosened`, `asking`, `views`): se declararon en
`test/support/english-words.txt`.

**Sin probar:** ninguna sesión real con modelo: el caso es del motor, sin modelo de por medio, y el camino por
`autobuild` no se corrió.

### Lista de cierre

1. hecho: `tree-writes.test.js` 5 de 5 antes del cambio, y la prueba nueva roja contra el motor sin el arreglo; la
   prueba real con el motor de antes, pegada arriba.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba nueva, roja antes del arreglo (`✓ roadmap/epic-001-sumas.md (cerrada)` en `restar`) y verde
   después.
4. hecho: tres mutaciones en copias de `ops copy`, verdes antes, las tres rojas; la de la vista unida sobrevivía y se
   le sumó el escenario (c).
5. hecho: es una quita (`done` deja de cerrar la épica desde el árbol) con su aserción de ausencia —sin la línea
   `roadmap/… (cerrada)` y la épica byte a byte igual—, vista en rojo con la mutación que devuelve el cierre; y el antes
   y el después lado a lado en la prueba real.
6. hecho: banco real de la receta del 592, sin dobles, con los dos motores: lo viejo (`status: closed`, exit 0) se fue y
   lo nuevo (`status: active`, el error de `check`) aparece.
7. no aplica: no depende de un modelo, un runner ni un sistema externo; el prompt de `autobuild` que lo cita se leyó y
   sigue siendo cierto, y no se corrió.
8. hecho: corrieron la tarea que cita la épica, la variante y la tarea de ops por la prueba, y las dos primeras en el
   banco real, repetido sobre el código final; y sin la clave, el cierre de la épica por una tarea de ops lado a lado
   con los dos motores, idéntico (P4 del contraste).
9. hecho: dos motores sobre el mismo banco, y dos fuentes de lo hecho —el `done/` de ops y el del árbol— en (c).
10. hecho: dependían el prompt de cierre de `autobuild` (sigue cierto y cubre el exit 1), `CS.closedEpic` (sólo
    `done.js`), el CHANGELOG de 0.125.0 (nombra el 600) y el cierre del 568 (anotado).
11. hecho: dos revisiones independientes, sobre el diff de los tres casos juntos (la primera se pidió como «revisión
    de 603, 596 y 600»). La primera aprobó con una corrección —la propiedad «lo hecho que cuenta es sólo el de
    ops» sin prueba ni comentario—, que se tomó: comentario y escenario (c). Lo cambiado después de la segunda —rechazar más de un `url`, re-envolver el CHANGELOG, la
    fila de la instancia en la prueba del 603, dos comentarios y el de `mountTaskTree`— lo revisó el contraste del
    cierre (`contraste-600-603-596.md` del scratchpad), sin nada que impida entregar; el cambio de los `url` se vio en
    rojo con su mutación. El contraste encontró además, y se arregló el 2026-11-27: el `git` de `notTheTree` heredaba
    las `GIT_*` del entorno (con el `GIT_DIR` del árbol, una carpeta suelta pasaba por árbol), y ahora corre sin ellas,
    como `sourceRoots` de `boundary.js`, con una aserción nueva en «lo montado que no es el árbol…» vista en rojo con
    su mutación (quitar el `env`); el encabezado de `notTheTree` volvió encima de la función; el mensaje del `origin`
    ya no dice «se comparan escritos igual»; y la fila de la instancia espera «no es un repositorio git», que es lo que
    mide. Una pasada acotada a esos cambios (2026-11-27) los aprobó sin nada que impida entregar: la mutación que quita el `env` se puso roja en la aserción nueva, y filtrar las `GIT_*` sólo puede endurecer la comprobación. Anotó, opinable: el filtro quita también `GIT_CONFIG_GLOBAL`, así que un árbol cuyo `safe.directory` viva en un config global redirigido se leería «no es un repositorio git», un falso negativo visible; `sourceRoots` hace lo mismo. Nada de eso toca `done.js`.
12. hecho: pasada de comentarios uno por uno sobre todos los que agrega el diff: el de `done.js` se reescribió para
    nombrar el caso y la propiedad de ops, el de la prueba quedó en «Caso 600.»; en la tanda se quitaron dos
    repeticiones (el encabezado de `notTheTree` y la prueba de `insteadOf`) y el de `mountTaskTree` remite a
    `notTheTree`. La puerta de comentarios pasa.
13. hecho: `npm run ci`, rc=0, 2064 de 2064, terminado 17:21 UTC después del último cambio de código
    (`ci-retrocesos.txt`). No hay archivos nuevos que stagear: el diff sólo modifica archivos trackeados.
14. hecho: este cierre recorre el Fix, la prueba, la mutación, el lado a lado sin la clave, los tres Tradeoffs y la
    decisión 1.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; el CHANGELOG de 0.125.0 nombra
    el 600 en la entrada del modo de tareas.
