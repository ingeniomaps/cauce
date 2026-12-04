---
caso: 634
titulo: ops review-take no recibe --line, y la revisión dentro de una línea depende del id de runner
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 634 — `ops review-take` no recibe `--line`

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: con `--runner-id`, que es lo que manda `autobuild`, funciona.
Es la otra mitad del punto 16 de la fase 3 (`docs/plans/large-teams.md:716`).

## Resumen

`ops context`, `claim`, `release`, `done` y `worktree` reciben `--line <nombre>`, y `review-take` no. Desde una sesión
que lleva una línea, `autobuild --role review --task` lo llama con el id de runner de la línea (`runnerFlag()`), y eso
alcanza: el WIP queda en el runner de la línea y `context --line` lo ve en Review. Una persona que lo corre a mano dentro
de su línea no tiene la bandera, y el árbol de la revisión queda al lado del repositorio (`<repo>-<tarea>`), fuera de
`lines/<línea>/`.

## Reproducción

`f3/probe16b.js` del scratchpad de esta sesión, sobre `reviewBench` en sidecar, con el motor de `1e0c7d9b`. Beto declara la
línea `pagos` sobre `api`, lee el runner de la línea con `context --line pagos --json` y toma `dividir` con ese id.

## Síntoma

```
runner de la línea: b1#line/pagos  wipFile: wip/b1-line-pagos.md
review-take exit 0 {"slug":"dividir",…,"path":"…/m2/api-dividir",…,"wipFile":"wip/b1-line-pagos.md"}
context --line después: wip {"phase":"Review"} task dividir
review-take --line exit 2 review-take: bandera desconocida --line. Acepta: --json.
```

## Causa raíz

- `engine/cli/args.js:50`: `'review-take': ['--json']`.
- `automatization/workflows/autobuild.js:1178`: la llamada lleva `runnerFlag()` y no `ON_LINE`.

**Sin medir:** si el guard del alcance de una línea (`engine/hooks/line-scope.js`, caso 422) frena a la sesión de la
línea cuando escribe en `<repo>-<tarea>`, que está en la carpeta de sesión y fuera de los árboles de la línea. Su
encabezado dice que lo demás de esa carpeta «frena». En la corrida real de la fase 2, Verify y QA sólo leyeron el árbol
de la revisión, así que hoy no escriben ahí.

## Fix propuesto

1. `review-take` acepta `--line <nombre>`, que arma el id de runner como `context --line` (`claims.runner(line)`).
2. `autobuild` le pasa `ON_LINE`, como a `context`.
3. Se mide el guard de la línea sobre `<repo>-<tarea>`. Si frena, el árbol de una revisión con WIP en Review de ese
   runner cuenta como de la línea, igual que `reviewedTrees` lo abre para el guard de límites.

## Tradeoffs

- Si el guard de la línea no frena, el punto 3 no hace nada y se cierra con la medición.

## Contexto de descubrimiento

Punto 16 de la fase 3, al reproducirlo el 2026-12-03.

## Relacionados

- 633: las líneas por persona.
- 605: `review-take`.

## Cierre

Construido en `feat/large-teams` sobre `1e0c7d9b` el 2026-12-03, en la misma tanda que el 633 y el 635.

- `ops review-take` acepta `--line` (`args.js`), resuelve la línea con `sessionLine` como `claim` y `context`, y escribe el WIP del runner de la línea.
- `autobuild` le pasa `ON_LINE`.
- En el guard de la línea (`line-scope.js`):
  - `told()` quita `--task`, así que `/autobuild <línea> --role review --task <t>` queda como sesión de la línea;
  - `reviewedBy()` le deja escribir en el árbol de una revisión con WIP en Review de su runner, y sólo en ése.

Recorrido del caso:

- **Prioridad, Resumen, Reproducción y Síntoma.** Hecho, con `f3/probe16b.js`.
- **Causa raíz.** Las dos citas, ciertas. La parte «sin medir» se midió (`f3/probe634.js`), y era peor de lo que el caso suponía:
  - la sesión que revisa dentro de una línea **no llevaba la línea**, porque `told()` no quitaba `--task` y la palabra que quedaba no era ninguna línea;
  - por eso el guard no la alcanzaba en absoluto y escribía también en el checkout principal (el control de la sonda: «pasa»);
  - con la línea reconocida, el árbol de la revisión frenaba.
