---
caso: 590
titulo: no hay ops tasks sync que integre el árbol de tareas sin tocar lo que se escribe en local
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 590 — Nada trae al árbol de tareas lo que publicaron los demás sin pisar lo que esta máquina está escribiendo

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la primera mitad del punto 6 de la fase 1b del plan de
equipos grandes (`docs/plans/large-teams.md`, secciones 8 y 13). Sin integrar, cada persona trabaja sobre su copia del
árbol y nadie ve los reclamos de los demás, que es justo lo que el plan existe para evitar. La segunda mitad, publicar,
es el 598, y no se puede construir sin ésta: publicar es integrar más un commit propio.

## Resumen

`ops tasks` no existe: `engine/cli/ops.js:258-299` despacha `integration`, `lines`, `claim`, `done` y el resto, y
ningún `tasks`. El plan pide que integrar —traer lo de los demás— corra cuantas veces haga falta, en un worktree donde
otras sesiones de la misma máquina escriben a la vez, así que no puede usar `pull --rebase --autostash` ni ningún
comando que reescriba el árbol (R26). Este caso es `ops tasks sync` **sin publicar**: el candado por worktree, la
comprobación del remoto, el `fetch` del árbol y del `main` de ops, el rebase por plumbing de los commits locales que
hayan quedado sin empujar, y la actualización de las rutas que llegaron sin pisar las que esta máquina modificó.

**Partido del punto 6 (R17).** El punto enumera nueve resultados que se miran por separado; en un caso pasaba las dos
barras. La costura es la que el propio plan dibuja en la sección 8: «Integrar no commitea y corre cuantas veces haga
falta. Publicar sí es un commit». Integrar se entrega solo y sirve solo —`ops` puede listar lo de los demás sin que
nadie haya publicado nada todavía—; publicar no se entrega sin integrar, porque empujar sin haber traído lo del remoto
lo rechaza git. Tachar uno no deja al otro sin sentido, que es la prueba de R17. Este caso tiene cinco condiciones
(candado y topes, remoto, integrar sin tocar los archivos, actualizar lo que llegó, `fetch` de ops), en el umbral, y el
598 otras cinco.

**El borde con la 1c.** Acá se construye qué hace integrar, no cuándo corre: ni el fin de sesión, ni el fin de turno,
ni que `ops` integre antes de listar, ni la frecuencia de `autobuild` (puntos 8 y 9). Lo que este caso entrega se
invoca a mano.

## Reproducción

El banco base, con git 2.53.0 y sin heredar la configuración de quien lo corre:

```bash
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=a GIT_AUTHOR_EMAIL=a@x \
  GIT_COMMITTER_NAME=a GIT_COMMITTER_EMAIL=a@x
B=$(mktemp -d /var/tmp/cauce-590-XXXX)
git init -q --bare -b main "$B/remote.git"
git init -q -b main "$B/ops" && git -C "$B/ops" commit -q --allow-empty -m init
git -C "$B/ops" remote add origin "$B/remote.git" && git -C "$B/ops" push -q origin main
git -C "$B/ops" worktree add -q --orphan -b tasks "$B/A"          # el árbol de ana
mkdir -p "$B/A/people/ana" "$B/A/people/beto"; echo base > "$B/A/people/ana/a1"; echo base > "$B/A/people/beto/b1"
git -C "$B/A" add people && git -C "$B/A" commit -qm seed && git -C "$B/A" push -q -u origin tasks
git clone -q "$B/remote.git" "$B/o2" && git -C "$B/o2" worktree add -q "$B/O" tasks   # la máquina de beto
echo B1 > "$B/O/people/beto/b1" && git -C "$B/O" commit -qam b && git -C "$B/O" push -q origin tasks
git -C "$B/A" fetch -q origin tasks
```

Sobre ese banco, cada medición de abajo es una o dos líneas: un `commit-tree` con `GIT_INDEX_FILE` apuntando a un índice
temporal, un `merge-tree --write-tree --merge-base=<padre> origin/tasks <commit>`, un `update-ref` con y sin el valor
viejo, un `git status --porcelain` después de moverla. Los hooks se cuentan con `core.hooksPath` apuntando a una carpeta
cuyos hooks escriben su nombre en un log.

Y desde el motor de hoy:

```
$ node engine/cli/ops.js tasks sync planning
(el despacho de ops.js no tiene la rama: cae en el uso)
```

## Síntoma

Lo que mide cada pieza del plan, con la salida real:

**1. `merge-tree --write-tree` integra sin tocar el árbol** — verificado. Dos commits locales (dos syncs sin red)
rebasados sobre lo que publicó otra persona, uno por uno, con `--merge-base=<padre>` (forma de cherry-pick):

```
== rebase de 2 commits por merge-tree
  d49db51f…: merge-tree exit 0
  6c6951bc…: merge-tree exit 0
status igual tras merge-tree
```

Y el `man` local lo documenta en el nombre mismo: «git-merge-tree - Perform merge without touching index or working
tree … does not read from or write to either the working tree or index» (`git-merge-tree(1)`, 2.53.0). Con la misma
ruta cambiada en los dos lados sale `exit 1` y la ruta en la lista de conflictos, que es lo que el paso 6 necesita leer:

```
exit 1
56e6dc68…
teams/p/h

Auto-fusionando teams/p/h
CONFLICTO (contenido): Conflicto de fusión en teams/p/h
```

**2. `update-ref` con el valor viejo es un compare-and-swap** — verificado: si otra corrida movió la rama entre la
lectura y la escritura, falla y no pisa.

```
fatal: update_ref falló para ref 'refs/heads/tasks': cannot lock ref 'refs/heads/tasks': is at d70e2dca… but expected 0ff2d6ba…
CAS con viejo equivocado: exit 128
CAS correcto: exit 0
```

**3. Mover la referencia deja el índice real atrás, y `git status` muestra al revés lo que llegó** — verificado, y es
el hallazgo que el plan no preveía en su forma. Recién movida la rama, lo que publicó otra persona sale como un cambio
local que lo revierte, y lo propio recién publicado sale como borrado:

```
status tras mover la ref (índice viejo):
MM people/ana/notes/m1.md
D  people/ana/notes/m2.md
D  people/ana/notes/m3.md
M  people/beto/notes/m1.md
?? people/ana/notes/m2.md
```

**4. `read-tree -m -u <viejo> <nuevo>`, la forma obvia de alinear índice y archivos juntos, no sirve** — verificado:
es todo o nada. Basta una ruta modificada en local para que no actualice ninguna, y un archivo nuevo sin seguimiento lo
frena igual.

