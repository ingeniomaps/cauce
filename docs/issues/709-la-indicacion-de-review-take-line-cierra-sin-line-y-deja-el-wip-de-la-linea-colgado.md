---
caso: 709
titulo: la indicación de review-take --line cierra sin --line y deja el WIP de la línea colgado
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 709 — La indicación de `review-take --line` cierra sin `--line` y deja el WIP de la línea colgado

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: sólo muerde a quien revisa a mano dentro de una línea y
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
  `engine/cli/args.js:54` acepta `['--json', '--line']`.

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
## Cierre

- **Fix 1, `review-take` lleva la línea en `:85` y `:196`:** se hizo, en `engine/cli/review-take.js` → `reviewTake`.
  La orden de cierre se arma una vez (`closing`) y suma ` --line <línea>` cuando la sesión tiene una línea en el id
  (`asked.id`). La usan la indicación final y el mensaje de la rama que no está en origin, porque `fetched` ahora
  recibe la orden en vez del slug.
- **Fix 2, la línea `CLAIM` de `context`:** se hizo, con el mismo criterio, en `engine/cli/planning.js` → `context`.
- **Fix 3, `ops help`:** se hizo. Dice `ops review-take <planning-dir> <tarea> [--line <nombre>] [--json]`.
- **`review.js:93` no se toca:** no se tocó.
- **Tradeoff, la línea por `CAUCE_RUNNER`:** se hizo como lo propone, «si hay línea en el id, va». Con
  `CAUCE_RUNNER='b1#line/pagos'` y sin bandera, la orden lleva `--line pagos` (redundante). Seguida tal cual, cierra,
  deja el WIP en `IDLE` y retira el árbol (`real-709-held.txt`). La línea vieja de worktree (`legacy`, con el id vacío)
  no suma `--line`: ahí `done` resuelve el mismo WIP sin la bandera, como antes.
- **Tradeoff, las dos pruebas que fijan el texto (`review-take.test.js:58` y `:234`):** siguen verdes sin cambios,
  porque sin línea el texto es el mismo. El caso con línea va en dos pruebas nuevas.
- **Citas:** `engine/cli/args.js:50` era `:54`, y se corrigió arriba. Las demás coinciden con `1bec2843`.

Lo que el enunciado no preveía: nada nuevo.

Probado:

- **Línea de base** (`base-709.txt` del scratchpad), con el motor de `1bec2843` (un `git archive` en
  `/var/tmp/cauce-build-head`), en un banco de dos máquinas con remotos bare `ops.git` y `api.git`: `ana` construye,
  `beto` revisa con `--line pagos`, y se sigue al pie de la letra la orden que imprime `review-take`. Sin `--line`, el WIP
  de la línea queda en `phase: Review` y `status: ACTIVE`, el árbol `m2/api-restar` sigue, `context --line` da `STALE` y
  la ayuda dice `[--json]`. Al final del archivo, las dos pruebas nuevas en rojo contra ese motor.
- **Después** (`real-709.txt`), y **repetido después del último cambio al código** (`real-709-final.txt`, 2026-12-11
  15:30 a 15:31, idéntico normalizando hashes y horas): la orden dice `ops done <planning> restar --fields <archivo> --line pagos
  --reviewer`, y `context --line` dice lo mismo en `CLAIM`. Seguida tal cual, sale «árbol de la revisión retirado», el WIP
  queda en `status: IDLE`, el árbol ya no existe, `context` no da `STALE` y la ayuda lista `--line`.
- **Rojo y verde:** «con --line, la orden de cierre que dictan review-take, context y la ayuda lleva la línea» y «sin la
  rama en origin, el mensaje con --line manda a cerrar con la línea» (`test/cli/review-take.test.js`). Las dos fallan
  con el motor anterior («actual: 'ops done <planning> dividir --fields <archivo> --reviewer'») y pasan con el nuevo. La
  primera sigue la orden impresa tal cual y mira el WIP y el árbol.