- **Fix, puntos 1 y 2.** Hechos. El runner sale de `asked.id`, como en los otros cinco comandos.
  - La 1.ª revisión lo pidió en vez de `asked.line`, por la línea de antes de 0.111.0 sin `--line`.
  - Una sonda (`f3/legacy.js`) mostró que esa combinación no se alcanza: con la clave `tasks`, `review-take` en un worktree de la disposición vieja se niega antes, porque el árbol no está montado ahí.
  - Se dejó igual `asked.id`, que con `--line` da lo mismo.
- **Fix, punto 3.** Hecho, con el arreglo de `told()` que el enunciado no preveía.
  - `reviewedBy` reusa `besideRepo` de `task-trees.js`, para mirar sólo lo que cae al lado de un repositorio de la línea.
  - Después lee las revisiones con `RV.reviewing` y compara el WIP con el del runner de la línea.
- **Tradeoff.** No aplicó: el guard sí frenaba, así que el punto 3 no era nulo.

Lo que el enunciado no preveía:

- **La sesión de revisión de una línea no llevaba la línea**: el agujero de arriba.
- **Un enlace dentro del árbol de la revisión que llevaba al checkout principal** dejaba escribir ahí. Lo trajo este cambio, y lo encontró la 2.ª revisión con una sonda.
  - Se arregló en la misma tanda: el árbol de la revisión perdona sólo lo que cae en él.
  - Tiene su prueba, roja con el código anterior.
- **El campo `tree:` del WIP lo podría editar la propia sesión.**
  - La 1.ª revisión lo dejó como opinable. La 3.ª mostró que abría cualquier `<repo>-<algo>` al lado de un repositorio de la línea, cuando antes estaba frenado.
  - Se endureció como `taskTrees`: el árbol se deduce de la tarea (`<repo>-<tarea>`) y tiene que estar en el commit del WIP. Hay dos pruebas nuevas: el `tree:` forjado y el árbol que se fue del commit revisado.
  - Queda que la sesión cambie su `task:` a otra tarea en Review. Se anota, porque es una edición armada a propósito.
- **Opinables de la 4.ª revisión, anotados** (`f3/review4.md`):
  - a `reviewedBy` le faltan `registered()` e `isLine()` de `taskTrees`; hace falta un árbol de línea suelto, en el commit del WIP y con el nombre de una tarea ajena en Review;
  - `RV.SLUG` no se comprueba antes de `treeOf`; hoy lo cubre que la reserva tiene que estar publicada;
  - dos runners de la misma máquina que revisan el mismo slug comparten `<repo>-<slug>`, por diseño de `treeOf`;
  - no hay prueba de un enlace puesto en `<repo>-<slug>` mismo.
- **Opinables de la 3.ª revisión, anotados:**
  - el bloqueo de una sesión de revisión apunta al árbol de la línea, no al de su revisión, y por un enlace nombra la ruta escrita y no la real (esto ya pasaba en los árboles de la línea);
  - un `git stash` en el árbol de la revisión cae en el stash compartido del repositorio, como ya pasa en los árboles de la línea;
  - `reviewedBy` puede leer la vista dos veces por llamada, sólo para rutas al lado de un repositorio.
- **Una línea sin repositorios (caso 421), o una tarea de un servicio que la línea no trabaja,** deja el árbol de la revisión frenado para la sesión de la línea (2.ª revisión). Queda anotado. Lo que corresponde ahí es sumar el repositorio a la línea con `ops line`, que lo pide a la persona.

Probado:

- Línea de base, con el motor de `1e0c7d9b`:
  - `f3/probe16b.out`: `review-take --line` da exit 2, «bandera desconocida»;
  - `f3/probe634.out`: con `--task`, el control en el checkout principal pasa.
- Después:
  - `f3/probe16b.after.out`: `review-take --line`, exit 0;
  - `f3/probe634real.out`, por el camino de `autobuild` (`--runner-root`, sin `CAUCE_RUNNER`): el árbol de la revisión pasa, el checkout principal frena y la escritura por shell en el árbol pasa.
- Pruebas: la de `review-take --line`, la del prompt de `autobuild` y las dos del guard, rojas antes de su implementación y verdes después. La del enlace, roja con el código anterior al arreglo.
- Mutaciones en copias de `ops copy` sobre el código final (`f3/mut-final.out`, `mut-final2.out` y `mut-final3.out`): M5 a M10 y M21 a M23, rojas. M21 (sin mirar el commit del árbol) sobrevivió primero, y se sumó la prueba del árbol movido.

- Las sondas de después se repitieron sobre el código final, en `f3/redo/` (`probe16.out`, `probe16b.out`, `probe17.out`, `probe634real.out` y `same-new.out`): sin rutas ni SHA dan lo mismo que las anteriores, y `same-old` contra `redo/same-new` sigue difiriendo sólo en `declaredIn`.

