---
caso: 605
titulo: autobuild --role review no revisa una tarea que otra persona pasó a Review desde otra máquina
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 605 — `autobuild --role review` sólo revisa lo que quedó en el WIP de su propia máquina, así que la revisión entre personas es sólo a mano

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: el camino a mano existe (caso 601) y alcanza para el
piloto. Sube a alta si el piloto quiere que la revisión entre personas la haga `autobuild`, o si alguien revisa a mano
con un WIP propio y `check` le frena la sesión (el último punto del Resumen).

## Resumen

Desde el 601, quien construyó pasa la tarea a Review con `ops review … --pr <url>`, y quien revisa, en otra máquina, la
cierra con `ops done --reviewer`. Lo que no hay es la vuelta con `autobuild`. `--role review` exige el WIP local en
`phase: Review` con el mismo id de runner que el de quien construyó. Busca el commit en el repositorio del producto
de su máquina, lee la evidencia de Build del WIP de quien construyó, devuelve los hallazgos a ese mismo WIP y cierra con
`ops done` sin `--reviewer`. Desde otra máquina no tiene ninguna de las cinco cosas.

Y a mano hay un borde: si quien revisa escribe un WIP propio sobre la tarea ajena, `check` sale con error y `context`
le ofrece reservarla.

## Reproducción

Sin modelo, el 2026-11-28 a las 15:27, con el motor del diff del 601 (igual a `2b47e281`). Desde una carpeta vacía
bajo `/var/tmp`, con `ops` = `node <cauce>/engine/cli/ops.js`, los pasos que arma `machines(label, 'sidecar')` de
`test/support/tasks-bench.js`:

1. Un bare `ops.git` (rama `main`). `ops init m1/acme-ops --name acme --mode sidecar --no-install`, y en su
   `ops.config.json` la clave `"tasks": {"repo": "<carpeta>/ops.git", "branch": "tasks"}`.
2. `m1/acme-ops/organization/people.json`:

   ```
   {"people":{"ana":{"ids":["ana@example.com"],"teams":["pagos"]},
              "beto":{"ids":["beto@example.com"],"teams":["pagos"]}}}
   ```

3. En `m1/acme-ops`: `git init -b main`, commit de todo, `origin` al bare, `git push origin main`, y
   `ops tasks init .`.
4. En el árbol `m1/acme-ops-tasks`, `people/ana/backlog/propio.md` con este contenido, commit y
   `git push -u origin tasks`:

   ```
   ---
   order: 1
   ---

   ## Hito propio — propio

   - [ ] **dividir** [lite] — Hace dividir. _Aceptación: anda._ (service: api)
   ```

5. `git clone <carpeta>/ops.git m2/acme-ops` y, en `m2/acme-ops`, `ops tasks init .`.

Después, con `CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1` desde `m1/acme-ops`, y
`CAUCE_OWNER=beto@example.com CAUCE_RUNNER=b1` desde `m2/acme-ops`:

```
ana:  ops claim planning dividir
ana:  ops review planning dividir --pr https://forge.example.com/acme/api/pull/7
beto: ops tasks sync .
beto: ops context planning --json
beto: ops context planning
```

Salida, recortada a los campos que importan del JSON:

```
--- ana review: exit 0
✓ dividir publicada en Review: tu reserva dice rama task/dividir y PR https://forge.example.com/acme/api/pull/7
✓ publicado en el árbol de tareas: <sha>, 1 ruta(s)
--- beto context --json, sin WIP: {"task":null,"wip":null,"wipFile":"wip/b1.md","claimed":false}
--- beto context, sin WIP: exit 0
TASK   (sin tarea disponible)
```

Con `wip: null`, `--role review` para con `review-not-ready` («esta sesión no tiene una tarea en phase: Review en
…/wip/b1.md … Quien revisa usa el mismo id que quien construyó»). Eso se lee en el código
(`automatization/workflows/autobuild.js:1106-1112`) y **no se corrió con un agente**: hacerlo cuesta una corrida real
(unos USD 5 a 10) y la parada no depende del modelo.

El borde del WIP de quien revisa, sobre el mismo banco: lo midió la sonda `reviewer-wip` de la revisión 1 del 601 a
las 13:17, y se repitió a las 15:25 sobre el motor final con la misma salida. Después del `sync`, `beto` escribe a mano
`m2/acme-ops/planning/wip/b1.md`:

```
---
task: dividir
phase: Review
status: ACTIVE
started: 2026-11-28
---
```

y corre `ops check planning`, `ops context planning` y
`ops done planning dividir --fields <archivo> --reviewer`, con un archivo de campos completo:

```
--- beto check con WIP de revisión: exit 1
✗ wip/b1.md: dividir no existe en BACKLOG ni DONE
✗ wip/b1.md: el plan de dividir no tiene pasos que el motor pueda contar; se escriben `1. [ ] paso`
--- beto context: exit 0
TASK   dividir
WIP    Review · 0✓/0○
CLAIM  libre — tomala con `ops claim <planning> dividir`
--- beto --reviewer: exit 0
✓ ../acme-ops-tasks/done/dividir.md (owner ana, reviewer beto)
```

El segundo error es de la sonda, que escribe un WIP sin plan. El primero y el `CLAIM libre` son el defecto: la tarea es
de `ana`, y `ops claim` la negaría.

Lo que sí anda, medido en la corrida real 2 del 601: build y review en la **misma** máquina, con el mismo
`CAUCE_RUNNER`, de Triage a Closing, con `ops done` local.

## Causa raíz

- **Qué tarea toma**: `autobuild.js:1106-1112`. Sin WIP propio en `phase: Review` para el id de la sesión, para. Nada
  lista las reservas ajenas en Review: `context` de quien revisa no las nombra (arriba, `TASK (sin tarea disponible)`).
- **El commit**: `autobuild.js:1839-1858`, `git log --grep="Task: <id>"` en el repositorio del producto de esta
  máquina. La rama del PR no está ahí si no se trajo, y nada hace `fetch`.
- **La evidencia de Build**: `autobuild.js:1860-1862` copia `redFirst` y `discovered` de la sección «## Evidencia de
  Build» del WIP de quien construyó, que es local (plan, §6). Desde otra máquina salen vacíos, y QA y la crítica los
  usan.
