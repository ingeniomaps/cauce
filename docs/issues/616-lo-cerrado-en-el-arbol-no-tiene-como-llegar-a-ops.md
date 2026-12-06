---
caso: 616
titulo: lo cerrado en el árbol no tiene cómo llegar a ops, ni cerrar su épica
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 616 — No hay consolidación: las entradas de `done/` del árbol no llegan a ops por PR, y ninguna épica se cierra

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la primera mitad del punto 10 de la fase 1c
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

## Cierre

Se construyó `ops tasks consolidate <ops-root> <hito>` con las decisiones 1, 2 y 4, y con una decisión nueva que tomó la
persona durante la revisión 1 (abajo). Es motor puro, sin modelo: integra, juzga lo del hito contra la unión de
`done/` y contra el `main` de ops recién traído, archiva y publica en el árbol, y arma la rama de ops con plumbing, sin
tocar el checkout ni empujar. Se cerró después del contraste del cierre (`contraste-616.md`), de aplicar sus trece
correcciones y de `npm run ci` sobre el código final (`616-npm-ci.txt`).

- `engine/cli/tasks-consolidate.js`, nuevo, 425 líneas. `consolidate` (`:401-423`) valida el uso y la clave; `run`
  (`:347-399`) es el recorrido; `locate` (`:55-106`) encuentra el hito vivo o archivado y dice de quién es; `entries`
  (`:135-184`) juzga cada tarea; `archiveAndPublish` (`:199-237`) mueve y publica como un todo; `published`
  (`:241-251`) toma el texto de `HEAD` del árbol; `epicsOf` (`:254-275`) separa las épicas que cierra de las que quedan
  abiertas; `commitOnto` y `moveBranch` (`:278-319`) arman la rama; `others` (`:322-345`) busca otras ramas con la
  misma épica.
- `engine/cli/tasks.js:32`: despacha `consolidate`, y el mensaje de subcomando desconocido nombra los tres.
  `engine/cli/ops.js:186`: la línea de uso.
- `engine/planning/tree-check.js:196-206`: la decisión 4. El mapa `consolidated` (`:217`) guarda la entrada entera y no
  sólo su ruta, para leer su `owner`.
- Pruebas: `test/cli/tasks-consolidate.test.js` (16) y `test/cli/tasks-consolidate-shared.test.js` (7), sobre el banco
  nuevo `test/support/consolidate-bench.js`; una más en `test/planning/tree-check.test.js:327-339`.
  `test/support/english-words.txt` suma `closer` y `plural`, y `test/tools/coverage-baseline.json` el piso de
  `tasks-consolidate.js` (86/64/92; mide 94,12/70,00/98,72 en la cadena de ci).

Contra el caso:

- **Prioridad**, alta: no se movió. Es la primera mitad del punto 10 de la 1c, y esa mitad queda hecha; la otra,
  `status: consolidated` escrito por cada dueño, es del 617. El plan lo dice así desde este cierre.
- **Resumen**, sus dos trampas:
  - *La épica en el mismo PR*: hecho. La rama lleva el cierre de la épica que completa, y `check` sobre la rama sale en
    verde para ana, beto y carla (sonda del cierre, abajo).
  - *Una máquina con ops más nuevo que su árbol*: hecho, por la decisión 4. Después del merge, ana en m2 sin integrar
    ve dos avisos «cerrada en ops por ana: integrá el árbol (ops tasks sync); si es otra tarea, renombrala» con exit
    0, y después de `ops tasks sync`, ninguno. Además el árbol se publica antes de armar la rama, que achica la ventana.
- **Reproducción y Síntoma**: se repitieron sin modelo con `616-repro.js`, con el motor de `a4a50c46`, en sidecar y
  embebido (`616-baseline-sidecar.txt` y `616-baseline-embedded.txt`, 18:27). Dan lo del caso: `ops tasks consolidate`
  es «subcomando desconocido» (exit 2); con la consolidación a mano, beto y carla ven «✗ roadmap/epic-001-sumas.md:
  active sin historias pendientes; debe cerrar» (exit 1), y ana en su otra máquina ve además dos «ya está cerrada en ops
  … nace hecha» (3 errores, exit 1). Con el código final (`616-close-probe-sidecar.txt` y
  `616-close-probe-embedded.txt`, 00:50):

