---
caso: 570
titulo: el guard de límites frena escribir en la carpeta propia del árbol de tareas
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.124.0
---

# 570 — Un agente no puede anotar en su propia carpeta del árbol

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **alta**: sin esto, en modo de tareas un agente no puede clasificar
la tarea de su hito propio ni registrar una acción humana o una entrada de inbox donde el 569 le dice; es parte del
punto 5 de la fase 1b del plan de equipos grandes («la ruta por máquina reconocida como raíz por el guard de límites»),
que se adelanta acotado a la carpeta de la persona.

## Resumen

El árbol de tareas vive al lado de la instancia (`<repo>-tasks/`), fuera de sus raíces. `workspace-boundary` y
`shell-boundary` frenan toda escritura ahí, también la de `people/<yo>/`, que es la única carpeta del árbol donde la
persona escribe sin excepción (plan, sección 7).

## Reproducción

Una instancia fuera del temporal del sistema —ahí el guard exime todo—, con la clave `tasks`, el registro y el árbol
montado al lado, y `CAUCE_OWNER=ana@example.com`, con el motor de 0.124.0 más los casos 566-568:

```
frena  ../acme-ops-tasks/people/ana/human/x.md — …/acme-ops-tasks/people/ana/human/x.md está, fuera de las raíces
frena  ../acme-ops-tasks/people/ana/backlog/propio.md — … está, fuera de las raíces
```

## Síntoma

Lo que el 568 deja tomar y el 569 manda a escribir, el guard lo frena.

## Causa raíz

`engine/hooks/input.js` (`writableRoots`) arma las raíces con las de la instancia, los árboles de tarea, lo declarado
y los temporales de la sesión; el árbol de tareas no está.

## Fix propuesto

En modo de tareas, `writableRoots` suma `people/<yo>/` del árbol, con «yo» según el registro. Sólo esa carpeta: lo de
otra persona, de un equipo, lo global, `claims/` y `done/` del árbol siguen frenados, porque se escriben por los
comandos (`ops claim`, `ops done`) o son de otro dueño. El guard por ruta y dueño del plan (fase 2) es otra cosa y no
se adelanta.

## Tradeoffs

- En modo de tareas, cada escritura que pasa por el guard puede lanzar `git` para saber quién es «yo» (sin
  `CAUCE_OWNER`). Sin la clave no cambia nada.

## Contexto de descubrimiento

Midiendo el 569, 2026-11-24: la sonda dio «pasa» en todo porque corría bajo `/tmp`, que el guard exime; fuera de ahí,
frena.

## Relacionados

- 569, que le dice al agente que escriba en esa carpeta.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **`writableRoots` suma `people/<yo>/` en modo de tareas**: se hizo (`ownTreeFolder`, `engine/hooks/input.js`). Lo de
  otra persona, de un equipo, lo global, `claims/` y `done/` del árbol siguen frenados.
- **Sin adelantar el guard por ruta y dueño**: se hizo así; es de la fase 2.
- **Tradeoffs**: con la clave, cada escritura puede lanzar `git` para saber quién es «yo»; sin la clave no se lanza
  nada. La revisión midió hasta cuatro procesos por escritura con la clave y sin `CAUCE_OWNER` (este guard y el de los
  árboles de tarea arman la vista cada uno). Queda anotado.

Lo que encontró la revisión independiente, y se arregló en la vista (`V.of`, `engine/planning/view.js`), con prueba:

- **Con el árbol sin montar**, el guard abría la carpeta propia y `context` la nombraba: escribir ahí creaba una
  carpeta suelta y callaba el error de `check` que lo avisaba. Ahora sin el árbol no hay «yo».
- **Una clave del registro con forma de ruta** (`..`, `../../..`) abría el árbol entero o carpetas fuera de él. Ahora
  una entrada que no sirve para armar rutas —la clave o un equipo con otra forma, o un id que apunta a dos personas—
  apaga el árbol con su error. La primera versión del arreglo apagaba el árbol ante cualquier error del registro, y la
  segunda revisión mostró que entonces `context` callaba y `autobuild` lo leía como cola vacía: se acotó a lo que
  vuelve insegura una ruta, y lo demás lo sigue avisando `check`.
- **La carpeta propia enlazada** abría lo que hubiera detrás: lo anotó como opinable la revisión acotada del
  2026-11-27 y se tomó. Se arregló en `ownTreeFolder` (`engine/hooks/input.js`), que la abre sólo si `landing` la
  deja donde dice (punto 11).

