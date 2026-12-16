---
caso: 754
titulo: la revisión cierra el hito aunque le queden tareas
estado: resuelto
resuelto-en: 0.127.0
prioridad: alta
version-detectada: 0.127.0
---

# 754 — La revisión cierra el hito aunque le queden tareas

**🟢 resuelto en 0.127.0** · detectado en 0.127.0 · prioridad **alta**: la revisión escribe el checkpoint del hito sólo
cuando no le queda ninguna tarea abierta, y `ops work` ya no para después de cada tarea.

## Resumen

Con el trabajo repartido entre quien construye y quien revisa (caso 430), la corrida de revisión cierra una sola tarea y
sale del bucle por `if (completed.length) break`, sin marcar `cut`. El cierre lee `!cut` como «el hito terminó» y escribe
`checkpoints/<hito>.md` en `pendiente`, que frena todas las corridas siguientes (`awaiting-review`) hasta que una persona
lo resuelva. Con varias tareas en un hito, alguien tiene que resolver un checkpoint falso después de cada una.

## Reproducción

Con el banco del 744 (una instancia sidecar, quien construye y quien revisa en la misma máquina, Claude Code 2.1.348):

1. Un hito con más de una tarea y `runner.humanCheckpointBetweenMilestones: true`, que es lo que trae el molde.
2. `ops work`.

## Síntoma

Un hito de 11 tareas. El encendido corrió tres vueltas (la revisión de `op-mul`, y la construcción y la revisión de
`op-div`) y paró:

```
{"rounds":[…3…],"stop":"planning frenado: awaiting-review","trouble":false}
$ git log --oneline -2
da19c5c chore(planning): await review of ops
650d168 chore(planning): close op-div
$ head -4 planning/checkpoints/ops.md
---
status: pendiente
hito: ops
```

Y el runner lo dijo: «`checkpoints/ops.md` dice que el hito terminó, y no es así: le quedan 9 tareas. Lo armó porque con
`--role review` no quedaba otra tarea para revisar, y lo leyó como cierre del hito».

## Causa raíz

`automatization/workflows/autobuild.js`:

- En el bucle de Pick, `if (ROLE === 'review') { if (completed.length) break`. Sale sin `cut = true`, a diferencia de las
  otras salidas que dejan tareas del hito en la cola (`--max`, el reclamo declinado).
- En el cierre, `if (completed.length && contract.humanCheckpoint && !cut && !crossed)` escribe el checkpoint.

En las corridas del 430 y del 744 no se vio, porque cada hito tenía una sola tarea.

## Fix propuesto

Que la revisión escriba el checkpoint sólo si el hito no tiene otra tarea en la cola ni en un WIP. Por ejemplo, releer el
contexto antes de cerrar y marcar `cut` si `planning.hasTask && planning.hito === currentMilestone`. Es la misma
condición con que el bucle sin rol sigue con la tarea siguiente.

## Tradeoffs

Releer el contexto cuesta una lectura más por revisión. Un hito con una tarea manual pendiente sigue abierto, igual que
sin rol.

## Contexto de descubrimiento

Las pruebas reales del 744 (2026-12-16), buscando el tope de 20 vueltas de `ops work` en un solo encendido. Para
alcanzarlo hubo que apagar el checkpoint entre hitos en el banco.

## Relacionados

- **430**: el reparto en dos roles, que introdujo esta salida del bucle.
- **293**: el mismo defecto con `--max 1`, arreglado marcando `cut`.
- **744**: `ops work`, al que esto frena después de cada tarea.

## Cierre

En cuatro commits, porque las revisiones encontraron tres veces que el arreglo anterior se quedaba corto:

- `849ee860`: la salida del rol de revisión marca `cut` si la tarea que ofrece la cola es del mismo hito.
- `4fe77a8a`: no alcanzaba. La tarea que ofrece la cola deja afuera las que esperan una dependencia, las reservadas por
  otro y las manuales, así que con una de ésas el hito se seguía cerrando. Ahora la revisión pregunta
  `ops context --hito <hito> --json` (el pedido `milestone-left`) y deja el hito abierto mientras `queued` no sea cero.
  Si no puede leerlo, lo escribe: uno de más frena, uno de menos se saltea la revisión humana.
- `fb1c9e6e`: contar las manuales dejaba sin checkpoint para siempre a un hito cuya última tarea abierta era manual,
  porque la cierra la sesión y ninguna revisión llega a escribirlo. Ahora es `queued > manual`, la misma comparación que
  hace la corrida sin rol. Además el pedido se salta si el checkpoint no se puede escribir (sin
  `humanCheckpointBetweenMilestones`, o en una revisión de otra máquina), porque `ops work` lo pagaría en cada revisión.
