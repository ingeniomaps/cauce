---
caso: 653
titulo: review manda a corregir lo que la entrega no escribió
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 653 — Review manda a corregir lo que la entrega no escribió

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido. Un revisor que frena por deuda anterior convierte cada tarea en una limpieza y gasta vueltas de corrección en lo que la tarea no tocó.

## Resumen

El pedido de Review separa lo que impide entregar (`blocking`) de lo opinable, pero no de quién es el hallazgo. Un
defecto que ya estaba antes de la entrega, marcado bloqueante, va a corrección como si la entrega lo hubiera escrito.

## Reproducción

Con el arnés del recorrido (`test/support/autobuild-harness.js`, `runFlow`), leyendo los pedidos que arma:

    node -e "const { runFlow } = require('./test/support/autobuild-harness'); runFlow().then((run) => {
      const of = (label) => run.prompts.find((one) => one.key.endsWith('|' + label))
      console.log('plan:', Object.keys(of('plan').schema.properties).join(','))
      console.log('critique:', of('critique').prompt.match(/Atacá este plan[^.]*\\./)[0])
      console.log('review pide callers, preExisting, comprobar la corrección:', ['callers', 'preExisting',
        'cada nombre, campo o valor'].map((word) => of('review').prompt.includes(word)).join(', ')) })"

Y el destino del hallazgo, con `runFlow({ [KEY.review]: … })` y una revisión `con-condiciones` cuyo único hallazgo es
un bloqueante comprobado sobre un módulo vecino: `asked` trae `Review|review-fix`.

## Síntoma

    review pide callers, preExisting, comprobar la corrección: false, false, false

Y la corrida con ese hallazgo pide `Review|review-fix` y termina en `review-failed`.

## Causa raíz

`automatization/workflows/autobuild.js`, `blockers`: filtra por `blocking`, `decision` y `verified`, y nada dice el
origen. El criterio existe para los cierres de casos de este repositorio (AGENTS.md, punto 11) y no baja al recorrido.

## Fix propuesto

Campo `preExisting` en el hallazgo de `REVIEWED`, obligatorio: `true` si ya estaba antes de la entrega y la entrega no
lo empeoró. Un bloqueante así no manda a corregir ni cuenta en la re-revisión: va al INBOX marcado `[ya estaba]`, antes
que lo demás para que el tope no lo corte. Sobre
una superficie crítica sigue mandando a corregir. Sin declarar, corrige, que es el lado que frena.

## Tradeoffs

- **Depende de que quien revisa diga la verdad sobre el origen**: no se cruza contra `git blame`. Un defecto de la
  entrega marcado como heredado sale al INBOX en vez de corregirse; por eso lo no declarado corrige.
- **Lo heredado desplaza a lo demás en el tope del INBOX**: con tres o más heredados, una sospecha sin comprobar
  de la entrega queda sólo en el conteo de `done/`.
- **El hecho de revisión no dice por qué** una `con-condiciones` siguió sin corregir: lo heredado se ve en el INBOX.
- **Una superficie crítica declarada recién en la re-revisión** deja el heredado de la primera pasada en los dos
  destinos. Borde raro, anotado.
- **`bloqueado` sigue parando**, también si todo lo que nombra ya estaba: ese veredicto es de quien revisa.
- **Es una quita**: una corrección que antes ocurría deja de ocurrir. La prueba mira que el mismo hallazgo, escrito
  por la entrega, sigue corrigiéndose.

## Contexto de descubrimiento

Auditoría de una instancia sidecar que escribió su propio recorrido: su revisión de tarea devuelve sólo lo que la entrega escribió o empeoró.

## Relacionados

- 206, 343, 484: los otros campos que deciden si un hallazgo manda a corregir.

## Cierre

**Fix propuesto.** Se hizo: `preExisting` obligatorio en el hallazgo; `inherited` y `fixes` lo sacan de lo que manda a
corregir y de lo que cuenta en la re-revisión; va al INBOX marcado y primero. Sobre una superficie crítica y sin
declarar, corrige.