- **Devolver los hallazgos**: `autobuild.js:1814-1826`, `handBack` escribe en «## Bloqueos» del WIP y lo pasa a
  `phase: Build`. Es el WIP de quien construyó, en su máquina.
- **El cierre**: `autobuild.js:2576-2581` dicta `ops done … --fields`, sin `--reviewer`. Sobre una tarea ajena, `done`
  se niega diciendo de quién es (601).
- **El WIP de quien revisa sobre una tarea ajena**: `engine/cli/validate.js:186-187` arma `treeSlugs` con
  `V.backlog(view)`, que es la vista de quien corre, y `engine/planning/contracts.js:268-269` da el error. `context`
  ofrece la reserva en `engine/cli/planning.js:342`.

## Fix propuesto

La forma depende de las decisiones de abajo. Lo que no depende:

1. **El WIP de quien revisa sobre una tarea ajena en Review no es error.** `treeSlugs` suma las tareas del árbol entero
   cuya reserva publicada está en Review (el lector `DP.treeTasks` del 593 y la lectura de `refs/remotes/origin/…` del
   601), y `context` dice «en Review de ana: cerrala con ops done --reviewer» en lugar de `CLAIM libre`. Es barato y
   sirve también a mano.
2. **`--role review` en el árbol toma una reserva ajena en Review**, la nombrada (decisión 1), hace `fetch` de la rama
   que dice la reserva en el repositorio del producto, revisa contra ese commit y cierra con `ops done --reviewer`.
3. **Sin la clave `tasks`, `--role review` es el de hoy.**

Mutaciones declaradas (R29): quitar la reserva en Review de `treeSlugs` pone roja «el WIP de quien revisa sobre una
tarea ajena en Review no es error»; dictar el cierre sin `--reviewer` en el árbol pone roja una prueba de
`autobuild-tree.test.js` que lo busca en el prompt de cierre.

### Decisiones

1. **Qué reserva toma**: cualquiera en Review que no sea mía, una nombrada con `--task <slug>`, o una asignada a mí en
   la reserva. **Recomendación: nombrada.** Tomar cualquiera es elegir qué revisa una persona sin preguntarle, y
   asignar suma un campo a la reserva.
2. **Si `autobuild` hace `fetch` de la rama del PR en el repositorio del producto.** Es una lectura, no un push, pero
   trae al checkout de quien revisa código de otra persona. **Recomendación: sí**, y sólo la rama que dice la reserva,
   validada como en `ops review`.
3. **La evidencia de Build**: publicarla en la reserva (agranda un archivo que `engine/planning/claims.js:99-100` quiere
   corto a propósito), en el cuerpo del PR (no la lee el motor), o rehacerla desde quien revisa (corre las pruebas y la
   mutación de nuevo, más caro). **Recomendación: rehacerla.** En la corrida 2 del 601, Verify ya corrió las pruebas y
   QA una mutación desde la sesión de quien revisa, y no abre un canal nuevo.
4. **Devolver los hallazgos entre máquinas**: un comentario en el PR (publica en el forge, con la autorización de R10),
   un campo en la reserva ajena (una escritura sobre lo ajeno, que §7 no tiene como excepción), o una entrada en el
   inbox de quien construyó (también ajena). **A preguntar, sin recomendación**: las tres cambian la tabla de §7 o el
   alcance de R10.

## Tradeoffs

- **Retroceso dentro de una máquina**: `--role review` con el mismo runner y el WIP local tiene que seguir igual. Se
  comprueba con `test/workflows/autobuild-roles.test.js` y con una corrida real de las dos sesiones, como la corrida 2
  del 601 (USD 9,73).
- **La prueba real de esto pide dos máquinas y dos sesiones**, una por persona, con un PR de verdad o simulado en un
  bare: unos USD 10 a 15, que se preguntan antes.
- Rehacer la evidencia (decisión 3) cuesta una corrida de pruebas y una mutación más en cada revisión.
- Depende del id de runner estable entre agentes (caso 606): quien revisa escribe su WIP y su cierre con el id de su
  sesión.

## Contexto de descubrimiento

Construcción del caso 601, 2026-11-28. Las decisiones P2 y P3 del plan del constructor (qué reserva toma, el `fetch`,
la evidencia, devolver hallazgos) y la nota N5 de la primera revisión independiente (el WIP de quien revisa). La persona
decidió que el 601 dejara el camino a mano y que esto saliera a un caso propio.

## Relacionados

- 601 (`ops review` y `ops done --reviewer`, el camino a mano), 430 (los roles de `autobuild`), 412 (el traspaso entre
  quien programa y quien revisa).
- 593 (el lector del árbol entero) y 598 (`publishOwn`, que publica el cierre).
- 606 (el id de runner que depende del cwd).

## Cierre

Se construyó con las decisiones que la persona tomó el 2026-11-28: la tarea nombrada con `--task`, el `fetch` de esa
sola rama, la evidencia rehecha desde quien revisa, y con hallazgos la corrida para sin escribir. Hubo un constructor,
cinco revisiones independientes y tres corridas reales, cada uno en un subagente distinto. La tercera, la del retroceso
en una sola máquina, paró por otro defecto, que salió como el caso 608, y la persona decidió el 2026-11-29 cerrar el 605
así (punto 7). El caso sigue `abierto` hasta el contraste del cierre y `npm run ci` (punto 16).

- `engine/planning/reviews.js`, nuevo: `published`, que salió de `done-review.js`, `tasksBranch`, `inReview` (la tarea
  ajena con la reserva publicada en `phase: review`, con su rama y su PR), `reviewing` (los WIP en Review de este
  planning sobre esas tareas, con `commit` y `tree`) y `SLUG`.
- `engine/cli/review-take.js`, nuevo: `ops review-take <planning> <tarea> [--json]`. Exige el modo de tareas y una tarea
  ajena, abierta y con la reserva publicada en Review. Valida la rama con `branchProblem`, se niega con otro WIP activo
  y pide `origin`. Trae sólo `+refs/heads/<rama>:refs/remotes/origin/<rama>` y arma `<repo>-<tarea>` suelto en ese
  commit. Escribe `wip/<runner>.md` en Review con `review-of`, `branch`, `commit`, `pr` y `tree`. No empuja ni publica.
- `engine/cli/validate.js:186-189`, `engine/cli/planning.js:151-157` y `:351-355`, y `engine/core/task-trees.js`: el
  Fix 1 y el guard (abajo).
