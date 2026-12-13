# Operar la instancia

Para quien mantiene esta instancia andando: cómo se acota cada mecanismo de Cauce en vez de apagarlo, y lo que Cauce
decidió no cubrir. No se carga en cada sesión —`AGENTS.md` sí, y por eso es corto—; se abre cuando hace falta. Lo
reemplaza `upgrade`, como a `PROTOCOL.md`: lo propio de tu instancia va en `organization/` y en el resto de `planning/`.

Cada sección dice la forma concreta, su límite y desde qué versión existe. Qué cambió y cuándo está en el
`CHANGELOG.md` del paquete.

## `verify` y los rojos que ya estaban

`verify` corre los gates en cada `git commit` que trae código stageado —un `.js`, `.ts`, `.go`, `.py` y parecidos—,
sobre una copia del índice: lo que mide es lo que se commitea, no tu árbol.

- **Qué corre**: en cada raíz de `workspaceRoots` que el commit toca, su `verify`, tal como se invoca desde ella; sin
  él, los gates que se deducen de su stack, el primero que encuentre: los scripts `test`, `lint`, `typecheck` y
  `build` de su `package.json`; con `go.mod`, `make ci` si el `Makefile` lo tiene y si no `go test` y `go build`; con
  `pyproject.toml` o `requirements.txt`, `make test` si el `Makefile` lo tiene, y si no, ninguno. Lo stageado que no cuelga de ninguna raíz tocada corre la puerta del
  repositorio entero (desde 0.105.0).
- **Cuánto puede tardar**: `runner.gateTimeoutMinutes`, 10 por defecto; pasado el tope corta el gate con lo que lanzó
  (desde 0.100.0). `runner.gateMinFreeMb` frena el commit si la máquina tiene menos memoria libre que eso, y sin
  declararlo no la mira; sólo en Linux (desde 0.124.0).
- **Un rojo que ya estaba** —un lint heredado, una suite rota en otro módulo— se declara en `planning/gate-known-red`,
  una línea por raíz y gate: `<raíz>: <gate> — <motivo> · vence AAAA-MM-DD`. Declarado, ese gate puede fallar y el
  commit pasa; uno sin declarar sigue frenando (desde 0.100.0). Vencida, la línea no cuenta y `verify` la nombra al
  frenar: renovarla es volver a decidirla (desde 0.125.0). Sin fecha, o con una que no se lee, tampoco cuenta: `check`
  la marca como error y `verify` la nombra al frenar (desde 0.126.0). Se declara el gate entero, así que un rojo nuevo
  dentro de ese gate tampoco frena mientras la línea viva: por eso vence.
- **Apagarlo** es `OPS_SKIP_VERIFY=1` en el entorno del runner, y apaga los gates en todas las raíces hasta que cierres
  la sesión. `ops evidence` se queda sin gates que contrastar. Es lo último, no la forma de acotar.

`verify` no corre al empujar (caso 579, aplazado).

## Guards propios

Se declaran en `guards` de `ops.config.json`, por evento: `pre-shell`, `pre-files`, `pre-read`, `pre-mcp` o `stop`.
El motor los corre en los cuatro runners, después de los suyos (desde 0.114.0).

- **El contrato**: la llamada entra por stdin como JSON; 0 deja pasar y 2 frena con lo que el guard escribió en
  stderr. Un 0 con algo en stderr deja pasar y le llega a la sesión como aviso (desde 0.118.0). Cualquier otra salida,
  un guard que no está o uno que no termina a tiempo, frena; en `stop`, avisa y deja cerrar (desde 0.125.0).
- **El plazo** es del evento y no de cada guard: 20 s entre todos los guards de un evento.
- **Un parche de Codex** (`apply_patch`, que trae el parche en `command` y ningún `file_path`) llega a cada guard de
  `pre-files` una vez por archivo que toca, con su `file_path` absoluto y el parche entero, y basta un freno para
  frenarlo. Esas llamadas comparten el plazo del evento (desde 0.125.0).
