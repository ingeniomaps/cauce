---
caso: 652
titulo: el recorrido no censa quién usa lo que cambia
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 652 — El recorrido no censa quién usa lo que cambia

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es un pedido. Un cambio de contrato rompe a un consumidor que nadie listó, pasa la suite del servicio y falla en otro repositorio.

## Resumen

Ni el plan ni la revisión de `autobuild` preguntan quién usa lo que la tarea cambia. R29 dice que lo que se quita tiene
dependientes, pero cubre sólo quitas y no tiene mecanismo en el recorrido.

## Reproducción

Con el arnés del recorrido (`test/support/autobuild-harness.js`, `runFlow`), leyendo los pedidos que arma:

    node -e "const { runFlow } = require('./test/support/autobuild-harness'); runFlow().then((run) => {
      const of = (label) => run.prompts.find((one) => one.key.endsWith('|' + label))
      console.log('plan:', Object.keys(of('plan').schema.properties).join(','))
      console.log('critique:', of('critique').prompt.match(/Atacá este plan[^.]*\\./)[0])
      console.log('review pide callers, preExisting, comprobar la corrección:', ['callers', 'preExisting',
        'cada nombre, campo o valor'].map((word) => of('review').prompt.includes(word)).join(', ')) })"

## Síntoma

    plan: approach,steps,files,risks,testStrategy
    review pide callers, preExisting, comprobar la corrección: false, false, false

## Causa raíz

`automatization/workflows/autobuild.js`: el esquema `PLAN` no tiene campo de impacto, el pedido de Plan no lo pide, y
`REVIEWED` no tiene dónde decir qué llamadores encontró quien revisa.

## Fix propuesto

- `impact` en `PLAN`, obligatorio: por cada función, ruta, contrato o conducta que el plan cambia, sus llamadores con
  `archivo:línea`, o «ninguno —» y qué se buscó. El plan corregido lo vuelve a declarar.
- Lo declarado viaja como condición del plan: llega a quien construye por el WIP y a quien revisa por el pedido, que ya
  comprueba sobre el diff que cada condición se cumplió.
- `callers` en `REVIEWED`, obligatorio: los llamadores que quien revisa encontró buscando por su cuenta. Va al hecho de
  revisión, que llega a `done/`; vacío se anota «sin declarar».
- La crítica busca el consumidor que falta: es uno de los modos del caso 654.

## Tradeoffs

- **Costo**: unos greps por tarea en Plan y en Review, sin agentes nuevos. El carril mecánico no tiene plan y no censa.
- **La condición viaja con las de la crítica**, bajo su rótulo; el texto dice que sale del plan.
- **No se compara** la lista del plan contra la de la revisión: las dos son prosa. Un `callers` vacío no para la
  corrida; queda a la vista en `done/`.
- **Cambia dos pedidos del recorrido**: lo que hacen los agentes con ellos sólo se ve en una corrida real.

## Contexto de descubrimiento

Auditoría de una instancia sidecar que escribió su propio recorrido: quien construye escribe el impacto en su plan, la crítica busca el que falta y quien revisa lo recuenta.

## Relacionados

- 487: el caso de evaluación sobre una quita.
- 654: la crítica que busca el consumidor que falta.

## Cierre

**Fix propuesto.** Se hizo, los cuatro puntos: `impact` obligatorio en `PLAN`, pedido en Plan y en el plan corregido;
la condición con los consumidores, sumada después de la pregunta de gobernanza; `callers` obligatorio en `REVIEWED`,
unido entre pasadas y escrito en el hecho de revisión; y el modo de la crítica, que entró con el 654.

**Tradeoffs.** El costo quedó en lo dicho. El rótulo de la condición no se tocó: en el carril lite llega como condición
de una crítica que no corrió, y queda declarado. Las dos listas no se comparan. Los dos pedidos se vieron en la corrida
real; el costo no se midió contra una corrida sin el cambio.

