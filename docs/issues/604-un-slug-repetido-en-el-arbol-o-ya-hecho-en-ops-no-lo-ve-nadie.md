---
caso: 604
titulo: un slug repetido en el árbol de tareas, o ya hecho en ops, no lo ve nadie y la tarea nace hecha
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 604 — `check` no comprueba que los slugs del árbol de tareas sean únicos, ni contra el `done/` de ops

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la regla de unicidad de la sección 10 del plan de equipos
grandes (`docs/plans/large-teams.md`, secciones 5, 10 y 13, punto 5 de la fase 1b), y de las que el árbol pide es la única
que **pierde trabajo sin decir nada**: una tarea cuyo slug ya está en el `done/` de ops nace hecha, y la cola no la ofrece
nunca. Sube o baja con su medición de tiempo: si recorrer el árbol entero cuesta más de un segundo, la regla cambia de
lugar (ver «Decisiones»).

Partido del 589 (R17). Ahí quedan las demás reglas del árbol y el reparto entre lo propio y lo ajeno; ésta sale sola
porque es la que carga la medición de tiempo, que decide si va «sólo en `sync`», y se entrega sin dejar a las otras
sin sentido.

## Resumen

La sección 5 pide slugs «únicos en todo el árbol», entre hitos y tareas, y la sección 10 además contra el `done/` de ops,
activo y archivado. Hoy no se comprueba nada de eso para el árbol. Medido en un banco con dos personas: un slug repetido
entre `people/ana` y `teams/pagos` no da ni una línea y `context` sigue ofreciendo la tarea; un slug del árbol que ya está
en `planning/done/` de ops da `task=null`, la tarea nace hecha.

Y lo que la regla tiene que mirar no es lo que la vista lee: `scopes` (`engine/planning/view.js:83-95`) arma sólo los
alcances de la persona —su carpeta, sus equipos y lo global—, así que «todo el árbol» incluye carpetas de otras personas y
equipos ajenos que hoy ningún lector recorre.

## Medición (antes de escribir el caso)

Banco de `ops init --mode sidecar` en `/var/tmp`, con el motor de HEAD de `feat/large-teams` (`56245dc6`) enlazado, la
clave `tasks`, el registro con `ana` y `beto` en el equipo `pagos`, la huérfana `tasks` montada como worktree en
`../acme-ops-tasks` y `CAUCE_OWNER=ana@example.com`. Base: `people/ana/backlog/propio.md` con la tarea `ordenar`. Son dos
filas de la medición del 589, repetidas en su contraste independiente:

| Lo que se puso | `check` hoy | Lo mismo en ops (control) |
|---|---|---|
| **slug repetido**: `ordenar` en `people/ana` y en `teams/pagos/backlog/beto.cobros.md` | exit 0, `✓`; `context` sigue ofreciendo `ordenar` desde `propio` | exit 1: `✗ BACKLOG dup: repetida en la cola (h1, h2)` |
| slug del árbol ya en el `done/` de ops (`planning/done/ordenar.md`) | exit 0, `✓` (sólo el aviso de la entrada de ops); **`context`: `task=null`**, la tarea nace hecha | — |

## Reproducción

El banco del 589 (el del 603: `ops init --mode sidecar`, la clave, el registro y `git worktree add --orphan -b tasks
../acme-ops-tasks` con su commit inicial), con `people/ana/backlog/propio.md` que trae `ordenar`. Sobre él, cada fila de
la tabla de arriba es una sola escritura:

- el repetido: `teams/pagos/backlog/beto.cobros.md` en el árbol, con una tarea `ordenar`;
- el consolidado: `planning/done/ordenar.md` en ops, una entrada de `done/` válida con ese slug.

Y después, en cada una:

```
CAUCE_OWNER=ana@example.com node tools/ops.js check planning
CAUCE_OWNER=ana@example.com node tools/ops.js context planning --json
```

## Síntoma

Las dos filas de la tabla: `check` sale con exit 0 en las dos; con el repetido `context` sigue ofreciendo `ordenar`, y
con el consolidado da `task=null`. La tarea `ordenar` del hito propio sigue en la cola del árbol y no se ofrece nunca. No
se volvió a correr para este caso: es la medición del 589 y de su contraste, con el mismo motor.

## Causa raíz