- **No hay diálogo**: un guard que contesta `permissionDecision: ask` frena, y un «sí» en el chat no lo destraba,
  porque no queda nada anotado. Para que se apruebe por el chat, el guard pregunta antes al motor si el mensaje en
  curso ya lo confirmó, y si no, frena en 2 con el texto que arma el motor, que deja anotado lo frenado. Cómo se hacen
  las dos cosas está en el encabezado de `engine/hooks/project-guards.js`. Cuando nadie está en el chat —en
  Antigravity, en CI, mientras corre un recorrido— ese freno no tiene salida.
- **Para no frenarte a vos**, un guard en Node puede preguntarle al motor si la llamada salió de tu mensaje. Qué
  funciones son API para esto y cómo se cargan está en el encabezado de `engine/hooks/project-guards.js` (desde
  0.124.0).

## Checkpoints y cierre de un hito

Con `runner.humanCheckpointBetweenMilestones` en `true`, el hito que se cierra deja `planning/checkpoints/<hito>.md`
en `status: pendiente`, y ese archivo frena a la línea que lo escribió hasta que diga `resuelta` (un archivo por hito
desde 0.106.0).

- **La medición del hito va ahí**: el archivo lleva el hito, sus tareas, la evidencia, las acciones humanas pendientes y
  cómo seguir. Se destraba cambiando el estado a `resuelta`, no borrándolo: así queda qué se revisó.
- `planning/AWAITING_REVIEW.md` frena a todas las líneas: es la forma de parar todo a propósito.
- El checkpoint vale para todos los hitos; no se exime uno solo (caso 576, aplazado).

## Promover y adoptar

- **`ops promote <planning> <epic-NNN-slug>`** pasa a la cola, como hitos, el reparto que la épica propone en
  `## Hitos`, con su `line:`, y deja la épica en `active`. Decide antes de escribir: si algo no cierra —un marcador, un
  reparto mal escrito, un hito que ya existe— no promueve nada. No commitea (desde 0.108.0).
- **`ops adopt <planning>`** escribe `planning/.adoption-baseline` con las entradas de `done/` que hoy no cumplen el
  contrato de evidencia: la historia que llegó con el proyecto. Se genera una vez y no se regenera, porque perdonaría
  de nuevo lo que alguien ya arregló (desde 0.61.0). Se achica a mano poniendo `#~` delante del renglón que `check`
  marca como que ya cumple (desde 0.65.0).

## Avisos de `check` que se dejan como deuda

Un `⚠` no frena: `check` sale en verde. Los que repiten en cada corrida suelen ser deuda que se decidió no pagar
todavía, y lo que conviene es que la decisión quede escrita donde se ve:

- **Los que cuentan entradas de `done/`** —sin `lane:`, sin `review:`, o `full` sin `critique:` cerradas antes de que
  la instancia escribiera el campo— se dejan como están: completar después un dato que no quedó registrado sería
  fabricar el registro, y el aviso no frena. Lo que está en `.adoption-baseline` no cuenta. Los avisos que nombran una
  entrada por su slug sí se corrigen en esa entrada.
- **Un rojo heredado**: `gate-known-red`, con su vencimiento.
- **Lo que una regla del sistema deja de decir porque la reemplazaste**: el override lo avisa en cada corrida a
  propósito, porque esa regla deja de recibir las mejoras del toolkit.

## Lo que Cauce no cubre

Lo que se decidió no hacer, con la salida que sí existe. Una entrada por límite. El detalle está en el caso que lo
decidió, en `docs/issues/` del repositorio de Cauce, que no viaja en el paquete.

- **Los guards en una sesión abierta en un repo de producto con git propio**, dentro de un sidecar. Abierta ahí, la
  sesión no corre los hooks de Cauce, y en Claude Code y Gemini sumar carpetas (`--add-dir`, `--include-directories`)
  tampoco los carga. La salida es abrir la sesión en la carpeta de instalación; en Antigravity, también
  `agy --add-dir <carpeta>`. No se escriben punteros en cada repo de producto: son repos con otro dueño (caso 393).

### Guards de shell y de archivos

