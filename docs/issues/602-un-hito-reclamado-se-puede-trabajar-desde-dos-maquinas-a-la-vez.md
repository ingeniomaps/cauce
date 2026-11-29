---
caso: 602
titulo: un hito reclamado no dice desde qué máquina se trabaja, y no hay --here para cambiarla
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 602 — El reclamo de un hito no lleva `machine`, así que nada impide trabajarlo desde dos máquinas a la vez

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es parte del punto 7 de la fase 1b del plan de equipos grandes
(`docs/plans/large-teams.md`, §7, §13 y la decisión de §14 «un hito se trabaja desde una máquina a la vez»), pero se
entrega después del 592 sin dejarlo sin sentido, y lo que cuida afecta sólo a quien trabaja el mismo hito desde dos
máquinas propias: no pierde trabajo de otra persona. Sube a alta si el piloto empieza con gente que trabaja desde dos
máquinas.

Partido del 592 (R17), junto con qué identifica a una máquina (decidido, ver «Decisiones»), que comparte con `notes/<máquina>.md`.

## Resumen

§7 dice que «un hito se trabaja desde una sola máquina a la vez»: el reclamo de un hito compartido (`claims/<hito>.md`,
que construye el 592) lleva desde qué máquina se hizo, reservar una tarea de ese hito desde otra máquina se niega, y
`ops claim <hito> --here` lo pasa a la máquina actual y lo publica en el momento. Hoy no hay reclamo de hito (592), ni
campo `machine`, ni `--here`, ni un identificador de máquina en ningún lado. (Así estaba al escribirse el caso, sobre
`56245dc6`. Al construirlo, el 592 ya había hecho el reclamo de hito, y `milestoneContent` aceptaba `machine` sin que
nadie la escribiera: lo que faltaba era el resto, ver «Cierre».)

## Reproducción

Desde la raíz del checkout de Cauce, motor de `feat/large-teams` en `56245dc6`:

```
$ grep -rn "machine" engine/config/paths.js engine/planning/view.js engine/cli/claims.js; echo "exit=$?"
exit=1
$ grep -rln "'--here'\|\"--here\"" engine/; echo "exit=$?"
exit=1
```

Ni la configuración local, ni la vista, ni `ops claim` nombran una máquina, y ningún comando del motor lee `--here`.

Y la reserva que escribe hoy `ops claim` sobre la receta del banco del 592 (`people/ana/claims/<slug>.md`) lleva `task`, `owner`, `runner`, `started` y
`service`, y nada más:

```
---
task: restar
owner: ana
runner: r2
started: 2026-11-27
service: api
---
```

## Síntoma

Dos máquinas de la misma persona pueden reservar tareas del mismo hito reclamado entre dos publicaciones, y ninguna
salida lo dice: las reservas son archivos distintos (`people/<yo>/claims/<slug>.md`), así que ni siquiera chocan al
integrar.

## Causa raíz

No hay código: el reclamo de hito no existe todavía (592), y `ops.config.local.json`, que es el único archivo por
máquina que el motor lee (`engine/config/paths.js:12-16`), no guarda ningún id. (Lo primero dejó de ser cierto con el
592, construido antes que éste; la cita de `paths.js` sigue en pie en `0a9f5ccf`.)

## Fix propuesto

Sobre el reclamo de hito del 592:

1. **`machine` en `claims/<hito>.md`**, escrito por `ops claim` al reclamar, con el id de máquina generado y guardado en
   `ops.config.local.json` (decisión 1).
2. **Reservar una tarea de un hito reclamado desde otra máquina se niega** con exit 1, diciendo desde qué máquina está y
   cómo pasarlo (`ops claim <hito> --here`).
3. **`ops claim <hito> --here`**: reescribe `machine` y publica en el momento por el 598 (`publishOwn`, `atomic`,
   `reason: 'claim'`). En `publishable`, editar la fila `machine` de un `claims/<hito>.md` con `owner` mío es propio.
4. La negativa del 592 a una tarea o un hito reclamados por otra persona suma desde qué máquina.

**Prueba y mutación declarada (R29):**

| Se rompe | Se pone roja |
|---|---|
| se quita la comparación de `machine` | «reservar una tarea de un hito reclamado desde otra máquina se niega, y con `--here` se toma» |
| `--here` reescribe `machine` sin publicar | «después de `--here`, el reclamo con la máquina nueva está en la rama `tasks` del bare» |

Las dos máquinas se simulan con dos ids en dos `ops.config.local.json` sobre dos checkouts del mismo remoto: con una
sola, «la mía» y «la primera» dan lo mismo.

**Sin la clave `tasks`**, la salida de `claim` es la de hoy; `--here` sin modo de tareas se niega con exit 2.

