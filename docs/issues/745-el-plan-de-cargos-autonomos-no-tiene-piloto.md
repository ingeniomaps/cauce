---
caso: 745
titulo: el plan de cargos autónomos no tiene un piloto que mida si el tope protege la cuota de la persona
estado: abierto
prioridad: media
version-detectada: 0.126.0
---

# 745 — El plan de cargos autónomos no tiene un piloto que mida si el tope protege la cuota de la persona

**🔴 abierto** · detectado en 0.126.0 · prioridad **media**: es la fase 3. Se abre cuando el 744 esté publicado y una instancia real tenga su lanzador adaptado al contrato.

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

Dos semanas en una instancia real, en modo intermitente. Se mide: tokens por tarea cerrada y por función, parte de la
cuota diaria que usaron las funciones, devoluciones por tarea, interrupciones retomadas bien y mal, reclamos huérfanos,
horas humanas por tarea y paradas por guard y por tope. La declaración real de la instancia piloto pasa `check`: es la
primera de una empresa real (742). Sale con una decisión fechada de seguir, ajustar o parar, y con los topes por defecto.
El piloto lo corre la sesión de esa instancia; acá se escribe el resultado.

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
