---
caso: 587
titulo: la decisión de destino de un push está mezclada con el bloqueo y sync no tiene cómo usarla
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 587 — A dónde puede publicar un push lo decide `publish()` mientras frena, y `sync` no la puede pedir

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es el punto 4 de la fase 1b del plan de equipos grandes
(`docs/plans/large-teams.md`, secciones 8 y 13) y lo necesitan `ops tasks sync` (punto 6) y la publicación de `ops claim`
y `ops done` (punto 7). Sin él, `sync` tendría que copiar las reglas del guard, y dos copias de «a
dónde se puede publicar» dejan de coincidir sin que nada falle.

## Resumen

`publish()` (`engine/hooks/push.js:181-222`) lee el comando, el archivo de aprobación, la configuración, las ramas vivas y
el chat, y **frena en el medio** con `block()`: la decisión no existe fuera del hook. `sync` publica por dentro del motor,
donde ese guard no corre (plan, sección 8), y necesita la misma pregunta contestada con otra regla: el destino vale si es
exactamente la pareja repositorio y rama de la clave `tasks`, sin `runner.allowPush` y aunque la rama sea viva.

Lo que falta es una función pura —recibe destinos y contexto ya resueltos, devuelve un veredicto por destino, no lee
disco, no habla con git ni con el chat y no frena— que use el guard para lo que decide hoy y `sync` para lo suyo. Es
decidir y actuar por separado (R23).

## Medición (antes de escribir el caso)

Dos remotos bare locales en `/var/tmp`, git 2.53.0: el de ops, clonado en `ops/` con la rama huérfana `tasks` montada
como worktree en `ops-tasks/` (`git worktree add --orphan -b tasks`), y uno propio para el árbol, clonado en
`own-tasks/` con `main`. Los dos con `refs/remotes/origin/HEAD → main` (`git remote set-head origin main`, que es lo que
deja un `clone` de un remoto con historia). La clave `tasks` en `ops.config.json` apunta a `ops.git#tasks`. Cada fila
es `execute('destructive', { cwd: ops, tool_input: { command } })` con una sesión nueva y sin chat:

```
                                                   allowPush false   allowPush true   true + pushToLiveBranches [main]
git -C ../ops-tasks push origin tasks              FRENA (orden)     PASA             PASA
git -C ../ops-tasks push            (@{push})      FRENA (orden)     PASA             PASA
git push origin tasks       (desde el checkout)    FRENA (orden)     PASA             PASA
git -C ../ops-tasks push otro tasks                FRENA (orden)     PASA             PASA
git -C ../ops-tasks push origin tasks:main         FRENA (viva)      FRENA (viva)     PASA
git -C ../own-tasks push origin main               FRENA (viva)      FRENA (viva)     PASA
git push origin main        (ops, control)         FRENA (viva)      FRENA (viva)     PASA
subagente: git -C ../ops-tasks push origin tasks   FRENA (subag.)    FRENA (subag.)   FRENA (subag.)
```

«(orden)» es «'git push' publica cambios y requiere una acción humana. Lo destraba una persona pidiéndolo en el chat
con el remoto y la rama.»; «(viva)», «'git push' publica cambios en main, la rama viva…»; «(subag.)», «'git push' desde
un subagente no se publica, con ningún permiso…».

Lo que dice la tabla:

- **El guard no conoce la clave `tasks`.** Con `allowPush` pasa `tasks` a cualquier remoto, también a `otro`, que en el
  banco ni existe: decide por nombre de rama, no por la pareja. Confirma la sección 8 del plan.
- **En el repositorio propio, `main` frena** con y sin `allowPush` (`push.js:52-62`, `:200-201`); abrirlo con
  `pushToLiveBranches: ["main"]` abre también el `main` de ops (fila de control), porque la lista vale para todo
  repositorio (`:192`). Confirma por qué el plan elige la pareja.
- **Un subagente frena antes que todo** (`:184`), con cualquier permiso.

