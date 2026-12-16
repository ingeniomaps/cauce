---
caso: 749
titulo: no hay un panel que muestre qué hace cada función y cuánto gastó
estado: abierto
prioridad: baja
version-detectada: 0.126.0
---

# 749 — No hay un panel que muestre qué hace cada función y cuánto gastó

**🔴 abierto** · detectado en 0.126.0 · prioridad **baja**: es la fase 7. Se abre después del piloto (745).

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

`ops board`: una página local de sólo lectura sobre planning y `planning/.run-log`. Muestra el estado de cada función,
qué tarea tiene y desde cuándo, consumo contra tope, devoluciones y frenos con su motivo, y lo que espera a una
persona: inbox por promover, aprobaciones, acciones humanas y reclamos huérfanos.

## Lo que trae del 727

- La vista como organigrama: cada función bajo su equipo, con su estado.

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
