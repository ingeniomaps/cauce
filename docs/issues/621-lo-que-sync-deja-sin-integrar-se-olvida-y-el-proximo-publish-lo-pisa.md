---
caso: 621
titulo: lo que sync deja sin integrar se olvida en el sync siguiente, no se ve, y el próximo publish lo pisa
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 621 — Una ruta que llegó cambiada de otra máquina y se retuvo se publica igual en el próximo `--now`, y pisa la otra versión

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: saca de la punta del árbol el trabajo que la misma persona
publicó desde otra máquina. Queda en el historial, y nada lo señala después del primer sync, que sí lo dijo. Nadie lo
va a ir a buscar al `git log`, y para quien lee el árbol es trabajo perdido, que es lo que refuta el plan (§2: «ningún
trabajo perdido, también con la misma persona en dos máquinas»). Es
además el párrafo de `ops context` que sigue a la 1c (`docs/plans/large-teams.md:653-655`), que vino del 590 («si se
acumula, `ops` lo tiene que mostrar»). Va antes que el 610, porque el cierre del día haría solo lo que hoy hace un
`--now` a mano.

## Resumen

§7: «Si el archivo cambió en las dos [máquinas], `sync` no elige: deja la versión local sin publicar, publica el resto y
lo dice; la persona lo junta a mano». El 590 lo hace **en la corrida que lo encuentra**: la ruta sale en `kept`, el
índice queda con lo publicado y el disco con lo local. El 598 la deja afuera del commit **de esa misma corrida**. Nada
lo guarda, así que en el sync siguiente:

- `integrate` da «al día», y la ruta retenida ya no se nombra en ningún lado;
- `ops context` no la mostró nunca;
- el próximo `--now` la ve como un cambio local más y **publica la versión de esta máquina**, que saca la de la otra de la punta de `tasks`.

Lo mismo vale para la otra forma de `kept` que el 590 lista, una carpeta que llegó donde había un archivo. Lo que el
índice perdió (`staged`) no se reprodujo en esta corrida: queda como «no reproducido», y el fix lo trata igual sólo en
`context`. Lo apartado por un sync que murió (`leftovers`) es otra cosa, porque ya se nombra en cada sync y nunca se
publica (abajo). Lo único que le falta es aparecer en `context`.

## Reproducción

Banco de dos máquinas de `ana`, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

1. La máquina 1 suma la tarea `local` a `people/ana/backlog/propio.md`, sin publicar.
2. La máquina 2 suma la tarea `remoto` al mismo hito y la publica con `--now`.
3. La máquina 1 corre `ops tasks sync`, `ops context`, otro `ops tasks sync` y `ops tasks sync --now`.

## Síntoma

```
$ ana en m1: ops tasks sync
✓ árbol de tareas integrado: 4e148ffd..e539bc31, 0 ruta(s) al día
  ! llegaron y no quedaron así en disco (lo publicado está en el índice; juntalas a mano):
    people/ana/backlog/propio.md (modificada en esta máquina)
(exit 0)
$ ana en m1: ops context (todo)
TASK   sumar [lite]  service: api  hito: propio
ACEPT  anda.
WIP    idle
CLAIM  libre — tomala con `ops claim <planning> sumar`
RULES  planning/rules/system/…
(exit 0)
$ ana en m1: segundo ops tasks sync
✓ el árbol de tareas ya estaba al día
(exit 0)
git status del árbol en m1: " M people/ana/backlog/propio.md\n"
$ ana en m1: ops tasks sync --now
✓ publicado en el árbol de tareas: 86c93235, 1 ruta(s)
(exit 0)
el bare tiene la tarea de m2 (remoto): false; la de m1 (local): true
```

La tarea `remoto`, que la máquina 2 había publicado, ya no está en la punta de `tasks`. El `--now` no dijo nada. En el
historial sigue: `git log -p` la muestra agregada por un commit y quitada por el siguiente, y los dos salen con el
mismo mensaje, `publish ana: 1 milestone`. `ops check` en la máquina 1 da verde.

Un `leftover`, en cambio, no se pierde. Con un `.cauce-sync-x` apartado a mano en `people/ana/notes/`:

```
$ sync 1
✓ el árbol de tareas ya estaba al día
  ! quedaron apartados de un sync anterior: people/ana/notes/.cauce-sync-x; miralos y borralos a mano
$ sync 2
… la misma línea …
$ sync --now
✓ no había nada propio que publicar
  ! quedaron sin publicar:
    people/ana/notes/.cauce-sync-x (la apartó un sync que se cortó y es lo que tenías en disco: miralo y borralo a mano)
bare lo tiene: false
```

