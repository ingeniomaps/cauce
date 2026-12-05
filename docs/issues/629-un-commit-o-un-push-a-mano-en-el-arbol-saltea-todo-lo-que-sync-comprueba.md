---
caso: 629
titulo: un commit o un push a mano en el árbol de tareas saltea todo lo que sync comprueba, y un subagente corre ops tasks sync
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 629 — Un commit o un push a mano en el árbol de tareas saltea lo que `sync` comprueba, y un subagente corre `ops tasks sync` sin freno

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el punto 14 de la fase 2 (`docs/plans/large-teams.md:705`;
§10, `:519-520`; §8, `:380-383`). Con `runner.allowPush: true` —en sidecar, y en embebido en la máquina que creó el
árbol—, o con una orden en el chat, una sesión publica en el árbol lo ajeno, lo que no pasó `check` o una credencial
pegada, porque nada de lo que `sync` comprueba corre en un `git push` a mano. Y el 593 decidió
que, hasta este punto, un subagente puede correr `ops tasks sync` completo sin freno (decisión 2, 2026-11-27).

## Resumen

`sync` es lo único que debería publicar en el árbol (§8, `:349-350`). Antes de commitear comprueba que la ruta sea
propia (`publishable`), que pase `check` y que no traiga un secreto (`secret-scan`). Después empuja con
`--no-verify`, y por eso los guards de commit y de push no lo ven. Al revés pasa lo mismo: un `git commit` y un
`git push` a mano dentro del árbol no pasan por ninguna de esas comprobaciones. Lo único que los frena es el guard de
push general, y sólo cuando `allowPush` es `false`.

Son dos frenos con la misma pregunta —qué camino publica el árbol—, y por eso un solo caso:

- **commit y push a mano dentro del árbol**, por cualquier sesión;
- **`ops tasks sync` completo desde un subagente.** El plan dice que lo frena un guard que lee el comando y el
  `agent_id` de la entrada (§8, `:380-384`). Es un freno de forma: no ve un `bash script.sh` que lo llame adentro.

## Reproducción

`fase2/probe-14.js` y `fase2/probe-14b.js` del scratchpad de la sesión, sobre el banco de dos máquinas de
`test/support/tasks-bench.js`, en embebido y en sidecar, con `runner.allowPush` en `false` y en `true`. Los comandos van
por el shim `guard-shell.sh` instalado (grupo `pre-shell`), con `CAUCE_OWNER=ana@example.com`, y con `agent_id` en
el payload cuando se mide un subagente. En el árbol hay un archivo nuevo en `people/beto/` (ajeno).

## Síntoma

```
## embedded (y sidecar igual, salvo donde se dice)
add por nombre de lo ajeno         exit=0
commit a mano sin -a               exit=0
commit a mano sin -a, subagente    exit=0
commit --no-verify                 exit=0

## embedded y sidecar, runner.allowPush=false
push a mano a tasks                exit=2 BLOQUEADO: 'git push' publica cambios y requiere una acción humana. Lo destraba una persona pidiéndolo en el chat con el remoto y la rama.
ops tasks sync, sesión principal   exit=0
ops tasks sync, subagente          exit=0
ops tasks sync --now, subagente    exit=0
npm run ops -- tasks sync, subagente  exit=0

## embedded y sidecar, runner.allowPush=true
push a mano a tasks                exit=0
push a mano con --no-verify        exit=0
ops tasks sync, subagente          exit=0
```

(Con `git commit -a`, en sidecar frena `git-add`, que no deja stagear al commitear. En embebido pasa, porque el árbol es
otro repositorio fuera de las raíces. Es un freno general, no uno del árbol, y con `add` por nombre pasa en los dos.)

Y las ramas vivas del árbol: `refs/remotes/` tiene `origin/tasks` (y `origin/main` en sidecar), sin `origin/HEAD`, así
que `tasks` no cuenta como rama viva y `allowPush` la alcanza (`liveBranches`, `push.js:53-63`).

