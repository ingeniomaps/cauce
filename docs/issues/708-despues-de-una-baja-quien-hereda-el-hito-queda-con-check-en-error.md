---
caso: 708
titulo: después de una baja, quien hereda el hito queda con check en error y no puede consolidarlo
estado: resuelto
prioridad: media
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 708 — Después de una baja, quien hereda el hito queda con `check` en error y no puede consolidarlo

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: aparece cada vez que alguien se va con un hito a medio
cerrar. Es lo habitual en una baja, pero las bajas son pocas. Quien hereda el hito queda con `check` en 1. Eso le hace
salir en 1 a su `done` y no le deja consolidar el hito nunca. La salida que le da el mensaje, renombrar la tarea, la
haría nacer abierta. Hay una salida que funciona, borrar la línea del hito, y no está escrita en ningún lado.

## Resumen

`ops offboard <ops-root> dani --to ana` le pasa a ana el hito personal de dani entero, con la línea de la tarea que dani
ya cerró. La entrada de esa tarea viaja a ops en la rama `consolidate/<lead>/offboard-dani` con `owner: dani`. Hasta el
merge, `check` de ana sólo avisa «cerrada, pendiente de archivar». Después del merge, la tarea está consolidada en ops con
`owner: dani` y figura en un hito que tiene ana. La regla de reusado, que el 616 (decisión 4) bajó a aviso sólo cuando
el `owner` de ops es quien tiene el hito, la lee como otra tarea con el mismo nombre: error «nace hecha; renombrala». Y
`consolidate` rechaza el hito por la misma razón.

Es la misma tarea. La baja la movió, y nada de lo que la regla mira guarda que el hito era de dani.

## Reproducción

Dos máquinas sobre un `ops.git` bare, con el paquete publicado. El guion entero está en el banco del caso
(`/var/tmp/cauce-case-708`, borrado al terminar). Los pasos:

```bash
# m1 y m2: instancia sidecar acme, "tasks": {"repo": ops.git, "branch": "tasks", "closing": "23:59"},
# people.json con ana, beto y dani en pagos; beto lidera pagos y global. ops tasks init en las dos.
# dani, en m1: hito personal con dos tareas, cierra la primera y publica
printf -- '---\norder: 1\n---\n\n## Hito dhito — Hito de dani\n\n- [ ] **dtarea-uno** [lite] — Hace uno. _Aceptación: anda._ (service: api)\n- [ ] **dtarea-dos** [lite] — Hace dos. _Aceptación: anda._ (service: api)\n' \
  > $T1/people/dani/backlog/dhito.md
dani claim $P1 dtarea-uno; dani done $P1 dtarea-uno --fields $F --skip-roots; dani tasks sync $M1 --now
# la baja se declara en ops: people.dani.left = "2026-12-10", commit y push en main; pull en m2
beto tasks sync $M2; beto offboard $M2 dani --to ana
ana tasks sync $M1; ana check $P1                       # antes del merge
git -C $M2 push origin consolidate/beto/offboard-dani
git -C $M2 checkout main && git -C $M2 merge --no-ff consolidate/beto/offboard-dani && git -C $M2 push origin main
beto tasks sync $M2; beto tasks sync $M2 --now
git -C $M1 pull origin main; ana tasks sync $M1
ana check $P1; ana claim $P1 dtarea-dos; ana done $P1 dtarea-dos --fields $F --skip-roots
ana tasks consolidate $M1 dhito
```

`ana`, `beto` y `dani` son `ops` con `CAUCE_OWNER=<persona>@example.com` y su `CAUCE_RUNNER`.

