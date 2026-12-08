---
caso: 659
titulo: la confirmación por el mensaje siguiente lee un sí como un no, y obliga a escribir lo que ya se dijo
estado: descartado
prioridad: alta
version-detectada: 0.125.0
---

# 659 — La confirmación por el mensaje siguiente lee un sí como un no

**⚪ descartado** · detectado en 0.125.0 · prioridad **alta**: es el pedido de quien usa Cauce a diario —«si ya digo y me
frena de nuevo no tiene sentido»; «una pregunta de sí o no es más factible que volverlo a poner a escribir»—. Pide
decisiones de producto, que están al final.

## Resumen

Donde no hay diálogo, un bloqueo deja lo frenado **pendiente** y el mensaje siguiente de la persona lo aprueba, salvo
que niegue, frene o pregunte. Esa salvedad se lee con `NEGATION`, `HALT` y un signo de pregunta sobre el mensaje
entero, así que «sí, sin problema» o «dale, no te preocupes» no aprueban nada: el guard vuelve a frenar y la persona
tiene que escribir lo mismo otra vez.

Con diálogo de Claude Code esto no pasa: el guard pide el clic y no interpreta palabras. Pero todos los textos de
bloqueo siguen hablando de confirmar «con sus palabras», y todo el registro de pendiente y aprobado sigue corriendo.

## Reproducción

    node -e "
    const C = require('./engine/hooks/chat.js')
    for (const m of ['sí, sin problema', 'dale, no te preocupes', 'ni lo dudes', 'espera un segundo y dale', 'ok?',
      'sí', 'dale', 'hacelo', 'no'])
      console.log(String(C.refuses(m)).padEnd(6), m)"

## Síntoma

Medido el 2026-12-06 (`64b52f7b`). `true` es «la respuesta al bloqueo no aprueba»:

    true   sí, sin problema
    true   dale, no te preocupes
    true   ni lo dudes
    true   espera un segundo y dale
    true   ok?
    false  sí
    false  dale
    false  hacelo
    true   no

En los registros de Claude Code de esta máquina —tres proyectos con instancia, 79 bloqueos reales que ofrecían una
salida a la persona— el texto «no tomó su respuesta como un sí» no aparece ninguna vez. **No se reprodujo en una
sesión real**: ahí casi todo va por diálogo o por archivo. Lo que la persona describe puede venir en parte del
clasificador de permisos de Claude Code, que no es de Cauce; eso queda como hipótesis.

En los rastros de concesiones de cinco instancias, 16 de 290 entradas pasaron por esta vía.

## Causa raíz

- `engine/hooks/chat.js:168-175` — `refusal`: `HALT`, `NEGATION` o `?` en cualquier parte del mensaje.
- `engine/hooks/chat.js:193` — `answered`: lo pendiente se aprueba sólo si `!refuses(text)`.
- `engine/hooks/chat.js:449` — `hold`, que anota lo pendiente; `approval.js:149` lo llama cuando no hay diálogo.
- `engine/hooks/approval.js:137-225` — `HOW`: el texto que pide confirmar con palabras, `misread`, `REFUSED` (`:112`)
  y `KEEP` (`:237`).
- `engine/hooks/confirm.js:39` — `ANSWERED`: `bypassPermissions` y `plan` quedan fuera del diálogo, así que una
  sesión interactiva de Claude Code en esos modos vuelve a esta vía.

## Fix propuesto

**La aprobación de una persona entra por el diálogo del runner, y nunca por volver a escribir.**

1. En un runner con diálogo, el guard no anota pendientes ni lee el mensaje siguiente: salen `hold`, `pending`,
   `approved`, `unconfirmed` y `misread` de ese camino, y los textos de `HOW`, `KEEP`, `REFUSED` y `UNASKED` dejan de
   ofrecer la confirmación por palabras.
2. R10 (`template/planning/rules/system/commits.md`) nombra «ese sí en el chat» y se actualiza. Baja a todas las
   instancias en su próximo `upgrade`.
3. Antigravity documenta un diálogo que el hook puede pedir (`decision: "force_ask"`), así que entra al camino del
   clic una vez medido. Codex y Gemini no lo tienen.

Aserción de ausencia: en una sesión con diálogo, después de un bloqueo el registro del chat no trae `pending`.

### Decisiones de la persona

1. **Runners sin diálogo** (Codex, Gemini, Claude en `bypassPermissions` o `plan`). Recomendado: queda la respuesta
   por chat con una sola regla —el mensaje siguiente aprueba salvo que su **primera cláusula** niegue o frene—, que es
   lo que `hold` ya hace para anotar (`chat.js:449`). Cierra las cinco filas `true` de arriba menos «ni lo dudes» y
   «espera un segundo y dale». Alternativa: `.ops-approval` como única salida.
2. **Rama viva**: clic siempre, aunque se haya pedido con todas las letras. Recomendado (caso 657).
3. **Credenciales**: clic siempre, y queda concedido para la sesión. Recomendado (caso 658, por el 109).
4. **El acote por tarea** sale: caso 661.

## Tradeoffs

- **Se pierde revocar por palabras en el guard.** «Pará» o «no leas más el .env» hoy quitan lo concedido
  (`chat.js:200-201`). Se propone conservar eso: revocar es la dirección segura y no le pide nada a nadie.