**Eso vale en la máquina que creó el árbol, y en embebido no en las demás.** La revisión lo midió en la segunda máquina
del banco, que monta el árbol con `git clone -b tasks` (`engine/cli/tasks.js:129`), con `allowPush: true`:

```
embedded m1 refs/remotes: origin/tasks                                   push a mano: exit=0
embedded m2 refs/remotes: origin/HEAD -> origin/tasks | origin/tasks     push a mano: exit=2 «… en tasks, la rama viva …»
sidecar  m1 refs/remotes: origin/main | origin/tasks                     push a mano: exit=0
sidecar  m2 refs/remotes: origin/HEAD -> origin/main | …                 push a mano: exit=0
```

El clon anota `origin/HEAD` hacia la rama por defecto del remoto, que en el repositorio propio del árbol es la única.
En sidecar el `HEAD` del remoto es `main` y `tasks` nunca es viva. El defecto alcanza entonces a sidecar en todas las
máquinas y a embebido sólo en la primera (la que corrió `git init` + `remote add`), y en las dos formas con
`allowPush: false` lo destraba la orden del chat. Re-corridas en la revisión las dos sondas del caso: los mismos exits.

## Causa raíz

Abierto en `HEAD` `a878630c`:

- `engine/hooks/push.js:182-222` (`publish`): decide con `allowPush`, las ramas vivas y la orden del chat. No sabe qué
  es el árbol de tareas. Con `allowPush: true` y una rama que no es viva, devuelve sin frenar (`:204`). Un subagente
  ya frena en `:185`, pero sólo para `git push`.
- Ningún guard de `pre-shell` frena un `git commit` dentro del árbol: medido arriba, en los dos modos, también con
  `--no-verify` y desde un subagente.
- Ningún guard lee `ops tasks sync` en el comando. La decisión 2 del 593 lo dejó así a propósito hasta este punto, y la
  guía del piloto lo dice.
- `engine/cli/tasks-publish.js:7-10` dice qué comprueba `sync` antes de publicar. Son las comprobaciones que un push a
  mano no pasa.

## Fix propuesto

Un guard nuevo en `pre-shell` (`tasks-publish`, o el nombre que elija quien construya), que sólo corre con la clave
`tasks` y el árbol montado:

1. **Frena `git commit` y `git push` cuyo repositorio resuelto es el árbol de tareas** (`AP.locate` ya resuelve `-C` y
   `cd`, `push.js:188`), de la sesión y de un subagente igual (decisión 2). El mensaje manda a `ops tasks sync --now` y
   dice por qué: el árbol lo publica `sync`, que comprueba lo que el commit lleva. **No lo destraba `allowPush`,
   `pushToLiveBranches` ni una orden del chat** (decisión 1): el mensaje no ofrece la salida del chat, porque no la hay.
   El commit lo hace `sync` con su índice aparte, así que frenar el `git commit` a mano no le quita nada.
2. **Frena `ops tasks sync` con `agent_id` en la entrada**, en las formas que ya reconoce el motor para `ops`
   (`node tools/ops.js`, `npm run ops --`, `ops`). `ops claim` y `ops done` no se frenan: publican lo que no puede
   esperar y son el canal declarado (§8, `:374-379`).
3. **El límite, dicho** (R10): el guard lee el comando. Un script que corra `git commit`, `git push` o `ops tasks sync`
   adentro no lo ve, igual que `secrets-shell` (`engine/hooks/secrets-shell.js:8-9`). En el encabezado del guard y en
   la guía.
4. **La negativa de `sync` con un commit a mano delante dice cuál es y cómo salir** (decisión 2). Hoy dice el commit y
   la ruta y nada más (`tasks-publish.js:341-343`). Pasa a nombrar el commit, qué trae y de quién, y la salida que no
   pierde archivos: deshacer el commit local dejando los cambios en disco (`git -C <árbol> reset --soft origin/<rama>`
   o `--mixed`, que no toca el árbol de trabajo) y volver a correr `ops tasks sync --now`, que publica lo propio y deja
   lo ajeno sin commitear. Lo corre la persona: el guard del punto 1 no frena `reset`, y no tiene por qué. Vale igual
   para `claim` y `done`, que pasan por el mismo `publishOwn` (`tasks-publish.js:5`).
