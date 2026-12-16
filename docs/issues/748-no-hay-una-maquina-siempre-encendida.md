---
caso: 748
titulo: no hay un modo de máquina siempre encendida que despierte cuando entra una tarea
estado: abierto
prioridad: baja
version-detectada: 0.126.0
---

# 748 — No hay un modo de máquina siempre encendida que despierte cuando entra una tarea

**🔴 abierto** · detectado en 0.126.0 · prioridad **baja**: es la fase 6. Se abre después del piloto (745).

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

`ops work --watch`: consulta la instancia cada pocos minutos y despierta cuando entra una tarea o vuelve una
devolución. La máquina es dedicada y nunca un ambiente con acceso a producción. Falta verificar cómo se sostiene
iniciada la sesión de un plan sin nadie delante: ésa es la primera medición del caso.

## Lo que trae del 727 y del 743

- Opcional por instancia: una tarea que espera a una máquina intermitente la toma la encendida pasado un plazo.
- Un candado en `ops runs start`: hoy dos `start` a la vez pueden reservar sobre el mismo saldo (743, Tradeoffs del
  plan). Con `--watch` y un lanzador manual en la misma máquina deja de ser teórico.

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
