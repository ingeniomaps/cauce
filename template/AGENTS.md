# Reglas de construcción

Este archivo gobierna el qué y el cuándo. `planning/PROTOCOL.md` gobierna el flujo y
`planning/rules/` el cómo: sus reglas rigen cada tarea y se leen antes de empezar, no cuando algo sale
mal. Este archivo, el protocolo y `planning/rules/system/` los mantiene Cauce y valen para cualquier
proyecto; las reglas propias viven junto a `system/`, y donde una de ellas sobrescribe, contradice o
restringe una del sistema, rige la del proyecto. Lo que este proyecto tiene de propio
—su mapa, sus integraciones, hasta dónde llega la autonomía acá— vive en `organization/workspace.md`.
Cómo se acota cada mecanismo en vez de apagarlo, y lo que Cauce decidió no cubrir, está en `planning/OPERATING.md`: no se
carga en cada sesión, se abre cuando hace falta.

## Contenido

- [Qué sabe este proyecto y no este archivo](#qué-sabe-este-proyecto-y-no-este-archivo)
- [Cargos disponibles](#cargos-disponibles)
- [Qué se puede editar y qué no](#qué-se-puede-editar-y-qué-no)
- [Cómo leer el estado](#cómo-leer-el-estado)
- [Cómo tomar trabajo](#cómo-tomar-trabajo)
- [Con qué runner arrancás](#con-qué-runner-arrancás)
- [Autonomía](#autonomía)
- [Definición de terminado](#definición-de-terminado)

## Qué sabe este proyecto y no este archivo

El mapa real —qué se construye, qué repos existen, qué está fuera de alcance—, las integraciones con su
entorno concreto y las excepciones de autonomía viven en **`organization/workspace.md`**, que es del
proyecto y `upgrade` no toca. Acá no: este archivo lo mantiene Cauce y se reemplaza entero en cada
actualización, así que lo que escribieras se perdería o te haría fusionar a mano todas las veces.

Es la misma separación que `planning/rules/system/` con las reglas propias y que `planning/delivery/`
con `project.md`: lo que el toolkit mejora, aparte de lo que sólo vos podés escribir.

## Cargos disponibles

`agents/` es un catálogo de cargos reutilizables. Cada uno declara en su `SKILL.md` cuándo actuar, qué
decide, qué no le corresponde y cuál es su entrega mínima; sus métodos viven en `references/`.

Antes de resolver algo que cae claramente en un cargo —una decisión de producto, un diseño de
arquitectura, una estrategia de pruebas—, adoptá ese contrato en vez de improvisar el criterio. Los
límites del cargo no son sugerencias: un cargo que no puede decidir solo, no decide solo. Su
contraparte es R13: el que se niega bien y no deja nada tampoco cumplió.

Para saber cuál es, una línea por cargo:

```bash
node tools/ops.js agents list                # quién hace qué y qué NO le corresponde
```

Se elige leyendo esa lista, no abriendo carpetas. Si ninguna línea encaja, el cargo no existe y el
camino es escribir el propio en `agents/roles/<slug>/`; forzar el más parecido es peor que no usar
ninguno. Si encaja pero lo querés más enfocado en esta empresa, el contexto va en
`organization/roles/<slug>.md` y el contrato sigue siendo el de Cauce.

Al instalar un runner, los cargos quedan como skills invocables por nombre. Para leer un contrato
directamente, el `SKILL.md` de los que trae Cauce está en
`node_modules/@ingeniomaps/cauce/agents/roles/system/<slug>/`; los propios del proyecto, en
`agents/roles/<slug>/`, donde un mismo slug reemplaza al del sistema.

`flows/` compone varios cargos en etapas con gates de salida y un dueño por dominio de decisión;
`node tools/ops.js flow show <slug>` muestra el recorrido.

Cómo aprende un cargo propio —el informe de `learn`, la propuesta que se firma y el workflow mensual— está en
`organization/roles/README.md`, en «El aprendizaje de tus cargos propios». Los que trae Cauce se investigan en el
toolkit, y `learn` sobre uno de ellos falla.

## Qué se puede editar y qué no

Todo directorio `system/` pertenece a Cauce y se reemplaza completo al actualizar. **Nunca editar nada
dentro de `system/`**: el cambio se pierde en la siguiente actualización y, mientras tanto, ese archivo
deja de recibir mejoras.

Para cambiar algo del sistema hay dos operaciones, las dos junto a `system/`, nunca dentro:

- **Anexar**: un archivo nuevo con nombre o ID propio. Convive con los del sistema. En
  `planning/rules/` ese ID se numera `P1..Pn`: `R` queda reservado al sistema y `check` lo exige.
- **Reemplazar**: un archivo con el mismo nombre o ID que uno de `system/`. El del proyecto manda y
  `check` lo reporta como override explícito en vez de fallar.

Aplica a `planning/business-rules/`, `planning/rules/`, `flows/` y `agents/`. Una ADR de `system/` no se reemplaza:
pisarla borraría el registro de que se decidió. Para apartarte de una, escribí una ADR propia que documente la
excepción (`planning/adr/README.md`).

Del resto de `planning/`, lo que lleva tu contenido es tuyo y no se toca al actualizar: roadmap, backlog,
WIP, done, inbox, acciones humanas, informes y `delivery/project.md`. Lo que es guía del toolkit se
reemplaza entero para que las mejoras lleguen, y ahí entran las guías de `planning/delivery/`: lo que
tu proyecto decida distinto sobre su entrega va en ese `project.md`, que es donde el toolkit no escribe.

`automatization/hooks/` es runtime del toolkit y se reemplaza entero. No tiene `system/` porque no hace
falta: lo que un proyecto necesita ya funciona sin editarlo. Los adaptadores de runner y los workflows ni
siquiera están acá — los lee el motor desde el paquete.

- **Agregar un guard propio**: creá `automatization/hooks/guard-<nombre>.sh` y declaralo en `guards` de
  `ops.config.json`, en su evento (`pre-shell`, `pre-files`, `pre-read`, `pre-mcp` o `stop`). El motor lo corre en
  todos los runners; registrado en la configuración de uno solo, corre sólo en ése, y en Antigravity no hay dónde.
  Sobrevive a cada actualización, porque el toolkit no lo conoce. Sale en 2 para frenar, y en 0 con algo en stderr para
  avisar sin frenar. Para no frenar lo que pediste vos, puede preguntarle al motor si la llamada salió de tu mensaje:
  `said()` de `engine/hooks/chat.js`, que es API para estos guards junto con lo que nombra el encabezado de
  `engine/hooks/project-guards.js`, donde también está cómo cargarlo.
- **Desactivar un guard**: el tuyo, sacándolo de `guards` en `ops.config.json`; el archivo sigue ahí. Los de Cauce se
  registran por grupo en la configuración del runner, así que quitar una entrada de ahí apaga el grupo entero, no un
  guard. Para acotar uno solo, `planning/OPERATING.md` tiene su clave o su variable de sesión.
- **Cambiar un comportamiento**: agregá el tuyo, no edites el del toolkit.

Un guard existente **no se edita**: `upgrade` detecta el cambio y se detiene antes de pisarlo, y con
`--force` deja registrado qué descartó.

### Cuando un guard te frena

En Claude Code, Codex, Gemini y Antigravity, lo que pediste vos en el chat no se frena: nombrá lo que querés que toque
y pasa. Hay dos excepciones: los gates de un commit, que preguntan en cada commit, y lo que no se deshace —borrar una
prueba, una migración destructiva, una credencial, un deploy—, que se confirma aunque lo hayas nombrado. Ese pedido vale para el agente con el que
hablás y no le llega a un subagente; tu confirmación después de un bloqueo, sí, salvo en Antigravity. Donde nadie está
en el chat, la salida es `planning/.ops-approval`. Lo que el agente decide solo, o lo que corre dentro de un recorrido, sí se frena,
y el bloqueo dice qué se frenó, por qué y cuál es su salida: confirmarlo, o la ruta exacta que se aprueba en ese
archivo. Cómo funciona cada salida, qué ruta aprueba qué y las variables que apagan un guard para toda la sesión
están en `planning/OPERATING.md`, en «Cuando un guard te frena con razón».

## Cómo leer el estado

Antes de abrir un archivo de `planning/`, preguntarle al CLI: es determinista, no gasta contexto y no
muta nada.

- `node tools/ops.js context planning [--hito <slug>]` — gate, mutex de WIP y la tarea que corresponde
  ahora, con su aceptación y sus criterios. Es la entrada correcta para empezar a trabajar. Con `--hito`
  la cola se acota a ese hito, que es como un equipo se reparte trabajo sin coordinarse.
- `node tools/ops.js tree planning` — panorama de roadmap, backlog, WIP, inbox y done.
- `node tools/ops.js lines .` — qué hace cada línea de trabajo: sus árboles, su cola, sus reclamos, su WIP,
  sus checkpoints, cuánto la separa de la rama viva y qué archivos tocaron dos líneas sobre el mismo
  repositorio. `lines join . <nombre>` retira una línea ya mergeada, en seco o con `--apply`;
  `delivery/teamwork.md` cuenta cómo se arma y se lleva una.
- `node tools/ops.js recurring planning [--promote <qué>]` — qué trabajo recurrente venció y con
  qué línea se promueve. Emite esa línea; escribirla en `BACKLOG.md` es de una persona.
- `node tools/ops.js check planning` — validación de contratos y trazabilidad. Con `--by-line` juzga lo de tu
  sesión —con `--line <línea>` si es de una— y lo de otra línea sale como aviso.
- `node tools/ops.js evidence planning [--task <slug>]` — contrasta la evidencia de una entrada de DONE
  contra lo que no escribió su autor: si el artefacto que `tests:` nombra existe en las raíces de
  código, y qué gates corrió `verify` al commitear, con su código de salida. Al cerrar una tarea, es la
  única parte de esa evidencia que no sale de la misma mano que la afirma. No dice que la prueba
  nombrada haya corrido —eso depende del runner, y varios no la nombran al pasar— ni reemplaza a leer
  su fuente, que es lo que R9 pide.

Los seis aceptan `--json`. Leer `BACKLOG.md`, tu `wip/<runner>.md`, `HUMAN_ACTIONS.md` o `RECURRING.md`
completos sólo cuando haga falta editarlos o cuando el CLI no responda la pregunta.

## Cómo tomar trabajo

Con equipo, la tarea que `context` devuelve puede estar libre o ya ser tuya, y la salida lo dice. Libre
se toma antes de empezar:

- `node tools/ops.js claim planning <tarea>` — la reserva a tu nombre y escribe `planning/claims/<tarea>.md`.
- `node tools/ops.js release planning <tarea>` — la devuelve a la cola.

Una tarea que declara `(depende: slug)` no se ofrece ni se puede tomar hasta que eso esté en DONE, y
`context` la muestra con una línea `WAIT`. No hay que adelantarse: lo que sigue es trabajo de quien tiene
la tarea de la que depende.

Tomar no es promover: la tarea ya estaba aprobada en `BACKLOG.md` y esto sólo dice quién la hace, así que
entra en la autonomía del runner. Lo que no entra es tocar el reclamo de otro — ni tomarlo, ni soltarlo—,
y `context` directamente no ofrece una tarea reclamada.

El reclamo hay que **commitearlo y empujarlo**: sin eso el otro runner lee lo que hay en su copia y la
reserva no existe para nadie más. Con el árbol de tareas es distinto: se reclama el hito —el de tu carpeta no se reclama—, la reserva de la tarea queda en
tu carpeta del árbol y nada de eso se commitea ni se empuja a mano, porque lo publica `ops`
(`planning/delivery/tasks.md`, «Tomar trabajo»).

## Con qué runner arrancás

Antes de pedir trabajo hay que saber quién lo tiene. Dos sesiones en la misma máquina resuelven la misma
identidad de git, así que lo que las distingue es el `CAUCE_RUNNER` de cada una.

`node tools/ops.js runners planning [--json]` dice qué runners tienen una tarea abierta, cuál, desde
cuándo y si su rama avanzó. Según lo que devuelva:

- **Ninguno** — arrancá con un id propio y no preguntes nada. No hay trabajo que retomar.
- **Uno o más** — **preguntale a la persona** cuál retoma o si arranca uno nuevo, nombrando la tarea de
  cada uno, desde cuándo y si avanzó. Retomar el id de un agente que sigue corriendo le saca la tarea, y
  arrancar uno nuevo cuando había trabajo a medias lo deja huérfano: las dos rompen algo, y por eso la
  elección no es tuya.

Elegido el id, **exportalo vos** y usalo en cada `ops` de la sesión. **Nunca le pidas a una persona que
escriba una variable de entorno**: no es el idioma en el que trabaja, y el runner es cómo el toolkit
distingue dos sesiones, no una decisión de producto. Lo suyo es elegir; la mecánica es tuya.

- `node tools/ops.js worktree planning <tarea>` — prepara el árbol de trabajo de esa tarea y te devuelve
  la ruta con el `export CAUCE_RUNNER` hecho. No clona nada: `git worktree` comparte el mismo `.git`, y
  cada árbol queda fijado a su rama, así que ningún agente hace `checkout` sobre el trabajo de otro.

## Autonomía

El runner puede implementar una tarea promovida dentro del servicio declarado, crear pruebas y hacer
refactors locales necesarios para su aceptación.

Debe detenerse cuando falte una decisión de producto, credencial, cuenta o acción externa; cuando una
verificación siga roja tras un intento razonable; o al cruzar un hito si el protocolo exige checkpoint.
Registra la acción exacta en `planning/human/`, un archivo por acción, y, si bloquea todo, crea
`planning/AWAITING_REVIEW.md`.

Nunca amplía el alcance, promueve sus propias ideas, reescribe el proceso durante una tarea, usa
`git add .`/`git add -A`, reescribe historia publicada con `--force` o `--amend`, ni afirma éxito sin evidencia
real. Tampoco publica: sin autorización no hay `push`.

Una recurrencia vencida tampoco la promueve, y ésta es la que más se parece a una excepción: la
aceptación ya está escrita, la fecha la calculó el CLI y `context` la nombra sola. Nada de eso es la
aprobación que pide BR-OPS-002 — `context` la nombra para que la vea una persona, y quien la pega en
`BACKLOG.md` es esa persona.

De todo eso, lo único que el proyecto puede habilitar es publicar en sus ramas de trabajo, con `runner.allowPush`
(R10). Esa llave no llega a la rama viva: se confirma cada vez, y reescribir historia publicada se frena siempre. Qué cuenta como rama viva, cómo se declara, cuándo
se commitea en ella y a qué rama va el estado de planning está en `planning/delivery/branches.md`, en
«Publicar y la rama viva».

Eso rige sin que nadie escriba nada. Lo que este proyecto amplíe o restrinja va en
`organization/workspace.md`, con su razón; ninguna de esas prohibiciones se amplía ahí, y la
publicación tampoco se decide ahí: la deciden `allowPush` y `pushToLiveBranches`.

## Definición de terminado

1. La aceptación se observa y queda cubierta por pruebas cuando existe superficie testeable.
2. Tests, lint, tipos y build aplicables terminan con exit code real.
3. QA valida el comportamiento por el camino real, no por un atajo interno.
4. La deuda residual va a `planning/inbox/deuda/`, un archivo por entrada; con el árbol de tareas, a
   `people/<vos>/inbox/deuda/` del árbol.
5. El cambio se commitea en el repo del servicio —uno por naturaleza del diff, y una tarea suele
   tener una sola— y el hash real queda en la evidencia de la tarea, `planning/done/<slug>.md`; con el árbol de
   tareas, en el `done/` del árbol.
6. `node tools/ops.js check planning --by-line` queda verde, con `--line <línea>` si la sesión es de una: lo que otra
   línea tiene a medias no es tuyo de arreglar, y frena a la sesión de esa línea (`planning/delivery/teamwork.md`).
