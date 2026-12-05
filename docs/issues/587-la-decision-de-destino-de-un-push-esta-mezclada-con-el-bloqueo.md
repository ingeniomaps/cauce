---
caso: 587
titulo: la decisión de destino de un push está mezclada con el bloqueo y sync no tiene cómo usarla
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 587 — A dónde puede publicar un push lo decide `publish()` mientras frena, y `sync` no la puede pedir

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el punto 4 de la fase 1b del plan de equipos grandes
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

## Cierre

Se hizo la función pura en `engine/hooks/push-destination.js`, `decide(destinations, { channel, subagent, sure, live,
listed, filed, allowPush, tasks, keyOf })`, y `publish()` (`engine/hooks/push.js`) pasó a llamarla y a traducir su
veredicto a los mismos mensajes de antes. No lee disco, no habla con git ni con el chat y no frena. La regla de `sync`,
`claim` y `done` está escrita y probada con una tabla, pero todavía no la llama nadie: el que la usa es el 598.

Contra el caso:

- **Qué construir, la firma**: se hizo distinto. El caso pedía `[{ to, verdict, reason }]`, uno por destino. Quedó un
  solo veredicto por push, `{ verdict, reason, … }`, con los destinos que lo explican: `unlisted`, `byFile` y `left` en
  `shell`, y `off` en los otros canales. Así decide hoy el guard, que frena el comando entero, y `sync` publica un commit
  entero. Se sumó `keyOf(to)`: es cómo se anota un destino en el archivo de aprobación (`filedAs(to, topOf())` en
  `publish`), y por ahí `toplevel` sigue siendo perezoso.
- **Qué construir, `destinations`**: se hizo como lo arma `destinationsOf`: `{ item, remote, branch }`, `{ every }` o
  `{ unreadable }`. El `{ tags }` que el caso nombra no llega a la salida: `destinationsOf` lo convierte en
  `push <remoto> --tags` (`push.js:107-108`). En `shell` los destinos no traen `url`. En los otros canales la suma
  quien llama, con `git remote get-url --push`, como dice el encabezado del módulo.
- **Qué construir, `channel`, `subagent`, `sure`, `verdict` y `reason`**: se hizo. `channel` vale `'shell'` por
  defecto. `subagent` se lee sólo en `shell`, y `publish` sigue frenando al subagente antes de armar los destinos
  (`push.js:185`). `sure` gobierna `byFile`. Los veredictos son `refuse`, `live`, `ask` y `allow`, y `reason` es un
  nombre: `subagente`, `ilegible`, `viva`, `allowPush`, `orden`, `archivo`, `sin-clave`, `sin-destino`,
  `fuera-de-la-clave` y `clave`. El texto lo sigue armando `publish`.
- **Regla de `shell`, idéntica a hoy, con clave o sin ella**: se hizo. El orden es subagente → ilegible → archivo con
  `sure` → `every` o viva fuera de `listed` → `allowPush` → `ask`, y si no queda nada, `allow` por archivo. Lo
  sostienen la matriz de antes y después y la prueba de tabla, que corre cada fila con `tasks: null` y con la clave
  (abajo).
- **Regla de `sync`**: se hizo. Pasa la pareja exacta `url` y `branch` de la clave, sin mirar `allowPush`, `live` ni
  `listed`. Cualquier otro destino da `refuse` con `fuera-de-la-clave`, y sin la clave da `refuse` con `sin-clave`.
  Dos cosas se hicieron distinto:
  - El rechazo no «nombra los dos»: trae `off`, que son los destinos que no coinciden, cada uno con su URL. La clave la
    conoce quien arma el mensaje, que es el 598.
  - Se sumaron dos rechazos que el caso no enumeraba: una lista vacía da `sin-destino`, y un destino `every` o
    `unreadable` entra en `off`.
- **Regla de `claim` y `done`, la misma que `sync`**: se hizo. Es la misma rama del código, y la prueba recorre los tres
  canales.
- **Lo que esta función no frena, `ops tasks sync` desde un subagente**: quedó como el caso decide. En esos canales
  `subagent` no se lee, y la prueba lo afirma. Frenarlo es de la fase 2 (punto 14).
