---
caso: 719
titulo: con dos hitos publicados con el mismo slug, el done de una persona cierra la tarea de la otra
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 719 — Con dos hitos publicados con el mismo slug, el `done/` de una persona cierra la tarea de la otra

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: sólo se llega cuando los dos hitos quedaron publicados, y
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
- `engine/planning/publishable.js:70-75` → `done`: una entrada nueva es propia si `holder === me.key` (`:74`). Para `beto`, el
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

## Decisión

El freno, la primera forma (2026-12-11, al construir). La de sólo avisar en `check` deja el defecto en pie: la tarea
de `ana` sigue cerrada por una entrada de `beto` y `claim` se le sigue negando, sólo que con un aviso al lado. El freno
no es una regla nueva: es la que el 714 ya aplica cuando el slug está sólo en el hito ajeno, extendida al caso en que
también está en el propio, sin campo, formato ni configuración nuevos. Lo que cambia para una instancia es que el cierre
de quien antes salía por orden de ruta ahora espera, como el de la otra persona, hasta que una renombre.

## Tradeoffs

- Con el freno, ninguna de las dos personas publica su cierre hasta que una renombre. Es lo que ya pasa cuando sólo
  uno de los dos hitos está publicado, así que no es nuevo, pero ahora le toca a quien antes salía.
- `holders` lo leen también `missingReview` y la excepción del cierre de quien revisa (`publishable.js:79-80` y
  `:243`), y `closesWhy` (`:253-254`), que comparan contra un solo dueño. Pasar a una lista los toca.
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

## Cierre

Las citas se contrastaron contra `b77a3aad`. `readHead` (`tasks-publish.js:47-73`, el lazo en `:61-67`, `holders.set` en
`:66`) y `view.js:261` (`CLOSED`) estaban bien. Las de `publishable.js` se corrieron con el 714 y se corrigieron arriba:
`done` es `:70-75`, la excepción de quien revisa `:79-80` y `missingReview` `:243`. Se suma `closesWhy` (`:253-254`), que
también comparaba contra un solo dueño.

- **Fix, `holders` guarda todos los hitos con el slug:** se hizo. `readHead` acumula una lista por slug
  (`engine/cli/tasks-publish.js`), en el orden de `ls-tree` y con `''` para un hito compartido que nadie reclamó, como
  antes.
- **Fix, una entrada nueva con el slug en el hito de otra persona no es propia, aunque esté en el propio:** se hizo, en
  `done` (`engine/planning/publishable.js`), con `othersHolding`: es propia sólo si nadie más que yo tiene un hito con
  ese slug, o si nadie lo tiene. El orden de las rutas dejó de contar.
- **Fix, el motivo lo da `closesWhy`:** se hizo, con el mismo texto del 714. Nombra a cada otra persona una vez, y al
  hito compartido sin reclamar si también está: «restar está en un hito de beto y en un hito compartido que nadie
  reclamó: …».
- **La otra forma, sólo avisar en `check`:** se decidió que no, en «Decisión»: deja la tarea de la otra persona cerrada.
- **Tradeoff, ninguna de las dos publica su cierre hasta que una renombre:** es lo que pasa ahora, medido en el banco
  desde los dos lados. El motivo dice cómo salir.
- **Tradeoff, `missingReview` y la excepción de quien revisa:** se hizo. Los dos piden ahora `onlyHolder`: que el
  `owner` de la entrada tenga un hito con el slug y nadie más. Así el cierre de quien revisa tampoco cierra la tarea de
  un tercero con el mismo nombre, y `missingReview` no dice que falta una Review que no la habilitaría.
- **Tradeoff, la ventana entre `integrate` y el push de `attempts`:** se decidió no medirla. Decidía cuán seguido pasa la
  carrera, y con el freno el resultado ya no depende de eso: gane quien gane, ninguna entrada cierra la tarea ajena.
- **`check` del lado de quien recibe la entrada:** con el freno no hay entrada ajena que recibir. En el banco, la línea
  «restar está en su hito y en done/restar.md: cerrada, pendiente de archivar» ya no le sale a `ana`, y `claim` le
  funciona. `view.js` (`CLOSED`) no cambió.
- **Lo que el enunciado no preveía:** el orden no era azar sino alfabético, y decidía también contra un hito compartido:
  `global/` va antes que `people/` y `teams/` después, así que la entrada personal con el slug de un hito global salía
  siempre y la de uno de equipo nunca. Ahora frenan las dos. Tres pruebas de `test/cli/tasks-consolidate-shared.test.js`
  se apoyaban en eso para armar el choque que cuidan las defensas de `consolidate`: la `uno` de carla publicada con
  `sync --now` mientras el hito global ana.caja tenía otra `uno`. En `ci-g6-1.txt` salieron rojas —`sync` ya no la
  publica, y en la tercera el `consolidate suyo` de carla se niega con el motivo nuevo—. El estado sigue pudiendo llegar
  por una carrera o un árbol publicado antes, así que las pruebas lo arman empujando la entrada a mano y las defensas
  siguen medidas; su comentario lo dice. Y la excepción de quien revisa aceptaba, en la forma
  vieja, cualquier `owner` que fuera el último por ruta.
