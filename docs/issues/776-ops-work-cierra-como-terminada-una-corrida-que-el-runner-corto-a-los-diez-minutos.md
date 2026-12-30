---
caso: 776
titulo: ops work cierra como terminada una corrida que el runner cortó a los diez minutos
estado: resuelto
prioridad: alta
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 776 — `ops work` cierra como terminada una corrida que el runner cortó a los diez minutos

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **alta**: una construcción que tarda más de diez minutos se
corta a mitad, y el registro dice que terminó bien.

## Resumen

`claude -p` espera diez minutos, desde su último turno, lo que quedó en segundo plano; después lo corta y sale con 0.
`/autobuild` es un recorrido en segundo plano, así que lo corta a mitad. `ops work` no levanta ese tope ni avisa que hace falta, y
anota la corrida como `finished`.

## Reproducción

Una instancia con `work.launch` en `claude -p {prompt} … --output-format json`, sin
`CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` en el entorno, y una tarea `[lite]` que cree un proyecto nuevo:

```bash
node tools/ops.js work .
```

## Síntoma

Medido el 2026-12-29 con Claude Code 2.1.358:

```
Background tasks still running 10m after the last turn (workflow "Triage → Pick → …"); stopping them. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely.
```

- La corrida empezó 11:46:03Z y cerró 11:56:09Z, con `"event":"finished"`, `"exit":0`, `"phase":"Build"` y `"stop":""`.
- El WIP quedó en `phase: Build` sin ningún paso tildado, con archivos del producto escritos y sin commitear.
- `ops work` siguió con la vuelta siguiente. Acá la frenó el tope de tokens; sin eso habría relanzado.

Reproducido el 2026-12-29 sin gastar modelo, con el lanzador falso de `test/cli/work.test.js` saliendo con 0 y dejando el WIP en
`Build` sin pasos tildados:

```
"event":"finished","exit":0,"phase":"Build","stop":""      (primera vuelta)
"event":"finished","exit":0,"phase":"Build","stop":""      (segunda: relanzó)
"stop":"cobrar no avanzó en la última vuelta: queda para una persona"   exit 1
```

O sea que gasta dos corridas antes de parar. Si el corte llega con algún paso tildado, la vuelta siguiente retoma y sigue.

**Una consecuencia más.** Si lo que se corta es el retrabajo de una tarea devuelta, ese `finished` consume la devolución. Una
función con `wakeOn: ["returned"]` no la retoma más, y `ops work` sale con 0:

```
"stop":"constructor no despierta con task (wakeOn)","trouble":false
```

## Causa raíz

- `engine/cli/work.js` → `launchOne` arma el entorno con `CAUCE_RUNNER`, `CAUCE_FUNCTION` y `CAUCE_RUN`, sin el techo.
- Nada le dice a la persona que hace falta: ni `template/planning/delivery/autonomous.md`, cuyo ejemplo de `work.launch` cae en
  esto, ni la clave `launch` del schema. En lo que viaja sólo lo declara `automatization/github/cauce-learning.yml`, por el 230.
- El banco del 744 lanzaba con esa variable en 0 puesta a mano, así que no lo vio.
- `engine/cli/runs.js` → `finish` decide `finished` sólo por el exit, y `loop` no mira si la tarea se entregó.
- El corte no tiene otra señal. **Documentado** (code.claude.com, `env-vars` y `headless`, consultadas el 2026-12-29): el techo es
  600000 ms por defecto y 0 no tiene límite; la forma de saberlo es una línea de stderr que empieza con `Background tasks still
  running`, con exit 0. Ningún campo del JSON lo dice.

**Hoy se evita** sin cambiar el motor, y se comprobó que la variable llega al lanzador: con `work.launch` empezando en
`["env", "CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=7200000", "claude", …]`, o exportándola antes de `ops work`.

## Fix propuesto

1. **`ops work` pone el techo si nadie lo puso**, en dos horas: el valor por defecto va antes de `process.env`, así que manda lo
   que la persona haya exportado o escrito en `launch`. Arregla las instancias que ya existen sin que toquen su configuración, y
   otro runner ignora la variable. `autonomous.md` dice cómo cambiarlo.
