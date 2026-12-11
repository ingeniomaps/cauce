---
caso: 726
titulo: el guard de shell frena el mkdir -p de una carpeta human/ compartida del árbol, justo donde el 713 dicta escribir
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 726 — El guard de shell frena el `mkdir -p` de una carpeta `human/` compartida del árbol, justo donde el 713 dicta escribir

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: un agente que crea la carpeta por shell antes de escribir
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
