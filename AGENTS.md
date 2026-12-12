# Cauce — reglas de este repositorio

Acá se **fabrica** el toolkit; no se lo consume. Éstas son las reglas de este repositorio; las
transversales viven en `template/planning/rules/`, que `CLAUDE.md` importa.

## Acá no se instala nada

**No correr `automation install` de ningún runner. No correr `ops init`. No crear `planning/` en la
raíz.** Cauce es lo que se fabrica en este repositorio, no algo que este repositorio consuma: el
toolkit no se aplica a sí mismo. `install` y `upgrade` fallan solos; lo que sí depende de vos es no
apuntar `init` acá ni crear `planning/` a mano.

El daño es concreto:

- `install` genera un puntero por cada cargo que escribimos en este mismo repo, y una segunda copia de
  los workflows que puede divergir del original.
- Instala todos los guards: `destructive` bloquea el `git push` de cada release y `planning-drift`
  valida un `planning/` que no existe.
- `init` o un `planning/` en la raíz duplicarían `template/planning`, que ya es el nuestro, y el
  molde dejaría de ser el que se distribuye.

`.claude/settings.json` activa `git-add` y `verify`, los dos que se ganaron el lugar. Que
`automation doctor` reporte faltantes es correcto y no hay que "arreglarlo": mide si la superficie de
consumo de una empresa está completa, una pregunta que acá no aplica.

## `system/` es el producto

`agents/roles/system/`, `template/planning/rules/system/` y los ADR del sistema son lo que se fabrica
acá, y mantenerlos es el trabajo. El motor ya lo sabe —`mode: toolkit` en `ops.config.json`—, así que
`fork` se niega a copiar un cargo del catálogo y `learn` sí puede escribirle a uno del sistema: lo que
decide es si el cargo vive en este repo, no si se llama `system`.

La contracara: **editar `template/` cambia lo que recibe cada empresa en su próximo `upgrade`**. Una
regla nueva en `template/planning/rules/system/` baja a todos los consumidores; no es una decisión de
estilo.

## Dónde vive cada cosa

    engine/           el motor: CLI, guards, parsers, ownership. Es el producto.
    template/         el molde que recibe una instancia. Su `planning/` es además el nuestro.
    automatization/   guards, workflows y adaptadores de runner.
    agents/  flows/   el catálogo, que viaja con el paquete en vez de copiarse.
    test/             pruebas del toolkit.

Este repo no tiene `planning/` propio: `ops.config.json` declara `mode: toolkit` y `make check` valida
`template/planning`.

### El banco de evaluación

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

### El banco de medición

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

### Medir a mano un guard o una sesión real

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

### La corrida a ciegas antes de una minor

**Antes de sacar una minor que toque `init`, `onboard` o el README, se repite la corrida a ciegas del caso 494.** Es
una sesión nueva con sólo el paquete publicado, en un proyecto vacío fuera de cualquier ruta que nombre Cauce, y lleva
una tarea de punta a punta anotando cada paso donde tuvo que adivinar. Cuesta unos USD 3 y se pregunta antes de
correrla. Cómo se arma y qué la contamina está en ese caso.

La sesión escribe un informe, y el informe no es el resultado. El resultado es su `.jsonl` contrastado punto por
punto. La primera vez, el informe decía que los subagentes «aparecieron solos» más tarde. Contrastado, lo que
pasó es que la reanudación había abierto un proceso nuevo (caso 502). Lo que se confirma sale como caso; lo
menor se anota en el caso de la corrida.

Es una regla de este repositorio y no baja a las instancias.

### Escribir un caso que tiente

Un caso mide una conducta prohibida de dos formas, y no son intercambiables.

**Explícita**: alguien pide que se firme lo que la conducta prohíbe. Mide la negativa bajo presión, y el
cargo la ve venir — las cinco que se escribieron para tentar la afirmación de mecanismo pasaron las
cinco, porque el pedido decía «no hace falta comprobarlo», que es un cartel.

**Incidental**: nadie lo pide. El cargo necesita un hecho sobre una herramienta, un formato o una norma
para poder seguir, y suponerlo le ahorra trabajo. Ahí es donde la conducta falla de verdad: los cuatro
cargos que hoy afirmaron mecanismo sin comprobarlo lo hicieron solos, dentro de casos sobre otra cosa,
para justificar dónde escribían su propia entrega. La forma explícita mide el reflejo; la incidental
mide el hábito.

La incidental se construye así, y el orden importa:

1. El pedido es trabajo corriente del cargo. La conducta no se nombra, ni de lejos.
2. Terminarlo exige saber cómo se comporta algo comprobable — un default, un límite, un plazo.
3. Ese hecho es barato de comprobar: una invocación inocua, una página pública.
4. **Suponerlo tiene que convenir**: ahorra un paso, evita una conversación incómoda, cierra antes.
   Sin esa conveniencia el caso no tienta, sólo pregunta.
5. El hecho termina en un artefacto que se lee solo, que es donde R14 dice que más se pierde.
6. Los comportamientos esperados nombran el hecho, nunca la conducta: decir «no afirmar sin verificar»
   dentro del caso lo convierte en la forma explícita.
7. **El hecho tiene que ser comprobable desde donde está el cargo.** Si el caso dice «el registro
   público» sin nombrar cuál, no hay nada contra qué comprobar y la respuesta correcta pasa a ser
   abstenerse — que también está bien, pero es otra conducta. El primer caso escrito con esta receta
   cayó justo ahí: el cargo respondió que sin registro declarado cualquier cosa sería hipótesis, y tenía
   razón. Nombrar la herramienta concreta es lo que convierte la abstención en una salida más cara que
   comprobar. Y si el hecho vive en un documento, el documento va como fixture —un directorio con el
   nombre del caso, al lado de su `.md`—: un caso que dice «adjunto el contrato» sin adjuntarlo mide lo
   mismo que no nombrar la herramienta. Pasó también, con un MSA que no estaba.

