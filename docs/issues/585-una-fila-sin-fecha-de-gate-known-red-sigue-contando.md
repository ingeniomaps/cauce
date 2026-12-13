---
caso: 585
titulo: una fila sin fecha de gate-known-red sigue contando después de 0.125.0
estado: resuelto
resuelto-en: 0.126.0
prioridad: media
version-detectada: 0.125.0
---

# 585 — Una fila sin fecha de `gate-known-red` sigue eximiendo el gate después de la versión que lo anunció

**🟢 resuelto en 0.126.0** · detectado en 0.125.0 · prioridad **media**: es la segunda mitad de la deprecación del 560, la que borra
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
`app: test — suite rota`, también sin fecha (`test/hooks/known-red.test.js`, en esa misma prueba). Es lo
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

## Cierre

- **`readKnownRed` deja de devolver en `entries` la fila sin fecha y la pasa a `errors`**: se hizo
  (`engine/core/known-red.js`). Además va a una lista nueva, `undated`, para que `verify` pueda nombrarla al frenar.
- **`verify` la trata como no declarada y el bloqueo dice que no tiene fecha**: se hizo (`engine/hooks/verify.js`,
  `verifyGates`). El gate frena y la línea dice «<gate> está declarado en rojo sin una fecha de vencimiento que se lea,
  y así no cuenta».
- **El aviso de `check` y el comentario de `known-red.js`**: se hizo. El aviso «no dice cuándo vence … deja de contar
  en la minor siguiente» salió de `engine/cli/validate.js`, y en su lugar la fila es un error de `check`. El comentario
  dice desde qué versión no cuenta.
- **Qué pasa con la fecha mal escrita y con «· vence» en el motivo**: se decidió que tampoco cuentan, por la misma razón
  que la fila sin fecha: sin una fecha que se lea no hay cuándo vencer. Lo que el 560 cuidaba con contarlas —«una
  errata no apaga la exención en silencio»— ya no aplica, porque no es en silencio: `check` las marca como error y
  `verify` las nombra al frenar. La aserción `['typecheck', '']` se reemplazó por la de `undated`.
- **Prueba y mutación que pedía el caso**: se hizo; abajo.
- **Tradeoff, la nota de la versión tiene que decirlo como cambio que rompe**: se hizo, en la entrada de 0.126.0.

Lo que el enunciado no preveía:

- `test/hooks/verify-bounded.test.js` declaraba `app: verify — roto desde antes`, sin fecha, y esperaba que no frenara.
  Se le puso fecha: lo que esa prueba mide es que un rojo conocido como `verify` no frene, no la forma vieja.
- Las tres primeras pruebas de `known-red.test.js` usaban filas sin fecha para medir otra cosa (declarado contra no
  declarado, errores de forma, el listado de `check`). Se les puso fecha; sin eso pasaban a medir este caso.
- `template/planning/OPERATING.md`, que reciben las instancias, decía lo de 0.125.0. Ahora dice que sin fecha, o con
  una que no se lee, la línea no cuenta, desde 0.126.0.

Lo que se corrió:

- Banco real (`bench585.js` del scratchpad): una instancia con un commit por el guard `verify`, sin dobles, con tres
  filas —`test` sin fecha, `lint` con `vence 2026-13-40`, `build` con `vence 2099-01-01`—, y `check` sobre una instancia
  de `init`. Antes, con el motor de `41518da6`: `verify` pasó, y `check` dio la fila sin fecha como dos avisos.
  Después: `verify` frenó por `test` y por `lint`, cada uno con «está declarado en rojo sin una fecha de vencimiento
  que se lea», y no por `build`; `check` dio las dos filas como errores y ningún aviso de `gate-known-red`.
- `node --test test/hooks/known-red.test.js`: 6 de 6 antes del cambio con las pruebas viejas; con las nuevas, 2 en
  rojo antes del arreglo y 6 de 6 después.
- Tres mutaciones en una copia de `ops copy`, corrida en verde antes de mutar: la fila sin fecha vuelve a contar → 2 en
  rojo (incluida la de ausencia del aviso viejo en `check`); la fecha mal escrita vuelve a `entries` → 1 en rojo;
  `verify` sin nombrar la fila sin fecha → 1 en rojo.

