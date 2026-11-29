---
caso: 609
titulo: ops runners y check buscan los commits de una tarea en task/<slug>, y autobuild la commitea en otra rama
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 609 — `ops runners` dice «sin commits en su rama» sobre una tarea commiteada, porque busca `task/<slug>` y `autobuild` renombra o elige otra

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: no frena nada. Pero da una pista falsa justo
en la salida que la parada `review-not-ready` manda a leer, y pasados tres días `check` avisa que una tarea viva «no
tiene commits» y que se mire si sigue viva. Sube a alta si una persona suelta o reasigna una tarea por ese aviso.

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

## Cierre

Se construyó la recomendación del caso: el trailer, sin `--not`, con la rama por nombre como respaldo. No apareció
ninguna decisión de producto. Es motor puro, sin modelo: lo que cambia es lo que `ops runners` y `check` le preguntan a
git, y `autobuild.js` no se tocó. Se cerró después del contraste del cierre, de aplicar sus correcciones y de
`npm run ci` sobre el código final.

- `engine/core/repos.js:143-166`: `taskActivity(opsRoot, claims, branchOf, since)` agrupa las reservas por repositorio
  y hace una sola búsqueda por repositorio, `git log --all [--since=<día>T00:00:00Z] -F --grep='Task: <slug>' …
  --format='%cs %(trailers:key=Task,valueonly,separator=%x2C)'`, y cuenta sólo un valor que sea exactamente un slug
  pedido. Consulta además siempre la rama por nombre con `lastCommit` y se queda con la fecha mayor.
- `engine/core/repos.js:120-129`: `lastCommit` pasa la rama después de `--end-of-options` y excluye el tronco con
  `^<tronco>` en vez de `--not <tronco>`.
- `engine/planning/claims.js`: `read` lee `branch:` (`:117`); `taskBranch(claim)` (`:93-98`) devuelve esa rama sólo si
  no empieza con `-` y `git check-ref-format --branch` la devuelve igual, y si no, `task/<slug>`; `activitySince`
  (`:203-208`) da el `started` válido más viejo menos un día, o nada si cae antes de 1970; `warnings` (`:217`) no cuenta
  lo anterior a `started` (`:226`) y dice «no hay commits de la tarea desde que se tomó».
- `engine/cli/claims.js:261` y `:268` (`runners`): `taskActivity` sin corte, y «sin commits de la tarea».
  `engine/cli/validate.js:222` (`check`): `taskActivity` con `CL.activitySince(held)`.
- Pruebas: `test/planning/task-activity.test.js`, nueva, con 9; y el texto nuevo en `test/planning/worktree.test.js`,
  `test/planning/claims-offer.test.js` y `test/cli/claims-tree.test.js`, donde la de `claims-tree` sigue siendo una
  aserción de ausencia.

Contra el caso:

- **Prioridad**, media: no se movió. La condición de escalada, que alguien suelte o reasigne una tarea por el aviso, se
  vuelve improbable con `commitPerTask`, porque el commit de la tarea ya cuenta en cualquier rama. Sigue posible en los
  dos huecos de «Anotado»: sin `commitPerTask` en una rama que no es `task/<slug>`, y bajo una punta con fecha vieja.
- **Resumen**: se hizo. Para una tarea que construyó `autobuild`, en `<tipo>/<slug>` o en la rama no viva donde estaba
  el checkout, `runners` da «último commit» y `check` no avisa, en sidecar y en embebido (abajo).
- **Reproducción**: se repitió sin modelo, con el motor de `HEAD` `69e0d3a5` en una copia y `609-repro.sh`
  (`609-baseline.txt`, 10:46; repetida idéntica byte a byte en `609-baseline-rerun.txt`, 11:10), y con el árbol final
  (`609-after.txt`, 11:30, y otra vez sobre el código final, `609-close-repro.txt`, 12:00, idéntica a la anterior salvo
  la ruta del banco). Sidecar, sin la clave `tasks`:

```
                                          HEAD                                  final
1. feat/<slug> con trailer, HEAD ahí      sin commits en su rama + aviso         último commit 2026-11-29, sin aviso
2. lo mismo, HEAD en master               sin commits en su rama + aviso         último commit 2026-11-29, sin aviso
3. work/sumas, HEAD ahí (corrida 3)       sin commits en su rama + aviso         último commit 2026-11-29, sin aviso
4. task/<slug> (control)                  último commit 2026-11-29, sin aviso    igual
5. sólo Task: <slug>-x (prefijo)          sin commits en su rama + aviso         sin commits de la tarea + aviso
6. task/<slug> sin trailer                último commit 2026-11-29, sin aviso    igual
```

  Embebido da lo mismo en 1, 2 y 4 (`609-before-after.diff`). Y con un `ops worktree` real (`609-worktree-probe.txt`,
  11:30, repetido con el motor final en `609-close-worktree.txt`, 12:00): `task/<slug>` sin trailer cuenta con
  los dos motores, y la rama renombrada a `feat/<slug>` con trailer, como hace `autobuild`, cuenta sólo con el final.
- **Causa raíz**: las citas, abiertas en el código de hoy.
  - `claims.js:82-84` es `:89`, y su comentario ya no dice que `check` busca ahí.
  - `claims.js:191-199` era `warnings`, que hoy está en `:217`; el mapa lo armaba `validate.js:221-225`, que hoy es
    `:221-222`. `STALE_DAYS` sigue en `:31`.
  - `cli/claims.js:262` es `:261`, y `repos.js:117-125` es `:120-129`.
  - `autobuild.js:450` y `:455-462` siguen iguales: el arreglo no cambia dónde commitea `autobuild`, sino dónde se
    busca. `worktree.js:77` sigue igual.
  - `review.js:51` sigue igual, y `review-take.js:147` es `:148`. Siguen suponiendo `task/<slug>` por defecto, y ahora
    `runners` y `check` leen además el `branch:` que `ops review` escribe en la reserva.
- **Fix propuesto**: se hizo, con cuatro diferencias que el enunciado no traía.
  - La rama por nombre se consulta siempre, no sólo sin trailer, y gana la fecha mayor (lo no previsto, abajo).
  - `check` corta la búsqueda por trailer con `--since`; `runners` no corta (abajo).
  - La rama de la reserva pasa por `taskBranch`, y no tal cual (abajo).
  - Las citas de commit-found: `autobuild.js:1946-1951` es `:1941-1955`. Es el mismo filtro (`-F --grep` y valor exacto
    del trailer), no la misma búsqueda: commit-found mira el HEAD o el commit traído, y ésta `--all`.
- **Mutación declarada**: se hizo, sobre el código final (`609-mutations-epoch.txt`, 11:52). Volver a `lastCommit` con
  `branchOf` en `check` (M6) pone rojas 4 de 9, entre ellas «el commit con el trailer de la tarea cuenta en cualquier
  rama, también con HEAD en ella», que trae HEAD en la rama, en `main` y en `work/sumas`. Volver a excluir el tronco de
  HEAD (M2) pone rojas 3, con esa misma. La comparación por prefijo (M3) pone roja «un slug que es prefijo de otro no se
  lleva los commits del otro».
- **Alternativa**, la rama en la reserva o en el WIP: no se hizo como campo nuevo. Lo que sí se hizo es leer el
  `branch:` que la reserva ya trae cuando la publica `ops review`.
- **Tradeoff, el costo de `--all`**: medido sobre un sintético de 100.400 commits y 403 refs, antes del corte
  (`609-cost-review.txt`): `check` pasaba de 332 a 857 ms con 20 reservas, y de 822 a 1961 con 100. Como `check` corre
  en el guard `planning-drift` en cada `stop`, eso empeoraba el guard, y se cortó (lo no previsto, abajo). Con el corte
  (`609-cost-since-final.txt`, 11:30), `check` con 20 reservas: 321 → 301 ms sobre historia vieja, 307 → 370 con
  reservas de hace 10 días y 297 → 552 con reservas de hace 40. `runners` no corta y no es camino caliente:
  230 → 676 ms con 20.
- **Tradeoff, un trailer en una rama ajena**: no se cambió. Las refs remotas aportan los commits de la tarea empujados
  desde otra máquina, que es lo que el caso pide, y la revisión 1 lo comprobó con el stash, un commit huérfano y un
  revert. Dos personas con el mismo slug no se corrieron: «Sin probar».
- **Tradeoff, sin `commitPerTask`**: no se cambió. Sin trailer se vuelve a la rama por nombre, ahora también la de la
  reserva, con el tronco de HEAD. El hueco de la corrida 3 queda ahí para una tarea hecha a mano en una rama que no es
  `task/<slug>`. Sacar el tronco de `runner.liveBranches` no se hizo: queda en «Anotado».
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 608: la parada `review-not-ready` manda a leer `ops runners`, que ahora muestra el commit de la tarea.
  - 605: el contraste de su cierre midió que `--not <tronco>` excluía el commit de la tarea; con eso cambió el fix.
  - 604: los nombres únicos del árbol son los que sostienen el tradeoff del trailer ajeno.
  - 307: no se tocó; la rama `<tipo>/<slug>` sigue igual.