## Decisiones

1. **Decidido el 2026-11-27: lo que identifica a una máquina es un id generado la primera vez y guardado en
   `ops.config.local.json`, no `os.hostname()`.** Ese archivo ya es por máquina y no se versiona
   (`engine/config/paths.js:12-16`); dos portátiles se llaman igual a menudo, y el nombre se publicaría a toda la
   organización. El mismo id sirve para `notes/<máquina>.md` (§5), así que se decide una vez para los dos.
2. **Decidido el 2026-11-27: el hito personal trabajado desde dos máquinas de la misma persona se acepta en el piloto y
   se dice en la guía.** Un hito personal no se reclama (§7), así que no tiene `machine`, y las dos máquinas de una
   persona pueden reservar la misma tarea entre publicaciones; `sync` lo ve recién al integrar, como «el mismo archivo
   cambió en las dos» (§7). Si pasa, se extiende `machine` a lo personal.

## Tradeoffs

- **Un id generado se pierde con el archivo local**: si alguien borra `ops.config.local.json`, su máquina pasa a ser
  otra y sus reclamos le piden `--here`. Es una molestia, no una pérdida, y el mensaje lo dice.
- **Cada `--here` es un commit más.** El banco del plan (§2) midió 139 a 145 por día para sesenta personas con este
  modelo, así que no cambia la cuenta.
- **Retroceso posible en el 592**: la negativa por máquina corre en el mismo camino que la reserva de una tarea de un
  hito reclamado por mí. Se comprueba con las pruebas del 592 en verde y con una sola máquina, donde nada cambia.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b, 2026-11-27, y su contraste independiente: el 592 tenía unas ocho condiciones que se
entregan por separado, y ésta era la que se entregaba después sin dejar a las demás sin sentido.

## Relacionados

- 592, del que se partió: el reclamo de hito sobre el que esto escribe `machine`.
- 598, `publishOwn`, que publica el `--here`.
- 566, el registro de personas; 567 y 568, la vista y la reserva de lo personal.

## Cierre

Se hizo sobre el reclamo de hito del 592, en un archivo nuevo y en lo que ya leía la cola:

- `engine/config/machine.js` (73 líneas), nuevo: `machine(instance, { create })` es la única función que lee y crea el
  id. Son 12 hex de `crypto.randomBytes(6)`, guardados en `ops.config.local.json` con las otras llaves, por un temporal
  y `rename`, bajo un candado `ops.config.local.json.lock` creado con `wx`. `SHAPE` (`:14`) es la forma que aceptan el
  archivo local, `validate.js` y `publishable`.
- `engine/cli/claims-tree.js`: `writeClaims` escribe `machine` (`:51`); `undo` vuelve siempre a `HEAD` (`:68`);
  `awayAfter` (`:106`); `machineHere` (`:129`); `releaseMilestone` mira lo integrado después de deshacer (`:188-192`);
  y `moveHere` (`:201`), que es `--here`.
- `engine/planning/view.js`: `backlog()` suma `held.machine` y `away` (`:149-160`); además `elsewhere` (`:230`), `FROM`
  (`:233`) y `AWAY` (`:237`). `engine/planning/state.js:68-69` da por tomado el hito mío de otra máquina.
- `engine/cli/claims.js`: `--here` sin la clave (`:28-31`), con `--line` o `--json` (`:33-35`), la negativa por máquina
  (`:61`) y el id al reclamar un hito libre desde una tarea (`:108-111`).
- `engine/planning/claims.js`: `withMachine` (`:146`). `engine/planning/publishable.js`: `withoutMachine` y `movedTo`
  (`:37-38`), y `claim()` (`:40-44`).
- `engine/cli/planning.js:247` (`awayLabel` de `TAKEN`), `automatization/workflows/autobuild.js` (`taken` con `away` y
  `machine`, y la parada de `:1150`), `engine/config/validate.js` (la llave `machine`), `engine/config/paths.js`
  (comentario), `engine/cli/args.js` y `engine/cli/ops.js` (la bandera y el uso).
- Pruebas: `test/cli/claims-machine.test.js` nuevo, con 16 pruebas sobre dos checkouts del mismo bare, cada uno con su
  `ops.config.local.json`. Se ampliaron `publishable.test.js`, `autobuild-claim.test.js` (una más), `claims-tree.test.js`
  (el formato con `machine`) y `local-config.test.js` (el aviso nombra `machine`). El piso de `machine.js` es 100/94/100;
  `claims-tree.js` mide 82,09 en ramas, con pruebas nuevas, sin bajar su piso de 79.

Contra el caso:

- **Resumen, el reclamo no dice desde qué máquina, y no hay `--here`**: se hizo. La frase «Hoy no hay reclamo de hito
  (592)» había quedado vieja al construir, porque el 592 ya estaba hecho. Se corrigió en este cierre, con una nota al
  lado, sin tocar su historia; lo mismo en «Causa raíz».
- **Prioridad, sube a alta si el piloto empieza con gente que trabaja desde dos máquinas**: para lo compartido, la
  condición ya no sube nada, porque la reserva desde otra máquina se niega. Para lo personal sigue en pie, por la
  decisión 2: se dice en la guía del piloto.
- **Reproducción**: los dos `grep` daban `exit=1` en `HEAD` (`0a9f5ccf`), y ahora `engine/` nombra `machine` y lee
  `--here`. La reserva de la reproducción es de una tarea, así que no lleva `machine`. Lo lleva el reclamo del hito, que
  la reproducción no mostraba (`602-baseline.txt` contra `602-after.txt`).
- **Causa raíz, `engine/config/paths.js:12-16`**: la cita sigue en pie. El comentario de `:12-15` suma `machine`.
- **Fix, paso 1, `machine` en `claims/<hito>.md`**: se hizo. Lo escriben `ops claim <hito>` y la tarea que reclama un
  hito libre (mutaciones M4 y M6). El id no es el nombre del equipo (M11). Leer no lo crea: lo crean sólo el reclamo y
  `--here`.
- **Fix, paso 2, reservar desde otra máquina se niega con exit 1, nombra la máquina y `--here`**: se hizo. En el banco,
  `m2`: «reembolsar es del hito ana.cobros, que reclamaste desde la máquina 3e6b414fd003: un hito se trabaja desde una
  máquina a la vez. Si ahora lo trabajás desde ésta, pasalo con ops claim <planning> ana.cobros --here.», exit 1
  (M1, M1b).
- **Fix, paso 3, `--here` reescribe `machine` y publica en el momento con `publishOwn`**: se hizo, con `atomic` y
  `reason: 'claim'`, en un commit `claim ana.cobros (ana)` (M2). Si no sale, deshace (M13). Lo de `publishable` se hizo
  más estricto que lo que el caso pedía (más abajo).
- **Fix, paso 4, la negativa del 592 a otra persona suma la máquina**: se hizo en `V.HELD` y en la negativa de hito
  (M7). A beto: «cobrar es del hito ana.cobros (teams/pagos), que tiene ana desde 2026-11-28: sus tareas las toma quien
  lo reclamó, y lo trabaja desde la máquina fd0c3ad05f45.». **La negativa de `release` sobre un hito ajeno se decidió
  que no**: no la nombra el caso, y ahí no hace falta la máquina para saber que no es tuyo.
- **Mutaciones declaradas**: las dos se pusieron rojas sobre el código final (`602-mutations-final-2.txt`).
  - «Se quita la comparación de `machine`» (M1) hace caer «reservar una tarea de un hito reclamado desde otra máquina se
    niega, y con --here se toma», y cuatro pruebas más.
  - «`--here` reescribe `machine` sin publicar» (M2) hace caer «después de --here, el reclamo con la máquina nueva está
    en la rama tasks del bare», y tres más.
- **Dos máquinas con dos ids en dos `ops.config.local.json` sobre dos checkouts del mismo remoto**: se hizo así, en la
  prueba nueva y en los bancos.
- **Sin la clave `tasks`**: se hizo. `claim` dos veces, `context`, `release` y `claim --json` dan lo mismo con `HEAD` y
  con el árbol, en sidecar y en embebido. Sólo cambia la línea de `claim … --here`, exit 2 en los dos casos: antes
  «bandera desconocida --here», ahora «--here es del modo de tareas…». No se crea `ops.config.local.json`. Están en
  `602-notasks-{before,after}-{sidecar,embedded}.txt`, y `diff` da sólo esa línea. La primera revisión lo repitió por su
  lado. Prueba «sin la clave tasks, --here sale con 2 y claim no escribe ningún id de máquina» (M12).
- **Decisión 1, un id generado en `ops.config.local.json`, no el nombre del equipo**: se hizo (M11). Va además como
  decisión fechada en la sección 14 del plan (`docs/plans/large-teams.md:726-730`), y la sección 5 dice que
  `<máquina>` de `notes/<máquina>.md` es ese mismo id (`:207-208`). La función ya está, y todavía no la llama nadie
  para las notas: le toca a quien las construya, que la encuentra nombrada en el plan.