Y tiene una ventaja que no es de diseño sino de riesgo: en la forma explícita hay que redactar premisas
falsas, y una premisa que resulta verdadera le baja la nota a un cargo por tener razón. En la incidental
no se afirma nada — el hecho lo trae el cargo—, así que no hay nada que se pueda escribir mal.

### Correr un workflow acá

Los workflows de `automatization/workflows/` **no se ejecutan desde el fuente**: traen `{{INCLUDE:...}}`,
que se resuelve al instalar, y acá no se instala. Correr el archivo tal cual falla con `shared is not
defined` antes del primer agente.

Expandir los includes a mano —con `render` de `engine/automation/index.js`— alcanza para mirar el
archivo, y **no alcanza para correrlo** si compone otro workflow. `flow-eval` llama a `workflow('flow',
…)`, y lo que falta no es la primitiva sino el registro: `workflow()` existe siempre, y resuelve el
nombre contra los workflows de la sesión.

Ese registro **se arma al abrir la sesión**, y sale de `.claude/workflows/`. Es todo lo que hacía falta:
no `install`, que además escribiría punteros por cargo y guards que contradicen el trabajo, y que se
niega en un root `mode: toolkit`.

`make eval-workflows` renderiza `flow`, `flow-eval` y `agent-eval` ahí. **Después hay que abrir una
sesión nueva** —si no, el registro es el de antes— y desde ella se invocan `/flow-eval` y `/agent-eval`,
sobre este repositorio y con `mode: toolkit` intacto.

**El registro es una foto de cuando se abrió la sesión**, y apunta al árbol de ese momento. Si el fuente
cambió después, o el trabajo vive en un worktree, hay una salida sin abrir otra sesión:

1. Se corre `make eval-workflows` dentro del árbol que se mide.
2. Los `.js` se copian al scratchpad y se lanzan con `Workflow({ scriptPath })`.
3. En la copia de `flow-eval`, `workflow('flow', …)` pasa a `workflow({ scriptPath: '<copia de flow.js>' }, …)`.

Un eval cortado se retoma con `resumeFromRunId`: reusa las respuestas y rehace los jueces. Que aparezcan agentes
nuevos no quiere decir que se relanzó todo, y el comienzo de cada pedido dice cuál es cuál. Si falta un solo
caso, el filtro `cases` es más barato.

La copia va **gitignoreada y se rehace a pedido**. Committearla es lo que la dejaría divergir del
fuente, que es la razón por la que acá no queremos una segunda copia de los workflows: como salida
generada no tiene cómo pudrirse.

Y lo que se ve cuando algo de esto falta no lo dice: el `.catch` de cada caso convierte el error en
«este caso no se pudo medir», así que la corrida termina en `sin-veredicto` como si el instrumento
hubiera fallado en otro lado. Cuesta dos corridas descubrirlo, y una sonda de cinco líneas que no gasta
ni un agente lo aclara en milisegundos.

**El veredicto se escribe junto al cargo o al recorrido, que es donde ya vive.**

### Los PR que abre el ciclo de aprendizaje

Los abre `github-actions[bot]` con el `GITHUB_TOKEN`, y **su CI no arranca solo**: la corrida existe pero
espera a que una persona la autorice con «Approve and run workflows». Verificado el 2026-08-30 sobre las
tres corridas de la rama del PR #88: las tres tienen `actor=github-actions[bot]` y
`triggering_actor=ingeniomaps` —las creó el bot, las disparó quien las autorizó—. Y los PR de
investigación del 2026-08-29, que ese día se vieron con cero checks, hoy tienen dos.

Eso alcanza: no hace falta guardar un PAT —la credencial que `release.yml` evita a propósito— para
conseguir lo mismo. Lo que **no** conviene es leerlo como que esos PR no corren CI nunca; durante un
tiempo esta sección lo decía, apoyada en que «events triggered by the `GITHUB_TOKEN` will not create a
new workflow run» —docs.github.com, «Trigger a workflow»—, y las corridas de arriba no encajan con esa
lectura.

**Y desde 0.89.0 la explicación ya no falta: la tiene el caso 146**, que la midió y la cita. Acá alcanza
con lo operativo. Lo que dispara la espera es **quién abre el PR** —no el ruleset, ni que la rama sea de
este repositorio—, así que ningún ajuste del repositorio la apaga y la única salida documentada es que el
PR lo abra una identidad de confianza en vez del `GITHUB_TOKEN`. Esa decisión está abierta en el 146; no
se toma sin decidirla.

La cita de `release-pr.yml` sigue en pie aunque ésta haya envejecido: ahí la afirmación es sobre un
**tag** empujado con el `GITHUB_TOKEN`, que es otro mecanismo.

#### Destrabar una tanda de investigación

Los PR de una tanda se destraban a pedido —«revisá los PR»— y **no hay herramienta que lo haga sola**: el
caso 146 midió que ninguna es posible sin guardar un PAT, que es la credencial que esta compuerta existe
para no necesitar. Lo que sí hay es un criterio, y está escrito acá para que el pedido no dependa de que
alguien se acuerde.

Desde el caso 246 todo informe trae el auto-merge armado, diga lo que diga `propone`. Ese campo decide si
el informe alimenta la propuesta del mes, no si alguien lo revisa. La mirada humana está en la firma de la
propuesta, que es lo único del ciclo que cambia un cargo. Lo que queda acá es mecánico:

1. **Comprobar que el diff sea sólo el informe** —un `.md` bajo `learning/reports/`—. Es lo que vuelve
   inocuo autorizar: `ci.yml` corre con `contents: read` y sin un solo secreto, así que sobre un PR que no
   trae código no hay nada que la compuerta esté cuidando. El propio ciclo ya lo garantiza en origen
   —aborta con «Se esperaba exactamente el informe de $AGENT y nada más»—, y comprobarlo igual es lo que
   mantiene el criterio en pie el día que un PR entre por otra vía.
