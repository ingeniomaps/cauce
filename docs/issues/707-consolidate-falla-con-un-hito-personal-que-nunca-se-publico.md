---
caso: 707
titulo: ops tasks consolidate falla con un hito personal que nunca se publicó
estado: resuelto
prioridad: media
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 707 — `ops tasks consolidate` falla con un hito personal que nunca se publicó

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: falla en un camino habitual, el de un hito personal que se
crea y se cierra antes del cierre del día. El disco vuelve a como estaba y la salida es un comando, `ops tasks sync
--now`, pero el error no lo nombra y dice «no cambió» sobre un archivo que sí cambió. La guía promete lo contrario:
«publica lo que falte».

## Resumen

`claim` y `done` de un hito personal no publican: lo reservado y lo cerrado salen con el cierre del día. Entonces, un hito
creado y terminado en el mismo día está sin trackear en el árbol cuando su dueño corre `ops tasks consolidate`. El comando
archiva el hito: copia a `archive/<fecha>/…` y borra el original. Después publica el movimiento como un conjunto
atómico que incluye la ruta original. Como esa ruta nunca estuvo en `HEAD`, borrarla no le cambia nada a git. El
publicador la da por «no cambió», rechaza el conjunto entero, y `consolidate` deshace el archivado y sale con 1.

`template/planning/delivery/tasks.md:283-285` («Consolidar un hito») dice: «publica lo que falte, archiva el hito y
arma la rama».

## Reproducción

```bash
B=/var/tmp/cauce-case-707; mkdir -p $B && cd $B
npm init -y >/dev/null && npm install @ingeniomaps/cauce@0.125.1
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
O=$B/node_modules/@ingeniomaps/cauce/engine/cli/ops.js
git init -q --bare -b main ops.git
mkdir -p m1/app && git -C m1/app init -q -b main && git -C m1/app commit -q --allow-empty -m init
(cd m1/app && node $O init ../acme-ops --name acme --mode sidecar)
cd m1/acme-ops && ln -s $B/node_modules node_modules
# ops.config.json: "tasks": { "repo": "$B/ops.git", "branch": "tasks" }
# organization/people.json: ana y beto en pagos, beto lidera pagos y global
printf 'node_modules\nops.config.local.json\n' >> .gitignore
git init -q -b main && git add .gitignore AGENTS.md Makefile README.md automatization flows integrations \
  ops.config.json organization package.json planning tools && git commit -qm init
git remote add origin $B/ops.git && git push -q origin main
node tools/ops.js tasks init .
export CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1
mkdir -p ../acme-ops-tasks/people/ana/backlog
printf -- '---\norder: 10\n---\n\n## Hito solo — solo\n\n- [ ] **sola** [lite] — Hace sola. _Aceptación: anda._ (service: api)\n' \
  > ../acme-ops-tasks/people/ana/backlog/solo.md
node tools/ops.js claim planning sola
node tools/ops.js done planning sola --fields $B/fields.txt --skip-roots    # done/qa/tests/commit/review/critique
git -C ../acme-ops-tasks status --short
node tools/ops.js tasks consolidate . solo
```

## Síntoma

    $ ops claim planning sola
    ✓ sola tomada por ana
      reservada en tu carpeta del árbol de tareas: […] sale con tu cierre del día […]
    exit=0
    $ ops done planning sola --fields … --skip-roots
    ✓ ../acme-ops-tasks/done/sola.md
    ✓ ../acme-ops-tasks/people/ana/claims/sola.md (reclamo soltado)
    Queda en el árbol de tareas de esta máquina: nadie la espera, y sale con tu cierre del día […]
    exit=0
    $ git -C ../acme-ops-tasks status --short
    ?? done/
    ?? people/
    $ ops tasks consolidate . solo
    ops tasks consolidate: no se publicó el hito archivado ni sus entradas, y no se armó la rama: no sale people/ana/backlog/solo.md: no cambió. El hito volvió a su lugar
    exit=1

El remoto queda con `main` y `tasks`, sin ninguna `consolidate/*`. El control, en el mismo banco:

    $ ops tasks sync . --now
    ✓ publicado en el árbol de tareas: 3d878728, 2 ruta(s)
    $ ops tasks consolidate . solo
    ✓ hito solo archivado en archive/2026-12-11/people/ana/backlog/solo.md y publicado en el árbol de tareas: f46d8768
    ✓ rama consolidate/ana/solo armada sobre origin/main (c35c5038): 1 entrada de done/
    exit=0

La prueba del paquete (`e2e.json`, área `tareas-ciclo`, caso 616) lo dio igual sobre dos hitos, y su verificación lo
repitió en un banco nuevo con el mismo control.

## Causa raíz

- `engine/cli/tasks-consolidate.js:213` → `archiveAndPublish`: `moved.push({ rel: found.rel, text: original }, { rel:
  at, text: null })` mete la ruta original del hito en lo que se movió. Lo mismo `:216` con el reclamo (`found.claim`).
