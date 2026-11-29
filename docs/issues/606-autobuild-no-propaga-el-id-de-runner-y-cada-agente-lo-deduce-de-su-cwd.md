---
caso: 606
titulo: autobuild no propaga el id de runner del reclamo, y cada agente lo deduce del directorio desde donde corre ops
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 606 — En sidecar, un agente que corre `ops` desde otra carpeta tiene otro id de runner, y `autobuild` lee su propia reserva como de otro

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: la corrida para con un mensaje y no rompe nada, pero se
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

## Cierre

Se construyó la salida A, que la persona eligió el 2026-11-28, dictada con una bandera y no con el prefijo. Todo sin
modelo hasta el final, y después una corrida real de `autobuild`, autorizada por la persona, sobre el motor del diff.
El caso sigue `abierto` hasta el contraste del cierre y `npm run ci` (punto 16).

- `engine/cli/args.js`: `--runner-id` con valor (`:11`) y global (`GLOBAL_FLAGS`, `:16`), junto a `--help`. Ningún
  comando la declara y todos la aceptan.
- `engine/cli/ops.js:263-271`: con `--runner-id`, el id pasa al entorno con `declare` antes de despachar. Vacía, en
  blanco o con un salto de línea en el medio, sale con exit 2. El uso lo dice, y dice que manda sobre `CAUCE_RUNNER`
  (`:232`).
- `engine/planning/claims.js:45-52`: `declare(id)` y `fromFlag()`. `runner()` (`:74-79`) no cambia, así que la línea se
  suma igual que con la variable.
- `engine/planning/lines.js:76`, `:92-94` y `:102-104`: los dos errores de `sessionLine` nombran el id como llegó
  (`declaredAs`), por la bandera o por la variable.
- `engine/cli/planning.js:200`: `context --json` emite `runner`, el id con que contestó.
- `automatization/workflows/autobuild.js`: `runner` y `wipFile` obligatorios en `CONTEXT` (`:79`, `:141`); `RUNNER` y
  `runnerFlag()` (`:834-839`); la primera lectura con `readOk` lo fija, venga como venga (`:1021`); y 17 comandos de
  `ops` dictados lo llevan. `unquoted` subió a `:841` para reusarse.
- Pruebas: `test/cli/runner-id.test.js` (4) y `test/workflows/autobuild-runner.test.js` (5), nuevos, y la regex de
  `context` en `test/workflows/workflows-build.test.js:43`.

Contra el caso:

- **Prioridad**, «sube a alta si aparece en una instancia, o en una corrida que pare después de Build»: no apareció en
  ninguna. Con el id dictado, la condición queda posible sólo por el residuo de abajo: la primera lectura de planning
  corrida desde otra carpeta. **Después de este cierre pasó**: en la corrida 3 del 605 (2026-11-28), build y review en
  la misma máquina fijaron ids distintos, y review paró en `review-not-ready` después del Build. Salió como el caso 608.
- **Resumen**: se hizo. `autobuild` ya no deja el id al `cd` de cada agente: lo lee una vez y lo dicta en cada comando.
  Queda al `cd` la primera lectura de cada sesión, y con ella el id de toda la sesión (caso 608).
  Lo que el Resumen describe del motor, que sin `CAUCE_RUNNER` el id sale del cwd, sigue igual a propósito: es la
  salida B, que se decidió que no.
- **Reproducción**: se repitió con `HEAD` `227ab829` como línea de base (`606-baseline-sidecar.txt` y
  `606-baseline-embedded.txt`, 17:11), y reproduce: tres `wipFile` según el cwd, y desde afuera «TAKEN sumar (… vos,
  desde otro runner)» y el segundo `claim` con exit 1. Con el motor final y la bandera (`606-after-sidecar.txt` y
  `606-after-embedded.txt`, 17:48), lado a lado:

```
HEAD   sin env | cwd=<afuera> | wip/…-sidecar.md       (sin campo runner)
HEAD   sin env | cwd=ops      | wip/…-sidecar-ops.md   (sin campo runner)
HEAD   sin env | cwd=app      | wip/…-sidecar-app.md   (sin campo runner)
HEAD   (cwd afuera) context → TAKEN  sumar (ana@example.com — vos, desde otro runner)
HEAD   (cwd afuera) claim   → sumar la tenés vos, tomada el 2026-11-28 desde el runner …/sidecar/ops. […]   (exit 1)
final  --runner-id <ops> | cwd=<afuera>, ops y app | wip/…-sidecar-ops.md  runner=…/sidecar/ops
final  (cwd afuera y app) context → CLAIM  tuya desde el reclamo (ana@example.com)
final  (cwd afuera) claim → = sumar ya era tuya desde 2026-11-28   (exit 0)
```

  Las rutas del banco se acortaron con `…`. La salida es la de los dos archivos, sidecar; el embebido da lo mismo.
- **Causa raíz**: las cuatro se cerraron, o quedan como estaban a propósito. Las citas, abiertas en el código de hoy:
  - `engine/planning/claims.js:65-71` pasó a `:74-79`, y el cwd como base (`:70`) a `:79`. El comentario de `:59-60`
    pasó a `:68-69`. No cambian: es la decisión contra B.
  - `engine/cli/claims.js:147` sigue igual: `claim` imprime el `export`.
  - `autobuild.js` nombra `CAUCE_RUNNER` sólo en un comentario (`grep -c` da 1; en `HEAD`, 0) y dicta el id en sus
    comandos. El cierre con `cd ${ROOT} &&` pasó de `:2581` a `:2614`, y lleva la bandera.
  - El comentario de `runner()` pasó de `:45-54` a `:54-63`. Sigue siendo cierto: en `autobuild` el id ya no depende
    del cwd del agente, salvo en la primera lectura. El mensaje de Pick que manda a retomar «desde el runner que lo
    tiene» pasó de `:1157-1159` a `:1180-1183`, sin cambio. Con el id dictado, la misma corrida no llega ahí.
- **Fix A, propagar el id**: se hizo distinto, con la razón. El caso decía «toca sólo el workflow», y tocó también el
  motor: la bandera global, `context --json` con `runner` y los mensajes de `lines.js`. Sin la bandera, el id dictado
  tenía que ir como prefijo `CAUCE_RUNNER=`, y eso es lo que el caso temía por los permisos (Tradeoffs, abajo). El id
  lo da la primera lectura de Triage, que ya resolvió la variable exportada y la línea. Los exentos son `contract`,
  que corre antes, `agents list` y `automation install`, que no leen el runner, y lo que una parada le dice a la
  persona.
- **Fix B, derivarlo del planning**: se decidió que no, con la razón del propio caso. B le cambiaba a todo el mundo qué
  es un runner: dos worktrees de la misma instancia sin `CAUCE_RUNNER` compartirían id, y revertía el 137. A no toca
  `runner()`.
- **Mutación declarada**, con A: se hizo. Quitar `${runnerFlag()}` de todos los comandos, y de cada uno de los 17 por
  separado, pone roja `autobuild-runner.test.js` (M1 y M1.0 a M1.16, `606-mutations.txt`). Las otras mutaciones están
  en el punto 4.
- **Decisiones**: A, elegida por la persona el 2026-11-28. Lo que toca de cada caso:
  - **137**: se respeta. `claim` sigue imprimiendo el `export` y `context` la línea `PLAN`. El id no se volvió estable:
    lo que cambió es que `autobuild` lo transporta.
  - **152**: «unificar el id» sigue diferido. Lo que el 152 suponía, que se exporta, ahora vale también en
    `autobuild`, porque el id viaja en la bandera.
  - **260**: la excepción de `plan-first` sigue haciendo falta. El hook lee el entorno de la sesión y no ve la bandera,
    así que sin `CAUCE_RUNNER` sigue aceptando el plan con el id de la instancia. Con B habría sobrado.
  - **394 y 411**: sin cambio. La bandera va al entorno y `runner()` le suma la línea igual: `runner-id.test.js:76`, y
    en el banco, con `--line admin`, el id `…#line/admin` dictado da el mismo WIP.
  - **429**: se mantiene. El id declarado sin línea suma la línea (`runner-id.test.js:84-92`), y el que exportó la
    persona, devuelto por `context` y dictado, coincide.
