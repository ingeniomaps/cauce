---
caso: 754
titulo: la revisión cierra el hito aunque le queden tareas
estado: abierto
prioridad: alta
version-detectada: 0.127.0
---

# 754 — La revisión cierra el hito aunque le queden tareas

**🔴 abierto** · detectado en 0.127.0 · prioridad **alta**: `/autobuild --role review` escribe el checkpoint de «hito
terminado» después de cada tarea que aprueba, aunque el hito tenga más en la cola. Con
`humanCheckpointBetweenMilestones`, que el molde trae prendido, `ops work` para después de cada tarea.

## Resumen

Con el trabajo repartido entre quien construye y quien revisa (caso 430), la corrida de revisión cierra una sola tarea y
sale del bucle por `if (completed.length) break`, sin marcar `cut`. El cierre lee `!cut` como «el hito terminó» y escribe
`checkpoints/<hito>.md` en `pendiente`, que frena todas las corridas siguientes (`awaiting-review`) hasta que una persona
lo resuelva. Con varias tareas en un hito, alguien tiene que resolver un checkpoint falso después de cada una.

## Reproducción

Con el banco del 744 (una instancia sidecar, quien construye y quien revisa en la misma máquina, Claude Code 2.1.348):

1. Un hito con más de una tarea y `runner.humanCheckpointBetweenMilestones: true`, que es lo que trae el molde.
2. `ops work`.

## Síntoma

Un hito de 11 tareas. El encendido corrió tres vueltas (la revisión de `op-mul`, y la construcción y la revisión de
`op-div`) y paró:

```
{"rounds":[…3…],"stop":"planning frenado: awaiting-review","trouble":false}
$ git log --oneline -2
da19c5c chore(planning): await review of ops
650d168 chore(planning): close op-div
$ head -4 planning/checkpoints/ops.md
---
status: pendiente
hito: ops
```

Y el runner lo dijo: «`checkpoints/ops.md` dice que el hito terminó, y no es así: le quedan 9 tareas. Lo armó porque con
`--role review` no quedaba otra tarea para revisar, y lo leyó como cierre del hito».

## Causa raíz

`automatization/workflows/autobuild.js`:

- En el bucle de Pick, `if (ROLE === 'review') { if (completed.length) break`. Sale sin `cut = true`, a diferencia de las
  otras salidas que dejan tareas del hito en la cola (`--max`, el reclamo declinado).
- En el cierre, `if (completed.length && contract.humanCheckpoint && !cut && !crossed)` escribe el checkpoint.

En las corridas del 430 y del 744 no se vio, porque cada hito tenía una sola tarea.

## Fix propuesto

Que la revisión escriba el checkpoint sólo si el hito no tiene otra tarea en la cola ni en un WIP. Por ejemplo, releer el
contexto antes de cerrar y marcar `cut` si `planning.hasTask && planning.hito === currentMilestone`. Es la misma
condición con que el bucle sin rol sigue con la tarea siguiente.

## Tradeoffs

Releer el contexto cuesta una lectura más por revisión. Un hito con una tarea manual pendiente sigue abierto, igual que
sin rol.

## Contexto de descubrimiento

Las pruebas reales del 744 (2026-12-16), buscando el tope de 20 vueltas de `ops work` en un solo encendido. Para
alcanzarlo hubo que apagar el checkpoint entre hitos en el banco.

## Relacionados

- **430**: el reparto en dos roles, que introdujo esta salida del bucle.
- **293**: el mismo defecto con `--max 1`, arreglado marcando `cut`.
- **744**: `ops work`, al que esto frena después de cada tarea.
