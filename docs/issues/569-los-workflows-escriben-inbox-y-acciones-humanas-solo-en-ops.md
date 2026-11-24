---
caso: 569
titulo: los workflows escriben inbox y acciones humanas sólo en el planning de ops
estado: abierto
prioridad: media
version-detectada: 0.124.0
---

# 569 — `flow`, `onboard` y `autobuild` le dictan al agente la ruta de ops

**🔴 abierto** · detectado en 0.124.0 · prioridad **media**: es la parte de los workflows del punto 3 de la fase 1a
del plan de equipos grandes (`docs/plans/large-teams.md`, sección 5); hasta que esté, en modo de tareas lo que anota un
agente va a ops por PR en vez de al alcance de la persona.

## Resumen

Los workflows arman en el prompt dónde escribir: `inboxWhere(planning, sección)` y `humanWhere(planning)`
(`automatization/shared/inbox.js:19`, `automatization/shared/human.js:4`), con el `planning/` de ops. En modo de
tareas, una entrada de inbox o una acción humana propia va en `people/<yo>/inbox/` o `people/<yo>/human/`, y una para
otra persona en el alcance compartido, con el prefijo de quien la crea y `for:` (plan, sección 5).

## Reproducción

Pendiente de correr: un `autobuild` real en un banco con la clave `tasks` que llegue a registrar una acción humana.
Cuesta una corrida con agentes (del orden de USD 7, la de `autobuild` real); se pregunta antes.

## Causa raíz

`automatization/shared/inbox.js:19` y `automatization/shared/human.js:4` reciben la ruta de ops y nada más; `ops
context --json` no dice a dónde escribir.

## Fix propuesto

- `ops context --json` dice dónde va el inbox y las acciones humanas de la persona (en modo de tareas, su carpeta del
  árbol; sin él, el `planning/` de siempre), y los workflows lo usan en vez de armar la ruta.
- Las acciones humanas para otra persona o rol van al alcance compartido con el prefijo y `for:`; `urgent: true` es de
  la fase 1c.

## Tradeoffs

- Cambia lo que se le dicta a un agente en tres workflows: se prueba con una corrida real, y cuesta.

## Contexto de descubrimiento

Al acotar el 568, 2026-11-24: los comandos del CLI se prueban sin modelo; esto no.

## Relacionados

- 568, los comandos del CLI sobre el mismo árbol.