- **Clave relativa resuelta por quien llama (decisión 1)**: le tocaba a otro. `decide` compara la cadena exacta, y
  resolver la ruta va con quien llama, el 598. Este caso no trae código de eso.
- **`publish()` queda como hoy por fuera**: se hizo. Sigue leyendo (`AP.locate`, `configOf`, `AP.read`,
  `liveBranches`, `destinationsOf`), consulta el chat sólo para lo que queda en `left` y anota el rastro con `byFile` y
  lo autorizado. Que `sync` la llame con lo que resolvió del worktree es del 598: `ops tasks sync` no existe todavía.
- **La prueba**: se hizo distinto, en `test/hooks/push-destination.test.js`, con 2 pruebas de tabla y sin git:
  - En `shell`, cinco formas de destino en las tres configuraciones, con y sin la clave. No son las ocho filas de la
    medición: varias de ellas son el mismo destino resuelto desde otra carpeta, y eso es trabajo de `destinationsOf`,
    no de `decide`. Las ocho filas, más tres, corren en la matriz de antes y después.
  - Además, el subagente y la línea del archivo con `sure` y sin él.
  - En `sync`, `claim` y `done`: la pareja exacta, con y sin `allowPush`; la rama viva del repositorio propio; otro
    remoto con la misma rama; la misma URL con otra rama; sin la clave; sin destinos; con `subagent: true`; y el `off`
    con la URL que no coincide.
  - La revisión anotó como opinable que la prueba de `shell` no mira `byFile` ni `left`. Lo cubren la matriz y
    `push.test.js`.
- **Mutación 1**, que `sync` no compare la URL: se hizo. Se vio roja en una copia de `ops copy`.
- **Mutación 2**, que `sync` exija `allowPush`: se hizo. Roja.
- **Mutación 3**, que `sync` aplique la regla de rama viva: se hizo. Roja.
- **Mutación 4**, mover `allowPush` antes de la viva en `shell`: se hizo. Roja, y además roja en `push.test.js` con 2
  fallos. La evidencia no nombra qué aserción de `push-destination.test.js` cayó. La que corresponde a «`tasks:main` con
  `allowPush true`» es la fila `to('origin', 'main')`, que espera `live`.
- **Mutación sumada, sin la regla de lista vacía en `sync`**: roja.
- **No hay mutación sobre el subagente en `sync`**: se respetó, por la razón del caso (R29).
- **El antes y el después**: se hizo. `587-matrix.sh` del scratchpad corre once pushes en tres configuraciones por
  `execute('destructive', …)`, sobre git real y con el mensaje entero de cada freno. Son las ocho filas de la medición
  más `--tags`, `--all` y una redirección en el medio. La salida es idéntica con el motor de `HEAD` y con el nuevo (abajo).
  La primera revisión armó además una matriz propia de 120 filas, también idéntica, con el `.push-log` de cada push que
  pasa (6 entradas `via: .ops-approval`); eso consta sólo en su informe, sin salida guardada. Las pruebas de los archivos que empujan quedaron sin tocar y en verde:
  `push.test.js` tiene sus 16, y con `approval-place`, `delivery`, `native-confirmation` y `git-command-reading` son 80.
- **Sin la clave `tasks`, la salida del guard es la de hoy**: se hizo en el cierre, con la misma matriz y la clave
  sacada del `ops.config.json` del banco (`587-matrix-nokey.sh`). Sale idéntica entre `HEAD` y el motor nuevo, e
  idéntica también a la matriz con la clave.
- **Decisión 1, URL exacta**: se hizo en la función (`to.url !== tasks.repo`). Resolver la clave relativa va con el 598.
- **Decisión 2, el guard de push no mira la clave en la 1b**: se hizo. El canal `shell` no lee `tasks`, y la prueba de
  tabla y la matriz con y sin clave lo comprueban. Por eso el síntoma del caso sigue en el guard a propósito: con
  `allowPush` pasa `push otro tasks` (fila 4 de la matriz). Lo que cambió es que la regla que lo rechaza ya existe para
  `sync`.
