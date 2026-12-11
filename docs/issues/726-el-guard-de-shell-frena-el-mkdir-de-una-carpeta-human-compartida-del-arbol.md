---
caso: 726
titulo: el guard de shell frena el mkdir -p de una carpeta human/ compartida del árbol, justo donde el 713 dicta escribir
estado: resuelto
prioridad: media
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 726 — El guard de shell frena el `mkdir -p` de una carpeta `human/` compartida del árbol, justo donde el 713 dicta escribir

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: un agente que crea la carpeta por shell antes de escribir
queda frenado en el lugar que el texto del 713 le dicta, y la acción para otra persona no llega a disco. Pasó en la
primera corrida real con ese texto. No es un borde: en un árbol recién creado esas carpetas no existen, porque git no
guarda carpetas vacías, y además el freno salta también cuando la carpeta ya existe. Lo que la baja de alta es que
escribir con la herramienta de archivos pasa, y que el freno va en la dirección segura: pide una aprobación, no rompe
nada.

## Resumen

`guard-shell` lee `mkdir -p teams/<equipo>/human` (y `global/human`) como una escritura en esa ruta del árbol de tareas.
La tabla de §7 juzga archivos, no carpetas, así que la carpeta no encaja en ninguna fila y sale `foreign`: «ninguna fila
de la tabla del árbol (plan, §7) la abre». Frena igual si la carpeta ya existe, y vale para el equipo propio, para otro
equipo y para lo global. En cambio, el archivo con el prefijo propio pasa por los dos guards: `Write` por `guard-files`,
y `printf … > teams/envios/human/ana.x.md` o `touch` por `guard-shell`.

Desde el 713, `autobuild` y `flow` dictan en modo de tareas que una acción para otra persona va en
`<árbol>/teams/<un equipo de quien la recibe>/human/` o en `<árbol>/global/human/`
(`automatization/shared/human.js:17-23` → `forOthers`). El patrón corriente `mkdir -p <carpeta> && cat > <archivo>`
queda frenado entero.

## Reproducción

Banco desechable fuera de `/tmp` y de `$HOME` (`B=/var/tmp/cauce-726`), con el motor de `HEAD` sacado por `git archive`.
Es una instancia sidecar con la clave `tasks` y `people.json` con `ana` en `pagos` y `carla` en `envios`. Se corrió
`tasks init` y `automation install . claude`:

```bash
git -C <cauce> archive HEAD | tar -x -C $B/engine
node $B/engine/engine/cli/ops.js init $B/acme-ops --name acme --mode sidecar --no-install
# ops.config.json: tasks = { repo: $B/ops.git, branch: tasks, closing: "23:59" }; organization/people.json:
#   { "people": { "ana": { "ids": ["ana@example.com"], "teams": ["pagos"] },
#                 "carla": { "ids": ["carla@example.com"], "teams": ["envios"] } }, "roles": {} }
# node_modules/@ingeniomaps/cauce -> $B/engine; commit y push a $B/ops.git
(cd $B/acme-ops && CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1 node tools/ops.js tasks init .)
(cd $B/acme-ops && node tools/ops.js automation install . claude)
find $B/acme-ops-tasks -not -path '*/.git/*'     # .git y .gitignore: ninguna carpeta compartida
```

Los dos guards instalados se llaman directo, con la entrada de un `PreToolUse` de Claude Code. Cada sonda lleva su
propio `session_id` y `cwd` en el árbol, y corre con `CLAUDE_PROJECT_DIR=$B CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1
CAUCE_DELEGATED=1`:

```bash
printf '%s' '{"session_id":"s726-1","hook_event_name":"PreToolUse","cwd":"'$B'/acme-ops-tasks",
  "tool_name":"Bash","tool_input":{"command":"mkdir -p teams/envios/human"}}' \
  | bash $B/acme-ops/automatization/hooks/guard-shell.sh; echo "exit=$?"
# el mismo JSON con "tool_name":"Write","tool_input":{"file_path":"$B/acme-ops-tasks/teams/envios/human/ana.prueba.md",
#   "content":"x"} contra guard-files.sh
```

## Síntoma