```
                          a4a50c46                              final
ops tasks consolidate     subcomando desconocido (exit 2)       archiva, publica y arma la rama (exit 0)
check sobre la rama       (no hay rama; a mano: ✗ debe cerrar)  ✓ para ana, beto y carla (exit 0)
ana en m2, sin integrar   ✗ … nace hecha; renombrala (exit 1)   ⚠ cerrada en ops por ana: integrá … (exit 0)
ana en m2, tras sync      sin «nace hecha»; ✗ debe cerrar (1)   sin avisos de reusado (exit 0)
checkout de ops           —                                     igual (HEAD e índice)
origin de ops             —                                     sin la rama consolidate/ana/cobros
```

  Las dos salidas del cierre son iguales a las de la construcción (`616-after-*.txt`) salvo los SHA y las rutas del
  banco. La fila «tras sync» de `a4a50c46` la corrió el contraste (`contraste-616-head-after-sync.txt`): al integrar,
  «nace hecha» se va, porque el 604 ya exceptuaba la entrada de quien tiene el hito, y queda el rojo de la épica que la
  consolidación a mano no cerró. La línea de base no llegaba a ese paso.
- **Causa raíz**: las citas, abiertas en el código de hoy. `tasks.js:30-32` es `:30-35`; `done.js:181` es `:184`;
  `contracts.js:255-259`, `validate.js:158` y `:190-193`, `archive.js:96-100`, `publishable.js:103-106` y `:147-151`
  coinciden; el `reused` de `tree-check.js:210-221` es `:224-225`, y el error que dispara, `:203-206`.
- **Fix propuesto**, paso por paso:
  1. *Integra*: hecho, con `S.integrate` (`:350-356`). Se niega sin red, ocupado, sin origin o sin el `main` de ops;
     esas negativas no tienen prueba ni sonda («Sin probar»).
  2. *Se niega*: hecho, con todo lo que falta junto (`:366`). En un hito personal, la entrada tiene que ser de quien lo
     corre; en uno compartido, se hizo distinto, por la decisión nueva (abajo). Lo retenido (621) se niega en
     `:178-179`. Lo que no es publicable lo frena `publishOwn` en el paso 3, y el disco vuelve. La entrada con
     `reviewer` (601) pasa porque su `owner` es el de quien tiene el hito; no tiene prueba propia («Sin probar»).
  3. *Archiva y publica*: hecho. `archive/<fecha>/<ruta>` y las entradas pendientes salen en un `publishOwn` atómico con
     `reason: 'now'`; si no sale, o si tira, el disco vuelve, se podan las carpetas vacías que creó el archivado y no se
     arma la rama. Un hito compartido suelta además su `claims/<hito>.md` en el mismo commit (decisión del constructor:
     un reclamo sobre un hito archivado no retiene nada).
  4. *Arma la rama sin tocar el checkout*: hecho distinto en el nombre. Es `consolidate/<persona>/<hito>`, no
     `consolidate/<hito>`: el id de un hito personal se repite entre personas, y con el nombre corto la segunda rama
     chocaba y el aviso mandaba a borrar el PR de la otra (revisión 1). Lleva las entradas con el texto publicado
     (`owner:` incluido) y `CS.closedEpic` de cada épica que completa. El mensaje es el del caso,
     `consolidate <hito> (<persona>)`. El índice es aparte y por proceso (`cauce-consolidate-<pid>.index`), respeta
     `commit.gpgsign`, y el ref se mueve con compare-and-swap.
  5. *No empuja ni abre el PR*: hecho. Imprime «No se empujó nada a ops: publicar ahí es tuyo (R10)», el `git -C …
     push origin consolidate/<persona>/<hito>` y el remoto. Nombra la épica abierta con lo que le falta, su hito y su
     dueño, y la otra `consolidate/*` de origin que trae historias de la misma épica.
  6. *La regla del 604 baja a aviso con `owner` igual*: hecho (`tree-check.js:196-206`), con el texto de la decisión 4.
  - *«Sin la clave, se niega como `sync`»*: hecho distinto. Se niega con el mismo texto de `sync` pero con exit 2, que
    es el de un subcomando que no aplica y el que `consolidate` ya daba en `a4a50c46`; `sync` sale con 1. Lado a lado
    con `a4a50c46` (`616-keyless.txt`): `check` 0, `context` 0 y `sync` 1 iguales, `consolidate` 2 en los dos con otro
    texto, y `tasks` 2 con la lista nueva.
