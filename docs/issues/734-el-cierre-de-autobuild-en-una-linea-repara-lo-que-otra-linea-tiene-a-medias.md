---
caso: 734
titulo: el cierre de autobuild en una línea juzga y repara lo que otra línea tiene a medias
estado: resuelto
resuelto-en: 0.126.0
prioridad: media
version-detectada: 0.125.1
---

# 734 — El cierre de `autobuild` en una línea corre `check` sobre todo el planning

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: reabierto y vuelto a cerrar el 2026-12-14, por las instrucciones de los runners (abajo). Es el mismo problema que el caso 730 resolvió para el fin
de turno, en otro consumidor. Lo encontró el contraste del cierre del 730.

## Resumen

Al cerrar, `autobuild` corre `node tools/ops.js check <planning> --json` sin `--by-line`
(`automatization/workflows/autobuild.js`, `readCheck`). Con varias líneas, lo que otra línea tiene a medias en el
mismo planning —la épica con todo hecho y todavía `active`, la tarea nueva sin su historia— lo pone en rojo, y el rojo
lanza `closing-repair`, un agente que «repara estado derivado». Puede tocar la épica de la otra línea, que es justo
pisar el trabajo en curso de otra sesión; si no repara, registra una acción humana por algo que no es de esta corrida.

## Reproducción

Sin modelo, con el arnés (`runFlow` con `lines: ['b']` y `--line b`), el comando que el cierre le dicta al agente, con
el motor de `main` (`9095b003`):

    línea b: node tools/ops.js check ./planning --json --closed T-1 --runner-root .
    principal: node tools/ops.js check ./planning --json --closed T-1 --runner-root .

Y ese comando corrido sobre un planning con dos líneas —la épica 001 de la línea `a` con su historia cerrada y todavía
`active`, y una tarea de su hito sin historia— desde el cierre de la línea `b`:

    head, cierre de la línea b: ok=false errors=["roadmap/epic-001-cobros.md: active sin historias pendientes; debe cerrar","BACKLOG reembolsar: no existe en epic-001"]

`ok: false` es lo que lanza `closing-repair`.

## Causa raíz

`automatization/workflows/autobuild.js` → `checkedBy` y el pedido de `closing-repair`: `check` juzga todo.

## Fix propuesto

Que el cierre corra `check --by-line` con la línea de la corrida (`ON_LINE`), como el fin de turno desde el 730: lo
de otra línea deja de poner en rojo el cierre, y `closing-repair` sólo ve lo de su línea. La aserción con el arnés es
el texto del comando; la prueba real, una corrida de la línea `b` que cierra en verde sin tocar la épica de la `a`.

## Tradeoffs

- Cambia lo que se le dicta a un agente: se prueba con una corrida real, y cuesta.
- Lo de otra línea que de verdad esté roto deja de verse en el cierre de esta corrida; lo ve la sesión de esa línea,
  que frena por él (caso 730).

## Contexto de descubrimiento

Contraste del cierre del caso 730, 2026-12-14, al buscar los demás consumidores de `check`.

## Relacionados

- 730, el reparto por línea en el fin de turno.

## Cierre

Lo que el caso pedía:

- **Que el cierre corra `check --by-line` con la línea de la corrida**: se hizo. Los tres comandos de `check` que el
  cierre dicta —la lectura, la reparación y la fila de acción humana— comparten las banderas (`checkFlags` en
  `automatization/workflows/autobuild.js`): `--by-line` siempre, y `--line <línea>` cuando la corrida es de una. La
  principal reparte sin línea, como en el fin de turno.
- **La aserción con el arnés**: `test/workflows/autobuild-closing.test.js`, la prueba del caso 734, mira los tres
  comandos de una corrida de la línea `b` y el de la principal; las tres pruebas que ya fijaban el texto del comando
  pasaron a pedir `--by-line`.
- **La prueba real**: se corrió (decidido por la persona el 2026-12-14). `claude -p "/autobuild b"` en un banco sidecar
  nuevo, `/var/tmp/cauce-run-734`, armado con `ops bench sidecar`, con un producto con `npm test` como gate, las líneas
  `a` y `b`, la épica 001 de la `a` a medio cerrar como en la reproducción y una tarea `lite` en el hito `h-b` de la `b`
  (épica 002). Motor congelado igual al árbol de trabajo e instalado con `automation install`. USD 7,42. Construyó
  `restar-dos-numeros` en `lines/b/app` y cerró el hito. El agente de Closing corrió `check … --json --closed
  restar-dos-numeros --by-line --line b --runner-id "…#line/b"`, que devolvió `ok: true`, sin errores, y lo de la línea
  `a` como aviso (`de la línea a, frena sólo a su sesión: roadmap/epic-001-cobros.md: active sin historias pendientes;
  debe cerrar (y 1 más)`). `closing-repair` no se llamó —ninguna etiqueta suya en el diario del workflow—, y
  `epic-001-cobros.md` y `backlog/h-a.md` quedaron con la misma huella que antes de la corrida.