## Síntoma

    $ beto offboard $M2 dani --to ana
    ✓ baja de dani publicada en el árbol de tareas (9e689138): 1 hito(s), 0 entrada(s) de inbox y 0 acción(es) humana(s) pasan a ana; […]
    ✓ rama consolidate/beto/offboard-dani armada sobre origin/main (ea1a704b): 1 entrada(s) de done/ que dani cerró sin consolidar
    exit=0

    == antes del merge: ana check (m1)
    ⚠ people/ana/backlog/dhito.md: dtarea-uno está en su hito y en done/dtarea-uno.md: cerrada, pendiente de archivar
    exit=0

    $ beto tasks sync
    ✓ el árbol de tareas ya estaba al día
      · 1 entrada(s) que ops ya tiene, marcadas status: consolidated y archivadas en archive/2026-12-11/ (dtarea-uno): […]

    == después del merge
    $ ana check $P1
    ✗ people/ana/backlog/dhito.md — BACKLOG dtarea-uno: ya está cerrada en ops (planning/done/dtarea-uno.md) y con ese nombre nace hecha; renombrala
    1 error(es), 1 advertencia(s)
    exit=1
    $ ana done $P1 dtarea-dos
    ✓ ../acme-ops-tasks/done/dtarea-dos.md
    ✓ ../acme-ops-tasks/people/ana/claims/dtarea-dos.md (reclamo soltado)
    ✗ people/ana/backlog/dhito.md — BACKLOG dtarea-uno: ya está cerrada en ops (planning/done/dtarea-uno.md) y con ese nombre nace hecha; renombrala
    exit=1
    $ ana tasks consolidate $M1 dhito
    ops tasks consolidate: no se consolida dhito:
      ✗ dtarea-uno: ops ya tiene planning/done/dtarea-uno.md de dani, que es otra tarea con ese nombre: renombrá la del árbol
    exit=1
    $ beto check $P2
    ⚠ ana: people/ana/backlog/dhito.md — BACKLOG dtarea-uno: ya está cerrada en ops […] nace hecha; renombrala
    exit=0

En ops, `planning/done/dtarea-uno.md` dice `owner: dani`. Quien lidera lo ve como aviso de ana, y ana lo ve como error
propio.

La salida que funciona y nadie nombra es sacar la línea de `dtarea-uno` del hito, sin renombrarla:

    $ ana check (sin la línea de dtarea-uno en el hito)
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 1 terminada(s)
    exit=0
    $ ana tasks consolidate dhito
    ✓ hito dhito archivado en archive/2026-12-11/people/ana/backlog/dhito.md y publicado en el árbol de tareas: 40a21eb1
    ✓ rama consolidate/ana/dhito armada sobre origin/main (f1fc60e5): 1 entrada de done/
    exit=0

La prueba del paquete (`e2e.json`, área `tareas-personas`, caso 619) lo dio igual, con el estado guardado.

## Causa raíz

- `engine/planning/tree-check.js:264-265` → `reused`: una consolidada en ops es la misma tarea sólo si alguno de
  quienes la cerraron en el árbol (`closers`) está entre quienes tienen el hito (`holder`). `holders` (`:194-195`) son
  el dueño de la carpeta y quien reclamó el hito. Después de la baja son ana, y quien la cerró es dani.
- `engine/planning/tree-check.js:225` no baja a aviso, porque `closer` (`dani`) no está en `one.holder`, y `:228-230` da el
  error «nace hecha; renombrala».
- `engine/cli/tasks-consolidate.js:153-155`: en un hito personal `closer` es quien consolida (`me`). Con `there.owner`
  igual a `dani`, la rechaza como «otra tarea con ese nombre».
- `engine/planning/offboard.js:51-53` mueve el hito con el cuerpo intacto. Del frontmatter cambia sólo `owner:`. No deja
  nada que diga de quién era.

La decisión 4 del 616 dice «Con otro `owner`, o sin él, sigue siendo error», y no previó la baja. El 619, que la usa,
comprobó `check` de quien lidera después de la baja (cierre, «611: … `check` de beto sale en 0»), no el de quien recibe.

## Fix propuesto

Que la baja deje constancia de quién tenía el hito, y que la regla la cuente:

1. `planning/offboard.js`, al mover un hito personal, agrega al frontmatter una marca con quien se fue. El nombre está por
   decidir; por ejemplo `from: dani`, o una lista si el hito ya había cambiado de manos.
2. `tree-check.js` → `holders` suma esa marca. Una tarea cerrada por dani en un hito que vino de dani es la misma tarea:
   aviso «cerrada, pendiente de archivar», como la propia.
3. `tasks-consolidate.js:153`: `there.owner` igual a uno de los que tienen el hito, con la marca incluida, no es otra
   tarea. La entrada ya está en ops, así que se salta (`if (there) continue`).
4. El mensaje «renombrala» no se le da a una tarea cerrada que está en el hito de quien la recibió por una baja.

Alternativa: que la baja saque del hito movido las líneas que lleva a ops en su propia rama. Es más simple y pierde
información. Si el PR de la baja no se mergea, ana queda con un hito al que le falta una tarea cerrada. Y el hito
archivado ya no dice que la tuvo.