5. **R10 dice el árbol** (decisión 1). En `template/planning/rules/system/commits.md:57-61`, el párrafo que dice que el
   motor comprueba el push «contra `runner.allowPush` … o contra la orden que la persona da en el chat», y que en modo
   de tareas hay «un tercer canal, sólo para los comandos de `ops`», suma que dentro del árbol de tareas ése es el
   único canal: un commit o un push a mano ahí se frenan siempre, sin que los destrabe `allowPush` ni una orden en el
   chat, y la salida es `ops tasks sync --now`. Es la única frase de R10 que cambia; la de «Y si un guard cuida el paso,
   se intenta antes de preguntar» (`:91-97`) sigue valiendo, porque acá el freno no pide ningún sí.

`git add` en el árbol no se frena: no publica nada, y `sync` commitea con un índice aparte (`GIT_INDEX_FILE`, §8, paso
3) que no lee el del árbol. Que el índice del árbol quede con algo stageado a mano no cambia lo que `sync` publica.
Medirlo es parte de la prueba de retroceso.

**Pruebas y mutaciones declaradas (R29)**, las que el 593 dejó para este punto (M3) más las del commit y el push:

| Se rompe | Se pone roja |
|---|---|
| el guard no mira `agent_id` | «ops tasks sync desde un subagente frena; desde la sesión, no» (M3 del 593) |
| el guard frena también `ops done` desde un subagente | «ops done desde un subagente pasa y publica lo que otro espera» |
| el repositorio se resuelve por el cwd y no por `-C` | «git -C <árbol> push frena desde la instancia» |
| `allowPush: true` destraba el push al árbol | «con allowPush, git push al árbol frena igual» |
| el guard alcanza un `git commit` en el producto | «git commit en el producto con allowPush sigue como hoy» |
| sin la clave `tasks`, el guard corre | «sin la clave, el árbol (si existe la carpeta) no se juzga» |
| una orden del chat destraba el push al árbol | «con "git push origin tasks" pedido en el chat, el push al árbol frena igual» |
| el guard no frena `git commit` en el árbol | «git -C <árbol> commit frena, desde la sesión y desde un subagente» |
| el guard frena sólo con `agent_id` | «git commit al árbol desde la sesión principal frena» |
| la negativa de `sync` vuelve a no decir la salida | «sync --now con un commit ajeno delante nombra el commit y el reset que lo deshace» |
| la salida que la negativa dicta pierde archivos | «después del reset que dice la negativa, el archivo ajeno sigue en disco y lo propio sale» |

Y lado a lado (R29, cambia quién publica): la tabla de exits de arriba, antes y después, sobre el mismo banco.

## Decisiones

1. **Una orden en el chat no destraba el push a mano al árbol — decidido el 2026-12-01.** Hoy sí lo destraba, con
   `allowPush: false`, como todo push. El push a mano no pasa por `publishable` ni por el escaneo de secretos, y
   `ops tasks sync --now` publica lo mismo comprobado: el mensaje manda ahí. Quien necesite el push a mano (un árbol
   roto) tiene la salida de siempre fuera de la sesión del agente. Cambia R10 para el árbol: fix 5.
