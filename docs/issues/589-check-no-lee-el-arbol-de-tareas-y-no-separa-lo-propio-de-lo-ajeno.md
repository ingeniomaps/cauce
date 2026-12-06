---
caso: 589
titulo: check no lee el árbol de tareas, así que ni lo propio roto frena ni lo ajeno roto se ve
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 589 — `check` da verde con el árbol de tareas roto, propio o ajeno

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la segunda mitad del punto 5 de la fase 1b del plan de
equipos grandes (`docs/plans/large-teams.md`, secciones 7, 10 y 11). Además, el paso de `ops tasks sync` que corre
`check` sobre lo propio antes de publicar (punto 6, sección 8) no tiene qué correr sin esto. Hoy un hito roto, un slug
que hace nacer hecha una tarea o un agregado escrito a mano llegan a toda la organización con `check` en verde.

**Partido (R17).** La regla de unicidad de slugs en todo el árbol y contra el `done/` de ops salió como el **604**, con su
medición de tiempo pendiente, que es la que decide si va sólo en `sync`. Acá quedan las demás reglas y el reparto.
(sin partir: las cinco reglas que quedan son una sola condición —«lo propio roto frena, lo ajeno roto avisa»— aplicada
por tipo de archivo; ninguna se entrega sin el reparto por dueño, y el reparto no se prueba sin reglas que lo
ejerzan)

## Resumen

`ops check` valida sólo el `planning/` de ops. Del árbol de tareas mira únicamente si se puede leer: registro, persona
y montaje (`V.errors`, caso 567). Ninguna de las reglas de la sección 10 existe: un archivo por cosa, `owner`
presente, la clave de persona en los alcances compartidos, slugs únicos contra el árbol y el `done/` de ops (que es el
604), ausencia de agregados, la tarea cerrada pendiente de archivar. Medido en un banco con dos personas, **ni un archivo propio roto ni uno
ajeno roto ni un slug repetido ni una tarea en hito y en `done/` producen una sola línea**. La cola, mientras tanto, los
lee y actúa sobre ellos.

La sección 11 describe dos quitas que este caso tiene que entregar, y la medición cambia cómo se prueban:

- **«`check` y `planning-drift` dejan de frenar por lo ajeno: antes frena, después avisa».** Hoy **no frena**, porque no
  mira el árbol. El antes y el después reales son otros: hoy ni lo propio ni lo ajeno, después lo propio frena y lo
  ajeno avisa. La parte que sí es quita es el reparto entre las dos cosas cuando se construya la validación.
- **«Está en BACKLOG y DONE» pasa de error a aviso** (`engine/planning/contracts.js:237`). Hoy es error sólo para ops.
  En el árbol no sale nada, y desde el 568 es el estado normal de una tarea propia cerrada: `ops done` no edita el hito
  del árbol (`engine/cli/done.js:111`).

## Medición (antes de escribir el caso)

Banco de `ops init --mode sidecar` en `/var/tmp`, con el motor de HEAD de `feat/large-teams` (`56245dc6`) enlazado, la
clave `tasks`, el registro con `ana` y `beto` en el equipo `pagos`, la huérfana `tasks` montada como worktree en
`../acme-ops-tasks` y `CAUCE_OWNER=ana@example.com`. Base: `people/ana/backlog/propio.md` con la tarea `ordenar`.
`context` la ofrece (`TASK ordenar … hito: propio`).

| Lo que se puso | `check` hoy | Lo mismo en ops (control) |
|---|---|---|
| **ajeno roto**: `teams/pagos/backlog/beto.cobros.md`, tarea sin aceptación | exit 0, `✓ planning válido` | exit 1: `✗ hito con slug inválido: beto.cobros` y `✗ BACKLOG cobrar: falta aceptación explícita o criterio heredado` |
| **propio roto**: `people/ana/backlog/roto.md`, tarea sin aceptación | exit 0, `✓` | (la misma regla de arriba) |
| propio con un hito que no se llama como el archivo, sin `owner` | exit 0, `✓` | exit 1: `✗ backlog/nombre-mal.md: tiene que tener un solo hito, ## Hito nombre-mal …` |
| dos hitos en un archivo de `teams/pagos/backlog/`, sin prefijo de persona | exit 0, `✓` | (la misma regla) |
| `INBOX.md` en la raíz del árbol y `HUMAN_ACTIONS.md` en `teams/pagos/` | exit 0, `✓` | — (en ops son válidos) |
| **slug repetido**: `ordenar` en `people/ana` y en `teams/pagos/backlog/beto.cobros.md` | exit 0, `✓`; `context` sigue ofreciendo `ordenar` | exit 1: `✗ BACKLOG dup: repetida en la cola (h1, h2)` |
| slug del árbol ya en el `done/` de ops (`planning/done/ordenar.md`) | exit 0, `✓` (sólo el aviso de la entrada de ops); **`context`: `task=null`**, la tarea nace hecha | — |
| **BACKLOG y DONE**: `ordenar` en su hito y en `done/ordenar.md` del árbol | exit 0, `✓`; `context`: `task=null` | exit 1: `✗ cerrada: está en BACKLOG y DONE` |