- `engine/planning/state.js:69`: `open` saca de la cola toda tarea cuyo slug está en lo hecho, que con la clave es la unión
  del `done/` de ops y el del árbol (caso 567). Un slug repetido contra lo consolidado nace hecho.
- `engine/planning/contracts.js:150-154` es la regla de repetidos de ops (`BACKLOG <slug>: repetida en la cola`), y corre
  sólo sobre los hitos de `root` (`engine/cli/validate.js:145-147`).
- `engine/planning/view.js:83-95` (`scopes`) no lee las carpetas de otras personas ni los equipos ajenos, así que tampoco
  hay un lector del árbol entero que la regla pueda reusar.

## Fix propuesto

**La regla de unicidad**, dentro del validador del árbol del 589 y con su reparto por dueño:

- Recorre el árbol entero (todas las `people/*/backlog/`, todos los `teams/*/backlog/` y `global/backlog/`), no la vista.
- Un slug de tarea o de hito no puede repetirse entre alcances del árbol, entre hitos y tareas, ni estar en el `done/` de
  ops, activo o archivado (`planning/done/` y `planning/done/archive/<fecha>/`). Mismo texto que `contracts.js:153`.
- El error es para el dueño de la tarea **nueva**: el que repite. Si las dos son del mismo dueño, para él; si son de
  personas distintas, a cada uno le sale como propio lo suyo y como aviso lo del otro, por el reparto del 589.

**Pruebas**, en un árbol de dos personas:

- El slug repetido entre `people/ana` y `teams/pagos/backlog/beto.cobros.md`: error para quien lo crea, aviso para el
  otro.
- El slug repetido en `people/beto`, que la vista de ana no lee: aparece igual en el `check` de ana, como aviso con dueño.
- El slug del árbol en `planning/done/` y en `planning/done/archive/<fecha>/` de ops: error para el dueño de la tarea.
- El tiempo, en la medición de «Decisiones».

**Mutaciones declaradas** (R29), en una copia:

- Sacar el `done/` de ops de la comprobación: se pone roja «el slug consolidado en ops es error».
- Sacar el `archive/` de ops: se pone roja la del archivado.
- Leer los alcances de la vista en vez del árbol entero: se pone roja «el slug repetido en `people/beto` aparece en el
  `check` de ana».

**Sin la clave `tasks`**, la salida de `check` es la de hoy: el validador del árbol no corre y la regla de ops sigue
mirando sólo `root`. Va como prueba con el antes y el después sobre la misma instancia sin la clave.

## Decisiones

1. **Decidido el 2026-11-27: dónde corre la unicidad lo decide la medición.** Si `check` sobre un árbol de sesenta
   personas pasa de un segundo, la regla corre sólo en `sync` (que ya corre `check` sobre lo propio antes de publicar,
   598) y `check` la corre sobre los alcances de la vista; si no, en cada `check`. La razón: `planning-drift` corre
   `check` en cada `Stop`, y con sesenta personas el árbol son miles de archivos. Se mide el tiempo de `check` sobre un
   árbol sintético de sesenta carpetas con diez hitos cada una, contra el de hoy sobre el mismo ops, y el número va en el
   caso antes de construir.

   **Medido el 2026-11-27, antes de construir: 552 ms con la clave y 303 sin ella, con el motor de `HEAD`
   (`cd8bd2e1`).** Banco sidecar de `ops init` en `/var/tmp`, 60 personas × 20 hitos × 6 tareas (4280 archivos del
   árbol), 300 entradas en el `done/` del árbol, 2000 archivadas y 2000 en el `done/` de ops; mediana de 5 corridas
   (`604-time-head.out`, 16:12 −0500). Repetido con 7 corridas, 571 y 313. La forma que el caso pide, 60 × 10, dio 526
   con la clave, también con `HEAD`. Con la regla puesta, el código final da **471 ms con la clave y 245 sin ella**
   (mediana de 7, 17:09). La regla sola cuesta unos 6,5 ms de `TC.check` en proceso (105,5 contra 99,0). Lejos del
   segundo, así que **la unicidad corre en cada `check`**, sobre el árbol entero.