**Sesión real** (2026-12-03, motor del índice con `git write-tree`, banco sidecar de dos máquinas en `/var/tmp/cauce-run-634`, guion y salidas en `real634/` del scratchpad): ana dejó `multiplicar` en Review por CLI; beto declaró `pagos` con `app` (`line/beto-pagos`, `people/beto/lines/pagos.json`) y corrió `claude -p '/autobuild pagos --role review --task multiplicar'` (USD 4,02, sesión `c59b89a3`).
- El modelo corrió `review-take … multiplicar --line pagos --runner-id …`, y el WIP quedó en `wip/var-tmp-cauce-run-634-m2-ops-line-pagos.md`, el del runner de la línea, con `tree: …/m2/app-multiplicar`.
- El guard registró la sesión como de la línea: `/tmp/cauce-line/c59b89a3….json` dice `{"line":"pagos"}`. Antes, `--task` dejaba la sesión sin línea.
- La revisión cerró: `done/multiplicar.md` publicado, verify 2 de 2 y la mutación en rojo. Las copias de mutación fuera de las raíces (`m2/qa-mut-multiplicar`) se frenaron, que es lo esperado.

**Sin probar:** que la sesión escriba en el árbol de la revisión: revisar no lo pidió, y ese camino lo cubren el shim y las pruebas (`probe634real.out`, `line-review-tree.test.js`). Tampoco: otro runner, macOS y Windows.

### Reapertura (2026-12-03)

La sesión real no cerró por el camino que el caso arreglaba. `autobuild.js:2764` le dicta a quien revisa dentro de una
línea `ops done … --line <línea> --reviewer`, y `done-review.js` se negaba: «--reviewer no lleva --line: la línea es de
quien construyó la tarea» (`f4/base634b.out`, sacado del `.jsonl` de la sesión `c59b89a3`). El cierre salió sólo
porque el modelo reintentó con `--runner-id`. Sin ese reintento, el WIP de la línea quedaba en Review.

- **Arreglo.** `ops done --reviewer` resuelve `--line` con `sessionLine`, como `review-take`, y pasa a IDLE el WIP del
  runner de la línea, que es el que escribió `review-take --line`. La negativa se quitó.
- **Prueba.** La de `review-take --line` en `review-take.test.js` ahora también cierra con
  `done … --line pagos --reviewer`, y comprueba el exit 0, el WIP de la línea en IDLE y que no aparezca un
  `wip/b1.md`. Estuvo roja (exit 2, la negativa) y después verde.
- **Mutación.** N1 (`asked.id` → `''`): roja (`f4/mut.out`).
- **Por la entrada real.** `f4/contrast/probe636.redo.out` (sobre el código final), con la CLI instalada en un banco de dos máquinas: `done … --line pagos
  --reviewer` da exit 0 y el WIP de la línea queda IDLE. Lo viejo (la negativa) ya no aparece.
- **Quién dependía.** Sólo el prompt de `autobuild`, que ya dictaba `--line`. Ninguna prueba aserciaba la negativa.
- **Sin probar.** Otro runner, macOS y Windows.

**Sesión real de la tanda** (2026-12-03, USD 3,82, sesión `8b003fd9`, banco `/var/tmp/cauce-run-636` rehecho con el
motor final del índice; guion en `f4/run636.sh`, salidas en `f4/real/`): beto corrió
`claude -p '/autobuild pagos --role review --task multiplicar'` en m2.
- El cierre corrió `ops done … --line pagos --reviewer --runner-id …#line/pagos` una sola vez, y devolvió «✓ multiplicar
  cerrada como revisión de la tarea de ana» y «árbol de la revisión retirado: …/m2/app-multiplicar»
  (`f4/real/clerk-done.jsonl`). Hubo un intento antes que no llegó a correr: el permiso del banco frenó el
  `; echo "exit=$?"` que le había agregado el modelo. No lo frenó Cauce.
- Después, `worktree list` trae sólo el principal y el árbol de la línea (`f4/real/after.txt`), y el WIP de la línea
  queda `status: IDLE`.
- Lo viejo, la negativa «--reviewer no lleva --line», no aparece en ningún registro de la sesión.
- La corrida paró con `planning-uncommitted` por `.cauce/manifest.json` de ops, igual que en la sesión del 634: no es de
  esta tanda.

### Lista de cierre