Lo corrido:

- La reproducción, pegada arriba, sobre una instancia fuera de `/tmp`; una primera sonda bajo `/tmp` dio «pasa» en
  todo porque el guard exime el temporal, y no medía nada.
- **En la corrida real del 569** (`/var/tmp`, guards instalados): el agente escribió en `people/ana/backlog/` y en
  `people/ana/inbox/propuestas/` del árbol sin que el guard lo frenara.
- **Con el motor de antes del arreglo de enlaces**, por el shim instalado en ese banco (una sonda anterior llamó a `run.js` de una forma que no
  es la del runner y dio «pasa» en todo; quedó corregida en la misma evidencia) (`ops/automatization/hooks/guard-files.sh`, la entrada
  como la manda Claude Code): `people/ana/human/x.md` sale con 0; `done/x.md`, `teams/t/backlog/x.md` y `../afuera.md`
  salen con 2 y `BLOQUEADO: … fuera de las raíces`.
- `test/hooks/tree-boundary.test.js`: la carpeta propia y nada más, por los dos guards de límites; sin la clave; sin el
  árbol montado; claves `..` y `../../..`, un equipo `../..`, un id de dos personas, y un error del registro que no
  toca rutas (el árbol se sigue leyendo).
- Mutaciones en una copia, sobre el código final: las 6 del registro, rojas (la carpeta en las raíces, que sea la de la
  persona y no el árbol, las tres partes de la entrada insegura y el árbol sin montar), y una séptima corrida aparte,
  la forma de los equipos, también roja. Un chequeo de
  `global` como nombre de equipo no lo mutaba nada y sobraba —sólo cambia qué se lee—: se quitó. Uno previo que
  consultaba si había árbol antes de armar la vista tampoco: sin la clave la vista ya no lanza nada. El script de
  mutaciones no quedó guardado.
- El contraste del cierre (2026-11-27, `contraste-569-571.md` del scratchpad), por el shim real en una copia del banco:
  con el motor anterior (`2ca9f7ea`), `people/ana/human/x.md` sale con 2; con el actual, con 0, y `people/beto/…`,
  `done/x.md`, `teams/t/backlog/x.md`, `claims/h.md` y `afuera.md` salen con 2. Con `ana` y `beto` en el registro,
  cada una abre sólo la suya, por `guard-files.sh` y por `guard-shell.sh`, con `CAUCE_OWNER` y sin él (identidad por
  git). Las pruebas «el guard abre la carpeta propia…» y «una clave inválida…» salen rojas contra `2ca9f7ea`. Rehízo 2
  de las 7 mutaciones, y las 2 salen rojas.
- **Con el motor final**, con el arreglo de enlaces (contraste de los textos, 2026-11-27), por el shim real en una copia
  del banco del 569: la carpeta propia sale con 0; `people/beto/x.md`, `done/x.md` y lo de afuera, con 2; y la carpeta
  propia enlazada hacia afuera, con 2, que con `df46a662` sale con 0.
- La prueba de enlaces de `tree-boundary.test.js` (cuatro formas de enlace y el árbol entero enlazado, también sin la
  carpeta propia creada) y sus dos mutaciones, rojas: sin el chequeo, y con la versión de `realpathSync`. Esta última
  es una reconstrucción, porque el código exacto no quedó.

Corregido después por el 596 (resuelto en 0.125.0): «lo de otra persona, de un equipo, lo global, `claims/` y `done/`
del árbol siguen frenados» valía sólo con raíces declaradas por repositorio. En una sidecar de raíz `..`, la que siembra
`ops init --mode sidecar`, esa raíz contiene el árbol y el guard dejaba escribirlo entero. El 596 cierra el árbol salvo la
carpeta propia aunque una raíz lo contenga. Lo que este caso construyó —abrir la carpeta propia y nada más— no cambió.

Queda anotado: la reserva de una tarea vive en la carpeta propia (`people/<yo>/claims/`), así que un agente puede
escribirla o borrarla sin pasar por `ops claim`; es de su dueño y la lee la cola igual, y el guard por ruta y dueño de
la fase 2 es el que decide si eso se cierra.

**Sin probar:** nada.

Queda para decidir, fuera de este caso: `organization/people.json` vive en ops y un agente lo puede editar; agregar
su email a los `ids` de otra persona le abriría la carpeta de esa persona. Proteger el archivo como se protege
`ops.config.json` es una decisión del producto.