Lo que el enunciado no preveía:

- **La inyección por `branch:`** (revisión 1). Leer `branch:` de la reserva y pasarlo a `git log` dejaba que una reserva
  con `branch: --output=<ruta>` vaciara ese archivo: verificado con la sonda A, archivo creado con 0 bytes, y uno con
  contenido truncado aunque `git log` salió con 128. Como `check` corre en el guard de `stop`, una reserva del `claims/`
  compartido vaciaba un archivo en la máquina de cada sesión del equipo. Dos defensas: `taskBranch` y
  `--end-of-options`. La prueba 4 se vio roja contra la versión anterior (`609-test-red-prev.txt`) y con M9 y M10.
- **La fecha mayor** (revisión 1). Con un commit con trailer, la rama ya no se miraba, así que un `Task:` de 2021 tapaba
  un arreglo de hoy sin trailer en `task/<slug>`: `runners` daba `2021-01-01` y `check` avisaba 2158 días. Y la primera
  fecha de `git log` dependía del orden de recorrido (un padre de 2030 y un hijo de 2021 daban `2021-01-01`). Ahora se
  consulta siempre la rama y gana la mayor. Las pruebas 5 y 6 se vieron rojas contra la versión anterior, y con M11 y
  M12.
- **El costo en el guard, con `--since`.** `check` corta la búsqueda por trailer en el `started` más viejo menos un día,
  a las `00:00:00Z`: una fecha sola git la lee con la hora actual y dejaba afuera la mañana de ese día (verificado en un
  repositorio desechable). El día de margen cubre un commit de UTC+14 (prueba 7, M14). `runners` no corta, porque un
  commit anterior a la reserva sigue siendo su último commit (M15). Que el resultado no cambia con el corte se comparó
  byte a byte contra el mismo motor sin corte, con 40 reservas desde hace 30 y desde hace 80 días
  (`609-since-same.txt`): idénticos. Salvo un caso, que la revisión 2 encontró: `--since` deja de recorrer un
  camino en el primer commit más viejo que el corte, así que un commit de la tarea bajo una punta con fecha de
  committer vieja no se ve (S1, en «Anotado»). `--since-as-filter` lo vería, y se midió
  (`609-since-as-filter-cost.txt`): 297-302 ms contra 77-80 con `--since` y 444-468 sin corte, con 11 días. Se quedó
  `--since`, y el caso está declarado en el comentario.
- **El texto nuevo del aviso.** Para que `check` no dependa de cuánto corte, `warnings` ya no cuenta lo anterior a
  `started`, y entonces dice «no hay commits de la tarea desde que se tomó» donde antes decía «último commit hace 40
  días» en una tarea tomada hace 10. Se ve sólo cuando todos los commits de la tarea son anteriores a la reserva, como
  al soltarla y volver a tomarla. Lo aceptó quien cierra; `runners` sigue mostrando ese commit. M16 pone roja la
  prueba 7.
  Los textos viejos «sin commits en su rama» y «la rama de la tarea no tiene commits» ya no están en `engine/`,
  `automatization/`, `template/` ni `test/` (grep); quedan sólo en casos cerrados que citan salidas de entonces.
- **El `started` inválido** (revisión 2). `started: 2020-00-01` pasa `DATE` y no es una fecha: `toISOString` tiraba
  `RangeError` y `check --json` salía con `EXIT 1 Invalid time value`, y con él el guard. `activitySince` lo descarta.
  La prueba 8 se vio roja contra la versión anterior (`609-test-red-date.txt`, `actual: 'Invalid time value'`) y
  con M19.
- **La época anterior a 1970** (revisión 3). Con `started: 0001-01-01`, `--since=0000-12-31T00:00:00Z` devolvía vacío en
  git, verificado con un commit de hoy, y apagaba la búsqueda por trailer de todas las reservas. Ahora, si la fecha
  calculada cae antes de 1970, no se corta. Prueba 9, roja contra la versión anterior (`609-test-red-epoch.txt`) y con
  M20. Al cerrar se comprobó `activitySince` a mano: `0000-01-01`, `0001-01-01`, `1970-01-01` y `2020-00-01` dan sin
  corte, `1970-01-02` da `1970-01-01`, `2020-01-01` da `2019-12-31` y `9999-12-31` da `9999-12-30`.
