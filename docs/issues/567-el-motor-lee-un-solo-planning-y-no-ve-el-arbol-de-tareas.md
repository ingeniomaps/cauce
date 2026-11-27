---
caso: 567
titulo: el motor lee un solo planning y no ve el árbol de tareas compartido
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.124.0
---

# 567 — La cola, lo hecho y las reservas salen de un solo `planning/`

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **alta**: es el primer punto de la fase 1 del plan de equipos grandes
(`docs/plans/large-teams.md`, sección 6); sin la vista, nada del árbol de tareas existe para el motor.

## Resumen

Cada lector de estado recibe un `root` y lee `root/backlog`, `root/done`, `root/claims`, `root/human` y el inbox de
ahí. Con el árbol de tareas, lo que una persona tiene que ver vive repartido: lo suyo en `people/<yo>/`, lo de sus
equipos en `teams/<t>/`, lo global en `global/`, y lo hecho en el `done/` de ops, en el del árbol y en `archive/`.

## Medición (antes de construir)

- **Consumidores de `snapshot`:** 10 llamadas en 6 archivos (`engine/cli/{claims,done,planning,worktree,lines-join}.js`,
  `engine/planning/lines.js`). Los lectores sueltos —`readBacklog`, `readDone`, `C.read`, `HA.read`, `readInbox`— se
  llaman además desde `validate`, `done`, `archive`, `destroy`, `renumber`, `promote` y `lessons`.
- **Los `root/..`:** son 46 apariciones de `root, '..'` en el motor de antes del caso (`d2a6c5a6`; el plan decía 43),
  en 11 archivos, y las 46 suben a la instancia: config, raíces, agentes, repositorios, líneas, onboarding. **Ninguno
  deja de valer** si la vista conserva `root` = el `planning/` de ops y suma el árbol como fuentes, que es la forma
  elegida.

## Reproducción

Una instancia con `tasks` en `ops.config.json`, el registro (caso 566) y un hito en
`<repo>-tasks/teams/pagos/backlog/`, con el motor de 0.124.0:

```
$ CAUCE_OWNER=ana@example.com ops check planning
✗ ops.config.json: propiedad desconocida tasks
$ CAUCE_OWNER=ana@example.com ops context planning
TASK   (sin tarea disponible)
```

## Síntoma

La tarea del equipo no existe para el motor, y la clave que la prendería no se acepta.

## Causa raíz

`engine/planning/state.js:12-23` (`snapshot`) y `:28-31` (`pendingHumanActions`) leen sólo `root`; no hay ninguna otra
fuente. `engine/config/validate.js:60-62` no conoce la clave.

## Fix propuesto

- `engine/planning/view.js`: `of(root)` dice si hay árbol (la clave `tasks`), dónde está en esta máquina
  (`tasksPath` en `ops.config.local.json`, o `<repo>-tasks` por convención) y quién es «yo» por el registro. Sus
  lectores componen: la cola de ops, lo propio, cada equipo propio y lo global, en ese orden; lo hecho de ops, del árbol
  y de cada `archive/<fecha>/`; las reservas de ops y de `people/<yo>/claims/`; las acciones humanas y el inbox de cada
  alcance. Con árbol, cada elemento lleva `base` y `scope`; sin árbol, los lectores devuelven exactamente lo de antes.
- `snapshot`, `pendingHumanActions` y `hasTasks` leen por la vista.
- `ops check` frena lo que impide leer el árbol: sin registro, sin la persona, sin el árbol montado.
- `ops lines` deja afuera el worktree del árbol: salía como una línea sin planning.
- Hasta el 568, **nada escribe desde una tarea del árbol**: `ops claim`, `ops worktree` y `ops done` se niegan sin
  escribir, y `ops context` las cuenta (`TREE`, `fromTree` en el JSON) sin ofrecerlas, porque lo que `context` ofrece
  `claim` lo tiene que poder tomar (caso 239): si no, `autobuild` se cortaba por discrepancia. Sin el freno, `done`
  escribía la entrada en el `done/` de ops, resolvía el hito contra ops y reventaba con `ENOENT`, dejando el estado a
  medias. Las dos cosas las encontró la revisión independiente.
- La clave `tasks` (`repo`, `branch`, `closing`) entra a `ops.config.json`, al esquema y a la tabla de llaves que
  aflojan: prenderla o cambiar repositorio o rama elige un destino de push. `tasksPath` entra al archivo local.

**Lo que no va acá**, con dónde va: escribir en el árbol (`claim`, `release`, `done`, inbox y acciones humanas) y el
cambio de `owner`, al 568; `check` sobre los archivos del árbol, con lo ajeno como aviso, a la fase 1b (punto 5),
porque es ahí donde se parte lo propio de lo ajeno; la protección de la clave por `keysOf` y la función de destino, a
la fase 1b (punto 4).