`planning-drift`, por `engine/hooks/run.js` con la entrada de un `Stop` (sesión única, marcador borrado después):

```
ajeno roto en el árbol         → planning-drift [0]
el mismo hito roto, en ops     → planning-drift [2] BLOQUEADO: Planning o integraciones quedaron desalineados:
                                 ✗ BACKLOG cobrar: falta aceptación explícita o criterio heredado
BACKLOG y DONE, en ops         → planning-drift [2] BLOQUEADO: … ✗ cerrada: está en BACKLOG y DONE
```

Comprobado también: el slug `beto.cobros` lo rechaza la regla de slug de ops (`contracts.js:191`). La sección 5 dice que
en un alcance compartido el id del hito es el nombre entero con el prefijo, así que esa regla no puede aplicarse tal
cual al árbol. Lo mismo pasa con el aviso «renombrá el archivo» del inbox (`engine/planning/inbox.js:55`), que la
sección 5 pide que acepte el prefijo.

## Reproducción

El banco del caso 603 (`ops init`, la clave, el registro y `git worktree add --orphan -b tasks ../acme-ops-tasks` con
su commit inicial), y después:

```
cat > ../acme-ops-tasks/people/ana/backlog/roto.md <<'EOF'
---
order: 20
owner: ana
---

## Hito roto — roto

- [ ] **pulir** [lite] — Pule. (service: api)
EOF
CAUCE_OWNER=ana@example.com node tools/ops.js check planning
```

## Síntoma

```
✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
```

El conteo es el de ops. Del árbol, `check` no dice nada, tampoco cuántas tareas tiene.

## Causa raíz

- `engine/cli/validate.js:145-147` lee épicas, hitos y `done/` sólo de `root`, y todo lo de abajo valida eso:
  `PC.validateState` (`:172-175`), la estructura (`SR.validateBacklogStructure`), los reclamos (`CL.validate`) y el
  inbox. Del árbol entra sólo `V.errors(view)` (`:279`) y, para `--closed`, la unión (`:177-179`).
- La vista (`engine/planning/view.js:83-95`, `scopes`) lee sólo los alcances de la persona: su carpeta, sus equipos y lo
  global. «Únicos en todo el árbol» (sección 5) pide mirar también lo que la vista no lee: las carpetas de otras
  personas y los equipos ajenos.
- `planning-drift` (`engine/hooks/run.js:36-52`) frena con cualquier salida distinta de cero de `check`, una vez por
  sesión. El reparto entre propio y ajeno tiene que vivir en `check`, porque el guard sólo ve el exit.

## Fix propuesto

**Un validador del árbol** (`engine/planning/tree-check.js`, o el nombre que tome), llamado desde `check` sólo con la
clave. Recorre el árbol entero, no la vista, y clasifica cada hallazgo por dueño:

- **Dueño de cada archivo**: en `people/<p>/`, la carpeta. En `teams/` y `global/`, el prefijo del nombre (`<p>.<algo>.md`).
  En `claims/<hito>.md` y `done/<slug>.md`, su campo `owner`. Lo que no tiene dueño legible es de nadie, y va como
  error para quien corre `check`: no hay a quién atribuírselo.
- **Las reglas**, con el mismo texto de error que la regla de ops donde exista una:
  1. Un archivo por cosa: un solo `## Hito` por archivo de `backlog/` (en compartidos se compara contra el nombre con
     prefijo), una entrada por archivo de `inbox/`, `human/` y `done/`.
  2. `owner` presente en el hito compartido (`teams/` y `global/`), en el reclamo y en la entrada de `done/`. En
     `people/<p>/backlog/` es opcional y, si está, coincide con la carpeta (decisión 1). Si el registro no conoce la
     clave, aviso, no error (sección 10).
  3. La clave de persona adelante en `teams/` y `global/`. La regla de slug de `contracts.js:191` y el aviso de
     `inbox.js:55` aceptan `<persona>.<slug>` ahí, y sólo ahí.
  4. Slugs únicos en todo el árbol y contra el `done/` de ops: es el **604**, que usa el reparto de este caso.
  5. Sin agregados en el árbol: `INBOX.md`, `HUMAN_ACTIONS.md`, `BACKLOG.md` ni índices. Sin la clave, en ops siguen
     valiendo (sección 6).
  6. La tarea en su hito y en un `done/` del árbol: aviso, «cerrada, pendiente de archivar».
  Y las reglas de contenido que ya existen para ops (aceptación, estructura del hito, formato de `done/`), corridas
  sobre cada alcance con su `base`.