- **La versión de git.** `--end-of-options` entra en git 2.24.0 (documentado, `RelNotes/2.24.0.adoc:18` de las notas
  locales), y el motor ya pedía de hecho 2.31 por `rev-parse --path-format=absolute` (`RelNotes/2.31.0.adoc:39`, usado
  en `engine/planning/view.js:59`). No hay versión mínima de git declarada en ningún lado. Lo corrido es git 2.53.0
  (verificado, `git --version`). Con un git anterior a 2.24 la rama por nombre dejaría de contar sin avisar, y la
  búsqueda por trailer no se afecta: no se corrió.

Anotado, sin arreglar. Ninguno impide entregar.

- **S1**: un commit de la tarea bajo una punta con fecha de committer más vieja que el corte, como la de un import o un
  rebase que conserva fechas, no se ve en `check`; `runners` sí lo ve. El motor de `69e0d3a5` tampoco lo veía:
  `runners: alta=∅` y «la rama de la tarea no tiene commits» (`contraste-609-s1-head.txt`). Sonda
  `609-review-probe4-after.txt` (11:52): `runners: alta=2026-11-29`, `check: alta 9d: no hay commits de la tarea desde
  que se tomó`. Con la punta vieja en otra rama (S2) se ve.
- **El costo en el guard crece con la historia desde la reserva más vieja.** Una reserva olvidada de hace un año lo
  devuelve casi a la historia entera, con un techo cercano al de no cortar.
- **Preexistente**: `validate` acepta `started: 2020-00-01` sin error, y una reserva sin `started` válido no recibe
  nunca el aviso de quietud.
- **Un commit del tronco con el trailer cuenta como actividad**, como decía el caso.
- **Sin trailer, el respaldo usa el tronco de HEAD.** Sacarlo de `runner.liveBranches` cerraría el hueco de la corrida 3
  para las tareas hechas a mano.
- **Preexistente, igual que commit-found**: `Task:` con doble espacio o con la clave en minúscula no cuenta. `autobuild`
  no escribe esas formas (`autobuild.js:422` y `:2615`).

Lo corrido (scratchpad de la sesión, archivos `609-*` y `contraste-609-*`). El último cambio de comportamiento es de
las 11:50:52 (`engine/planning/claims.js`, el corte antes de 1970 y su comentario), con la prueba 9 a las 11:50:39. A
las 12:06-12:07 cambiaron sólo dos comentarios (punto 12).

- **La línea de base**, a las 10:46, y el plan escrito después de ella y antes del primer cambio (`609-plan.md`, 10:46).
- **El rojo**: contra `HEAD`, 2 de 3 de las primeras pruebas (`609-test-red-head.txt`, 10:49); la de prefijo pasa
  también con `HEAD`, que tampoco lo contaba, y la cuida M3. Cada ronda vio su prueba nueva roja contra la versión
  anterior: 4, 5 y 6 (11:08), 7 (11:23), 8 (11:41) y 9 (11:51).
- **Las mutaciones**: M1-M16, M19 y M20, rojas sobre el código final, en una copia de `ops copy` que estaba 9 de 9 en
  verde antes de mutar (`609-mutations-epoch.txt`, 11:52). M18, sin ningún corte, sobrevive: el corte es sólo costo, y
  eso lo sostiene `609-since-same.txt`. M17, que cortaba también la rama, sobrevivió en la ronda 2 y no ahorraba nada
  (373 contra 377 ms), así que se quitó del código. En los registros no hay ninguna M7.
- **Las sondas sin modelo**: la reproducción, el `ops worktree` real, las de las tres revisiones contra el árbol
  stageado y contra `HEAD` (`609-review-probe*.js` y sus `-after`), y al cerrar, sobre el código final, la reproducción
  y el `ops worktree` otra vez (12:00) y dos repositorios de producto en una misma pasada (`609-close-two-repos.txt`,
  12:02): con el motor final las dos reservas dan «último commit 2026-11-29» y `check` no avisa; con el de `HEAD`, las
  dos dicen «sin commits en su rama». Los bancos de la copia se borraron después de resolver la ruta.
- **Tres revisiones independientes** de subagentes que no construyeron (`609-review-1.md`, 11:05; `-2.md`, 11:39;
  `-3.md`, 11:50): aprobar con correcciones, aprobar con correcciones y aprobar.
