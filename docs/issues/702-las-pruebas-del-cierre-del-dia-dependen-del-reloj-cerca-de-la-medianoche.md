---
caso: 702
titulo: las pruebas del cierre del día dependen del reloj cerca de la medianoche
estado: resuelto
resuelto-en: 0.125.1
prioridad: media
version-detectada: 0.125.0
---

# 702 — Las pruebas del cierre del día dependen del reloj cerca de la medianoche

**🟢 resuelto en 0.125.1** · detectado en 0.125.0 · prioridad **media**: una corrida del CI que pasa por la medianoche (UTC en el
runner) puede quedar en rojo sin que el código tenga nada. Hay dos formas: una prueba cuenta un día de más, o un
shard saltea las pruebas del cierre y su cobertura baja de su piso.

## Resumen

Las pruebas del modo de tareas fijan la hora de cierre en `'23:59'` («todavía no llegó») o `'00:00'` («ya pasó»), y
calculan «hoy» y «hace N días» con el reloj real. Cerca de la medianoche las dos cosas se dan vuelta:

- **La prueba que no tenía guarda falla.** «con algo de hace dos días, context dice LOCAL con la fecha y los días»
  (`test/cli/tasks-closing.test.js`) calcula «hace dos días» al empezar, y su segunda consulta, unos 5 s después y ya
  del otro lado de la medianoche, cuenta tres.
- **Las que tenían guarda se saltean, y eso baja la cobertura.** 27 pruebas de seis archivos se salteaban solas cerca
  de la medianoche, con guardas escritas de cuatro formas: dos `midnight()` distintas, `atBenchClosing()`, y
  comparaciones sueltas con `getMinutes()`. Desde el caso 700, la cobertura de cada shard se junta en una compuerta
  con pisos por archivo. Un shard que cae en ese minuto no cubre las líneas del cierre, y la compuerta lo lee como una
  baja.

## Reproducción

En el CI del PR #1116 (corrida 48677463923), que arrancó a las 23:59 UTC del 2026-12-10:

1. Intento 1: `suite (24, 2/3)` falló en la prueba de «hace dos días».
2. Intento 2, relanzando sólo lo que falló: el shard pasó, y `ci (current)` cayó en la cobertura. Bajó los artifacts de
   `current` del intento 1, cuyos shards arrancaron a las 23:59:31 UTC y terminaron entre las 00:02 y las 00:04.
3. En el log del intento 1, `suite (current, 2/3)` trae 16 pruebas salteadas: 12 de `tasks-closing.test.js` y 4 de `tasks-upkeep.test.js`, que son las de los archivos que bajaron. Entre los tres shards de `current` se saltearon 20.

Localmente se reproduce con una zona horaria IANA cuya medianoche esté por llegar, corriendo los siete archivos desde
las 23:58:40 locales (ver «Cierre»). Una zona POSIX armada a mano (`TZ=XXX+00:37`) no sirve: `date` la entiende y
Node la ignora y usa la de la máquina.

## Síntoma

