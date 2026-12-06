---
caso: 598
titulo: ops tasks sync no publica lo propio del árbol de tareas
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 598 — Nada publica lo propio en el árbol de tareas con las comprobaciones que los guards de commit y push no ven

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la segunda mitad del punto 6 de la fase 1b del plan de
equipos grandes (`docs/plans/large-teams.md`, secciones 7, 8 y 13). Sin publicar, el reclamo de un hito no existe para
nadie más, y el punto 7 (`ops claim` y `ops done` publicando lo que no puede esperar) no tiene sobre qué apoyarse.
Depende del 590 —publicar es integrar más un commit propio— y del 591, el escaneo que el paso 2 exige.

## Resumen

`sync` es lo único que publica en el árbol y lo hace por dentro del motor, donde los guards de commit y de push no lo
ven: el de push lee el texto del comando (`engine/hooks/push.js:33`, la expresión `PUSH`), y un `spawnSync('git',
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
   aparte para que una no se lea como la otra; el cierre con `reviewer` mío, la entrada
   de inbox que borra quien lidera o quien la promueve, y «sólo `status`» en `human/` para la persona o el rol de `for:`,
   que se comprueba comparando el archivo con el del último sync campo por campo. Lo `foreign` modificado en local no se
   publica, se lista con su dueño, y no frena lo demás.
   **El reclamo viejo que suelta quien lidera no es de este caso.** El plan lo define en la sección 12
   (`docs/plans/large-teams.md:564-567`): un hito sin publicación de su dueño en 5 días laborales que toque sus tareas,
   renovados por el `seen:` del cierre del día; y lo pone en el punto 11 de la 1c (`:627`). Al construir, esa fila se
   había inventado con `started:` y 3 días; se quitó siguiendo el plan, y hasta que llegue la cierra el defecto (R27):
   soltar el reclamo de otra persona es `foreign` aunque quien lo haga lidere el alcance.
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
   hito sale del commit y se dice. Un reclamo duplicado se resuelve soltando el propio y diciendo quién lo tiene.
   **Construido, no es un conflicto de `merge-tree`.** Se integra antes de elegir, y el commit propio se arma después,
   sobre lo integrado. Por eso el reclamo duplicado llega como ruta modificada en local: `claims/<hito>.md` ya está en
   `HEAD` con el `owner` de otra persona y en disco tiene el mío. El resultado es el mismo, `lost` con su nombre (prueba
   «con el reclamo del hito publicado antes por otra persona…»). Con `atomic` es el `outcome`; en un `--now` queda en
   `left` con código `lost`.

   **Lo que ya va delante también se juzga (`ahead()`, `engine/cli/tasks-publish.js:92`).** El caso miraba sólo lo que
   este `sync` commitea. Un `git commit` a mano en el árbol sube con el mismo push, y la primera revisión lo midió: un
   commit con `people/beto/b1` y un `ghp_…` salía entero. Ahora cada commit que va delante de
   `refs/remotes/origin/<rama>` se juzga con su diff contra el padre (el primero en un merge, `--no-renames`):
   `publishable`, el escaneo y `check` cuando la ruta sigue como quedó; si cambió después en disco, es `unjudged`. Con
   una sola ruta que no pasa no se empuja ninguno, y se dice qué commit y qué ruta. Sólo se compara contra la rama del
   árbol en origin: cualquier otra ref de origin la escribe quien sea con `update-ref`, y esconder commits detrás de una
   así fue la corrección de la segunda revisión. Sin la rama en origin se juzga la historia entera, y la única exención
   es el commit raíz de `ops tasks init` cuyo contenido es exactamente su `.gitignore`.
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
- **Lo que queda abierto después de construirlo**, anotado por la tercera revisión y sin arreglar:
  - **La ref forjada sobre un remoto sin la rama.** `ahead()` da por publicado lo que alcanza
    `refs/remotes/origin/<rama>`. Mientras el remoto tenga la rama, forjarla no sirve: el `fetch` de `integrate` la
    devuelve al remoto real antes de juzgar, y sin red el resultado es `offline`. Si el remoto no la tiene —el primer
    publish sobre un remoto vacío, o la rama borrada— y además alguien escribió esa ref a mano, `--now` publica lo que
    ella escondía, porque el `fetch` de una rama que no existe no borra la ref local. Es un comando armado para
    esconderse, que nadie escribe haciendo su trabajo. Cerrarlo sería borrar o ignorar la ref cuando el `fetch` diga
    que el remoto no tiene la rama.
  - **El repositorio del árbol recreado vacío.** Si alguien recrea vacío el repositorio del árbol mientras un clon
    guarda la historia de todos, el primer `--now` juzga esa historia entera desde la raíz: lista commits ajenos, se
    niega para siempre y no dice cómo salir. Falla cerrado, que es la dirección segura, pero la salida no está escrita.
  - **`undo()` y `reset()` sin prueba.** La rama de `undo()` cuando `update-ref` falla
    (`engine/cli/tasks-publish.js:273-276`) no se puede provocar sin mover la rama entre el commit y el push, y no hay
    gancho para eso. Tampoco `reset()` con el `index.lock` tomado (`:217-223`). La cobertura las da sin ejecutar
    (líneas 222 y 274-276).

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

## Cierre

Se hizo `ops tasks sync --now` en dos archivos nuevos, separando lo que decide de lo que escribe:

- `engine/planning/publishable.js` (130 líneas), puro: `publishable(rel, { me, before, after, tree, edited })` →
  `own | exception:<fila> | foreign` (`:82`), `classify(rows, options)` (`:114`) y `ownerOfPath` (`:103`).
- `engine/cli/tasks-publish.js` (394 líneas): `publishOwn(instance, { atomic, reason, beforeCommit, beforePush })`
  (`:348`), que devuelve y no imprime, y `now(instance)` (`:386`), el CLI.

Además, `tasks-sync.js` deriva `--now` (`:378-382`), exporta lo que `tasks-publish` usa y mira todas las `pushurl`
(`:307-309`); `tree-check.js` acepta `{ only }` y devuelve `failed` por ruta (`:275-292`); `parser.js` suma `reviewer`
a `DONE_FIELDS` (`:258`); `tasks-disk.js` exporta `chainOf`; `tasks.js` exporta `GITIGNORE` y niega `init --now`; y R10
suma el tercer canal (`template/planning/rules/system/commits.md:59-61`). Las pruebas son 33: 22 en
`test/cli/tasks-publish.test.js`, sobre el banco de dos clones de `test/support/tasks-bench.js` con el CLI real, y 11
en `test/planning/publishable.test.js`, sin disco ni git.

Contra el caso:

- **Resumen, un canal que los guards no ven y que tiene que comprobarlo todo adentro**: se hizo, y con más de lo que el
  caso decía. El caso miraba sólo lo que `sync` commitea. La primera revisión halló que un commit a mano subía entero
  con el mismo push, y desde ahí `ahead()` juzga cada commit que va delante («Fix propuesto», paso 4). La cita del guard
  de push se corrigió en este cierre: `PUSH` está en `engine/hooks/push.js:33`, no en `:32`.
- **Prioridad, el punto 7 no tiene sobre qué apoyarse**: se hizo. `publishOwn` existe con `atomic` y `reason`, y hoy la
  llama sólo `now` (el único `require` de `tasks-publish` en `engine/` es `tasks-sync.js:379`). Que la llamen `claim` y
  `done` es de 592, 593, 601 y 602.
- **El borde con la 1c**: se respetó. Lo dispara sólo `--now`; no hay espera al azar, ni `urgent`, ni aviso de más de
  tres commits, ni disparos de fin de sesión.
- **Fix, en `engine/cli/tasks.js`**: se hizo distinto. Va en `tasks-publish.js`, y `publishable` en `engine/planning/`,
  al lado de lo que va a usar el guard de la fase 2. La razón no consta en la evidencia; la cuenta sí: con sus 393
  líneas, `tasks.js` (146) o `tasks-sync.js` (389) habrían pasado de 500.
- **Fix, paso 1, qué es propio**: se hizo, con dos cambios de forma. `publishable` recibe `me` (con `leads` y `roles`)
  en vez de `registry`, y `tree` (reclamos y quién tiene cada tarea, leídos de `HEAD` integrado). Además de las filas
  del caso, lo compartido con mi clave adelante es `own`, salvo crear un hito global sin liderar lo global (plan,
  sección 5, `docs/plans/large-teams.md:182`). Archivar vale como mover: `archive/<fecha>/X` vale lo que valdría
  `X`, y la copia de un original que se borra en el mismo lote vale lo que vale borrarlo. **El reclamo viejo que suelta
  quien lidera se decidió que no**: la fila se había inventado con `started:` y 3 días. El plan la define con 5 días
  laborales renovados por `seen:` y la pone en el punto 11 de la 1c (`:564-567`, `:627`), así que se quitó y queda una
  prueba de ausencia. La decisión es de esta sesión, siguiendo el plan, y no de la persona. `exception:claim` cubre
  crear, editar y borrar `claims/<hito>.md` con `owner` mío en los dos lados. «Sólo `status`» se comprueba byte a byte
  fuera de esa línea, no campo por campo: es más estricto. `inbox-promote` exige que el hito sume la tarea con el slug
  de la entrada (en `after` y no en `before`, por `P.taskFromLine`), y no la subcadena: es la corrección (4) de la
  primera revisión.
- **Fix, paso 2, las comprobaciones**: se hizo. `check` acotado con `only` y el escaneo del 591 sobre lo que se va a
  commitear, y sobre las rutas de los commits que van delante si siguen como quedaron. Lo que falla queda en `left` con
  su código (`check`, `repeated`, `secret`) y lo demás sale. El mensaje del secreto termina en «escribila con relleno
  (ghp_xxxx…); no hay marca que lo exima». Quedan afuera también, con código, cosas que el caso no nombraba:
  - `leftover`, un `.cauce-sync-*` que dejó un sync cortado;
  - `not-a-file`;
  - `unsafe-parent`, lo que cuelga de un symlink (por `parentProblem(chainOf(…))`, corrección (2) de la primera
    revisión);
  - `arrived`, lo que llegó de otra máquina y también cambió acá;
  - `raced`, lo que cambió en disco después de las comprobaciones.
- **Fix, paso 3, el commit**: se hizo. Índice temporal en `--git-path cauce-publish.index`, `update-index
  --index-info` con el contenido ya juzgado y no `add`, `write-tree` y `commit-tree` con `-S` si `commit.gpgsign`. Si
  la firma falla, nada se publica. Después, `git reset -q -- <rutas>`, con tres intentos. Lo que el caso no decía: lo
  que estaba en stage y se pierde se dice con su sha (`git cat-file -p`), y las filas que ya están como en `HEAD` (un
  sync que murió antes de alinear el índice) no hacen un commit vacío, sólo alinean.
- **Fix, paso 4, integrar y resolver**: se hizo distinto en el orden. Se integra antes de elegir, para que
  `done-reviewer`, los reclamos y los nombres se cotejen contra el árbol integrado. Ante una carrera el commit se
  deshace y se rearma, en vez de rebasarlo. Por eso el reclamo duplicado no es un conflicto de `merge-tree`: es una ruta
  modificada en local que ya está en `HEAD` con otro `owner`, con el mismo resultado, `lost` con su nombre. Los nombres
  repetidos salen por la regla `unique` del 604 dentro del `check` acotado (código `repeated`).
- **Fix, paso 5, el push**: se hizo. `push --no-verify --porcelain origin <ref>:<ref>` con el tope del 590. Con `(fetch
  first)` o `(non-fast-forward)` deshace y reintegra, hasta 3 veces; con otro rechazo, `refused`; sin respuesta,
  `offline`. El destino lo decide `integrate`, que corre `decide(…, { channel: 'sync' })` del 587 en la misma vuelta y
  bajo el mismo candado: no hay una segunda decisión antes del push. La primera revisión halló que miraba sólo la
  primera `pushurl`, y ahora mira todas (`get-url --push --all`).
  - La clave relativa se resuelve: se hizo (prueba «una clave relativa…», mutación 10).
  - El rechazo nombra URL y rama de los dos lados: se hizo (la misma prueba, mutación 11).
  - Sin rastro de push: se hizo (prueba 1, mutación 12).
  - El upstream: se decidió que no, porque nada depende de `@{u}` y el push nombra la ref.
- **`publishOwn` y sus resultados**: se hizo, con `busy` además de los cuatro, para el candado tomado.
  - `published` trae `sent` y `left`.
  - `lost` trae `to`: con `atomic` es el resultado, y en un `--now` queda en `left` con código `lost`.
  - `offline` sale cuando falla el `fetch` o el push.
  - `refused` cubre el destino, la firma, un commit que va delante y no pasa, y una ruta de `atomic` que no sale.
- **«Sale o no queda»**: se hizo. Con `atomic`, si no sale `published`, `undo()` devuelve la rama con `update-ref <ref>
  <antes> <commit>` y realinea el índice. Si eso falla, lo dice con el comando que lo arregla. Que la rama de falla no
  tenga prueba está en Tradeoffs y en «Sin probar». Sin `atomic`, el commit queda local y lo lleva el siguiente (prueba
  «sin red…», mutación 7).
- **`done-reviewer`**: se hizo. Pasa con `reviewer` mío, `owner` ajeno y `owner` igual a quien tiene el hito en el árbol
  integrado (`holders`). Corrió también en la prueba real: ana cierra la tarea de beto y el remoto queda con `publish
  ana: 1 done`. Hizo falta `reviewer` en `DONE_FIELDS`: sin eso, el valor de `owner:` se tragaba la línea siguiente.
- **Sin la clave**: se hizo. `--now` se niega con «el modo de tareas no está prendido», exit 1, e `init --now` sale con
  2 (prueba «sin la clave tasks…»). `context`, `check` (texto y `--json`), `lines --json` y `tasks sync` dan idéntico
  entre `HEAD` y el árbol, en sidecar y embebido: `diff` vacío, repetido en este cierre sobre `598-nokey3-*`.
- **Las pruebas del caso**, una por una:
  - Lo propio sale y lo ajeno se lista: se hizo (prueba 1, en los dos modos).
  - Una prueba por fila, y la ruta sin fila es `foreign`: se hizo en `publishable.test.js`, con una más para la ausencia
    del reclamo viejo.
  - La firma, buena y fallida: se hizo (prueba 2). El gpg falso lee su entrada antes de salir, como en el 590.
  - El log del `pre-push` vacío: se hizo (prueba 1). Los cuatro hooks anotan su nombre, y el log no existe después.
  - La carrera: se hizo con `beforePush`, que hace empujar a la otra máquina la primera vez.
  - El slug repetido: se hizo, y lo roto de otra persona no frena lo propio.
  - El token en `done/`: se hizo, sin el valor en la salida.
  - `atomic` sin red y sin `atomic`: se hizo (la misma prueba).
  - `lost`: se hizo.
  - `claims/` con `owner` mío y ajeno: se hizo, en las dos (`publishable.test.js` y la de cada `reason`).
  - Cada `reason`: se hizo.
  - `done/` de quien revisa: se hizo, en las dos.
  - Además, once que el caso no preveía y salieron de las revisiones: lo que llegó y cambió, lo que cambia después
    de las comprobaciones, el commit a mano con algo ajeno o un secreto, el commit a mano que falla `check` y el mismo
    cambiado después, el symlink de carpeta, las dos `pushurl`, el primer `--now` con el commit de `init`, el índice
    atrás sin commit vacío, lo que estaba en stage, `human/` con espacio en el nombre y la ref escondida.
- **Mutaciones declaradas**: las nueve del caso se hicieron, rojas sobre el código final salvo los dos comentarios del punto 12.
  - Las del caso: `own` por defecto (1), sin `-S` (2), caer a sin firma (3), sin `--no-verify` (4), sin volver al
    `fetch` (5), sin nombres (6), `atomic` sin devolver la rama (7), `owner` contra quien escribe (8a, y 8b sin mirar
    quién tiene el hito) y `claims/` sin mirar `owner` (9).
  - Las tres del paso 5: 10, 11 y 12.
  - Hasta 34, las propias del arreglo, en «Lo corrido».
- **Tradeoff, el canal que los guards no ven**: se hizo. Lo cuidan la prueba por fila y `ahead()`, y R10 lo dice.
- **Tradeoff, `--no-verify` saltea un `pre-push` de la empresa**: le toca a la guía de la fase 5, y se sumó al plan en
  el mismo cambio: la fase 5 dice ahora que `sync` empuja sin los hooks de la instancia y que un control de la empresa
  sobre el árbol va en un workflow del repositorio (`docs/plans/large-teams.md:651-654`). La sección 10 ya decía que un
  workflow del repositorio de tareas puede correr `check` (`:520-524`).
- **Tradeoff, la firma desde un proceso despegado**: le toca a la 1c, punto 9, el hook que despega `sync`, y se
  sumó ahí en el mismo cambio: medir la firma desde el proceso despegado (`:623-624`). Acá se probó sólo que una firma que falla no publica nada (prueba 2, mutación 3).
- **Tradeoff, el texto de R10**: se hizo distinto. Va en `commits.md:59-61`, después de «nombrando el remoto y la
  rama.». El caso decía «sólo por `sync`», y la primera revisión halló que dejaría de ser cierto con 592 y 593, que
  publican desde `claim` y `done`. Dice «sólo para los comandos de `ops` que publican el árbol de tareas», y que cada
  commit que sale se comprueba adentro. Baja a todas las instancias en su próximo `upgrade`, y el CHANGELOG de 0.125.0
  lo dice en la entrada del modo de tareas. El bloque de reglas pasa de 49.234 a 49.542 bytes (`wc -c` de los cinco
  archivos que se cargan, en `HEAD` y en el árbol), o sea 48,4 KB con la cuenta de `engine/automation/rules.js:88`. La
  ventana de `test/wiring/rules.test.js:235` es `48\.\d`, así que sigue en verde (punto 13).
- **Tradeoff, reintentar**: se hizo la parte de este caso, el tope (`PUSH_ATTEMPTS = 3`, `tasks-publish.js:32`). La
  espera al azar es de la 1c, punto 8.
- **Decisión 1, el formato del mensaje**: se hizo. `claim <hito>… (<persona>)` con `reason: 'claim'`, y `publish
  <persona>: 1 done, 2 notes` con `waits` y `now`, sin `(someone waits)`. Lo prueba «cada reason da su mensaje», con la
  mutación 17. La prueba real dejó `publish ana: 1 note`, `publish beto: 1 milestone` y `publish ana: 1 done`.
- **Relacionados, lo que el 590 dejó**:
  - `integrate(…, { held: true })` con el candado de `lockOf`: se hizo (`tasks-publish.js:359-367`, `:305`). `lockOf`
    se exporta con su primer uso.
  - `kept` por `code` y no por `why`: se hizo distinto. Cualquier ruta de `kept` queda afuera como `arrived`, sin mirar
    el código. No se lee `why` en ningún lado: es la dirección segura, y la salida dice lo mismo para todos los códigos.
  - `leftovers`: se hizo. Ningún `.cauce-sync-*` se publica (`leftover`). Los de `scratch/` ni siquiera se listan, por
    el `.gitignore`.
  - `offline`: se tradujo al `offline` propio.
- **Relacionados, los casos 592, 593, 601 y 602**:
  - 592 pide `lost`/`offline`, «sale o no queda», `reason: 'claim'` y las filas de `claims/`: están.
  - 602 pide editar `machine` con `--here`: `exception:claim` pide `owner` mío en `before` y en `after`.
  - 593 pide `reason: 'waits'` sin `atomic`: está, con el mensaje de `now`.
  - 601 pide `done-reviewer`: está.
  - Ninguno la llama todavía: eso es de ellos.
- **Relacionados, 600**: no aplica, no llama a `publishOwn`. **604**: el freno del nombre repetido para quien todavía
  no publicó es `repeated`. **566, 567, 568 y 571**: `publishable` lee `tree.me` de la vista (`V.of`), y la persona sale
  de la identidad que esos casos fijaron.

Lo corrido (scratchpad de la sesión, archivos `598-*` y `598-review/`):

- **La línea de base**, `598-before.txt`, con el motor de `HEAD` `839e1eea` sobre el banco de la reproducción:

```
remoto antes: [ 'seed', 'tasks: init' ]
$ ops tasks sync --now
exit 2
tasks: bandera desconocida --now. No acepta banderas.
remoto después: [ 'seed', 'tasks: init' ]
hooks.log: (no existe)
```

- **La prueba real**, sin npm y con el motor enlazado en `node_modules`. Son dos máquinas, sidecar y embebido, con el
  CLI por `tools/ops.js`. Se repitió sobre el código final: los `598-real3-*` son de las 22:34, y el último cambio al
  código, de las 22:33:11. Con `HEAD`, los tres `--now` dan «bandera desconocida --now», exit 2, y el remoto no tiene la
  rama («argumento ambiguo 'tasks'»). Con el árbol, en sidecar (`598-real3-tree-sidecar.txt`, recortado con `…`):

```
$ ops tasks sync --now …/m1/acme-ops
✓ publicado en el árbol de tareas: ff3dc744, 1 ruta(s)
  ! quedaron sin publicar:
    people/beto/intruso.md (es de beto: no se publica desde esta máquina)