- **Pruebas y mutaciones declaradas**: las diez filas tienen su prueba y su mutación, M1 a M10, rojas
  (`616-mutations.txt`). El nombre de dos pruebas cambió con el código: «con `restar` sin cerrar» es «con contar sin
  cerrar», y «con `consolidate/beto.x` en el origin» es «con consolidate/beto/pagos en el origin». La de la primera fila
  corre `check` sobre un worktree de la rama, en el banco.
- **Decisión 1**: se construyó tal cual. **Decisión 2**: el aviso y la guía; la guía está en la fase 5 del plan desde
  este cierre. **Decisión 3**: no se construye, va a la guía de la fase 5, también desde este cierre. **Decisión 4**: se
  construyó tal cual; con otro `owner` sigue el error del 604 (prueba de `tree-check`, y M9).
- **Decisión del 2026-11-29, en la revisión 1: el hito compartido que cambió de manos.** En uno compartido, quien lo
  tiene lleva todas las entradas de sus tareas, también las de quien lo tuvo antes, cada una con su `owner`. Sin eso,
  un hito que pasó de beto a ana con `release` y `claim` no lo consolidaba nadie. Está en el plan, §14, desde este
  cierre.
- **La entrada llega a ops con el texto del árbol**: se comprobó otra vez sobre la rama: `check` da «2 terminada(s)» y
  ningún error por los campos.
- **Tradeoff 1**, unos pocos PR por día: no aplica construir nada; la revisión la hace quien lidera, en la guía.
- **Tradeoff 2**, una rama por hito: se hizo, con la persona en el nombre. Se borran con el merge como cualquier rama.
- **Tradeoff 3**, el archivado y el PR van por canales distintos: se comprobó. Volver a correrlo encuentra el hito en
  `archive/`, no vuelve a publicar y deja la rama si está igual («ya estaba armada así», en la sonda del cierre), o la
  rehace si todos sus commits son de `consolidate` (prueba «volver a correrlo rehace la rama y no vuelve a archivar»).
- **Tradeoff 4**, el aviso del 604 deja pasar el reuso propio: es el costo decidido. Además, en el publish la regla
  `unique` retiene la ruta aunque sea aviso (`tree-check.js:292`), igual que antes del diff.
- **Tradeoff 5**, el retroceso: se comprobó. Fuera del modo de tareas, lo de la sonda sin la clave. Dentro, `context` y
  `check` lado a lado antes y después de archivar, sidecar y embebido (`616-close-sidebyside-*.txt`, 00:52): `context`
  de ana y de beto, idéntico; `check`, igual salvo que se van los dos avisos «cerrada, pendiente de archivar», que es lo
  que archivar busca. Y el retroceso de las suites de 568, 589, 593, 598, 600, 604, 609, 620 y 621 y sus vecinas:
  262 de 262 (`616-regression.txt`, 00:33).
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 600 y su prueba (`tree-writes.test.js:155-176`) siguen verdes en el retroceso; el 604 cambia de
  nivel sólo con `owner` igual; el 617 recibe la entrada con su `owner` y la lectura de `archive/`, y una entrada que
  ops ya tiene con `owner` propio se saltea, así que lo que el 617 marque no vuelve a viajar; el 568 no se tocó.

Lo que el enunciado no preveía:

- **La instancia en una subcarpeta del repositorio de ops** (revisión 1). Con `-C` en una subcarpeta, git leía los
  pathspecs de `ls-tree` y `diff` relativos a ella: la rama salía sin cerrar la épica, con el rojo «debe cerrar», y no
  avisaba de otras ramas. Ahora `ls-tree --full-tree` (`:112`) y `:(top)` en el `diff`. Prueba «con la instancia en una
  subcarpeta del repositorio de ops, la rama cierra la épica», con R1 y R1b; R1b sobrevivió la primera vuelta y la
  prueba sumó la otra rama.
- **La rama por persona** (revisión 1), arriba en el paso 4. Prueba «dos hitos personales con el mismo id arman ramas
  distintas…», con R2.