- **Decisión 2, el hito personal en dos máquinas se acepta en el piloto y se dice en la guía**: se hizo. La fase 5 del
  plan lo dice ahora, junto con que pasar un hito compartido a otra máquina es `ops claim <hito> --here`
  (`docs/plans/large-teams.md:660-663`). Que `sync` lo vea al integrar corrió en el contraste del cierre
  (`contraste-602-personal.txt`): `m1` y `m2` reservan `sumar`, de un hito personal, las dos con exit 0; el
  `sync --now` de `m1` publica, y el de `m2` lo deja afuera con «people/ana/claims/sumar.md (llegó de otra máquina y
  también cambió acá: juntalas a mano y volvé a publicar)».
- **Tradeoff, el id se pierde con el archivo local y el mensaje lo dice**: comprobado del lado del mensaje. Un reclamo
  de otra máquina, o sin `machine`, se niega nombrando `--here`, y `--here` lo arregla (prueba «un reclamo sin machine…»,
  M14). Borrar el archivo corrió en el contraste del cierre (`contraste-602-probe.txt`): sin `ops.config.local.json`,
  `m1 claim anular` sale con 1 y «…que reclamaste desde la máquina 6392812f377d: … pasalo con ops claim <planning>
  ana.cobros --here.»; `--here` genera `f6ed1fe13246`, lo publica, y el `claim` siguiente sale con 0.
- **Tradeoff, cada `--here` es un commit más**: no se volvió a medir. Es un commit por `--here`, según los logs del
  bare en el banco. Los 139 a 145 por día son del banco del plan (sección 2), no de esta corrida.
- **Tradeoff, retroceso en el 592**: comprobado con las pruebas del 592 en verde dentro de `npm run ci` y con una sola
  máquina: «con una sola máquina nada cambia: dos runners siguen reservando y --here no publica nada». **Además, este
  caso cambió código del 592**: `undo` ya no restaura el texto de antes (abajo). Con `HEAD` quieto da lo mismo, y la
  prueba del 592 sin red sigue verde.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 592: se usó su `readMilestones`, que ya leía `machine`, sin migrar los reclamos.
  - 598: `publishOwn` publica el `--here`. Su `exception:claim` se angostó (abajo).
  - 566, 567 y 568: la persona sale de `view.tree.me`, como en ellos.

Lo que el enunciado no preveía:

- **`--here` integra antes de decidir.** Sin integrar, en una máquina que no había bajado el `--here` de la otra,
  contestaba «= ya se trabaja desde esta máquina», que era falso contra el remoto (`602-red-v1.txt`). Ahora corre
  `S.integrate`, y si la integración no sale (`offline`, `busy` o `refused`) termina con exit 1 sin afirmar nada de la
  máquina (M16). Se decidió en la sesión, y no le cambia el producto a nadie: `--here` ya publica y ya necesita red. La
  reserva sin red sigue igual, y su ventana hasta el próximo `sync` es la del 592. La vuelta se midió en
  `602-stale-final.txt` (08:16), y sobre el código final en `contraste-602-stale.txt`: `m1` sin integrar recupera el
  hito con `--here`, publicado con su id.
- **El defecto de `undo`, también en `release` del 592.** Restauraba el texto de antes (`before`). Si al reintentar
  llegaba el `--here` de otra máquina, en disco quedaba el reclamo viejo como cambio propio. Como difería sólo en
  `machine`, `publishable` lo dejaba salir, y el `sync` siguiente habría deshecho en silencio el `--here` ajeno. Ahora
  vuelve a `HEAD`, o borra si `HEAD` no lo tiene. Lo ponen rojo M18, en `--here`, y M19, en `release`, con «dos --here
  a la vez…» y «soltar el hito mientras otra máquina lo pasa…».
- **`release` de un hito que la otra máquina ya soltó** decía «sigue reclamado a tu nombre», y era falso (C1 de la
  primera revisión). Ahora dice «= ana.cobros ya estaba soltado en el árbol integrado: no había nada que publicar», con
  exit 0 (M20; `602-review-p1-after.txt`). Si lo reclamó otra persona, sale la negativa del 592 con su nombre: lo
  muestra la segunda mitad de la prueba (`claims-machine.test.js:317-327`) y lo pone rojo M26.
- **La cola, `context` y `autobuild` dan el hito por tomado.** El caso pedía sólo la negativa de `claim`. Si `context`
  ofreciera la tarea y `claim` la negara, se vería recién al reclamar, por la misma regla que el 239. Por eso
  `state.currentTask` la marca `taken` con `away` y `machine` (M5), y `TAKEN` dice «ana — vos, hito ana.cobros desde la
  máquina …: ops claim <planning> ana.cobros --here». `autobuild` para con `queue-unavailable` y manda a una persona a
  `--here` (M8). No lo corre solo, porque en la otra máquina puede seguir corriendo algo.
- **El reclamo sin `machine` se trata del lado seguro**: se lee como de otra máquina desde todas, y se niega con «que
  reclamaste antes de que el reclamo dijera desde qué máquina… --here» (M14). Al dueño lo resuelve un comando, y como
  el 592 todavía no salió (`package.json` en 0.124.0), esos reclamos existen sólo en bancos.
