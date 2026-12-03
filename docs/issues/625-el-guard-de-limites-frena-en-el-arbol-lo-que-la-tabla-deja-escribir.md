---
caso: 625
titulo: el guard de límites frena en el árbol de tareas lo que la tabla de §7 deja escribir y sync publicaría
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 625 — El guard de límites frena en el árbol lo que la tabla de §7 deja escribir, y la acción humana para otra persona que dicta el 611 no se puede escribir

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el punto 13 de la fase 2 (`docs/plans/large-teams.md:701`;
§10, `:518`), que va antes de que el modo lo use alguien fuera del piloto (`:698`). Y hoy ya frena el camino que el 611
le dicta al agente: una acción humana para otra persona va en `teams/<equipo>/human/<yo>.<nombre>.md`
(`automatization/shared/human.js:16-23`), y esa escritura se frena. Lleva además el punto 15a, que los guards lean sin
integrar, porque el guard nuevo es el que tendría motivo para integrar, y N5 del 605, el costo de leer la revisión en
cada escritura, que corre en el mismo camino (pasó del 627 el 2026-12-01).

## Resumen

Dentro del árbol de tareas, el guard de límites abre dos cosas y nada más: la carpeta de la persona (570) y el archivo
de cada hito compartido que tiene reclamado (592). La tabla de §7, que `publishable` ya aplica fila por fila para `sync`
(598), deja escribir más: lo que lleva el prefijo propio en `teams/` y `global/` —hitos sin reclamo, entradas de inbox,
acciones humanas— y el `status` de una acción humana dirigida a uno. El guard y `sync` contestan distinto sobre la misma
ruta: el agente no puede escribir lo que `sync` publicaría.

Cuatro cosas más que el caso tiene que dejar dichas, porque las pide el plan y hoy no constan:

- **La variante de shell es de forma.** Un `printf >` al árbol lo frena igual que la herramienta de archivos. Un
  `node -e "fs.writeFileSync(…)"` o un `python3 -c "open(…)"` sobre la carpeta de otra persona pasan
  (`engine/hooks/shell-writes.js:14-17` ya lo dice). Lo cerrado por defecto (R27) es `publishable` en `sync`, que nunca
  publica lo `foreign`.
- **Ningún guard integra hoy en los tres grupos medidos** (punto 15a): con un `git` que anota cada subcomando, los
  grupos `pre-files`, `pre-shell` y `stop` no llamaron `fetch`, `pull`, `push`, `ls-remote` ni `clone`, en embebido y
  en sidecar. Los otros cinco grupos de `hookGroups` (`engine/hooks/run.js:108-122`: `pre-read`, `pre-mcp`, `post-mcp`,
  `prompt`, `prompt-notice`) no se midieron, ni el camino de una revisión del 605 (la sonda no siembra un WIP en
  Review, aunque su comentario lo diga). Por lectura, ningún módulo de `engine/hooks/` llama `fetch`: los `fetch` del
  motor están en `engine/cli/` (`tasks.js`, `tasks-sync.js`, `tasks-publish.js`, `tasks-consolidate.js`,
  `review-take.js`). Ninguna prueba lo sostiene, y el guard nuevo necesita reclamos y quién tiene cada tarea, que `sync`
  lee del árbol integrado (`publishable.js:8-12`).
- **El evento `Stop` sí integra, y a propósito**: además del grupo `stop`, corre `automatization/hooks/tasks-sync.sh`,
  que lanza `ops tasks sync` despegado (`engine/hooks/sync-launch.js:1-11`, caso 615). No es un guard. La prueba de
  ausencia de red va por grupo de guards, no por evento, o se pone roja por diseño.
- **N5: cada escritura paga la lectura de la revisión** (venía del 627). Con un WIP en Review, `taskTrees` lee la
  revisión —la vista y un `git show` de la reserva publicada— en cada escritura, vaya o no al árbol de la revisión:
  `workspace-boundary` pasa de 23,3 a 35,2 ms en proceso. El 605 lo midió en 26,6 → 39,7 ms.

## Reproducción

`fase2/probe-13.js` del scratchpad de la sesión. Corre sobre el banco de dos máquinas de `test/support/tasks-bench.js`
(`machines`), en embebido (raíz `.`) y en sidecar (raíz `..`), con `ana` y `beto` en `pagos`. El registro tiene también
a `lidia`, que lidera `pagos`. El motor está enlazado en `node_modules` de la instancia. Cada escritura va por el shim
instalado (`automatization/hooks/guard-workspace-boundary.sh` y `guard-shell.sh`), con el payload por stdin y
`CAUCE_OWNER=ana@example.com`. En el árbol hay una acción humana de `beto` con `for: ana` y un hito de `beto` sin
reclamo.

## Síntoma

Igual en los dos modos (embebido abajo; sidecar, línea por línea, el mismo exit):

```
Write  people/ana/notes/x.md                    exit=0   tabla=own
Write  teams/pagos/human/ana.pedir-acceso.md    exit=2   tabla=own (lo dicta shared/human.js)
       | BLOQUEADO: <banco>/m1/acme-ops-tasks/teams/pagos/human/ana.pedir-acceso.md está dentro del árbol de tareas y fuera de tu carpeta: …
Write  teams/pagos/inbox/ideas/ana.una-idea.md  exit=2   tabla=own
Write  teams/pagos/backlog/ana.nuevo.md         exit=2   tabla=own (hito de equipo propio, sin reclamo)
Write  teams/pagos/human/beto.dar-acceso.md     exit=2   tabla=exception:human-status (for: ana)
Write  teams/pagos/human/beto.otra.md           exit=2   tabla=foreign
Write  teams/pagos/backlog/beto.cobros.md       exit=2   tabla=foreign
Write  people/beto/notes/x.md                   exit=2   tabla=foreign
Write  global/backlog/ana.global.md             exit=2   tabla=foreign (ana no lidera global)
Write  claims/beto.cobros.md                    exit=2   tabla=foreign
Write  done/cobrar.md                           exit=2   (lo escribe ops done)
Write  inventado/x.md                           exit=2   tabla=foreign
Shell  printf x > …/teams/pagos/human/ana.pedir-acceso.md          exit=2
Shell  printf x > …/people/beto/notes/y.md                          exit=2
Shell  node -e "require('fs').writeFileSync('…/people/beto/notes/z.md','x')"   exit=0
Shell  python3 -c "open('…/people/beto/notes/w.md','w').write('x')"           exit=0
Shell  git -C <árbol> rm -q --cached people/beto/a1 ; git -C <árbol> checkout -- …/beto.otra.md   exit=0
pre-files (grupo entero, proceso incluido) sobre people/ana: mediana 122.3 ms (embebido), 116.3 ms (sidecar), 20 corridas
```

