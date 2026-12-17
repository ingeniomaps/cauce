---
caso: 755
titulo: la revisión del hito con roles ve sólo la última tarea
estado: resuelto
resuelto-en: 0.127.0
prioridad: baja
version-detectada: 0.127.0
---

# 755 — La revisión del hito con roles ve sólo la última tarea

**🟢 resuelto en 0.127.0** · detectado en 0.127.0 · prioridad **baja**: `ops done` anota el hito en la entrada, y la
revisión del hito y su checkpoint suman las tareas que `done/` registra en el hito, no sólo las de la corrida.

## Resumen

`reviewMilestone` revisa los commits de las tareas cerradas **en esta corrida** (`commitsOf`), y lo dice: «una del mismo
hito cerrada en una corrida anterior no entra». Con `--role review` cada corrida cierra una sola tarea, así que el
conjunto del hito nunca se revisa junto. Antes del 754 cada tarea tenía una revisión del hito de una sola tarea, que
repetía la revisión por tarea; desde el 754 la tiene sólo la última. Ninguna de las dos cosas revisa el conjunto.

## Reproducción

Un hito de tres tareas con `ops work`, quien construye y quien revisa (o `/autobuild --role build` y `--role review` a
mano), y `milestoneReview` prendido. La sección «## Revisión del hito» del checkpoint nombra una sola tarea.

## Causa raíz

`automatization/workflows/autobuild.js` → `reviewMilestone`: `covered` y la lista de commits salen de `completed` y
`commitsOf`, que viven en la corrida.

## Fix propuesto

Que la revisión del hito tome los commits de todas las tareas del hito, de sus entradas en `done/`, y no sólo los de la
corrida. Vale también para una corrida sin rol cortada con `--max`, que hoy tiene el mismo límite.

## Tradeoffs

Leer `done/` cuesta una lectura más, y una entrada vieja puede nombrar un commit que ya no está en la rama.

## Contexto de descubrimiento

La revisión independiente del arreglo del 754 (2026-12-16).

## Relacionados

- **754**: el arreglo que hizo visible el límite.

## Cierre

En `6d3fec53` y `81d26485`. **El «Fix propuesto» suponía algo que no era cierto**: que las entradas de `done/` sabían de qué hito
eran. No lo sabían, así que el arreglo tiene dos mitades:

- **El hito queda escrito.** `ops done` anota `hito:` en la entrada, con el slug del encabezado `## Hito <slug>`: el
  mismo que da `context` y que la corrida usa como `currentMilestone`. `ops done --reviewer` también, y por la primera
  revisión toma el del encabezado y no el nombre del archivo (`dependents.js` → `treeTasks` devuelve los dos). Va
  detrás de `critique` en la entrada (`close.js` → `ORDER`): un motor anterior no conoce el campo y lo lee como
  continuación del de arriba, y pegado a `lane` lo convertía en un carril inválido. `ops evidence <planning> --hito
  <hito> --json` devuelve las tareas cerradas del hito con sus commits y el repositorio de cada uno.
- **La revisión del hito lo lee.** `readMilestoneClosed` (el pedido `milestone-closed`) corre ese comando antes de la
  revisión del hito y suma las tareas de corridas anteriores. La revisión y el checkpoint las nombran aparte («y las que
  done/ registra en el hito»), lista cada sha una sola vez y cuenta tareas, no pares tarea/repositorio. Si no puede leer
  `done/`, lo dice en la cobertura y sigue con lo de la corrida. Un commit que no aparece en ningún repositorio se
  nombra en «Sin commit que revisar», también si la tarea tiene otros que sí: eso lo agregó `81d26485`, porque el
  contraste del cierre encontró que se descartaba sin decirlo.

**Compatibilidad**: una entrada nueva, leída por el motor de `79364f57` (extraído con `git archive`), pasa `check`
(«planning válido … 1 terminada(s)») y queda con `critique: "n/a — sin crítica hito: uno"` y `lane` intacto. Lo
comprobé yo y lo repitió la primera revisión.

