---
caso: 670
titulo: el QA de autobuild no lee QA.md
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 670 — El QA de autobuild no lee QA.md

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: lo que `QA.md` pide para probar una entrega —el ambiente
por donde entra el usuario, comprobar que el cambio está desplegado, el tipo de evidencia, la salida entera— no le
llega al subagente que hace QA en `autobuild`, que es donde más QA se corre sin una persona al lado.

## Resumen

`PROTOCOL.md` manda probar «como dice `QA.md`» (fase 11). En `autobuild`, el subagente de QA no lo lee: su prompt no
lo nombra, el preámbulo le dice que no vuelva a leer `PROTOCOL.md`, y las reglas que se le pasan son sólo las de
`planning/rules/`.

## Reproducción

    grep -n "QA\.md" automatization/workflows/autobuild.js

## Síntoma

El comando no devuelve nada. El prompt de QA (`automatization/workflows/autobuild.js:2741-2754` en el `HEAD` de entonces) pide
ejercitar el comportamiento real y nada más; `SCOPE` (`:930`) dice «no vuelvas a leer … `PROTOCOL.md`»; y `governing`
sale de `effectiveRules` (`engine/core/ownership.js`), que lista sólo `planning/rules/`.

Además, al cerrar, el prompt que escribe la entrada reformula `qa` («done y qa no van textuales», `:2880`) y no dice
que conserve un `[supuesto: …]`, como sí lo dice para `decisions`: un tipo de evidencia marcado como supuesto en el
QA puede perderse al escribir la entrada.

## Causa raíz

El preámbulo ahorra contexto dándole al subagente el contrato ya resuelto (`SCOPE`, `autobuild.js:930`), y `QA.md`
quedó afuera de ese contrato: no es una regla de `planning/rules/` —lo único que lista `effectiveRules`,
`engine/core/ownership.js:224`— ni lo nombra el prompt de la fase. Tampoco el contrato del cargo, que el subagente sí
lee (`asRole`, `autobuild.js:1532`): `agents/roles/system/qa-engineer/SKILL.md` no nombra `QA.md`.

## Fix propuesto

Sin decidir. Tres salidas: nombrar `QA.md` en el prompt de QA, para que lo lea antes de probar —cuesta contexto en
cada QA—; pasarle sólo los pasos que aplican a un subagente; o nombrarlo en el contrato de `qa-engineer`, que vence su
veredicto y pide su eval en el mismo PR. En cualquiera de las tres, el prompt del cierre conserva el
`[supuesto: …]` de `qa`. Pide una prueba que mire el prompt armado, y una corrida de `autobuild` que lo muestre usado.

**Decidido el 2026-12-08:** la primera salida, acotada a los pasos que encajan en `autobuild`. El pedido de QA nombra
`QA.md` y pide, por título, los pasos del ambiente, los datos que se gastan, el tipo de evidencia, el camino real,
devolver lo tocado y el veredicto. «Comprobar que el cambio está ahí» mira un commit que en QA todavía no existe, y
lo que QA devuelve llega al cierre, de donde lo lleva una persona: QA no escribe en el WIP ni en el INBOX. Nombrarlo en el contrato de `qa-engineer` lo haría leer también fuera de `autobuild`, donde
`PROTOCOL.md` ya lo cita, y vencería su veredicto por algo que no cambia su conducta.

## Tradeoffs

- **Costo de contexto** en cada fase de QA, si se lo hace leer entero.
- **Cambia lo que hace un subagente**: se mide con una corrida real, que gasta modelo y se pregunta antes.

## Contexto de descubrimiento

La tercera revisión independiente de los casos 668 y 669 (2026-12-08), al buscar si `autobuild` aplicaba los pasos
nuevos de `QA.md`.

## Relacionados

- 668 y 669: los pasos de `QA.md` que no le llegan.

## Cierre

**Fix propuesto:** se hizo con la primera salida, acotada a los pasos que encajan, como dice «Decidido el 2026-12-08».

- El pedido de QA nombra `QA.md` y cita siete pasos **por título**.
- Excluye «Comprobar que el cambio está ahí», porque se prueba sobre el árbol que ya trae el cambio, y le prohíbe a QA
  escribir en el WIP y en el INBOX.
- Un criterio de la aceptación que no se cumple hace fallar el QA aunque ya fallara antes. Cualquier otra cosa que
  falle igual sin el cambio va en `evidence` como preexistente y no hace fallar el QA. Para saber qué fallaba antes
  se corre en una copia desechable, sin tocar donde está la entrega.
