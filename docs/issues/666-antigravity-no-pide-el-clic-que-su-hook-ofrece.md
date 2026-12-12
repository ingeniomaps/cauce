---
caso: 666
titulo: en Antigravity un bloqueo no pide el clic que su hook ofrece, y la persona confirma escribiendo
estado: descartado
prioridad: media
version-detectada: 0.125.0
---

# 666 — Antigravity no pide el clic que su hook ofrece

**⚪ descartado** · detectado en 0.125.0 · prioridad **media**: es la mitad que el 659 dejó para medir. Con el 658, lo
irreversible se confirma con un clic donde hay diálogo, y Antigravity queda del lado de escribir aunque su hook pueda
pedir el diálogo.

## Resumen

Desde el 658, una credencial, una prueba borrada, una migración destructiva o un destructivo del shell no pasan por
nombrarlos: en Claude Code los confirma la persona con un clic (`permissionDecision: "ask"`), y en los demás runners
con su respuesta al bloqueo. El puente de Antigravity responde sólo `allow` o `deny`, así que ahí la persona tiene que
contestar con un mensaje.

La documentación de Antigravity describe `decision: "force_ask"`: «Always prompts you for approval, ignoring cached
permissions» (`antigravity.google/docs/hooks`, leída el 2026-12-06 por un extractor y no abierta en la página).

## Reproducción

    grep -n "decision:" automatization/runners/antigravity/hook.js

## Síntoma

Medido el 2026-12-06 en el árbol de `fix/approve-by-click`: el puente devuelve `deny` (`hook.js:158`), `continue` o
`stop` (`:163`, `:268`) y `allow` (`:255`, `:270`, `:272`). Ninguna rama devuelve `force_ask`, y `CF.native`
(`engine/hooks/confirm.js`) sólo reconoce el diálogo de Claude Code.

## Causa raíz

- `automatization/runners/antigravity/hook.js` → la respuesta del puente: un bloqueo es siempre `deny`.
- `engine/hooks/confirm.js` → `native`: exige el `permission_mode` y el `prompt_id` de Claude Code.

## Fix propuesto

1. **Medir antes de construir**, en `agy` real: que `force_ask` abra el diálogo, que la aprobación deje correr la
   herramienta, y qué llega después para conceder lo que corrió (el `secrets-granted` del 658 corre sólo en Claude
   Code). Si no se puede medir, el caso se cierra con eso dicho.
2. Si funciona, el puente traduce el pedido de diálogo de los guards (`error.ask`) a `force_ask`, y `CF.native`
   reconoce la sesión de Antigravity.

## Tradeoffs

- Un `force_ask` que el runner ignore en silencio dejaría pasar lo frenado: la medición del punto 1 es la que lo
  descarta, y sin ella no se construye.
- Cuesta una sesión real de `agy`.

## Contexto de descubrimiento

Punto 3 del «Fix propuesto» del 659, que la tanda del 658 al 661 no construyó: pedía medir antes, y no entraba en la
misma revisión.

## Relacionados

- 658, 659 — la confirmación con un clic y la decisión de los runners sin diálogo.

## Cierre

Se decidió que no, por la condición que el propio caso puso: `force_ask` no confirma en todos los modos de Antigravity,
y en uno de ellos deja pasar lo frenado sin que nadie lo vea. El puente sigue respondiendo `deny`, y lo irreversible se
confirma con la respuesta al bloqueo.

Esa razón no era cierta: el puente no registraba la respuesta, así que en Antigravity no destrababa nada. Lo arregla
el caso 706, desde 0.126.0. `deny` sigue siendo lo correcto.

**Fix propuesto, punto 1: medido.** Sonda en `agy` real, primero 1.5.20 y después 1.5.25 (se actualizó durante la
medición). Un plugin en un workspace desechable con un hook en `PreToolUse` y `PostToolUse` para `run_command`: guarda
cada payload y devuelve `force_ask`, `ask` o `deny` según una marca en el comando. Cada decisión se repitió pasando el
payload real por el hook. Lo que depende del modo es `toolPermission`. Esta máquina lo tiene en `always-proceed`
global, y los otros dos modos se midieron con `--settings`, que no guarda nada.

| `toolPermission` | sesión | `force_ask` | `deny` |
|---|---|---|---|
| `always-proceed` | `-p` | corre sin preguntar; `ask` también | frena: «tool call denied by pre-tool hook» |
| `always-proceed` | interactiva | corre sin diálogo, también con `touch`, que no está en la lista de permitidos | — |
| `request-review` | interactiva | diálogo con «Reason: Cauce sonda: force666» y el comando | — |
| `request-review` y `strict` | `-p` | se niega solo, sin correr, y la corrida termina en 0 con un aviso de agy | frena, con el mismo mensaje |