**Lo que el enunciado no preveía.** La revisión halló que las rutas de `callers` llegaban absolutas a `done/`: ahora
pasan por la misma traducción que `consulted`. Y que «ninguno» copiado con sus comillas, o en femenino, salía como
consumidor. Se reconoce sólo la forma que el pedido dicta, «ninguno —»: cualquier otra frase cuenta como consumidor,
que es el lado seguro, y «ninguno. Busqué…» sale como ruido en la condición. El lado que eso deja abierto: una entrada
que empieza «ninguno —» y después nombra a alguien —«ninguno — salvo web/x.ts:4»— no arma condición. La cubren la
crítica, que lee `impact` entero, y `callers` de Review; en el carril lite, sólo `callers`. Anotado, sin caso. En la corrida real
la condición llegó a WIP, Build y Review, larga: las cuatro entradas enteras, y la cuarta decía que no había más.

**Qué se corrió.**

- La sonda del arnés antes y después: `plan: approach,steps,files,risks,testStrategy` pasa a traer `impact`, y el pedido
  de Review pasa de `false` a `true` en `callers`.
- Una corrida real de `/autobuild` en un banco sidecar instalado, con el motor de esta versión congelado y una tarea
  de carril completo que cambia lo que devuelve una función con un consumidor en otro archivo. Llegó a Done y al
  checkpoint del hito; costó USD 20,40. Leído del diario de la corrida: el plan declaró cuatro entradas en `impact`, la
  primera con el consumidor y su línea; y `done/` trae `llamadores:` con cuatro, cada uno con `archivo:línea` y qué pasó
  con él en el diff. El consumidor quedó adaptado y su prueba verde.
- Diez mutaciones en una copia, las diez rojas; tres sobrevivieron hasta que se sumó su caso.
- En la misma corrida, el paso `review-read` no corrió: el pedido le deja al agente de oficina resolver la raíz del
  repositorio y se negó. Esa línea no es de este cambio; queda anotado para decidir si es caso propio.

**Sin probar:** el carril lite y una corrida que retoma desde el WIP con agentes reales; una revisión en dos pasadas
real; que la condición haya cambiado lo que hizo quien construyó —con un solo consumidor evidente, no se distingue—.

### Lista de cierre

1. hecho: la sonda del arnés sobre el recorrido de antes, con la salida del Síntoma.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: las pruebas de `autobuild-impact.test.js` se escribieron con el código; su rojo se vio por mutación.
4. hecho: diez mutaciones en una copia, las diez rojas; el contraste del cierre las rehízo. Sobreviven tres líneas defensivas que el caso no dice cuidar —`callers` sin `unsplit` y sin `seated`, la regex sin su límite de palabra—; de doce mutaciones de la forma final de «ninguno», nueve dan rojo y sobreviven tres: sin el límite de palabra, sin la bandera `i` y sin los separadores `:` y `-`: anotadas, sin caso.
5. no aplica: agrega dos campos y una condición; no quita nada.
6. hecho: una corrida real de `/autobuild` en un banco instalado, sin dobles.
7. hecho: corrió con agentes reales en Claude Code; `impact` y `callers` vinieron declarados con sus líneas.
8. hecho: corrieron el carril completo con crítica y una pasada de Review; no corrieron lite, retomar ni dos pasadas. El motor de la corrida real era idéntico al del repositorio en ese momento; después cambió sólo cómo se reconoce «ninguno», que no toca ningún pedido si la entrada trae la raya; y `governed.js`, que es del 650.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `REREVIEWED` hereda el campo, `joined` lo une, y nadie en `engine/` lee «llamadores:»; el único lector del hecho de revisión busca «corregido:», que va después.
11. hecho: dos pasadas de revisión independiente; la primera halló dos defectos, corregidos con su prueba, y la segunda nada que impida entregar. Lo menor que anotó la segunda se corrigió y se repitieron sus pruebas. Una tercera pasada revisó cómo se reconoce «ninguno» y las lecturas de `governed`: nada que impida entregar. Lo que anotó se corrigió con prueba y mutación —el prefijo `servicio/servicio` y las dos formas de «ninguno»— o quedó declarado. Esa corrección la miró el contraste del cierre, no una cuarta pasada: sin retrocesos contra el motor anterior en 27 configuraciones.
12. hecho: pasada de comentarios sobre el diff; la razón de lo heredado quedó en un solo lugar.
13. hecho: `npm run ci` con lo nuevo stageado, 2627 de 2627, exit 0; después cambió sólo el texto de los casos y el CHANGELOG y se repitió `issues.test.js`.
14. hecho: recorre los cuatro puntos del Fix y los cuatro Tradeoffs.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