- **El handover, con D1 y D2** (revisiones 1 y 2). La decisión nueva abrió un hueco: `done/` del árbol es plano, y en
  un hito global quien lo tenía llevaba la entrada de otra tarea con el mismo slug, de carla
  (`616-rv2-slug-collision-global.txt`). Lo cierran dos defensas que no se tapan: D1, la entrada ajena tiene que ser de
  alguien que tuvo el hito según el historial publicado de `claims/<id>.md` (`holdersOf`, `:43-50`); y D2, el slug no
  puede estar en otro hito vivo del árbol (`DP.treeTasks`). Tres pruebas, una que pide las dos y una para cada una,
  con Q1, Q2 y Q6. D2 no afirma «es otra tarea» y propone renombrar el duplicado con la forma de R25 (revisión 3).
- **La autoría del archivado sale del último `claims` publicado** (revisión 2). Antes salía del sujeto `publish
  <persona>:` del commit, que se rompía sin salida si el archivado viajaba en un commit de `claim` de otro hito. Prueba
  «el archivado publicado con el commit de otro reclamo lo consolida quien tenía el hito», con Q3 y R7.
- **Quien creó el hito** (revisión 3). Sin ningún `claims` publicado, el único que pudo archivarlo es quien lo creó, el
  prefijo `<persona>.` del id: lo consolida esa persona, y a otra se le dice quién. Sin prefijo, «Pedíselo a quien
  lidera <alcance>». La salida anterior, «devolvé y reclamá», dejaba un reclamo publicado sobre un hito archivado si la
  seguía otra persona (`616-rv3-exit-path-other.txt`), y ya no está en el código. Pruebas «archivado sin reclamo: lo
  consolida quien lo creó…» y «…ni prefijo: se le pide a quien lidera el alcance», con Q4 y Q5.
- **La vuelta atrás con poda** (revisión 1). La prueba de la publicación rechazada (un `pre-receive` que se niega)
  encontró que `archive/` quedaba vacío. Ahora `prune` (`:191-195`) borra carpetas vacías hasta la raíz del árbol, sin
  incluirla; la revisión 2 leyó que no puede borrar contenido ni nada fuera del árbol. Prueba «si la publicación falla,
  el hito vuelve a su lugar…», con R6.
- **El índice por pid** (revisión 1): dos `consolidate` en el mismo checkout se pisaban el índice temporal. Prueba «el
  índice temporal no pisa el de otro consolidate», con R5.
- **El exit 2 sin la clave**, en lugar del 1 que decía el caso con «como `sync`»: arriba.
- **Una entrada que ops ya tiene con otro `owner` frena** (decisión del constructor): es otra tarea con el mismo
  nombre, y la negativa manda a renombrar la del árbol. No tiene prueba; la corrió el contraste sobre el código final
  (`contraste-616-uncovered-ops-other-owner.txt`), con exit 1 y ese texto.

Anotado, sin arreglar. Ninguno impide entregar.

- **Negativas tardías.** `moveBranch` (la rama en un worktree, commits ajenos en la rama) y `commitOnto` se niegan
  después de archivar y publicar. Se recupera al volver a correrlo, que toma el camino del hito archivado (revisión 1).
- **Un commit propio con el mismo sujeto** que el del comando, por ejemplo un `--amend` que lo conserva, se descarta al
  rehacer la rama; queda en el reflog (revisión 1).
- **El `holder` ancho del 604.** Incluye a quien creó el hito además de quien lo reclamó, así que el aviso también baja
  con el `owner` de quien lo creó. Ya era así en el 604 (revisión 1).
- **`TODAY()` es UTC**: en las sondas, el archivado salió `2026-11-30` el 2026-11-29 local. Es previo (revisión 1).
- **D1 con un id de hito reusado**: quien tuvo el viejo cuenta como alguien que tuvo el nuevo; lo frena sólo D2 si su
  tarea sigue viva en otro hito (revisión 3).
- **Un reclamo vivo sobre un hito archivado a mano**: `consolidate` suelta el reclamo sólo cuando archiva él. Es previo
  (revisión 3).
- **Quien creó el hito puede archivarlo sin reclamarlo**, y después consolidarlo. Viene de `publishable` (revisión 2).
- **Ids que el comando no puede consolidar** (revisión 4): sin prefijo, o con un prefijo que no es una persona del
  registro, la negativa no tiene salida real. Ninguno se arma por el camino de Cauce, porque `publishable` exige el
  prefijo de la persona; sólo aparecen escritos a mano.
- **`ops claim` publica el reclamo de un hito archivado en origin** si en disco está vivo. Es de `claim` y previo, y la
  negativa ya no lleva ahí (revisión 4).
