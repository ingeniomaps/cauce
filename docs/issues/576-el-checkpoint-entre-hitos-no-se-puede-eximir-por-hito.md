---
caso: 576
titulo: el checkpoint entre hitos no se puede eximir por hito, y un hito de trabajo recurrente frena la línea cada período
estado: aplazado
prioridad: baja
version-detectada: 0.124.0
reabrir-si: una segunda instancia apaga humanCheckpointBetweenMilestones o pide eximir un hito por el freno de un hito sin resultado propio, o la que lo pidió cuenta más de un checkpoint por mes resuelto sin revisar nada
---

# 576 — El checkpoint entre hitos no se puede eximir por hito

**⏸ aplazado** · detectado en 0.124.0 · prioridad **baja**: `runner.humanCheckpointBetweenMilestones` vale para todos
los hitos o para ninguno. Un hito que sólo junta trabajo recurrente —actualizar dependencias, revisar el gasto del
mes— deja un checkpoint `pendiente` cada vez que se vacía y frena la línea hasta que una persona lo resuelva, aunque
no haya nada que revisar entre ese hito y el siguiente. La alternativa, apagar la llave, saca el freno también entre
hitos de producto.

## Resumen

El checkpoint existe para que una persona mire el resultado de un hito antes de seguir con el próximo. Un hito de
recurrencias no tiene resultado propio: cada tarea trae su evidencia en `done/` y no cambia lo que sigue. Con la llave
global, la instancia elige entre un freno de más por período o ningún freno.

## Reproducción

```bash
git clone https://github.com/ingeniomaps/cauce && cd cauce
# La llave es un booleano del runner, sin nada por hito:
grep -n "humanCheckpointBetweenMilestones" engine/config/validate.js engine/cli/contract.js
# Y autobuild escribe el checkpoint de cualquier hito que cierre:
sed -n '2789,2792p' automatization/workflows/autobuild.js
```

## Síntoma

En una instancia con `humanCheckpointBetweenMilestones: true`, un hito `recurring` (`backlog/recurring.md`,
`order: 5`) con `costos-2026-11` y `deps-2026-11`: al cerrar la segunda, el recorrido escribe
`checkpoints/recurring.md` en `pendiente` y la línea principal queda frenada hasta resolverlo, una vez por mes.
No lo corrí todavía hasta el cierre: es lo que dicen el protocolo (`template/planning/PROTOCOL.md:110`) y la
condición de `autobuild.js:2789`.

## Causa raíz

`engine/config/validate.js:63` declara la llave entre los booleanos del runner, `engine/cli/contract.js:265` la pasa
como `humanCheckpoint`, y `automatization/workflows/autobuild.js:2789` decide sólo con
`completed.length && contract.humanCheckpoint && !cut`: no hay dato del hito que entre en la decisión.

## Fix propuesto

Un campo opcional en el frontmatter del archivo de hito, `checkpoint: false`, que `autobuild` lea en esa condición, y
`check` lo informe como exención —igual que nombra un override— para que la excepción quede a la vista. Sin el campo,
todo sigue igual. `ops done` no escribe checkpoints (`grep -n checkpoint engine/cli/done.js` no devuelve nada), así
que el campo lo lee sólo `autobuild`.

## Tradeoffs

- Es una puerta para saltear la revisión: un hito de producto marcado `checkpoint: false` la pierde sin que nadie lo
  note, salvo por el aviso de `check`.
- Un hito en `BACKLOG.md` no tiene frontmatter propio; el campo sólo existiría para los hitos partidos en `backlog/`.

## Contexto de descubrimiento

Instancia sidecar, motor 0.124.0, el 2026-11-25. La instancia deja que el runner promueva sus recurrencias vencidas a
un hito propio, y la persona prefirió aceptar el checkpoint mensual mientras esto no exista, en vez de apagar la llave.

## Relacionados

- [575](575-un-guard-propio-no-sabe-si-la-llamada-la-pidio-la-persona.md): la misma sesión, al proteger la tabla de
  recurrencias.

## Por qué se aplaza

Revisado el 2026-11-25. Las citas están bien contra `feat/large-teams` (`autobuild.js:2789`, `PROTOCOL.md:110`,
`validate.js:63`, `contract.js:265`); en `main` la condición está en `autobuild.js:2773`. No se corrió el cierre del
hito, como el propio caso dice; la condición se lee sin ambigüedad.

Lo pide una sola instancia, que ya eligió vivir con el checkpoint mensual en vez de apagar la llave. El costo hoy es un
checkpoint por mes resuelto a mano; el arreglo abre una forma de saltear la revisión entre hitos que sólo `check`
avisaría. Con un solo uso y una salida aceptada, no paga ese riesgo todavía. Se reabre con la condición de
`reabrir-si`.
