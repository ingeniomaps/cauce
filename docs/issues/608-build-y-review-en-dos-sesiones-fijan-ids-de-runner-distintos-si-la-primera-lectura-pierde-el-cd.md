---
caso: 608
titulo: build y review en dos sesiones fijan ids de runner distintos si la primera lectura de una pierde el cd
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 608 — El id de runner que fija `autobuild` es estable dentro de una sesión y no entre dos: si un agente pierde el `cd` en la primera lectura, review no encuentra el WIP de build

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: corta el recorrido de dos sesiones del 430 (`--role build` y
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

## Cierre

Se construyó la recomendación del caso, `--runner-root <ROOT>`, que la persona eligió el 2026-11-29. Todo sin modelo:
la persona decidió el mismo día cerrar sin la corrida real, por la razón del propio caso (Tradeoffs, abajo). El caso
sigue `abierto` hasta `npm run ci` antes del commit (punto 16).

- `engine/cli/args.js:11` y `:17`: `--runner-root` con valor y global, junto a `--runner-id`. Ningún comando la
  declara y todos la aceptan.
- `engine/cli/ops.js:275-287`: la bandera se valida —vacía, partida, inexistente o que no es una carpeta sale con
  exit 2— y se resuelve con `realpathSync` antes de pasarla a `claims.baseAt()`. El uso la nombra en `:234-235`.
- `engine/planning/claims.js:54-56`: `base` y `baseAt(dir)`. En `runner()` (`:79-84`), `const at = line && root ? root
  : base || process.cwd()` (`:82`): el id declarado sigue mandando antes, y con línea la base sigue siendo la raíz.
- `automatization/workflows/autobuild.js:851-858`: `runnerFlag()` dicta `--runner-id <id>` con el id fijado y
  `--runner-root <ROOT>` sin él, y las comillas de shell pasaron a `shellArg()`, que usan las dos. La primera lectura
  (`:1049`) lleva la raíz, y la fija `readOk` como antes (`:1040`).
- Pruebas: 4 nuevas en `test/cli/runner-id.test.js`, y 1 nueva y 3 ajustadas en
  `test/workflows/autobuild-runner.test.js`.
  En `autobuild-{claim,closing,governance,line,tree}.test.js` y `autobuild.test.js`, 11 regex admiten
  `(?: --runner-\S+ \S+)?`, porque esos guiones no traen `runner` y ahora se dicta `--runner-root .`.

Contra el caso:

- **Prioridad**, alta porque corta el recorrido de dos sesiones del 430 después del Build: con el arreglo, el `cd` de
  la primera lectura ya no decide el id en `autobuild`. Lo muestran el arnés, que corre el comando dictado desde las dos
  carpetas, y la sonda del CLI. No se midió en una sesión real, por la decisión del punto 7.
- **Resumen**: se hizo. La primera lectura ya no sale del `cd` del agente: sale de `ROOT`, la misma base para las dos
  sesiones. Sin `CAUCE_RUNNER`, desde la carpeta de afuera y desde la instancia, dan el mismo id (abajo).
- **Reproducción**: no se repitió con agentes, por lo mismo. Se repitió su mecanismo sin modelo, con `HEAD` `adda4d81`
  en una copia y un banco de `ops bench sidecar` sin `CAUCE_RUNNER` ni la clave `tasks` (`608-baseline-sidecar.txt`,
  08:12), y con el árbol final (`608-after-sidecar.txt`, 08:22). Rutas del banco acortadas:

```
HEAD   (cwd m1)  context …/ops/planning --json                     runner …/sidecar      wip/…-sidecar.md
HEAD   (cd ops)  context …/ops/planning --json                     runner …/sidecar/ops  wip/…-sidecar-ops.md
HEAD   (cwd m1)  … --runner-root m1/ops                            bandera desconocida --runner-root (exit 2)
final  (cwd m1)  context …/ops/planning --runner-root m1/ops --json  runner …/sidecar/ops  wip/…-sidecar-ops.md
final  (cd ops)  context …/ops/planning --runner-root m1/ops --json  runner …/sidecar/ops  wip/…-sidecar-ops.md
final  (cwd m1)  sin la bandera                                    runner …/sidecar      (igual que HEAD)
```

  El «TAKEN sumar (… desde otro runner)» entre las dos sesiones lo cubre la sonda (`608-probe.sh`): un `claim` desde
  afuera con la bandera sale con exit 0, y desde la instancia, sin bandera, se ve `claimed=true` y nada tomado, en
  sidecar y en embebido.
- **Causa raíz**: las citas, abiertas en el código de hoy.
  - `autobuild.js:1046-1047` es `:1049`, y ya no depende del «desde», porque la bandera viaja en el comando. `RUNNER`
    sigue empezando en `null`, de `:851` a `:856`, pero `runnerFlag()` ya no está vacío sin él.
  - `autobuild.js:1038` es `:1040`, sin cambio. Lo que fija ya sale de la raíz, venga el agente del cwd que venga.
  - `claims.js:74-79` es `:79-84`. Sin `CAUCE_RUNNER` ni línea, `rev-parse` corre sobre la base y no sobre el cwd,
    pero sólo cuando la llamada trae la bandera.
  - El permiso sobre `; echo "EXIT:$?"` no se tocó. El arreglo hace que el reintento sin `cd` dé lo mismo.
- **Fix propuesto**: se hizo, con dos diferencias de alcance que decidió quien construyó.
  - Con el id fijado se dicta sólo `--runner-id`, nunca las dos: el id manda y la raíz no cambiaría nada. M5 de la
    construcción y M6 de la revisión ponen roja la prueba que lo cuida.
  - Con `RUNNER = ''`, una lectura que llegó vacía o partida, se sigue dictando `--runner-root` en todos los comandos y
    no sólo en la primera lectura. Antes, ese caso volvía al cwd de cada agente (`rootless`,
    `autobuild-runner.test.js:96-100`; M7 de la revisión).
  - «Con la variable, la ignora» vale para un valor válido. Una ruta inválida sale con exit 2 aunque haya
    `CAUCE_RUNNER`, porque es un error de la llamada. La revisión lo comprobó con `CAUCE_RUNNER=exp --runner-root
    /no/such`.
  - Con línea no cambia nada, como decía el caso (M3 en rojo).
- **Decisión, ¿es la salida B del 606?**: la persona eligió `--runner-root` el 2026-11-29. Lo que toca de cada caso:
  - **137**: no se toca. Sin la bandera, `runner()` sigue saliendo del cwd: la sonda da la salida de `HEAD` desde
    afuera, la instancia y `app`, en los dos modos. `ops worktree` con su `CAUCE_RUNNER` gana sobre la bandera (M2).
  - **260**: sigue igual. `plan-first` lee el entorno y no ve la bandera. La revisión leyó su respaldo, `instancePlan`
    (`engine/hooks/files.js:250-253`), que deduce el id del toplevel de la raíz, el mismo que fija `--runner-root`. En
    la corrida del caso los separaba el `cd` de build; ahora coinciden. Es lectura de código, sin correr el hook.
  - **394, 411 y 429**: sin cambio. Con línea la base sigue siendo la raíz, y la prueba de «cede ante la línea» lo
    cubre (M3).
  - **152**: sigue diferido. Este caso no unifica el id.
- **Mutación declarada**: se hizo, las dos. Sacar la bandera de la primera lectura (M1b) pone rojas cinco pruebas de
  `autobuild-runner.test.js`, entre ellas la que la busca en `planning-context` de Triage (`:31`) y la de dos sesiones.
  Hacer que `runner()` use la base aunque haya `CAUCE_RUNNER` (M2) pone roja «--runner-root cede ante CAUCE_RUNNER, ante
  --runner-id y ante la línea». Las dos se repitieron sobre el código final al cerrar (punto 4).
- **Tradeoff, dos sesiones de build a la vez sin `CAUCE_RUNNER`**: se comprobó con el CLI, no con dos sesiones. En un
  banco sidecar con dos tareas, un `claim` desde afuera con `--runner-root` toma `sumar` con exit 0, y otro desde la
  instancia con la misma bandera choca con «este runner ya tiene sumar. … exportá CAUCE_RUNNER con un valor propio.»,
  exit 1 (`608-two-builds.sh` y `.txt`, 09:48). Es el mensaje que el caso predecía.
- **Tradeoff, una bandera más en el CLI**: se hizo así. Es global y el uso la nombra una vez.
- **Tradeoff, el id de la raíz y el del `cd` tienen que coincidir**: se hizo. `realpathSync` en `ops.js`, y la prueba
  «una raíz escrita a través de un enlace da el mismo id que el cd de una persona, con git y sin git». Sin `realpath`
  la pone roja (M4 de la construcción, M3 de la revisión).
- **Tradeoff, la prueba real**: no se corrió, por decisión de la persona (punto 7). Una corrida verde no prueba el
  disparo, como decía el caso, y ése lo cubren el arnés, la sonda y las mutaciones. Sí probaría algo que el arnés no
  ve, porque mira el texto del prompt: que un agente real copie `--runner-root` en la primera lectura y no lo suelte,
  como soltó el `cd`. Queda en «Sin probar».
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 606: su cierre nombraba este hueco entre sesiones como abierto, y ahora dice que lo cierra el 608. Su estado no
    se tocó.
  - 430: el recorrido build → review es el que este arreglo destraba.
  - 137, 152, 260, 394, 411 y 429: en «Decisión», arriba.
  - 601: en su corrida 1 el id ya dependía del `cd`. Dentro de una sesión lo cerró el 606; entre dos, éste.
  - 609: no se tocó.

Lo que el enunciado no preveía:

- **El id vacío.** Con `RUNNER = ''` los comandos siguientes volvían a deducir del cwd de cada agente. Ahora deducen
  de la raíz, igual que la primera lectura.
- **Las 11 regex ensanchadas**, en diez pruebas de seis archivos que no tratan del runner. La revisión comprobó que
  sólo aceptan, como opcional, un par `--runner-* valor`. Ya no dicen cuál de las dos banderas va, y eso lo cubren
  `dictated`, `missing` y `rootless` en `autobuild-runner.test.js` (M1, M6 y M7 de la revisión en rojo). El inventario
  del constructor y la revisión decían 10; las contó el contraste del cierre.
- **La primera cadena de ci salió en rojo** (`608-ci-1-rojo.txt`): «ninguna prueba borra recursivamente por su cuenta»,
  por un `fs.rmSync(… recursive)` en la prueba del enlace de `runner-id.test.js`. Pasó a `discard()` de
  `test/support/environment.js`.

Anotado, sin arreglar. Ninguno impide entregar.

- **La base no viaja a los procesos hijos.** `baseAt` es estado del proceso, y `--runner-id` va por el entorno. El
  único hijo de `ops` es `lines join --apply` → `check` (`lines-join.js:89`): `check` no calcula runner y `autobuild`
  no corre `lines join` (revisión).
- **Un motor anterior rechaza `--runner-root`** con exit 2 desde la primera lectura. El workflow se renderiza desde el
  mismo paquete que el motor. Que `adapter-stale` frene antes un workflow más nuevo que su motor es hipótesis: no se
  corrió.
- **Rutas raras** (revisión): `/`, `$HOME` o `/var/tmp` se aceptan, porque sólo se comprueba que sea una carpeta, y dan
  WIP bajo `planning/wip` (`wipName`, `engine/planning/parser.js:363`). Es lo mismo que un `cd` de una persona a esa
  carpeta.
- **Preexistente, de la revisión**: `args.js` no admite `--bandera=valor`, y una bandera con valor se come la que
  sigue (`--runner-root --json` sale con exit 2). Con un enlace y sin git, `instancePlan` de `plan-first` usa la raíz
  sin `realpath`. Ya divergía antes del diff, y no se corrió.
- `engine/cli/planning.js:209` dice que `autobuild` dicta `--runner-id` en cada comando. Sigue siendo cierto con el id
  fijado; la primera lectura lleva la raíz.

Lo corrido (scratchpad de la sesión, archivos `608-*`). Los últimos cambios al código son de texto, después de la
revisión: 08:38:04 (`autobuild.js`, `ops.js` y `autobuild-runner.test.js`) y 08:38:12 (`runner-id.test.js`). Antes,
`claims.js` a las 08:24:07, la pasada de comentarios de quien construyó.

- **La línea de base** con `HEAD` en una copia (08:12-08:13): arriba, en «Reproducción», y la sonda
  `608-baseline-probe.txt`.
- **El rojo**: las 8 pruebas que tocan la bandera, contra `HEAD`, 8 de 8 rojas (`608-red-head.txt`, 08:15). Las del
  CLI, por bandera desconocida; las del arnés, porque la primera lectura no la lleva; la de dos sesiones, con `actual
  …/cauce-608-1` y `expected …/cauce-608-1/ops`.
- **Las sondas sin modelo**: `608-after-probe.txt` (08:20) y, sobre el código final, `608-close-probe.txt` (09:47), con
  el mismo `608-probe.sh` en una copia nueva de `ops copy` bajo `/var/tmp`. Las dos salidas son idénticas salvo la
  ruta del banco (`diff` vacío). Las dos copias se borraron después de resolver la ruta.
- **Las mutaciones**: M1-M8, 9 de 9 rojas en una copia en verde (`608-mutations.txt`, 08:23); 7 de 7 de la revisión,
  restauradas con `cmp` (`608-review-1.md`); y M1b y M2 sobre el código final (`608-mutations-close.txt`, 09:46),
  rojas. La pasada en verde antes de mutar se vio en la sesión y no quedó guardada; el contraste del cierre la rehízo
  sobre el mismo código, 14 de 14 (`contraste-608-copy-green.txt`), y repitió M3 y M4, rojas
  (`contraste-608-mutations.txt`).
- **Dos sesiones de build a la vez**, con el CLI: arriba, en el primer Tradeoff.
- **Una revisión independiente** (`608-review-1.md`, 08:37), de un subagente que no construyó: «aprobar», con cuatro
  observaciones de texto que se aplicaron a las 08:38.
- **La cadena de ci a mano**, sin `npm`, con lo stageado y después del último cambio al código: 2267 de 2267, 174
  archivos en su piso, exit 0 (`608-ci.txt`, 08:40:56).
- **El contraste del cierre** (`contraste-608.md` y `contraste-608-*`), de un subagente que no cerró: rehízo el rojo
  contra `HEAD`, la pasada en verde, M3 y M4 sobre el código final y la sonda, y trajo seis correcciones, aplicadas.

**Sin probar:** lo que sigue.

- Que un agente real transcriba `--runner-root` en la primera lectura, y con eso build y review en dos sesiones reales:
  la persona decidió cerrar sin esa corrida (punto 7).
- `plan-first` con `--runner-root` en una sesión real: sólo se leyó su código.
- Que `adapter-stale` frene un workflow más nuevo que su motor.
- `--runner-root` con la clave `tasks`: la sonda y las pruebas corren sin ella. `runner()` no la lee.
- Dos sesiones de build a la vez con agentes: sólo el CLI.
- Codex, Gemini y Antigravity, que no ejecutan `autobuild.js`, igual que en el 606.
- Windows.

### Lista de cierre

1. hecho: `608-baseline-sidecar.txt` (08:12) y `608-baseline-probe.txt` (08:13), con `HEAD` `adda4d81` en una copia.
   Desde `m1` y desde `m1/ops` dan dos ids, y `--runner-root` sale como bandera desconocida con exit 2.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: las 8 pruebas que tocan la bandera, 8 de 8 rojas contra `HEAD` (`608-red-head.txt`, 08:15), y en verde con
   el diff: 14 de 14 en `runner-id.test.js` y `autobuild-runner.test.js` sobre el código final, a las 09:46 sin
   archivo guardado y en el contraste del cierre (`contraste-608-copy-green.txt`). El contraste rehízo además el rojo
   contra `HEAD`: las mismas 8 (`contraste-608-red-head.txt`).
4. hecho: M1-M8 de la construcción, 9 de 9 rojas (`608-mutations.txt`, 08:23), y las 7 de la revisión, rojas. Ninguna
   sobrevive. Sobre el código final, en una copia nueva bajo `/var/tmp`, se repitieron las dos declaradas: M1b y M2,
   rojas (`608-mutations-close.txt`, 09:46); la pasada en verde de antes no quedó guardada. El contraste del cierre, en
   otra copia con 14 de 14 en verde antes de mutar (`contraste-608-copy-green.txt`), repitió M3 y M4, rojas
   (`contraste-608-mutations.txt`). Las demás son anteriores a los cambios de texto de las 08:38; el de `claims.js` de
   las 08:24 fue sólo de comentarios, y las anclas de M2, M3 y M8 son idénticas al código final (contraste del cierre).
5. hecho: lo que se quita es que en `autobuild` el id sin fijar salga del cwd del agente. La aserción de ausencia es la
   prueba de dos sesiones, que corre el comando dictado desde la carpeta de afuera y desde la instancia y exige el mismo
   id, y `rootless` vacío. Devolver lo quitado (M1 y M1b) la pone roja. Lado a lado, `HEAD` y el final en
   «Reproducción», y sin la bandera la sonda da la salida de `HEAD` desde los tres cwd y en los dos modos.
6. hecho: la sonda del CLI sin dobles, en sidecar y embebido, sobre el código final (`608-close-probe.txt`, 09:47), y
   el arnés, que ejecuta de verdad el comando dictado. Lo viejo se fue: con `--runner-root`, desde afuera y desde `app`
   el id es el de la raíz (la sonda), y desde la instancia también (`608-after-sidecar.txt`, sólo sidecar, y el arnés de
   dos sesiones); el `claim` hecho desde afuera se ve propio desde la instancia sin bandera.
7. hecho: la corrida real de build y review en dos sesiones (unos USD 7) no se corrió. La persona decidió el 2026-11-29
   cerrar sin ella, como permite AGENTS.md. Lo que depende del runner se ejerció sin él: el arnés corre el comando
   dictado desde dos carpetas, y la sonda y las mutaciones cubren el CLI. Lo que sólo prueba una sesión real, que el
   agente lleve `--runner-root` en la primera lectura, está en «Sin probar».
8. hecho: corrieron sidecar y embebido; los tres cwd; con `CAUCE_RUNNER`, con `--runner-id` y con línea; la ruta
   vacía, partida, inexistente, un archivo, un enlace roto y un enlace con y sin git; dos sesiones en el arnés y dos
   `claim` con el CLI. No corrió lo de «Sin probar». Son posteriores al último cambio al código (08:38:12) el ci
   (08:40), las mutaciones y la sonda del cierre (09:46-09:47) y la de dos builds. Son anteriores la línea de base, el
   rojo, que miden el motor de antes, la primera sonda, las mutaciones de la construcción y la revisión.
9. hecho: dos de cada cosa. Dos cwd sobre la misma instancia en las dos sesiones del arnés, tres en la sonda, dos
   modos, dos motores (`HEAD` y el final), dos `claim` sobre dos tareas, y con y sin línea. Dos sesiones reales a la
   vez no corrieron: «Sin probar».
10. hecho: los dependientes. Las 11 regex de seis archivos, ensanchadas y revisadas. `plan-first` (260), leído sin
    correr. `lines join --apply`, el único hijo de `ops`, no calcula runner. `planning.js:209`, cierto todavía. Lo
    demás que lee el runner no cambia sin la bandera (sonda). Lo que queda, en «Anotado».
11. hecho: una revisión de un subagente que no construyó (`608-review-1.md`, 08:37) aprobó el diff, y su sonda y sus 7
    mutaciones son de ese código. Sus cuatro observaciones de texto se aplicaron a las 08:38: comentario de la prueba,
    mensaje de error, uso con `--line` y comentario de `autobuild`. Esa corrección la revisó quien cierra, no un
    subagente: es sólo texto, y `runner-id.test.js` afirma la frase nueva del uso. Y el contraste del cierre
    (subagente) comprobó en el transcript que son cuatro cambios de texto (`contraste-608.md`).
12. hecho: la pasada la hizo quien construyó y sacó dos copias de la razón (la de `claims.js` y la de la prueba del
    enlace). Al cerrar se rehízo sobre los comentarios del diff final: `autobuild.js:852-855`, `args.js:14-16`,
    `ops.js:275-276`, `claims.js:54` y `:73-74`, los de `runner-id.test.js` y los de `autobuild-runner.test.js` (`:35`,
    `:96` y `:133-134`). Ninguno es falso ni repite otro.
13. hecho: la cadena de `npm run ci` corrida a mano, sin `npm`, con los cinco pasos del script, con lo stageado y
    después del último cambio al código: 2267 de 2267, 174 archivos en su piso, exit 0 (`608-ci.txt`, 08:40:56).
    Después cambiaron sólo el caso, el 606 y el CHANGELOG, y sobre eso corrieron `issues.test.js`, `language.test.js` y
    `foreign-names.test.js`. `npm run ci` tal cual lo corre quien commitea, antes del commit.
14. hecho: el cierre recorre el caso entero, cada ítem con su destino: Prioridad, Resumen, Reproducción, Causa raíz y
    sus citas, Fix y sus diferencias, la Decisión con 137, 152, 260, 394, 411 y 429, la mutación declarada, los cuatro
    Tradeoffs, Contexto y Relacionados. Lo que no se hace dice dónde queda: en «Anotado» y en «Sin probar».
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea
    `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Corregido» de 0.125.0.