- **Dos razones repetidas en la prueba, opinables** (contraste del cierre). `tasks-consolidate-shared.test.js:113-114`
  repite el porqué de `tasks-consolidate.js:41-42` (contenido y no el sujeto del commit), y suma el caso concreto, el
  sujeto `claim …`; `:47` repite la cabecera del mismo archivo, `:3-4`, con la decisión del 2026-11-29. No impiden
  entregar, y la puerta de comentarios pasó.

Lo corrido (scratchpad de la sesión, archivos `616-*` y `contraste-616-*`). El último cambio al código es de las
00:22:37 (`tasks-consolidate.js`); el último a las pruebas, de las 00:59:30, sólo un comentario de
`tasks-consolidate-shared.test.js:68`, que decía «el archivado lo publicó ana», la razón de antes de la revisión 2.

- **La línea de base** con el motor de `a4a50c46`, a las 18:27, y el plan con las citas contrastadas a las 18:29
  (`616-plan.md`), antes del primer cambio al código (18:34).
- **El rojo**: contra `a4a50c46`, las 11 de consolidate (`616-red-head.txt`, 18:31) y la de `tree-check` con exit 1; la
  de la entrada de otra persona se escribió después y su rojo es M13. Las de cada ronda, rojas contra la anterior:
  `616-r1-red.txt` (23:07), `616-r2-red.txt` (23:52) y `616-r3-red.txt` (00:22). La de «sin prefijo» se escribió
  después del arreglo y su rojo es Q4. El exit 1 de la de `tree-check` lo dice sólo el informe del constructor; el
  contraste rehízo el rojo con el motor de `a4a50c46` y las pruebas nuevas: las 24 (las 23 de consolidate y la de
  `tree-check`) en rojo, y las 19 de antes en verde (`contraste-616-red-head.txt`).
- **Las mutaciones**, 29, todas rojas en copias de `ops copy` en verde antes de mutar: 14 sobre la primera versión
  (`616-mutations.txt`, 18:53), 22 sobre la de la revisión 1 (`616-mutations-r1.txt`, 23:35), 27 sobre la de la 2
  (`616-mutations-r2.txt`, 00:12) y las 9 que toca la revisión 3 sobre el código final (`616-mutations-r3.txt`, 00:32;
  la de R7 se re-corrió porque su ancla había cambiado). Las otras 20 corrieron por última vez sobre la versión de la
  revisión 2, y la 3 no tocó su código. Al cerrar, M1 (no cierra la épica: 4 rojas) y M4 (el 604 vuelve a error: 3
  rojas) sobre el código final, en una copia ya borrada; el 43 de 43 en verde después de restaurar está al final de
  `616-close-mutations.txt` (00:48-00:50), y el de antes de mutar no se guardó. El contraste repitió M5, R2, R6 y M8,
  cuatro de las 20, sobre el código final, en una copia 43 de 43 en verde antes de mutar
  (`contraste-616-copy-green.txt`): las cuatro rojas, R2 con 11 (`contraste-616-mutations.txt`).
- **Las sondas sin modelo**, en bancos de `/var/tmp` que se borran solos: las de las cuatro revisiones
  (`616-rv-*.txt`, `616-rv2-*.txt`, `616-rv3-*.txt` y `616-rv4-*.txt`); y al cerrar, sobre el código final, la
  principal en sidecar y embebido (00:50) y `context` y `check` antes y después de archivar (00:52). El contraste
  repitió, sobre el código final, `slug-collision-global` y `exit-path-other` (iguales a `616-rv4-*` salvo SHA y
  rutas), la sonda sin la clave (igual a `616-keyless.txt`), y corrió cuatro caminos sin prueba: el hito de otra
  persona, un hito que no existe, ops con la entrada de otro `owner` y consolidar sin `sync --now` antes, que publica
  lo que falta y arma la rama (`contraste-616-uncovered-*.txt`).
- **Cuatro revisiones independientes** de subagentes que no construyeron: la 1 (19:06), la 2 (23:47) y la 3 (00:21)
  aprobaron con correcciones, con un bloqueante o más cada una; la 4 (00:45:41), sobre el código final, aprobó sin nada
  que impida entregar.
- **El retroceso**, 262 de 262 (`616-regression.txt`, 00:33), y las pruebas del caso, `tree-check` e `issues` en el
  contraste, 54 de 54 (`contraste-616-tests.txt`).