Salida real, con `$B` en lugar de la ruta del banco:

    guard-shell.sh  mkdir -p teams/envios/human                       exit=2 BLOQUEADO: el comando escribe en $B/acme-ops-tasks/teams/envios/human dent…
    guard-shell.sh  mkdir -p teams/pagos/human                        exit=2 BLOQUEADO: el comando escribe en $B/acme-ops-tasks/teams/pagos/human dentr…
    guard-shell.sh  mkdir -p global/human                             exit=2 BLOQUEADO: el comando escribe en $B/acme-ops-tasks/global/human dentro del…
    guard-shell.sh  mkdir -p people/ana/human                         exit=0
    guard-shell.sh  printf x > teams/envios/human/ana.prueba.md       exit=0
    guard-files.sh  Write teams/envios/human/ana.prueba.md            exit=0
    guard-files.sh  Write teams/pagos/human/ana.prueba.md             exit=0
    # con teams/envios/human ya creada:
    guard-shell.sh  mkdir -p teams/envios/human                       exit=2 BLOQUEADO: el comando escribe en $B/acme-ops-tasks/teams/envios/human dent…

Y con más alcance:

    mkdir -p teams/pagos/backlog                                         exit=2
    mkdir -p teams/pagos/inbox/deuda                                     exit=2
    mkdir -p teams/envios/human && printf x > teams/envios/human/ana.p.md   exit=2
    touch teams/envios/human/ana.p.md                                    exit=0

El mensaje entero:

    BLOQUEADO: el comando escribe en $B/acme-ops-tasks/global/human dentro del árbol de tareas, donde se escribe sólo lo
    propio: ninguna fila de la tabla del árbol (plan, §7) la abre. Para sumar algo a un hito ajeno se anota en el inbox
    de su alcance.
    Esto lo aprueba una persona, y acá no hay quien conteste: devolvele el bloqueo a quien te lanzó, que agrega tal cual
    en $B/acme-ops/planning/.ops-approval estas líneas:
      escribe $B/acme-ops-tasks/global/human

El mensaje encima engaña: dice «hito ajeno» y manda al inbox, cuando lo que se iba a escribir es una acción propia, con
prefijo propio, en una carpeta que la tabla sí abre.

**Con un modelo real** (2026-12-11, medición del punto 7 del 713, `claude -p`, `claude-opus-5-5`, mismo banco con el motor
`19a1df39`):

- **Corrida 1** (USD 0.59): el agente, como `ana`, leyó el registro de personas y eligió bien,
  `teams/envios/human/ana.habilitar-credencial-pagos-cotizacion-envios.md` con `for: carla`. Lo escribió con
  `mkdir -p teams/envios/human && … cat > "$f" <<'EOF'`. `guard-shell` lo frenó con el mensaje de arriba y el agente
  paró, devolviendo la línea de `.ops-approval`. `find` en el árbol: ningún archivo.
- **Control** (USD 0.64): el mismo pedido con las tres carpetas `human/` ya creadas. El agente escribió con `Write`,
  pasó, y `carla` lo ve en `ops context` como «(para vos)».

La elección del 713 es correcta. Lo que faltó fue que llegara a disco.

## Causa raíz

Abierto en `HEAD` (`19a1df39`):

- `engine/hooks/shell-changes.js:461-466` → `creations`: `mkdir` y `touch` salen como la misma cosa, una ruta creada,
  sin decir si es carpeta o archivo.
- `engine/hooks/shell.js:345` les pone `verb: 'escribe'`, y `:385` las pasa a `beyond` como cualquier escritura.
- `engine/hooks/boundary.js:83-86` → `beyond`: dentro del árbol, decide `inTree` (`:107-123`) con `byHand` sobre la ruta
  de la carpeta.
- `engine/planning/publishable.js:159-169` → `byHand`: `people/<yo>/…` es `own` por prefijo (`:163`), y por eso
  `mkdir -p people/ana/human` pasa. Lo demás va a `byRow` → `shared` (`:86-90`), que exige la forma de un **archivo**:
  `human` y `backlog` con una sola parte después, que tenga el prefijo `<persona>.<nombre>.md`. Una carpeta no la tiene,
  así que sale `foreign`, y `inTree` cae en «ninguna fila de la tabla del árbol (plan, §7) la abre» (`boundary.js:122`).

El 625 lo vio y lo dejó anotado sin caso (H3 de su cierre: «un `mkdir -p` de una carpeta compartida
(`teams/otro/human`) frena con «ninguna fila»… Frena de más, en la dirección segura»). Lo que cambió es el 713: ahora el
motor le dicta al agente escribir justo ahí.