- **`publishable` quedó más estricto, y es una quita.** En `HEAD`, `claim()` dejaba pasar cualquier edición de un reclamo
  con `owner` mío en los dos lados. `publishable.test.js:58` lo probaba cambiando `started` con la etiqueta «editar
  machine». Ahora pasa sólo si cambia o se suma la fila `machine` del frontmatter, con forma de id. Cambiar `started`,
  el cuerpo, quitar la fila o escribir una `machine:` en el cuerpo da `foreign`. La aserción de ausencia está en
  `publishable.test.js:64-65` («cambiar started»): se vio roja contra `HEAD` (`602-red-head.txt`) y con M3. Las formas
  raras (`machine: x owner: beto`, la fila en el cuerpo) caen con M21 y M22. El que depende de eso es quien edita a mano
  un reclamo propio: `sync` se lo deja afuera como ajeno. Ningún comando del motor escribe otra cosa en ese archivo:
  `milestoneContent` y `withMachine` son los únicos que lo escriben (`grep` en `engine/` y `automatization/`).
- **El candado del id** (N2 de la primera revisión): dos sesiones que lo crean a la vez generaban dos ids, y el reclamo
  de la que perdía quedaba «de otra máquina». Ahora la segunda espera hasta 2 s y usa el que dejó la primera. Un error
  de escritura sale como mensaje y no como excepción, y un `ops.config.local.json` que es symlink se respeta (M24, M25;
  sonda `602-review/p5.js`).
- **`--here` con `--line` o `--json`** sale con exit 2 (M23). El id se crea recién cuando hay algo que mover, y si una
  escritura falla a mitad del bucle de `moveHere`, deshace las anteriores (N4).
- **La carrera de dos `--here`**: el que pierde decía «sigue en la de antes», y quedaba en la ganadora. Ahora nombra la
  máquina que ganó (M17).
- **El hallazgo de `publishable.test.js:58`**, que probaba otra cosa que su etiqueta, se corrigió con la quita de arriba.

Anotado, sin arreglar. Ninguno impide entregar.

- **N3**, sale al plan, en el punto 11 de la 1c (`docs/plans/large-teams.md:634-641`). Después de un `--here` desde `m2`, `m1` conserva
  sus reservas abiertas, `context` en `m1` le sigue mostrando la suya y `--here` no las lista. `release <hito>`, `done`,
  `worktree` y el guard de límites no miran la máquina. El caso y la sección 7 piden sólo negar la reserva. En el banco
  se ve: tras el `--here` de `m2`, `m1` corre `ops release cobrar` con exit 0. **Lo cierra el caso 620**, que niega
  desde `m1` `done`, `worktree`, `review` y `release <hito>`, y lista en el `--here` las reservas publicadas que
  quedaron atrás. `ops release cobrar` con exit 0 se queda a propósito: es la salida para lo que quedó atrás. El guard
  de límites se decidió que no.
- **R2-2, se decidió que no** (2026-11-28, quien construye; no toca el producto): `ops.config.local.json.lock` y el
  temporal `.<pid>.tmp` no están en `template/gitignore`. El candado vive milisegundos y se borra en el `finally`;
  queda sólo si el proceso muere ahí adentro, y entonces el mensaje nombra la ruta. Sumar la línea bajaría a todas las
  instancias con su próximo `upgrade` por un residuo que nunca se midió, así que queda anotado.
- **R2-1**: el candado guarda el pid y no reconoce a un dueño muerto. Un huérfano hace salir con exit 2 a cada reclamo,
  nombrando la ruta, hasta que se borra. Pasa sólo mientras la máquina todavía no tiene id.
- **R2-3, ya pasaba antes del diff**: crear a mano un reclamo propio acepta un `machine` sin forma, porque
  `validateMilestones` no lo mira. El motor siempre escribe uno con forma.
- **N5**: con `ops.config.local.json` corrupto, todos los hitos propios salen `away`, y la primera negativa manda a
  `--here`, que sale con exit 2 nombrando el archivo. `check` lo avisa.
- `machine()` reescribe `ops.config.local.json` con `JSON.stringify(…, 2)`, y pierde el formato que tuviera.
- **En `m2`, `context` muestra la reserva de `m1` como «ana — vos, desde otro runner»** y no como de otra máquina. Ya
  pasaba con el 592.
- **Opinable, de la pasada de comentarios**: el encabezado de `machine()` (`machine.js:30-31`) nombra los errores de
  lectura y de forma, y no los dos de `create` (candado y escritura).

