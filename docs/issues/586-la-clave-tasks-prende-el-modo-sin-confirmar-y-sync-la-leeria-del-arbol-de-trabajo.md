---
caso: 586
titulo: la clave tasks prende el modo sin confirmar, y sync la leería del árbol de trabajo
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 586 — La clave `tasks` prende el modo sin que nadie lo confirme, y lo que decide el destino se lee del archivo sin commitear

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el punto 4 de la fase 1b del plan de equipos grandes
(`docs/plans/large-teams.md`, secciones 8 y 13), y `ops tasks sync` (punto 6) toma su destino de esta clave: sin decidir
de dónde la lee, la función de destino del 587 no tiene entrada fija.

## Resumen

El plan pide «la clave `tasks` protegida» cambiando `keysOf` para que lea una clave de la raíz (sección 8). Medido contra
el código de hoy, **eso ya no hace falta**: el 567 la clasificó como llave que afloja (`engine/hooks/config-keys.js:53-57`,
`:77`), y escribirse un repositorio o una rama nuevos ya frena por la herramienta de edición, por fragmento y por `sed`.
Quedan dos huecos que el plan no nombra:

1. **Prender el modo no se pregunta.** `tasks: {}` o `tasks: { "closing": "18:00" }` pasan sin confirmar, y con eso solo
   el motor entra en modo de tareas (`engine/planning/view.js:41` mira que sea un objeto) y el guard de límites abre la
   carpeta de la persona en el árbol (caso 570).
2. **Lo que el guard no ve, el archivo lo dice igual.** Por shell, `node -e`, `python3 -c`, `perl -pi`, `jq … | sponge`,
   `dd of=`, `ln -sf` y `git checkout <rama> -- ops.config.json` escriben el archivo sin que ningún guard de `pre-shell`
   frene. Es el límite declarado de la lectura de comandos (`engine/hooks/shell-changes.js:6-8`), el mismo que tiene hoy
   `runner.allowPush`, y no se arregla leyendo más comandos (decidido: «no pulir la lectura de comandos» salvo incidente).
   Lo nuevo es que `sync` publica **por dentro del motor**, donde ningún guard de push mira (plan, sección 8): si toma el
   destino del archivo tal como está en disco, una escritura que el guard no vio elige a dónde se empuja el árbol.
   Este caso decide de dónde la lee (decisión 1: de `HEAD`); construirlo es del paso 2 del 590.

Lo demás del punto 4 ya existe: la clave (`repo`, `branch`, `closing`) se valida (`engine/config/validate.js:371-389`) y
su presencia es el modo opt-in (`view.js:41`). Este caso no los rehace.

## Medición (antes de escribir el caso)

Qué protege hoy de verdad, con el motor de esta rama (`56245dc6`), sobre el banco `ops bench sidecar` y llamando a
`execute`/`executeAll` de `engine/hooks/run.js` con `cwd` en la instancia, sin `CLAUDE_PROJECT_DIR` ni `OPS_ROOT`:

| Escritura de `ops.config.json` | Guard | Resultado |
|---|---|---|
| `Write` que agrega `tasks: { repo, branch }` | `ops-config` | frena: «afloja … tasks git@x:o/ops.git#tasks» |
| `Write` que agrega `tasks: {}` | `ops-config` | **pasa** |
| `Write` que agrega `tasks: { closing: "18:00" }` | `ops-config` | **pasa** |
| `Write` que agrega `tasks: true` | `ops-config` | pasa (no prende el modo: `view.js:41` pide objeto) |
| `Edit` con fragmento | `ops-config` | frena: no llega como JSON completo |
| `sed -i`, `cp`, `mv`, `cat >`, `git show x:… >`, `install`, `rsync` | `ops-config-shell` | frena |
| `node -e`, `python3 -c`, `perl -pi`, `jq \| sponge`, `dd of=`, `ln -sf`, `git checkout x -- ops.config.json`, `bash script.sh` | todo `pre-shell` | **pasa** |

