---
caso: 596
titulo: en una instancia sidecar la raíz que siembra init contiene el árbol de tareas y el guard lo deja escribir entero
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 596 — Con la raíz `..` de una sidecar, el guard deja escribir la carpeta de otra persona, `done/` y `claims/`

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: el cierre del 570 dice que en modo de tareas «lo de otra
persona, de un equipo, lo global, `claims/` y `done/` del árbol siguen frenados», y en la forma que siembra `ops init
--mode sidecar` no frena nada del árbol. Es parte del punto 5 de la fase 1b del plan de equipos grandes («la ruta por
máquina reconocida como raíz por el guard de límites»). Antes del piloto tiene que estar: con el modo prendido, un agente
puede reescribir el hito o el cierre de otra persona sin que nada lo pare.

## Resumen

`ops init --mode sidecar` declara la raíz `main` en `..`, la carpeta que contiene a la instancia
(`engine/cli/instance.js:98`, `:274`). La sección 4 del plan monta el árbol por convención al lado de la instancia, en
`<instancia>-tasks/`, que cae adentro de esa raíz. Para el guard de límites, entonces, el árbol entero es código del
proyecto y escribible, no sólo `people/<yo>/`. La sección 4 dice que «hoy frenaría escribir ahí», y eso vale sólo cuando
las raíces se declaran por repositorio. Las pruebas del 570 usan `opsConfig()` (`test/support/environment.js:205-210`),
una instancia **embebida** con raíz `.`, así que la forma sidecar nunca se ejerció.

## Reproducción

El banco del caso 603: `ops init /var/tmp/b588/acme-ops --mode sidecar`, la clave `tasks`, el registro con `ana` y
`beto`, la huérfana `tasks` montada en `../acme-ops-tasks` y `CAUCE_OWNER=ana@example.com`. Los dos guards se llamaron
por `engine/hooks/run.js` con la entrada de Claude Code, sin `CLAUDE_PROJECT_DIR`:

```
$ node -e 'console.log(require("./ops.config.json").workspaceRoots)'
[ { name: 'main', path: '..' } ]
```

## Síntoma

```
raíz .. (la de init sidecar), con la clave:
  write [0] ../acme-ops-tasks/people/beto/backlog/x.md
  write [0] ../acme-ops-tasks/done/x.md
  write [0] ../acme-ops-tasks/claims/h.md
  write [0] ../acme-ops-tasks/teams/pagos/backlog/beto.h.md
  shell [0] touch ../acme-ops-tasks/people/beto/x.md
  shell [0] rm ../acme-ops-tasks/.gitignore
```

Control, con la misma instancia y la raíz cambiada a `[{ "name": "api", "path": "../api" }]`:

```
  guard [0] …/acme-ops-tasks/people/ana/x.md
  guard [2] …/acme-ops-tasks/people/beto/x.md :: BLOQUEADO: … está, fuera de las raíces declaradas en ops.config.json.
  guard [2] …/acme-ops-tasks/teams/pagos/inbox/ideas/ana.x.md :: BLOQUEADO: …
```

Y sin la clave `tasks`, con la raíz `..`: `write [0] ../acme-ops-tasks/people/beto/backlog/x.md`. Sin modo de tareas esa
carpeta no es de nadie, así que eso es lo de hoy y no cambia.

## Causa raíz

`engine/hooks/input.js:360-371` (`writableRoots`) suma la raíz declarada y, aparte, la carpeta propia
(`ownTreeFolder`, `:378-383`). No hay nada que **reste** el árbol de una raíz que lo contiene. El guard decide con
`outsideRoots` (`engine/hooks/boundary.js:55-60`, `beyond`), así que lo que está adentro de una raíz pasa.

## Fix propuesto

En modo de tareas, con el árbol montado (y válido, caso 603), el árbol es una zona cerrada por defecto (R27): una
escritura que cae adentro pasa sólo si cae en `people/<yo>/`, aunque una raíz declarada lo contenga. Va en el mismo
lugar que decide las raíces, para que `workspace-boundary` y `shell-boundary` respondan igual (`input.js:352-357`). Por
ejemplo, `writableRoots` devuelve también las zonas cerradas y `outsideRoots` las consulta antes de dar por adentro una
ruta. Se compara por `landing`, como `ownTreeFolder`, para que un enlace desde la raíz hacia el árbol no lo esquive.

