---
caso: 709
titulo: la indicación de review-take --line cierra sin --line y deja el WIP de la línea colgado
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 709 — La indicación de `review-take --line` cierra sin `--line` y deja el WIP de la línea colgado

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: sólo muerde a quien revisa a mano dentro de una línea y
sigue el texto al pie de la letra. `autobuild` dicta `--line` y por ahí no pasa, y `done`, `check` y `context` avisan
del WIP colgado.

## Resumen

`ops review-take <planning> <tarea> --line <línea>` escribe el WIP del runner de la línea (caso 634), pero lo que
imprime para cerrar la revisión no trae `--line`. Seguida tal cual, `ops done … --reviewer` resuelve el runner
principal. La tarea se cierra y se publica, pero:

- el WIP de la línea (`wip/<runner>-line-<línea>.md`) queda en `phase: Review` y `status: ACTIVE`;
- el árbol de la revisión (`<repo>-<tarea>`) no se retira.

La misma omisión está en otros dos lugares:

- La línea `CLAIM` de `ops context <planning> --line <línea>`, que sobre ese WIP repite «cerrala con ops done … --reviewer» sin `--line`.
- `ops help`, que lista `review-take` sin `--line`, aunque `args.js` la acepta.

## Reproducción

Banco de dos máquinas en sidecar, con el paquete publicado (`npm install @ingeniomaps/cauce@0.125.1`, fuera de `/tmp` y
de `$HOME`). `ana` construye y `beto` revisa; `campos.txt` es un archivo de campos de cierre cualquiera.

1. Dos remotos bare (`ops.git`, `api.git`). `ops init m1/acme-ops --name acme --mode sidecar --no-install`, con
   `tasks: {repo: ops.git, branch: "tasks"}`, `workspaceRoots: [{name: "api", path: "../api"}]` y un `people.json`
   con `ana` y `beto` en el equipo `pagos`. `ops tasks init` en `m1`; clon de la instancia en `m2` y `ops tasks init`
   ahí. Un clon de `api.git` en cada máquina.
2. `ana` (`CAUCE_OWNER=ana@…`, `CAUCE_RUNNER=r1`): un hito propio con la tarea `restar` (`service: api`), `ops claim`,
   un commit en `task/restar` empujado a origin, y `ops review $P1 restar --pr <url>`.
3. `beto` (`CAUCE_OWNER=beto@…`, `CAUCE_RUNNER=b1`), en `m2`:

       ops tasks sync $M2
       ops line $M2 pagos api
       ops review-take $P2 restar --line pagos
       ops done $P2 restar --fields campos.txt --reviewer      # lo que dice la indicación
       grep -E '^(phase|status):' $P2/wip/b1-line-pagos.md; ls -d m2/api-restar

4. Control desde una copia del estado posterior a `review-take`: la misma orden de `done` con `--line pagos`.

## Síntoma

