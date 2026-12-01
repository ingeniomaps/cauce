---
caso: 611
titulo: una acción humana urgent para otra persona no existe, ni sale sola en el fin de turno
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 611 — Nadie lee `for:` ni `urgent:` de una acción humana, y una que bloquea a otra persona espera al cierre del día

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es «las `urgent` en el fin de turno» del punto 8 de la fase
1c del plan de equipos grandes (`docs/plans/large-teams.md:625-627`; §5, `:209-212`; §8, `:424` y `:432-435`). No es
alta porque, con el 610, una acción para otra persona sale a más tardar en el cierre del día. Lo que cuesta es esa
espera, que puede ser de horas para quien está bloqueado.

## Resumen

§5 y §8 dicen que una acción humana para otra persona va en `human/` de un alcance compartido, con `for:` (la clave de
una persona o un rol del registro), y que `urgent: true` la saca en el momento: «el fin de turno revisa lo pendiente y,
si hay una `urgent` para otra persona o rol, publica en ese momento». Además, `ops context` muestra cuántas `urgent`
puso cada persona en la semana. Hoy no existe nada de eso:

- el lector de acciones humanas no conoce los dos campos, y `check` tampoco;
- el formato que se le dicta al agente no los nombra;
- nada publica una `urgent`;
- quien la recibe no ve que es para él ni que es urgente.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `ana`
escribe `teams/pagos/human/ana.permiso.md` con este frontmatter:

```
task: cobrar
status: pendiente
origin: manual
for: beto
urgent: true
```

y una línea de cuerpo.

## Síntoma

```
$ ana: ops tasks sync
✓ el árbol de tareas ya estaba al día
(exit 0)
bare tasks se movió: false
$ ana: ops check (líneas de human/)
(ninguna)
(exit 0)
$ ana: ops tasks sync --now
✓ publicado en el árbol de tareas: 786b45e8, 1 ruta(s)
(exit 0)
$ beto: ops context (HUMAN/urgent)
HUMAN  cobrar: Darle a ana acceso a la cuenta de pagos. Se desbloquea con el acceso.
(exit 0)
```