```
error: Entry 'people/ana/notes/m1.md' not uptodate. Cannot merge.
read-tree exit 128
error: Untracked working tree file 'people/ana/notes/m2.md' would be removed by merge.
read-tree con sucio: exit 128
```

**5. La alineación por ruta sí cierra la reproducción** — verificado en un banco limpio: por cada ruta que cambió entre
el árbol del último sync y el nuevo, el índice va siempre al nuevo, y el archivo sólo si en disco sigue igual que en el
último sync.

```
tras mover la ref:
MM p/b1
M  p/b2
p/b1 local, sólo índice
p/b2 actualizada
final:
 M p/b1
local-b1
inc
```

Un borrado que llega necesita su forma propia: `git rm` sin `--cached` se niega con el índice atrás («el siguiente
archivo tiene cambios en stage en el índice») y deja `A  people/beto/b2`; con `rm --cached` y el archivo borrado aparte,
el status queda limpio.

**6. El `fetch` de ops no toca el checkout de la persona** — verificado: `HEAD` igual, el mismo `status`, y la
distancia se lee sin moverse (`atrás: 2` con `rev-list --count main..origin/main`). En sidecar, el worktree de tareas y
el checkout de ops comparten `.git` (`--git-common-dir` da el mismo), así que un solo `fetch` trae las dos ramas; en
embebido son dos repositorios y son dos `fetch`.

**7. El candado de máquina se reusa con otro archivo, y su tope no** — verificado con `holdMachine(700, <archivo>)`: con
el pid de un proceso vivo adentro espera y a los 751 ms tira un bloqueo con el texto de verify («otro verify corre en
esta máquina … volvé a commitear»); con un pid muerto lo toma. La parte de adquirir sirve tal cual; la salida por tope
habla de otra cosa. `git rev-parse --git-path cauce-sync.lock` da una ruta por worktree sin calcular nada:
`…/ops/.git/worktrees/A/cauce-sync.lock` desde el worktree, `.git/cauce-sync.lock` desde el checkout.

**8. Un transporte colgado se corta con el tope** — verificado: un `fetch` contra un `GIT_SSH_COMMAND` que duerme 30 s,
con `GIT_TERMINAL_PROMPT=0` y `timeout 3`, sale `exit 124 en 3 s`. `GIT_TERMINAL_PROMPT` está documentado en `git(1)`
2.53.0: «If this Boolean environment variable is set to false, git will not prompt on the terminal (e.g., when asking
for HTTP authentication)». Que el prompt de credenciales HTTP no aparezca no se midió: pide un remoto HTTP con
autenticación, y acá no hay red.

## Causa raíz

No hay código: `engine/cli/ops.js:258-299` no tiene `tasks`, y ninguna parte del motor lee la rama del árbol. Lo más
cercano es `engine/cli/lines-join.js:53`, que ya usa `merge-tree --write-tree --name-only` para saber qué pasaría al
fusionar una línea, sin aplicar nada.

## Fix propuesto

`engine/cli/tasks.js` con `ops tasks sync <ops-root>`, y lo que decide aparte de lo que escribe (R23): una función pura
que recibe los tres árboles —el del último sync, el nuevo y los hashes de lo que hay en disco— y devuelve por ruta
`update | index-only | remove | keep-local`, y una que la aplica. En orden:

1. **Candado** en `git rev-parse --git-path cauce-sync.lock` del worktree: por worktree sin inventar una clave, y en
   embebido también sirve. Se adquiere y se suelta con `holdMachine` de `engine/hooks/machine-lock.js:35`, parametrizando
   el mensaje del tope o separando la adquisición de la salida (`:52-56`). Tomado, espera hasta un tope y sale
   diciendo qué pid lo tiene, con exit distinto de 0 y sin tocar nada.
2. **El remoto**: la URL de `origin` del worktree y su rama contra la clave `tasks` leída de `HEAD` del checkout de ops
   (`git show HEAD:ops.config.json`), por la función de destino del 587 con `channel: 'sync'`. Si no coinciden, se niega
   antes del primer `fetch`. **Y si el `tasks` del archivo en disco difiere del de `HEAD`, se niega diciendo los dos**,
   con un mensaje que diga que falta el commit y no que el remoto no coincide. Leerla de `HEAD` lo decidió el 586
   (decisión 1, 2026-11-27); se construye acá porque la función del 587 es pura y no lee disco, así que el contraste
   disco contra `HEAD` sólo se puede probar en `sync`. **Y si el árbol trae `MOVED.md` en su raíz** (el aviso de rama
   movida, con `to:` adentro; ver «Decisiones»), se niega nombrando el `to:`, antes de integrar nada.
3. **`fetch`** del árbol y del `main` de ops (uno solo en sidecar, dos en embebido), con `GIT_TERMINAL_PROMPT=0` y un
   tope por comando de red. Avisa si el `main` local de ops está atrás de `origin/main` y cuántos commits.
4. **Integrar**: si `HEAD` está contenido en `origin/tasks`, el nuevo es `origin/tasks`; si hay commits locales sin
   empujar (de un `--now` sin red, 598), se rebasan uno por uno con `merge-tree --write-tree --merge-base` y
   `commit-tree`. Una ruta en conflicto se queda con la versión del remoto en el commit y con la local en disco, que
   pasa a ser un cambio pendiente y se dice (sección 7, «la misma persona … desde dos máquinas»). La rama se mueve con
   `update-ref <ref> <nuevo> <viejo>`: si otra corrida la movió, se vuelve a empezar desde el `fetch`.
5. **Actualizar lo que llegó**, ajeno y propio, con la alineación por ruta de la medición 5: el índice siempre al nuevo;
   el archivo sólo si en disco es igual al del último sync; un borrado con `rm --cached` y el archivo aparte; una ruta
   modificada en local queda como cambio local y se lista.

**Lo que la construcción sumó entre el paso 4 y el 5**: un árbol publicado que trae rutas que no se pueden escribir
—vacías, absolutas, con `.` o `..`, o dentro de un `.git` sin importar mayúsculas— o symlinks que salen del árbol
(Decisión 3) se niega entero, antes del `update-ref` y sin nada en stage, nombrando cada ruta. Un árbol así se arma con
`mktree` y el remoto lo acepta (la prueba lo empuja a un bare local); sin la negativa, la primera versión escribía a
través de un symlink publicado y dejaba esas rutas `D ` en stage (revisión 1, P5 y P8). Y lo que no se puede dejar
como llegó —un padre que es symlink o archivo, una carpeta en su lugar, un error de escritura, otra sesión que la tocó
en ese instante— vuelve en `kept` con un código (`modified`, `deleted-remotely`, `conflict`, `raced`, `unsafe-parent`,
`dir-in-the-way`, `write-failed`) y el porqué, y el resto llega.