Y el efecto del modo prendido sin confirmar, con una instancia armada como `instance()` de
`test/hooks/tree-boundary.test.js` (fuera de `/tmp`, `CAUCE_OWNER=ana@example.com`), escribiendo
`../acme-ops-tasks/people/ana/notes.md` con `workspace-boundary`:

```
sin tasks        → FRENA …/acme-ops-tasks/people/ana/notes.md está, fuera de las raíces declaradas
tasks {}         → escribir people/ana/notes.md PASA
tasks {closing}  → escribir people/ana/notes.md PASA
tasks true       → FRENA …/acme-ops-tasks/people/ana/notes.md está, fuera de las raíces declaradas
tasks completo   → escribir people/ana/notes.md PASA
```

`ops check planning` sobre `tasks: {}` falla por el validador, pero los guards no leen `check`: el límite se abre igual.

## Reproducción

Desde la raíz del checkout de Cauce, sobre el banco (que no cae en `/tmp`, donde el guard de límites exime todo):

```bash
b=$PWD/$(node engine/cli/ops.js bench sidecar)   # <banco>/ops; sale relativa, se hace absoluta
node -e '
const { execute } = require("./engine/hooks/run"); const fs = require("fs")
const ops = process.argv[1], file = ops + "/ops.config.json", base = JSON.parse(fs.readFileSync(file, "utf8"))
for (const tasks of [{ repo: "git@x:o/ops.git", branch: "tasks" }, {}, { closing: "18:00" }]) {
  try { execute("ops-config", { cwd: ops, tool_input: { file_path: file, content: JSON.stringify({ ...base, tasks }) } })
    console.log("PASA ", JSON.stringify(tasks)) } catch (e) { console.log("FRENA", JSON.stringify(tasks)) } }
for (const command of [`node -e "require(\"fs\").writeFileSync(\"ops.config.json\",\"{}\")"`,
  "git checkout otra -- ops.config.json"]) {
  try { execute("ops-config-shell", { cwd: ops, tool_input: { command } }); console.log("PASA ", command) }
  catch (e) { console.log("FRENA", command) } }' "$b"
```

## Síntoma

```
FRENA {"repo":"git@x:o/ops.git","branch":"tasks"}
PASA  {}
PASA  {"closing":"18:00"}
PASA  node -e "require("fs").writeFileSync("ops.config.json","{}")"
PASA  git checkout otra -- ops.config.json
```

## Causa raíz

- `engine/hooks/config-keys.js:53-57` (`target`): devuelve algo sólo si cambian `repo` o `branch`. De ausente a `{}` los
  dos siguen `undefined` y la regla no ve nada; pero prender el modo es en sí lo que afloja el límite, porque
  `engine/planning/view.js:41` decide el modo por «es un objeto», no por que tenga destino.
- `engine/hooks/shell-changes.js:6-8`: la lectura de comandos «no se presenta como completa»; es la misma para
  `runner.allowPush` desde el caso 114 (`engine/hooks/ops-config.js:81-86`).
- `ops tasks sync` no existe todavía; el riesgo del segundo punto es de diseño, no un defecto de hoy.

**Lo que el plan afirma y no es así hoy:** «hay que cambiar `keysOf` para que lea también una clave de la raíz»
(sección 8). `keysOf` (`ops-config.js:46-49`) sólo decide si el cambio pasa por nombrar el archivo en el chat
(`:188-189`); el juicio de las llaves que aflojan corre después y aparte (`:193-194`), con ítem por valor
(`afloja tasks <repo>#<branch>`) que se confirma en el turno o con una línea en el archivo de aprobación
(`engine/hooks/boundary.js:80-81`). Sumar `tasks` a `PROTECTED` agregaría un segundo freno a lo ya frenado, con otra
salida.

## Fix propuesto