Re-corrida en la revisión del 2026-12-01, sobre el mismo `HEAD`: los mismos 17 exits en los dos modos, y la mediana
119,0 ms (embebido) y 118,0 ms (sidecar). La última fila de shell no la explicaba el caso: `git checkout -- <ajeno>`
reescribe un archivo ajeno y el guard no lo lee como escritura. Es la misma clase que `node -e`: la variante de shell
lee redirecciones y comandos que escriben, no subcomandos de git que sobrescriben el árbol (`checkout --`, `restore`,
`reset --hard`, `stash pop`).

La columna `tabla` es lo que devuelve `publishable` sobre la misma ruta, corrido aparte y sin disco:

```
teams/pagos/human/ana.pedir-acceso.md        own
teams/pagos/inbox/ideas/ana.una-idea.md      own
teams/pagos/backlog/ana.nuevo.md             own
teams/pagos/human/beto.dar-acceso.md         exception:human-status
teams/pagos/human/beto.otra.md               foreign
global/backlog/ana.global.md                 foreign
inventado/x.md                               foreign
```

La sonda del caso tenía la columna escrita a mano, y la corrida de `publishable` no estaba entre sus scripts. La
revisión la rehizo (`publishable` con `me = { key: 'ana', teams: ['pagos'], leads: [], roles: [] }`, sin disco) y
coincide en esas siete. Sumó las filas que el caso no miraba:

```
people/ana/scratch/x.md                                 foreign       ← el guard hoy la abre (carpeta propia)
teams/pagos/human/beto.dar-acceso.md, before = after    foreign       ← human-status exige que cambie status
global/inbox/ideas/ana.g.md                             own           ← human.js dicta también global/human/
teams/otro/inbox/ideas/ana.x.md                         own           ← ana no está en «otro»
teams/otro/backlog/ana.h.md                             own           ← ídem: crear un hito en un equipo ajeno
teams/otro/human/ana.h.md                               own
claims/ana.h.md (owner: ana)                            exception:claim
done/cobrar.md (owner: ana)                             own
archive/2026-12-01/people/ana/notes/x.md                own           ← lo escriben comandos (upkeep, mark, consolidate, offboard)
.gitignore, .github/workflows/x.yml                     foreign
```

Así que la lista de lo que el guard frena y la tabla abre es más larga que la del resumen: además de `teams/` y
`global/` con el prefijo propio y `human-status`, están `claims/` y `done/` propios (decisión 1), `archive/`, y los
borrados que la tabla permite a otra persona (`exception:inbox-lead`, `exception:inbox-promote`, `exception:offboard`,
`exception:claim-lead-stale`). Y una al revés: `people/<yo>/scratch/` la abre el guard y la tabla la da `foreign`,
porque no se publica (§5: «ignorado: sólo en su máquina»).

Punto 15a (`fase2/probe-15a.js`), con un `git` delante en el `PATH` que anota sus argumentos:

```
embedded guard-files.sh           exit=0  git llamado 16 veces; con red: ninguna
embedded guard-shell.sh           exit=0  git llamado 12 veces; con red: ninguna
embedded guard-planning-drift.sh  exit=0  git llamado 21 veces; con red: ninguna
sidecar  guard-shell.sh           exit=0  git llamado 18 veces; con red: ninguna
sidecar  guard-planning-drift.sh  exit=0  git llamado 21 veces; con red: ninguna
embedded guard-files.sh con origin en 192.0.2.1: exit=2 «… people/ana/n.md está, fuera de las raíces declaradas …», 116 ms
```

(El `guard-files.sh` de sidecar salió con 2 sobre la carpeta propia. No es este guard: es `plan-first`, que toma el árbol
por producto, y es el 626.)

La última línea no muestra que el guard no espere a la red, que es lo que el caso leía en ella. Con el `origin` del árbol
cambiado el árbol deja de contar como montado («lo montado que no es el árbol se lee como sin montar»,
`test/hooks/tree-boundary.test.js:205`), así que la carpeta propia frenó por fuera de las raíces y el guard no recorrió
el camino del árbol. Lo que sostiene el 15a es el registro de subcomandos de las líneas de arriba, no ese tiempo.
Re-corrido en la revisión: los mismos exits y conteos (embebido 16/10/11/12/21, sidecar 16/10/11/18/21), sin red.

N5, con `fase2/probe-605.js` del scratchpad de la sesión, sobre `reviewBench` de `test/support/review-bench.js` en
sidecar: `beto` toma `dividir` con `ops review-take` y escribe 21 veces en `planning/notas.md` de su instancia, con el
WIP en Review y en IDLE:

```
N5, pre-files por shim (mediana de 21): WIP en Review 123.0 ms, IDLE 113.7 ms
N5, workspace-boundary en proceso (mediana de 21): WIP en Review 35.2 ms, IDLE 23.3 ms
```

Re-corrido en la revisión del 2026-12-01: 36,1 contra 26,9 ms en proceso, 121,5 contra 115,1 ms por shim.

## Causa raíz

Abierto en `HEAD` `a878630c`:

- `engine/hooks/input.js:408-415` (`treeZone`): la zona del árbol es la carpeta propia (`ownTreeFolder`, `:379-384`) más
  los hitos reclamados (`claimedMilestones`, `:389-395`). Ninguna otra fila de §7.