- El prompt del cierre conserva el tipo de evidencia de cada criterio, lo preexistente y cada `[supuesto: …]`.

Las otras dos salidas no se tomaron: el contrato de `qa-engineer` no cambia, así que no vence su veredicto.

**Tradeoffs:**

- **Costo de contexto:** QA lee un archivo de 47 líneas en cada corrida, también en el carril `lite`.
- **Corrida real:** tres corridas reales, cada una preguntada antes.

**Lo que el enunciado no preveía:**

- **Pasos por número.** Al principio los pasos se citaban por número. En una instancia sin `upgrade` (`QA.md` cambió
  de numeración en `af950bd3`), «2, 5, 6, 7 y 9» eran otros pasos, entre ellos el que manda lo preexistente al
  INBOX. Ahora se citan por título, y la prueba saca los títulos del pedido armado.
- **El tipo se perdía al escribir `done/`.** La segunda corrida mostró que sólo llegaba el tipo marcado como supuesto:
  el de un criterio sin supuesto se perdía, porque `qa` no va textual. De ahí salió la frase del cierre.
- **Lo preexistente de QA no llega al INBOX.** El recorrido lleva ahí lo que encuentra Review, la deuda de Build y las
  lecciones del cierre, pero nada de QA. Lo preexistente queda en el cierre, y el campo `bugs` del esquema `QA` no lo
  consume nadie; esa sobra no es de este caso.
- **La entrada de `done/` de la corrida 3 se contradice:** `decisions` dice que ninguna prueba comprueba que el valor
  salga del archivo, y `tests` cita la que lo hace. Viene de un supuesto de Build que quedó viejo y no de este cambio;
  queda anotado.
- **Al paso 5 le falta forma acá.** El paso pide escribir el tipo en el WIP antes de generar la evidencia. Acá va en
  `evidence`, que se devuelve al final, así que «elegido antes» no se puede comprobar desde afuera.
- **El paso del tipo y la prohibición del WIP se cruzan.** El paso pide escribir el tipo en el WIP, y el pedido
  prohíbe el WIP y lo manda a `evidence`. La prohibición es explícita y en la corrida 3 ganó; queda anotado.
- **La tabla de tipos no cubre todo.** No tiene fila para el valor que devuelve una función de una biblioteca, ni para
  una prueba del producto. En las corridas 2 y 3, QA marcó esos criterios como supuesto. Es contenido de `QA.md`, no
  de este caso.

**Qué se corrió:**

- **Línea de base** (`base670b.txt`, con su comando): las suites de `autobuild` que miran los pedidos, contra el
  `autobuild.js` de HEAD, 27 de 27, sin ninguna aserción sobre `QA.md`.
- **Rojo y verde:**
  - las dos pruebas finales, en rojo contra el `autobuild.js` de HEAD (`rojo670e.txt`), y después en verde;
  - `rojo670.txt`, `rojo670c.txt` y `rojo670d.txt` son de versiones anteriores de la prueba.
- **Mutaciones** en una copia sobre el texto final: 13, todas en rojo (`mut670h.txt` y `mut670g.txt`).
  - la guía fuera del pedido;
  - un título cambiado en el pedido, y otro en la lista;
  - un paso renombrado en `QA.md`;
  - sin la razón del paso que no aplica;
  - sin la prohibición del WIP y el INBOX;
  - sin «elegido antes de generarla»;
  - sin el supuesto;
  - sin la salida entera;
  - sin la cláusula de lo preexistente;
  - sin que un criterio incumplido haga fallar el QA;
  - sin la copia desechable;
  - sin el tipo y lo preexistente en el cierre.

  Las de `mut670b`, `mut670c` y `mut670e` son de versiones anteriores.
- **Prueba real 1** (sesión `26cda85e`, USD 10,49; `QA.md` viejo del banco, sin tabla; `real670-*.txt`): QA abrió
  `QA.md`, marcó el supuesto de que no había tabla, y `done/` lo conservó.
- **Prueba real 2** (sesión `45d99d63`, USD 9,13; `QA.md` actual; `real670b-*.txt`): QA tipó los tres criterios, pero
  a `done/` llegaron dos, los que tenían supuesto. Es el defecto que corrigió la frase del cierre.
