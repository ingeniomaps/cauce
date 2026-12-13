---
caso: 585
titulo: una fila sin fecha de gate-known-red sigue contando después de 0.125.0
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 585 — Una fila sin fecha de `gate-known-red` sigue eximiendo el gate después de la versión que lo anunció

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: es la segunda mitad de la deprecación del 560, la que borra
la forma vieja. Sin ella, una exención sin fecha no vence nunca, que es el defecto que el 560 vino a cerrar.

**Reabierto el 2026-12-13: la 0.126.0 se abrió en el CHANGELOG** con el PR del piso de Node (#1130), y era la
condición de `reabrir-si`. Lo decidió la persona, para que entre en esa minor. Hasta acá estuvo aplazado hasta que se
abriera la 0.126.0, la minor siguiente a 0.125.0. Un patch no alcanzaba: el 560 anunció en 0.125.0 que una fila sin fecha deja de
contar «en la minor siguiente», y lo dice el aviso de `check`. Construirlo antes rompería la promesa del aviso: las
instancias tienen esta versión entera para ponerle fecha a sus filas. Lo decidió la persona el 2026-11-27, al aceptar
la recomendación de aplazarlo.

## Resumen

Desde el 560, `planning/gate-known-red` declara `<raíz>: <gate> — <motivo> · vence AAAA-MM-DD`. Una fila sin
`· vence` todavía cuenta, y `check` avisa que «no dice cuándo vence». El comentario de `engine/core/known-red.js:13`
dice que deja de contar en la minor siguiente a 0.125.0, y nada en el código lo hace: cuando salga esa minor, la fila
sin fecha va a seguir eximiendo el gate igual que hoy.

## Reproducción

Con el motor de la rama de 0.125.0 (`df46a662`), `node --test test/hooks/known-red.test.js`: la prueba «un rojo
declarado vence…» pide que la fila `app: build — sin fecha` siga en `entries`, y que `verify` no frene el gate de
`app: test — suite rota`, también sin fecha (`test/hooks/known-red.test.js:76-100`). Es lo
correcto para 0.125.0. Lo que falta es lo de después, y no tiene nada que lo recuerde.

## Fix propuesto

En la minor siguiente a 0.125.0:

- `readKnownRed` deja de devolver en `entries` la fila sin fecha, y la pasa a `errors` con la forma que lleva.
- `verify` la trata como no declarada: el gate frena, y el bloqueo dice que la fila no tiene fecha.
- Se cambia el aviso de `check` y el comentario de `known-red.js:13`.
- Las filas con fecha mal escrita o con «· vence» en el motivo hoy se guardan con `expires: ''` para seguir contando
  (`engine/core/known-red.js:51-60`, «una errata no apaga la exención en silencio»), y la prueba afirma
  `['typecheck', '']` en `entries`. El fix decide qué pasa con ellas: si también dejan de contar, se ajustan ese
  comentario y esa aserción.

Prueba: una fila sin fecha frena en `verify` y es error en `check`. Mutación: devolverla en `entries`, y la prueba se
pone roja.

## Tradeoffs

- Una instancia que no le puso fecha a sus filas ve frenar gates que antes pasaban. El aviso de `check` en toda la
  0.125.0 es lo que lo vuelve aceptable, y la nota de la versión tiene que decirlo como cambio que rompe.

## Contexto de descubrimiento

El contraste del cierre del 560, el 2026-11-27: su cierre decía «lo hace la minor siguiente, y este caso lo nombra»,
y R15 pide que la marca que manda algo a otra parte apunte a una unidad que exista.

## Relacionados

- 560: el vencimiento, y el anuncio de esta deprecación.
- 241: `gate-known-red`.