La `urgent` no sale sola. `check` no dice nada de los dos campos. `beto` la ve, después de un `--now` a mano, como
cualquier otra acción humana de su equipo, sin que diga que es para él. Que `ops human` no la liste en ninguna de las
dos máquinas es otro defecto, el 623.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/planning/human-actions.js:42-46`: el lector arma `task`, `status` y `origin`, y nada más.
- `automatization/shared/human.js:4` y `:8-13`: `humanWhere` es `${planning}/human/`, y `humanForm` dicta «un
  frontmatter de tres campos». Una acción para otra persona no tiene forma de escribirse.
- `engine/planning/publishable.js:90-93`: `for` se lee sólo para la excepción «sólo `status`» de quien la recibe.
- Ningún hook ni comando publica por una `urgent`: lo que publica es `claim`, `done` cuando alguien espera, y `--now`
  (casos 592, 593 y 598).

## Fix propuesto

Lo decidido (§14, 2026-11-23, «Una acción humana para otra persona sale en el momento sólo si la bloquea»):

1. **Los dos campos se leen y se validan.** `human-actions.js` lee `for` y `urgent`. `tree-check.js` comprueba lo
   siguiente:
   - `for` es la clave de una persona o un rol del registro; si no lo conoce, es aviso, como un `owner` desconocido
     (§3);
   - `urgent: true` sólo vale con `for` de otra persona o rol, y en `teams/` o `global/`;
   - una `urgent` en `people/<yo>/` o para uno mismo es error de quien la escribió, porque no bloquea a nadie y
     dispararía un commit.
2. **El fin de turno y el fin de sesión la publican en el momento.** El hook del 615 mira si hay una `urgent` propia sin
   publicar, y si la hay publica sin esperar los 30 minutos ni la espera al azar, con `reason: 'waits'` (y el sufijo del
   612). La función que decide va junto a la de `due` del 610: `urgentPending(tree, me)`. **`due` también la mira**,
   así que un `ops tasks sync` a mano publica una `urgent` pendiente aunque no sea la hora de cierre.
3. **Quien la recibe ve que es para él:** `HUMAN  cobrar: … (para vos, urgente)`. Lo mismo si `for` es un rol suyo,
   con el nombre del rol.
4. **`ops context` muestra cuántas `urgent` puso cada persona en los últimos 7 días**, contadas del `git log` del árbol:
   archivos `*/human/<persona>.*.md` agregados con `urgent: true`. Una línea por persona con más de cero, en el resumen
   del final (§8, `:434-435`).
5. **El formato que se le dicta al agente**, en modo de tareas, dice dónde va una acción para otra persona (el `human/`
   del equipo o lo global, con el prefijo propio) y los dos campos, y que `urgent` es sólo para lo que bloquea.

Sin la clave `tasks`, `humanForm` dicta lo de hoy y el lector ignora campos que no existen.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| el hook no mira las `urgent` | «una `urgent` para beto sale en el primer fin de turno, aunque no hayan pasado 30 minutos» |
| `due` no mira las `urgent` | «un `ops tasks sync` a mano antes del cierre publica la `urgent` pendiente» |
| la `urgent` espera al azar | la misma, midiendo que sale antes de la espera |
| una `urgent` para uno mismo publica | «una `urgent` sin `for` ajeno es error y no dispara nada» |
| `HUMAN` no la marca | «beto ve (para vos, urgente)» |
| el conteo semanal cuenta a todas las personas como una | «dos `urgent` de ana y una de carla dan dos líneas» |
| `humanForm` del árbol no nombra `for` | la de `autobuild-tree.test.js` que mira el prompt con árbol |

## Decisiones

Ninguna queda para la persona:

- **El agente puede marcar `urgent` por su cuenta. Lo decidió el plan:** §8 dice que las escribe el agente (`:432-433`),
  y la decisión del 2026-11-23 pone el conteo semanal como freno.

- **Se decidió acá:** el conteo sale del `git log` del árbol y no de un campo de fecha en el archivo. El commit ya tiene la
fecha, y un campo más sería algo que el agente tendría que escribir bien.

**Un hueco del plan, anotado:** §8 dice que las acciones humanas las escribe el agente «y `ops human` a mano»
(`:432-433`). Pero `ops human` sólo lista (`engine/cli/planning.js:427-436`), así que una persona sin agente no tiene
comando para escribir una `urgent`: la escribe como archivo, con la forma del paso 5. Este caso no suma un comando que
escriba. Se corrige la frase del plan.

**Se puede partir al construir**, si conviene:

- (a) leer y validar los campos, el `para vos` y `humanForm`, que no dependen del 615;
- (b) publicar en el fin de turno y el conteo semanal, que sí dependen.

Hoy son cinco condiciones, en el umbral de R17.

## Tradeoffs

- **Commits de más**: cada `urgent` es un commit. §2 (punto 4) midió la mediana de 2 por persona con 1 de cada 10
  urgentes, y 205 por día con 3 de cada 10, por encima del tope. La tasa real se mide en el piloto (§14, abiertas).
- **Un rol en `for`**: la acción le llega a quien tenga el rol en su registro local, que puede estar atrás (§3, «un
  `owner` que el registro no conoce es aviso»).
- **Retroceso posible**: el lector de acciones humanas lo usan `check`, `context` y el guard `planning-drift`. Un campo
  más no cambia lo que ya leían, y se comprueba con `human-actions.test.js` en verde y la salida de `check` sin la clave
  lado a lado.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 615, el disparo de fin de turno, del que depende; 610, la función que decide publicar, al lado de la cual vive ésta.
- 612, el sufijo `(someone waits)` que también lleva este commit.
- 613 (cierre del 2026-11-30): el conteo semanal de `urgent` puede reusar `published` de `engine/cli/tasks-pace.js:45`,
  que lee y clasifica los commits publicados de los últimos días; hoy no se exporta, y hay que exportarlo.
- 623, `ops human` no lista el árbol: quien recibe una `urgent` la tiene que poder listar.
- 569, los workflows que escriben acciones humanas en el alcance de la persona.
- 610 (construido el 2026-11-30, todavía `abierto`): `due` es pura y vive en `engine/cli/tasks-state.js:70`,
  `due({ now, closing, closedOn, pendingSince })`; la llama `closing()` (`engine/cli/tasks-closing.js:28`), que publica
  con `reason: 'closing'`. Lo pendiente que mira sale de `outgoing` (`engine/cli/tasks-publish.js:386`), y con un commit
  local que no puede salir el cierre no se intenta. Una `urgent` que `due` mire entra por ahí, y publica con `waits`.
- 615 (construido el 2026-11-30, todavía `abierto`): el lanzador deja el punto donde entra la `urgent`,
  `urgentPending` en `engine/hooks/sync-launch.js:24`, que hoy devuelve que no hay ninguna. Con una pendiente, el fin de
  turno lanza aunque no hayan pasado 30 minutos. La prueba de la tabla del 615 «con una `urgent` pendiente, el fin de
  turno lanza aunque no pasaron 30 minutos» se movió acá, junto a la de `test/cli/tasks-launch.test.js:122`.

## Cierre

Se construyó solo, sobre `e99315fe` en `feat/large-teams`, en un diff sin commitear: el código y las pruebas, 17
archivos, están stageados por nombre (el único nuevo es `test/cli/tasks-urgent.test.js`); los documentos, no. No se
partió: las cinco piezas cerraron juntas, y las comparten `blocksOther` y `urgentPending`. Se cerró después de `npm run
ci` sobre el código final (`611-npm-ci.txt`, de 06:55 a 06:57 del 2026-12-01, 2434 de 2434), del contraste del cierre y
de aplicar sus correcciones. Lo del diff:

- `engine/planning/human-actions.js:50`: `parse` lee `for` y `urgent`, como texto; `blocksOther(row, key)` (`:56`) es la
  pendiente con `urgent: true` y un `for` que no es `key`. Se exportan las dos (`:132`).
- `engine/planning/tree-check.js:143`, `forAndUrgent`, con `known` (`:267`) armado con las personas y los roles del
  registro.
- `engine/cli/tasks-state.js`: `due` recibe `urgent` y devuelve `'urgent'` antes que `earlier` y `hour` (`:79`);
  `SHARED_HUMAN` (`:89`); `urgentPending(rows, me)`, pura (`:93`); `urgentWaiting(treeDir, me)` (`:105`), la del hook;
  `urgentTried` en `backgroundOf` (`:201`); `pruneTried` (`:216`); y `urgent` aparte de `closing` en el registro
  (`:248`, `:268`).
- `engine/cli/tasks-publish.js:416`: `outgoing` devuelve `urgent`.
- `engine/cli/tasks-closing.js`: con `cause === 'urgent'` no espera al azar (`:71`) y publica con `reason: 'waits'`
  (`:82`); `what` (`:86`), `print` (`:91`) y `marked` (`:108-110`) lo nombran «lo que otra persona espera»; al terminar
  el sync despegado, poda lo intentado (`:41`).
- `engine/hooks/sync-launch.js:39-53`: el stub del 615 se fue; el fin de turno mira `urgentWaiting` contra lo intentado.
- `engine/planning/state.js:29-41`: `pendingHumanActions` suma `for` y `urgent` sólo con árbol, y `humanLine` arma la
  marca. `engine/cli/planning.js:373` y `:406` la usan.
- `engine/cli/tasks-pace.js:115-150`: `urgent`, `urgentLines` y `context`; `engine/cli/planning.js:274` y `:294`.
- `automatization/shared/human.js:11-23`: `humanForm(planning, shared)` y `forOthers`; `autobuild.js:1055` y las cuatro
  llamadas de `flow.js` (`:453`, `:544`, `:568`, `:639`) pasan el modo.
- Pruebas: `test/cli/tasks-urgent.test.js` (10, con la de `:69`), tres nuevas en `test/cli/tasks-launch.test.js`
  (`:137`, `:160`, `:180`), una en `test/planning/human-actions.test.js:141`, y aserciones en
  `test/workflows/autobuild-tree.test.js` y `test/flows/flow.test.js:491`.

Contra el caso:

- **Prioridad**, media. La sostenía la espera de horas hasta el cierre del día. Esa espera se fue para lo que puede
  salir: la `urgent` sale en el primer fin de turno o en cualquier sync (sondas abajo). Lo que no puede salir —sin red,
  un commit retenido, un push rechazado, `check`— espera igual, y `context` lo dice en `SYNC`.
- **Resumen**: los cuatro faltantes existen. El lector y `check` conocen los dos campos; `humanForm` los dicta con
  árbol; el fin de turno, el fin de sesión y cualquier `ops tasks sync` publican una `urgent`; quien la recibe ve `(para
  vos, urgente)`. Y `ops context` cuenta las de la semana.
- **Reproducción y Síntoma**: la sonda del constructor (`611/probe.js`) es la del caso, sobre dos máquinas, en sidecar y
  embebido. Contra el motor de `HEAD`: el fin de turno salió `{"skipped":"recent"}`, `sync` «ya estaba al día», `check`
  sin líneas. Con el código final: el fin de turno lanza y el bare recibe `publish ana: 1 human action (someone waits)`,
  `sync` publica la segunda antes de las 23:59, `beto` ve `URGENT ana: 2 …` y las dos `HUMAN` con `(para vos, urgente)`,
  y `check` sale con 1 nombrando los tres casos. Sobre el código final la repitió el contraste del cierre
(`contraste-611-probe-final.txt`, 07:09), igual a `611/after-probe-r1.txt` salvo pid, sha y ruta del banco; la del
constructor, `611/after-probe-final.txt`, es de las 20:35, anterior a las revisiones. Lo del 623 se cerró aparte: `ops
human`
  lista el árbol, pero sin columnas para `for` ni `urgent` (anotado).
- **Causa raíz**: las cuatro citas son de `a3ff0210`. La de `publishable.js:90-93` no se tocó: la excepción «sólo
  `status`» de quien recibe sigue igual.
- **Fix propuesto**, paso por paso:
  1. *Leer y validar*: hecho, con un error más que el caso no pedía: un `urgent` que no es `true`, `false` ni vacío es
     error, para que lo cerrado por defecto no quede ambiguo. El `for` desconocido es aviso; `urgent: true` en
     `people/`, sin `for` o con `for` propio es error de quien la escribió.
  2. *Publicar en el momento*: hecho distinto en dos cosas. `urgentPending` recibe filas `{ path, text }` y no el árbol,
     para que la usen `outgoing` y el hook; y el hook no llama a `urgentPending` sino a `urgentWaiting`, que compara el
     blob en disco con el de `origin/<rama>`, así que un commit local sin empujar sigue contando como pendiente. `due`
     la mira: lo midió la prueba del sync a mano y la sonda.
  3. *Quien la recibe ve que es para él*: hecho, con `(para vos, urgente)`, `(para vos, como <rol>, urgente)` y, sin
     `urgent`, `(para vos)`.
  4. *El conteo semanal*: hecho distinto. No reusa `published` del 613: ese lee asuntos de commit y éste necesita
     archivos, así que se compartió sólo `startOf` y `urgent` hace su propio `git log --raw`. Las líneas `URGENT` van
     arriba, junto a `PACE`, y no «en el resumen del final»; en `--json`, `urgent: [{ person, count }]`. Las ve todo el
     que tenga el árbol montado y la identidad resuelta, no sólo quien lidera: §8 dice «para que se vea».
  5. *El formato dictado*: hecho, en `autobuild` y también en `flow`, que el caso no nombraba y escribe acciones humanas
     en el árbol desde el 569. `humanForm` recibe el modo explícito y no lo deduce de la ruta: una instancia bajo
     `…/people/planning` lo confundiría.

  «Sin la clave `tasks`, lo de hoy»: hecho y medido (abajo, la sonda sin la clave).
- **Tabla de pruebas y mutaciones**, fila por fila. Todas en copias de `ops copy` verdes antes de mutar:
  - *El hook no mira las `urgent`*: M1, roja en «con una `urgent` pendiente, el fin de turno lanza…», rehecha sobre el
    código de la revisión 1 (`611/mutations3b.txt`).
  - *`due` no mira las `urgent`*: M2, roja en «un `ops tasks sync` a mano antes del cierre…». La repetí al cerrar.
  - *La `urgent` espera al azar*: M3, roja en «el sync despegado no espera al azar…». Hecho distinto: es una prueba
    propia, no la del sync a mano.
  - *Una `urgent` para uno mismo publica*: M4 (`blocksOther` sin `for !== key`) y M4b (`check` no la marca), rojas en
    «una `urgent` sin `for` ajeno es error y no dispara nada».
  - *`HUMAN` no la marca*: M5 y M5b (sin el rol), rojas en «beto ve (para vos, urgente)…».
  - *El conteo cuenta a todos como uno*: M6, roja; y M6b, sin la ventana de 7 días, también.
  - *`humanForm` del árbol no nombra `for`*: M7, roja en la de `autobuild-tree.test.js`. M10, `flow` sin el modo, roja
    en la de `flow.test.js` (`611/mutations.txt`).
  - Las que no estaban en la tabla: M8 (la publicada tomada como pendiente), M9 (sin la clave, `context` suma `for`),
    M11, M12, M13 y M14a/b, abajo.
- **La prueba que vino del 615** («con una `urgent` pendiente, el fin de turno lanza aunque no pasaron 30 minutos»):
  hecha, en `test/cli/tasks-launch.test.js:137`. Contra `HEAD` dio `expected 2, actual 1` lanzamientos.
- **Decisiones**:
  - *El agente marca `urgent` por su cuenta*: se hizo así. `forOthers` le dicta «sólo si la acción bloquea a esa persona
    y no puede esperar al cierre del día», y el freno es el conteo.
  - *El conteo sale del `git log`*: se hizo así, con `--diff-filter=A` y la clave del nombre, no el autor del commit.
  - *El hueco del plan*: la frase de §8 se cambió y es cierta. `ops human` sólo lista: la cita del caso,
    `planning.js:427-436`, ya no está ahí; el 623 lo movió a `engine/cli/inbox-human.js:44-57`, que lee, ordena e
    imprime y no escribe nada. No se sumó un comando que escriba.
  - *Se puede partir*: no se partió. (a) y (b) comparten `blocksOther` y `urgentPending`, y las dos mitades se
    construyeron y revisaron juntas sin que ninguna crítica rechazara el plan.
- **Tradeoffs**:
  1. *Commits de más*: no se midió la tasa real; sigue abierta en §14 para el piloto. Lo que este caso agrega es el
     conteo `URGENT`, que la deja ver. Una `urgent` que no puede salir no suma lanzamientos: el fin de turno la intenta
     una vez por contenido (revisión 1, abajo).
  2. *Un rol en `for`*: se hizo así. `check` y la marca leen el registro local; un rol que ese registro no conoce es
     aviso y nadie ve la marca hasta que el registro llegue.
  3. *Retroceso*: medido. Con las versiones de `HEAD` de `human-actions.test.js`, `project-guards.test.js` y
     `tree-check.test.js` contra el motor nuevo, la lista TAP es idéntica: 49 de 49 (`611/after-reader.txt`). Y la
     salida sin la clave, lado a lado, idéntica (abajo).
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 615: la prueba se movió acá y existe; el stub `urgentPending` de `sync-launch.js` se quitó.
  - 610: `due` recibe `urgent`, y la publicación sale por `closing()` con `reason: 'waits'`.
  - 612: el commit sale con `(someone waits)`, medido en la sonda.
  - 613: hecho distinto, sin exportar `published` (paso 4).
  - 623: cerrado aparte; anotado lo que no muestra.
  - 569: `flow` y `autobuild` dictan el alcance compartido con árbol.
  - 618, 619 y 624 suman una línea (abajo, «Lo que el enunciado no preveía»).

Lo que el enunciado no preveía:

- **`urgentTried`** (revisión 1, I1). Con el hook mirando sólo «en disco difiere de `origin`», una `urgent` que no puede
  salir hacía lanzar un sync en cada fin de turno, para siempre: `stuck.probe.js` dio 5 lanzamientos en cinco turnos en
  los tres casos (commit ajeno, sin red, `check` falla). Ahora el lanzador guarda `<ruta>@<blob>` de lo que intentó en
  `cauce-sync.background`, y el fin de turno saltea los 30 minutos sólo por una que no esté ahí: 2 lanzamientos
  (`611/stuck-after.txt`). Se descartó `mtime`, que integrar también mueve. La revisión 2 encontró que una `urgent` que
  salió y se reabre con el mismo contenido quedaba tapada (M1, `race.probe.js`: `"launchedAgain":0`); `pruneTried` la
  olvida en el turno que saltea y al terminar el sync, y la sonda dio `"launchedAgain":1, "tried":[]`.
- **La espera al azar.** El caso la ponía en el hook; vive en `decide` de `tasks-closing.js`, y la saltea toda causa
  `urgent`. Como cada commit se lleva todo lo propio, una `urgent` arrastra sin espera lo demás pendiente, y pasada la
  hora de cierre deja el día cerrado (`closes` no mira la causa, `tasks-closing.js:81`): para esa persona, ese día, el
  cierre sale con `(someone waits)` y fuera del reparto de la ráfaga. Lo prueba `tasks-urgent.test.js:69-93`: a las
  18:00 con cierre a las 17:00, una `urgent` y una nota salen como `publish ana: 1 human action, 1 note (someone
  waits)`, `closedOn` queda en ese día y el sync siguiente no publica. M15 (`tasks-closing.js:81` con `cause !==
  'urgent' &&`) la pone roja con «el día quedó cerrado» (`611/mutation-m15.txt`, 06:48), y contra `HEAD` cae con `'hour'
  !== 'urgent'`.
- **El registro `urgent`** (revisión 1, N1). `settleBackground` guardaba `closing: Boolean(cause)`, y una `urgent` que
  no salía aparecía en `context` como «el cierre … no se publicó». Ahora guarda `urgent` aparte y la línea dice `SYNC lo
  que otra persona espera de las 20:54 no se publicó: origin rechazó el push…` (`611/msg-after.txt`).
- **El rango del conteo** (revisión 1, N2). Con el pathspec, `--max-count=2000` contaba sólo los commits que tocan
  `human/`, y con pocos git recorría la historia entera: 520 a 529 ms con 100 000 commits. Con `<ref>~2000..<ref>`, 28 a
  33 ms (`611/log-before.txt`, `611/log-after.txt`); con merges, la lateral cuenta una vez (`merge.probe.js`).
- **Lo que reciben otros casos**: el 618 y el 624 cuelgan su trabajo del cierre del día, y una `urgent` pasada la hora
  lo cierra con `reason: 'waits'`; el 619 reescribe `for`, que ahora `check` valida.

Anotado, sin arreglar. Ninguno impide entregar:

- **Una `urgent` resuelta en `people/<yo>/human/`** sigue siendo error de «carpeta personal» (revisión 1, N3,
  `check.probe.js`).
- **El conteo** cuenta sólo los archivos que nacen con `urgent: true`: uno que nace `false` y pasa a `true` publica en
  el momento y no cuenta, y un renombre dentro de `human/` cuenta dos (N3). Es la letra del caso, «agregados con
  `urgent: true`». Y mira sólo los últimos 2000 commits de la rama.
- **Una `urgent` pasada la hora** cuenta como `waits` y no como `closing` en el desglose del 613 (N4).
- **Una `urgent` que `check` rechaza**, o sin red, se intenta una vez por contenido: `blocksOther` no replica las reglas
  de `check`.
- **Un `for` ajeno en `people/<yo>/human/` sin `urgent`** no avisa, y la otra persona no lo ve.
- **`ops human`** lista el árbol (623) sin decir para quién es ni si es urgente; lo dice sólo `context`.

Lo corrido (scratchpad de la sesión: `evidencia-611.md`, `611-builder-report.md`, `611-review-{1,2}.md`, `611/` y
`611-review/`). Las horas son locales (UTC−5).

- **La línea de base**, el 2026-11-30 de 20:05 a 20:13: el motor de `HEAD` sacado con `git archive` a `611/base/`. La
  sonda dio lo del Síntoma, igual en sidecar y embebido (`611/baseline-probe.txt`); sin la clave, `check`, `context`,
  `context --json`, `human` y `humanForm` (`611/baseline-off.txt`); y el lector, 49 de 49 (`611/baseline-reader.txt`).
  Las pruebas nuevas contra `HEAD` (`611/red-urgent.txt`, 20:13): 6 de 7 rojas en `tasks-urgent`, y la de «sin la clave»
  verde a propósito. El plan es el «Fix propuesto» del caso.
- **Las mutaciones de la construcción**: M1 a M10 en `611/mutations.txt` (20:24); M1 a M9 otra vez en
  `611/mutations2.txt` (20:33), después de la pasada R11. Todas rojas.
- **La cadena de ci a mano**, sin `npm`: `611/ci1.txt` (20:19) con cuatro puertas rojas —doce palabras, idioma, ancho y
  largo de `flow.test.js`—, corregidas; `611/ci3.txt` (20:32), 2429 de 2429.
- **La revisión 1** (20:45), de un subagente que no construyó: aprobar con correcciones, I1 impide entregar, N1 a N4 no.
  Corrió `stuck`, `cost`, `log`, `check` y `msg`, y 1775 de 1775 sobre las suites afectadas.
- **Las correcciones de I1, N1 y N2**: M1 rehecha, M8, M11, M12 y M13, rojas (`611/mutations3.txt` 20:50,
  `611/mutations3b.txt` 20:52); M8 sobrevivía en la primera vuelta y la cerró la aserción de «publicada a mano».
  `611/ci5.txt` (21:02), 2432 de 2432; `ci4.txt` tenía un rojo de idioma por un comentario.
- **La revisión 2** (21:06), acotada a lo que cambió: aprobar, con M1. Corrió `stuck`, `msg`, `log`, `merge` y `race`, y
  257 de 257.
- **El arreglo de M1**: `pruneTried`, con la prueba de `:180` y la aserción de `:149`, rojas antes del cambio; M14a y
  M14b rojas (`611/mutation-m14.txt`, 21:11). El último cambio de código es de las 21:14:12 (`tasks-state.js`,
  `sync-launch.js` y `tasks-closing.js`, por `stat`): el renombre de `forgetTried` a `pruneTried`, que la puerta de
  idioma marcó. Lo revisó quien coordina leyendo `tasks-closing.js:33-43`, `tasks-state.js:208-220` y
  `sync-launch.js:24-46`, sin salida escrita de esa lectura; el contraste la ejerció después con MA y MD. `611/ci6.txt`
  (21:17), sobre ese código: `check`, `automation`, `integration` y `dead-code` con 0, `coverage` con 0, 2433 de 2433 y
  183 archivos en su piso. Hora: 82 de 82 en las 7 suites, local y con `TZ=Asia/Kolkata`.
- **Lo que corrí al cerrar**, el 2026-12-01 de 06:40 a 06:44, con el código final:
  - `611/probe-off.js` contra `611/base/` (que comparé con `git show HEAD:` en seis archivos: iguales) y contra el árbol
    de trabajo: idénticos, normalizando las fechas (`611/close-off-head.txt`, `611/close-off-final.txt`). La instancia
    sin la clave tiene una acción con `for: beto` y `urgent: true`: `check` sale 0, `HUMAN` sin marca, `--json` sin los
    campos, y `humanForm` sin la frase.
  - En una copia de `ops copy` en `/var/tmp`, `tasks-urgent` y `tasks-launch` dieron 22 de 22 antes de mutar
    (`611/close-green.txt`). M2 puso roja «un `ops tasks sync` a mano antes del cierre publica la `urgent` pendiente», y
    M11 «una `urgent` que no puede salir lanza una vez…» (`611/close-mutations.txt`).
  - En otra copia, verde 3 de 3: M14a puso roja «… se reabre igual vuelve a saltear los 30 minutos», y M14b, «con una
    `urgent` pendiente…» por su aserción de `urgentTried` (`611/close-m14.txt`).
  - Restauré cada archivo (`cmp` igual), borré las dos copias después de leer la ruta resuelta, y quedaron 0 huérfanos.
  - La pasada de comentarios sobre el diff final: 47 líneas de comentario agregadas en `engine`, 4 en `automatization` y
    las de las pruebas. No encontré ninguno que repita el nombre de al lado ni una razón en dos lugares.
  - `node --test test/repo/issues.test.js test/repo/language.test.js test/repo/foreign-names.test.js`, después de
    escribir este cierre, el plan, el CHANGELOG y las líneas del 618, el 619 y el 624: 17 de 17, a las 06:47.
- **Después del cierre escrito**, el 2026-12-01:
  - La prueba de la `urgent` pasada la hora (revisión 3 del constructor, `tasks-urgent.test.js:69-93`, 06:47:56), sin
    cambio de código; M15 roja (`611/mutation-m15.txt`, 06:48); 83 de 83 en las 7 suites con la hora local y con
    `TZ=Asia/Kolkata`; `611/ci7.txt` (06:53), 2434 de 2434 y `coverage` con 0.
  - `npm run ci`, de quien coordina, de 06:55 a 06:57: exit 0, 2434 de 2434 y 183 archivos en su piso (`611-npm-ci.txt`;
    el exit code lo dio quien lo corrió, el archivo no lo guarda).
  - El contraste del cierre (`contraste-611.md`, de 06:59 a 07:12), de un subagente que no construyó ni cerró, sobre el
    código final: 55 de 55 en `tasks-urgent`, `tasks-launch`, `tasks-closing` e `issues`, en la hora local y con
    `TZ=Asia/Kolkata`; contra `HEAD` por `git archive`, 13 de 23 rojas, la `:69` con `'hour' !== 'urgent'` y la del hook
    con `1 !== 2` (`contraste-611-red-head.txt`); en una copia verde 23 de 23, MA (`pruneTried` vacía), MB (sin el rango
    del conteo), MC (M15) y MD (el lanzador guarda `urgentTried: []`), las cuatro rojas (`contraste-611-mutations.txt`);
    la sonda `611/probe.js` en sidecar y embebido (`contraste-611-probe-final.txt`). Encontró las 15 correcciones que se
    aplicaron en este cierre.
  - La pasada de comentarios de las 06:44 es anterior al comentario nuevo de `tasks-urgent.test.js:76`; el contraste lo
    miró: es el porqué de fijar las 18:00 y no está repetido (`grep` en `test` y `engine`, una sola aparición).
  - `issues`, `language` y `foreign-names` otra vez, con las correcciones aplicadas y el estado en `resuelto`: 17 de 17,
    a las 07:13.

**Sin probar:** lo que sigue, con quién decidió dejarlo así cuando lo decidió alguien.

- Una sesión real de un runner que escriba una `urgent` con el `humanForm` nuevo. Lo decidió la persona el 2026-12-01:
  «Cerrar sin ella». Lo cubren el arnés de `autobuild` y `flow`, que miran el texto dictado, no lo que un modelo
  escribe.
- La tasa real de `urgent` y de commits: en el piloto.
- macOS y Windows.

### Lista de cierre

1. hecho: la sonda, sin la clave y el lector contra el motor de `HEAD` (`611/base/`, `git archive`), de 20:05 a 20:13
   del 2026-11-30, y las pruebas nuevas rojas contra `HEAD` (`611/red-urgent.txt`); el plan es el «Fix propuesto».
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: rojas contra `HEAD` (6 de 7 en `tasks-urgent`, la de `tasks-launch` con `expected 2, actual 1`,
   `autobuild-tree`, `flow` y `human-actions`; la `:69` con `'hour' !== 'urgent'`), y las de cada revisión contra la
   versión anterior; en verde, 2434 de 2434 en `611-npm-ci.txt` y en `611/ci7.txt`.
4. hecho: M1 a M15, todas rojas en copias verdes antes de mutar; M8 sobrevivía y se cerró con una aserción. Al cerrar,
   M2, M11, M14a y M14b sobre el código final, rojas; y en el contraste, MA (`urgentTried` sin podar), MB (sin el
   rango), MC (M15) y MD, las cuatro rojas sobre el código final.
5. hecho: lo que se reemplaza es el stub de `urgentPending`, el texto de `humanForm`, la línea `HUMAN` y la línea `SYNC`
   de una `urgent`. Sin la clave, la salida de `check`, `context`, `--json`, `human` y `humanForm`, lado a lado contra
   `HEAD`, es idéntica (constructor y al cerrar); la línea `SYNC` vieja, «el cierre … no se publicó», la niega la prueba
   de `tasks-urgent.test.js:110`, roja contra la versión anterior.
6. hecho: `611/probe.js` con el CLI y git reales en dos máquinas de un banco, sidecar y embebido; lo viejo se fue: el
   fin de turno ya no sale `skipped` y `sync` ya no dice «al día» con una `urgent` pendiente.
7. hecho: no depende de un modelo salvo el texto dictado, y esa sesión real no se corrió por decisión de la persona del
   2026-12-01 («Cerrar sin ella»), en «Sin probar»; el hook y el sync despegado se ejercieron con el comando real en
   `tasks-launch.test.js` y en las sondas.
8. hecho: corrieron la sonda de dos máquinas en sidecar y embebido, sin la clave, sin red, commit ajeno, `check` que
   falla, push rechazado, carrera de dos lanzamientos, 100 000 commits, merges, `TZ=Asia/Kolkata` y la `urgent`
   publicada pasada la hora (`tasks-urgent.test.js:69`, con M15); la sesión real no, por decisión de la persona (punto
   7). Son posteriores al último cambio de código (21:14) las mutaciones de cierre, la sonda sin la clave, la prueba de
   la `:69`, que no cambió código, y la sonda de dos máquinas con la clave, repetida en el contraste
   (`contraste-611-probe-final.txt`, 07:09): la del constructor era de las 20:54.
9. hecho: dos máquinas (`ana` y `beto`) en la sonda y en las pruebas del conteo, dos personas que ponen `urgent` (`ana`
   y `carla`), y dos lanzamientos a la vez en `race.probe.js`.
10. hecho: se corrigieron el `backgroundOf` vacío de `tasks-launch.test.js`, `flow.test.js`, `autobuild-tree.test.js`,
    los comentarios de `tasks-closing.js`, `outgoing`, `backgroundOf` y `backgroundLines`, la frase del plan, el plan
    (1c, §8, la guía y §14), el CHANGELOG y el 618, el 619 y el 624. `check`, `context` y `planning-drift` leen el
    lector: 49 de 49 con las pruebas de `HEAD`.
11. hecho: dos revisiones independientes (20:45, aprobar con correcciones; 21:06, aprobar con M1); las correcciones se
    hicieron con prueba roja y mutación. La última corrección de lógica, `pruneTried`, la revisó quien coordina, que no
    escribió el código, leyendo `tasks-closing.js:33-43`, `tasks-state.js:208-220` y `sync-launch.js:24-46`, sin salida
    escrita de esa lectura; después el contraste la ejerció con MA y MD, rojas, y la prueba de las 06:48 no cambió
    código. Que eso cuenta como la revisión de la última versión lo decidió quien coordina el 2026-12-01.
12. hecho: la pasada del constructor, que quitó dos comentarios y dejó `SHARED_HUMAN` en un solo lugar, y la de quien
    cierra sobre los comentarios del diff final, sin hallazgos.
13. hecho: `npm run ci` sobre el código final, de quien coordina, de 06:55 a 06:57 del 2026-12-01: exit 0, 2434 de 2434
    y 183 archivos en su piso (`611-npm-ci.txt`).
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, Causa raíz, los cinco pasos del Fix, la tabla,
    la prueba del 615, las Decisiones con «se puede partir» y el hueco del plan, los tres Tradeoffs, Contexto y
    Relacionados.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
