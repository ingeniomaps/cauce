---
caso: 590
titulo: no hay ops tasks sync que integre el árbol de tareas sin tocar lo que se escribe en local
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 590 — Nada trae al árbol de tareas lo que publicaron los demás sin pisar lo que esta máquina está escribiendo

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es la primera mitad del punto 6 de la fase 1b del plan de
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

## Decisiones

1. **Decidido el 2026-11-27: `sync` lee la clave `tasks` de `HEAD` y se niega si difiere de la del disco** (es la
   decisión 1 del 586, que se construye en el paso 2 de este caso).
2. **Decidido el 2026-11-27: el aviso de rama movida (sección 12) es `MOVED.md` en la raíz del árbol, con `to:` adentro
   (R28), y `sync` se niega si existe, desde el primer día.** El paso 1 del plan pide negarse si la rama lo trae, pero
   `ops tasks move` es de la fase 4 y el archivo no estaba nombrado: si el nombre se fijara recién en la fase 4, las
   máquinas con un motor de antes integrarían de una rama movida sin enterarse, que es lo que el plan quiere evitar.
   Cuesta una comprobación.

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
