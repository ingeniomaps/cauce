---
caso: 714
titulo: sync deja afuera un done por un nombre repetido en el hito de otra persona y dice que es de quien lo cerró
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 714 — `sync` deja afuera un `done/` por un nombre repetido en el hito de otra persona, y dice que es de quien lo cerró

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: dejarlo afuera es correcto, y `check` ya avisó el nombre
repetido dos veces. Lo único que está mal es el motivo, que le dice a quien cerró la tarea, en su máquina, que la
entrada «es de» él y «no se publica desde esta máquina». No hay salida que leer ahí.

## Resumen

`beto` tiene en su hito personal una tarea con el mismo slug que una del hito de `ana`, ya publicado. La reclama, la
cierra y corre `ops tasks sync --now`. `sync` deja afuera `done/restar.md`, y el motivo es «es de beto: no se publica
desde esta máquina». La causa real es que en el árbol integrado `restar` está en un hito de `ana`. Como `done/` se nombra
por slug, publicar esa entrada cerraría también la tarea de `ana`.

**Dejarlo afuera es correcto.** Es la decisión 2 del 604 (`docs/issues/604-…md:120-123`): «aviso en `check`, freno en
`sync`». Y lo protege `publishable.js:69-72`, del caso 601: ponerse de `owner` no vuelve propia la tarea de otra
persona. Lo que no cumple es la promesa del CHANGELOG de 0.125.0 (`CHANGELOG.md:161-162`): `sync --now` «deja afuera, y
lo lista, lo de otra persona, lo que falla `check`, un nombre repetido…». El nombre repetido está, pero dicho como «es
de beto».

## Reproducción

Banco con el paquete publicado, fuera de `/tmp` y de `$HOME`: una instancia sidecar con la clave `tasks`, dos máquinas,
`ana` en `m1` y `beto` en `m2`. Se arma igual que en el 707. `fields.txt` es el de cierre de `test/support/
consolidate-bench.js`.

```bash
ms() { printf -- '---\norder: 10\n---\n\n## Hito %s — %s\n\n- [ ] **restar** [lite] — Resta. _Aceptación: anda._ (service: api)\n' "$1" "$1"; }
mkdir -p m1/acme-ops-tasks/people/ana/backlog; ms ah > m1/acme-ops-tasks/people/ana/backlog/ah.md
(cd m1/acme-ops && CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1 node tools/ops.js tasks sync . --now)
export CAUCE_OWNER=beto@example.com CAUCE_RUNNER=b1; cd m2/acme-ops
node tools/ops.js tasks sync .
mkdir -p ../acme-ops-tasks/people/beto/backlog; ms bh > ../acme-ops-tasks/people/beto/backlog/bh.md
node tools/ops.js check planning
node tools/ops.js claim planning restar
node tools/ops.js done planning restar --fields $B/fields.txt --skip-roots
node tools/ops.js tasks sync . --now
git -C $B/ops.git ls-tree -r --name-only tasks
```

## Síntoma

    $ ana: ops tasks sync . --now
    ✓ publicado en el árbol de tareas: 28c991f2, 1 ruta(s)
    $ beto: ops tasks sync .
    ✓ árbol de tareas integrado: f66649b5..28c991f2, 1 ruta(s) al día
    $ beto: ops check planning
    ⚠ people/beto/backlog/bh.md — BACKLOG restar: repetida en la cola (people/ana/backlog/ah.md, people/beto/backlog/bh.md)
    ⚠ ana: people/ana/backlog/ah.md — BACKLOG restar: repetida en la cola (people/ana/backlog/ah.md, people/beto/backlog/bh.md)
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
    $ beto: ops claim planning restar
    ✓ restar tomada por beto
    $ beto: ops done planning restar --fields fields.txt --skip-roots
    ✓ ../acme-ops-tasks/done/restar.md
    ✓ ../acme-ops-tasks/people/beto/claims/restar.md (reclamo soltado)
    Queda en el árbol de tareas de esta máquina: nadie la espera, y sale con tu cierre del día […]
    ⚠ people/beto/backlog/bh.md — BACKLOG restar: repetida en la cola (…)
    ⚠ people/beto/backlog/bh.md: restar está en su hito y en done/restar.md: cerrada, pendiente de archivar
    $ beto: ops tasks sync . --now
    ✓ no había nada propio que publicar
      ! quedaron sin publicar:
        done/restar.md (es de beto: no se publica desde esta máquina)
        people/beto/backlog/bh.md (people/beto/backlog/bh.md — BACKLOG restar: repetida en la cola (people/ana/backlog/ah.md, people/beto/backlog/bh.md))
    exit=0
    $ git -C ops.git ls-tree -r --name-only tasks
    .gitignore
    people/ana/backlog/ah.md

