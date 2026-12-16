---
caso: 741
titulo: las copias de helpers de una línea que ya había en el motor siguen sin juntar
estado: resuelto
resuelto-en: 0.127.0
prioridad: baja
version-detectada: 0.126.0
---

# 741 — Las copias de helpers de una línea del motor siguen sin juntar

**🟢 resuelto en 0.127.0** · detectado en 0.126.0 · prioridad **baja**: las copias quedaron juntas, una por familia, y la
línea de base del trinquete está vacía.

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

## Cierre

Se juntaron (`6256a57e`) las 15 entradas de la línea de base, con sus 45 copias, más cinco copias que la puerta no
contaba. `duplicate-helpers-baseline.json` quedó en `{}`. Salieron 50 definiciones locales y quedan 14 compartidas.

- **Por familia, como pedía el Fix**, en módulos hoja que sólo importan módulos de Node, así que no pueden abrir un
  ciclo:
  - `engine/core/values.js`: `isObject` (12 copias), `list` (2) y `readJson` (2).
  - `engine/core/git.js`:
    - `git`, con `-C`. Junta dos entradas que diferían sólo en el nombre del parámetro, `cwd` (3) y `dir` (2).
    - `gitIn`, con `cwd` como opción (4).
    - `gitText`, la `function git(dir, args)` de varias líneas de `live-commit.js` y `push.js`. Era la copia del 751,
      que la puerta todavía no veía.
    - `short` (2).
  - `engine/core/time.js`: `daysBetween` (2), `dayOf` (2) y `pause` (2). Las dos primeras ocupan dos líneas, y por
    eso se movieron a mano.
  - En módulos que ya existían:
    - `engine/core/files.js`, que ya tenía `landing`: `realOf` (3), que junta también `real = (dir) => …` de
      `hook-gap.js` y `scan.js` (2); `under` (3); y `landed`, el `real = (file) => landing(path.sep, file)` de
      `boundary.js` y `line-scope.js` (2).
    - `engine/hooks/shell-wrappers.js`: `isLeader` (2). Estaba anidada en una función de ese archivo y en una de
      `shell-changes.js`, las dos sobre los mismos `LEADING` y `VALUED`. Subió al nivel del módulo y se exporta.
- **Las dos `git` de una línea no se juntaron en una**, como advertía el Fix, porque fallan distinto con una carpeta
  que no existe. Comprobado con `node -e` sobre `/no/existe`: `git` da `status` 128 y «fatal: cannot change to…» en
  stderr; `gitIn` da `status` null y `error.code` `ENOENT`.
- **Por tandas**, porque eran 40 archivos del motor (más los 3 módulos nuevos):
  - un piloto de dos, `machine.js` y `secrets/index.js`;
  - después tandas de 10, 13, 8 y 12, y algunos archivos entraron en más de una;
  - después de la revisión, 3 más.

  Al terminar cada una corrieron las pruebas de los módulos tocados y el conteo de la puerta.
- **Lo que no estaba en la línea de base**: además de `gitText`, la revisión encontró tres copias con otro nombre. Son
  `real` en `engine/core/review-trees.js`, `inside` en `engine/hooks/line-scope.js` y `listOf` en
  `engine/planning/people.js`, iguales a `realOf`, `under` y `list`. Se importan con alias, y así los nombres locales
  no cambian.
- **El export `isObject` de `planning/people.js`**, que agregó el 742, salió: `staffing.js` lo toma de `values.js`, y
  nadie más lo importaba.
- **La mutación declarada**: con una copia de `isObject` de vuelta en `engine/config/machine.js`, el trinquete dio
  rojo con «2 archivos (antes 0)». Al restaurar, `diff` contra el respaldo salió igual.
- **El tradeoff del import circular**: los tres módulos nuevos no importan nada del motor, y los 43 archivos del motor
  del commit se cargaron con `require` sin error.
- **«Algunas copias pueden diferir a propósito»**: ninguna difería. La revisión y el contraste compararon cada una con
  su original (`git show HEAD:`).

**Sin probar:** nada de conducta nueva. El cambio no la trae, y lo sostiene la suite entera en verde.

### Lista de cierre

1. hecho: la línea de base es `duplicate-helpers-baseline.json` en `7984dbc3`: 15 entradas, 45 copias. El trinquete
   pasaba 2 de 2.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: con todo juntado y sin bajar la línea de base, el trinquete dio rojo («0 archivos (registro 12)» y las otras
   14). Con la línea de base en `{}`, verde.
4. hecho: la mutación declarada, una copia de `isObject` de vuelta en `machine.js`, dio rojo con «2 archivos (antes
   0)». Se corrió en el árbol con respaldo y `diff` al restaurar, y el contraste la repitió en una copia de
   `ops copy`.
5. hecho: no cambia conducta. Lo sostienen las pruebas existentes, en verde, y la revisión comparó cada copia con lo
   que la reemplaza: son textuales salvo el nombre del parámetro.
6. hecho: la suite entera ejerce los 40 archivos tocados sobre bancos reales, sin dobles nuevos.
7. no aplica: no depende de un modelo ni de un runner.
8. hecho: la suite, la revisión y el contraste corrieron sobre el código del commit, que no cambió después.
9. no aplica: no coordina nada.
10. hecho: dependían de lo quitado:
    - `staffing.js`, del export de `people.js`;
    - los imports de `shell-changes.js`, de `LEADING` y `VALUED`, que siguen exportados porque
      `test/hooks/removal-boundary.test.js` los usa;
    - diez imports que quedaron sin uso, nueve de `spawnSync` y uno de `fs`, y que se quitaron.
11. hecho: una revisión independiente encontró dos defectos que impedían entregar: la palabra `spawn` suelta en la prosa de
    `core/git.js`, que la puerta de idioma lee como español, y una línea de 130 caracteres. Están corregidos en el
    commit. Lo opinable también entró: dos porqués perdidos (`push.js`, `scan.js`) y las tres copias con otro nombre.
    Después, un subagente de contraste recorrió esta lista y corrigió cuentas: los archivos, las tandas y las copias.
12. hecho: un comentario de encabezado por módulo nuevo, y uno por cada helper que no se explica solo. Los comentarios
    que estaban encima de una copia se movieron con ella, o se quitaron si quedaban huérfanos.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado:
    - 2911 pruebas en verde, y la cobertura en rojo por los pisos bajos de dos módulos nuevos;
    - subidos al 100 %, la cobertura sola salió con exit 0;
    - la corrida entera se repitió al cerrar la tanda con el 751.
14. hecho: recorre el Fix (las familias, las dos `git`, las tandas, `isObject` primero, la mutación) y los dos
    tradeoffs.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`. No lleva entrada en el CHANGELOG: no cambia nada de lo que recibe
    una instancia.