1. **Prender el modo cuenta como aflojar.** En `target`, de «no es objeto» a «es objeto» devuelve un ítem aunque no
   traiga destino (`tasks on`, o `<repo>#<branch>` cuando lo trae), y el cambio de `repo` o `branch` sigue como hoy.
   Prueba: los casos de `test/hooks/ops-config-keys.test.js:52-53` suman `{}` → `{ tasks: {} }` y
   `{}` → `{ tasks: { closing: "18:00" } }`, que tienen que nombrar qué aflojan; y en `tree-boundary.test.js`, que el
   `Write` de `tasks: {}` frene antes de que el límite se abra. **Mutación declarada:** devolver la primera condición de
   `target` a `!after || (was.repo === now.repo && was.branch === now.branch)` pone en rojo los dos casos nuevos de
   `ops-config-keys.test.js`.
2. **De dónde lee `sync` la clave se decide acá y se construye en el 590** (decisión 1): `sync` la lee de `HEAD` del
   checkout de ops (`git show HEAD:ops.config.json`) y se niega si el archivo en disco trae otro `tasks`, diciendo los
   dos. Así una escritura que el guard no vio no elige destino: tiene que pasar por un commit, que
   deja rastro y que en la rama viva frena `live-commit`. La construcción, su prueba («`tasks` en disco distinto del de
   `HEAD` → se niega») y su mutación («leer el de disco» la pone en rojo) van en el paso 2 del 590 y no acá: la función
   de destino del 587 es pura —recibe `tasks` ya resuelta y no lee disco—, así que en ella ese contraste no se puede
   probar. Este caso entrega el punto 1 y la decisión.
3. **El plan se corrige** donde dice que falta `keysOf`: lo hace quien lleve el plan, no este caso (el brief de la tanda
   no deja editarlo). Va en el cierre.

**Sin la clave `tasks`**, la salida de cada guard es la de hoy: con `ops.config.json` sin `tasks`, `loosened(before,
after)` devuelve lo mismo antes y después del cambio para todas las llaves de `CASES`, y la matriz de la medición de
arriba (sin la fila de `tasks`) se repite igual, lado a lado.

## Decisiones

1. **Decidido el 2026-11-27: `sync` lee la clave de `HEAD` y se niega si difiere de la del disco.** Es lo que convierte en
   rastro las siete formas de shell que hoy pasan, sin pulir la lectura de comandos. Lo que cuesta: una persona que
   cambia la clave a mano tiene que commitearla antes de sincronizar, que es lo que ya pide `ops tasks move` (plan,
   sección 12, paso 1). Leerla de `origin/main` sería más fuerte y pide red en cada `sync`; el `fetch` de ops ya ocurre
   (sección 8, «Leer lo de otros»), pero integrar no debería depender de él.
2. **Decidido el 2026-11-27: `tasks` conserva la confirmación de las llaves que aflojan, con línea pegable en el archivo
   de aprobación; no pasa a `PROTECTED`.** El ítem lleva el valor (`afloja tasks <repo>#<branch>`), así que una línea
   pegada abre ese destino y no cualquier cambio futuro; y la del permiso de push no tiene salida sin chat, que en una
   máquina sin sesión interactiva deja la clave sin forma de prenderse.
3. **Decidido el 2026-11-27: `tasks.closing` no se protege**: cambia cuándo se publica, no a dónde (plan, sección 8).

## Tradeoffs

- **Prender el modo pasa a pedir una confirmación más**, también a la persona que lo prende a propósito con un `Write`.
  Es una sola vez por instancia. Se comprueba que no frena de más con el caso que ya existe: de `{repo, branch}` a
  `{repo, branch, closing}` sigue sin preguntar.
- **Leer la clave de `HEAD`** (decisión 1) hace que un `sync` recién configurado y sin commitear se niegue: el
  mensaje tiene que decir que falta el commit, no que el remoto no coincide. Se comprueba en la prueba del paso 2 del
  590, con el texto.
- **Lo que no cierra:** un agente que commitea la clave cambiada en una rama de trabajo y hace `checkout` de esa rama en
  ops cambia también `HEAD`. Deja dos commits y un `checkout` en la historia, que es la protección contra el error y no
  contra la mala fe (plan, sección 10, «El modelo de amenaza»). Se dice así en el cierre y en la guía (fase 5).
