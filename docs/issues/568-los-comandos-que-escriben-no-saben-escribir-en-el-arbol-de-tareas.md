---
caso: 568
titulo: los comandos que escriben no saben escribir en el árbol de tareas
estado: abierto
prioridad: alta
version-detectada: 0.124.0
---

# 568 — `claim`, `release`, `done`, inbox y acciones humanas escriben sólo en ops

**🔴 abierto** · detectado en 0.124.0 · prioridad **alta**: es el punto 3 de la fase 1a del plan de equipos grandes
(`docs/plans/large-teams.md`, secciones 7 y 11); sin él, lo que la vista (caso 567) ofrece no se puede tomar ni cerrar.

## Resumen

Desde el 567 el motor lee el árbol, pero `ops context` cuenta sus tareas sin ofrecerlas, y `ops claim`, `ops worktree`
y `ops done` se niegan con ellas, porque escribirían en ops: el reclamo en `planning/claims/`, la entrada en
`planning/done/` y la edición del hito resuelta contra `planning/`. Los workflows que escriben inbox y acciones humanas (`automatization/shared/inbox.js`,
`automatization/shared/human.js`) tampoco saben de alcances.

## Reproducción

Con la instancia de la reproducción del 567 y `CAUCE_OWNER=ana@example.com`:

```
$ ops claim planning cobrar-tarjeta
cobrar-tarjeta es del árbol de tareas (teams/pagos), y esta versión sólo lo lee: reclamarla, prepararla y cerrarla
desde el árbol todavía no se puede.
```

## Causa raíz

`engine/cli/claims.js` y `engine/cli/done.js` escriben con rutas armadas desde `root` (`CL.file(root, slug)`, el
`done/` de ops, `milestone.file` relativo a ops); el freno del 567 está en `V.fromTree` (`engine/planning/view.js`), y
`context` lo aplica a lo que ofrece.

## Fix propuesto

Lo que dice el plan, sin publicar todavía (publicar es la fase 1b):

- **La reserva de una tarea** va a `people/<yo>/claims/<slug>.md`, con el formato de hoy y `owner` = la clave de la
  persona (caso 566). La cola y el invariante «un runner, una tarea» ya la leen por la vista.
- **El reclamo de un hito** de equipo o global es `claims/<hito>.md` en la raíz del árbol; `ops claim h1 h2` toma
  varios. Una tarea de un hito libre reclama el hito y reserva la tarea; uno reclamado por otro se niega con quién lo
  tiene. «Ocupada» en la cola pasa a contar los hitos reclamados por otros.
- **`context` vuelve a ofrecer** las tareas del árbol, y `worktree` a prepararlas.
- **`release`** suelta la reserva o el reclamo desde donde vive.
- **`done`** escribe `done/<slug>.md` en el árbol con `owner` y, si cierra quien revisa, `reviewer`; **no edita el hito
  ni cierra la épica** (las dos quitas de la sección 11, con su aserción de ausencia vista en rojo), y «está en BACKLOG
  y DONE» pasa a aviso en modo de tareas.
- **Inbox y acciones humanas** de los workflows van al alcance que corresponde, con el prefijo de quien las crea en
  los alcances compartidos.
- `owner` pasa a la clave de la persona sólo en modo de tareas; sin la clave `tasks`, la salida de cada comando es la
  de hoy, comparada lado a lado.

Se parte al construir si la medición del primer paso lo pide: reservas y reclamos por un lado, cierres por otro.

## Tradeoffs

- Son varias quitas (sección 11): cada una lleva su comparación antes/después y su aserción de ausencia.
- Hasta la fase 1b nada de esto sale de la máquina: el árbol se escribe y no se publica.

## Contexto de descubrimiento

Construcción de la fase 1a del plan de equipos grandes, 2026-11-24; el freno del 567 lo deja abierto a propósito.

## Relacionados

- 566, el registro que da la clave de `owner`.
- 567, la vista que ofrece las tareas que éste aprende a escribir.