Y lo que `sync` tiene que comparar: `git remote get-url --push origin` en el worktree devolvió `/var/tmp/m587/ops.git`,
y con `url.<x>.insteadOf` configurado devuelve la URL ya reescrita (medido: `alias:ops.git` → la ruta real), así que el
remoto real se lee sin resolver `insteadOf` a mano.

## Reproducción

```bash
B=$(mktemp -d /var/tmp/dest-XXXX); cd "$B"
g() { git -c user.email=p@e -c user.name=P -c init.defaultBranch=main "$@"; }
g init -q --bare ops.git && g clone -q ops.git ops
mkdir ops/planning && echo x > ops/planning/x.md
echo '{"project":"m","mode":"sidecar","runner":{"maxTaskHours":4,"humanCheckpointBetweenMilestones":true,'\
'"commitPerTask":true,"allowPush":true},"tasks":{"repo":"'"$B"'/ops.git","branch":"tasks"}}' > ops/ops.config.json
g -C ops add -A && g -C ops commit -qm init && g -C ops push -q origin main && g -C ops remote set-head origin main
g -C ops worktree add -q --orphan -b tasks ../ops-tasks
echo t > ops-tasks/.gitignore && g -C ops-tasks add .gitignore && g -C ops-tasks commit -qm tasks
node -e '
const { execute } = require(process.argv[1] + "/engine/hooks/run")
for (const command of ["git -C ../ops-tasks push otro tasks", "git -C ../ops-tasks push origin tasks:main"]) {
  try { execute("destructive", { cwd: process.argv[2], session_id: "r" + Math.random(), tool_input: { command } })
    console.log("PASA ", command) } catch (e) { console.log("FRENA", command, "::", e.message.split("\n")[0]) } }
' <checkout-de-cauce> "$B/ops"
```

## Síntoma

```
PASA  git -C ../ops-tasks push otro tasks
FRENA git -C ../ops-tasks push origin tasks:main :: 'git push' publica cambios en main, la rama viva, y requiere una acción humana: …
```

Lo primero publica en un repositorio que la clave no nombra; lo segundo es exactamente lo que `sync` va a tener que
hacer en el repositorio propio, y no hay nada en el motor que lo pueda autorizar sin abrir `main` en todos lados.

## Causa raíz

`engine/hooks/push.js:181-222`: en una sola función se mezclan lectura (`AP.locate`, `configOf`, `AP.read`,
`liveBranches` con `git for-each-ref`, `destinationsOf` con `git symbolic-ref` y `@{push}`), decisión (subagente, ilegible,
viva sin nombrar, `allowPush`, orden del chat) y acción (`block`, `trail`). Las decisiones no se pueden pedir sin
provocar el bloqueo. Y ninguna mira `tasks`: hoy no hay quién la lea fuera de `view.js` y del guard de llaves.

## Fix propuesto

**Qué construir.** Una función pura en `engine/hooks/push-destination.js` (o exportada desde `push.js`; `push.js` tiene
224 líneas y la puerta es 500):

```
decide(destinations, { channel, subagent, sure, live, listed, filed, allowPush, tasks }) → [{ to, verdict, reason }]
```

- `destinations`: lo que hoy arma `destinationsOf` (`{ item, remote, url, branch }`, `{ every }`, `{ tags }`,
  `{ unreadable }`; el de `{ tags }` sale de `push.js:94`); el guard la sigue armando con git, afuera. `url` es la de
  `git remote get-url --push <remoto>`.
- `channel`: `'shell'` (el guard), `'sync'`, o `'claim'`/`'done'` (punto 7).
- `subagent`: cuenta sólo en `'shell'`. El CLI no recibe `agent_id`, que llega sólo al hook (plan, sección 8;
  `engine/hooks/confirm.js:45-52`), así que en `sync`, `claim` y `done` no hay de dónde alimentarlo por el camino de
  producción, y la función no lo lee en esos canales.
- `sure`: si el repositorio del comando se resolvió con certeza (`AP.locate`, `push.js:187`). Lo necesita la regla del
  archivo de aprobación, porque hoy `byFile` sólo cuenta cuando es cierto (`push.js:197`).
