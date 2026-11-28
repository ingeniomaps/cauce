---
caso: 598
titulo: ops tasks sync no publica lo propio del árbol de tareas
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 598 — Nada publica lo propio en el árbol de tareas con las comprobaciones que los guards de commit y push no ven

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es la segunda mitad del punto 6 de la fase 1b del plan de
equipos grandes (`docs/plans/large-teams.md`, secciones 7, 8 y 13). Sin publicar, el reclamo de un hito no existe para
nadie más, y el punto 7 (`ops claim` y `ops done` publicando lo que no puede esperar) no tiene sobre qué apoyarse.
Depende del 590 —publicar es integrar más un commit propio— y del 591, el escaneo que el paso 2 exige.

## Resumen

`sync` es lo único que publica en el árbol y lo hace por dentro del motor, donde los guards de commit y de push no lo
ven: el de push lee el texto del comando (`engine/hooks/push.js:32`, la expresión `PUSH`), y un `spawnSync('git',
['push', …])` del CLI no pasa por ningún hook. Todo lo que esos guards cuidan, `sync` lo tiene que comprobar él mismo
(sección 8). Este caso es `ops tasks sync --now`: elegir lo que esta persona puede publicar según la tabla de la sección
7, comprobarlo (`check` sobre lo propio y el escaneo de secretos), commitearlo con un índice aparte y firmado si la
configuración lo pide, resolver después de integrar los nombres duplicados y el reclamo duplicado, y empujar sin los
hooks de la instancia, reintentando si otro llegó primero.

**Por qué es caso aparte del 590**: está en el 590, «Partido del punto 6». Cinco condiciones: qué es propio, las
comprobaciones, el commit, los conflictos esperados y el push.

**El borde con la 1c.** Este caso decide **qué** publica, no **cuándo**: lo dispara sólo `--now`, a pedido, que el plan
ya nombra como «la forma de quien edita a mano sin agente». El cierre del día, la espera al azar, las `urgent`, «algo
que otro espera», el aviso de más de tres commits y los disparos de fin de sesión y de turno son los puntos 8 y 9. La
publicación desde `ops claim` y `ops done` es el punto 7, y llama a la función que construye este caso.

## Reproducción

Sobre el banco del 590 (remoto bare, worktree huérfano `tasks` de una persona y el clon de otra), con
`core.hooksPath` apuntando a una carpeta con `pre-commit`, `commit-msg`, `post-commit` y `pre-push` que escriben su
nombre en un log, y git 2.53.0:

```bash
echo dos > "$B/A/people/ana/notes/m1.md"; echo nueva > "$B/A/people/ana/notes/m2.md"
T=$B/idx; GIT_INDEX_FILE=$T git -C "$B/A" read-tree HEAD
GIT_INDEX_FILE=$T git -C "$B/A" add -- people/ana
tree=$(GIT_INDEX_FILE=$T git -C "$B/A" write-tree)
git -C "$B/A" commit-tree "$tree" -p HEAD -m "publish ana: 2 notes"
git -C "$B/ops" config commit.gpgsign true; git -C "$B/ops" config gpg.program "$B/fakegpg"   # siempre falla
git -C "$B/A" commit-tree "$tree" -p HEAD -m x; git -C "$B/A" commit-tree -S "$tree" -p HEAD -m x
git -C "$B/A" push origin tasks; git -C "$B/A" push --no-verify origin tasks
git -C "$B/A" push --no-verify --porcelain origin tasks     # con la otra persona habiendo empujado antes
```

Y desde el motor de hoy, `ops tasks sync --now` no existe (`engine/cli/ops.js:258-299`).

## Síntoma

**1. Commitear con un índice aparte no toca el árbol ni corre hooks** — verificado:

```
commit-tree -> fe779c3e…, exit 0
hooks.log tras commit-tree: vacío
status igual
índice real igual
```

`status igual` e `índice real igual` comparan `git status --porcelain` y el `sha1sum` del índice del worktree antes y
después. Lo que sí queda pendiente es que, al mover la rama, el índice real se alinee con lo publicado: si no, `git
status` muestra lo propio como borrado (590, medición 3). Con `git reset -q -- <rutas propias>` después de mover la
rama, el status queda vacío (medido: dos publicaciones seguidas, `status` sin líneas).

**2. `commit-tree` no firma solo; con `-S` sí, en los dos formatos** — verificado, y confirma lo que la sección 14 dice
haber comprobado:

```
sin -S: exit 0 gpg.log=vacío
con -S: exit 1 gpg.log=gpg-llamado
error: gpg failed to sign the data:
```

Con `gpg.format=ssh` y un `gpg.ssh.program` que falla, igual: `sin -S: exit 0 log=vacío`, `con -S: exit 1
log=ssh-sign-llamado`. `git -C <worktree> config --type=bool --get commit.gpgsign` devuelve `true` desde el worktree
aunque la clave esté en la configuración del repositorio de ops: se lee con `git config`, que resuelve lo compartido,
no parseando un archivo.

**3. El `pre-push` se comparte entre worktrees y `--no-verify` lo saltea** — verificado. Con `core.hooksPath` absoluto
puesto en el checkout de ops, el worktree de tareas lo ve (`hooksPath visto desde el worktree: …/ops/.hooks`), y un push
normal corre el `pre-push` aunque después lo rechace el remoto:

```
push normal exit 1 hooks.log=pre-push
push --no-verify exit 1 hooks.log=[fin]
```

(Los dos salieron `exit 1` porque la rama estaba atrás en esa corrida; lo que se mide es el log, que queda vacío con
`--no-verify`.) Con un `core.hooksPath` relativo, git lo resuelve desde la raíz de cada árbol
(`engine/cli/lines.js:178-183`), y en la rama huérfana la carpeta no existe: ahí no corre ningún hook, con o sin la
bandera. `--no-verify` cubre los dos casos.

**4. El rechazo por carrera se lee sin parsear prosa** — verificado: con `--porcelain`, la línea es

```
!	refs/heads/tasks:refs/heads/tasks	[rejected] (fetch first)
```

y es la que decide reintentar (volver al `fetch` del 590), a diferencia de un rechazo por permisos, que no se reintenta.

**5. Hoy `check` no se puede acotar a unas rutas** — `engine/cli/validate.js:65` es `check(dir, cli)` sobre el
`planning/` entero; no recibe rutas. Lo que el paso 2 pide («`check` sobre las rutas propias que cambiaron») depende de
las reglas del árbol del punto 5 (caso 589), que parte lo propio de lo ajeno.

## Causa raíz

No hay código: no existe `ops tasks`, y en el motor ninguna función responde «¿esta ruta del árbol la puede publicar
esta persona?». `engine/planning/view.js:47-80` sabe quién es «yo» y sus equipos; nada traduce eso a la tabla de la
sección 7.

## Fix propuesto

En `engine/cli/tasks.js` (el mismo archivo del 590), `ops tasks sync --now`, y lo que decide separado de lo que escribe:

1. **Qué es propio** — una función pura `publishable(path, { me, registry, before, after })` → `own | exception:<fila> |
   foreign`, que aplica la tabla de la sección 7 fila por fila y que el guard por ruta y dueño de la fase 2 (punto 13)
   va a reusar. Cerrada por defecto (R27): una ruta que ninguna fila nombra es `foreign`. Las excepciones se declaran de
   a una: el hito reclamado por mí (lo que escribo en `backlog/<hito>.md` de un hito compartido cuyo reclamo es mío);
   **las filas de `claims/<hito>.md` con `owner` mío** —crearla al reclamar (592), editar su `machine` con `--here`
   (602) y borrarla al soltar el hito con `ops release <hito>`, que el 592 decidió el 2026-11-27 que entra—, que no son el hito y se nombran
   aparte para que una no se lea como la otra; el cierre con `reviewer` mío, el reclamo viejo que suelta quien lidera, la entrada
   de inbox que borra quien lidera o quien la promueve, y «sólo `status`» en `human/` para la persona o el rol de `for:`,
   que se comprueba comparando el archivo con el del último sync campo por campo. Lo `foreign` modificado en local no se
   publica, se lista con su dueño, y no frena lo demás.
2. **Las comprobaciones, sobre lo que se va a commitear** — `check` acotado a esas rutas (el 589 entregó el validador del árbol, `engine/planning/tree-check.js`, que hoy recorre el árbol entero y no sabe correr sólo sobre las rutas que cambiaron: acotarlo es de este caso) y el
   escaneo del 591. Lo que falla se queda fuera del commit y se dice; lo demás sale. El escaneo (`engine/core/secret-scan.js`)
   da positivo sobre placeholders plausibles —el prefijo de un formato de la tabla seguido de una frase del tipo «tu token va
   acá» o de un hex, sin relleno— (lo midió la revisión del 591): `sync` los deja fuera, y el mensaje tiene que decir que la salida es reescribir el ejemplo
   con relleno (`ghp_xxxx…`), porque no hay marca de excepción (591, decisión 2).
