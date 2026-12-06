---
caso: 647
titulo: la investigación pierde el informe cuando la corrida cruza la medianoche UTC
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 647 — La investigación pierde el informe cuando la corrida cruza la medianoche UTC

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: el 2026-11-24 se perdieron 28 de 52 informes, unos USD 62 de
investigación pagada, sin un aviso que lo dijera; el artifact vence a los 7 días y no se recuperan.

## Resumen

`agent-learning.yml` calcula la fecha del informe tres veces: `learn` la usa al crear `reports/<fecha>.md`, `Collect
report` la recalcula con `date -u` después de la investigación, y `research-pr` la recalcula otra vez en otro job. Si
entre una y otra cambia el día UTC, el informe existe con la fecha de ayer y se lo busca con la de hoy:

- Si la investigación misma cruza la medianoche, `Collect report` dice «El agente no escribió su informe» con el informe
  escrito al lado.
- Si la investigación termina antes y el job del PR corre después, `research-pr` dice «No llegó el informe de <cargo>:
  el artifact no trae <hoy>.md».

La consolidación tiene la misma forma: el paso que abre el PR recalcula el mes con `date -u +%Y-%m` para encontrar la
propuesta que `learn --proposal` acaba de escribir. Con el cron del 1 no cruza el mes, pero un dispatch a mano en la
última hora del mes sí.

## Reproducción

La corrida programada del 2026-11-24 (run 45506085365). El cron dice `17 13 24 * *` y GitHub la largó a las 23:00 UTC;
la matriz corre de a tres, así que la mitad cruzó la medianoche.

Sin modelo, con los pasos del workflow ejecutados en un repositorio temporal y un `date` falso que ya dice el día
siguiente, sobre `main` en 0cae267f:

```
collect exit 1 | El agente no escribió su informe; lo que haya tocado no sale de acá.
?? agents/
research-pr stamp: 2099-01-08
```

El informe era `2099-01-07.md`.

## Síntoma

En la corrida real, los 28 cargos que no publicaron informe:

- 25 con la investigación en verde y el informe subido como artifact (de 4,4 a 10,8 KB comprimidos, USD 1,36 a 3,99 cada
  uno), y `research-pr` en rojo: por ejemplo accounting-specialist, investigación de 23:00:39 a 23:06:33 del 24, que
  escribió `2026-11-24.md`; su `research-pr` arrancó a las 01:05:11 del 25 y dijo «No llegó el informe de
  accounting-specialist: el artifact no trae 2026-11-25.md».
- 3 con la investigación en rojo: kyc-aml-specialist (23:52:47 → 00:05:24), legal-counsel (23:54:36 → 00:01:05) y
  logistics-operations-manager (23:57:55 → 00:04:48). Los tres dicen «El agente no escribió su informe» y el
  `git status` de al lado muestra `?? …/reports/2026-11-24.md`.

Los 24 que llegaron corrieron la investigación después de las 00:00 UTC (ui-designer 00:54:51, treasury-analyst 00:51:40),
así que las dos fechas coincidieron.

El aviso «Informe perdido» no saltó: exige la investigación entera en verde, y los 3 de arriba la dejaron en rojo.

## Causa raíz

- `.github/workflows/agent-learning.yml:419` (sobre 0cae267f): `stamp="$(date -u +%Y-%m-%d)"` en `Collect report`, después
  de la investigación.
- `.github/workflows/agent-learning.yml:718`: lo mismo en `Open research pull request`, en otro job; y `:732` busca
  `$stamp.md` en la raíz del checkout.
- `.github/workflows/agent-learning.yml:1005` y `:1128`: `period="$(date -u +%Y-%m)"` en los dos pasos que abren el PR de
  propuesta.
- El dato ya existía: `learn` imprime la ruta del archivo que crea (`engine/cli/catalog.js:152`) y el informe la lleva en
  el nombre y en `date:`.

## Fix propuesto

La fecha nace una vez, cuando `learn` crea el archivo, y viaja con él:

- `Prepare report` toma la ruta de la salida de `learn` y la publica como salida del paso; `Collect report` la recibe en
  `REPORT` en vez de calcular la fecha.
- `research-pr` descarga el artifact fuera del checkout (`runner.temp/report`), toma el único `.md` que llega y saca la
  fecha de su nombre, comprobando que sea `AAAA-MM-DD`.
- Los PR de propuesta buscan la propuesta entre lo que cambió, sin nombrar el período; la comprobación de «una sola»
  sigue en pie.

## Tradeoffs

- El paso de preparación ahora depende de que `learn` imprima `+ <ruta>` o `= <ruta>`. Es la misma lectura que ya hace
  `Build monthly proposal from weekly reports`, y si cambia, el paso falla nombrándolo en vez de seguir sin informe.
- Si un cargo cambiara dos propuestas en la misma corrida, el PR de propuesta ahora frena con «Se esperaba una sola
  propuesta»; antes se commiteaba todo lo que cambió y el filtro por período miraba sólo una.

## Contexto de descubrimiento

Al preparar el ciclo del 2026-12-01: de la investigación del 2026-11-24 había 24 informes en `main` y 28 cargos sin
ninguno. Se descartó que los 28 hubieran decidido no publicar: desde el caso 246 todo informe que llega abre PR con
auto-merge, diga lo que diga `propone`.

## Relacionados

- 246 — todo informe abre PR, que es lo que descarta la explicación de «no había nada».
- 303 — otro caso de fecha UTC.
- El cron programado llega tarde: el del 24 salió con casi 10 horas de demora, y eso puso la corrida a caballo de la
  medianoche. No se arregla acá: con la fecha atada al archivo, la hora en que corra deja de importar.
