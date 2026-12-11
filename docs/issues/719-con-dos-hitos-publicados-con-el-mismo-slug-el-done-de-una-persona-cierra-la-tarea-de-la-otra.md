---
caso: 719
titulo: con dos hitos publicados con el mismo slug, el done de una persona cierra la tarea de la otra
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 719 — Con dos hitos publicados con el mismo slug, el `done/` de una persona cierra la tarea de la otra

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: sólo se llega cuando los dos hitos quedaron publicados, y
`sync` integra antes de publicar y frena el nombre repetido (decisión 2 del 604). Queda la carrera: dos personas que
publican el mismo slug sin haber integrado lo de la otra. Cuando pasa, el daño no avisa. La tarea de quien no la cerró
figura cerrada en su máquina, y `claim` se le niega. Sube a media si aparece por otro camino que la carrera.

## Resumen

`ana` y `beto` tienen publicado cada uno un hito personal con una tarea `restar`. `beto` la reclama, la cierra y corre
`ops tasks sync --now`, y su `done/restar.md` sale. Como `done/` se nombra por slug, esa entrada cierra también la
`restar` de `ana`: en su máquina, `ops claim restar` responde «restar ya está cerrada en el árbol de tareas», exit 1.

Con un solo hito publicado esto no pasa: la entrada queda afuera, que es lo que arregló el motivo del 714. Con los dos
publicados, `sync` deja salir la entrada de quien tiene el último hito en orden de ruta y deja afuera la del otro.

## Reproducción

Banco fuera de `/tmp` y de `$HOME`: una instancia sidecar con la clave `tasks` (`"closing": "23:59"`), `ana` en `m1` y
`beto` en `m2` sobre el mismo `ops.git` bare, armada como en el 707. `fields.txt` es el de cierre de
`test/support/consolidate-bench.js`. La carrera se simula empujando a mano el hito de `beto` al árbol: desde una sesión
el guard `tree-publish` lo frenaría, y es el estado que deja una carrera entre los dos `sync --now`.

```bash
ms() { printf -- '---\norder: 10\n---\n\n## Hito %s — %s\n\n- [ ] **restar** [lite] — Hace restar. _Aceptación: anda._ (service: api)\n' "$1" "$1"; }
mkdir -p m1/acme-ops-tasks/people/ana/backlog; ms ah > m1/acme-ops-tasks/people/ana/backlog/ah.md
(cd m1/acme-ops && CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1 node tools/ops.js tasks sync . --now)
export CAUCE_OWNER=beto@example.com CAUCE_RUNNER=b1; cd m2/acme-ops
node tools/ops.js tasks sync .
mkdir -p ../acme-ops-tasks/people/beto/backlog; ms bh > ../acme-ops-tasks/people/beto/backlog/bh.md
git -C ../acme-ops-tasks add people/beto/backlog/bh.md && git -C ../acme-ops-tasks commit -qm carrera \
  && git -C ../acme-ops-tasks push -q origin tasks
node tools/ops.js claim planning restar
node tools/ops.js done planning restar --fields $B/fields.txt --skip-roots
node tools/ops.js tasks sync . --now
git -C $B/ops.git ls-tree -r --name-only tasks
cd ../../m1/acme-ops && export CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1
node tools/ops.js tasks sync .
node tools/ops.js claim planning restar
```

## Síntoma

