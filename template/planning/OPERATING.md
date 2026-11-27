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
  frenar: renovarla es volver a decidirla (desde 0.125.0). Se declara el gate entero, así que un rojo nuevo dentro de
  ese gate tampoco frena mientras la línea viva: por eso vence.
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