2. **Decidido el 2026-11-27 por la persona: aviso en `check`, freno en `sync`.** Un nombre repetido entre dueños
   distintos es aviso para los dos, cada uno con su dueño, y `check` sale con exit 0. Es error sólo si todas sus
   apariciones son del mismo dueño, o si reusa el nombre de una tarea ya cerrada en ops, y ahí lo es en cada aparición.
   Frenar a la persona que repitió le toca a `sync` (598, paso 4). La razón: el Fix pedía el error «para el dueño de la
   tarea **nueva**», y en `check` no se puede leer cuál es la nueva; en `sync` sí, porque sabe qué no se publicó
   todavía. La primera construcción frenaba a los dos dueños, y con eso frenaba también al
   que no repitió nada.

## Tradeoffs

- **`archive/` se lee dos veces por `check`** (lo midió la revisión del 589): `closedIn` de `engine/planning/tree-check.js`
  y `V.done` de `view.js` recorren los dos todo `archive/`, que crece sin tope. Con 2000 entradas archivadas el validador
  tardó 136-178 ms; la medición de tiempo de este caso lo tiene que contar, y si pesa, leerlo una vez.

- **Recorrer el árbol entero** es el costo de esta regla y de ninguna otra del 589, que validan los archivos que ya se
  leen. Por eso vive acá con su medición.
- **Ir sólo en `sync`** deja una ventana: entre que alguien crea el slug repetido y su próximo `sync`, la tarea ajena con
  el mismo slug puede aparecer hecha en la cola de otro. Se comprueba, si la medición lleva a esa forma, con una prueba que crea el
  repetido y corre `context` antes del `sync`: tiene que decir algo, aunque no frene.
- **Lo consolidado en ops crece para siempre**, y con él la lista contra la que se compara. Leer sólo nombres de archivo
  de `done/` y `archive/` lo mantiene barato; se mide en la misma corrida de tiempo.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b, 2026-11-27, y su contraste independiente: el 589 pasaba el umbral de R17 sin
razón escrita, y ésta era la regla que cargaba su propia medición, de la que sale dónde corre.

## Relacionados

- 589, del que se partió: el validador del árbol y el reparto entre lo propio y lo ajeno que esta regla usa.
- 567, la unión de `done/` que hace nacer hecha la tarea repetida.
- 603 y 588, lo montado y cómo se monta.
- 598, `sync`, donde iría la regla si el número lo pide.

## Cierre

Se hizo `unique(read, context)` en `engine/planning/tree-check.js:167`, llamada desde `findings` (`:215`) con los hitos de
todo el árbol leídos una vez. Junta los ids de hito y los slugs de tarea de todas las `people/*`, `teams/*` y `global/`,
y da dos textos:

- `<at> — BACKLOG <slug>: repetida en la cola (<lugares>)`, o `hito <id>: repetido en la cola …`;
- `<at> — BACKLOG <slug>: ya está cerrada en ops (planning/done/<archivo>) y con ese nombre nace hecha; renombrala`.

`engine/planning/view.js:149` exporta `doneSources(view, ops)`, cada `done/` leído con su origen, y `done(view, read)`
arma la unión como antes. `engine/cli/validate.js:179` los lee una vez y se los pasa a `V.done` y a `TC.check` (`:287`).
`closedIn` se retiró.

Contra el caso:

- **Resumen, el slug repetido entre `people/ana` y `teams/pagos` no da ni una línea**: se hizo. Da `⚠` para los dos
  dueños (prueba 12 y la prueba real). Que `context` lo siga ofreciendo no cambió: es la Decisión 2.
- **Resumen, el slug consolidado en ops da `task=null` y la tarea nace hecha**: se hizo. `check` da `✗ … ya está cerrada
  en ops … renombrala` y exit 1, y `planning-drift` frena (`[2]`). `context` sigue dando `task=null`: el error avisa,
  y renombrar es de quien la escribió.
- **Resumen y Causa raíz, `scopes` no lee todo el árbol**: se hizo. La regla usa `scopes(dir)` de `tree-check.js`, que
  recorre todas las carpetas, no el de la vista (prueba 14, mutación 3).
- **Prioridad, «sube o baja con su medición»**: la medición dio 471 ms con la regla, lejos del segundo (Decisión 1).
  Sigue alta y la regla no cambia de lugar.