3. **El commit** — índice temporal desde `HEAD`, `add` de las rutas elegidas, `write-tree`, `commit-tree` con `-S` si
   `git config --type=bool --get commit.gpgsign` da `true`. Si la firma falla, no se publica nada y se dice: caer a un
   commit sin firma sería apagar en silencio lo que la configuración pide (R29). Después, `git reset -q -- <rutas>` para
   que el índice real coincida.
4. **Integrar y resolver** — el 590 con el commit nuevo adentro. Después, los nombres propios que se van a publicar contra
   todo el árbol y el `done/` de ops (sección 7, «Lo que todavía puede chocar»): si un slug o un id de hito ya existe, ese
   hito sale del commit y se dice. Un reclamo duplicado (`claims/<hito>.md` agregado en los dos lados, conflicto en
   `merge-tree`) se resuelve soltando el propio y diciendo quién lo tiene.
5. **El push** — `git push --no-verify --porcelain origin <rama de la clave>`, con `GIT_TERMINAL_PROMPT=0` y el tope del
   590; con `[rejected] (fetch first)` o `(non-fast-forward)` vuelve al `fetch` hasta un número de intentos; con otro
   rechazo, para y lo dice. El commit queda local y lo lleva el sync siguiente. Antes de empujar, el destino lo decide
   `decide(destinations, { channel: 'sync', tasks })` de `engine/hooks/push-destination.js` (caso 587), y eso trae tres
   cosas que el 587 dejó para acá:
   - la `url` de cada destino es la de `git remote get-url --push origin` en el worktree, y una `tasks.repo` relativa
     —sin esquema ni forma `host:ruta`— se resuelve contra el checkout de ops antes de pasarla (decisión 1 del 587);
   - con `fuera-de-la-clave`, el mensaje nombra las dos: la URL y la rama de `off` y las de la clave, para que la persona
     las iguale;
   - `sync` no escribe el rastro de push (`engine/core/trails.js`, `PUSH`): su autorización es la clave, como la de
     `allowPush`, que tampoco lo escribe.
   Prueba de cada una: una clave `../ops.git` contra un `get-url` absoluto que apunta al mismo repositorio pasa, y otra
   ruta se rechaza; el mensaje del rechazo trae las dos URL; después de un `sync` que publica, `planning/.push-log` no
   tiene entrada nueva. Mutaciones: comparar la clave sin resolver, el mensaje sin la URL de la clave, y escribir el
   rastro, cada una pone roja la suya.
   El árbol que monta `ops tasks init` (caso 588) queda sin upstream: `sync` empuja a la rama de la clave por nombre y no
   depende de `@{u}`, pero si algo lo necesita, lo configura acá.

**La función que llaman `claim` y `done`** (casos 592, 593, 601 y 602, del punto 7, que la piden): los cinco pasos
viven en `publishOwn(root, { atomic, reason })`, y `--now` es sólo quien la invoca a mano. `reason` es
`'claim' | 'waits' | 'now'` —un reclamo o un `--here` (592, 602), un cierre que otra persona espera (593, 601), o el
`--now` a mano— y es lo que arma el mensaje del commit (decisión 1): sin ese parámetro, quien llama no tiene cómo decir
por qué publica. Devuelve un resultado y no imprime:

- `{ outcome: 'published' }`, con lo que salió y lo que quedó fuera (con su motivo: `foreign`, `check`, secreto,
  nombre repetido);
- `{ outcome: 'lost', to: <persona> }` cuando al integrar el reclamo de un hito lo ganó otra persona (paso 4);
- `{ outcome: 'offline' }` cuando el `fetch` o el push no llegaron al remoto (tope, red, credenciales);
- `{ outcome: 'refused' }` con el motivo, si el remoto no es el de la clave o la firma falló.

**«Sale o no queda»** para las rutas de `atomic` (el reclamo de un hito, 592): si el resultado no es `published`, la
función devuelve la rama a donde estaba con `update-ref <ref> <antes> <commit propio>` —el commit no salió de la
máquina, así que no es reescribir historia que otro leyó (R8)— y realinea el índice; los archivos no se tocaron nunca,
así que lo demás pendiente vuelve a ser pendiente sin perder nada. Deshacer el archivo del reclamo y la reserva es de
`claim` (592), que lo hace al recibir `lost` u `offline`. Sin `atomic` (un `--now`, un cierre del 593), el commit local
se queda y lo lleva el sync siguiente, como dice la sección 8 («Sin red»).