`tasks-sync.js:320-321` lo recalcula en cada sync, y `tasks-publish.js:155` lo deja afuera siempre.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/tasks-sync.js:280-283`: `kept` es parte de lo que devuelve **una** llamada a `integrate`. No se escribe en
  ningún lado. Lo mismo `staged`. Los `leftovers` no hace falta guardarlos, porque se recalculan cada vez.
- `engine/cli/tasks-publish.js:146` y `:169`: `select` deja afuera sólo lo de `integrated.kept`, el de la integración
  de esa misma vuelta. En la vuelta siguiente la ruta no está en `kept`: su base es el `HEAD` nuevo, que ya tiene la
  versión de la otra máquina, y el disco difiere, así que es un cambio propio más.
- `engine/cli/tasks-sync.js:357-360` (`report`): se imprime una vez, en la salida de ese sync.
- `ops context` (`engine/cli/planning.js:106`) no lee nada del sync.

## Fix propuesto

1. **Lo retenido queda escrito** (R28) en `<git-dir>/cauce-sync.kept`, por máquina: por cada ruta, el `code` y el `why`
   del 590, la fecha y el blob publicado contra el que divergió. `integrate` suma lo nuevo y saca lo resuelto. Una ruta
   está resuelta en dos casos:
   - el disco quedó igual a lo publicado: la persona tomó la otra versión;
   - la persona lo declara con `ops tasks sync --resolve <ruta>`, después de juntar las dos.

   Los `staged` van al mismo archivo, con su propio `code`. Los `leftovers` no, porque ya se recalculan.
2. **`publishOwn` no publica una ruta retenida** mientras siga en el archivo, aunque esa vuelta no la haya traído. La
   deja en `left` con `code: 'kept'` y un `why` que dice qué hacer: «llegó cambiada de otra máquina el 2026-11-29:
   juntala y corré ops tasks sync --resolve people/ana/backlog/propio.md». Lo demás sale.
3. **`ops context` la muestra mientras siga**: `KEPT   people/ana/backlog/propio.md (modificada en esta máquina, desde
   2026-11-29): juntala a mano`. También los `leftovers` y los `staged`, con el `git cat-file -p` que ya da el 590.
4. **`--resolve <ruta>`** saca la ruta del archivo y no publica nada. Lo junto sale con lo próximo que se publique.

Sin la clave `tasks`, nada de esto corre.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| lo retenido no se escribe | «después de una ruta retenida, un segundo sync y un --now no la publican, y la punta de `tasks` conserva la versión de m2» (la reproducción de arriba) |
| `select` mira sólo el `kept` de la vuelta | la misma |
| `context` no lee el archivo | «context nombra la ruta retenida en un sync posterior» |
| tomar lo publicado no la libera | «con el disco igual a lo publicado, la ruta sale del archivo» |
| `--resolve` publica | «--resolve no mueve el bare» |
| `--resolve` no la libera | «después de --resolve, --now publica lo junto» |
| un `leftover` no se muestra en `context` | «un `.cauce-sync-*` apartado sale en context hasta que se borra» |

La primera fila es la aserción de ausencia de R29: lo que desaparece hoy es la versión de la otra máquina, y lo que se
asevera es que siga en la punta de `tasks`.

## Decisiones

1. **Decidido el 2026-11-29: una ruta retenida se resuelve con `ops tasks sync --resolve <ruta>`, y se libera sola
   cuando el disco queda igual a lo publicado.** La otra forma, darla por resuelta cuando el disco cambia otra vez,
   la cerraría un agente que sigue editando el archivo sin saber nada. La liberación automática no puede perder nada:
   es la versión que ya está en el remoto.

## Tradeoffs

- **Una ruta retenida que nadie junta** no se publica nunca. El 610 no la vuelve a intentar (su decisión 4), y
  `context` la muestra todos los días. Es la dirección segura: no publicar antes que pisar.
- **El archivo de estado es por máquina** y vive en el git-dir. Un `git worktree remove` y volver a montar lo pierde, y
  con él las retenciones. Lo que queda en disco sigue modificado, y un `--now` lo publicaría. Se avisa en la guía.
- **Retroceso posible**: `select` y `integrate` son el centro del 590 y el 598. `tasks-sync.test.js`,
  `tasks-disk.test.js` y `tasks-publish.test.js` tienen que seguir verdes, y la salida de un sync sin nada retenido es
  la de hoy, lado a lado.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`. La sonda era para el párrafo de `ops context`. El
`--now` del final se agregó para ver qué pasaba con lo retenido, y fue el que lo pisó.

## Relacionados

- 590, `kept` y `report`; su Tradeoff 2 mandó a la 1c la otra mitad.
- 598, `select`, que la deja afuera sólo en la vuelta que la trae.
- 610, el cierre del día, que haría solo el `--now` de la reproducción: va después de éste.
- 602, dos máquinas de la misma persona.

