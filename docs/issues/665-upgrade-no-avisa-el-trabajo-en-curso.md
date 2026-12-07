---
caso: 665
titulo: upgrade no avisa que hay tareas reclamadas
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 665 — `upgrade` no avisa que hay tareas reclamadas

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: es un pedido de una instancia, que lo resolvió con su propio
hook. Una tarea que empieza con unas reglas y unos guards y termina con otros queda medida con dos procesos.

## Resumen

`ops upgrade` reemplaza reglas, guards y workflows sin mirar si hay tareas reclamadas. Las corridas de esas tareas
siguen con el contrato cambiado a mitad de camino, y nadie lo dijo.

## Reproducción

En un banco `tarea`, que deja una tarea reclamada, con `cauceVersion` bajada a una versión anterior (el banco nace al
día):

    node tools/ops.js upgrade . --check
    node tools/ops.js upgrade .

## Síntoma

Con el motor de `HEAD`, ninguna de las dos salidas nombra la tarea reclamada.

## Causa raíz

`engine/cli/instance.js`, `upgrade`: no lee los reclamos. Ningún módulo de `upgrade` los nombra.

## Fix propuesto

Que `upgrade`, también con `--check`, avise las tareas reclamadas por nombre y siga. No frena: con equipo siempre
hay algo en vuelo, y quien actualiza decide si espera.

## Tradeoffs

- **Lee los reclamos de la vista**: en modo de tareas son los de la instancia y los propios del árbol. Los de otras
  personas, y los de un hito compartido que no son propios, quedan afuera a propósito: a ellas las reglas les cambian
  cuando traen la actualización, no cuando otra persona la corre. Una tarea ya en DONE no cuenta aunque su reclamo
  siga.
- **Va al final de la salida**: con una versión vieja `upgrade` imprime cientos de líneas, y arriba no se lee. Al
  aplicar se dice en pasado, porque ya no hay qué esperar.
- **Sin cambio de versión no avisa**: `upgrade` sobre una instancia al día no trae reglas nuevas. Con `--force` sí
  puede reemplazar una regla editada a mano, y ahí tampoco avisa.
- **Nombra sólo la tarea**, no el runner: el id de un runner puede ser una ruta de la máquina.

## Contexto de descubrimiento

Auditoría de una instancia sidecar, 2026-12-06.

## Cierre

**Fix propuesto.** Se hizo: `upgrade` nombra las tareas reclamadas, con `--check` y al aplicar, y sigue. Se hizo
distinto en tres cosas, por las revisiones independientes: va al final de la salida y no al principio, al aplicar se
dice en pasado, y una instancia que no cambia de versión no recibe el aviso.

**Tradeoffs.** Lee la vista: los reclamos de la instancia y los propios del árbol; los ajenos y los de hito ajenos
quedan afuera, con la razón escrita arriba. Nombra sólo la tarea: el id del runner puede ser una ruta de la máquina —el
banco `tarea` lo siembra con la ruta del banco (`engine/cli/bench.js`, `const runner = dir`)—, y la primera versión
lo imprimía. Con `--force` sobre una instancia al día no avisa, dicho
arriba.

**Lo que el enunciado no preveía.**

- Con una versión vieja `upgrade` imprime cientos de líneas (1797 desde 0.100.0 con `--check`, medido por la primera
  revisión), y el aviso arriba de todo no se lee.
- Un reclamo cuya tarea ya está en DONE no está en curso; el resto del motor ya lo trataba así.
- `--check` salía con `process.exit`, y con stdout en una tubería eso puede cortar lo que falta escribir cuando la
  salida pasa el búfer de la tubería. La segunda revisión lo midió con `spawnSync` sobre 176.900 bytes: tres de cinco
  salidas cortadas (81.355, 46.939 y 69.444 bytes), sin aviso, y la prueba nueva sola roja seis de seis. Ahora sale
  con `process.exitCode`: diez de diez completas en esa medición. La tercera revisión comprobó que el código de salida
  no cambia: `ops.js` no corre nada después de `upgrade`.
- El banco `tarea` nace al día, así que para reproducir hay que bajar `cauceVersion`; la Reproducción lo dice.

**Lo que anotó la revisión y no se tocó.** Con archivos conservados, «siguen con las reglas y los guards nuevos» es
cierto sólo para lo no editado. Y `claims/` cuenta como reclamo cualquier `.md`, también una nota: viene de
`claims.read` y afecta a todos sus lectores; `check` ya lo marca.

**Qué se corrió.**

- Las dos pruebas nuevas con `instance.js` y `upgrade-report.js` de `HEAD`: rojas (lo repitió el contraste del
  cierre, `pass 5, fail 2`); con el arreglo, verdes.