- **Quién depende de `holders`:** sólo `publishable.js` lo lee (`done`, `missingReview`, `closesWhy`), y lo arma sólo
  `readHead`. El guard de límites (`hooks/boundary.js`) le pasa a `byHand` un árbol sin `holders`, que cae en el mapa
  vacío de `EMPTY`. Los fixtures que lo armaban con un dueño suelto (`publishable.test.js` y `done-reviewer.test.js`)
  pasan a una lista. Y `tasks-consolidate-shared.test.js`, en «Lo que el enunciado no preveía».

**Probado:** `base-719.txt`, con el motor de `b77a3aad`: la prueba de dos máquinas de `test/cli/tasks-publish.test.js`
en rojo, con la entrada de `beto` publicada («✓ publicado en el árbol de tareas: 244b84ec, 1 ruta(s)»), y la unitaria
de `test/planning/publishable.test.js` en rojo por el motivo («un hito de ana,beto»). Con el árbol,
`green-716-719.txt`: `publishable` 16 de 16, `tasks-publish` 26 de 26, `done-reviewer` 19 de 19 y `publishable-leads` 11
de 11. Mutaciones en una copia verde (`mut-copy-green.txt`), todas restauradas con `diff` vacío: `mut-719-1` (guardar
sólo el último hito) pone roja la de dos máquinas; `mut-719-2` (decidir por el último de la lista) y `mut-719-3` (la
excepción de quien revisa sin mirar a los demás) ponen roja la unitaria; `mut-719-4` (sin quitar repetidos) también;
`mut-719-5` (`onlyHolder` siempre verdadero) sobrevivía en su primera versión (`mut-719-5-v1.txt`), y la prueba sumó
la entrada de quien revisa sobre una tarea que no está en ningún hito. En la primera vuelta (`mut-719-2-v1.txt`) la
unitaria no veía `mut-719-2` —sólo la de dos máquinas—, y sumó el orden inverso de la lista.
`real-719-final.txt`, 19:16 del 2026-12-11, después del último
cambio a código: el guion del caso con `ana` en `m1` y `beto` en `m2`, cada uno con su `CAUCE_OWNER` y `CAUCE_RUNNER`,
sobre un `ops.git` bare, con la carrera simulada empujando a mano el hito de `beto`. Con el motor de `b77a3aad`,
`done/restar.md` sale y el `claim` de `ana` da exit 1, «ya está cerrada». Con el nuevo, la entrada de `beto` queda sin
publicar con el motivo que nombra el hito de `ana`, el `claim` de `ana` sale bien, y su propio cierre queda sin publicar
con el motivo que nombra el hito de `beto`. El árbol publicado no tiene `done/restar.md`.

**Revisión independiente, primera pasada:** aprobó con una cosa a corregir y cinco opinables, todos aplicados.
- La excepción de quien revisa no tenía prueba con el slug también en un hito compartido sin reclamar: la mutación que
  ignora ese hito (`mut-719-6`) sobrevivía. Se sumó la aserción, y `mut-719-6.txt` la muestra en rojo.
- Con el choque, el cierre de quien revisa salía con el genérico «es de beto: no se publica desde esta máquina», un
  estado que crea este cambio. Ahora `closesWhy` también lo explica: «cobrar está en el hito de beto y en un hito de
  carla: este cierre la cerraría también ahí. Si son tareas distintas con el mismo nombre, hay que renombrarlas, en su
  hito y en done/, hasta que quede en un solo hito» (texto de la segunda pasada), con «un hito tuyo» si el otro es de quien revisa. En rojo con el código de la primera vuelta
  (`base-719-rev.txt`) y en verde después (`green-719-rev.txt`). Las mutaciones `mut-719-7` a `mut-719-10` (sin la rama
  de quien revisa, sin ordenar el compartido al final, sin «un hito tuyo» y sin exigir que el owner tenga el hito) lo
  ponen rojo, en una copia verde (`mut-copy-green-rev.txt`) restaurada cada vez con `diff` vacío.
- El efecto sobre `sync` con un hito global sin reclamar quedaba cubierto sólo por la unitaria `['ana', '']`. Ahora
  `closeOwnTask` de `tasks-consolidate-shared.test.js` comprueba de punta a punta que el `sync --now` de carla deja
  afuera `done/uno.md` con ese motivo, antes de empujarla a mano. Va ahí y no en `tasks-publish.test.js` porque ese
  archivo está en 499 líneas y ése ya arma el choque. Con el motor de `b77a3aad` las tres pruebas que lo usan dan
  rojo, con «✓ publicado en el árbol de tareas … 1 ruta(s)» (`base-719-rev.txt`).