- **Prueba real 3, sobre el código final** (sesión `eed136cd`, USD 9,56; `QA.md` actual; `real670c-*.txt`):
  - QA abrió `QA.md` entero, no tocó el WIP ni el INBOX, y dijo qué datos se gastaban y que el paso del commit no
    aplicaba;
  - en `qa:` de `done/` quedaron los tres tipos (`herramienta`, `herramienta` y `salida`), los dos supuestos tal cual,
    y la línea «Preexistentes: ninguno».
- **Dos revisiones independientes y un contraste.**
  - La primera revisión acotó «seguí sus pasos».
  - El contraste encontró el tipo perdido en `done/`, dos cláusulas que ninguna prueba miraba y un cierre que afirmaba
    de más.
  - La segunda revisión, sobre ese texto, encontró la cita por número, el porqué falso del INBOX y el paso 4 afuera.
  - El segundo contraste encontró la quita de lo preexistente sin declarar, citas viejas y los casos 668 y 669
    desactualizados.
  - La tercera revisión, sobre el diff final, encontró que «no hace fallar el QA» dejaba pasar un criterio
    incumplido, que «sin el cambio» no decía dónde se corría, y la razón falsa del paso 3 en el rol review. También
    vio que la prueba de títulos se rompía con otras «» en el pedido.
  - Se arregló todo.
- **`npm run ci`** con todo stageado (`ci-670e.log`).

**Sin probar:** tres cosas.

- **Lo preexistente en una corrida real:** que un fallo preexistente no haga fallar el QA, y que un criterio incumplido
  sí. Ninguna de las tres corridas tuvo uno, y lo cubre sólo la aserción del pedido.
- **El texto final en una corrida real.** Lo que cambió después de la prueba real 3 es eso mismo:
  - la cláusula de lo preexistente;
  - dónde se corre sin el cambio;
  - la razón del paso 3;
  - el paso 10.

  Repetir la corrida en este banco no lo ejerce, porque no tiene ningún fallo preexistente: compraría la misma
  medición (R20).
- **La rama de sólo documento**, que no cambió.

### Lista de cierre

1. hecho: `base670b.txt`, con su comando.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: `rojo670e.txt` con las dos pruebas finales en rojo contra HEAD; las dos en verde.
4. hecho: 13 mutaciones en rojo sobre el texto final (`mut670h.txt` y `mut670g.txt`); las que sobrevivieron antes
   sumaron aserciones.
5. hecho: quita una conducta. Antes, un fallo preexistente podía poner `passed=false` y frenar la corrida
   (`qa-failed`); ahora va en `evidence` como preexistente, que es lo que pide el paso «Separar lo que ya fallaba» de
   `QA.md`. La aserción del pedido se vio en rojo quitándola (R7 en `mut670e.txt`). No hay salida de antes y después
   en real porque ninguna corrida tuvo un preexistente, y queda en «Sin probar».
6. hecho: tres corridas reales de `/autobuild` en bancos, sin dobles.
7. hecho: el caso pedía una corrida de `autobuild` que lo muestre usado. La tercera lo muestra, y las tres se
   preguntaron antes.
8. hecho: «Qué se corrió» enumera los caminos. La prueba real 3 es anterior a los arreglos de la tercera revisión,
   que tocan sólo el camino de un fallo preexistente. Una cuarta corrida en el mismo banco no lo ejerce, y por eso va
   en «Sin probar» y no se repitió (R20). La persona decidió cerrarlo así el 2026-12-08.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: dependientes:
    - la fila `lite` de `PROTOCOL.md` no cambia;
    - `autobuild-claim.test.js` sigue afirmando «done y qa no van textuales»;
    - los casos 668 y 669 derivan a éste;
    - el conteo de `runners-contract.test.js` se mantuvo reescribiendo un comentario;
    - los casos 668 y 669 decían que `autobuild` no aplica `QA.md`: llevan una línea que dice que desde éste sí.
11. hecho: cuatro revisiones. La cuarta, sobre lo que cambió después de la tercera, no encontró nada que impida
    entregar; de lo opinable se tomó anclar la prueba al texto de la guía.
12. hecho: pasada de comentarios. Se quitó uno que repetía el pedido, el de `QA_GUIDE` dejó de nombrar una ruta, y el
    de `QA_STEPS` dice por qué van por título.
13. hecho: `npm run ci` con todo stageado, después de la última reescritura del caso (`ci-670e.log`).
14. hecho: «Cierre» recorre el fix, los tradeoffs y lo que el enunciado no preveía.
15. hecho: «Qué se corrió» y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares, y entrada en «Corregido» de 0.125.0.
