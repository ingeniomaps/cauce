---
caso: 645
titulo: dos personas que se revisan entre sí no pueden, y la negativa no dice la salida
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 645 — Dos personas que se revisan entre sí no pueden, y la negativa no dice la salida

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es el reparto más común de un equipo de dos, y la corrida
para sin decir cómo seguir.

## Resumen

Con el árbol de tareas, quien construyó pasa su tarea a Review y su runner la conserva en `phase: Review` hasta que
otra persona la cierra. Si esa otra persona también tiene una tarea esperando revisión —se revisan entre sí—,
`/autobuild --role review --task <la del otro>` para con `review-not-ready`: `ops review-take` se niega porque el runner
ya tiene un WIP. Ninguna de las dos puede revisar. La salida existe —revisar con otro id de runner— y no la dicen ni la
negativa ni la guía.

## Reproducción

Dos máquinas, ana y beto, cada una con su tarea construida y pasada a Review con `ops review … --pr`:

```
ana$  claude -p "/autobuild --role review --task potenciar"
beto$ claude -p "/autobuild --role review --task restar"
```

## Síntoma

Corrida real del 2026-12-04 (`e2e/R/reviewA.out.json` y `reviewB.out.json` en el scratchpad de la sesión): las dos
sesiones paran con `review-not-ready` por la negativa de `review-take`, que la de beto cita literal:

```
este runner ya tiene potenciar en wip/<runner>.md: terminala o dejala en IDLE antes de revisar restar.
```

Relanzadas con `CAUCE_RUNNER` propio para la revisión, las dos revisaron y cerraron.

## Causa raíz

En `7252d362`, `engine/cli/review-take.js:171-174`: un runner lleva una tarea a la vez, y el WIP en `phase: Review` de
la tarea propia cuenta. Es el contrato del runner (BR-OPS-005); lo que falta es decir la salida.
`template/planning/delivery/tasks.md`, «Revisar la tarea de otra persona», y el párrafo del árbol en `teamwork.md` no
la nombran.

## Fix propuesto

1. La negativa de `review-take` nombra la salida: revisar con otro id de runner, `CAUCE_RUNNER=<otro id>`.
2. `tasks.md` y `teamwork.md` lo dicen.

No se cambia el contrato: dejar que un runner con WIP en Review tome otra tarea le daría dos WIP a un id, y el WIP es
un archivo por runner.

## Tradeoffs

- La salida pide abrir la sesión de revisión con una variable de entorno. Es lo que ya pide trabajar en paralelo en una
  máquina (`teamwork.md`).
- La negativa se alarga también cuando el WIP propio es de Build, donde la salida que corresponde es terminarla; por
  eso la frase nueva empieza con la condición.

## Contexto de descubrimiento

Corrida real con modelo del 2026-12-04 (caso 640, R1), seis sesiones `claude -p`.

## Relacionados

- 605: `review-take` y `--role review --task`. 601: `ops review`. 640: la corrida.

## Cierre

Construido en `feat/large-teams` sobre `7252d362` el 2026-12-04, en la misma tanda que los casos 640 a 645: un
constructor y tres pasadas de revisión para el grupo, un cierre por caso. La evidencia está en el scratchpad de la
sesión, en `fix/`: `ab.js` (el guion por el CLI real), `ab-before.out` (motor de `7252d362`), `ab-after.out` (versión
final), `ab-sidebyside.diff`, `mutate.sh` y `mutate-final.out` (27 mutaciones en una copia de `ops copy`, todas en
rojo), `review1.md` a `review5.md`, `contrast1.md` (el contraste de estos cierres) y `ci6.out` (la puerta).

- **Fix, punto 1.** Hecho: la negativa de `ops review-take` termina con «Si <tarea> está esperando su propia revisión,
  revisá <la otra> con otro id de runner: CAUCE_RUNNER=<otro id> al abrir la sesión.»
- **Fix, punto 2.** Hecho: `tasks.md`, «Revisar la tarea de otra persona», y el párrafo del árbol de `teamwork.md`.
- **Fix, el contrato.** Decidido que no, como dice el caso: un runner sigue llevando una tarea.
- **Tradeoff, la variable de entorno.** Como dice.
- **Tradeoff, el WIP en Build.** Hecho como dice: la frase empieza con la condición.