**La entrada de `done/` que crea quien revisa** (601) es la excepción `done-reviewer` de `publishable`: pasa sólo si
`reviewer` es la persona de esta máquina y `owner` es quien tiene el hito de esa tarea según el árbol integrado (el
reclamo del hito, o la carpeta en un hito personal), no quien escribió el archivo. Cualquier otra entrada de `done/`
con `owner` ajeno es `foreign`.

**Sin la clave `tasks`**, `--now` se niega como el resto de `ops tasks`, y ningún comando cambia de salida; la misma
comparación del 590 lo prueba.

**Las pruebas**, en el banco de dos clones:

- se publica lo de `people/<yo>/` y no lo de `people/<otro>/` modificado en local, que sale listado;
- cada excepción de la tabla, una prueba por fila, y una ruta que ninguna fila nombra se trata como `foreign`;
- con `commit.gpgsign=true` y un `gpg.program` de prueba que registra la llamada, el commit sale firmado; con uno que
  falla, nada se empuja;
- el log de un `pre-push` de prueba queda vacío después de publicar;
- con la otra persona empujando entre el `fetch` y el push (la prueba le pasa a la función que publica un paso
  previo al push que hace empujar al otro clon la primera vez), el segundo intento entra;
- un slug que ya existe en el árbol deja su hito sin publicar y publica el resto;
- un token de formato conocido en una entrada de `done/` la deja fuera del commit (591);
- con `atomic` sobre un reclamo y el remoto inalcanzable, el resultado es `offline`, la rama vuelve a su commit de antes
  y lo demás pendiente sigue en disco; sin `atomic`, el commit queda local;
- con el mismo `claims/<hito>.md` publicado antes por la otra persona, el resultado es `lost` con su nombre;
- crear y borrar un `claims/<hito>.md` con `owner` mío sale como propio; el mismo archivo con `owner` de otra persona es
  `foreign`;
- cada `reason` da su mensaje: `claim <hito>… (<persona>)` con `'claim'` y `publish <persona>: …` con `'waits'` y
  `'now'`;
- una entrada de `done/` con `reviewer` propio y `owner` de quien tiene el hito sale; con `owner` de otra persona que no
  tiene el hito, o sin `reviewer` propio, es `foreign`.

**Mutaciones declaradas** (R29):

- devolver `own` por defecto en `publishable` pone roja la prueba de la ruta sin fila;
- sacar `-S` pone roja la del commit firmado; caer a sin firma cuando falla pone roja la de nada empujado;
- sacar `--no-verify` pone roja la del log del `pre-push`;
- no volver al `fetch` ante `fetch first` pone roja la de la carrera;
- saltear la comprobación de nombres después de integrar pone roja la del slug repetido;
- no devolver la rama con `atomic` pone roja la del reclamo sin red;
- comparar `owner` con quien escribió el archivo en vez de con quien tiene el hito pone roja la del cierre de quien
  revisa;
- tratar `claims/<hito>.md` como propio sin mirar su `owner` pone roja la del reclamo con `owner` ajeno.

## Tradeoffs

- **Un canal de publicación que los guards no ven.** Es a propósito (sección 8) y es lo que vuelve obligatorio que cada
  comprobación esté adentro: lo que se olvide acá no lo frena nadie. La prueba por fila de la tabla es lo que lo cuida.
- **`--no-verify` saltea también un `pre-push` que la empresa puso a propósito** para otra cosa —un escaneo propio, una
  política—. Para el árbol de tareas eso es lo que el plan quiere (los hooks de la instancia son para su código), y la
  guía de la fase 5 lo tiene que decir: un control de la empresa sobre el árbol va en un workflow del repositorio, no en
  un hook local.
- **La firma desde un proceso despegado** (1c, fin de sesión con `setsid`) puede no tener agente de gpg ni pinentry. Con
  la regla de arriba eso deja todo sin publicar hasta un `--now` en una terminal, y se tiene que ver: `ops context`
  muestra el último error (sección 8). Se mide cuando exista el disparo, no acá.
- **El texto de R10** (`template/planning/rules/system/commits.md:57-59`) nombra sólo `runner.allowPush` y la orden del
  chat como lo que el motor comprueba para un push. Con este caso, R10 tiene que decir que la clave `tasks` es un tercer
  canal, y sólo por `sync`: lo decidió el 587 el 2026-11-27 (su decisión 3), porque éste es el caso que publica. Baja a
  todas las instancias en su próximo `upgrade`.