**Sin la clave `tasks`**, `ops tasks sync` se niega diciendo que el modo no está prendido, y ningún otro comando cambia
de salida: no lo llama nadie todavía (la 1c lo engancha). La comparación va en la prueba: `ops context`, `ops check` y
`ops lines status` sobre el banco `suelto`, antes y después del cambio, idénticos.

**Las pruebas**, en un banco con remoto bare y dos clones:

- lo de otra persona llega al disco y al índice, y `git status` del árbol queda vacío;
- una ruta modificada en local que también llegó queda ` M`, con el contenido local, y se nombra en la salida;
- dos commits locales sin empujar se rebasan y el árbol de archivos no cambia durante la integración (hash de cada
  archivo antes y después, salvo las rutas que llegaron);
- con la URL del worktree distinta de la clave, sale con error y `refs/remotes/origin/tasks` no se movió;
- con el `tasks` de `ops.config.json` en disco distinto del de `HEAD`, sale con error nombrando los dos valores y que
  falta el commit, sin `fetch`;
- con `MOVED.md` en la raíz del árbol, sale con error nombrando su `to:` y la rama no se movió;
- con el candado de un pid vivo, sale por tope sin haber hecho `fetch`; con uno muerto, lo toma;
- un `fetch` colgado (doble de transporte en `GIT_SSH_COMMAND`, de `test/support/fakes.js` con su porqué) se corta por
  el tope y suelta el candado.

**Mutaciones declaradas** (R29):

- escribir el archivo sin mirar si está modificado (borrar la comparación con el último sync) pone roja la prueba de la
  ruta modificada en local;
- no alinear el índice (sacar el paso del índice para las rutas `keep-local` e `index-only`) pone roja la de `git
  status` vacío;
- `update-ref` sin el valor viejo pone roja una prueba que mueve la rama entre el `fetch` y la escritura;
- leer la clave del archivo en disco en vez de `HEAD` pone roja la prueba de disco distinto de `HEAD`;
- sacar la comprobación de `MOVED.md` pone roja la prueba de la rama movida;
- no soltar el candado en la salida por tope pone roja la de un segundo `sync` seguido.

## Tradeoffs

- **El paso 5 escribe en el árbol.** Es lo que R26 prohíbe a una puerta, y acá no es una puerta: es traer lo que otro
  publicó, y sin escribirlo el árbol no sirve. Lo que queda es una carrera chica: entre el `hash-object` de una ruta y
  su `checkout`, otra sesión de la misma máquina puede escribir esa misma ruta y perder lo escrito. El candado no la
  cubre, porque los agentes escriben sin tomarlo. Pasa sólo con una ruta propia que llegó de otra máquina de la misma
  persona en el mismo instante; se comprueba volviendo a leer el hash después de escribir y diciéndolo si cambió.
- **Lo modificado en local se queda atrás a propósito**, y eso lo vuelve un conflicto que resuelve la persona a mano.
  Si se acumula, `ops` lo tiene que mostrar (1c, `ops context`); acá sólo se lista en la salida de `sync`.
- **Un `sync` sin red** sale por el tope de cada comando, no por el total: con el tope de red en N segundos, el peor caso
  son dos `fetch` en embebido. Los números del tope no los fija el plan; se proponen 60 s de espera del candado y 120 s
  por comando de red, y se ajustan en el piloto como los demás intervalos (sección 14, abiertas).
- **Un worktree de tareas con otra rama sacada** (alguien hizo `git checkout` a mano) no lo arregla `sync`: se niega,
  igual que con el remoto equivocado.

Lo que queda después de construirlo, anotado sin arreglar:

- **Un transporte colgado sigue vivo después del tope** (revisión 1, P11). `spawnSync` mata a git y no a sus hijos, así
  que el `ssh` de un `fetch` que no contestó puede quedar corriendo. No retiene el candado: `sync` sale y lo suelta.
- **El que ya tenía el archivo abierto.** La carrera del primer tradeoff se cerró apartando el archivo con `rename` y
  comparándolo recién apartado: si alguien escribió antes, vuelve a su lugar con `link` y se nombra como `raced`. Lo que
  no cubre es quien lo tenía abierto desde antes y escribe después de esa comparación: su escritura va al archivo
  apartado, que se borra, y se pierde. También si escribe después del borrado: el descriptor sigue en el archivo viejo
  (medido en el cierre).
- **Un `..` después de un nombre en el destino de un symlink se niega** (`x/../y`, `./../ana`), aunque resuelto caiga
  adentro: ese nombre puede ser otro symlink, y normalizado daría por carpeta lo que no lo es. Son formas raras y tienen
  equivalente sin el `..` del medio (Decisión 3).
- **Un symlink interno entre carpetas de dos personas se acepta** (`people/beto/l → ../ana`): no sale del árbol. `sync`
  no escribe a través de él —un padre symlink es `unsafe-parent`—, y el guard de límites del 570 juzga por dónde cae la
  escritura, no por cómo está escrita, así que un agente de beto que escriba en `people/beto/l/x` frena (ver el cierre).
  Lo que el guard no lee —un script, un programa— no lo frena nadie, como cualquier otra escritura en el árbol.

## Decisiones

1. **Decidido el 2026-11-27: `sync` lee la clave `tasks` de `HEAD` y se niega si difiere de la del disco** (es la
   decisión 1 del 586, que se construye en el paso 2 de este caso).
2. **Decidido el 2026-11-27: el aviso de rama movida (sección 12) es `MOVED.md` en la raíz del árbol, con `to:` adentro
   (R28), y `sync` se niega si existe, desde el primer día.** El paso 1 del plan pide negarse si la rama lo trae, pero
   `ops tasks move` es de la fase 4 y el archivo no estaba nombrado: si el nombre se fijara recién en la fase 4, las
   máquinas con un motor de antes integrarían de una rama movida sin enterarse, que es lo que el plan quiere evitar.
   Cuesta una comprobación.
3. **Decidido el 2026-11-27: `sync` niega un árbol publicado con symlinks que apuntan afuera del árbol o a un `.git`, y
   en su destino un `..` vale sólo como prefijo.** Salió de la segunda revisión (P5a): un symlink publicado hacia afuera
   llegaba al disco, y lo que lo siguiera —una sesión, un agente— leería o escribiría fuera del árbol. La tercera halló
   que comparar el destino normalizado no alcanzaba: dos symlinks encadenados (`people/a → ..` y `people/l →
   a/../../x`) salían dos niveles arriba y normalizados parecían adentro. Con el `..` sólo como prefijo, los ancestros
   del symlink son carpetas en un árbol de git y el prefijo se resuelve bien; lo que se pierde es la forma con `..`
   después de un nombre, que tiene equivalente (Tradeoffs).