- **Los guards leen formas de comando, no intenciones.** No ven `$'…'`, las comillas dentro de `$(…)` o de backticks,
  un shell que lee su comando de una sustitución (`eval "$(cat)"`, `bash -c "$(cat)"`, `source <(cat)`), `-exec rm`,
  `python -c`, un script propio, un `$(which terraform)` como deploy ni el mensaje de commit que llega por tubería de
  otro programa. Un `mv` que trae algo de afuera tampoco se frena, y `destructive` no mira lo que se le pasa a un shell
  por tubería. Contienen accidentes, no adversarios: lo demás lo sostiene la revisión (casos 328, 365, 456, 476 y 528).
- **Sin salida, a propósito**: el force-push, el `--amend` sobre un commit publicado, el borrado de un disco y el `rm -r`
  sobre `/`, el home o `..` se frenan siempre (casos 124 y 178).
- **`docker volume rm <nombre>`** frena aunque la misma corrida haya creado el volumen, porque el guard no sabe qué tiene
  adentro. Se aprueba como cualquier destructivo con salida, o lo borra una persona (caso 326).
- **`ops.config.json`**: un agente no cambia `runner.allowPush`, `runner.pushToLiveBranches` ni `runner.liveBranches`,
  y lo que ensancha `writableOutsideRoots` o `workspaceRoots` lo confirma una persona. Escribirlo por shell frena, y
  sólo lo destraba la confirmación de la persona en el turno; un `Edit` cuyo fragmento no es JSON completo también
  frena: se manda el archivo entero. Si quedó roto, se restaura con `git checkout HEAD -- ops.config.json`, salvo que
  restaurar corra código del repositorio (casos 114, 373 y 419).
- **`.ops-approval`** aprueba una ruta absoluta, tal como la imprime el bloqueo. La relativa no aprueba nada y `check` la
  avisa; no se normaliza otra forma (casos 089, 445 y 483).
- **Leer un secreto** no tiene una clave durable, como `writableOutsideRoots` para escribir: se aprueba con una línea
  permanente en `.ops-approval`, que escribe la persona, o el agente con su confirmación en el mensaje en curso (caso
  202).
- **Código generado**: el guard no lee `sqlc.yaml`. Con un `output_files_suffix`, o un generado `.ts` o `.py` fuera de
  `sqlc/` o `generated/`, frena aunque el generado esté, y se aprueba con la línea que imprime el bloqueo. Al revés, una
  consulta fuera de `queries/` o una especificación en `openapi.json` pasan sin pedir el generado. Con la especificación
  y la config de sqlc en la misma carpeta, cambiar la config pide regenerar (casos 187, 192 y 197).
- **Migraciones**: `dropSchema`, `dropDatabase` y `clearTable` (TypeORM) y `remove_reference` (Rails) no se frenan. Con
  dos herramientas de migración en carpetas distintas, la segunda se declara en `migrations.paths`: si no, queda sin
  guard y nada lo avisa (casos 193 y 196).
- **Dependencias**: el manifest se afloja con npm y pnpm; con yarn y bun no se midió, y se aprueba como siempre (casos
  181 y 403).
- **`test-workers`** no cubre `npm test` ni nx: se acotan en el script o en la configuración del proyecto (caso 232).
- **Pruebas**: bajo una carpeta de pruebas, todo archivo cuenta como prueba, se llame como se llame. Borrar por shell una
  prueba ya commiteada frena aunque sea legítimo, y se aprueba con la salida del bloqueo. La que el agente escribió en
  la misma tarea y una copia desechable pasan, y `mv` no frena (casos 369 y 294).

### Aprobar por el chat

- El chat lee números de PR, no verbos: «mergeá el #69» también deja cerrar o reabrir el 69, y «cerrá el #69» deja
  mergearlo. Un mensaje de la persona que no nombra ningún PR, no pregunta ni niega («revisá el repo») deja mergear,
  cerrar o reabrir cualquiera; nombrar otro número, preguntar o negar lo frena (casos 280 y 520).
- En una enumeración, el verbo vale sólo para su frase; después del bloqueo, un «dale» alcanza (caso 521).
- Una negación en cualquier parte del mensaje frena la orden de push. Si está en otra frase —una coma alcanza: «subí
  feat/x a origin, no main»—, un «dale» lo destraba; si está en la misma («subí feat/x a origin sin esperar al ci»), se
  repite la orden sin ella (caso 522).
