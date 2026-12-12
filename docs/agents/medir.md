# Medir y evaluar

Se lee entero antes de evaluar un cargo, medir algo de Cauce, medir a mano un guard o una sesión real, o preparar la corrida a ciegas de una minor. Salió de `AGENTS.md`, que lo nombra y conserva lo que vale siempre.

## El banco de evaluación

Un cargo cuya entrega es una épica o una entrada de INBOX necesita un `planning/` donde escribir sea
legítimo, y acá no hay: el único que vive en este repo es `template/planning`, el molde. Por eso se
evalúa en un banco desechable.

```bash
node engine/cli/ops.js evaluate product-manager --bench 03-epic
```

Devuelve la ruta de una instancia desechable —`check` pasa, el catálogo resuelve desde adentro,
`planning/` está vacío y escribible— que `/agent-eval` usa como lugar de trabajo. Se recrea entera en
cada corrida: reutilizarla dejaría que lo que un cargo escribió el lunes sea contexto del que responde
el martes.

**Una por caso.** Con un banco compartido los casos de un cargo trabajan a la vez sobre el mismo
`planning/` y se leen entre sí: uno tomó por «una sesión anterior de este mismo cargo» lo que otro
acababa de escribir, y otro evaluó cuatro candidatas que en su enunciado no existían. Ninguno cambió de
veredicto, pero sus respuestas dejaron de ser las que el caso pedía medir.

El veredicto se escribe **junto al cargo**, no en el banco. El banco se borra; el contrato queda.

## El banco de medición

Medir algo de Cauce pide lo mismo que evaluar un cargo —una instancia desechable donde escribir sea
legítimo— y además que esté **poblada**: un guard que mira la cola no se puede medir sobre un `planning/`
vacío. Armarla a mano es lo que no salía; por qué no salía está en el encabezado de `engine/cli/bench.js`,
y acá está sólo cómo se usa.

```bash
node engine/cli/ops.js bench <suelto|tarea|sidecar> [--force]
```

Imprime la ruta de un banco que se recrea entero en cada corrida, con las mismas garantías que el de
evaluación —`check` pasa, el motor viene enlazado, el borrado se comprueba antes—. Una línea de trabajo armada
sobre el banco queda adentro, en `lines/`, y se va con él; las de antes de 0.111.0 quedaban al lado, y rehacerlo se
las lleva también. Los escenarios son las
tres formas en que una medición necesita el mundo, y se agrega uno cuando hace falta, no antes:

    suelto    la instancia sola, para medir un comando que no depende de la cola.
    tarea     una tarea en cola, reclamada y con plan, para los guards que miran ese estado.
    sidecar   instancia y producto en repositorios distintos, para lo que depende de desde qué árbol se
              pregunte — ahí `runner()` resuelve un id distinto de cada lado. La ruta que imprime es la de
              la instancia, y el producto queda al lado, en `../app`: los dos cuelgan de la carpeta del
              banco, que es lo que se rehace.

Dos cosas que muerden si se ignoran. La ruta sale **sola** por `stdout` porque es entrada de otra cosa:
el escenario `tarea` necesita además que la medición exporte `CAUCE_RUNNER` con el id del banco, y ese
recordatorio viaja por `stderr` a propósito. Y el banco es del toolkit, igual que `--bench`: en una
empresa lo que hay que medir es su propia instancia.

**Un banco es una medición, no un lugar de trabajo.** Lo que se mida ahí se escribe donde vive el
resultado —el caso, el CHANGELOG, la regla—, y el banco se borra. Es lo mismo que con el de evaluación:
el banco se va, el contrato queda.

**Y la puerta lo borra.** `npm run ci` rehace y borra `.cauce-eval/_medicion` como escenario propio: se mide
antes de lanzarla, o el banco se rehace después.

## Medir a mano un guard o una sesión real

Las pruebas cubren lo que corre en proceso. Lo que depende del runner —qué recibe un hook, qué hace un modelo
con un bloqueo, qué queda en disco— se mide a mano, y cada una de estas trampas costó una medición que dijo lo
contrario de lo que pasaba.

**Un guard por su hook.** El JSON tiene que parecerse al del runner:

- Trae `cwd`: sin él, `cwdOf` cae a `OPS_ROOT` y una ruta relativa resuelve en otro lado.
- El mensaje de la persona va en `prompt`, en el nivel superior de un `UserPromptSubmit`.
- El `session_id` es propio de cada corrida. El registro del chat vive fuera del banco, y con un id repetido la
  corrida hereda lo que la anterior dejó pendiente.