- `7be11957`: con un reclamo propio abierto, `--hito` no acota y `queued` cuenta toda la cola, y el JSON no lo decía.
  `ops context --json` trae ahora `milestoneSkipped`, y la revisión lo lee como «no se pudo leer», o sea que escribe.

**El caso decía dos cosas que no eran ciertas**, y quedan corregidas acá. El «Fix propuesto» era la condición de
`849ee860`, que no alcanzaba. Y la línea de «Tradeoffs» según la cual un hito con una manual pendiente seguía abierto
«igual que sin rol» era al revés: sin rol, el checkpoint se escribía. Ahora hacen lo mismo los dos caminos, y la manual
no frena el checkpoint.

**La prueba real**, en `/var/tmp/cauce-bench-744b` y `/var/tmp/cauce-bench-754`, con Claude Code 2.1.348, `ops work`,
quien construye y quien revisa en la misma máquina, y el molde por defecto: checkpoint entre hitos y revisión del hito
prendidos.

- Antes del arreglo (motor de `8432247f`), un hito de 11 tareas paró a las tres vueltas con `checkpoints/ops.md` en
  `pendiente`.
- Con el motor de `4fe77a8a`, el hito `ops` tenía `op-mul`, `op-neg` y `op-inc`, que espera `op-zzz` del hito `luego`.
  Fueron seis vueltas: `op-mul` y `op-neg` sin checkpoint, porque `op-inc` esperaba, y después `op-zzz`, cuyo cierre
  escribió `checkpoints/luego.md` y paró ahí. USD 22,53.
- Con el motor final (`7be11957`), en el mismo banco, reinstalado:
  - resuelto `luego`, `op-inc` se construyó y revisó, y su cierre escribió `checkpoints/ops.md`;
  - resuelto `ops`, el hito `mano` tenía `op-sq` y la manual `doc-math`. `op-sq` se construyó y revisó, y su cierre
    escribió `checkpoints/mano.md` con la manual todavía en el BACKLOG.
  - Las cuatro corridas costaron USD 16,68.
- Una corrida intermedia sobre `849ee860`, en un banco anterior con la misma máquina, se cortó a las cinco vueltas al
  cambiar el motor. Ese banco se borró y no queda su registro: no cuenta para el veredicto.

**Las pruebas:**

- `test/workflows/autobuild-roles.test.js`, «quien revisa cierra el hito sólo si no le queda ninguna tarea abierta
  (caso 754)». Cubre:
  - una tarea abierta no cierra el hito;
  - sin nada abierto, sí;
  - con sólo manuales, sí;
  - sin poder leer lo que queda, sí;
  - el pedido nombra el hito y trata `milestoneSkipped` como no leído;
  - sin checkpoint configurado no se gasta el agente.
- `test/cli/context-milestone.test.js`: el JSON de `context --hito` dice `milestoneSkipped` vacío sin reclamo propio y el
  motivo con uno, y `queued` pasa de 1 a 2.
- `test/support/autobuild-harness.js` contesta `milestone-left` con «el hito terminó», que es lo que las pruebas de
  revisión anteriores daban por supuesto.
- Dos trinquetes contaron una consigna más: `context-sync.test.js` (5 `context` dictados) y `runners-contract.test.js`
  (76, clasificada con su razón).

**Mutaciones**, en el árbol con respaldo y `diff` al restaurar. Todas se pusieron en rojo:

- `cut = false`, y la condición de `849ee860` sobre el código final.
- `queued > 0`, sin las manuales.
- Sin `left.readOk`, y `>=` en vez de `>`.
- Sin `contract.humanCheckpoint` en la guarda del pedido.
- Sin el campo `milestoneSkipped` en el JSON de `context`.

Dos sobreviven, y quedan contestadas:

- **Sin `!crossed` en la guarda del pedido.** El bloque del checkpoint ya exige `!crossed`, así que lo único que cambia
  es un agente de más.
- **Sin `${ON_LINE}` en el comando.** Con una línea el hito queda oculto, el comando sale con REFUSED y se escribe:
  la dirección segura.

**Lo que no entró**, con su destino:

- **755**: en modo de roles, la revisión del hito ve sólo la tarea de la última corrida. Antes del arreglo cada tarea
  tenía una revisión del hito de una sola tarea, que repetía la revisión por tarea. Ni antes ni ahora se revisa el
  conjunto. Escrito en este mismo cambio.
