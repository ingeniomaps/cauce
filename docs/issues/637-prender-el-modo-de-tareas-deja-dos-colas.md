---
caso: 637
titulo: prender el modo de tareas deja dos colas vivas y no hay cómo migrar la vieja
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 637 — Prender el modo de tareas deja dos colas vivas y no hay cómo migrar la vieja

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es lo primero que vive una instancia que adopta el modo.
Es el punto 19 de la fase 4 (`docs/plans/large-teams.md:726`).

## Resumen

La vista compuesta trata el `planning/` de ops como un alcance más, `ops` (`engine/planning/view.js:127`, `:173`,
`:199`), y `fromTree` decide por alcance (`view.js:239`). Así, al prender la clave `tasks` en una instancia con cola,
conviven dos colas con dos mecánicas:

- lo de `BACKLOG.md` y `backlog/` de ops se reclama en `planning/claims/` con el email, y se publica con un commit y
  un push de una persona (`engine/cli/claims.js:153`, `:186`);
- lo del árbol se reserva en `people/<yo>/claims/` con la clave de la persona, y sale con el cierre del día.

Nada lo dice: `check` y `context` no avisan que ops todavía tiene cola. El plan dice lo contrario: la tabla de §6
lleva `BACKLOG.md` y `backlog/` a los alcances del árbol (`large-teams.md:224-232`). Y no hay ningún comando ni guía
que haga esa migración. Por eso, en la práctica, la instancia queda con las dos colas.

## Reproducción

`f4/mig.sh` del scratchpad de esta sesión, con el motor de `2518d5ea`+índice. Usa el banco `ops bench tarea` copiado a
`/var/tmp/cauce-mig`: una tarea tomada con WIP en Build, un `done/` viejo, la línea `pagos` en `ops.config.json` y el
registro con una persona. Después se commitea la clave `tasks` y se corren `tasks init` y `tasks sync --now`.

```
=== tasks init
✓ árbol de tareas creado en /var/tmp/cauce-mig/ops-tasks (rama tasks, con su commit inicial)
=== check
✗ ops.config.json: en modo de tareas las líneas son por persona y lines no declara ninguna. Pasá cada una a tu carpeta del árbol (ops line <ops-root> pagos app) y sacala de acá.
=== context
TASK   tarea-medida [lite]  service: app  hito: medicion
CLAIM  tuya desde el reclamo (banco@cauce.local)
```

Con una tarea más en `BACKLOG.md` (`vieja-dos`) y un hito en `people/banco/backlog/nuevo.md` (`otra`), dos runners de
la misma persona:

```
$ CAUCE_RUNNER=…#dos ops claim planning vieja-dos
✓ vieja-dos tomada por banco@cauce.local
  commiteá claims/vieja-dos.md; para que el equipo lo vea hay que empujarlo, y con runner.allowPush apagado ese push lo pide una persona
$ CAUCE_RUNNER=…#tres ops claim planning otra
✓ otra tomada por banco
  reservada en tu carpeta del árbol de tareas: … sale con tu cierre del día …
$ CAUCE_RUNNER=…#dos ops context planning --json   →  {"task":"vieja-dos","writeTo":"…/ops-tasks/people/banco"}
```

Es decir: dos reclamos con dueños escritos distinto (el email y la clave) y dos formas de publicar. La tarea vieja sale
sin `task.base` ni `task.doneFile`, con `writeTo` apuntando al árbol.

## Causa raíz

El alcance `ops` existe para que el modo se pueda prender sin romper lo que había, y eso está bien. Lo que falta es
la otra mitad, llevar lo vivo al árbol, y un aviso mientras no se haga.

## Fix propuesto

1. **`check` avisa** en modo de tareas mientras el `planning/` de ops tenga hitos o reclamos abiertos: cuántos, y
   con qué se migran.
2. **`ops tasks migrate <ops-root> [--to <alcance>] [--apply]`**. Sin `--apply`, lista lo que movería.
   - Lleva cada hito sin reclamar de `BACKLOG.md` y `backlog/` a `backlog/<hito>.md` del alcance elegido: `teams/<equipo>`, `global` o `people/<persona>`.
   - Le pone el prefijo de persona que exige un hito compartido.
   - Lleva `inbox/` y `human/` al mismo alcance. (Sale como caso propio, el 638: ver Cierre.)
   - Lo escribe con una publicación del árbol.
   - Se niega mientras haya una tarea de ops tomada o en un WIP: lo que está en curso se termina con la mecánica con que empezó, y recién ahí se migra.
   - `done/` no se mueve, porque la vista ya une los dos.