## Cierre

Se construyó el fix del caso con la decisión 1: lo retenido queda escrito, `select` y `ahead` no lo publican, `ops
context` lo muestra y `--resolve` lo suelta. No apareció ninguna decisión de producto nueva. Es motor puro, sin modelo:
lo que cambia es qué guarda `sync` en el git-dir del árbol y qué deja afuera el publish. Se cerró después del contraste
del cierre (`contraste-621.md`), de aplicar sus correcciones y de `npm run ci` sobre el código final.

- `engine/cli/tasks-kept.js`, nuevo, 160 líneas. Lee y escribe `<git-dir>/cauce-sync.kept` (`:21`, por worktree, con
  `rev-parse --git-path`), con la forma `{ kept: {ruta: {code, why, since}}, staged: {ruta: {sha, since}} }`. `read`
  (`:32-48`) valida cada entrada y devuelve `error` en vez de un estado vacío. `write` (`:54-60`) escribe con temporal y
  `rename`, y sin nada que guardar no crea el archivo. `reconcile` (`:80-95`) suma lo de la vuelta, conserva la fecha de
  la primera retención y libera lo que en disco quedó igual a `refs/remotes/origin/<rama>`. `holder` (`:119-128`) da la
  retenida que frena una ruta: ella misma, una que la contiene o una que cuelga de ella. `normalize` (`:111-115`) es la
  ruta de `--resolve`. `pending` y `lines` (`:132-153`) son lo que ve `context`.
- `engine/cli/tasks-sync.js`: `integrate` lee el estado antes de mover nada y, si no se puede, se niega (`:326-327`); en
  `current`, `integrated` y `offline` reconcilia y escribe (`:333-338`). `report` nombra lo retenido de una vuelta
  anterior, lo anotado de stage y lo liberado (`:379-397`). `resolve` (`:413-444`) toma el candado de sync, pide la
  clave `tasks` y no publica; `sync --resolve` sin ruta o con `--now` es error de uso (`:447-455`).
- `engine/cli/tasks-publish.js`: `select` deja afuera lo que `holder` frena (`:170-171`); `ahead` frena con `code:
  'kept'` un commit local que lo toca (`:135-137`), con el texto de `keptInCommit` (`:90-96`); `unjudged` no lo duplica
  (`:221`). `WHY.arrived` (`:85`) manda a `--resolve`.
- `engine/cli/planning.js:254-267`: `context` imprime las líneas `KEPT` y suma `kept` (y `keptError`) al `--json` con el
  árbol montado.
- `engine/cli/args.js`, `ops.js` y `tasks.js`: `--resolve` lleva valor, lo acepta `tasks`, sale en el uso y `init
  --resolve` es error de uso.
- Pruebas: `test/cli/tasks-kept.test.js`, nueva, con 17; la primera, la de liberación y la de sin la clave recorren
  sidecar y embebido. `test/support/english-words.txt` suma `retained`, y `test/tools/coverage-baseline.json` el piso de
  `tasks-kept.js`.

Contra el caso:

- **Prioridad**, alta: no se movió. Lo que la sostenía, la versión de la otra máquina fuera de la punta sin que nada lo
  señale, ya no pasa por el camino del caso (abajo). Y la condición de orden se cumple: el 610 puede ir después, porque
  el `--now` del cierre del día ya no publica lo retenido.
- **Resumen**: se hizo, en sus tres puntos. El segundo sync dice «siguen retenidas de un sync anterior», `context` la
  muestra con `KEPT` y el `--now` no la publica. La otra forma de `kept`, una carpeta que llegó donde había un archivo,
  la midió la revisión 1 (`r1/probe2.js folderArrives`): retenida en el sync, en el segundo sync y en el `--now`. Los
  `leftovers` salen en `context`. Y `staged` sí se reprodujo (lo no previsto, abajo).
- **Reproducción y Síntoma**: se repitieron sin modelo, con `621-repro.js` en bancos de `/var/tmp`, sidecar y embebido.
  Con el motor de `4e033875` (`621-baseline.txt`, 14:32) da lo del caso en los dos modos: `bare tiene remoto: false;
  local: true`, y `context` no nombra nada. Con el árbol final (`621-close-repro.txt`, 15:27), igual que `621-after.txt`
  salvo los hashes y la ruta del banco:

```
                     4e033875                    final
segundo sync         ✓ ya estaba al día          + ! siguen retenidas … propio.md (…, desde 2026-11-29)
context              sin la ruta                 KEPT people/ana/backlog/propio.md (…): … --resolve …
--now                ✓ publicado …, 1 ruta(s)    ✓ no había nada propio que publicar; quedó sin
                                                 publicar propio.md (llegó cambiada … --resolve …)
punta de tasks       remoto: false; local: true  remoto: true; local: false
lo apartado, context no sale                     KEPT …/.cauce-sync-x (la apartó un sync que se cortó)
--resolve            (no existe)                 ✓ … deja de estar retenida (exit 0)
```

- **Causa raíz**: las citas, abiertas en `4e033875` antes del primer cambio (`621-plan.md`) y en el código de hoy.
  `tasks-sync.js:280-283` es `:280-287`, y `kept` sigue siendo parte de lo que devuelve `attempt`; lo que cambió es que
  `integrate` lo guarda. `:320-321` es `:323-324`. `report`, `:357-360`, es `:369-373`. `tasks-publish.js:146` es
  `:158`, `:155` es `:169` y `:169` es `:185`. `planning.js:106` es `:107`.
- **Fix propuesto**: se hizo, con tres diferencias.
  - **Punto 1**: el estado no guarda el blob publicado. Se libera contra la rama de origin, no contra el blob ni contra
    `HEAD` (lo no previsto, B). `staged` va al mismo archivo, en su propia clave, y se libera sólo con `--resolve`,
    porque el disco no dice si se recuperó lo que estaba en stage (mutación M14 de `621-mutations.txt`).
  - **Punto 2**: hecho como dice, con el `why` del caso letra por letra. Además frena lo que cuelga de la retenida o la
    contiene (C) y un commit local que la toca (B).
  - **Punto 3**: hecho, con la línea `KEPT` del caso para lo retenido. Lo de stage sale `KEPT … (anotada: …)` con su
    `git cat-file -p` (lo no previsto, la palabra), y lo apartado, `KEPT … (la apartó un sync que se cortó)`.
  - **Punto 4**: hecho. `--resolve` no toca el disco ni el bare (prueba «--resolve no mueve el bare…»).
  - **«Sin la clave `tasks`, nada de esto corre»**: hecho. La sonda sin la clave (`621-probe-nokey.js`), sidecar y
    embebido, con `context`, `context --json`, `tasks sync` y `--now`, da salida idéntica a `4e033875` salvo la ruta del
    banco, también sobre el código final (`621-close-nokey.txt`, 15:32). `--resolve` sin la clave se niega como el resto
    (prueba propia).
- **Pruebas y mutaciones declaradas**: las siete filas tienen su prueba con el nombre de la tabla, y sus siete
  mutaciones, M1 a M7, dan rojo sobre el código final (`621-close-mutations-declared.txt`, 15:33-15:37, en una copia de
  `ops copy` 17 de 17 en verde antes de mutar y después de restaurar, ya borrada). Con M2, `select` sin `holder`, la
  prueba de la primera fila cae antes, en la `match` del `why` de `--now` (`contraste-621-mut-M2.txt`). Su aserción de
  ausencia, aislada de las `match` que la preceden, se vio roja contra `3bfbc586` y con M2 en «la versión de m2 sigue en
  la punta», y verde sobre el código final (`contraste-621-absence-head.txt` y `contraste-621-absence-M2.txt`).
- **Decisión 1**: se construyó tal cual. Su fundamento, «la liberación automática no puede perder nada: es la versión
  que ya está en el remoto», no se cumplía en la primera versión, que liberaba contra `HEAD` (B).
- **Tradeoff 1**, la ruta que nadie junta no se publica nunca: se hizo, es la dirección del fix. `context` la muestra en
  cada lectura y el 610 no la vuelve a intentar.
- **Tradeoff 2**, el estado por máquina y «se avisa en la guía»: se hizo distinto. No hay guía del modo de tareas hasta
  la fase 5 del plan, así que el aviso se sumó a la línea de esa guía en `docs/plans/large-teams.md`. Y la predicción se
  midió en parte: el archivo es por worktree (revisión 1: `.git/worktrees/<árbol>/cauce-sync.kept`), y al cerrar, en un
  repositorio desechable con git 2.53.0, `git worktree remove` con un archivo modificado se niega («contiene archivos
  modificados o no rastreados, usa --force para borrarlo», exit 128), y con `--force` se lleva el worktree y el estado
  juntos (`contraste-621-worktree.txt`, que lo repitió con la misma salida). O sea que `git worktree remove` no deja lo
  local en disco sin su estado, que es lo que el Tradeoff temía; el camino en que eso pasa, volver a montar el árbol
  sobre lo que quedó, no se corrió (Sin probar).
