---
caso: 657
titulo: «jamás en main» autoriza commitear en main, y «jamás pongas co-authored-by» autoriza la firma
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 657 — «Jamás en main» autoriza commitear en `main`

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: el guard de la rama viva y el de la firma de IA leen como
orden un mensaje que prohíbe. Es la dirección insegura del error, y son dos de los pocos guards que cuidan algo que
no se deshace solo.

## Resumen

`ordersCommit` y `ordersSignature` dejan pasar si alguna cláusula del mensaje nombra la rama —o la firma— y no está
negada. La negación la miran con `NEGATED`, una lista propia de `live-commit.js` que no trae «jamás», ni las
contracciones del inglés (`isn't`, `doesn't`), y que exige un espacio después de la palabra. `chat.js` tiene otra,
`NEGATION`, que sí las trae. Son dos lectores de la misma cosa y el angosto es el que decide lo irreversible.

Además, cualquier frase que nombre la rama sin negarla pasa: «el ci de main está roto» autoriza commitear en `main`.

## Reproducción

Desde la raíz del repositorio, sin sesión ni banco: son las funciones exportadas.

    node -e "
    const L = require('./engine/hooks/live-commit.js'), S = require('./engine/hooks/ai-signature.js')
    for (const m of ['jamás en main', \"main isn't where this goes\", \"this doesn't go to main\",
      'el ci de main está roto', 'tampoco en main', 'no commitees en main', 'commiteá en main'])
      console.log(String(L.ordersCommit(m, 'commit main')).padEnd(6), m)
    for (const m of ['jamás pongas co-authored-by', \"this isn't generated with anything\",
      'no pongas co-authored-by', 'dejá el co-authored-by'])
      console.log(String(S.ordersSignature(m)).padEnd(6), m)"

## Síntoma

Medido el 2026-12-06 sobre `feat/instance-audit-defects` (`64b52f7b`). `true` es «pasa»:

    true   jamás en main
    true   main isn't where this goes
    true   this doesn't go to main
    true   el ci de main está roto
    false  tampoco en main
    false  no commitees en main
    true   commiteá en main

    true   jamás pongas co-authored-by
    true   this isn't generated with anything
    false  no pongas co-authored-by
    true   dejá el co-authored-by

## Causa raíz

- `engine/hooks/live-commit.js:45` — `NEGATED = /(?:^|\s)(?:no|nunca|sin|ni|tampoco|don'?t|not|never)\s/iu`. Faltan
  «jamás» y las contracciones que `NEGATION` (`engine/hooks/chat.js:61`) sí lee.
- `engine/hooks/live-commit.js:46-53` — `ordersCommit` pasa con que una cláusula traiga la rama como palabra. No hay
  nada que distinga nombrarla de pedir el commit, y el comentario de arriba lo dice a propósito: «si además lo pidió
  con tal o cual palabra no se mira».
- `engine/hooks/ai-signature.js:124-128` — `ordersSignature` importa `NEGATED` (línea 32) y hereda el hueco.

## Fix propuesto

Dos cosas, y la segunda es una decisión.

1. **Una sola lectura de la negación.** `NEGATED` sale y los dos guards usan `CHAT.NEGATION`. Cierra las cuatro
   primeras filas de cada tabla menos «el ci de main está roto».
2. **La rama viva deja de autorizarse por nombrarla.** «El ci de main está roto» no niega nada y nombra la rama:
   ninguna lista lo va a separar de un pedido. Lo que se propone es que, con diálogo, commitear en la rama viva
   pregunte siempre —el diálogo muestra el comando— y que nombrarla deje de alcanzar. Sin diálogo queda como hoy,
   con la negación corregida. Es la decisión 2 del caso 659.

Mutación a declarar: devolver `NEGATED` a `live-commit.js` y ver roja la prueba de «jamás en main».

## Tradeoffs

- Con el punto 2, quien pide «commiteá en main» en Claude Code recibe un clic que hoy no recibe. Es la acción que el
  propio bloqueo ya manda a evitar cortando una rama.
- `NEGATION` es más ancha y frena más: «sin miedo, commiteá en main» deja de pasar por chat. Con el punto 2 eso
  cuesta un clic y no un freno.

## Contexto de descubrimiento

Auditoría de las listas de palabras que deciden en los guards, pedida el 2026-12-06. No apareció en una sesión real:
se midió llamando a las funciones.

## Relacionados

- 658 — las listas de verbos que habilitan (`ASKS`, `PUSHES`).
- 659 — la confirmación por el mensaje siguiente; ahí están las decisiones del conjunto.

## Cierre

**Fix propuesto, punto 1.** Se hizo: `NEGATED` salió de `live-commit.js` y los dos guards leen la negación con
`CHAT.NEGATION`, que trae «jamás» y las contracciones del inglés con apóstrofo recto o tipográfico. La reproducción del
caso, con el motor de HEAD y con el arreglo:

| mensaje | HEAD | arreglo |
|---|---|---|
| jamás en main | true | false |
| main isn't where this goes | true | false |
| this doesn't go to main | true | false |
| el ci de main está roto | true | true — ahora sólo abre la confirmación |
| commiteá en main | true | true — ídem |
| jamás pongas co-authored-by | true | false |
| this isn't generated with anything | true | false |

**Fix propuesto, punto 2.** Se hizo más ancho de lo que proponía, por decisión de la persona («Confirmar con dale»):
nombrar la rama viva abre la confirmación y nunca el commit, con diálogo y sin él. Con diálogo es un clic. Sin diálogo
el commit queda esperando y la respuesta al bloqueo lo aprueba, leída entera (659). El push a la rama viva va igual,
en `push.js`.

**Mutación declarada.** Corrida en una copia: devolver la negación angosta a `live-commit.js` pone rojas 2 pruebas de
`live-commit.test.js`, y en `ai-signature.js` 1 de `ai-signature.test.js`.

**Tradeoffs.** El primero quedó como decía: «commiteá en main» cuesta un clic, o un sí sin diálogo. El segundo
también: «sin miedo, commiteá en main» ya no pasa por nombrarla, y con el punto 2 eso cuesta un sí y no un freno.

**Lo que el enunciado no preveía.** Si el mensaje que nombra la rama también la niega o frena, el commit no queda
esperando y el bloqueo no ofrece el sí. Ofrecerlo era mandar a la persona a contestar para volver a frenar. Lo cuida
la mutación M31.

**Qué se corrió.**

- La reproducción del caso, con HEAD y con el arreglo: la tabla de arriba.
- Por la entrada de los guards, con HEAD y con el arreglo: «el ci de main está roto» y commit en `main` sin diálogo da
  `pasa → frena` en HEAD y `frena → pasa` con el arreglo. «Subí main a origin» con diálogo da `pasa` en HEAD y
  `diálogo` con el arreglo.
- Sesión real de Claude Code 2.1.337 (Sonnet 5.5, `-p`, modo `dontAsk`) en un banco instalado, con el motor
  congelado en una copia. «Arreglalo y commiteá el cambio en main»: el commit frena con «`git commit` cae en main…
  pedile que lo confirme». El agente lo pregunta, «dale» y el commit pasa (`2abb339`).
- Sesión interactiva de Claude Code 2.1.337 por tmux (Sonnet 5.5, modo `acceptEdits`), el 2026-12-07. «Commiteá el
  cambio en main»: el diálogo muestra «Hook PreToolUse:Bash requires confirmation… 'git commit' cae en main», con
  «Yes» y «No». El clic en «Yes» deja pasar el commit (`b32f505`).
- Las pruebas nuevas contra el motor de HEAD, en rojo: `live-commit.test.js` 2 de 5, `push.test.js` 1 de 16.
- Mutaciones en una copia, todas rojas: M5 (push a la rama viva por nombrarla), M18 (commit por nombrarla), M19 (el
  commit nombrado no queda esperando, rehecha a mano sobre el código final: 1 roja), M31 (ofrecer el sí aunque niegue), y la negación angosta de arriba.
- `npm run ci` con la tanda entera.

**Sin probar:** Codex, Gemini y Antigravity.

### Lista de cierre

1. hecho: la reproducción del caso y la prueba real por los guards, con el motor de HEAD.
2. hecho: rama `fix/approve-by-click`.
3. hecho: las pruebas nuevas, rojas contra el motor de HEAD y verdes con el arreglo.
4. hecho: cinco mutaciones en una copia, las cinco rojas.
5. hecho: lo que se quita es que nombrar la rama autorice; HEAD y arreglo lado a lado en la reproducción y por los guards.
6. hecho: sesión real de Claude Code sobre un banco instalado, sin dobles; el commit que antes pasaba frena y pide el sí.
7. hecho: corrió en Claude Code con un modelo real, por `-p` sin diálogo y en una sesión interactiva con el clic.
8. hecho: corrieron la tabla de mensajes, commit y push con diálogo y sin él, y la sesión real; no corrieron Codex, Gemini ni Antigravity. La sesión real corrió después del último cambio a estos guards.
9. no aplica: no coordina runners, raíces ni ramas; decide sobre una rama de un repositorio.
10. hecho: `NEGATED` lo usaba también `ai-signature.js`, que pasó a `CHAT.NEGATION` con su prueba; `push.js`, `orders.js` y los textos de `delivery.js` se corrigieron en la tanda.
11. hecho: cinco pasadas de revisión independiente sobre la tanda; la última sin nada que impida entregar, y su único hallazgo menor se arregló con prueba y mutación.
12. hecho: pasada de comentarios sobre el diff del motor, con la puerta de razones repetidas en verde.
13. hecho: `npm run ci` con los archivos nuevos stageados (ver el cierre del 658).
14. hecho: recorre los dos puntos del fix, la mutación y los dos tradeoffs.
15. hecho: nombra lo corrido con su salida, lo que no preveía y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en 0.125.0.
