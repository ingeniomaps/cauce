---
caso: 616
titulo: lo cerrado en el árbol no tiene cómo llegar a ops, ni cerrar su épica
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 616 — No hay consolidación: las entradas de `done/` del árbol no llegan a ops por PR, y ninguna épica se cierra

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es la primera mitad del punto 10 de la fase 1c
(`docs/plans/large-teams.md:632-633`: «sin ella, en el piloto ninguna épica se cierra»; §7, `:318-328`). Hecha a mano,
además, se rompe de una forma que frena a toda la organización (abajo).

## Resumen

§7: «quien lo cerró abre el PR que lleva las entradas de `done/` y el cierre de la épica a ops, lo revisa quien lidera el
alcance, y se mergea con squash». Antes, «quien edita el hito lo archiva». Desde el 568 y el 600, `ops done` en el árbol
no edita el hito ni la épica, así que lo único que cierra una épica cuyas historias se hicieron en el árbol es esa
consolidación. Hoy no hay comando que la arme ni que archive el hito.

Hecha a mano tiene dos trampas que el comando tiene que evitar:

- **La épica en el mismo PR.** Si las entradas llegan a `planning/done/` de ops sin cerrar la épica, `check` en ops da
  error («active sin historias pendientes; debe cerrar»). `planning-drift` lo corre en cada `Stop` y frena, así que
  frena las sesiones de toda la organización, no sólo la de quien consolidó.
- **Una máquina con ops más nuevo que su árbol.** Si una máquina baja el `main` de ops con la entrada y no tiene
  todavía la del árbol, la regla de nombres del 604 lee la tarea del hito como «ya está cerrada en ops y con ese nombre
  nace hecha; renombrala». En otra máquina del dueño es un error sobre algo propio. Publicar el árbol antes que el PR
  achica la ventana, porque basta con integrar, pero no la cierra: los guards no integran (§8, `:480`).

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

1. Se mira qué ofrece `ops tasks`.
2. `ana` toma y cierra `sumar` de su hito personal, y la publica con `--now`.
3. La máquina 2, sin integrar el árbol, copia la entrada a `planning/done/sumar.md` de ops, la commitea y la empuja a
   `main`, como lo dejaría un PR de consolidación mergeado.
4. `beto` corre `ops check` en la máquina 2.

## Síntoma

```
$ ops tasks (sin subcomando)
ops tasks: subcomando desconocido (ninguno); hoy están «init» y «sync»
(exit 2)
$ beto en m2 (ops con la entrada copiada): ops check
✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 1 terminada(s)
⚠ planning/done: sumar declara(n) un carril que convoca revisor y una revisión que no corrió: el carril reduce ceremonia, nunca evidencia
⚠ ana: people/ana/backlog/propio.md — BACKLOG sumar: ya está cerrada en ops (planning/done/sumar.md) y con ese nombre nace hecha; renombrala
(exit 0)
```

Para `beto` es aviso, porque es de `ana`. En la otra máquina de `ana`, que todavía no integró su propia entrada, es
error, y `planning-drift` frenaría ahí cada sesión:

```
$ ana en m2 (su otra máquina, sin integrar el árbol): ops check
⚠ planning/done: sumar declara(n) un carril que convoca revisor y una revisión que no corrió: …
✗ people/ana/backlog/propio.md — BACKLOG sumar: ya está cerrada en ops (planning/done/sumar.md) y con ese nombre nace hecha; renombrala

1 error(es), 1 advertencia(s)
(exit 1)
```

El primer aviso es de los campos de prueba de la sonda, no del defecto.

La épica que queda abierta, en la misma base con `roadmap/epic-001-sumas.md` (`status: active`, historia `sumar`) en
ops y `sumar (epic: 001)` en el hito de `ana`. Con la historia consolidada a mano en el `done/` de ops y la épica sin
cerrar, `check` falla **para todos, no sólo para el dueño**:

```
$ beto: check con la épica activa y sin la historia en ops
✓ planning válido: 1 épica(s), 0 tarea(s) en cola, 0 terminada(s)
(exit 0)
$ beto: check con la historia consolidada y la épica activa
⚠ planning/done: sumar declara(n) un carril que convoca revisor y una revisión que no corrió: …
⚠ ana: people/ana/backlog/propio.md — BACKLOG sumar: ya está cerrada en ops (planning/done/sumar.md) y con ese nombre nace hecha; renombrala
✗ roadmap/epic-001-sumas.md: active sin historias pendientes; debe cerrar

1 error(es), 2 advertencia(s)
(exit 1)
$ carla: idem
… las mismas tres líneas …
1 error(es), 2 advertencia(s)
(exit 1)
```

