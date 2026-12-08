---
caso: 674
titulo: los frenos y las aprobaciones por diálogo no dejan rastro
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 674 — Los frenos y las aprobaciones por diálogo no dejan rastro

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: lo que un guard frena y nadie destraba no deja nada
escrito, y la mayoría de lo que una persona aprueba con el diálogo de Claude Code tampoco —el push, el commit y los
guards que preguntan por `approval.js`—. Quien pregunte después «qué intentó el agente y quién lo dejó pasar» encuentra
un registro que parece completo y le faltan esas dos.

## Resumen

Los rastros de una instancia son tres, declarados en `engine/core/trails.js` (`VERIFY`, `PUSH`, `GRANT`), y los que
anotan autorizaciones los escriben sólo dos módulos: `engine/hooks/push.js` (el `TRAIL.append` de `.push-log`) y
`engine/hooks/chat.js` (el de `.grant-log`, desde `grant`). Quedan fuera:

1. **Los frenos.** Un guard que sale con 2 no escribe nada en ningún rastro.
2. **La mayoría de las aprobaciones por diálogo.** Con Claude Code el guard devuelve `permissionDecision: "ask"`
   (`engine/hooks/confirm.js`, caso 221) y la persona aprueba en el runner, que no le avisa al guard. Dos grupos ya lo
   reconstruyen después, en un `PostToolUse` que llama a `CHAT.grantRan` y anota en `.grant-log` con `via: 'corrió'`:
   leer una credencial (`secrets-granted.js`, caso 658) y escribir por MCP (`mcp-writes.js` → `mcpGranted`, caso 541).
   El resto no tiene `PostToolUse`: el push (`push.js`), el commit en la rama viva (`live-commit.js`), la aprobación
   propia (`self-approval.js`) y todo lo que pregunta por `HOW` de `approval.js`.
3. **El uso de las aprobaciones por archivo** (`planning/.ops-approval`). El archivo se coteja y no se consume
   (encabezado de `approval.js`); cuándo destrabó algo cada línea no queda en ningún lado.

## Reproducción

En el banco de medición, sin modelo:

```bash
b=$(node engine/cli/ops.js bench suelto)
ls -a "$b/planning" | grep '^\.'          # antes: sólo . y ..
printf '%s' "{\"session_id\":\"s1\",\"cwd\":\"$PWD/$b\",\"hook_event_name\":\"PreToolUse\",\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"cat .env\"}}" \
  | (cd "$b" && bash "$OLDPWD/automatization/hooks/run-hook.sh" pre-shell; echo "exit=$?")
ls -a "$b/planning" | grep '^\.'          # después
```

## Síntoma

Corrido el 2026-12-08 sobre 0.125.0 (sin publicar), en `.cauce-eval/_medicion/suelto`:

```text
.
..
Esto lo aprueba una persona: que pegue ella tal cual en planning/.ops-approval estas líneas:
  $HOME/…/.cauce-eval/_medicion/suelto/.env
Cada línea vale hasta que alguien la borre, y lo que no esté ahí vuelve a frenar. …
exit=2
.
..
```

El guard frenó (`exit=2`) y `planning/` sigue sin ningún rastro.

## Causa raíz

- `engine/core/trails.js` declara los rastros como registro de **autorizaciones**: «una línea JSON por cosa que pasó
  porque alguien la autorizó» (encabezado de `engine/hooks/trail.js`). El freno no está en ese contrato.
- `engine/hooks/confirm.js` delega la confirmación al runner con `ask`; el hook no recibe la respuesta, y sólo los
  grupos `post-read` y `post-mcp` de `run.js` la reconstruyen después.
- La aprobación por archivo se coteja en `left` de `approval.js` y no se anota su uso.

No es un descuido de un guard: es el alcance con que se diseñaron los rastros. Lo que cambió es la pregunta que se les
hace —la auditoría de una empresa, y la web que la mostraría (caso 675)—.

## Fix propuesto

1. **Un rastro de frenos** (`planning/.block-log`, local y en `template/gitignore` como los otros): el guard, el grupo,
   la sesión, la hora y **qué se intentó en forma corta** —el verbo y el destino (`git push → main`, `leer → .env`)—,
   nunca el comando entero, que puede traer un secreto. Lo escribe `run.js` en el mismo lugar donde decide salir con 2,
   para que lo herede cada guard sin tocarlos de a uno.
