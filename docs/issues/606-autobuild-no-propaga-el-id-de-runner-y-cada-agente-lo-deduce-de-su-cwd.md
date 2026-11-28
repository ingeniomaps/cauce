---
caso: 606
titulo: autobuild no propaga el id de runner del reclamo, y cada agente lo deduce del directorio desde donde corre ops
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 606 — En sidecar, un agente que corre `ops` desde otra carpeta tiene otro id de runner, y `autobuild` lee su propia reserva como de otro

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: la corrida para con un mensaje y no rompe nada, pero se
pierde lo que costó llegar a Pick, y depende de cómo arme cada agente su comando, no de la instancia. Sube a alta si
aparece en una instancia, o en una corrida que pare después de Build.

## Resumen

`runner()` deduce el id del directorio desde donde corre el proceso cuando no hay `CAUCE_RUNNER`. `ops claim` imprime
`export CAUCE_RUNNER=<id>`, y `autobuild` no lo usa: cada agente corre en un shell propio, la variable no llega, y el
id sale del `cd` que cada uno haya puesto. En una instancia sidecar, la carpeta de la sesión, la instancia y el producto
dan tres ids distintos. Basta que un agente corra `ops` desde otra carpeta que el que reclamó para que la reserva propia
se lea «desde otro runner».

## Reproducción

Sin modelo, el 2026-11-28 a las 15:22, con el motor del diff del 601 (`git stash create` sobre `9ebdf919`, igual al
árbol). Banco sidecar con `node engine/cli/ops.js bench sidecar`, copiado a `/var/tmp/cauce-runner-probe/m1`: `m1` no
es un repositorio git, y `m1/ops` y `m1/app` sí. Sin la clave `tasks`, así que no es del modo de tareas. Para el
reclamo se agregó al final de `m1/ops/planning/BACKLOG.md` un hito con una tarea, con `CAUCE_OWNER=ana@example.com`
y sin `CAUCE_RUNNER`:

```
## Hito 1 — Sumas

- [ ] **sumar** [lite] — Exportar sum. _Aceptación: sum(2, 3) da 5._ (service: app)
```

La salida, entera salvo donde dice `[…]`:

```
$ (desde m1, m1/ops y m1/app, sin CAUCE_RUNNER) ops context <m1>/ops/planning --json → wipFile
sin env | cwd=m1     | wipFile=wip/var-tmp-cauce-runner-probe-m1.md
sin env | cwd=m1/ops | wipFile=wip/var-tmp-cauce-runner-probe-m1-ops.md
sin env | cwd=m1/app | wipFile=wip/var-tmp-cauce-runner-probe-m1-app.md
con env | cwd=m1     | wipFile=wip/var-tmp-cauce-runner-probe-m1-ops.md
con env | cwd=m1/app | wipFile=wip/var-tmp-cauce-runner-probe-m1-ops.md

$ (cwd m1/ops) ops claim planning sumar
✓ sumar tomada por ana@example.com
  commiteá claims/sumar.md: sin remoto, el reclamo vale sólo en esta copia
  export CAUCE_RUNNER=/var/tmp/cauce-runner-probe/m1/ops
  plan: planning/wip/var-tmp-cauce-runner-probe-m1-ops.md
(exit 0)
$ (cwd m1) ops context ops/planning
TASK   tarea-medida [lite]  service: app  hito: medicion
WIP    idle
CLAIM  libre — tomala con `ops claim <planning> tarea-medida`
TAKEN  sumar (ana@example.com — vos, desde otro runner)
(exit 0)
$ (cwd m1) ops claim ops/planning sumar
sumar la tenés vos, tomada el 2026-11-28 desde el runner /var/tmp/cauce-runner-probe/m1/ops. Preguntá si se retoma esa
sesión —y entonces corré con ese id— o si es otro agente en paralelo, que toma otra tarea. `ops runners ops/planning`
lista lo que hay abierto.
(exit 1)
$ (cwd m1/ops) ops context planning
TASK   sumar [lite]  service: app  hito: 1
WIP    idle
CLAIM  tuya desde el reclamo (ana@example.com)
```

