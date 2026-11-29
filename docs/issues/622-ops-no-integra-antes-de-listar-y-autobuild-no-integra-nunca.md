---
caso: 622
titulo: ops context no integra antes de listar, y autobuild no integra nunca
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 622 — `ops context` lista el árbol de la última integración, y nada integra salvo `sync`, `claim` y lo que publica

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: §8 «Leer lo de otros» (`docs/plans/large-teams.md:475-481`)
pide que `ops` integre antes de listar y que `autobuild` integre a lo sumo cada 10 minutos. El 590 lo mandó a la 1c
(«ni que `ops` integre antes de listar, ni la frecuencia de `autobuild` (puntos 8 y 9)», 590:34-36), y **el texto de la
1c no lo nombra** (`:623-643`). Es la marca de R15 que apunta a nada. No es alta porque no pierde trabajo: un reclamo que
choca lo resuelve la integración del propio `claim` (592). Lo que cuesta es una cola vieja, que ofrece lo que otros ya
tomaron y no muestra lo nuevo, y es lo que alimenta el falso negativo del 614.

## Resumen

Hoy integran sólo `ops tasks sync`, `ops claim --here` y lo que publica (`publishOwn`). `ops context`, `ops tree` y lo que
`autobuild` lee en cada fase muestran lo que la máquina trajo la última vez que alguien corrió uno de ésos. §8 dice,
además, que integrar avisa si el `main` local de ops está atrás «con qué falta: una épica nueva que citan las tareas del
árbol, o entradas de `done/` consolidadas». Hoy dice sólo cuántos commits.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `beto`
publica un hito de equipo nuevo, `teams/pagos/backlog/beto.nuevo.md`. `ana` mira sin integrar, integra y vuelve a
mirar.

## Síntoma

```
$ beto: ops tasks sync --now
✓ publicado en el árbol de tareas: 87842a9a, 1 ruta(s)
(exit 0)
ana: ops context --json, hitos del árbol que ofrece: "sumar"
ana: ops tree nombra beto.nuevo: false
$ ana: ops tasks sync
✓ árbol de tareas integrado: 48724f49..87842a9a, 1 ruta(s) al día
(exit 0)
ana: ops tree nombra beto.nuevo después de integrar: true
```

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/planning.js:106` (`context`): no llama a `integrate`. Los únicos que lo llaman son
  `engine/cli/claims-tree.js:203` (`--here`) y `engine/cli/tasks-publish.js:323` (`publishOwn`).
- `automatization/workflows/autobuild.js`: no corre `ops tasks sync`. La única mención es el texto del prompt de cierre
  (`:2752`).
- `engine/cli/tasks-sync.js:369-374` (`report`): del `main` de ops dice cuántos commits está atrás, y no qué falta.

## Fix propuesto

1. **`ops context` integra antes de listar**, con `integrate` del 590, si el árbol está montado y la clave existe.
   Para no frenar a quien lista:
   - toma el candado con una espera corta (unos segundos, no los 60 de `sync`);
   - si está ocupado, sin red o con el origen distinto, lista lo local y lo dice: «ÁRBOL  local, integrado por última
     vez a las 10:42 (sin red)». Es el «muestra lo local y desde cuándo» de §8 «Sin red».
2. **La frecuencia** sale del estado de la última integración, en el mismo `<git-dir>` que el 615 y el 610
   (`cauce-sync.last`). `context` no integra si la última fue hace menos de 60 segundos (decisión 1). Bajo `autobuild`, que lo dice con
   `--sync-every 10m` (abajo), el intervalo es de 10 minutos (§14,
   «Intervalos iniciales»), así que integra a lo sumo cada 10 minutos y no en cada `context` de cada fase.
3. **Lo que falta de ops se nombra.** Después del `fetch`, `integrate` compara el `origin/<main>` traído con el árbol:
   - las épicas que citan las tareas del árbol y el `main` local no tiene;
   - las entradas de `done/` consolidadas que el local no tiene.

   `context` lo dice en una línea: «OPS    tu main de ops no tiene epic-007 (la citan 3 tareas): traelo».
4. **Los guards no integran nunca** (§8, `:480`). `check` tampoco, porque lo corre `planning-drift` en cada `Stop`.

Sin la clave `tasks`, `context` no integra nada y su salida es la de hoy, lado a lado.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `context` no integra | la reproducción de arriba: ana ve `beto.nuevo` sin correr sync |
| integra siempre, sin mirar la última | «dos context seguidos bajo autobuild hacen un solo fetch» |
| sin red, `context` falla | «sin red, context lista lo local, dice desde cuándo y sale con 0» |
| con el candado tomado, espera 60 s | «con el candado tomado, context vuelve en menos de 5 s» |
| `check` integra | «check no hace fetch» (un remoto que cuenta los `fetch`) |
| no nombra la épica que falta | «una tarea que cita epic-007, que el main local no tiene, la nombra en OPS» |

## Decisiones

1. **Decidido el 2026-11-29: `context` integra si la última integración tiene más de 60 segundos, y bajo `autobuild`
   más de 10 minutos.** El plan dice «integra antes de listar» sin intervalo, y 10 minutos sólo para `autobuild`.
   Contra GitHub, integrar cuesta del orden de segundos (§2), y con 60 s quien lista dos veces seguidas no paga dos
   `fetch`. Las dos cifras se confirman en el piloto, como los demás intervalos.

**Se decidió acá, como construcción: `autobuild` lo dice con una bandera.** Dicta `--sync-every 10m` en cada
`context`, igual que ya dicta `--runner-id` (`automatization/workflows/autobuild.js:841-858`, caso 606). Una variable
de entorno no serviría: `autobuild` no exporta ninguna `CAUCE_*` a sus agentes, y un prefijo `VAR=` delante del comando
no pasa un permiso `Bash(node:*)`, que es la razón que ese mismo comentario da para la bandera. La bandera sólo cambia
el intervalo y no apaga la integración, así que no es un escape (R27).

## Tradeoffs

- **Latencia de `context`**: del orden de un `fetch` contra GitHub cuando toca integrar. Bajo `autobuild`, una vez cada
  10 minutos.
- **`context` escribe en el árbol**: integrar es el paso 5 del 590, que actualiza lo que llegó. Hasta hoy `context` no
  escribía nada, y una sesión que listaba no cambiaba el disco. Es lo que el plan pide, y la carrera con otra sesión la
  cuida el mecanismo de apartar del 590.
- **Retroceso posible**: `context` lo leen todos los recorridos (`autobuild` lee su `--json`). Su salida sin la clave y
  con un árbol al día tiene que ser la de hoy salvo la línea `ÁRBOL` u `OPS`, y `autobuild-tree.test.js` sigue verde.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`. Se encontró al buscar a dónde había mandado el 590
«que `ops` integre antes de listar» y ver que la 1c del plan no lo tenía.

## Relacionados

- 590, el borde con la 1c que dejó esto acá.
- 614, `done` que decide sin integrar: con la opción A comparten cómo se integra sin frenar.
- 615, el estado de la última integración y el lanzador.
- 621, lo que `context` tiene que mostrar de lo que la integración dejó afuera.
