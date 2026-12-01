---
caso: 618
titulo: un reclamo de hito no envejece, y quien lidera el alcance no lo puede soltar
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 618 — Un hito reclamado por alguien que se fue de vacaciones queda tomado: nada lo avisa y nadie más lo puede soltar

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es la primera parte del punto 11 de la fase 1c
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