- `verdict`: `allow`, `refuse` (sin salida: subagente, ilegible, destino que no es la clave), `live` (rama viva sin
  nombrar ni aprobar) o `ask` (falta la orden de la persona). `reason` es el nombre del motivo, y el texto lo sigue
  armando quien actúa.

Las reglas, en este orden, que es el de hoy (`push.js:184`, `:196`, `:197-201`, `:205`, `:213-216`):

| `channel` | Regla |
|---|---|
| `shell` | subagente → `refuse`; ilegible → `refuse`; aprobado en el archivo y `sure` → `allow`; `every` o viva fuera de `listed` → `live`; `allowPush` → `allow`; si no → `ask`. **Idéntico a hoy, con clave o sin ella**: frenar el push a mano dentro del árbol es la fase 2 (punto 14). |
| `sync` | `url` exacta (decisión 1) y `branch` iguales a `tasks.repo` y `tasks.branch` → `allow`, sin mirar `allowPush`, `live` ni `listed`; cualquier otro → `refuse`, nombrando los dos. Sin `tasks` → `refuse`. `subagent` no se lee. |
| `claim`, `done` | lo mismo que `sync` (plan, sección 14, «`ops claim` y `ops done` publican desde un subagente lo que no puede esperar»). |

**Lo que esta función no frena: `ops tasks sync` lanzado desde un subagente.** El CLI no sabe que lo lanzó uno, y la
función no tiene cómo enterarse. Lo frena el guard de la fase 2 (punto 14, «el que frena commit y push a mano»), que
corre en el hook y sí recibe `agent_id`. Hasta entonces, un subagente que corre `sync` publica lo propio igual que la
persona, que es lo mismo que el plan ya acepta para `claim` y `done`.

`tasks` es la clave tal como la decidió el 586: la de `HEAD`, con el contraste contra la de disco hecho afuera (590). Si
`tasks.repo` es relativa —sin esquema ni forma `host:ruta`—, quien llama la resuelve contra el checkout de ops antes de
pasarla (decisión 1). `publish()` queda como hoy por fuera —lee, llama a
`decide`, traduce cada veredicto a su mensaje, consulta el chat sólo para los `ask` y anota el rastro—, y `sync` la
llama con lo que resolvió del worktree.

**La prueba.** `test/hooks/push-destination.test.js`, de tabla y sin git: las ocho filas de la medición, en las tres
configuraciones, como `channel: 'shell'`, con el veredicto esperado; y para `sync`, la pareja exacta → `allow` con
`allowPush: false` y con la rama viva; otro remoto con la misma rama → `refuse`; la misma URL con otra rama → `refuse`;
sin `tasks` → `refuse`; el rechazo de una URL distinta trae las dos; en `sync`, `claim` y `done` el veredicto es el mismo con `subagent: true` que sin él.

**Mutaciones declaradas** (cada una en una copia, con `ops copy`):

1. En `sync`, comparar sólo la rama y no la URL → se pone roja «otro remoto con la misma rama → `refuse`».
2. En `sync`, exigir además `allowPush` → se pone roja «pareja exacta con `allowPush: false` → `allow`».
3. En `sync`, aplicar la regla de rama viva → se pone roja «pareja exacta en `main` del repositorio propio → `allow`».
4. En `shell`, mover `allowPush` antes de la regla de viva → se pone roja la fila `tasks:main` con `allowPush true`.

No se declara una mutación sobre la regla de subagente en `sync`: probaría una rama cuya precondición —un `agent_id`
que llegue al CLI— no ocurre por el camino de producción (R29).

**Es un reemplazo, así que va el antes y el después (R29).** `publish()` deja de decidir adentro y pasa a llamar a
`decide`: la matriz de la medición, corrida con el motor de hoy y con el nuevo sobre el mismo banco, tiene que salir
idéntica fila por fila, mensaje incluido; y las 16 pruebas de `test/hooks/push.test.js` más las de los otros archivos que
empujan (`approval-place`, `delivery`, `native-confirmation`, `git-command-reading`) quedan sin tocar y en verde. **Sin
la clave `tasks`** la salida del guard es la de hoy, que es esa misma comparación con la clave sacada del
`ops.config.json` del banco.

