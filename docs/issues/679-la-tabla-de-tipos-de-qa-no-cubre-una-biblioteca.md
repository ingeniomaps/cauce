---
caso: 679
titulo: la tabla de tipos de QA.md no cubre lo que devuelve una función ni una prueba del producto
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 679 — La tabla de tipos de QA.md no cubre lo que devuelve una función ni una prueba del producto

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: cualquier repositorio que sea una biblioteca, o una
aceptación que nombre una prueba, cae fuera de la tabla, y el tipo de evidencia queda como supuesto en cada QA.

## Resumen

El paso «Elegir el tipo de evidencia por el criterio» de `template/planning/QA.md` (caso 683) tiene seis filas:
`respuesta`, `salida`, `visual`, `version`, `sin-cambio` y `herramienta`. Ninguna cubre dos criterios comunes: lo que
devuelve una función exportada (una biblioteca, sin API ni comando) y lo que afirma una prueba del producto («una
prueba en `test/x.test.js` asercia ese valor»). `herramienta` habla de herramientas del repositorio —un hook, el CI,
un guard—, no de las pruebas del producto.

## Reproducción

Dos corridas reales de `/autobuild` del caso 670, con el `QA.md` actual, sobre la misma tarea: `src/app.js` exporta
`version()`, que devuelve la `version` de `package.json`, con su prueba en `test/app.test.js`; y un `node -p` imprime
`1.0.0`.

- Sesión `45d99d63` (2026-12-08): CA-version `salida` con «[supuesto: ninguna fila de la tabla encaja exacto con
  «valor de retorno de una función exportada»]», CA-test `herramienta` con «[supuesto: la fila habla de herramientas
  del repositorio, y acá lo que se prueba es una prueba del producto]».
- Sesión `eed136cd` (2026-12-08): CA1-export `herramienta` con «[supuesto: ninguna fila de QA.md encaja con «un
  módulo exporta una función que lee un archivo»]», CA2-prueba `herramienta` con «[supuesto: el criterio afirma qué
  asierta la prueba]». Sólo CA3, lo que imprime el comando, encajó (`salida`).

Las dos corridas eligieron distinto para el mismo criterio, y cuatro de seis criterios salieron como supuesto.

## Síntoma

En una biblioteca casi todo criterio queda como supuesto, y quien revisa tiene que confirmar el tipo cada vez. La
marca deja de distinguir el caso raro del habitual, que es para lo que existe.

## Causa raíz

La tabla se escribió desde servicios con una entrada de usuario (API, pantalla, comando). No contempla un módulo cuya
superficie es su interfaz, ni la prueba del producto como evidencia de un criterio que la nombra.

## Fix propuesto

Sin decidir, porque baja a las instancias con `upgrade`. Dos filas candidatas:

- **Lo que devuelve una función o un módulo**: la llamada por la interfaz pública, con sus argumentos y el valor
  devuelto tal cual. Tipo `llamada`, o ampliar `salida` para que cubra «lo que devuelve una llamada».
- **Lo que afirma una prueba del producto**: el fuente de la aserción y la corrida con su salida, más la mutación que
  la pone roja. Tipo `prueba`, o ampliar `herramienta` a «una prueba del repositorio, del producto o de su tooling».

Pide medirlo con una corrida real sobre la misma tarea, que es la reproducción de arriba.

## Tradeoffs

- **Más filas es más tabla**: cada una cuesta contexto en cada QA, y una ampliación de una fila existente puede volver
  ambigua la elección.
- **Baja a todas las instancias** con `upgrade`: es contenido del molde.

## Contexto de descubrimiento

Las corridas reales del caso 670, al comprobar que el QA de `autobuild` aplica `QA.md`.

## Relacionados

- 683: el paso del tipo de evidencia y su tabla.
- 670: el QA de `autobuild` lee `QA.md`.