- **Fix, recorrer el árbol entero y no la vista**: se hizo, arriba.
- **Fix, sin repetirse entre alcances, entre hitos y tareas, ni contra el `done/` de ops**: se hizo para los alcances,
  para hito contra tarea (segunda mitad de la prueba 12) y contra `planning/done/`. Contra `planning/done/archive/<fecha>/`
  de ops, decidido que no: esa carpeta no existe en el motor. `doneFiles` (`engine/planning/parser.js:248-254`) lee sólo
  los `.md` del primer nivel de `done/`; los únicos `mkdirSync` de `engine/cli/archive.js` escriben
  `done/human-actions.md` (`:72`) y `human/done/` (`:79`); archivar épicas se retiró en 0.71.0 (`:89-91`); y en el
  motor no aparece `done/archive`. La prueba real lo confirma: una entrada en `planning/done/archive/<fecha>/` no la ve
  nadie, y `context` sigue ofreciendo `ordenar`. Así que no hace nacer hecha a ninguna tarea. El archivo que sí existe es
  el `archive/<fecha>/done/` del árbol, y lo cubre la regla de «la misma tarea» (abajo).
- **Fix, «mismo texto que `contracts.js:153`»**: se hizo. Hoy es `contracts.js:216`.
- **Fix, el error para el dueño de la tarea nueva**: se hizo distinto, por la Decisión 2. Repetido entre dueños
  distintos es aviso para los dos, y error sólo si todas las apariciones son del mismo dueño o si reusa un nombre
  cerrado en ops. El Fix se deja como estaba: el README de esta carpeta dice que es «una propuesta, no una decisión», y
  no pide reescribirlo.
- **Prueba, el repetido entre `people/ana` y `teams/pagos/backlog/beto.cobros.md`**: se hizo distinto, por la misma
  razón: aviso para los dos, exit 0 (prueba 12). El error de una sola persona es la prueba 13: dos hitos de ana dan `✗`
  a ana y aviso a beto.
- **Prueba, el repetido en `people/beto`, que la vista de ana no lee**: se hizo (prueba 14): sale en el `check` de ana
  como `⚠ beto: people/beto/backlog/otro.md — …`.
- **Prueba, el slug en el `done/` de ops**: se hizo para `planning/done/` (prueba 15). Para `planning/done/archive/` no
  aplica, como arriba.
- **Prueba, el tiempo**: se hizo (Decisión 1).
- **Mutación, sacar el `done/` de ops**: se hizo, roja: caen 15, 17 y 18.
- **Mutación, sacar el `archive/` de ops**: no aplica, porque no hay `archive/` de ops que leer (arriba). En su lugar se
  sacó el `archive/` del árbol, que es el que la regla mira: cae la 16.
- **Mutación, leer los alcances de la vista**: se hizo, roja: caen 12, 13, 14 y 15.
- **Sin la clave `tasks`, la salida de hoy, con el antes y el después**: se hizo. Es la prueba 18, y en la prueba real
  la salida sin la clave con el motor final es idéntica a la de `HEAD` (`cmp`).
- **Decisión 1**: se hizo. El número va en la decisión: medido antes de construir y repetido con el código final.
- **Decisión 2**: se hizo. Repetido entre personas da `⚠` y exit 0 a las dos, con el mismo dueño da `✗`, y el reuso
  de un nombre cerrado en ops da `✗` en cada aparición. El freno de `sync` es del 598.
- **Tradeoff, `archive/` se lee dos veces por `check`**: se hizo. Se lee una vez, igual que el `done/` de ops. En
  proceso, `readDone(ops) + done + TC.check` bajó de 314 a 211 ms, y `TC.check` solo de 153 a 100. Hay un efecto que el
  caso no pedía: sin la clave, `check` ya no relee el `done/` de ops, unos 55-60 ms menos con 2001 entradas (303 contra
  245).
- **Tradeoff, recorrer el árbol entero**: medido (Decisión 1). La regla suma unos 6,5 ms. El recorrido ya lo hacía el
  589.
- **Tradeoff, ir sólo en `sync` deja una ventana**: la medición no llevó la regla sólo a `sync`, pero la Decisión 2 deja
  la ventana igual para el repetido entre dos personas. Hasta el paso 4 de `sync` (598) eso no frena a nadie, y la tarea
  puede nacer hecha en la cola del otro. El tradeoff pide que en ese tiempo algo diga algo, y lo dice `check`, que
  `planning-drift` corre en cada `Stop`: el aviso sale para los dos. `context` no dice nada. No corre `check`
  (`engine/cli/planning.js:96-328`), y en la prueba real ofrece `ordenar` como antes.