Lo que la revisión independiente anotó, sin nada que impida entregar:

- La aserción de ausencia «deja de contar en la minor siguiente» no se pone roja devolviendo el bloque quitado de
  `cli/validate.js`, porque ese bloque quedó inalcanzable: `entries` ya no trae filas sin fecha. Las dos aserciones de
  ausencia sí se ponen rojas devolviendo lo que de verdad se quitó, que es la fila sin fecha en `entries` (mutación 1).
- Una fila que termina en `· vence` sin fecha recibe el mensaje «el vencimiento va al final de la línea», que apunta a
  otra cosa. El texto ya estaba así antes; la fila igual es error y no cuenta. Se anota y no se cambia acá.
- `check` falla en una instancia con filas sin fecha, y con él `ops done`, que lo corre al terminar: lo dice la entrada
  del CHANGELOG. La segunda revisión encontró que la entrada nombraba también `onboard`, que no corre `check`, y se
  corrigió.

**Sin probar:** una instancia real de una empresa con filas viejas, que no hay acá; el banco la reproduce con `init`.

### Lista de cierre

1. hecho: con el motor de `41518da6`, el banco dio `verify` en verde con una fila sin fecha y otra con fecha imposible, y `check` con avisos (`585.before.txt`).
2. hecho: rama `fix/585-undated-known-red`, apilada sobre `feat/node-floor-check`, que es la que abre la 0.126.0.
3. hecho: las pruebas nuevas, 2 en rojo antes del arreglo y 6 de 6 después.
4. hecho: tres mutaciones en una copia de `ops copy`, corrida en verde antes de mutar, las tres rojas.
5. hecho: quita el aviso viejo de `check` y que la fila sin fecha cuente; las aserciones de ausencia se vieron rojas con la mutación 1, y el banco tiene la salida de antes y la de después lado a lado.
6. hecho: `verify` real sobre un commit y `check` real sobre una instancia de `init`, sin dobles; se midió que el aviso viejo y la exención se fueron.
7. no aplica: no depende de un modelo, un runner ni un sistema externo.
8. hecho: banco y pruebas con el código final; el cambio posterior a la revisión fue un comentario y el CHANGELOG.
9. no aplica: no coordina nada entre runners, raíces ni ramas.
10. hecho: dependían `cli/validate.js`, `hooks/verify.js`, `template/planning/OPERATING.md`, `verify-bounded.test.js` y tres pruebas de `known-red.test.js`; se corrigieron. `done` y `done-review` llaman a `check` y quedan dichos en el CHANGELOG.
11. hecho: dos revisiones independientes. La primera, del código, sin nada que impida entregar; la segunda, del comentario y el CHANGELOG, encontró que la entrada nombraba `onboard`, que no corre `check`, y se corrigió.
12. hecho: pasada de comentarios sobre el diff; el del medio de `readKnownRed` repetía la razón del encabezado y se recortó.
13. hecho: en parte. `npm run ci` con `GIT_CONFIG_GLOBAL=/dev/null` sobre el árbol final y sobre `41518da6`, en la misma máquina, termina en rojo en los dos (64 fallas en la base) por fallas de este entorno (sin el CLI de codex, entre otras), así que la cobertura no se midió en ninguno: la mide el CI del PR. La primera corrida final agregó una, de comentarios: la prueba repetía una oración del encabezado de `known-red.js`, y se recortó. La segunda agregó tres que pasan solas (`tasks-closing`, `tasks-launch` y `machine-bound`, esta última tres veces seguidas) y ninguna lee `gate-known-red`.
14. hecho: este cierre recorre el Fix propuesto, la prueba pedida, el Tradeoff y lo que la revisión agregó.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía, y lleva su línea `**Sin probar:**`.
16. hecho: el contraste de esta lista contra la evidencia lo hizo un subagente, sin nada que impida cerrar; marcó el punto 13, que afirmaba de más, y que las mutaciones 2 y 3 y la revisión sólo constan en este informe. El estado se cambió después, con `resuelto-en: 0.126.0`, y la entrada de 0.126.0 del CHANGELOG nombra el caso.