3. **La línea de config** se migra con `ops line`, como ya dice el error del 633. `migrate` la lista, pero no la
   mueve: la rama cambia de nombre.

## Decisiones

- **Decidido** (Manuel, 2026-12-03), como se recomendaba: se construyen `ops tasks migrate` y el aviso de `check`.
- **Decidido** (Manuel, 2026-12-03), como se recomendaba: `--to` es obligatorio y no tiene alcance por defecto.
  Elegirlo es una decisión de quien migra, y un default se puede sumar después sin romper nada.

## Tradeoffs

- `migrate` mueve archivos entre dos repositorios. Si falla a mitad de camino, puede dejar un hito en los dos
  lados. Por eso escribe primero en el árbol, publica, y recién después borra de ops en un commit propio que no se
  empuja solo.
- Negarse con tareas en curso puede demorar la migración en un equipo grande. La alternativa, migrar una reserva
  viva, cambia el dueño de forma y su WIP a mitad de trabajo.

## Contexto de descubrimiento

La fase 4 del plan, el 2026-12-03, midiendo qué hace hoy una instancia con trabajo vivo al prender la clave.

## Relacionados

- 633: el error de `check` por las líneas de config.
- 567, 568: la vista compuesta y la reserva en el árbol.
- 638: la otra mitad de la migración, el inbox y las acciones humanas.

## Cierre

Construido en `feat/large-teams` sobre `f2f17dfe` el 2026-12-03, en la misma tanda que el 636 y la reapertura del 634.

- `ops tasks migrate <ops-root> --to <alcance> [--apply]` (`engine/cli/tasks-migrate.js`, plan puro en
  `engine/planning/migrate.js`). Sin `--apply` lista. Con `--apply` integra, escribe los hitos en el árbol y los publica
  juntos con `publishOwn` (`atomic`, `reason: 'now'`); si no salen, los borra del árbol. Recién después los saca de
  ops, sin commitear.
- `check` avisa mientras ops tenga hitos en cola con la clave `tasks` (`engine/cli/validate.js`).
- `tasks migrate` se frena desde un subagente (`HELD` de `engine/hooks/tree-publish.js`), como `tasks sync`.

Recorrido del caso:

- **Prioridad, Resumen y Reproducción.** La primera parte se hizo con `f4/mig.sh` (`f4/mig.out`): init, check, context
  y `writeTo`. La segunda (`vieja-dos` y `otra` con dos runners) se corrió en la sesión, pero su salida no se guardó en
  el scratchpad, así que queda como la escribió el caso, sin evidencia que la acompañe.
- **Causa raíz.** Cierta: ningún comando llevaba la cola al árbol.
- **Fix, punto 1 (el aviso de `check`).** Se hizo distinto: cuenta hitos y no reclamos. Una tarea reclamada en ops es de
  un hito que sigue en la cola de ops, así que mientras haya un reclamo hay un hito y el aviso sale. Y `migrate` se niega
  con ese reclamo.
- **Fix, punto 2 (`migrate`).**
  - El hito sin reclamar, el prefijo en lo compartido, la publicación, la negativa con trabajo en curso y `done/` sin
    mover: hechos.
  - El prefijo trae además `owner:`, que el árbol exige en un hito compartido. El enunciado no lo nombraba, y salió al
    correrlo.
  - `inbox/` y `human/` le tocaban a otra unidad: juntos pasaban las cinco condiciones (R17). Salen como el caso 638,
    con su reproducción medida y la decisión de `for:` tomada.
- **Fix, punto 3 (la línea de config).** Se decidió que no. `check` ya da error con la línea de config y nombra el
  `ops line` que la pasa (633), y `migrate` repetiría el mismo aviso.
- **Decisión de `--to`.** Tomada: obligatorio.
- **Tradeoffs.**
  - El hito en los dos lados: el árbol se escribe y se publica primero, y ops se toca sólo si eso salió. Se hizo
    distinto en un punto: ops queda sin commitear, con la salida «commitealo en ops», y no en un commit propio, porque
    commitear ops es de quien migra (R10). La 1.ª revisión
    encontró el camino que lo rompía: un `published` con `left` se leía como fallo y dejaba armado el borrado de lo
    publicado. Ver abajo.
  - Esperar a que termine lo que está en curso: se mantuvo así.