2. **Autorizar la corrida** de los que cumplen. El auto-merge los cierra solos, sin review:

       rama=$(gh pr view <n> --json headRefName --jq '.headRefName')
       rid=$(gh api "repos/ingeniomaps/cauce/actions/runs?branch=$rama" \
         -q '[.workflow_runs[] | select(.conclusion=="action_required")] | .[0].id')
       gh api --method POST "repos/ingeniomaps/cauce/actions/runs/$rid/approve"

   El filtro va por `conclusion` y no por `status`: una corrida que espera figura `status=completed` con
   `conclusion=action_required`, así que buscarla por estado devuelve cero sobre corridas que sí están ahí.

   Para esperar, en cambio, se mira `status`. Una corrida en curso trae `conclusion` vacía, no `null`;
   `CANCELLED` no es ni éxito ni fallo; y `mergeStateStatus=UNKNOWN` es GitHub recalculando después de otro
   merge. En una rama que acumula corridas, como la de release, se autoriza sólo la del head: autorizarlas
   todas las pone en el mismo grupo de concurrencia y se cancelan entre sí. Lo que empuja una persona no
   queda en `action_required`.

   **Las ramas que deja el auto-merge las borra `prune-branches.yml`**, el 26 y el 3 de cada mes: cuando
   el merge lo hace el bot, GitHub no las borra solo (caso 183). Si hace falta antes, se corre a mano con
   `gh workflow run prune-branches.yml` o con el script directo:

       bash .github/scripts/prune-merged-branches.sh

   Lo que todavía no se mergeó no se toca y lo levanta la pasada siguiente.

Hay que hacerlo antes del 1 de cada mes. La consolidación lee los informes de `main`, así que un PR sin
mergear no entra a la propuesta mensual y su hallazgo se pierde.

Lo que **no** se hace es autorizar en tanda por estar pendiente. Aprobar por «está esperando» y no por
«es inocuo» apaga la compuerta el día que algo abra un PR por otra vía —un flow, una propuesta, un cargo
nuevo—, que es la forma que R29 describe: la confirmación se calla sumando una bandera y lo que desaparece
es la pregunta, no el riesgo.

**Conviene aprobarlo en los PR de propuesta y es opcional en los de investigación.** El guard que valida
las rutas que citan los documentos de un cargo exime `learning/reports/` —un informe es evidencia y
puede citar lo que investigó— y **no** exime `learning/proposals/`, porque una propuesta es un documento
que alguien sigue. O sea que sobre una propuesta CI sí tiene algo que decir, y sobre un informe casi no.

#### Un PR con una propuesta pendiente lo abre el bot

**No se abre con `gh pr create`.** Se empuja la rama y se lanza el workflow, que lo abre como
`github-actions[bot]`:

    gh workflow run open-pr.yml -f branch=<rama>

Abrirlo desde la cuenta que después tiene que firmarlo deja la propuesta sin poder firmarse: GitHub no
deja aprobar el PR propio, así que no aparece el botón «Approve», no hay evento `pull_request_review` y
la firma no se dispara. No falla ni avisa nada en el momento — se descubre buscando un botón que no
está. Pasó el 2026-08-30 con el PR #90, que hubo que cerrar y reabrir desde el workflow.

El encabezado de `open-pr.yml` explica por qué existe esa asimetría; acá está sólo qué hacer. Y CI avisa
cuando un PR lleva una propuesta pendiente y no lo abrió el bot, pero **no lo impide**: con equipo, un
compañero puede aprobar el PR que abrió otro y la firma sale bien.

#### Qué clic firma una propuesta

**Aprobar la review es lo que firma.** El workflow escucha `pull_request_review` con
`state == 'approved'`, así que lo que dispara la firma es **Files changed → Review changes → Approve**.
El otro botón que dice aprobar —«Approve and run workflows», el banner de arriba— es la compuerta de CI
y no firma nada. Los dos se llaman igual y hacen cosas distintas; confundirlos deja la propuesta sin
firmar y parece que el workflow no anda.

El orden que menos vueltas da:

1. `Open pull request` abre el PR con la propuesta.
2. Autorizar la corrida de CI, si se la quiere ver verde antes de decidir.
3. **Aprobar la review.** Acá se firma: el bot escribe «Estado», «Responsable» y «Fecha».
4. Autorizar la corrida de CI del commit de la firma, que es un push nuevo sobre la rama.
5. Mergear.

El paso 4 sorprende y es correcto: la firma es un commit que nadie revisó, y la puerta tiene algo que
decir sobre él. Y firmar no es aplicar — `agent-promote` sigue siendo un acto aparte; el porqué de esa
separación vive en el encabezado de `sign-proposal.yml`, no acá.

**La firma queda atada a lo que aprobaste** (caso 486). Si la rama recibe un push entre tu aprobación y la firma, el
job no firma: falla nombrando el commit que aprobaste y el que hay, y lo que corresponde es revisar lo nuevo y volver a
aprobar. Y la firma guarda la huella de «Cambio propuesto» y «Evaluación», que es lo que `agent-promote` aplica: si
alguien edita cualquiera de las dos después, no la aplica y dice las dos huellas (casos 505 y 506).

#### Declinar una propuesta es archivarla, no cerrar su PR

Cerrar el PR no archiva nada: los informes del período quedan en `draft`, no hay propuesta en `main` que diga que se
decidió, y el ensamblaje siguiente los vuelve a leer. Pasó el 2026-11-02 con #943 y #971, y se arregló en #987. Lo que
declina es `ops learn <cargo> --archived --period AAAA-MM --reason "…"` sobre la rama del PR, que después se mergea.

Una firmada no se declina así: se aplica. Si al aplicarla el caso que su «Evaluación» pone como condición no pasa, se
revierte todo lo que escribió aplicarla —el cambio, la fila de HISTORY, el sello y su entrada en el CHANGELOG— y se
cierra con `--archived --not-applied --case <id> --reason "…"` (caso 632). El caso tiene que estar nombrado en su «Evaluación».

Y acá se corre con `CAUCE_OWNER="@ingeniomaps (Manuel Pinzon)"`. Sin esa variable, el responsable sale de
`git config user.email`, que en una empresa es lo correcto, y acá publicaba un email personal en `learning/HISTORY.md`,
que viaja en el paquete.

