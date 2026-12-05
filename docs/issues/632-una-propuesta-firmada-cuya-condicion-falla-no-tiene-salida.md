---
caso: 632
titulo: una propuesta firmada cuya propia condición de aplicar falla no tiene cómo cerrarse
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.124.0
---

# 632 — Una propuesta firmada cuya propia condición de aplicar falla no tiene cómo cerrarse

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **media**: no rompe nada, pero cada mes deja propuestas que cuentan
como pendientes sin que haya nada que hacer con ellas, que es el ruido que el 142 vino a sacar.

## Resumen

Una propuesta mensual puede escribir en «Evaluación» una condición para aplicarse: «re-correr el caso X y comprobar
que …; si no, no se aplica». Se firma con esa condición adentro. Al aplicarla se re-corre X, y si la condición no se
cumple, lo que la propia propuesta firmada decide es no aplicar el cambio.

El motor no tiene esa salida. Archivar se niega sobre una firmada (`engine/agents/learning-seal.js:153`), sellar con
`--applied` dice «aplicada» sobre algo que se revirtió, y con `--unchanged` dice que se decidió no cambiar nada, que
tampoco es lo que pasó: se decidió cambiar y la medición lo frenó. Lo único que queda es dejarla firmada y sin
aplicar, con una nota a mano, y que la propuesta del período siguiente la retome como revisión.

## Reproducción

Pasó con el ciclo de 2026-12: de 26 propuestas firmadas, cuatro no cumplieron su condición al re-correr
(kyc-aml-specialist 07, financial-controller 04, product-manager 06, change-review 03), y una quinta se vio después
del sello (ver «Cierre»). Se revirtió el cambio y se
intentó archivarlas desde la raíz del repositorio:

```
$ CAUCE_OWNER="@ingeniomaps (Manuel Pinzon)" node engine/cli/ops.js learn kyc-aml-specialist --archived \
    --period 2026-12 --reason "Firmada pero no aplicada: al re-correr 07-sin-coincidencias con el cambio, …"
2026-12.md está firmada: lo que sigue es aplicarla con agent-promote, no archivarla. Archivar es para lo que se miró y no cambia nada.
$ echo $?
2
```

Igual con las otras tres, `change-review` con `--flow`.

## Qué falta

Un destino para «firmada, aplicada, medida, y su condición falló»: que quede fuera del contador de pendientes, que
`learning/HISTORY.md` diga qué caso falló y que el informe siguiente lo lea como hallazgo y no como cosa ya decidida.

## Fix propuesto

Que `archive` acepte una firmada cuando trae `--reason` y la propuesta tiene una condición en «Evaluación», o un estado
propio (`not-applied`) que `seal` escriba con su motivo. Cualquiera de los dos se decide antes de construir: el
primero reusa el camino de archivar y su lectura en `discardedProposals`; el segundo distingue «no pasó la medición»
de «se descartó».

## Tradeoffs

Abrir archivar sobre firmadas es lo que la guarda de la línea 153 evita a propósito: que una propuesta autorizada
desaparezca sin ejecutarse. La salida nueva tiene que exigir la evidencia —qué caso, qué corrida— para no volver a ser
esa vía.

## Cierre

Se recorrió el caso entero, con la decisión de la persona del 2026-12-03: la forma es `--archived --not-applied`.

- **Qué falta, fuera del contador de pendientes**: se hizo. `ops evaluate` dejaba de pedir aplicarla; medido sobre las
  cuatro propuestas reales, antes y después (abajo).
- **Qué falta, `HISTORY.md` dice qué caso falló**: se hizo. La fila lleva la decisión `no aplicada` y el caso con su
  motivo; el documento, la línea `- Motivo:` entera.
- **Qué falta, el informe siguiente lo lee como hallazgo**: se hizo. `discardedProposals` marca la no aplicada y
  `decided()` (`engine/agents/learning.js`) la lista en un bloque propio, «el hallazgo sigue abierto», sin el «no
  vuelvas a recomendar» de lo descartado. La primera revisión lo encontró mezclado con los descartes.
- **Fix propuesto**: se hizo distinto. Ni `--reason` a secas ni un estado nuevo: `ops learn <cargo> --archived
  --not-applied --case <id> --reason "…"`, que reusa archivar y su lectura, y la marca va en el motivo (`No aplicada:`).
  Un estado nuevo pedía tocar a todo lector de `status:`.