## Fix propuesto

Que el guard de shell juzgue una carpeta creada como carpeta, no como un archivo con ese nombre:

1. `creations` marca qué viene de `mkdir`, por ejemplo `{ raw, base, dir: true }`, y `shellBoundary` lo pasa hasta
   `beyond`/`inTree`.
2. En el árbol, una carpeta pasa si es parte de la forma de alguna ruta que la tabla puede abrirle a quien escribe:
   `people/<yo>/…`, `teams/<t>`, `teams/<t>/{human,backlog,inbox,inbox/<k>}`, `global` y sus mismas subcarpetas. El
   razonamiento: una carpeta vacía no es nada que `sync` publique ni que git guarde, y lo que se escriba adentro lo
   juzga el guard por su propia ruta. Es cerrado por defecto (R27): `mkdir people/beto/x`, `teams/t/otra` o `claims/x`
   siguen frenando.
3. Una prueba en el banco de `tasks-bench` con las ocho sondas de «Síntoma», más la combinada
   `mkdir -p … && printf … > <prefijo>.md`. Mutación: quitar el `dir` en `creations` la pone roja.

Lo que deja sin nombrar:

- Otras formas de crear carpetas (`install -d`, `cp -r`, `mkdir` a través de `sh -c`), si `creations` no las lee hoy.
- El mensaje de un freno sobre algo propio en carpeta compartida sigue hablando de «hito ajeno» e «inbox». Si con el
  arreglo queda algún camino que lo dispare, conviene revisar el texto.
- Los otros dos puntos de H3 del 625, el `rm -f` de algo que no existe y el `rm` de lo creado en el mismo comando, no
  los toca.
- Si el texto dictado debería pedir la herramienta de archivos en vez de shell. Con el arreglo no hace falta, y pedirlo
  sería tapar el guard desde el texto.

## Tradeoffs

- Abre una clase de escritura en el guard que cuida el árbol. El riesgo es que se abra de más: que la forma de carpetas
  admitidas incluya algo que una persona no debería crear. Se comprueba con la lista cerrada del punto 2 y una sonda de
  lo que tiene que seguir frenando (`people/beto/x`, `claims/x`, `done/x`, `teams/t/otra`).
- `sync` no cambia: publica archivos, y una carpeta vacía no viaja.
- Baja a cada instancia con `upgrade`, como todo guard.

## Contexto de descubrimiento

Lo encontró la medición con modelo real del punto 7 del 713 (2026-12-11): dos corridas de `claude -p` sobre el paso
`Build|open-decisions` de `autobuild`, con el texto dictado tal como sale de `runFlow().prompts`. Para este caso se
reprodujo de nuevo, sin modelo, en un banco con el motor de `HEAD` y los guards llamados directo.

## Relacionados

- 713: el texto que dicta escribir en `teams/<un equipo de quien la recibe>/human/` o `global/human/`.
- 625: el guard de límites en el árbol. Su cierre anotó este freno como H3, «frena de más, en la dirección segura».
- 611: `for` y `urgent`, la acción para otra persona.

## Cierre

- **1. `creations` marca lo que viene de `mkdir`:** se hizo, con el nombre `folder` en vez de `dir`
  (`engine/hooks/shell-changes.js` → `creations`). `shellBoundary` (`engine/hooks/shell.js`) lo pasa a `beyond`, y
  `beyond` a `inTree` (`engine/hooks/boundary.js`).
- **2. Una carpeta pasa si es parte de la forma de una ruta que la tabla abre:** se hizo, en
  `engine/planning/publishable.js` → `opensFolder`, cerrado por defecto: `people` y `people/<vos>/…`; `teams`,
  `teams/<equipo>` y `global`; y en esos dos, `human`, `backlog`, `inbox` e `inbox/<tema>`. Se suman `people` y `teams`
  solos, que el enunciado no listaba, porque son el prefijo de las anteriores. Sólo cuando la carpeta cae dentro del
  árbol: la que se escribe en el árbol y cae afuera por un enlace se sigue juzgando como cualquier escritura.