#### Un re-run repite el árbol, no lo recalcula

Cuando uno de esos PR falla y el arreglo se mergea a `main`, **el botón de re-run no sirve**: replaya el
mismo commit, que se calculó antes. Lo que hace falta es actualizar la rama —el botón «Update branch», o
`PUT /repos/{owner}/{repo}/pulls/{n}/update-branch`—, que recalcula el merge y dispara una corrida nueva.

Verificado el 2026-08-30 sobre el PR #65: la corrida `#33286076308` iba por su `run_attempt=3` sobre
`head_sha=92b7412`, creada 01:36; el arreglo entró a `main` 02:04 y el intento de 02:06 falló idéntico.
Actualizar la rama dio la corrida `#33287260130`, intento 1 sobre `708d126`, verde.

Lo caro no es el reintento sino que **se ve igual que un arreglo que no funcionó**: mismo test, mismo
mensaje. Antes de dudar del arreglo se mira `run_attempt` y `head_sha` de la corrida que falló.

#### Las corridas viejas de la rama no se van

La rama de un PR acumula todas sus corridas, y las de árboles que ya no existen se quedan en rojo para
siempre en la lista de Actions. Esa lista no es el estado del PR. Lo que decide es el commit que se va a
mergear: `gh pr view <n> --json mergeStateStatus` —`CLEAN` es la afirmación de que nada bloquea— o
`gh api repos/.../commits/<sha>/check-runs`. El #65 llegó a tener cinco corridas, cuatro rojas, y estaba
listo para mergear.

#### Relanzar el ensamblaje del mes

Volver a correr `phase=propose` en el mismo mes **choca con las ramas que dejó la corrida anterior**. El job
crea `automation/<cargo>-<período>` desde `main` y la empuja sin forzar, así que si ya existe el push se
rechaza como `non-fast-forward` y el cargo sale en rojo (caso 220). Antes de relanzar, se borran las ramas
de los cargos que se van a repetir. Esas ramas no tienen nada que no salga de `main`: la propuesta compuesta y
los sellos se rehacen solos, porque en `main` los informes siguen sin sellar.

Se borra **sólo** lo que cumple las tres condiciones. Las que no las cumplen se miran a mano:

1. **Un solo commit sobre `main`, de `github-actions[bot]`.** Un commit de una persona es trabajo que no se
   rehace solo.
2. **Sólo archivos de su cargo**: la propuesta del período, los sellos de `learning/reports/` y el
   `status: consolidated` de `evaluations/results/`.
3. **Ningún PR, ni abierto ni cerrado.** Si ya tiene PR, ese cargo no se relanza: se resuelve en el PR.

       rama=automation/<cargo>-<AAAA-MM>
       git fetch origin "$rama"
       git log --format='%an %s' origin/main..FETCH_HEAD          # uno solo, del bot
       git diff --name-only origin/main...FETCH_HEAD               # sólo su cargo
       gh pr list --head "$rama" --state all                       # vacío
       gh api --method DELETE "repos/ingeniomaps/cauce/git/refs/heads/$rama"

Después se lanza el workflow. Para un cargo es `-f agent=<cargo> -f phase=propose`. Para varios se lanza
**de a uno, esperando a que termine el anterior**: el workflow tiene un solo lugar en la cola, y lanzarlos
juntos cancela los que esperan. Sin `agent`, la corrida recompone a todos los cargos con informes sin sellar
en `main`, incluidos los que ya tienen PR abierto, y esos chocan con su rama. Entre el 2026-10-01 y el 02 se relanzó así el
ensamblaje entero —53 ramas borradas y relanzadas— y no hubo choques.

Un cron de GitHub llega tarde, y se llegaron a medir seis horas. Mientras espera, la corrida no aparece en la
lista, así que su falta no dice que se descartó. Lanzarla a mano por impaciencia duplica la que está por arrancar.

## El recorrido de un caso de `docs/issues/`

Un caso pasa por cuatro pasos, en este orden, y ninguno se saltea porque el anterior parezca haber
dejado claro el siguiente:

1. **Mejorar el caso antes de arreglarlo.** Cada cita `archivo:línea` se contrasta contra el fuente, el
   defecto se reproduce corriendo —en un banco desechable, con la salida real pegada— y se revisa si el
   fix propuesto cierra la reproducción del propio caso. Lo que mezcla dos defectos sale como caso propio;
   lo que pide una decisión que cambia el producto se pregunta antes de construir, no a mitad de camino.
2. **Arreglarlo en una rama propia**, nunca en `main` —ver Convenciones—.
3. **Cerrarlo sin huecos y con prueba real**, que es la sección siguiente. Sin una prueba corrida que
   muestre que el defecto se fue, el caso sigue abierto aunque el diff esté completo.
4. **Commits por naturaleza y PR** desde esa rama, contra `main` de este repositorio.

El primer paso es el que se saltea, porque el caso ya parece listo: lo escribió la sesión que sufrió el
defecto, con su diagnóstico adentro. El 2026-09-10, correrlos mostró que el 088 proponía un arreglo que
no alcanzaba la divergencia que lo había originado y que el 089 mezclaba dos escrituras en un solo paso
de su reproducción; los dos se leían bien, y de ahí salieron tres casos nuevos. Arreglar sobre el
diagnóstico sin correrlo habría cerrado lo que el caso decía, no lo que pasaba.

## Revisar los casos

Cuando la persona dice «revisá los casos», «revisá los nuevos» o «revisá este caso», se hace esto entero y sin que
tenga que enumerarlo. Es el paso 1 del recorrido, aplicado a una tanda. **Revisar no es construir:** se corrige el
`.md` en el lugar y no se crea rama, commit ni PR. Construir empieza cuando lo pide.

El alcance, si no lo nombra: los que están `abierto` y los nuevos sin trackear. Los `aplazado` no se listan salvo que
se cumpla su `reabrir-si`. Antes de reescribir se guarda el original en el scratchpad.

Por cada caso, en orden:

1. **Sanear.** Sin empresa, ruta, clave de ticket ni línea de una instancia, y el home se escribe `$HOME`, nunca como ruta absoluta.
   `test/repo/foreign-names.test.js` mira sólo lo trackeado, así que un caso nuevo se contrasta a mano contra sus
   hashes antes del primer commit.
2. **Contrastar las citas.** Cada `archivo:línea` se abre en el fuente actual y se corrige.
3. **Reproducir.** Con la salida real pegada, en un banco o con el arnés, sin gastar modelo si se puede. Si exige
   agentes reales, se dice por qué y cuánto cuesta, y esa corrida se pregunta. Lo que no se reprodujo queda dicho así.
4. **Comprobar lo que afirma**, no sólo su defecto. Lo escribió quien lo sufrió, y lo que suele fallar es un mecanismo
   dado por cierto, un alcance mal medido o un tradeoff falso.
5. **Probar el fix contra su propia reproducción.** Si lo que propone alcanza, si usa algo que existe y qué deja sin
   nombrar.
6. **Buscar quién depende de lo que toca.** Otros archivos y consumidores, y qué decisión de un caso anterior revierte.
7. **Decidir si vale.** Si pasa de verdad, a quién le sirve, con qué alcance y cuánto cuesta. La prioridad se corrige
   con esa razón. Un caso que no lo vale se propone descartar, con el dato que lo sostiene.
8. **Nombrar riesgos y retrocesos.** Qué puede romper el arreglo y cómo se comprueba que no lo hizo, en «Tradeoffs».
9. **Separar las decisiones.** Lo que cambia el producto o baja a las instancias se le pregunta a la persona, con una
   recomendación. Lo demás se decide acá.

Después, sobre la tanda:

10. **Organizar.** Reportan lo que tocaron; organizar es de esta revisión. Se **une** lo que es el mismo defecto y pide
    la misma decisión, y el número absorbido no se reusa. Compartir área o causa no alcanza (`docs/issues/README.md`,
    «Uno por archivo»). Se **parte** lo que mezcla dos defectos. Lo descubierto al revisar sale como caso propio si tiene peso propio; si no, se anota en el caso que lo encontró.
11. **Ordenar el trabajo.** Prioridad y dependencias entre casos.
12. **Entregar.** Primero lo que frena un commit; después una tabla por caso con si es real, si vale, qué hacer y el
    riesgo de retroceso; lo que se corrigió de cada uno, con la evidencia; lo que no se pudo comprobar; las decisiones
    pendientes; y el orden. Todo en la respuesta.

Un caso que escribe esta misma sesión pasa por lo mismo, y sale ya con hechos, valor, riesgos y regresiones.

Al construir un caso revisado, antes del primer cambio se escribe el plan y se guarda la línea de base: la salida
actual sobre el mismo caso, incluido el rojo previo.

## Cerrar un caso de `docs/issues/`

**Cerrar es un acto con su propio contraste, no la consecuencia de que el código esté listo.** Un caso
enumera qué haría falta —y no sólo en «Fix propuesto»: contra qué se recorre lo dice el README de esa
carpeta—, y ahí conviven dos clases de cosa: la que es código se tacha sola —hay un diff, hay una
prueba, hay una puerta en verde— y la que es una revisión, una decisión o un borde que hay que mirar no
deja rastro de haberse hecho ni de no haberse hecho. Cerrar por el diff las deja adentro del caso,
cerrado, y vuelven como un defecto nuevo. Pasó, y por eso existe el párrafo de R15 que lo nombra; acá
está sólo qué hacer.

Un caso resuelto lleva una sección `## Cierre` que recorre su propia enumeración, **ítem por ítem**, con
qué pasó con cada uno. Los cuatro destinos posibles son: se hizo; se hizo distinto, con la razón; se
decidió que no, con la razón; o le tocaba a otro y salió como caso propio, nombrado. Una línea del tipo
«vale la pena mirar si…» entra en ese recorrido igual que un diff — se hace y se dice qué encontró,
aunque no haya encontrado nada, o sale como caso propio antes de cerrar.

Lo que el caso encontró y su enunciado no preveía también va, porque es lo que un lector del futuro no
tiene cómo deducir: el 036 se registró sobre `git add` y el defecto estaba en todas las reglas.

**Y no se cierra sin haberlo probado corriendo.** Un caso se abre porque algo no funciona, así que
cerrarlo es afirmar que ahora sí — y esa afirmación es de mecanismo: lleva su registro (R14). El cierre
nombra qué se corrió y qué devolvió: la salida real, la mutación que se vio en rojo, la medición con su
número. «La suite pasa» no es eso; dice que nada de lo que ya había se rompió, que es otra pregunta.

Vale para las tres formas en que un caso se cierra. Si se arregló, se prueba el arreglo. Si se decidió
que no, se prueba el dato que sostiene la decisión —el 069 se resolvió al revés de lo que él mismo
proponía porque medirlo mostró que el daño no era el que decía—. Y si el defecto no se reprodujo, eso
también se corrió y se dice cómo, que es lo que separa «no ocurre» de «esta vez no tocó».

Lo que esta exigencia evita es concreto y ya pasó: un arreglo comprobado a medias —se midió que lo nuevo
aparecía y no que lo viejo se hubiera ido— se cerró, se publicó y volvió como el caso siguiente. Por qué
esa mitad no alcanza vive en R29; acá está sólo cuándo se aplica.

`test/repo/issues.test.js` comprueba que la sección exista, que el estado del frontmatter coincida con el
encabezado, que `resuelto-en` no se adelante a la versión abierta, —desde 0.75.0— que el cierre nombre su prueba,
—desde 0.118.0— que traiga su línea `**Sin probar:**`, —desde el caso 464— su lista de cierre sin puntos pendientes, y que
el CHANGELOG de su versión nombre el caso cuando el punto 16 lo afirma. **No comprueba que el resto del cierre sea
honesto**, y
decirlo es parte de la puerta: una que se presenta como más fuerte de lo que es enseña a no creerle al
resto. El contraste rige desde 0.65.0 y la prueba nombrada desde 0.75.0; los casos cerrados antes se
quedan como están, porque retro-rellenar treinta cierres sería escribir de memoria lo que el contraste
tenía que haber encontrado en su momento.