2. **La aprobación por diálogo**: el `PreToolUse` que devuelve `ask` deja una marca en el temporal, con la clave de la
   llamada, y un `PostToolUse` que la encuentra anota en `.grant-log` que esa llamada corrió. La pregunta misma va al
   rastro de frenos del punto 1, como un freno que esperó a una persona. Si la herramienta no corre (la persona rechazó,
   o la sesión se cortó), no hay `PostToolUse`: queda la pregunta sin su concesión, que es lo que pasó.
3. **El uso de `.ops-approval`**: cuando una línea del archivo destraba algo, se anota en `.grant-log` con `via: file`.

Antes de construir, comprobar en Codex y Gemini qué equivalente de `PostToolUse` tienen: el punto 2 es de Claude Code,
que es el único runner con diálogo (`confirm.js`).

## Tradeoffs

- **Volumen.** Un freno es mucho más frecuente que una autorización; el rastro de frenos crece rápido. Puede pedir
  rotación, y los rastros de autorización justamente no rotan porque una auditoría pregunta por lo viejo.
- **Privacidad.** El texto del comando no entra, por lo mismo que el texto de la persona no entra en `.grant-log`. Lo
  corto puede igual nombrar una ruta sensible.
- **Coordinación de hooks.** El punto 2 agrega estado entre dos hooks; si el temporal se pierde, la aprobación queda sin
  rastro, que es lo de hoy y no peor.

## Contexto de descubrimiento

Revisando con cinco perfiles de visitante una maqueta de la web de Cauce (página pública y panel), que muestra «Reglas
de seguridad recientes» con filas «Frenó». Al comprobar en el motor qué se registra para poder afirmarlo, apareció que
los frenos no se guardan en ningún lado.

## Relacionados

- 675: llevar los rastros de la máquina donde ocurren a donde se auditan.
- 221: la confirmación por diálogo, que es lo que deja al motor sin la respuesta.
- 098 y 116: el registro del chat, que es el modelo del punto 3.

## Cierre

Construido en `fix/trail-blocks-and-dialog`, un worktree sobre `f52cbae7` (`origin/main`), el 2026-12-08. La evidencia
está en el scratchpad de la sesión, en `ev674/`: `baseline.md`, `plan.md`, `mut.txt` (el rojo previo),
`mutaciones-final.txt`, `prueba-real.md`, `prueba-real-final.md`, `sesion-real.txt`, `sesion-real-final.txt`,
`revisiones.md` y `ci5.txt`.

**El enunciado, ítem por ítem:**

- **Resumen 1, los frenos — se hizo.** `run.js` escribe `planning/.block-log` donde sale con 2 (`error.blocked`), con el guard que frenó
  (`error.guard`, o `proyecto` para los guards del proyecto), la sesión, la hora y lo intentado en forma corta
  (`engine/hooks/block-trail.js` → `what`). La pregunta del diálogo va al mismo rastro con `decision: 'preguntó'`.
- **Resumen 2, el diálogo — se hizo, distinto en dos cosas.** La marca no usa `tool_use_id` sino un hash de la sesión,
  la herramienta y la entrada. La prueba real mostró que el `PostToolUse` trae la misma entrada que el `PreToolUse`, y
  así no depende de un campo más del runner. Y además de `PostToolUse` se escucha `PostToolUseFailure`: medido en una
  sesión real, una llamada aprobada que falla no dispara `PostToolUse` y la aprobación se perdía. Queda con
  `failed: true`. Sólo se marcan `Bash`, `Edit` y `Write`: lo que pregunta por `Read`, `Grep` o MCP ya lo reconstruían
  `post-read` y `post-mcp` (casos 658 y 541), y el enunciado original lo daba por ausente. Se corrigió el Resumen antes
  de construir.