## Decisiones

1. **Decidido el 2026-11-27: la URL se compara exacta contra `git remote get-url --push`**, que ya resuelve `insteadOf`
   (medido), y el rechazo muestra las dos para que la persona las iguale en la clave. Normalizar es interpretar formas de
   URL de cada proveedor, y un error ahí da por igual un repositorio que no lo es, que es la dirección cara. **Una clave
   relativa** —sin esquema ni forma `host:ruta`; el banco del 588 escribe `tasks.repo: "../remote-ops.git"`, y `get-url`
   devuelve una ruta absoluta— **se resuelve contra el checkout de ops antes de comparar**: es resolver una ruta local, no
   interpretar URLs de proveedores.
2. **Decidido el 2026-11-27: el guard de push no mira la clave en la 1b**; queda para la fase 2 (punto 14, «el que frena
   commit y push a mano»), como dice el plan, y así esta tanda es un reemplazo puro del guard. Con el modo prendido y
   `allowPush`, un `git push origin tasks` a mano pasa y se saltea lo que `sync` comprueba (el escaneo de secretos,
   `check` sobre lo propio); mientras tanto el modo no se anuncia (567, «Tradeoffs»).
3. **Decidido el 2026-11-27: el texto de R10 que nombra la clave como canal va con el 598** (ver «Tradeoffs»).

Decidido acá, sin cambiar el producto: `sync` no escribe el rastro de push (`engine/core/trails.js`, `PUSH`). Su
autorización es la clave escrita en `ops.config.json`, igual que `allowPush`, que tampoco lo escribe
(`push.js:202-204`); y el `git log` del árbol ya dice qué publicó cada uno (plan, sección 8, «El mensaje»).

## Tradeoffs

- **Riesgo de retroceso, el más caro: cambiar el orden de las reglas del guard.** Hoy un subagente frena antes de que se
  lea el comando y un ilegible antes que la rama viva; si `decide` los ordena distinto, el mensaje cambia aunque el
  veredicto sea el mismo, y el agente recibe una salida que no le corresponde. Se comprueba con la matriz de antes y
  después, que compara mensajes y no sólo «frena/pasa», y con la mutación 4.
- **Lo que queda afuera de la función a propósito:** leer el chat (`CHAT.authorized`, `ordersPush`) y el archivo de
  aprobación. Lo que trae la orden depende del texto de la persona y no tiene forma pura; la función recibe `filed` ya
  leído y devuelve `ask`. Si un día `sync` tuviera que aceptar una orden del chat, sería una decisión nueva.
- **El texto de R10** (`template/planning/rules/system/commits.md:57-59`, «El motor comprueba el push contra `runner.allowPush` … o contra
la orden que la persona da en el chat») nombra sólo `runner.allowPush` y la orden del
  chat como lo que el motor comprueba. Cuando `sync` publique, R10 tiene que decir que la clave `tasks` es un tercer
  canal y sólo por `sync`. Eso baja a todas las instancias en su próximo `upgrade` y va con el 598 (decisión 3), que es
  el que publica, no acá: hoy la función no publica nada.
- **Quién más depende:** `engine/hooks/shell.js:235` es el único que llama a `publish`; `engine/hooks/live-commit.js:23`,
  `:65` usa `liveBranches`, que no cambia; el consejo de `engine/cli/claims.js:131-140` («commiteá y empujá») sigue valiendo
  hasta el punto 7, que es quien lo cambia por la publicación de `ops claim`.

## Contexto de descubrimiento

Revisión del punto 4 de la fase 1b contra el código, 2026-11-27, antes de construirlo: medir qué decide hoy `publish()`
para un push al árbol de tareas.

## Relacionados

- 586, de dónde sale la clave `tasks` que esta función recibe.
- 567, que validó la clave; 570, el límite del árbol; 566, 568, 569 y 571: no los toca.
- 598, que publica y lleva el texto de R10 (decisión 3).
- 446 y 533, el repositorio de origen en la aprobación y las ramas vivas declaradas, que esta función conserva.