- **El reparto**: lo de la persona que corre `check` va a `errors`. Lo de otra va a `warnings`, con su dueño adelante
  («`beto`: teams/pagos/backlog/beto.cobros.md — …»). Así `planning-drift` frena sólo por lo propio sin tocar el guard.
  Lo ajeno roto que bloquea algo propio también es aviso, con su dueño (decisión 2).
- **`está en BACKLOG y DONE`** (`contracts.js:237`): sigue error para un hito de ops, también con la clave, porque
  `ops done` todavía lo edita (`done.js:111`). Para un hito del árbol es la regla 6. Se decide acá: la regla 2 de la
  sección 7 habla del hito del árbol.

**Pruebas**, en un árbol de dos personas, como el de la medición:

- Cada fila de la tabla de arriba salvo las dos de slugs (604), como `ana`: lo propio sale con `✗` y exit 1, lo de `beto` sale con `⚠ beto: …` y exit
  0. Las mismas como `beto` dan vuelta el reparto.
- `planning-drift` con la entrada de un `Stop`: con el archivo de `beto` roto, `[0]` y el aviso en la salida de `check`;
  con el propio roto, `[2]`. Es la prueba de la quita de la sección 11.
- La salida de `check` **antes y después, lado a lado**, sobre la misma instancia sin la clave, con un hito de ops en
  BACKLOG y DONE: idéntica, `✗ cerrada: está en BACKLOG y DONE`. Y con la clave, el mismo hito de ops sigue siendo error
  y uno del árbol pasa a `⚠ … cerrada, pendiente de archivar` (sección 11, tercera fila).

**Mutaciones declaradas** (R29), en una copia:

- Mandar lo ajeno a `errors`: se pone roja «el archivo de beto roto no frena a ana», en `check` y en `planning-drift`.
- Mandar lo propio a `warnings`: se pone roja «el propio roto sale con exit 1».
- Leer los alcances de la vista en vez del árbol entero: se pone roja «el archivo de `beto` roto sale como aviso en el
  `check` de ana» cuando ese archivo está en `people/beto/`, que la vista de ana no lee.
- Devolver el error de `contracts.js:237` para el hito del árbol: se pone roja la del aviso «pendiente de archivar».

**Sin la clave `tasks`**, la salida de `check` y de `planning-drift` es la de hoy: el validador no corre, y ni la regla de
slug ni la de inbox aceptan el prefijo.

## Decisiones

1. **Decidido el 2026-11-27: `owner` es opcional en `people/<p>/backlog/` y, si está, coincide con la carpeta; en
   `teams/` y `global/` es obligatorio.** La sección 7 lo pone en el frontmatter de todo hito, y para inbox y `human/`
   acepta la carpeta como dueño. Hoy ningún hito propio lo trae: `promote` no lo escribe y el backlog no lo parsea
   (`engine/planning/backlog.js` no tiene `owner`), y los workflows del 569 escriben hitos propios sin él. Exigirlo en la
   carpeta propia pondría en rojo cada hito que un agente escribe y frenaría `planning-drift` sin proteger nada que la
   carpeta no diga ya.
2. **Decidido el 2026-11-27: lo ajeno roto que bloquea algo propio es aviso, con su dueño.** Por ejemplo, una tarea propia
   que depende de una de un hito ajeno con aceptación rota; el plan dice «lo ajeno es aviso» sin ese borde. La tarea
   propia sigue bloqueada por la regla de dependencias que ya existe, que no cambia.

## Tradeoffs

- **Recorrer el árbol entero en cada `check`**, y `planning-drift` lo corre en cada `Stop`. Las reglas de este caso
  validan cada archivo por su cuenta; lo que obliga a leerlo todo junto es la unicidad, y su medición de tiempo, que
  decide si va sólo en `sync`, viaja con ella, en el 604. Si la medición del 604 lleva la unicidad sólo a `sync`,
  este validador puede igual recorrer el árbol entero para el reparto; el número del 604 dice si eso también cuesta.
- **Un aviso ajeno que sale siempre se termina ignorando** (R26). Con sesenta personas, un archivo roto de una sale en las
  sesiones de las cincuenta y nueve. Se acota a una línea por dueño con el conteo, no una por archivo, y se comprueba
  con un árbol de tres archivos rotos de `beto`: una sola línea.
- **El texto de error reusado** de ops es lo que lee `repairable` (`run.js:62-70`) para mandar a reparar una entrada de
  `done/` (`/^\s*✗ done\//`). Una entrada ajena del árbol con el mismo prefijo dispararía ese texto para algo que la
  sesión no puede tocar. Las ajenas salen como `⚠`, así que no matchean. Va una aserción.
- **Dependientes**: `test/planning/view.test.js` y `test/planning/tree-writes.test.js` arman hitos propios sin `owner` y
  árboles que hoy pasan `check`. Con la decisión 1 siguen pasando; sin ella, todos se ponen rojos. El conteo de
  pruebas antes y después lo dice.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b, 2026-11-27: la medición de lo que hace `check` hoy con un archivo ajeno roto, uno
