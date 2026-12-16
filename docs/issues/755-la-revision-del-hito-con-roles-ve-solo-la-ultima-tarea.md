---
caso: 755
titulo: la revisión del hito con roles ve sólo la última tarea
estado: abierto
prioridad: baja
version-detectada: 0.127.0
---

# 755 — La revisión del hito con roles ve sólo la última tarea

**🔴 abierto** · detectado en 0.127.0 · prioridad **baja**: con `runner.milestoneReview`, que el molde trae prendido, y
el trabajo repartido entre quien construye y quien revisa, la revisión de los commits del hito juntos cubre sólo la
tarea que cerró la última revisión. Y no sólo esa sección: «## Hito terminado» y «## Evidencia» del checkpoint
también nombran sólo esa tarea.

## Resumen

`reviewMilestone` revisa los commits de las tareas cerradas **en esta corrida** (`commitsOf`), y lo dice: «una del mismo
hito cerrada en una corrida anterior no entra». Con `--role review` cada corrida cierra una sola tarea, así que el
conjunto del hito nunca se revisa junto. Antes del 754 cada tarea tenía una revisión del hito de una sola tarea, que
repetía la revisión por tarea; desde el 754 la tiene sólo la última. Ninguna de las dos cosas revisa el conjunto.

## Reproducción

Un hito de tres tareas con `ops work`, quien construye y quien revisa (o `/autobuild --role build` y `--role review` a
mano), y `milestoneReview` prendido. La sección «## Revisión del hito» del checkpoint nombra una sola tarea.

## Causa raíz

`automatization/workflows/autobuild.js` → `reviewMilestone`: `covered` y la lista de commits salen de `completed` y
`commitsOf`, que viven en la corrida.

## Fix propuesto

Que la revisión del hito tome los commits de todas las tareas del hito, de sus entradas en `done/`, y no sólo los de la
corrida. Vale también para una corrida sin rol cortada con `--max`, que hoy tiene el mismo límite.

## Tradeoffs

Leer `done/` cuesta una lectura más, y una entrada vieja puede nombrar un commit que ya no está en la rama.

## Contexto de descubrimiento

La revisión independiente del arreglo del 754 (2026-12-16).

## Relacionados

- **754**: el arreglo que hizo visible el límite.