- **Tradeoff, cada prompt crece en el id y `verdicts.test.js` lo nota**: lo primero, sí, en 17 comandos. Lo segundo no
  pasó, y la predicción era falsa: `verdicts.test.js` vence el veredicto de un cargo cuando cambia su `SKILL.md` o un
  caso, y `autobuild.js` no es ninguno de los dos. Sigue verde en el ci (punto 13).
- **Tradeoff, una bandera más en el uso de cada comando**: se hizo distinto. Es global, así que el uso la nombra una
  vez (`ops.js:232`) y no hubo que tocar `FLAGS` de ningún comando.
- **Tradeoff de B**, dos sesiones humanas que comparten WIP y reserva: no aplica, porque B no se hizo.
- **Tradeoff, un agente que corre `ops` con otro `CAUCE_RUNNER` a mano**: cambió en parte. Si el comando lleva la
  bandera, la bandera manda (`runner-id.test.js`, N1 de la primera revisión). Si el agente la saca, queda como hoy.
- **Tradeoff, la prueba con una corrida real**: se hizo, autorizada por la persona, en las condiciones de la corrida 1
  del 601: sidecar, la sesión en `m1`, la carpeta de afuera, y sin `CAUCE_RUNNER` (`run.sh` con `env -u CAUCE_RUNNER`).
  La estimación era unos USD 7 y costó **USD 9,99**: USD 5,95 de `--role build` y USD 4,04 de `--role review`, según el
  `total_cost_usd` de cada `claude -p`. Costó más porque se corrieron los dos roles, para cubrir también los comandos
  de Review, Done y Closing, y la estimación era de una corrida. Lo que la corrida mostró está en «Lo corrido». Y,
  como decía el caso, que saliera verde no prueba que el tropiezo no pase: eso lo prueban las mutaciones del punto 4.
- **Tradeoff, la hipótesis del prefijo y el permiso**: pasa a medida en la mitad que se usó. **Verificado**: la bandera
  pasa `Bash(node:*)`. En la corrida real, con `--allowedTools "Bash(node:*)" …` y Claude Code 2.1.332 (la versión que
  dicen las sesiones), ningún permiso frenó un comando por la bandera. De los 11 denegados que la llevaban, los 11 se
  frenaron sólo por el `echo` del código de salida que agregó el agente (`EXIT:$?` en 8, `exit=$?` en 2 y `EXIT=$?` en
  1), y cada reintento corrió con la bandera, 11 de 11 (`contraste-606-denials.txt` y `contraste-606-retry.txt`).
  Que el prefijo `CAUCE_RUNNER=` **no** pase el patrón sigue siendo **documentado y no verificado**: «An allow rule
  won't match past an assignment of any other variable» (code.claude.com/docs/en/permissions, leída el 2026-11-28, sin
  constar que sea la página de 2.1.332). Ninguna corrida dictó el prefijo, así que no hay sesión que lo mida, y el
  comentario de `autobuild.js:824-829` lo dice así.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 137, 152, 260, 394, 411 y 429: en «Decisiones», arriba.
  - 601: la corrida real de este cierre repite su corrida 1 con el motor nuevo y sin la variable, y no tropieza.
  - 605: `autobuild --role review` entre máquinas. Le sirve el mismo transporte: el id que dicte será el de la primera
    lectura de esa máquina. No se tocó nada de lo que el 605 pide.

Lo que el enunciado no preveía:

- **La bandera en vez del prefijo, y su nombre.** El caso dejaba el cómo «por medir». Se eligió la bandera porque el
  prefijo choca con los permisos según la documentación, y la bandera es argv y no depende de cómo matchee cada runner.
  Se llama `--runner-id` porque `--runner` ya existe en `init` con otro sentido, `claude|codex|…` (`args.js:22`,
  `ops.js:167`). La revisión 1 comprobó que las dos conviven: con `init … --runner claude --runner-id x`, cada una lee
  lo suyo.
- **`runner` y `wipFile` obligatorios en `CONTEXT`** (C1 de la revisión 1). Con `runner` opcional, si el transcriptor de
  Triage lo omitía, el id lo fijaba la primera relectura que lo trajera, que podía ser justo una corrida sin el `cd`.
  Era el defecto del caso por otra puerta (`606-rv-lazy.js`: desde la segunda tarea, todo con `/otro/cwd`). Ahora la
  primera lectura con `readOk` lo fija aunque llegue vacío, y con el mismo arnés ningún comando lleva la bandera
  (`606-rv-lazy-after.txt`). `wipFile` opcional nombraba el plan `undefined`. La revisión 2 comprobó que el motor emite
  los dos siempre, también sin WIP.
