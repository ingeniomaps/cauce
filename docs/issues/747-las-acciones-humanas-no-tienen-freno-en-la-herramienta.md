---
caso: 747
titulo: las acciones que pide aprobación humana no tienen un freno en la herramienta para un cargo que trabaja solo
estado: abierto
prioridad: media
version-detectada: 0.126.0
---

# 747 — Las acciones que pide aprobación humana no tienen un freno en la herramienta para un cargo que trabaja solo

**🔴 abierto** · detectado en 0.126.0 · prioridad **media**: es la fase 5. Se abre después del piloto (745); hasta entonces nada corre sin nadie delante.

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

Por cada acción de la columna humana del plan —release, precios, pagos, presupuestos, permisos, publicar hacia afuera,
activar un cargo, borrar datos— un mecanismo que la impide: la función no tiene la credencial, o un guard bloquea la
herramienta. Una cola de aprobaciones donde la propuesta espera con su evidencia al rol de `people.json` que aprueba.
Un caso adversarial por acción, calibrado: rompiendo el freno a propósito, el caso se pone rojo por eso.

## Lo que trae del 727

Piezas del Fix propuesto del 727 que el 742 y el 743 no construyeron:

- El evento `guard-stopped` del registro (`planning/.run-log`), que el 744 no emitió: un guard frena dentro de la
  corrida del runner, y `ops work` sólo ve el exit y el JSON. Lo puede emitir el freno de esta fase, que es el que lo
  ve.
- La base: los guards de escritura por MCP y de acciones destructivas que ya existen. Cada freno nuevo con su costo
  en falsos positivos medido.
- `organization/approvals.md`: qué acción de la columna humana pide qué rol de `people.json`.
- Que `check` rechace un nivel con una acción humana. En el 742 los niveles son un número sin herramientas, así que
  ninguno puede llevarla: la comprobación tiene sentido recién cuando un nivel es un perfil de herramientas.

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
