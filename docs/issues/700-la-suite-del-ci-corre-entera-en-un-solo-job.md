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