Es una decisión sobre el formato del hito y baja a las instancias: se pregunta. La recomendación es la marca, porque
mantiene la decisión 4 del 616 para el reuso real de otra persona.

## Tradeoffs

- La marca es un campo nuevo del frontmatter de un hito. `tree-check.js` lee el frontmatter por clave (`:75`) y no
  tiene una lista de claves permitidas, así que no la rechazaría. Esto se leyó y no se corrió. Falta comprobar que
  `consolidate` la conserve al archivar.
- Contar a quien se fue como dueño del hito abre el aviso a cualquier tarea suya con el mismo nombre en ese hito. Sólo
  en ese hito, y sólo de quien se fue: es el alcance que la marca acota.
- Instancias que ya hicieron una baja con 0.125.x no tienen la marca. Quien heredó sigue en error hasta que saque la
  línea a mano. El CHANGELOG lo dice con esa salida.

## Decisión

Decidido el 2026-12-11 por el dueño del producto: la baja deja `from: <persona>` en el frontmatter del hito, y `check` y `consolidate` cuentan a esa persona como dueña anterior. Cambia el formato del hito y baja a las instancias.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1 (área `tareas-personas`, caso 619, camino «otro»): se miró qué
le queda a quien recibe el hito después de la baja y de su consolidación.

## Relacionados

- 619: `ops offboard`, que mueve el hito.
- 616: la decisión 4, reusado con el mismo `owner` en aviso y con otro en error.
- 604: la regla de reusado.
- 707: otro rechazo de `consolidate`, sobre un hito que nunca se publicó. Es un defecto distinto.

## Cierre

- **Fix 1, la baja deja la marca:** se hizo como decidió el dueño del producto. `planning/offboard.js` → `handOver`
  agrega `from: <persona>` al frontmatter del hito personal que pasa, además de cambiar `owner`. Si el hito ya traía
  `from` de una baja anterior, suma a quien se fue (`from: dani, ana`) sin repetirlo; sin frontmatter, lo crea. El
  cuerpo no se toca. Se lee con `BK.previousOwners` (`engine/planning/backlog.js`), y `readBacklog` lo lleva en cada
  hito como `from`.
- **Fix 2, `tree-check.js` → `holders` suma la marca:** se hizo. Una tarea cerrada por quien está en `from` es la
  misma: aviso «cerrada, pendiente de archivar».
- **Fix 3, `consolidate` no la toma por otra tarea:** se hizo, y un poco más ancho que lo propuesto. En un hito
  personal, una entrada de alguien de `from` cuenta como de un dueño anterior, igual que en un hito compartido
  (decisión del 2026-11-29): si ops ya la tiene a su nombre se saltea, y si todavía no —el PR de la baja sin mergear—
  se lleva con su `owner`. Sin eso, quien recibe el hito antes del merge seguía con «es de dani, y se consolida sólo lo
  propio», y si el PR de la baja no se mergeaba no lo consolidaba nadie, que es lo que la alternativa del caso temía.
- **Fix 4, el «renombrala» no se le da a quien recibió el hito:** sale de 2 y 3; probado en el banco y en la prueba.
- **Alternativa, sacar del hito las líneas que la baja lleva a ops:** descartada por la decisión.
- **Tradeoff, el campo nuevo y `tree-check.js`:** se comprobó corriendo. `check` no rechaza `from` (las pruebas y el
  banco salen en 0), y `consolidate` lo conserva al archivar: copia el hito entero, y el archivado en el banco dice
  `from: dani` (`ctr-708-arch/bench-708-idx-arch.txt`: el banco del contraste con el motor final y un paso que muestra
  el frontmatter archivado en el remoto).
- **Tradeoff, contar a quien se fue abre el aviso sólo en ese hito:** se mantuvo. El reuso del nombre por otra persona
  sigue en error: en el banco, un hito de beto sin `from` con `dtarea-uno` da «ya está cerrada en ops … renombrala»,
  exit 1, y la prueba de `tree-check` lo comprueba con `from: carla`.
- **Tradeoff, las instancias que ya hicieron una baja con 0.125.x:** el CHANGELOG y la guía lo dicen, con una salida
  mejor que la del caso: agregar `from: <persona>` al hito a mano, que su dueño publica como cualquier edición propia.

Lo que el enunciado no preveía:

- **La excepción de la baja en `publishable`** comparaba el hito movido con el original sin `owner`, así que con
  `from` la baja no salía: «no sale people/beto/backlog/propio.md: es de beto». Ahora acepta también el texto exacto de
  `handOver`. A propósito no se sumó `from` a los campos libres: así quien lidera no puede escribir otro dueño anterior
  que el que se fue, y la prueba nueva de `publishable-leads` lo fija (`from: carla` y `from: carla, ana` son `foreign`).
- **La guía (`template/planning/delivery/tasks.md`)** cambió en el mismo cambio: la baja nombra `from`, y un párrafo dice
  qué hacen `check` y `consolidate` con él y la salida para una baja anterior.
- **Lectores del frontmatter del hito que no cambian:** `view` y `context` (no miran `from`), `sync` y `publishable` en
  lo propio (el `holders` de `tasks-publish.js` es tarea → carpeta del hito, que después de la baja es de quien lo
  recibió), y el molde `template/planning/backlog/README.md`, que es la cola de ops y no el árbol.
- **Sin cambiar:** `docs/plans/large-teams.md:816` describe la baja «con `owner` nuevo»; es el plan con fecha y no se
  reescribe.

**Revisión independiente** (2026-12-11): no encontró nada que impida entregar. Dejó cinco opinables, y con cada uno:

1. **`holders` de `check` sumaba `from` en cualquier alcance**, y `consolidate` sólo en un hito personal: se hizo. Ahora
   `tree-check.js` → `holders` lo cuenta sólo si el alcance es de una persona, y un `from` en un hito de equipo no apaga
   el error de reuso (prueba «el from de un hito compartido no cuenta como dueña anterior»).
2. **`handOver` reconocía el frontmatter con `^---\n` y `core/frontmatter.js` con `^---\s*\n`**: se hizo. Usa la
   misma apertura, y un hito que empieza con `--- ` ya no gana un segundo frontmatter ni pierde `order` y `line` (caso
   nuevo en `offboard-plan.test.js`).
3. **La guía decía que lo cerrado se cuenta «como de quien lo recibió»**, y el código lo cuenta como de una dueña
   anterior: la entrada conserva el `owner` de quien se fue. Se corrigió en `template/planning/delivery/tasks.md`, y se
   reflujó el párrafo de la baja, que tenía dos líneas de más de 120.
4. **`check` no avisaba un `from` mal escrito**, y la guía invita a escribirlo a mano: un nombre equivocado apaga el
   error de reuso y el freno de `consolidate`. Se hizo. `check` avisa cada nombre de `from` de un hito personal que no
   tiene `left` en `people.json`, como aviso de su dueña (prueba «check avisa un from que no es una persona con left en
   el registro»). El CHANGELOG lo dice.
5. **`elsewhere` no corre en el camino personal con `from`**: en un hito compartido, `consolidate` se niega si el slug de
   una entrada de otra persona vive además en otro hito, y en el personal con `from` no lo mira. Se dejó así, porque
   `check` ya avisa la tarea repetida en la cola a las dos personas.

**Segunda pasada** (2026-12-11), sobre esos ajustes: nada que impida entregar. Anotó un aviso pasajero, que se deja así:
quien recibe el hito sin haber integrado el `main` de ops que trae el `left` de quien se fue ve el aviso de `from` hasta
actualizar, y se va solo con esa actualización.

Probado:

- **Línea de base** (`base-708.txt` del scratchpad), con el motor de `9c4b787e` en `/var/tmp/cauce-build-708/`, tres
  máquinas sobre un `ops.git` bare: dani en m1, beto (lidera pagos) en m2, ana en m3. Después del merge de
  `consolidate/beto/offboard-dani`: `ana check` da «✗ people/ana/backlog/dhito.md — BACKLOG dtarea-uno: ya está
  cerrada en ops (planning/done/dtarea-uno.md) y con ese nombre nace hecha; renombrala», exit 1; `ana done dtarea-dos`,
  exit 1; `ana tasks consolidate dhito`, «✗ dtarea-uno: ops ya tiene planning/done/dtarea-uno.md de dani, que es otra
  tarea con ese nombre», exit 1; `beto check`, el aviso de ana con «renombrala».
