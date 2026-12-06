---
caso: 615
titulo: ningún runner dispara ops tasks sync al cerrar la sesión ni al terminar un turno
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 615 — No hay hook que despegue `sync`: ni el cierre del día ni las `urgent` tienen quién los dispare

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el punto 9 de la fase 1c
(`docs/plans/large-teams.md:640-641`; §8 «Cómo se dispara», `:454-469`). El plan descartó un temporizador del sistema
(§14, 2026-11-23), así que sin este hook el cierre del día del 610 corre sólo cuando alguien escribe `ops tasks sync`.

## Resumen

§8 dispara `sync` en dos momentos:

- **al cerrar la sesión**, en el evento de fin de sesión de cada runner;
- **al fin de turno**, en segundo plano, como respaldo y donde no hay fin de sesión, si pasaron 30 minutos desde el
  último o hay una `urgent` pendiente.

El hook despega `sync` y vuelve, porque Claude Code cancela un hook de fin de sesión a los 1.500 ms y Gemini no deja
salir mientras corre (§2, punto 5, medido). No es un guard: deja el último error donde `ops context` lo muestra.

Hoy no existe ningún hook que lance `sync`. Además, de los cuatro adaptadores, **dos no instalan el evento de fin de
sesión**: Gemini, que el plan nombra (punto 9), y **también Claude Code, que el plan no nombra**. §8 dice que
`SessionEnd` está documentado en su referencia, y el adaptador de Cauce instala sólo `Stop`.

## Reproducción

Sin banco: son los adaptadores y el registro de hooks del fuente, en `HEAD` `a3ff0210`.

```
$ for f in claude/settings.json gemini/settings.json codex/hooks.json antigravity/hooks.json; do …; done
claude/settings.json: PreToolUse PostToolUse UserPromptSubmit Stop
gemini/settings.json: BeforeTool BeforeAgent AfterAgent
codex/hooks.json: PreToolUse UserPromptSubmit SessionEnd
antigravity/hooks.json: PreToolUse PreInvocation Stop
$ grep -rn "tasks sync" engine/hooks automatization/hooks automatization/runners | grep -v README
engine/hooks/machine-lock.js:34:// quien lo tiene. No frena: `ops tasks sync` no es un guard y no tiene a quién bloquear.
```

El único `SessionEnd` instalado, el de Codex, corre `guard-planning-drift.sh`
(`automatization/runners/codex/hooks.json:24-30`). Los `Stop` y `AfterAgent` corren el mismo guard o el puente de
Antigravity.

## Síntoma

Lo propio pendiente no sale al cerrar la sesión ni al terminar un turno en ningún runner. La firma desde un proceso
despegado, que el 598 dejó para acá, no se puede medir porque no hay proceso despegado.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `automatization/runners/claude/settings.json:45`: `Stop` con `guard-planning-drift.sh`, y ningún `SessionEnd`.
- `automatization/runners/gemini/settings.json:51`: `AfterAgent`, y ningún `SessionEnd`.
- `automatization/runners/codex/hooks.json:24`: `SessionEnd`, sólo con el guard.
- `automatization/runners/antigravity/hooks.json:26`: `Stop`, con `node hook.js stop`, el puente de guards.
- `engine/hooks/run.js:108-121`: los grupos de hooks son de guards. `stop` es `['planning-drift']`. Un guard no puede
  escribir en el repositorio (R26, `engine/hooks/approval.js:15-16`), y el error de uno de `stop` no frena
  (`run.js:369-372`, `CANNOT_STOP`). Por eso `sync` no puede ir ahí (§8, `:467-469`).

## Fix propuesto

Lo decidido (§8; §14, «El fin de sesión despega `sync` y vuelve», «Gemini sincroniza en `SessionEnd`» e «Intervalos
iniciales»):

1. **Un lanzador que no es un guard**: `automatization/hooks/tasks-sync.sh`, que llama a `engine/hooks/sync-launch.js`
   con el evento (`session-end` o `turn-end`). Hace esto:
   - sale con 0 en silencio si la instancia no tiene la clave `tasks` o el árbol no está montado;
   - en `turn-end`, si el último lanzamiento fue hace menos de 30 minutos y no hay una `urgent` propia pendiente (611),
     sale sin lanzar nada;
   - si no, lanza `ops tasks sync <ops-root> --background` despegado (un `spawn` de node con `detached: true` y
     `unref()`, con `stdio` a `<git-dir>/cauce-sync.log`) y sale con 0. La bandera le dice a `sync` que corre
     despegado, que es cuando espera al azar (610, decisión 1);
   - no lee la entrada del runner más que para el evento, y nunca frena ni pregunta.

   `sync` decide si publica con `due` del 610, y la espera al azar es suya. El candado ordena dos fines de sesión a la
   vez en un worktree (§8, `:462`).
2. **Los cuatro adaptadores:**
   - Claude Code: `SessionEnd` y `Stop`;
   - Gemini: `SessionEnd` y `AfterAgent`;
   - Codex: `SessionEnd`;
   - Antigravity: `Stop`, por su puente.

   `automation install`, `uninstall` y `doctor` los tienen que conocer. Que lo hagan con un evento nuevo se comprueba
   al construir. `engine/automation/config.js:126-136` (`hasHooks`) trae `SessionEnd` entre sus eventos, pero es el
   detector con que `automation check` ve si un runner tiene hooks, no lo que se instala.
