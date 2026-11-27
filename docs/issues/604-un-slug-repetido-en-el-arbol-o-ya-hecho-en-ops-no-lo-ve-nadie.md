---
caso: 604
titulo: un slug repetido en el árbol de tareas, o ya hecho en ops, no lo ve nadie y la tarea nace hecha
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 604 — `check` no comprueba que los slugs del árbol de tareas sean únicos, ni contra el `done/` de ops

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es la regla de unicidad de la sección 10 del plan de equipos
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
