---
caso: 764
titulo: un mensaje que la persona escribe mientras el turno anterior cierra queda registrado con el id de ese turno, y su «sí» no vale
estado: resuelto
resuelto-en: 0.128.0
prioridad: media
version-detectada: 0.127.0
---

# 764 — Un mensaje que entra por la cola queda registrado con el id del turno anterior, y su «sí» no vale

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **media**: la persona contesta el bloqueo con un sí, el registro lo
anota como aprobado, y el reintento frena igual. Lo dispara el runner, pero lo vuelve un freno la comparación de ids del
motor, y la ventana crece con cada hook de `Stop` lento que tenga la instancia.

## Resumen

Claude Code encola el mensaje que la persona manda mientras el turno anterior todavía no terminó, incluido el rato en
que corren sus hooks de `Stop`. Ese mensaje llega a `UserPromptSubmit` con el `prompt_id` del turno anterior, pero las
llamadas que hace el agente al contestarlo llevan un `prompt_id` nuevo. `said` exige que coincidan y, si no, ignora el
mensaje entero: la aprobación que `record` acaba de anotar no la lee nadie.

## Reproducción

La parte del motor, con su API sola, en una instancia con 0.127.0 (`TMPDIR` en un directorio vacío):

```js
const CHAT = require('@ingeniomaps/cauce/engine/hooks/chat')
const item = 'push origin feat/x'
const say = (s, p, prompt) => CHAT.record({ session_id: s, prompt_id: p, prompt })
const stop = (s, p) => CHAT.hold({ session_id: s, prompt_id: p }, [item])
const left = (s, p) => CHAT.unauthorized({ session_id: s, prompt_id: p }, [item])

// El «dale» entra por la cola: el hook de mensaje lo recibe con el id del turno que frenó (m1),
// y el agente reintenta en el turno nuevo (m2).
say('b', 'm1', 'subí la rama'); stop('b', 'm1')
say('b', 'm1', 'dale')
console.log('id nuevo en la llamada:', left('b', 'm2'))
console.log('id viejo en la llamada:', left('b', 'm1'))
```

La parte del runner se ve en el transcript de la sesión (Claude Code 2.1.351): el mensaje queda entre un `enqueue` y un
`dequeue`, y el registro de `$TMPDIR/cauce-chat/<sesión>.json` guarda su texto con el id del mensaje anterior.

## Síntoma

```
id nuevo en la llamada: [ 'push origin feat/x' ]
id viejo en la llamada: []
```

En la sesión real, en este orden:

```
13:39:13  el agente termina su respuesta (pide el sí); corren los hooks de Stop
13:39:19  queue-operation enqueue  content: "si"
13:39:30  hooks de Stop terminan (uno se cortó por tiempo a los 15 s)
13:39:30  queue-operation dequeue
13:39:30  user  promptId: <nuevo>  "si"
13:39:32  PreToolUse del reintento, bajo promptId <nuevo>  → frena
registro: { "id": "<anterior>", "text": "si", "approved": ["<el ítem frenado>"] }   ← el id del turno anterior
```

## Causa raíz

- El runner: el `UserPromptSubmit` de un mensaje en cola trae el `prompt_id` del turno en curso, no el que después
  llevan las llamadas de ese mensaje. Medido una vez en esta sesión, no en la documentación: la que cita el 098 sólo
  dice que los dos eventos comparten `prompt_id`.
- El motor: `engine/hooks/chat.js` → `said` (0.127.0), `:220`:
  `if (current && saved.id && current !== saved.id) return null`. Viene del 098, para que una orden valga sólo en
  su turno, y es correcta para eso; acá descarta el mensaje de la persona que sí es el de este turno.

## Fix propuesto

Distinguir «otro turno, más viejo» de «un id que el registro no vio nunca». `record` sabe cuándo pasó lo primero: un
mensaje humano nuevo que llega con el mismo id que el registro anterior.

```js
// record: el mismo id con otro texto humano es un mensaje en cola
const stale = human && previous && previous.id && previous.id === idOf(input) ? previous.id : ''
… { id: stale ? '' : idOf(input), stale, … }

// said: sin id propio, vale para cualquier llamada menos la del turno viejo
if (current && saved.id && current !== saved.id) return null
if (current && !saved.id && saved.stale && current === saved.stale) return null
```

El primer `PreToolUse` del turno nuevo podría además fijar su id en el registro, para que el mensaje vuelva a quedar
atado a un solo turno.

## Tradeoffs

- Mientras el registro no tiene id propio, una llamada de cualquier turno que no sea el viejo lo lee como suyo. En la
  práctica es el turno siguiente, que es el del mensaje; fijar el id en el primer `PreToolUse` cierra el resto.
- Depende de una conducta del runner medida una vez. Si Claude Code cambia y manda el id nuevo, `stale` no se activa
  nunca y todo queda como hoy.
- No mide los otros runners: Codex manda `turn_id` y Gemini no manda id. Ahí no hay comparación que falle.

## Contexto de descubrimiento

Una instancia sidecar con varios hooks de `Stop`, uno de los cuales corta por tiempo a los 15 s. La persona contestó
«si» a un bloqueo mientras esos hooks corrían, y el reintento frenó con la aprobación anotada en el registro. En las
últimas 30 sesiones de esa instancia hubo 156 mensajes en cola, en 26 sesiones: no es un borde raro.

## Relacionados