- **El síntoma de la tarea vieja**, sin `task.base` ni `task.doneFile` en `context`: no se toca. Lo cierra que la tarea
  pase al árbol. Mientras no pasa, `check` lo avisa.

Lo que el enunciado no preveía:

- **El `owner:` del hito compartido.** Sin él, el árbol rechazaba la publicación (`falta owner en el frontmatter`).
- **`published` con `left`** (1.ª revisión, con sonda): `left` es lo propio pendiente que no era de la migración. El
  comando lo tomaba como fallo, borraba del disco los hitos ya publicados, y el sync siguiente iba a publicar ese
  borrado. Ahora `published` es éxito y `left` sale como aviso. Si el commit no se pudo deshacer, los archivos no se
  borran y el mensaje lo dice.
- **Un hito de `backlog/` con `line:`** (1.ª revisión) llegaba a un alcance compartido y nadie lo podía tomar. Ahora la
  línea se quita, salvo en `people/<yo>` con la línea declarada (`LT.declared`), y la salida dice por qué. La 2.ª
  revisión mostró que la primera regex buscaba fuera del frontmatter, así que ahora se toca sólo el bloque que lee
  `core/frontmatter`, con todas sus `line:`.
- **Dos hitos de ops que caen en el mismo archivo** (3.ª revisión, con la CLI en un banco): `envios` y `ana.envios`, o
  dos `## Hito foo`, iban al mismo `<alcance>/backlog/<id>.md`. El segundo pisaba al primero y los dos salían de ops, así
  que un hito con sus tareas se perdía. El quitar el prefijo repetido había abierto un camino más. Ahora el plan se niega
  nombrando los dos archivos.
- **Hallazgos baratos de las revisiones, aplicados:**
  - el slug se valida (un `../z` no sale del alcance);
  - el prefijo no se duplica (`ana.ana.x`);
  - un archivo sin encabezado tiene su propio mensaje;
  - en `people/<yo>`, un hito con prefijo dice que ahí el prefijo sobra;
  - `owned` acepta la apertura `--- `.
- **Opinables anotados, sin aplicar:**
  - `reason: 'now'` mete en el commit todo lo propio pendiente;
  - los `order` de `BACKLOG.md` pueden repetir los del alcance destino;
  - `busyTasks` lee los `claims/` de ops sin traerlos;
  - `--to` y `--apply` pasan callados en los otros subcomandos de `tasks`;
  - el guard frena también el `migrate` sin `--apply`;
  - un `owner:` ajeno en un `backlog/` de ops termina en una publicación rechazada (probado: el árbol y ops quedan
    como estaban);
  - sin `BACKLOG.md` en ops se escribe uno vacío;
  - una épica de ops que nombraba el hito por el slug viejo deja de cruzarse con el renombre;
  - mientras quien migró no commitea ops, otra persona ve la tarea en las dos colas;
  - un archivo que empieza con una regla `---` sin frontmatter recibe un `owner` en un bloque sin cerrar, y el árbol lo
    rechaza con un mensaje confuso (ya pasaba antes);
  - con un frontmatter vacío y una regla `---` en el cuerpo, `unlined` toca lo mismo que el parser lee como
    frontmatter, que es coherente con su lectura;
  - con dos hitos del mismo archivo, el mensaje del repetido dice «BACKLOG.md y BACKLOG.md» sin nombrar los slugs, y
    la pista del prefijo sobrante sale aunque quitarlo no alcance (`ana.Foo`);
  - si `publishOwn` lanzara después de commitear, se borrarían archivos ya commiteados. Hoy no hay un camino conocido
    que lo dispare: es una hipótesis.

Probado:

- Línea de base: `f4/mig.out`, con el motor de `2518d5ea` más el índice. Dos colas, dos dueños escritos distinto, y ni
  `check` ni `context` lo dicen.
- Después: `f4/contrast/probe637.redo.out`, en el mismo banco y por la CLI, con el código final (`f4/probe637.final.out`
  era anterior al último cambio de `migrate.js` y da lo mismo salvo el hash).
  - `check` avisa.
  - `migrate` se niega con la tarea tomada.
  - Soltada la tarea, lista; con `--apply` publica `teams/nucleo/backlog/banco.medicion.md` con `owner: banco` y el
    hito renombrado.
  - ops queda sin el hito y sin commitear.
  - El aviso de `check` se va (0 líneas), `context` ofrece la tarea con `WAITING teams/nucleo`, y `claim` la reserva en
    `people/banco/claims/` del árbol, no en `planning/claims` de ops. Lo viejo (el reclamo en ops) ya no aparece.