`planning-drift` corre ese `check` en cada `Stop` (`engine/hooks/run.js:36-58`) y frena una vez por sesión a quien no
lo tiene en verde: a toda la organización, hasta que alguien cierre la épica. La prueba del 600
(`test/planning/tree-writes.test.js:155-176`) mide lo mismo con `ana`.

Y no hay cómo archivar el hito con un comando:

```
$ node engine/cli/ops.js archive template/planning ana.cobros
Sólo se archiva `human-actions`. La evidencia de una tarea ya vive en su propio archivo de `done/`, así que archivar una épica dejó de tener sentido.
exit 2
```

(`engine/cli/archive.js:96-100`)

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/tasks.js:30-32`: `ops tasks` tiene `init` y `sync`.
- `engine/cli/done.js:181` (`const epic = !tree && …`): en el árbol la épica no se toca, por diseño (600).
- `engine/planning/contracts.js:255-259`: `check` exige cerrar la épica cuando todas sus historias están en el `done/`
  de ops. Lee sólo el de ops, porque `engine/cli/validate.js:190-193` le pasa el `done` de `:158`, que es
  `P.readDone(root)`. Es lo correcto, y lo que
  hace que la épica tenga que cerrarse en el mismo PR que lleva la última historia.
- `engine/planning/tree-check.js:210-221` (`reused`): una tarea del árbol cuyo slug está en el `done/` de ops es
  reusada, salvo que el árbol tenga la entrada de quien tiene el hito. Es la regla del 604, y es la que se dispara si
  el PR llega antes que el árbol.

## Fix propuesto

`ops tasks consolidate <ops-root> <hito>`, que corre quien cerró las tareas del hito:

1. **Integra** el árbol y el `main` de ops (590).
2. **Se niega**, nombrando lo que falta, si alguna de estas cosas no se cumple:
   - el hito es propio o está reclamado por quien lo corre;
   - todas sus tareas tienen entrada en `done/` (la unión, también archivada) con `owner` propio, o `reviewer` con
     `owner` propio (601);
   - ninguna de esas entradas está retenida (621) ni fuera de lo publicable.
3. **Archiva el hito y publica.** `backlog/<hito>.md` pasa a `archive/<fecha>/…`, y en el mismo commit
   (`reason: 'now'`) salen las entradas que falten y el hito archivado. Si no sale, se detiene antes de armar la rama.
   Esto achica la segunda trampa, y el paso 6 la cierra. `publishable` ya cuenta el movimiento a `archive/` como la ruta original (`engine/planning/publishable.js:103-106`,
   `:147-151`).
4. **Arma la rama de ops sin tocar el checkout**: `consolidate/<hito>`, cortada de `origin/<main>` con plumbing
   (`commit-tree` sobre el árbol de `origin/<main>` más las entradas), igual que `sync` no toca el checkout (§8, `:477-479`).
   Lleva dos cosas:
   - cada `planning/done/<slug>.md`, con el texto del árbol;
   - el cierre de cada épica cuyas historias quedan todas en el `done/` de ops con este PR, con `CS.closedEpic`.

   El mensaje es `consolidate <hito> (<persona>)`.
5. **No empuja ni abre el PR** (decisión 1). Dice el comando exacto, porque publicar es de la persona (R10): `git push origin
   consolidate/<hito>` y el PR contra `main` de ese mismo remoto. Si la épica tiene historias que todavía no están en
   ops, las nombra con su hito y su dueño, y dice que la cierra quien consolide la última.
   Si otra rama `consolidate/*` del `origin` de ops ya trae historias de la misma épica, lo dice y nombra la rama
   (decisión 2).
6. **La regla de reusado del 604** (`engine/planning/tree-check.js:210-221`) baja a aviso cuando la entrada de ops
   tiene `owner` igual a quien tiene el hito del árbol, con el texto de la decisión 4.

Sin la clave `tasks`, `ops tasks consolidate` se niega diciendo que el modo no está prendido, como `sync`.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| no cierra la épica cuando la última historia llega con este PR | «`check` sobre el árbol de la rama `consolidate/<hito>` sale en verde» |
| cierra la épica con historias todavía fuera de ops | «con una historia en el hito de otra persona, la épica queda `active` y se nombra lo que falta» |
| arma el PR sin publicar antes el árbol | «después del merge, una máquina del dueño que integra el árbol no ve el error de reusado» |
| la regla del 604 vuelve a error con `owner` igual | «una máquina del dueño con ops más nuevo que su árbol ve aviso, no error» |
| toca el checkout de ops | «el `HEAD` y el índice del checkout quedan iguales» |
| acepta un hito con una tarea abierta | «con `restar` sin cerrar, se niega y la nombra» |
| acepta un hito de otra persona | «el hito personal de beto se niega» |
| empuja | «el remoto de ops no tiene la rama `consolidate/<hito>`» |
| la regla baja a aviso también con otro `owner` | la de reusado del 604 con un slug de beto en ops, que sigue en error |
| no avisa de otra rama con la misma épica | «con `consolidate/beto.x` en el origin, la salida la nombra» |

La prueba de verde de la primera fila corre `check` sobre un checkout temporal de esa rama, en el banco.

## Decisiones

1. **Decidido el 2026-11-29: el comando arma la rama y dice el comando, sin empujar ni abrir el PR.** Empujar y abrir
   el PR es publicar, y en ops lo autoriza la persona (R10). Que lo hiciera él sería un canal de publicación nuevo
   sobre ops, que es donde viven las reglas.
2. **Decidido el 2026-11-29: una épica con historias en hitos de varias personas se resuelve con un aviso y la guía,
   no con `check` en el CI de ops.** Dos PR armados a la vez calculan, cada uno sin el otro, que la épica no cierra, y
   mergeados los dos `check` en `main` sale rojo con «debe cerrar». El comando avisa cuando otra rama
   `consolidate/*` del `origin` de ops trae historias de la misma épica (paso 5), y la guía de la fase 5 dice que el
   último en mergear actualiza su rama y vuelve a correrlo. Correr `check` en cada PR cambiaba
   `template/.github/workflows/ci.yml:10-12`, que baja a todas las instancias.
3. **Quién revisa y el squash** son proceso, y van a la guía de la fase 5 (§7, `:323-325`). No se construyen.
4. **Decidido el 2026-11-29: la regla de reusado del 604 baja a aviso cuando la entrada de ops tiene `owner` igual a
   quien tiene el hito del árbol**, con un texto que nombra las dos salidas: «cerrada en ops por ana: integrá el árbol
   (ops tasks sync); si es otra tarea, renombrala». Cierra la segunda trampa en cualquier orden. El error frenaba una
   vez por sesión cada máquina del dueño que bajó el `main` de ops sin haber integrado el árbol, hasta que integrara.
   El reuso propio de un slug, que era lo que protegía, lo sigue mostrando el aviso. Con otro `owner`, o sin él, sigue
   siendo error, como dejó el 604.

Se decidió acá que la entrada llega a ops con el texto del árbol, `owner:` incluido. `check` en ops la acepta así: en la
reproducción, `1 terminada(s)` y ningún error por el campo.

## Tradeoffs

- **Sesenta personas, unos pocos PR por día** (§7, `:324-325`). La revisión es de quien lidera, y el plan lo acepta.
- **Una rama por hito en el remoto de ops**: se borran con el merge, como cualquier rama de PR.
- **El archivado del hito y el PR van por canales distintos**: si el PR se cierra sin mergear, el hito ya está
  archivado en el árbol y sus tareas siguen hechas, porque la unión lee `archive/`. Volver a correr el comando rehace
  la rama.
- **El aviso del 604 con `owner` igual** deja pasar el reuso de un slug propio como aviso: si nadie lo lee, la tarea
  nueva nace hecha. Es el costo decidido (decisión 4), y la prueba del 604 con otro `owner` sigue en error.
- **Retroceso posible**: ninguno fuera del modo de tareas, porque es un subcomando nuevo. La regla del 604 cambia de
  nivel sólo con `owner` igual, y `tree-check.test.js` lo comprueba. Dentro, se lee `archive/`,
  que la unión ya lee (567). Se comprueba con `context` y `check` lado a lado antes y después de archivar.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`. La segunda trampa apareció al simular el merge
desde la otra máquina, sin que esa máquina hubiera integrado el árbol.

## Relacionados

- 600, por qué `done` en el árbol no cierra la épica, y la prueba que muestra el rojo.
- 604, la regla de nombre reusado que dispara la segunda trampa.
- 617, la otra mitad del punto 10: `status: consolidated` y el archivado de las entradas.
- 568, las quitas de `done`.