- El CHANGELOG nombra los otros dos órdenes que ahora frenan: un hito global reclamado por otra persona contra uno
  personal, y uno de equipo reclamado por vos contra el personal de otra persona. El contraste los midió en proceso,
  con `publishable` y `holders` en el orden de las rutas (`global/` < `people/` < `teams/`), sobre el motor de
  `b77a3aad` y el del índice (`ctr-g6/probe-orders.js`, repetido en `probe-orders-719.txt`). Global reclamado por beto
  más el personal de ana, publicando ana: `own` antes y `foreign` ahora. Personal de beto más equipo reclamado por ana,
  publicando ana: `own` antes y `foreign` ahora. El de global sin reclamar corrió de punta a punta, en la prueba de
  arriba. La primera redacción del CHANGELOG decía que en el segundo orden salía la entrada de la otra persona: salía la
  tuya, y se corrigió.
- El encabezado de `publishable.js` dice que `holders` puede traer `''`.

**Revisión independiente, segunda pasada:** nada que impida entregar.
- La salida decía «renombrar una de las dos», falso con tres hitos o más. Ahora dice «renombrarlas, en su hito y en
  done/, hasta que quede en un solo hito». La aserción de tres hitos, beto, carla y dani, se vio roja con el texto
  anterior (`base-719-rev2.txt`, «con tres hitos no son «las dos»») y verde con el nuevo (`green-719-rev2.txt`).
- Anotado sin arreglo: con el choque y la reserva del owner fuera de Review a la vez, el motivo nombra sólo el choque.
  `missingReview` pide `onlyHolder` y da '', así que lo de la reserva se ve recién en el `sync` siguiente, una vez
  resuelto el nombre: dos vueltas en vez de una. Los dos motivos llevan a acciones de personas distintas, y el primero
  ya frena.

**Sin probar:** la carrera con dos `sync --now` reales a la vez, como en el caso: se simuló empujando el hito a mano. Y la
salida de renombrar la tarea de un lado para destrabar el otro, que es la del 714 y no cambió. Los órdenes global
reclamado contra personal y equipo reclamado contra personal se midieron en proceso, sobre `publishable` con `holders`
armado a mano en el orden de las rutas: no pasaron por `readHead` ni de punta a punta.

### Lista de cierre

1. hecho: `base-719.txt`, las dos pruebas nuevas en rojo con el motor de `b77a3aad`, y `real-719-final.txt` con ese
   motor.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: rojas en `base-719.txt` y verdes en `green-716-719.txt`; lo de la revisión, rojo en `base-719-rev.txt` y
   verde en `green-719-rev.txt`.
4. hecho: cinco mutaciones en una copia verde, todas en rojo; la quinta sobrevivía y la prueba sumó un caso. En la
   revisión, `mut-719-6` a `mut-719-10` en otra copia verde, todas en rojo.
5. hecho: reemplaza «el último por ruta» por la lista. La aserción de ausencia (`done/restar.md` no está en el remoto)
   va en la prueba de dos máquinas, roja con `mut-719-1`, y `real-719-final.txt` pone los dos motores lado a lado.
6. hecho: el banco con el CLI y git reales, sin dobles; se midió que la entrada ya no sale y que `claim` dejó de negarse.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió y «Sin probar» lo que no; la repetición final es posterior al último cambio a código.
9. hecho: dos personas en dos máquinas con su `CAUCE_OWNER` y `CAUCE_RUNNER` sobre el mismo remoto, y el cierre probado
   desde los dos lados.
10. hecho: los lectores de `holders`, los fixtures y las tres pruebas de `consolidate`, en «Quién depende de `holders`».
11. hecho: dos pasadas de revisión independiente; la primera halló una mutación que sobrevivía en 719 y cinco
    opinables, aplicados; la segunda, nada que impida entregar y un texto falso con tres hitos, corregido.
12. hecho: los comentarios de `readHead`, del encabezado de `publishable.js`, de `othersHolding`, `onlyHolder`, `done` y
    `closesWhy`,
    y los de las pruebas, uno por uno; los de las pruebas se acortaron porque repetían el del código.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después de la última
    edición. La primera corrida, `ci-g6-1.txt`, salió roja: las tres de `consolidate`, un `beto` en un nombre y
    `tasks-publish.js` en 501 líneas.
14. hecho: este cierre recorre el fix, la otra forma, los tres tradeoffs y lo que el síntoma decía de `check`.
15. hecho: «Probado», lo que el enunciado no preveía y «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