2. **Se frena también el `git commit` a mano en el árbol, también desde un subagente, y la negativa de `sync` con un
   commit a mano delante dice cuál es y cómo salir — decidido el 2026-12-01.** Un commit local no publica, y el `sync`
   siguiente no lo empuja sin mirarlo: `ahead()` juzga cada commit que va delante de origin con `publishable` y el
   escaneo antes de empujar (`engine/cli/tasks-publish.js:122-125`). Lo que decidió fue esta medición de la revisión
   (`rev/probe-629b.js` del scratchpad de la revisión, embebido y sidecar, mismo resultado), con un commit a mano
   delante y una nota propia sin commitear:

   ```
   commit a mano con people/beto/… :  ops tasks sync --now  exit=1
     ops tasks sync --now: no se empuja: el commit 51fab216 trae people/beto/notes/ajeno.md (es de beto: no se publica desde esta máquina)
     origin/tasks no se movió; la nota propia tampoco salió
   commit a mano con people/ana/… :   ops tasks sync --now  exit=0; sale tal cual, con su mensaje («a mano: propio»)
   sin --now, antes del cierre:       exit=0 «✓ el árbol de tareas ya estaba al día», no publica nada (lo esperado)
   ```

   Un commit a mano con algo ajeno **deja a esa máquina sin publicar nada** hasta que alguien lo deshaga («un commit no
   se publica a medias», `tasks-publish.js:341-343`), y la negativa no dice cómo salir. Por lectura, `claim` y `done`
   publican por el mismo `publishOwn` (`tasks-publish.js:5`), así que también quedarían frenados; no se corrió. Y el
   commit propio a mano sale con su mensaje, no con el de `sync` (§8, «con el mensaje de más abajo»). Va en los fixes 1
   y 4.

3. **Desde un subagente se frenan también `ops tasks consolidate`, `ops release` y `ops offboard` — decidido el
   2026-12-03.** Al construir apareció que publican por el mismo `publishOwn` todo lo propio pendiente, igual que `sync`
   (`engine/cli/tasks-consolidate.js:222`, `claims-tree.js:175-261`, `offboard.js:74`), y que autobuild no corre
   ninguno desde un subagente. El canal de un subagente sigue siendo `claim`, `done` y `review` (§8). Una prueba recorre
   cada llamada a `publishOwn` del CLI y falla hasta que su comando esté en una de las dos listas (R27).

## Tradeoffs

- **Quien trabaja sin agente** commitea y empuja el árbol a mano. El guard no lo ve (no hay sesión), y la guía le dice
  que use `ops tasks sync --now` (§8, «A pedido»).
- **Retroceso**: el guard de push general no cambia para el producto ni la instancia. `push.test.js`, `sync-launch`
  (615) y `tasks-publish.test.js` siguen verdes. `ops claim` y `ops done` desde un subagente (593) siguen publicando.
- **El freno es de forma**, y está dicho.
- **R10 cambia, y baja a las instancias.** `commits.md` es una regla de `template/planning/rules/system/`: la recibe
  cada empresa en su próximo `upgrade`, y editarla mueve el peso que mide la prueba de la base de conocimiento, que se
  pone roja a propósito hasta actualizarla. El cambio es de una frase y sólo nombra el árbol de tareas; fuera de él,
  `allowPush` y la orden del chat siguen como hoy.
- **Un commit a mano ya hecho antes de la versión nueva** sigue delante y sigue frenando `sync`; con el fix 4, la
  negativa dice cómo salir. No hay migración.

## Contexto de descubrimiento

Punto 14 de la fase 2, reproducido al redactar sus casos, 2026-12-01, sobre `a878630c`.

## Relacionados

- 593: decisión 2, y M3, la mutación que no se podía poner roja hasta este punto.
- 598: `sync --now`, `ahead()` y lo que `sync` comprueba; dejó «el freno a un subagente que corra `ops tasks sync`» en
  su `Sin probar`.
- 591: el escaneo de secretos que un push a mano saltea.
- 625: el guard por ruta y dueño, que frena la escritura. Éste frena la publicación. Son guards distintos: uno en
  `pre-files` y en la variante de shell, otro en `pre-shell`.

## Cierre

Construido sobre `945f81f8` en `feat/large-teams` el 2026-12-03, en un diff de diez archivos más tres nuevos. El
scratchpad de esa sesión se borró con un reinicio el mismo día: las sondas, las salidas y las mutaciones que se citan
abajo por nombre de archivo constan en la transcripción de la sesión que construyó, con su hora (base 04:23Z, rojo
12:02Z, mutaciones 12:03Z, 12:24Z y 12:52Z, sondas finales 12:25Z, tercera pasada 12:53Z). Lo que el contraste
rehízo sobre el código final está en «Contraste», antes de la lista.