- **Tradeoff, lo consolidado en ops crece para siempre, y leer sólo nombres de archivo**: se hizo distinto. Se lee el
  contenido. El slug sale de la línea `- [x] **<slug>**` de la entrada (`readDone`, `parser.js:277-287`), no del nombre
  del archivo, y la cola descarta por ese slug (`state.js:69`). Comparar nombres de archivo miraría otra cosa que lo que
  hace nacer hecha la tarea. La lectura ya la hacía `check` para la vista, y ahora se comparte, así que la regla no
  agrega ninguna. Se midió en la misma corrida, con 2000 entradas en el `done/` de ops.

**La misma tarea, por `owner`**, es una decisión del constructor que el caso no preveía. Una tarea consolidada en ops es
la misma que la viva sólo si el árbol tiene una entrada con ese slug, activa o archivada, cuyo `owner` sea quien tiene el
hito: su dueño o quien lo tiene reclamado (`claims/<hito>.md`). Si no, es un reuso. Con ese mismo criterio se calla el
aviso del 589 «cerrada, pendiente de archivar» de la tarea que reusa el nombre: no es ella la que está cerrada.

Lo corrido (scratchpad de la sesión, archivos `604-*`):

- **La prueba real**, `604-repro.sh`. Es un banco sidecar de `ops init` en `/var/tmp`, con el motor enlazado,
  `automation install claude`, la clave, ana y beto en `pagos`, la huérfana `tasks` como worktree y la base
  `people/ana/backlog/propio.md` con `ordenar`. Corre `check` como ana y como beto, `context` como ana y `planning-drift`
  por `run-hook.sh` con la entrada de un `Stop`. En la línea de base, con el motor de `HEAD` (`604-baseline-2.out`),
  todos los escenarios dan `✓` y exit 0. El consolidado da `task=null`, y el hueco a sólo el aviso «pendiente». En este
  cierre se repitió con el motor final (`604-after-final.out`, 17:02 −0500), y es idéntico (`cmp`) a `604-after-2.out`.
  Recortado, con los `##` como `==`:

```
== repetido: ordenar en people/ana y en teams/pagos/backlog/beto.cobros.md
  como ana:
    ⚠ people/ana/backlog/propio.md — BACKLOG ordenar: repetida en la cola (people/ana/backlog/propio.md, teams/pagos/backlog/beto.cobros.md)
    ⚠ beto: teams/pagos/backlog/beto.cobros.md — BACKLOG ordenar: repetida en la cola (…)
    exit=0
  como beto: lo mismo, dado vuelta, exit=0
    context (ana): task=ordenar queued=1
    planning-drift (ana@example.com) [0]
== repetido dentro de lo de ana, en dos hitos suyos
  como ana:  dos ✗, exit=1
  como beto: ⚠ ana: … (y 1 más suyo(s) en el árbol de tareas), exit=0
    planning-drift (ana@example.com) [2] BLOQUEADO
== consolidado: ordenar en planning/done/ de ops
  como ana:
    ✗ people/ana/backlog/propio.md — BACKLOG ordenar: ya está cerrada en ops (planning/done/ordenar.md) y con ese nombre nace hecha; renombrala
    exit=1
  como beto: ⚠ ana: …, exit=0
    context (ana): task=null queued=0
    planning-drift (ana@example.com) [2] BLOQUEADO
== hueco a: consolidado y activo en el done/ del árbol con owner beto (otra tarea, ana reusa)
  como ana:  ✗ … ya está cerrada en ops …, exit=1
== hueco b: consolidado y archivado en el árbol con owner ana antes que su hito (la misma tarea)
  como ana:  ⚠ people/ana/backlog/propio.md: ordenar está en su hito y en done/ordenar.md: cerrada, pendiente de archivar
    exit=0
== hito compartido de beto reclamado por ana, consolidado y activo con owner ana (la misma tarea)
  como beto: ⚠ teams/pagos/backlog/beto.cobros.md: cobrar está en su hito y en done/cobrar.md: cerrada, pendiente de archivar
    exit=0
== planning/done/archive/<fecha>/ de ops (la ruta que el caso nombra)
  como ana:  ✓, exit=0
    context (ana): task=ordenar queued=1
```

  Antes y después lado a lado están en `604-before-after-2.diff`.
- **Sin la clave**, `KEY=0 bash 604-repro.sh`. La salida del motor final (`604-after-nokey-final.out`, 17:02) es
  idéntica a la de `HEAD` (`604-baseline-nokey-2.out`). La reproducción del 589, que ejerce lo que se juntó al leer
  `done/` una vez, también: con el motor final (`604-589repro-final.out`, 17:08) da idéntico al de `HEAD`
  (`604-589repro-head.out`).