- `automatization/workflows/autobuild.js`: `--task` (`:634-640` y `:803-806`), la fase Take (`:1151-1176`),
  commit-found en el commit traído con `git -C` (`:1946-1951`), la evidencia que no se copia (`:1963-1965`),
  `review-findings` en `handBack` (`:1905-1911`), el cierre con `--reviewer` (`:2693`) y el checkpoint ajeno que no se
  escribe (`:2939-2940`).
- `engine/planning/stops.js` y `template/planning/PROTOCOL.md`: las paradas `task-unknown` y `review-findings`.
- `done-review.js` usa `published`, `review.js` exporta `branchProblem`, `tasks-sync.js` exporta `fetch` con
  `present`, y `args.js` y `ops.js` suman la bandera, el uso y el despacho.
- Pruebas: `test/cli/review-take.test.js` (11), `test/hooks/review-tree-boundary.test.js` (1) y
  `test/support/review-bench.js`, nuevos, y 6 pruebas más en `test/workflows/autobuild-tree.test.js`.

Contra el caso:

- **Prioridad**, «sube a alta si el piloto quiere que la revisión entre personas la haga `autobuild`, o si alguien
  revisa a mano con un WIP propio y `check` le frena la sesión»: las dos condiciones dejan de poder darse. La revisión
  entre personas la hace `autobuild --role review --task`, y `check` con ese WIP sale con 0 (sonda final, abajo).
- **Resumen**, las cinco cosas que faltaban desde otra máquina: se hicieron las cinco. La tarea la toma `review-take`
  por nombre. El commit es el de la rama traída. La evidencia de Build se rehace. Los hallazgos no se devuelven
  escribiendo: la corrida para en `review-findings` y los lleva la persona al PR. Y el cierre lleva `--reviewer`. El
  borde de «a mano» también se hizo: con el WIP de quien revisa, `check` no da error y `context` no ofrece reservarla.
- **Reproducción**: se repitió el 2026-11-28 a las 19:01 con `HEAD` `dfdfb67c`, en sidecar y embebido
  (`605-baseline.txt`, de `605-repro.sh`), y reproduce. Sin WIP, `{"task":null,"wip":null,…}` y
  `TASK (sin tarea disponible)`. Con el WIP de quien revisa, `check` con exit 1 («dividir no existe en BACKLOG ni
  DONE»), `CLAIM libre` y la tarea en blanco. Con el motor final, la sonda sin modelo `605-probe.sh`, repetida en este
  cierre a las 23:17 (`605-probe-final.txt`), da en los dos modos:

```
HEAD   context sin WIP     → TASK   (sin tarea disponible)
HEAD   check con WIP       → ✗ wip/b1.md: dividir no existe en BACKLOG ni DONE   (exit 1)
HEAD   context con WIP     → TASK dividir · CLAIM libre — tomala con `ops claim <planning> dividir`
HEAD   review-take         → Comando desconocido   (exit 2, 605-probe.txt)
final  review-take         → ✓ dividir de ana en revisión: task/dividir en <sha-ana>, en <banco>/m2/api-dividir
final  check               → ✓ planning válido   (exit 0)
final  context             → TASK dividir [lite] service: api hito: propio · ACEPT anda.
                             CLAIM en Review de ana: cerrala con ops done <planning> dividir … --reviewer
final  guard en el árbol   → abierto
final  done --reviewer     → ✓ ../acme-ops-tasks/done/dividir.md (owner ana, reviewer beto), publicado   (exit 0)
final  ramas del producto  → main task/dividir   (igual que antes: nada se empujó)
```

  La parada `review-not-ready` sin WIP que el caso leyó en el código sigue ahí (`autobuild.js:1178-1185`), y ahora
  nombra `--task` cuando hay árbol de tareas.
- **Causa raíz**: las seis se cerraron. Las citas, abiertas en el código de hoy:
  - Qué tarea toma: `autobuild.js:1106-1112` pasó a `:1178-1185`, sin WIP propio sigue parando. Lo nuevo va antes
    (`:1151-1176`): con `--task` corre `review-take`; sin `--task` y con un WIP de revisión ajena, para nombrando
    `--task`.
  - El commit: `:1839-1858` pasó a `:1936-1961`. En la revisión cruzada el `log` corre con `git -C <árbol>` sobre el
    commit traído.
  - La evidencia: `:1860-1862` pasó a `:1963-1970`. Con la tarea traída, `redFirst` y `discovered` salen vacíos a
    propósito, y Verify y QA la rehacen.
  - Devolver los hallazgos: `handBack` pasó de `:1814-1826` a `:1904-1923`, y en la revisión cruzada para antes de
    escribir (`:1907-1911`).
  - El cierre: `:2576-2581` pasó a `:2685-2700`, con `--reviewer` en `:2693`.
  - El WIP de quien revisa: `validate.js:186-187` pasó a `:188-189`, y suma `RV.reviewing`. `contracts.js:268-269` no
    cambió: el error sigue para la tarea ajena que no está en Review, y lo afirma una prueba que pasa en los dos
    motores. La oferta de reserva de `planning.js:342` pasó a `:354`, detrás de la línea de la revisión (`:351-352`).
- **Fix 1, el WIP de quien revisa no es error**: se hizo. La reserva en Review se lee como está publicada
  (`refs/remotes/origin/<rama>`, `reviews.js:19-25`), como pedía el caso. `context` dice
  `CLAIM  en Review de ana: cerrala con ops done … --reviewer` y además da la tarea con su aceptación (abajo).
- **Fix 2, `--role review` toma la reserva ajena**: se hizo distinto, con la razón. El `fetch`, el árbol y el WIP
  propio no los hace el workflow: los hace `ops review-take`, que el workflow dicta y que también sirve a mano. Revisa
  contra el commit traído y cierra con `ops done --reviewer --runner-id …`. Cuando hay hallazgos, en vez de devolver
  para en `review-findings` (decisión 4).