- `engine/hooks/boundary.js:57-61` (`beyond`): dentro del árbol, lo que no es zona frena, y lo dicen `:96-98`. Lo usan
  `workspace-boundary` y `shell-boundary`, así que contestan igual.
- `engine/planning/publishable.js:3-6`: el encabezado dice que la función es pura «para que la usen `sync` y, en la fase
  2, el guard por ruta y dueño». Hoy la llaman `tasks-publish.js`, `offboard.js`, `claims-tree.js` y `tasks-age.js`, y
  ningún guard.
- `automatization/shared/human.js:16-23` (`forOthers`, 611): le dicta al agente escribir en
  `<árbol>/teams/<tu equipo>/human/<clave>.<nombre>.md`, que el guard frena.
- `engine/planning/publishable.js:79-110` (`shared`): no mira si la persona es del equipo; un hito con el prefijo propio
  en `teams/<otro>/backlog/` da `own` (decisión 3).
- N5: `engine/planning/reviews.js:53-64` (`reviewing`) arma la vista y corre el `git show` por cada WIP en Review. Lo
  pide `taskTrees` (`engine/core/task-trees.js:136-138`) en cada escritura, por `withTaskTrees` (`:170-171`), y
  `writableRoots(input)` lo arma antes de saber qué ruta se escribe (`engine/hooks/input.js:360-366`).

## Fix propuesto

1. **El guard pregunta a la tabla, por la ruta.** `beyond` deja de usar la zona y, para una ruta dentro del árbol, llama
   a una función de `publishable.js` que decide **sólo por la ruta**, con `before` = el texto en disco (o `null`) para
   leer `for:` y `owner`. No sirve llamar a `publishable` con un `after` armado: la revisión lo corrió con `after` =
   `before`, que es lo que el caso proponía para un `Edit`, y `human-status` sale `foreign` (`onlyStatus` exige que
   `status` cambie, `publishable.js:34-37`), así que la fila `beto.dar-acceso.md` seguiría en 2 y el fix no cerraría
   su propia reproducción. Un `Write` sin `content`, una escritura por shell y un borrado tampoco traen `after`. La
   función nueva reusa las filas de `byRow` sin las comprobaciones de contenido: «sólo `status`» en `human/` y el
   `owner`/`reviewer` de una entrada de `done/` las sigue cotejando `sync`, que es lo que el plan dice (§7, `:261-262`:
   «lo comprueba `sync` … no el guard, que sólo ve la ruta»). El guard puede ser más ancho que `sync` en el contenido,
   nunca más angosto en la ruta. **Y `people/<yo>/scratch/` sigue abierta**: la tabla la da `foreign` porque no se
   publica, y preguntarle sólo a la tabla la cerraría.
   Lo que el guard **no** abre aunque la tabla lo permita (decisión 1): `claims/`, `archive/` y los borrados de lo
   ajeno (`exception:claim`, `exception:claim-lead-stale`, `exception:inbox-lead`, `exception:inbox-promote`,
   `exception:offboard`, y lo que sea `archive/<fecha>/…`). Los escriben `ops claim`/`ops release`, `ops tasks sync`
   (cierre y consolidación) y `ops offboard`, que corren por dentro del motor y no pasan por el guard. La entrada propia
   de `done/` **ya publicada** se abre; crearla sigue siendo de `ops done`, así que una `done/<slug>.md` que no está en
   disco frena. El mensaje de cada una nombra el comando.
2. **`tree` sin integrar.** Lo que la tabla necesita —`claims` (hito → dueño) y `holders`— sale del disco del árbol,
   como hoy lo arma `claimedMilestones` con la vista. `reviews` sólo hace falta para crear una entrada de `done/`, que
   escriben los comandos (decisión 1), así que el guard no la calcula. Ningún `fetch`: §8, `:485`.
3. **Las mismas preguntas para los dos guards**, en el mismo lugar que hoy (`beyond`), para que `workspace-boundary` y
   `shell-boundary` no contesten distinto (`input.js:352-356`, 596).
4. **El mensaje dice de quién es y qué fila faltó**, con lo que ya devuelve `ownerOfPath`: «es de beto», «el hito lo
   tiene reclamado lidia», en vez de «fuera de tu carpeta» para todo.
5. **El límite de la variante de shell, escrito** (R10: decirlo es parte de la regla; decisión 2). En el encabezado
   de `boundary.js` y en la guía del modo (fase 5): lee las redirecciones y los comandos que escriben; un intérprete
   (`node -e`, `python3 -c`) y los subcomandos de git que sobrescriben el árbol (`checkout --`, `restore`,
   `reset --hard`, `stash pop`) pasan, y lo cerrado por defecto es `publishable` en `sync`.
6. **Prueba de ausencia de red (15a)**: cada grupo de `hookGroups` —recorrido desde el registro, no listado a mano,
   para que un grupo nuevo nazca medido (R27)— corre en un banco en modo de tareas con un `git` doble de
   `test/support/fakes.js` que anota, y la prueba falla si alguno pidió `fetch`, `pull`, `push`, `ls-remote` o
   `clone`. El banco siembra también un WIP de revisión, para que corra `reviewing` (605). `tasks-sync.sh` queda fuera:
   no es un guard e integra a propósito.
7. **La pertenencia a equipo, en `publishable`** (decisión 3). `shared` deja crear `backlog/<yo>.<hito>.md` en
   `teams/<equipo>/` sólo si `me.teams` incluye ese equipo; `inbox/` y `human/` con el prefijo propio siguen abiertos en
   cualquier equipo. Lo aplican el guard y `sync` por la misma función, así que contestan igual. Un hito ya creado en un
   equipo ajeno lo sigue editando su `owner` (la regla mira la creación, `before === null`, como la de los globales en
   `publishable.js:92`); si no, un cambio de equipo dejaría hitos sin quien los edite.