- **La cadena de `npm run ci` a mano**, sin `npm`, con todo stageado: `check`, `automation`, `integration`, `dead-code`
  y `coverage.sh` con exit 0, 2339 de 2339 y 176 archivos en su piso (`616-ci.txt`, 00:39:20, después del último
  cambio al código y antes del comentario de las 00:59:30).
- **`npm run ci`** sobre el código final, con el comentario corregido (`616-npm-ci.txt`, 01:00:12-01:02:54): 2339 de
  2339 y «176 archivo(s) en su piso o por encima», la última línea, sin error de npm. El archivo no trae el exit.
- **El contraste del cierre** (`contraste-616.md`, 01:00-01:25), de un subagente que no cerró. Rehízo las pruebas, el
  rojo contra `a4a50c46`, cuatro mutaciones, dos sondas de las revisiones, la sonda sin la clave, el paso «tras sync»
  de `a4a50c46` y cuatro caminos sin prueba. Trajo trece correcciones al cierre y al plan, y se aplicaron todas.

**Sin probar:** lo que sigue.

- Un hito reclamado desde otra máquina (`locate`, `:66`): la negativa existe y no tiene prueba.
- Integrar sin red u ocupado (`:353-354`), y `publishOwn` sin red; sí se probó el rechazo de un `pre-receive`.
- Sobre el código final, sin prueba ni sonda: el hito compartido sin reclamar (`:64`), el árbol con commits sin publicar
  (`:245-247`, que casi nunca se alcanza porque el comando publica antes lo que falta), un fetch fallido de las otras
  ramas (`:327-328`), «origin ya tiene <rama> de una corrida anterior» (`:392-394`, corrida sólo con el código de la
  revisión 1, `616-rv-same-id.txt`), `--now` y `--resolve` (`:403-404`) y una instancia sin `ops.config.json`
  (`:413-414`). El hito de otra persona (`:61-62`), el que no existe (`:105`) y ops con otro `owner` (`:153-156`) no
  tienen prueba y los corrió el contraste.
- La firma gpg de la rama (`commit.gpgsign`).
- Una entrada con `reviewer` (601) dentro del hito.
- Dos `consolidate` a la vez en el mismo checkout: se probó que un índice que quedó no se pisa, no la concurrencia.
- Dos PR de la misma épica mergeados, que dejan `check` en rojo en `main`: es el costo de la decisión 2, y se probó sólo
  el aviso.
- El merge real de un PR con squash: la sonda lo simula empujando la rama a `main`.
- Una instancia real con la clave `tasks`, y Windows.

### Lista de cierre

1. hecho: `616-baseline-sidecar.txt` y `616-baseline-embedded.txt` (18:27), con el motor de `a4a50c46`: «subcomando
   desconocido» (exit 2), «debe cerrar» para beto y carla (exit 1) y los dos «nace hecha» para ana en m2 (exit 1).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo, las 11 de consolidate y la de `tree-check` contra `a4a50c46` (`616-red-head.txt`, 18:31), y las de
   cada ronda contra la anterior (`616-r1-red.txt`, `616-r2-red.txt` y `616-r3-red.txt`); las dos que se escribieron
   después del arreglo tienen su rojo en M13 y Q4, y con el motor de `a4a50c46` las 24 nuevas están en rojo
   (`contraste-616-red-head.txt`). En verde, 43 de 43 en las copias del cierre (`616-close-mutations.txt`) y del
   contraste (`contraste-616-copy-green.txt`), y 2339 de 2339 en `npm run ci` (`616-npm-ci.txt`, 01:02).
4. hecho: las diez declaradas, M1 a M10, y 19 más, rojas sobre su versión (`616-mutations*.txt`); las 9 que toca la
   revisión 3, sobre el código final (00:32), M1 y M4 otra vez al cerrar (`616-close-mutations.txt`, 00:48-00:50), y
   M5, R2, R6 y M8 en el contraste (`contraste-616-mutations.txt`).
   M13 y R1b sobrevivieron una vuelta y se contestaron sumando el caso. Ninguna sobrevive.
5. hecho: lo que se quita es el error «ya está cerrada en ops … nace hecha» cuando el `owner` de ops es de quien tiene
   el hito. La aserción de ausencia es `assert.doesNotMatch(ana.said, /nace hecha/)` (`tree-check.test.js:334`), en una
   prueba roja contra `a4a50c46` y con M4 sobre el código final. Lado a lado, la tabla de «Reproducción»; sin la clave,
   `616-keyless.txt`; y `context` y `check` antes y después de archivar, `616-close-sidebyside-*.txt`.
