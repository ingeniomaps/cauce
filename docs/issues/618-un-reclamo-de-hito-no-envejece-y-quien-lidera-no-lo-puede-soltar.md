---
caso: 618
titulo: un reclamo de hito no envejece, y quien lidera el alcance no lo puede soltar
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 618 — Un hito reclamado por alguien que se fue de vacaciones queda tomado: nada lo avisa y nadie más lo puede soltar

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la primera parte del punto 11 de la fase 1c
(`docs/plans/large-teams.md:648`: «sin ellos, alguien de vacaciones bloquea su hito»; §7, `:250`, `:267-270`; §12,
`:565-568`). El 592 lo dejó dicho en la guía del piloto («un reclamo de hito no envejece en ninguna salida», plan
`:706-707`) hasta que llegara este caso.

## Resumen

§12 define el reclamo viejo: el de un hito sin ninguna publicación de su dueño en 5 días laborales que toque sus
tareas, sea un cierre o una reserva renovada. El cierre del día renueva la fecha de las reservas en las que trabajó una
sesión de ese día (`seen:`), así que trabajar una tarea larga no se lee como abandono. `ops context` lo avisa a quien
lidera, que puede soltarlo: es la excepción en negrita de §7.

Hoy no existe ninguna de esas piezas:

- un reclamo de hito no tiene edad en ninguna salida;
- `ops release <hito>` de quien lidera se niega;
- borrarlo a mano no se publica, porque `publishable` lo clasifica `foreign`;
- no hay `seen:`.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, registro con `ana`, `beto` y `carla` en `pagos` y
`leads: { pagos: ['carla'] }`, `HEAD` `a3ff0210` (la base común del 610). `ana` reclama `ana.cobros` en la máquina
1. `carla`, que lidera `pagos`, integra en la máquina 2.

## Síntoma

```
$ carla (lidera pagos): ops context
TASK   (sin tarea disponible)
TAKEN  cobrar (ana, hito ana.cobros)
TAKEN  reembolsar (ana, hito ana.cobros)
…
$ carla: ops check (líneas del reclamo)
✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
(exit 0)
$ carla: ops release ana.cobros
ana.cobros lo tiene ana desde 2026-11-29: lo suelta quien lo reclamó.
(exit 1)
$ carla: rm claims/ana.cobros.md && ops tasks sync --now
✓ no había nada propio que publicar
  ! quedaron sin publicar:
    claims/ana.cobros.md (es de ana: no se publica desde esta máquina)
(exit 0)
```