`review-take --line` (exit 0):

    ✓ restar de ana en revisión: task/restar en acb9044a130d, en /var/tmp/cauce-case-709/w/m2/api-restar
      WIP wip/b1-line-pagos.md en phase: Review. Si aprobás, cerrala con ops done <planning> restar --fields <archivo> --reviewer; si no, los hallazgos van al PR (https://forge.example.com/acme/api/pull/7).

La indicación seguida tal cual (exit 0):

    ✓ ../acme-ops-tasks/done/restar.md (owner ana, reviewer beto)
    ✓ restar cerrada como revisión de la tarea de ana: se publicó en el momento
    ✓ publicado en el árbol de tareas: 4bdddfb5, 2 ruta(s)
    ⚠ wip/b1-line-pagos.md: restar ya está en done/. La cerró beto, que la revisó: no quedó nada a medias. Dejá el WIP en status: IDLE; lo que sigue es la cola.
    ⚠ el árbol de la revisión de restar sigue en /var/tmp/cauce-case-709/w/m2/api-restar, y la tarea ya cerró: retiralo con git -C /var/tmp/cauce-case-709/w/m2/api worktree remove /var/tmp/cauce-case-709/w/m2/api-restar cuando no lo necesites.
    $ grep -E '^(phase|status):' wip/b1-line-pagos.md; ls -d m2/api-restar
    phase: Review
    status: ACTIVE
    /var/tmp/cauce-case-709/w/m2/api-restar

Después, `context --line pagos` lo sigue marcando:

    STALE  wip/b1-line-pagos.md apunta a restar, que ya está en done/. … Dejá el WIP en status: IDLE; lo que sigue es la cola.

Control, `done $P2 restar --line pagos --fields campos.txt --reviewer` (exit 0):

      árbol de la revisión retirado: /var/tmp/cauce-case-709/w/m2/api-restar
    status: IDLE
    ls: cannot access '/var/tmp/cauce-case-709/w/m2/api-restar': No such file or directory

Antes de cerrar, `context --line pagos` sobre el WIP de la revisión da la misma indicación sin `--line`:

    CLAIM  en Review de ana: cerrala con ops done <planning> restar --fields <archivo> --reviewer

Y la ayuda:

    $ ops help | grep -E 'review-take|ops done'
      ops done <planning-dir> <tarea> --fields <archivo> [--line <nombre>] [--skip-roots] [--reviewer]
      ops review-take <planning-dir> <tarea> [--json]

Con el id de la línea exportado (`CAUCE_RUNNER='b1#line/pagos'`), el mismo `done` sin `--line` retira el árbol y deja
el WIP en `IDLE`. El defecto aparece sólo cuando la línea llegó por la bandera.

## Causa raíz

- `engine/cli/review-take.js:196-197`: la indicación de cierre es fija, `ops done <planning> ${slug} --fields <archivo>
  --reviewer`, y no mira `asked.line` (`:165`). Lo mismo en `:85`, el mensaje de «la rama no está en origin», que
  manda a revisar a mano y cerrar igual.
- `engine/cli/planning.js:398-399`: la línea `CLAIM` de `context` sobre una revisión usa el mismo texto fijo, aunque
  `context` se haya pedido con `--line` (`:124`).
- `engine/cli/done-review.js:101-103`: sin `--line`, `sessionLine` resuelve el runner principal (`b1`). Su WIP no
  es el de la revisión, así que `own.task === slug` no se cumple: no lo pasa a `IDLE` ni retira el árbol.
- `engine/cli/ops.js:200`: la ayuda dice `ops review-take <planning-dir> <tarea> [--json]`, mientras
  `engine/cli/args.js:50` acepta `['--json', '--line']`.

## Fix propuesto

1. `review-take` arma la indicación con ` --line ${asked.line}` cuando la línea vino por la bandera, en `:85` y en
   `:196`.
2. `context` hace lo mismo en la línea `CLAIM` (`planning.js:398`).
3. `ops help` pasa a `ops review-take <planning-dir> <tarea> [--line <nombre>] [--json]`.

`review.js:93` («Quien revisa la cierra con ops done … --reviewer») no se toca: lo lee quien construyó, que no sabe
desde qué línea van a revisar.

## Tradeoffs

- Si la línea llegó por `CAUCE_RUNNER` y no por la bandera, agregar `--line` es redundante pero no rompe nada:
  `sessionLine` acepta las dos si coinciden (`engine/planning/lines.js:90`). La regla puede ser «si hay línea, va», sin distinguir de
  dónde vino.
- Dos pruebas fijan el texto actual (`test/cli/review-take.test.js:58` y `:234`). Se amplían con el caso con línea.

## Contexto de descubrimiento

Prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11), área de tareas entre personas: se siguió al pie
de la letra lo que imprime `review-take --line`. Reproducido de nuevo para este caso en un banco propio, con el mismo
paquete.

## Relacionados

- 634: `review-take --line`, que trajo la bandera sin actualizar la indicación ni la ayuda.
- 627 y 636: el árbol de una revisión cerrada que queda abierto.
- 605: `review-take`.
