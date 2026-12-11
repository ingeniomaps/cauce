---
caso: 708
titulo: después de una baja, quien hereda el hito queda con check en error y no puede consolidarlo
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 708 — Después de una baja, quien hereda el hito queda con `check` en error y no puede consolidarlo

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: aparece cada vez que alguien se va con un hito a medio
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
