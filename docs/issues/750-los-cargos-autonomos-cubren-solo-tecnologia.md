---
caso: 750
titulo: los cargos que trabajan solos cubren sólo el ciclo de producto y no otros departamentos
estado: abierto
prioridad: baja
version-detectada: 0.126.0
---

# 750 — Los cargos que trabajan solos cubren sólo el ciclo de producto y no otros departamentos

**🔴 abierto** · detectado en 0.126.0 · prioridad **baja**: es la fase 8. Se abre después de los frenos (747), porque los otros departamentos son los que más acciones humanas tocan.

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

Uno por vez, con un recorrido con exit gates cada uno: campaña, propuesta y precio, cierre de mes. Los cargos ya están
en el catálogo (growth-marketer, content-specialist, sales-representative, customer-success-manager, financial-
controller, accounting-specialist, treasury-analyst). Integraciones nuevas con escritura apagada por defecto.

## Lo que trae del 727

Piezas del Fix propuesto del 727 que el 742 y el 743 no construyeron:

- El campo de departamento del equipo en `people.json`.

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