## Contexto de descubrimiento

Escritura de los casos de la fase 1b del plan de equipos grandes, 2026-11-27, midiendo con git 2.53.0 y un remoto bare
local las piezas que el plan da por ciertas.

## Relacionados

- 598, la otra mitad del punto 6: publicar lo propio. Lo que 592, 593 y 601 le piden a «sync» —la función que publica
  y devuelve si salió, si lo ganó otro o si no hubo red; «sale o no queda» para un reclamo; la excepción de la entrada de
  `done/` con `reviewer`— está ahí, porque las tres cosas son de publicar y no de integrar. Este caso les da el
  resultado de integrar (qué llegó, qué quedó local, qué chocó) que esa función usa para decidir `lost`.
- 592, 593, 600 y 601, el punto 7, que dependen de las dos mitades.
- 591, el escaneo de secretos que publicar necesita.
- 586 (la decisión de leer la clave de `HEAD`, cuya construcción, prueba y mutación viven en el paso 2 de este caso) y
  587 (la función de destino), del punto 4: el paso 2 los usa.
- 567, la vista compuesta, que es quien lee lo que esto trae; 568 y 569, los comandos que escriben en el árbol.
- 570, el guard de límites sobre la carpeta propia: no cambia, porque `sync` no pasa por los guards.

## Cierre

Se hizo `ops tasks sync <ops-root>` en dos archivos nuevos, porque en `engine/cli/tasks.js` habría pasado de 500 líneas:

- `engine/cli/tasks-sync.js` (381 líneas): el candado, la clave, el remoto, el `fetch`, `MOVED.md`, el rebase, el
  `update-ref` y el resultado. `integrate(instance, { held, beforeWrite })` (`:292`) devuelve y no imprime; `sync`
  (`:374`) es el CLI.
- `engine/cli/tasks-disk.js` (182 líneas): lo que decide sin tocar el disco —`align` (`:15`), `invalid` (`:24`),
  `escapes` (`:29`), `parentProblem` (`:42`)— y `apply` (`:153`), lo único que escribe o borra.

Además, `acquire(waitMs, file)` en `engine/hooks/machine-lock.js:35`, separado de `holdMachine`, que sigue igual para
verify; `tasks.js` despacha `sync` (`:31`) y exporta `env` y `firstLine`; y `ops.js:185` suma la línea de uso. Las
pruebas son 27: 12 en `test/cli/tasks-sync.test.js`, 15 en `test/cli/tasks-disk.test.js`, sobre el banco compartido
`test/support/tasks-bench.js`, un remoto bare y dos máquinas bajo `/var/tmp`, con el CLI real.

Contra el caso:

- **Resumen, «`ops tasks` no existe»**: ya no era cierto al construir. Desde el 588 `ops.js` despacha `tasks init`; lo
  que faltaba era `sync`, y es lo que se hizo.
- **Resumen, sin publicar**: se hizo. `sync` no commitea nada propio ni empuja. Lo único que escribe en la historia son
  los commits locales sin empujar rehechos sobre lo publicado, que ya eran de la máquina.
- **Prioridad, la primera mitad del punto 6**: se hizo esta mitad. La otra es el 598, y lo que este caso le deja quedó
  escrito en su «Relacionados» en el mismo cambio.
- **El borde con la 1c**: se respetó. Nadie llama a `sync` salvo `ops tasks sync`: el único `require` de
  `tasks-sync` es `tasks.js:31`, y `tasks-disk` lo carga sólo `tasks-sync.js:27`.
- **Fix, paso 1, el candado**: se hizo distinto en la forma. El caso daba dos salidas, parametrizar el mensaje de
  `holdMachine` o separar la adquisición, y se separó: `acquire` devuelve `{ release }` o `{ holder }` y no frena;
  `holdMachine` lo llama y frena con el texto de siempre. El candado es `rev-parse --path-format=absolute --git-path
  cauce-sync.lock` (`tasks-sync.js:287`), uno por worktree. Tomado, sale con el pid de quien lo tiene y la ruta del
  candado, sin `fetch`.
- **Fix, paso 2, el remoto**: se hizo. `get-url` y `get-url --push` del worktree contra la clave leída de `HEAD`, por
  `decide(…, { channel: 'sync' })` del 587 (`:307-314`), con las rutas locales resueltas antes de comparar. La clave del
  disco distinta de la de `HEAD` se niega nombrando las dos en JSON canónico y diciendo que falta commitearla
  (`:57-77`). Sin `ops.config.json` en `HEAD` también se niega: lo comprobó la primera revisión (P7). `MOVED.md` se mira
  en el árbol traído, después del `fetch` y antes de integrar, y se niega nombrando su `to:` (`:215-220`).
- **Fix, paso 3, el `fetch`**: se hizo. Uno en sidecar, con el árbol y el `main` de ops juntos; dos en embebido.
  `GIT_TERMINAL_PROMPT=0` viene de `env()` (`tasks.js:23-24`) y el tope es por comando (`tasks-sync.js:41-43`). El
  `main` de ops sale de `origin/HEAD`, o de `main` o `master`; sin origin, no se trae. Y se avisa cuántos commits está
  atrás, sin mover el checkout.
- **Fix, paso 4, integrar**: se hizo, con más de lo que el caso decía. El rebase es `merge-tree --write-tree
  --merge-base=<padre>` y `commit-tree`, con `-S` si `commit.gpgsign` (`:132-168`). El conflicto es lo que nombra
  `merge-tree` más lo que tocó el commit local (`diff-tree … commit^ commit`), con sus borrados: los nombres de
  `merge-tree` pueden ser derivados (`a1~<sha>`), y con ellos solos se perdía lo local (P9). Lo que el caso no fijaba:
  un commit que queda vacío al tomar lo publicado se descarta y se dice; una firma que falla no mueve nada; merges sin
  empujar o historias sin base común se niegan; origin sin la rama es «nada que traer», exit 0. La rama se mueve con
  `update-ref <ref> <nuevo> <viejo>`, y si otra cosa la movió se vuelve al `fetch`, hasta 3 veces.
- **Fix, paso 5, actualizar lo que llegó**: se hizo distinto en la forma. El índice va al nuevo en una sola llamada,
  `update-index --index-info`, con los borrados como entradas de modo 0 en vez de `rm --cached`. Si el índice no se
  puede escribir, la rama vuelve con `update-ref` y no se toca ningún archivo. Después, los borrados de adentro hacia
  afuera y las escrituras de afuera hacia adentro, cada ruta con su `try`. La decisión por ruta es la de la medición 5:
  el archivo, sólo si en disco sigue como en el último sync (`align`).