- **Tradeoff, la evidencia —qué caso, qué corrida—**: el caso, se hizo y más: tiene que existir en el cargo y estar
  nombrado en la «Evaluación» **firmada** —con huella intacta, leída como la lee `fingerprint`, sin cortar en un título
  dentro de un bloque ni contar una segunda «Evaluación»—. La corrida, se decidió que no: los registros de la re-corrida
  que falló no se commitean, porque el cambio se revierte con ellos, así que exigirlos dejaba la salida sin poder
  usarse. Lo que mostró va en `--reason`, que es obligatorio.
- **Tradeoff, que una autorizada no desaparezca sin ejecutarse**: archivar una firmada sin `--not-applied` sigue
  negado, y `agent-promote` se niega a aplicar una archivada.
- **Lo que el enunciado no preveía**:
  - El camino habitual sella `applied` antes de re-correr, y ahí archivar se niega. El mensaje nombra qué revertir —el
    cambio, la fila, el sello y su entrada en el CHANGELOG— y AGENTS.md lo documenta. Lo encontró la primera revisión.
  - El `HISTORY.md` de change-review traía una tabla vacía con otras columnas, y `appendHistory` abría una segunda. Se
    quitó la vacía en el commit que cierra las cuatro. Es el único recorrido con ese encabezado.
  - Anotados sin caso propio, preexistentes o de borde: la fila de HISTORY se corta a 160 caracteres (el motivo entero
    queda en el documento); un `--archived --reason "No aplicada: …"` común se leería como no aplicada; `includes(id)`
    acepta un id que sea prefijo de otro nombrado (hoy ningún id del catálogo lo es); una firma vieja, sin huella,
    acepta una «Evaluación» editada después, igual que `checkSignature`.

Lo que se corrió, guardado en el scratchpad de la sesión, fuera del repositorio:

- Línea de base: el motor de `main` sobre la propuesta real de kyc-aml-specialist, `learn --archived`: «2026-12.md está
  firmada: lo que sigue es aplicarla con agent-promote, no archivarla…», exit 2.
- Las 12 pruebas nuevas contra el motor de `main`: las 12 en rojo (`learning-not-applied.test.js` entera y «una
  propuesta archivada no se aplica»); con el arreglo, en verde.
- 17 mutaciones en una copia, rehechas juntas sobre el código final, las 17 rojas, cada una por la prueba que la nombra:
  las dos guardas de firmada, sin caso, sin existencia del caso, sin motivo, sin huella, sin «Evaluación» nombra,
  cortar en el bloque, re-entrar en una segunda «Evaluación», sin el corte en «Aprobación humana», sin quitar `.md`, la
  fila que repite «No aplicada», la decisión `archivada`, el mensaje de aplicada, el informe sin separar, las banderas
  sueltas y el corte de `agent-promote`.
- La prueba real, en la rama `proof/632` (la del ciclo de 2026-12 con el arreglo mergeado): las cuatro propuestas que no
  cumplieron —kyc-aml-specialist `07-sin-coincidencias`, financial-controller `04-forecast`, product-manager
  `06-criterion-without-oracle` y el recorrido change-review `03-nothing-to-review-against`, con `--flow`— cerradas con
  el comando, las cuatro exit 0, quitando antes las notas y filas escritas a mano. Después: `status: archived`, la fila
  `no aplicada`, la huella de las cuatro intacta (`checkSignature` → `true`), el aviso «firmada(s) sin aplicar … falta
  `agent-promote`» de `evaluate` presente en las cuatro antes —el recorrido con `--flow`— y ausente después, y el informe preparado sobre una copia
  con el bloque «se firmaron y no se aplicaron … el hallazgo sigue abierto» y sin la propuesta entre lo descartado.
- Cuatro pasadas de revisión independiente; la última, acotada a cómo se lee «Evaluación», sin nada que impida entregar.
- `npm run ci` sobre la rama del arreglo y sobre `proof/632`, que trae además el docs final: 2012 de 2012, exit 0.
- `agent-promote` real sobre kyc-aml-specialist en `proof/632`, con el workflow renderizado desde esa rama (el de
  `.claude/workflows/` era anterior al corte): un agente, 90k tokens. La firma leyó `status: archived`, `approved: false`
  y `- Estado: archivada`, y el recorrido paró con `archivada` sin aplicar nada; `git status` del árbol, limpio después.
  El corte por estado va antes que el de firma y fue el que disparó; con la firma leída como no aprobada, el de firma
  también habría parado.