**La prueba real**, en `/var/tmp/cauce-bench-752`, con Claude Code 2.1.351, `ops work`, quien construye y quien revisa
en la misma máquina, cada tarea construida y revisada en una corrida distinta:

- **Hito `uno`** (`op-mul`, `op-neg`), con el motor de después de la primera revisión. `checkpoints/uno.md` nombra las
  dos tareas, con la evidencia de cada una, y su revisión dice «Cubre las tareas cerradas en esta corrida (op-neg) y las
  que done/ registra en el hito (op-mul)». Las dos entradas traen `hito: uno`.
- **Hito `cuatro`** (`op-dbl`, `op-half`), con el motor final, para repetirlo después de los cambios de las otras
  revisiones: «Cubre las tareas cerradas en esta corrida (op-half) y las que done/ registra en el hito (op-dbl)», y las
  dos entradas con `hito: cuatro`.
- Los hitos `dos` y `tres`, del 752 y el 753, cerraron con una sola tarea cada uno y `hito:` en su entrada.
- **Consumo del banco**, para los cuatro casos: 18 corridas, 10 de quien construye y 8 de quien revisa, 43.968.470
  tokens según `ops runs`. Por tarea: `op-mul` 4,9 M, `op-neg` 6,4 M, `op-sub` 9,2 M, `op-inc` 11,2 M, `op-dbl` 5,8 M,
  `op-half` 6,5 M. El costo en dólares no lo registré.

**Las pruebas:**

- `test/cli/done-milestone.test.js`: la entrada trae `hito: uno`; `evidence --hito uno --json` devuelve las dos tareas
  con sus commits y el repositorio; y `hito` pasado en `--fields` se rechaza, porque sale del disco.
- `test/cli/done-reviewer.test.js`: con el encabezado distinto del nombre del archivo, la entrada de quien revisa lleva
  el del encabezado.
- `test/workflows/autobuild-milestone-review.test.js`: lo leído de `done/` entra en la revisión y en el checkpoint; lo
  cerrado en la corrida no se repite; una tarea sin repositorio queda sin listar, y el commit perdido de una tarea con
  otros encontrados se nombra; un sha que citan dos tareas se lista una vez y una tarea con dos repositorios cuenta una;
  y lo que no se pudo leer se dice.
- Dos trinquetes cuentan el comando nuevo: `runners-contract.test.js` (77, clasificada con su razón) y la lista de
  pedidos administrativos de `autobuild-claim.test.js`.

**Mutaciones**, en copias de `ops copy` o en el árbol con respaldo y `diff`. Todas en rojo:

- sin `hito` en la entrada de `ops done`;
- sin `readMilestoneClosed`, y sin su filtro de lo cerrado en la corrida;
- `evidence` sin filtrar por hito;
- el hito de `--reviewer` sacado del nombre del archivo, en `done-review.js` y en `treeTasks`;
- sin el `Set` de shas, y la cuenta por `commitsOf.length`;
- sin nombrar el commit perdido de una tarea con otros encontrados.

**Lo que no entró**, con su destino:

- **Las entradas de antes no traen `hito:`** y no entran en la revisión del hito. Lo dice el CHANGELOG. No se puede
  deducir de una entrada vieja de qué hito era: la tarea ya salió de la cola.
- **`readMilestoneClosed` junta por slug**, sin dueño ni fecha. Un slug de hito repetido entre dos personas del árbol,
  que `tree-check` sólo avisa, o reusado más adelante, suma a la revisión tareas de otro hito. Lo anoto y no abro caso:
  se equivoca hacia revisar de más, que es la dirección segura.
- **`ops evidence` con `--hito` y `--task` juntos** usa `--hito` sin avisar. Anotado, sin caso: nadie los pasa juntos.
- **El paso 13 del `PROTOCOL.md`** no nombra `hito:`, igual que no nombra `owner` ni `reviewer`. Sigue la forma que ya
  tenía.

**Sin probar:** tres cosas, que cuidan las pruebas y no corrieron en real.