- **Fix 3, sin la clave `tasks` es el de hoy**: se hizo, y se midió lado a lado. `605-fix3.js` corre cinco escenarios
  de `--role review` sin árbol (cierra, devuelve, bloqueada, sin WIP y con checkpoint) contra `HEAD` y el motor final.
  Los resultados son idénticos, y en los prompts cambian dos cláusulas: la de `reviewOf` en cada lectura de `context` y
  «, los dos con git -C <raíz del repositorio> y no con cd» en commit-found. Sacándolas, el texto es idéntico
  (`605-fix3-diff-2.txt`, 21:01, después del cambio de `autobuild.js` de las 21:00). La revisión 5 lo repitió con
  `rv1/probe-same.js` en cuatro escenarios y llegó a lo mismo. Eso vale **fuera de una línea**. En una línea, sin la
  clave, `WHERE` suma además `GIT_HERE` (`autobuild.js:1571` y `:1575-1577`), «Todo git va con git -C <árbol>, nunca con
  cd <árbol> && git», en las fases que miran el árbol, también con `--role build`. El contraste del cierre lo midió lado
  a lado el 2026-11-29 (`contraste-605-probes/line-same.js`, el recorrido entero en una línea y `--role build`, contra
  `HEAD`): los resultados son iguales, la cláusula aparece 8 veces en el motor final y 0 en `HEAD`, y sacando las tres
  cláusulas los prompts son idénticos (`contraste-605-line-{head,final,diff}.txt`).
- **Las dos mutaciones declaradas**: se hicieron. Quitar `RV.reviewing` de `treeSlugs` (M1) pone roja «con el WIP de
  quien revisa, check no da error…». Dictar el cierre sin `--reviewer` (M2) pone roja la de `autobuild-tree` que lo
  busca en el prompt de cierre. Se corrieron sobre el código final en este cierre (`605-mutations-final.txt`, punto 4).
- **Decisiones**, todas de la persona, el 2026-11-28:
  1. Qué reserva toma: la nombrada con `--task <slug>`, como recomendaba el caso. Sin `--task` no se toma ninguna
     reserva ajena, ni siquiera la que ya está en el WIP (C1 de la revisión 1, abajo).
  2. El `fetch`: sí, sólo la rama de la reserva, validada con `branchProblem` como en `ops review`.
  3. La evidencia: se rehace desde quien revisa. En la corrida real, Verify corrió `npm --prefix …/app-sumar test` y QA
     vio la mutación en rojo, los dos en el árbol traído.
  4. Los hallazgos entre máquinas, que el caso dejaba sin recomendación: ninguna de las tres. `autobuild` no cierra,
     para en `review-findings` con los hallazgos y el PR, y la persona los deja en el PR. Se propuso en la sesión y la
     persona la eligió. No cambia la tabla de §7 ni el alcance de R10, porque nada se escribe ni se publica.

  Y tres que salieron al construir, del plan del constructor (`605-plan.md`):
  5. Dónde corren Verify y QA: en un árbol aparte, `<repo>-<tarea>`, que el guard de límites abre para quien revisa.
     Sólo lo abre con el WIP en Review y no en IDLE, la reserva publicada del dueño en Review y el árbol suelto en el
     `commit` del WIP (`task-trees.js`, `reviewedTrees`). Era la opción (a). Las otras dos movían el checkout de quien
     revisa o dejaban el commit a mano.
  6. De qué remoto: de `origin` del repositorio del servicio. Con forks no alcanza, y queda anotado.
  7. Si la rama no está: parar en `review-not-ready`, nombrando la rama y el repositorio, sin probar otro remoto.
- **Tradeoff, el retroceso dentro de una máquina**: se hizo distinto, con la razón. `autobuild-roles.test.js` y
  `autobuild-runner` siguen verdes (ci, punto 13), y el Fix 3 midió que sin la clave los resultados no cambian y que los
  prompts difieren en dos cláusulas, y en una línea en una tercera, `GIT_HERE`. La corrida real de las dos sesiones en
  la misma máquina se corrió: es la corrida 3, autorizada por la persona hasta USD 10 más. Paró antes de lo que este
  caso cambia:
  - Build (`--role build`, 23:37-23:46, USD 5,84) llegó a `review-pending`, con `7c4d361` en `work/sumas`. Su texto no
    nombra `--task`, como corresponde a una tarea propia.
  - Review (`--role review`, 23:46-23:47, USD 0,72) paró en Triage con `review-not-ready`, porque fijó otro id de runner
    que build. Build reintentó su primera lectura sin el `cd`, después de que el permiso frenara su `; echo`, y fijó
    `…/m1`. Review la corrió con el `cd` y fijó `…/m1/ops`. Es un hueco del 606, no de este diff: el id es estable
    dentro de una sesión y no entre dos. Salió como el caso **608**.
  - Por eso commit-found de la misma máquina, con la cláusula de `git -C`, no corrió con un agente. Lo cubren el arnés
    (`autobuild-tree.test.js`, `autobuild-roles.test.js`) y los prompts comparados del Fix 3 y de la revisión 5. La
    forma `git -C` sin denegados la midió la corrida 2, en la rama cruzada.
  - Sin push: los bares quedaron iguales antes y después.
- **Tradeoff, la prueba real con dos máquinas**: se hizo, autorizada por la persona hasta USD 15, y costó **USD 11,48**
  según el `total_cost_usd` de cada `claude -p` (11,49 sumando lo redondeado por sesión). Con la corrida 3, el caso
  suma **USD 18,04** (18,05 redondeado), contra USD 10 a 15 autorizados para las dos máquinas más USD 10 para la
  tercera. La corrida 1 fueron dos sesiones: ana con `--role build` (USD 5,86,
  20:46-20:53) y beto con `--role review --task sumar` (USD 1,32, 20:53-20:55), con el motor `f395d2eb`. Entre las dos
  hubo pasos a mano: push, `ops review` y `sync`. Beto paró en commit-found con `review-not-ready`, y fue por un defecto
  del propio diff. El prompt decía «corrido en <árbol>», el agente armó `cd <árbol> && git log`, el permiso de Claude
  Code lo frenó y el agente no reintentó. Se arregló dictando `git -C` (lo que el enunciado no preveía, abajo). La
  corrida 2 la decidió la persona: sólo la sesión de beto, con el motor `a9e6fc9c` y el lado de ana armado sin modelo.
  Duró de 23:00 a 23:09, costó USD 4,31 y cerró (abajo).
- **Tradeoff, rehacer la evidencia cuesta una corrida de pruebas y una mutación más**: medido en la corrida 2. Verify,
  2 de 2, y QA con una mutación, dentro de los USD 4,31 de la sesión de beto.