Con el motor de la rama `fix/0.125-e2e-cases` (0.126.0 sin publicar), que para esto se comporta igual que 0.125.1:

    $ git -C ops.git ls-tree -r --name-only tasks
    people/ana/backlog/ah.md
    people/beto/backlog/bh.md
    $ beto: ops claim planning restar
    ✓ restar tomada por beto
    $ beto: ops done planning restar --fields fields.txt --skip-roots
    ✓ ../acme-ops-tasks/done/restar.md
    ⚠ people/beto/backlog/bh.md — BACKLOG restar: repetida en la cola (people/ana/backlog/ah.md, people/beto/backlog/bh.md)
    $ beto: ops tasks sync . --now
    ✓ publicado en el árbol de tareas: 2a9bec9a, 1 ruta(s)
    exit=0
    $ git -C ops.git ls-tree -r --name-only tasks
    done/restar.md
    people/ana/backlog/ah.md
    people/beto/backlog/bh.md
    $ ana: ops tasks sync .
    ✓ árbol de tareas integrado: 8c893b22..2a9bec9a, 2 ruta(s) al día
    $ ana: ops claim planning restar
    restar ya está cerrada en el árbol de tareas: sigue en su hito hasta que se archive, y no hay nada que tomar ni preparar.
    exit=1

`check` avisa el nombre repetido a los dos, y nada más: no dice que la `restar` de `ana` quedó cerrada por una entrada
de `beto`. Del lado de `ana`, `check` muestra «restar está en su hito y en done/restar.md: cerrada, pendiente de
archivar», como si la hubiera cerrado ella.

## Causa raíz

Abierto en `9c4b787e`:

- `engine/cli/tasks-publish.js:61-67` → `readHead`: `holders` va de tarea a quien tiene su hito, y se arma recorriendo
  los hitos de `HEAD` en el orden de `ls-tree`. Con el mismo slug en dos hitos, `holders.set` (`:66`) se queda con el
  último por ruta: `people/beto/…` pisa a `people/ana/…`.
- `engine/planning/publishable.js:71-73` → `done`: una entrada nueva es propia si `holder === me.key`. Para `beto`, el
  `holder` de `restar` es `beto`, y la entrada sale como `own`. Para `ana`, con el mismo árbol, sería `foreign`. El
  veredicto depende del orden de las rutas y no de qué tarea se cerró.
- `done/` es plano y se nombra por slug, así que la entrada no dice de qué hito es. Del lado de quien integra,
  `engine/planning/view.js:261` (`CLOSED`) lee cualquier `done/<slug>.md` como el cierre de su tarea.

## Fix propuesto

Que `holders` guarde todos los hitos que tienen el slug y no el último. En `done`, una entrada nueva de un slug que está
en el hito de otra persona no es propia, aunque también esté en el propio. Es el mismo freno que ya hay para el slug
que sólo está en el hito ajeno, y el motivo lo da `closesWhy` (caso 714): «<slug> está en un hito de <quien>: esta
entrada la cerraría también ahí. Si es otra tarea con el mismo nombre, renombrá la tuya en su hito y en done/».

Es una forma, no una decisión. La otra opción es aceptar la carrera y que `check` lo nombre del lado de quien recibe la
entrada ajena. No le saca el cierre a nadie, pero lo deja a la vista.

## Tradeoffs

- Con el freno, ninguna de las dos personas publica su cierre hasta que una renombre. Es lo que ya pasa cuando sólo
  uno de los dos hitos está publicado, así que no es nuevo, pero ahora le toca a quien antes salía.
- `holders` lo leen también `missingReview` y la excepción del cierre de quien revisa (`publishable.js:78` y
  `:221`), que comparan contra un solo dueño. Pasar a una lista los toca.
- La carrera no se reprodujo con dos `sync --now` reales a la vez: se simuló empujando el hito a mano. Falta comprobar
  cuánto dura la ventana entre `integrate` y el push en `attempts` (`tasks-publish.js:344`), que es lo que decide cuán
  seguido pasa.

## Contexto de descubrimiento

Al cerrar el 714 (2026-12-11), su variante sin probar «los dos hitos ya estaban publicados» se corrió en un banco con
el motor de la rama `fix/0.125-e2e-cases`, y en vez de un motivo distinto apareció este cierre cruzado.

## Relacionados

- 714: el motivo de la entrada que queda afuera cuando el hito publicado es de otra persona. Su variante es este caso.
- 604: la decisión 2, aviso en `check` y freno en `sync` para el nombre repetido.
- 601: quien se pone de `owner` no vuelve propia la tarea de otra persona.