- **Tradeoff 3**, el retroceso: se hizo. Las suites del 590 y el 598 siguen verdes (`tasks-sync`, `tasks-disk`,
  `tasks-publish` y `tasks-init`, 70 de 70, y las de 592, 593, 601 y 602, 172 de 172, en el informe del constructor; y
  362 de 362 de las afectadas más `test/repo` sobre el código final, `621-r2-affected.txt`). La salida sin nada retenido
  se comparó por la prueba «sin nada retenido, sync no escribe el archivo de estado y su salida es la de siempre», verde
  también con el motor de `4e033875` (`621-red-at-head-full.txt`), y por la sonda sin la clave.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 590 cambia dos textos, la cabecera de `kept` en `report` y el `why` de `arrived`, que ahora
  mandan a `--resolve`; su único consumidor fuera del caso, `test/cli/claims-machine.test.js:282`, sigue verde (revisión
  1). El 598 recibe `holder` en `select`. El 610 queda desbloqueado. El 602 no se tocó: dos máquinas de la misma persona
  es el banco de todas las pruebas.

Lo que el enunciado no preveía:

- **B. Un commit a mano liberaba lo retenido y lo pisaba** (revisión 1, `r1/probe.js manualCommit` y
  `manualCommitClaim`). La primera versión liberaba cuando el disco quedaba igual a `HEAD`: con `git add` y `git commit`
  a mano sobre la retenida, el sync decía «en disco quedó igual a lo publicado y deja de estar retenida», que era falso,
  `context` dejaba de mostrarla y el `--now` empujaba el commit: `tip remoto: false local: true`. Con el motor de
  `4e033875` ese `--now` también pisaba; lo nuevo era el mensaje falso. Ahora `reconcile` compara contra
  `refs/remotes/origin/<rama>` y `ahead` frena el commit. Prueba «un commit a mano sobre una ruta retenida no la libera,
  y --now no lo empuja», roja contra la versión anterior (`621-r1-red.txt`), con MB1 (liberar contra `HEAD`) y MB2
  (`ahead` no frena), y MB1 otra vez sobre el código final (`621-close-mutations.txt`, 15:29). Liberar contra un fetch
  viejo no suelta nada indebido: lo midió la revisión 2 (`r1/probe3.js staleRelease`).
- **C. Lo que cuelga de una ruta retenida, o la contiene, salía** (revisión 1, `probe.js dirArrives`). Con un archivo
  que llega donde había una carpeta local, el `--now` frenaba `d/x.md` pero publicaba `d/nuevo.md`, y el árbol publicado
  reemplazaba el archivo `d` de m2 por la carpeta. Con el motor de `4e033875` salían los dos. Ahora `holder` frena la
  retenida, lo de abajo y lo de arriba. Prueba de punta a punta «lo que cuelga de una ruta retenida, o la contiene,
  tampoco se publica» y prueba de unidad de `holder`, con MC, MC2, MC3 y MC4 (`621-mutations-r1.txt`). La de punta a
  punta ejerce sólo lo que cuelga (`d/nuevo.md` debajo de `d`); la dirección «la contiene» la cubre sólo la de unidad:
  quitarla (X3, `contraste-621-mutations.txt`) pone roja únicamente esa. Sobre el código final, `dirArrives` deja `tip
  d: "ahora archivo\n"` (`621-close-probes.txt`, 15:27). Que no frene de más, un hermano y un prefijo que no es carpeta,
  lo midió la revisión 2 (`probe3.js sibling`).
- **A. El texto de stage prometía retener lo que no retenía** (revisión 1, `probe.js staged`). `report` juntaba lo de
  stage bajo «siguen retenidas… y no se publican hasta que las resuelvas», y el `--now` lo publicaba. Ahora tiene su
  renglón: «estaban en stage y el índice tomó lo publicado; quedan anotadas y no frenan nada, así que --now publica lo
  que haya en disco». La conducta no cambió: lo de stage no frena el publish, como el caso lo acotaba («sólo en
  `context`»). Rojo contra la versión anterior (`621-r1-red.txt`, `621-r2-red.txt`), MA y R2c.
- **`staged` se reprodujo.** El caso lo daba por no reproducido. Con `git add` de una versión y el disco devuelto a la
  base, el sync de `4e033875` imprime «estaba en stage y el índice ahora tiene lo publicado: lo que tenías está en git
  cat-file -p …»: la prueba de stage pasa esa aserción contra `4e033875` y cae recién en `context`
  (`621-red-at-head-full.txt`). Y midió una consecuencia: si la persona recupera el blob en disco y corre `--now`, la
  punta queda con su versión y sin la de m2 (`621-close-probes.txt`, `tip a1: "en stage\n"`). El texto lo dice; está en
  «Anotado».