6. hecho: bancos de dos máquinas sobre un bare, con `git` y el CLI reales, sin dobles, en sidecar y embebido, sobre el
   código final (00:50). Lo viejo se fue: ana en m2 pasó de exit 1 con «nace hecha» a exit 0 con el aviso, y `check`
   sobre la rama de «debe cerrar» a exit 0 para las tres personas. Lo nuevo aparece: la rama, el archivado y los avisos.
7. no aplica: el cambio es motor puro, sin modelo ni runner; `consolidate` y `check` son el CLI y git.
8. hecho: corrieron sidecar y embebido; con la clave y sin ella; el hito personal y el compartido, reclamado y
   archivado; el handover; el choque de slug en `global/` y en `teams/`; el mismo id entre dos personas; la instancia en
   una subcarpeta; la publicación rechazada; la re-corrida; la tarea abierta, la entrada ajena, la retenida y el hito
   ajeno; el archivado sin reclamo, con y sin prefijo. No corrió lo de «Sin probar». Son posteriores al último cambio
   al código (00:22:37) las mutaciones de la revisión 3, el retroceso, la cadena de ci, la revisión 4 y todo lo corrido
   al cerrar; son anteriores la línea de base y el rojo contra `a4a50c46`, que miden el motor de antes, las sondas de
   las revisiones 1 a 3, que la revisión 4 repitió en sus caminos principales, `616-keyless.txt` (23:10), que el
   contraste repitió igual sobre el código final (`contraste-616-keyless.txt`), y `616-after-*.txt` (23:31), igual a
   `616-close-probe-*.txt` salvo SHA, rutas y fecha.
9. hecho: dos de cada cosa. Dos máquinas y tres personas en las 23 de consolidate, dos modos, dos motores
   (`a4a50c46` y el final), dos ramas `consolidate/*` con la misma épica, dos personas con el mismo id de hito, y dos
   dueños de la entrada en la regla del 604.
10. hecho: los dependientes. `consolidated` de `tree-check.js` lo leen sólo `unique` y `reused` del mismo archivo, y
    fuera de él no hay otro lector (`grep -rn consolidated engine/`). Se ajustó `unique` (`:197` y `:204`, `.owner` y
    `.source`); `reused` (`:224-225`) no cambió, porque sólo usa `.has`. El mensaje de subcomando desconocido lo
    asierta sólo la prueba nueva. La regla `unique` sigue reteniendo en el publish aunque baje a aviso
    (`tree-check.js:292`). Las suites del 600 y del 604 siguen verdes en el retroceso.
11. hecho: cuatro revisiones independientes. La 1 trajo tres bloqueantes y la decisión del handover; la 2, el choque de
    slug; la 3, la salida que rompía el estado. Cada corrección la revisó la siguiente, y la 4, sobre el código final
    (00:45:41, posterior a las 00:22:37), aprobó sin nada que impida entregar. Lo que anotó está en «Anotado».
12. hecho: la pasada de quien construyó corrió en cada ronda y sacó dos comentarios de prueba que repetían el código.
    Al cerrar se corrigió `tasks-consolidate-shared.test.js:68`, que daba la razón de antes de la revisión 2, y el
    contraste recorrió el diff final: las dos razones repetidas que encontró van en «Anotado», como opinables. La
    puerta de comentarios pasó en `npm run ci`.
13. hecho: `npm run ci` sobre el código final, con lo nuevo stageado y después del último cambio al código (00:22:37)
    y a las pruebas (00:59:30): 2339 de 2339 y 176 archivos en su piso (`616-npm-ci.txt`, 01:00:12-01:02:54). Antes,
    la cadena a mano dio lo mismo con exit 0 (`616-ci.txt`, 00:39). Después cambiaron sólo el caso, el CHANGELOG y el
    plan, y sobre eso corrieron `issues.test.js`, `language.test.js` y `foreign-names.test.js`.
14. hecho: el cierre recorre el caso entero: Prioridad, las dos trampas del Resumen, Reproducción y Síntoma, las citas
    de Causa raíz, los seis pasos del Fix y la clave, la tabla de mutaciones, las cuatro decisiones y la del handover,
    los cinco Tradeoffs, Contexto y Relacionados. Lo que no se hizo dice dónde queda, en «Anotado» y en «Sin probar».
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
