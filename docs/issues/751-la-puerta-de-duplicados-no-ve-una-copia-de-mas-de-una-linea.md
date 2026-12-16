---
caso: 751
titulo: la puerta de duplicados no ve una copia de más de una línea
estado: abierto
prioridad: baja
version-detectada: 0.126.0
---

# 751 — La puerta de duplicados no ve una copia de más de una línea

**🔴 abierto** · detectado en 0.126.0 · prioridad **baja**: hoy hay una sola copia así en el motor, y en un repositorio
grande el reuso se midió bien (723). Sube a media si aparece una segunda copia de varias líneas, o una tarea real que
reescribió una función de varias líneas que ya existía.

## Resumen

El trinquete del 723 (`test/repo/duplicate-helpers.test.js`) reconoce sólo una flecha de una línea (`ONE_LINER`). Una
función de varias líneas escrita igual en dos archivos pasa la puerta sin que nada la cuente. Lo anotó la línea «Sin
probar» del cierre del 723, y nadie lo lleva.

## Reproducción

Medido el 2026-12-16 sobre `engine/` y `automatization/` trackeados: cada `function nombre(…) {` en la columna 0, hasta
su `}` en la columna 0, de 3 a 41 líneas, con los espacios normalizados y sin las líneas de comentario.

```
definiciones 1 copias 2
2 4L function git(dir, args) { :: engine/hooks/live-commit.js engine/hooks/push.js
```

La puerta no la cuenta: `duplicate-helpers-baseline.json` no tiene ninguna entrada de `function git(dir, args)`.

## Causa raíz

`ONE_LINER` en `test/repo/duplicate-helpers.test.js` lee línea por línea. Se escribió así porque las copias que se
habían visto (`isObject`, doce) eran de una línea, y una función de varias líneas no se compara sin delimitar su cuerpo.

## Fix propuesto

Extender `repeated()` a las funciones de varias líneas: el cuerpo entre la firma en la columna 0 y su `}` en la columna
0, normalizado igual que la línea. Lo que hay entra a la línea de base como trinquete, igual que lo de una línea:
hoy, una definición con dos copias.

Lo que no ve ni con esto: una copia reescrita con otros nombres, una flecha de varias líneas y una función anidada. Lo
primero no se ve comparando textos; los otros dos se agregan si la medición los encuentra.

**Mutación declarada:** con una tercera copia de `function git(dir, args)` en otro archivo de `engine/hooks/`, el
trinquete se pone rojo con «antes 2».

## Tradeoffs

- La copia de varias líneas casi no aparece (1 en 303 archivos), y el 723 midió reuso en 3 de 3 corridas sobre el
  repositorio entero. La puerta protege de algo raro, y por eso la prioridad es baja.
- Juntar las dos `git` de `live-commit.js` y `push.js` es trabajo del 741, no de éste.

## Contexto de descubrimiento

2026-12-16, al hacer las pruebas que habían quedado sin probar en el cierre del 723.

## Relacionados

- 723 — la puerta de una línea, y la medición en el repositorio grande.
- 741 — juntar las copias que ya hay.
