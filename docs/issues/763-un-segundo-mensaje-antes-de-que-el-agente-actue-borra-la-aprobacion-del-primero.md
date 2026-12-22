---
caso: 763
titulo: un segundo mensaje de la persona antes de que el agente actúe borra la aprobación que dio el primero
estado: resuelto
resuelto-en: 0.128.0
prioridad: media
version-detectada: 0.127.0
---

# 763 — Un segundo mensaje de la persona antes de que el agente actúe borra la aprobación que dio el primero

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **media**: pasa cada vez que la persona corrige o completa su «sí»
con otro mensaje antes de que el agente reintente. El paso vuelve a frenar y la persona tiene que contestar otra vez,
sin que nada le diga por qué su sí no sirvió.

## Resumen

Lo que un guard dejó esperando lo aprueba el mensaje siguiente de la persona, si no niega ni pregunta. Pero `record`
recalcula `approved` en cada mensaje humano **sólo** a partir de `previous.pending`, y en ese mismo mensaje vacía
`pending`. Si la persona manda dos mensajes seguidos —corrige una letra, agrega un detalle—, el primero aprueba y vacía
la lista; el segundo encuentra la lista vacía y deja `approved` en `[]`. El agente reintenta y el guard frena otra vez,
aunque los dos mensajes eran un sí.

## Reproducción

En una instancia con 0.127.0 instalada, con la API del motor sola:

```js
// repro.js — correr con TMPDIR apuntando a un directorio vacío
const CHAT = require('@ingeniomaps/cauce/engine/hooks/chat')
const item = 'push origin feat/x'
const say = (s, p, prompt) => CHAT.record({ session_id: s, prompt_id: p, prompt })
const stop = (s, p) => CHAT.hold({ session_id: s, prompt_id: p }, [item])
const left = (s, p) => CHAT.unauthorized({ session_id: s, prompt_id: p }, [item])

say('a', 'm1', 'subí la rama'); stop('a', 'm1')
say('a', 'm2', 'dale'); say('a', 'm3', 'dale, subila')
console.log('dos mensajes seguidos:', left('a', 'm3'))

say('c', 'm1', 'subí la rama'); stop('c', 'm1')
say('c', 'm2', 'dale')
console.log('control, un solo mensaje:', left('c', 'm2'))
```

## Síntoma

```
dos mensajes seguidos: [ 'push origin feat/x' ]
control, un solo mensaje: []
```

El registro de la sesión, leído después de cada mensaje:

```
tras el 1º  approved=1 pending=0 id=m2
tras el 2º  approved=0 pending=0 id=m3
```

## Causa raíz

`engine/hooks/chat.js` → `record` (0.127.0):

- `:161` — `answered` sale de `previous.pending`.
- `:166` — `const approved = human || !previous ? answered : previous.approved || []`: en un mensaje humano, lo aprobado
  es sólo lo que respondió **este** mensaje; lo que aprobó el anterior se descarta.
- `:186` — `const pending = human || !previous ? [] : previous.pending`: el primer mensaje vacía lo pendiente, así que
  el segundo no tiene nada que responder.

## Fix propuesto

Que un mensaje humano que no niega ni frena conserve lo que el anterior aprobó y todavía no se usó:

```js
const kept = human && previous && !refuses(text) && !HALT.test(text) && !flowCommand(text)
  ? (previous.approved || []).filter((item) => !mentions(text, item).denied)
  : []
const approved = human || !previous ? [...new Set([...answered, ...kept])] : previous.approved || []
```

Y que lo aprobado salga de `approved` cuando un guard lo deja pasar (hoy pasa a `granted` por `grant` y queda también
en `approved`), para que «conservar» no sea «para siempre».

## Tradeoffs

- La aprobación dura más que un mensaje: dura hasta que se usa o hasta que un mensaje la niega o frena. Es el alcance
  que la persona cree que dio. La regla del 527 —un «pará» se lleva todo— sigue valiendo, porque `HALT` corta `kept`.
- Un mensaje que cambia de tema («dale; ahora mirá otra cosa») ya no retira el sí. Hoy tampoco lo hace de forma
  confiable, porque el primer mensaje ya lo aprobó; el cambio sólo saca la pérdida del caso en que el segundo no dice
  nada en contra.
- No está medido cuántas veces pasa. Una instancia con hooks de `Stop` lentos lo ve más, porque la persona escribe
  mientras el turno anterior todavía cierra (ver el 764).

## Contexto de descubrimiento

