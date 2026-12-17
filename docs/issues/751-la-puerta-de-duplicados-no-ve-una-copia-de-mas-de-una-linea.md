---
caso: 751
titulo: la puerta de duplicados no ve una copia de más de una línea
estado: resuelto
resuelto-en: 0.127.0
prioridad: baja
version-detectada: 0.126.0
---

# 751 — La puerta de duplicados no ve una copia de más de una línea

**🟢 resuelto en 0.127.0** · detectado en 0.126.0 · prioridad **baja**: la puerta ve ahora las funciones de varias
líneas, y la única copia que había quedó junta en el 741.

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

## Cierre

`test/repo/duplicate-helpers.test.js` ve ahora también una función de varias líneas escrita igual en más de un
archivo. La forma es la del Fix, en la columna 0:

- desde la firma, también cuando está partida en varias líneas, hasta su `}`;
- de 3 a 41 líneas;
- con los espacios normalizados y sin las líneas de comentario.

Una función de una línea (`function x() { … }`) se compara como una línea, así que una copia de ésas también se ve.
El primer commit fue `41d79178`; el ajuste de la firma partida y de la función de una línea, que salió del
contraste, va en el commit de este cierre.

- **La única copia que había** (`function git(dir, args)` en `live-commit.js` y `push.js`) la juntó el 741 en
  `6256a57e`, como `gitText` de `engine/core/git.js`. Por eso la línea de base sigue en `{}`.
- **La mutación declarada pedía una tercera copia**, y con la copia ya juntada no quedaba ninguna. Se corrió su
  equivalente, las dos copias de vuelta en los dos hooks, y el trinquete dio rojo con «2 archivos (antes 0)».
- **Las pruebas de la detección**:
  - una función de varias líneas igual en dos archivos, con un comentario dentro de una de ellas: roja contra la
    puerta anterior y verde con la nueva. Con el filtro de comentarios quitado, roja.
  - una firma partida en dos líneas, y una función de una línea copiada: roja con la regla que exigía `{` al final de
    la firma, y roja sin la comparación como línea de la función de una línea.
- **Lo que no ve**, contado con la puerta final sobre los 227 `.js` de `engine/` y `automatization/`, que tienen 1449
  funciones en la columna 0:
  - 116 bloques de más de 41 líneas;
  - una plantilla con texto en la columna 0, que puede cortar el bloque antes;
  - las anidadas y las flechas de varias líneas, como decía el Fix;
  - una copia reescrita con otros nombres.

  Falsos positivos sobre el repositorio actual: ninguno.
- **Una corrección al contraste de una versión intermedia**: exigir `{` al final de la firma dejaba afuera las cuatro
  funciones con la firma partida (`publishOwn`, `integrate`, `decide` y `HOW`). Por eso la regla quedó en descartar
  sólo la función que cierra su llave en la firma, comparándola como una línea.
- **Tradeoffs**: la copia de varias líneas era una sola en los 227 `.js` que lee la puerta, y la prioridad sigue
  siendo la que era. La puerta protege de algo raro y cuesta un recorrido más por archivo.

**Sin probar:** nada que la puerta mire. Los huecos que no mira están contados arriba.

### Lista de cierre

1. hecho: la línea de base es el barrido de la reproducción sobre `7984dbc3`: 1 definición, 2 copias, que la puerta
   no contaba.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: las dos pruebas de la detección, rojas contra la puerta anterior (la segunda, contra la regla intermedia) y
   verdes con la final.
4. hecho: el equivalente de la mutación declarada dio rojo con «2 archivos (antes 0)». El filtro de comentarios
   quitado, la regla de la `{` y la comparación de la función de una línea quitada dieron rojo cada una. Una mutación
   sobrevivió: el descarte de la función de una línea, que sobraba porque la función tragada se recorre sola en su
   vuelta. Se reemplazó por la comparación como línea, que sí se ve.
5. no aplica: no quita nada. La detección de una línea sigue igual y su prueba de siempre pasa.
6. hecho: la puerta corrió sobre el repositorio real con `npm run ci`.
7. no aplica: no depende de un modelo ni de un runner.
8. hecho: las mutaciones corrieron sobre la regla final, y la puerta entera se repitió después del último cambio.
9. no aplica: no coordina nada.
10. hecho: depende de la puerta quien agregue código al motor, y la línea de base sigue vacía. El encabezado y el
    nombre de la prueba decían «una línea», y se corrigieron.
11. hecho: la revisión independiente del 741 cubrió la primera versión de la puerta, y no encontró nada que impidiera
    entregar. Lo opinable entró. El contraste encontró después que la regla de la `{` dejaba afuera las firmas
    partidas, y el cambio que eso trajo se probó con su mutación.
12. hecho: el comentario del regex dice qué toma, qué compara como línea y qué deja afuera.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, en verde, después del
    último cambio a la puerta.
14. hecho: recorre el Fix, la mutación con su diferencia declarada, lo que no ve y el tradeoff.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`. No lleva entrada en el CHANGELOG: la puerta es de este repositorio.
