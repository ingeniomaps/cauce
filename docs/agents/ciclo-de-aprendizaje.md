# Los PR del ciclo de aprendizaje

Se lee entero antes de destrabar, abrir, firmar, declinar o relanzar un PR o una corrida del ciclo de aprendizaje. Salió de `AGENTS.md`, que lo nombra y conserva lo que vale siempre.

## Los PR que abre el ciclo de aprendizaje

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

### Destrabar una tanda de investigación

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

### Un PR con una propuesta pendiente lo abre el bot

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

### Qué clic firma una propuesta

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

### Declinar una propuesta es archivarla, no cerrar su PR

Cerrar el PR no archiva nada: los informes del período quedan en `draft`, no hay propuesta en `main` que diga que se
decidió, y el ensamblaje siguiente los vuelve a leer. Pasó el 2026-11-02 con #943 y #971, y se arregló en #987. Lo que
declina es `ops learn <cargo> --archived --period AAAA-MM --reason "…"` sobre la rama del PR, que después se mergea.

Una firmada no se declina así: se aplica. Si al aplicarla el caso que su «Evaluación» pone como condición no pasa, se
revierte todo lo que escribió aplicarla —el cambio, la fila de HISTORY, el sello y su entrada en el CHANGELOG— y se
cierra con `--archived --not-applied --case <id> --reason "…"` (caso 632). El caso tiene que estar nombrado en su «Evaluación».

Y acá se corre con `CAUCE_OWNER="@ingeniomaps (Manuel Pinzon)"`. Sin esa variable, el responsable sale de
`git config user.email`, que en una empresa es lo correcto, y acá publicaba un email personal en `learning/HISTORY.md`,
que viaja en el paquete.

### Un re-run repite el árbol, no lo recalcula

Cuando uno de esos PR falla y el arreglo se mergea a `main`, **el botón de re-run no sirve**: replaya el
mismo commit, que se calculó antes. Lo que hace falta es actualizar la rama —el botón «Update branch», o
`PUT /repos/{owner}/{repo}/pulls/{n}/update-branch`—, que recalcula el merge y dispara una corrida nueva.

Verificado el 2026-08-30 sobre el PR #65: la corrida `#33286076308` iba por su `run_attempt=3` sobre
`head_sha=92b7412`, creada 01:36; el arreglo entró a `main` 02:04 y el intento de 02:06 falló idéntico.
Actualizar la rama dio la corrida `#33287260130`, intento 1 sobre `708d126`, verde.

Lo caro no es el reintento sino que **se ve igual que un arreglo que no funcionó**: mismo test, mismo
mensaje. Antes de dudar del arreglo se mira `run_attempt` y `head_sha` de la corrida que falló.

### Las corridas viejas de la rama no se van

La rama de un PR acumula todas sus corridas, y las de árboles que ya no existen se quedan en rojo para
siempre en la lista de Actions. Esa lista no es el estado del PR. Lo que decide es el commit que se va a
mergear: `gh pr view <n> --json mergeStateStatus` —`CLEAN` es la afirmación de que nada bloquea— o
`gh api repos/.../commits/<sha>/check-runs`. El #65 llegó a tener cinco corridas, cuatro rojas, y estaba
listo para mergear.

### Relanzar el ensamblaje del mes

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
