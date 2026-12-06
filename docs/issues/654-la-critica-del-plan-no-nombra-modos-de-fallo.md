---
caso: 654
titulo: la crítica del plan no nombra qué modos de fallo buscar
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 654 — La crítica del plan no nombra qué modos de fallo buscar

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido. Una crítica abierta encuentra lo que quien critica sabe mirar; los fallos caros no salen si nadie los pregunta.

## Resumen

El pedido de Critique es una línea genérica. Premisas (R24), partir (R17) y mutaciones (R29) existen como reglas; el
alcance achicado y los estados intermedios no están en ningún lado.

## Reproducción

Con el arnés del recorrido (`test/support/autobuild-harness.js`, `runFlow`), leyendo los pedidos que arma:

    node -e "const { runFlow } = require('./test/support/autobuild-harness'); runFlow().then((run) => {
      const of = (label) => run.prompts.find((one) => one.key.endsWith('|' + label))
      console.log('plan:', Object.keys(of('plan').schema.properties).join(','))
      console.log('critique:', of('critique').prompt.match(/Atacá este plan[^.]*\\./)[0])
      console.log('review pide callers, preExisting, comprobar la corrección:', ['callers', 'preExisting',
        'cada nombre, campo o valor'].map((word) => of('review').prompt.includes(word)).join(', ')) })"

## Síntoma

    critique: Atacá este plan por correctitud, alcance, seguridad, pruebas y conflictos con el código existente, …

Esa oración es todo lo que el pedido dice sobre qué buscar: `of('critique').prompt.includes('reintento')` da `false`.

## Causa raíz

`automatization/workflows/autobuild.js`, pedido de Critique: no enumera modos de fallo, y la segunda crítica tampoco.

## Fix propuesto

Sumar a las dos críticas una lista de modos a buscar uno por uno: alcance achicado; premisa sobre el código sin abrir;
consumidor que falta en `impact`; prueba que no se pondría roja; estados intermedios si la tarea mueve estado; paso
fuera de la aceptación; tarea que son dos. La línea genérica se queda.

## Tradeoffs

- **Se suma, no reemplaza**: la instancia de origen usa la lista cerrada, «y nada más». Acá cerrarla sería quitar lo
  que la crítica ya encontraba, sin medición que lo sostenga.
- **Unas 90 palabras más** en un pedido que corre en los carriles con crítica.
- **Más rechazos de plan** es el riesgo: una lista invita a encontrar algo en cada punto. Sólo se ve en corridas reales.

## Contexto de descubrimiento

Auditoría de una instancia sidecar que escribió su propio recorrido: su crítica busca una lista cerrada de modos de fallo.

## Relacionados

- 248: qué hace el recorrido con lo que la crítica objeta.
- 652: el campo `impact` que uno de los modos lee.

## Cierre

**Fix propuesto.** Se hizo: `FAILURE_MODES` sumado a la primera crítica y a la del plan corregido; la línea genérica
se queda.

**Tradeoffs.** Se sumó y no se reemplazó, como decía, con 94 palabras. El riesgo de más rechazos se midió en doce sesiones: el plan sano
se aprobó igual, y en el que mueve estado los bloqueantes pasaron de 1 y 2 a 2 y 5 y los replan de 1 y 1 a 1 y 3, sin
cambiar el veredicto. Sin la lista también salieron el alcance recortado y la lectura-escritura no atómica.

**Lo que el enunciado no preveía.** Al partir la línea del pedido quedó un `+` de más y la primera crítica recibía
«NaN» en lugar del plan. Ninguna prueba lo veía; lo halló la revisión independiente, y ahora cada crítica comprueba que
lleva el plan.

**Qué se corrió.**

- La sonda del arnés antes y después: `includes('reintento')` pasa de `false` a `true`.
- Una corrida real de `/autobuild` en un banco sidecar instalado, con el motor de esta versión congelado y una tarea
  de carril completo que cambia lo que devuelve una función con un consumidor en otro archivo. Llegó a Done y al
  checkpoint del hito; costó USD 20,40. Leído del diario de la corrida: la crítica aprobó, con cinco anotaciones
  sin bloquear y ningún replan, y su línea en `done/` recorre los modos por número —alcance achicado, premisas
  abiertas, consumidores…—, cada uno con lo que abrió.
- Doce sesiones reales de `claude -p` con el pedido textual de la fase, sacado del arnés, en un banco sidecar: la crítica con la lista y sin ella sobre los mismos tres planes, dos veces
  cada uno. El plan sano se aprobó dos de dos en las dos variantes. El de alcance recortado pidió replan dos de dos
  en las dos. En el que mueve estado, con la lista salió bloqueante «la prueba no se pondría roja» dos de dos y sin
  ella ninguna; los replan fueron 1 y 3 contra 1 y 1.
- Tres mutaciones en una copia, las tres rojas: sin los modos en cada crítica, y la crítica sin el plan.

**Sin probar:** la tasa de rechazos sobre muchas tareas: se midió en tres planes, dos veces. La segunda crítica con
agentes reales.

### Lista de cierre

1. hecho: la sonda del arnés sobre el recorrido de antes, con la salida del Síntoma.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: la prueba se escribió con el código; su rojo se vio por mutación, y la del plan en la crítica se vio roja con el defecto puesto.
4. hecho: tres mutaciones en una copia, las tres rojas.
5. no aplica: suma texto a un pedido; la línea que había sigue y la prueba lo mira.
6. hecho: una corrida real de `/autobuild` en un banco instalado, sin dobles.
7. hecho: con agentes reales la lista no rechazó el plan sano que la versión anterior aprobaba, y en el plan con estado volvió bloqueante «la prueba no se pondría roja» dos de dos; sin la lista, una de dos lo anotó sin bloquear y la otra no lo nombró.
8. hecho: corrió la primera crítica, en el recorrido real y en doce sesiones sueltas, con una tarea que mueve estado; no corrió la segunda crítica.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: los dos pedidos con esquema `CRITIQUED`; ninguna prueba ni fixture fija su texto.
11. hecho: dos pasadas de revisión independiente; la primera halló dos defectos, corregidos con su prueba, y la segunda nada que impida entregar. Lo menor que anotó la segunda se corrigió y se repitieron sus pruebas. Una tercera pasada revisó cómo se reconoce «ninguno» y las lecturas de `governed`: nada que impida entregar. Lo que anotó se corrigió con prueba y mutación —el prefijo `servicio/servicio` y las dos formas de «ninguno»— o quedó declarado. Esa corrección la miró el contraste del cierre, no una cuarta pasada: sin retrocesos contra el motor anterior en 27 configuraciones.
12. hecho: pasada de comentarios sobre el diff; la razón de lo heredado quedó en un solo lugar.
13. hecho: `npm run ci` con lo nuevo stageado, 2627 de 2627, exit 0; después cambió sólo el texto de los casos y el CHANGELOG y se repitió `issues.test.js`.
14. hecho: recorre el Fix y los tres Tradeoffs; el texto sumado mide 94 palabras.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