- 763 — el otro modo en que se perdió el mismo sí, dos mensajes seguidos.
- 098 — de dónde sale el registro del chat y por qué se ata por `prompt_id`.
- 166 — un turno despertado por una tarea de fondo: el otro mensaje que no escribe la persona y pasa por el mismo hook.

## Cierre

Se hizo el fix propuesto, con la segunda parte que el caso dejaba como opcional: el primer turno que lee el mensaje se
lo queda.

Recorrido del caso:

- **Fix propuesto, `record`:** hecho. Un mensaje humano con otro texto que llega con el id que el registro ya tenía, o
  con el `stale` de uno anterior en cola, es un mensaje en cola: se anota con `id: ''` y `stale: <ese id>`. El mismo
  texto con el mismo id no cuenta, porque es el mismo mensaje anotado dos veces.
- **Fix propuesto, `said`:** hecho. Una llamada con el id `stale` no lo lee como suyo.
- **Fix propuesto, fijar el id en el primer `PreToolUse`:** hecho en `said`. La revisión mostró que, sin esto, un
  mensaje en cola seguía valiendo para cualquier turno posterior que no pasara por `record`. Antes, en cambio, caducaba
  solo por id.
- **Tradeoffs del caso:**
  - Mientras el registro no tiene id, la primera llamada de cualquier turno que no sea el viejo lo toma. En la práctica
    es el turno del mensaje, y desde ahí queda atado a ése.
  - Depende de una conducta de Claude Code medida una vez. Si el runner pasa a mandar el id nuevo, `stale` no se activa
    y todo queda como antes.
  - Gemini no manda id, y ahí no cambia nada. Codex manda `turn_id`: si un mensaje en cola lo repitiera, se tomaría
    como cola igual que en Claude Code, lo que sería correcto; no está medido.
- **Lo que no se preveía:** con 0.127.0, una orden que entraba por la cola valía para el turno viejo. Ahora vale para el
  turno que la contesta. Como Claude Code entrega el mensaje en cola cuando el turno viejo ya cerró, no hay una llamada
  de ese turno que la necesite.

**Probado:**

- **Línea de base:** la reproducción del caso con el motor anterior da `[ 'push origin feat/x' ]` con el id nuevo, y la
  prueba nueva de la cola, en rojo.
- **Banco real**, el mismo del 763:

  | escenario | 0.127.0 | final |
  |---|---|---|
  | «dale» en cola, reintento en el turno nuevo | exit 2 | exit 0 |
  | orden en cola, llamada del turno viejo | exit 0 | exit 2 |
  | orden en cola, turno que la contesta | exit 2 | exit 0 |
  | orden en cola, turno posterior sin mensaje | exit 2 | exit 2 |

- **Mutaciones**, en la misma copia que las del 763, las cinco en rojo: sin detectar la cola; `said` que lee el turno
  viejo; el mismo texto tomado como cola; dos mensajes seguidos en la cola; y sin fijar el id.

- **La conducta del runner, repetida en Claude Code 2.1.357** (2026-12-23), en un banco en `/var/tmp` con hooks que sólo
  anotan su entrada y un `Stop` de 15 s, por `tmux`. El segundo mensaje se mandó mientras corría el `Stop`: la
  transcripción lo muestra entre un `enqueue` y un `dequeue`, con un `promptId` nuevo; su `UserPromptSubmit` llegó con
  el `prompt_id` del turno anterior, y el `PreToolUse` siguiente, con el nuevo. Es la misma conducta que en 2.1.351.

**Sin probar:** que la conducta siga igual en versiones posteriores a 2.1.357; la prueba fija cómo responde el motor a
esa conducta, no la conducta. Lo reabre un mensaje en cola cuyo sí no valga, o uno que valga para el turno viejo.

### Lista de cierre

1. hecho: línea de base: la reproducción y la prueba nueva en rojo con el motor anterior, y el banco con 0.127.0.
2. hecho: rama `fix/cases-759-762`, junto con el 763, que toca el mismo registro.
3. hecho: la prueba nueva se vio en rojo antes del cambio, y está en verde.
4. hecho: cinco mutaciones en una copia en verde, las cinco en rojo. Restauradas con `diff`.
5. hecho: quita que el turno nuevo descarte el mensaje. La prueba afirma que pasa bajo el id nuevo, y la mutación que
   lo devuelve da rojo. El turno viejo y uno posterior frenan, y también está en la prueba.
6. hecho: banco real con los hooks instalados y los dos motores lado a lado.
7. no aplica: no depende de un modelo; depende de una conducta del runner, dicha en «Sin probar».
8. hecho: «Probado» enumera la base, el banco y las mutaciones.
9. hecho: Gemini no cambia: no manda id (`idOf` da vacío), así que nada se toma como cola. Codex manda `turn_id`, y que
   un mensaje en cola no lo repita es hipótesis, sin medir.
10. hecho: lo que dependía de que el id atara el mensaje a un turno —`said` y la regla del 098— se revisó: lo sigue
    atando, ahora al turno que lo contesta.
11. hecho: la revisión de la tanda encontró que el registro sin id valía para turnos posteriores; arreglado fijando
    el id. El contraste encontró que la cola, junto con el arrastre del 763, daba dos pushes; arreglado en el 763.
12. hecho: comentarios nuevos en `record` y en `said`. Dicen por qué el id llega viejo y por qué se fija.
13. hecho: `npm run ci` con todo stageado y las variables del job.
14. hecho: este cierre recorre las tres partes del fix, los tres tradeoffs y lo que no se preveía.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y entrada en el CHANGELOG.
