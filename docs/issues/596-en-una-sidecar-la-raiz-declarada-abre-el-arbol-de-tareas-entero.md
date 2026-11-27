---
caso: 596
titulo: en una instancia sidecar la raíz que siembra init contiene el árbol de tareas y el guard lo deja escribir entero
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 596 — Con la raíz `..` de una sidecar, el guard deja escribir la carpeta de otra persona, `done/` y `claims/`

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: el cierre del 570 dice que en modo de tareas «lo de otra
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
   `**Sin probar:** nada.` en `:123`) son falsos en la forma que siembra `init --mode sidecar`, y está marcado resuelto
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