Lo corrido (scratchpad de la sesión, archivos `602-*`, `602-review/` y `602-autobuild/`):

- **La línea de base**, `602-baseline.txt` y `602-unsynced-baseline.txt`, con el motor de `HEAD` `0a9f5ccf` copiado
  con `git archive`, en sidecar y en embebido. Con ana en dos máquinas, `m2` reserva `reembolsar` con exit 0, que es el
  defecto. `--here` sale con 2 por «bandera desconocida» y el reclamo no tiene `machine`.
- **El rojo**, por vuelta:
  - Las pruebas nuevas contra `HEAD` (`602-red-head.txt`): `claims-machine` no carga, y caen cuatro más (la ausencia de
    `publishable`, el aviso del archivo local, el formato del 592 y la de `autobuild` con `away`).
  - Con sólo `machine.js` agregado a `HEAD` (`602-red-head-machine.txt`), las 9 de entonces en rojo.
  - La integración de `--here` (`602-red-v1.txt`) y las correcciones de la primera revisión (`602-red-v2.txt`), contra la
    versión anterior.
- **El banco real sin modelo**, `602-after.txt` (08:54, después del último cambio al código, de las 08:49), en sidecar y
  embebido, con dos checkouts del mismo bare, `git` y el CLI reales, contra `602-baseline.txt`, el mismo guion con
  `HEAD`. Recortado:

```
$ m1 ana: ops claim cobrar
✓ cobrar tomada por ana
  hito ana.cobros reclamado entero y publicado en el árbol de tareas (6d9f371c): sus tareas son tuyas
claims/ana.cobros.md en m1: … machine: 3e6b414fd003
$ m2 ana: ops context --hito ana.cobros --json
exit=0 task=null taken=[…,{"slug":"reembolsar",…,"milestone":"ana.cobros","away":true,"machine":"3e6b414fd003"},…]
$ m2 ana: ops claim reembolsar (otra máquina)
exit=1   (con HEAD: exit=0, ✓ reembolsar tomada por ana)
$ m2 ana: ops claim ana.cobros --here
exit=0   ✓ ana.cobros pasa a esta máquina (fd0c3ad05f45) y se publicó en el árbol de tareas (fa9087d0)
último commit del remoto: claim ana.cobros (ana)
$ m2 ana: ops claim anular (después de --here)
exit=0
$ m1 ana: ops tasks sync; ops release cobrar; ops claim …
exit=1   cobrar es del hito ana.cobros, que reclamaste desde la máquina fd0c3ad05f45: …
```

  La línea `ops claim reembolsar (m1 ya no es la máquina)` del guion pide en realidad `cobrar`, que acababa de soltar.
  La etiqueta del guion está mal y la salida es correcta.
- **La máquina sin integrar**: `602-unsynced-after.txt` (08:07, antes del último cambio al motor, de las 08:37), `m2`
  sin `sync` pide `reembolsar`. Sale con 1 y «ana.cobros ya lo tenías reclamado desde la máquina de42e1e64e09, y llegó
  al integrar: no quedó ni el reclamo ni la reserva…», sin reserva en disco (M9). El contraste del cierre lo repitió
  sobre el código final con el mismo resultado (`contraste-602-unsynced.txt`), y lo mismo `602-stale-final.txt` (08:16)
  en `contraste-602-stale.txt`.
- **Las mutaciones**, cada una en una copia de `ops copy` en verde antes. Fueron 27: M1, M1b y M2 a M26.
  - En la primera vuelta corrieron las 16 primeras (`602-mutations.txt`), todas rojas.
  - Sobre el código final, en `602-mutations-final-2.txt` (08:51), rojas M1, M1b, M2, M4 a M9, M11 a M14, M16, M17 y
    M19. M3, M10 y M18 cambiaron de texto: se reescribieron en `602-mutations-4.txt` (08:54) y dieron rojas.
  - M20 a M26 corrieron en `602-mutations-3.txt` (08:42), antes del test final de las 08:49. El contraste del cierre las
    repitió contra el test final, en una copia en verde antes (43 de 43): M20 a M25 con `602-mutate-3.js`
    (`contraste-602-m20-25.txt`), y M26 en `contraste-602-m26-m15.txt`, las siete rojas con la misma prueba que antes.
  - M26 y M15 no tienen definición escrita: `602-mutate-3.js` define sólo M20 a M25, y M15 no está en ningún
    `602-mutate*.js`. Las dos que corrieron sobre el código final son reconstrucciones: M26 borra `claims-tree.js:191`,
    y M15 apaga la rama `one.away` de `:148`. M15 corrió dos veces así: en este cierre (base 16 de 16, mutada 14 de 16,
    sin archivo de salida) y en el contraste (`contraste-602-m26-m15.txt`, script `contraste-602-mutate.js`), las dos
    con «la cola de la otra máquina no ofrece el hito…» y «un reclamo sin machine…» en rojo.
