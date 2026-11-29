---
caso: 608
titulo: build y review en dos sesiones fijan ids de runner distintos si la primera lectura de una pierde el cd
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 608 — El id de runner que fija `autobuild` es estable dentro de una sesión y no entre dos: si un agente pierde el `cd` en la primera lectura, review no encuentra el WIP de build

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: corta el recorrido de dos sesiones del 430 (`--role build` y
después `--role review`) en la misma máquina, después de haber pagado el Build entero. Depende de cómo reintente un
agente un comando que el permiso frenó, no de la instancia. Es la condición con que el 606 decía que subía a alta,
«una corrida que pare después de Build», y pasó en la primera corrida que lo midió.

## Resumen

Desde el 606, `autobuild` fija el id de runner con la primera lectura de planning y lo dicta con `--runner-id` en cada
comando de `ops` que sigue. Esa primera lectura no lleva la bandera, porque el id todavía no se conoce, así que sale del
`cd` que haya puesto el agente. Dentro de una sesión eso es consistente. Entre dos sesiones no hay nada que lo ate. Sin
`CAUCE_RUNNER` y en sidecar, si una sesión corre esa lectura desde la instancia y la otra desde la carpeta de afuera,
cada una tiene su id, y la de review no ve el WIP que dejó la de build.

## Reproducción

Con agentes reales, en la corrida 3 del 605, el 2026-11-28, con Claude Code y el motor `1aecbf76` (`git stash create`
sobre `dfdfb67c`, igual al árbol). Fue un banco sidecar de `ops bench sidecar` con la receta del 601: la sesión en
`m1`, que no es un repositorio git, la instancia en `m1/ops`, la clave `tasks` y sin `CAUCE_RUNNER`.

```
claude -p '/autobuild --role build --max 1'    # cwd m1, 23:37-23:46, USD 5,84
claude -p '/autobuild --role review --max 1'   # cwd m1, 23:46-23:47, USD 0,72
```

La primera lectura de cada sesión (agente `planning-context` de Triage), literal y con las rutas del banco acortadas:

```
build   cd <banco>/m1/ops && node tools/ops.js context <banco>/m1/ops/planning --json; echo "EXIT:$?"   → denegado
build   node <banco>/m1/ops/tools/ops.js context <banco>/m1/ops/planning --json                           → corrió
review  cd <banco>/m1/ops && node tools/ops.js context <banco>/m1/ops/planning --json; echo "EXIT:$?"   → denegado
review  cd <banco>/m1/ops && node tools/ops.js context <banco>/m1/ops/planning --json                     → corrió
```

Build reintentó sin el `cd`, desde `m1`, y review con el `cd`. Los ids que fijaron:

```
build   runner <banco>/m1       wipFile wip/var-tmp-cauce-605-run-m1.md       (11 comandos con la bandera)
review  runner <banco>/m1/ops   wipFile wip/var-tmp-cauce-605-run-m1-ops.md
```

Build llegó a `review-pending`, con el commit `7c4d361` en `work/sumas` y su WIP en Review. Review paró en Triage:

```
review-not-ready: esta sesión no tiene una tarea en phase: Review en
<banco>/m1/ops/planning/wip/var-tmp-cauce-605-run-m1-ops.md: la deja ahí quien construye, con /autobuild --role build.
Quien revisa usa el mismo id que quien construyó: … el de quien construyó, que lista "ops runners …".
```

Entre las dos sesiones, `context` desde `m1/ops` sin bandera ya decía
`TAKEN sumar (ana — vos, desde otro runner)` y `PLAN … retomalo con export CAUCE_RUNNER=<banco>/m1`.

No se reproduce sin modelo: lo que lo dispara es la forma del reintento, que el agente elige. En la corrida real del
606 y en la corrida 2 del 601, las dos primeras lecturas llevaron el `cd` y la cadena cerró.

## Causa raíz

- `automatization/workflows/autobuild.js:1046-1047`: la primera lectura (`readPlanning`) dicta
  `"node tools/ops.js context ${P}${ON_LINE}${runnerFlag()} --json" desde ${ROOT}`. «Desde» es prosa, y
  `runnerFlag()` está vacío, porque `RUNNER` empieza en `null` (`:851`).
- `autobuild.js:1038`: el primer `readOk` fija `RUNNER` con el `runner` que devolvió esa lectura, venga del cwd que
  venga. Lo decidió el 606 a propósito: esperar a una relectura dejaba fijarlo a otra peor.
