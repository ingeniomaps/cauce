---
caso: 638
titulo: ops tasks migrate no lleva el inbox ni las acciones humanas de ops
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 638 — `ops tasks migrate` no lleva el inbox ni las acciones humanas de ops

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: después de migrar los hitos (caso 637), las entradas de
inbox y las acciones humanas de ops siguen donde estaban. Se leen igual, pero nadie del árbol las ve en su alcance.

## Resumen

El 637 se partió por R17: llevar los hitos al árbol y llevar el inbox y las acciones humanas se entregan por separado,
y juntos pasaban las cinco condiciones. Esta es la segunda mitad. La decisión de Manuel del 2026-12-03 sobre el 637
(«`ops tasks migrate` + aviso») ya incluía estas dos cosas, así que no hace falta decidir de nuevo si se migran. Lo que
queda por decidir es la forma.

Hoy ops tiene dos formas de cada cosa:
- **Inbox:** `INBOX.md`, con viñetas por sección, y `inbox/<sección>/<nombre>.md`, con una entrada por archivo
  (`template/planning/inbox/README.md`).
- **Acciones humanas:** `HUMAN_ACTIONS.md` y `human/<nombre>.md`, con frontmatter `task` y `status`
  (`template/planning/human/README.md`).

En el árbol, cada alcance tiene `inbox/<sección>/` y `human/`, y en los compartidos el archivo lleva el prefijo de
quien lo crea (`engine/planning/publishable.js:83-88`, `shared`). Además, una acción humana del árbol dice para quién
es (`for:`), y ops no lo tiene.

## Reproducción

`f4/probe638.sh` del scratchpad, con el motor de la rama al construir el 637. Arranca en el banco de `f4/probe637.sh`
(`/var/tmp/cauce-mig`), con la cola de ops ya migrada a `teams/nucleo`. Después suma una entrada en
`inbox/deuda/reintento.md` y una acción humana pendiente en `human/clave.md`, y vuelve a migrar:

```
=== migrate --apply
= el planning/ de ops no tiene hitos en cola: no hay nada que migrar
exit=0
=== ops
…/ops/planning/human:          README.md  clave.md
…/ops/planning/inbox/deuda:    reintento.md
=== árbol
(nada de inbox ni human en el árbol)
=== ops inbox y ops human
Deuda (1)
  - **reintento** — El reintento del cobro no tiene tope.
| tarea-medida | pending |  | Pedir la clave del proveedor. | human/clave.md | ops |
```

`migrate` no las mira, y `check` tampoco avisa: su aviso cuenta sólo hitos. La entrada y la acción quedan en ops.
`ops inbox` y `ops human` las siguen mostrando, la acción con alcance `ops`, pero ninguna sale al árbol.

## Fix propuesto

1. `migrate` suma al plan:
   - las entradas de `inbox/<sección>/*.md`;
   - las viñetas con nombre de `INBOX.md`, pasadas a un archivo por entrada;
   - las acciones humanas de `human/*.md`.

   Todo va al mismo alcance que los hitos, con el prefijo en los compartidos, y sale en la misma publicación.
2. `HUMAN_ACTIONS.md` y la prosa de `INBOX.md` se quedan en ops, porque son agregados y la prosa es de la instancia.
3. A una acción humana sin `for:` se le pone el de quien migra, y se dice.

## Decisiones

- **Decidido** (Manuel, 2026-12-03), como se recomendaba: una acción humana migrada sin `for:` lleva el de quien
  migra, y la salida lo dice.

## Tradeoffs

- Pasar una viñeta de `INBOX.md` a un archivo cambia de dónde se lee, pero no lo que dice: se prueba poniendo
  `ops inbox` lado a lado antes y después (R29).

## Contexto de descubrimiento

Se partió del 637 al construirlo, el 2026-12-03.

## Relacionados

- 637: la migración de los hitos.