- **Reintentar** con muchas máquinas empujando a la vez gasta `fetch`: el tope de intentos y la espera al azar de la 1c
  son lo que lo acota; acá el tope.

## Decisiones

1. **Decidido el 2026-11-27: el formato de mensaje de commit de la sección 8 se adopta ya**, desde este caso para
   `publish` (`publish <persona>: <n> done, …`), y el punto 7 suma el de `claim` (`claim <hito>… (<persona>)`,
   `reason: 'claim'`). **`(someone waits)` lo suma la 1c** (punto 8), y el 593 no lo adelanta: con `reason: 'waits'`
   publica con el mismo mensaje `publish <persona>: …` que `'now'`. La razón: la sección 13 ponía el mensaje en la 1c,
   pero el primer `--now` ya escribe uno, y el historial del árbol no se compacta nunca (sección 8): un formato provisorio
   se quedaría para siempre en el `git log`. Así el sufijo entra con el disparo de «algo que otro espera» de la 1c, que es
   quien lo define, y no queda un formato a medias en el historial.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b del plan de equipos grandes, 2026-11-27, midiendo con git 2.53.0 y un remoto bare
local lo que la sección 14 da por comprobado.

## Relacionados

- 590, integrar: este caso lo llama antes de empujar. Lo que el 590 le deja, en `engine/cli/tasks-sync.js`:
  - `integrate(instance, { held: true })` no toma ni suelta el candado del worktree: lo toma este caso y lo sostiene
    integrando, commiteando y empujando, para que otro `sync` no se meta entre el `fetch` y el push. La ruta del
    candado sale de `lockOf(treeDir)`, que el 590 dejó sin exportar porque `dead-code` frena un export sin uso: la
    exporta este caso, junto con su primer uso.
  - `kept` trae `{ path, code, why }`, y lo que se decide se decide por `code`, nunca por el texto de `why`:
    `modified`, `deleted-remotely`, `conflict`, `raced`, `unsafe-parent`, `dir-in-the-way` y `write-failed`.
  - `leftovers` lista los `.cauce-sync-*` sin trackear que dejó un sync que murió entre apartar un archivo y devolverlo
    (`git ls-files --others`, sin `--exclude-standard`, así que también los de `scratch/`). Este caso no publica
    ninguno: dentro de la carpeta propia `publishable` los daría por propios, y son lo que la persona tenía en disco.
  - El resto del resultado: `outcome` (`current`, `integrated`, `refused`, `offline` y el del candado tomado), `reason`, `from`, `to`,
    `arrived`, `conflicts` (con `paths`, `touched` y `deleted` por commit), `rebased`, `dropped`, `staged`, `attempts`
    y `ops`. `offline` es el que este caso traduce a su `{ outcome: 'offline' }`.
- 591, el escaneo de secretos por contenido del paso 2.
- 586 y 587, la clave leída de `HEAD` (construida en el paso 2 del 590), la función de destino con `channel: 'sync'` y
  el texto de R10 que este caso lleva (decisión 3 del 587).
- 589 (reglas de `check` sobre el árbol, lo propio y lo ajeno), del que depende el
  `check` acotado.
- 592 (`ops claim` con hitos: pide el resultado `lost`/`offline`, «sale o no queda», `reason: 'claim'` y las filas de
  `claims/<hito>.md`), 602 (`--here`), 593 (`ops done` publicando lo que otro espera, `reason: 'waits'`, sin `atomic`) y
  601 (el cierre de quien revisa, que pide la excepción `done-reviewer`): el punto 7, que llama a `publishOwn`.
- 600, el cierre de la épica que `done` deja de hacer: no llama a `publishOwn`, es un cierre que deja de tocar
  `roadmap/`.
- 604, la unicidad de slugs: la regla corre en cada `check` (medida en el 604, lejos del segundo), pero un nombre
  repetido entre dos personas ahí sólo avisa (decisión del 2026-11-27). Frenarlo es del paso 4: los nombres propios que
  se van a publicar, contra todo el árbol y el `done/` de ops, y el error para el que todavía no publicó.
- 566 (el registro), 567 (la vista), 568 (los comandos que escriben y el cambio de `owner`), 571 (la identidad que un
  agente no se puede dar): `publishable` lee el `owner` y la persona que esos casos fijaron.