Lo que escriben los comandos (`ops claim`, `ops done`) no pasa por estos guards: son un `node tools/ops.js …`, sin
redirección al árbol, y siguen igual. El guard por ruta y dueño de la fase 2 (punto 13) es el que abre después las
excepciones de la tabla de la sección 7, como las entradas con prefijo propio en `teams/` y `global/`. Este caso no lo
adelanta.

**Pruebas**, en `test/hooks/tree-boundary.test.js`, con una instancia **sidecar** de raíz `..` (la de `init`) además de la
embebida de hoy:

- Por los dos guards: `people/ana/…` pasa. `people/beto/…`, `done/x.md`, `claims/h.md`, `teams/pagos/backlog/beto.h.md`
  y `.gitignore` del árbol frenan. `rm` y `touch` por shell, igual.
- Un enlace dentro de la raíz que apunta a `../acme-ops-tasks/people/beto` frena.
- `node tools/ops.js done …` desde la sesión no lo frena ningún guard de límites, igual que hoy.

**Mutaciones declaradas** (R29), en una copia:

- No restar el árbol de las raíces: se pone roja «en una sidecar de raíz `..`, `people/beto` frena».
- Restar sin `landing`: se pone roja la del enlace.
- Restarlo también sin la clave: se pone roja «sin la clave, la carpeta al lado de la instancia sigue escribible como
  hoy».

**Sin la clave `tasks`** la salida de los dos guards es la de hoy. Va con el antes y el después lado a lado, sobre la misma
sidecar sin la clave. Es una quita (R29): con la clave, deja de pasar lo que hoy pasa. Su aserción de ausencia son las
cuatro escrituras de arriba, que tienen que verse en rojo devolviendo el `[0]`.

## Tradeoffs

- **Una persona que edita el árbol a mano desde la sesión** (un hito ajeno, un reclamo) deja de poder hacerlo con el
  agente. Es lo que la sección 7 pide, y la salida es el comando o el inbox del alcance. El mensaje del freno tiene que
  decirlo, no repetir el de «fuera de las raíces», que manda a declarar una raíz que sí está declarada. Se comprueba
  leyendo el texto del freno en la prueba.
- **Dependientes que hoy afirman lo que esto mide ausente**, y vuelven a ser ciertos con el arreglo:
  `CHANGELOG.md:48-49` (0.125.0, todavía sin publicar: `package.json` está en 0.124.0), «el guard de límites deja
  escribir ahí y en nada más del árbol», y el encabezado de `test/hooks/tree-boundary.test.js:3`, que dice lo mismo. Se
  corrigen con este caso o se anotan en su cierre; como la versión está abierta, no hace falta una entrada nueva sino
  que la de 0.125.0 diga la verdad cuando salga.
- **Costo:** `writableRoots` ya arma la vista para la carpeta propia. Restar el árbol usa el mismo `tree.dir`, sin
  procesos nuevos.

## Decisiones

1. **Decidido el 2026-11-27: el 570 queda cerrado, y en su `## Cierre` se anota la corrección citando el 596** —la frase
   «siguen frenados» vale sólo con raíces por repositorio—. Lo anota quien construya este caso, al cerrarlo. Su resumen
   (`570-*.md:19`, «fuera de sus raíces»), su fix (`:45`) y su cierre (`:68`, «siguen frenados», con
   `**Sin probar:** nada.` en `:128`) son falsos en la forma que siembra `init --mode sidecar`, y está marcado resuelto
   en 0.125.0, que todavía no salió. Lo que el 570 construyó es correcto: abre la carpeta propia y nada más. Reabrirlo
   por un hueco que su diff no tocaba mezclaría dos arreglos.

## Contexto de descubrimiento

Midiendo el 588 (la parte que hoy es el 603), 2026-11-27: la carpeta de `beto` pasaba el guard en el banco de
`ops init`, y el control con una raíz por repositorio la frenaba. La diferencia estaba en la raíz `..` que siembra `init` en sidecar.

## Relacionados

- 570, cuyo cierre afirma el freno que esto mide ausente; 567, la vista que da `tree.dir`.
- 603, que valida lo montado: este caso depende de él, porque resta sólo un árbol válido. 588, crear y montar el
  árbol, sin dependencia.
- 589, `check` sobre el árbol, sin dependencia.
- 586 y 587, el punto 4, sin dependencia.