- **Retroceso posible:** tocar `target` cambia el ítem de una llave que ya se pidió confirmar; una línea pegada con la
  forma vieja (`afloja tasks <repo>#<branch>`) tiene que seguir valiendo cuando el cambio trae destino. Se comprueba con
  una prueba que pega la línea vieja y escribe la clave completa.

## Contexto de descubrimiento

Revisión del punto 4 de la fase 1b contra el código, 2026-11-27, antes de construirlo: medir qué protege hoy la clave
que el plan da por desprotegida.

## Relacionados

- 567, que validó la clave y la clasificó como llave que afloja.
- 570, el límite que se abre al prender el modo.
- 571, el registro de personas: con el modo prendido sin confirmar, lo que decide qué carpeta se abre es el registro, y
  ése sí se confirma.
- 566 y 568, el registro y los comandos que escriben: no los toca.
- 569: no lo toca.
- 587, la función de destino que recibe esta clave.
- 590, cuyo paso 2 construye y prueba la lectura de la clave desde `HEAD` de la decisión 1.

## Cierre

Se hizo el punto 1 del fix en `engine/hooks/config-keys.js` (`target`, la regla de `tasks` entre las llaves que
aflojan): pasar de «no es objeto» a «es objeto» da un ítem aunque no traiga destino —`tasks on`, o `tasks <repo> rama
<branch>` si trae los dos como texto—; con el modo ya prendido, el ítem sale sólo si el destino nuevo trae `repo` y
`branch` y cambió. El ítem dejó de usar `#` propio, porque la línea que el bloqueo ofrecía pegar no coincidía nunca. Y
el contraste del cierre encontró que, con `#` dentro del valor, este cambio abría un destino sin confirmar; se arregló
en `engine/hooks/ops-config.js` (abajo).

Contra el caso:

- **Fix 1, prender el modo cuenta como aflojar**: se hizo, con dos diferencias de forma. El ítem con destino es
  `<repo> rama <branch>` y no `<repo>#<branch>`: el archivo de aprobación lee `#` como comentario
  (`engine/hooks/approval.js:64`, `line.replace(/#.*$/, '')`), así que la línea pegada `afloja tasks
  git@x:o/ops.git#tasks` se leía `afloja tasks git@x:o/ops.git` y no dejaba pasar ni su propio destino (medido abajo,
  motor de antes, [2] con el mismo destino). Y con el modo ya prendido, sacar el destino o dejarlo a medias
  (`{repo, branch}→{}`, `{repo, branch}→{repo}`, `{}→{repo}`) no da ítem: no publica en ningún lado. La primera versión
  sí daba `on` ahí; lo encontró la revisión independiente y se corrigió.
- **Fix 1, prueba en `ops-config-keys.test.js`**: se hizo. En «cada llave afloja en una sola dirección…» (comentario
  «Caso 586.»): `{}→{tasks:{}}` y `{}→{tasks:{closing:'18:00'}}` dan `['tasks on']`; `{}→{tasks:true}` da `[]`; los tres
  que angostan dan `[]`; `{tasks:{}}→{tasks:{repo, branch}}` da `['tasks r rama tasks']`; y, sumadas por el contraste,
  con el modo ya prendido un cambio de `repo` da `['tasks s rama tasks']` y uno de `branch` da `['tasks r rama otra']`.
  El par de `tasks` de `CASES` pasó a esperar `git@x:o/ops.git rama tasks`.
- **Fix 1, prueba en `tree-boundary.test.js`, que el `Write` de `tasks: {}` frene antes de que el límite se abra**: se
  hizo distinto, en `ops-config-keys.test.js`: la prueba «prender el modo de tareas se confirma con la línea que ofrece
  el bloqueo, para ese destino y no otro» comprueba que el `Write` de `tasks: {}` frena en `ops-config` con «afloja lo
  que frena a un agente: tasks on.». Como ese guard frena el `Write`, el archivo no cambia y el límite no llega a
  abrirse: es lo mismo medido en el guard que frena, y la prueba real lo confirma por el shim que corre todos los guards
  de archivo ([2]). La revisión independiente lo anotó como opinable.