- **El rojo previo, las pruebas 12 a 18 juntas contra `HEAD`**, en este cierre. Es una copia de `git archive HEAD` en
  `/var/tmp/cauce-604-redhead-final` con la prueba final, borrada leyendo la ruta (`604-red-head-final.out`, 17:01):

```
not ok 12 - un slug repetido entre dos personas es aviso para las dos, y no frena a ninguna
not ok 13 - un slug repetido entre dos hitos de la misma persona es error suyo y aviso para el resto
not ok 14 - el repetido en la carpeta de otra persona, que la vista no lee, sale en el check propio
not ok 15 - el slug consolidado en ops es error para el dueño de la tarea: con él nace hecha
ok 16 - la tarea consolidada cuya entrada ya se archivó en el árbol no es un reuso
not ok 17 - la consolidada de un hito compartido es de quien lo reclamó, y no es un reuso
not ok 18 - sin la clave, el repetido y el consolidado del árbol no dicen nada
# tests 18
# pass 12
# fail 6
```

  La 16 pasa contra `HEAD`, y es correcto: cuida el hueco b, un error falso que metió la primera construcción y que
  `HEAD` no tenía. Su rojo se vio contra ese diff anterior, con las 12, 14, 15 y 17 (`604-red-prev.out`, 16:49). La 18
  cae en su precondición, «con la clave, frena».
- **Las mutaciones**, `604-mutations-2.sh` y `604-mutations-view.sh`. Corren en copias de `ops copy` que antes dieron 18
  de 18, o 25 de 25 con `view.test.js`. Se repitieron en este cierre sobre el código final (`604-mutations-final.out`,
  17:02-17:05) y dieron lo mismo que en la construcción. Sólo cambió la numeración de la vista, que corre detrás de las
  18:

```
== sin-done-de-ops                    fail 15, 17, 18
== sin-archive-del-arbol              fail 16
== vista-en-vez-del-arbol             fail 12, 13, 14, 15
== sin-owner                          fail 15, 17
== repetido-entre-personas-como-error fail 12, 14
== sin-reclamo                        fail 17
== sin-hitos                          fail 12
== sin-duenio                         fail 12, 13, 14, 15
== aviso-del-589-sin-callar           fail 15
== sin-repetidos                      fail 12, 13, 14
== view: sin-archivados               fail 10 y 16 del árbol, 19 y 22 de la vista
== view: sin-clave-con-origen         fail 24 (la de la vista sin la clave)
```

- **El tiempo**, `604-time.sh`. Con `HEAD`, 552 y 303 ms (16:12, antes del primer cambio al motor, 16:16). Con el código
  final, 471 y 245 (`604-time-final.out`, 17:09). La revisión lo repitió intercalando `HEAD` y una copia: 554/554 y
  306/312 contra 460/466 y 247/250.
- **Los dependientes**: `tasks-init`, `tree-boundary`, `tree-check`, `tree-writes` y `view` daban 45/45 con `HEAD`. La
  revisión corrió las de la cola y las de `check` de ops que leen la unión (`context`, `context-manual`, `claims`,
  `claims-delegated`, `done`, `done-command`, `stale-wip` y otras de `test/planning/`): 72/72. `state.js:17` y `:128`
  llaman a `V.done(view)` con su defecto, como antes.
- **`npm run ci`** en este cierre, sobre el árbol actual (`604-ci-cierre.out`): rc=0, `tests 2097`, `pass 2097`,
  `fail 0`, y «162 archivo(s) en su piso o por encima». Empezó a las 17:05:13 y terminó a las 17:06:49 −0500, después
  del último cambio (`tree-check.js`, 16:59:37). `tree-check.js` mide 98.36/97.71/96.88, sin cubrir 101-104.

Lo que el enunciado no preveía:

- **Los dos huecos de la primera regla de «la misma tarea»**, que medía si el slug estaba activo en el `done/` del árbol.
  Los midió la primera revisión. En el hueco a, con la entrada de otra persona activa, `check` daba exit 0 y la tarea
  nacía hecha. En el hueco b, con la entrada propia archivada antes que el hito, daba un error falso. La regla por
  `owner` cierra los dos (pruebas 15 y 16).