- **El estado ilegible frena.** Un `cauce-sync.kept` que no se puede leer, o con una entrada que no es la que escribe
  sync, frena `sync`, `--now`, `--resolve` y también `claim` (revisión 1, `corruptClaim`), y `context` lo dice con
  «arreglalo o, si ya juntaste todo, borralo». Darlo por vacío volvería a publicar lo retenido. Pruebas «un archivo de
  estado que no se puede leer…» y «una entrada del estado que no es la que escribe sync…», con M9 (`621-mutations.txt`),
  ME y ME2 (`621-mutations-r1.txt`).
- **La palabra «anotada».** «Retenida» queda sólo para lo que `--now` no publica; lo de stage se dice «anotada» en
  `report` (`tasks-sync.js:390-391`), en `--resolve` (`:432-442`) y en `context` (`tasks-kept.js:148-149`), y el
  encabezado de `tasks-kept.js:3-8` define las dos. La prueba de stage asierta los tres textos y que ninguno dice
  «reten». Rojo contra la ronda 2 (`621-r2-red.txt`) y R2c, R2d y R2e (`621-mutations-r2.txt`).
- **El freno de `ahead` con sus tres salidas.** Un commit local que toca lo retenido frena todo el push, también `claim`
  y `done` (revisión 2, `aheadScope`). La revisión 2 midió que no se traba: tomando la versión de m2 o juntando y
  corriendo `--resolve`, el `--now` sale (`aheadResolve`). El texto nombraba sólo `--resolve`; ahora dice las tres —`git
  checkout origin/<rama> -- <ruta>` y commitearlo, juntarlas, commitearlas y `--resolve`, o deshacer el commit— y que
  mientras tanto no se publica nada de lo propio, tampoco `claim` ni `done`. La prueba asierta el mensaje entero y
  ejerce la primera salida tal como está escrita, sin `--resolve`. R2a y R2b rojas (`621-mutations-r2.txt`), y R2a otra
  vez sobre el código final (`621-close-mutations.txt`); el mensaje sale entero en `621-close-probes.txt`.
- **`--resolve` con una ruta absoluta** por un symlink al árbol se negaba con un mensaje confuso (revisión 1, D). Ahora
  resuelve contra el realpath y una ruta de afuera se niega nombrando el árbol; MD y MD2.

Anotado, sin arreglar. Ninguno impide entregar.

- **Lo de stage recuperado se publica encima.** Es lo que el caso acotó y el texto ahora dice; si se quisiera frenar, es
  otra decisión.
- **Un `staged` ya publicado sigue en `context`** como anotado hasta `--resolve` (revisión 1, H). Es ruido, no pérdida.
- **Una liberación en un sync sin red no se imprime** (revisión 2, I): el sync termina en exit 1 por la red y `report`
  no corre. Se pierde el aviso, no trabajo.
- **Después de `--resolve`, un commit a mano con la versión local sin juntar sale** con el próximo `--now`. Es lo que la
  persona declaró al resolver.
- **«La contiene» sin prueba de punta a punta.** La prueba `:239` promete las dos direcciones y ejerce sólo lo que
  cuelga; `holder` tiene su prueba de unidad para la otra (X3, `contraste-621-mutations.txt`).
- **Bancos ajenos**: en `/var/tmp` quedan 26 `cauce-test-*` de corridas de días anteriores, que no son de este caso.

Lo corrido (scratchpad de la sesión, archivos `621-*` y `r1/`). El último cambio al código es de las 15:20:37
(`tasks-publish.js`; `tasks-kept.js` a las 15:20:32, la prueba a las 15:19:48 y `tasks-sync.js` a las 15:19:05).

- **La línea de base**, a las 14:32, y el plan después de ella y antes del primer cambio (`621-plan.md`, 14:34; los
  archivos de código más viejos del diff son de las 14:37).
- **El rojo**: contra `4e033875`, 10 de 11 (`621-red-at-head-full.txt`, 14:41); la verde es «sin nada retenido…», que
  cuida que nada cambie. Cada ronda vio sus pruebas nuevas rojas contra la versión anterior: 5 de 15 (`621-r1-red.txt`,
  14:59) y 2 de 2 (`621-r2-red.txt`, 15:19).
- **Las mutaciones**: 14 sobre la primera versión (`621-mutations.txt`, 14:46), 15 más 2 sobre la segunda
  (`621-mutations-r1.txt`, 15:11) y 5 de textos (`621-mutations-r2.txt`, 15:21). De esta última no consta si la copia se
  armó antes o después de los cambios de las 15:20, así que al cerrar se corrieron sobre el código final las siete
  declaradas (15:33-15:37) y M2, MB1 y R2a (`621-close-mutations.txt`, 15:28-15:30), en copias 17 de 17 en verde antes
  de mutar y después de restaurar. Todas rojas; ninguna sobrevive.
