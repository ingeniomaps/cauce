---
caso: 609
titulo: ops runners y check buscan los commits de una tarea en task/<slug>, y autobuild la commitea en otra rama
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 609 — `ops runners` dice «sin commits en su rama» sobre una tarea commiteada, porque busca `task/<slug>` y `autobuild` renombra o elige otra

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: no frena nada. Pero da una pista falsa justo en la salida
que la parada `review-not-ready` manda a leer, y pasados tres días `check` avisa que una tarea viva «no tiene commits» y
que se mire si sigue viva. Sube a alta si una persona suelta o reasigna una tarea por ese aviso.

## Resumen

`ops runners` y el aviso de reservas quietas de `check` buscan el último commit de una tarea en `task/<slug>`, que es la
rama que arma `ops worktree`. `autobuild` no deja el trabajo ahí. En un árbol de tarea renombra la rama a
`<tipo>/<slug>` antes de commitear. En el checkout corta `<tipo>/<slug>` si está en una rama viva, o commitea en la rama
no viva en la que esté. Para cualquier tarea que construyó `autobuild`, los dos comandos miran una rama que no existe.

## Reproducción

Se vio con agentes reales en la corrida 3 del 605, el 2026-11-28. Fue en un banco sidecar de `ops bench sidecar` con la
receta del 601, donde el producto estaba en la rama `work/sumas`. Build commiteó ahí `7c4d361 feat: add sumar function
to add two numbers`, con `Task: sumar`. Después, la sesión de review corrió `ops runners planning`:

```
<banco>/m1  sumar  (ana, desde 2026-11-29; sin commits en su rama)

1 runner(s) con trabajo abierto al 2026-11-29. Retomá uno usando su id, o arrancá con uno propio.
```

La sesión leyó «sin commits» como que la tarea no estaba lista.

Sin modelo, el 2026-11-29, con el motor del árbol de hoy, en un banco de `node engine/cli/ops.js bench sidecar
--force`, desde `ops/` y con `CAUCE_RUNNER=probe609`:

```
node tools/ops.js claim planning tarea-medida
git -C ../app switch -c feat/tarea-medida      # y un commit con «Task: tarea-medida»
node tools/ops.js runners planning
git -C ../app switch master && git -C ../app branch -m feat/tarea-medida task/tarea-medida
node tools/ops.js runners planning
```

```
--- rama feat/tarea-medida, con Task: tarea-medida
877d6d5 feat: x (HEAD -> feat/tarea-medida)
probe609  tarea-medida  (ana@example.com, desde 2026-11-29; sin commits en su rama)
--- control: la misma rama renombrada a task/tarea-medida
probe609  tarea-medida  (ana@example.com, desde 2026-11-29; último commit 2026-11-29)
```

El mismo commit cuenta o no según el nombre de la rama.

## Causa raíz

- `engine/planning/claims.js:82-84`: `branchOf(slug)` devuelve `task/<slug>`. El comentario dice que la escriben
  `worktree` al crearla y `check` al buscar, «y son la misma o el segundo mira una rama que nadie usa».
- `engine/cli/claims.js:262` (`runners`) y `engine/cli/validate.js:223` (la actividad que lee
  `engine/planning/claims.js:191-199`, con `STALE_DAYS = 3` en `:31`) pasan esa rama a `R.lastCommit`
  (`engine/core/repos.js:117-125`). Con la rama ausente, `git log` falla y devuelve vacío.
- `automatization/workflows/autobuild.js:450` manda renombrar la rama del árbol de tarea con
  `git branch -m <tipo>/<slug>`, que es justo la que `ops worktree` creó como `task/<slug>`
  (`engine/cli/worktree.js:77`). Y `:455-462` corta `<tipo>/<slug>`, o se queda en la rama no viva del repositorio.

`ops review` (`engine/cli/review.js:51`) y `ops review-take` (`engine/cli/review-take.js:147`) también suponen
`task/<slug>` por defecto, pero ahí la rama se nombra con `--branch` y la reserva la guarda.