Una instancia sidecar, probando un botón de despliegue. El guard frenó el disparo; la persona contestó con la orden
escrita, la corrigió cuatro segundos después en un segundo mensaje («Dispare…» → «Dispara…»), y el reintento frenó otra
vez. En el transcript de la sesión los dos mensajes tienen `promptId` distintos y el `PreToolUse` siguiente lleva el del
segundo, el mismo que guardó el registro: el id coincidía, y lo que faltaba era la aprobación.

El mismo día pasó de nuevo sin que la persona escribiera dos veces: contestó «si» a un bloqueo y el runner mandó
justo después su aviso de que el límite de uso se había renovado («Your claude.ai usage limit has reset. Continue the
task…»). El aviso llega por `UserPromptSubmit` como texto plano, sin etiqueta, así que `record` lo toma como mensaje
humano: el registro quedó con ese texto, `approved: []` y lo frenado otra vez en `pending`. Los avisos del runner que
no empiezan con `<` son otra forma del segundo mensaje.

## Relacionados

- 764 — el otro modo en que el mismo sí se perdió en esa sesión: el mensaje en cola queda con el id del turno anterior.
- 184 — confirmar dejó de exigir una palabra: cualquier mensaje que no niega ni pregunta aprueba.
- 527 — un mensaje que frena se lleva todo lo concedido.

## Cierre

Se construyó una versión más acotada que la del fix propuesto, por decisión de quien aprueba (2026-12-22): el sí vale
para su mensaje y para el siguiente, no hasta que se use.

Recorrido del caso:

- **Fix propuesto, conservar lo aprobado:** hecho en `record` (`engine/hooks/chat.js`), con otro alcance. Cada mensaje
  humano anota lo que él mismo aprobó (`answered`), y el siguiente lo arrastra (`carried`) si no niega, frena, pregunta
  ni lanza un recorrido. Negarlo por nombre ya niega el mensaje entero, así que no lleva un filtro aparte. Lo arrastrado no se vuelve a arrastrar: un mensaje y nada más. Un
  aviso que empieza con `<` no cuenta como el mensaje siguiente y pasa `answered` y `used` tal cual.
- **Fix propuesto, que lo aprobado salga cuando un guard lo deja pasar:** hecho como `used`. `why` marca usado lo que
  ese mensaje aprobó y pasa, por cualquier vía —orden, «dale» o concedido—, y `confirmed` lo marca cuando lo usa un
  subagente. Lo usado no se arrastra, y sale de lo que espera respuesta (`pending`). Sin esto, un sí a un push habría pasado dos veces: lo frenaba la prueba existente
  «publicar no se hereda al mensaje siguiente», y es lo que pide R10, que publicar se confirme cada vez.
- **Tradeoffs del caso:**
  - El sí dura más que un mensaje: acá dura uno más como mucho, y sólo sin usarse.
  - Un mensaje que cambia de tema sin negar —«dale» y después «ahora mirá otra cosa»— no retira el sí que no se usó. Es
    la contrapartida aceptada; con el motor anterior ese mismo mensaje lo retiraba.
  - No está medido cuántas veces pasa; el banco reproduce los dos modos reales del caso.
- **Lo que no se preveía:**
  - La versión que se aprobó primero arrastraba el sí aunque ya se hubiera usado. Diez pruebas existentes la frenaron
    —«publicar no se hereda», «vale para este turno»—, y de ahí salió `used`.
  - El bloqueo prometía «vale para este turno: en el mensaje siguiente vuelve a preguntarse». Ahora dice «vale para
    este turno, o para el del mensaje siguiente si todavía no se usó» (`engine/hooks/approval.js`).
  - Tres pruebas existentes cambiaron. En `chat.test.js`, el `id_ed25519` que aprueba un mensaje vale uno más. En
    `native-confirmation.test.js`, un mensaje por modo en vez de uno por llamada: no medía aprobaciones, y cada mensaje
    nuevo aprobaba lo que el anterior frenó. En `line-scope.test.js`, el texto nuevo del bloqueo.
  - La revisión encontró que lo que pasaba por orden no se marcaba usado, así que un «dale, subí feat/x a origin»
    habilitaba el mismo push en el mensaje siguiente. Arreglado y probado.
  - El contraste encontró que lo que pasaba por el arrastre seguía en `pending`. Con un mensaje en cola en el medio, el
    mensaje siguiente lo volvía a aprobar por la regla del 184, y salían dos pushes donde con 0.127.0 salía uno. Ahora
    lo que pasa sale de `pending`, y la prueba reproduce esa secuencia.
  - El contraste también encontró que el filtro por nombre de lo arrastrado no se podía alcanzar, y se sacó. Además,
    `authorized` ahora deja usado lo que pasa, aunque quien pregunta no lo deje pasar (`self-approval`, `live-commit`):
    eso le quita el arrastre al mensaje siguiente, que es la dirección barata. Se corrigió su comentario.
  - La revisión señaló una carrera: dos herramientas en paralelo escriben el registro, y una podía borrar el `used` de
    la otra. Se cierra en `save`, que relee y mezcla `used` antes de escribir. No tiene prueba, porque provocarla pide
    inyectar una llamada a mitad de otra, y la mutación que la saca sobrevive.