- **Tradeoff, depende del id de runner estable (606)**: se cumple. En la corrida 2 fueron 26 comandos `ops`, 13 con
  `--runner-id`, y el id fue siempre el de `m2/ops`, en `review-take`, en `context` y en el cierre.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 601: este caso usa su `ops review` y su `ops done --reviewer` tal cual. `published` se movió de `done-review.js` a
    `reviews.js`, y pasó a lanzar git con todas las `GIT_*` quitadas, como `view.js` (`reviews.js:17-25`). Antes usaba
    `S.run` con el entorno de `tasks.js` y un `maxBuffer` propio. Para un `git show` local de una reserva no se le
    encontró efecto, y `done-reviewer.test.js` sigue verde (19 de 19 en el contraste del cierre).
  - 430 y 412: `--role review` sin `--task` y sin árbol queda como estaba (Fix 3).
  - 593: el lector del árbol entero no se tocó. 598: `publishOwn` publicó el cierre de beto,
    `19593fb publish beto: 1 done, 2 inbox entries`.
  - 606: `review-take` y el cierre llevan `--runner-id` (arriba).

Lo que el enunciado no preveía:

- **El nombre `review-take`, y no `ops review --reviewer`.** `ops review` es de quien pide la revisión y publica. Esto
  hace lo contrario: trae y prepara del lado de quien revisa. `review-*` ya es la familia de quien revisa
  (`review-read`), y el encabezado del archivo lo explica. Lo eligió el constructor.
- **La tarea en blanco en `context`.** La línea de base midió `"service":"","acceptance":""` con el WIP de quien revisa,
  porque la tarea salía del WIP y no del árbol. Ahora sale del árbol, con aceptación, service, hito, tier, base y
  `doneFile`. Lo cuida la mutación M8.
- **Cambia lo que baja a las instancias.** `template/planning/PROTOCOL.md` y `engine/planning/stops.js` suman
  `task-unknown` (Arranque) y `review-findings` (Revisión), porque una prueba exige que la prosa y el motor coincidan.
  Reusar `review-returned` habría dicho que el WIP volvió a Build, y acá no pasa. Llega a las instancias con su próximo
  `upgrade`, y está en el CHANGELOG.
- **El `.slice(1)`, quitado y devuelto.** El constructor lo quitó por redundante, porque su mutación sobrevivía. La
  revisión 2 mostró que no lo era: con la raíz declarada en un árbol enlazado, el checkout principal puede llamarse
  `<repo>-<tarea>`, y `review-take` le movía el HEAD (sonda `mainnamed`). Volvió como `const [main, ...listed]`, con la
  fuente citada: «The main worktree is listed first», `git help worktree`, git 2.53.0, verificado en la revisión 3. Lo
  cuida la prueba `mainnamed`, y sus mutaciones (C2b y C2b2) dan rojo en el código final. La otra que sobrevivía,
  el slug en `inReview`, se quitó y sigue quitada: `git show` no normaliza `..`, medido en la revisión 2.
- **La protección de los commits sueltos** (R3-N1). Un árbol suelto propio en `<repo>-<tarea>`, con commits que ninguna
  rama tiene, se movía y los dejaba colgados. Ahora `treeAt` se niega, salvo que el HEAD sea el `commit` de un
  `review-take` anterior de esa tarea (`prior`), por el push forzado de quien construyó. La revisión 4 lo midió
  (`detached-own` y `retake-after-force`).
- **`git -C` en los prompts.** commit-found de la revisión cruzada dicta el comando entero con `git -C <árbol>`, y
  `WHERE`, en la revisión cruzada y en una línea, suma «Todo git va con git -C …, nunca con cd … && git». Salió de la
  corrida 1.
- Al construir salieron también, cada uno con su prueba y su mutación:
  - C1: sin `--task`, un WIP de `review-take` caía en el camino de una sola máquina.
  - C2: `review-take` seguía un enlace en `<repo>-<tarea>`.
  - N3: un choque de refs se informaba como falta de red.
  - N6: el slug se valida con `RV.SLUG`.

Anotado, sin arreglar. Ninguno impide entregar.

- **De la corrida 3, como casos propios**: el **608** (build y review en dos sesiones fijan ids de runner distintos si
  la primera lectura de una pierde el `cd`) y el **609** (`ops runners` y `check` buscan los commits de una tarea en
  `task/<slug>`, y `autobuild` la commitea en otra rama).

- **Lo que va al plan**, con su punto en `docs/plans/large-teams.md`:
  - Al 13: N2, con la tarea cerrada por un tercero el guard sigue abriendo el árbol mientras el WIP esté en Review.
    R4-N1, la condición `prior` se puede forjar escribiendo a mano el sha en el WIP propio. Y N5, el guard pasa de
    26,6 a 39,7 ms por escritura con un WIP de revisión.
  - Al 16: N9, `review-take` no recibe `--line` y nada de esto corrió dentro de una línea.
  - Al 17: ana no ve en `context` quién le cerró la tarea. Lo dice `done/sumar.md`, y `check` le pide soltar la reserva.
  - Al 18: N1, nada borra los árboles `<repo>-<tarea>`.
  - A la fase 5: forks, y la documentación de `ops review-take` y `--task` en `delivery/teamwork.md` y en el paso 12 de
    `PROTOCOL.md`.
- **La propuesta falsa en el INBOX**: salió como caso propio, el **607**. En la corrida 2, `review-noted` publicó en
  `people/beto/inbox/` la propuesta `sumar-rojo-previo-sin-comprobar`, que dice que «el sandbox no dejó correr la
  mutación». QA la corrió después y la vio en rojo. Pasó también en el 593 y en la corrida 3 del 592, y no en la 2 del
  601. La causa es que `review-noted` corre en Review (`autobuild.js:2410`), antes de Verify y QA (`:2414` y `:2577`),
  y que Review no recibe `build.redFirst`. Es anterior al diff. Lo ataja el 607: quien escribe lo anotado recibe ahora
  el rojo (en este caso, el de QA); que el agente descarte la nota no se probó con modelo.
- **R5-N1**, anterior al diff: la fase Commit de quien construye, en una línea o en un árbol de tarea, no pide
  `git -C`. La corrida de build de ana tuvo `cd && git` denegados, reintentados. Sale como caso si una corrida para por
  eso.
- **N7**: `task-unknown` también salta con `--task` sin `--role review`, donde la tarea no es desconocida. El mensaje lo
  dice bien.