2. **Una construcción que sale con 0 y no entregó se anota `interrupted`**: su WIP no quedó en `Review`. No depende del runner
   ni de leer su stderr.
3. **`blocked` también consume la devolución.** Sin esto, el punto 2 revierte una decisión del 744: un retrabajo que termina sin
   mover nada volvería a lanzarse en cada encendido.

Los tres se probaron juntos en una copia: la reproducción da `interrupted` en las dos vueltas, la devolución cortada se retoma, y
`work.test.js` y `runs.test.js` siguen en verde. Con el 1 y el 2 solos, se pone roja «un retrabajo terminado sí consume la
devolución».

Se descartó que `check` avise si falta la variable: no ve lo que la persona exporta al correr `ops work`, así que avisaría de más.

**Para cerrarlo hace falta una sesión real**: un `ops work` con Claude Code y el techo bajado, para ver el corte y el
`interrupted`; y una construcción de más de diez minutos que llegue a `Review`.

## Decisión tomada

El techo: **dos horas**, decidido el 2026-12-29. La otra opción era 0. Dos horas es el mismo tope
que ya tiene el hook del shell (772), y un recorrido colgado termina solo. El 230 también eligió un número y no 0.

## Tradeoffs

- Con 0, un recorrido colgado no termina nunca y deja tomado el candado de `ops work`. Con dos horas, lo deja tomado dos horas.
- El motor nombra una variable de un solo runner. Es una línea, y los otros la ignoran.
- Una parada legítima de `autobuild` que deja el WIP en `Build` también queda `interrupted`. Es cierto —no se entregó— pero no
  distingue un corte de una parada: `ops work` no recibe el motivo.
- Una corrida que ya no se corta gasta más: el 777 aparece antes. Van juntos.

## Contexto de descubrimiento

La primera corrida del piloto (745).

## Relacionados

- 230 — el mismo corte en el workflow de aprendizaje.
- 744 — `ops work`, y la decisión sobre qué consume una devolución.
- 777 — la reserva que deja esa misma corrida.

## Cierre

**`ops work` espera dos horas lo que quedó en segundo plano, y una construcción que no deja la tarea en `Review` se anota
`interrupted`.** El valor de la persona manda sobre el del motor.

**Medido el 2026-12-29 con Claude Code 2.1.358, en un banco con `autobuild` real:**

| Corrida | Techo | Duró | Cómo quedó |
|---|---|---|---|
| construcción, cortada con el WIP a medias | 5 min, exportado | 5 min 6 s | exit 0, `interrupted`, `Build` |
| la misma, retomada en otro encendido | el del motor | 5 min 54 s | `finished`, `Review` |
| su revisión | el del motor | 12 min 9 s | `finished`, aprobada, sin corte |
| construcción, cortada antes del WIP | 40 s, exportado | 46 s | exit 0, `interrupted`, y `ops work` paró con 1 |
| la misma, relanzada | el del motor | 8 min 17 s | `finished`, `Review` |
| su revisión | el del motor | 12 min 13 s | `finished`, aprobada, sin corte |
| construcción larga, en un producto cuyas pruebas tardan 300 s | el del motor | 16 min 7 s | `finished`, `Review` |

**El techo lo prueban las dos revisiones**: cerraron su turno y esperaron 11 min 47 s y 11 min 51 s en segundo plano, donde el
runner antes cortaba a los diez. La construcción de 16 minutos llegó a `Review`, pero esperó con el turno abierto, así que no lo
prueba.

Las siete corridas costaron USD 25,85. En los dos cortes, Claude Code escribió en stderr la línea
`Background tasks still running …` y salió con 0.

**El fix, parte por parte:**

- **El techo:** hecho. `autonomous.md` dice cómo cambiarlo.
- **La anotación:** hecho, con una bandera nueva, `ops runs finish --undelivered`, que un lanzador propio también puede usar.
- **`blocked` consume la devolución:** hecho, pero sólo si la corrida salió con 0. Un runner que falla —sin cuota, por ejemplo—
  la deja pendiente, como antes.