propio roto, un slug repetido y una tarea en BACKLOG y DONE, en un banco de `/var/tmp` con el árbol montado de verdad.

## Relacionados

- 567, la vista (`V.errors`) y la unión de `done/`; 568, que deja la tarea propia cerrada en su hito; 569, los workflows
  que escriben hitos propios sin `owner`; 566, el registro con el que se resuelve el dueño; 570 y 571, sin cambio.
- 604, partido de éste: la unicidad de slugs, con su medición de tiempo.
- 588 y 603, que montan el árbol que esto valida y comprueban que sea el árbol.
- 586 y 587, el punto 4, sin dependencia directa.
- 590 y 598, `ops tasks sync` (punto 6), que corre este validador sólo sobre lo propio que cambió.

## Cierre

Se hizo `engine/planning/tree-check.js` (195 líneas), que exporta `check(dir, me, { epics, roles, registry })`, y lo
llama `check` desde `engine/cli/validate.js:285-289` sólo con el árbol montado y un «yo» resuelto. Sin «yo», la vista ya
deja un error de arriba (`engine/planning/view.js:101-121`). Para reusar las reglas de ops archivo por archivo, tres
refactors que no cambian la salida de ops:

- `milestoneErrors` y `SHARED_SLUG` en `contracts.js:66` y `:141`;
- `backlogFileErrors` en `structure.js:71`;
- `misnamed` en `inbox.js:61`.

Contra el caso:

- **El validador, llamado sólo con la clave, sobre el árbol entero y no la vista**: se hizo. `scopes()` recorre
  `people/*`, `teams/*` y `global/`, `root()` mira `claims/` y `done/` de la raíz, y `aggregates()` todo el árbol salvo
  `.git`, `archive/` y `scratch/`. Lo de la carpeta de otra persona, que la vista no lee, sale (prueba 3, mutación 3).
- **El dueño de cada archivo**: se hizo. La carpeta en `people/<p>/`, el prefijo `<p>.` en `teams/` y `global/`
  (`ownerOf`, `tree-check.js:45`), el campo `owner` en `claims/` y `done/` de la raíz. Lo que no tiene dueño legible es
  error para quien corre `check`. La revisión lo midió con un archivo compartido sin prefijo, un agregado fuera de una
  carpeta de persona, `done/` o `claims/` sin `owner` y un no-`.md` en `human/` compartido: los cinco frenan a todos. Es
  lo que el caso decidía, y abajo va lo que cuesta.
- **Regla 1, un archivo por cosa**: se hizo. En `backlog/` es un solo hito con el nombre del archivo, con prefijo en lo
  compartido, con el texto de ops (`tiene que tener un solo hito, ## Hito <nombre> — <Título>`). En `inbox/` y en
  `done/`, una entrada por archivo (`tiene N entradas; va una por archivo`). En `human/` se hizo distinto: queda el
  error de siempre de `HA.errors`, que no cuenta entradas porque cada archivo es una fila.
- **Regla 2, `owner`**: se hizo. Obligatorio en el hito compartido y en `claims/` y `done/` de la raíz. En
  `people/<p>/backlog/` es opcional y, si está, coincide con la carpeta. En lo compartido, si está, coincide con el
  prefijo. Una clave que el registro no conoce es aviso, también con lo suyo sano (prueba 7). En `people/<p>/claims/`
  se hizo distinto: no se valida, porque el dueño es la carpeta y el validador de reclamos de ops no corre en el árbol.
  Tampoco se validaba antes.
- **Regla 3, la clave adelante**: se hizo. Sin prefijo en lo compartido, «sin ella no tiene dueño». `SHARED_SLUG` acepta
  `<p>.<slug>` sólo con `shared`, y `misnamed` quita el prefijo sólo con `prefixed`. En la carpeta propia,
  `ana.punto` sigue siendo «hito con slug inválido» (prueba 4).
- **Regla 4, unicidad de slugs**: le tocaba a otro, el **604**.
- **Regla 5, sin agregados**: se hizo para `INBOX.md`, `HUMAN_ACTIONS.md` y `BACKLOG.md`. Se hizo distinto con
  «índices»: el plan no nombra un archivo, así que no hay qué buscar. Sin la clave, en ops siguen valiendo (prueba 5).
- **Regla 6, tarea en su hito y en un `done/` del árbol**: se hizo, como aviso «cerrada, pendiente de archivar». Cuenta
  el `done/` activo y el archivado (`closedIn`, `tree-check.js:157`, y la segunda mitad de la prueba 10).
- **Las reglas de contenido de ops por alcance**: se hizo. Estructura del hito, aceptación, `service`, `cast`, épica y
  formato de `done/` (`DE.doneEntryErrors`), cada una con su `base`. Las dependencias entre tareas se hizo distinto: no
  se validan en el árbol (Decisión 2, abajo).