- `engine/cli/tasks-consolidate.js:222`: `atomic: [...moved.map((one) => one.rel), ...pending]` pide que salgan todas,
  la original incluida.
- `engine/cli/tasks-publish.js:366-369` → `publishOwn`: una ruta de `atomic` que no está entre las que salen se rechaza
  con `{ why: 'no cambió' }`, y el resultado es `refused`. Una ruta sin trackear que se borró no tiene nada que salir.

Las pruebas no lo ven porque el banco de `test/support/consolidate-bench.js` commitea y empuja los hitos al árbol antes de
cerrarlos (`bench`, `:44-46`: `commitAll(at.a, 'hitos')` y `push … tasks`). Así, ningún caso de
`test/cli/tasks-consolidate.test.js` consolida un hito que no está en `HEAD`.

## Fix propuesto

En `archiveAndPublish`, que `atomic` lleve de `moved` sólo las rutas que están en `HEAD` del árbol o que existen en
disco. La archivada existe. La original y el reclamo entran sólo si estaban trackeados. Sin trackear, su borrado no
tiene qué publicar, y lo que importa, el hito en `archive/` y sus entradas, sale igual. La restauración de `moved` no
cambia: si la publicación falla, el original se reescribe aunque nunca se haya publicado.

Probado en el banco, sobre una copia del motor publicado con ese filtro y con un hito `dos` en el mismo estado (`?? done/dosa.md`,
`?? people/`):

    $ ops tasks consolidate . dos   (motor con el filtro)
    ✓ hito dos archivado en archive/2026-12-11/people/ana/backlog/dos.md y publicado en el árbol de tareas: b0732e6a
    ✓ rama consolidate/ana/dos armada sobre origin/main (a29994d4): 1 entrada de done/
    exit=0
    $ git show --stat HEAD   (árbol)
     archive/2026-12-11/people/ana/backlog/dos.md |  7 +++++++
     done/dosa.md                                 | 13 +++++++++++++

El árbol queda limpio, y el original no entra en la historia: nunca había estado.

Y el mensaje de error, para lo que siga fallando, nombra `ops tasks sync --now` cuando la ruta que «no cambió» está
sin trackear.

## Tradeoffs

- El filtro pregunta a git por cada ruta movida: son dos como mucho, hito y reclamo.
- Con un reclamo trackeado y un hito sin trackear, o al revés, el conjunto atómico sale partido entre lo que estaba
  publicado y lo que no. Es lo correcto: lo que no estaba no tiene borrado que publicar. No se probó el caso mixto.
- `offboard.js:74` arma su `atomic` igual, con borrados (`touched` incluye `planned.deletes`). No se reprodujo ahí: según el
  619, `offboard` se niega antes si hay cambios locales sin publicar en lo que toca. Se revisa al construir, con una
  prueba de un hito de quien se fue que nunca se publicó.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1 (área `tareas-ciclo`, caso 616, camino «error»): se consolidó
un hito personal recién creado, sin publicar, que es el estado en que `claim` y `done` lo dejan hasta el cierre del día.

## Relacionados

- 616: `ops tasks consolidate`, que prometió «publica lo que falte».
- 641 y 593: `claim` y `done` de un hito personal que no publican y salen con el cierre del día.
- 708: otro rechazo de `consolidate`, sobre un hito heredado por una baja. Es un defecto distinto.

## Cierre

- **Fix, que `atomic` lleve de lo movido sólo lo publicado o lo que sigue en disco:** se hizo, en
  `engine/cli/tasks-consolidate.js` → `archiveAndPublish`. La copia archivada existe en disco y entra; el original y el
  reclamo entran sólo si `HEAD` del árbol los tiene (`git cat-file -e HEAD:<ruta>`). La restauración de `moved` no
  cambió: si la publicación falla, el original sin publicar vuelve a disco igual (probado abajo).
- **Fix, que el mensaje nombre `ops tasks sync --now` cuando la ruta que «no cambió» está sin trackear:** se decidió que
  no. Con el filtro, `consolidate` ya no pide publicar una ruta sin trackear, y `offboard`, el otro que arma un
  `atomic` con borrados, planea desde `HEAD` (`headFiles` en `engine/cli/offboard.js`), así que todo lo que borra está
  publicado. No queda un camino que llegue a ese mensaje con una ruta sin trackear.
- **Tradeoff, una pregunta a git por ruta movida:** se aceptó; son dos como mucho, hito y reclamo.
- **Tradeoff, el caso mixto (reclamo publicado y hito sin publicar, o al revés):** se corrió en el banco. En un hito
  personal no hay reclamo de hito (`found.claim` es `''`). En uno compartido el caso no se arma: `ops claim` de un hito
  de equipo recién creado publica el reclamo y el hito juntos («hito ana.eq reclamado entero y publicado»), y
  `consolidate` lo archiva y publica entero. Además se corrió un hito personal publicado con su entrada sin publicar,
  que ya funcionaba y sigue igual.