- **El reclamo.** Con sólo el dueño del archivo, un hito de beto reclamado por ana le daba error a beto en el flujo
  normal: quien cierra la tarea es ana, y su entrada lleva `owner: ana`. `holders` suma a quien tiene el reclamo
  (prueba 17, mutación `sin-reclamo`).
- **Leer una sola vez.** Lo que el Tradeoff pedía sólo si pesaba se hizo igual, porque la regla necesitaba saber de qué
  `done/` salía cada entrada. De ahí salió también la mejora sin la clave.
- **Que el reparto del Fix no se puede hacer en `check`**: es la Decisión 2.

**La ventana de la Decisión 2.** Hasta el paso 4 de `sync` (598), un repetido entre dos personas no frena a nadie, y la
tarea puede nacer hecha en la cola del otro cuando la primera se cierre. Lo único que la cubre es el aviso de `check`,
para los dos, en cada `Stop`. La regla del 598 tiene que frenar al que publica el nombre repetido.

Bordes anotados, que no impiden entregar:

- Una entrada del árbol sin `owner` nunca es «la misma» y da reuso. Es el lado seguro, y `root()` ya marca «falta
  owner».
- Si el reclamo se suelta antes de archivar el hito, la misma tarea da «renombrala» y frena a su dueño. Con el orden del
  plan no pasa; depende de archivar a mano, como el hueco b.
- Si ana tiene dos copias propias y beto una tercera, las de ana bajan a aviso. Es la letra de la Decisión 2: hay dueños
  distintos.
- `claims/` de la raíz se lee dos veces, en `root()` y en `claimed`. Es un directorio chico.
- No se compara contra la cola viva de ops. Un slug del árbol que choca con una entrada del `done/` del árbol de otra
  tarea, sin estar en ops, sigue como el aviso del 589.
- El aviso del 589 sigue diciendo `done/<slug>.md` aunque la entrada esté archivada. Ya estaba anotado en el 589.
- De la pasada de comentarios (punto 12), dos opinables sin cambio.

- Anotado sin caso propio (lo vio la revisión): un slug que está a la vez en `planning/backlog/` de ops y en el árbol no
  lo mira nadie, aunque la cola lee los dos (`view.js:125-142`), así que cerrar uno haría nacer hecho al otro. Ya pasaba
  antes de este caso, y sólo puede pasar mientras ops y el árbol conviven. El arreglo sería sumar los hitos de ops a la
  lectura de `unique`. Se abre como caso si aparece en uso real.

**Sin probar:** lo que sigue.

- El freno de `sync`, que no existe todavía (598).
- El costo sobre un árbol real con historia, más allá del sintético de 4280 archivos.
- Ninguna sesión con modelo. Codex, Gemini y Antigravity no aplican de otra forma: es `check`, y el guard es el mismo
  `run.js`.

### Lista de cierre

1. hecho: la línea de base es `604-baseline-2.out`, con el motor de `HEAD` `cd8bd2e1`: `✓` y exit 0 en el repetido, y
   en el consolidado `task=null`. Sin la clave, `604-baseline-nokey-2.out`. El tiempo de `HEAD`, 552 y 303 ms, se midió
   antes del primer cambio.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en el rojo, las 12 a 18 corrieron juntas contra `HEAD` en este cierre y fallan 6 de 7. La 16 pasa porque cuida
   una regresión de la primera construcción, y se vio roja contra ese diff (`604-red-prev.out`). El verde es
   `npm run ci`, 2097 de 2097.
4. hecho: las dos mutaciones del caso que aplican, la que reemplaza a la tercera y nueve propias del arreglo, en
   copias de `ops copy` en verde antes, todas rojas, y repetidas sobre el código final. No sobrevivió ninguna. La del
   `archive/` de ops no aplica, porque esa carpeta no existe en el motor; se reemplazó por la del `archive/` del árbol.
5. hecho: dos cosas son quitas.
   - Callar el aviso del 589 para la tarea que reusa el nombre. Lo asercia `doesNotMatch(/pendiente de archivar/)` en la
     prueba 15 (`tree-check.test.js:315`), y la mutación `aviso-del-589-sin-callar` pone roja la 15: es la única
     aserción de esa prueba que mira el aviso.
   - Leer `done/` y `archive/` una vez en vez de dos, que cambia quién lee. Va lado a lado: sin la clave, la salida del
     motor final es idéntica a la de `HEAD`, y también la reproducción entera del 589.