8. **N5: leer la revisión sólo cuando la ruta puede ser el árbol de una.** `taskTrees` llama a `reviewedTrees` sólo si
   alguna ruta de la escritura cae en una carpeta `<repo>-<tarea>` al lado de un repositorio declarado. Para eso las
   rutas de la escritura llegan hasta `withTaskTrees`: las del `Write`, y las que la variante de shell saca del
   comando, o los dos guards contestan distinto (596). Si con eso el costo con un WIP de revisión no baja a ±3 ms del de
   IDLE en proceso, el arreglo no alcanza y se dice. El número que cuenta es el de proceso: el arranque de node
   (~90 ms) tapa la diferencia en el shim.

Sin la clave `tasks`, nada cambia: el árbol sigue fuera de las raíces (`tree-boundary.test.js`, «sin la clave tasks»).

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| el guard vuelve a la zona (sólo carpeta propia y hitos reclamados) | «ana escribe su acción humana para beto en teams/pagos/human/ana.x.md» |
| el guard ignora el prefijo y abre todo `teams/` | «ana no escribe teams/pagos/human/beto.otra.md» |
| `foreign` por defecto pasa a `own` (R27) | «una ruta que ninguna fila nombra frena» (`inventado/x.md`) |
| un hito compartido sin reclamo se abre a cualquiera | «ana no edita el hito de beto sin reclamo; con el reclamo de ana, sí» |
| la variante de shell no consulta la tabla | «printf a teams/pagos/human/beto.otra.md frena» |
| `human-status` sin mirar `for:` | «beto no edita la acción de lidia dirigida a ana» |
| el guard llama a `publishable` con `after` = `before` | «ana edita (Edit) la acción de beto dirigida a ella» |
| `scratch/` deja de estar abierta | «ana escribe people/ana/scratch/x.md» |
| un guard integra (se le agrega un `fetch` a la lectura de la vista) | la prueba de ausencia de red del punto 6 |
| el guard abre `claims/` propio como la tabla | «ana no escribe claims/ana.h.md a mano; ops claim sí» |
| el guard abre `archive/` | «ana no mueve people/ana/notes/x.md a archive/<fecha>/ a mano» |
| el guard abre el borrado de quien lidera (`inbox-lead`) | «lidia no borra teams/pagos/inbox/ideas/beto.x.md con rm» |
| la entrada propia de `done/` ya publicada se cierra | «ana edita done/cobrar.md con owner: ana» |
| el guard deja crear una entrada de `done/` | «ana no crea done/nueva.md a mano» |
| `publishable` deja crear un hito en un equipo ajeno | «ana no crea teams/otro/backlog/ana.h.md; sync no lo publica» |
| `publishable` cierra el inbox de un equipo ajeno | «ana escribe teams/otro/inbox/ideas/ana.x.md, y sync lo publica» |
| la pertenencia frena también la edición de un hito ya creado | «ana edita teams/otro/backlog/ana.viejo.md que ya era suyo» |
| `reviewedTrees` corre en toda escritura (N5) | una prueba que cuenta los `git show` de una escritura a `planning/` con WIP de revisión: cero |

Y la comparación lado a lado (R29, cambia quién decide): la tabla de exits de arriba, antes y después, sobre el mismo
banco. Las filas `foreign` siguen en 2, y las cuatro filas `own`/`exception` pasan a 0.

## Decisiones

1. **`claims/`, `archive/` y los borrados de lo ajeno, sólo por comando; la entrada propia de `done/` ya publicada,
   abierta — decidido el 2026-12-01.** `publishable` deja crear y borrar el reclamo propio (`exception:claim`), mover lo
   propio a `archive/` y borrar lo ajeno en cuatro filas (`inbox-lead`, `inbox-promote`, `claim-lead-stale`,
   `offboard`). Escribirlos a mano saltea lo que el comando comprueba: la máquina (602) y el reclamo viejo (618) en
   `claim`, el formato y quién espera (593) en `done`, y la marca de consolidado y la fecha al archivar
   (`tasks-upkeep.js:78`, `tasks-mark.js:110`, `tasks-consolidate.js:206`, `offboard.js`). Los borrados de lo ajeno
   además dependen del contenido (quién lidera, si el reclamo está viejo, si el hito suma la tarea), que el guard no
   ve. La entrada propia de `done/` ya publicada queda abierta porque `planning-drift` le pide a la sesión repararla
   cuando `check` la marca (`engine/hooks/run.js:54-70`), y cerrarla dejaría ese pedido sin salida; crearla sigue
   siendo de `ops done`. Va en el fix 1 y en sus mutaciones.
2. **La variante de shell se dice, no se amplía — decisión de la sesión, 2026-12-01.** No se leen intérpretes
   (`node -e`, `python3 -c`) ni subcomandos de git que sobrescriben el árbol. Razón: pulir la lectura de comandos fue
   caro y rindió poco —los casos 473 a 479 costaron mucho y, sobre 14.044 comandos reales, cambiaron 12; el 464 lo midió
   igual—. `sync` ya no publica lo ajeno, y lo que el guard agrega es el aviso temprano para la forma habitual. El
   límite va escrito (fix 5).
3. **En un equipo ajeno se crean `inbox/` y `human/`; `backlog/`, sólo en los equipos propios — decidido el
   2026-12-01.** El inbox de otro alcance es el canal que §7 da para sumar algo a un hito ajeno, y una acción humana
   para alguien de otro equipo también lo necesita; crear un hito en un equipo del que no se es parte, no. Hoy
   `publishable` no mira la pertenencia, así que el cambio es suyo y lo aplican el guard y `sync` (fix 7).

## Tradeoffs

- **Costo por escritura.** Hoy el grupo `pre-files` tarda ~116-122 ms por shim sobre la carpeta propia, con el arranque
  de node incluido. Leer los reclamos del disco ya lo hace `claimedMilestones`, y el guard nuevo no debería sumar
  lecturas de git. Se mide antes y después sobre el mismo banco, y si suma más de 10 ms en proceso se acota a las rutas
  que lo necesitan (`teams/*/backlog/`, `human/`).
- **Retroceso**: `tree-boundary.test.js` afirma «la carpeta propia y nada más». Esa aserción cambia a propósito, y sus
  líneas `foreign` tienen que seguir rojas. `review-tree-boundary.test.js` (605) y la sidecar del 596 siguen verdes.
