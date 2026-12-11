---
caso: 707
titulo: ops tasks consolidate falla con un hito personal que nunca se publicó
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 707 — `ops tasks consolidate` falla con un hito personal que nunca se publicó

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: falla en un camino habitual, el de un hito personal que se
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
