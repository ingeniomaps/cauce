---
caso: 738
titulo: ops done en una sesión de línea corre check sin --by-line y sale con 1 por lo que otra línea tiene a medias
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 738 — `ops done --line b` cierra bien y sale en rojo por la línea `a`

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: es el problema de los casos 730 y 734 en otro consumidor de
`check`. Lo encontró el contraste del cierre de 734, el 2026-12-15.

## Resumen

Al final, `ops done` corre `check` sobre todo planning (`engine/cli/done.js` → `done`, la llamada a `VA.check`), y
`ops done --review` hace lo mismo (`engine/cli/done-review.js` → `closeReviewed`). Ninguno pasa `--by-line` ni la
línea, aunque el comando la recibe con `--line`. En una sesión de línea, lo que otra línea tiene a medias sale como
error y el comando termina con 1 después de haber escrito el cierre. La sesión ve un `done` en rojo que no puede
arreglar, que es lo que 730 sacó del fin de turno y 734 del cierre de `autobuild` y de las instrucciones.

## Reproducción

Banco `/var/tmp/cauce-run-737-codex` (dos líneas; la épica 001 de la `a` a medio cerrar), motor de `d2321787`. La
sesión de Codex de la línea `b` corrió `node ops/tools/ops.js done ops/planning restar-dos-numeros --fields … --line b`
(transcript `c737.jsonl` en el scratchpad de la sesión, 2026-12-15). Exit 1, con el cierre ya escrito:

```
✓ done/restar-dos-numeros.md
…
Commitealo con el estado de planning, en su rama de trabajo.
…
✗ roadmap/epic-001-cobros.md: active sin historias pendientes; debe cerrar
✗ BACKLOG reembolsar: no existe en epic-001

2 error(es), 3 advertencia(s)
```

Los dos `✗` son de la línea `a`. Las sesiones de Claude Code y Antigravity en bancos iguales corrieron el mismo
`ops done … --line b`; ninguna de las cuatro tocó lo de la `a`, y todas corrieron después `check --by-line --line b`
por su cuenta.

## Causa raíz

`VA.check` recibe un `cli` armado a mano que sólo contesta `--skip-roots` y `--closed`
(`engine/cli/done.js` → `done`, `engine/cli/done-review.js` → `closeReviewed`). `--by-line` y `--line` no le llegan,
así que `check` juzga todo como en una sesión sin línea.

## Fix propuesto

Que las dos llamadas contesten también `--by-line`, y `--line` con la línea del comando cuando la tiene. Sin línea
—la principal— `--by-line` juzga lo de la principal y lo que no es de nadie, que es lo que ya hace su fin de turno.
La prueba: un `done --line b` con la `a` a medio cerrar sale con 0 y los errores de la `a` como aviso; con `--line a`
sigue en rojo; y una sesión real de línea que cierra con `ops done`.

## Tradeoffs

- Sin `--line`, una sesión de línea que corra `ops done` vería lo suyo como aviso. El fin de turno (`planning-drift`,
  caso 730) la sigue frenando por la línea de la sesión.

## Contexto de descubrimiento

El contraste del cierre de 734, sobre las sesiones de Codex, Claude Code y Antigravity, el 2026-12-15.

## Relacionados

- 730 — el reparto por línea en el fin de turno.
- 734 — el mismo reparto en el cierre de `autobuild` y en las instrucciones.
