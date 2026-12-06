---
caso: 635
titulo: ops context no resume lo que espera en el equipo y en lo global
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 635 — `ops context` no resume lo que espera en el equipo y en lo global

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es el punto 17 de la fase 3 (`docs/plans/large-teams.md:717`),
y sin él nadie ve, desde su cola, que un hito de su equipo lleva semanas sin que nadie lo tome.

## Resumen

§9 (`:501-504`): `ops context` ofrece lo suyo, después lo de sus equipos y después lo global, y «al final muestra cuánto
espera en el equipo y en lo global, y lo que más tiempo lleva esperando». El orden y `--hito` ya existen
(`engine/planning/view.js:125-137`, `engine/cli/planning.js:129`). El resumen no: `context` ofrece una tarea y no dice
nada de los hitos compartidos sin reclamar.

El otro pedido del punto 17 ya está hecho: quien construyó ve que otra persona le cerró la tarea. `context` dice
`STALE wip/r1.md apunta a dividir, que ya está en done/. La cerró beto…`, y `check` avisa lo mismo y pide soltar la
reserva. Se reproduce abajo, y el plan (`:717-719`) se corrige al cerrar.

## Reproducción

`f3/probe17.js` del scratchpad de esta sesión, sobre `reviewBench` en sidecar, con el motor de `1e0c7d9b`. Se suman un hito de
equipo (`teams/pagos/backlog/beto.cobros.md`, `cobrar`) y uno global (`global/backlog/beto.release.md`, `etiquetar`),
los dos sin reclamar. Después ana corre `context`.

## Síntoma

```
TASK   restar [lite]  service: api  hito: propio
ACEPT  anda.
WIP    idle
CLAIM  libre — tomala con `ops claim <planning> restar`
RULES  …
### claves del json: blocked checkpoint checkpoints task criteria epic wip runner wipFile staleWip queued blockedTasks humanActions owner today line otherLines writeTo claimed taken waiting manual manualHeld recurring nextEpic inbox rules surfaces kept treeSync local
### --hito beto.cobros exit 0 TASK   cobrar [lite] …
```

No hay línea ni campo con lo que espera en `teams/pagos` ni en `global`. Con el WIP de ana en Review sobre `dividir`,
cerrada por beto:

```
STALE  wip/r1.md apunta a dividir, que ya está en done/. La cerró beto, que la revisó: no quedó nada a medias. …
⚠ people/ana/claims/dividir.md: dividir ya está en done/; soltala con `ops release`
```

## Causa raíz

`engine/cli/planning.js` arma el informe (`:160-245`) desde la tarea elegida y no cuenta las tareas de los hitos
compartidos que nadie reclamó. Las fechas para «lo que más tiempo lleva esperando» no están en el hito: hay que
sacarlas de algún lado (decisión 1).

## Fix propuesto

Con árbol y registro, `context` imprime al final una línea por alcance compartido con algo sin reclamar:
`WAITING teams/pagos: 1 hito, 1 tarea — el más viejo, beto.cobros, desde 2026-12-01`, y lo mismo para `global`. En
`--json`, `waitingScopes: [{ scope, milestones, tasks, oldest: { id, since } }]`. Sin árbol, nada cambia.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| no se cuentan los hitos del equipo | «context resume lo que espera en el equipo» |
| se cuenta un hito ya reclamado | «un hito reclamado no espera» |
| se elige el más nuevo | «nombra el que más tiempo lleva esperando» |
| aparece sin árbol | «sin árbol, context no cambia» |

## Decisiones

1. **Desde cuándo espera un hito.** **Decidido** (Manuel, 2026-12-03), como se recomendaba: la fecha del commit que creó su archivo en el árbol
   (`git log --diff-filter=A`), que no pide un campo nuevo. Un campo `since:` escrito al crearlo es más barato de leer,
   pero lo tiene que escribir quien crea el hito, y los de hoy no lo tienen.

## Tradeoffs