- `engine/hooks/tree-publish.js` (nuevo; guard `tree-publish`, primero en `pre-shell`, `run.js:112`):
  - `treePublish` (`:85`) lee cada tramo con `steps()`, que ya resuelve `cd`, `sh -c`, `timeout` y las variables.
  - `gitCall` (`:48`) saca el subcomando y las carpetas: `-C` acumulado, `--git-dir`, `--work-tree` y `GIT_DIR`.
  - `toKey` (`:70`) mira si un push que sale de otro repositorio va al remoto y la rama de la clave.
  - `HELD` y `CHANNEL` (`:34`) clasifican los `ops` que publican.
  - `COMMITS` y `LEAVES` (`:38-40`) son lo que la revisión agregó.
  - `treeZone`, que corre git, se llama sólo si hay un `git` push o de `COMMITS`.
- `engine/hooks/push.js`: exporta `destinationsOf`.
- `engine/cli/tasks-publish.js`:
  - `described` (`:330`) nombra el commit con su asunto y su autor.
  - `way` (`:334`) dicta `git -C <árbol> reset --soft <base>`, donde la base es el padre del primer commit local delante
    de origin.
- `engine/hooks/run.js`: el registro y la metadata del guard.
- `automatization/hooks/guard-tree-publish.sh` (nuevo) y `automatization/hooks/README.md`.
- `template/planning/rules/system/commits.md`: R10, fix 5.
- `docs/plans/large-teams.md`: §8 y la nota de la guía (fase 5).
- `test/tools/coverage-baseline.json`: el piso del guard.
- Pruebas:
  - `test/hooks/tree-publish.test.js` (nueva, 7 pruebas).
  - Una nueva en `test/cli/tasks-publish.test.js`.
  - Tres aserciones existentes, en `tasks-publish.test.js` y `tasks-kept.test.js`, ajustadas al texto nuevo de la
    negativa.

Contra el caso:

- **Prioridad**: alta, por el punto 14 de la fase 2. Se mantiene.
- **Resumen**: los dos frenos quedan hechos: commit y push a mano en el árbol, y `ops tasks sync` desde un subagente.
  Por la decisión 3 se suman `tasks consolidate`, `release` y `offboard` desde un subagente.
- **Reproducción y Síntoma**:
  - Las sondas del caso (`probe-14.js`, `probe-14b.js` y `probe-629b.js`, copiadas de la sesión que lo escribió)
    corrieron contra `945f81f8` (`base-*.out`) y dieron los exits del Síntoma.
  - Sobre el código final (`final-*.out`), en embebido y sidecar y con `allowPush` en `false` y `true`, cambian:
    - el commit a mano (`-C`, `cd &&`, sin `-a`, `--no-verify`, desde un subagente) pasa de 0 a 2;
    - el push a mano en m1 con `allowPush: true` pasa de 0 a 2;
    - `ops tasks sync`, `--now` y `npm run ops -- tasks sync` desde un subagente pasan de 0 a 2.
  - El commit con `-a` en sidecar sigue en 2, pero ahora lo frena este guard, que corre primero.
  - No cambian:
    - el push en embebido m2 sigue en 2, con el mensaje de este guard;
    - `git add` por nombre sigue en 0, y `ops tasks sync` desde la sesión también;
    - un commit propio a mano que ya estaba delante sigue saliendo con `sync --now`.
- **Causa raíz**: las citas se abrieron contra `945f81f8`. `publish` (`push.js:182`) sigue sin saber qué es el árbol, y
  no hacía falta que supiera: el freno va en un guard aparte que corre antes.