- **N8**: `planning.js` tiene 479 líneas, cerca del tope de 500.
- **R4-N2**: `for-each-ref --contains` tarda 0,06 s en el peor caso sobre un clon de este repositorio (4283 commits).
  En un repositorio mucho más grande no está medido. Corre una vez por `review-take`, no en el guard.
- **Sin prueba propia**: el `fetch` sin red (`offline`, la misma función que `tasks sync`) y una tarea con nombre de
  línea, que `review-take` rechaza. `checkout --detach` con cambios locales tampoco tiene prueba propia, pero lo midió
  la sonda `dirty` de la revisión 1: se niega y deja el WIP como estaba.
- **De las corridas reales, menores**:
  - Los `; echo "EXIT:$?"` frenados por el permiso: 24 denegados en 64 Bash en la corrida 2, todos reintentados.
  - Las copias en `/tmp` que el `rm` dejó, igual que en el 592, el 593 y el 601.
  - En la corrida 1, la fase Ready reescribió la aceptación en el hito de ana, igual que en el 593, el 601 y el 606.
  - El texto de done antepone `app/` a las rutas.
  - Un Edit de QA que un Read no mostró y se repitió.
- **Relanzar con el mismo journal**: es una hipótesis. La sesión de la corrida 1 dijo que reusaría commit-found, y no se
  pudo establecer qué arma la clave `v2:<sha256>` de cada agente. Una corrida nueva vuelve a correr `review-take` y trae
  lo nuevo igual.
- **Sin `OPS_ROOT` y con el cwd en `m2`**, `workspace-boundary` llamado con `execute` no opina (`guard-probe.txt`).
  Puede ser lo normal de llamarlo sin el entorno del hook, y no se midió contra el hook instalado.
- **Opinable, de la pasada de comentarios** (punto 12):
  - `autobuild.js:1569-1570` y `:1946-1947` dan los dos la razón del permiso que frena `cd && git`, y
    `autobuild-tree.test.js` la repite en el comentario de su prueba de `git -C`.
  - `review-take.test.js:163`, el de N6, repite el porqué de `SLUG` que vive en `reviews.js:36-38`.
  - El encabezado de `review-take.test.js:3-5` repite el Resumen del caso.
  - La forma del slug está dos veces, en `reviews.js:39` y en `autobuild.js:803`. El comentario de `reviews.js:36-38`
    lo dice.

Lo corrido (scratchpad de la sesión, archivos `605-*`, `rv1/` y `605-autobuild/`). **El último cambio al código es del
2026-11-29 a las 07:30:00** (`review-take.js`), con su prueba a las 07:29:05 (`review-take.test.js`). Es el ítem 8 del
contraste: el mensaje de la rama ausente decía «Si trabaja con un fork, traela a mano», y traerla a mano no destraba
nada porque `review-take` trae sólo de `origin`. Ahora manda a revisar a mano y cerrar con `ops done … --reviewer`, y
`fetched` recibe el slug para nombrarlo (`review-take.js:81-83`). Es texto de un mensaje, sin cambio de lógica. La
prueba es `review-take.test.js:228`: en rojo en `605-fork-red.txt` (07:29) y en verde en `605-fork-green.txt` (07:30).
Antes de eso, el último cambio era de las 21:00:37 (`autobuild.js`) y 21:00:51 (`autobuild-tree.test.js`), y lo demás,
de 19:12 a 20:18. Contra el motor de las corridas 2 y 3 (`a9e6fc9c`), `git diff a9e6fc9c -- engine automatization
test template` da sólo esos dos archivos, con 18 líneas agregadas y 3 quitadas.

- **Después del cambio de las 07:30**:
  - 25 mutaciones en rojo, 24 distintas porque R3c repite C2b (`605-mutations-post8.txt`, 07:32 a 07:37). Fueron en
    una copia de `ops copy` que estaba en verde antes (35 de 35). Son las 22 de antes, G1, G2 y F8, que devuelve el
    mensaje falso de los forks.
  - La sonda sin modelo, antes (`dfdfb67c`) y después, en sidecar y embebido (`605-probe-post8.txt`, 07:35). Da la
    misma salida que `605-probe-final.txt`.
  - `issues.test.js` y `language.test.js` sobre los documentos.

- **Después del cambio de las 21:00 y antes del de las 07:30**:
  - Las mutaciones G1 y G2 de `git -C` (`605-mutations-5.txt`, 21:01).
  - El Fix 3 lado a lado (`605-fix3-diff-2.txt`, 21:01).
  - La cadena de ci (`605-ci-6.txt`, 21:03) y `verdicts.test.js` (21:03).
  - La revisión 5 (21:05).
  - Las corridas reales 2 (23:00-23:09) y 3 (23:37-23:47).
  - Y lo que repitió este cierre:
    - la sonda sin modelo en los dos modos (`605-probe-final.txt`, 23:17);
    - las pruebas nuevas contra `HEAD` (`605-close-red-head.txt`, 23:18);
    - las 22 mutaciones sobre el código final (`605-mutations-final.txt`, 23:19).
- **Antes, y por qué alcanza o no**:
  - La línea de base (19:01) y el rojo contra `HEAD` (19:20) miden el motor de antes, y corresponde.
  - Las sondas `605-probe.txt` y `-2` (19:31 y 19:54) son anteriores al último cambio de `review-take.js` (20:13), y
    por eso se repitió la sonda.
  - Las tandas de mutaciones 1 a 4 (19:31 a 20:16) son anteriores al código final, y por eso se repitieron enteras.
  - El rojo de C3 contra la versión sin `.slice(1)` no tiene salida guardada (`605-c3-red.txt` está vacío). Lo sostienen
    las mutaciones C2b y C2b2 de este cierre.
  - La sonda del guard de la corrida 1 (`guard-probe-opsroot.txt` y `guard-probe-idle.txt`, 20:56) usó el motor
    `f395d2eb`. Entre ése y el final cambian sólo `autobuild.js` y su prueba, así que el guard es el mismo. La sonda
    final lo vuelve a abrir, y el control en IDLE lo cubre `review-tree-boundary.test.js`, verde en el ci.
