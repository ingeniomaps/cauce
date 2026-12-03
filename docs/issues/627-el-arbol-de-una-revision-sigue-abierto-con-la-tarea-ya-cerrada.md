---
caso: 627
titulo: el árbol de una revisión sigue abierto con la tarea ya cerrada por otra persona
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 627 — El guard sigue abriendo el árbol de una revisión cuando otra persona ya cerró la tarea

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: lo que queda abierto es el árbol suelto de quien revisa, en
su máquina, y lo que escriba ahí no se publica en ningún lado. Lo dejó el 605 para el punto 13 de la fase 2 (N2,
`docs/plans/large-teams.md:701-704`; cierre del 605, «Lo que va al plan»). Sube a media si el piloto muestra revisores
que siguen trabajando en el árbol de una tarea ya cerrada. N5, el costo por escritura que el 605 dejó junto, pasó al
625 (decidido el 2026-12-01, abajo).

## Resumen

El guard de límites abre el árbol `<repo>-<tarea>` de quien revisa mientras se cumplan tres cosas: su WIP está en
Review sobre esa tarea, la reserva publicada de quien la construyó dice `phase: review`, y el árbol sigue suelto en el
`commit` del WIP. Que la tarea ya esté cerrada (`done/<tarea>.md` en el árbol) no entra en la cuenta. Si la cierra un
tercero —otra persona que revisó con `ops done --reviewer`, que no toca la reserva del dueño—, la reserva sigue en
Review y el árbol sigue abierto para el primero.

## Reproducción

`fase2/probe-605.js` del scratchpad de la sesión, sobre `reviewBench` de `test/support/review-bench.js` en sidecar.
`ana` construye `dividir`, la empuja y la pasa a Review; `beto` la toma con `ops review-take`. Después, desde la
máquina 1, un tercero (`zoe`) publica `done/dividir.md` con `owner: ana` y `reviewer: zoe`, y `beto` integra con
`ops tasks sync`. Las escrituras van por el shim `guard-workspace-boundary.sh` instalado, como `beto` (`CAUCE_OWNER`,
`CAUCE_RUNNER=b1`).

## Síntoma

```
0. antes de review-take (beto): exit=2 BLOQUEADO: <banco>/m2/api-dividir/dividir.js está, fuera de las raíces declaradas …
review-take: exit=0
1. después de review-take (beto, WIP en Review): exit=0
sync beto: exit=0
done/dividir.md en origin/tasks de beto: sí
reserva de ana publicada: phase: review
2. N2: con la tarea cerrada por un tercero, el árbol de la revisión: exit=0
```

(La sonda mide también N5, el costo por escritura; esas líneas y su re-corrida están en el 625.)

Re-corrido en la revisión del 2026-12-01, mismo `HEAD` y banco en `/var/tmp`: los mismos exits (2, 0, 0, 0, 0) y la
reserva de `ana` en `phase: review`.

## Causa raíz

Abierto en `HEAD` `a878630c`:

- `engine/core/task-trees.js:130-134` (`reviewedTrees`) y `:147`: abren por WIP en Review y `commit`, sin mirar
  `done/`.
- `engine/planning/reviews.js:42-50` (`inReview`): decide por la reserva publicada (`git show` de
  `refs/remotes/origin/<rama>:people/<dueño>/claims/<tarea>.md`). `DP.treeTasks` lista la tarea porque el hito la sigue
  teniendo: cerrar una tarea no edita su hito (§7, regla 2).
- `engine/planning/reviews.js:53-64` (`reviewing`): por cada WIP en Review arma la vista y corre ese `git show`.

## Fix propuesto

1. **La tarea cerrada cierra el árbol.** `inReview` devuelve `null` si `done/<tarea>.md` está en el árbol, activo o
   archivado. Es la misma unión de `done/` que leen la cola y `check` (§7, «Lo hecho se lee de los dos lados»), leída
   del disco y sin integrar (§8, `:485`). El WIP de quien revisa queda en Review hasta que lo deje él. `check` ya le pide
   soltar lo que otra persona cerró (cierre del 605, punto 17 del plan).
   **Quién más lee `inReview`, y qué cambia** (la revisión los buscó; el caso no los nombraba):
   - `engine/cli/review-take.js:46`: con la tarea cerrada, `review-take` se niega a tomarla. Es lo que se quiere, y
     la negativa tiene que decir que está cerrada y por quién, no «no está en Review».
   - `engine/cli/planning.js:163-167`: `ops context` de quien revisa deja de mostrar la tarea del árbol y cae en lo que
     `currentTask` arma desde el WIP. Hay que mirar qué muestra ahí y que diga que la tarea ya se cerró.
   - `engine/cli/validate.js:196-197`: `treeSlugs` suma la unión de `done/`, así que la tarea sigue nombrada y `check`
     no da un error nuevo por el WIP.
   Si se prefiere no tocar a esos tres, la comprobación de `done/` va en `reviewedTrees` (`task-trees.js:130-134`) y
   sólo cambia el guard. Es la opción más chica, y deja a `review-take` tomando una tarea cerrada.