La línea larga del `claim` desde `m1` se partió en dos para que entre; la salida es una sola.

El banco se borró después de leer la ruta resuelta. La salida está en el scratchpad de la sesión del 601
(`runner-cwd-probe.txt`).

Con agente, en la corrida real 1 del caso 601 (2026-11-28, 14:37-14:40, USD 1,73, motor `2b47e281`): banco sidecar,
sesión `claude -p '/autobuild --role build --max 1'` abierta en `m1`, la carpeta que contiene a `m1/ops` y `m1/app`.
Claim reclamó `sumar` y escribió `export CAUCE_RUNNER=/var/tmp/cauce-601-run/m1/ops`. El agente de la relectura
siguiente corrió `cd /var/tmp/cauce-601-run/m1/ops && node tools/ops.js context … --json; echo "EXIT:$?"`, el permiso lo
frenó por el `echo` («The following part requires approval: echo "EXIT:$?"»), y reintentó sin el `cd`:
`node /var/tmp/cauce-601-run/m1/ops/tools/ops.js context /var/tmp/cauce-601-run/m1/ops/planning --json`. Con el cwd en
`m1`, `wipFile` dio `wip/var-tmp-cauce-601-run-m1.md`, `task: null` y la tarea en `taken`. Pick paró con
`queue-unavailable`. La corrida 2, igual pero con `CAUCE_RUNNER` exportado en el proceso de `claude -p`, pasó de Triage
a Closing sin ese tropiezo. La sonda previa de la corrida 2 dio los mismos ids que arriba para `m1` y `m1/ops`,
con y sin la variable (`m1/app` no se sondeó).

## Síntoma

`autobuild` para en Pick con «la cola tiene 1 tarea(s) y ninguna disponible para este runner», sobre la tarea que la
misma corrida acaba de reclamar. La sesión lo contó así: «`ops context` corrido desde mi shell, sin runner exportado,
dice "tuya desde el reclamo". En cambio, `ops runners` la muestra a nombre de `ana`, y el recorrido la vio como tomada
por otro».

## Causa raíz

- `engine/planning/claims.js:65-71`, `runner()`: con `CAUCE_RUNNER` la devuelve; sin ella, `git rev-parse
  --show-toplevel` del cwd, y si el cwd no es un repositorio, el cwd mismo (`:70`). Con `--line` la base es la raíz de
  la instancia (caso 411); sin línea es el cwd, a propósito (`:59-60`: «lo que distingue a dos worktrees de la misma
  instancia»).
- `engine/cli/claims.js:147`: `claim` imprime `export CAUCE_RUNNER=…` (caso 137). En una sesión humana alcanza, porque
  el shell es uno.
- `automatization/workflows/autobuild.js`: no nombra `CAUCE_RUNNER` (`grep -c` da 0). Los comandos que dicta llevan
  `cd ${ROOT} &&` delante (por ejemplo el cierre, `:2581`), y nada impide que un agente lo saque al reintentar.
- El comentario de `runner()` (`claims.js:45-54`) dice que la falla de un id equivocado «no queda en silencio» porque
  `claim` se niega. En `autobuild` no queda en silencio, pero sale en Pick con un mensaje que manda a soltar o a retomar
  «desde el runner que lo tiene» (`autobuild.js:1157-1159`), cuando el runner es la misma corrida.

## Fix propuesto

Dos salidas, y elegir es una decisión de producto:

- **A. Propagar el id.** `autobuild` lee el id del reclamo, o lo calcula una vez en Triage, y lo dicta en cada comando
  de `ops` que manda a correr. Toca sólo el workflow. Cómo se dicta queda por medir: anteponer `CAUCE_RUNNER=<id>` al
  comando puede chocar con los permisos de la sesión, que en las corridas reales se dieron como `Bash(node:*)`. Que
  ese prefijo no matchee el patrón es **hipótesis**, sin comprobar acá. Una bandera `--runner <id>` en los comandos de
  `ops` lo evitaría, a cambio de una bandera más en cada uno.
- **B. Derivarlo del planning.** Sin `CAUCE_RUNNER` y sin línea, la base de `runner()` pasa a ser la raíz de la
  instancia del planning que se pasa, como ya hace con línea desde el caso 411. Arregla también la sesión humana que
  cambia de carpeta. Pero deshace lo que el comentario de `runner()` cuida: dos agentes en dos worktrees de la misma
  instancia tendrían el mismo id, salvo que exporten `CAUCE_RUNNER`, que `ops worktree` ya imprime
  (`engine/cli/worktree.js:137`).

**Recomendación: A**, porque no cambia qué es un runner para nadie más. B reabre la decisión del 137.

Mutación declarada (R29), para la que se elija: con A, quitar el id de los comandos dictados pone roja una prueba de
`autobuild` que lo busca en el prompt de cada fase; con B, volver a la base del cwd pone roja una prueba de `runner()`
con dos cwd distintos sobre la misma instancia.

### Decisiones

1. **A o B** (arriba), a preguntar. Lo que cada una revierte:
   - 137 decidió que el id no es estable y que lo que se arregla es que el desvío no sea mudo (el `export` de `claim` y
     la línea `PLAN` de `context`). A respeta esa decisión, y B la revierte para el caso sin línea.
   - 152 dejó «unificar el id» diferido y dijo que no duele si se exporta el id. Esta corrida muestra que en `autobuild`
     no se exporta.
   - 260 hizo que `plan-first` acepte sin `CAUCE_RUNNER` el plan con el id de la instancia, que es B aplicado sólo al
     guard. Con B, esa excepción sobraría.
   - 394 y 411: con línea la base ya es la raíz de la instancia. B extiende eso al caso sin línea.
   - 429: el id declarado se respeta y suma la línea. Las dos salidas lo mantienen.

## Tradeoffs

- Con A, cada prompt de `autobuild` que dicta `ops` crece en el id, y `verdicts.test.js` lo nota. Si se elige la
  bandera, es una más en el uso de cada comando.
- Con B, dos sesiones humanas en dos worktrees de la misma instancia, sin `CAUCE_RUNNER`, comparten WIP y reserva.
  Es la falla que el comentario de `runner()` describe, y hoy la contiene la negativa de `claim`.
- Ninguna de las dos cubre a un agente que corra `ops` con otro `CAUCE_RUNNER` a mano. Eso queda como hoy.
- Se prueba con una corrida real de `autobuild` en sidecar con la sesión en la carpeta de afuera y sin `CAUCE_RUNNER`
  exportado, unos USD 7, que se pregunta antes. El tropiezo depende de lo que haga el agente, así que una corrida verde
  no prueba que no pase. Lo que lo prueba es la prueba de la mutación.

## Contexto de descubrimiento

Corrida real 1 del caso 601, 2026-11-28: el retroceso de `autobuild --role build` y `--role review` en una sola
máquina. Paró en Pick antes de construir, y la persona decidió sacar esto a un caso propio y repetir la corrida con
`CAUCE_RUNNER` exportado. Así se hizo, y la corrida 2 pasó.

## Relacionados

- 137 (el id en sidecar diverge según quién pregunte; el `export` de `claim`), 152 (los guards resuelven el id por
  invocación), 260 (`plan-first` acepta el plan con el id de la instancia).
- 394, 411 y 429 (el id de una línea y el declarado), nombrados en el comentario de `runner()`.
- 601 (la corrida donde apareció) y 605 (`autobuild --role review` entre máquinas, que también depende del id).