- **El contraste del cierre** (`contraste-605.md`, 2026-11-29), hecho por un subagente que no cerró. Rehízo el rojo
  contra `HEAD`, seis mutaciones propias (todas rojas), la sonda con un control en IDLE donde el guard frena, el Fix 3,
  y lo midió en una línea. Trajo 13 correcciones, aplicadas en este cierre, en el 608, en el 609, en el plan y en el
  CHANGELOG. Anotó además que «se niega sin la tarea en Review» de `review-take.test.js` se arma sin reserva publicada,
  así que no cuida la fase de la reserva: la cuida sólo `review-tree-boundary`.
- **La corrida 3** (`605-autobuild/report-run3.md`), con el motor `1aecbf76`, de `git stash create`. Contra el de la
  corrida 2 (`a9e6fc9c`) cambian sólo el CHANGELOG, este caso y el plan, así que el motor es el mismo, y es anterior
  al cambio de las 07:30. Por R22: durante el build se editó este `.md` (23:40:41), y la corrida leía la copia
  archivada del motor, que no lo incluye. Lo que dio está arriba, en el primer Tradeoff, y además:
  - Entre las dos sesiones, `context` desde `m1/ops` decía `TAKEN sumar (ana — vos, desde otro runner)`.
  - `ops runners` dijo «sin commits en su rama» sobre `sumar` con `7c4d361` en `work/sumas`. Es el caso 609.
  - Cero procesos huérfanos.
- **La corrida 2**, en detalle (`605-autobuild/report-run2.md`):
  - Triage, Pick, Take, commit-found con `git -C …/app-sumar log … 90130ff…` (sin `cd` y sin denegados), Review
    aprobada, Verify 2 de 2 en el árbol traído, QA con `a + b` → `a - b` en rojo, Done y Closing.
  - El cierre fue `ops done … --reviewer --runner-id …/m2/ops`: «✓ ../ops-tasks/done/sumar.md (owner ana, reviewer
    beto)».
  - El bare de ops recibió `19593fb publish beto: 1 done, 2 inbox entries`, sin ninguna ruta de `people/ana/`. Los
    sha256 de `m2/ops-tasks/people/ana/**` son iguales antes y después.
  - `app.git` no cambió, el checkout principal de beto siguió en `master` sin cambios y no hubo `git push` en los Bash.
  - Cero procesos huérfanos.
  - Ana, después de `sync`: `done/sumar.md` con `owner: ana`, `reviewer: beto` y `commit: 90130ff (app@work/sumas)`.

**Sin probar:** lo que sigue.

- **El guard con una escritura de un agente en la corrida real.** En la corrida 2 nadie escribió en `app-sumar`, que
  quedó limpio. Lo que el guard abre lo miden la sonda sin modelo y `review-tree-boundary.test.js`, no una sesión.
- `--role review` en la misma máquina con un agente real y el prompt de commit-found nuevo: la corrida 3 paró antes,
  por el 608. Lo cubren el arnés y los prompts comparados.
- Una línea de trabajo, en el CLI y en `autobuild`. Eso incluye el prompt nuevo de `WHERE` con `GIT_HERE`, que reciben
  también `--role build` y el recorrido entero en una línea, no sólo la revisión: sólo lo midió el arnés.
- El modo embebido con agentes: sólo la sonda y las pruebas.
- Forks. El `fetch` sin red. Un repositorio de producto grande.
- Relanzar o reanudar una corrida con el mismo journal.
- El bind mount en `<repo>-<tarea>`, que pide root. Por lectura, cae en «ya existe y no es un árbol de».
- `review-take` corrido a mano por una persona, fuera de `autobuild`, sobre una tarea reescrita con push forzado:
  sólo la sonda `retake-after-force`.
- Codex, Gemini y Antigravity, que no ejecutan `autobuild.js`.
- Windows.

### Lista de cierre

1. hecho: `605-baseline.txt` (19:01), con `HEAD` `dfdfb67c` en sidecar y embebido. Reproduce `TASK (sin tarea
   disponible)`, el `check` con exit 1, `CLAIM libre` y la tarea en blanco.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo contra `HEAD` de las pruebas del constructor, 9 de 13 rojas (`605-red-head.txt`, 19:20), y el de cada
   ronda contra la anterior (`605-r3-red.txt`, `605-gitc-red.txt`). El de C3 no tiene salida guardada (arriba). En este
   cierre, las 21 pruebas actuales de los tres archivos contra `HEAD` sacado con `git archive`: 17 rojas, y 4 verdes que
   tienen que serlo (las tres anteriores de `autobuild-tree` y la cota «el WIP sobre una tarea ajena que no está en
   Review sigue siendo error»), en `605-close-red-head.txt`. En verde, las mismas 21 en la copia antes de mutar y la
   suite entera en el punto 13.
4. hecho: sobre el código final, después del cambio de las 07:30, 25 mutaciones y 24 distintas (R3c repite C2b), todas
   rojas, en una copia de `ops copy` verde antes (35 de 35) (`605-mutations-post8.txt`, 07:32 a 07:37). Son las dos
   declaradas (M1 y M2), M3a a M11, C1, C1b, C2a, C2b y C2b2 en su forma nueva, N6, N3, R3a a R3c, G1, G2 y F8. F8
   devuelve el mensaje falso de los forks y la pone roja `review-take.test.js:228`. Antes del cambio corrieron las
   mismas 22 (`605-mutations-final.txt`, 23:19), y G1 y G2 a las 21:01. Ninguna sobrevive. De las dos que sobrevivían en
   la ronda 1, una sobraba y se quitó (el slug en `inReview`). La otra no sobraba, y volvió con su prueba (`.slice(1)`).
5. hecho: lo que se quita en la revisión cruzada es copiar la evidencia ajena, devolver escribiendo el WIP, cerrar sin
   `--reviewer`, `CLAIM libre`, la tarea en blanco, escribir el checkpoint ajeno y el «corrido en». Cada uno tiene su
   aserción de ausencia, vista en rojo devolviéndolo: M6, M4, M2, M5, M8, M7 y G1. Lo que cambia de lugar (`published`
   a `reviews.js`, `fetch` exportado) lo sostienen sus pruebas de antes, verdes. Lado a lado: `HEAD` y el motor final
   sobre el mismo banco, en «Reproducción», y sin la clave, el Fix 3, fuera de una línea y en una línea.