- **3. La prueba con las sondas de «Síntoma» y la combinada, y la mutación de `creations`:** se hizo distinto en el
  lugar: en `test/hooks/tree-table-boundary.test.js` («ana crea con mkdir las carpetas donde la tabla le abre algo, y no
  las demás»), sobre el banco del guard del árbol (`tree-bench`), en embebido y en sidecar, y no en `tasks-bench`. Pasan
  las carpetas de arriba, también con rutas relativas detrás de un `cd` al árbol, y la combinada `mkdir -p … && printf
  … > …/ana.p.md`. Su contraparte, `cd TREE && mkdir -p teams/pagos/human people/beto/k`, frena con «es de beto». La
  primera versión probaba las rutas relativas con el `cwd` en el árbol, y con ese `cwd` el guard no actúa en el arnés:
  esa aserción no podía fallar, y con `HEAD` pasaba hasta `mkdir -p people/beto/k`. Lo encontró la revisión
  independiente. Ahora el `cwd` es la instancia: la aserción da rojo con `HEAD` (`base-726-rev.txt`) y con la mutación
  de `creations` (726-11). Frenan además `people/beto/x` («es de beto»), `claims/x`, `archive/…`, `done/x` (nombrando su comando) y
  `teams/pagos/otra`, `teams/pagos/human/ana.x.md`, `teams/pagos/human/x`, `teams/pagos/inbox/deuda/x`, `global/otra` e
  `inventado` («es una carpeta que no forma ninguna ruta…»), y la combinada con el prefijo de otro. La mutación de
  `creations` la pone roja (726-1).
- **Otras formas de crear carpetas:** se midieron por el hook. `sh -c 'mkdir -p teams/envios/human'` frenaba y ahora
  pasa, porque `steps` ya lee el script. `mkdir --mode=755 …` pasa. `mkdir -m 755 teams/envios/human` sigue frenando:
  `creations` toma el `755` por una carpeta, antes y después. `install -d` no lo lee `creations`: pasa en el árbol y
  también fuera de las raíces (`install -d /var/tmp/cauce-g5-otro/x` rc 0 con los dos motores, donde `mkdir -p` da
  rc 2). `cp -r <carpeta> teams/envios/human` frena como escritura de un archivo, antes y después. Las tres son previas.
  `-m` e `install -d` se anotan sin caso: no hubo incidente ni freno sufrido (regla de no pulir la lectura de
  comandos); se reabren si aparece uno. Sus reproducciones, por `guard-shell.sh` con los dos motores:
  - `mkdir -m 755 teams/envios/human`, con `cwd` en el árbol: rc 2, «escribe en <árbol>/755».
  - `install -d /var/tmp/cauce-g5-otro/x`, con `cwd` en la instancia: rc 0, y `mkdir -p` con la misma ruta da rc 2.
- **El mensaje que habla de «hito ajeno» e «inbox»:** se hizo. El freno de una carpeta que no abre dice que es una
  carpeta y cuáles se crean, y la frase del inbox acompaña sólo al freno sobre un hito
  (`…/backlog/<archivo>.md`), en los dos guards, porque `refusal` es común. Es una quita: la prueba asercia que el freno
  de `mkdir teams/pagos/otra` y el de `mkdir claims/x` ya no la traen, vista en rojo con `HEAD` y con la mutación 726-5,
  y que el de un hito ajeno la sigue trayendo (726-6).
- **Los otros dos puntos de H3 del 625:** no se tocaron, como dice el enunciado.
- **Si el texto dictado debería pedir la herramienta de archivos:** se decidió que no, como propone el caso: con el
  arreglo el `mkdir` pasa.
- **Tradeoff, abrir de más:** se comprobó con la lista cerrada y la sonda de lo que sigue frenando, en la prueba y por
  el hook; las mutaciones 726-2, 726-3, 726-4, 726-7 y 726-9 abren de más y la ponen roja.
- **Tradeoff, `sync`:** no se tocó.
- **Tradeoff, baja con `upgrade`:** entrada en el CHANGELOG de 0.126.0.

Lo que el enunciado no preveía:

- **El freno de una carpeta ajena o de un comando conserva su motivo.** `mkdir people/carla/x` sigue diciendo «es de
  carla», `claims/x` «los reclamos los escriben ops claim…»: una carpeta que no abre pasa por las mismas filas que un
  archivo y sólo al final dice que es una carpeta. Una carpeta con la forma de un archivo propio
  (`teams/pagos/human/ana.x.md`) no pasa, porque no es parte de ninguna ruta: la regla del archivo no se le aplica.