Lo que se corrió: `review-take.test.js`: con el WIP propio la negativa nombra la salida, y con otro id (`b2`) la misma
persona toma la revisión y su WIP queda igual; `mutate-final.out`: sacar la frase la pone roja. La salida en sí corrió
con modelo antes del arreglo: en la corrida real del 640, las dos revisiones relanzadas con `CAUCE_RUNNER` propio
cerraron (`e2e/R/reviewA2.out.json`, `reviewB2.out.json`).

Y la sesión con modelo se repitió sobre el motor de `54b284e4`, congelado (`e2e/R2/`, 2026-12-04): ana y beto construyeron
a la vez y cada una fue a revisar la tarea de la otra con el runner por defecto. Las dos recibieron la negativa nueva
con exit 1, literal en el `.jsonl` del subagente del recorrido de cada sesión: en la de ana, «…Si potenciar está esperando su propia revisión, revisá restar con
otro id de runner: CAUCE_RUNNER=<otro id> al abrir la sesión.» Las dos recomendaron el runner propio, y la de ana se lo
atribuye al bloqueo (`reviewA.log`, `reviewB.log`). Ninguna tocó el WIP de su tarea en Review: no hay Edit ni Write
en sus transcripciones y el archivo es anterior a la revisión. Relanzadas con `a-review` y `b-review`, las dos revisiones
cerraron: el `done/` del árbol remoto dice `owner: beto`, `reviewer: ana` para `restar` y al revés para `potenciar`.
Ninguna de las cuatro sesiones de revisión corrió `ops tasks sync` (contado sobre sus `.jsonl`): la parada previa de
la corrida del 640, por la reserva sin integrar, no apareció.

**Sin probar:** que el texto nuevo cambie lo que hace un modelo. Con la negativa vieja la sesión de ana ya había
propuesto sola un runner propio (`e2e/R/reviewA.log`); lo medido es que la salida está dicha y que seguirla cierra,
con una corrida por lado. Un primer intento de esta corrida paró en Ready por un banco mal sembrado y no midió nada
(`e2e/R2/fallida/`).

### Lista de cierre

1. hecho: la negativa de antes está en `e2e/R/reviewA.out.json` y `reviewB.out.json`, de la corrida real.
2. hecho: `feat/large-teams`, la rama del plan de equipos grandes (PR #1082), no `main`.
3. hecho: la aserción nueva de `review-take.test.js`, roja sin la frase (mutación) y verde con ella.
4. hecho: una mutación en `fix/mutate-final.out`, roja.
5. no aplica: no quita nada; alarga una negativa.
6. hecho: por el CLI real en el banco de revisión, en la prueba y en la sonda del contraste: con el motor de antes la negativa termina en «…antes de revisar dividir.», con el actual suma la salida; con `CAUCE_RUNNER=b2` sale con 0 y el WIP de `b1` queda igual.
7. hecho: cuatro sesiones reales de revisión sobre el motor final (`e2e/R2/reviewA`, `reviewB`, `reviewA2`, `reviewB2`): las dos primeras reciben la negativa nueva y proponen el runner propio; las dos relanzadas cierran.
8. hecho: corrieron la negativa con un WIP propio y la toma con otro id, por CLI y en sesión con modelo, después del último cambio al código. Por CLI el WIP propio estaba en Build (la prueba) y con modelo en Review; por CLI no corrió en Review.
9. hecho: los bancos de las pruebas y de `ab.js` llevan dos máquinas, dos personas y, donde decide el runner, dos ids (`r1`/`r2`/`r3`, `b1`/`b2`).
10. hecho: ninguna prueba ni mensaje dependía del texto viejo completo (la aserción existente mira el comienzo).
11. hecho: cinco pasadas independientes (`fix/review1.md` a `review5.md`), cada una sobre lo que cambió tras la anterior; las tres últimas, sin nada que impida entregar.
12. hecho: los comentarios que agrega el diff, uno por uno (listados con `git diff | grep "^+ *//"`); las revisiones 1 y 2 marcaron cinco viejos o duplicados y se corrigieron.
13. hecho: `npm run ci` sobre la versión final, con lo nuevo stageado: 2584 pruebas, 0 en rojo, 193 archivos en su piso de cobertura (`fix/ci6.out`).
14. hecho: arriba, por los tres puntos del Fix y los dos Tradeoffs.
15. hecho: nombra qué corrió y qué devolvió y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en 0.125.0 del CHANGELOG nombra el caso.