6. hecho: la sonda sin dobles con el motor final, en sidecar y embebido. Corrió a las 23:17 y se repitió después del
   cambio de las 07:30, contra `dfdfb67c` y contra el árbol (`605-probe-post8.txt`, 07:35), con la misma salida. Y la
   corrida real 2. Lo viejo se fue:
   `check` sale con 0 donde salía con 1, `CLAIM libre` y la tarea en blanco no aparecen, y la corrida cerró con
   `--reviewer` sin tocar nada de ana.
7. hecho: las dos corridas que el caso pide se corrieron con Claude Code, con el motor `a9e6fc9c`, que es el de hoy
   salvo el mensaje de la rama ausente de las 07:30. La de dos máquinas cerró (corrida 2). La de la misma máquina
   (corrida 3) midió que build llega a `review-pending` sin nombrar `--task` y sin push. Lo que no midió es la revisión
   local con agente: review paró en Triage por el id de runner, que es el caso 608 y no este diff, y no llegó a
   commit-found, Review ni Done. Ese tramo lo cubren el arnés y los prompts comparados. La persona decidió el 2026-11-29
   cerrar así, con el 608 abierto.
8. hecho: corrieron sidecar y embebido en la sonda y las pruebas; con la clave y sin ella; con `--task` y sin él; con
   hallazgos, bloqueada y aprobada; dos commits y el push forzado; el enlace, el principal con el mismo nombre y el
   árbol suelto propio; la corrida real cruzada, y la local hasta `review-pending`. No corrió lo de «Sin probar». Son
   posteriores al último cambio al código (07:30) las 25 mutaciones, la sonda y las pruebas de los documentos. Son
   anteriores el ci (21:03), las revisiones 1 a 5 y las corridas reales 2 y 3. El cambio es sólo el texto del mensaje
   de la rama ausente y el slug que recibe `fetched` para nombrarlo, en un camino que la corrida 2 no recorre (la rama
   estaba en `origin`). Por eso no se repiten, salvo el ci, que corre quien coordina (punto 13). Lo anterior a las 21:00
   está en «Lo corrido», con lo que se repitió y por qué.
9. hecho: dos de cada cosa. Dos personas en dos checkouts de los mismos bares, dos modos, dos motores (`HEAD` y el
   final), dos commits sobre la misma reserva y dos sesiones reales (ana y beto). Dos revisores a la vez sobre la misma
   tarea no se corrieron: lo cubre en parte N2, anotado.
10. hecho: los dependientes. `done-review.js` usa `published` y `done-reviewer` sigue verde. `tasks sync` no lee
    `present` (revisión 2, 27 de 27). `runners-contract.test.js` pasó de 74 a 75 con la coincidencia nueva
    clasificada. `coverage-baseline.json` tiene pisos nuevos. `prior` está en `english-words.txt`. `autobuild-stops`
    cubre `PROTOCOL.md` y `stops.js`, y `ops-commands` mira `FLAGS`. `context --json` suma `review`, que es aditivo, y
    `reviewOf` no es `required`. El encabezado de `task-trees.js` se actualizó. El plan ya no dice que la revisión es de
    una sola máquina «hasta el caso 605», y lo que el molde todavía no dice va a la fase 5.
11. hecho: cinco revisiones de subagentes que no construyeron. La 1 aprobó con correcciones (C1 y C2), la 2 también
    (C3), y las tres se aplicaron. La 3 aprobó y sus R3-N1 y R3-N2 se arreglaron. La 4 revisó ese arreglo y aprobó. La
    5 revisó el de `git -C` a las 21:05, después del cambio de las 21:00, aprobó y no cambió código. Cada
    revisión revisó lo que cambió la anterior. El cambio de las 07:30 lo leyó y lo revisó quien coordina, no un
    subagente: es el texto de un mensaje, sin cambio de lógica, con su prueba vista en rojo y en verde. N1 a N9, R4 y R5
    están en «Anotado».
12. hecho: la pasada se hizo en este cierre, uno por uno, sobre los comentarios que agrega el diff. Son
    `autobuild.js:142`, `:185`, `:634-636`, `:1128`, `:1151-1152`, `:1158-1160`, `:1183`, `:1569-1570`, `:1905-1906`,
    `:1946-1947`, `:1963` y `:2939`. También `planning.js:153-154`, `validate.js:186-187`, `tasks-sync.js:104`, el
    encabezado y `:120-129` de `task-trees.js`, y todos los de `review-take.js` y `reviews.js`. Después del contraste
    se sumaron los de las pruebas: `review-take.test.js` (`:3-5`, `:38`, `:41`, `:147`, `:163`, `:173`, `:183-184`,
    `:198-199` y `:212`), `review-tree-boundary.test.js` (`:3-5`, `:17`, `:47`, `:50`, `:56`, `:61` y `:70`),
    `review-bench.js` (`:3-6`, `:29` y `:77`), y los agregados en `autobuild-tree.test.js` y
    `runners-contract.test.js`. Ninguno es falso. La cita de git del de `treeAt` la verificó la revisión 3. Los
    opinables están en «Anotado».
13. hecho: la cadena de `npm run ci` se corrió a mano, sin `npm`, con los cinco pasos del script: `check`,
    `automation check`, `integration check`, `dead-code` y `coverage.sh`. Fue antes del cambio de las 07:30, y dio sin
    fallos en los cinco pasos, con 2261 de 2261 y 174 archivos en su piso (`605-ci-6.txt`, 21:03). La salida
    no trae el código de salida. Los cinco archivos nuevos están stageados hoy, y que lo estuvieran a esa hora lo dice
    el índice de la evidencia, no la salida. Después cambiaron `review-take.js` y su prueba (07:30), y documentos: este
    caso, el 606, los nuevos 607 a 609, el plan y el CHANGELOG. Sobre eso corrieron las mutaciones del punto 4, la
    sonda, `issues.test.js` y `language.test.js`. `npm run ci` sobre el árbol de hoy lo corre quien coordina ahora,
    antes del commit.
14. hecho: el cierre recorre el caso entero, cada ítem con su destino. Prioridad, Resumen, Reproducción, Causa raíz y
    sus citas, Fix 1 a 3, las dos mutaciones, las cuatro Decisiones y las tres del constructor, los cuatro Tradeoffs,
    Contexto y Relacionados. Lo que no se hace dice dónde queda: en «Anotado», en el plan o en «Sin probar».
15. hecho: nombra lo corrido con su salida, las tres corridas reales con su costo, lo que el enunciado no preveía, lo
    anotado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
