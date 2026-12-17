---
caso: 723
titulo: no hay un índice de lo reutilizable —componentes y acciones del repo—, y lo que ya existe se reescribe aunque grep lo encuentre
estado: resuelto
resuelto-en: 0.127.0
prioridad: alta
version-detectada: 0.125.1
---

# 723 — No hay un índice de lo reutilizable: lo que ya existe se reescribe, y el motor de Cauce tiene doce copias de `isObject`

**🟢 resuelto en 0.127.0** · detectado en 0.125.1 · prioridad **alta**: la persona que decide lo marcó como muy importante el
2026-12-11. Se mide antes de construir (R20), y si la medición lo desmiente, baja o se cierra por decisión con ese
número.

## Resumen

Un agente que necesita algo lo escribe en vez de buscarlo, porque buscar en el código es caro y no tiene por dónde
empezar. El pedido es **un índice de índices** de lo reutilizable: una raíz chica que lista áreas, y por área un
subíndice con una línea por componente o acción —qué hace, dónde vive—, que se lee rápido y no carga el código entero.

**No es el 404.** Aquél pedía índices para encontrar *dónde cambiar* algo, se midió en un repositorio de 36 archivos
buscando un color y no hubo ahorro: un `grep` del hex alcanzaba. Esto es otra pregunta —*¿ya existe lo que estoy por
escribir?*— y el hecho nuevo es que, para esa pregunta, tener `grep` no alcanzó: la medición de abajo es sobre el motor
de Cauce, escrito por sesiones de agente que tenían `grep` y estas reglas.

Tampoco hace falta un grafo. Un grafo de llamadas contesta «¿quién usa esto?», y eso ya lo pide el plan en `impact`
(caso 652). Para «¿ya existe?» alcanza un árbol de dos niveles.

## Reproducción

```
$ git grep -hE '^const [a-zA-Z0-9_]+ = (\([^)]*\)|[a-zA-Z_]+) => .{10,}$' -- 'engine/*.js' 'automatization/guards/*.js' \
    | sed 's/ \+/ /g' | sort | uniq -c | sort -rn | awk '$1>1' | head -5
     12 const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
      4 const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' })
      3 const under = (dir, at) => at === dir || at.startsWith(`${dir}${path.sep}`)
      3 const realOf = (where) => { try { return fs.realpathSync(where) } catch { return path.resolve(where) } }
      3 const git = (cwd, ...args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' })
```

## Síntoma

- **14 definiciones de una línea repetidas textualmente, 43 copias en total**, sólo contando las de una línea idénticas
  carácter a carácter. Las de varias líneas y las variantes no entran: `git` tiene 21 definiciones con al menos seis
  formas distintas.
- **Ninguna se exporta de un lugar compartido**: no hay un `require` de `isObject` en `engine/`, y `engine/core/` no
  tiene un módulo de utilidades.
- **Siguen apareciendo**: la copia más reciente de `isObject` entró el 2026-12-03 (`git log -S`).

Un agente que hubiera buscado `isObject` la habría encontrado en un segundo. No la buscó porque nada le dijo que había
algo que buscar.

## Causa raíz

- No existe un lugar que diga qué hay para reusar. «## Mapa real» de `workspace.md` (lo que viaja en `SCOPE`, caso 409)
  dice dónde vive cada servicio, no qué piezas ofrece.
- R5 no pide buscar antes de escribir (caso 720).
- En el motor de Cauce, además, no hay módulo compartido donde poner un helper: cada archivo define el suyo.

## Fix propuesto

Es una propuesta con una decisión de producto adentro. Tres piezas, de la más barata a la más cara.

**0. Medir primero (R20).** En un banco con un repositorio que tenga N helpers en módulos distintos, una tarea corriente
que necesita uno de ellos. Tres brazos, tres corridas cada uno: sin nada; con el párrafo del 720; con el párrafo y el
índice en `SCOPE`. Se cuenta si reusó o reescribió, y los turnos. **Lo que lo desmiente:** que la tasa de reuso con
índice quede dentro de lo que varía sin él. Si sólo el párrafo mueve el número, el índice no se construye.

**1. Una puerta de duplicados, para Cauce mismo.** Una prueba en `test/repo/` que falla con una definición idéntica en
más de un archivo, con una lista de excepciones declaradas y su razón (R27). Es barata, no depende de la medición, y
obliga a crear el módulo compartido que falta. Mutación declarada: con la detección quitada, la prueba con dos archivos
que definen el mismo `isObject` pasa en vez de fallar.

**2. El índice de índices, para las instancias.** Las formas posibles, para decidir:

- **a) Escrito, como sección del Mapa real.** Una sección «Reutilizable» por servicio en `workspace.md`, con una línea
  por pieza (`nombre → archivo → símbolo: qué hace`), y un subíndice por área en el repo del producto cuando crece. No
  es un tercer mapa: es una columna más del que ya existe, que es lo que el 404 pidió no duplicar. Se pudre si nadie lo
  mantiene, igual que todo índice escrito.
- **b) Generado al momento, sin guardarlo.** `ops reuse <repo>` lista lo exportado de cada módulo con la primera línea
  de su comentario, por área, y el resultado viaja en `SCOPE` o se pide bajo demanda. No se pudre porque no se guarda
  —el 404 descartó `ops index` porque generaba un documento que nadie mantenía, y esto no deja documento—. El costo es
  reconocer «lo exportado» en cada lenguaje sin dependencias: JS y Go son fáciles, el resto no se probó.
- **c) Las dos:** el generado como base y el escrito sólo para lo que el generado no ve (convenciones, «usar X y no Y»).

La recomendación es **1 ya, y 2b después de la medición**, si la medición lo justifica: es la única forma que no agrega
un documento que mantener.

## Tradeoffs

- Lo que viaja en `SCOPE` se reenvía en cada llamada de cada fase (R16). Un índice largo cuesta en todas; por eso el
  tope de líneas por nivel es parte de la propuesta y no un detalle.
- Un índice escrito que se desactualiza es peor que no tenerlo, porque se le cree (lo mismo que dijo el 404).
- La pieza 1 obliga a crear un módulo compartido en el motor. Juntar las doce copias toca doce archivos: va por tandas
  (regla de más de 10 archivos), y es un cambio aparte.
- La pieza 2 baja a las instancias.

## Medición antes de construir (2026-12-15)

Hipótesis: sin índice ni párrafo, `autobuild` reescribe un helper que ya existe. La desmentía que lo reusara en todas
las corridas sin ayuda. Banco: un `app` de Node con `src/lib/text.js` (`toKebab`, `truncate`, `capitalize`) y otros
cuatro módulos de `lib/`, y una tarea cuya aceptación pide `codigo: "cafe-molido"` para «Café Molido», que es
exactamente lo que hace `toKebab`. Motor congelado en una copia (R22), una corrida por vez, Claude Code real.

| Brazo | Corridas | Reusó `toKebab` | Normalizó por su cuenta | USD por corrida |
|---|---|---|---|---|
| Sin ayuda, con un vecino (`categorias.js`) que ya usa `toKebab` | 3 | 3 | 0 | 8,0–8,6 |
| Sin ayuda y sin vecino: sólo lo define `lib/text.js` y lo prueba su prueba | 3 | 3 | 0 | 8,0–8,1 |

Las seis terminaron con la tarea en `done/` y el mismo diff: `require('../lib/text')` y `codigo: toKebab(nombre)`.
Los brazos con el párrafo del 720 y con el índice no se corrieron: con 6 de 6 sin ayuda no tienen qué mejorar en este
banco (R20). Unos USD 49 en total.

Alcance: es un repositorio chico, donde `lib/` se lee entero de un vistazo. No dice nada de un repositorio de miles de
archivos, que es donde se vio el defecto (`isObject` en doce copias del propio motor, escritas por sesiones que sí
tenían `grep`). Lo que mide es que el defecto **no aparece** cuando lo existente está a la vista; un banco grande que
lo reproduzca es otra medición, más cara, y sin él el índice no tiene evidencia a favor.

## Contexto de descubrimiento

2026-12-11. Al comparar Cauce con Ponytail (`DietrichGebert/ponytail`), cuyo segundo escalón es «¿ya existe en este
repo?», la persona que decide pidió una forma fácil de saber qué ya está hecho sin buscar en el código: un índice de
índices. La medición del motor salió al buscar un síntoma propio.

## Relacionados

- 404 — índices de enrutamiento, descartado tras medir; otra pregunta (dónde cambiar), mismo cuidado con el tercer mapa.
- 409 — el Mapa real viaja en `SCOPE`; es por donde viajaría 2a.
- 720 — el paso de R5 que manda a mirar este índice.
- 722 — Review comprueba que lo nuevo no existía.
- 652 — `impact`, que ya contesta «¿quién usa esto?».
- 724 — sin convención del proyecto, la forma sale de memoria; el índice es por donde se ve la convención.

## Cierre