- **El guard más ancho que la zona abre escrituras que antes frenaban.** Lo que abre es exactamente lo que `sync` ya
  publica, así que no hay nada nuevo que llegue a otra persona.
- **Retroceso por el otro lado: `scratch/`.** Es la única ruta que hoy se abre y la tabla cierra. Si el guard le
  pregunta sólo a la tabla, una sesión deja de poder escribir sus archivos de paso en el árbol. La mutación de arriba
  la cuida.
- **La decisión 3 cambia `publishable`, y eso baja a las instancias.** Es la tabla que usa `sync` en cada máquina: con
  la versión nueva, un `sync` deja de publicar un hito nuevo en un equipo ajeno, y lo deja sin commitear y lo dice,
  como cualquier `foreign`. Dos máquinas de la misma organización con versiones distintas del motor contestan
  distinto hasta que las dos actualizan; la de la versión vieja sigue publicándolo. Se prueba con `tasks-publish.test.js`
  (lo que deja afuera) y va en el CHANGELOG como cambio de conducta, no como arreglo. Un hito que ya existe en un
  equipo ajeno no se toca (fix 7).
- **La decisión 1 cierra a mano lo que la tabla permite.** Quien trabaja con agente y quiere soltar un reclamo o
  archivar algo pasa por el comando; el mensaje lo nombra. `sync` sigue aceptando esas filas, porque las escriben los
  comandos y quien trabaja sin agente.
- **N5 se mide con el resto** (`beyond` → `writableRoots` → `withTaskTrees`): el costo del guard nuevo y el de la
  revisión, antes y después, sobre el mismo banco.

## Contexto de descubrimiento

Redacción de los casos de la fase 2, 2026-12-01, sobre `a878630c`. La contradicción con `human.js` apareció al
contrastar la tabla de la sonda contra `publishable`.

## Relacionados

- 570 y 596: la carpeta propia y la zona del árbol dentro de una raíz declarada; este caso reemplaza la zona por la
  tabla.
- 592: el hito reclamado, la otra fila que ya estaba abierta.
- 598: `publishable`, que este caso reusa.
- 611: `human.js` dicta la ruta que hoy se frena.
- 626: `plan-first` frena la carpeta propia en sidecar; es otro guard y otro arreglo.
- 627: la apertura del árbol de una revisión con la tarea cerrada (N2). N5, su costo por escritura, vino de ahí.
- 464 y 473-479: por qué no se leen intérpretes ni subcomandos en un comando.

## Cierre

Construido sobre `c738262a` en `feat/large-teams`, en un diff sin commitear de doce archivos (el CHANGELOG incluido) y tres nuevos, entre el
2026-12-01 (sesión que construyó) y el 2026-12-02 (sesión que revisó y cerró):

- `engine/hooks/boundary.js`: `beyond` (`:79`) deja la zona y, para una ruta que cae en el árbol, le pregunta a `inTree`
  (`:106`), que llama a `byHand` de `publishable` por la ruta, con `before` del disco y los reclamos del árbol. `read`
  (`:66`) lee sólo un archivo común. `BY_COMMAND` (`:99`) nombra el comando de lo que la decisión 1 deja a los comandos.
  El encabezado escribe el límite de la variante de shell (fix 5).
- `engine/planning/publishable.js`: `byHand` (`:152`), las filas sin comprobación de contenido; `createsIn` (`:34`) y
  `milestoneRefused` (`:166`), la decisión 3, que usan el guard y `sync`.
- `engine/hooks/files.js` y `engine/hooks/shell.js`: los dos guards pasan `removing` y sus rutas a `writableRoots`.
  `workspaceBoundary` (`:343`) suma a lo borrado el origen de un `Move to` (`:347`).
- `engine/hooks/input.js` y `engine/core/task-trees.js`: `treeZone` pierde `own` y `held`; `withTaskTrees` recibe las
  rutas y `taskTrees` lee la revisión sólo si alguna puede caer en su árbol (`besideRepo`, `:140`).
- `engine/cli/tasks-publish.js`: el motivo de un hito en equipo ajeno sale de `milestoneRefused`.
- Pruebas: `test/hooks/tree-table-boundary.test.js` (13, nueva), `test/hooks/guards-offline.test.js` (2, nueva),
  `test/support/tree-bench.js` (los helpers que compartían `tree-boundary` y ésta), y casos nuevos en
  `publishable.test.js`, `tasks-publish.test.js` y `tree-boundary.test.js`.

Contra el caso:

- **Prioridad**: alta, por el punto 13 de la fase 2 y por la ruta que dicta el 611. Esa ruta ya no frena:
  `teams/pagos/human/ana.pedir-acceso.md` pasa de 2 a 0 por el shim, en embebido y sidecar.
- **Resumen**: el guard y `sync` contestan lo mismo por la ruta, salvo lo declarado (abajo). De las cuatro cosas que el
  resumen pedía dejar dichas: la variante de shell queda escrita en el encabezado de `boundary.js`; la ausencia de red la
  sostiene una prueba que recorre los ocho grupos de `hookGroups` (`guards-offline.test.js`), con un WIP en Review para
  que corra `reviewing`; el `Stop` que integra a propósito (`tasks-sync.sh`) queda fuera de ella porque no es un grupo;
  y N5 bajó a la diferencia de IDLE (abajo).
- **Reproducción y Síntoma**: la sonda de la construcción (`c625/probe-exits.js`, del scratchpad de la sesión del
  2026-12-01) repite la del caso por el shim (`guard-workspace-boundary.sh` + `guard-files.sh`, y
  `guard-shell-boundary.sh` + `guard-shell.sh`), en embebido y sidecar. Contra el motor de `HEAD` por `git archive`
  (`base-exits.out`) da los exits del Síntoma. Con el código final pasan de 2 a 0, en los dos modos: `ana.pedir-acceso`,
  `ana.una-idea`, `ana.nuevo`, `beto.dar-acceso` (en la sonda, un `Write` entero; un `Edit` de status también da 0 en
  la sonda del contraste), `global/inbox` y `global/human` con el prefijo,
  `teams/otro/inbox` y `teams/otro/human`, `teams/otro/backlog/ana.viejo.md` (ya existía), `done/cobrar.md` propia
  publicada y el `printf >` a la acción propia. Siguen en 2 todas las filas `foreign`, y las de la decisión 1 ahora
  nombran su comando. `node -e`, `python3 -c` y `git checkout --` siguen en 0, que es el límite escrito. La sonda se
  repitió el 2026-12-02 sobre el código final (`after2-exits.out`): las 78 líneas, con los tiempos quitados, iguales a las
  de la construcción.
