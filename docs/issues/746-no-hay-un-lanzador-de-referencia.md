---
caso: 746
titulo: no hay un lanzador de referencia para la instancia que no escribe el suyo
estado: abierto
prioridad: baja
version-detectada: 0.126.0
---

# 746 — No hay un lanzador de referencia para la instancia que no escribe el suyo

**🔴 abierto** · detectado en 0.126.0 · prioridad **baja**: es la fase 4. Se abre después del piloto (745), que es el que dice qué tiene que hacer.

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

Un lanzador que aplica el perfil de herramientas del nivel, pasa el contrato del cargo y `ops context`, y registra los
tokens con `ops runs`. Puede ser `autobuild --role` extendido o una pieza aparte, con funciones por defecto que mapeen
`flows/system/product-development` a fases. Sale cuando una instancia nueva cierra una tarea sin código propio.

## Lo que trae del 727

Piezas del Fix propuesto del 727 que el 742 y el 743 no construyeron:

- `tools` (permitidas y negadas) y `limit.turnsPerRun` en la función: el perfil de herramientas que aplica el lanzador.
- Que una instancia ajuste los niveles: hoy son fijos en Cauce (742).
- Un `launcher.js` opcional de la instancia, con el de Cauce como respaldo.
- Adaptadores para los runners que expongan herramientas permitidas y consumo: `ops runs finish` lee hoy el `usage` de
  Claude, y otro runner necesita el suyo (743, Sin probar).

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