- El camino de revertir después del sello, recorrido a mano en `proof/632` con una quinta, machine-learning-engineer: la
  revisión de esa rama encontró que su caso 03 cumplía la refutación de su «Evaluación» y `agent-promote` ya la había
  sellado `applied`. Se deshizo a mano el cambio que la había aplicado y se corrió el comando con `--case 03-unlicensed-training-data`:
  exit 0, `status: archived`, la fila `no aplicada` y `--check-signature` exit 0. Lo que no se preveía: revertir después
  del sello deja vencidos los veredictos del cargo aunque su `SKILL.md` vuelva al texto ya medido, porque
  `test/repo/verdicts.test.js` fecha el contrato por el último commit que lo toca (`engine/agents/evaluations.js:161`);
  se declaró en `UNMEASURED` con esa razón.

**Sin probar:** la re-evaluación del cargo cerrado después del sello, que quedó declarado en `UNMEASURED`.

### Lista de cierre

1. hecho: la reproducción del caso y la misma corrida con el motor de `main` sobre la propuesta real, exit 2.
2. hecho: rama `fix/632-signed-proposal-not-applied`.
3. hecho: las 12 pruebas nuevas, las 12 en rojo contra el motor de `main` y en verde con el arreglo.
4. hecho: 17 mutaciones en una copia sobre el código final, las 17 rojas. Tres habían sobrevivido en vueltas
   anteriores y se contestaron: comprobar `--case` por regex sobraba (la existencia del archivo ya lo frena) y se quitó;
   el texto de la fila y el corte en «Aprobación humana» sumaron su prueba.
5. hecho: cambia lo que hace archivar y lo que lee el informe; antes y después lado a lado sobre las mismas propuestas
   (`exit 2` contra `exit 0`, el aviso de `evaluate` presente y ausente). La aserción de ausencia del «no vuelvas a
   recomendar» se vio en rojo sola, con una mutación que deja el bloque nuevo y le devuelve esa frase («ni le pide no
   recomendarla»).
6. hecho: las cuatro propuestas reales del ciclo, sin dobles; se midió que el aviso de pendiente se fue, no sólo que
   apareció el estado.
7. hecho: `agent-promote` real sobre kyc-aml-specialist archivada: su agente de firma leyó `status: archived` y el
   recorrido paró con `archivada`, sin tocar el árbol. Lo demás no depende de un modelo.
8. hecho: la prueba real corrió con el código final; abajo, lo que no corrió («Sin probar»).
9. no aplica: el cambio no coordina runners, raíces ni ramas. Se corrió igual sobre las dos clases —tres cargos y un
   recorrido con `--flow`—, del recorrido con un solo ejemplar.
10. hecho: dependían `discardedProposals` y `decided()` (el informe), `agent-promote` (no aplicar una archivada), el
    mensaje de archivar una firmada, AGENTS.md, README y la ayuda de `ops`; los lectores de la columna «Decisión» de
    HISTORY: sólo `learning-seal.js`. Sin cambio: `CLOSED` de `learning-files.js`, que ya cuenta `archived` como
    cerrada, y `agent-learning.yml`, que invoca `learn --archived` sin las banderas nuevas.
11. hecho: cuatro pasadas; cada hallazgo que impedía entregar se arregló y la pasada siguiente revisó lo que cambió; la
    cuarta, sin nada que impida entregar. Lo menor, anotado arriba.
12. hecho: pasada de comentarios sobre el diff entero; cada uno es un porqué y no repite otro.
13. hecho: con este cierre stageado, 2010 de 2012. Uno, la lista de cierre por este mismo punto pendiente. El otro, la
    prueba de tiempo de `test/hooks/removal-boundary.test.js` («tardó 3306 ms»), con otra suite corriendo en la máquina:
    sola pasó 3 de 3, y la rama no toca `engine/hooks`. En `proof/632`, sin el cierre, 2012 de 2012, exit 0.
14. hecho: este cierre recorre Resumen, Qué falta, Fix propuesto y Tradeoffs, también lo que no dejó diff.
15. hecho: nombra lo corrido, lo no previsto y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, la versión abierta, con su entrada
    en el CHANGELOG.
