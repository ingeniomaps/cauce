---
caso: 655
titulo: fixable no exige haber comprobado la corrección que el revisor escribe
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 655 — `fixable` no exige haber comprobado la corrección que el revisor escribe

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido. Una corrección escrita entera se aplica tal cual; en la instancia de origen una así usó un campo antes de asignarse y dejó un precio en cero.

## Resumen

`fixable=true` pide que el revisor haya escrito entera la corrección «de modo que quien corrige no tenga nada que
decidir», y no que la haya comprobado contra el código. Quien corrige la aplica sin rehacer el análisis.

## Reproducción

Con el arnés del recorrido (`test/support/autobuild-harness.js`, `runFlow`), leyendo los pedidos que arma:

    node -e "const { runFlow } = require('./test/support/autobuild-harness'); runFlow().then((run) => {
      const of = (label) => run.prompts.find((one) => one.key.endsWith('|' + label))
      console.log('plan:', Object.keys(of('plan').schema.properties).join(','))
      console.log('critique:', of('critique').prompt.match(/Atacá este plan[^.]*\\./)[0])
      console.log('review pide callers, preExisting, comprobar la corrección:', ['callers', 'preExisting',
        'cada nombre, campo o valor'].map((word) => of('review').prompt.includes(word)).join(', ')) })"

## Síntoma

    review pide callers, preExisting, comprobar la corrección: false, false, false

## Causa raíz

`automatization/workflows/autobuild.js`, `RULED`: la condición de `fixable` es haber escrito la corrección.

## Fix propuesto

Una condición más en el texto de `fixable`: sólo si además comprobó en el código que cada nombre, campo o valor que la
corrección usa existe y tiene valor en ese punto.

## Tradeoffs

- **Es prosa sin mecanismo**: el recorrido no puede comprobar que se comprobó. Lo que cambia es qué se le pide.
- **Menos vueltas compradas**: un revisor que duda no marca `fixable`, y la re-revisión para donde antes corregía.

## Contexto de descubrimiento

Auditoría de una instancia sidecar que escribió su propio recorrido: su revisión rastrea de dónde sale cada campo de una sugerencia antes de escribirla.

## Relacionados

- 343: de dónde sale `fixable`.

## Cierre

**Fix propuesto.** Se hizo: la condición nueva en el texto de `fixable`, dentro de `RULED`, que acompaña a las tres
llamadas de Review.

**Tradeoffs.** Sigue siendo prosa sin mecanismo, como decía.

**Qué se corrió.**

- La sonda del arnés antes y después: el pedido de Review pasa de `false` a `true` en «cada nombre, campo o valor».
- Una corrida real de `/autobuild` en un banco sidecar instalado, con el motor de esta versión congelado y una tarea
  de carril completo que cambia lo que devuelve una función con un consumidor en otro archivo. Llegó a Done y al
  checkpoint del hito; costó USD 20,40. Leído del diario de la corrida: Review aprobó en la primera pasada, sin
  bloqueantes, así que no hubo re-revisión ni `fixable` que marcar.
- Seis sesiones reales de `claude -p` con el pedido de la fase sacado del arnés, más el id de la tarea y una oración que dice dónde están el repositorio y el diff, en un banco sidecar, con el pedido de re-revisión sobre un diff cuya corrección anterior dejó un
  campo inexistente: con el pedido nuevo las tres declararon el valor que toma la corrección —dos con «existe y vale
  'app' en ese punto» y su línea, una sólo el valor—; con el anterior, ninguna, aunque las tres habían abierto la
  misma línea. El pedido nuevo trae además el texto de los casos 652 y 653: la diferencia no se aísla. `fixable` salió `true` en las seis, sobre una corrección legítima.
- Una mutación en una copia, roja.

**Sin probar:** una corrección inválida que el pedido anterior marque `fixable` y el nuevo no: no se armó un caso que
tiente sin ser forzado.

### Lista de cierre

1. hecho: la sonda del arnés sobre el recorrido de antes, con la salida del Síntoma.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: la prueba se escribió con el texto; su rojo se vio por mutación.
4. hecho: una mutación en una copia, roja.
5. no aplica: suma una condición a un texto.
6. hecho: una corrida real de `/autobuild`; el pedido viajó, la condición no llegó a aplicarse.
7. hecho: en una re-revisión con agentes reales el pedido nuevo hizo que se declare el valor tres de tres (una más débil), contra ninguna con el anterior; `fixable` no cambió en ninguna de las seis y no se vio una corrección inválida. Se cierra con eso por decisión de la persona (2026-12-06).
8. hecho: corrieron el pedido de la primera pasada y el de la re-revisión con agentes reales; no corrió el recorrido entero con una re-revisión.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `RULED` va en las tres llamadas con esquema `REVIEWED`; quien lee `fixable` es la re-revisión, sin cambios.
11. hecho: dos pasadas de revisión independiente; la primera halló dos defectos, corregidos con su prueba, y la segunda nada que impida entregar. Lo menor que anotó la segunda se corrigió y se repitieron sus pruebas. Una tercera pasada revisó cómo se reconoce «ninguno» y las lecturas de `governed`: nada que impida entregar. Lo que anotó se corrigió con prueba y mutación —el prefijo `servicio/servicio` y las dos formas de «ninguno»— o quedó declarado. Esa corrección la miró el contraste del cierre, no una cuarta pasada: sin retrocesos contra el motor anterior en 27 configuraciones.
12. hecho: pasada de comentarios sobre el diff; la razón de lo heredado quedó en un solo lugar.
13. hecho: `npm run ci` con lo nuevo stageado, 2627 de 2627, exit 0; después cambió sólo el texto de los casos y el CHANGELOG y se repitió `issues.test.js`.
14. hecho: recorre el Fix y los dos Tradeoffs; «menos vueltas compradas» no se vio y pide la corrida del punto 7.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