- **Las sondas sin modelo**: las de las dos revisiones contra el diff y contra `4e033875` (`621-review-1.md`,
  `621-review-2.md`, `621-r1-probes-after.txt`), y al cerrar, sobre el código final, la reproducción, `manualCommit`,
  `staged` y `dirArrives` (`621-close-repro.txt` y `621-close-probes.txt`, 15:27) y la sonda sin la clave
  (`621-close-nokey.txt`, 15:32).
- **Dos revisiones independientes** de subagentes que no construyeron (`621-review-1.md`, 14:56; `621-review-2.md`,
  15:17): aprobar con correcciones (A y B) y aprobar.
- **La cadena de ci a mano**, sin `npm`, con lo nuevo stageado y después del último cambio al código (`621-ci-r2.txt`,
  15:25; la cobertura sola dura 143 s, así que arrancó después de las 15:20:37): `check`, `automation check`,
  `integration check`, `dead-code` y `coverage.sh` con exit 0, 2306 de 2306 y 175 archivos en su piso; `tasks-kept.js`
  100/100/100.
- **`npm run ci`** sobre el árbol final (`621-npm-ci.txt`, 15:41-15:43): exit 0, 2306 de 2306, 175 archivos en su piso.
- **El contraste del cierre** (`contraste-621.md`, 15:45-15:54), de un subagente que no cerró: rehízo las pruebas del
  caso (62 de 62), el rojo contra `3bfbc586` (16 de 17), la aserción de ausencia aislada contra `3bfbc586` y con M2, las
  mutaciones X1 a X4 en una copia en verde, las sondas `manualCommit`, `dirArrives` y sin la clave, y `git worktree
  remove`. Trajo diez correcciones al cierre, el CHANGELOG y el plan; se aplicaron todas, y la del «Hecho» del plan se
  resuelve porque el plan entra en el mismo commit que este cierre.

**Sin probar:** lo que sigue.

- `--resolve` con dos worktrees del mismo repositorio en una máquina: se midió sólo que cada uno tiene su archivo.
- Volver a montar el árbol sobre lo que quedó modificado, con el estado perdido (Tradeoff 2).
- `raced`, `unsafe-parent` y `write-failed` de punta a punta: se guardan por la misma vía que `modified` y que
  `dir-in-the-way`, que sí tienen prueba.
- `ops done` con una ruta retenida: pasa por el mismo `select` que `--now` y `claim`, que sí se corrieron.
- Una instancia real con la clave `tasks`, y Windows.

### Lista de cierre

1. hecho: `621-baseline.txt` (14:32), con el motor de `4e033875` en sidecar y embebido: `bare tiene remoto: false;
   local: true`, `context` sin la ruta y lo apartado sólo en sync.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo, 10 de 11 contra `4e033875` (`621-red-at-head-full.txt`, 14:41), y las pruebas nuevas de cada ronda
   contra la versión anterior (`621-r1-red.txt`, 14:59, y `621-r2-red.txt`, 15:19). En verde sobre el código final, 17
   de 17 en las copias de mutación (15:28 y 15:33), 362 de 362 en las afectadas más `test/repo` (`621-r2-affected.txt`,
   15:22) y 2306 de 2306 en la cadena de ci (`621-ci-r2.txt`, 15:25).
4. hecho: las siete declaradas, M1 a M7, rojas sobre el código final (`621-close-mutations-declared.txt`), y M2, MB1 y
   R2a también (`621-close-mutations.txt`), en copias de `ops copy` en verde antes de mutar y después de restaurar, ya
   borradas. Las 7 más de la primera versión, las 15 más 2 de la segunda y las 5 de textos, rojas sobre sus versiones.
   Ninguna sobrevive.
5. hecho: lo que se quita es que el `--now` siguiente publique lo retenido y saque la versión de la otra máquina. La
   aserción de ausencia es la primera fila de la tabla, «la punta de tasks conserva la versión de m2». La prueba es roja
   contra `4e033875` y con M1 y M2 sobre el código final, pero cae antes, en las `match` de stdout. Aislada, la aserción
   de ausencia se vio roja contra `3bfbc586` y con M2 en el contraste, y verde sobre el código final
   (`contraste-621-absence-head.txt` y `contraste-621-absence-M2.txt`). Lo que cambia de salida con algo retenido, la
   cabecera de `kept` y el `why` de `arrived`, se ve lado a lado en la tabla de «Reproducción»; sin nada retenido y sin
   la clave, la salida es la misma (la prueba verde contra `4e033875` y `621-close-nokey.txt`).