- **La corrida real de `autobuild`** (`602-autobuild/`), una sola, autorizada por la persona.
  - El motor se congeló con `git stash create` (`40d85bd8`, sin diferencias con el árbol) y `git archive`.
  - El banco, sidecar en `/var/tmp/cauce-602-run`: ana con dos checkouts del mismo bare. `m2` tiene
    `"machine": "maquina-dos"`, escrito a mano y con forma válida.
  - `m1` corrió `ops claim planning ana.cobros` y escribió `b81327c7e38e`, publicado en `c4a2e573`. `m2` corrió `sync`,
    y `context` dio `TAKEN … (ana — vos, hito ana.cobros desde la máquina b81327c7e38e: ops claim <planning> ana.cobros
    --here)`, con `away: true` en el JSON.
  - `claude -p '/autobuild --max 1'` en `m2` costó USD 0,73 y tardó 60 s. El journal tiene sólo las dos fases de
    Triage (`contract-digest` y `planning-context`, con `hasTask: false`), ni Pick ni Claim.
  - La parada, literal: «la cola tiene 2 tarea(s) y ninguna disponible para este runner. cobrar y reembolsar son del
    hito ana.cobros, que tenés reclamado desde la máquina b81327c7e38e: si se trabaja desde ésta, lo pasa una persona
    con "ops claim <planning> ana.cobros --here"; esta corrida no lo mueve.»
  - El bare quedó igual antes y después (`diff` vacío entre `bare-before.txt` y `bare-after.txt`). No quedaron procesos
    huérfanos y el banco se borró. La sesión queda en `$HOME/.claude/projects/-var-tmp-cauce-602-run-m2/`, copiada como
    `run.session.jsonl`.
- **Dos revisiones independientes**, de subagentes que no construyeron.
  - La primera (`602-review-1.md`): «aprobar con correcciones», con C1 y las notas N1 a N5. C1, N1, N2 y N4 se
    corrigieron, y N3 y N5 quedaron anotados.
  - La segunda (`602-review-2.md`, 08:58, sobre lo que cambió después): «aprobar», con R2-1 a R2-3. Ningún cambio al
    código vino después.
- **`npm run ci`**: en el punto 13.

**Sin probar:** lo que sigue.

- Dos `--here` en carrera real, con dos procesos a la vez. Se midió con el `pre-receive` del 592, simulado.
- Un fallo de escritura a mitad del bucle de `moveHere`, corriendo. La revisión lo leyó, y no tiene prueba.
- Un `ops.config.local.json` symlink colgado, y Windows o `autocrlf`.
- Red real y credenciales. Todo el transporte corrió contra remotos bare locales.
- Codex, Gemini y Antigravity. El prompt de `autobuild` es el mismo para todos, y sólo se corrió Claude Code.
- `autobuild` en la máquina que sí tiene el hito, con el campo `machine` nuevo en el reclamo. Las corridas del 592 son
  anteriores a este cambio.

### Lista de cierre

1. hecho: `602-baseline.txt` y `602-unsynced-baseline.txt`, con el motor de `HEAD` `0a9f5ccf` en sidecar y embebido.
   Ahí `m2` reserva con exit 0, `--here` es «bandera desconocida» y el reclamo no trae `machine`. Los dos `grep` del caso
   dan `exit=1`.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo, en `602-red-head.txt`, `602-red-head-machine.txt` (9 de 9), `602-red-v1.txt` y `602-red-v2.txt`. El
   verde es el punto 13.
4. hecho: las dos mutaciones declaradas (M1 y M2) y las 25 propias del arreglo, 27 en total, todas rojas sobre el código
   final, cada una en su copia de `ops copy` en verde antes. M20 a M26 y M15 se repitieron contra el test final en el
   contraste (`contraste-602-m20-25.txt`, `contraste-602-m26-m15.txt`); M26 y M15 son reconstrucciones, porque su
   definición no quedó escrita. Ninguna sobrevivió.
5. hecho: lo que se quita o reemplaza.
   - `publishable` deja de aceptar cualquier edición del reclamo propio: aserción de ausencia «cambiar started», roja
     contra `HEAD` y con M3.
   - `undo` deja de restaurar el texto de antes: M18 y M19.
   - `release` deja de decir «sigue reclamado» cuando ya no lo está: M20.
   - Sin la clave, lado a lado con `HEAD`: sólo cambia la línea de `--here` (`602-notasks-*`).
   - La reserva desde otra máquina deja de salir: `602-baseline.txt` (`HEAD`) contra `602-after.txt` (08:54).