- **La cadena de ci a mano**, sin `npm`, con todo stageado y después del último cambio al código: `check`,
  `automation check`, `integration check` y `dead-code` con exit 0 (`609-ci-part1.txt`, 11:52), y `coverage.sh` con exit
  0, 2276 de 2276 y 174 archivos en su piso (`609-ci-coverage.txt`, 11:57).
- **El contraste del cierre** (`contraste-609.md`, 12:10-12:20), de un subagente que no cerró. Rehízo el rojo contra
  `HEAD` (`contraste-609-red-head.txt`: 7 rojas y 2 verdes de 9; la de prefijo, sólo por el texto nuevo), M9, M14, M20
  y una M2' con `^HEAD` en la búsqueda por trailer, todas rojas en una copia 9 de 9 en verde
  (`contraste-609-mutations.txt`), la reproducción con los dos motores (`contraste-609-repro-{final,head}.txt`), S1 y S2
  con los dos motores y las pruebas del caso, 60 de 60, después de los dos comentarios. Trajo siete correcciones al
  cierre, aplicadas.
- **`npm run ci`** sobre el código final, con los dos comentarios corregidos (`609-npm-ci.txt`, 12:17): exit 0, 2276 de
  2276, 174 archivos en su piso.

**Sin probar:** lo que sigue.

- Una instancia con la clave `tasks`, y un `ops review` real que escriba `branch:` en `people/<yo>/claims/`: la prueba
  usa una reserva de ops, que se lee con el mismo `CL.read`.
- Dos personas o dos máquinas con commits del mismo slug.
- Un desfase de reloj real: el de la prueba 6 es una fecha de committer fijada.
- Un git anterior a 2.24.
- El costo sobre un repositorio real grande: lo medido es un sintético de 100.400 commits.
- Windows.

### Lista de cierre

1. hecho: `609-baseline.txt` (10:46), con `HEAD` `69e0d3a5` en una copia y `609-repro.sh`: los pasos 1, 2, 3 y 5 de
   sidecar y 1 y 2 de embebido dan «sin commits en su rama» y el aviso; los controles con `task/<slug>`, «último
   commit». Repetida idéntica byte a byte a las 11:10 (`609-baseline-rerun.txt`).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo, 2 de 3 contra `HEAD` (`609-test-red-head.txt`, 10:49) y cada prueba nueva de las rondas contra la
   versión anterior (`609-test-red-prev.txt`, `-since`, `-date` y `-epoch`, de 11:08 a 11:51). En verde, 9 de 9 en la
   copia antes de mutar (`609-mutations-epoch.txt`, 11:52) y 2276 de 2276 en la cadena de ci (11:57), las dos después
   del último cambio de comportamiento; y 2276 de 2276 en `npm run ci` (12:17), después de los dos comentarios.
4. hecho: M1-M16, M19 y M20 rojas sobre el código final (`609-mutations-epoch.txt`, 11:52), entre ellas las declaradas,
   M6 y M2 con la prueba 1, y M3 con la de prefijo. M18 sobrevive y se contesta: es sólo costo, y `609-since-same.txt`
   muestra la salida idéntica con y sin corte. M17 sobrevivió y lo que mutaba se quitó del código.
5. hecho: lo que se quita es «sin commits en su rama» y el aviso sobre una tarea commiteada fuera de `task/<slug>`. La
   aserción de ausencia es la prueba 1, que espera fecha y ningún aviso; se vio roja contra `HEAD` y con M1, M2 y M6.
   Los textos viejos: M13 los devuelve y pone rojas 2 pruebas, y `claims-tree.test.js:148` afirma la ausencia con
   el nuevo.
   Lado a lado, `609-before-after.diff` y la tabla de «Reproducción». El cambio de `--not` a `^<tronco>` con
   `--end-of-options` lo comprobó la revisión 2 en tres formas del tronco (E1-E3), con el mismo resultado.
6. hecho: bancos de `ops bench` en sidecar y embebido, sin dobles, y un `ops worktree` real, sobre el código final
   (`609-close-repro.txt` y `609-close-worktree.txt`, 12:00). Lo viejo se fue: los pasos 1, 2 y 3 pasaron de «sin
   commits en su rama» con aviso a «último commit» sin aviso.
7. no aplica: el cambio es motor puro, sin modelo ni runner. `runners` y `check` son el CLI y git, y `autobuild.js` no
   se tocó. La reproducción con agentes del caso, la corrida 3 del 605, se repitió por su mecanismo sin modelo.