- **El camino sin rol** sigue escribiendo el checkpoint cuando lo que le queda al hito espera una dependencia y la cola
  ofrece una tarea de otro hito: sale por `planning.hito !== currentMilestone`. Con la cola sin nada disponible para en
  `queue-unavailable` y no lo escribe. Es la conducta de antes, que este caso no tocó. Lo anoto acá y no abro un caso:
  con `ops work` no se corre sin rol.
- **756**: en la revisión de `op-neg` el archivo de campos de `ops done` ya existía de un banco anterior con la misma
  máquina, y `done/op-neg.md` quedó citando un commit que no existe. No es de este caso; escrito en este mismo cambio.
- **Un `currentMilestone` vacío** escribe `checkpoints/.md`, como antes del arreglo. Sólo se alcanza con una tarea en
  Review que ya no está en la cola.

**Sin probar:** dos cosas, que cuidan las pruebas y no corrieron en real.

- `milestoneSkipped` en una corrida real. Hace falta que el runner de la revisión tenga un reclamo propio abierto
  después del `done`, y `ops work` no lo produce: build y review van en secuencia con el mismo id. Lo cuidan las dos
  pruebas.
- Una tarea reservada por otra persona dentro del hito. Se cuenta en `queued`, comprobado con el CLI en una copia por
  la cuarta revisión, y no en una corrida real.

### Lista de cierre

1. hecho: antes del arreglo, el banco paró a las tres vueltas con un checkpoint falso de un hito al que le quedaban 9
   tareas.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: la prueba del 754 se vio en rojo antes de cada arreglo, por la razón que nombra cada aserción. La de
   `context-milestone`, en rojo sin el campo.
4. hecho: las mutaciones de arriba, primero en el árbol con respaldo y `diff`, y el contraste las repitió todas en una
   copia de `ops copy`, con el mismo resultado. Las dos que sobreviven están contestadas.
5. hecho: lo que se quita es el checkpoint escrito después de cada tarea. La aserción de ausencia es «con una tarea
   abierta del hito, no terminó», en rojo con `cut = false`. Antes y después sobre el mismo caso real: el hito de 11
   tareas paraba a las tres vueltas, y el de tres corrió seis vueltas sin checkpoint falso.
6. hecho: 14 corridas reales en dos bancos, sin dobles, sobre tres motores. Las del veredicto son las del motor final.
7. hecho: el runner real es Claude Code 2.1.348 con `autobuild` en sus dos roles.
8. hecho: la prueba real se repitió sobre el motor del último commit de código, `7be11957`, con el workflow reinstalado
   en el banco.
9. hecho: tres hitos cerrados por la revisión. Uno con una tarea en espera (`ops`), uno de una tarea (`luego`) y uno con
   una manual (`mano`).
10. hecho: dependían de lo cambiado:
    - el arnés de las pruebas de revisión, que ahora contesta `milestone-left`;
    - los dos trinquetes que cuentan consignas;
    - el JSON de `context`, al que se le suma un campo (`docs/public-api.md`: «Sumar campos no rompe»). Su único
      consumidor que lo parsea entero, `engine/cli/work.js`, no mira las claves;
    - el PROTOCOL, que ya decía «el hito que se cerró deja `checkpoints/<hito>.md`».
11. hecho: cuatro revisiones independientes.
    - La primera, la segunda y la tercera encontraron cada una un hueco que impedía entregar o convenía corregir:
      `4fe77a8a`, `fb1c9e6e` y `7be11957`.
    - La cuarta no encontró nada que impida entregar, y su única corrección, nombrar en el CHANGELOG a la tarea que tiene
      otra persona, entró en este cambio.
12. hecho: los comentarios nuevos se recorrieron uno por uno.
    - El de la salida de revisión dice por qué no alcanza la tarea ofrecida, por qué las manuales no cuentan y en qué
      dirección se equivoca.
    - El de `MILESTONE_LEFT` dice qué cuenta `queued`.
    - El encabezado de `context-milestone.test.js` dice por qué el campo existe, y por eso el campo no lleva comentario
      en `planning.js`.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, en verde.
14. hecho: el Resumen y la Causa siguen valiendo, salvo una frase de la Causa: «en las corridas del 430 y del 744 no se
    vio» vale para las primeras corridas del 744, de un hito por tarea; el síntoma salió de una corrida posterior del
    mismo caso, con un hito de 11. El «Fix propuesto» no alcanzaba, uno de los «Tradeoffs» era falso, y los
    relacionados (430, 293, 744) están.
15. hecho: nombra lo corrido con su costo y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`, y la entrada en «Corregido» del CHANGELOG de 0.127.0.