## Tradeoffs

- Hasta el 568, prender la clave en una instancia real lee el árbol y no deja trabajarlo: la vista se ve en `check`,
  en los conteos y en las acciones humanas que bloquean. El modo no se anuncia hasta que la fase 1 esté entera.
- La lectura suma un `git rev-parse` y la lectura del registro por cada `snapshot` en modo de tareas.

## Contexto de descubrimiento

Construcción de la fase 1a del plan de equipos grandes, 2026-11-24.

## Relacionados

- 566, el registro que dice quién es «yo».
- 568, los comandos que escriben sobre la vista.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **`engine/planning/view.js`** (si hay árbol, dónde está, quién es «yo», lectores compuestos): se hizo. Lo hecho cuenta
  una sola vez la entrada consolidada, la de ops; eso lo agregó la primera revisión independiente, que encontró que se
  contaba dos veces.
- **`snapshot`, `pendingHumanActions` y `hasTasks` por la vista**: se hizo.
- **`check` frena lo que impide leer el árbol**: se hizo.
- **`ops lines` deja afuera el worktree del árbol**: se hizo, también cuando el llamador pasa la raíz de la instancia en
  vez de `planning/` (lo encontró la primera revisión: `cli/lines.js` y `lines-join.js` pasan la raíz).
- **Nada escribe desde una tarea del árbol**: se hizo distinto de lo que el caso decía al abrirse. Primero sólo
  `claim` y `done` se negaban; la segunda revisión mostró que `context` seguía ofreciendo lo que `claim` rechaza
  (`autobuild` se cortaba por discrepancia, caso 071), así que `context` las cuenta sin ofrecerlas (`V.offerable`, sólo
  lo pendiente), `--hito` con un hito del árbol se niega diciendo por qué, y `worktree` se niega como `claim`.
- **La clave `tasks` y `tasksPath`**: se hizo, con su validación, su esquema y su lugar en la tabla de llaves que
  aflojan.
- **Lo que no va acá**: escribir en el árbol y `owner`, en el 568, que existe; `check` sobre el árbol y la protección
  de la clave, en la fase 1b, anotados en el plan.
- **Tradeoffs**: el costo de la vista se midió con `strace -f -e execve` en el contraste del cierre (2026-11-27,
  `contraste-566-568.md` del scratchpad) y se rehízo en el de los textos, el mismo día, en una copia del banco del 569:
  `context` con la clave lanza cuatro `git rev-parse` más que sin ella (8 contra 4), que es lo que se leía en el código
  (hasta dos `git` por `of()`, y `context` arma la vista dos veces), y cuesta unos 20-25 ms más por llamada (10
  corridas, en dos instancias). El único camino de un hook que la alcanza es `hasTasks` desde `hooks/files.js`,
  cuando no hay plan.

Lo corrido:

- Antes y después, con el motor de HEAD y el nuevo, sobre la misma instancia con la clave, el registro y un hito en
  `teams/pagos/`: antes `✗ ops.config.json: propiedad desconocida tasks` y `TASK (sin tarea disponible)`; después la
  clave se acepta y el árbol se lee. Una medición intermedia de esta misma reproducción dio por buena la clave con el
  motor viejo: la config del molde trae marcadores `{{…}}` y con ellos `check` no la valida; se repitió con la config
  llena.
- Sin la clave, seis salidas lado a lado sobre el banco `tarea` (`context` en texto y JSON, `check` en texto y JSON,
  `lines --json` y `evidence`), con el motor de HEAD y el final: idénticas byte a byte.
- Prueba real en el banco `tarea` con el modo prendido, antes del freno de `context`: `ops context` ofrecía la tarea
  del equipo y `check` frenaba una identidad fuera del registro. Con el freno, la misma instancia da
  `cobrar-tarjeta es del árbol de tareas (teams/pagos), y esta versión sólo lo lee…` al reclamar, exit 1, `claims/`
  sin tocar.
- `test/planning/view.test.js`, 8 pruebas, más las de `ops-config-keys` y `local-config` ajustadas.
- Mutaciones en una copia, repetidas sobre el código final: 18 sobre lo de este caso, las 18 rojas (filtro de `lines`
  y su variante con la raíz de la instancia, `archive/`, equipos ajenos, reservas, la clave como interruptor, acciones
  humanas, errores en `check`, validación y clasificación de la clave, los frenos de `claim`, `done`, `worktree`,
  `context` y `--hito`, lo pendiente en el conteo del árbol, el conteo único de lo consolidado, y `destroy` leyendo
  por la vista).
  Dos sobrevivieron en la primera tanda —reservas y validación de la clave— y se les sumó su caso.