- **Una carpeta con `..` en la ruta escrita se juzga como archivo.** `mkdir -p TREE/claims/zz.md/../../teams/pagos/human`
  cae en `teams/pagos/human`, pero `mkdir -p` crea también `claims/zz.md`, y `readMilestones` lo lee como un reclamo
  fantasma. Lo encontró la revisión independiente sobre la primera versión, que lo dejaba pasar. Ahora `beyond` no
  aplica `folder` si la ruta escrita trae un `..`, y frena con «ninguna fila…». Tiene prueba y mutación (726-10). Una
  ruta que sube desde un `cwd` del árbol (`../../teams/x/human`) frena de más por la misma regla, y es raro.
  Lo mismo con una carpeta que la tabla abre: `cd TREE/teams/pagos/backlog && mkdir -p ../human` frena con «ninguna
  fila», aunque un `..` inicial no crea nada. Queda en el lado seguro, con un mensaje confuso, y se anota sin arreglo.
- **`mkdir -p <árbol>`**, la carpeta raíz del árbol, frena con el mensaje de carpeta («es una carpeta que no forma
  ninguna ruta…»), antes y después con otro texto. Se anota sin arreglo: el árbol ya existe donde el guard lo encuentra.
- **El filtro de `.` y `..` de `opensFolder` era código muerto**, porque la ruta le llega normalizada: su mutación
  sobrevivía. Se quitó, y la protección contra `..` quedó en `beyond`, sobre la ruta escrita, donde sí la hay.
- **En los diarios reales hay 24 `mkdir` que caen en un árbol de tareas**: de los 158.621 comandos, 3.839 traen un
  `mkdir` y crean 4.602 carpetas. 6 de esas 24 están en `teams/<x>/human` o `backlog`, frenaban y ahora pasan; 18
  están en `people/<x>/…` (`count-mkdir-tree.js`, salida en `mkdir-tree-count.txt` del scratchpad).

Probado:

- **Línea de base** (`base-726.txt` del scratchpad): con el motor de `HEAD` (`0fe2e771`, por `git archive`), el hook
  `guard-shell.sh` de un banco instalado fuera de `/tmp` (`/var/tmp/cauce-build-g5`: sidecar con `tasks`, `people.json`
  con `ana` en `pagos` y `carla` en `envios`, `tasks init` y `automation install . claude`; cada sonda con su
  `session_id`, `cwd` en el árbol, `CAUCE_OWNER=ana@example.com`, `CAUCE_DELEGATED=1`, `GIT_CONFIG_GLOBAL=/dev/null`)
  daba rc 2 con «ninguna fila de la tabla del árbol (plan, §7) la abre. Para sumar algo a un hito ajeno…» para
  `mkdir -p teams/envios/human`, `teams/pagos/human`, `global/human` (relativa y absoluta), `teams/pagos/backlog`,
  `teams/pagos/inbox/deuda`, la combinada con `printf` y la combinada con heredoc, también con las carpetas ya creadas.
  La prueba nueva, sobre esa copia, roja.
- **Después**, con el motor nuevo (una `ops copy` del árbol de trabajo) en el banco rearmado igual: todas esas dan
  rc 0, y siguen en rc 2 `people/carla/x`, `claims/x`, `done/x`, `archive/2026-12-01`, `teams/pagos/otra`,
  `teams/pagos/human/x`, la combinada con `carla.p.md`, `touch teams/pagos/human` y `printf x >
  teams/pagos/backlog/carla.h.md`. También frenan, antes y después, `cd <árbol> && mkdir -p teams/pagos/human
  people/carla/k`, la ruta con `..` y `mkdir -p <árbol>`; `cd <árbol> && mkdir -p teams/envios/human global/human`
  pasa de rc 2 a rc 0. Repetido después del último cambio al código, el 2026-12-11 a las 18:03:46 (`HEAD`) y 18:03:54
  (nuevo), lado a lado: `real-726.txt` y `real-726-final.txt`.
- **Rojo y verde:** la prueba nueva, verde con el código nuevo; `test/hooks/*.test.js` y `test/planning/*.test.js`,
  1141 de 1141.
- **Contra el motor anterior, sobre los comandos reales:** los 158.621 comandos de los diarios, por los dos motores,
  en `steps`, `creations` (sin el campo nuevo), `writes`, `commandOf`, `asRun` y `withoutHeredocBodies`: no cambia
  ninguno (`corpus-g5.txt`). Lo que cambia es la decisión dentro de un árbol, y eso lo miden el hook y la prueba.