- **Decisión 3, el texto de R10 va con el 598**: le tocaba a otro. `commits.md` no se tocó.
- **`sync` no escribe el rastro de push**: decidido. `decide` no toca `trails.js`, y el rastro sigue siendo de `publish`.
  Que `sync` no lo escriba se comprueba en el 598, que es quien publica.
- **Tradeoff, cambiar el orden de las reglas**: se comprobó. La matriz compara mensajes enteros y no sólo «frena» o
  «pasa», y la mutación 4 se vio roja.
- **Tradeoff, el chat y el archivo de aprobación quedan afuera**: se hizo así. `decide` recibe `filed` ya leído, y el
  chat lo consulta `publish`.
- **Tradeoff, el texto de R10**: va con el 598 (decisión 3).
- **Tradeoff, quién más depende**:
  - `engine/hooks/shell.js:235` sigue siendo el único que llama a `publish`, sin cambios.
  - `engine/hooks/live-commit.js:23` y `:65` usan `liveBranches`, que no cambió.
  - El consejo de `engine/cli/claims.js` (`publishAdvice`, «commiteá y empujá») sigue igual hasta el punto 7.
  - `decide` no tiene otro consumidor que `push.js`.
  - El CHANGELOG de 0.125.0 suma el 587 a la entrada del modo de tareas.
- **Prioridad**: lo que pedía el punto 4 de la fase 1b existe. Los puntos 6 y 7 ya tienen la regla y no tienen que
  copiar la del guard.
- **Resumen, los dos daños**: la decisión ya existe fuera del hook, y `publish` sólo frena con lo que `decide` devuelve.
  La regla de la pareja exacta ya existe. Su uso real queda para el 598.

Lo corrido:

- La línea de base y el antes y el después, con `587-matrix.sh` del scratchpad: `587-matrix.before.out` sale del motor
  de `HEAD` y `587-matrix.after.out` del nuevo, y el `diff` es vacío. Las dos tienen el mismo sha256 (`5bdb1af1…`).
- En el cierre se repitió todo con los dos motores. Para el de `HEAD` se usó una copia de `git archive HEAD engine
  package.json`, sin `push-destination.js`. Las cuatro salidas coinciden con `cmp`:
  - la matriz con la clave y el motor nuevo, igual a `587-matrix.after.out`;
  - la matriz con la clave y el motor de `HEAD`, igual a `587-matrix.before.out`;
  - la matriz sin la clave, igual entre `HEAD` y el nuevo;
  - la matriz sin la clave, igual a la que tiene la clave.

  La repetición fue necesaria porque `push-destination.js` se modificó a las 19:02:11 UTC, después del
  `587-matrix.after.out` de las 18:58. Abajo va la salida de ahora: los `###` van como `==` y cada mensaje se cortó a 60
  caracteres. Los mensajes enteros están en los `.out`:

```
== allowPush false
FRENA git -C ../ops-tasks push origin tasks  :: 'git push' publica cambios y requiere una acción humana. Lo …
FRENA git -C ../ops-tasks push  :: 'git push' publica cambios y requiere una acción humana. Lo …
FRENA git push origin tasks  :: 'git push' publica cambios y requiere una acción humana. Lo …
FRENA git -C ../ops-tasks push otro tasks  :: 'git push' publica cambios y requiere una acción humana. Lo …
FRENA git -C ../ops-tasks push origin tasks:main  :: 'git push' publica cambios en main, la rama viva, y requiere…
FRENA git -C ../own-tasks push origin main  :: 'git push' publica cambios en main, la rama viva, y requiere…
FRENA git push origin main  :: 'git push' publica cambios en main, la rama viva, y requiere…
FRENA git -C ../ops-tasks push origin tasks (subagente) :: 'git push' desde un subagente no se publica, con ningún perm…
FRENA git push origin feat/x --tags  :: 'git push' publica cambios y requiere una acción humana. Lo …
FRENA git push --all origin  :: 'git push' publica cambios en todas las ramas, la rama viva,…
FRENA git push origin main 2>&1 x  :: 'git push' trae algo después de una redirección, así que no …
== allowPush true
PASA  git -C ../ops-tasks push origin tasks
PASA  git -C ../ops-tasks push
PASA  git push origin tasks
PASA  git -C ../ops-tasks push otro tasks
FRENA git -C ../ops-tasks push origin tasks:main  :: 'git push' publica cambios en main, la rama viva, y requiere…
FRENA git -C ../own-tasks push origin main  :: 'git push' publica cambios en main, la rama viva, y requiere…
FRENA git push origin main  :: 'git push' publica cambios en main, la rama viva, y requiere…
FRENA git -C ../ops-tasks push origin tasks (subagente) :: 'git push' desde un subagente no se publica, con ningún perm…
PASA  git push origin feat/x --tags
FRENA git push --all origin  :: 'git push' publica cambios en todas las ramas, la rama viva,…
FRENA git push origin main 2>&1 x  :: 'git push' trae algo después de una redirección, así que no …
== allowPush true ,"pushToLiveBranches":["main"]
PASA  (las siete primeras filas)
FRENA git -C ../ops-tasks push origin tasks (subagente) :: 'git push' desde un subagente no se publica, con ningún perm…
PASA  git push origin feat/x --tags
FRENA git push --all origin  :: 'git push' publica cambios en todas las ramas, la rama viva,…
FRENA git push origin main 2>&1 x  :: 'git push' trae algo después de una redirección, así que no …
```

- Las pruebas, repetidas en el cierre sobre el árbol actual: `node --test` de `push-destination`, `push`,
  `approval-place`, `delivery`, `native-confirmation` y `git-command-reading` devolvió `tests 82`, `pass 82` y `fail
  0`, que son las 80 de antes más las 2 nuevas. `push.test.js` solo da `tests 16`.
- Las mutaciones, en copias de `ops copy` que estaban en verde antes de mutar: las cinco de arriba se vieron rojas, y el
  contraste del cierre las repitió (`contraste-587.md`) con la aserción que cae en cada una: la 1, «sync: otro remoto con
  la misma rama»; la 2, el primer `allow` de `sync`; la 3, «sync: la rama viva del repositorio propio»; la 4, la fila de
  `push origin main` con `allowPush: true`, más 2 fallos en `push.test.js`; la de la lista vacía, «sync: sin destinos no
  pasa nada».
- `npm run ci` (`ci-587.txt`): rc=0, `tests 2067`, `pass 2067` y `fail 0`, y la cobertura dice «160 archivo(s) en su
  piso o por encima». `push-destination.js` midió 100/100/100. Terminó a las 19:13 UTC y arrancó en la misma llamada que
  declaró `destinations` como palabra inglesa, después de ese cambio; lo único posterior es prosa de este cierre.

Lo que el enunciado no preveía:

- Que la forma natural fuera un veredicto por push y no uno por destino.
- Que `{ tags }` no llegue a la salida de `destinationsOf`.
- Que la lista vacía en `sync` necesitara su propio rechazo. Sin él, `off` vacío daba `allow`, y lo encontró la primera
  revisión.
- Que `test/repo/language.test.js` estuviera en rojo desde `b69314b2`. La razón es `pasteable`, que venía de la prosa del
  cierre del 586. Se declaró en `test/support/english-words.txt`, junto con `channel`.
- Que `ops-commands.test.js` frenara la mención de `ops tasks sync` en el encabezado del módulo, porque el comando no
  existe todavía. Se reescribió.
- Que `coverage:update` reescribiera `test/tools/coverage-baseline.json` entero. El piso de `push-destination.js` se
  agregó a mano.

**Sin probar:** lo que sigue.

- Ninguna sesión con modelo: el guard no depende de él.
- La matriz entra por `execute` y no por el shim de un adaptador. Los runners de Codex, Gemini y Antigravity no se
  corrieron.
- La regla de `sync`, `claim` y `done` no tiene todavía quien la llame por el camino de producción, así que está probada
  sólo con la tabla. Su uso real es del 598.

### Lista de cierre