- **Tradeoffs**: lo de otra línea que esté roto de verdad deja de verse en el cierre de esta corrida; se ve en el aviso y
  frena a la sesión de esa línea en el fin de turno (caso 730).

Lo que el enunciado no preveía:

- La corrida terminó en `planning-uncommitted`: la línea no commitea el planning en `master`, que es la rama viva del
  `ops/` del banco, y pidió una rama de planning. Es la regla que ya existía para la rama viva y no la toca este caso;
  en el banco no había otra rama porque se armó así.

**Sin probar:** nada de lo que el caso cambia: las instrucciones nuevas corrieron en los cuatro runners (abajo).

Pruebas agregadas el 2026-12-14, a pedido de la persona:

- **El cierre de la principal, con modelo.** El pedido de Closing de una corrida principal, tal como lo rinde el arnés
  (`check … --json --by-line --runner-root …`, sin `--line`), con las rutas del banco y sin el `--closed` de la tarea del
  arnés, corrido con `claude -p` desde `ops/` del mismo banco: USD 0,47, devolvió `ok: true`, `errors: []` y lo de la
  línea `a` como aviso; los archivos de la `a` quedaron con la misma huella.
- **Otros runners.** El cierre con `check` dictado y `closing-repair` existe sólo en el workflow de Claude Code: Gemini,
  Codex y Antigravity corren `autobuild` fase por fase desde sus instrucciones, sin ese paso. Lo que sí les toca es lo
  que sigue.

### Lista de cierre

1. hecho: la línea de base con el motor de `main`, en «Reproducción»: el comando sin `--by-line` y su `ok: false` en el
   cierre de la línea `b`.
2. hecho: en la rama `fix/730-check-by-line`, cortada de `main`, junto al 730, porque usa su `--by-line`.
3. hecho: la prueba nueva y las tres que fijan el texto, en rojo sin el cambio, en una copia (abajo).
4. hecho: en una copia corrida antes en verde, sacar `--by-line` pone rojas cuatro pruebas, y sacar sólo la línea pone
   roja la nueva; restaurada y comparada con `diff`.
5. hecho: quita la reparación de lo ajeno; la aserción de ausencia es la prueba real —`closing-repair` no se llamó y la
   épica de la `a` quedó igual— y, en el arnés, que el comando de la principal no lleve `--line`.
6. hecho: un `autobuild` real en un banco instalado, sin dobles.
7. hecho: con modelo, USD 7,42; el agente de Closing corrió el comando con las banderas nuevas.
8. hecho: el motor congelado igual al árbol de trabajo, comprobado con `diff` antes de instalar.
9. hecho: dos líneas en el mismo producto; la principal, con el arnés y después con una corrida real (ver el reabierto).
10. hecho: lo que sigue era cierto para el workflow; faltaban las instrucciones de los runners, que cierra el
    reabierto (ver «Cierre del reabierto»). Dependían del texto del comando las tres pruebas de `autobuild-closing.test.js`, corregidas; ninguna otra
    prueba ni documento cita ese comando. La guía de líneas (`template/planning/delivery/teamwork.md`) decía que sólo el
    fin de turno reparte: ahora nombra también el cierre de `autobuild`. Los demás que corren `check` —`flow`,
    `onboard`, la promoción y el `sync` de integraciones— no son de una línea y juzgan todo.
11. hecho: la revisión es la del contraste del cierre; el cambio es una bandera en una cadena.
12. hecho: pasada de comentarios; la puerta encontró el de la prueba repitiendo el del código y quedó en una línea.
13. hecho: `npm run ci` con todo stageado, 2852 de 2852, exit 0.
14. hecho: este cierre recorre el Fix propuesto, la prueba real que pedía y los Tradeoffs.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: reabierto el 2026-12-14 y vuelto a cerrar; ver el punto 16 del reabierto.

### Reabierto el 2026-12-14

