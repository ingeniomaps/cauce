---
caso: 714
titulo: sync deja afuera un done por un nombre repetido en el hito de otra persona y dice que es de quien lo cerró
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 714 — `sync` deja afuera un `done/` por un nombre repetido en el hito de otra persona, y dice que es de quien lo cerró

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: dejarlo afuera es correcto, y `check` ya avisó el nombre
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

## Cierre

- **Fix, el motivo nombra a quien tiene el hito y la salida:** se hizo, en `engine/planning/publishable.js` →
  `closesWhy`, que `whyForeign` (`engine/cli/tasks-publish.js`) consulta antes de `milestoneRefused` y `foreignWhy`. Para
  una entrada nueva de `done/` a mi nombre cuyo slug el árbol integrado tiene en el hito de otra persona, dice «<slug>
  está en un hito de <quien>: esta entrada la cerraría también ahí»; y si tengo en disco un hito con ese slug, suma «Si
  es otra tarea con el mismo nombre, renombrá la tuya en su hito y en done/». Un hito compartido sin reclamar sale como
  «un hito compartido que nadie reclamó».
- **Fix, «no cambia qué se publica»:** se cumplió: `closesWhy` sólo arma el texto de lo que `classify` ya dejó
  `foreign`. En el banco el árbol publicado queda igual que antes (sin `done/restar.md`).
- **Tradeoff, `holders` guarda la clave y no la ruta del hito:** se aceptó; el motivo nombra a la persona.
- **Tradeoff, `done-waits.test.js:121` y `:176`:** siguen verdes sin cambios; son rutas de `people/`, que no pasan por
  `closesWhy`.
- **Anotado, `done` dice «sale con tu cierre del día»:** sigue anotado, como el caso dice, sin arreglar.
- **Anotado, `claim` reservó con el nombre repetido:** sigue anotado, coherente con la decisión 2 del 604.
- **Sin probar en el caso, los dos hitos ya publicados y un hito compartido en `teams/`:** los dos se corrieron. El de
  `teams/` es la prueba: un hito de equipo reclamado por beto, que ana lee entre sus alcances, y el motivo nombra a
  beto. El de los dos publicados se armó en un banco aparte (`real-714b.txt`), empujando a mano el hito de beto para
  simular la carrera: `holders` se queda con el último en orden de ruta, que es el de beto, así que su entrada es
  `own` y **sale** —«✓ publicado en el árbol de tareas: …, 1 ruta(s)»—, y desde ahí `ana claim restar` da «restar ya
  está cerrada en el árbol de tareas», exit 1. Es otro defecto, no el motivo de este caso: una entrada de beto cierra
  la tarea de ana. Salió como el caso 719.

Lo que el enunciado no preveía: los slugs de «mis hitos» no salen del árbol publicado, donde el hito propio todavía no
está, sino de disco: `V.taskSlugsOf`, nuevo en `engine/planning/view.js`, lee los hitos que tengo —mi carpeta y los
compartidos que reclamé—. Sin el filtro por dueño, un hito de equipo reclamado por otra persona contaba como mío
(mutación 3).

Y la variante de los dos hitos publicados mostró un defecto aparte, que este caso no arregla: con el mismo slug en dos
hitos publicados, el `done/` de quien tiene el último en orden de ruta sale y cierra también la tarea del otro. Sólo se
llega por una carrera —`sync` integra antes de publicar y frena el repetido—, y salió como el caso 719, con la
reproducción y la causa.

**Revisión independiente** (2026-12-11): no encontró nada que impida entregar en este caso. Sus cinco opinables
eran del 708, y lo que se hizo con cada uno está en su cierre.

Probado:

- **Línea de base** (`base-714.txt` del scratchpad), con el motor de `9c4b787e` en `/var/tmp/cauce-build-714/`, ana en
  m1 y beto en m2: `beto tasks sync --now` da «done/restar.md (es de beto: no se publica desde esta máquina)»; con la
  entrada de beto de una tarea que sólo está en el hito de ana, lo mismo.
- **Después** (`real-714.txt`), el mismo guion con el motor de este árbol, corrido antes de los ajustes de la
  revisión: «done/restar.md (restar está en un hito de ana: esta entrada la cerraría también ahí. Si es otra tarea con el
  mismo nombre, renombrá la tuya en su hito y en done/)»; sin hito propio, sólo la primera mitad. El árbol publicado no
  cambia.
- **Repetido con el motor final** (`ctr-g2/bench-714-idx.txt` del scratchpad, la corrida del contraste con el motor del
  índice, después del último cambio al código): idéntica a `real-714.txt` y a `real-714b.txt`, que también cubre,
  normalizando hashes y rutas.
- **Rojo y verde:** «la entrada propia con el slug del hito de otra persona nombra ese hito, no «es de» quien la
  cerró» (`test/cli/tasks-publish.test.js`) da rojo con el motor anterior —«done/restar.md (es de ana: no se publica
  desde esta máquina)»— y verde con el nuevo, con la aserción de ausencia de «es de».
- **Mutaciones**, en una copia verde, restauradas con respaldo y `diff` (`mut-714-1.txt` a `mut-714-3.txt`), todas en
  rojo: `closesWhy` siempre vacío; sin los slugs propios; y `taskSlugsOf` sin filtrar por dueño (sobrevivía con un hito
  de `people/beto/`, que ana no lee, y la prueba pasó a un hito de equipo reclamado por beto).

**Sin probar:** nada de lo que el caso nombra.

### Lista de cierre

1. hecho: `base-714.txt`, el guion de dos máquinas con el motor de `9c4b787e`, con el rojo de la prueba nueva al final.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: la prueba del caso, roja con el motor anterior y verde con el nuevo.
4. hecho: tres mutaciones en una copia verde, todas en rojo; la tercera sobrevivía y la prueba cambió de hito.
5. hecho: reemplaza el «es de <vos>»; la aserción de ausencia (`doesNotMatch(/done\/restar\.md \(es de/)`) vista en
   rojo con el motor anterior, y las salidas del banco de antes y después lado a lado.
6. hecho: el banco con el CLI y git reales, sin dobles; se midió que el motivo viejo se fue.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió, y «Sin probar» lo que no. `real-714.txt` y `real-714b.txt` son de antes de los
   ajustes de la revisión; la repetición con el motor final es `ctr-g2/bench-714-idx.txt`, idéntica normalizando hashes
   y rutas.
9. hecho: dos personas en dos máquinas con `CAUCE_OWNER` y `CAUCE_RUNNER` propios sobre el mismo remoto.
10. hecho: `done-waits.test.js` (sin cambios), `ahead()`, que usa el mismo `whyForeign`, y el `view` que `select` ahora
    arma antes para los dos usos.
11. hecho: dos pasadas de revisión independiente; la primera, nada que impida entregar en 707 y 714 y cuatro ajustes
    en 708, aplicados; la segunda, nada que impida entregar sobre esos ajustes.
12. hecho: los comentarios de `closesWhy`, del encabezado de `publishable.js` (`own`), de `taskSlugsOf` y de la prueba,
    uno por uno.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después del último
    cambio.
14. hecho: este cierre recorre el fix, los dos tradeoffs, los dos anotados y las dos variantes sin probar del caso; el
    defecto que encontró la segunda salió como el caso 719.
15. hecho: lo corrido, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