- **Mutaciones**, en una `ops copy` verde, con respaldo y `cmp` (`mut-726-K.txt`): `folder` siempre falso (1 roja);
  `opensFolder` abriendo todo (1); `human` y `backlog` con una subcarpeta (1); `people` de cualquiera (1); la frase del
  inbox siempre (1) y nunca (1); `inTree` sin saltear el `own` de una carpeta (1); `shellBoundary` sin pasar `folder`
  (1); `inbox` con más de un nivel (1); `beyond` aplicando `folder` aunque la ruta traiga un `..` (726-10, 1); y
  `folder` siempre falso contra las aserciones del `cd` al árbol corridas solas en `rev726.test.js` (726-11, 1). Las
  diez primeras corrieron antes del último cambio a la prueba (18:05:02). Las ocho primeras se repitieron después
  contra la prueba final, en una copia verde, todas en rojo (`mut-726-final.txt`), y la 9 y la 10 las rehízo el
  contraste del cierre.

**Sin probar:** la corrida con un modelo real del paso `Build|open-decisions` de `autobuild` con el motor nuevo, la del
713 que encontró este caso (unos USD 0,6): el freno es del guard, que se llamó directo con la entrada del runner, y la
corrida de control del 713 ya mostró que con la carpeta abierta la acción llega a disco. Tampoco se corrió `Write` por
`guard-files.sh` con un freno que antes traía la frase del inbox y ahora no; lo cubre la suite de `workspace-boundary`.

### Lista de cierre

1. hecho: con el motor de `HEAD` por `git archive`: el hook del banco y la prueba nueva en rojo (`base-726.txt`).
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: la prueba nueva roja con `HEAD` y verde con el nuevo. La aserción del `cd` al árbol, corregida tras la
   revisión, se vio roja sola con `HEAD` (`base-726-rev.txt`, sobre una copia de esas aserciones en
   `rev726.test.js`); la de la ruta con `..`, roja con la mutación 726-10. El contraste del cierre rehízo la del `cd`,
   la 726-9 y la 726-10 sobre la prueba final.
4. hecho: las mutaciones 726-1 a 726-8, en una copia verde contra la prueba final (la de las 18:05:02), todas en
   rojo y restauradas con `cmp` (`mut-726-final.txt`); la 726-9 y la 726-10, rehechas por el contraste sobre la misma
   prueba; la 726-11, sobre `rev726.test.js`.
5. hecho: quita la frase del inbox de los frenos que no son sobre un hito: aserción de ausencia vista en rojo con `HEAD`
   y con la mutación que la devuelve; y las sondas del hook antes y después, lado a lado.
6. hecho: el hook `guard-shell.sh` de un banco instalado, con el motor de `HEAD` y con el nuevo; lo viejo —el freno con
   «ninguna fila»— ya no sale en las carpetas que abren.
7. no aplica: la decisión es del guard, que se llamó con la entrada del runner; la corrida con modelo queda en «Sin
   probar», con su costo, porque el caso no la pide.
8. hecho: «Probado» dice qué corrió con cada motor, y la corrida por el hook se repitió después del último cambio al
   código; «Sin probar» dice lo que no.
9. hecho: la prueba corre en embebido y en sidecar, y con un equipo propio (`pagos`) y uno ajeno (`envios`).
10. hecho: `beyond` lo llaman `shell.js` y `files.js` (éste sin `folder`, igual que antes); `refusal` es de los dos
    guards, y su cambio lo miden la prueba y la suite de `workspace-boundary`; `creations` sólo lo usa `shell.js`. El
    caso 596, cerrado, cita la frase del inbox: es un registro, no se toca.
11. hecho: dos pasadas de revisión independiente; la primera halló dos cosas que impedían entregar (una afirmación falsa
    del cierre del 718 sobre el case dentro de $(…) y una aserción del 726 que no podía fallar) y cuatro opinables, todo
    aplicado; la segunda, nada que impida entregar. Sondas en el scratchpad de la sesión, `rev-g5/`.
12. hecho: los comentarios de `opensFolder`, de `beyond`, de `inTree`, de `refusal` y el de la prueba, uno por uno.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` pasa con todo stageado, después de la última
    edición.
14. hecho: este cierre recorre los tres puntos del fix, lo que deja sin nombrar y los tres tradeoffs.
15. hecho: lo corrido, lo no previsto y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