- **Pieza 0, la medición**: hecha, arriba. Reusó 6 de 6 sin ayuda. Lo que la desmentía se cumplió en este banco.
- **Pieza 1, la puerta de duplicados** (`23a5736d`, `243181f4`): `test/repo/duplicate-helpers.test.js`. Falla con una
  función de una línea idéntica en más archivos de `engine/` o `automatization/` que los que la tenían el 2026-12-15.
  Difiere del Fix en una cosa: es un trinquete, como `prose-duplicates`, con lo que había contado en
  `duplicate-helpers-baseline.json` (15 definiciones, 45 copias), y no una lista de excepciones con razón. Juntar las
  copias que hay, y crear el módulo compartido que falta, sale como caso propio: el 741, escrito en este mismo
  cambio.
  En esta misma tanda la puerta frenó dos copias nuevas mías, `cleanEnv` y `escape`, en `engine/cli/debt.js` (caso
  721): una se importó y la otra se reescribió sin regex.
- **Pieza 2, el índice**: no se construye. Lo decidió la persona el 2026-12-15, con la medición delante. Se reabre con
  la misma condición que el 720.

**El repositorio grande, medido el 2026-12-16.** Hipótesis: en un repositorio de miles de archivos, sin índice,
la sesión reescribe un helper que ya existe. La desmentía que lo reusara en las tres corridas. Banco: una copia
(`git archive`) de este repositorio, 3.473 archivos, sin `CLAUDE.md`, `AGENTS.md` ni `.claude/`. Tres `claude -p`
reales, una por vez y cada una en una copia nueva, con el pedido de agregar a `ops debt --json` un campo `day` «en
la zona horaria que declara la instancia, o en UTC», sin nombrar el helper. El helper es `TODAY` de
`engine/cli/io.js`, que resuelve la zona declarada. **Reusó 3 de 3**: las tres importaron `TODAY` de `./io`, y
ninguna escribió su propio `Intl.DateTimeFormat`. USD 0,42 a 0,49 por corrida. Alcance: `TODAY` lo usan 16 archivos,
así que un `grep` de la zona lo encuentra. No mide un helper que use un solo archivo. La pieza 2 sigue sin evidencia a
favor.

**La copia de más de una línea** sale como caso propio: el 751. Lo midió con un barrido del motor: hay una sola
función de varias líneas idéntica en dos archivos.

**Sin probar:** un helper que use un solo archivo, en un repositorio grande.

### Lista de cierre

1. hecho: la línea de base de la pieza 1 es el conteo de la reproducción, 14 definiciones repetidas y 43 copias. Con
   el método de la prueba —recorta la sangría y cuenta archivos— son 15 y 45, en `engine/` solo y con
   `automatization/` sumado: la diferencia es del método, no del alcance.
2. hecho: en la rama `fix/cases-740-to-727`.
3. hecho: la prueba de detección pasa con dos archivos que definen el mismo `isObject` y falla con la detección
   quitada. La del trinquete se puso en rojo con una copia nueva real, dos veces, en esta tanda.
4. hecho: en una copia de `ops copy`, corrida antes en verde: detección muda (2 en rojo), una copia nueva de `isObject`
   en un archivo nuevo (1 en rojo, «13 archivos (antes 12)»). La segunda revisión sumó otras tres en su copia, todas en
   rojo: una copia nueva de otra línea, una definición repetida nueva y una copia menos.
5. no aplica: no quita nada.
6. hecho: la medición corrió `autobuild` real en bancos reales. La puerta lee el repositorio real.
7. hecho: corrieron Claude Code real y `autobuild` real (USD 49 en seis corridas).
8. hecho: la medición fue antes de construir la puerta, y la puerta no cambia lo que se midió.
9. hecho: dos variantes del banco, tres corridas cada una.
10. hecho: depende de la puerta quien agregue un helper al motor. El caso 721 ya la cruzó dos veces.
11. hecho: la segunda revisión independiente encontró la ruta `automatization/guards`, que no existe, y que la prueba
    fallaba fuera de un checkout de git; se corrigieron en `243181f4`. Un subagente de contraste recorrió esta lista:
    corrigió la cuenta del punto 1 y pidió la unidad que lleva juntar las copias, el 741.
12. hecho: el encabezado de la prueba dice qué cuida y desde cuándo; el del regex, qué deja afuera.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, exit 0, al cerrar la tanda.
14. hecho: recorre las tres piezas del Fix propuesto: 0 medida, 1 construida con su diferencia declarada, 2 decidida.
15. hecho: nombra lo corrido con su costo y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`. No lleva entrada en el CHANGELOG: la puerta es de este
    repositorio.