3. **El último resultado queda escrito** (R28), en `<git-dir>/cauce-sync.last`: cuándo corrió, con qué evento, qué
   devolvió (`outcome`, `reason`, el commit) y si firmó. `ops context` lo muestra cuando no salió bien: «SYNC  el
   cierre de las 17:42 no se publicó: la firma falló (gpg: …); corré ops tasks sync --now en una terminal». Es el
   «deja el último error donde `ops context` lo muestra» de §8.
4. **La firma desde el proceso despegado se mide** (598, Tradeoffs; plan, punto 9), y lo que salga decide el texto del
   aviso. Las cuatro formas que hay que correr, en una sesión real con terminal:
   - gpg con la frase en caché del agente;
   - gpg sin caché, con `pinentry-curses`;
   - gpg sin caché, con un pinentry gráfico;
   - firma SSH con `ssh-agent`.

   Lo esperable, todavía **hipótesis** (no se midió): la caché y el agente SSH firman, porque el socket no depende de
   la terminal; `pinentry-curses` falla, porque el proceso despegado no tiene terminal; el gráfico depende de que
   `DISPLAY` o `WAYLAND_DISPLAY` lleguen en el entorno. Si falla, no se publica nada (598: caer a un commit sin firma
   apagaría lo que la configuración pide), y el aviso de `context` lo dice.

Sin la clave `tasks`, el lanzador sale con 0 antes de leer nada, y la salida de cada runner es la de hoy.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| el lanzador espera a `sync` | «con un sync que tarda 5 s, el hook vuelve en menos de 1,5 s y el sync termina después» |
| el lanzador no despega (sin `detached`) | «el sync sobrevive a que el proceso del hook muera con SIGHUP» |
| el fin de turno no respeta los 30 minutos | «dos fines de turno en 30 minutos lanzan un solo sync» |
| la `urgent` espera los 30 minutos | «con una `urgent` pendiente, el fin de turno lanza aunque no pasaron 30 minutos» |
| `cauce-sync.last` no se escribe | «un sync despegado que falla deja su error, y context lo muestra» |
| un adaptador pierde el evento | las pruebas de `automation install` por runner |
| sin la clave, el lanzador lee algo | «sin la clave tasks, el hook sale con 0 y no crea ningún archivo» |

**Lo que pide una sesión real**, y se pregunta antes de correrlo porque tiene costo:

- `SessionEnd` en Claude Code y en Gemini con el adaptador instalado (`-p`, y una sesión interactiva cerrando la
  terminal);
- `Stop` en Antigravity;
- las cuatro formas de la firma.

Codex no está en esta lista: medirlo pide una sesión de Codex iniciada, y si su `SessionEnd` corre fuera del sandbox
sigue abierto en §14. Se pregunta aparte, cuando haya una.

## Decisiones

1. **Decidido el 2026-11-29: Codex queda sólo con `SessionEnd`** hasta comprobar, con la referencia de la versión
   instalada, si Codex CLI tiene un evento de fin de turno. En esta corrida no se pudo, porque la tarea prohibía la
   red. Mientras tanto, quien usa Codex publica al cerrar la sesión, y lo que el cierre no alcanza lo cubre el sync
   siguiente (§8, `:439-441`).

**Se decidió acá, como construcción: se despega con `spawn` de node, `detached: true`, y no con `setsid(1)`.** El plan
dice `setsid` (`:460`), y `setsid(1)` es de util-linux, que no existe en macOS ni en Windows. En Linux, con Node 24.18,
un hijo con `detached: true` queda con pid = pgid = sid: líder de una sesión propia, que es lo que hace `setsid`. Se
comprobó con `spawn('sleep', …, { detached: true })` y `ps -o pid=,pgid=,sid=`, que dio `3475425 3475425 3475425` contra
`3475418 3475418 3475417` del padre. El motor ya lo usa (`engine/hooks/shell.js:405`,
`engine/automation/runners.js:155`). La frase del plan se corrige. macOS y Windows quedan sin medir.

## Tradeoffs

- **Un proceso que nadie mira**: si `sync` se cuelga, lo corta su tope de red (590, 120 s por comando), y el candado
  se libera por pid muerto (`engine/hooks/machine-lock.js:38-50`). Lo que muera sin escribir `cauce-sync.last` deja
  el anterior. Por eso el archivo guarda la hora: un resultado viejo se lee como viejo.
- **Procesos huérfanos en las pruebas**: un hijo despegado sobrevive a la prueba. La prueba lo espera por su pid con un
  tope y lo mata si sigue vivo. Un hijo despegado que nadie mata queda huérfano y nadie lo ve.
- **El fin de sesión con `SIGKILL`** no corre (§2, punto 5). Lo cubre el sync siguiente, y el registro del 610 conserva
  la fecha de lo pendiente.