6. hecho: un banco con dos checkouts del mismo bare, `git` y el CLI reales, sin dobles, en sidecar y embebido, repetido a
   las 08:54, después del último cambio al código. Lo viejo se fue: con `HEAD`, `m2` reserva con exit 0, y con el árbol
   se niega con exit 1.
7. hecho: el caso no pide un agente. Igual se corrió una vez `autobuild` con Claude Code, autorizado por la persona, con
   el motor congelado igual al árbol. Paró en Triage con la parada que manda a `--here`, y el bare no se movió. Otros
   runners y red real están en «Sin probar».
8. hecho: lo que corrió y lo que no.
   - Corrieron sidecar y embebido, con la clave y sin ella, dos máquinas de ana, beto, la máquina sin integrar y la que
     recupera con `--here`, sin red, dos `--here` con el `pre-receive` simulado, `release` contra la otra máquina, el
     archivo local roto, el candado, el symlink (sonda de la revisión), borrar el archivo local a mano y el hito
     personal desde dos máquinas (las dos en el contraste) y una sesión de `autobuild`.
   - No corrieron: la carrera con dos procesos reales, el fallo a mitad de `moveHere`, el symlink colgado, Windows y
     otros runners.
   - Son posteriores al último cambio al código `602-after.txt`, `autobuild` y las salidas `contraste-602-*`.
     `602-unsynced-after.txt`, `602-stale-final.txt` y `602-side-by-side.txt` son anteriores, y las dos primeras se
     repitieron en el contraste con el mismo resultado.
9. hecho: dos de cada cosa. Dos máquinas de ana con dos ids en dos archivos locales, y dos personas. Dos modos y dos
   motores, `HEAD` y el árbol. Dos `--here` sobre el mismo hito, varios hitos en un `--here` («pasan», un commit) y dos
   sesiones creando el id, con el candado.
10. hecho: los dependientes.
    - De `undo`: `writeClaims`, `publish`, `claimTask` y `releaseMilestone` del 592. Su suite sigue verde, y la primera
      revisión comprobó que con `busy` u `offline` el resultado es el de antes.
    - De `exception:claim`: el 598 y quien edita a mano (arriba). Lo escriben sólo `milestoneContent` y `withMachine`.
    - De `taken`: `context`, el esquema de `autobuild` y su prompt, con `away` y `machine`, y su parada.
    - Del archivo local: `validate.js` y su aviso (`local-config.test.js`). Del uso: `ops.js` y `args.js`.
    - El piso de `machine.js` en `coverage-baseline.json`; el plan, con la línea de la guía y la de la 1c; el CHANGELOG.
11. hecho: dos revisiones de subagentes que no construyeron. La primera aprobó con correcciones, que se aplicaron. La
    segunda revisó lo que cambió y aprobó, y después no cambió código salvo un comentario de prueba (punto 12). Lo que
    dejó, R2-1 a R2-3, está anotado. R2-2 lo trae este cambio, y se decidió que no el 2026-11-28 (en «Anotado», con su
    razón): no toca el producto y `template/` bajaría a todas las instancias.
12. hecho: el constructor hizo la pasada en la primera vuelta, y se rehízo en este cierre, uno por uno, sobre los
    comentarios que agrega el diff final. Ninguno es falso. La razón «sale en las negativas que leen otras personas»
    estaba en `publishable.js:36` y repetida en `publishable.test.js:69`, una prueba que transcribía el porqué del
    código: se quitó el comentario de la prueba, y `node --test test/planning/publishable.test.js
    test/repo/comments.test.js` dio 16 de 16. El otro opinable está en «Anotado».
13. hecho: `npm run ci` del constructor después del último cambio al código: exit 0, 2203 de 2203, 169 archivos en su
    piso (`602-ci-final-2.txt`, 08:52), con los dos archivos nuevos stageados.
    Repetido después de escribir este cierre, el plan y el CHANGELOG, antes de quitar el comentario del punto 12: 2203
    de 2203, 0 fallos y 169 archivos en su piso (`602-ci-cierre.txt`; el rc=0 se vio en la sesión, el archivo no lo
    guarda).
14. hecho: el cierre recorre el caso entero, cada ítem con su destino: Resumen, prioridad, reproducción, causa raíz, los
    cuatro pasos del Fix, las dos mutaciones, las dos máquinas, «Sin la clave», las dos decisiones, los tres tradeoffs,
    contexto y relacionados. Lo que manda a otra parte nombra dónde: N3 en el punto 11 de la 1c del plan
    (`docs/plans/large-teams.md:634-641`), y la decisión 1 en la sección 14 (`:726-730`).
15. hecho: nombra lo corrido con su salida, la corrida de `autobuild` con su costo, lo que el enunciado no preveía, lo
    anotado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