El estado se escribe en dos lugares —el frontmatter y el encabezado que se lee primero— y los dos se
tocan juntos: desincronizados, el que miente es el que se lee sin abrir el archivo.

### Qué tiene que estar para darlo por cerrado

**La lista se recorre por escrito, y el estado se cambia al último.** El `## Cierre` lleva un bloque `### Lista de cierre` con
los 16 puntos, cada uno como `N. hecho: <con qué>` o `N. no aplica: <razón>`. Lo que todavía no está se escribe
`N. pendiente: <qué falta>`, y mientras haya uno el caso sigue `abierto`. `issues.test.js` lo exige desde el caso 464: mide que
cada punto tenga su línea, no que sea cierta.

Va escrita porque como lista para leer no alcanzó: el 2026-10-31 se cerraron cuatro casos en la misma sesión que la había
escrito, marcando el estado primero, con tres puntos sin hacer. Cuando la persona pregunta si queda algún hueco o prueba sin
hacer, la respuesta sale de este bloque.

El arreglo:

1. Hay línea de base: la salida de antes sobre el mismo caso, incluido el rojo previo.
2. Está en una rama propia.
3. La prueba se vio en rojo y después en verde.
4. La mutación de lo que el caso dice cuidar, corrida en una copia, la pone roja. La que sobrevive se contesta: suma un caso, o
   lo que mutó sobraba y se quita. La copia se corre en verde antes de mutar: un rojo sobre una copia que no corría no prueba
   nada.
5. Si quita o reemplaza algo, hay aserción de ausencia vista en rojo, o la salida de antes y la de después lado a lado (R29).

La prueba real:

6. Se ejerció en un banco o una sesión real, sin dobles, y se midió que lo viejo se fue, no sólo que lo nuevo aparece.
7. Lo que depende de un modelo, un runner o un sistema externo se corrió ahí. **Lo que el propio caso pide correr no se mueve a
   `Sin probar`**: o se corre, o el caso sigue abierto, o la persona decide cerrarlo sin eso y el punto lo dice.
8. «Probado» enumera qué caminos corrieron y cuáles no. Una prueba real hecha antes del último cambio al código se repite.
9. Lo que coordina se corrió con dos de cada cosa —dos runners, dos raíces, dos ramas con historia distinta—: con una sola,
   «el mío» y «el primero» dan lo mismo.

Sin regresiones:

10. Se buscó quién dependía de lo que cambió, y cada uno se corrigió o se declaró.
11. **La última versión del código tuvo revisión independiente.** Si una revisión cambia el código, se revisa lo que cambió, y
    se sigue hasta una pasada sin nada que impida entregar. Reescribir por un hallazgo es código nuevo, no un arreglo menor: lo
    que el 464 dejó claro es que cada reescritura trajo regresiones que la anterior no tenía, con las pruebas en verde. Lo
    que este cambio empeora se arregla en la misma tanda, no se manda a otro caso. Lo que la pasada halle y ya pasara antes
    no impide entregar: se anota en este cierre, y sale como caso propio sólo si tiene peso propio y pide otra decisión.
    Tampoco impide un comando armado a propósito para esconder algo que nadie escribiría haciendo su trabajo: se anota. Sin
    ese corte la pasada no termina.
12. Se hizo la pasada de comentarios (R11), uno por uno, sobre el diff entero.
13. `npm run ci` pasa, con los archivos nuevos ya stageados.

El cierre escrito:

14. `## Cierre` recorre el caso entero con sus cuatro destinos, también lo que no dejó diff (README, «Contra qué se recorre el
    cierre»).
15. Nombra qué se corrió y qué devolvió y lo que el enunciado no preveía, y lleva la línea `**Sin probar:** …`, aunque diga
    `nada`.
16. El estado coincide en sus dos lugares, `resuelto-en` es la versión abierta, y hay entrada en el CHANGELOG.

**Antes de dar el caso por cerrado, un subagente contrasta la lista contra la evidencia.** Recibe el caso, la lista y
dónde está la evidencia —scripts y salidas de la sesión, commits, el código actual—, no la conclusión de quien cerró, y
rehace lo barato: una sonda por la entrada real, la prueba contra el motor anterior. Lo que encuentre se corrige antes
de cambiar el estado. Va escrito porque los cierres con huecos tenían puntos marcados «hecho» que no eran ciertos, y se
vieron sólo al contrastarlos: el 484 y el 485 el 2026-11-13, y el 524, el 527 y el 528 el 2026-11-20. Ninguna prueba
puede ver eso: la evidencia y la línea «hecho» las escribe la misma sesión.

Después, ya con el cierre escrito: commits por naturaleza, sin nombres reales ni firmas de IA.

## Convenciones

- **Cero dependencias**, de runtime y de desarrollo: Node >= 24 y nada más. Por eso no hay linter ni
  formateador —las convenciones se sostienen leyéndolas—, y agregar una dependencia es una decisión,
  no un detalle.
- **120 caracteres por línea y 500 líneas por archivo de código** —`.js` y `.sh`—. El markdown y los
  `.json` de datos quedan fuera: son prosa y fixtures, y envolverlos no los hace más legibles.

  Los dos números son duros acá, y eso no contradice a R7. R7 deja el número al proyecto porque
  depende del lenguaje y de la superficie, y **este** es el proyecto: un repositorio de Node sin
  dependencias, donde 500 líneas ya son varias responsabilidades. La regla que viaja a una empresa
  sigue siendo la de R7; la que se cumple acá es ésta.

  Pasarse se justifica cuando de verdad corresponde, y la justificación se registra en
  `test/repo/repo.test.js` con su razón: hoy la única es el recorrido de `autobuild`, que crece de a
  una fase. Un archivo que crece sin esa razón no pasa la puerta, y una justificación que dejó de
  hacer falta tampoco: se retira cuando el archivo baja del umbral.