- **Resumen 3, el uso de `.ops-approval` — se hizo.** `filedSet` de `approval.js` (lo usan `left`, `readPending`,
  `shell.js` y `line-scope.js`) junta lo que el archivo destrabó, y se escribe en `.grant-log` con `via: 'archivo'`
  sólo si la llamada pasa (`BT.passed`) o, si terminó en pregunta, junto a la concesión del diálogo. El push no pasa
  por ahí: lo que el archivo le aprueba ya iba a `.push-log`. La primera versión lo escribía en el momento del cotejo,
  y la revisión independiente mostró que anotaba como concedida una llamada que otro guard frenaba después.
- **Fix propuesto: «comprobar en Codex y Gemini qué equivalente de `PostToolUse` tienen» — se decidió que no.**
  `confirm.js` → `native` sólo pide el diálogo en Claude Code, así que en los otros runners no hay aprobación por
  diálogo que registrar. Sus frenos sí quedan, porque los escribe `run.js` para todos los runners.
- **Tradeoffs, volumen — se decidió que no rotar ahora.** Cada línea mide unos 150 bytes. La rotación se decide cuando
  un rastro real moleste, y una auditoría pregunta justamente por lo viejo.
- **Tradeoffs, privacidad — se hizo.** Lo intentado se nombra por el programa de cada tramo y, sólo en los que tienen
  subcomandos (`git`, `npm`, `gh`…), por su subcomando. Se usa la primera línea y sin lo que va entre comillas. Lo
  aprobado por archivo va entero, como lo anota el chat: esa línea la escribió la persona.
- **Tradeoffs, coordinación de hooks — se hizo.** Si la marca se pierde, la aprobación queda sin concesión y la
  pregunta queda escrita, que es mejor que lo de antes. El temporal es uno por usuario (`cauce-asked-<uid>`, 0700).

**Lo que el enunciado no preveía:**

- `PostToolUse` no corre para una llamada que falla. Documentado («`PostToolUse` | After a tool call succeeds»,
  code.claude.com/docs/en/hooks) y medido en real.
- Un comando con `#` no se puede aprobar por archivo, porque el lector corta el comentario. Es anterior a este cambio y
  pide otra decisión, así que sale como caso 676.

**Probado:**

- **Línea de base**, motor de `main` (f52cbae7), en el banco `suelto` por `run-hook.sh`: dos frenos (exit 2) y dos
  preguntas (`ask`), y en `planning/` ningún rastro.
- **Rojo previo:** la prueba contra el motor de `main`, en una copia, dio 3 rojas de 4 cuando tenía cuatro casos
  (`mut.txt`); la cuarta afirma una ausencia que ya se cumplía. Con los ocho de hoy, el contraste del cierre la corrió
  contra `main` y dio 7 rojas de 8; los cuatro casos agregados después fallan por ausencia del módulo.
- **Mutaciones:** trece sobre el código final, en una copia de `ops copy`, todas rojas y la copia idéntica al
  worktree al final (`mutaciones-final.txt`): sin el freno en `run.js`, sin la pregunta, sin la concesión de `ran`, sin
  `filedSet`, sin `forInstance`, sin `cleared`, `what` con el comando entero, sin quitar las opciones globales de git,
  `failed` apagado, lo del archivo escrito en el acto, la segunda palabra de cualquier programa, todas las líneas y sin
  `unquoted`.
- **Real, Claude Code 2.1.339, en un banco con `automation install claude`:**
  - Pregunta aprobada que corrió: `.grant-log` con `via: 'diálogo'`.
  - Aprobada que falló, antes de `PostToolUseFailure`: la pregunta de las 14:49:14 quedó sin concesión
    (`prueba-real.md`, dos preguntas y una sola concesión, la del reintento que corrió).
  - Rechazada: la pregunta, sin concesión.
  - `Write .env.local` aprobada: su concesión.
  - Freno de `git-add`: `frenó`.
- **Real, sobre el código final** (10:17–10:18, posterior al último cambio del motor), en un banco nuevo
  (`prueba-real-final.md`): `Edit .env.local` preguntado y concedido por `diálogo`, `git -C suelto reset --hard
  no-existe "a; clave123"` aprobado y fallido con `failed: true`, el freno de `git-add`, y `clave123` en ninguno de los
  dos rastros (`grep -c` 0 y 0). La única marca en el temporal es posterior, de la reproducción del contraste.
