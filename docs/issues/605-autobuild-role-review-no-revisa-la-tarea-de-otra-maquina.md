---
caso: 605
titulo: autobuild --role review no revisa una tarea que otra persona pasó a Review desde otra máquina
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 605 — `autobuild --role review` sólo revisa lo que quedó en el WIP de su propia máquina, así que la revisión entre personas es sólo a mano

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: el camino a mano existe (caso 601) y alcanza para el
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