- **Después** (`real-708.txt`), el mismo guion con el motor de este árbol, repetido después del último cambio al
  código: el hito movido dice `from: dani`; `ana check` antes y después del merge da «⚠ … dtarea-uno está en su hito y
  en done/dtarea-uno.md: cerrada, pendiente de archivar», exit 0; `ana done dtarea-dos`, exit 0; `ana tasks
  consolidate dhito`, «✓ rama consolidate/ana/dhito armada …: 1 entrada de done/», exit 0; `beto check` ya no tiene el
  aviso de ana. Antes del merge, con `dtarea-dos` abierta, `consolidate` dice sólo «1 tarea sin cerrar» y ya no «es de
  dani». El reuso por otra persona sigue en error.
- **Rojo y verde:** con el motor anterior dan rojo las cinco pruebas nuevas o cambiadas —«después del merge…» y «antes
  del merge…» de `test/cli/offboard.test.js`, las dos de `test/planning/offboard-plan.test.js`, la de `from` de
  `test/planning/tree-check.test.js`— y la de `publishable-leads`; verdes con el nuevo.
- **Mutaciones**, en una copia verde, restauradas con respaldo y `diff` (`mut-708-1.txt` a `mut-708-7.txt`), todas en
  rojo: `holders` sin `from`; `consolidate` sin `from` en `closer`; `consolidate` rechazando siempre la entrada ajena
  (sobrevivía sólo con la prueba de después del merge y sumó la de antes); `offboard` sin `handOver`; `publishable` sin
  `handedOver`; `publishable` con `from` entre los campos libres (sobrevivía y sumó la prueba de `publishable-leads`); y
  `from` leído sin partir por comas.
- **Los ajustes de la revisión:** sus tres pruebas dan rojo con el motor de antes de los ajustes (el índice stageado,
  `red-revision.txt`) y verde con el nuevo. Sus cuatro mutaciones (`mut-708-8.txt` a `mut-708-11.txt`) dan rojo:
  - `holders` con `from` en cualquier alcance.
  - `handOver` con la apertura `^---\n`.
  - Sin el aviso de `from`.
  - El aviso tomando a cualquier persona del registro y no sólo a quien tiene `left`.
- **El banco del 708, repetido con el motor final** (`real-708-final.txt`): la misma salida que `real-708.txt`, salvo
  los hashes, y sin el aviso nuevo, porque dani tiene `left`.

**Sin probar:** una cadena de dos bajas sobre el mismo hito corrida en el banco; la suma `from: dani, ana` está probada
en el plan (`offboard-plan.test.js`) y su lectura en `tree-check.test.js` (`from: carla, beto`), no de punta a punta.

### Lista de cierre

1. hecho: `base-708.txt`, el guion de tres máquinas con el motor de `9c4b787e`, con el rojo de las pruebas nuevas al
   final: trae cinco rojas; la sexta, la de `publishable-leads`, se vio aparte sobre HEAD.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: seis pruebas rojas con el motor anterior y verdes con el nuevo.
4. hecho: once mutaciones en una copia verde, todas en rojo (siete antes de la revisión y cuatro de sus ajustes); dos
   sobrevivían y sumaron su prueba.
5. hecho: quita el error de reuso para lo que cerró quien estaba en `from`; las aserciones de ausencia
   (`doesNotMatch(/renombrala|nace hecha/)`) vistas en rojo, y las salidas del banco de antes y después lado a lado.
6. hecho: el banco con el CLI y git reales, tres máquinas y un remoto bare, sin dobles; se midió que el error se fue.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió, repetido después del último cambio al código, y «Sin probar» lo que no.
9. hecho: tres personas en tres máquinas con `CAUCE_OWNER` y `CAUCE_RUNNER` propios, y dos ramas en ops (la de la baja
   y la de quien recibe).
10. hecho: `publishable` (la excepción de la baja, que se arregló), la guía, `view`, `context`, `sync`, el molde de la
    cola y el plan, cada uno corregido o declarado arriba.
11. hecho: dos pasadas de revisión independiente; la primera, nada que impida entregar en 707 y 714 y cuatro ajustes
    en 708, aplicados; la segunda, nada que impida entregar sobre esos ajustes.
12. hecho: los comentarios de `handOver` (también el de la apertura), `previousOwners`, `holders`, el aviso de `from`,
    `closer`, `handedOver`, `without` y las pruebas,
    uno por uno.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después del último
    cambio.
14. hecho: este cierre recorre los cuatro puntos del fix, la alternativa y los tres tradeoffs.
15. hecho: lo corrido, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