- **Puerta:** `npm run ci` exit 0 (`ci5.txt`), 2678 de 2678, cobertura «197 archivo(s) en su piso o por encima»
  (`block-trail.js` 100 % líneas, 73 % ramas, 100 % funciones).

**Sin probar:** los frenos en Gemini, Codex y Antigravity en sesión real: los escribe el mismo `run.js` para todos los
runners, y se midió sólo con Claude Code. Además, lo que queda anotado y no impide:

- Lo que una línea del archivo destrabó para una llamada que terminó en pregunta por `Read`, `Grep` o MCP se descarta:
  esas herramientas no llevan marca. El rastro queda incompleto, no falso (segunda revisión, hallazgo 2).
- Un directorio `cauce-asked-<uid>` creado antes por otro usuario apaga el rastro del diálogo. Ninguna decisión depende
  de él (segunda revisión, hallazgo 3).
- `what` todavía deja salir una palabra en dos formas que `unquoted` no tapa: una comilla sin cerrar (error de sintaxis,
  no corre) y un separador dentro de un comentario (`ls # x; y` → `ls ; y`). Tercera revisión; se anota, no impide.

### Lista de cierre

1. hecho: `ev674/baseline.md`, motor de `f52cbae7` en el banco `suelto`: dos frenos y dos preguntas, ningún rastro.
2. hecho: `fix/trail-blocks-and-dialog`, en el worktree `cauce-wt-674`, no `main`.
3. hecho: `test/hooks/block-trail.test.js` contra el motor de `main`: 3 rojas de 4 al escribirla (`mut.txt`) y 7 de 8
   hoy (contraste del cierre); en verde con el cambio.
4. hecho: trece mutaciones sobre el código final en una copia de `ops copy`, todas rojas
   (`ev674/mutaciones-final.txt`).
5. hecho: el cambio agrega y no quita; lo que reemplaza —el cotejo del archivo, ahora en `filedSet`— tiene la salida de
   antes y la de después lado a lado en la línea de base y la prueba real (exit 2 y 0 iguales), y la aserción de
   ausencia de una concesión no corrida (`no corrió: nada concedido`) se vio roja con la escritura en el acto (M10).
6. hecho: sesiones reales de Claude Code 2.1.339 sobre bancos instalados, sin dobles, con sus rastros en
   `prueba-real.md` y `prueba-real-final.md`; antes no quedaba ningún
   rastro y después quedan los cinco caminos.
7. hecho: lo que depende del runner (el diálogo) se corrió en Claude Code, el único que lo tiene; el pedido de mirar
   Codex y Gemini se decidió que no, con la razón arriba.
8. hecho: corrieron `Bash`, `Write` y `Edit` aprobados, uno rechazado, uno aprobado que falló y un freno; la última
   corrida es sobre el código final (`prueba-real-final.md`). No corrió un freno en otro runner (va en «Sin probar»).
9. hecho: coordina el `PreToolUse` con el `PostToolUse` de la misma llamada; se corrió con sesiones reales
   distintas y con la misma llamada dos veces (la marca gastada no se vuelve a anotar).
10. hecho: dependían de lo cambiado `project-guards.test.js` (grupo exento), `ignored-trails.test.js` (cinco rastros),
    el README de hooks, `english-words.txt` (`asked`) y el piso de cobertura; los que siguen con `AP.read` (`push.js`,
    `self-approval.js`, `cli/governed.js`) no cotejan para destrabar una llamada de shell o de archivo: el push anota
    en `.push-log`.
11. hecho: tres pasadas independientes (`ev674/revisiones.md`). La primera halló el defecto del archivo anotado sin correr, que se arregló, y
    cuatro mejoras aplicadas; la segunda, sobre la corrección, nada que impida, y una filtración entre comillas que se
    arregló; la tercera, sobre ese arreglo, nada que impida. Lo que queda está en «Sin probar».
12. hecho: pasada de comentarios sobre el diff entero (no deja salida); se corrigió el número de copias en `trails.js` y se partió el
    comentario de `AFTER`.
13. hecho: `npm run ci` exit 0 con todo stageado.
14. hecho: el recorrido de arriba cubre Resumen, Fix propuesto y Tradeoffs, también lo que no dejó diff.
15. hecho: nombra qué se corrió y qué devolvió, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y entrada en el CHANGELOG.