6. hecho: bancos de dos máquinas sobre un bare, sin dobles, en sidecar y embebido, sobre el código final
   (`621-close-repro.txt`, 15:27): lo viejo se fue, la punta pasó de `remoto: false; local: true` a `remoto: true;
   local: false`, y lo nuevo aparece, `KEPT` en `context` y el freno en `--now`.
7. no aplica: el cambio es motor puro, sin modelo ni runner; `sync`, `context` y el publish son el CLI y git.
8. hecho: corrieron sidecar y embebido; el segundo sync, `context`, `--now`, `claim` y `--resolve`; una ruta modificada,
   una carpeta que llega donde había un archivo y un archivo que llega donde había una carpeta; lo de stage; lo apartado
   por un sync que se cortó; el commit a mano y sus dos salidas medidas; sin red; un fetch viejo; un estado roto y una
   entrada inválida; una ruta absoluta por symlink y una de afuera; un hermano y un prefijo; y sin la clave. No corrió
   lo de «Sin probar». Son posteriores al último cambio al código (15:20:37) las afectadas (15:22), la cadena de ci
   (15:25) y todo lo corrido al cerrar (15:27-15:37). Son anteriores la línea de base y el rojo contra `4e033875`, que
   miden el motor de antes, y las sondas de las revisiones, repetidas al cerrar en sus cuatro caminos principales
   (reproducción, `manualCommit`, `staged` y `dirArrives`) después de la ronda 3, que cambió sólo textos.
9. hecho: dos de cada cosa. Dos máquinas de la misma persona en todas las pruebas, dos modos, dos motores (`4e033875` y
   el final), dos rutas retenidas en la prueba de punta a punta de lo que cuelga (`d` y `d/x.md`), y las dos salidas del
   freno de `ahead`. Dos worktrees con `--resolve` no corrieron: «Sin probar».
10. hecho: los dependientes. Todo lo que llama a `publishOwn` pasa por `select` con lo retenido (revisión 1). Los textos
    cambiados del 590 tienen un solo consumidor fuera del caso, `claims-machine.test.js:282`, verde. El comentario de
    `context` que decía que el sync no lo nombraba se corrigió en la construcción. `init --resolve` es error de uso.
11. hecho: dos revisiones de subagentes que no construyeron. La 1 trajo A y B, que impedían entregar, y C a H; se
    corrigieron A a F y las revisó la 2, que aprobó. La ronda 3, los textos de `keptInCommit` y «anotada», es posterior
    a la revisión 2 (15:19-15:20 contra 15:17): la revisó quien cierra, leyendo `tasks-publish.js:90-96` y
    `tasks-kept.js:117-128`, con sus mutaciones R2a sobre el código final y la sonda `manualCommit`, que imprime el
    mensaje entero. Los textos de «anotada» (`tasks-sync.js:383-395` y `:432-442`, y `tasks-kept.js:148-149`) los leyó
    el contraste del cierre, sin hallazgos: «retenida» queda sólo para `kept`, y `:441` dice «retenida y anotada» cuando
    están las dos.
12. hecho: la pasada de quien construyó en cada ronda sacó dos porqués que repetían el encabezado de `tasks-kept.js`,
    uno de la prueba de stage que copiaba el del código, y corrigió el de `context`. Quien cierra recorrió los
    comentarios del diff final, en los cuatro archivos del motor y la prueba: ninguno es falso ni repite otro, y el de
    `tasks-sync.js:386` y el encabezado de `tasks-kept.js` dicen lo de stage para destinos distintos, el renglón y el
    módulo. La puerta de comentarios pasó en la cadena de ci.
13. hecho: la cadena de `npm run ci` corrida a mano, sin `npm`, con lo nuevo stageado y después del último cambio al
    código: los cinco pasos con exit 0, 2306 de 2306 y 175 archivos en su piso (`621-ci-r2.txt`, 15:25), y `npm run ci`
    real sobre el árbol final, con el caso, el CHANGELOG y el plan ya escritos: exit 0, 2306 de 2306 y 175 archivos en
    su piso (`621-npm-ci.txt`, 15:41-15:43). Después cambiaron sólo el caso, el CHANGELOG y el plan, por las
    correcciones del contraste, y sobre eso corrieron `issues.test.js`, `language.test.js` y `foreign-names.test.js`.
14. hecho: el cierre recorre el caso entero: Prioridad y su orden con el 610, Resumen con sus tres puntos y las otras
    formas, Reproducción y Síntoma, las citas de Causa raíz, el Fix con sus cuatro puntos y sus diferencias, la tabla de
    mutaciones, la Decisión, los tres Tradeoffs, Contexto y Relacionados. Lo que no se hizo dice dónde queda, en
    «Anotado» y en «Sin probar».
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Corregido» de 0.125.0.