- **Fix 1, mutación declarada** (devolver la primera condición de `target` a `!after || (was.repo === now.repo &&
  was.branch === now.branch)`): se hizo, roja con 2 fallos (abajo).
- **Fix 2, de dónde lee `sync` la clave**: le tocaba a otro, como el caso ya decía: la decisión está tomada (decisión 1)
  y la construcción, su prueba y su mutación van en el paso 2 del 590. Este caso no trae código de eso.
- **Fix 3, corregir el plan donde dice que falta `keysOf`**: se hizo, en dos tandas. `410700c4` («docs(plans): correct
  what protects the tasks key and add review») corrigió la sección 8 de `docs/plans/large-teams.md`; el contraste
  encontró que la sección 13 seguía diciendo lo mismo —el punto 1, «su protección por `keysOf`», y el punto 4,
  «`keysOf` leyéndola de la raíz»—, y se corrigieron en este cambio: el punto 1 dice que en el 4 siguen «prenderla sin
  destino y la función de destino», y el 4, que prenderlo también se confirma (caso 586) y que `repo` y `branch` los
  protege desde la 1a la confirmación de las llaves que aflojan, no `keysOf`.
- **Sin la clave `tasks`, la salida de cada guard es la de hoy**: se hizo, más acotado de lo que el caso enumera. En la
  prueba real, el control (`project: 'otro'`, sin `tasks`) da [0] con los dos motores; `target(undefined, undefined)` da
  `[]` en los dos (contraste del cierre); y en la prueba de todas las llaves de `CASES` sólo cambió el par de `tasks`.
  La matriz de la medición de arriba no se repitió fila por fila: sus filas de shell son de `ops-config-shell`, que no
  llama a `loosened`, cuyo único consumidor es `engine/hooks/ops-config.js` en `judgeWrite`. Lo que sí cambia sin la
  clave es lo del arreglo de `pasteable` (abajo): un ítem de cualquier llave con `#` o salto de línea, y un `declara`
  con ellos, ya no se ofrecen para pegar.
- **Decisión 1, `sync` lee de `HEAD`**: decidida; no deja código en este caso: se construye en el 590 (Fix 2).
- **Decisión 2, `tasks` conserva la confirmación con línea pegable y no pasa a `PROTECTED`**: se hizo distinto en la
  forma del ítem, que la decisión escribía `afloja tasks <repo>#<branch>`. Con `#` la línea pegable no existía; ahora
  sí: la prueba saca la línea del mensaje real del bloqueo, comprueba que es `afloja tasks git@x:o/ops.git rama
  tasks`, la pega en `planning/.ops-approval` y comprueba que ese destino pasa y otro (`otro.git`) frena. Cuando el
  valor trae `#` o un salto de línea, no hay línea pegable: se confirma en el chat o, sin chat, lo escribe una persona a
  mano. `PROTECTED` no se tocó.
- **Decisión 3, `tasks.closing` no se protege**: se hizo: el caso de `CASES` que angosta, `{repo, branch}→{repo,
  branch, closing}`, sigue dando `[]`.
- **Tradeoff, prender el modo pide una confirmación más**: es así, y que no frena de más lo comprueba el mismo caso de
  `CASES` de la decisión 3, en verde.
- **Tradeoff, un `sync` recién configurado y sin commitear se niega**: le toca al 590, paso 2, con su texto.
- **Tradeoff, lo que no cierra** (commitear la clave en una rama de trabajo y hacer `checkout` de esa rama en ops):
  sigue sin cerrar, y se dice acá; es la protección contra el error y no contra la mala fe (plan, sección 10). La
  mención en la guía es de la fase 5, no de este caso.
- **Tradeoff, una línea pegada con la forma vieja tiene que seguir valiendo**: se hizo distinto, porque no se podía
  cumplir: la forma vieja nunca funcionó, por el `#` de arriba. Medido con el motor de antes, la línea pegada `afloja
  tasks git@x:o/ops.git#tasks` frena también su propio destino. El ítem cambió de forma, y lo que se comprueba es que la
  línea que ofrece el bloqueo de ahora deja pasar ese destino y no otro. El formato `repo#branch` no salió en ninguna
  versión publicada (`git tag --contains 0ca8e854` vacío), así que no hay instancias con esas líneas.