## Fix propuesto

Buscar los commits de la tarea por su trailer y no por el nombre de una rama, y **sin excluir ningún tronco**:
`git log --all -F --grep='Task: <slug>' --format='%cs %(trailers:key=Task,valueonly,separator=%x2C)'`, y quedarse con
el primero cuyo valor sea exactamente `<slug>`, que es la misma búsqueda y la misma comparación con que commit-found
encuentra el commit (`autobuild.js:1946-1951`). Con la reserva en Review del modo de tareas, la rama que dice la reserva
va primero.

El `--not <tronco>` de `lastCommit` no sirve acá. Su tronco es la rama de HEAD (`repos.js:119-123`), y en la corrida 3
del 605 el checkout estaba **en** `work/sumas`, igual que en la sonda de arriba en `feat/tarea-medida`. También queda
ahí el camino de `autobuild` que corta `<tipo>/<slug>` en el checkout. Así, el tronco excluía justo el commit de la
tarea: lo midió el contraste del cierre del 605, en un repositorio desechable (`work/sumas` con HEAD ahí: salida vacía;
con HEAD en `master`: `2026-11-29`). Sin `--not` no hace falta: el trailer ya es propio de la tarea, y un commit
mergeado al tronco con ese trailer también es actividad suya. Medido el 2026-11-29 en un repositorio desechable: con
HEAD en `work/sumas` y en `master`, la búsqueda da `2026-11-29`, y para otra tarea sin commits, vacío.

**Esto cambia el fix de la primera versión del caso**, que llevaba `--not <tronco>`. La decisión no cambia: sigue sin
pedir una decisión de producto.

Alternativa: que `autobuild` deje la rama de la tarea en la reserva o en el WIP, y que `runners` y `check` la lean de
ahí. Es más preciso, pero suma un campo, y una tarea hecha a mano no lo tendría.

**Recomendación: el trailer, sin `--not`.** No pide decisión de producto: es lo que `commitPerTask` ya exige, y no
cambia ningún archivo de las instancias.

Mutación a declarar (R29): volver a buscar sólo en `branchOf(slug)`, o volver a excluir el tronco de HEAD, pone roja
una prueba con dos casos: el commit con el trailer en `feat/<slug>` con HEAD en `master`, y el mismo con **HEAD en la
rama de la tarea**. Los dos esperan «último commit» en `ops runners` y ningún aviso de reserva quieta en `check`. Un
slug que es prefijo de otro (`sumar` y `sumar-x`) cuida la comparación exacta.

## Tradeoffs

- **El costo de `--all`**: recorre todos los refs, una vez por reserva abierta, en `runners` y en cada `check`. En un
  repositorio grande con muchas reservas, `check` se hace más lento. Se mide con muchas reservas sobre un clon grande,
  como la R4-N2 del 605.
- **Un trailer en una rama ajena**: `--all` incluye las ramas remotas traídas, así que un commit de otra persona con el
  mismo slug contaría como actividad. Los nombres del árbol son únicos (604), y dentro de ops también.
- **Sin `commitPerTask`** no hay trailer, y se vuelve a la rama por nombre, como hoy, con el mismo tronco de HEAD: el
  hueco de la corrida 3 queda ahí. Si importa, el tronco sale de la rama viva (`runner.liveBranches`, o `main` y
  `master`) y no de HEAD.

## Contexto de descubrimiento

Corrida 3 del caso 605, 2026-11-28. Lo inesperado (b) de su informe decía «no verifiqué la causa». Se comprobó en el
código al escribir el 608.

## Relacionados

- 608: la misma corrida, y la parada que manda a leer `ops runners`.
- 307 (una rama por tarea, que introdujo `<tipo>/<slug>`).
- 605 (`review-take` toma la rama de la reserva, que ya está nombrada).