- **`declare` y `fromFlag`, y los mensajes de `lines.js`** (N2 de la revisión 1). Con el id por la bandera, los errores
  de línea mandaban a «sacá la variable» a quien no había exportado ninguna. Ahora nombran la vía por la que llegó, y
  con las dos a la vez nombran la bandera, que es la que manda. La revisión 2 comprobó que `declare` corre una vez por
  proceso (`ops.js:270`) y que nadie más lo llama.
- **El rechazo del salto de línea.** Un id con `\n` inyecta campos en el frontmatter de la reserva: con la versión
  anterior, `claim` con `r1\nowner: mallory` salía con 0. La bandera lo rechaza con exit 2 y sin reservar nada, y
  `autobuild` no fija un id partido (`:1021`). Con `CAUCE_RUNNER` pasa igual y es anterior a este caso (revisión 1, que
  lo probó contra `HEAD`): queda anotado abajo.

Anotado, sin arreglar. Ninguno impide entregar.

- **N3**: `--runner-id --json` toma `--json` como id, y la salida sale humana con exit 0. Es la gramática de siempre
  de las banderas con valor, y `autobuild` no la produce, porque sin id no dicta la bandera.
- **N4**: `--runner-id=foo` se rechaza como bandera desconocida, con exit 2. Va igual que las demás banderas del CLI.
- **Preexistente, de la revisión 2**: con `--line otra` sin declarar y un id de otra línea, el mensaje sugiere el id
  de `otra`, que tampoco existe. Primero se comprueba el cruce de líneas y después si la pedida está declarada. Pasa
  igual con la variable en `HEAD`.
- **N5**: la prueba del fuente sólo reconoce el literal `node tools/ops.js <nombre>`. Un comando nuevo dictado con el
  nombre en una variable no entraría en la medición. Hoy no hay ninguno.
- **Los consejos al humano siguen con la variable**: `releaseCommand` (`engine/planning/claims.js:220-221`) devuelve
  `CAUCE_RUNNER=<id> node tools/ops.js release …`, la forma que este caso evita en un agente, y `lines.js:126` y
  `engine/cli/claims.js:104` y `:147` dicen `export CAUCE_RUNNER=…`. Para una persona en su shell siguen sirviendo.
  Ofrecer `--runner-id` ahí es otra decisión, y `template/` (`AGENTS.md`, `planning/claims/README.md`, `OPERATING.md`,
  `wip/README.md`, `delivery/teamwork.md`) tampoco nombra la bandera, que hoy es lo que `autobuild` dicta y no algo que
  se le pida a una persona.
- **`CAUCE_RUNNER` con salto de línea** corrompe el frontmatter de la reserva. Es anterior, y `runner()` no valida el
  id.
- **Los otros runners**: Codex, Gemini y Antigravity no ejecutan `autobuild.js`. Gemini usa
  `automatization/runners/gemini/commands/cauce/autobuild.toml`, y Codex y Antigravity
  `automatization/shared/skills/autobuild/SKILL.md`, prosa sobre `PROTOCOL.md` sin comandos dictados. El arreglo no
  los alcanza, y no está medido si sufren el mismo desvío. Se anota acá y no en el plan de equipos, porque el defecto
  no es del modo de tareas y ningún punto del plan lo lleva. Sale como caso si una corrida de esos runners en sidecar
  lo muestra.
- **`plan-first` no ve la bandera**: sigue la excepción del 260 (Decisiones, arriba).
- **El id sale de la primera lectura.** Si ese agente la corre desde otra carpeta, la corrida entera usa ese id. Queda
  consistente **dentro de esa sesión**, pero distinto del de la instancia, y nada lo ata entre dos sesiones. En la
  corrida real de este cierre, las dos primeras lecturas dieron el id de `m1/ops`. En la corrida 3 del 605 no: build
  reintentó su primera lectura sin el `cd` y fijó `…/m1`, review fijó `…/m1/ops`, y review no encontró el WIP de build.
  Es el caso 608, que lo cierra: sin id fijado, `autobuild` dicta `--runner-root` con la raíz de la instancia, así que
  la primera lectura da el mismo id desde cualquier carpeta.