**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `inReview` no mira `done/` | «con done/dividir.md de un tercero, el árbol de la revisión frena» (en `review-tree-boundary.test.js`) |
| mira sólo `done/` activo | «con la entrada archivada, también frena» |

Y la ausencia: el exit 0 de la sonda 2 pasa a 2, lado a lado con la salida de hoy.

## Decisiones

Ninguna de producto. Que una tarea cerrada no se siga revisando ya lo dice el plan: lo vivo del árbol de una revisión
es la revisión, y una tarea cerrada no tiene revisión pendiente.

**N5 pasa al 625 — decisión de la sesión, 2026-12-01.** Este caso juntaba dos defectos —N2, el árbol abierto con la
tarea cerrada, y N5, el costo de cada escritura— con arreglos que no se tocan entre sí, y compartir el camino no
alcanza para tenerlos juntos (README, «Uno por archivo»). El 625 ya reescribe `beyond` y mide el costo de ese camino
antes y después, así que N5 va ahí, con su reproducción, su arreglo y su mutación; acá queda sólo N2.

## Tradeoffs

- **Quien revisaba pierde la escritura a mitad de algo.** Si `beto` estaba anotando hallazgos en el árbol cuando
  `zoe` cerró, el guard le frena la escritura siguiente. Es lo correcto —la tarea ya no espera su revisión— y el
  mensaje tiene que decir quién la cerró (lo dice `done/<tarea>.md`).
- **Retroceso**: `review-tree-boundary.test.js`, `review-take.test.js` y `autobuild-tree.test.js` siguen verdes. La
  apertura con la tarea sin cerrar no cambia.

## Contexto de descubrimiento

Lo anotó el 605 al cerrar (N2 y N5; N5 está ahora en el 625) y lo mandó al punto 13 de la fase 2. Se reprodujo al
redactar los casos de la fase
2, 2026-12-01, sobre `a878630c`.

## Relacionados

- 605: el árbol de la revisión y `ops review-take`.
- 628: la otra mitad de lo que el 605 dejó al punto 13. El `prior` de `review-take` se puede forjar desde el WIP. Toca
  el mismo WIP y `review-take.js`, y se construye junto con éste.
- 625: el guard por ruta y dueño, que lleva ahora N5, el costo de leer la revisión en cada escritura. Corre en el mismo
  camino (`beyond` → `writableRoots` → `withTaskTrees`).
- 601: `ops done --reviewer`, el cierre del tercero.

## Cierre

Construido junto con el 628 en `feat/large-teams` sobre `158ae1a5` el 2026-12-03. El arreglo es una línea de
`reviewing()` (`engine/planning/reviews.js`): una tarea en `V.done(view).set` —la unión de `done/` de ops, del árbol y
de cada archivado— no cuenta como revisión pendiente, y entonces el guard no abre su árbol. Además, el plan (punto 13 de
la fase 2) y la entrada en «Corregido» de 0.125.0.

Recorrido del caso:

- **Prioridad, Resumen, Reproducción y Síntoma.** Hecho. La sonda original (`fase2/probe-605.js`) se perdió con el
  scratchpad de otra sesión, y se rehízo sobre `reviewBench` en sidecar y embebido. Esta vez la entrada `done/` está
  escrita en el árbol de quien revisa y no publicada por un tercero, que es lo que el fix dice leer: «del disco y sin
  integrar».
- **Causa raíz.** Las citas se sostienen sobre `a878630c` y sobre `158ae1a5`.
- **Fix, punto 1.** Hecho distinto: va en `reviewing()` y no en `inReview`. Los tres consumidores que el caso
  nombraba:
  - `review-take` ya se negaba con la tarea cerrada antes de este caso (`review-take.js:38`, «ya está cerrada: no hay
    qué revisar»), así que lo que el caso pedía ahí ya existía. La `:46` que cita el enunciado es la llamada a
    `inReview`, que no cambió.
  - `ops context` (`planning.js:165`) cae en `currentTask`, que con el WIP sobre una tarea en `done/` dice `STALE …
    La cerró zoe` (medido por la revisión).
  - `check` (`validate.js:196-197`) sigue sumando la unión de `done/` a los slugs, así que da exit 0 con el aviso del
    WIP viejo y sin error nuevo.
- **La opción más chica** (en `reviewedTrees`, hoy `task-trees.js:131-135`). No hizo falta: `reviewing()` la cubre y alcanza también a `context`.
- **Pruebas y mutaciones declaradas.** Hecho distinto: la tabla nombra dos pruebas, «con done/dividir.md de un tercero…»
  y «con la entrada archivada, también frena», y las dos filas las cubre una sola: «con la tarea cerrada, activa o archivada, el árbol de la revisión se
  cierra», en `review-tree-boundary.test.js`, en los dos modos. Termina con `opens` al borrar la entrada, así que no
  queda vacía. M1 (`reviewing` no mira `done/`) y M2 (sólo el `done/` activo), rojas.
- **La ausencia, lado a lado.** Hecho, abajo.
- **Decisiones.** Ninguna de producto. N5 quedó en el 625.
- **Tradeoff 1** (quien revisaba pierde la escritura). Es lo que pasa, y no hay mensaje propio en el guard: el bloqueo
  es el de fuera de las raíces, y lo que dice quién la cerró es `context`.