**El retroceso que encontró el contraste del cierre.** Con `#` dentro del valor —la rama `feat#1`, que git acepta—, el
bloqueo ofrecía `afloja tasks r rama feat#1`; pegada, el archivo la cortaba en `afloja tasks r rama feat`, que frenaba
`feat#1` y **dejaba pasar `feat`**, un destino que nadie confirmó. Con el motor de antes la misma sonda frenaba las dos
ramas, porque la línea truncada `afloja tasks r` no coincidía con ningún ítem: lo nuevo era que la forma `rama` hace
coincidir el prefijo con un ítem real. El corte era de todas las llaves (`boundedCommands +make t#1`, `mcpReads
+srv#tool` ya se ofrecían y se leían truncados), así que el arreglo va en `engine/hooks/ops-config.js`: `pasteable(item)`
(`!/[#\r\n]/`) deja fuera de lo que se ofrece para pegar todo ítem con `#` o salto de línea, para `afloja …` y también
para `declara <ruta>`, que tiene el mismo corte, y el bloqueo dice por qué con `UNPASTEABLE`: «el valor trae «#» o un
salto de línea, que el archivo de aprobación no lee entero; se confirma en el chat, o sin chat lo escribe una persona a
mano en ops.config.json». Pruebas, en la de la línea pegable: con `branch: 'feat#1'` el bloqueo no ofrece la línea y
dice «Por archivo no hay línea que pegar para afloja tasks r rama feat#1: el valor trae «#»»; y un `mcpReads` con salto
de línea no ofrece línea, porque el salto colaba una segunda línea pegable que aprobaba otra llave
(`afloja runner.commitToLiveBranch true`).

Línea de base: `node --test test/hooks/ops-config-keys.test.js`, 3 de 3 antes del cambio; y con el `config-keys.js` de
`HEAD` las pruebas tocadas fallan (2 fallos).

Lo corrido:

- `ops-config-keys.test.js`: roja contra `config-keys.js` de `HEAD` (2 fallos) y verde después, 4 de 4. El contraste lo
  rehízo en una copia y además vio fallar las aserciones nuevas solas, con `CASES` devuelto a `#tasks` y el motor de
  `HEAD`.
- Mutaciones en copias de `ops copy`, verdes antes de mutar, todas rojas:
  - en `target`: la declarada en el caso → 2 fallos; volver al `#` en el ítem → 2 (la línea exacta y el
    `doesNotThrow` de la línea pegada); no dejar pasar lo que angosta → 1; y del contraste, sin `'on'` → 2,
    `on = !!value` → 1, el modo ya prendido pregunta siempre → 1, comparar sólo `repo` → 1 y comparar sólo `branch` → 1.
    Las dos últimas sobrevivían antes de sumar las aserciones de cambio de `repo` y de `branch` con el modo prendido.
  - Quitar `to.length &&` de la última línea de `target` sobrevivía y es equivalente —con `to` vacío devuelve `[]`
    igual—, así que se quitó del código.
  - en `ops-config.js`: ofrecer igual la línea con `#` (`pasteable` que deja pasar todo) → 1 fallo; filtrar sólo `#` y
    no los saltos de línea → 1. La primera versión de esa prueba miraba la línea colada con dos espacios delante y la
    mutación sobrevivía; se corrigió para afirmar el aviso de «no hay línea que pegar».
  - Un primer intento de la mutación del `#` con `sed` no se aplicó, y se repitió con Python.
- Prueba real, `586-real.sh` y `586-real.out` del scratchpad: banco sidecar de `ops init` con el adaptador de Claude,
  un `Write` de `ops.config.json` por el shim `guard-files.sh`, con el motor de antes (`git archive HEAD`) y el árbol.
  Entre corchetes el exit del shim; los `##` de la salida van como `==`. En la fila `{repo, branch}` el script corta el
  ítem en el primer espacio, así que del árbol se ve sólo `git@x:o/ops.git`; la línea entera es la de «pegada»:

```
== motor head
  tasks: {}                [0]
  tasks: {closing:'18:00'} [0]
  tasks: {repo, branch}    [2]  afloja tasks git@x:o/ops.git#tasks
  control, project: 'otro' [0]
  pegada «afloja tasks git@x:o/ops.git#tasks»: el mismo destino [2] · otro destino [2]
== motor arbol
  tasks: {}                [2]  afloja lo que frena a un agente: tasks on
  tasks: {closing:'18:00'} [2]
  tasks: {repo, branch}    [2]  afloja tasks git@x:o/ops.git
  control, project: 'otro' [0]
  pegada «afloja tasks git@x:o/ops.git rama tasks»: el mismo destino [0] · otro destino [2]
```

  Lo viejo se fue (`tasks: {}` y `{closing}` pasaban con [0]; la línea pegada no dejaba pasar nada) y lo nuevo aparece.
  Se repitió sobre el código final, después del arreglo de `pasteable`, con las mismas salidas (`diff` vacío contra el
  `.out`). El borde del `#` dentro del valor no está en esta prueba real: lo cubren la sonda del contraste y las
  pruebas de arriba.
- `npm run ci` sobre el árbol final, después del último cambio: rc=0, 2065 de 2065, terminado 18:14 UTC
  (`ci-586.txt` del scratchpad).

Lo que el enunciado no preveía: que la línea pegable que la decisión 2 y el último tradeoff daban por existente no
funcionara nunca desde el 567, por el `#` que el archivo de aprobación lee como comentario; lo encontró la revisión
independiente. Que la primera versión del arreglo diera `on` al sacar el destino con el modo prendido, que no afloja
nada. Que sacar el `#` del ítem, sin más, empeorara el borde del `#` dentro del valor: el cierre anterior lo daba por
«del lado seguro», y era falso —dejaba pasar `feat`—; lo encontró el contraste del cierre. Que el mismo corte del
archivo de aprobación tocara a todas las llaves y a `declara`, y que un salto de línea en un valor colara una línea
pegable para otra llave. Y que nada probara un cambio de destino con el modo ya prendido, que es lo que más cuida la
llave. Queda anotado, sin caso: una línea con `#` escrita a mano en el archivo de aprobación sigue abriendo su prefijo
(`afloja boundedCommands +a#b` pegada deja pasar `['a']`); el bloqueo ya no la ofrece, y escribirla a mano es otra
cosa que pegar lo ofrecido.

**Sin probar:** ninguna sesión real con modelo: es un guard sin modelo de por medio, y la prueba real entra por el shim
del adaptador de Claude; los adaptadores de Codex, Gemini y Antigravity no se corrieron. Las tres sugerencias de la
última revisión (saltos de línea, `declara`, el texto sin chat) no tuvieron otra pasada de revisión.

### Lista de cierre

1. hecho: `ops-config-keys.test.js` 3 de 3 antes del cambio, y las pruebas tocadas rojas contra el `config-keys.js` de
   `HEAD`; la prueba real con el motor de antes, pegada arriba.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: las pruebas tocadas, rojas antes del arreglo (2 fallos) y verdes después; el contraste vio además fallar
   solas las aserciones nuevas con el motor de `HEAD`.
4. hecho: mutaciones en copias de `ops copy`, verdes antes, todas rojas: la declarada (2 fallos), volver al `#` (2), no
   dejar pasar lo que angosta (1), sin `'on'` (2), `on = !!value` (1), preguntar siempre con el modo prendido (1), sólo
   `repo` (1), sólo `branch` (1), ofrecer la línea con `#` (1) y filtrar sólo `#` (1). Las de sólo `repo` y sólo `branch`
   sobrevivían y se contestaron con dos aserciones; la de quitar `to.length &&` sobrevivía por equivalente y se quitó
   del código; la de los saltos de línea sobrevivía con la primera versión de su prueba, que se corrigió.
