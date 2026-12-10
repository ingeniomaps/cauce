---
caso: 700
titulo: la suite del CI corre entera en un solo job
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 700 — La suite del CI corre entera en un solo job

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: cada PR con código espera entre 9 y 13 minutos a que
`ci (24)` y `ci (current)` corran la suite entera, cada uno en un solo runner. Partida en tres, la misma suite tarda
un tercio.

## Resumen

`ci.yml` corre `npm run ci` en un job por versión de Node, y casi todo ese tiempo es la suite: el resto de
`npm run ci` —`check`, `automation:check`, `integration:check`, `dead-code`— tarda un segundo y medio. Node trae
`--test-shard=i/n`, que corre una parte de los archivos, y partir la suite en tres jobs la baja a un tercio. Lo que
no sale gratis es la cobertura: hoy se juzga sobre la corrida entera, y una parte no la alcanza.

## Reproducción

En el CI del PR #1112, corrida 48453200838, del 2026-12-10, la suite tardó 481 s en `ci (24)`, y el job `ci
(current)` 12 min 10 s.

La medición se corrió en el repositorio de Cauce, con el runner de 4 núcleos de un repositorio público. Fue en una
rama `measure/ci-shards` sobre `main` (`1114564a`), con un workflow que corre la suite como `test/tools/coverage.sh`:
`--test-concurrency` en 8, cobertura de `engine/` y `automatization/`, y el rastreo de lecturas en Node 24. Cada
configuración tuvo su propio job. Corrida 48462051664, del 2026-12-10; la rama se borró al terminar:

| Node | Suite entera | 3 shards | 4 shards |
|---|---|---|---|
| 24, con rastreo | 774 s | 252, 260 y 185 s | 126, 158, 249 y 193 s |
| current | 538 s | 203, 205 y 141 s | 171, 118, 224 y 188 s |

Cada job suma al tiempo de su suite unos 12 a 15 s de checkout y setup. La única prueba en rojo fue `un solo workflow
cubre a todos los agentes`, que enumera los workflows y fallaba por el de medición; tarda menos de 5 ms.

Una primera corrida en el repositorio de prueba, que es privado, tuvo 2 núcleos: ahí el shard más lento llegó al 67 %
de la suite entera. Mide otro hardware y no se usa.

## Causa raíz

`.github/workflows/ci.yml` → job `ci`: `strategy.matrix.node: ["24", current]` y un solo paso `npm run ci`. La suite
la corre `test/tools/coverage.sh` en un solo `node --test` sobre `"test/**/*.test.js"`.

## Fix propuesto

- **Tres shards por versión de Node.** Cada uno corre `node --test --test-shard=i/3` con las mismas banderas que hoy,
  pero sin los umbrales de cobertura, y sube su lcov y su rastreo de lecturas como artifact.
- **Un job de mezcla por versión, con el nombre que exige el ruleset** —`ci (24)` y `ci (current)`—. Une los lcov y
  aplica sobre la unión los umbrales globales (`--test-coverage-lines=88` y los demás) y los pisos por archivo de
  `test/tools/coverage-files.js`. Concatena los rastreos y corre `test/tools/read-scope.js` en Node 24. Y corre una
  sola vez lo que no es la suite: `check`, `automation:check`, `integration:check` y `dead-code`.
- **Unir los lcov.** `coverage-files.js` → `floorOf` toma varios lcov como repeticiones de la misma suite y se queda
  con el mínimo por archivo. Sobre shards eso falla: en la medición, la mezcla dio exit 1 con 3 y con 4 shards, y exit 0
  con la suite entera. Hace falta sumar los conteos de los shards en un solo lcov antes de medir, o un modo de
  `coverage-files.js` que una en vez de tomar el mínimo.
- **El alcance (`ci-scope.js`)** se decide una vez, antes de los shards, y los saltea si el cambio es `docs` o `data`.
- **Local, nada cambia**: `npm run ci` sigue corriendo la suite entera, y `coverage.sh --update` sigue midiendo tres
  veces y tomando el mínimo.

Con 3 shards, un PR con código pasaría a unos 4 o 5 minutos: el shard más lento, más el setup y el job de mezcla.
Cuatro no conviene: `--test-shard` reparte por archivos y no por tiempo, y el más lento queda igual o peor que con
tres.

## Tradeoffs

- **El ruleset exige `ci (24)` y `ci (current)` por nombre.** El job de mezcla tiene que llevar exactamente esos
  nombres, y terminar en rojo si algún shard falló: si no, un shard roto deja pasar el PR.
- **El atajo del alcance busca su check por nombre**: `ci.yml` pide el check-run `ci (<node>)` del push anterior para
  no repetir la suite. Con el nombre en el job de mezcla, ese atajo sigue leyendo lo mismo, y eso se comprueba.
- **Más minutos de runner por PR**: seis jobs de suite en vez de dos, cada uno con su setup. En un repositorio público
  no se cobran.
- **La cobertura cambia de forma de medirse**: la unión de tres lcov tiene que dar lo mismo que la corrida entera. Se
  prueba con la misma rama, la entera y la unida, lado a lado, sobre el mismo commit.
- **`ci.yml` es un workflow**: lo mergea una persona.
- **`AGENTS.md`** nombra `ci (current)` al hablar de la puerta local, y `test/hooks/verify.test.js` cita su salida. Se
  revisan los dos.

## Contexto de descubrimiento

El PR #1112, de una línea en `.env.example`, esperó 12 minutos y su `ci (24)` falló por una prueba intermitente. La
persona preguntó qué haría falta para bajar el tiempo partiendo en tareas más chicas, y la medición salió de ahí.

## Relacionados

Ninguno.

## Cierre

El fix se recorre punto por punto:

- **Tres shards por versión de Node: se hizo distinto.** El job `suite` corre `coverage.sh --shard i/3 part` con las
  banderas de siempre y sin umbrales. Lo que sube no es su lcov sino su cobertura cruda de V8, filtrada a `engine/` y
  `automatization/` por `test/tools/coverage-slim.js`, y su rastreo. Pasó así porque el lcov no se puede unir; lo dice
  el punto de abajo.
- **El job de mezcla con el nombre del ruleset: se hizo.** Es el mismo job `ci` con su matriz, así que los checks
  siguen llamándose `ci (24)` y `ci (current)`. Corre con `${{ !cancelled() }}`. Su primer paso termina en rojo si el
  alcance no salió bien o, con la suite entera, si algún shard no terminó en verde. Después corre `npm run ci:merge`:
  `check`, `automation:check`, `integration:check` y `dead-code` una vez, y `coverage.sh --merge parts/*`.
- **Unir los lcov: se decidió que no, y se hizo de otra forma.** Node numera las ramas de cada archivo por proceso, así
  que el mismo número es otra rama en otro shard. En la medición del 2026-12-10, la unión de los lcov de tres shards dio
  28 426 ramas contra 14 480 de la suite entera. La mejor aproximación por línea dejaba 75 archivos debajo de su piso.
  Lo que se hizo es que Node junte la cobertura cruda con su propio algoritmo. `coverage.sh --merge` corre
  `node --test --experimental-test-coverage` con una sola prueba, `test/tools/coverage-gather.js`, que copia la
  cobertura de los shards al directorio donde Node junta la de sus procesos. Node lee sólo archivos con la forma
  `coverage-<pid>-<13 dígitos>-<n>.json`: con otro nombre los saltea sin avisar, y así pasó en la primera vuelta.
- **El alcance se decide una vez: se hizo.** El job `scope` corre el mismo paso. El atajo por un push de casos exige
  ahora que el push anterior esté en verde en `ci (24)` y en `ci (current)`, no en un solo check; sin versiones que
  mirar, corre todo.
- **Local, nada cambia: se hizo.** Sin argumentos, y con `--update`, `coverage.sh` corre la suite entera con las mismas
  banderas, y `npm run ci` sigue igual.
- **Tradeoff del ruleset: se hizo.** Lo prueba `test/repo/ci-scope.test.js`, que ejecuta el paso de la compuerta con
  cada combinación de resultados. En Actions, una prueba rota dejó las dos compuertas en `failure`.
- **Tradeoff del atajo por nombre: se hizo.** Busca `ci (<node>)`, que es el nombre que conserva la compuerta.
- **Tradeoff de los minutos de runner: se aceptó.** Son siete jobs de suite y compuerta por versión en vez de uno.
- **La cobertura lado a lado: se hizo.** Sobre el mismo árbol, la suite entera y la mezcla de los tres shards dieron
  99,15/92,37/99,39 y 99,14/92,34/99,39. Coincidieron en 198 de 203 archivos. Los 5 restantes difieren en una o dos
  ramas, o en 5 líneas de `tasks-sync.js`, dentro de la holgura que ya tiene `coverage-files.js`.
- **`ci.yml` es un workflow: queda para quien aprueba.** El merge lo hace a mano.
- **`AGENTS.md` y `verify.test.js`: se revisaron, sin cambios.** `AGENTS.md` dice que `ci (current)` exporta
  `CAUCE_SKIP_READ_TRACE`, y sigue siendo cierto. `verify.test.js` cita una salida del 2026-12-07 con su fecha.

Lo que el enunciado no preveía:

- **La cobertura cruda pesa.** Son entre 870 y 1003 MB por shard, la mitad en módulos internos de Node. Filtrada
  queda entre 474 y 560 MB, y comprimida unos 59 MB.
- **La compuerta con `always()` quedaba en rojo cuando otro push cancelaba la corrida.** Lo vio la revisión
  independiente. Con `!cancelled()`, la corrida 48472785339, relanzada y cancelada a mitad, dejó la compuerta en
  `cancelled`.
- **`leer las opciones de git cuesta lineal` falla en un runner de 2 núcleos.** Tardó entre 1328 y 1710 ms contra un
  tope de 1000, también en la corrida sin shards. En el runner de 4 núcleos de Cauce pasa. No es de este cambio y queda
  anotado acá.

Probado:

- **Local, con 16 núcleos.** Los tres shards con `coverage.sh --shard` sumaron 842 + 1035 + 896 = 2773 pruebas, las
  mismas que la suite entera. `--merge` tardó 27 s y pasó los umbrales, los 202 pisos y el rastreo. `npm run ci`, con
  todo stageado y sin la configuración global de git, dio exit 0: 2776 pruebas y 0 fallas.
- **En el repositorio de prueba, con 2 núcleos, con este `ci.yml` y un disparador por push que sólo vivió ahí.**
  - En la rama verde (corrida 48472785339), los seis shards y las dos compuertas terminaron en `success`. Cada
    compuerta bajó sus tres artifacts y mezcló: 99,17/92,42/99,39 en Node 24, con el rastreo, y 99,15/92,40/99,39 en
    current. Pasó los 202 pisos en 47 a 50 s. En esa rama el tope de la prueba de tiempo de arriba se subió, sólo allá.
  - En la rama roja, con una prueba rota a propósito (corrida 48471352301), cayeron los shards que la traían, y las
    dos compuertas corrieron y terminaron en `failure` con `alcance: success (full), shards: failure`.
- **Mutaciones.** Trece, cada una sobre una copia de respaldo, restaurada y comparada con `diff`. Las trece pusieron
  su prueba en rojo:
  - `coverage-gather.js`: un nombre fuera de la forma, sólo el primer shard, y aceptar un shard vacío.
  - `coverage-slim.js`: no filtrar, y no frenar sin cobertura.
  - `ci.yml`: la compuerta que ignora los shards, la compuerta sin `!cancelled()`, el alcance que hereda el verde con
    una versión en rojo, el artifact sin `overwrite`, y sin `if-no-files-found: error`.
  - `coverage.sh`: el shard que ignora el rojo, la mezcla sin umbrales, y la mezcla sin el rastreo de los shards.

**Sin probar:** que se repita un shard solo y la compuerta use el artifact nuevo. `overwrite: true` lo permite según
el README de `actions/download-artifact`, pero no se corrió.

### Lista de cierre

1. hecho: la línea de base es la suite entera en un job, 481 s en `ci (24)` y 12 min 10 s en `ci (current)` en el
   PR #1112, y 774 y 538 s en la medición del 2026-12-10, más el `npm run ci` local en verde antes del cambio.
2. hecho: en `chore/drop-gh-pat-example`, que es la rama de trabajo.
3. hecho: `coverage-shards.test.js` se vio en rojo mientras la mezcla no leía los archivos renombrados, y después en
   verde; la prueba de la compuerta, en rojo con la extracción rota y después en verde.
4. hecho: trece mutaciones en copias de respaldo, todas en rojo y restauradas con `diff`. La única que sobrevivió,
   `overwrite`, sumó su aserción.
5. hecho: lo que cambia de manos es quién juzga la cobertura en el CI. Lado a lado sobre el mismo árbol, la mezcla y la
   suite entera coinciden en 198 de 203 archivos, y los 5 restantes quedan dentro de la holgura.
6. hecho: corrió en Actions sin dobles, en dos ramas. En la verde, la compuerta juzgó la mezcla; en la roja, cayó.
7. pendiente: medir el tiempo con este `ci.yml` en el runner de 4 núcleos de Cauce, en el CI de su propio PR.
8. hecho: «Probado» enumera los caminos que corrieron, y «Sin probar», el que no.
9. hecho: dos versiones de Node, tres shards, y dos ramas con un resultado distinto.
10. hecho: `ci-scope.test.js`, `coverage-floors.test.js`, `package.json`, `AGENTS.md`, `verify.test.js` y el
    comentario de `.github/scripts/ci-scope.js`; los dos últimos siguen ciertos sin cambios.
11. hecho: una revisión independiente no encontró ningún camino a verde. Encontró un comentario ajeno que el cambio
    borraba, y se devolvió. De sus mejoras se tomaron `!cancelled()` y `overwrite: true`, cada una con su prueba. El
    mensaje heredado «hay pruebas en rojo» cuando falla un umbral queda como estaba.
12. hecho: se recorrieron uno por uno los comentarios que agrega el diff; se corrigieron dos.
13. hecho: `npm run ci` pasa con los archivos stageados.
14. hecho: este cierre recorre el fix y los tradeoffs con su destino.
15. hecho: nombra qué se corrió y qué devolvió, lo que el enunciado no preveía, y la línea «Sin probar».
16. no aplica todavía: el estado se cambia al último. No lleva entrada en el CHANGELOG, porque nada de esto viaja en el
    paquete: es el CI y las herramientas de prueba de este repositorio.