Intento 1:

    ✖ con algo de hace dos días, context dice LOCAL con la fecha y los días (5322.795349ms)
      + actual - expected
          {
      +   days: 3,
      -   days: 2,
            paths: 2,
            since: '2026-12-08',

Intento 2, en `ci (current)`:

    ✗ engine/cli/tasks-closing.js: lines bajó de 100% a 90%
    ✗ engine/cli/tasks-state.js: branches bajó de 98% a 96%
    ✗ engine/cli/tasks-upkeep.js: lines bajó de 100% a 87%
    ✗ engine/cli/tasks-upkeep.js: branches bajó de 88% a 84%
    ✗ engine/cli/tasks-upkeep.js: functions bajó de 92% a 76%
    5 problema(s) de piso de cobertura.

## Causa raíz

Las pruebas leen el reloj real y no tienen cómo fijarlo: lanzan `ops` en otro proceso, que escribe commits y fechas
con la hora del sistema. Saltear en el minuto de medianoche cuidaba el resultado de cada prueba y no la cobertura que
la compuerta exige, y además no cubría la prueba que cruza la medianoche a mitad de camino.

No lo trae el caso 700: una corrida sin shards que cayera en ese minuto también salteaba esas pruebas. Con un solo
job, la cobertura del resto de la suite podía compensar o no; con shards, el que cae en ese minuto es el único que
tiene esas pruebas.

## Fix propuesto

En vez de saltear, esperar a salir de la franja: antes de cada prueba de los archivos que usan el banco de tareas, si
la hora local está entre las 23:58 y las 00:01, se espera. Ninguna de esas pruebas dura dos minutos, así que una que
arranca a las 23:57:59 termina antes de la medianoche. La espera se carga desde `test/support/tasks-bench.js`, que es
el banco que fija el cierre en `23:59`, y las guardas se quitan.

## Tradeoffs

- Una corrida que cae en la franja espera hasta tres minutos. Pasa una vez por proceso de prueba, porque después de
  esperar las siguientes ya están fuera.
- Fijar el reloj con un doble sería más limpio y es mucho más caro: los commits de git y las fechas de los archivos
  usan la hora del sistema, y habría que correrlos a todos juntos.

## Contexto de descubrimiento

CI del PR #1116 (caso 701), la noche del 2026-12-10, al relanzar sólo los jobs que fallaron.

## Relacionados

- 700: la suite en shards con la cobertura juntada en la compuerta.
- 682: `fakeClock`, el reloj quieto de las pruebas de métricas.

## Cierre

El fix se recorre punto por punto:

- **Esperar en vez de saltear: se hizo.** `test/support/midnight.js` registra un `beforeEach` que espera mientras la
  hora local esté entre las 23:58 y las 00:01, y `test/support/tasks-bench.js` lo carga, así que lo traen los archivos
  que usan ese banco y los de `consolidate-bench.js` y `review-bench.js`, que lo cargan a él. Se quitaron las 27
  guardas.
- **Una regla para lo que venga: se hizo**, y el enunciado no la pedía. `test/repo/midnight.test.js` falla si una
  prueba vuelve a saltearse por la hora del día, o si un archivo que fija el cierre en `'23:59'` o `'00:00'` no carga
  el banco.
- **Tradeoff de la espera: se midió.** En el cruce real esperó hasta 2 min 20 s. La prueba más larga de esos archivos tardó 22 s en la puerta, y ninguna de la suite pasó de 34 s, así que dos minutos de margen antes
  de la medianoche alcanzan.
- **Tradeoff del reloj con un doble: se decidió que no**, por lo que dice «Tradeoffs». `fakeClock` sólo sumó
  `FAKE_SHIFT`, un reloj corrido que camina, para la prueba de conducta de la espera.

Lo que el enunciado no preveía:

- **La cobertura del cierre depende también de la hora, no sólo de saltear.** En el cruce local, las ramas de
  `tasks-upkeep.js` dieron 91,11 % sin el arreglo y 89,13 % con él, que corrió pasadas las 00:01; `tasks-state.js`, al
  revés. El piso de `tasks-upkeep.js` es 88 %, así que entra, pero el cruce no prueba que la cobertura mejore: eso lo
  sostiene el CI, donde las 20 salteadas eran la baja. Queda como riesgo: si una hora del día deja esas ramas debajo
  del piso, se le da holgura en `coverage-files.js`.

- **Había una tercera prueba que fallaba al cruzar, sin guarda:** «un sync despegado sano borra el error de uno
  anterior» (`test/cli/tasks-launch.test.js`). Apareció en el cruce real sin el arreglo; con el arreglo la cubre la
  misma espera, sin tocarla.
- **Fuera de alcance, sin reproducir:** la revisión independiente señaló pruebas que calculan el día en UTC
  (`toISOString().slice(0, 10)`), como `planning/critical-surface`, `coverage-warnings`, `task-activity`, `recurring` y
  las de `learning`. Su riesgo, si existe, es la medianoche UTC y no la local, y esta espera no lo cubre. Es una
  hipótesis: en la corrida del CI de esta noche, que cruzó la medianoche UTC, ninguna de ellas falló.

Probado:

- **Cruce real de medianoche.** Los siete archivos de pruebas del reloj (`tasks-closing`, `tasks-upkeep`, `claims-lead`, `tasks-launch`, `tasks-mark`, `tasks-consolidate` y `tasks-urgent`, de `test/cli/`) corrieron con `TZ=Etc/GMT+1`, arrancando a las
  23:58:40 locales (00:58:40 UTC): una copia del código anterior en `/var/tmp/cauce-702-old` y una con el arreglo en
  `/var/tmp/cauce-702-new`, las dos con cobertura de los tres archivos del cierre.
  - **Sin el arreglo:** 98 pruebas, 1 falla —la de `tasks-launch`— y 3 salteadas («minuto de medianoche» y «pasadas
    las 23:58»). Terminó a las 00:00:25.
  - **Con el arreglo:** 98 pruebas, 98 pasan, 0 salteadas. Terminó a las 00:02:44: esperó a salir de la franja.
  - Una zona POSIX armada a mano no sirvió para esto: Node la ignora y usa la de la máquina, y la primera línea de
    base con ella no midió nada.
- **La prueba de conducta.** Un archivo hijo que carga el banco, con el reloj corrido a las 00:00:58.5 en UTC, corre su
  prueba a las 00:01 y mide dentro del hijo que esperó.
- **Mutaciones.** Seis, con respaldo y `diff` al restaurar, las seis en rojo: sin el `beforeEach`, la franja desde las
  23:59, la franja sin las 00:00, el banco sin cargar la espera, la espera que no espera y el reloj que no se corre.
  Devolver la guarda `atBenchClosing()` pone en rojo la aserción de ausencia.
- **`npm run ci`** pasa: 2781 pruebas, 0 fallas, 0 salteadas y 202 pisos de cobertura.

**Sin probar:** el cruce en el CI de GitHub, que no se puede programar para una hora; y las pruebas que usan el día
UTC, de arriba.

### Lista de cierre

1. hecho: la línea de base es el CI del PR #1116 (corrida 48677463923) y el cruce real con el código anterior, con
   su falla y sus pruebas salteadas.
2. hecho: en `fix/702-tests-across-midnight`, cortada de `main`.
3. hecho: la prueba de conducta falla sin el `beforeEach` y pasa con él; el cruce real, en rojo sin el arreglo y en
   verde con él.
4. hecho: seis mutaciones en rojo, restauradas con `diff`.
5. hecho: quita las 27 guardas; la aserción de ausencia se vio en rojo devolviendo una, y el cruce real muestra lado a
   lado las 3 salteadas de antes y las 0 de después.
6. hecho: el cruce real corrió sin dobles, con la medianoche verdadera de `Etc/GMT+1` para el sistema entero, git
   incluido, y midió que las salteadas y la falla se fueron.
7. no aplica: no depende de un modelo ni de un sistema externo; el CI de GitHub no se puede llevar a una hora.
8. hecho: «Probado» enumera las corridas. Después del cruce sólo cambiaron comentarios de `midnight.js` (incluida la duración medida) y de `tasks-bench.js`, y la prueba de conducta; la lógica de la espera es la misma que cruzó.
9. hecho: dos copias del código, la anterior y la nueva, corridas a la vez sobre el mismo cruce.
10. hecho: los usuarios de `fakeClock`: `metrics.test.js` pasa, y con `FAKE_NOW` se comporta igual. Los archivos que
    cargan el banco pasan en la puerta.
11. hecho: la revisión independiente no encontró nada que impida entregar. Se tomaron cuatro de sus mejoras: el hijo
    en UTC por el horario de verano, la espera medida dentro del hijo, la razón de la cobertura en un solo lugar y la
    duración medida en vez de supuesta. Quedó afuera un tope para la espera: sólo se cuelga con un `FAKE_NOW` fijo
    dentro de la franja puesto a mano para toda la suite.
12. hecho: la pasada sobre los comentarios del diff; se recortaron los de `tasks-bench.js` y `midnight.test.js`, que
    repetían la razón de `midnight.js`.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` pasa con todo stageado.
14. hecho: este cierre recorre el fix y los tradeoffs con su destino.
15. hecho: nombra qué se corrió y qué devolvió, lo que el enunciado no preveía, y la línea «Sin probar».
16. hecho: `resuelto` con `resuelto-en: 0.125.1` en el frontmatter y en el encabezado. No lleva entrada en el
    CHANGELOG: sólo cambia pruebas, que no viajan en el paquete.