- El contraste del cierre (2026-11-27, `contraste-566-568.md` del scratchpad) rehízo con el motor actual la
  reproducción desde las dos personas (ana recibe la oferta de su carpeta,
  `ordenar-notas`, y cuenta sin ofrecerla la del hito compartido; beto ve sólo `envios` y nada de ana), los
  tres frenos de `check`, `ops lines .` (con `d2a6c5a6` listaba el worktree del árbol como línea; ahora no), y diez
  comandos más `done` sin la clave, con salida y `planning/` idénticos entre los cuatro motores. `view.test.js` contra
  `d2a6c5a6` da 1 de 1 en rojo, por módulo ausente. De las 18 mutaciones rehízo 8, todas rojas, y la de `destroy`,
  que antes se había visto roja contra el `destroy` anterior y no en el script, también sale roja como mutación.
  Contó además 46 apariciones de `root, '..'` en `d2a6c5a6`, no 47 (hoy son 49 en 12 archivos); la Medición quedó
  corregida.

Lo que el enunciado no preveía: `destroy` contaba como «lo que se pierde» las acciones humanas del árbol, que no
borra, porque leía por `pendingHumanActions` (lo encontró el contraste del cierre); ahora lee sólo las de ops, con su
prueba en `test/instance/destroy.test.js`, roja si vuelve a leer por la vista. También los consumidores con la raíz
de la instancia en `lines`; que `context` y `claim` tenían que seguir contestando lo mismo (caso 239); y que `planning.js` pasaba de 500 líneas: `ops evidence` se mudó tal cual a
`engine/cli/evidence.js`, y un comentario suelto de `planning.js` volvió a `missingSections` en
`engine/core/onboarding.js`, que es lo que explica.

**Sin probar:** nada.

### Lista de cierre

1. hecho: la reproducción con el motor de HEAD, pegada arriba.
2. hecho: rama `feat/large-teams`.
3. hecho: de otra forma que la pedida, sin rojo previo, porque las pruebas se escribieron después del código; el rojo
   que muestra que miran lo que nombran es el de las mutaciones del punto 4.
4. hecho: 18 mutaciones en una copia sobre el código final, las 18 rojas; las dos que sobrevivieron primero sumaron
   su caso.
5. hecho: los lectores sin la clave devuelven lo de antes, afirmado en la prueba contra el lector viejo de cada uno, y
   seis salidas del CLI lado a lado con el motor de HEAD, idénticas.
6. hecho: `context`, `check`, `claim` y `lines` reales en el banco y en una instancia en git, sin dobles; lo viejo
   (la clave desconocida, la tarea invisible) ya no está.
7. no aplica: no depende de un modelo, un runner ni un sistema externo.
8. hecho: las pruebas, la comparación lado a lado y la puerta corrieron con el código final; la prueba real del banco
   corrió antes del freno de `context`, y lo que el freno cambia lo cubre la reproducción de `claim` y la prueba de
   `context`; el contraste del cierre lo repitió entero con el motor actual.
9. hecho: en lo que este caso coordina, un árbol con dos personas de equipos distintos, mirado desde las dos (`ana`
   no ve lo de `envios`, y `beto` ve sólo `envios` y nada de `ana`, esto último en el contraste del cierre), y dos ids
   de runner de la misma persona frente a una reserva (`currentTask` no se la
   da al otro). No hay dos procesos a la vez: lo que coordina entre máquinas es la publicación, de la fase 1b.
10. hecho: consumidores de `snapshot` (10 llamadas en 6 archivos), de `pendingHumanActions` (`context`, `claim` y
    `destroy`, que se corrigió), de `hasTasks` (`hooks/files.js` y `automation check` en `cli/wiring.js`, que con
    tareas en el árbol deja de dar `plan-first` por inerte, y está bien), de `worktrees()` (cuatro llamadores), de
    `CONFIG_KEYS` (la tabla de llaves y su prueba) y del texto del archivo local (su prueba). `check` sigue leyendo
    ops solo, declarado.
11. hecho: cuatro pasadas de revisión independiente, cada una sobre lo que cambió la anterior; la cuarta, sin nada que
    impida entregar. Después se movió el comentario suelto que la cuarta señaló, y el arreglo de `destroy` que trajo
    el contraste tuvo su propia pasada.
12. hecho: pasada de comentarios sobre el diff; se corrigieron dos (una razón repetida en `done()` y uno que decía que
    el árbol «se ofrece»). La puerta de comentarios pasa.
13. hecho: `npm run ci` con los archivos nuevos stageados, 2011 de 2011 al cerrar; y sobre el árbol final del 2026-11-27, terminado a las 15:06 UTC después del último cambio de código, 2060 de 2060, exit 0 (`ci-final-1127.txt` y `.rc` del scratchpad).
14. hecho: este cierre recorre el Fix propuesto, lo que no va acá, los Tradeoffs y lo que agregaron las revisiones.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.125.0.