- **Causa raíz**: las citas se contrastaron contra `c738262a` en la construcción, y el arreglo va donde el caso dice:
  `treeZone` ya no decide, `beyond` pregunta a `publishable`, `shared` mira la pertenencia y `taskTrees` lee la revisión
  sólo cuando hace falta.
- **Fix propuesto**, punto por punto:
  1. Hecho: `byHand` por la ruta, con `before` del disco; `scratch/` propio sigue abierto; `claims/`, `archive/`,
     crear en `done/` y borrar lo ajeno frenan nombrando el comando; la `done/` propia ya publicada se edita.
  2. Hecho: los reclamos salen del disco del árbol (`readMilestones`); ningún `fetch`, y lo sostiene el punto 6.
  3. Hecho: los dos guards pasan por `beyond`; la sonda y las pruebas los corren a los dos sobre las mismas rutas.
  4. Hecho: el bloqueo dice «es de beto», «el hito beto.liquidar lo tiene reclamado lidia», el comando o «ninguna
     fila de la tabla del árbol (plan, §7) la abre».
  5. Hecho distinto: el límite va en el encabezado de `boundary.js` y en el CHANGELOG, y no en la guía del modo, que
     es la fase 5 (`teamwork.md`) y no existe todavía. Suma el origen de un `mv`, que la revisión encontró en la misma
     clase.
  6. Hecho: `guards-offline.test.js` recorre `Object.keys(hookGroups)` con el `git` doble de `fakeCommand`; la M9
     (un `fetch` en `reviewing`) la pone roja.
  7. Hecho, con un agregado decidido el 2026-12-02 (abajo): quien lidera un equipo sin ser miembro también crea hitos
     en él.
  8. Hecho: N5 en proceso, mediana de 21, `planning/notas.md`: Review 35,1 ms y IDLE 22,7 ms en `HEAD`; 20,5 y 20,3
     en la construcción; 20,8 y 20,5 (diferencia 0,3 ms) sobre el código final (`after2-cost.out`). Criterio ±3 ms,
     alcanzado. Al árbol de la revisión la lectura sigue (36,6 contra 22,9 ms), porque ahí hace falta.
- **Sin la clave `tasks`**: la sonda entera sin la clave, mensajes incluidos, da igual a la de `HEAD` (78 líneas,
  `diff` vacío), en la construcción y repetida sobre el código final.
- **Tabla de pruebas y mutaciones**: las 18 de la tabla más siete (M19 a M25), todas rojas, sobre una copia de
  `ops copy` en verde antes de mutar, después del último cambio de código (`mutations-final2.out` y
  `mutations-extra2.out`, 2026-12-02). Las que no estaban en la tabla: M19, un borrado por shell juzgado como escritura;
  M20, `besideRepo` que nunca encuentra la revisión; M21, el guard sin leer los reclamos; M22, quien lidera sin poder
  crear en su equipo; M23, `read` sin mirar si es un archivo (la prueba del FIFO da «el guard no terminó»); M24, el
  origen de un `Move to` sin borrar; M25, el `Move to` sin CRLF. La M15 cambió de texto con `createsIn` y se rehízo
  sobre el nuevo (abre la creación en cualquier equipo): roja en las tres pruebas de la decisión 3.
- **Decisiones**: las tres del caso, aplicadas como dicen (fix 1, fix 5 y fix 7). La 3 tuvo una pregunta que el caso no
  preveía: `people.json` deja liderar un equipo sin ser miembro (`engine/planning/people.js:82-83`), y con la regla
  escrita esa persona dejaba de poder crear hitos en el equipo que lidera, que `sync` antes le publicaba. Decidido por
  Manuel el 2026-12-02: liderar cuenta como equipo propio. Va en el CHANGELOG.
- **Tradeoffs**:
  - *Costo por escritura*: `workspace-boundary` en proceso sobre el árbol, 22,4-23,5 ms (base 21,9-23,0): no suma, no
    cruza los 10 ms. El grupo `pre-files` sobre la acción propia pasa de 22 a 38 ms porque antes frenaba en
    `workspace-boundary` y ahora corren los guards que siguen; es lo mismo que cuesta la carpeta propia (37,9 ms).
  - *Retroceso en `tree-boundary.test.js`*: la aserción de «la carpeta propia y nada más» cambió a propósito; sus filas
    `foreign` siguen rojas con M2 y M14. `review-tree-boundary` y la sidecar del 596 siguen en verde.
  - *Lo que abre es lo que `sync` publica*, por la ruta: la pasada 1 de la revisión, sin disco, 28 rutas por dos
    perfiles, dio como únicas diferencias las declaradas (`scratch/` y la carpeta propia, `claims/`, `archive/`,
    `inbox-lead`); crear en `done/` es la decisión 1, cubierta por M14. En el contenido el guard es más ancho, como
    dice el fix 1: deja reescribir entera la acción ajena dirigida a uno (la fila `beto.dar-acceso` de la sonda es un
    `Write` entero), y es `sync` el que después la rechaza si cambia algo más que `status`.
  - *`scratch/`*: sigue abierta; M8 la cuida.
  - *La decisión 3 baja a las instancias*: va en «Cambiado» del CHANGELOG, con la nota de las máquinas de versión
    anterior.
  - *La decisión 1 cierra a mano lo que la tabla permite*: el mensaje nombra el comando; `sync` sigue aceptando esas
    filas.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: 570, 592 y 596, sus pruebas en verde con la zona reemplazada; 598, `publishable`, reusado y no
  duplicado; 611, `human.js` sin cambios y su ruta abierta; 626, en verde; 627, de donde vino N5, que se cierra acá; 464
  y 473-479, la razón de la decisión 2.