**Probado:**

- **Línea de base:** la reproducción del caso con el motor anterior da `[ 'push origin feat/x' ]` en los dos modos, y la
  prueba nueva del arrastre, en rojo.
- **Banco real**, con `guard-chat.sh` y `guard-shell.sh` instalados en un repo, los dos motores, en el orden en que los
  llama Claude Code:

  | escenario | 0.127.0 | final |
  |---|---|---|
  | dos mensajes antes del reintento | exit 2 | exit 0 |
  | aviso del runner en texto plano | exit 2 | exit 0 |
  | un solo mensaje (control) | exit 0 | exit 0 |
  | sí usado, mensaje siguiente | exit 2 | exit 2 |
  | push por orden, y mensaje siguiente | exit 0, exit 2 | exit 0, exit 2 |
  | sí en cola: turno viejo, el que contesta, mensaje siguiente | 2, 2, 0 | 2, 0, 2 |

- **Mutaciones**, en una copia hecha con `ops copy` que corría en verde, con respaldo y `diff`. Dan rojo once: sin
  arrastre; sin el filtro de usado; arrastrar aunque niegue; arrastre encadenado; un aviso que borra `used`; un aviso que
  borra `answered`; el subagente que no gasta; el guard que no gasta; y sólo el «dale» gasta. Sobrevive una, dicha
  arriba: sin mezclar `used`. La de no sacar de `pending` lo que pasa dio rojo en el árbol, con respaldo y `diff`, y no
  en una copia como pide R23.

**Sin probar:** la carrera entre dos herramientas en paralelo, por lo dicho arriba.

### Lista de cierre

1. hecho: línea de base: la reproducción y la prueba nueva en rojo con el motor anterior, y el banco con 0.127.0.
2. hecho: rama `fix/cases-759-762`, la de la tanda que todavía no salió, para que entre en 0.128.0.
3. hecho: la prueba nueva se vio en rojo antes del cambio; la del sí usado la ponen en rojo las mutaciones.
4. hecho: las mutaciones de arriba en una copia en verde, salvo una en el árbol, dicha en «Probado»; la que sobrevive,
   también dicha. Restauradas con `diff`.
5. hecho: quita que el segundo mensaje borre el sí. Las pruebas afirman su ausencia —pasa en el segundo mensaje— y la
   mutación que la devuelve da rojo. Lo que no tiene que cambiar —el sí usado, negado o frenado no pasa— también está.
6. hecho: banco real con los hooks instalados y los dos motores lado a lado.
7. no aplica: no depende de un modelo; el runner sólo llama a los hooks.
8. hecho: «Probado» enumera la base, el banco y las mutaciones; lo que no, en «Sin probar».
9. hecho: un subagente gasta el sí igual que la sesión principal (`line-scope.test.js`).
10. hecho: lo que dependía de que el sí muriera con su mensaje: el texto del bloqueo, corregido, y las tres pruebas
    que lo fijaban, revisadas una por una. Los demás lectores del registro pasan por `said`, `present` o
    `confirmed`; `grantedIn` lee `granted` y no cambia.
11. hecho: una revisión independiente, con dos hallazgos arreglados acá: la orden que no se gastaba y la carrera. El
    contraste encontró el doble push y un filtro que no se alcanzaba, también arreglados.
12. hecho: comentarios nuevos en `record`, `used`, `save` y en las pruebas. Dicen por qué un mensaje y no más, por qué
    se gasta y por qué se mezcla antes de escribir.
13. hecho: `npm run ci` con todo stageado y las variables del job.
14. hecho: este cierre recorre las dos partes del fix, los tres tradeoffs y lo que no se preveía.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y entrada en el CHANGELOG.
