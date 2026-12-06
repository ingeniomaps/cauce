---
caso: 647
titulo: la investigación pierde el informe cuando la corrida cruza la medianoche UTC
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 647 — La investigación pierde el informe cuando la corrida cruza la medianoche UTC

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: el 2026-11-24 se perdieron 28 de 52 informes, unos USD 62 de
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

## Cierre

- **Fix, la fecha nace con el archivo**: se hizo. `Prepare report` publica la ruta que imprime `learn`, `Collect report`
  la recibe en `REPORT`, el artifact se descarga en `runner.temp/report` y `research-pr` saca la fecha del único
  `.md` que llega. Los dos PR de propuesta buscan la propuesta entre lo que cambió, sin el período.
- **Lo que la revisión agregó**: la comprobación de un solo `<fecha>.md` no la ejercía ninguna prueba y ahora sí; se
  quitó un `set -o pipefail` que no cuidaba nada (el fallo de `learn` ya lo frena `errexit` sobre la asignación) y la
  variable `period` que dos pruebas seguían pasando sin uso.
- **Tradeoffs**: los dos se cumplen como estaban escritos. Si `learn` deja de imprimir la ruta, `Prepare report` falla
  diciendo «learn no nombró el informe»; un cargo que cambie dos propuestas en una corrida ahora frena, y la revisión
  comprobó que en una corrida legítima no pasa (`prepareProposal` escribe un solo documento; el sello toca informes y
  registros, no propuestas).
- **El cron demorado**: no se toca. Con la fecha atada al archivo, la hora en que corra deja de importar.
- **Anotado sin caso**: el prompt de la investigación dice «el informe ya está creado» sin la ruta, que ahora existe como
  salida del paso; pasársela es una mejora opcional. Y el aviso «Informe perdido» sigue exigiendo la investigación entera
  en verde, que es por qué no avisó el 24; con este arreglo esa pérdida ya no ocurre por la fecha. La ausencia de
  `date -u` es textual: en los jobs de investigación también la cuida la prueba con el reloj falso, que atrapa cualquier
  `date`; en los de propuesta, un `date +%Y-%m` sin `-u` pasaría.

Lo que se corrió:

- Línea de base sobre `main` (0cae267f), sin modelo, con un `date` falso que ya dice el día siguiente: `Collect report`
  sale 1 con «El agente no escribió su informe» y `research-pr` calcula `2099-01-08` para un `2099-01-07.md`, los dos
  mensajes de la corrida del 24.
- `test/repo/ci-research-dates.test.js`: el informe que cruza la medianoche se recoge y se publica con su fecha; ningún
  job del ciclo contiene `date -u`; y el job del PR frena con un artifact vacío, con dos `.md` o con uno sin fecha. Las
  tres en rojo sobre el workflow anterior —la primera por estructura, sin `id: prepare`; el cruce lo muestra la línea de
  base— y en verde con el final.
- Cuatro mutaciones en una copia, las cuatro rojas: la recolección recalculando la fecha, el PR usando su reloj, la
  consolidación recalculando el mes, y sin la comprobación de un solo `<fecha>.md`.
- `Prepare report` con el `ops learn` real, en una copia: `report=agents/roles/system/accounting-specialist/learning/reports/2026-12-06.md`.
- Corrida real en GitHub sobre la rama, `gh workflow run agent-learning.yml --ref fix/647-research-date-across-days -f
  agent=kyc-aml-specialist -f phase=research` (run 47596647666): `Prepare report` imprimió `+ …/reports/2026-12-06.md`,
  `Collect report` recibió esa ruta en `REPORT`, el artifact subió (14.430 bytes), `download-artifact` lo dejó en
  `/home/runner/work/_temp/report`, el job del PR sacó la fecha del nombre, empujó la rama y abrió el PR #1085, que se
  cerró sin mergear. El paso terminó en rojo al armar el auto-merge: «Protected branch rules not configured for this
  branch», porque la base era la rama del arreglo y no `main`, que sí tiene reglas. La corrida costó USD 6,66.

Lo que el enunciado no preveía: los 3 cargos que se creían caídos por otra cosa (kyc-aml-specialist, legal-counsel,
logistics-operations-manager) son el mismo defecto, dentro del job de investigación; y la consolidación tenía la misma
forma.

**Sin probar:** una corrida real que cruce la medianoche UTC, que no se puede provocar en GitHub; lo cubren las pruebas
con el reloj falso. Y el auto-merge contra `main` con el job nuevo: la corrida real se hizo contra la rama del arreglo.

### Lista de cierre

1. hecho: línea de base con el reloj al día siguiente sobre 0cae267f, los dos mensajes de la corrida del 24.
2. hecho: rama `fix/647-research-date-across-days`.
3. hecho: las pruebas nuevas en rojo sobre el workflow anterior y en verde con el final.
4. hecho: cuatro mutaciones en una copia, las cuatro rojas.
5. hecho: quita el cálculo de la fecha en cuatro pasos; la aserción de ausencia (ningún `date -u` en los cuatro jobs) se vio en rojo devolviéndolo.
6. hecho: corrida real en GitHub sin dobles; la recolección y el PR usaron la fecha del archivo, no un cálculo.
7. hecho: el sistema externo es GitHub Actions y la corrida real se hizo ahí; la medianoche no se puede provocar y queda en «Sin probar».
8. hecho: la corrida real fue sobre 17f6a009, el workflow final; después cambiaron sólo este cierre y el CHANGELOG.
9. no aplica: no coordina runners, raíces ni ramas; los dos jobs que se desencontraban corrieron los dos, en la prueba y en GitHub.
10. hecho: dependían la salida `stamp` de `Collect report` (sin consumidores), la descarga en la raíz del checkout (nada más la usaba) y `$period` en los PR de propuesta (sólo el filtro y el mensaje); tres pruebas actualizadas.
11. hecho: revisión independiente del diff entero sin nada que impida entregar; lo que cambió después se revisó en el contraste de este cierre.
12. hecho: pasada de comentarios sobre el diff; la puerta de comentarios repetidos encontró uno en dos pruebas y se quitó.
13. hecho: `npm run ci` con los archivos stageados, 2003 de 2003, exit 0.
14. hecho: recorre el Fix propuesto, los Tradeoffs, el contexto del cron y lo que la revisión agregó.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en el CHANGELOG de 0.125.0.