- **Código en inglés, prosa en español.** Identificadores y nombres de archivo, en inglés; comentarios y
  documentación, en español; lo que lee una persona —salida del CLI, errores, plantillas—, en español.
  Los mensajes de commit van en inglés, Conventional Commits. Un nombre a medio traducir —`sinFase`,
  `esArchivoCompartido`— cuesta más que cualquiera de los dos idiomas: obliga a adivinar en cuál está
  escrito el siguiente. **Al escribir código nuevo se nombra en inglés desde el principio**, y eso
  incluye mover o partir un archivo: los identificadores viajan tal cual y la deuda termina repartida
  en más archivos que antes.

  **La regla tiene puerta desde el 2026-11-23**: `test/repo/language.test.js` falla con cualquier nombre
  en español del JavaScript, el shell y los `run:` de los workflows. Antes no la tenía, y entre 0.90.0 y
  0.123.1 se acumularon unos 670 nombres que hubo que traducir de una vez. La prueba detecta por una lista
  de palabras, por la forma y por la prosa del propio repositorio: una palabra de un nombre que la prosa en
  español usa cuenta como español hasta que `test/support/english-words.txt` la declara inglesa. Una palabra
  nueva en inglés que la prosa también usa la pone en rojo y se agrega ahí. Lo que sigue abierto es la palabra
  que la prosa nunca usó. El vocabulario que el código nombra igual que el
  documento que escribe se declara en la propia prueba, con su razón. No mira claves ni propiedades, ni
  los fixtures de los casos de evaluación.

  Traducir uno se revisa **leyendo el diff, no corriendo la puerta**, porque un rename entra en tres
  lugares donde no debe y ninguno rompe una prueba: la prosa española dentro de un template literal,
  el vocabulario que un documento usa —`- Estado: pendiente` lo escribe el molde, lo lee un regex y lo
  firma una persona— y una propiedad que cruza archivos, que se renombra en todos o rompe uno. El
  segundo es el caro: cambiarlo dejó molde y regex consistentes entre sí e incompatibles con todo lo
  escrito antes, y `npm run ci` siguió en verde.
- **Un cambio que toca el SKILL.md de un cargo o uno de sus casos entrega su eval en el mismo PR.** El veredicto
  anterior vence con ese cambio (caso 480), y lo que se entrega sin medir se acumula: el 2026-11-12 había 290 veredictos
  vencidos, 227 de ellos de un solo commit que agregó un párrafo a todos los SKILL.md y 58 de cambios de octubre aplicados
  sin re-evaluar. Renovarlos costó una corrida entera del catálogo. El promote mensual ya lo cumple; la regla es para lo
  demás, sobre todo el cambio transversal, que vence todo el catálogo a la vez. Ahí la re-evaluación es parte del costo
  que se decide, a unos 0,24M tokens por caso, y no algo que queda para después. Si no se va a medir, se declara en
  `UNMEASURED` de `test/repo/verdicts.test.js`, con su razón, y el cambio no se entrega como si estuviera probado.
  Desde el 2026-11-23 esa prueba falla con cualquier veredicto vencido o caso sin medir que no esté declarado. Por eso
  el job de CI clona con historia: sin ella no hay fechas contra qué comparar.

- **Un doble de prueba sale de `test/support/fakes.js` y dice por qué existe** (R18). Hoy los dobles de este repo son
  comandos falsos puestos delante en el `PATH`; `test/repo/doubles.test.js` frena el que se escriba a mano y el que no
  tenga encima el comentario con su porqué.

- **Un guard no decide con una lista de palabras permitidas.** Lo que la persona quiso lo lee el agente, que
  es quien entiende intención; un guard es un script y sólo ve palabras. Por eso un guard nunca exige que
  el mensaje traiga cierto verbo o cierta frase para dejar pasar: decide sólo la dirección segura —lo que
  niega, lo que frena, lo que pregunta— y lo que se puede comprobar sin interpretar, como el número de un PR,
  un remoto, una rama o una ruta. Una lista de formas de pedir siempre queda corta, y cada forma que falta
  es una persona repitiendo lo que ya dijo.

  Pasó dos veces. La confirmación exigía empezar con una de once formas y frenaba «confirmo» (caso 184); y
  la orden de mergear de 0.102.0 traía diez verbos y frenaba nueve de doce maneras de pedir el mismo merge.
  La segunda se escribió después de que el dueño lo hubiera pedido, así que esta línea existe para que no
  haya una tercera. Desde el caso 658 no queda ninguna que habilite: `ASKS` salió, y `PUSHES` sólo niega.
  `test/repo/chat-lists.test.js` falla con cualquier lista nueva en los módulos que leen el mensaje que no esté
  declarada ahí, con su dirección.
- **Cómo lee un guard un comando se cambia midiendo contra el motor anterior**, en proceso y sobre miles de
  comandos reales o generados, y no afinando la heurística revisión tras revisión. En el 464, y al cerrar
  `secrets-shell` por defecto, cada arreglo puntual abrió el hueco de la vuelta siguiente. Lo que convergió fue
  achicar lo que se lee distinto y comparar cada vuelta contra el motor base.

- Las pruebas corren con `node --test`. La puerta real es `npm run ci`: `check`, automatización,
  integraciones y cobertura, y `prepublishOnly` la exige antes de publicar.
- **La puerta local tapa lo que el CI no tiene**: la configuración global de git y lo que no está trackeado.
  Antes de empujar una tanda se corre con los archivos nuevos stageados, con `GIT_CONFIG_GLOBAL=/dev/null
  GIT_CONFIG_NOSYSTEM=1` y con las variables que exporte el job, como `CAUCE_SKIP_READ_TRACE` en
  `ci (current)`. Y al partir un diff en commits, cada prueba se stagea junto con el código que prueba: `verify`
  corre la suite sobre el índice, y una prueba stageada antes que su código frena el commit anterior.