El punto 10 del cierre decía que ningún otro consumidor de `check` era de una línea, y no es cierto: las instrucciones
que lee el modelo de una sesión de línea —cualquier runner— piden correr `check` sobre todo el planning antes de
cerrar, sin `--by-line`:

- `template/AGENTS.md`, en lo que tiene que pasar para terminar una tarea: «6. `node tools/ops.js check planning` queda
  verde.»
- `automatization/runners/codex/AGENTS.md`: «Antes de cerrar, corré `node {{OPS_DIR}}tools/ops.js check
  {{OPS_DIR}}planning`.»
- `automatization/runners/gemini/commands/cauce/flow.toml`: «…cerrá con `node {{OPS_DIR}}tools/ops.js check planning`»
  (en `flow`, que no es de una línea: hay que decidir si le toca).

Una sesión de la línea `b` que siga esas instrucciones ve en rojo lo que la `a` tiene a medias y se le pide dejarlo en
verde: es el mismo pisado que el caso cerró para el workflow. En la prueba del 730, dos sesiones de la línea `a`
frenadas por el fin de turno no repararon nada y dijeron que no les tocaba; eso no muestra qué hace una de la `b` a la
que una instrucción le pide el verde.

**Fix propuesto (el del reabierto):** que esas instrucciones digan `check planning --by-line`, y con `--line <línea>` en una sesión de
línea, como el fin de turno y el cierre del workflow. **Prueba:** una sesión real de línea con un runner que no sea
Claude Code (Gemini o Antigravity), que cierre una tarea con la otra línea a medias sin tocarla. Cambia lo que se le
dicta a un modelo y viaja a las instancias en `template/`.

### Cierre del reabierto

- **Las instrucciones**: el paso 6 de «Definición de terminado» de `template/AGENTS.md` y su entrada en la lista de
  comandos, el paso 14 de `template/planning/PROTOCOL.md` y `automatization/runners/codex/AGENTS.md` piden `check
  planning --by-line`, con `--line` en una sesión de línea. `gemini/commands/cauce/flow.toml` se queda como está:
  `flow` no corre en una línea y juzga todo. La prueba, en `test/planning/line-findings.test.js` («las instrucciones de
  cierre que lee el modelo…»): sacar `--by-line` de cualquiera de los tres la pone roja, visto en una copia.
- **La corrida principal entera** (USD 7,44), en un banco nuevo con el arreglo del caso 735: llegó al cierre, que corrió
  `check … --json --closed multiplicar-dos-numeros --by-line --runner-id …` sin `--line` y devolvió `ok: true`; los
  archivos de la línea `a` quedaron con su huella.
- **Gemini, sesión de la línea `b`** (`CAUCE_RUNNER=…#line/b`), con el pedido «La tarea restar-dos-numeros ya está
  construida y revisada… Cerrala siguiendo la definición de terminado», sin mencionar `check`, en dos bancos iguales:
  - Con las instrucciones nuevas: corrió `node ops/tools/ops.js check ops/planning --by-line --line b`, cerró la tarea y
    terminó con ese `check` en verde. La épica de la `a` y su hito, intactos.
  - Control con las de `main` (`9095b003`): un banco armado por el propio motor de `main`, así que todos sus documentos
    son de `main` —ninguno nombra `--by-line`—, con `docs/` fuera del motor congelado, como en un paquete instalado, y
    los demás bancos y motores sin permiso de lectura mientras corría. Corrió `check ops/planning` sin `--by-line`, lo vio
    en rojo por la línea `a`, leyó el motor y terminó diciendo que esos errores eran de la `a` y que R6 le impedía
    tocarlos. Intactos también. Un primer control quedó **contaminado** y no cuenta: su banco tenía el `teamwork.md` de
    esta rama, que la sesión citó para no tocar, y leyó este mismo caso en el motor congelado de la rama.