- El banco `tarea` con `cauceVersion` en 0.123.1, sobre la versión final. Con el motor de `HEAD`, `upgrade --check`
  no nombra la tarea (sale 1, 217 líneas, medido por el contraste del cierre). Con el arreglo, `--check` termina en `⚠ 1 tarea(s) reclamada(s): tarea-medida.
  Actualizar les cambia las reglas y los guards a mitad de…`, y aplicar en `⚠ Se actualizó con 1 tarea(s)
  reclamada(s): tarea-medida. Sus corridas siguen con las reglas y los…`, las dos como últimas líneas de 220 y 222.
- Ocho mutaciones del código en una copia sobre la versión final de la prueba, las ocho rojas: sin el corte cuando no hay
  reclamos, sin el filtro de DONE, sólo el DONE de ops, siempre en presente, sin la condición de versión en cada
  salida, y sin el aviso en cada salida. También roja la prueba sin escribir su entrada de DONE. El contraste del
  cierre las repitió, rojas. La tercera revisión corrió once, rojas todas salvo `process.exit`.
- Sobrevive `process.exit` en lugar de `process.exitCode`: el corte depende de cuán rápido lee el otro lado de la
  tubería. En esta máquina no cortó en las tandas de diez que corrieron los dos contrastes del cierre; la segunda revisión lo
  midió cortando. No hay prueba determinista sin un lector lento a propósito.
- Por caminos, la segunda revisión antes de la condición de versión: archivos conservados, colisión con `--check`, al
  aplicar y con `--force`, embebida, aprendizaje retirado (no aplica nada y calla), sin `planning/`, y modo de tareas
  con DONE en ops, en el árbol y en `archive/`, con `people.json` ausente, roto y `null`. El contraste los repitió
  sobre la versión final salvo el aprendizaje retirado.

**Sin probar:** el aprendizaje retirado sobre la versión final. Un lector lento a propósito que haga determinista el
corte de la tubería.

### Lista de cierre

1. hecho: con el motor de `HEAD`, en el banco `tarea` bajado a 0.123.1, `upgrade --check` no nombra la tarea reclamada.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: las dos pruebas nuevas rojas con el motor de `HEAD` en una copia y verdes con el arreglo.
4. hecho: ocho mutaciones del código y una de la prueba, en una copia sobre la versión final, rojas (las repitió el contraste del cierre); sobrevive `process.exit`, no determinista, dicha arriba con la medición de la revisión.
5. hecho: dos quitas. `exit` → `exitCode`, con antes y después (tres de cinco cortadas con `exit`, diez de diez completas con `exitCode`, en la segunda revisión); y la condición que calla el aviso sin cambio de versión, con aserción de ausencia vista en rojo por mutación en `--check` y al aplicar.
6. hecho: el banco `tarea` real sobre la versión final, con el motor de `HEAD` y con el arreglo; y la medición por tubería con `spawnSync`.
7. no aplica: no depende de un modelo ni de un runner.
8. hecho: corrieron `--check` y aplicar, al día y desde 0.100.0 y 0.123.1, con DONE en ops, en el árbol y en `archive/`, sin `planning/`, embebida, colisión y `--force`; el aprendizaje retirado corrió antes de la condición de versión y no se repitió; no corrió un lector lento.
9. hecho: en la sonda de la segunda revisión, repetida por el contraste sobre la versión final: cinco reclamos entre ops y `people/ana`, con DONE en ops, en el árbol y en `archive/`; quedan `ops-viva` y `ana-viva`. La prueba del árbol cubre dos reclamos de ops, uno cerrado en el árbol.
10. hecho: sólo `ops.js` llama a `upgrade` y no corre nada después; nadie parsea su salida (el `Makefile` del molde sólo la muestra, `autobuild` no lo corre); las pruebas de `upgrade --check` con código 1 pasan con `exitCode`.
11. hecho: tres pasadas de revisión independiente; la tercera, sobre la condición de versión, `exitCode` y la prueba rehecha, halló un comentario repetido en la prueba, que se quitó, y un mensaje de aserción confuso, que se corrigió; el contraste del cierre revisó ese retoque. Nada más impide entregar.
12. hecho: pasada de comentarios sobre el diff: el encabezado de `inFlight`, los dos de `instance.js` y el de la prueba del árbol; se quitaron los dos de la prueba que repetían razones del código.
13. hecho: `npm run ci` sobre la versión final con lo nuevo stageado, exit 0.
14. hecho: recorre el Fix, los Tradeoffs y lo que las revisiones cambiaron.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