- **El `echo` del código de salida frenado por el permiso**: 23 de los 48 denegados de las dos corridas (10 en build y
  13 en review), en 20 de los 32 transcriptos con Bash. El resto, por `cd` antes de un comando de git, variables o
  texto entre comillas que no se pueden comprobar, y otras partes de comandos compuestos (`contraste-606-retry.txt`).
  Y `work/planning` creado por el Closing de review. Los dos ya se vieron en el 592, el 593 y el 601. Acá el reintento
  no movió el id.
- **Opinable, de la pasada de comentarios** (punto 12): `ops.js:260-262` y `claims.js:45-46` dan los dos la razón de
  que el id vaya al entorno. `autobuild-runner.test.js:96-97` transcribe el porqué de `autobuild.js:831-833`, y el
  encabezado de `runner-id.test.js:3-5` repite el Resumen del caso.

Lo corrido (scratchpad de la sesión, archivos `606-*` y `606-autobuild/`). El último cambio al código es de las
17:45:11 (`autobuild.js`; los demás archivos stageados, entre 17:15 y 17:43).

- **La línea de base** con `HEAD` `227ab829` en una copia, en sidecar y embebido (17:11): arriba, en «Reproducción».
- **El rojo**: las 6 pruebas nuevas contra `HEAD`, 6 de 6 rojas (`606-red-head.txt`, 17:17); la séptima, la estática,
  roja con M1; y las 4 de las correcciones de la revisión 1 contra la versión de la ronda 1, 4 de 4 rojas
  (`606-red-review1.txt`, 17:42).
- **Las sondas sin modelo con el motor final** (`606-after-*.txt`, 17:48): el mismo `runner` y el mismo `wipFile`
  desde los tres cwd. Un WIP escrito con el id y leído desde afuera: lo dice el informe del constructor, sin la salida
  guardada, y lo rehízo el contraste del cierre (`contraste-606-wip-probe.txt`). Con la bandera da
  `wip={"phase":"Build","complete":1,"pending":1}`, `claimed=true` y `task=sumar`; sin ella, `wip=null` y
  `claimed=false`, que es el control.
- **Las mutaciones** (`606-mutations.txt`, 17:47): punto 4.
- **Dos revisiones independientes** de subagentes que no construyeron: la primera (17:41), «aprobar con correcciones»,
  con C1 y N1 a N6; la segunda (17:53), sobre la ronda 2, «aprobar». Sondas `606-rv-*` y `606-rv2-*`.
- **La corrida real** (`606-autobuild/report.md`), con el motor `eaa6a48a`, de `git stash create` sobre `227ab829`.
  El índice de hoy es igual a ese árbol (`git diff --cached eaa6a48a` vacío), y el working tree también, salvo el caso
  y el CHANGELOG, escritos después.
  - `--role build`, 17:55-18:06, USD 5,95: de Triage a Commit, y paró con `review-pending` sobre el commit `77a19f1` en
    `work/sumas`.
  - `--role review`, 18:06-18:18, USD 4,04: Review con dos revisores que aprobaron, Verify, QA con la mutación `a+b` →
    `a-b` en rojo, Done con la bandera y Closing. Terminó con `{"done":["sumar"],"count":1,"hito":"sumas"}`.
  - El id fijado fue `/var/tmp/cauce-606-run/m1/ops`, igual al `export` del claim. Las 4 relecturas de build y las 2 de
    review dieron el mismo `runner` y el mismo `wipFile`, con `taken: []`.
  - En las salidas de las herramientas no aparece «otro runner», «desde otro» ni «lo tiene otro». Ningún agente leyó
    otro WIP.
  - De 54 invocaciones de `ops`, con las denegadas incluidas, 23 llevaron la bandera, y son todos los comandos que
    `autobuild.js` dicta con `runnerFlag()`. De esas 23, 11 se frenaron por el `echo` y se reintentaron, así que con la
    bandera corrieron 12. Sin ella fueron `contract` y la primera `context` (por diseño), `agents list` (no lee el
    runner), dos de `ops copy` que eligió el agente de Build (`copy --help` y la copia de la mutación) y dos de `check`
    de la sesión principal de review por su cuenta, una denegada y la que corrió.
  - Ningún `git push`, ningún `ops review` y ningún `tasks sync` en los Bash de las dos corridas. El bare quedó igual
    antes, entre las dos y después. Cero procesos huérfanos.
  - La corrida tuvo la clave `tasks`, la receta del 601. Sin la clave corrieron las sondas del CLI.