- `engine/planning/claims.js:74-79`: sin `CAUCE_RUNNER` y sin línea, `runner()` usa `git rev-parse --show-toplevel` del
  cwd, y si no es un repositorio, el cwd mismo. `m1` no lo es y `m1/ops` sí: dos ids.
- El reintento sin `cd` lo provoca el permiso de Claude Code sobre `; echo "EXIT:$?"`, que el agente agrega solo. Es el
  denegado más común de las corridas (606, 592, 593 y 601).

## Fix propuesto

`autobuild` ya conoce la raíz de la instancia: `ROOT`, que define `automatization/shared/workflow-root.js:15`
(`'{{OPS_ROOT}}'`, que completa el instalador) y que `autobuild.js:29` incluye. Dicta el id desde la primera lectura con
el que saldría de esa raíz. Tiene que respetar el `CAUCE_RUNNER` exportado y la línea:

- **Con `CAUCE_RUNNER` exportado** en la sesión, cada shell de agente lo hereda, y `--runner-id` lo pisaría (la bandera
  manda, 606). Así que no se dicta el valor: se dicta de dónde sacarlo si falta. La forma más chica es una bandera de
  `ops` que cambia sólo la base del cálculo, `--runner-root <ROOT>`. Sin la variable, `runner()` deduce de esa ruta y no
  del cwd. Con la variable, la ignora.
- **Con línea**, `runner()` ya usa la raíz ops como base (`claims.js:77`, caso 411), así que no cambia.

**Decisión a preguntar: ¿es la salida B del 606, acotada a `autobuild`?** En parte sí: B era derivar el id del planning
en vez del cwd, para todos, y se descartó porque dos worktrees de la misma instancia sin `CAUCE_RUNNER` compartirían id
(137). Acotada a lo que `autobuild` dicta:

- **Revierte, para `autobuild`**, que el id dependa de dónde corre el agente. Dos sesiones de `autobuild` sobre la misma
  instancia y sin `CAUCE_RUNNER` comparten id, y eso es lo que hace falta entre build y review. Pero dos sesiones de
  build a la vez también lo compartirían. Hoy ya lo comparten cuando las dos ponen el `cd`, que es lo que la prosa pide.
  Está en «Sin probar» del 606.
- **No toca** a una persona que corre `ops` a mano, `ops worktree` con su `CAUCE_RUNNER` (137), ni las líneas (394, 411
  y 429).
- **El 260** sigue igual: `plan-first` lee el entorno y no ve la bandera.

**Recomendación: sí, con `--runner-root`.** La otra salida es dictar `cd ${ROOT} &&` en la primera lectura, y no
alcanza: es lo que el permiso hace soltar.

Mutación a declarar (R29): sacar la bandera de la primera lectura pone roja una prueba de `autobuild-runner.test.js` que
la busca en `planning-context` de Triage. Y que `runner()` use la ruta de la bandera aunque haya `CAUCE_RUNNER` pone
roja la que exporta la variable y espera ese id.

## Tradeoffs

- **Dos sesiones de build a la vez sin `CAUCE_RUNNER`** comparten el id de la raíz. Hoy pasa cuando las dos ponen el
  `cd`. Con el arreglo pasa siempre, y la segunda choca con «ya tenés una tarea» de `claim`, que es el mensaje que manda
  a exportar la variable.
- **Una bandera más en el CLI**, que ningún comando declara y todos aceptan, igual que `--runner-id`.
- **El id de la raíz y el del `cd` tienen que coincidir.** `git rev-parse --show-toplevel` devuelve la ruta resuelta.
  Una raíz escrita por el instalador a través de un enlace daría otro id que el `cd` de una persona. Se compara en la
  prueba con un enlace.
- **La prueba real** repite la corrida 3 del 605: unos USD 7. Como el disparo depende del agente, una corrida verde no
  prueba nada. Lo prueban el arnés, con la primera lectura corrida desde otra carpeta, y una sonda del CLI.

## Contexto de descubrimiento

Corrida 3 del caso 605, 2026-11-28: la del retroceso en una sola máquina, que pedía su primer Tradeoff. La persona
decidió el 2026-11-29 abrir este caso y cerrar el 605 sin esa corrida verde.

## Relacionados

- 606: el id dictado dentro de una sesión. Este es su residuo, el de la primera lectura, entre dos sesiones.
- 430 (los roles de `autobuild`), 137 (un id por árbol de trabajo), 152 (unificar el id, diferido), 260 (`plan-first`),
  394, 411 y 429 (las líneas).
- 601: en su corrida 1 el id ya dependía del `cd` de cada agente (la (f) del informe de su corrida 2), la misma
  familia.
- 609: lo que `ops runners` dijo en esta misma corrida.
