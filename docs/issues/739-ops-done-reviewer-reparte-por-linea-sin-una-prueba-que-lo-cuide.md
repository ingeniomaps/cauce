---
caso: 739
titulo: ops done --reviewer reparte el check por línea y ninguna prueba lo cuida
estado: resuelto
resuelto-en: 0.126.0
prioridad: baja
version-detectada: 0.126.0
---

# 739 — El reparto por línea de `ops done --reviewer` no tiene prueba

**🟢 resuelto en 0.126.0** · detectado en 0.126.0 (sin publicar) · prioridad **baja**: el código hace lo mismo que `ops done`, que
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

## Cierre

- **Lo que establece el código**: en modo de tareas, `LT.declared` lee sólo las líneas propias del árbol
  (`people/<yo>/lines/`), así que lo de la línea de otra persona no está entre las `declared` de quien revisa, y
  `split` (`engine/planning/line-findings.js`) lo deja frenando (`real` da falso). Lo que el reparto sí cambia en
  `--reviewer` es lo de la principal: desde una línea pasa a aviso, y sin línea sigue frenando. El camino ocurre, y
  eso es lo que la prueba cuida.
- **La prueba**: `test/cli/lines-per-person.test.js`, «done --reviewer desde una línea deja como aviso lo de la
  principal, y sin línea frena». Usa el banco de revisión de dos máquinas (`reviewBench`). beto declara su línea
  `revisa` con `ops line`, y en su instancia queda una épica de la principal a medio cerrar (`epic-009`, con `cobrar`
  en `done/` y sin tachar). Hay dos bancos iguales, porque el primer cierre ya escribe la entrada:
  - `done dividir --reviewer --line revisa` sale con 0, con «⚠ de la principal, frena sólo a su sesión:
    roadmap/epic-009-cobros.md: …» y sin `✗`;
  - `done dividir --reviewer` sin línea sale con 1 y con `✗ roadmap/epic-009-cobros.md`.
- **No hace falta código**: `closeReviewed` ya llamaba a `closedCheck` desde 738. Este caso agrega la prueba que le
  faltaba.

**Sin probar:** al cerrar, una sesión real de quien revisa en modo de tareas desde una línea. Se corrió el 2026-12-15
(abajo).

### Lista de cierre

1. hecho: la línea de base es la mutación de la reproducción: con `closeReviewed` devuelto al `check` viejo, las
   pruebas daban 55 de 55 en verde.
2. hecho: en la rama `fix/730-check-by-line`, con 738, porque cubre su arreglo.
3. hecho: la prueba nueva se vio en rojo con el código de antes de 738 en `closeReviewed` (punto 4). Sobre HEAD pasa,
   porque HEAD ya trae el arreglo.
4. hecho: en una copia de `ops copy` corrida antes en verde (30 de 30 entre `lines-per-person.test.js` y
   `done-reviewer.test.js`), devolver `closeReviewed` al `check` viejo pone en rojo la prueba nueva (29 y 1). Restaurada desde el respaldo y comparada con `diff`.
5. no aplica: no quita nada; agrega una prueba.
6. hecho: la prueba corre el CLI, git y dos máquinas sobre un bare reales, sin dobles.
7. no aplica: no depende de un modelo ni de un runner.
8. hecho: no hubo cambios de código después de la prueba.
9. hecho: dos sesiones, la de línea y la principal, cada una en su banco.
10. hecho: lo que dependía de este hueco era la entrada de 738 en el CHANGELOG, que ahora dice que vale para
    `--reviewer` desde una línea. El cierre de 738 lo había mandado acá.
11. hecho: revisión independiente de la prueba final, junto con la reapertura de 737, el 2026-12-15.
12. hecho: un comentario nuevo encabeza el armado del banco de la prueba (`halfClosed`), con el caso y lo que cuida.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git, exit 0.
14. hecho: este cierre recorre el fix propuesto: establece primero si el camino ocurre y después lo prueba.
15. hecho: nombra lo corrido con su salida y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.126.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.126.0.

### Medido después del cierre (2026-12-15)

La sesión real de quien revisa (`real739-run.js` en el scratchpad de la sesión). Usa el banco de la prueba
(`reviewBench`, sidecar, modo de tareas) con la línea `revisa` de beto, la épica 009 de la principal a medio cerrar, y
`dividir` de ana en Review con su prueba. Lo corrió el motor congelado en `/var/tmp/cauce-engine-741`, con el adaptador
de Claude instalado. Se le pidió a `claude -p`, como beto en su línea, que cerrara la revisión aprobada.

- Cerró con `ops done … --reviewer --line revisa`, exit 0. La entrada quedó en `acme-ops-tasks/done/dividir.md` con
  `owner: ana` y `reviewer: beto`, publicada en el árbol de tareas.
- La salida dijo `⚠ de la principal, frena sólo a su sesión: roadmap/epic-009-cobros.md: active sin historias
  pendientes; debe cerrar`, sin ningún `✗`, y la épica de la principal quedó intacta.
- USD 0,76. Un intento anterior, de USD 0,79, no llegó al `check`: el banco no traía prueba de `dividir`, y el cierre
  frenó antes por `tests:`, con razón. El revisor se negó a inventarla. Ese intento no cuenta.