6. hecho: un banco sidecar real de `ops init`, con git real y el hook por `run-hook.sh`, sin dobles. Se midió que el
   `✓` del repetido y del consolidado se fue, y no sólo que aparecen `⚠` y `✗`. Se repitió en este cierre con el código
   final.
7. no aplica: no depende de un modelo ni de un runner. `planning-drift` corrió por el shim real de hooks.
8. hecho: lo que corrió y lo que no.
   - Corrieron los doce escenarios de la prueba real, sin la clave, la reproducción del 589, el tiempo, las doce
     mutaciones y el rojo contra `HEAD`, todo sobre el código final.
   - No corrieron el freno de `sync`, que no existe, un árbol real ni una sesión con modelo.
9. hecho: dos de cada cosa.
   - Dos personas, cada una como dueña y como ajena.
   - Dos alcances, `people/` y `teams/`, y dentro de `people/` la carpeta ajena que la vista no lee.
   - Dos motores: `HEAD` y el árbol.
   - Dos `done/` del árbol: el activo y el archivado.
   - Dos fuentes de «la misma tarea»: el dueño del archivo y el reclamo.
   - Con la clave y sin ella.
10. hecho: los dependientes.
    - Quienes leen la unión de `done/`: `state.js:17` y `:128`, con su defecto. Sus pruebas dan 72/72, y las del árbol
      45/45 con `HEAD`.
    - El aviso del 589, con el mismo criterio.
    - El CHANGELOG de 0.125.0 nombra el 604.
    - Las citas del caso que se movieron: `contracts.js:153` hoy es `:216`; `:150-154`, `:212-217`; `view.js:83-95`
      (`scopes`), `:125`; `validate.js:145-147`, `:147`.
    - El 598 decía en Relacionados «si la medición del 604 lleva la regla sólo a `sync`, es este paso». Se corrigió en
      el mismo cambio: la regla corre en cada `check`, y al paso 4 de `sync` le toca frenar el repetido entre dos
      personas (Decisión 2).
11. hecho: dos revisiones independientes, las dos «aprobar con correcciones». La primera halló el reparto distinto del
    Fix sin declarar, los dos huecos y la medición que faltaba en el caso. La segunda revisó lo cambiado, incluido el
    reclamo, cuyos bordes anota. Sus correcciones son de este cierre: la decisión, la regla del `owner`, la medición y la
    ventana. Después de ella sólo cambiaron comentarios: el de `holders` (16:59) y los dos del punto 12 (17:13).
12. hecho: la pasada se rehízo en este cierre, uno por uno, sobre los comentarios que agrega el diff.
    - Ciertos y en su lugar:
      - `tree-check.js:85`;
      - `:158-159`: plan, sección 7, `docs/plans/large-teams.md:250`;
      - `:163-166`: plan `:212` y `:304`, y `state.js:69`, que es `open`;
      - `:196`: `validate.js:179` y `:287` son su único llamador;
      - `:199`, que viene de `closedIn`;
      - `:202-203`, que es lo que hace `reused`;
      - `view.js:145-148`, con sus dos razones separadas.
      `view.js:160-161` se movió sin cambio. En la prueba, `:253`, `:289`, `:310`, `:318`, `:325`, `:349` y `:359`.
    - Corregidos después del contraste, sólo comentarios: `tree-check.js:163-166` decía «lo frena `sync`» en presente,
      con `sync` sin existir, y ahora lo dice en futuro con el 598; la prueba, en `:269`, decía «`ops claim` recibe los
      dos», que es el plan (sección 5, `:213`) y no lo que hace hoy `ops claim` (`engine/cli/claims.js:21-24`), y ahora
      cita el plan.
13. hecho: `npm run ci` sobre el árbol actual, repetido después de los comentarios de las 17:13: rc=0, 2097 de 2097 y
    162 archivos en su piso. Empezó a las 17:18:51 y terminó a las 17:20:23 −0500 (`604-ci-final-4.out`). No hay
    archivos nuevos que stagear.
14. hecho: el cierre recorre el caso entero:
    - los tres daños del Resumen y la prioridad;
    - las cuatro líneas del Fix, las cuatro pruebas y las tres mutaciones;
    - «sin la clave»;
    - las Decisiones 1 y 2;
    - los cuatro tradeoffs.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía, la ventana, los bordes y la línea
    `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
