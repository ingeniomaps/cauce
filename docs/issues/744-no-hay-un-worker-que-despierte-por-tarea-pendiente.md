---
caso: 744
titulo: no hay un worker que despierte una función por tarea pendiente
estado: abierto
prioridad: media
version-detectada: 0.126.0
---

# 744 — No hay un worker que despierte una función por tarea pendiente

**🔴 abierto** · detectado en 0.126.0 · prioridad **media**: es la fase 2 del plan de cargos autónomos. Se abre cuando el 742 y el 743 estén publicados.

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

La sección 7, fase 2, del plan: `ops work` al prender la máquina, que retoma el WIP, arma la cola y lanza con `runs
start` y `runs finish`. Sale cuando apagar a mitad de una tarea y volver a prender la continúa sin repetir trabajo, y
una tarea devuelta por quien revisa despierta a quien programa en la misma vuelta.

## Lo que trae del 727

Piezas del Fix propuesto del 727 que el 742 y el 743 no construyeron:

- `wakeOn` en la función (`task`, `returned`): qué la despierta.
- Los eventos `returned`, `blocked` y `guard-stopped` del registro, y `limit-reached` como parada de `PROTOCOL.md`
  emitida por el worker (`autobuild-stops.test.js` exige que cada parada de la lista la emita un recorrido).
- Mostrar lo vencido de `RECURRING.md` para promoción humana, sin promoverlo.
- Un equipo sin quien lo lidere: el reclamo viejo de una máquina que no vuelve lo suelta quien lidera, así que el worker
  lo necesita. Que `check` lo exija sería un error nuevo sobre un `people.json` que hoy pasa (`docs/public-api.md` §3);
  se decide acá si va como aviso.

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
