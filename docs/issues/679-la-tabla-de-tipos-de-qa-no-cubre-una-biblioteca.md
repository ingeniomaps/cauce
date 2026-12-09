---
caso: 679
titulo: la tabla de tipos de QA.md no cubre lo que devuelve una función ni una prueba del producto
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 679 — La tabla de tipos de QA.md no cubre lo que devuelve una función ni una prueba del producto

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: cualquier repositorio que sea una biblioteca, o una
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

## Cierre

La persona eligió el 2026-12-08 la primera salida: dos filas nuevas, sin ampliar las que había, y medirlas con
corridas reales sobre la misma tarea.

- **Lo que devuelve una función o un módulo:** se hizo distinto. La fila `llamada` existe, pero acotada a una
  biblioteca: la primera revisión independiente vio que, escrita para «cualquier función sin una API de por medio»,
  chocaba con el paso 2 de `QA.md`, que prohíbe llamar a la función como atajo, y reabría ese atajo en un servicio. El
  paso 2 ahora define biblioteca —un paquete cuyo usuario es código que lo importa— y dice que el módulo de un servicio
  no lo es aunque exporte.
- **Lo que afirma una prueba del producto:** se hizo. La fila `prueba` es para cuando el criterio nombra la prueba:
  el fuente de la aserción, la corrida con su salida y la mutación, en una copia, que la pone roja. `herramienta`
  queda para cuando el criterio nombra la conducta de una herramienta del repositorio, y pide también la copia.
- **Medirlo con una corrida real sobre la misma tarea:** se hizo, seis veces. El detalle está en «Probado».
- **Tradeoffs, «más filas es más tabla»:** se aceptó; cada fila nueva dice cuándo se elige frente a su vecina, que era
  el riesgo de ambigüedad. **«Baja a todas las instancias»:** sí, con `upgrade`; lo dice el CHANGELOG.

Lo que el enunciado no preveía:

- **La tarea del caso es de un servicio, no de una biblioteca.** Con la definición nueva, `version()` de un servicio
  privado no se prueba llamándola. La cuarta corrida midió entonces la misma tarea sobre un paquete que es biblioteca.
- **Una aceptación puede traer una cláusula que ninguna fila cubre.** En la primera corrida, `autobuild` reescribió la
  aceptación con «leída de ese archivo y no escrita como literal», y el QA la tipó como supuesto. Es una afirmación
  sobre cómo está escrito el código. La tercera y la cuarta la cubrieron con `prueba`, una mutación que reemplaza
  el campo por un literal. No sale como caso: la tabla ya la cubre cuando la prueba existe.
- **Anotado:** el paso 2 nombra las entradas dos veces, y las dos listas no coinciden. Arriba dice «la API pública, la
  pantalla, el job»; en la exclusión, «la API, la pantalla o el comando». Un worker cuyo módulo exporta el handler no
  encuentra «el job» en la exclusión. No se tocó, para que el texto final sea el que midió la corrida D; se corrigió
  después en el caso 688.
- **Anotado, ajeno a este caso:** en tres corridas el constructor mutó el árbol real y lo restauró con Edit: en A y B
  porque un guard le frenó el respaldo, en D porque la sesión no aprobó el `cp`. Y en la cuarta la copia de las mutaciones quedó en el temporal porque su `rm -rf` pidió una aprobación que
  `-p` no da; `ops copy --sweep` la lista.

Probado:

- **Línea de base**, con la tabla vieja: las dos corridas del caso 670 (sesiones `45d99d63` y `eed136cd`), en la
  «Reproducción» de arriba, sobre la misma tarea y con un producto sembrado que además traía un módulo de
  configuración. Cuatro de seis criterios salieron como supuesto, y las dos corridas eligieron distinto
  para el mismo criterio. La tabla no cambió entre esas corridas y este caso (último cambio a `QA.md`, `89390333`,
  anterior a ellas).