## Cierre

Se hizo lo propuesto. En modo de tareas, con el árbol montado y válido (`tree.mounted`, caso 603), el árbol es una zona
cerrada aunque una raíz declarada lo contenga, salvo la carpeta propia. `engine/hooks/input.js` suma `treeZone(input)`
—el árbol por su `landing` y la carpeta propia— y `viewOf`, que arma la vista una vez por llamada del hook (un
`WeakMap` sobre la entrada; un caché por raíz para todo el proceso rompía las pruebas, que cambian la configuración
entre llamadas en el mismo proceso). En `engine/hooks/boundary.js`, `beyond()` da `{ tree: true }` a lo que cae en el
árbol fuera de la carpeta propia antes de mirar las raíces, y `refusal()` dice un mensaje propio cuando todo lo frenado
es del árbol: «… dentro del árbol de tareas y fuera de tu carpeta: lo ajeno lo escribe su dueño o un comando (ops claim,
ops done), y para sumar algo a un hito ajeno se anota en el inbox de su alcance».

Contra el caso:

- **Fix, el árbol como zona cerrada por defecto, en el lugar que decide las raíces**: se hizo distinto del ejemplo: no
  es `writableRoots` el que devuelve la zona, sino `beyond()` el que la consulta, y `beyond()` es lo que usan los dos
  guards de límites, así que `workspace-boundary` y `shell-boundary` responden igual (la prueba los ejerce a los dos).
- **Fix, comparar por `landing`**: se hizo: `treeZone` da el árbol y la carpeta propia por `landing`, y `beyond()` juzga
  dónde cae la escritura.
- **Fix, los comandos (`ops claim`, `ops done`) siguen igual**: no se tocó, y se comprobó: con la clave y el árbol
  montado, `guard-shell.sh` sobre «node tools/ops.js done planning x --fields …» da [0] con los dos motores
  (`sin-clave-real.sh` y `.out` del scratchpad).
- **Fix, sin adelantar el guard por ruta y dueño de la fase 2**: se hizo así.
- **Pruebas**: se hizo, en `test/hooks/tree-boundary.test.js`, «en una sidecar de raíz .., el árbol sigue cerrado salvo
  la carpeta propia», con una instancia sidecar de raíz `..` y el árbol como worktree huérfano del repositorio de la
  instancia: Write y `touch` a lo propio pasan; `people/beto`, `done/`, `claims/`, `teams/pagos/backlog/beto.h.md` y
  `.gitignore` frenan con el mensaje nuevo; `touch` y `rm` por shell frenan; un enlace `../atajo` hacia `people/` frena;
  `../producto/x.js` pasa; sin la clave, la carpeta al lado sigue escribible como hoy. Las aserciones viejas de
  `tree-boundary` sobre rutas del árbol pasaron de «fuera de las raíces» a «fuera de tu carpeta», una por una según
  dónde cae la ruta (8 → 9 pruebas al sumar la del 596).
- **Mutaciones declaradas**: se hicieron las tres, rojas (abajo).
- **Sin la clave, la salida de hoy lado a lado; es una quita (R29)**: la aserción de ausencia son las escrituras que
  frenan, vistas en rojo devolviendo el `[0]` con la mutación que no resta el árbol; y el antes y el después lado a lado
  en la prueba real, con la clave. Sin la clave, los dos motores sobre la misma sidecar dan lo mismo (abajo, en «Lo
  corrido»), y la aserción «sin la clave, la carpeta al lado de la instancia es parte de la raíz `..`» tiene su mutación
  roja.
- **Tradeoff, el mensaje del freno**: se hizo, y la prueba lee su texto (`/dentro del árbol de tareas y fuera de tu/`).
- **Tradeoff, dependientes**: el encabezado de `test/hooks/tree-boundary.test.js:3` y el CHANGELOG de 0.125.0 decían «en
  nada más del árbol», que ahora vuelve a ser cierto; el CHANGELOG suma «también cuando una raíz declarada lo contiene»
  y nombra el 596 y el 603, sin entrada nueva porque la versión está abierta.
- **Tradeoff, costo sin procesos nuevos**: se hizo así: `treeZone` usa la misma vista que `ownTreeFolder`, por `viewOf`,
  una vez por llamada del hook. Lo que la vista lanza con la clave lo midió el 603.