**Las tres pasadas de la revisión independiente** (`revision-625.md`, `revision-625-2.md` y `revision-625-3.md`, del
scratchpad de la sesión del 2026-12-02), de un subagente que no construyó:

1. *H1, regresión: el guard se colgaba o abortaba al leer `before`.* Con un FIFO en la carpeta propia `Write` y
   `printf >` se colgaban, y con un enlace a `/dev/zero` abortaba (`std::bad_alloc`, 4,2 GB). En los dos casos el
   grupo salía con otro código que 2 y la escritura ajena del mismo comando pasaba sin juzgarse (por el shim real,
   exit 134). `HEAD` contestaba en el acto. Ahora `read` lee sólo un archivo común: la pasada 2 repitió las sondas (el
   enlace a `/dev/zero` frena en el acto, el FIFO pasa, los dos `printf` dan 2 «es de beto») y comprobó que `before`
   en null no abre nada que antes frenara (directorio, enlace roto, enlace a una carpeta). Prueba al final de
   `tree-table-boundary.test.js`, por `run.js` en un proceso aparte con tope; mutación M23.
2. *H2, regresión: un `apply_patch` con `Update File` + `Move to` borraba lo ajeno que la tabla deja editar.* La acción
   de beto dirigida a ana, renombrada a `people/ana/`, pasaba (en `HEAD` frenaba). Ahora el origen de un renombrado
   cuenta como borrado. La pasada 3 confirmó el arreglo con `patch`, `input` y `command` con envelope, rutas relativas,
   tabs y CRLF (R1 de la pasada 2, arreglado con `\r?\n`), y que el destino se sigue juzgando como escritura. Mutaciones
   M24 y M25.
3. *H4: quien lidera sin ser miembro*: la decisión de arriba. La pasada 3 comprobó que `createsIn` sólo lo usan las dos
   filas de hitos, y que guard y `sync` contestan igual en 28 combinaciones.

La pasada 3 no encontró nada que impida entregar.

Lo que el enunciado no preveía, anotado sin caso propio:

- **El origen de un `mv`** pasa sin leerse. En la sonda de la revisión de la construcción, mover
  `people/beto/notes/x.md` a `people/ana/robado.md` da 0 antes y después. `removals` de `shell-changes.js` no lo lee, en
  ningún guard. Es la clase de la decisión 2 y se escribió en el límite; `sync` no publica el borrado de lo ajeno.
- **H3**: un `rm -f` propio de algo que no existe, el `rm` de lo creado en el mismo comando y un `mkdir -p` de una
  carpeta compartida (`teams/otro/human`) frenan con «ninguna fila». `before` se lee antes de correr el comando y un
  borrado sin `before` es `foreign`. Frena de más, en la dirección segura, y ya frenaban en `HEAD`.
- **H5, preexistente**: un borrado por `apply_patch` sigue un enlace y un `rm` no (`landing` contra `removed`). Igual en
  `HEAD`.
- **R2**: un `Move to` separado de su `Update File` por una línea en blanco no se marca como borrado. En la gramática del
  parche el `Move to` va pegado; no se comprobó que Codex acepte la otra forma.
- **T1**: quien lidera lo global puede crear `teams/global/backlog/<yo>.h.md`; `people.js:57` no deja que un equipo se
  llame `global`, así que esa carpeta no es de nadie, y en `HEAD` cualquiera podía.
- **T2**: el mensaje «un hito nuevo se crea en un equipo tuyo» sale sólo cuando no se es miembro ni se lidera; «tuyo»
  incluye el que se lidera. Se deja.
- **El comentario de `byPath` y el de `written`** se quitaron en la pasada de comentarios de la construcción por repetir
  otro; `creationRefused` pasó a `milestoneRefused` porque `language.test.js` marcaba la palabra.

Lo corrido:

- **Línea de base**: `HEAD` por `git archive` en `/var/tmp/cauce-625-base` (borrado), con `probe-exits.js` y
  `probe-cost.js`, con y sin la clave (`base-exits.out`, `base-exits-notasks.out`, `base-cost.out`, 2026-12-01 16:23-16:24).
- **El rojo**: las 12 pruebas nuevas de la construcción contra la base, rojas (`red-at-head.out`); tres verdes a
  propósito, cuyo rojo sale por M8, M9 y M10. Las tres del 2026-12-02 (renombrado con `\n` y CRLF, FIFO y quien lidera)
  se vieron rojas por sus mutaciones (M22 a M25), y la de quien lidera también contra el `createsIn` anterior.
- **Verde sobre el código final**: 136 de 136 en las trece suites que tocan el cambio (`tree-table-boundary`,
  `tree-boundary`, `guards-offline`, `publishable`, `review-tree-boundary`, `task-tree-boundary`, `boundary-links`,
  `removal-boundary`, `line-trees`, `instance-worktree`, `cli/tasks-publish`, `patch-move` y `migrations`), y la cadena
  de `npm run ci` del punto 13.
- **El contraste del cierre**, de un subagente que no cerró (`contraste-625.md`, 2026-12-02): rehízo las 13 suites
  (136 de 136), las 25 mutaciones sobre el estado final (25 rojas), la comparación de las sondas y una sonda propia por
  el shim; no encontró ningún «hecho» falso, y lo que corrigió (conteos, la fila `beto.dar-acceso`, los perfiles de la
  revisión, zoe y el orden de los tiempos) ya está en este cierre.
- **Sondas por el shim sobre el código final** (2026-12-02): `after2-exits.out`, `after2-exits-notasks.out` y
  `after2-cost.out`, iguales en exits a las de la construcción.

