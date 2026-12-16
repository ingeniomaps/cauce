---
caso: 741
titulo: las copias de helpers de una línea que ya había en el motor siguen sin juntar
estado: abierto
prioridad: baja
version-detectada: 0.126.0
---

# 741 — Las copias de helpers de una línea del motor siguen sin juntar

**🔴 abierto** · detectado en 0.126.0 · prioridad **baja**: no rompe nada, y desde el 723 no puede crecer. Sube a media
si una de las copias diverge de las otras y eso produce un defecto.

## Resumen

El 723 puso un trinquete (`test/repo/duplicate-helpers.test.js`) que frena una copia nueva de una función de una
línea en `engine/` o `automatization/`. Lo que ya había quedó contado en `test/repo/duplicate-helpers-baseline.json`:
15 definiciones repetidas, 45 copias. Juntarlas no era parte del 723, y nadie lo lleva.

## Reproducción

```
$ node -e 'const o=require("./test/repo/duplicate-helpers-baseline.json");console.log(Object.keys(o).length,Object.values(o).reduce((a,b)=>a+b,0))'
15 45
```

Las más repetidas, medidas el 2026-12-15:

| Copias | Definición |
|---|---|
| 12 | `isObject` |
| 4 | `git` con `cwd` en las opciones |
| 3 | `git` con `-C` |
| 3 | `realOf` |
| 3 | `under` |

## Causa raíz

Cada sesión que necesitó uno lo escribió en su archivo: no había un módulo compartido donde buscarlo, ni nada que
frenara la copia. Lo segundo lo cerró el 723; lo primero no.

## Fix propuesto

Un módulo compartido por familia —tipos, git, rutas—, importado desde cada archivo que hoy tiene su copia, y el conteo
de la línea de base bajado en el mismo cambio. Va por tandas (más de 10 archivos): `isObject` primero, que es el de
doce copias.

Las dos `git` no son la misma función: una pasa `cwd` como opción y la otra como `-C`, y no se juntan sin mirar qué
espera cada lugar que las llama.

**Mutación declarada:** con una copia de `isObject` de vuelta en un archivo, el trinquete se pone rojo con «antes N».

## Tradeoffs

- Toca muchos archivos sin cambiar conducta. Las pruebas existentes son lo único que lo sostiene, y un import
  circular entre `engine/core` y `engine/cli` rompe en el arranque, no en la puerta.
- Algunas copias pueden diferir a propósito; las que difieren no cuentan como iguales para el trinquete, así que no
  entran.

## Contexto de descubrimiento

2026-12-15, al cerrar el 723: su Fix decía que la puerta «obliga a crear el módulo compartido que falta», y el
trinquete no obliga a eso. Lo dijo el contraste del cierre.

## Relacionados

- 723 — la puerta que frena las copias nuevas.