- **El reparto**: se hizo (`split`, `tree-check.js:178`). Lo propio y lo de nadie van con su nivel, y lo de cada otra
  persona va en una sola línea: `<dueño>: <primer hallazgo> (y N más suyo(s) en el árbol de tareas)`, también sus
  avisos. `planning-drift` no se tocó: frena por el exit de `check`.
- **`está en BACKLOG y DONE`**: se hizo. Para el hito de ops sigue error, con la clave y sin ella. Hoy vive en
  `contracts.js:192`, que el caso citaba como `:237`. Para el hito del árbol `milestoneErrors` recibe `NOTHING_DONE` y
  sale la regla 6.
- **Prueba, cada fila de la tabla salvo las de slugs, como ana y como beto**: se hizo, en `tree-check.test.js` y en la
  prueba real. Dos filas se hicieron distinto de lo que el caso esperaba. «Dos hitos en `teams/pagos` sin prefijo» e
  «`INBOX.md` en la raíz y `HUMAN_ACTIONS.md` en `teams/pagos`» no tienen dueño, así que dan `✗` a los dos: no hay
  reparto que dar vuelta.
- **Prueba, `planning-drift` con la entrada de un `Stop`**: se hizo, en la prueba 11 por `execute` con `tools/ops.js` y
  el motor enlazado, y en el banco por `automatization/hooks/run-hook.sh`. Con lo ajeno roto da `[0]` y el aviso; con lo
  propio, `[2]`.
- **Prueba, antes y después lado a lado sin la clave y con ella**: se hizo (Lo corrido).
- **Mutación 1, lo ajeno a `errors`**: se hizo, roja. Caen 11 de 11, entre ellas la 1 («…no frena…») y la 11
  (`planning-drift`).
- **Mutación 2, lo propio a `warnings`**: se hizo, roja. Caen 8, entre ellas la 2 y la 11.
- **Mutación 3, la vista en vez del árbol**: se hizo, roja, con `people/` filtrado a la carpeta de quien corre. Caen 4,
  entre ellas la 3 («…que la vista no lee…»).
- **Mutación 4, el error de `está en BACKLOG y DONE` para el hito del árbol**: se hizo, roja. Cae la 10.
- **Sin la clave `tasks`**: se hizo. `check` y `planning-drift` dan lo mismo con el motor de `HEAD` y con el árbol
  (Lo corrido). Los dos defaults (`shared = false`, `prefixed = false`) dejan la regla de slug y el aviso de inbox como
  estaban. La revisión lo midió también con defectos de los tres refactors: `check` en texto y en `--json` da idéntico.
- **Decisión 1**: se hizo. En la carpeta propia, sin `owner` no hay error (prueba 4, `nombre-mal.md`). Con otro `owner`
  es error para la dueña de la carpeta y aviso para el resto, como midió la revisión.
- **Decisión 2**: se hizo, y distinto en su segunda mitad. Lo ajeno roto del que depende algo propio sigue siendo aviso
  (prueba 9). «La tarea propia sigue bloqueada por la regla de dependencias que ya existe»: `dependencyErrors`
  (`contracts.js:105`) no corre sobre el árbol. Así que `check` no dice nada de una tarea del árbol que depende de una
  que no existe. Si `context` igual la retiene no se midió (Sin probar).
- **Tradeoff, recorrer el árbol entero en cada `check`**: se hizo lo que este caso podía medir. La revisión armó un
  árbol sintético de 4280 archivos (60 personas × 20 hitos de 6 tareas, 10 de inbox y 3 humanas cada una, más 300 en
  `done/` y 2000 archivadas) y midió 178, 140 y 136 ms. La unicidad y su medición siguen en el 604. `closedIn` lee todo
  `archive/` y crece sin tope, y `V.done` ya lo leía, así que se paga dos veces; salió al 604, en sus Tradeoffs.
- **Tradeoff, el aviso ajeno que sale siempre (R26)**: se hizo. Es una línea por dueño con el conteo, y con tres
  archivos rotos de beto sale una sola (prueba 8 y la prueba real). Lo que el tradeoff no preveía es que lo de nadie no
  se agrupa y frena a todos. Abajo va con lo que el enunciado no preveía.
- **Tradeoff, `repairable` y el prefijo `✗ done/`**: se hizo. La entrada propia de `done/` del árbol conserva
  `✗ done/…` y dispara el consejo; la ajena sale `⚠ beto: done/…` y no lo dispara. Las aserciones están en la prueba
  11: `:239` lo pide para beto y `:244` lo niega para ana. La mutación 1 la pone roja.
