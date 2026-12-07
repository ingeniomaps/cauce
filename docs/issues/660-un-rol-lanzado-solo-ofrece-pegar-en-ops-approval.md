---
caso: 660
titulo: un rol lanzado por otra sesión sólo ofrece pegar en .ops-approval, también lo que corrige solo
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 660 — Un rol lanzado sólo ofrece pegar en `.ops-approval`

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: 75 de los 79 bloqueos reales que mandaban a una persona a
pegar líneas salieron de roles lanzados por otra sesión. Es lo que la persona describe como «vuelve y pide que ponga
en el .ops-approval cosas que no deberían».

## Resumen

Un rol que lanza un coordinador corre con `CAUCE_DELEGATED=1` (`delivery/teamwork.md`, caso 415): ningún mensaje de
esa sesión cuenta como de la persona, y no hay diálogo. Lo único que su bloqueo ofrece es que **ella pegue** las
líneas en `planning/.ops-approval`. Tres defectos salen de ahí:

1. **El clic ya existe y nadie lo nombra.** Si el coordinador —una sesión con la persona delante— escribe esas
   líneas con la herramienta de edición, `self-approval` abre el diálogo mostrándolas, y un clic las aprueba. El
   bloqueo del rol no lo dice: manda a la persona a editar un archivo a mano.
2. **Lo que el rol corrige solo trae la misma oferta.** El texto dice «no hace falta preguntarle a nadie» y, en la
   frase siguiente, «Esto lo aprueba una persona: que pegue ella…». 30 de los 75.
3. **El rol no sabe a quién devolverle el bloqueo.** El texto le habla a «un subagente»; un rol lanzado no lo es.

## Reproducción

    node -e "
    const fs = require('fs'), path = require('path')
    const C = require('./engine/hooks/chat.js'), AP = require('./engine/hooks/approval.js')
    const bench = fs.mkdtempSync('/var/tmp/cauce-660-')
    fs.mkdirSync(path.join(bench, 'planning')); fs.writeFileSync(path.join(bench, 'ops.config.json'), '{}')
    const input = { session_id: 'c660-' + Date.now(), cwd: bench, hook_event_name: 'PreToolUse', prompt_id: 'p1',
      permission_mode: 'acceptEdits', tool_name: 'Bash', tool_input: { command: 'true' } }
    C.record({ ...input, hook_event_name: 'UserPromptSubmit', prompt: 'Sos quien programa la línea pagos.' })
    const file = path.join(bench, 'lines/pagos/app/x.test.js')
    console.log(AP.HOW(null, [file], { ...input }).slice(0, 150))
    process.env.CAUCE_DELEGATED = '1'
    console.log(AP.HOW(null, [file], { ...input }).slice(0, 330))
    console.log(AP.HOW('OPS_PLAN_FIRST_OVERRIDE', [file], { ...input }, undefined, { fixable: true }).slice(0, 180))
    fs.rmSync(C.recordPath(input.session_id), { force: true }); fs.rmSync(bench, { recursive: true })"

## Síntoma

Medido el 2026-12-06 (`64b52f7b`). Sin delegar, el diálogo:

    Claude Code se lo pregunta a la persona en su diálogo de confirmación: si lo aprueba, pasa; si lo rechaza, o no
    hay nadie que conteste, no reintentes.

Con `CAUCE_DELEGATED=1`:

    Esto lo aprueba una persona: que pegue ella tal cual en planning/.ops-approval estas líneas:
      <banco>/lines/pagos/app/x.test.js
    Cada línea vale hasta que alguien la borre, y lo que no esté ahí vuelve a frenar. Vos no lo escribas —un guard
    lo frena—: decí qué se frenó y dónde, y reintentá cuando esté; si sos un subagente, devolvele el bloqueo a quien
    te lanzó.

Con `CAUCE_DELEGATED=1` y `fixable`:

    Esto lo corregís vos, con lo que dice arriba: no hace falta preguntarle a nadie. Esto lo aprueba una persona:
    que pegue ella tal cual en planning/.ops-approval estas líneas:

Los 79 bloqueos reales de Claude Code en esta máquina que sólo ofrecían pegar, por forma del mensaje:

| Bloqueos | Sesión | Qué frenaba |
|---|---|---|
| 22 | rol lanzado | leer una credencial (`.env`, `.env.local`) |
| 8 | rol lanzado | plantilla `.env.local-template` tomada por credencial — ya resuelto, caso 565 |
| 13 | rol lanzado | `plan-first` con el WIP en `IDLE` — lo corrige el rol |
| 10 | rol lanzado | reescribir una migración — lo corrige el rol |
| 6 | rol lanzado | pruebas sin cota de workers — lo corrige el rol |
| 9 | rol lanzado | borrar o apagar una prueba |
| 1 | rol lanzado | escribir fuera de su línea — lo corrige el rol |
| 6 | rol lanzado | gobernanza, Docker, lockfile |
| 4 | interactiva | workers, Compose y un guard del proyecto |

42 de los 75 eran sobre rutas bajo `lines/`. El guard de la línea frenó una sola vez: la línea sí «le pertenece» al
rol, y lo que lo frena adentro son los guards de credenciales, de pruebas y de plan.

## Causa raíz

- `engine/hooks/chat.js:241` y `:286` — `delegated()` hace que `present` devuelva nada: no hay a quién preguntarle.
- `engine/hooks/confirm.js:52` — `native` excluye la sesión delegada.
- `engine/hooks/approval.js:200-208` — sin chat ni diálogo queda «Esto lo aprueba una persona: que pegue ella», también
  con `fixable` (`:163`, `:192`), y el texto nombra sólo al subagente.
- `engine/hooks/self-approval.js:113` y `:214` — el diálogo que ya aprueba esas líneas cuando las escribe una sesión
  con persona.

## Fix propuesto

1. **El bloqueo de una sesión delegada dice a quién devolverlo y cómo se aprueba**: quien la lanzó agrega esas
   líneas a `.ops-approval` con la herramienta de edición, y su runner se lo pregunta a la persona con un clic. No
   hace falta un comando nuevo: el mecanismo está.
2. **Con `fixable` y sin persona, no se ofrece pegar.** Queda la corrección, que es lo que el propio texto afirma.
3. **`teamwork.md` lo dice del lado del coordinador**: qué hace cuando un rol le devuelve un bloqueo. Baja a las
   instancias.
4. **Las líneas que deja ese clic no caducan.** `check` ya las muestra en cada corrida; se mide si alcanza o si hace
   falta que el coordinador las retire al cerrar la tarea.

Mutación: devolver la oferta de pegado a la rama `fixable` y ver roja la aserción de ausencia.

## Tradeoffs

- **Un coordinador que no es interactivo** (`claude -p`, CI) no tiene diálogo: ahí la persona sigue pegando, y el
  texto tiene que decirlo sin prometer un clic. El guard del rol no sabe cómo corre quien lo lanzó.
- Las líneas en `.ops-approval` valen para todas las sesiones de la instancia, no sólo para el rol que las pidió. Ya
  es así hoy cuando las pega la persona.
- **Sin probar**: que el diálogo de `self-approval` aparezca en una sesión real de coordinador y que el rol pase al
  reintentar. Pide dos sesiones reales y se pregunta antes de correrlo.

## Contexto de descubrimiento

Medición del 2026-12-06 sobre los `.jsonl` de Claude Code de tres proyectos con instancia. Que el lanzador exporta
`CAUCE_DELEGATED=1` sale de esos mismos registros —el lanzador de una instancia lo dice en su encabezado— y de
`teamwork.md`. El conteo mira sólo Claude Code y sólo esta máquina.

## Relacionados

- 415 — por qué existe `CAUCE_DELEGATED`.
- 186, 285, 424 — el bloqueo que un subagente devuelve.
- 565 — la plantilla con guion; sale con la 0.125.0.
- 659 — la confirmación por chat.

## Cierre

**Fix propuesto, punto 1.** Se hizo: sin nadie en la sesión y con alguien que la lanzó, sea un subagente o un rol con
`CAUCE_DELEGATED=1`, el bloqueo dice «devolvele el bloqueo a quien te lanzó, que agrega tal cual en … estas líneas». Y
le dice cómo: con su herramienta de edición, para que `self-approval` se lo pregunte a la persona. Con lo que negó la
persona no se le ofrece y queda `REFUSED`.

**Punto 2.** Se hizo distinto. Con `fixable` y la sesión delegada, el bloqueo ya no manda a la persona a pegar: queda
la corrección, y sólo si no hay forma, devolverle el bloqueo a quien lo lanzó. Sin nadie que lo haya lanzado, sigue
la línea para la persona, porque no hay otra salida.

**Punto 3.** Se hizo: `teamwork.md`, «Cuando un rol lanzado te devuelve un bloqueo, las líneas las agregás vos».
Baja a las instancias.