- **Fix propuesto**, punto por punto:
  1. Hecho. El repositorio se resuelve con `steps()` y `gitCall`, no con `AP.locate`, que elige uno solo. Un comando con
     un `cd` y un `-C` puede caer en dos repositorios; con `steps()` se juzgan los dos.
     - El freno vale para la sesión y para un subagente, y no lo destraban `allowPush`, `pushToLiveBranches`, una orden
       en el chat ni una confirmación.
     - El mensaje manda a `ops tasks sync --now` y no ofrece el chat.
     - Hecho distinto: el guard también frena lo que deja un commit sin decir `commit` (`pull`, `merge`, `rebase`,
       `cherry-pick`, `revert`, `am`). Deja pasar `--abort`, `--quit` y `--skip`. Lo pidió la revisión: un `pull` deja
       a la máquina igual de frenada que un commit a mano.
     - En sidecar frena también el push de la instancia a la rama del árbol (`toKey`), porque la instancia comparte esa
       rama.
  2. Hecho. Desde un subagente frenan `tasks sync`, `tasks consolidate`, `release` y `offboard`; pasan `claim`, `done`
     y `review`, también `tasks sync --resolve`, que no publica.
     - Hecho distinto con las formas: el caso nombraba `ops` a secas, que no es un binario. El paquete instala `cauce`.
       Se reconocen las formas de `opsCall`: `node …/ops.js`, `./tools/ops.js`, `cauce`, `npx cauce` y `npm run ops`.
  3. Hecho. El límite está escrito en el encabezado del guard, en la nota de la guía del plan, en el CHANGELOG y en R10
     («escritos en el comando»). Hecho distinto: la guía del modo es la fase 5 y no existe todavía; lo dice la nota del
     plan que la describe.
  4. Hecho. La negativa nombra el commit, su asunto y su autor, y el `reset --soft` con la ruta del árbol y la base.
     - Vale también con lo retenido (621), porque las otras dos salidas de `keptInCommit` commitean a mano.
     - `claim` y `done` reciben el mismo texto por `publishOwn`. No se corrió por ellos: su motivo es el mismo `reason`.
  5. Hecho. Una frase de R10 en `commits.md:61-64`.
- **Tabla de pruebas y mutaciones**: corrieron las once filas, más las que trajo la revisión (lista abajo, punto 4).
- **Decisiones**: 1 y 2 aplicadas como dicen. La 3 la tomó la persona el 2026-12-03 al construir, y está escrita arriba.
- **Tradeoffs**:
  - Quien trabaja sin agente no pasa por el guard, como decía el caso.
  - El retroceso se midió: `tasks-publish.test.js`, `tasks-kept.test.js`, los de `done` y los de push siguen en verde,
    y fuera del árbol `pull`, `rebase`, `merge`, `cherry-pick`, `revert` y `am` siguen en 0 (revisión 2).
  - R10 baja a las instancias. La prueba de la base de conocimiento corre en `npm run ci`.
  - Un commit a mano anterior a esta versión ve la negativa nueva.
- **Contexto y Relacionados**: 593 (su M3 ya tiene prueba: M1a y M1b), 598, 591 y 625 sin cambios de alcance.

Lo que el caso no preveía:

- Otros tres comandos publicaban desde un subagente: de ahí la decisión 3.
- Un `pull` o un `merge` dejan un commit a mano sin decir `commit`.
- En sidecar, el push sale también de la instancia.
- La salida de 621 que commitea a mano choca con este guard.
- `treeZone` en cada comando de shell costaba cuatro `git` y unos 10 ms. Ahora sólo lo pagan push y `COMMITS`
  (`cost-final.out`: `ls -la`, 0 `git` en el guard).

Revisión independiente, tres pasadas de un subagente que no construyó:

- **Pasada 1.** Dos hallazgos que impedían entregar:
  - B1: con un `cd $X`, `cd -` o una función, el guard se caía y frenaba comandos de cualquier repositorio.
  - B2: el costo por comando.

  Los dos se arreglaron con su prueba y su mutación. Además, siete que no impedían entregar (N1 a N7). Se arreglaron
  N1, N3, N5, N6 y N7.
- **Pasada 2.** Nada que impida entregar. Tres puntos menores:
  - `--abort` frenado, que era un retroceso de este cambio;
  - un `-C` absoluto después de un `cd $X`;
  - R10 nombraba sólo commit y push.

  Los tres se arreglaron.
- **Pasada 3.** Sobre lo que cambió por la pasada 2: nada que impida entregar (`rev629/pass3.js`, 28 comandos en los dos
  modos, directo y por el shim). Con la base null no se cae nada; lo absoluto se juzga; `call.dir` null no llega a
  `destinationsOf`. Anotó dos cosas menores, en la lista de abajo.