**La consecuencia de la tarea devuelta queda resuelta si el corte llegó con algo avanzado.** Si no avanzó nada, `ops work` para con 1
la primera vez y queda para una persona; una función que sólo despierta con `returned` no la retoma sola.

**Los tradeoffs, uno por uno:** el candado tomado hasta dos horas por un recorrido colgado, y la variable de un solo runner, se
aceptan; una parada legítima también queda `interrupted`, y está dicho en la guía; y que una corrida gaste más es el 777, que sale
en la misma versión.

**Lo que el enunciado no preveía:** el corte puede llegar antes de que exista el WIP. La primera versión del arreglo lo anotaba
`finished`; lo encontró la revisión.

**Lo que queda abierto a sabiendas:** una revisión cortada con exit 0 se sigue anotando `finished`; y un retrabajo que tilda un
paso y deja una acción humana conserva el WIP: la vuelta siguiente no avanza, para y consume la devolución, así que resuelta la acción
`returned` no lo retoma. Lo segundo pasa igual con el motor anterior.

**Medido después del cierre, el mismo 2026-12-29**, con el motor de `main` (`26f9313e`), en un banco nuevo con la cuenta sin
tope de tokens y un producto cuyas pruebas tardan 240 segundos:

| Corrida | Techo | Duró | Cómo quedó |
|---|---|---|---|
| construcción larga | el del motor | 12 min 22 s | `finished`, `Review` |
| revisión, con un error sembrado en la rama | el del motor | 2 min 13 s | `finished`, `returned`: la tarea vuelve a `Build` |
| el retrabajo, cortado con el arreglo escrito y sin commitear | 4 min, exportado | 4 min 6 s | exit 0, `interrupted`, `Build` |
| el retrabajo, en otro encendido | el del motor | 10 min 10 s | `finished`, `Review`, con el arreglo commiteado |

La construcción pasó 12,1 minutos seguidos con el turno cerrado y no se cortó. En las dos del retrabajo, la función
declaraba `"wakeOn": ["returned"]`: la devolución siguió pendiente después del corte. Costaron USD 10,56.

**Sin probar:** en sesión, un corte a las dos horas; los otros runners; Windows y macOS.

### Lista de cierre

1. hecho: la reproducción de arriba, y contra el motor anterior 5 pruebas de `work.test.js` y una de `runs.test.js` en rojo.
2. hecho: rama `fix/776-work-ceiling-and-reserve`, junto con el 777.
3. hecho: cinco pruebas nuevas en `work.test.js` y una en `runs.test.js`. «un retrabajo que falló sin arrancar» ya pasaba, y la
   pone en rojo su mutación.
4. hecho: seis mutaciones de este caso, cada una en su copia: sin techo, techo que pisa a la persona, sin la bandera, `finish` que
   la ignora, `blocked` que no consume y `blocked` que consume siempre. Las seis en rojo.
5. hecho: cambia lo que se anota: `finished` antes e `interrupted` ahora, sobre el mismo corte.
6. hecho: un banco con el paquete del motor congelado, sin dobles.
7. hecho: Claude Code real: dos cortes, dos esperas de más de diez minutos sin corte, y la construcción larga que pedía el caso, que
   llegó a `Review` sin ejercitar el techo.
8. hecho: las corridas desde el corte de 40 s son con el código final. Las tres primeras son de antes de los arreglos de la
   revisión, que no tocan el techo.
9. hecho: dos funciones en la misma máquina, y dos cortes en momentos distintos.
10. hecho: quien lee `finished` o `interrupted`: `runs.js`, `work.js` y la documentación. `trails.js` sólo nombra el archivo.
11. hecho: un revisor independiente, en dos pasadas. La primera encontró dos cosas que impedían entregar y se corrigieron; la
    segunda, ninguna.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` con todo lo del cambio stageado y sin la configuración global de git: 3.040 en verde, exit 0.
14. hecho: tabla, fix, consecuencia, tradeoffs y decisión, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en los dos lugares, y su entrada en el CHANGELOG de 0.128.1.