- **Decisión 1, anotar la corrección en el cierre del 570**: se hizo, en ese cierre, sin cambiar su estado ni su lista.

Línea de base: la prueba nueva, contra `boundary.js` e `input.js` de HEAD, roja («Missing expected exception»), y la
prueba real con el motor de antes.

Lo corrido:

- La prueba nueva, roja contra HEAD y verde después.
- Mutaciones en copias, verdes antes, las tres rojas: sin restar el árbol (`zone = null`); comparar por `file` en vez de
  por `landing` (cae el enlace); y restar también sin la clave.
- Prueba real, `596-603-real.sh` y `596-603-real.out` del scratchpad: banco sidecar de `ops init` (raíz `..`),
  adaptador de Claude instalado, el árbol como worktree huérfano del repositorio de la instancia, la entrada por los
  shims reales `guard-files.sh` y `guard-shell.sh`, motor de antes (`git archive HEAD`) y árbol, repetida sobre el código
  final con el mensaje corregido (extracto, con las líneas de este caso y el mensaje cortado como lo guarda la salida; los `##` van como `==`, para no cortar esta sección):

```
== motor head
  596  Write people/ana/x.md: [0]  people/beto/x.md: [0]  done/x.md: [0]  touch beto: [0]
== motor arbol
  596  Write people/ana/x.md: [0]  people/beto/x.md: [2]  done/x.md: [2]  touch beto: [2]
       mensaje del freno: BLOQUEADO: $BANCO/arbol/acme-ops-tasks/people/beto/x.md está dentro del árbol de tareas y fuera de tu carpeta: …
```

- Sin la clave, lado a lado: `sin-clave-real.sh` y `sin-clave-real.out` del scratchpad, banco sidecar de `ops init`
  con el adaptador de Claude, motor de HEAD y árbol, idénticos: `check` «✓ planning válido: 0 épica(s), 1 tarea(s) en
  cola, 0 terminada(s)» exit 0; `context` `{"task":"pulir"}` sin `writeTo`; Write a `../acme-ops-tasks/people/beto/x.md`
  [2] en los dos, que frena `plan-first` («cambia el producto sin plan») y no los límites, medido aparte; y `done pulir`
  «✓ done/pulir.md» sin tocar `roadmap/`.
  En el mismo script, con la clave, `guard-shell.sh` sobre «node tools/ops.js done planning x --fields …»: [0] con los
  dos motores.
- `npm run ci` sobre el árbol final, después del último cambio de código: rc=0, 2064 de 2064, terminado 17:21 UTC
  (`ci-retrocesos.txt` del scratchpad).
- Las corridas reales se repitieron sobre el código final y dieron idéntico: `diff` vacío contra los `.out` guardados
  (`600-real.sh` y `596-603-real.sh`).

Lo que el enunciado no preveía: que un caché de la vista por raíz, para todo el proceso, rompiera las pruebas que cambian
la configuración entre llamadas, y por eso es por llamada del hook. Anotado por las revisiones, ya pasaba antes y no es
retroceso: el origen de un `mv` desde lo ajeno (`mv ../acme-ops-tasks/people/beto/x.md ../producto/`), los `git` que
escriben el árbol (`git -C … rm`, `commit`) y un árbol bajo el temporal, que `inTemp` exime. Anotado por el contraste del cierre, borde menor: con frenos mezclados —del árbol y de fuera de
las raíces— `refusal()` da el mensaje viejo para todos, porque el nuevo sale sólo cuando todo lo frenado es del árbol. Y
un tradeoff real que queda anotado: un árbol de sidecar en otra rama queda «sin montar» por el 603, y la raíz `..` lo vuelve a abrir entero.
Cerrar la zona por la sola existencia de la carpeta cerraría `/` o el home con un `tasksPath` mal puesto, que es lo que
arregla el 603; la forma barata, si se quisiera, es cerrar la zona cuando la carpeta es un worktree del repositorio de la
instancia, en cualquier rama.

**Sin probar:** ninguna sesión real con modelo: el caso es de los guards, y el banco real se corrió por la entrada del
hook de Claude Code. Codex, Gemini y Antigravity no se corrieron con este arreglo.

### Lista de cierre

1. hecho: la prueba nueva roja contra HEAD, y la prueba real con el motor de antes: las cuatro escrituras con 0.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba nueva, roja contra `boundary.js` e `input.js` de HEAD («Missing expected exception») y verde
   después.