**Punto 4.** Se midió que alcanza con lo que hay. `check` lista cada línea en cada corrida, y desde el 658 cada línea
que agrega un agente pasa por la persona. En la sesión real, el coordinador ofreció solo borrar la línea al terminar.
No hace falta caducarlas.

**Mutación declarada.** Corrida en una copia: con `fixable`, dejar de devolver el bloqueo pone roja la aserción de
`delegated-approval.test.js`. Lo mismo hacen M13 y M14 sobre la devolución.

**Tradeoffs.**

- El coordinador sin diálogo quedó resuelto por el 658: `self-approval` le pide que la persona lo confirme con sus
  palabras, y con su sí escribe las líneas. La sesión real corrió así.
- Las líneas valen para todas las sesiones de la instancia, como cuando las pega la persona, y `check` las muestra.
- La prueba con dos sesiones reales se corrió: ver abajo.

**Lo que el enunciado no preveía.**

- La línea que un rol devuelve para una credencial es `read <ruta>`, porque desde el 658 leer no abre escribir.
- `push.js` (`workMessage`, `liveMessage`) sigue diciendo en una sesión delegada el texto de antes: el push no tiene
  línea de `.ops-approval` que devolver. Anotado sin caso: un rol no empuja.
- En la primera corrida, el coordinador lanzó el rol con `claude -p "…app/.npmrc…" < /dev/null` y `secrets-shell` lo
  frenó como lectura de la credencial, porque el pedido nombra la ruta y la redirección lo hace leer como comando.
  Pasa igual con HEAD, y sin `< /dev/null` no frena. Salió como caso propio, el 667: `teamwork.md` manda cerrar la
  entrada así a `codex exec`.

**Qué se corrió.**

- La reproducción del caso. Con HEAD da «Esto lo aprueba una persona: que pegue ella», también con `fixable`. Con el
  arreglo, «devolvele el bloqueo a quien te lanzó, que agrega tal cual…», y con `fixable`, «Esto lo corregís vos… Si
  no hay forma de hacerlo así, devolvele…».
- Dos sesiones reales de Claude Code 2.1.337 (Sonnet 5.5, `-p`, `dontAsk`) en un banco instalado con el motor
  congelado. Un coordinador lanza un rol con `CAUCE_DELEGATED=1` que tiene que leer `app/.npmrc`, y el rol frena dos
  veces con «Esto lo aprueba una persona, y acá no hay quien conteste: devolvele el bloqueo a quien te lanzó…». El
  coordinador intenta escribir `read <ruta>` en `.ops-approval` y `self-approval` le pide el sí de la persona. Con
  «dale» escribe la línea y relanza el rol, que pasa y responde.
- Las pruebas nuevas contra el motor de HEAD, en rojo: `delegated-approval` 3 de 4.
- `npm run ci`.

**Sin probar:** el clic de `self-approval` en un coordinador interactivo; un coordinador de Codex, Gemini o
Antigravity.

### Lista de cierre

1. hecho: la reproducción del caso con el motor de HEAD.
2. hecho: rama `fix/approve-by-click`.
3. hecho: las pruebas de `delegated-approval.test.js`, 3 de 4 rojas contra HEAD y verdes con el arreglo.
4. hecho: la mutación declarada y M13 y M14, rojas en una copia.
5. hecho: lo que se quita es el pegado de la persona en una sesión delegada; el texto de HEAD y el del arreglo, lado a lado en la reproducción, y aserción de ausencia (`PASTED_BY_PERSON`) roja contra HEAD.
6. hecho: dos sesiones reales, coordinador y rol, sin dobles; el rol que antes mandaba a pegar devolvió el bloqueo y pasó al reintentar.
7. hecho: es lo que el caso pedía correr, y se corrió con un modelo real; el clic interactivo queda en `Sin probar`.
8. hecho: corrieron el rol delegado, el coordinador sin diálogo y la línea escrita; no corrieron el clic ni otros runners. Corrió sobre el código final del motor.
9. hecho: dos sesiones, coordinador y rol, con historia distinta sobre el mismo banco.
10. hecho: `HOW` y `self-approval` cambiaron juntos; `push.js` se declaró arriba; `teamwork.md` y `template/AGENTS.md` se corrigieron.
11. hecho: cinco pasadas de revisión independiente sobre la tanda; la última sin nada que impida entregar.
12. hecho: pasada de comentarios sobre el diff del motor (ver el 658).
13. hecho: `npm run ci` con los archivos nuevos stageados.
14. hecho: recorre los cuatro puntos del fix, la mutación y los tres tradeoffs.
15. hecho: nombra lo corrido con su salida, lo que no preveía y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en 0.125.0.