La sonda también intentó envejecer el reclamo editando su `started:` en la máquina de `ana`. Esa edición no salió,
como corresponde: editar un reclamo propio es sólo cambiarlo de máquina (602). Por eso el reclamo tiene la fecha de hoy.
Lo que se ve no depende de la fecha: ninguna salida mira la edad de un reclamo de hito, y el `release` de quien lidera
se niega con cualquier fecha.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/planning/publishable.js:41-46` (`claim`): borrar el reclamo de otra persona es `foreign`. El comentario de
  `:42` dice que la fila de quien lidera «llega con el punto 11 de la 1c».
- `engine/cli/claims-tree.js:165-172` (`releaseMilestone`): si el hito no es mío, se niega (`:171`).
- `engine/cli/validate.js:216-223`: el aviso de reclamo viejo (`CL.warnings`, `engine/planning/claims.js:217-238`) corre
  sobre `CL.read(root)`, las reservas de tarea de ops. Los reclamos de hito no pasan por él a propósito, porque el
  aviso de tres días por rama los daba por abandonados (592, mutación 5). Las reservas de `people/<yo>/claims/` tampoco.
- Ninguna reserva lleva `seen:`: `CL.content` escribe `task`, `owner`, `runner`, `started` y `service`
  (`engine/planning/claims.js:125-128`).

## Fix propuesto

Lo decidido (§7, §12; §14, «Intervalos iniciales»: 5 días laborales):

1. **La edad sale del contenido** (R28), con una función pura `lastActivity(claim, tree)`. Es la fecha más nueva entre:
   - el `started` del reclamo;
   - la `fecha:` de cada entrada de `done/`, activa o archivada, de una tarea del hito con `owner` de quien lo tiene;
   - el `seen:` (o, si no tiene, el `started`) de cada reserva de esa persona en `people/<dueño>/claims/` para una
     tarea del hito.

   `stale(claim, tree, today)` cuenta los días laborales entre esa fecha y hoy, de lunes a viernes, y es viejo con más
   de 5. No se lee el `git log`: el autor de git no es la clave (§3), y el contenido es lo que se publica.
2. **El cierre del día renueva `seen:`** (610). En la publicación de cierre, cada reserva propia de una tarea en la que
   trabajó hoy una sesión de esta máquina pasa a `seen: <hoy>`. «Trabajó» quiere decir que el `wip/` del runner que la
   reservó apunta a esa tarea y se modificó hoy. Editar la reserva propia ya es `own`.
3. **`ops context` se lo avisa a quien lidera el alcance**: a `leads.<team>` el de su equipo, y a `leads.global`
   los de lo global y los de todos los equipos (decisión 1): «STALE  ana.cobros de ana: sin publicar nada de sus tareas desde 2026-11-20 (6 días laborales);
   lo podés soltar con ops release <planning> ana.cobros». A quien lo tiene, en su propio `context`: «tu reclamo de
   ana.cobros envejece el 2026-12-04».
4. **`ops release <hito>` de quien lidera**, si el reclamo está viejo, lo borra y lo publica en el momento. Es la
   excepción `exception:claim-lead-stale` de `publishable`, que juzga con la misma `stale` sobre el árbol integrado:
   `before` es el reclamo de otra persona, `after` es `null`, quien publica lidera ese alcance o lo global (decisión 1), y el reclamo es viejo.
   El mensaje es `release <hito> of <dueño> (<quien lidera>)`. Sin reclamo viejo, la negativa de hoy.
5. **Las reservas del dueño en ese hito** quedan en su carpeta, que nadie más puede tocar. Para que no sigan ocupando,
   una reserva de una tarea cuyo hito ya no tiene el que reservó deja de contar como «ocupada» (`state.js`), y `check`
   se lo avisa a su dueño: «tu reserva de cobrar es de un hito que ya no tenés: soltala».

Sin la clave `tasks`, nada de esto corre; el aviso de tres días de las reservas de ops sigue igual.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `stale` cuenta días corridos | «un reclamo del viernes no está viejo el miércoles siguiente» |
| `stale` ignora `seen:` | «una reserva con `seen:` de ayer mantiene vivo el hito» |
| `stale` ignora las entradas de `done/` | «un cierre de hace dos días mantiene vivo el hito» |
| el cierre del día no renueva `seen:` | «una tarea trabajada hoy sale con `seen: <hoy>` en el cierre» |
| `release` de quien lidera sin mirar la edad | «quien lidera no suelta un reclamo de 2 días» |
| la excepción no mira que lidere ese alcance | «quien lidera otro equipo no suelta el reclamo» |
| quien lidera lo global no alcanza a los equipos | «quien lidera lo global suelta el reclamo viejo de pagos» |
| la reserva huérfana sigue ocupando | «después de soltar, beto reclama el hito y toma cobrar» |
| `context` no avisa | «carla ve STALE ana.cobros; beto no» |

## Decisiones

1. **Decidido el 2026-11-29: quien lidera un equipo suelta los reclamos viejos de su equipo, y quien lidera lo global,
   los de lo global y los de cualquier equipo.** §7 dice «quien lidera» sin decir de qué alcance, y lo global ya
   prioriza por encima de los equipos (§9).

Se decidieron acá:

- **«Días laborales» son de lunes a viernes, sin feriados.** Un calendario de feriados por instancia o por persona es
  configuración nueva, y en sesenta personas los feriados no coinciden. Lo que suelta es una persona que lidera y lo
  mira, no un proceso automático, y el plan ya deja el número para confirmar en el piloto (§14, abiertas).
- La edad sale del contenido y no del `git log`, y «trabajó hoy» se mide con el `wip/` del runner.
- El fix 5, la reserva huérfana, es también el estado en que el 620 deja una máquina tras soltar su hito. El dueño de
  ese estado es este caso.

## Tradeoffs

- **Sólo del lado del cliente**, como toda la tabla (§10, modelo de amenaza): alguien con permiso de escritura puede
  borrar el reclamo de otra persona a mano. La excepción hace bien lo que es legítimo; no impide lo otro.
- **Una tarea larga en una máquina apagada** no renueva `seen:`. Si son más de 5 días laborales, el hito sale viejo, y
  eso es lo que tiene que pasar: nadie lo está trabajando.
- **La renovación depende del 610**: sin cierre del día, ninguna `seen:` se escribe, y un hito trabajado sin cerrar
  tareas envejece. Por eso este caso va después.
- **Retroceso posible**: el reclamo de hito y su `publishable` son del 592 y el 602. `claims-tree.test.js`,
  `claims-machine.test.js` y `tasks-publish.test.js` tienen que seguir verdes, y la salida de `release` sin reclamo viejo
  va lado a lado con la de hoy.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 592, el reclamo de hito, y por qué no pasa por el aviso de tres días.
- 602, `machine` y `--here`: la otra edición legítima de un reclamo.
- 610, el cierre del día, que renueva `seen:`.
- 619, `ops offboard`, que usa el mismo rol de quien lidera para lo demás de una persona que se fue.
- 610 (construido el 2026-11-30, todavía `abierto`): la publicación de cierre es `publishOwn(instance, { reason:
  'closing', closes })` desde `closing()` (`engine/cli/tasks-closing.js:28`), y corre sólo si `due` ve algo propio
  pendiente (`engine/cli/tasks-state.js:71`). El `wip/` del runner no vive en el árbol, así que un día en que la sesión
  trabajó una tarea sin escribir nada publicable no hay cierre y el `seen:` del fix 2 no se renueva: la renovación tiene
  que contar como pendiente, o correr aunque no haya otra cosa.
- 615 (construido el 2026-11-30, todavía `abierto`): el cierre del día ya no espera a que alguien escriba `ops tasks
  sync`. Con la clave `tasks`, el fin de sesión y, como mucho cada 30 minutos, el de turno lanzan `ops tasks sync
  --background` despegado (`engine/hooks/sync-launch.js:28`); Codex sólo en el de sesión, y Antigravity sólo en el de
  turno. Cada lanzamiento corre `closing()`, pero publica sólo si `due` ve algo propio pendiente, así que el hueco de
  arriba sigue: el `seen:` no se renueva en un día sin nada publicable. Si la renovación corre en cada sync y no sólo
  en el que publica, este disparo la hace llegar sin que nadie la pida.
- 611 (construido el 2026-11-30, todavía `abierto`): una `urgent` publicada pasada la hora de cierre deja el día cerrado
  (`closes`, `engine/cli/tasks-closing.js:81`, no mira la causa) y sale con `reason: 'waits'`, no `'closing'`. Si la
  renovación de `seen:` se cuelga del `reason` del cierre, ese día no corre: tiene que colgarse de `closes`, o de cada
  publicación propia.

## Cierre

Se construyó junto con el 624 y el 619, en un solo diff sin commitear sobre `6b93841c` en `feat/large-teams`: 32
archivos de código, stageados (13 nuevos); los documentos, sin stagear. Los tres comparten la
tabla de `publishable`, quién lidera en `people.js` y el paso que corre el cierre del día (`tasks-upkeep.js`). No se
partió: el 618 y el 619 usan el mismo rol de quien lidera, y el 618 y el 624 el mismo paso del cierre. La parte de este
caso:

- `engine/planning/claim-age.js` (nuevo, puro): `workdays` (`:22`), `lastActivity` (`:34`), `stale` (`:43`), `agesOn`
  (`:49`) y `fromFiles` (`:70`), que arma el árbol que juzgan.
- `engine/planning/publishable.js`: `claim(id, …)` (`:44`) da `exception:claim-lead-stale` por `leadReleases` (`:55`).
  `engine/planning/people.js:127`, `covers`.
- `engine/cli/tasks-age.js` (nuevo): `leadRelease` (`:29`), `context` (`:40`) y `lines` (`:60`), las líneas `STALE` y
  `AGE`; las llaman `engine/cli/planning.js:283-284` y `:297-298`.
- `engine/cli/claims-tree.js`: `releaseMilestone` (`:175`) pasa el reclamo de otra persona a `releaseOther` (`:221`), y
  el propio de un hito que la vista no lee a `releaseUnseen` (`:254`). `engine/cli/claims.js`: `release` (`:213`)
  busca el reclamo en el árbol y suelta la reserva huérfana (`:220-227`); `claimTask` (`:122-143`) reusa la reserva
  propia huérfana al volver a reclamar.
- `engine/planning/state.js`: `orphans` (`:68`) y su filtro en `currentTask` (`:82-83`); `engine/cli/validate.js:67`,
  `orphanReservations`, el aviso de `check`.
- `engine/cli/tasks-upkeep.js`: `renew` (`:29`), que corre `upkeep` (`:90`) desde `decide`
  (`engine/cli/tasks-closing.js:59`).
- `engine/cli/tasks-publish.js`: `readHead` con `ages` (`:47`, `:165`), `contextOf` (`:408`) con `today` y `departed`, y
  `publishOwn` (`:421`) con `subject`. `engine/cli/tasks-pace.js`: `classify` (`:34`) cuenta `release … of …` como
  reclamo, y `message` (`:55`) se mudó ahí desde `tasks-publish.js`, al lado de quien lo lee.
- Pruebas: `test/planning/claim-age.test.js` (6), `test/planning/publishable-leads.test.js:27-41` (4) y
  `test/cli/claims-lead.test.js` (11, con el CLI real en dos máquinas).

Contra el caso:

- **Prioridad**, alta. La sostenía que alguien de vacaciones bloquea su hito sin que nadie lo vea ni lo pueda soltar.
  Las dos cosas existen ahora: quien lidera ve `STALE` y lo suelta con `ops release`. Con este caso y el 619, el punto
  11 de la 1c queda hecho.
- **Resumen**: las cuatro piezas que faltaban existen. El reclamo tiene edad en `context` (`STALE` a quien lidera,
  `AGE` a quien lo tiene), `release` de quien lidera suelta el viejo, el borrado sale por `exception:claim-lead-stale`,
  y el cierre del día renueva `seen:`.
- **Reproducción y Síntoma**: la sonda del constructor (`probe.js`) es la del caso, en dos máquinas, sidecar y
  embebido. Contra el motor de `HEAD`, sacado con `git archive` (`baseline-sidecar.txt`, 07:42): carla ve sólo `TAKEN`,
  `release` dice «lo suelta quien lo reclamó» con exit 1, y el borrado a mano queda «es de ana: no se publica». Con el
  código final (`cierre-618-probe-final-sidecar.txt`, 09:40): `STALE  ana.cobros de ana: sin publicar nada de sus
  tareas desde 2026-11-02 (21 días laborales); lo podés soltar con ops release <planning> ana.cobros`; beto no lo ve;
  ana ve `AGE    tu reclamo de ana.cobros envejeció el 2026-11-10: quien lidera lo puede soltar`; `release` publica
  `release ana.cobros of ana (carla)`; beto reclama y toma `cobrar`; y ana, después de integrar, no tiene tarea.
- **Causa raíz**: las cuatro citas son de `a3ff0210`. El comentario de `publishable.js:42` que decía que la fila
  «llega con el punto 11» se reemplazó por el de `leadReleases`. El aviso de tres días de `validate.js` sigue sin mirar
  los reclamos de hito, a propósito.
- **Fix propuesto**, paso por paso:
  1. *La edad sale del contenido*: hecho. `lastActivity` toma el `started`, la `fecha` de las entradas de `done/` de
     las tareas del hito con el `owner` del reclamo —activas y archivadas— y el `seen` (o el `started`) de las reservas
     de la carpeta del dueño. La reserva es de la persona de su carpeta, no de lo que diga su `owner`. Viejo es más de
     5 días laborales, contados en UTC sobre fechas AAAA-MM-DD, así que no depende de la zona.
  2. *El cierre renueva `seen:`*: hecho distinto en dos cosas. `seen:` toma el día del `mtime` del `wip/` del runner, no
     el del cierre: un plan de ayer que recién ve el cierre de hoy no se corre hacia adelante. Y no corre en «la
     publicación de cierre», sino en cada `ops tasks sync` sin `--now` pasada la hora, antes de ver qué se publica (el
     hueco, abajo).
  3. *`context` lo avisa*: hecho, con el texto del caso. A quien lo tiene, `AGE … envejece el <fecha>` y, pasada,
     `envejeció el <fecha>: quien lidera lo puede soltar`.
  4. *`release` de quien lidera*: hecho. Borra el reclamo y lo publica en el momento, con el asunto del caso;
     `publishable` vuelve a juzgar la edad sobre el árbol integrado, y sin `activity` no suelta. Sin reclamo viejo, la
     negativa de siempre, byte a byte para quien no lidera; quien lidera lee además desde cuándo lo puede soltar (N4,
     abajo).
  5. *Las reservas huérfanas*: hecho. `orphans` las saca de lo ocupado en `currentTask`, y `check` le dice a su dueño
     «tu reserva de cobrar es de ana.cobros, un hito que ya no tenés: soltala con `ops release`». `release` la suelta
     aunque el hito sea de otra persona, y si nadie lo reclamó, volver a tomarlo la reusa.

  «Sin la clave `tasks`, nada de esto corre»: hecho y medido. `notasks.js` —`context`, `--json`, `check`, `claim`,
  `release`, `tasks sync` y `release` de un hito— contra el motor de `HEAD` y contra el árbol de trabajo da salidas
  idénticas (`cierre-618-notasks-head.txt` y `cierre-618-notasks-final.txt`, 09:37).
- **Tabla de pruebas y mutaciones**, fila por fila. Todas rojas en copias de `ops copy` verdes antes de mutar
  (`mutations.txt`, `mutations-r1.txt`):
  - *Días corridos*: 618-1, roja. Hecho distinto: la prueba usa el **jueves** siguiente, no el miércoles. Del viernes al
    miércoles son 5 días corridos, que tampoco pasan de 5, así que esa fila no mataba la mutación; al jueves son 4
    laborales y 6 corridos. La repetí al cerrar.
  - *Ignora `seen:`*: 618-2, roja en `claim-age.test.js:30`.
  - *Ignora `done/`*: 618-3, roja en `:42`.
  - *El cierre no renueva*: 618-4, roja en `claims-lead.test.js:196`.
  - *`release` sin mirar la edad*: 618-5a en `publishable` y 618-5b en `release`, rojas en
    `publishable-leads.test.js:27` y `claims-lead.test.js:69`.
  - *Sin mirar el alcance*: 618-6a y 618-6b, rojas en `:32` y `:126`.
  - *Lo global no alcanza a los equipos*: 618-7, roja en `:37` y `:134`.
  - *La huérfana sigue ocupando*: 618-8, roja en `:146`.
  - *`context` no avisa*: 618-9, roja en `:54`.
  - Las que no estaban en la tabla: 618-10 y 618-11 (el hueco, abajo), R1-N3, R1-N4, R2-M2 y R2-M3, todas rojas.
- **Decisiones**:
  - *Quien lidera un equipo, su equipo; quien lidera lo global, todo*: se hizo así, con `covers`.
  - *Lunes a viernes, sin feriados*: se hizo así (`workdays`).
  - *La edad del contenido y «trabajó hoy» del `wip/`*: se hizo así. El `wip/` cuenta si apunta a la tarea; el día es
    el de su `mtime` (N8, anotado).
  - *El fix 5 es también el estado del 620*: `orphans` cubre las dos causas, el reclamo que soltó quien lidera y el que
    la persona pasó a otra máquina; lo dice su comentario.
- **Tradeoffs**:
  1. *Sólo del lado del cliente*: se hizo así. Lo que habilita es el registro local (P1, anotado).
  2. *Una tarea larga en una máquina apagada* envejece: es la conducta de `stale` sin un `seen:` nuevo, la que miden
     las pruebas de `claim-age`. No se midió aparte.
  3. *La renovación depende del 610*: resuelto con el hueco, abajo. La renovación ya no depende de que haya algo
     pendiente.
  4. *Retroceso*: medido. `claims-tree.test.js`, `claims-machine.test.js` y `tasks-publish.test.js` siguen en verde
     (2475 de 2475 en la cadena de ci a mano). La negativa de `release` sin reclamo viejo, lado a lado con la de `HEAD`,
     es igual byte a byte para quien no lidera. Para quien lidera, cambia en dos cosas: suma desde cuándo lo puede
     soltar, y quien lidera **otro** equipo ya no recibe `ana.cobros no está tomada por nadie.` con exit 2, sino la
     negativa de siempre con exit 1. Ningún llamador lee ese código (grep de la revisión 1 en `automatization/`,
     `engine/hooks/` y `engine/cli/`).
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 592: el aviso de tres días por rama sigue sin mirar los reclamos de hito.
  - 602: un reclamo sin `machine`, de antes del 602, se suelta desde la máquina actual (M2, abajo).
  - 610, 615 y 611: el hueco, abajo.
  - 619: usa `leadsAny`, al lado de `covers` en `people.js`, y la misma tabla de `publishable`.
  - 620: dueño compartido de la reserva huérfana.

**El hueco del cierre del día** (610, 611 y 615). Colgar la renovación de la publicación de cierre la dejaba sin
correr en dos días: el que no tiene nada propio pendiente, porque `closing()` publicaba sólo si `due` veía algo (610 y
615), y el de una `urgent` pasada la hora, que publica con `reason: 'waits'` (611). Lo resolvió un paso aparte,
`upkeep` (`engine/cli/tasks-upkeep.js:90`). `decide` lo llama dentro del `then` de `integrate`, bajo su candado y
antes de `TP.outgoing` (`tasks-closing.js:59`), en cada sync sin `--now` pasada la hora, sin mirar `due` ni `reason`.
Lo que escribe queda como algo propio pendiente, con `mtime` de hoy, así que `due` lo ve. Un día trabajado sin otra
cosa sale con `(day close)`, y una `urgent` pasada la hora lo lleva en su misma publicación con `(someone waits)`. Un
error de `upkeep` no frena el cierre: se dice con `⚠`. Lo decidió quien coordina el 2026-12-01. Lo miden
`claims-lead.test.js:196` («… aunque no haya otra cosa que publicar») y `:214` («una urgent pasada la hora sale con
waits y lleva igual la reserva renovada»). Las mutaciones 618-10 (renovar sólo si hay algo pendiente) y 618-11
(saltearla con una `urgent`) dan rojo; la 618-10 la repetí al cerrar. Como `upkeep` corre desde el sync despegado, el
disparo del 615 la hace llegar sin que nadie la pida.

Lo que el enunciado no preveía:

- **`release` busca el reclamo en el árbol**, no en la vista: quien lidera lo global no lee los hitos de equipos que no
  son suyos (`claims.js:220-222`). De ahí sale el cambio de exit de arriba.
- **Un reclamo propio de un hito que la vista ya no lee** (revisión 1, N3): antes caía en la negativa ajena, con un
  mensaje falso. Ahora `releaseUnseen` lo suelta desde la máquina del reclamo y lo publica, y dice que una reserva de
  sus tareas no se ve desde acá. Uno sin `machine`, de antes del 602, se suelta desde la máquina actual (revisión 2, M2;
  decidido por quien coordina el 2026-12-01). No hay un «allá» que lo diga, `--here` no lo alcanza, y la otra salida
  era esperar a que quien lidera lo soltara viejo. Si la publicación falla, mira lo integrado antes de decir que sigue
  reclamado (M3).
- **Quien lidera, ante un reclamo que no está viejo** (N4), lee «vos, que liderás su alcance, lo podés soltar desde el
  <fecha> si sigue sin publicar nada».
- **Volver a reclamar reusa la reserva huérfana** (`claims.js:135-141`), en vez de negarse por la reserva propia.
- **Dependientes corregidos**: `test/planning/publishable.test.js` afirmaba que soltar el reclamo viejo ajeno no tenía
  fila; ahora afirma que sin `activity` no se suelta. El fixture de `test/planning/view.test.js` reservaba una tarea de
  un hito compartido sin reclamo, un estado que producción no produce y que el fix 5 lee como huérfano; se le sumó el
  reclamo.

Anotado, sin arreglar. Ninguno impide entregar:

- **Un `seen:` futuro** (revisión 1, N5), por un reloj mal puesto o escrito a mano en la reserva propia, mantiene vivo
  el reclamo, y `check` no valida `seen`. Queda dentro del dueño.
- **`seen:` depende del `mtime` del `wip/`** (N8): una fase larga que no reescribe el plan no renueva.
- **El registro local habilita** (P1, previo): un `left` o un `leads` sin mergear en ops ya habilita. Es la confianza
  que existía para `leads`.

Lo corrido (scratchpad de la sesión: `evidencia-618-624-619.md`, `618-624-619-builder-report.md`,
`618-624-619-review-{1,2}.md` y las salidas al lado). Todo el 2026-12-01, en hora local (UTC−5):

- **La línea de base**, de 07:42 a 07:51: `probe.js` con el motor de `HEAD`, en sidecar y embebido
  (`baseline-sidecar.txt`, `baseline-embedded.txt`). Las pruebas nuevas contra `HEAD` (`red-baseline.txt`, 08:02):
  18 de 18 rojas, que son 15 pruebas del CLI y los 3 archivos puros, que caen enteros por módulo ausente.
- **La construcción**: `after-*.txt` (08:12); 224 de 224 en 22 archivos con la hora local y con `TZ=Asia/Kolkata`
  (`tz-local.txt`, `tz-kolkata.txt`, 08:07); la cadena de ci a mano (`ci-*.txt`, de 08:23 a 08:36): `coverage` cayó en
  la primera por el fixture de `view.test.js`, y en la segunda dio 0, con 2466 de 2466. Mutaciones en `mutations.txt`
  (08:40). La segunda vuelta, la del marcado del 619, llevó la cadena a 2468 (`ci2-*.txt`, `ci3-coverage.txt`, 08:53).
- **La revisión 1** (09:02), de un subagente que no construyó: no aprobar, por B1 y B2 (del 619 y el 624), con N1 a N8
  y P1. Corrió 59 de 59, 192 de 192 y sondas puras.
- **La tercera vuelta**: 7 pruebas rojas contra la versión anterior (`red-review1.txt`, 09:04); la sonda otra vez
  (`after-r1-*.txt`, 09:07); 244 de 244 local y Kolkata (`tz-r1-*.txt`); 35 mutaciones rojas (`mutations-r1.txt`,
  09:16); la cadena dos veces, local y Kolkata, con 2472 de 2472 (`ci4-*.txt`, de 09:13 a 09:20).
- **La revisión 2** (09:23), acotada a lo que cambió: aprobar, con M1 a M3.
- **La cuarta vuelta**: su último cambio de código es de las 09:25:58 (`claims-tree.js`, por `stat`). Tres pruebas
  rojas contra la versión anterior y R2-M1 a R2-M3 rojas (`mutations-r2.txt`, 09:27); 68 de 68 local y Kolkata
  (`tz-r2-*.txt`, 09:28); `test/repo` 173 de 173 (`repo-r2.txt`); la cadena a mano (`ci5-*.txt`, de 09:29 a 09:32):
  `check`, `automation`, `integration` y `dead-code` con 0, `coverage` con 0, 2475 de 2475 y 189 archivos en su piso.
  Quien coordina revisó esa vuelta leyendo `engine/planning/offboard.js:44-54` (la sustitución del `owner` en el
  frontmatter) y `engine/cli/claims-tree.js:240-275` (`releaseUnseen`, con M2, M3 y la rama `now`). No encontró nada,
  y esa lectura no tiene salida escrita.
- **La quita del comentario**: la pasada de comentarios de quien cierra encontró una razón en dos lugares —que
  `--here` no alcanza un hito que la vista no lee estaba en el encabezado de `releaseUnseen` y en un comentario dentro
  de la función— y quien coordina quitó el de adentro a las 09:48:46 (por `stat`). La razón queda sólo en el
  encabezado (`claims-tree.js:252-253`). Fue sólo un comentario: lo que corrió antes vale para la conducta, y
  `npm run ci` corrió después.
- **`npm run ci`**, de quien coordina, de 09:48 a 09:52 (`618-624-619-npm-ci.txt`): 2475 de 2475 y 189 archivos en su
  piso, con exit 0 visto por quien coordina en su terminal.
- **El contraste del cierre** (`contraste-618-624-619.md`, de 09:53 a 10:05), de un subagente que no construyó ni
  cerró, sobre el código final: 77 de 77 local y con `TZ=Asia/Kolkata`; contra `HEAD`, 25 rojas de 26; tres
  mutaciones, C-618 (`>=` en `stale`) y C-619-B1 rojas, y C-624 sobreviviente (el 624 lo dice); la sonda igual a la
  de las 09:40.
- **La quinta vuelta**, después del contraste y sin cambiar el motor (`618-624-619-builder-report.md`): dos pruebas
  nuevas, `tasks-upkeep.test.js:124` (una ruta vieja modificada en disco no se archiva) y `offboard.test.js:91` (si
  el push se rechaza, el disco queda como estaba y no hay commit local). Verdes en una copia de `ops copy`
  (`contraste-green-copy.txt`, 10:08) y rojas con C-624 (sin el filtro `dirty`) y C-619 (`apply` sin restaurar)
  (`mutations-contraste.txt`); 34 de 34 local y con `TZ=Asia/Kolkata` (`tz-c-*.txt`, 10:09); `test/repo` 173 de 173
  (`repo-c.txt`). Después, `npm run ci` de 10:12 a 10:14 (`618-624-619-npm-ci-2.txt`): exit 0 según quien coordina,
  2477 de 2477 y 189 archivos en su piso.
- **Lo que corrí al cerrar**, sobre el código final:
  - Una copia de `ops copy`, movida a `/var/tmp/cauce-close-618-mut`, comparada con `cmp` contra el árbol en dos
    archivos, dio 41 de 41 en las 7 pruebas nuevas antes de mutar (09:36). Seis mutaciones de `mutate.js`, todas rojas
    (`cierre-618-624-619-mutations.txt`, de 09:36 a 09:37): de éste, 618-1 y 618-10. Cada archivo volvió igual al del
    árbol (`cmp`).
  - `notasks.js` contra `HEAD` por `git archive` y contra el árbol de trabajo: idénticas (09:37).
  - `probe.js` con el motor final, en sidecar y embebido (09:40): igual a `after-r1-*.txt` salvo la ruta del banco
    (`cierre-618-probe-diff-*.txt`).
  - Las dos copias se borraron después de leer la ruta resuelta, y quedaron 0 procesos huérfanos.
  - La pasada de comentarios sobre las 150 líneas que el diff agrega en `engine` y las 31 de `test`: el hallazgo que
    quitó quien coordina (arriba, «La quita del comentario»).
  - `node --test test/repo/issues.test.js test/repo/language.test.js test/repo/foreign-names.test.js`, después de
    escribir los tres cierres, el plan y el CHANGELOG: 17 de 17, a las 09:47.

**Sin probar:** una sesión real de un runner, con el sync despegado del 615, que renueve `seen:`; aquí se corrió
`ops tasks sync` por el CLI. La renovación desde el `wip/` de una línea con worktree propio (`--line`). Dos máquinas con
el mismo id de runner. macOS y Windows.

### Lista de cierre

1. hecho: `probe.js` con el motor de `HEAD` por `git archive`, sidecar y embebido, de 07:42 a 07:51, y las 18 pruebas
   nuevas rojas contra `HEAD` (`red-baseline.txt`); el plan es el «Fix propuesto» con las decisiones de construcción.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: 18 de 18 rojas contra `HEAD`, 7 contra la versión de la revisión 1 y 3 contra la de la revisión 2; en verde,
   2475 de 2475 en `ci5-5.txt`.
4. hecho: 618-1 a 618-11, R1-N3, R1-N4, R2-M2 y R2-M3, rojas en copias verdes antes de mutar; al cerrar, 618-1 y 618-10
   otra vez, rojas.
5. hecho: lo que reemplaza es la negativa de `release` y el `foreign` del reclamo ajeno. La negativa sin reclamo viejo,
   lado a lado, es la de `HEAD` byte a byte para quien no lidera (el cambio para quien lidera, en Tradeoffs). La
   ausencia de la fila vieja la cambió `publishable.test.js`, y 618-5a la pone roja. Sin la clave, idéntica (09:37).
6. hecho: `probe.js` con el CLI y git reales en dos máquinas, sidecar y embebido; lo viejo se fue: `release` ya no se
   niega con el reclamo viejo, y el borrado ya no queda «es de ana».
7. no aplica: ningún paso depende de un modelo. El disparo despegado que corre el sync se midió en el 615, y lo que este
   caso suma corre dentro de ese sync, ejercido con el CLI real.
8. hecho: corrieron la sonda en sidecar y embebido, sin la clave, quien lidera el equipo, otro equipo y lo global, el
   reclamo sin `machine`, la publicación que falla y `TZ=Asia/Kolkata`; no, una sesión real ni `--line` (Sin probar). La
   sonda, la de sin la clave y las mutaciones de cierre son posteriores al último cambio de conducta (09:25:58); el
   último cambio de código, la quita de un comentario a las 09:48:46, es posterior, y después de ella corrieron `npm run
   ci` y el contraste.
9. hecho: dos máquinas (ana y carla o beto), dos modos, dos alcances de quien lidera (pagos y lo global) y dos zonas
   horarias.
10. hecho: se corrigieron `publishable.test.js`, el fixture de `view.test.js`, el comentario de `claim` en
    `publishable` y el de `releaseMilestone`; el cambio de exit se buscó en los llamadores (revisión 1); el plan, el
    CHANGELOG y el 624 y el 619.
11. hecho: dos revisiones independientes (09:02, no aprobar, con B1 y B2; 09:23, aprobar con M1 a M3); la cuarta vuelta
    la revisó quien coordina, que no escribió el código, leyendo `engine/planning/offboard.js:44-54` (la sustitución del
    `owner` en el frontmatter) y `engine/cli/claims-tree.js:240-275` (`releaseUnseen`, con M2, M3 y la rama `now`), sin
    encontrar nada; esa lectura no tiene salida escrita.
12. hecho: la pasada de quien cierra sobre los comentarios del diff entero, con un hallazgo, ya corregido por quien
    coordina (09:48:46).
13. hecho: `npm run ci` sobre el código final, de quien coordina, de 10:12 a 10:14 del 2026-12-01
    (`618-624-619-npm-ci-2.txt`): exit 0 (visto por quien coordina en su terminal; el archivo no lo guarda), 2477 de
    2477 y 189 archivos en su piso. Corrió después de la quita del comentario y de las dos pruebas del contraste; el de
    09:48 a 09:52 (`618-624-619-npm-ci.txt`, 2475 de 2475) era anterior a ellas.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, Causa raíz, los cinco pasos del Fix, la tabla,
    las Decisiones, los cuatro Tradeoffs, Contexto y Relacionados, con el hueco del 610, el 611 y el 615.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