- **Retroceso posible**: agregar `SessionEnd` en Claude Code y Gemini cambia la superficie instalada de toda instancia
  en su próximo `upgrade`. Sin la clave, el hook sale con 0 sin hacer nada. Se comprueba con `automation doctor` en un
  banco instalado antes y después, y con la salida del hook sin la clave.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`, leyendo los adaptadores contra §8. Que el
adaptador de Claude Code no tenga `SessionEnd` no estaba en el plan.

## Relacionados

- 610, la decisión de publicar que este hook dispara; 611, la `urgent` que salta los 30 minutos.
- 613 (cierre del 2026-11-30): el registro del sync despegado, el que `context` muestra, lleva el aviso de más de 3
  commits del día cuando lo publicado lo trae (`pace` en el resultado de `publishOwn`, texto de `PACE.warning`).
- 598, la firma (Tradeoffs) y `--no-verify`.
- 590, los topes y el candado del worktree.
- 622, `context` que integra antes de listar: comparte el estado de cuándo se integró por última vez.
- 610 y 622 (construidos el 2026-11-30, todavía `abierto`), lo que este caso recibe hecho y lo que le toca cambiar:
  - `ops tasks sync --background` existe: espera al azar fuera del candado, deja `waiting` en `cauce-sync.pending`,
    que `context` muestra como «LOCAL  el cierre del día sale a las HH:MM:SS», y no va con `--now` ni con `--resolve`
    (USAGE). El hook sólo tiene que lanzarlo.
  - `<git-dir>/cauce-sync.last` ya existe con otra forma: lo escribe cada `integrate` (`ST.stamp`,
    `engine/cli/tasks-state.js:129`) con `{ integrated, tried, failure }`, y `context` lo lee para su intervalo y su
    línea `ÁRBOL`. El registro del sync despegado (paso 3) se suma a ese archivo sin pisar esos campos, o va a otro.
  - Los textos de `done`, `claim` y el aviso de más de 3 dicen que el cierre lo hace «el primer ops tasks sync» pasada
    la hora (`nextClosing`, `tasks-state.js:143-146`), y el comentario de `tasks-state.js:141-142` dice que hasta este
    caso nada lo corre solo. Con el disparo, cambian.

## Cierre

Se construyó solo, sobre `bebc1963` en `feat/large-teams`, en un diff sin commitear. Los cuatro archivos nuevos están
stageados por nombre. Se cerró después del contraste del cierre, de aplicar sus correcciones y de `npm run ci` sobre
el código final. Lo del diff:

- `engine/hooks/sync-launch.js` (nuevo): `launch(root, event)` (`:28`). Sin árbol montado sale en `:33` sin tocar git ni
  archivos. El fin de turno respeta los 30 minutos (`:37`), y `urgentPending` (`:24`) es el punto donde entra la
  `urgent` del 611. El `spawn` va con `detached: true`, `stdio` al log y `unref()` (`:43-45`). `main` sale siempre con
  0, y lo que falla antes de lanzar lo dice por stderr.
- `automatization/hooks/tasks-sync.sh` (nuevo): el shim. Busca el motor con la cuarta copia de la cascada de
  `packagePath`, sale con 0 si no lo encuentra y le pasa `</dev/null` al lanzador. `engine/automation/hooks.js:35` lo
  suma a `expectedHooks()`.
- Los adaptadores:
  - Claude Code: `Stop` y `SessionEnd`, nuevo.
  - Gemini: `AfterAgent` y `SessionEnd`, nuevo.
  - Codex: `SessionEnd`.
  - Antigravity: `launchSync` en el `stop` de su puente (`automatization/runners/antigravity/hook.js:246` y `:259`).
- `engine/cli/tasks-state.js`, el registro del sync despegado: `backgroundOf` (`:161`), `noteBackground` (`:168`),
  `settleBackground` (`:181`) y `backgroundLines` (`:208`). Suma además `published` en `cauce-sync.pending` y
  `LAUNCHED_BY` (`:149`) en `nextClosing`.
- `engine/cli/tasks-closing.js:33`: `closing` envuelve a `decide` y, con `--background`, escribe lo que devolvió.
- `engine/cli/tasks-publish.js:287-293`: el rechazo de una firma fallida suma la línea `gpg:` y `passphrase`. En `:446`,
  `settle` recibe `published`.
- `engine/cli/planning.js:284-286`: las líneas `SYNC` de `context`, y `backgroundSync` en `--json`.
- `engine/cli/tasks-pace.js:75-77`: el aviso de más de 3.
- Pruebas nuevas: `test/cli/tasks-launch.test.js`, con 10, y `test/wiring/tasks-sync-hooks.test.js`, con 1.
- Lo que dependía: los textos de `claims-tree`, `done-waits` y `tasks-closing`; la cuenta de `.sh` de `wiring`; los
  hooks de Codex sin confiar, que pasan de 4 a 5, en `registration` e `instance`; tres pares de la marca de la cascada
  en `comments`; cuatro palabras en `english-words.txt`; el piso de `sync-launch.js` en `coverage-baseline.json`;
  `ownership.js`; los READMEs de hooks, Claude Code, Gemini y Antigravity; y la línea del 611.

Contra el caso:

- **Prioridad**, alta. La sostenía que sin este hook el cierre del 610 corría sólo a mano. Ese daño se fue: en las
  sesiones reales lo lanzaron Claude Code, Gemini y Antigravity (abajo). Con el caso resuelto, la condición que
  sostenía la prioridad ya no se da.
- **Resumen**:
  - Los dos momentos de §8 existen.
  - El hook vuelve antes de 1,5 s: en la sonda D, 60 ms, y el sync terminó 3.913 ms después.
  - No es un guard.
  - El último error queda donde `context` lo muestra.
  - Los dos adaptadores sin fin de sesión, Gemini y Claude Code, lo tienen.
- **Reproducción y Causa raíz**: las citas son de `a3ff0210` y siguen ciertas en `bebc1963`. La salida de la
  reproducción cambia así:
  - `claude/settings.json`: `PreToolUse PostToolUse UserPromptSubmit Stop SessionEnd`;
  - `gemini/settings.json`: suma `SessionEnd`;
  - Codex, sin eventos nuevos;
  - Antigravity, sin eventos nuevos: lanza desde el puente.

  `sync` sigue fuera de los grupos de guards de `run.js`.
- **Síntoma**: lo propio sale al cerrar la sesión y al terminar un turno. La firma desde un proceso despegado se midió
  (paso 4).
- **Fix propuesto**, paso por paso:
  1. *El lanzador*: hecho, con tres diferencias.
     - Sin la clave, no se comprueba la clave sino que el árbol esté montado: la mutación que borraba la comprobación
       explícita sobrevivía, porque `view.of` ya devuelve `tree: null` sin leer más que `ops.config.json`, y el código
       se quitó.
     - La `urgent` quedó como punto vacío para el 611.
     - No lee la entrada del runner ni para el evento. El evento viaja como argumento del comando instalado. Antigravity
       mira la entrada sólo para no lanzar si viene vacía, que es la sonda de `doctor` (abajo).

     El log es `<git-dir>/cauce-sync.log`, con una línea `— <iso> <evento>` por lanzamiento, y se vacía pasados 256 KB.
  2. *Los cuatro adaptadores*: hecho, con los eventos del caso. `install`, `uninstall` y `doctor` los conocen: lo midió
     la sonda A del constructor, antes y después, en los cuatro. Install y uninstall dieron 0, sin restos. Doctor dio 0
     en Claude, Gemini y Antigravity, y 1 en Codex con los dos motores, por el `CODEX_HOME` sin confiar del banco. La
     sonda B midió el `upgrade` de una instancia de `HEAD` (abajo).
  3. *El último resultado escrito*: hecho distinto. Va en `<git-dir>/cauce-sync.background` y no en `cauce-sync.last`.
     El texto de `context` sale de lo medido, no del que proponía el caso (abajo).
  4. *La firma desde el proceso despegado*: medida en un banco propio. Tenía un `GNUPGHOME` y un `ssh-agent` propios,
     y el proceso lo lanzó `tasks-sync.sh session-end`, despegado de verdad. Versiones: gpg 2.4.8, OpenSSH 10.2p1, git
     2.53.0 y Node 24.18.
     - gpg con la frase en caché: **firmó**. `git verify-commit` dio «Firma correcta», y el cierre llegó al remoto.
     - Firma SSH con `ssh-agent`: **firmó**, con `Good "git" signature … ED25519`.
     - gpg sin caché, con `pinentry-curses`: **falló**, con «Función ioctl no apropiada para el dispositivo». Sin
       terminal, que es lo único que tiene el proceso despegado. No publicó nada ni hizo el commit.
     - Además, SSH sin agente: **falló**, con «No private key found».
     - `pinentry-curses` con una persona en la terminal, y el pinentry gráfico con `DISPLAY` o `WAYLAND_DISPLAY`, quedan
       **hipótesis**: lo decidió la persona el 2026-11-30.

     Las tres hipótesis del caso que se midieron se confirmaron.
- **Tabla de pruebas y mutaciones**, fila por fila:
  - *El lanzador espera a `sync`*: hecho. M1, con `spawnSync`, pone roja «con un sync que tarda 5 s…». M1b, sin
    `unref()`, pone roja la de los adaptadores, donde el puente de Antigravity esperaba al sync.
  - *Sin `detached`*: hecho. M2 pone roja «el sync sobrevive a que el proceso del hook muera con SIGHUP». La repetí al
    cerrar (abajo).
  - *Los 30 minutos*: hecho. M3 pone roja «dos fines de turno en 30 minutos lanzan un solo sync». La repetí al cerrar.
  - *La `urgent`*: le tocaba a otro. La prueba se movió al **611**, con su línea en «Relacionados». Hoy no hay ninguna
    `urgent`, y una prueba sobre `urgentPending` sólo probaría un doble.
  - *El registro no se escribe*: hecho distinto, sobre `cauce-sync.background`. M4 puso rojas 3 pruebas, y después del
    cambio a `finished` y `result`, 4.
  - *Un adaptador pierde el evento*: hecho distinto. No son las pruebas de `install` por runner: es una sola,
    `tasks-sync-hooks`, que instala los cuatro y corre el comando instalado. M5a a M5e (Claude sin `SessionEnd`,
    Gemini sin el de `AfterAgent`, Codex sin el de `SessionEnd`, Antigravity sin lanzar, Antigravity lanzando con la
    entrada vacía) la ponen roja.
  - *Sin la clave, el lanzador lee algo*: hecho distinto. La mutación pasó a ser «el lanzador sigue sin árbol montado»
    (M6), que pone roja «sin la clave tasks, el hook sale con 0 y no crea ningún archivo».
- **Lo que pide una sesión real**:
  - `SessionEnd` con `-p`: hecho en Claude Code 2.1.332 y Gemini 0.63.0, dos veces. La segunda corrió sobre el código
    final (abajo).
  - La sesión interactiva cerrando la terminal: no se corrió. Lo decidió la persona el 2026-11-30, y queda en «Sin
    probar».
  - `Stop` en Antigravity: hecho una vez, con agy 1.5.14 y el motor de la primera corrida, no el final. No se repitió:
    lo decidió quien coordina el 2026-11-30, con una razón medida. Entre `95b95909` y `2a01bc76` sólo cambia
    `engine/cli/tasks-state.js` (`git diff --stat`), así que `hook.js` y `sync-launch.js` son idénticos. Y la sesión de
    agy lanzó una sola vez y publicó, así que no pasó por la rama `!published && !error`, que es lo que cambió.
  - Las cuatro formas de la firma: arriba. Se midieron desde el proceso despegado y no dentro de una sesión de runner.
  - Codex: sin sesión real, como el caso preveía. Lo decidió la persona el 2026-11-30, y queda en «Sin probar».
- **Decisión 1**, Codex sólo con `SessionEnd`: se hizo como se decidió. Sigue sin comprobarse si Codex CLI tiene un
  evento de fin de turno, porque la referencia de la versión instalada no se consultó.
- **La decisión de construcción** (`spawn` con `detached: true` y no `setsid(1)`): hecha, y el plan se corrigió en este
  cierre (`docs/plans/large-teams.md`, §8). macOS y Windows siguen sin medir.
- **Tradeoffs**:
  1. *Un proceso que nadie mira*: el registro guarda la hora (`result.at`), y una publicación propia posterior apaga la
     línea vieja (`published > result.at`, revisión 1). Un sync colgado o muerto a mitad de camino no se ejerció. El
     tope de red y el candado por pid muerto son del 590, y no se volvieron a medir acá.
  2. *Procesos huérfanos en las pruebas*: hecho. Cada prueba espera al sync por su pid, con un tope, y lo mata si sigue
     vivo. En cada tanda se contaron 0 huérfanos, salvo en la primera de mutaciones: la M1 escrita con `kill -0` se
     colgó, dejó 3 procesos y un banco, y se mataron y borraron a mano. En mi corrida de cierre también quedaron 0.
  3. *El fin de sesión con `SIGKILL`*: no se corrió. Rige lo medido en §2, punto 5, y lo cubre el sync siguiente.
  4. *Retroceso en el `upgrade`*: medido.
     - `doctor`, antes y después, en un banco instalado (sondas A y B).
     - La salida del hook sin la clave: la sonda C del constructor, la revisión 1, y la repetí al cerrar.
     - Codex, que el caso no nombraba, también cambia: ver abajo.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - El 611 tiene su línea. Cité `sync-launch.js:24` y `tasks-launch.test.js:122`, y abrí las dos en el código actual:
    son ciertas.
  - El 613: el aviso de más de 3 viaja en `result.warning`, y `context` lo muestra como `SYNC ⚠ …`. Lo cubre la prueba
    «un segundo sync despegado que no publica…».
  - El 598: la firma está medida (arriba).
  - El 590: los topes no se tocaron.
  - El 622: `cauce-sync.last` no se toca, por la decisión del registro aparte.
  - Los tres puntos que le tocaban a este caso de la nota sobre el 610 y el 622:
    - lanza `--background`: hecho;
    - el registro aparte: hecho;
    - los textos de `done`, `claim` y el aviso, y el comentario de `tasks-state.js`: hechos, con `LAUNCHED_BY` y el
      comentario de `nextClosing`.
  - El 618 y el 624 suman una línea, porque los dos dependen de que el cierre corra. El 619 no la necesita: no depende
    del disparo.

Lo que el enunciado no preveía:

- **El registro va aparte, en `cauce-sync.background`.** `stamp` reescribe `cauce-sync.last` entero con el candado
  tomado, y el lanzador escribe sin candado. Sumarle campos obligaba a leer, mezclar y escribir, y abría una carrera.
  Además, un lanzamiento que tocara `tried` movería el intervalo con que `context` integra (622).
- **`published` en `cauce-sync.pending`** (revisión 1). Un cierre en primer plano no tocaba el registro despegado, y
  cualquier ruta pendiente nueva volvía a encender un `SYNC` viejo. `stale.js` lo reprodujo. Ahora `settle` estampa la
  hora de la última publicación propia que sacó algo, y `backgroundLines` descarta lo anterior a ella.
- **`finished` y `result`** (sesiones reales y revisión 3). Con `-p`, el sync que no hizo nada pisaba el `result` del
  que publicó: la primera corrida dio `skipped` y `commit ""` en Claude Code y en Gemini. Ahora todo sync deja
  `finished`, y sólo el que intentó publicar, o no pudo ver qué publicaría, deja `result`. La revisión 3 encontró un
  retroceso de ese arreglo: un `error` viejo no se borraba. Lo reprodujo `error-stays.js`, y ahora un sync que integró
  sin error lo borra.
- **El doble lanzamiento con `-p`.** El `Stop` (`turn-end`) y el `SessionEnd` lanzan dos syncs con unos 290 ms de
  diferencia, porque el fin de sesión no mira lo reciente. El candado los ordena: uno publica y el otro sale `skipped`.
  Cuesta una vuelta de red de más, y queda anotado.
- **La firma**:
  - Git dice sólo «gpg failed to sign the data:», y el porqué viene en la línea `gpg:` siguiente, que ahora viaja en el
    rechazo.
  - `passphrase` distingue la frase que no se pudo pedir (`pinentry`, `ioctl` o `tty` en los mensajes) de otro fallo,
    como una clave sin secreto o vencida. Así el texto no atribuye todo a estar despegado.
  - La revisión 2 sacó `PINENTRY_LAUNCHED` y las líneas `[GNUPG:]` de esa regla: prueban que gpg sí pidió la frase.
  - La revisión 1 sacó el «sólo» del texto, porque afirmaba más de lo medido.
- **`signed` en un repositorio SHA-256**: la cabecera es `gpgsig-sha256`. Lo encontró la revisión 1, verificado con git
  2.53.0.
- **El evento heredado.** Un `--background` a mano heredaba el evento del último hook. Ahora el evento vale sólo si el
  pid anotado es el del sync.
- **Antigravity no lanza con la entrada vacía.** `install` y `doctor` sondean el puente con `stop` y `{}`, y sin esto,
  instalar pasada la hora de cierre publicaba el cierre del día.
- **Codex en el `upgrade`.** El hook nuevo llega sin confiar: `doctor` pasa de 4 a 5 hooks sin confiar, y Codex no lo
  corre hasta confiarlo. Está declarado en el CHANGELOG.

Anotado, sin arreglar. Ninguno impide entregar:

- **El doble lanzamiento de `-p`**: se ordena por el candado y cuesta una vuelta de red de más.
- **Carreras de lectura y reescritura** en `cauce-sync.background`, entre el lanzador de otra sesión y el sync. La
  ventana es de milisegundos, no se reprodujo, y un archivo roto se lee vacío.
- **La línea `gpg:`**: es la primera, y puede traer el user-id de la clave (un email) al registro local y a `context`, o
  no ser la causa, por ejemplo «using … as default secret key».
- **`tasks-sync.sh` no lee el stdin del runner** y le pasa `</dev/null` al lanzador. Si un runner escribe la entrada
  después de que el hook salió, le llegaría un EPIPE. Es **hipótesis**: no se reprodujo, y las sesiones `-p` de los
  tres runners no lo mostraron.
- **«No pinentry»** sale también sin pinentry instalado, y ahí `--now` en una terminal tampoco firma.
- **Un reloj que retrocede** entre una publicación y un fallo tapa el fallo hasta el siguiente sync despegado.
- **El diálogo gráfico**: si pinentry es gráfico y el sync hereda `DISPLAY`, al fin de sesión podría abrirse un diálogo
  que nadie espera. Es **hipótesis**.
- **`result.event` vacío.** Cuando el segundo lanzamiento pisa el pid, el sync que publicó pierde la etiqueta del
  evento. La segunda corrida real lo mostró en los dos runners: no miente, pero no dice «(fin de turno)».
- **Una instancia anidada** podría lanzar dos syncs, porque el lanzador no mira `CAUCE_SUBFOLDER_OF` como `run.js`. El
  candado los ordena. No se midió.
- **`signed: false` es ambiguo** cuando sólo se empujan commits locales anteriores (`commit` vacío).
- **Antigravity**:
  - se actualizó solo a 1.5.20 durante la sesión;
  - corrió un MCP global por `npx`;
  - que su `Stop` real traiga una entrada no vacía es **hipótesis** de la construcción. La sesión real de 1.5.14 lanzó
    una vez, que es lo que esa hipótesis predice.
- **No hubo sesión de control sin hooks.**
- **El piso de cobertura de `sync-launch.js`** (96 / 75 / 100) se insertó a mano, medido una vez y no tres. La razón:
  `coverage-files.js --update` reescribía 497 líneas ajenas.
- **El prompt de cierre de `autobuild`** (anotado en el 610) sigue nombrando `--now`. El texto nuevo de `done` suma
  quién lanza el cierre, y que un agente no corra `sync` al leerlo sigue siendo **hipótesis**.

Lo corrido (scratchpad de la sesión: `evidencia-615.md`, `615-builder-report.md`, `615-review-{1,2,3}.md`,
`615-sessions/` y `probes/`). Las horas son locales (UTC−5): los crudos de las sesiones las dan en UTC.

- **La línea de base**: el motor de `HEAD` sacado con `git archive` a `/var/tmp/cauce-615-base`. Las 6 pruebas nuevas
  de entonces dieron rojas: `127, no existe` y `actual []` contra `['SessionEnd','Stop']`. No quedó la hora, y no hay un
  plan aparte del «Fix propuesto».
- **Las mutaciones de la construcción**: de M1 a M8, 13 rojas, en una copia de `ops copy` en `/var/tmp`, que dio 6 de 6
  verdes antes de mutar. Después vinieron las de cada revisión, en copias verdes antes de mutar:
  - revisión 1: de C1 a C5, más P1 y P2, rojas, y M4, M6, M7 y M8 otra vez;
  - revisión 2: R1 y R2;
  - sesiones reales: S1 y M4;
  - revisión 3: la de no borrar el error, con 10 de 10 verdes antes.
- **Las sondas del constructor**: C, sin la clave; D, con la clave y gpg real; y A y B, de `install`, `doctor`,
  `uninstall` y `upgrade`. Más `stale.js` (16:41) y `error-stays.js` (17:28). También `TZ=Asia/Kolkata` sobre la
  versión de la revisión 1, no la final: 62 de 62 en las suites del árbol, y la cadena de ci, 2418 de 2418. La
  revisión 3 corrió `tasks-launch` en Kolkata, 9 de 9, antes de su propio arreglo.
- **Tres revisiones independientes**, de subagentes que no construyeron:
  - la 1 (16:46) aprobó con correcciones: el `SYNC` viejo y el «sólo»;
  - la 2 (17:04) aprobó con una: `PINENTRY_LAUNCHED`;
  - la 3 (17:30) aprobó con una: el `error` viejo.

  El arreglo de la 3 cambió `tasks-state.js` a las 17:30:58, y su prueba, a las 17:32:43. Es el último cambio de
  conducta. Lo revisó quien coordina leyendo `tasks-state.js:172-200`.
- **Las sesiones reales**:
  - La primera, de 17:16 a 17:20, con el motor `95b95909`. Su único cambio contra el final es `tasks-state.js`.
    - Claude Code: exit 0, volvió en 2,49 s, dos lanzamientos y el `result` `skipped`. USD 0,496.
    - Gemini: exit 0, 8,56 s, igual que Claude Code.
    - Antigravity: exit 0, 14,76 s, un lanzamiento, `published` `cd63b4ec`.
    - En los tres, el bare recibió `publish ana: 1 note (day close)`.
  - La segunda, de 17:37 a 17:38, con el motor `2a01bc76`. `git diff 2a01bc76 -- engine automatization` contra el árbol
    de trabajo dio vacío: es el código final.
    - Claude Code: exit 0, volvió en 2,19 s, con el sync vivo al volver. Dos lanzamientos a 290 ms; el `result` quedó
      `published` `4114d8f1` y el `finished`, `skipped`. USD 0,496.
    - Gemini: exit 0, 16,10 s, `published` `436a6da6`, sin costo informado.
    - En los dos, un solo commit `(day close)` y el árbol limpio.

  Lo que desmentía el arreglo era un `result` `skipped` o dos commits, y no apareció. Huérfanos: 0.
- **La cadena de ci a mano**, sin `npm` y con lo nuevo stageado, después de la revisión 3: los cuatro pasos de
  `check` y `dead-code` dieron 0, y `coverage.sh` dio 2420 de 2420 y 183 archivos en su piso. El informe del
  constructor es de las 17:36.
- **Lo que corrí al cerrar**, de 17:40 a 17:42, con el código final:
  - `notasks.sh` sobre `HEAD` (`git archive`) y sobre una copia de `ops copy`, en `/var/tmp/cauce-615-close-71zb`.
    `HEAD` dio cada guard `0 "" ""` y `agy stop` `{"decision":"stop"}`. El final dio lo mismo, más cada
    `tasks-sync.sh turn-end/session-end` en `0 "" ""`. En los dos, «files unchanged» y ningún `cauce-sync*`.
  - En la copia, `tasks-launch` y `tasks-sync-hooks` dieron 11 de 11 verdes (`615-close-green.txt`).
  - M2, `detached: false`, puso roja «el sync sobrevive… SIGHUP» (`615-close-m2.txt`).
  - M3, el fin de turno comparado contra 0 ms, puso rojas «dos fines de turno en 30 minutos…» y «launch dice qué
    hizo…» (`615-close-m3.txt`).
  - Restauré el archivo (`cmp` igual), borré la copia después de leer la ruta resuelta, y quedaron 0 huérfanos.
- **La pasada de comentarios de quien cierra** encontró la razón «un hijo despegado sobrevive a la prueba» en las dos
  pruebas nuevas. Quien coordina la dejó sólo en `test/cli/tasks-launch.test.js:3-5`, y
  `test/wiring/tasks-sync-hooks.test.js:20` remite allá («el porqué, en `tasks-launch.test.js`»). El cambio es de las
  17:48 (`stat`), y `comments`, `language` y `repo` dieron 23 de 23 después.
- **El contraste del cierre** (`contraste-615.md`, de 17:50 a 18:05), de un subagente que no construyó ni cerró, sobre
  el código final:
  - `tasks-launch`, `tasks-sync-hooks`, `tasks-closing` y `repo/issues` dieron 43 de 43 en la hora local, y también
    43 de 43 con `TZ=Asia/Kolkata` (04:21 del 1 de diciembre; `contraste-615-tests-kolkata.txt`).
  - Las dos pruebas nuevas, contra `HEAD` por `git archive`, dieron 11 de 11 rojas (`contraste-615-red-head.txt`).
  - En una copia verde antes de mutar (11 de 11), cuatro mutaciones quedaron rojas (`contraste-615-mutations.txt`):
    - K1, un `skipped` escribe el `result`;
    - K2, el `error` viejo no se borra;
    - K3, sin `unref()`;
    - K4, sin `published > result.at`.
  - `notasks.sh` repetido coincide (`contraste-615-notasks-{head,final}.txt`).
  - Encontró siete correcciones, que se aplicaron en este cierre, en el plan y en el CHANGELOG: el comentario movido; el
    punto 9; la versión de cada corrida en Kolkata; Antigravity sin repetir; el paréntesis de Gemini y «salvo Codex» en
    §8 del plan; la línea `SYNC` en el CHANGELOG y la guía; y los 290 ms.
  - Las versiones de los runners de las sesiones (Claude Code 2.1.332, Gemini 0.63.0, agy 1.5.14) salen sólo de
    `report.md`, transcrito por quien coordina: no están en los crudos.
- **`npm run ci`** sobre el código final, ya con el comentario movido, de 18:00 a 18:02: exit 0, 2420 de 2420 y 183
  archivos en su piso (`615-npm-ci.txt`).

**Sin probar:** lo que sigue, con quién decidió dejarlo así cuando lo decidió alguien.

- Codex en una sesión real, y si su `SessionEnd` corre fuera del sandbox. Lo decidió la persona el 2026-11-30: se
  pregunta aparte cuando haya un Codex con sesión iniciada.
- La sesión interactiva cerrando la terminal, en Claude Code y en Gemini. Lo decidió la persona el 2026-11-30.
- Antigravity sobre el código final: decidido por quien coordina el 2026-11-30, con la razón medida de arriba.
- `pinentry-curses` con una persona y el pinentry gráfico.
- macOS y Windows.
- `SIGKILL`.
- Un sync colgado o muerto a mitad de camino.
- Las carreras del registro.
- La instancia anidada.
- El EPIPE.
- Una sesión de control sin hooks.

### Lista de cierre

1. hecho: el rojo de las 6 pruebas nuevas contra el motor de `HEAD` (`git archive`, `/var/tmp/cauce-615-base`), con su
   salida en el informe del constructor; no quedó la hora, y el plan es el «Fix propuesto» del caso.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: rojas contra `HEAD` y las de cada revisión contra la versión anterior; en verde, 2420 de 2420 en la cadena de
   ci y 11 de 11 en la copia de cierre (`615-close-green.txt`).
4. hecho: las 13 de la construcción, las de las tres revisiones y las de las sesiones, todas rojas; la que sobrevivía
   (borrar la comprobación explícita de la clave) se contestó quitando ese código. Al cerrar, M2 y M3 sobre el código
   final, rojas.
5. hecho: lo que se reemplaza es el texto de `done`, `claim` y el aviso de más de 3; las aserciones de `claims-tree` y
   `done-waits` anclan la frase entera, rojas con C5. Sin la clave, la salida de cada runner, lado a lado contra `HEAD`
   (sonda C, revisión 1 y `notasks.sh` al cerrar), es idéntica salvo las líneas nuevas en `0 "" ""`.
6. hecho: sondas C y D con el CLI, git y gpg reales en bancos de `/var/tmp`, y las sesiones reales; lo viejo se fue: el
   bare recibe el cierre sin que nadie escriba `ops tasks sync`, y el `result` ya no queda `skipped`.
7. hecho: sesiones reales con `-p` de Claude Code y Gemini, la primera sobre `95b95909` y la repetida sobre el código
   final (`2a01bc76`), y Antigravity sobre `95b95909`, que no se repitió por decisión de quien coordina el 2026-11-30
   (sólo cambió `tasks-state.js`, en una rama que esa sesión no recorre); Codex y la sesión interactiva los decidió no
   correr la persona el 2026-11-30, y están en «Sin probar».
8. hecho: corrieron `-p` en tres runners, el comando instalado con su payload, la firma en cuatro formas, sin la clave,
   `upgrade`, dos syncs a la vez y `TZ=Asia/Kolkata` (sobre lo final, en el contraste); no corrieron la sesión
   interactiva, Codex, `SIGKILL` ni el pinentry gráfico. La segunda sesión real, las mutaciones del cierre y las del
   contraste son posteriores al último cambio de conducta; la sesión de Antigravity no, y no se repitió por decisión
   de quien coordina, con la razón medida de arriba.
9. no aplica: a dos máquinas no, porque el lanzador y el registro son por worktree y ninguna prueba del 615 usa la
   segunda máquina del banco. Lo que coordina acá son dos syncs en el mismo worktree, y eso corrió: la prueba «un
   segundo sync despegado que no publica…» y los dos lanzamientos de `-p` en Claude Code y Gemini.
10. hecho: se corrigieron `claims-tree`, `done-waits`, `tasks-closing`, `wiring`, `registration`, `instance`,
    `comments`, `english-words.txt`, `ownership.js`, el comentario de `nextClosing`, los READMEs, el 611, el plan
    (puntos 8 y 9, §8, la guía y §14), dos frases del CHANGELOG que decían que nada lanzaba el cierre, y el 618 y el
    624. El prompt de `autobuild` queda declarado (anotado).
11. hecho: tres revisiones independientes (16:46, 17:04, 17:30), cada una aprobada con correcciones que se hicieron con
    prueba roja y mutación; la corrección de la tercera la revisó quien coordina leyendo `tasks-state.js:172-200`.
12. hecho: la pasada del constructor sobre el diff, y la de quien cierra sobre los comentarios que agrega el diff final
    (`git diff HEAD | grep -cE '^\+\s*(//|#)'`: 53 en `engine`, 10 en `automatization` y 34 en `test`); encontró una
    razón repetida en las dos pruebas nuevas, que quien coordina dejó en un solo lugar a las 17:48 (23 de 23 en
    `comments`, `language` y `repo`, en el contraste).
13. hecho: `npm run ci` sobre el código final, ya con el comentario movido, de 18:00 a 18:02: exit 0, 2420 de 2420 y
    183 archivos en su piso (`615-npm-ci.txt`). Antes, la cadena a mano, 2420 de 2420.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Causa raíz, Síntoma, los cuatro pasos del Fix, la tabla
    de pruebas y mutaciones, «Lo que pide una sesión real», las dos decisiones, los cuatro Tradeoffs, Contexto y
    Relacionados.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