1. hecho: `587-matrix.before.out`, la matriz con el motor de `HEAD` antes del cambio; repetida en el cierre desde una
   copia de `git archive HEAD`, igual con `cmp`.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: se hizo distinto. No hubo rojo previo de la prueba nueva, porque el módulo no existía. Su rojo se vio con las
   cinco mutaciones, y el verde está en el árbol actual (82 de 82 en los archivos que empujan).
4. hecho: las mutaciones 1 a 4 del caso y la de la lista vacía en `sync`, en copias de `ops copy` en verde antes, todas
   rojas. La 4 dio además 2 fallos en `push.test.js`. No sobrevivió ninguna; qué aserción cae en cada una, en «Lo corrido».
5. hecho: es un reemplazo, y el antes y el después están lado a lado: la matriz de once filas en tres configuraciones,
   con mensajes enteros, con y sin la clave, idéntica con los dos motores y repetida sobre el código actual en el
   cierre. Además, la matriz de 120 filas de la primera revisión, que consta sólo en su informe.
6. hecho: banco con remotos bare y git real, por `execute('destructive', …)`, sin dobles. Lo viejo dejó de decidir
   adentro y la salida no se movió.
7. no aplica: el guard no depende de un modelo ni de un sistema externo, y el caso no pide correr nada más. Los
   adaptadores que no son de Claude, y el shim de cualquiera, van en «Sin probar».
8. hecho: corrieron por la matriz los once pushes en las tres configuraciones, con y sin la clave. Por la tabla corrieron
   los canales `sync`, `claim` y `done`. No corrieron un `sync` real, que no existe todavía, ni ningún adaptador.
9. hecho: dos motores, dos repositorios (`ops` y `own-tasks`), dos remotos (`origin` y `otro`), tres configuraciones y
   la configuración con y sin la clave.
10. hecho: `shell.js:235` es el único que llama a `publish`. `live-commit.js:23` y `:65` usan `liveBranches`, que no
    cambió. `claims.js` (`publishAdvice`) sigue igual hasta el punto 7. `decide` sólo la usa `push.js`. El CHANGELOG
    de 0.125.0 suma el 587.
11. hecho: la primera revisión dio «aprobar con correcciones»: dos líneas de más de 120 caracteres, `channel` sin
    declarar, y un encabezado que afirmaba que `destinationsOf` da `url` y que `ops tasks sync` existía. Se corrigió
    todo. Se aplicaron dos opinables: la lista vacía en `sync` y el comentario del `subagent`. Quedaron sin aplicar los
    `reason` en español, que la prueba de `shell` no mire `byFile` ni `left`, y las cinco formas en lugar de ocho filas.
    La segunda revisión, sobre lo cambiado, dio «aprobar»: se le pidió después del `npm run ci` de las 19:03, que ya corría
    sobre el encabezado final (el cambio de las 19:02:11 fue partir una línea de ese encabezado). Lo que cambió después
    es sólo prosa y la lista de palabras inglesas. El contraste del cierre leyó además el código final como pasada
    independiente y no encontró nada que impida entregar; lo que encontró (tres cosas que este cierre mandaba al 598 y el
    598 no tenía escritas) se sumó al paso 5 del 598 en el mismo cambio.
12. hecho: pasada uno por uno sobre los tres comentarios que agrega el diff (el encabezado de `push-destination.js`,
    el del archivo de prueba y el de la línea del archivo de aprobación): son ciertos y no repiten los de `push.js`; la
    puerta de comentarios pasa.
13. hecho: `npm run ci` sobre el árbol final, con los dos archivos nuevos stageados, rc=0, 2067 de 2067, terminado
    19:13 UTC. Antes, la puerta de idioma marcó `destinations`, que la prosa de este cierre usa, y se declaró inglesa en
    `test/support/english-words.txt`.
14. hecho: este cierre recorre la firma, los destinos, los parámetros, las reglas por canal, la prueba, las cuatro
    mutaciones y la sumada, el antes y el después, «sin la clave», las tres decisiones y la del rastro, los cuatro
    tradeoffs, la prioridad y el resumen.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