- **Fix, lo sumado entre el paso 4 y el 5** (escrito arriba, en «Fix propuesto»): se hizo. Las rutas inválidas y los
  symlinks que salen se niegan antes del `update-ref` (`:242-252`); lo que no queda como llegó vuelve en `kept` con su
  código.
- **Sin la clave**: se hizo. `sync` se niega diciendo que falta la clave (prueba 11), y `ops context`, `ops check` y
  `ops lines`, en texto y `--json` y con sus exit codes, dan idéntico entre `HEAD` y el árbol sobre el banco `suelto`.
  El caso dice `ops lines status`, y ese subcomando no existe: el estado es `ops lines <ops-root>` (`ops.js:186`).
- **Prueba 1, lo de otra persona llega y `git status` queda vacío**: se hizo, en los dos modos (prueba 1 de
  `tasks-sync.test.js`). Suma una edición igual en las dos máquinas, que llega sólo al índice, y el aviso de ops atrás.
- **Prueba 2, la ruta modificada en local queda ` M` y nombrada**: se hizo (prueba 2). También comprueba que el índice
  tenga lo publicado.
- **Prueba 3, los commits locales se rebasan sin tocar el disco**: se hizo con tres commits en vez de dos (prueba 3). El
  tercero sólo choca y queda vacío. Se toma una foto de hash y fecha de cada archivo antes y después, y sólo cambia lo
  que llegó.
- **Prueba 4, la URL distinta de la clave**: se hizo (prueba 4). `refs/remotes/origin/tasks` no se mueve.
- **Prueba 5, la clave del disco distinta de la de `HEAD`**: se hizo (prueba 5). Nombra las dos y «falta commitearla»,
  sin `fetch`.
- **Prueba 6, `MOVED.md`**: se hizo (prueba 6). Nombra su `to:`, la rama no se mueve y `MOVED.md` no llega al disco.
- **Prueba 7, el candado vivo y el muerto**: se hizo (prueba 7). Con el vivo sale por tope sin `fetch`; con el muerto lo
  toma y lo suelta.
- **Prueba 8, el `fetch` colgado**: se hizo (prueba 8). El doble es un `ssh` de `fakeCommand`
  (`test/support/fakes.js`) que duerme, con su porqué encima. Corta en 1 s, suelta el candado, y el segundo `sync`
  llega a la red.
- **Mutación 1, escribir sin mirar el disco**: se hizo, roja (M1 y M1b).
- **Mutación 2, no alinear el índice para `keep-local` e `index-only`**: se hizo, roja (M2): la de `git status`
  vacío, la del rebase, la de la ruta modificada y la del borrado local.
- **Mutación 3, `update-ref` sin el valor viejo**: se hizo, roja (M3): la prueba que mueve la rama con `beforeWrite`.
- **Mutación 4, la clave del disco**: se hizo, roja (M4).
- **Mutación 5, sin `MOVED.md`**: se hizo, roja (M5).
- **Mutación 6, no soltar el candado**: se hizo, roja (M6): la del candado y la del `fetch` colgado, que corre un
  segundo `sync` seguido.
- **Tradeoff 1, el paso 5 escribe en el árbol y la carrera**: se hizo distinto, y queda un borde. El caso proponía
  releer después de escribir; eso se hizo, y no alcanzaba: la segunda revisión halló la ventana entre leer el disco y
  borrar el archivo, donde lo que otra sesión escribiera se perdía igual. El archivo se aparta con `rename`, se compara
  recién apartado y, si no es el del último sync, vuelve con `link`, sin pisar lo que otra sesión haya creado. Se
  escribe con `wx`, y un `EEXIST` es `raced`. Lo que queda es quien ya tenía el archivo abierto (Tradeoffs).
- **Tradeoff 2, lo modificado en local queda atrás**: se hizo la mitad que es de este caso, y la otra salió a la 1c. Se lista en la salida de `sync` y en `kept`. Mostrarlo en `ops context` cuando se acumula, y el ` D a1/x` y `?? a1`
  de abajo, se sumó a la 1c del plan, después del punto 12 (`docs/plans/large-teams.md:630-632`).
- **Tradeoff 3, un `sync` sin red**: se hizo. El tope es por comando, 60 s de candado y 120 s de red, con
  `CAUCE_SYNC_WAIT_MS` y `CAUCE_SYNC_NETWORK_MS` para las pruebas, que no apagan nada. Un `fetch` que falla rápido
  pregunta con `ls-remote` si falta la rama; uno que corta por tope no, así un remoto colgado cuesta un tope y no dos.
  Los números se ajustan en el piloto, como dice el caso.
- **Tradeoff 4, un worktree con otra rama sacada**: se hizo, y se midió en este cierre. Con `otra` sacada en el
  worktree, `sync` sale con exit 1 en los dos modos, diciendo que el árbol está en la rama `otra` y la clave dice
  `tasks`, y la rama `tasks` no se mueve. La negativa es la del 603: `V.of` da el árbol por no montado
  (`tasks-sync.js:296`).
- **Decisión 1, la clave de `HEAD`**: se hizo (paso 2, prueba 5, mutación 4).
- **Decisión 2, `MOVED.md`**: se hizo (prueba 6, mutación 5).
- **Decisión 3, los symlinks que salen y el `..` sólo como prefijo**: se hizo. Las pruebas son la del symlink hacia
  `/etc`, `../../../afuera` y `../../.git/hooks`, la de la cadena de dos y la tabla de `escapes`; las mutaciones, O2, O3
  y P1.
- **Relacionados, el 570**: «no cambia, porque `sync` no pasa por los guards». Sigue siendo así: este caso no toca
  `engine/hooks/` salvo `machine-lock.js`. Lo que el 570 ve de lo que `sync` deja entrar está en el hallazgo de abajo.

**Hallazgo: el guard de límites del 570 decide por dónde cae la escritura, no por cómo está escrita.** Así que el
symlink interno entre carpetas de dos personas no es un defecto del guard. Leído en el código:

- `beyond` (`engine/hooks/boundary.js:55-63`) recibe `lands = landing(base, raw)`. La zona del árbol frena si `lands`
  cae en el árbol y fuera de la carpeta propia (`:59`).
- `landing` (`engine/core/files.js:38-56`) recorre la ruta tramo por tramo y sigue cada symlink que existe, con
  `lstatSync` y `readlinkSync`, hasta 40 saltos. No es `realpath`, pero hace lo mismo y además resuelve un destino
  colgado, que `realpath` no puede.