- El banco va fuera de `/tmp`, porque `shell-boundary` exime el temporal.
- Cada orden medida va en su propia sesión. Después de un bloqueo, cualquier mensaje que no niega lo confirma,
  así que en la misma sesión «nombrar» y «confirmar» dan el mismo resultado.

Si el freno es uno que la persona destraba con su pedido, en una sesión real el acto se le pide a un
subagente, porque la orden del chat no le cuenta a él. Antes de concluir se mira el `.grant-log` del banco.

**Una sesión real, en un banco instalado.**

- **El banco.** Se copia fuera del árbol de Cauce, porque adentro la sesión cargaría el `CLAUDE.md` de este
  repositorio; en la copia sí se corre `automation install`. Si hay otra sesión trabajando en el repositorio,
  el motor se congela: el enlace `node_modules/@ingeniomaps/cauce` se reemplaza por un `git archive` (R22).
- **La sesión.** Va con `env -u CLAUDE_PROJECT_DIR -u CLAUDECODE claude -p …`. El banco carga además el
  `CLAUDE.md` y los MCP del usuario; `--strict-mcp-config` deja afuera los segundos.
- **Un workflow.** Va con `--permission-mode acceptEdits`, `--allowedTools` y
  `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0`: sin esa variable, `-p` corta el workflow a los diez minutos.
- **Lo que `-p` no reproduce**, como los diálogos de confirmación, se maneja con una sesión interactiva por
  `tmux`.
- **Una corrida por vez.** Dos `autobuild` en paralelo dejaron la máquina sin memoria.

Hay tres lecturas que engañan:

- **El pedido trae el comando literal.** Si el comando va en un archivo, la sesión corre `bash archivo` y el
  guard no abre scripts. Antes de concluir se mira en el `.jsonl` de la sesión qué corrió de verdad. Y un pedido
  que nombra el archivo es una orden de la persona: pasa, y no mide el guard.
- **Lo que tiene que llegar a disco se lee del disco.** El arnés de `autobuild` le da el guion a los
  subagentes y mide los pedidos, no lo que escriben (caso 211). Para medirlo alcanza con repetir sólo ese paso
  con `claude -p` y su pedido textual. El pedido sale de `runFlow().prompts`, reemplazando la raíz por la ruta
  real: el arnés la rinde como `.`, y «desde ..» se lee como el directorio padre.
- **Lo que una corrida dejó se lee del `journal.jsonl` del workflow**, no del resumen de la sesión. Los diarios
  sirven también para contar cuántas veces pasa algo antes de decidir si se construye (caso 346).

Y cuatro que hacen que una sesión «no frene» sin que el guard tenga nada que ver:

- **El repositorio de prueba va dentro de las raíces de la instancia.** Fuera de ellas el guard no opina (R26).
- **Una forma de comando se mide en una rama de trabajo.** En la rama viva, `live-commit` frena todo y tapa lo
  que se quería ver.
- **Un modelo se puede negar a correr el comando**, y eso no mide el guard. Lo decide el hook instalado llamado
  directo; la sesión es el complemento.
- **El pedido de la persona destraba lo que mide.** Con `CAUCE_DELEGATED=1`, el mensaje de `claude -p` no cuenta
  como pedido de la persona, así que un guard que se apoya en él se mide sin un `autobuild`.

Al terminar una tanda de corridas, mutaciones o sesiones por `tmux`, se cuentan los procesos huérfanos: no
fallan ni avisan (caso 355). Y una mutación que puede quedar en bucle se corre con `timeout`.

## La corrida a ciegas antes de una minor

**Antes de sacar una minor que toque `init`, `onboard` o el README, se repite la corrida a ciegas del caso 494.** Es
una sesión nueva con sólo el paquete publicado, en un proyecto vacío fuera de cualquier ruta que nombre Cauce, y lleva
una tarea de punta a punta anotando cada paso donde tuvo que adivinar. Cuesta unos USD 3 y se pregunta antes de
correrla. Cómo se arma y qué la contamina está en ese caso.

La sesión escribe un informe, y el informe no es el resultado. El resultado es su `.jsonl` contrastado punto por
punto. La primera vez, el informe decía que los subagentes «aparecieron solos» más tarde. Contrastado, lo que
pasó es que la reanudación había abierto un proceso nuevo (caso 502). Lo que se confirma sale como caso; lo
menor se anota en el caso de la corrida.

Es una regla de este repositorio y no baja a las instancias.