- **Revierte el 184, el 186, el 188, el 191 y el 221 en parte**: todos afinaron qué mensaje confirma. Sus
  reproducciones se corren antes y después.
- Un subagente hoy reintenta con lo que la persona confirmó por chat (`confirmed`, caso 186). Con diálogo eso deja de
  existir, y lo reemplaza el camino del 660.

## Contexto de descubrimiento

Auditoría del 2026-12-06 y lo que la persona contó de su uso. Lo documentado de los otros runners, leído ese día y
sin comprobar localmente:

- Codex: `permissionDecision: "ask"` figura como «parsed but not supported yet» (`learn.chatgpt.com/docs/hooks`).
- Gemini CLI: `decision` admite «"allow" or "deny" (alias "block")» (`geminicli.com/docs/hooks/reference/`, del
  2026-04-10).
- Antigravity: `force_ask`, «Always prompts you for approval, ignoring cached permissions»
  (`antigravity.google/docs/hooks`).

Las tres citas llegaron por un extractor: se abren en la página antes de construir sobre ellas.

## Relacionados

- 184, 186, 188, 191, 221, 285, 370, 415, 416 — la historia de esta vía.
- 657, 658, 660, 661 — el resto de la tanda.

## Cierre

Se decidió que no en lo que el caso señalaba como defecto: la respuesta al bloqueo se sigue leyendo entera. Las
decisiones que traía se tomaron y se construyeron en los casos de la tanda.

**El defecto del Resumen.** Se decidió que no, con un dato. «Sí, sin problema» y «dale, no te preocupes» no aprueban
porque la lectura mira el mensaje entero. La alternativa que el caso recomendaba, la primera cláusula, aprueba en
cambio «sí, pero no ahora», «dale, mejor no» y «ok, ¿y el log?». Por los guards, con el arreglo de la tanda,
«dale, y no te olvides del log», «dale, mejor no» y «ok?» dan `frena → frena`, igual que en HEAD. La persona eligió
«Entera»: un sí que no se entiende cuesta repetirlo, y un no leído como sí no se deshace. El aviso del 631 ya le dice
al agente que la persona contestó y que no se leyó como sí.

**Fix propuesto, punto 1.** Ya estaba en HEAD. Con diálogo, el guard pide el clic y no deja nada esperando. Se agregó
la aserción de ausencia que pedía: en `secrets-granted.test.js`, tras el bloqueo con diálogo el registro no trae
`pending`.

**Punto 2.** Se decidió que no: R10 dice «ese sí en el chat», y eso sigue siendo cierto sin diálogo.

**Punto 3.** Le tocaba a otro: caso 666, Antigravity y `force_ask`.

**Decisiones.**

1. Sin diálogo: la respuesta al bloqueo, leída entera (arriba).
2. Rama viva: confirmar siempre, con clic o con «dale». Construido en el 657.
3. Credenciales: confirmar siempre y conceder la sesión. Construido en el 658, que además separa leer de escribir.
4. El acote por tarea sale: construido en el 661.

**Tradeoffs.**

- Revocar por palabras se conservó: «pará» y la negación siguen quitando lo concedido, también `read <ruta>`.
- Los cambios del 184, 186, 188, 191 y 221 no se revierten, porque la lectura de la respuesta no cambió. Sus
  pruebas siguen en verde en la suite.
- La confirmación por chat de un subagente sigue (186). La prueba nueva «un subagente que reintenta una escritura
  confirmada pasa» la ejerce.

**Lo que el enunciado no preveía.** El texto de los bloqueos sí cambió: sin diálogo, lo irreversible ya no ofrece
«nombrarlo en el chat», sólo la respuesta. Eso es de los casos 657 y 658.

**Qué se corrió.** Las tres respuestas, por los guards, con HEAD y con la tanda: `frena → frena` en los dos. Las
pruebas de `confirmation-misread.test.js` (631) y la prueba de ausencia de `pending`. `npm run ci`.

**Sin probar:** nada que este caso decida; Antigravity va con el 666.

### Lista de cierre

1. hecho: las tres respuestas por los guards con el motor de HEAD.
2. hecho: rama `fix/approve-by-click`.
3. no aplica: no cambia código; la aserción de ausencia de `pending` describe la conducta de HEAD, y pasa con él.
4. no aplica: no hay código propio que mutar; M2, que vuelve a la primera cláusula, se corrió y pone rojas 3 pruebas.
5. no aplica: no quita ni reemplaza nada.
6. hecho: las tres respuestas por la entrada real de los guards, sin dobles.
7. no aplica: la decisión no depende del modelo; lo que corre con modelo está en los cierres del 657 y del 658.
8. hecho: corrieron las tres respuestas con diálogo y sin él; no corrió Antigravity, que es el 666.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: lo que dependía de la decisión —657, 658, 661 y 666— está construido o abierto.
11. hecho: la revisión independiente de la tanda cubrió la lectura entera de la respuesta.
12. no aplica: este caso no agrega comentarios.
13. hecho: `npm run ci` con los archivos nuevos stageados.
14. hecho: recorre el defecto, los tres puntos del fix, las cuatro decisiones y los tres tradeoffs.
15. hecho: nombra lo corrido, lo que no preveía y lleva `**Sin probar:**`.
16. hecho: `descartado` en los dos lugares; nota en 0.125.0.
