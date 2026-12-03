---
caso: 632
titulo: una propuesta firmada cuya propia condición de aplicar falla no tiene cómo cerrarse
estado: abierto
prioridad: media
version-detectada: 0.124.0
---

# 632 — Una propuesta firmada cuya propia condición de aplicar falla no tiene cómo cerrarse

**🔴 abierto** · detectado en 0.124.0 · prioridad **media**: no rompe nada, pero cada mes deja propuestas que cuentan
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
(kyc-aml-specialist 07, financial-controller 04, product-manager 06, change-review 03). Se revirtió el cambio y se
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