- **Tradeoff, `offboard.js:74` arma su `atomic` igual:** se revisó leyendo y no hizo falta una prueba propia. El plan
  sale de `headFiles` (`ls-tree -r HEAD`), así que cada borrado que lleva está en `HEAD`, y lo que cambió en disco frena
  antes (la prueba «con un cambio local sin publicar en lo que toca, se niega y no lo pisa» de `test/cli/offboard.test.js`). Un hito
  de quien se fue que nunca se publicó no está en la máquina de quien lidera: está en la de quien se fue.

Lo que el enunciado no preveía: el filtro abría una regresión que ninguna prueba veía. Si se filtra sólo por «existe
en disco», el borrado de un hito publicado deja de ser atómico, y con el hito retenido por `sync` la copia archivada
sale sola: el árbol queda con el hito vivo y archivado a la vez. La mutación sobrevivió a la suite, y se sumó la prueba
«un hito publicado que sync retiene no se archiva a medias», verde con el motor anterior y con el nuevo.

**Revisión independiente** (2026-12-11): no encontró nada que impida entregar en este caso. Sus cinco opinables
eran del 708, y lo que se hizo con cada uno está en su cierre.

Probado:

- **Línea de base** (`base-707.txt` del scratchpad), con el motor de `9c4b787e` (un `git archive`) en
  `/var/tmp/cauce-build-707/`: `claim` y `done` de `sola` dejan `?? done/` y `?? people/ana/backlog/`, y
  `ops tasks consolidate . solo` da «no se publicó el hito archivado ni sus entradas, y no se armó la rama: no sale
  people/ana/backlog/solo.md: no cambió. El hito volvió a su lugar», exit 1, sin rama `consolidate/*` en el remoto.
- **Después** (`real-707.txt`), el mismo guion con el motor de este árbol, corrido antes de los ajustes de la
  revisión: «✓ hito solo archivado en archive/2026-12-11/people/ana/backlog/solo.md y publicado en el árbol de tareas»,
  «✓ rama consolidate/ana/solo armada sobre origin/main (…): 1 entrada de done/», exit 0. El árbol publicado tiene
  `archive/…/solo.md` y `done/sola.md`, no tiene `people/ana/backlog/solo.md`, y `git status` del árbol queda vacío. En
  el mismo banco, el hito publicado con su entrada sin publicar (`mixto`) y el hito de equipo `ana.eq` se consolidan
  con exit 0.
- **Repetido con el motor final** (`ctr-g2/bench-707-idx.txt` del scratchpad, la corrida del contraste con el motor del
  índice, después del último cambio al código): idéntica a `real-707.txt` normalizando hashes y rutas.
- **Rojo y verde:** «un hito personal que nunca se publicó se consolida, y si la publicación falla vuelve a su lugar»
  (`test/cli/tasks-consolidate.test.js`) da rojo con el motor anterior —«no sale people/ana/backlog/solo.md: no
  cambió»— y verde con el nuevo. Su primera mitad, con el push rechazado, comprueba que el original sin trackear vuelve
  a disco con el mismo texto.
- **Mutaciones**, en una copia verde de este árbol hecha con `ops copy`, restauradas con respaldo y `diff`
  (`mut-707-1.txt` y `mut-707-2.txt`): volver a pedir todas las rutas movidas pone roja la prueba del caso; filtrar
  sólo por disco, sin `HEAD`, pone roja la de la retención (la que se sumó por esta mutación).

**Sin probar:** nada.

### Lista de cierre

1. hecho: `base-707.txt`, el guion del banco con el motor de `9c4b787e`, con el rojo de la prueba nueva al final.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: la prueba del caso, roja con el motor anterior y verde con el nuevo.
4. hecho: dos mutaciones en una copia verde, las dos en rojo; la segunda sobrevivía y sumó la prueba de la retención.
5. hecho: quita la ruta sin trackear del conjunto atómico; la aserción de ausencia (el original no está en el remoto)
   y las salidas de antes y después del banco, lado a lado arriba.
6. hecho: el banco con el CLI y git reales, sin dobles; se midió que el error se fue y que el original no quedó.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió; `real-707.txt` es de antes de los ajustes de la revisión, y la repetición con el
   motor final es `ctr-g2/bench-707-idx.txt`, idéntica normalizando hashes y rutas.
9. no aplica: el hito personal lo consolida una sola persona en una sola máquina; el banco usa el remoto real.
10. hecho: `offboard`, el otro `atomic` con borrados, y la restauración de `moved`; la atomicidad del hito publicado
    quedó con su prueba.
11. hecho: dos pasadas de revisión independiente; la primera, nada que impida entregar en 707 y 714 y cuatro ajustes
    en 708, aplicados; la segunda, nada que impida entregar sobre esos ajustes.
12. hecho: los comentarios del filtro y de las dos pruebas nuevas, uno por uno.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después del último
    cambio.
14. hecho: este cierre recorre el fix en sus dos puntos y los tres tradeoffs.
15. hecho: lo corrido, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