1. hecho: la de la reapertura, `f4/base634b.out`. Antes, línea de base con el motor de `1e0c7d9b`, `f3/probe16b.out` y `f3/probe634.out`.
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: (y en la reapertura, la del cierre con `--line`, roja con exit 2 y verde después) las cuatro pruebas del caso, rojas antes y verdes después. La del enlace, roja con el código anterior a su arreglo; la del `tree:` forjado, roja con el `reviewedBy` que le creía. La del árbol movido es el rojo de M21.
4. hecho: M5 a M10 y M21 a M23, rojas en una copia sobre el código final. En la reapertura, N1, roja.
5. hecho: la reapertura quita la negativa de `done --reviewer --line`; la ausencia está en la prueba (exit 0 donde antes era 2) y lado a lado entre `f4/base634b.out` y `f4/contrast/probe636.redo.out`. Antes: no quitaba nada. Lo que cambia de conducta —la sesión de revisión de una línea, que pasa a llevarla— se ve lado a lado en las sondas de antes y de después.
6. hecho: (repetido sobre el código final, `f3/redo/`) el guard por `execute` y el CLI en un banco de dos máquinas, por el camino de `autobuild`. Lo viejo (el control que pasaba) ya no está.
7. hecho: en la reapertura, la sesión real de la tanda (USD 3,82): el cierre con `--line --reviewer` salió sin reintento. Antes, la sesión real de arriba (USD 4,02): el modelo corrió `review-take --line pagos`, el WIP es el del runner de la línea y el guard registró la línea.
8. hecho: en la reapertura, el cierre con `--line` por la CLI y por una sesión real. Antes, el árbol de la revisión propia y el de otro runner, el checkout principal, write y shell, el enlace, el `tree:` forjado y el árbol movido, `--line` y la línea no declarada. No corrió una sesión real.
9. hecho: dos runners (el de la línea y el de la principal) con su revisión, y dos máquinas.
10. hecho: quien lee `told()` (la anotación de la línea de cada sesión) y quien lee el JSON de `review-take` (el clerk de `autobuild`, que no cambió de campos) se midieron. Las suites de `line-scope`, `line-command` y `review-take` siguen en verde.
11. hecho: en la reapertura, la 1.ª pasada sobre la tanda 634-637 revisó el cierre con `--line` y no encontró nada que impida entregar; que una línea legacy y un `CAUCE_RUNNER` de línea se resuelven como antes lo dijo leyendo `sessionLine`, sin sonda (`f4/reviews.md`). Antes, cuatro pasadas de subagentes que no construyeron, sobre la tanda 633-635.
    - La 1.ª encontró dos cosas que impedían entregar, y se arreglaron: el runner de `review-take` (`asked.id`) y las rutas citadas del `git log`. También varias opinables, que se arreglaron o se anotaron.
    - La 2.ª encontró el escape por un enlace dentro del árbol de la revisión, que se arregló con su prueba.
    - La 3.ª encontró que `reviewedBy` le creía al `tree:` del WIP, y se endureció con dos pruebas.
    - La 4.ª, sobre ese último cambio, no encontró nada que impida entregar; sus opinables están anotados en el 634.
    - Después, el contraste del cierre encontró el mensaje de `ops worktree --line` (633) y un hito sin prueba (635). Se arreglaron con su prueba, y una 5.ª pasada revisó esos cambios: sin nada que impida entregar. Sus tres opinables (la rama «commitealo» sin aserción, un regex truncado y la forma del fixture de `done`) se aplicaron (`f3/review5.md`).
    - Informes en `f3/review1.md` a `review4.md`.
12. hecho: pasada de comentarios. `ASKED_TASK`, `reviewedBy` y el porqué del `require` perezoso.
13. hecho: `npm run ci` sobre el estado de la reapertura (`f4/ci5.log`). Antes, `npm run ci` sobre el estado final, con los archivos nuevos y los casos stageados: 2539 de 2539 y exit 0, con la cobertura sobre sus pisos (`f3/ci7.log`). Las corridas anteriores frenaron por el ancho de línea, la puerta de idioma, un comentario repetido y la cobertura de `line-trees.js` (96 % → 87 %); se arreglaron sumando pruebas, no bajando el piso.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción, Síntoma, Causa raíz y su parte sin medir, los tres puntos del Fix, el Tradeoff, Contexto y Relacionados.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: vuelve a `resuelto`, con `resuelto-en: 0.125.0`, y el CHANGELOG suma el cierre con `--line` a su entrada. Antes, `resuelto` en el frontmatter y el encabezado, `resuelto-en: 0.125.0` (la versión abierta) y la entrada en «Agregado» de 0.125.0.