- **`npm run ci`**: punto 13.

**Sin probar:** lo que sigue.

- Que el prefijo `CAUCE_RUNNER=` no pase `Bash(node:*)` en una sesión: documentado, no verificado.
- Codex, Gemini y Antigravity: no ejecutan `autobuild.js`, y no está medido si sufren el desvío.
- Una primera lectura corrida desde otra carpeta, en una sesión real: este cierre la midió sólo con el arnés. Después
  se vio en la corrida 3 del 605, entre dos sesiones, y lo corrige el caso 608 con `--runner-root`, también sin sesión
  real.
- `autobuild` con `--line` y en embebido, en una sesión real: sólo el CLI y el arnés.
- Dos corridas de `autobuild` a la vez sobre la misma instancia, cada una con su id dictado.
- Windows.

### Lista de cierre

1. hecho: `606-baseline-sidecar.txt` y `606-baseline-embedded.txt` (17:11), con `HEAD` `227ab829` en una copia.
   Reproducen los tres `wipFile`, el «desde otro runner» y el `claim` con exit 1, y en el sidecar `--runner-id` sale
   como bandera desconocida.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: las 6 pruebas nuevas contra `HEAD`, 6 de 6 rojas (`606-red-head.txt`, 17:17); la estática, roja con M1; las 4
   de la ronda 2 contra la ronda 1, 4 de 4 rojas (`606-red-review1.txt`, 17:42). Y el contraste del cierre corrió las
   9 pruebas nuevas actuales contra `HEAD` sacado con `git archive`: 9 de 9 rojas, exit 1, por la bandera desconocida,
   el `runner` ausente y el esquema (`contraste-606-red-head.txt`). En verde, las 9 en la copia de las mutaciones
   antes de mutar, y la suite entera en el punto 13.
4. hecho: 36 de 36 rojas en una copia nueva de `ops copy`, en verde (9 de 9) antes de mutar (`606-mutations.txt`,
   17:47:56, después del último cambio al código). Son M1 y M1.0 a M1.16, la mutación declarada, y M2 a M19: la bandera
   que no llega al entorno, la vacía aceptada, `context` sin `runner`, el id sin fijar o pisado en cada lectura, sin
   citar, sin sacar comillas, la bandera no global, las cuatro de C1, el salto de línea, las cuatro de N2 y el uso
   viejo. La primera pasada del constructor dejó 9 sobrevivientes, caminos que el guion no recorre, y los cerró la
   prueba estática sobre el fuente, cerrada por defecto (R27). Ninguna sobrevive.
5. hecho: lo que se quita es que dentro de `autobuild` el id salga del cwd de cada agente. La aserción de ausencia es
   `missing(cmds)` vacío en `autobuild-runner.test.js` y en su prueba estática: ningún comando dictado sale sin el id.
   Devolver lo quitado, que es sacar `${runnerFlag()}`, la pone roja (M1 y M1.0 a M1.16). Lado a lado, `HEAD` y el
   motor final sobre el mismo banco, en «Reproducción», arriba. Sin la bandera, la salida es la de `HEAD`: la revisión
   1 comparó `context --json` sin el campo `runner`, `context` humano y `check --json`, y dieron idénticos. En la sonda
   del contraste del cierre, el control sin bandera dio `wip=null` (`contraste-606-wip-probe.txt`), y
   `runner-id.test.js:67-68` afirma que sin ella el `claim` desde afuera sigue con exit 1.
6. hecho: las sondas sin dobles en sidecar y embebido, con el motor final (17:48), y la corrida real (17:55-18:18). Lo
   viejo se fue: ninguna lectura de la corrida dio otro `runner`, ni otro WIP, ni la reserva como tomada.