8. hecho: corrieron sidecar y embebido; HEAD en la rama de la tarea, en `master` y en `work/sumas`; `ops worktree`; el
   prefijo; sin trailer, `task/<slug>` y la rama de la reserva; una rama con forma de opción; la fecha mayor en los dos
   órdenes; el margen de UTC+14; 13 formas de `started` en la sonda 4 (también `2020-00-01`, `0000-01-01` y
   `9999-12-31`); S1 y S2; el costo; y dos repositorios. No corrió lo de «Sin probar». Son posteriores al último cambio
   de comportamiento (11:50:52) las mutaciones y la sonda 4 (11:52), el ci (11:57) y las sondas del cierre (12:00 y
   12:02); después de los dos comentarios (12:06-12:07) corrieron las pruebas del caso (60 de 60), tres mutaciones y la
   reproducción en el contraste, y `npm run ci` (12:17). Son anteriores
   la línea de base y el rojo, que miden el motor de antes, y el costo, `609-since-same` y `--since-as-filter`, de
   11:29 a 11:40: los cambios posteriores sólo tocan `activitySince` para un `started` inválido o anterior a 1970, y
   para `2020-01-01` da `2019-12-31`, como antes.
9. hecho: dos de cada cosa. Dos modos, dos motores (`HEAD` y el final), tres HEAD, dos repositorios de producto en una
   pasada (`609-close-two-repos.txt`), dos reservas en las pruebas 2, 8 y 9, y 20, 40 y 100 reservas en el costo. Dos
   personas con el mismo slug no corrieron: «Sin probar».
10. hecho: los dependientes. Los tres textos de prueba se ajustaron. `lastCommit` no tiene más llamador que
    `taskActivity` (grep en `engine/` y `automatization/`). `branchOf` lo siguen usando `worktree.js:77`, `review.js:51`
    y `review-take.js:148`, sin cambio, y su comentario dejó de decir que `check` busca ahí. Los comentarios de
    `STALE_DAYS`, `warnings` y `validate.js` dejaron de decir «la rama». Los textos viejos no quedan en ningún
    consumidor (grep). Los argumentos de git con datos de planning los recorrió quien construyó: los `sha` de DONE pasan
    por `/^[0-9a-f]{7,40}\s/` y `review-take.js` valida la rama con `branchProblem`.
11. hecho: tres revisiones de subagentes que no construyeron. La 1 y la 2 trajeron dos y un bloqueante, corregidos y
    revisados por la siguiente; la 3 aprobó sin bloqueantes. La última corrección, la línea que no corta antes de 1970,
    con su comentario y la prueba 9, es posterior a la revisión 3 (11:50:02 contra 11:50:52) y la revisó quien cierra.
    Los dos comentarios del punto 12 (12:06-12:07) son posteriores a las tres revisiones: los corrigió y los revisó
    quien cierra.
12. hecho: la pasada de quien construyó sacó una razón repetida en `lastCommit`, y la puerta de comentarios otra en
    la prueba 7. Al cerrar se rehízo sobre el diff final y salieron dos. `claims.js:198` decía «HEAD tampoco lo veía» y
    pasó a «El motor anterior tampoco lo veía». El comentario de la prueba 7 repetía `activitySince` y se quitó.
    Después, `comments`, `language`, `repo`, `foreign-names`, `doubles` e `issues` dieron 38 de 38
    (`contraste-609-repo-gates.txt`).
13. hecho: la cadena de `npm run ci` corrida a mano, sin `npm`, con lo stageado y después del último cambio de
    comportamiento: los cuatro pasos con exit 0 (`609-ci-part1.txt`, 11:52) y `coverage.sh` con 2276 de 2276 y 174
    archivos en su piso (`609-ci-coverage.txt`, 11:57). Después cambiaron dos comentarios (punto 12), y sobre el código
    final corrió `npm run ci`: exit 0, 2276 de 2276, 174 archivos en su piso (`609-npm-ci.txt`, 12:17). Después
    cambiaron sólo el caso y el CHANGELOG, y sobre eso corrieron `issues.test.js`, `language.test.js` y
    `foreign-names.test.js`.
14. hecho: el cierre recorre el caso entero: Prioridad y su escalada, Resumen, Reproducción, las citas de Causa raíz, el
    Fix y sus diferencias, la mutación declarada, la Alternativa, los tres Tradeoffs, Contexto y Relacionados. Lo que no
    se hizo dice dónde queda, en «Anotado» y en «Sin probar».
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea
    `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Corregido» de 0.125.0.