exit 0
…
nota de ana visible en m2: nota de ana
$ ops tasks sync --now …/m2/acme-ops
✓ publicado en el árbol de tareas: 2636931e, 1 ruta(s)
…
$ ops tasks sync --now …/m1/acme-ops
✓ publicado en el árbol de tareas: 1b743b01, 1 ruta(s)
== el remoto ==
publish ana: 1 done
publish beto: 1 milestone
publish ana: 1 note
tasks: init
status m1: ?? people/beto/intruso.md
push-log m1: no existe
```

  Embebido da lo mismo salvo los hashes. El primer push, sin `origin/tasks`, sube el commit de `init` por su excepción.
- **Sin la clave**, `598-nokey3-*`: `diff` vacío entre `HEAD` y el árbol en los dos modos, repetido en este cierre.
- **El rojo, por versión**:
  - v1 contra `HEAD` (`598-red-head.txt`): `publishable.test.js` con «Cannot find module», las 11 de
    `tasks-publish.test.js` de entonces en rojo, y la regex nueva de `tasks-sync.test.js` también.
  - v2 contra v1 (`598-red-review.txt`): caen 9 de 32 —el commit a mano, el commit a mano con `check`, el symlink, las
    `pushurl`, el índice atrás, lo de stage, `human/`, `promote` y archivar— y la de ausencia del reclamo viejo.
  - La final contra v2 (`598-red-review2.txt`, 22:33): cae la de la ref escondida.
  - Cuatro sólo se vieron rojas con su mutación, porque protegen lo nuevo: 14 y 16 sobre la v1, y 23 y 25 sobre la v2.
- **Las mutaciones**, cada una en su copia de `ops copy`, en verde antes. La final es `598-mutations-review2.txt`,
  22:34, sobre el código final: base 63 de 63, y 34 de 34 en rojo. Resumido en columnas; el archivo nombra además la
  prueba que cae en cada una:

```
1 own por defecto: ROJA            13 lost sin detectar: ROJA            24 sin mirar el padre: ROJA
2 sin -S: ROJA                     14 publica lo que llegó y cambió: ROJA 25 check sin errores: ROJA
3 cae a sin firma: ROJA            15 sin el check acotado: ROJA         26 promote sin mirar before: ROJA
4 sin --no-verify: ROJA            16 sin el re-read: ROJA               26b promote por subcadena: ROJA
5 sin volver al fetch: ROJA        17 reason claim con publish: ROJA     27 archivar sin mover: ROJA
6 sin nombres repetidos: ROJA      18 sin reset del índice: ROJA         28 pushurl sin --all: ROJA
7 atomic sin devolver: ROJA        19 sin juzgar commits locales: ROJA   29 sin filas iguales: ROJA
8a owner contra quien escribe: ROJA 20 commits locales sin escaneo: ROJA 30 sin avisar lo staged: ROJA
8b sin mirar quién tiene: ROJA     21 commits locales sin check: ROJA    31 human sin buscar el nombre: ROJA
9 claim sin mirar owner: ROJA      22 sin unjudged: ROJA                 32 contra cualquier ref de origin: ROJA
10 clave sin resolver: ROJA        23 sin la excepción de init: ROJA
11 mensaje sin la URL: ROJA
12 escribe el rastro: ROJA
```

  Durante la construcción sobrevivieron dos. La 16, la primera vez: se sumó `beforeCommit` y su prueba. La 22, la
  primera vez: se sumó el caso de un hito roto commiteado y otra vez roto en disco.
- **Las sondas del revisor** sobre la final (`598-review-probes-after.txt` y `598-review-probe2-after.txt`):
  - El commit a mano sale con exit 1, y el remoto queda con `b1` en `base` y sin el secreto.
  - Con el symlink, el remoto queda con `a1` en `base`.
  - Un sync que murió a mitad de camino no deja un commit vacío, y el status queda limpio.
  - `roto.md` queda fuera por `check`.
  - Los dos `promote` laxos dan `foreign`.
  - `forged`, `forged2`, `fakeroot`, `fakeroot2`, `.gitignore`, rename y borrado ajenos se niegan nombrando commit y
    ruta.
  - Las carpetas symlink de `teams/` y `global/` salen como «no es un archivo», y archivar el hito de beto deja la copia
    y el original fuera, como ajenos.
- **`npm run ci`** de este cierre, en el punto 13.

Lo que el enunciado no preveía:

- **Tres vueltas de código**, con el mismo revisor reanudado:
  - **Primera (v1), «no aprobar».** Halló cuatro cosas que impedían entregar.
    - `--now` empujaba commits locales sin juzgar, así que el «lo comprueba adentro» de R10 era falso: de ahí `ahead()`.
    - Una carpeta symlink sacaba afuera lo de fuera del árbol, porque `lstat` miraba sólo el último tramo.
    - El código `check` no tenía prueba: una mutación sobrevivía.
    - `inbox-promote` comparaba por subcadena.
    Juzgó además las decisiones: el reclamo duplicado como ruta modificada y `lost` sólo con `atomic`, bien; sin una
    segunda decisión de destino, aceptable, pero miraba sólo la primera `pushurl` (comprobado con git 2.53: `git push
    origin` empuja a todas). El reclamo viejo inventado cambiaba el producto sin decisión. Lo de los hitos globales
    salía del plan y se colaba por el archivado. Y R10 «sólo por `ops tasks sync`» dejaría de ser cierto. Los opinables,
    que se arreglaron: el commit vacío tras un sync muerto, `undo()` sin mirar `update-ref`, `commit()` que pisaba lo de
    stage y `human/` ilegible fuera de `only`.
  - **Segunda (v2), «aprobar con una corrección».** Los cuatro bloqueos estaban cerrados. La exención del commit raíz
    no cuela nada; merge, rename y borrado ajenos se niegan; `chainOf` sirve en cualquier nivel. La corrección: una ref
    `refs/remotes/origin/*` que no es la del árbol escondía commits del juicio (`git update-ref
    refs/remotes/origin/escondido HEAD` daba «✓ publicado» con `b1: forjado`).
  - **Tercera (final), «aprobar».** La ref escondida está cerrada, y la rama forjada no sirve mientras el remoto tenga
    la rama. Lo que deja abierto está en Tradeoffs: la ref forjada sobre un remoto sin la rama, y el repositorio
    recreado vacío.
- **El incidente de npm.** En el primer intento de prueba real el constructor corrió `ops init --install --runner
  claude`. Hizo `npm install` y bajó una vez `@ingeniomaps/cauce` del registro público («added 1 package»), en un banco
  bajo `/var/tmp` con `HOME` adentro del banco, sin tocar el home real. Se borró ese banco y la prueba se rehízo sin
  npm, con el motor enlazado y el CLI por `tools/ops.js`. Ni el código ni las pruebas tocan la red. Se le contó a la
  persona en el momento. La consecuencia: la prueba real no instaló hooks de runner (en «Sin probar»).
- **`reviewer` en `DONE_FIELDS`.** Sin eso, `owner:` se tragaba la línea siguiente y `done-reviewer` no podía leer
  ninguno de los dos.
- **Lo que no se exige**: ser miembro del equipo para publicar en `teams/<t>/`. Se decidió así al construir y no está
  en el caso. Lo que decide es la clave adelante del nombre.

Anotado sin arreglar, que no impide entregar: lo de Tradeoffs («Lo que queda abierto después de construirlo»). La
primera revisión también halló que `people/ana/Scratch/x.md` y `people/ana/notes/scratch/x.md` salen `own`, coherente
con el `.gitignore`, y que con dos líneas `owner:` `doneField` toma la primera.

**Sin probar:** lo que sigue.

- La rama de `undo()` cuando `update-ref` falla, y `reset()` con el `index.lock` tomado. La cobertura de
  `tasks-publish.js` (94,67 / 83,82 / 93,75) deja además sin ejecutar `busy` (`:362-364`), una ruta de `atomic` que no
  sale (`:320-322`), la falta de identidad (`:355-357`) y el `update-ref` de `commit()` que falla (`:257-258`).
- Red real y credenciales: todo el transporte corrió contra remotos bare locales.
- Ninguna sesión con modelo, y la prueba real no instaló hooks de runner: se probó el CLI, no una sesión. Codex,
  Gemini y Antigravity no aplican: es un comando del CLI.
- El freno a un subagente que corra `ops tasks sync` (fase 2, punto 14), y la fila de `ops offboard`, cuyo comando no
  existe.
- La firma desde un proceso despegado (Tradeoff 3, pendiente en la 1c).
- `DONE_FIELDS` con `reviewer` fuera del modo de tareas: un `reviewer:` en una entrada del `done/` de ops ahora corta
  el campo anterior. Ninguna salida medida cambió, pero no consta un banco con una entrada así.

### Lista de cierre

1. hecho: la línea de base es `598-before.txt` y `598-real3-head-*`, con el motor de `HEAD` `839e1eea`: «bandera
   desconocida --now», exit 2, el remoto sin moverse. Las pruebas de la v1 corrieron contra `HEAD` antes de construir y
   cayeron (`598-red-head.txt`).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo por versión —v1 contra `HEAD`, v2 contra v1 (9 más la ausencia), final contra v2 (la ref
   escondida)—, y cuatro vistas rojas sólo por su mutación (14, 16, 23 y 25). El verde es el punto 13.
4. hecho: las nueve mutaciones del caso y las propias, 34 de 34 rojas sobre el código final salvo los dos comentarios
   del punto 12, en copias de `ops copy`
   en verde antes (`598-mutations-review2.txt`, 22:34). De las dos que sobrevivieron, la 16 sumó `beforeCommit` y su
   prueba, y la 22 sumó su caso.
5. hecho: lo que se quita o reemplaza.
   - El reclamo viejo inventado se quitó, con aserción de ausencia vista en rojo contra la v1 (`598-red-review.txt`).
   - El rechazo de destino de `integrate` cambió de texto. Antes y después están lado a lado: el de antes, en el rojo de
     `598-red-head.txt`; el de ahora, en la regex de `tasks-sync.test.js:92-93`.
   - `get-url --push` pasó a `--all`: lo cuida la mutación 28.
   - El aviso de secreto de `check` suma «(ghp_xxxx…)», sólo en modo de tareas. Sin la clave, la salida es idéntica.
   - `human/` atribuye el nombre buscándolo entre los archivos: mutación 31.
   - `reviewer` en `DONE_FIELDS`: sin la clave, las salidas son idénticas, y lo que no se midió está en «Sin probar».
6. hecho: un banco de dos máquinas con git y el CLI reales, sin dobles, repetido después del último cambio al código.
   Lo viejo se fue: con `HEAD`, «bandera desconocida» y un remoto sin la rama; con el árbol, los cuatro commits.
7. no aplica: no depende de un modelo ni de un runner. La red real es un sistema externo y no se corrió: está en «Sin
   probar», junto con la sesión con hooks de runner que el incidente de npm dejó afuera.
8. hecho: lo que corrió y lo que no.
   - Corrieron sidecar y embebido; con la clave y sin ella; firma buena y fallida; carrera; sin red con y sin `atomic`;
     `lost`; commits a mano; symlinks; dos `pushurl`; el primer `--now`; stage; e índice atrás.
   - No corrieron `busy`, la falla de `undo()` y de `reset()`, la red real, las credenciales, ni una sesión con
     modelo.
9. hecho: dos de cada cosa.
   - Dos máquinas, y dos personas que publican y se leen.
   - Dos modos y dos motores, `HEAD` y el árbol.
   - Dos `pushurl`, y tres `reason`.
   - Dos intentos de push en la carrera.
10. hecho: los dependientes.
    - `validate.js:287` llama a `TC.check` sin `only` y su salida no cambia salvo el sufijo del aviso de secreto, en
      modo de tareas.
    - `tasks-sync.js` exporta lo que usa `tasks-publish`, y `dead-code` da cero exports sin uso.
    - `ops.js:185`, la línea de uso; `args.js`, `--now`; `tasks.js`, `GITIGNORE`.
    - `coverage-baseline.json`, los pisos de los dos archivos nuevos; `english-words.txt`, cuatro palabras;
      `tasks-bench.js`, `people`.
    - `rules.test.js:235`, la ventana del peso, que sigue en verde con 48,4 KB.
    - El CHANGELOG de 0.125.0.
    - 592, 593, 601 y 602, en «Relacionados» de este cierre.
11. hecho: tres revisiones independientes de un revisor que no construyó, reanudado en cada vuelta. La primera no
    aprobó, la segunda aprobó con una corrección y la tercera, sobre el código de las 22:33:11 (sus sondas son de las 22:38),
    aprobó. Después de ella cambiaron sólo dos comentarios (22:51:05, punto 12), que no vio ninguna revisión; el contraste
    del cierre comprobó que el diff es sólo esos dos comentarios. Lo que dejó abierto es un comando armado para esconderse y un borde que falla cerrado: se
    anotan en Tradeoffs.
12. hecho: la pasada se rehízo en este cierre, uno por uno, sobre los comentarios que agrega el diff. Dos se corrigieron
    después, sólo comentarios: `engine/planning/publishable.js:110` decía que `classify` clasifica «en dos pasadas» y
    hace tres (`:118`, `:120`, `:121-126`); y `tasks-publish.js:280` explicaba `--no-verify` sólo por el `hooksPath`
    compartido de sidecar, y ahora dice que los hooks de la instancia son para su código y nombra los dos modos. El
    resto, ciertos y en su lugar:
    - `publishable.js:3-10`, `:15`, `:20`, `:28`, `:35`, `:42`, `:56`, `:60`, `:67`, `:81`, `:87` y `:102`.
    - `tasks-publish.js:3-15`, `:30-31`, `:40`, `:64-65`, `:84-85`, `:89-91`, `:123-124`, `:144`, `:146`, `:165`,
      `:183`, `:204`, `:225-226`, `:247`, `:260`, `:269-270`, `:280-281`, `:311`, `:345-347` y `:385`.
    - `tasks-sync.js:5-6` y `:307`; `tree-check.js:127-128`, `:270` y `:275-276`.
    - En las pruebas: `tasks-bench.js:26`; `publishable.test.js:3`, `:67-68` y `:125`; y `tasks-publish.test.js:3-5`,
      `:31`, `:44`, `:70`, `:74`, `:108`, `:302`, `:344`, `:356` y `:397`.
    - Opinables, sin cambio:
      - `tasks-publish.js:216` da como razón de reintentar un `git add` de otra sesión con el índice tomado, y eso no se
        midió (está en «Sin probar»).
13. hecho: `npm run ci` repetido después de los dos comentarios del punto 12 y de las dos líneas del plan del punto
    14: rc=0, 2167 de 2167 y 167 archivos en su piso, de 22:51:34 a 22:53:21 −0500 (`598-ci-final.txt`), con los
    archivos nuevos ya stageados. La anterior del cierre (22:48:14-22:50:05, `598-ci-cierre.txt`) dio lo mismo.
14. hecho: el cierre recorre el caso entero. Los dos tradeoffs que mandaban a unidades sin decirles lo que les toca
    se sumaron al plan en el mismo cambio: en la fase 5, que `sync` empuja sin los hooks de la instancia y que un control
    de la empresa sobre el árbol va en un workflow; y en el punto 9 de la 1c, medir la firma desde el proceso
    despegado. Lo demás —Resumen, prioridad, borde,
    los cinco pasos, `publishOwn`, «sale o no queda», `done-reviewer`, «sin la clave», las pruebas, las mutaciones, R10,
    el reintento, la Decisión 1 y Relacionados— tiene su destino arriba.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía con lo que halló cada revisión, el incidente
    de npm, lo anotado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