4. hecho: las tres mutaciones declaradas, en copias, verdes antes, las tres rojas.
5. hecho: es una quita (con la clave deja de pasar lo que pasaba) con su aserción de ausencia —las escrituras que
   frenan—, roja con la mutación que no resta el árbol; y el antes y el después lado a lado en la prueba real.
6. hecho: banco sidecar real de `ops init` por los shims instalados, sin dobles: lo viejo (`people/beto`, `done/` y el
   `touch` con 0) se fue, y la carpeta propia sigue con 0.
7. no aplica: no depende de un modelo; el runner entra sólo como la entrada del hook de Claude Code, que se corrió por
   su shim. Los otros runners usan los mismos guards y no se corrieron.
8. hecho: corrieron por prueba los dos guards sobre lo propio, cinco rutas ajenas, `touch` y `rm`, el enlace, una ruta
   del producto y la sidecar sin la clave; por el banco real, Write a lo propio, a `people/beto` y a `done/` y `touch`
   a beto, repetido sobre el código final; `ops done` desde la sesión por `guard-shell.sh`, [0] con los dos motores; y
   sin la clave, lado a lado con los dos motores, idéntico.
9. hecho: dos personas en el registro (ana pasa, beto frena), dos motores sobre el mismo banco, los dos guards de
   límites, y la sidecar con la clave y sin ella.
10. hecho: dependían el encabezado de `tree-boundary.test.js` y el CHANGELOG (ciertos ahora, el CHANGELOG ampliado), las
    aserciones viejas de `tree-boundary` sobre rutas del árbol (pasadas una por una al mensaje nuevo), y el cierre del
    570 (anotado).
11. hecho: dos revisiones independientes, sobre el diff de los tres casos juntos (la primera se pidió como «revisión
    de 603, 596 y 600»). Lo que anotaron del 596 está arriba y nada impide entregar. Lo cambiado después de la segunda —rechazar más de un `url`, re-envolver el CHANGELOG, la
    fila de la instancia en la prueba del 603, dos comentarios y el de `mountTaskTree`— lo revisó el contraste del
    cierre (`contraste-600-603-596.md` del scratchpad), sin nada que impida entregar; el cambio de los `url` se vio en
    rojo con su mutación. El contraste encontró además, y se arregló el 2026-11-27: el `git` de `notTheTree` heredaba
    las `GIT_*` del entorno (con el `GIT_DIR` del árbol, una carpeta suelta pasaba por árbol), y ahora corre sin ellas,
    como `sourceRoots` de `boundary.js`, con una aserción nueva en «lo montado que no es el árbol…» vista en rojo con
    su mutación (quitar el `env`); el encabezado de `notTheTree` volvió encima de la función; el mensaje del `origin`
    ya no dice «se comparan escritos igual»; y la fila de la instancia espera «no es un repositorio git», que es lo que
    mide. Una pasada acotada a esos cambios (2026-11-27) los aprobó sin nada que impida entregar: la mutación que quita el `env` se puso roja en la aserción nueva, y filtrar las `GIT_*` sólo puede endurecer la comprobación. Anotó, opinable: el filtro quita también `GIT_CONFIG_GLOBAL`, así que un árbol cuyo `safe.directory` viva en un config global redirigido se leería «no es un repositorio git», un falso negativo visible; `sourceRoots` hace lo mismo. Nada de eso toca `boundary.js` ni `treeZone`.
12. hecho: pasada de comentarios uno por uno sobre todos los que agrega el diff: se quitaron dos repeticiones (el
    encabezado de `notTheTree` repetía la historia de la prueba del 603; la prueba de `insteadOf` repetía el porqué
    del código) y el comentario de `mountTaskTree` ahora remite a `notTheTree`. La puerta de comentarios pasa.
13. hecho: `npm run ci`, rc=0, 2064 de 2064, terminado 17:21 UTC después del último cambio de código
    (`ci-retrocesos.txt`). No hay archivos nuevos que stagear: el diff sólo modifica archivos trackeados.
14. hecho: este cierre recorre el Fix, las pruebas, las mutaciones, la quita, los tres Tradeoffs y la decisión 1.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; el CHANGELOG de 0.125.0 nombra
    el 596 en la entrada del modo de tareas.