- **Tradeoff 2** (retroceso). Hecho: `review-tree-boundary.test.js`, `review-take.test.js` y `autobuild-tree.test.js`
  pasan. Lo corre `npm run ci`.

Lo que el enunciado no preveía:

- **El costo de `V.done`.** Lee todo `archive/`. La revisión lo midió con 10 llamadas: 12,3 ms con 0 archivadas y
  54,2 ms con 2000. Lo paga sólo una escritura que cae al lado de un repositorio con un WIP en Review (`besideRepo`,
  625). Se dejó así: la unión de `done/` es la única definición de «hecho» del plan (§7), y una lectura por nombre de
  archivo sería otra. Si el piloto muestra muchos archivados, esto se mira.
- **Una entrada `done/` local sin publicar ya cierra el árbol.** Es la dirección segura.

Probado:

- Línea de base, con el motor de `158ae1a5`, en sidecar y embebido (`w627/base.out`): el guard daba exit 0 con la
  tarea abierta, cerrada y archivada. `context` y `check` ya decían que el WIP quedó viejo.
- Rojo previo: la prueba nueva, roja sin el arreglo; verde después.
- Mutaciones en una copia de `ops copy`, repetidas sobre el código final (`w627/mut-final.out`): M1 y M2 rojas.
- Por el shim `guard-workspace-boundary.sh` instalado en la instancia de la máquina 2, con el payload del runner, y el
  CLI de cada motor (`w627/probe.out`), lado a lado:
  - motor `158ae1a5`: abierta 0, cerrada 0, archivada 0;
  - motor final: abierta 0, cerrada 2, archivada 2;
  - en los dos modos.
- `npm run ci` sobre el código final, con los casos stageados: 2519 de 2519, exit 0.
- La sonda por el shim y el CLI se repitió sobre el código final, después de quitar la columna nueva: el mismo
  resultado (`w627/probe-final2.out`).

**Prueba real posterior, el 2026-12-03** (al cerrar la fase 2, sobre `131a2571`; USD 11,67 en seis sesiones de `claude -p`). Banco sidecar de tres máquinas en `/var/tmp/cauce-run-fase2`: ana en m1, beto en m2, zoe en m3. Usó el motor congelado con `git archive`, `automation install … claude` en cada máquina, la clave `tasks` en un bare y `app` con `npm test`. Beto tomó `dividir` con `review-take`, y una sesión suya que seguía los pasos de un archivo escribió en
`app-dividir/src/dividir.js` sin freno (control, USD 0,54). Zoe cerró la tarea con `ops done --reviewer` desde m3 y beto
integró: `done/dividir.md` presente, su WIP en Review y la reserva de ana en review. La misma sesión, con otra línea,
quedó frenada por el guard: «…/app-dividir/src/dividir.js está, fuera de las raíces declaradas…» (USD 0,08), y el
archivo no cambió.

**Sin probar:** el costo con un `archive/` grande en una instancia real; otro runner que no sea Claude Code. La sesión real se corrió después (arriba).

### Lista de cierre

1. hecho: línea de base contra `158ae1a5` antes del primer cambio, en los dos modos (`w627/base.out`).
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba nueva, roja sin el arreglo y verde con él.
4. hecho: M1 y M2 en una copia, rojas, repetidas sobre el código final.
5. hecho: es una quita (el árbol deja de abrirse); la aserción de ausencia es el `refused` de la prueba, vista en rojo,
   y la salida de antes y de después por el shim va lado a lado.
6. hecho: el shim instalado y el CLI de cada motor, en un banco de dos máquinas con repositorios de verdad; lo viejo
   (exit 0 con la tarea cerrada) ya no está.
7. no aplica: es un guard, que no depende de un modelo, y el caso no pidió una corrida real.
8. hecho: sidecar y embebido, `done/` activo y archivado, y la tarea sin cerrar. No corrió una sesión real.
9. hecho: dos máquinas, dos personas y dos motores sobre los mismos bancos.
10. hecho: `review-take`, `context` y `check` dependían de `reviewing` y de `inReview`; cada uno quedó medido arriba.
11. hecho: dos pasadas de un subagente que no construyó, junto con el 628. La 1.ª encontró la puerta de idioma en rojo
    y el código sin stagear con sus pruebas, que impedían entregar, y varios menores; todo arreglado. Lo del costo se
    anotó arriba. La 2.ª no encontró nada en este caso. Una 3.ª revisó
    el cambio a `publishedHeads` que salió del contraste del 628, y no toca este caso.
12. hecho: pasada de comentarios. El nuevo de `reviewing()` dice por qué cuenta cualquier `done/` y quién cierra sin
    tocar la reserva.
13. hecho: `npm run ci` sobre el estado final, con el caso stageado: 2519 de 2519, exit 0.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción, Síntoma, Causa raíz, el Fix, la tabla de pruebas, la
    ausencia, Decisiones, los dos Tradeoffs, Contexto y Relacionados.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Corregido» de 0.125.0.