### Lista de cierre

1. hecho: la reproducción fuera de `/tmp`, pegada arriba.
2. hecho: rama `feat/large-teams`.
3. hecho: las pruebas «el guard abre la carpeta propia…» y «una clave inválida…» salen rojas contra el motor anterior
   (`2ca9f7ea`, contraste del cierre), y además están las mutaciones del punto 4.
4. hecho: 6 mutaciones del registro y una aparte, en una copia sobre el código final, las 7 rojas; dos chequeos que
   nada mutaba sobraban y se quitaron. Su registro no quedó guardado; el contraste del cierre rehízo 2 y salen rojas.
   Y dos más del arreglo de enlaces, rojas: sin el chequeo, y con la versión de `realpathSync` (reconstruida).
5. hecho: sin la clave las raíces no cambian, afirmado en la prueba («sin la clave tasks, el árbol sigue fuera»).
6. hecho: el guard real por el shim instalado en una copia del banco de la corrida, con el motor final y el arreglo de
   enlaces (contraste de los textos, 2026-11-27), y la corrida real escribiendo en la carpeta propia.
7. no aplica: el guard no depende de un modelo; lo que sí, la corrida, está en el 569.
8. hecho: la prueba por el shim se repitió con el motor final, con el arreglo de enlaces (contraste de los textos,
   2026-11-27): la carpeta propia sale con 0, lo ajeno con 2, y la carpeta propia enlazada hacia afuera con 2, que con
   `df46a662` sale con 0.
9. hecho: dos personas en el registro (la de otra queda frenada) y los dos guards de límites, el de archivos y el de
   comandos; y por el shim instalado, con dos personas en el registro y por las dos vías de identidad, cada una abre
   sólo la suya (contraste del cierre, 2026-11-27).
10. hecho: dependían de `writableRoots` los dos guards de límites; de `V.of`, `check`, `context`, `claim`, `release`, la
    vista y `claimed()` de los árboles de tarea, que con el árbol sin montar o la entrada insegura dejan de ver lo propio, que
    es la dirección segura.
11. hecho: dos pasadas de revisión independiente; la segunda, sin nada que impida entregar, y su sugerencia de acotar
    el apagado se tomó con su prueba. Esa versión no tuvo revisión propia hasta la acotada del 2026-11-27:
    el bloque `unsafe` de `V.of` (`engine/planning/view.js:65-73`) entró en `a35b8afc`, después de las dos pasadas, y
    lo que vino luego fue un contraste. La acotada lo aprobó con una corrección: un equipo que no es texto (`null`,
    `7`) pasaba `PE.KEY.test`, que lo convierte a texto, y `check` y `context` caían con un TypeError. Ahora se exige
    `typeof one === 'string'`, con una prueba de `teams: [null]` en `tree-boundary.test.js` que se pone roja sin eso.
    Y anotó, como opinable, un hueco de la carpeta propia que se tomó: si era un enlace, el guard la abría igual y se escribía fuera del árbol.
    `ownTreeFolder` (`engine/hooks/input.js`) ahora la abre sólo si `landing` la deja donde dice. Llevó tres pasadas
    más: el primer arreglo miraba sólo el último tramo y dejaba salir por un `people/` enlazado; el segundo, con
    `realpathSync`, por un enlace colgado y por uno hacia la carpeta de otra persona. La prueba nueva cubre los cuatro
    enlaces y el árbol entero enlazado, también sin la carpeta propia creada; sin el chequeo, o con la versión de
    `realpathSync`, se pone roja. La última pasada lo aprobó sin nada que impida entregar; anotó que un `people/`
    enlazado a otra carpeta del mismo árbol también frena, del lado seguro. Las pasadas están resumidas en
    `revisiones-2026-11-27.md` del scratchpad (§2 a §5).
12. hecho: pasada de comentarios; la razón quedó en un solo lugar.
13. hecho: `npm run ci` con los archivos nuevos stageados, 2023 de 2023 al cerrar; y sobre el árbol final del 2026-11-27, terminado a las 15:06 UTC después del último cambio de código, 2060 de 2060, exit 0 (`ci-final-1127.txt` y `.rc` del scratchpad).
14. hecho: este cierre recorre el Fix propuesto, los Tradeoffs y lo que agregó la revisión.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.125.0.