- **Tradeoff, dependientes**: se hizo distinto, y la predicción del caso era falsa. Con la decisión 1 no alcanzó: los
  fixtures de `view.test.js` y `tree-writes.test.js` hubo que cambiarlos. Sin `owner` el hito compartido se ponía rojo,
  y la entrada de `done/` de `view.test.js` (`## slug` + `- fecha:`) no pasaba `doneEntryErrors`. Sin el ajuste caían
  2 pruebas. Con él, `view`, `tree-writes` y `tree-boundary` dan 22 antes y 22 después. Los fixtures nuevos con el
  motor de `HEAD` pasan 13 de 13, así que el fixture no es lo que las pone en verde. Se corrigieron los fixtures en
  vez de aflojar la regla.
- **Prioridad**: la segunda mitad del punto 5 de la fase 1b existe. `ops tasks sync` (590 y 598) tiene qué correr, pero
  `TC.check` recorre el árbol entero y no tiene forma de acotarse «sólo a lo propio que cambió». Eso le toca al
  590/598.

Lo corrido:

- La prueba real, `589-repro.sh` del scratchpad. Es un banco sidecar de `ops init` en `/var/tmp`, con el motor enlazado,
  `automation install claude` para el shim de hooks, la clave, ana y beto en `pagos` y la huérfana `tasks` montada como
  worktree. `planning-drift` corre por `run-hook.sh` con la entrada de un `Stop`. La línea de base, con el motor de
  `HEAD` `654d1b9a` (`589-baseline.out`, 15:30 −0500), da `✓ planning válido` y exit 0 en todas las filas del árbol,
  como ana y como beto, con `planning-drift [0]`. Sólo el hito de ops en BACKLOG y DONE da `✗`. Después, con el árbol
  (`589-after.out`, 15:43:34 −0500), corrió después del último cambio al motor (15:43:03). Los `##` van como `==`, y
  van recortadas las filas que repiten forma:

```
== ajeno roto (beto, teams/pagos)
  como ana:
    ⚠ beto: teams/pagos/backlog/beto.cobros.md — BACKLOG cobrar: falta aceptación explícita o criterio heredado
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
    exit=0
    planning-drift [0]
  como beto:
    ✗ teams/pagos/backlog/beto.cobros.md — BACKLOG cobrar: falta aceptación explícita o criterio heredado
    exit=1
    planning-drift [2] BLOQUEADO: Planning o integraciones quedaron desalineados
== propio roto (ana, people/ana)
  como ana:  ✗ people/ana/backlog/roto.md — … exit=1, planning-drift [2]
  como beto: ⚠ ana: people/ana/backlog/roto.md — … exit=0, planning-drift [0]
== ajeno roto en people/beto (la vista de ana no lo lee)
  como ana:  ⚠ beto: people/beto/backlog/roto.md — BACKLOG pulir: … exit=0
== tres archivos rotos de beto
  como ana:
    ⚠ beto: people/beto/backlog/c.md — BACKLOG xc: falta aceptación explícita o criterio heredado (y 2 más suyo(s) en el árbol de tareas)
    exit=0
  como beto: tres ✗, exit=1
== con la clave: el hito de ops en BACKLOG y DONE, y ordenar en su hito del árbol y en done/ del árbol
  como ana:
    ⚠ people/ana/backlog/propio.md: ordenar está en su hito y en done/ordenar.md: cerrada, pendiente de archivar
    ✗ cerrada: está en BACKLOG y DONE
    1 error(es), 1 advertencia(s)
    exit=1
```

  Antes y después lado a lado están en `589-before-after.diff`.
- Sin la clave, en ese mismo banco, con un hito de ops en BACKLOG y DONE. `check` con el motor de `HEAD` y con el árbol
  dio `589-baseline-nokey.out` y `589-after-nokey.out`, idénticos (`cmp`). En este cierre se repitió sumando
  `planning-drift` (`589-repro-drift-nokey.sh`, `git archive HEAD` contra el árbol, 15:56 −0500). `diff` da idénticos:

```
== un hito de ops en BACKLOG y DONE
  como ana:
    ✗ cerrada: está en BACKLOG y DONE
    1 error(es), 0 advertencia(s)
    exit=1
    planning-drift [2] BLOQUEADO: Planning o integraciones quedaron desalineados
  como beto: (lo mismo)
```

- El rojo previo: las 11 pruebas nuevas contra el motor de `HEAD`. En la construcción dieron 0 de 11
  (`589-red-head.out`, 15:33). La prueba cambió después (15:45), y en este cierre se repitió con la versión final sobre
  una copia de `git archive HEAD`. Dio `tests 11`, `pass 0`, `fail 11` (`589-red-head-final.out`, 15:53).
- Las cuatro mutaciones, `589-mutations.sh`, en copias de `ops copy` que antes dieron `pass 11 fail 0`. En la
  construcción corrieron a las 15:44 (`589-mutations.out`). Se repitieron en este cierre sobre la prueba y el motor
  finales (`589-mutations-final.out`, 15:54) y dieron lo mismo:

```
== ajeno-a-errors          pass 0   fail 11   (1 a 11)
== propio-a-warnings       pass 3   fail 8    (1, 2, 3, 4, 5, 6, 8, 11)
== vista-en-vez-del-arbol  pass 7   fail 4    (2, 3, 8, 10)
== backlog-y-done-error    pass 10  fail 1    (10)
```

- La revisión independiente corrió las 7 pruebas pedidas (56/56) y las de `check` de ops: `planning`, `human-files`,
  `claims`, `people`, `lines`, `hooks/known-red`, `inbox-entries`, `backlog`, `backlog-split`, `contract`, `contracts` y
  `hooks/run*`. Dieron 72/72 y 68/68. Midió también los bordes de arriba y el costo. La evidencia no trae su salida.
- `npm run ci` en este cierre, sobre el árbol actual (`589-ci-final.out`): rc=0, `tests 2090`, `pass 2090`, `fail 0`, y
  «162 archivo(s) en su piso o por encima». Empezó a las 15:54:19 y terminó a las 15:55:53 −0500, después del último
  cambio (15:45:07). `tree-check.js` mide 97.95/96.97/95.92, sin cubrir 99-102, el aviso «no es una sección» de
  `inbox()`. Su piso es 97/96/95.

Lo que el enunciado no preveía:

- Que los fixtures dependientes tuvieran que cambiar (el tradeoff «Dependientes», arriba).
- Que lo de nadie frene a todos sin agruparse. Un `INBOX.md` en `teams/pagos/` o un archivo compartido sin prefijo
  pone en rojo `check` y `planning-drift` de las sesenta personas, que es la forma que el tradeoff de R26 quería evitar.
  Está decidido así porque no hay a quién atribuirlo.
- Que un archivo propio con un prefijo inventado, que no es clave del registro, salga de los errores de todos. Su
  defecto va a la línea de esa clave como ajeno, y queda sólo el aviso «zeta: no está en people.json…». Lo midió la
  revisión. Anotado sin arreglar.
- Que un archivo compartido sin prefijo y con `owner:` siga siendo de nadie: el `owner` podría servir de dueño de
  respaldo. Anotado.
- Que en `inbox()` del árbol una entrada sin nombre cuente como «0 entradas» y dé error. Pasa lo mismo con un
  `README.md` dentro de una sección, que en ops calla. Anotado.
- Que las dependencias entre tareas no se validen en el árbol (Decisión 2).
- Que la puerta de idioma pidiera declarar `aggregates` en `test/support/english-words.txt` y renombrar `hito` y `BETO`
  en la prueba (`milestone`, `OTHER`).
- Que `coverage:update` reescribiera `coverage-baseline.json`: quedó sólo la entrada de `tree-check.js` y el resto se
  restauró (`589-coverage-baseline.orig.json`).
- Que `closedIn` y `V.done` lean `archive/` dos veces (arriba).

- Anotado por el contraste, sin arreglar: el aviso «cerrada, pendiente de archivar» de `backlog()`
  (`tree-check.js:87-89`) dice siempre `en done/<slug>.md`, aunque la entrada esté en `archive/<fecha>/done/` o en un
  archivo con otro nombre. Es un texto que engaña, no un defecto del reparto.

**Sin probar:** lo que sigue.

- Si `context` retiene una tarea del árbol que depende de una ajena rota o inexistente.
- `planning-drift` con dos motores distintos en un banco: la revisión no lo comprobó.
- El costo sobre un árbol real con historia, más allá del sintético de 4280 archivos.
- Ninguna sesión con modelo. Codex, Gemini y Antigravity no aplican de otra forma: es `check`, y el guard es el mismo
  `run.js`.

### Lista de cierre

1. hecho: la línea de base es `589-baseline.out`, con el motor de `HEAD` `654d1b9a`: todo `✓`, exit 0 y `[0]`; sólo el
   hito de ops da `✗`. Sin la clave, `589-baseline-nokey.out`.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo, 11 de 11 contra `HEAD` en la construcción y otra vez con la prueba final en este cierre
   (`589-red-head-final.out`). El verde: `npm run ci`, 2090 de 2090.
4. hecho: las cuatro mutaciones del caso, en copias de `ops copy` en verde antes, todas rojas, y repetidas sobre el
   código final. No sobrevivió ninguna.
5. hecho: dos cosas son quitas.
   - El reparto: lo ajeno ya no da `✗`.
   - «está en BACKLOG y DONE» para el hito del árbol.

   Están lado a lado en `589-before-after.diff`. Sin la clave, `check` y `planning-drift` dan idéntico con los dos
   motores. Los tres refactors son un reemplazo, y la revisión los comparó con `HEAD` en texto y en `--json`. Las
   aserciones de ausencia son dos:
   - `deepEqual(lines(ana.said, '✗'), [])` en la prueba 1;
   - `doesNotMatch(/ordenar: está en BACKLOG y DONE/)` en la 10.

   Las dos pruebas caen con las mutaciones 1 y 4, y el contraste del cierre vio cada línea roja sola: en la prueba 1, con
   la mutación 1 y quitadas las aserciones del exit (línea 57) y del `⚠` (58, que cae antes), cae la 59 con `['✗ beto:
   teams/pagos/backlog/beto.cobros.md — …']` contra `[]`; en la 10, con la mutación 4 y quitada la del exit (205), cae la
   208 porque aparece `✗ people/ana/backlog/propio.md — ordenar: está en BACKLOG y DONE`.