- `treeZone` (`engine/hooks/input.js:396-402`) y `ownTreeFolder` (`:378-383`) comparan el árbol y la carpeta propia
  también por `landing`. Una carpeta propia que por un enlace cae en otro lado no se abre.
- Los dos guards pasan por `beyond`: el de archivos (`engine/hooks/files.js:345`) y el de comandos
  (`engine/hooks/shell.js:355` y `:379`).

Lo comprueba una sonda con el arnés de `test/hooks/tree-boundary.test.js` en `/var/tmp`, en este cierre. Monta un árbol
con `people/beto/l → ../ana` y prueba como beto: `workspace-boundary` sobre `people/beto/l/x.md` frena con «fuera de tu
carpeta», `shell-boundary` con `touch` de la misma ruta también, y `people/beto/y.md`, sin enlace, pasa. Y `sync`
tampoco escribe a través de él: un padre symlink es `unsafe-parent`, que cuida la prueba «nada se escribe a través de un
symlink», con la mutación N4. Lo que no ve ningún guard es una escritura que no tiene forma de comando, un script o un
programa; eso vale para todo el árbol, no para este enlace.

Lo corrido (scratchpad de la sesión, archivos `590-*`, y `p590/` de este cierre):

- **La línea de base y la prueba real**, `590-bench.sh`. Es un banco de dos máquinas, sidecar y embebido, con el CLI
  real. La máquina de ana tiene `a1` modificada en local, un archivo suelto y un commit local sin empujar. La otra
  publica `b1` cambiada, `b3` nueva, `b2` borrada y `a2` (desde otra máquina de ana). Con el motor de `HEAD` `65b5aa5f`
  (`590-baseline/sidecar.txt`, 20:51), `sync` no existe:

```
== ops tasks sync
ops tasks: subcomando desconocido sync; hoy está «init»
exit 2
== contenidos
people/ana/a1: local
people/ana/a2: base
people/beto/b1: base
people/beto/b3: (no está)
people/beto/b2: está
```

  Con el árbol (`590-after/sidecar.txt`, 20:51, después del último cambio al código, 20:50:27):

```
== ops tasks sync
✓ árbol de tareas integrado: 3840b8ad..14233607, 4 ruta(s) al día
  · 1 commit(s) local(es) sin empujar, rebasados sobre lo publicado
  ! llegaron y no quedaron así en disco (lo publicado está en el índice; juntalas a mano):
    people/ana/a1 (modificada en esta máquina)
  ! el main local de ops está 1 commit(s) atrás de origin/main: traelos cuando puedas (sync no toca tu checkout)
exit 0
== status del árbol después
 M people/ana/a1
?? people/ana/n-suelta
== contenidos
people/ana/a1: local
people/ana/a2: otra-maquina
people/ana/a3: commit-local
people/beto/b1: B1
people/beto/b3: nueva
people/beto/b2: borrado
== log
local-a3 (ana)
b (beto)
seed (ana)
tasks: init (ana)
== HEAD de ops: 17a8274 origin/main: 91fefb5
== checkout de ops igual: sí
== segundo sync
✓ el árbol de tareas ya estaba al día
```

  Embebido da lo mismo salvo los hashes (`590-after/embedded.txt`).
- **Sin la clave**, sobre el banco `suelto`: `590-baseline/sin-clave.txt` y `590-after/sin-clave.txt` son idénticos
  (`diff` vacío, repetido en este cierre). Cubren `context`, `check` y `lines`, en texto y `--json`, con exit 0.
- **El rojo, por versión**. Las pruebas de la v1 contra `HEAD`, 13 de 13 (`590-baseline/red-tests.txt`). Las de la v2
  contra la v1, 11 de 22, cada una por un defecto real (`590-v1/red-v1-final.txt`). Las de la v3 contra la v2, 4 de 25
  (`590-v2/red-final.txt`): Q1, el symlink afuera, la ventana y la tabla de `escapes`. Las finales contra la v3, 3 de 15
  en `tasks-disk.test.js` (`590-v3/red.txt`): la tabla con la cadena, la cadena y lo apartado. La prueba de `.git` se
  escribió después de que M10 sobreviviera, y su rojo es M10.
- **Las mutaciones**, `590-mutate.py`, cada una en su copia de `/var/tmp/cauce-590-mut-base`. Se rehicieron todas en
  este cierre sobre el código final salvo tres comentarios posteriores (punto 12), y el contraste rehízo cinco sobre
  el código actual: la base es una copia de `ops copy` del árbol actual, con los cinco archivos del
  caso iguales (`cmp`) y en verde antes, 27 de 27 (`590-mutations-cierre.out`, 21:01:10 a 21:09:42 −0500):

```
== M1-align-sin-disco                         2 roja(s)
== M1b-sin-ninguna-comparacion                5 roja(s)
== M2-sin-indice-keep-e-index-only            4 roja(s)
== M3-update-ref-sin-viejo                    1 roja(s)
== M4-clave-del-disco                         1 roja(s)
== M5-sin-moved                               1 roja(s)
== M6-no-suelta-el-candado                    3 roja(s)
== M7-choque-con-marcas                       3 roja(s)
== M8-sin-S                                   1 roja(s)
== M9-sin-releer-antes-de-escribir            2 roja(s)
== M10-sin-negar-rutas-invalidas              1 roja(s)
== M11-sin-atras                              1 roja(s)
== M12-fetch-sin-tope                         1 roja(s)
== N1-choque-solo-por-nombres-de-merge-tree   1 roja(s)
== N3-choque-siempre-keep-local               2 roja(s)
== N4-sin-mirar-los-padres-al-escribir        3 roja(s)
== N5-diskHashes-lee-a-traves-de-symlink      1 roja(s)
== N6-sin-atrapar-el-error-por-ruta           1 roja(s)
== N7-sin-ordenar-borrados-y-escrituras       1 roja(s)
== N8-carpeta-en-disco-no-es-ausente          1 roja(s)
== N9-modo-fijo                               4 roja(s)
== N10-sin-staged                             1 roja(s)
== N11-held-ignorado                          1 roja(s)
== N12-symlink-en-disco-sin-hash              1 roja(s)
== O1-sin-borrado-local                       1 roja(s)
== O2-sin-negar-symlinks-afuera               2 roja(s)
== O3-escapes-sin-git                         2 roja(s)
== O4-no-devuelve-lo-apartado                 2 roja(s)
== O5-sin-apartar                             7 roja(s)
== O6-eexist-no-es-carrera                    1 roja(s)
== P1-punto-punto-en-cualquier-lugar          2 roja(s)
== P2-sin-apartados                           1 roja(s)
== P3-apartados-sin-decirlos                  1 roja(s)
```

  Durante la construcción sobrevivieron dos. M10, la primera vez, porque no había prueba de `.git`: se escribió. N2, los
  prefijos de carpeta en el conflicto, porque lo que mutaba sobraba: se quitó (`tasks-sync.js:236-237` dice por qué).