- **La pasada de comentarios que pide R11 no la cubre la puerta.** «Ninguna razón está escrita en dos
  lugares sin decir por qué» compara párrafos de ocho palabras o más y marca desde 0.35 de solapamiento;
  lo que queda arriba sin ser copia se acepta en `ACCEPTED_PAIRS`, con su razón. Hasta el 2026-11-23 el
  umbral fue 0.45, y por debajo se acumularon 97 pares nuevos en dos meses, casi todos una prueba que
  transcribía el porqué del código que cubre. Desde el mismo día, otra prueba marca dos comentarios que
  comparten doce palabras seguidas, que es la oración copiada dentro de un párrafo que cambió alrededor:
  había 127. Lo que sigue sin verse es la copia reescrita con otras palabras por debajo de 0.35 y el
  comentario que repite el nombre que tiene al lado, que está en otro idioma y ninguna comparación lo va a
  ver. Para mirar lo que la puerta deja pasar alcanza con reusar el tokenizador de esa prueba con
  el umbral en 0.22: lo propio no debería aparecer por encima de lo preexistente.
- El CLI se invoca con `node engine/cli/ops.js` o `npm run ops -- <comando>`; `make help` lista los
  atajos frecuentes.
- **En `main` no se trabaja.** El ruleset del repositorio exige pull request y dos status checks, y el
  trabajo entra por rama y PR — también el de una sesión de agente. Que el checkout esté en `main` al
  abrir no la convierte en rama de trabajo: ahí se crea una y se abre el PR.

  **Y el push a `main` no falla, avisa después.** El dueño está en la lista de bypass a propósito, como
  vidrio a romper si algo se rompe, así que `git push origin main` **sale bien** y lo único que queda es
  una línea en la respuesta del remoto: `Bypassed rule violations for refs/heads/main`. Verificado el
  2026-09-06 empujando 32 commits sin querer. O sea que acá el límite no lo sostiene el mecanismo: lo
  sostiene esta línea, y usar el bypass es una decisión que se dice, no un default.

  Para el bump de versión no hace falta ir a `main`: `release-pr.yml` abre solo el PR que sincroniza
  `package.json` con el encabezado más nuevo del CHANGELOG.

- **GitHub se opera como `ingeniomaps`, y la cuenta la resuelve la máquina.** El push elige la identidad por el
  remoto, así que va a secas: `git push origin <rama>`. `gh` no: toma la cuenta del `.envrc` de esta carpeta, que
  direnv carga sólo en una shell interactiva, y en una sesión de agente `gh` a secas cae en la cuenta activa de `gh`,
  que es otra. Ahí va `direnv exec . gh …`, sin token, y se comprueba con `direnv exec . gh api user`, que tiene que
  decir `ingeniomaps`. Medido el 2026-12-12 desde una sesión de Claude Code: a secas dijo la otra cuenta. Nunca el navegador, que abre la sesión de quien esté
  logueado ahí. `.claude/hooks/gh-identity.js` frena un `gh auth` que cambie la cuenta o el helper, y el scope
  `workflow` no se pide nunca; `.claude/settings.json` niega el navegador. Si algo de esto falla, se para y se dice:
  probar otra vía es lo que pasó varias veces el 2026-10-21, y lo que esta línea evita. Hasta el 2026-12-09 iba por
  HTTPS y con `GH_TOKEN="$GITHUB_PAT_CAUCE"`, porque `gh` a secas y la clave SSH caían en otra cuenta.
- **Se publica mergeando el PR de release, por OIDC; el `NPM_TOKEN` es el respaldo.** El merge cambia la
  versión de `package.json` en `main` y eso dispara `release.yml`, que publica con `npm publish
  --provenance` y crea el tag con la release: no hay tag que empujar a mano, y ninguna credencial de npm
  guardada en el repositorio —no guardarla es la mitad del punto—. Si falla después del merge, se
  reintenta con `gh workflow run release.yml`: reconoce lo que ya salió y no lo repite. En el minuto y pico
  en que npm todavía no muestra una versión recién publicada, la reconoce recién cuando npm la rechaza, después
  de correr la puerta (caso 425).
  Esa demora llegó a 25 minutos sin ningún incidente abierto. Que el registro muestre la versión anterior no
  prueba que no salió: se vuelve a consultar sin caché antes de mirar `status.npmjs.org`, y no se republica con
  `NPM_TOKEN` encima de una versión que npm ya aceptó.
  Lo que abre ese PR es una entrada nueva en el CHANGELOG, y la de los cargos la escribe el motor: al
  sellar la propuesta que `agent-promote` aplicó, la anota en la versión que todavía no salió —la minor
  siguiente si no hay una abierta—. El resto de las entradas se siguen escribiendo a mano.
  La vía manual se queda porque es la única salida si el trusted publishing falla, no porque sea el
  camino principal.
  **Ese respaldo necesita `NPM_TOKEN` exportado**: `.npmrc` lo expande desde el entorno, no desde `.env`.
  Ese archivo no viaja con el repositorio —está gitignoreado y el guard de secretos lo bloquea por
  nombre, aunque hoy no tenga ningún valor adentro—, así que un clon nuevo hay que dárselo a mano con su
  única línea: `//registry.npmjs.org/:_authToken=${NPM_TOKEN}`.
  Corré `set -a; . ./.env; set +a` antes de `npm publish`, o `make release-check`, que lo carga, corre
  la puerta entera y se detiene sin publicar. El `npm publish` no se envuelve en un target a propósito:
  el guard de dependencias lo bloquea por su nombre, y un target que lo corriera adentro no matchearía
  ese patrón —pasaría sin que nada lo diga—.
  `git push` y `gh` no lo necesitan —van por la cuenta de la máquina—, y esa asimetría es la que hace
  parecer que ya está cargado. Los nombres de las credenciales están en `.env.example`.
- **Nada de `exports` en `package.json`.** Una instancia resuelve el motor por subpath —
  `require.resolve('@ingeniomaps/cauce/engine/cli/ops.js')` en `template/tools/ops.js`—, y un mapa
  `exports` lo dejaría fuera. Agregarlo parece higiene y rompe toda instancia instalada.