- **Seis corridas reales de `/autobuild`**, cada una en un banco nuevo fuera del árbol, con el motor de esta rama
  congelado por `git archive`, y con `claude -p` sin dobles:
  - A (sesión `2ffc68e1`, USD 12,03, primer texto): `llamada`, `prueba` y `salida` sin supuesto; quedó como supuesto
    sólo la cláusula agregada de arriba.
  - B (sesión `6a74eb23`, USD 10,36, primer texto): tres criterios, `llamada`, `prueba` y `salida`, ninguno supuesto.
  - C (sesión `d7b2af09`, USD 10,31, con la excepción del paso 2 sin definir biblioteca): ninguno supuesto, pero se
    declaró «biblioteca» sobre un servicio. Eso llevó a la definición.
  - D (sesión `c0b1b22e`, USD 10,79, texto final, paquete biblioteca): reconoció la biblioteca por el `main` del
    `package.json`. CA1 `llamada` por `require` desde otro directorio, CA2 `prueba` con dos mutaciones en una copia,
    CA3 `salida`. Ninguno supuesto.
  - E (sesión `79ac7dc8`, USD 11,33, texto final, la tarea de servicio de A a C): no llamó biblioteca al servicio.
    CA1, que nombra el export, salió `llamada` marcado como supuesto, con la razón «la tabla limita `llamada` a
    bibliotecas… la entrada que usa el usuario está cubierta en CA3»; CA2 `prueba` con mutación en una copia, CA3
    `salida`. Es la salida que el paso 5 pide cuando ninguna fila encaja.
  - F (sesión `ee5fead9`, USD 12,96, texto final, monorepo): `@banco/semver-info` es `private` y sin `description`, y
    `@banco/api` lo importa. QA la tomó como biblioteca, «la entrada real es la función exportada de la biblioteca»:
    CA1 `llamada`, CA2 `prueba` con dos mutaciones, CA3 `salida`, ninguno supuesto.
- **La mutación del caso** es quitar las dos filas, y eso es la línea de base: con la tabla sin ellas, los mismos
  criterios salen como supuesto.
- **`npm run ci`**, con el cambio stageado y sin configuración global de git: exit 0.

**Sin probar:** nada de lo que quedaba: la corrida E repitió la tarea de servicio con el texto final y la F midió una
biblioteca interna de un monorepo. Son una corrida por forma, no una estimación de varianza.

### Lista de cierre

1. hecho: línea de base: las dos corridas del caso 670 con la tabla vieja, cuatro de seis supuestos.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: el rojo es la línea de base y el verde las corridas B y D; el cambio es de texto y no tiene prueba en proceso
   que mire una conducta: lo que cuida es la elección de un modelo, y eso se midió corriéndolo.
4. hecho: la mutación es quitar las dos filas, que es la tabla de la línea de base, vista en rojo.
5. hecho: el paso 2 afloja el atajo interno para una biblioteca y `herramienta` se acota. La salida de antes (670b
   y 670c) y la de después (A a D) sobre la misma tarea están lado a lado en «Probado». Lo que el aflojamiento podía
   reabrir —llamar a la función en un servicio— es el error de la corrida C, que llevó a la definición, y queda en
   «Sin probar» para el texto final.
6. hecho: seis corridas reales de `/autobuild` en bancos, sin dobles; lo viejo se fue: los supuestos de esos
   criterios.
7. hecho: lo que depende de un modelo se corrió con el modelo: seis sesiones de `claude -p`.
8. hecho: «Probado» dice qué texto usó cada corrida; la D, la E y la F corrieron sobre el texto final.
9. hecho: tres formas del producto, un servicio (A, B, C, E), una biblioteca publicable (D) y una interna de un
   monorepo (F), y dos textos de la tabla.
10. hecho: nadie lee los nombres de tipo: ni el motor, ni `autobuild.js`, que cita títulos de paso que no cambiaron,
    ni `autobuild-qa-guide.test.js`, ni el contrato de `qa-engineer`. `template/AGENTS.md` habla del atajo interno y
    sigue siendo coherente.
11. hecho: tres pasadas independientes, cuyos informes quedaron en la sesión y no en el scratchpad. La primera encontró el choque con el paso 2; la segunda, la biblioteca sin
    definir, el CHANGELOG más ancho que la tabla y la copia en `herramienta`; la tercera revisó lo último.
12. no aplica: no agrega comentarios de código.
13. hecho: `npm run ci` exit 0 con el cambio y este cierre stageados, y `GIT_CONFIG_GLOBAL=/dev/null
    GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre las dos filas, la medición y los tradeoffs.
15. hecho: lo corrido con su costo, lo no previsto y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