**Tradeoffs.** Los seis quedan como están escritos; tres los sumó la revisión.

**Lo que el enunciado no preveía.** Un heredado se perdía cuando había más anotados que el tope del INBOX: lo halló la
revisión y por eso va primero.

**Qué se corrió.**

- La sonda del arnés antes y después: el mismo guion pasa de pedir `Review|review-fix` y terminar en `review-failed` a
  terminar, con `[ya estaba]` en lo anotado.
- Una corrida real de `/autobuild` en un banco sidecar instalado, con el motor de esta versión congelado y una tarea
  de carril completo que cambia lo que devuelve una función con un consumidor en otro archivo. Llegó a Done y al
  checkpoint del hito; costó USD 20,40. Leído del diario de la corrida: los tres hallazgos de Review vinieron con
  `preExisting: false` y ninguno bloqueaba. El campo se declara; el camino de un bloqueante heredado no ocurrió.
- Seis sesiones reales de `claude -p` con el pedido de la fase sacado del arnés, más el id de la tarea y una oración que dice dónde están el repositorio y el diff, en un banco sidecar, con el pedido de Review sobre un diff que escribe un
  defecto propio al lado de uno anterior que no toca: el anterior salió `preExisting: true` y sin bloquear seis de
  seis, y el propio `false` y bloqueante seis de seis.
- Diez mutaciones en una copia, las diez rojas; dos sobrevivieron hasta que se sumó su caso.

**Sin probar:** un hallazgo que un revisor real marque heredado y bloqueante a la vez: en nueve respuestas reales el defecto
anterior no salió bloqueante —seis con el campo, que lo marcaron heredado, y tres con el pedido anterior, sin campo—, y lo que el motor hace con él corre en el arnés. La revisión cruzada y el rol de
revisión con un heredado.

### Lista de cierre

1. hecho: la sonda del arnés sobre el recorrido de antes, con la salida del Síntoma.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: las pruebas se escribieron con el código; su rojo se vio por mutación.
4. hecho: diez mutaciones en una copia, las diez rojas.
5. hecho: es una quita, y se mira por los dos lados: el heredado deja de pedir `review-fix`, y el mismo hallazgo escrito por la entrega lo sigue pidiendo; la mutación que trata lo no declarado como heredado pone 27 pruebas en rojo.
6. hecho: una corrida real de `/autobuild` en un banco instalado; ejerció la declaración del campo, no el destino del heredado.
7. hecho: quien revisa, con agentes reales, clasificó bien el origen seis de seis. Ninguno marcó un heredado como bloqueante, así que el filtro del motor se vio sólo en el arnés; va en «Sin probar».
8. hecho: en el arnés corrieron primera pasada, re-revisión, superficie crítica, tope del INBOX, sospecha y decisión; con agentes reales, la declaración en primera pasada y en re-revisión.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: todos los que leen un veredicto de Review —`blockers`, la re-revisión, `handBack`, `named`, el volcado al INBOX—; Critique no declara el campo y queda igual.
11. hecho: dos pasadas de revisión independiente; la primera halló dos defectos, corregidos con su prueba, y la segunda nada que impida entregar. Lo menor que anotó la segunda se corrigió y se repitieron sus pruebas. Una tercera pasada revisó cómo se reconoce «ninguno» y las lecturas de `governed`: nada que impida entregar. Lo que anotó se corrigió con prueba y mutación —el prefijo `servicio/servicio` y las dos formas de «ninguno»— o quedó declarado. Esa corrección la miró el contraste del cierre, no una cuarta pasada: sin retrocesos contra el motor anterior en 27 configuraciones.
12. hecho: pasada de comentarios sobre el diff; la razón de lo heredado quedó en un solo lugar.
13. hecho: `npm run ci` con lo nuevo stageado, 2627 de 2627, exit 0; después cambió sólo el texto de los casos y el CHANGELOG y se repitió `issues.test.js`.
14. hecho: recorre el Fix y los Tradeoffs.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