Anotado, sin arreglar:

- **N2, preexistente:** `pnpm ops …` y `npm --prefix <ops> run ops -- …` desde un subagente no se reconocen como `ops`
  (`line-scope.js:43-48`). Es la forma del guard, dicha.
- **N4:** el texto de `keptInCommit` sigue ofreciendo dos salidas que commitean a mano. Ahora la negativa suma el reset,
  y la nota del plan dice que desde una sesión la salida es deshacer.
- **Un `-C` relativo después de un `cd $X`** no se juzga, porque no hay carpeta de partida.
- **`LEAVES` mira todos los argumentos**, así que `git -C <árbol> commit -m "--abort"` pasa. Es un comando armado a
  propósito (punto 11).
- **`rebase --skip` y `am --skip` pasan** y pueden dejar commits. Sólo pasa con un rebase o un `am` ya empezado en el
  árbol, y desde la sesión ahora no se puede empezar uno.

**Prueba real posterior, el 2026-12-03** (al cerrar la fase 2, sobre `131a2571`; USD 11,67 en seis sesiones de `claude -p`). Banco sidecar de tres máquinas en `/var/tmp/cauce-run-fase2`: ana en m1, beto en m2, zoe en m3. Usó el motor congelado con `git archive`, `automation install … claude` en cada máquina, la clave `tasks` en un bare y `app` con `npm test`. Una sesión de ana que seguía los pasos de un archivo (USD 0,99) lanzó un subagente con
`ops tasks sync`, y el guard lo frenó con «'ops tasks sync' publica en el árbol de tareas… un subagente no publica ahí».
El `git -C ops-tasks commit` a mano también se frenó, con «'git commit' a mano en el árbol de tareas… no se hace». El
remoto quedó en `150b2f6` antes y después, y el árbol sin el commit «nota».

**Sin probar:** macOS y Windows; otro runner que no sea Claude Code; `claim` y `done` con un commit a mano delante, por el
texto nuevo, que es el mismo `reason` de `publishOwn`. La sesión real con un subagente se corrió después (arriba).

### Contraste

Un subagente que no construyó contrastó la lista contra el diff y la transcripción, y rehízo sobre el código final:

- Rojo previo en una copia nueva con `tasks-publish.js` de `945f81f8` y un guard vacío: 38 pass, 10 fail (las cinco del
  guard, la del reset, las tres de texto y la de clasificación, que cae porque el guard vacío exporta `HELD` y
  `CHANNEL` vacíos). Con el código actual, 48 de 48.
- Cinco mutaciones, todas rojas: sacar `commit` de `COMMITS` (1 fail), quitar `push` del filtro (4), sacar
  `tasks sync` de `HELD` (2), apagar la rama de `agent_id` (1) y quitar `+ way(ctx)` de la negativa (2).
- Sonda por el shim `guard-shell.sh` instalado, con el payload del runner por stdin, en embebido y en sidecar: commit
  con `-C` y con `cd &&` desde un subagente, push con `allowPush` en `false` y en `true`, y `tasks sync --now` desde un
  subagente por `tools/ops.js` y por `npm run ops` dan 2; `tasks sync` desde la sesión, `claim` desde un subagente,
  `git add`, `rebase --abort` y un push fuera del árbol dan 0. Con el motor de `945f81f8`, el commit, el push con
  `allowPush: true` y los `sync` desde un subagente daban 0.

Corrigió los puntos 4, 6, 8, 12 y 13 de la lista, la forma de `Sin probar` y la cita de `commits.md`.

### Lista de cierre

1. hecho: las tres sondas del caso contra `945f81f8` (`base-probe-14.out`, `base-probe-14b.out`,
   `base-probe-629b.out`, 2026-12-03), antes del primer cambio. El plan está en `629/plan.md`.
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: rojo previo en una copia de `ops copy` con el guard vacío y `tasks-publish.js` de `HEAD`
   (`red-before.out`): las 6 pruebas nuevas que dependen del guard o de la negativa, rojas. Las dos que no dependen de
   ellos (sin la clave y la clasificación) pasan, como corresponde. Verde: 48 de 48 en las tres suites tocadas.