- Una tarea con commits en dos repositorios, y un sha que citan dos tareas. El banco tiene un solo producto.
- El hito que escribe `ops done --reviewer`: sólo corre en un árbol de tareas, y el banco es una instancia sola.
- Un hito que mezcla entradas de antes, sin `hito:`, con entradas nuevas.

### Lista de cierre

1. hecho: el límite lo vio la revisión del 754 leyendo `reviewMilestone`, y no salió de una corrida. La prueba de
   `done-milestone` se vio en rojo sobre el motor de `79364f57` (la entrada sin `hito:`), y la del 755 en
   `autobuild-milestone-review` sin `readMilestoneClosed`.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: rojo antes y verde después, en las pruebas de arriba, salvo una: que `hito` pasado en `--fields` se rechace
   ya valía con el motor de antes, que lo rechazaba como campo desconocido. Es una guarda de lo que ya valía, sin rojo
   previo.
4. hecho: las mutaciones de arriba, todas en rojo.
5. hecho: lo que se quita es que la revisión del hito vea sólo la última corrida. La aserción es que, con tareas del
   hito en `done/`, la cobertura y el checkpoint las nombran además de la de la corrida, en rojo sin
   `readMilestoneClosed`. El antes es esa mutación, que deja sólo la tarea de la corrida; el después, en real, son los
   checkpoints de `uno` y `cuatro`, que nombran las dos. No corrí el banco con el motor de antes.
6. hecho: las 18 corridas reales del banco, sin dobles.
7. hecho: Claude Code 2.1.351 con `autobuild` en sus dos roles, lanzado por `ops work`.
8. hecho: el hito `uno` corrió con un motor anterior al final; el contraste comprobó que su workflow ya tenía el
   camino del 755 tal como quedó en `6d3fec53`. El hito `cuatro` lo repitió con el motor de `6d3fec53`. Después
   entró `81d26485`, que sólo agrega texto cuando un commit no aparece en ningún repositorio, algo que en el banco no
   pasa: lo que corrió en real no cambia, y ese camino lo cuida la prueba.
9. hecho: dos hitos de dos tareas, en corridas separadas, y dos de una.
10. hecho: dependían de lo cambiado:
    - el parser y `close.js`, que conocen el campo nuevo;
    - un motor anterior leyendo la entrada nueva, comprobado arriba;
    - `done/README.md` del molde, con el campo en el ejemplo y un párrafo que dice quién lo escribe y quién lo lee;
    - los trinquetes de comandos dictados;
    - el arnés, que contesta `milestone-closed` con nada por defecto;
    - el comentario de `commitsOf` en `autobuild.js`, que decía que los commits no se buscaban después en `done/`;
      lo corrigió `81d26485`.
11. hecho: cuatro revisiones independientes del camino del 755, ninguna con nada que impida entregar; la quinta
    revisó lo que entró después en otros casos. De la primera salió el hito del
    encabezado en `--reviewer`; de la segunda y la tercera, las pruebas del sha repetido y la cuenta por tarea.
12. hecho: los comentarios nuevos (`hito` en `OPTIONAL` y en `ORDER`, `treeTasks`, `milestoneCommits`,
    `readMilestoneClosed` y el del commit perdido) dicen por qué. El de `treeTasks` prometía de más («el que lee
    `context`») y se corrigió, y el viejo de `commitsOf` también.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 CAUCE_SKIP_READ_TRACE=1 npm run ci` con todo stageado,
    después del último commit de código (`81d26485`): 2946 en verde y cobertura en su piso.
14. hecho: Resumen, Reproducción y Causa siguen valiendo. El «Fix propuesto» suponía un dato que `done/` no tenía.
    Del tradeoff: un commit que no está en ningún repositorio se nombra desde `81d26485`; uno que salió de la rama y
    sigue en el repositorio se revisa igual, porque `commitRepos` busca el objeto y no la rama.
15. hecho: nombra lo corrido con su consumo y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`, y la entrada en «Corregido» del CHANGELOG de 0.127.0.
