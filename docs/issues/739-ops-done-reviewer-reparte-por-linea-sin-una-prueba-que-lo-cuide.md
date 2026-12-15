---
caso: 739
titulo: ops done --reviewer reparte el check por línea y ninguna prueba lo cuida
estado: abierto
prioridad: baja
version-detectada: 0.126.0
---

# 739 — El reparto por línea de `ops done --reviewer` no tiene prueba

**🔴 abierto** · detectado en 0.126.0 (sin publicar) · prioridad **baja**: el código hace lo mismo que `ops done`, que
sí está probado; lo que falta es la prueba del camino de quien revisa. Lo encontró el contraste del cierre de 738, el
2026-12-15.

## Resumen

El caso 738 hizo que `ops done` y `ops done --reviewer` terminen con `check --by-line` y la línea de la sesión. Los dos
llaman a `closedCheck` (`engine/cli/done-review.js`): `done` desde `engine/cli/done.js` → `done`, y `--reviewer` desde
`closeReviewed`. La prueba de 738 (`test/planning/line-findings.test.js`) pasa por `done`. Ninguna pasa por
`closeReviewed` con líneas, así que una mutación que le devuelve el `check` viejo sobrevive.

## Reproducción

En una copia de `ops copy` del árbol de 738 (2026-12-15), `closeReviewed` se devolvió a
`VA.check(dir, { has: (flag) => flag === '--skip-roots' && cli.has('--skip-roots'), value: (flag) => (flag ===
'--closed' ? slug : '') })`. Después se corrieron `test/cli/done-reviewer.test.js`, `test/planning/line-findings.test.js`,
`test/cli/review-take.test.js` y `test/cli/lines-per-person.test.js`:

```
-- closeReviewed con el check viejo: ℹ pass 55 ℹ fail 0
```

La copia se restauró desde el respaldo y se comparó con `diff`.

## Causa raíz

`--reviewer` sólo existe en modo de tareas (`test/cli/done-reviewer.test.js`, banco de dos máquinas sobre el mismo
bare). Ahí una línea es de una persona y se declara en el árbol (`people/<yo>/lines/<línea>.json`, caso 633), no en
`lines` de `ops.config.json`, que es lo que usa el banco de `line-findings.test.js`. No hay una prueba que junte las
dos cosas: quien revisa, en una sesión de su línea, mientras otra línea tiene algo a medias.

## Fix propuesto

Una prueba en `test/cli/done-reviewer.test.js` (o en `lines-per-person.test.js`, que ya arma líneas en modo de tareas
con `reviewBench`). beto declara su línea, ana deja algo a medias en la suya, y beto cierra con `--reviewer` desde su
línea. Tiene que salir con 0 y con lo de ana como aviso. La mutación de arriba la tiene que poner en rojo.

Antes hay que establecer cómo atribuye `split` (`engine/planning/line-findings.js`) lo de una línea en modo de tareas.
Si ahí lo ajeno no se puede atribuir a otra línea, el camino no ocurre, y lo que corresponde es decirlo en
`closeReviewed` en vez de probarlo.

## Tradeoffs

- Si el camino no ocurre en modo de tareas, `closedCheck` en `closeReviewed` igual reparte, que es inocuo: con una
  sola línea juzga lo mismo que antes.

## Contexto de descubrimiento

El contraste de la `### Lista de cierre` de 738 (punto 4: una mutación que sobrevive se cierra con un caso o se quita),
el 2026-12-15.

## Relacionados

- 738 — el reparto por línea en el cierre de `ops done`.
- 601 — `ops done --reviewer`.
- 633 — las líneas por persona en modo de tareas.