5. hecho: cambia la forma del ítem (sin `#`) y deja de ofrecer para pegar los ítems con `#` o salto de línea, que son
   quitas: la línea exacta y el `doesNotThrow` de la línea pegada se vieron rojos con la mutación que devuelve el `#`, y
   el `doesNotMatch` y el aviso de «no hay línea que pegar», con la que ofrece igual la línea con `#` y con la que no
   filtra los saltos de línea; y el antes y el después lado a lado en la prueba real.
6. hecho: banco sidecar de `ops init` con el adaptador de Claude, por el shim real, sin dobles: lo viejo (`tasks: {}`
   [0], la línea pegada inútil) se fue y lo nuevo aparece; repetido sobre el código final.
7. no aplica: el guard no depende de un modelo ni de un sistema externo; el runner se ejerció por el shim de Claude, y
   los de Codex, Gemini y Antigravity van en «Sin probar». El caso no pide correr nada más.
8. hecho: corrieron `tasks: {}`, `{closing}`, `{repo, branch}`, el control sin `tasks` y la línea pegada con el mismo
   destino y con otro, con los dos motores, repetido sobre el código final; el `#` y el salto de línea dentro del valor
   corrieron sólo por las pruebas y la sonda del contraste, no por el banco; no corrieron los adaptadores que no son de
   Claude.
9. hecho: dos motores sobre el mismo banco, y dos destinos contra la misma línea pegada (`ops.git` pasa, `otro.git`
   frena).
10. hecho: el único consumidor de `loosened` es `engine/hooks/ops-config.js` (`judgeWrite`), que ahora filtra lo
    pegable también para `declara`; el encabezado de `config-keys.js` («una línea pegada abre ese valor») remite a
    `ops-config.js` para lo que no se ofrece pegar; el par de `tasks` de `CASES` se actualizó; el CHANGELOG de 0.125.0
    suma el 586 a la entrada del modo de tareas; el plan se corrigió en la sección 8 (`410700c4`) y en la 13, puntos 1
    y 4.
11. hecho: tres revisiones independientes. La primera, «no aprobar»: la puerta de comentarios en rojo, la línea pegada
    con `#` que nunca funcionó y `on` al sacar el destino; las tres se corrigieron. La segunda, sobre lo cambiado,
    «aprobar». El contraste del cierre encontró el retroceso del `#` dentro del valor y las mutaciones que sobrevivían,
    y se arreglaron. La revisión de lo cambiado por el contraste, «aprobar», con tres sugerencias —saltos de línea,
    `declara`, el texto sin chat— que se aplicaron tal cual y no tuvieron otra pasada; la de los saltos de línea se vio
    en rojo con su mutación. Lo que anotó y ya pasaba antes —la línea con `#` escrita a mano— queda arriba, sin caso.
12. hecho: pasada de comentarios rehecha sobre el diff final, después del contraste. Cambió: el de `target` sobre el
    `#` pasó a «Sin `#` propio: el archivo de aprobación lo lee como comentario», sin la historia de que no coincidía y
    cierto también cuando el valor trae `#`; el encabezado de `config-keys.js` remite a `ops-config.js`; el comentario
    de encima de la prueba nueva pasó a su nombre («…, para ese destino y no otro») y se borró; la razón del filtro vive
    sólo en `ops-config.js`, encima de `pasteable`. Se quedan el agregado al encabezado de `target` y el de «con el modo
    ya prendido», que dicen un porqué que el código no dice; y «Caso 586.», que el contraste marcó como opinable sin
    frenar. La puerta de comentarios pasa (`npm run ci`).
13. hecho: `npm run ci`, rc=0, 2065 de 2065, terminado 18:14 UTC, después del último cambio (`ci-586.txt`). No hay
    archivos nuevos que stagear: el diff sólo modifica archivos trackeados.
14. hecho: este cierre recorre los tres puntos del fix, sus dos pruebas, la mutación, «sin la clave», las tres
    decisiones, los cuatro tradeoffs y el retroceso que encontró el contraste.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