- **Mutaciones**, en la copia verde `/var/tmp/cauce-build-mut` (`mut-e2e-verde.txt`), restauradas con respaldo y
  `diff` (exit 0), todas en rojo (`mut-709-1.txt` a `mut-709-4.txt`): la orden de `review-take` sin la línea; la de
  `context` sin la línea; la ayuda sin `[--line <nombre>]`; y el mensaje de la rama fuera de origin con el texto fijo.

**Revisión independiente** (2026-12-11), lo que tocaba a este caso:

- **Faltaba la prueba de la línea por `CAUCE_RUNNER`, y el comentario de `reviewTake` la contradecía:** se hizo. «con la
  línea en CAUCE_RUNNER y sin la bandera, la orden también la nombra y done la acepta» (`review-take.test.js`) es roja con
  el motor anterior (`base-709.txt`, al final) y verde con el nuevo. La mutación 709-5, que suma la línea sólo si vino
  por la bandera, la pone roja. El comentario ahora dice que sin `--line` se resuelve el runner principal sólo si la
  línea vino por la bandera, y que por `CAUCE_RUNNER` la bandera sobra y no estorba.
- **Repetido después del último cambio al código:** `real-709-final.txt` y `real-709-held-final.txt`, 2026-12-11 15:30,
  idénticos a las corridas anteriores normalizando hashes y horas.

**Sin probar:** la línea vieja de worktree (`legacy`). Lo que se dice de ella sale de leer `sessionLine`, no de
correrla.

### Lista de cierre

1. hecho: `base-709.txt`, el banco de dos máquinas con el motor de `1bec2843`, con el rojo de las dos pruebas nuevas al
   final.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: las tres pruebas nuevas, rojas con el motor anterior y verdes con el nuevo.
4. hecho: cinco mutaciones en una copia verde, todas en rojo y restauradas con respaldo y `diff`.
5. hecho: reemplaza la orden sin `--line`. La prueba compara la orden entera por igualdad, así que la vieja no pasa,
   y eso se vio en rojo con el motor anterior. Además, `doesNotMatch` sobre el aviso de WIP colgado y de árbol
   que sigue. Y la salida del banco de antes y la de después, lado a lado (`base-709.txt` y `real-709.txt`).
6. hecho: el banco con el CLI y git reales, sin dobles. Se midió que lo viejo se fue: el WIP ya no queda en Review, el
   árbol se retira y no hay `STALE`.
7. no aplica: no depende de un modelo, de un runner ni de un sistema externo.
8. hecho: «Probado» dice qué corrió, y «Sin probar» lo que no. La prueba real se repitió después del último cambio al
   código (`real-709-final.txt`).
9. hecho: dos personas en dos máquinas, con `CAUCE_OWNER` y `CAUCE_RUNNER` propios, sobre remotos bare; la línea por
   la bandera y por `CAUCE_RUNNER`.
10. hecho: lo que dependía del texto. `review-take.test.js:58` y `:234` siguen verdes sin cambios. `review.js:93` no
    se toca. `autobuild` llama a `review-take --json` y arma su propio `done`, así que no lee esta orden. `done-review`
    y `sessionLine` no cambian.
11. hecho: dos pasadas de revisión independiente; la primera halló un retroceso en 712 (borraba el aviso de ritmo de
    una urgent publicada) y cuatro menores, arreglados; la segunda, nada que impida entregar.
    Sondas: la primera, `p712.js`; la segunda, `p712b.js` y `rev-g4/` del scratchpad.
12. hecho: la pasada de comentarios, uno por uno: el encabezado de `fetched`, el porqué de `closing` en `reviewTake` y
    el de la prueba nueva.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después de la última
    edición.
14. hecho: este cierre recorre los tres puntos del fix, lo que no se toca, los dos tradeoffs y las citas.
15. hecho: nombra lo que se corrió y lo que devolvió, y trae su línea `**Sin probar:**`.
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
