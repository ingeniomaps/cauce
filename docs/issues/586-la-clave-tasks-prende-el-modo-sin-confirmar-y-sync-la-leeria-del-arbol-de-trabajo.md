---
caso: 586
titulo: la clave tasks prende el modo sin confirmar, y sync la leería del árbol de trabajo
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 586 — La clave `tasks` prende el modo sin que nadie lo confirme, y lo que decide el destino se lee del archivo sin commitear

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es el punto 4 de la fase 1b del plan de equipos grandes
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