- **Las sondas de este cierre**, en `/var/tmp`, que el entorno de pruebas borra al terminar.
  - `p590/symlink-probe.test.js`, el hallazgo de arriba: 1 de 1, rc=0, 20:59:26 −0500.
  - `p590/other-branch-probe.test.js`, el Tradeoff 4: 1 de 1, rc=0, 21:01:47 −0500, con el texto de la negativa en
    `p590/other-branch-probe.out`.
  - Un escritor con el descriptor abierto. Abre `a`, lo aparta con `rename`, borra el apartado, crea `a` con `wx` y
    escribe por el descriptor viejo: `a` queda con lo que llegó y lo escrito no está en ninguna parte.
- **`npm run ci`** en este cierre: rc=0, `tests 2134`, `pass 2134`, `fail 0`, «0 export(s) sin uso» y «165
  archivo(s) en su piso o por encima» (`590-ci-cierre-2.out`, de 21:12:51 a 21:14:33 −0500). La primera corrida de
  este cierre (`590-ci-cierre.out`, 21:10:29) dio 2133 de 2134: `language.test.js` marcó `busy` como palabra española
  porque este cierre y el 598 la usaban en la prosa. Se sacó de la prosa, sin tocar `english-words.txt`.

Lo que el enunciado no preveía:

- **Cuatro vueltas de construcción**, con el mismo revisor reanudado en cada una, y cada revisión halló algo que impedía
  entregar.
  - **Primera (v1), «aprobar con correcciones»**. P9: un rebase de archivo vuelto carpeta perdía lo local, porque
    `merge-tree --name-only` nombra `a1~<sha>`, `a1` iba a `remove` y la salida mentía. P5: `outside()` era léxico y se
    escribía a través de un symlink publicado. P3: un `EEXIST` después de mover la rama y el índice dejaba el estado
    inconsistente para siempre. Opinables, que se arreglaron igual: P4, directorio vuelto archivo que no llegaba nunca;
    P6, el modo; P8, rutas inválidas `D ` en stage; P10, lo de stage perdido sin decirlo. P11 se anotó. Comprobó sin
    pérdida el borrado remoto de una ruta modificada, la ruta nueva local que llega, archivo vuelto carpeta sin cambios,
    la carrera, el rebase de contenido, la clave de `HEAD` y `holdMachine`.
  - **Segunda (v2), una que impedía**. Q1, regresión de la v2: un commit local que borraba lo que el remoto modificó se
    descartaba, la ruta se reescribía y el borrado desaparecía. La ventana entre leer y borrar. Y P5a, el symlink
    publicado hacia afuera, que fue a la persona: Decisión 3. Q2 a Q5 sin pérdida: modificado y borrado del disco,
    rename de los dos lados, modificar y renombrar, rename contra borrado y alta contra alta.
  - **Tercera (v3), una que impedía**. `escapes` léxico se salteaba con dos symlinks encadenados. Y apartar con `rename`
    deja el contenido en `.cauce-sync-*` si el proceso muere entre `rename` y `link`: ahora se lista al arrancar. Revisó
    también la partición de las pruebas en dos archivos, 25 de 25, y rehízo tres mutaciones después de partirlas.
  - **Cuarta (final), «aprobar»**. Las cadenas se niegan o resuelven adentro, medido con symlinks reales y `realpath`;
    `a → ../..` se niega, porque el árbol puede estar en una subcarpeta; los internos legítimos pasan (`../ana/x`,
    `../../people/ana/x`, `./x`). Lo único que antes pasaba y ahora se niega es un `..` después de un nombre. Y
    `ls-files --others` sin `--exclude-standard` ve los apartados de `scratch/`.
- **`kept` con código.** La primera versión decía el porqué en prosa, y el 598 tendría que haber decidido leyendo texto.
- **`staged`.** Lo que la persona tenía en stage y el índice pierde al ir al nuevo se dice con su blob (`git cat-file -p
  <sha>`).
- **Lo apartado de un sync que murió** (`leftovers`), y que el 598 no lo publique (escrito en su «Relacionados»).
- **El gpg falso de la prueba de firma** tiene que leer su entrada antes de salir: fallaba sólo con la suite entera. Por
  qué, no se midió; el comentario de la prueba lo dice como posibilidad.
- **Partir el archivo** fue por la puerta de 500 líneas, no por diseño. La costura es la de R23: decidir en un lado,
  escribir en otro.

Anotado sin arreglar, que no impide entregar:

- P11, el transporte que sigue vivo después del tope, y el escritor con el archivo abierto: en «Tradeoffs».
- Un archivo vuelto carpeta con el archivo modificado en local (P3/P9) deja ` D a1/x` y `?? a1`. Se nombra una vez, y el
  sync siguiente dice «al día». Mostrarlo después es el mismo hueco del Tradeoff 2.
- No medido: el prompt de credenciales HTTP, que pide un remoto con autenticación y acá no hay red; los clones
  parciales, donde `cat-file --batch` corre sin tope; un hook `reference-transaction`; y `.gitattributes` o `autocrlf`.
  `apply` compara bytes crudos, así que con conversión de fin de línea un archivo se lee como modificado y se queda:
  es la dirección segura.

**Sin probar:** lo que sigue.

- Red real y credenciales: todo el transporte corrió contra remotos bare locales y un `ssh` falso.
- Ninguna sesión con modelo. Codex, Gemini y Antigravity no aplican: es un comando del CLI, que no pasa por un runner.
- Que lo llame alguien: la 1c lo engancha, y `--now` y la publicación son del 598.

### Lista de cierre

1. hecho: la línea de base es `590-baseline/` con el motor de `HEAD` `65b5aa5f`: «subcomando desconocido sync», exit
   2, en sidecar y embebido, y la salida sin la clave. Las pruebas de la v1 corrieron contra `HEAD` antes de construir:
   13 de 13 en rojo.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo, versión por versión: 13 de 13 contra `HEAD`, 11 de 22 contra la v1, 4 de 25 contra la v2 y 3 de 15
   contra la v3. El verde es `npm run ci` de este cierre (punto 13).