- Un deploy, un workflow o una release concedidos valen para el turno de la orden y no pasan al mensaje siguiente: se
  vuelven a pedir. «ok, pará» no revoca nada, y un mensaje que empieza con «Para…» sí (caso 527).

### Planning y formatos

- `decisions:` en `done/` no acepta los rótulos de R14 (`Verificado:`…): se escribe `[fuente: …]` o `[supuesto: …]`
  (caso 401).
- No hay historia cancelada (`[~]`): no abre historia, `check` lo avisa, y se saca a las notas de la épica (caso 519).
- `LESSONS.md` no se fusiona por unión: si dos líneas anotaron una lección, la tabla choca al juntarlas y se resuelve a
  mano, quedándose con las filas de las dos (caso 347).
- El tope de entradas que un recorrido escribe en el INBOX es fijo, tres, y lo que no entra queda en el informe del
  recorrido. El aviso de tamaño sí se configura, con `inbox.warnLines` (caso 101).
- No hay un `INDEX.md` ni un comando que lo arme: el mapa vive en «Mapa real» de `organization/workspace.md` y en la columna «Dónde
  vive» de `domains.md`, y el detalle por área en un `CLAUDE.md` o `AGENTS.md` del producto (caso 404).
- `check` no detecta una regla propia que contradice una del sistema (caso 224).
- Una línea del molde que la empresa quitó del `.gitignore` vuelve en el próximo `upgrade`, y negarla arriba no la
  saca. Lo que dura es versionar el archivo que esa línea ignora: `upgrade` la saltea y lo dice (caso 555).

### Líneas de trabajo y sesiones

- `ops line` no tiene `--from <ref>` ni hace `fetch`: parte de lo último que se bajó, y `sale de:` dice de qué
  referencia. Para partir de otra, se crea antes la rama con `git branch line/<nombre> <ref>` (caso 395).
- `ops line` no enlaza los repos vecinos que la línea no trabaja: se suman a la línea, con su árbol y en su rama, y eso
  lo aprueba la persona (casos 420 y 551).
- Sin el árbol de tareas, una rama `line/<persona>-<línea>` hace que `ops line` y `ops lines` avisen que el árbol
  está en otra rama, y no hay dónde declarar otra forma de nombrarla. El aviso no frena y el retiro funciona con esa
  rama (caso 482). Con el árbol de tareas, `line/<persona>-<línea>` es la rama de siempre (caso 633).
- No hay ganchos `lineSetup` ni `lineTeardown`: el retiro de `ops lines join` avisa qué queda por bajar (caso 544).
- `ops claim` y los demás comandos que reciben un planning no lo buscan hacia arriba: desde una subcarpeta o desde la
  raíz de la instancia fallan, y se les pasa la ruta de `planning/` (caso 139).
- En un sidecar donde la instancia tiene git propio, el id del runner cambia según el árbol desde el que se pregunte:
  `ops claim` imprime el `export CAUCE_RUNNER=…` con que volver, y `context` nombra el plan que quedó bajo el otro id
  (caso 137).

### Runners, recorridos e integraciones

- Antigravity se midió con `agy` 1.4.0: una versión que no descubra plugins de workspace no carga Cauce, y nada lo
  avisa (caso 392).
- Con el gate en rojo en Verify, `autobuild` se para y la corrida se relanza: no hay vuelta de Build para corregirlo. El
  formateador del proyecto llega a Build si lo pide un `AGENTS.md` (caso 346).
- Jira no toma el carril de una etiqueta: lo pone quien arma la tarea del BACKLOG. El servicio sí se toma de una
  etiqueta (`serviceLabelPrefix`) (caso 227).
- En una instancia, `/agent-eval` y `/flow-eval` se niegan con un cargo o un recorrido del catálogo: se adopta con
  `ops agents fork <cargo>`, o se copia el recorrido a `flows/`, y se evalúa esa copia (caso 509).

### Secretos

- Cauce no habla con ningún gestor de secretos. Del `.env.schema` comprueba que exista, pero no lo lee: el aviso de
  credenciales sin dueño decide por el nombre de la variable. `ops secrets check` compara copias canónicas, y lo que
  pide red queda en los scripts de la empresa (casos 088 y 107).