La salida existe y el motivo no la nombra. En el mismo banco se renombró la tarea en `bh.md` y en su entrada de `done/`
(`restar` → `restar-beto`, `done/restar.md` → `done/restar-beto.md`):

    $ beto: ops tasks sync . --now
    ✓ publicado en el árbol de tareas: 5034fd9e, 2 ruta(s)

## Causa raíz

Abierto en `f0ef7a5a`:

- `engine/planning/publishable.js:71-73` → `done`: `holder` sale de `tree.holders.get('restar')`, que es `ana`. Con
  `before === null` y `holder !== me.key`, `mine` es falso y la entrada es `foreign` (`:81`).
- `engine/cli/tasks-publish.js:60-68`: `holders` se arma con los hitos de `HEAD` del árbol. El `bh.md` de `beto` no está
  publicado, así que la única aparición de `restar` es la de `ana`.
- `engine/cli/tasks-publish.js:205` → `whyForeign` (`:109-114`): como no es un cierre de quien revisa
  (`missingReview`) ni un hito rechazado (`milestoneRefused`), cae en `foreignWhy(ownerOfPath(…))` (`:106`).
- `engine/planning/publishable.js:229` → `ownerOfPath`: para `done/` lee el `owner:` de la entrada, que es `beto`. De ahí
  sale «es de beto», dicho a `beto`.

## Fix propuesto

En `whyForeign`, antes de `foreignWhy`, el caso de una entrada nueva de `done/` propia (`owner` = `me.key`) cuya tarea
está en un hito de otra persona (`tree.holders.get(slug)` ≠ `me.key`). El motivo nombra a quien tiene el hito y la
salida:

    done/restar.md (restar está en un hito de ana: esta entrada la cerraría también ahí. Si es otra tarea con el mismo
    nombre, renombrá la tuya en su hito y en done/)

La salida es la que se probó arriba. Si no hay ningún hito propio con ese slug, la entrada es de una tarea ajena, y el
motivo dice sólo la primera mitad.

No cambia qué se publica: el veredicto de `publishable` queda igual.

## Tradeoffs

- `holders` guarda la clave de quien tiene el hito, no su ruta. Para nombrar el hito (`people/ana/backlog/ah.md`) habría
  que guardarla también. Con la clave alcanza para saber a quién preguntarle.
- `test/cli/done-waits.test.js:121` y `:176` fijan «es de beto: no se publica desde esta máquina» para un hito ajeno, que
  es otro camino y no cambia. Hace falta una prueba nueva con el slug repetido.
- Anotado, sin arreglar: `done` le dice a `beto` «sale con tu cierre del día», y no va a salir. Avisa el nombre repetido
  en la misma salida, así que no es un caso aparte.
- Anotado: `claim` reservó `restar` para `beto` con el nombre repetido ya avisado. Es coherente con la decisión 2 del 604
  (`check` avisa y `sync` frena), y no se toca acá.
- Sin probar: la variante en que los dos hitos ya estaban publicados antes (con `holders`, gana el último en orden de
  ruta), y la de un hito compartido en `teams/`.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11), área `tareas-ciclo`, casos 641 y 616: `done` de
`beto` sobre una tarea cuyo slug también estaba en un hito de `ana`. Para este caso se reprodujo de nuevo en un banco
propio, con el mismo paquete.

## Relacionados

- 604: el nombre repetido, y la decisión de avisar en `check` y frenar en `sync`.
- 601: quien se pone de `owner` no vuelve propia la tarea de otra persona (`publishable.js:69-72`).
- 598: `sync --now` y la lista de lo que deja afuera con su motivo.