- Pruebas: `test/cli/tasks-migrate.test.js`, 11, rojas las 11 con el motor de HEAD (contraste, `f4/contrast/base`). Las seis primeras, rojas antes de existir el comando. Las de `left` y
  de `line:`, rojas con el código anterior a su arreglo.
- Mutaciones en una copia de `ops copy` (`f4/mut.py`): N9 a N27, X7 (sin el WIP activo) y X8 (el aviso sin la clave
  `tasks`), todas rojas sobre el código final (`f4/mut-final2.out`). X7 y X8 las encontró el contraste: sobrevivían y se
  contestaron con una prueba cada una.

**Sin probar:** una sesión con modelo: el comando lo corre una persona, y desde un subagente se frena. El `undo` fallido
dentro de `publishOwn` y la caída de red a mitad del push salen de leer `attempts` y `end`, sin correrlos. Tampoco:
macOS ni Windows.

### Lista de cierre

1. hecho: línea de base `f4/mig.out` con el motor de `2518d5ea` más el índice. La parte de los dos runners no quedó
   guardada (ver Recorrido).
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: las pruebas de `tasks-migrate.test.js`, rojas antes de su código y verdes después.
4. hecho: N9 a N27, X7 y X8 en una copia, todas rojas sobre el código final (`f4/mut-final2.out`).
5. hecho: lo que cambia es dónde vive la cola, y se ve lado a lado entre `f4/mig.out` y `f4/probe637.final.out`. La
   ausencia (el hito ya no está en ops y el aviso se va) está aserciada en la prueba de `--apply` y en la de `check`,
   las dos rojas sin el código.
6. hecho: `f4/contrast/probe637.redo.out`, sobre el código final, en un banco con remoto real y por la CLI: lo viejo (el reclamo en `planning/claims`)
   se fue, y lo nuevo (la reserva en el árbol) aparece.
7. no aplica: no depende de un modelo ni de un runner. El comando lo corre una persona y el caso no pide una sesión.
8. hecho: con `--apply` y sin él; `people/<yo>` y `teams/<t>` (a `global` sólo la negativa); la negativa por alcance,
   por tarea tomada, por WIP activo, por choque, por `id` repetido y por la clave; `left`, `line:` y la publicación
   rechazada. Los caminos sin correr están en «Sin probar».
9. hecho: dos máquinas y dos personas: ana migra en m1, y beto, en m2, sincroniza y toma el hito migrado (prueba de
   `line:`). Sidecar y embebido.
10. hecho: quien lee `HELD` (la prueba de clasificación de `tree-publish`), quien lista los subcomandos de `tasks` (la
    prueba de `consolidate`) y quien exporta `createsIn` (`publishable`, sin otro cambio).
11. hecho: cuatro pasadas de subagentes que no construyeron, cada una sobre lo que cambió la anterior.
    - la 1.ª encontró dos defectos que impedían entregar (`left` y `line:`), y se arreglaron;
    - la 2.ª pidió acotar `unlined`, leer las líneas con `LT.declared` y probar las ramas nuevas, y se hizo;
    - la 3.ª encontró el `id` repetido, que se arregló con su prueba y su mutación;
    - informes resumidos en `f4/reviews.md`;
    - la 4.ª, sobre ese arreglo, no encontró nada que impida entregar. Sus dos huecos de prueba (la pista en lo
      compartido y los repetidos dentro de `BACKLOG.md`) se cerraron con aserciones, y N27 las vio en rojo.
12. hecho: pasada de comentarios. Encabezados de `migrate.js` y `tasks-migrate.js`, `owned`, `unlined`, el porqué de
    `published` y el de no borrar con un commit sin deshacer.
13. hecho: `npm run ci` sobre el estado final (`f4/ci5.log`).
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción, Causa raíz, los tres puntos del Fix, la decisión, los dos
    Tradeoffs y el síntoma de la tarea vieja. Relacionados no pide nada.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` en el frontmatter y el encabezado, `resuelto-en: 0.125.0` y la entrada en «Agregado» de 0.125.0.