4. hecho: las seis mutaciones del caso y las propias del arreglo, 33, en copias de `ops copy` en verde
   antes, todas rojas en este cierre sobre el código final salvo tres comentarios posteriores; el contraste rehízo cinco
   (M6, M3, M4, O1 y N1) sobre el código actual, rojas. De las dos que sobrevivieron al construir, M10 sumó su
   prueba y N2 quitó lo que mutaba.
5. hecho: dos cosas reemplazan algo, y la salida de lo demás va lado a lado.
   - `holdMachine` pasa a llamar a `acquire`. Su prueba, `test/hooks/verify-bounded.test.js:132-150`, asercia el texto
     del freno, la espera, que toma el de un proceso muerto y que no borra el de otro. Corre igual antes y después: es
     la misma prueba, sin cambios, en verde en `npm run ci`.
   - El mensaje del subcomando desconocido: decía «hoy está «init»», y ahora «hoy están «init» y «sync»». Ninguna prueba
     lo mira: `grep` de las dos formas en `test/` no da nada.
   - Sin la clave, `context`, `check` y `lines` dan idéntico antes y después.
6. hecho: un banco de dos máquinas con git y CLI reales, sin dobles. Se midió que lo viejo se fue: en la línea de base
   `b1` era `base`, `b3` no estaba y `b2` sí, y después llegaron. Se repitió después del último cambio al código.
7. no aplica: no depende de un modelo ni de un runner. La red real sí es un sistema externo, y no se corrió: está en
   «Sin probar».
8. hecho: lo que corrió y lo que no.
   - Corrieron sidecar y embebido; con la clave y sin ella; el candado vivo y el muerto; el `fetch` colgado; la rama
     movida a mitad de camino; la firma buena y la que falla; los symlinks, las rutas inválidas, el stage y lo apartado;
     y la otra rama sacada.
   - No corrieron la red real, las credenciales HTTP, un clon parcial, un hook `reference-transaction` ni
     `autocrlf`.
9. hecho: dos de cada cosa.
   - Dos máquinas, y dos personas con sus carpetas.
   - Dos modos, sidecar y embebido, que en el `fetch` son uno y dos repositorios.
   - Dos motores, `HEAD` y el árbol.
   - Dos candados, el de un proceso vivo y el de uno muerto, y dos `sync` seguidos.
   - Dos commits locales rebasados y uno que queda vacío.
10. hecho: los dependientes.
    - `holdMachine`, que usa verify (`engine/hooks/verify.js`), queda con la misma firma, el mismo retorno y el mismo
      freno; su prueba no cambió.
    - `tasks.js` exporta `env` y `firstLine`, que `tasks-sync.js:26` usa.
    - `ops.js:185`, la línea de uso; `test/tools/coverage-baseline.json`, los pisos de los dos archivos nuevos;
      `test/support/english-words.txt`, siete palabras.
    - El 598, en su «Relacionados»: `held`, los códigos de `kept`, `leftovers` y `lockOf`.
    - El 570 no cambia (hallazgo de arriba). El CHANGELOG de 0.125.0 nombra el 590 en la entrada del modo de tareas.
11. hecho: cuatro revisiones independientes, de un revisor que no construyó, reanudado en cada vuelta. Las tres
    primeras hallaron algo que impedía entregar, y cada vuelta revisó lo que había cambiado. La cuarta se lanzó después
    del último informe del constructor, que confirmó no haber cambiado nada más, y aprobó. Después de ella cambiaron
    sólo tres comentarios (punto 12), sin efecto en la conducta, y el `npm run ci` del punto 13 corrió sobre ellos.
12. hecho: la pasada se rehízo en este cierre, uno por uno, sobre los comentarios que agrega el diff.
    - Ciertos y en su lugar, en `tasks-sync.js`: `:3-18`, `:30-31`, `:35`, `:37`, `:48`, `:55-56` (la decisión 1 del
      586), `:79-80`, `:89-90`, `:118`, `:130-131`, `:146-147`, `:161`, `:170`, `:183`, `:201`, `:236-237` (la razón
      de N2), `:262`, `:286`, `:289-291` y `:315`.
    - En `tasks-disk.js`: `:11-14`, `:16`, `:27-28`, `:31-32`, `:40-41`, `:59`, `:71-72`, `:92`, `:122`, `:139` y
      `:150-152`.
    - `machine-lock.js:33-34` es nuevo, y `:57-58` se movió sin cambio. `tasks.js:3-7`.
    - En las pruebas: `tasks-bench.js:3-4`, `:25-26`, `:53` y `:60`; `tasks-sync.test.js:3-4`, `:21`, `:62`, `:146` y
      `:190`; y `tasks-disk.test.js:3-5`, `:26-27`, `:57`, `:155` y `:271`.
    - Corregidos después de la pasada, sólo comentarios: el encabezado de `tasks-sync.js` enumera ahora también
      `deleted`, `rebased`, `dropped`, `attempts` y `ops`; el de `tasks-disk.js` nombra `escapes` entre lo que decide
      sin tocar el disco; y el de `one()` dice que lo no cubierto es quien sigue escribiendo en el archivo después de
      apartarlo, que es lo que midió la sonda.
    - Opinables, sin cambio:
      - `tasks-disk.js:22-23`, «`update-index` descarta esas rutas sin fallar», es una afirmación sobre git que este
        cierre no midió; lo cercano que consta es P8, las rutas `D ` en stage.
      - `tasks-sync.test.js:185-186` da por posible que git escriba en un pipe cerrado. No se midió, y el comentario lo
        dice como posibilidad, no como causa.
13. hecho: `npm run ci` sobre el árbol actual, repetido después de los tres comentarios del punto 12: rc=0, 2134 de
    2134 y 165 archivos en su piso, de 21:18:13 a 21:19:52 −0500 (`590-ci-final.out`). La corrida anterior a esa
    (21:16:20) cayó por una línea de 130 caracteres en uno de esos comentarios, re-envuelta. Los archivos nuevos ya
    estaban stageados.
14. hecho: el cierre recorre el caso entero. Mostrar en `ops context` lo modificado en local que se acumula
    (Tradeoff 2, y el ` D`/`??` de P3/P9), que el caso manda a la 1c, no estaba en la 1c del plan: se sumó ahí en el
    mismo cambio (`docs/plans/large-teams.md`, después del punto 12). También:
    - el Resumen, la prioridad y el borde con la 1c;
    - los cinco pasos y lo sumado;
    - las ocho pruebas y las seis mutaciones;
    - «sin la clave»;
    - las tres decisiones;
    - los cuatro tradeoffs y los cuatro que quedan.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía con lo que halló cada revisión, el hallazgo
    del 570, lo anotado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