7. hecho: lo que el caso pedía correr, `autobuild` real en sidecar con la sesión afuera y sin `CAUCE_RUNNER`, se corrió
   con Claude Code 2.1.332, autorizado por la persona, con el motor igual al árbol: USD 9,99 contra unos USD 7, por los
   dos roles. Los otros runners no ejecutan `autobuild.js`, y están en «Sin probar».
8. hecho: corrieron sidecar y embebido; sin la clave y con ella; con línea, con la variable y con las dos; los tres cwd;
   la bandera vacía, en blanco y partida; y los dos roles de `autobuild`. No corrió lo de «Sin probar». Son posteriores
   al último cambio al código (17:45:11) las sondas finales (17:48), las mutaciones (17:47), el ci (17:50), la revisión
   2 (17:53) y la corrida real (17:55-18:18). Son anteriores la línea de base y los rojos, que miden el motor de antes,
   y la revisión 1, cuyas correcciones revisó la 2.
9. hecho: dos de cada cosa. Tres cwd sobre la misma instancia, dos modos (sidecar y embebido), dos motores (`HEAD` y el
   final), dos roles con 32 agentes en dos sesiones que compartieron el id, y la línea con y sin la variable. Dos
   corridas de `autobuild` a la vez no corrieron: «Sin probar».
10. hecho: los dependientes. `workflows-build.test.js`, con su regex corregida. Los que leen `context --json`: `flow.js`
    y `onboard.js` copian campos por nombre, y el campo es aditivo (revisión 1). `runners-contract.test.js` contaba una
    ruta de más por un comentario, que se reescribió sin tocar el número. `line-trees.test.js`, verde con los mensajes
    nuevos. `line-scope` y `plan-first` no leen la bandera y no cambian. `verdicts.test.js`, verde. Lo que no se tocó y
    queda como estaba: `releaseCommand`, los `export` del CLI y `template/`, en «Anotado».
11. hecho: dos revisiones de subagentes que no construyeron. La primera aprobó con correcciones (C1, N1, N2 y N6), que
    se aplicaron; la segunda revisó la ronda 2 y aprobó, a las 17:53, después del último cambio al código, y no cambió
    código. N3, N4, N5 y lo preexistente de las dos están en «Anotado».
12. hecho: la pasada se hizo en este cierre, uno por uno, sobre los comentarios que agrega el diff:
    `autobuild.js:77-78`, `:140`, `:824-833`, `:840`, `:1020` y `:1057`; `args.js:14-15` y `:93-94`; `ops.js:260-262`;
    `planning.js:199`; `claims.js:45-46`; `lines.js:75`; los de `runner-id.test.js` y `autobuild-runner.test.js`.
    Ninguno es falso: el de los permisos dice «documentado y no verificado», que sigue siendo cierto para el prefijo.
    Los opinables están en «Anotado».
13. hecho: la cadena de `npm run ci` corrida a mano, sin `npm`, porque el constructor lo tenía prohibido: `check`,
    `automation check`, `integration check`, `dead-code` y `coverage.sh`, los cinco pasos del script. Con los 9 archivos
    stageados y después del último cambio al código: exit 0, 2243 de 2243 y 172 archivos en su piso (`606-ci.txt`,
    17:50). Después cambiaron sólo el caso y el CHANGELOG, y sobre eso corrieron `test/repo/issues.test.js`,
    `test/repo/language.test.js` y `test/repo/foreign-names.test.js`. `npm run ci` tal cual lo corre quien commitea,
    antes del commit.
14. hecho: el cierre recorre el caso entero, cada ítem con su destino: Prioridad, Resumen, Reproducción, Causa raíz y
    sus citas, Fix A y B, la mutación declarada, las Decisiones con 137, 152, 260, 394, 411 y 429, los cuatro
    Tradeoffs y la hipótesis del prefijo, Contexto y Relacionados. Lo que no se hace nombra dónde queda: en «Anotado» y
    en «Sin probar», con su razón.
15. hecho: nombra lo corrido con su salida, la corrida real con su costo, lo que el enunciado no preveía, lo anotado y
    la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Corregido» de 0.125.0.
