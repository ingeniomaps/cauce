---
caso: 589
titulo: check no lee el árbol de tareas, así que ni lo propio roto frena ni lo ajeno roto se ve
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 589 — `check` da verde con el árbol de tareas roto, propio o ajeno

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es la segunda mitad del punto 5 de la fase 1b del plan de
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