El log de agy dice por qué corre en el primer modo: «Always-proceed: auto-approving tool confirmation "Bash"». En la
sesión interactiva con diálogo:

- «No, cancel» deja el comando sin correr («User declined the tool call») y no llega ningún `PostToolUse`.
- «Yes» lo corre, y llega `PostToolUse` con el mismo `toolCall.id`: eso alcanzaría para conceder lo que corrió.
- Aprobar «siempre en esta conversación» no evita la pregunta siguiente: `force_ask` volvió a abrir el diálogo.

**Punto 2: se decidió que no.** El payload de `PreToolUse` no dice en qué modo corre la sesión. Trae
`conversationId`, `cwd`, `lastUserInput`, `modelName`, `toolCall`, `transcriptPath`, `workspacePaths` y poco más, y
el entorno del hook trae sólo `ANTIGRAVITY_CONVERSATION_ID`. El modo sale de la configuración global, de la del
proyecto, de `--settings` o de `--dangerously-skip-permissions` (que la documentación muestra como
`permission_mode: always-proceed`). Las dos últimas no se ven desde el hook salvo leyendo la línea de comandos del
proceso padre, y una lectura equivocada ahí abre todos los guards. Traducir `error.ask` a `force_ask` cambia un `deny`
que vale en todos los modos por un pedido que en uno de ellos es un `allow`. `CF.native` no cambia.

**Tradeoffs.** El primero era la condición, y la medición lo confirmó: el `force_ask` se ignora en silencio en
`always-proceed`. El segundo, el costo de una sesión real: fueron nueve corridas de `agy -p`, de uno a tres comandos
cada una, y dos sesiones interactivas.

**Lo que el enunciado no preveía.**

- La documentación (`antigravity.google/docs/hooks`, leída el 2026-12-07) dice de `force_ask`: «Always prompts you for
  approval, ignoring cached permissions». En `always-proceed` no lo hace.
- La de headless (`antigravity.google/docs/cli/headless`) dice que lo que no puede pedir se «soft-denied». En `-p`
  con `request-review`, eso corta la corrida entera, no sólo la herramienta.
- `deny` frenó en `-p` en los tres modos, y es la que el puente ya usa. En una sesión interactiva no se midió: la
  documentación lo da como «Hard blocks execution immediately».

**Qué se corrió.**

- Nueve corridas de `agy -p`. En `always-proceed`, `force_ask` y `ask` corrieron y `deny` frenó; una más corrió un
  `echo` sin marca para registrar el entorno del hook. En `request-review` y en `strict`, `force_ask` se negó solo y
  `deny` frenó.
- Dos sesiones interactivas en tmux: en `always-proceed` sin diálogo, con `echo` y con `touch`; en `request-review`
  con diálogo, un rechazo, una aprobación con permiso de conversación y una segunda pregunta que se aprobó.
- Por cada payload guardado, el hook a mano: devolvió la decisión esperada.
- `npm run ci`.

El rastro: los payloads y los archivos creados están en la carpeta de la sonda, y `approved=false` / `approved=true`
de cada confirmación, en el log de agy. El texto de los diálogos («Reason: …», «User declined the tool call») y el
código de salida 0 de `-p` se leyeron de la pantalla y de la terminal de esta sesión, sin archivo.

**Sin probar:** `deny` en una sesión interactiva; `--dangerously-skip-permissions`, que el clasificador de esta máquina frena; la documentación lo da como
`always-proceed`, el modo medido.

### Lista de cierre

1. hecho: la reproducción del caso —ninguna rama del puente devuelve `force_ask`— sigue igual; la línea de base es la conducta medida de `deny` en `always-proceed`.
2. hecho: rama `fix/approve-by-click`.
3. no aplica: no cambia código.
4. no aplica: no hay código propio que mutar; la sonda es la medición.
5. no aplica: no quita ni reemplaza nada.
6. hecho: `agy` real, interactivo y `-p`, con el payload real por el hook, sin dobles.
7. hecho: lo que depende del runner se corrió en el runner, en tres modos de permisos.
8. hecho: corrieron `-p` en tres modos e interactivo en dos; no corrieron `deny` interactivo ni `--dangerously-skip-permissions` (Sin probar).
9. hecho: dos modos de sesión y tres de permisos, que es lo que la respuesta cambia.
10. hecho: `CF.native` y el puente quedan como están; el 659 mandó acá su punto 3, que queda cerrado con esto.
11. no aplica: no hay código que revisar; la decisión cita sus mediciones.
12. no aplica: no agrega comentarios.
13. hecho: `npm run ci` con el caso y el CHANGELOG stageados.
14. hecho: recorre los dos puntos del fix y los dos tradeoffs.
15. hecho: nombra lo corrido, lo que no preveía y lleva `**Sin probar:**`.
16. hecho: `descartado` en el frontmatter y el encabezado; entrada en «Cambiado» de 0.125.0.