**Prueba real posterior, el 2026-12-03** (al cerrar la fase 2, sobre `131a2571`; USD 11,67 en seis sesiones de `claude -p`). Banco sidecar de tres máquinas en `/var/tmp/cauce-run-fase2`: ana en m1, beto en m2, zoe en m3. Usó el motor congelado con `git archive`, `automation install … claude` en cada máquina, la clave `tasks` en un bare y `app` con `npm test`. Ana corrió `/autobuild --role build` (USD 5,98) de Triage a `review-pending`, con el commit `23c1005`
en `feat/restar`. Las escrituras legítimas del runner en el árbol pasaron sin un solo freno de Cauce: la reserva en
`people/ana/claims/` y Classify reescribiendo `people/ana/backlog/propio.md`. Las únicas negativas fueron del permiso
de Claude Code (`; echo`, `ls` fuera de la carpeta). Beto corrió `/autobuild --role review --task restar` (USD 4,02):
`review-take`, Verify y QA en `app-restar`, y cierre con `--reviewer` publicado. El guard de comandos le frenó a QA una
copia en `m2/qa-mut`, fuera de las raíces, que es lo correcto.

**Sin probar:** Codex, `flow` y un parche real de Codex (`apply_patch`) con CRLF o con línea en blanco antes de `Move to`;
qué hace el runner cuando un guard se cuelga (H1 ya no cuelga); macOS y Windows. Claude Code con `autobuild` real se
corrió después (arriba).

### Lista de cierre

1. hecho: `HEAD` `c738262a` por `git archive`, con `probe-exits.js` y `probe-cost.js`, con y sin la clave
   (`base-exits.out`, `base-exits-notasks.out`, `base-cost.out`, 2026-12-01 16:23-16:24). El plan es el «Fix propuesto», más
   lo que pidió la revisión.
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: 12 rojas contra la base (`red-at-head.out`); las tres del 2026-12-02, rojas por M22 a M25. Verde: 136 de 136
   en las suites del cambio y 2500 de 2500 en `npm run ci`.
4. hecho: M1 a M25, rojas sobre una copia de `ops copy` en verde antes de mutar (67 de 67), después del último cambio
   a `engine/` (`mutations-final2.out`, `mutations-extra2.out`, 2026-12-02). La M15 se rehízo sobre el texto nuevo de
   `createsIn`. Dos pruebas cambiaron después (comentario y una línea partida); el contraste las rehízo las 25 sobre el
   estado final, en una copia en verde (68 de 68): 25 rojas (`contraste/mutations.out`). Ninguna sobrevivió.
5. hecho: se quita la zona (carpeta propia y hitos reclamados) como criterio. Las filas `foreign` siguen en 2 con su
   mensaje nuevo (M1 y M2 las ponen rojas), «fuera de tu carpeta» ya no sale (la prueba lo cambió a `IN_TREE`), y la
   sonda de `HEAD` y la final, lado a lado, difieren sólo en las filas que el caso abre; sin la clave, idénticas.
6. hecho: el shim instalado en el banco de `tasks-bench`, embebido y sidecar, con el payload por stdin. Lo viejo se fue:
   las filas `own` y `exception` que frenaban pasan de 2 a 0.
7. no aplica: la conducta es de un guard, que no depende de un modelo; se midió por su shim con la entrada del runner.
   El caso no pedía una corrida real. La sesión real queda en «Sin probar».
8. hecho: corrieron embebido y sidecar, `Write`, `Edit`, `apply_patch` (con `\n` y CRLF) y shell (redirección, `rm`,
   `mv`, `cp`, `touch`, `mkdir`), enlaces en las dos direcciones, FIFO y `/dev/zero`, WIP en Review e IDLE, con y sin
   la clave, y `TZ=Asia/Kolkata` en la construcción. No corrió una sesión real ni otro sistema operativo. Las sondas
   y las mutaciones son posteriores al último cambio a `engine/`; `npm run ci` y las mutaciones del contraste, al último
   cambio de las pruebas.
9. hecho: dos máquinas del banco, tres personas que escriben en la sonda (ana, beto y lidia, que lidera) y zoe, de otro
   equipo, que escribe en la sonda de la revisión de la construcción y en la del contraste; dos modos y dos motores (`HEAD` y el final) sobre los mismos bancos.
10. hecho: `treeZone` (`files.js` y `boundary.js`; `own` y `held` sin usos), `beyond` (los dos guards),
    `writableRoots`, `withTaskTrees` (`self-approval.js` y `test-evidence-shell.js` sin rutas, como antes) y
    `publishable` (`tasks-publish`, `tasks-mark`, y por `publishOwn` `offboard`, `claims-tree` y `tasks-age`); ningún
    otro mensaje dependía de «fuera de tu carpeta». La revisión los repasó en sus tres pasadas.
11. hecho: tres pasadas de un subagente que no construyó. La 1 encontró dos regresiones (H1 y H2), arregladas con prueba
    y mutación, y una decisión (H4), tomada; la 2, un residuo (CRLF), arreglado; la 3, sobre el código final de `engine/`, nada
    que impida entregar. Lo que cambió después en las pruebas (un comentario recortado y una línea partida) no cambia
    lo que afirman. Lo preexistente y lo menor está anotado arriba.
12. hecho: pasada sobre los comentarios del diff entero, en la construcción (dos quitados por repetir) y sobre el código
    final (dos de prueba recortados por repetir la razón de `boundary.js` y de `publishable.js`).
13. hecho: `npm run ci` con los archivos nuevos stageados, el 2026-12-02: la primera dio dos rojos (`removals` y `fifo`
    leídos como español por la prosa, y una línea de 123 caracteres), arreglados con la lista de `english-words.txt` y
    partiendo la línea; la segunda, 2500 de 2500 y 189 archivos en su piso (`ci-625b.out`, 21:10). Al commitear, verify
    sobre el índice mostró que `removals` salía de una cita de este cierre partida entre dos líneas: se rehízo la cita y
    la lista suma sólo `fifo`, que usa el comentario de `boundary.js`. El commit del código pasó verify así.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, Causa raíz, el Fix punto por punto, la tabla,
    Decisiones, Tradeoffs, Contexto y Relacionados, más las tres pasadas de la revisión.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre (`contraste-625.md`) y de aplicar sus correcciones; la entrada del CHANGELOG está en «Cambiado» y
    «Corregido» de 0.125.0.