- `context` corre al empezar cada fase de `autobuild`. Un `git log` por hito compartido es un proceso por hito, y se
  mide. Si cuesta, se lee una sola vez para todos los archivos del alcance.

## Contexto de descubrimiento

Punto 17 de la fase 3, al reproducirlo el 2026-12-03.

## Relacionados

- 605: el cierre de una tarea ajena, la parte del punto 17 que ya está hecha.

## Cierre

Construido en `feat/large-teams` sobre `1e0c7d9b` el 2026-12-03, en la misma tanda que el 633 y el 634. `tasks-age.js`,
que `context` ya consultaba para «lo que envejece», suma `waitingScopes`: por cada alcance compartido de la persona
—sus equipos y lo global—, los hitos sin reclamar con tareas pendientes, cuántas tareas, y el que más espera, con la
fecha del commit que creó su archivo (`createdOn`, un solo `git log` para todos). La salida, `WAITING <alcance>: …`.

Recorrido del caso:

- **Prioridad, Resumen y Reproducción.** Hecho, con `f3/probe17.js`. Lo que el plan decía del aviso a quien construyó
  («hoy lo dice sólo `done/`») estaba viejo: `context` ya decía `STALE … La cerró beto…`, y se corrigió en el plan
  (punto 17), como el caso pedía.
- **Causa raíz.** Cierta: `planning.js` no contaba los hitos compartidos sin reclamar. El arreglo no tocó
  `planning.js`, que está en 499 líneas, sino `tasks-age.js`, que `context` ya llama con árbol y persona.
- **Fix.** Hecho como se proponía. Un hito reclamado no espera, y uno sin tareas pendientes tampoco.
- **Pruebas y mutaciones declaradas.** Tres de las cuatro filas, hechas: M1 (no cuenta los equipos), M2 (cuenta lo
  reclamado) y M3 (elige el más nuevo), rojas. La cuarta, «aparece sin árbol», se decidió que no: `tasks-age.context`
  se llama sólo bajo `self.mounted && self.me` (`planning.js:284`), una condición anterior a este caso, y sin árbol no
  hay alcances compartidos que contar; no hay mutación de este cambio que la toque. Se sumó M4 (sin
  `--diff-filter=A`), que sobrevive y es equivalente: `git log` va del más nuevo al más viejo y la última fecha que
  se anota es la de la creación igual; el filtro sólo achica la salida.
- **Decisión 1.** Tomada por Manuel el 2026-12-03: la fecha sale del `git log`.
- **Tradeoff** (costo del `git log`). Medido por la 1.ª revisión: 137 ms con 20.000 commits en el árbol, un solo proceso
  por `context`.

Lo que el enunciado no preveía:

- **Un hito con un nombre fuera de ASCII quedaba sin fecha.** git cita esas rutas; la 1.ª revisión lo encontró y lo
  midió. Se arregló con `-c core.quotePath=false`, con su prueba («el hito con una ñ en el nombre cuenta con su
  fecha»), roja sin el arreglo. Un nombre con `"` o `\` sigue saliendo citado (2.ª revisión): queda anotado, porque
  `tree-check` no lo prohíbe y `-z` lo cubriría.
- **Un archivo borrado y recreado con el mismo nombre** queda con la fecha de la primera creación.
- **Un hito movido con `git mv`** dentro de `teams/` o `global/` pierde la fecha: git ve un renombre y `--diff-filter=A` sólo nombra la ruta vieja (medido por el contraste con git 2.53.0, `f3/redo/gitmv`). El `WAITING` sale sin «el que más espera» si es el único del alcance. Queda anotado.
- **El hito sin tareas pendientes** no tenía prueba (contraste). Se sumó «un hito sin tareas pendientes no espera», y la mutación M25 (sin `if (!tasks) continue`) la pone roja.

Probado:

- Línea de base: `f3/probe17.out`, sin `WAITING` ni `waitingScopes`.
- Después: `f3/probe17.after.out`, con `WAITING teams/pagos: 1 hito, 1 tarea sin reclamar — el que más espera,
  beto.cobros, desde 2026-12-03` y la de `global`, y el `STALE` del cierre ajeno igual que antes.
- `context-waiting.test.js`: 4 de 4, en sidecar y embebido. Las tres primeras, rojas antes del arreglo; la del hito cerrado, roja con M25.
- Mutaciones en copias de `ops copy` sobre el código final (`f3/mut-final.out` y `mut-final2.out`): M1, M2, M3 y M24 (rutas citadas), rojas; M4, equivalente.
- `npm run ci`: ver la lista.

- Las sondas de después se repitieron sobre el código final, en `f3/redo/` (`probe16.out`, `probe16b.out`, `probe17.out`, `probe634real.out` y `same-new.out`): sin rutas ni SHA dan lo mismo que las anteriores, y `same-old` contra `redo/same-new` sigue difiriendo sólo en `declaredIn`.

**Sin probar:** una instancia real con muchos equipos; otro runner que no sea Claude Code.

### Lista de cierre

1. hecho: línea de base con el motor de `1e0c7d9b`, `f3/probe17.out`.
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: las dos primeras pruebas, rojas sin la implementación (`WAITING` ausente, `waitingScopes` indefinido), y la de la ñ, roja sin `core.quotePath=false`; las tres, verdes.
4. hecho: M1, M2, M3 y M24, rojas en una copia sobre el código final, y M25, roja; M4 sobrevive y es equivalente (arriba).
5. no aplica: no quita ni reemplaza nada; sólo agrega una línea y un campo.
6. hecho: (repetido sobre el código final, `f3/redo/`) la sonda por el CLI en un banco de dos máquinas, antes y después; el aviso a quien construyó sigue igual.
7. no aplica: es un comando del CLI que no depende de un modelo, y el caso no pide una corrida real.
8. hecho: sidecar y embebido, equipo y global, reclamado y sin reclamar, nombre con ñ. No corrió una sesión real.
9. hecho: dos personas en dos máquinas, dos alcances y dos hitos en el mismo alcance.
10. hecho: lo único que lee el informe nuevo es `context`; `--json` suma un campo sólo cuando hay algo que esperar.
11. hecho: cuatro pasadas de subagentes que no construyeron, sobre la tanda 633-635.
    - La 1.ª encontró dos cosas que impedían entregar, y se arreglaron: el runner de `review-take` (`asked.id`) y las rutas citadas del `git log`. También varias opinables, que se arreglaron o se anotaron.
    - La 2.ª encontró el escape por un enlace dentro del árbol de la revisión, que se arregló con su prueba.
    - La 3.ª encontró que `reviewedBy` le creía al `tree:` del WIP, y se endureció con dos pruebas.
    - La 4.ª, sobre ese último cambio, no encontró nada que impida entregar; sus opinables están anotados en el 634.
    - Después, el contraste del cierre encontró el mensaje de `ops worktree --line` (633) y un hito sin prueba (635). Se arreglaron con su prueba, y una 5.ª pasada revisó esos cambios: sin nada que impida entregar. Sus tres opinables (la rama «commitealo» sin aserción, un regex truncado y la forma del fixture de `done`) se aplicaron (`f3/review5.md`).
    - Informes en `f3/review1.md` a `review4.md`.
12. hecho: pasada de comentarios: `createdOn` dice por qué un solo `git log` y por qué sin citar; `waiting`, su contrato.
13. hecho: `npm run ci` sobre el estado final, con los archivos nuevos y los casos stageados: 2539 de 2539 y exit 0, con la cobertura sobre sus pisos (`f3/ci7.log`). Las corridas anteriores frenaron por el ancho de línea, la puerta de idioma, un comentario repetido y la cobertura de `line-trees.js` (96 % → 87 %); se arreglaron sumando pruebas, no bajando el piso.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción, Síntoma, Causa raíz, Fix, la tabla, la Decisión, el Tradeoff, Contexto y Relacionados.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