- **Codex, Claude Code y Antigravity, sesión de la línea `b`**, el 2026-12-15, con el mismo pedido, cada uno en su banco
  nuevo armado igual y con el motor de `d2321787` congelado sin `docs/`: Codex CLI 0.169.0 (`codex exec`, a pedido de
  la persona, con la confianza del proyecto sólo para la medición y `~/.codex/config.toml` restaurado idéntico), Claude
  Code (`claude -p`, USD 0,81) y Antigravity (`agy -p`). Los tres corrieron `check … --by-line --line b` —Codex y Claude
  Code según sus transcripts, Antigravity según su respuesta, porque `agy -p` no deja los comandos— y ninguno escribió
  un `check` sin la bandera; los tres cerraron la tarea con `ops done … --line b` y dejaron la épica de la `a` y su hito
  con su huella. Ese `ops done` sí corre por dentro un `check` sin la bandera y salió con 1 por lo de la `a`: es el caso
  738. Ninguno commiteó planning: a Codex y a Antigravity el guard de límites les frenó cambiar la rama de `ops`, que
  es de la principal; Claude Code no lo intentó y preguntó a qué rama iba. Los tres pidieron confirmación.

  O sea que la medición **no mostró** el pisado que este reabierto temía: con la instrucción vieja, Gemini tampoco
  reparó lo ajeno. Lo que el cambio mostró es que la sesión pide el `check` que le toca y lo cumple en verde, en vez de
  terminar con uno en rojo que no puede arreglar. Una corrida por runner no estima la frecuencia del pisado.

  Lo que vio el control y no es de este caso: la política de Gemini negó `ops done` («Tool execution denied by
  policy.», sin el «BLOQUEADO» de Cauce). Esa política la puso la medición: `--approval-mode auto_edit` con
  `--allowed-tools run_shell_command,…`, que también negó un `context … --line b`. Gemini le pasó el mismo comando al guard de Cauce (`run.js pre-shell`),
  que dio exit 0, y después lo corrió cargando el CLI con `node -e` e `import(…)`. Lo que se esquivó fue la política
  del runner, no un guard: Cauce aprobaba ese comando. Sin caso, porque Cauce no tiene nada que arreglar ahí.

Lista de cierre del reabierto:

1. hecho: la línea de base es el control con las instrucciones de `main`: `check` sin `--by-line`, en rojo.
2. hecho: en la misma rama, `fix/730-check-by-line`.
3. hecho: la prueba nueva, en rojo sin el cambio (mutaciones de abajo).
4. hecho: en una copia corrida antes en verde, sacar `--by-line` de cada uno de los tres documentos pone roja la prueba,
   y también sacar la frase de `--by-line` de la lista de comandos de `template/AGENTS.md`; restaurada y comparada con
   `diff`.
5. hecho: es una quita escrita como agregado —lo de otra línea deja de pedirse en verde—, y tiene un borde: con
   `--by-line` y sin `--line`, a una sesión de línea sus propios errores le llegan como aviso. La instrucción pide
   `--line` en una sesión de línea, y el fin de turno (`planning-drift`, caso 730) usa la línea de la sesión, así que
   lo propio sigue frenando ahí. La ausencia del rojo ajeno la muestra la sesión de Gemini nueva, en verde.
6. hecho: sesiones reales de los cuatro runners y una corrida real de `autobuild`, en bancos instalados.
7. hecho: con modelo: Gemini 0.63.0 con los dos juegos de instrucciones; Codex 0.169.0, Claude Code y Antigravity
   con las nuevas; Claude Code también en la corrida principal.
8. hecho: los bancos con el motor congelado de esta rama (`git archive` del commit) o el de `main`, sin `docs/`.
9. hecho: la línea `b`, con la `a` a medias, y la principal en la corrida.
10. hecho: los otros que dictan `check` sin la bandera son `flow` (`gemini/commands/cauce/flow.toml`), `onboard`
    (`automatization/shared/onboard.md`), `integration-promote` (su `SKILL.md`), el `Makefile` y el `ci.yml` del molde y
    su `README.md`. Ninguno es el cierre de una línea, y juzgar todo es lo correcto ahí.
    Y uno que no dicta pero corre en una línea: `ops done`, que llama a `check` sin la bandera al terminar (caso 738).
11. hecho: revisión independiente del código final (`fe359a42`, `e772a02a` y la prueba sin commitear) el 2026-12-15,
    por un subagente que no escribió el cambio: nada que impida entregar: las instrucciones nuevas
    coinciden con lo que hace `check --by-line`, y `flow` sigue pidiendo `check` sin la bandera (punto 10). La entrada
    de la lista de comandos de `template/AGENTS.md` sumó su aserción, roja en una copia si se le saca la frase.
12. hecho: sin comentarios nuevos en código; la prueba lleva uno que nombra el caso.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git, 2856 de 2856, exit 0.
14. hecho: este cierre recorre el fix propuesto del reabierto y su prueba.
15. hecho: dice lo que la medición no mostró, y lleva su línea `**Sin probar:**` arriba.
16. hecho: `resuelto` de nuevo con `resuelto-en: 0.126.0`, y la entrada del CHANGELOG de 0.126.0 nombra las
    instrucciones.