6. hecho: un banco sidecar real de `ops init`, con git real y el hook por `run-hook.sh`, sin dobles. Se midió que el
   `✓ planning válido` con el árbol roto se fue y que aparecen `✗` y `⚠`. Corrió después del último cambio al motor.
7. no aplica: no depende de un modelo ni de un runner. `planning-drift` corrió por el shim real de hooks, que es lo que
   el caso pide.
8. hecho: lo que corrió y lo que no.
   - Corrieron: cada fila de la tabla menos las dos de slugs, la carpeta ajena que la vista no lee, los tres archivos
     de beto, BACKLOG y DONE con y sin la clave, `planning-drift` con la clave y sin ella, el archivado, y los bordes de
     la revisión.
   - No corrieron: `context` con la dependencia, `planning-drift` con dos motores, ni un árbol real grande.

   Lo que corrió antes del último cambio a la prueba (el rojo y las mutaciones) se repitió en este cierre.
9. hecho: dos de cada cosa.
   - Dos personas, cada una como dueña y como ajena.
   - Dos alcances: `people/` y `teams/`.
   - Dos motores: `HEAD` y el árbol.
   - Dos `done/`: el activo y el archivado.
   - Dos lugares del hito en BACKLOG y DONE: ops y el árbol.
10. hecho: los dependientes.
    - Los fixtures de `view.test.js` y `tree-writes.test.js`, corregidos; con `tree-boundary` dan 22 y 22.
    - `repairable` (`run.js:62`), con su aserción.
    - Las pruebas de `check` de ops: 72/72 y 68/68.
    - La puerta de idioma y el piso de cobertura.
    - Las citas del caso que se movieron: `contracts.js:237` hoy es `:192`, y `inbox.js:55` hoy es `misnamed` en `:61`.
    - El 604 usa el reparto, y el 590/598 necesita acotarlo.
    - El CHANGELOG de 0.125.0 nombra el 589.
11. hecho: una revisión independiente, «aprobar con correcciones», sin nada que impida entregar el código. Se lanzó
    después de que el constructor terminó y entregó su informe, así que revisó el código final, con los cambios de las
    15:43 y 15:45 incluidos. Sus correcciones son de este cierre (el Tradeoff «Dependientes» y lo anotado abajo). El
    contraste del cierre lee además el código como pasada independiente.
    De esa revisión no quedó la salida ni la hora; a favor consta que cita las líneas 222-244 de la prueba final. El
    contraste leyó `tree-check.js` entero sin hallar nada que impida entregar.
12. hecho: la pasada se rehízo en este cierre, uno por uno, sobre los comentarios que agrega el diff (los que se
    movieron sin cambio no cuentan).
    - Ciertos y en su lugar: el de `validate.js:284`, contrastado con `view.js:101-121`, donde cada camino sin «yo» deja
      su error. Y el de `human()`: `HA.errors` empieza cada línea por `human/<archivo>`, y `revivedRows` no llega
      porque las filas van filtradas a las de archivo. Las citas «plan, sección 7, regla 5» y «sección 10» se abrieron
      en `docs/plans/large-teams.md:307` y `:503-508`.
    - Opinable, sin cambio: el prefijo `[a-z0-9][a-z0-9_-]*` vive en tres lugares, `SHARED_SLUG`, `PREFIXED` y el
      `replace` de `misnamed`. El comentario de `PREFIXED` apunta al primero, y el de `misnamed` no apunta a ninguno.
      Es un hecho repetido en código (R7), no una razón repetida.
    - Opinable, sin cambio: en la prueba, los de `:78`, `:189` y `:221` repiten casi el nombre de la prueba que
      encabezan, aunque cada uno suma su fuente («la vista de ana no lee», «Decisión 2», «sección 11»). El de `:100`
      repite el encabezado de `tree-check.js`.
    - No se tocó código, como pedía este cierre.
13. hecho: `npm run ci` sobre el árbol actual, rc=0, 2090 de 2090, 162 archivos en su piso. Empezó a las 15:54:19 y
    terminó a las 15:55:53 −0500, después del último cambio. Los dos archivos nuevos están stageados (`A`).
14. hecho: el cierre recorre:
    - el validador, el dueño y las reglas 1 a 6;
    - las reglas de contenido y el reparto;
    - BACKLOG y DONE;
    - las tres pruebas y las cuatro mutaciones;
    - «sin la clave»;
    - las decisiones 1 y 2;
    - los cuatro tradeoffs y la prioridad.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