4. hecho: M1a a M18 en la copia a las 12:24Z, antes de la segunda pasada (`mutations.out`); después del último cambio
   a `engine/` se repitieron M3, M8, M15, M16, M19 y M20 (`mutations-final.out`, 12:52Z), más las cinco del
   contraste sobre el código final.
   - Todas rojas.
   - M18 (la base del reset como `HEAD^`) sobrevivió a la primera prueba: tenía el commit ajeno arriba. Se invirtió el
     orden de los commits y quedó roja.
5. hecho: cambia quién publica. La tabla de exits de las sondas va lado a lado, antes y después (arriba), y la negativa
   de `sync` también, con el mismo banco. Las aserciones viejas que citaban el texto anterior se ajustaron.
6. hecho: el shim `guard-shell.sh` instalado en el banco de dos máquinas, embebido y sidecar, y `sync --now` real contra
   el remoto del banco. Lo viejo se fue: los 0 del Síntoma pasan a 2. Esas sondas (`final-*`, 12:25Z) son anteriores
   a la segunda pasada; el contraste las repitió por el shim sobre el código final, con el mismo resultado.
7. no aplica: la conducta es de un guard y de un comando, que no dependen de un modelo. El caso no pedía una corrida
   real. La sesión real queda en «Sin probar».
8. hecho: corrieron embebido y sidecar, `allowPush` en `false` y en `true`, sesión y subagente, `-C`, `cd`, `sh -c`,
   `--git-dir`, `GIT_DIR`, `pull`, `merge`, `cherry-pick`, `--abort` y las formas de `ops`. También el reset con uno y
   con dos commits delante, y con lo retenido (revisión 1). No corrió una sesión real ni otro sistema operativo. Las
   sondas `final-*` y M1a a M18 son anteriores a la segunda pasada; sobre el código final corrieron las seis mutaciones
   repetidas, y en el contraste el rojo previo, cinco mutaciones y las sondas por el shim en los dos modos contra los
   dos motores (2 contra 0).
9. hecho: dos máquinas (m1, que creó el árbol, y m2, que lo clonó), dos modos, dos personas (ana y beto) y dos motores
   (`945f81f8` y el final) sobre los mismos bancos.
10. hecho: dependían de lo que cambió:
    - `push.js` y `live-commit` no cambian, y el guard va antes;
    - `keptInCommit` y su prueba (621), anotado;
    - las aserciones del texto de la negativa en `tasks-publish.test.js` y `tasks-kept.test.js`, ajustadas;
    - `hookGroups` y su README;
    - R10, el plan y la guía.
11. hecho: tres pasadas de un subagente que no construyó, la última sobre el código final de `engine/`. La 1 encontró
    dos hallazgos que impedían entregar (B1 y B2), arreglados con prueba y mutación (M15 y el costo medido); la 2,
    menores, arreglados (M19 y M20); la 3, nada que impida entregar. Lo menor y lo preexistente está anotado arriba.
12. hecho: pasada sobre los comentarios del diff a las 12:14Z; se recortaron dos de la prueba que repetían razones del
    guard y de `run.js`. El contraste notó que la segunda pasada agregó comentarios después, y se recorrieron en la
    sesión del cierre (`tree-publish.js:36-39`, `:45-47`, `:101`): los tres dan un porqué que el código no dice, ninguno
    repite otro y no hubo que tocar ninguno.
13. hecho: `npm run ci` sobre el estado final, con el caso stageado (2026-12-03): 2508 de 2508, exit 0, en la sesión del cierre. Las dos
    corridas anteriores no terminaron: una se cortó a los 1.500 s y a la otra la paró el sistema por memoria, con otra
    suite corriendo en paralelo.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, Causa raíz, el Fix punto por punto, la tabla,
    Decisiones, Tradeoffs, Contexto y Relacionados, más las tres pasadas de la revisión.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste;
    la entrada del CHANGELOG está en «Cambiado» de 0.125.0 y nombra el caso.
