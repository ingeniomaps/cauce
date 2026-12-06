# Plan — el árbol de tareas compartido

Estado: **en construcción** (propuesto el 2026-11-23). Hecha la fase 0, construidas las tandas 1a y 1b, y completa la
1c el 2026-12-01 con los casos 618, 619 y 624; sigue la fase 2, los guards. Cada fase de «Qué construir» entra como
casos propios en `docs/issues/` cuando se tome; el paso 1 de cada caso —reproducir contra el fuente— es donde se
encuentran las interacciones con el motor que este documento no alcance a ver.

Está escrito en el modelo de Cauce: hitos (`backlog/<hito>.md`), tareas con slug, `(depende: slug)`, `claims/<hito>.md`,
`done/<slug>.md`, las secciones de inbox y `human/`. Los nombres nuevos van en inglés porque los lee el código
(`AGENTS.md`, Convenciones); el vocabulario que ya existe en disco, como las secciones `deuda/` o `propuestas/`, no se
traduce de paso.

## 1. Para qué

Que un equipo que crece hasta sesenta personas o más, trabajando muy rápido con agentes, comparta la cola, los reclamos,
lo hecho, el INBOX y las acciones humanas en tres alcances —global, de equipo y personal— sin conflictos de git, con
un commit al día por persona como base y unos pocos más cuando otro espera algo (sección 8). En modo sidecar empieza en
una rama y pasa a un repositorio propio al crecer; en modo embebido es un repositorio propio desde el primer día
(sección 4).

**Da vuelta una recomendación de hoy.** `template/planning/delivery/teamwork.md:291-298` dice «No se escala por archivo:
se escala por instancia» y, para más de 20 personas, una instancia por equipo. La alternativa que conserva esa
recomendación es seguir con una instancia por equipo y hacer que la cola y `(depende:)` lean entre instancias —hoy no lo
hacen: `ready` mira sólo el `done/` local (`engine/planning/state.js:85`)—. Se descartó por dos costos que esa
alternativa no saca:

- **La capa de la empresa se mantiene N veces:** reglas, cargos, guards, glosario y versión de Cauce viven en cada
  instancia, y la que se atrasa no falla, sólo diverge.
- **Quien está en dos equipos trabaja en dos instancias:** dos colas, dos carpetas, dos sesiones, sin vista común.

Leer entre instancias resolvería las dependencias, no esas dos cosas. Con el modo de tareas la recomendación pasa a ser
una instancia y un árbol de tareas partido por alcance; `teamwork.md` se reescribe diciendo que es una reversión y por
qué (fase 5).

**Es opt-in.** Sin la clave `tasks` en `ops.config.json`, una instancia trabaja exactamente como hoy. Todo lo de
`template/` baja a cada empresa con su `upgrade`, y esto no se le puede imponer a una de una persona.

**No es un cambio chico.** El motor supone una sola raíz de planning, con la instancia como su padre: `snapshot(root)`
lee épicas, hitos, `done/`, WIP, inbox y reclamos de un mismo lugar (`state.js:12-22`), la cola se arma con `BACKLOG.md`
y `backlog/*.md` de esa raíz (`engine/planning/backlog.js:21-31`), y el motor sube a la instancia con `root/..` en 43
lugares (`grep -rnE "path\.(join|resolve)\(root, '\.\.'\)" engine automatization template/tools | wc -l`, el
2026-11-23), entre ellos la evidencia de `ops done` (`engine/cli/done.js:91`). En modo de tareas los datos salen de dos
repositorios y tres alcances: hace falta una vista compuesta (sección 6).

## 2. Lo que se mide antes de construir (R20)

Se mide el modelo de la sección 8: el reclamo de hitos y lo que otra persona espera salen en el momento, y todo lo demás
al cierre del día. Las corridas de los modelos anteriores y de qué salió cada cambio están en el anexo. Con lo medido el
2026-11-23 la hipótesis no se refuta mientras no más de una de cada diez acciones humanas sea urgente; con tres de cada
diez, el total diario se pasa (punto 4).

- **Hipótesis:**
  - con sesenta personas, del orden de 100 a 150 commits diarios en el árbol de tareas, con una mediana de 1 a 2 por
    persona;
  - ningún conflicto fuera de `claims/` y de las excepciones declaradas;
  - ningún trabajo perdido, también con la misma persona en dos máquinas;
  - contra GitHub, la ráfaga del cierre del día de las sesenta personas, repartida por la espera al azar, termina en
    menos de 10 minutos, y un reclamo fuera de la ráfaga tarda menos de 10 segundos.
- **Qué la refuta:**
  - un conflicto fuera de `claims/` y de las excepciones;
  - una nota perdida o duplicada, o una tarea cerrada por quien no tiene su hito;
  - un p95 de reclamo de más de 10 segundos fuera de la ráfaga;
  - una ráfaga de cierre que no termina en 10 minutos;
  - una mediana de más de 3 commits por persona, o más de 150 commits diarios con sesenta personas.
- **Cómo se mide:** `sync` no existe todavía, así que se mide con un script de git que lo imita: commit con índice aparte,
  integración con `merge-tree`, push con reintento, y al final, sobre el remoto, las comprobaciones de integridad, vistas
  en rojo con una mutación cada una.

**Lo medido (2026-11-23, anexo):**

- **En local, el modelo de la sección 8 no se refuta:** 139 a 145 commits para sesenta personas, mediana 2, sin
  conflictos fuera de `claims/` y sin pérdidas. Con la mitad de esperas entre personas, 107 a 115 y casi la mitad de
  las personas con un solo commit.
- **Contra GitHub, el primer modelo** —que publicaba cada reclamo y cada cierre de tarea— midió el techo de una rama: del
  orden de 0,4 actualizaciones por segundo, y a ritmo comprimido el p95 llegó a 98 segundos. Ese techo decide la espera
  al azar del cierre y la señal de escala (secciones 8 y 12). La ráfaga del modelo vigente contra GitHub está abajo
  (punto 1).

**Lo que faltaba, medido el 2026-11-23 (anexo):**

1. **La ráfaga del cierre contra GitHub no la refuta.** Con la espera al azar de 0 a 300 s, las sesenta publicaciones
   terminaron 293 s después de la hora de cierre, con un p95 de 6,0 s por publicación y a lo sumo 2 reintentos. Los
   reclamos fuera de la ráfaga tardaron 2,1 a 2,4 s, sobre sólo 10 reclamos sueltos: el reclamo bajo concurrencia se
   mide en el piloto. Sin espera, la cola se vació antes (141 s), pero cada publicación
   esperó hasta 129 s y reintentó hasta 54 veces: la espera no acorta el total, reparte la carga.
2. **Dos máquinas por persona:** con el paso 5 de la sección 8, 0 líneas y 0 archivos perdidos en tres corridas, con 18 a
   23 archivos retenidos y juntados a mano —unos 2 por persona y por día, porque el banco escribe la misma nota desde las
   dos máquinas—. Por eso `notes/` lleva un archivo por máquina (sección 5). Con el paso 5 viejo —bajar sólo lo ajeno— se perdieron 149 a 152 de 294
   líneas y 48 a 51 de 106 archivos: la otra máquina publicaba como borrado lo que nunca había bajado.
3. **Varias sesiones en el mismo worktree y una máquina sin red:** 0 pérdidas, también con dos máquinas y dos sesiones
   por máquina a la vez. Sin el candado por worktree, 20 de 30 sesiones murieron al pisarse `FETCH_HEAD`.
4. **Los supuestos contra la instancia de referencia (30 días):** casi todo el trabajo es de una sola persona, así que
   «otra persona espera» no se puede medir ahí. Da 13 cierres por día activo (mediana 15), el 1 % de los cierres con una
   tarea abierta que dependía de él, y 6,35 acciones humanas por día, dirigidas a un rol y no a una persona. Con esas
   tasas en el banco: si ninguna acción humana es para otra persona, mediana de 1 commit por persona y máximo 4; si todas
   lo son, mediana de 8 a 9 y máximo 15. **Las acciones humanas para otra persona eran lo que decidía el número**, y
   por eso sólo sale en el momento la que bloquea (`urgent: true`, sección 14). Con esa regla y las mismas tasas: si
   una de cada diez es urgente (unas 0,65 por persona y por día), mediana 2 y máximo 5 a 6; si tres de cada diez (unas
   2 por día), mediana 3 y máximo 7, con 205 commits diarios: pasa el tope de 150 de la hipótesis. Cuántas bloquean de
   verdad no sale de ningún dato, y las tasas vienen de una instancia de casi una sola persona: se mide en el piloto, y
   `ops` muestra cuántas `urgent` pone cada persona (sección 8).
5. **`SessionEnd`:**
   - **Claude Code 2.1.330** lo corre en `-p` y en sesión interactiva al cerrar la terminal (`SIGHUP`) o con `SIGTERM`,
     y no con `SIGKILL`. Cancela el hook a los 1.500 ms (`SESSION_END_HOOK_TIMEOUT_MS_DEFAULT`, ajustable con
     `CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS`). Un proceso despegado con `setsid` sobrevive a la salida: corrió sus 40 s.
   - **Gemini CLI 0.63.0** lo corre en `-p` y **bloquea la salida mientras el hook corre**, hasta su tope de 60 s.
   - Por eso el hook de fin de sesión sólo despega `sync` y vuelve (sección 8).

- **Una referencia, no una refutación:** la historia de una instancia real de cuatro personas en 30 días (1.709 commits,
  15 merges, ninguno con resolución a mano), que trabaja con una rama por persona y push directo. No usa este mecanismo.
- **El peso del clon:** mientras `tasks` viva en el repositorio de ops, cada clon trae su historia. Es una de las señales
  para pasar a repositorio propio (sección 12).

## 3. Quién es «yo»

- La persona sale de `CAUCE_OWNER` si está definida —pisa siempre al email— o de `git config user.email`
  (`engine/planning/claims.js:39-42`). `CAUCE_OWNER` no siempre es un email: puede ser un handle con nombre.
- Un registro de personas y equipos, `organization/people.json` en ops, traduce cualquiera de esos valores a la clave de
  la persona, su carpeta de `people/`, sus `teams/` y su login de GitHub, y admite varios valores por persona para quien
  cambia de email, quién lidera cada equipo y lo global (`leads`) —el rol que usan las excepciones de la sección 7,
  `ops offboard` y soltar un reclamo viejo— y los roles a los que se dirige una acción humana (`roles`, por ejemplo
  quien aprueba un cambio en producción). No se llama `team.json`: ese nombre y `teams/` en la raíz de la instancia son los que Cauce retiró a
  favor de `flow.json` y `flows/` (`engine/cli/instance.js:164-183`).
- **La clave de cada persona no es su nombre.** Dos personas pueden llamarse igual; la clave se elige una vez al
  registrarla, por defecto su login de GitHub —que es único—, y no cambia aunque cambien el nombre, el email o el login.
  Es la que va en `people/<person>/`, en `line/<person>-<line>`, en el campo `owner` y delante de los archivos de los
  alcances compartidos. `check` exige que sea única, en minúsculas y sin puntos —el punto separa a la persona del nombre
  del archivo—; el nombre para mostrar va aparte.
- **`owner` cambia de significado,** del email o `CAUCE_OWNER` a la clave de la persona: hoy se obtiene en
  `engine/cli/claims.js:51` y `engine/cli/planning.js:210`, y se compara por igualdad en `claims.js:91` y `:148` y en
  `planning.js:302`. Cambiar quién es «yo» es una
  quita (R29): cada consumidor se lista y se compara la salida de antes y la de después (fase 1).
- La rama `line/<person>-<line>` no se lee nunca al revés: la persona y la línea salen de la declaración en
  `people/<person>/lines/<line>.json`. Pero dos parejas pueden dar el mismo nombre (`ana-b` con `x` y `ana` con `b-x`):
  al declarar una línea, `ops` comprueba que ninguna otra declaración del árbol ni ninguna rama del remoto dé ese
  nombre, y se niega diciendo con cuál choca.
- **Un `owner` que el registro local todavía no conoce es un aviso, no un error:** el registro entra a ops por PR, y una
  persona nueva publica en el árbol antes de que todas las máquinas bajen el merge. Frenar ahí dejaría sin sincronizar a
  todos los que no lo bajaron.
- Sin registro, el árbol de tareas no arranca: el guard de rutas y lo que stagea `sync` dependen de saber quién es quién.
- **La identidad es declarada** (sección 10): nada impide hoy, del lado del servidor, que alguien se presente como otro.

## 4. Dónde vive

Lo decide el modo de la instancia; el tamaño del equipo decide sólo cuándo una sidecar pasa a repositorio propio.

- **En modo sidecar,** una rama `tasks` **huérfana** en el repositorio de ops —sin historia común con `main`, con un solo
  árbol: el de tareas—, montada como worktree aparte (`git worktree add --orphan -b tasks <ruta>`). `--orphan` pide git
  2.42 o más nuevo (documentado en sus notas de versión). Al crecer, pasa a repositorio propio (sección 12).
- **En modo embebido,** un repositorio propio desde el primer día, con el worktree al lado del checkout del producto
  (`<repo>-tasks/`): la rama viviría dentro del repositorio del producto, con cientos de commits diarios que bajaría cada
  clon y que, nacida de `main` con su `.github/`, dispararía sus workflows sin filtro de rama.
- **Se crea con un commit inicial,** su `.gitignore`: antes del primer commit `git branch tasks/x` todavía se crea, y el
  choque aparece recién después. Al crearla, y al moverla, se comprueba que el remoto no tenga ya ramas `tasks/*`, y al
  montar el worktree en cada máquina, que tampoco las tenga el clon, ni locales ni de seguimiento (`origin/tasks/x`):
  con una de ésas el `fetch` de `tasks` falla.
- **El nombre:** no `work`, porque git no deja tener `work` y `work/<persona>` a la vez y hay instancias con
  `work/<persona>`. `tasks` impide a su vez ramas `tasks/*`; Cauce usa `task/<slug>`, en singular, y convive.
- **En cada máquina,** el worktree vive por convención al lado de la instancia, `<carpeta-de-la-instancia>-tasks/`, y
  otra ruta se declara **sólo** en `ops.config.local.json`: una ruta de una máquina no va en el archivo versionado
  (`engine/config/paths.js:11-15`, caso 209). El guard de límites lo trata como raíz del proyecto —hoy frenaría escribir
  ahí (`engine/hooks/boundary.js`, exenciones en `paths.js:16-36`)— y las líneas lo resuelven desde la instancia de
  origen, como ya resuelven sus raíces.
- **Lo durable sigue en ops y por PR:** roadmap y épicas, reglas, ADR, y la evidencia de `done/` consolidada.

Las comprobaciones de git de esta sección se corrieron con git 2.53.0 en un repositorio temporal:

```
git worktree add --orphan -b tasks ../t           → exit 0
git branch work         (con work/ana creada)     → exit 128: cannot lock ref 'refs/heads/work'
git branch tasks/x      (antes del primer commit) → exit 0
git branch tasks/y      (después del commit)      → exit 128: cannot lock ref … 'refs/heads/tasks' existe
git branch task/slug                              → exit 0
```

## 5. Las carpetas

```
.gitignore                         ← propio: la rama huérfana no trae el de main
claims/<hito>.md                   ← commiteado: quién tomó qué hito de un equipo o global
done/<slug>.md                     ← commiteado: lo cerrado; la consolidación lo marca, no lo borra
global/
  backlog/<persona>.<hito>.md        ← sólo quien lidera crea hitos globales
  inbox/<sección>/<persona>.<entrada>.md
  human/<persona>.<nombre>.md
teams/<team>/
  backlog/<persona>.<hito>.md
  inbox/<sección>/<persona>.<entrada>.md
  human/<persona>.<nombre>.md
people/<person>/
  backlog/<hito>.md
  claims/<slug>.md                 ← la reserva de una tarea de un hito propio o reclamado
  inbox/<sección>/<entrada>.md
  human/<nombre>.md
  lines/<line>.json
  notes/<máquina>.md               ← visible para todos; un archivo por máquina
  scratch/                         ← ignorado: sólo en su máquina
archive/<fecha>/                   ← lo cerrado
```

- `<sección>` son las de hoy: `deuda/`, `ideas/`, `propuestas/` y `lecciones/` (`template/planning/inbox/README.md:10`).
- En `global/` y `teams/` el archivo —hito, entrada de inbox o acción humana— lleva adelante la clave de quien lo creó: dos
  personas que eligen el mismo nombre no crean el mismo archivo. El id de un hito compartido es el nombre entero, con el
  prefijo. Hoy `check` avisa «renombrá el archivo» cuando una entrada de inbox no se llama como su slug
  (`engine/planning/inbox.js:46-57`): en modo de tareas acepta el prefijo.
- `teams/` dentro del árbol no choca con la migración de `teams/` a `flows/`, que mira sólo la raíz de la instancia.
- `notes/` es visible para toda la organización; lo privado va en `scratch/`. Cada máquina escribe en su propio archivo:
  la misma persona en dos máquinas no edita la misma nota (sección 2, punto 2). `<máquina>` es el id de
  `engine/config/machine.js`, el mismo que lleva el reclamo de un hito (sección 14, 2026-11-27).
- Una acción humana para otra persona va en `human/` de un alcance compartido —el equipo o lo global—, con el prefijo de
  quien la abre y un campo `for:` con la clave de una persona o un rol del registro; en `people/<otro>/` no se puede
  escribir. `urgent: true` la marca como bloqueante: sale en el momento (sección 8); sin esa marca, viaja en el cierre
  del día.
- **Los nombres son únicos en todo el árbol,** entre todos los alcances y equipos: los slugs de tarea entre sí, los ids de
  hito entre sí y los dos entre ellos, porque `ops claim` recibe cualquiera y `done/` y `claims/` viven en la raíz. Cómo
  se comprueba sin reservar nombres de antemano: sección 7, «Lo que todavía puede chocar».

## 6. La vista compuesta

Los comandos, `check` y los workflows leen una vista que junta ops y el árbol de tareas, con sus alcances y la unión de
`done/` (caso 567). **`root` sigue siendo el `planning/` de ops** y el árbol se suma como fuentes: medido el
2026-11-24, `snapshot` tiene 10 llamadas en 7 archivos y los 47 `root/..` del motor suben todos a la instancia, así que
ninguno deja de valer. Sin la clave `tasks`, cada lector devuelve exactamente lo de antes.

| Hoy en `planning/` | En la vista compuesta |
|---|---|
| `roadmap/`, `rules/`, `adr/` | ops, por PR |
| `BACKLOG.md`, `backlog/<hito>.md` | `backlog/<hito>.md` de los alcances que le tocan a la persona (sección 9) |
| `claims/<slug>.md` | `claims/<hito>.md` del árbol, publicado al reclamar el hito; la tarea que se toma dentro de un hito propio, en `people/<yo>/claims/<slug>.md` (sección 7) |
| `done/<slug>.md` | la unión del `done/` de ops y el del árbol (sección 7) |
| `inbox/<sección>/`, `INBOX.md` | `inbox/<sección>/` de cada alcance; el agregado se genera |
| `human/`, `HUMAN_ACTIONS.md` | `human/` de cada alcance; el agregado se genera |
| `wip/`, `.verify-log` | local, como hoy |

- `INBOX.md` y `HUMAN_ACTIONS.md` siguen valiendo en una instancia sin modo de tareas; la prohibición de agregados rige
  sólo dentro del árbol de tareas, que nace vacío.
- **`ops lines` no muestra el árbol de tareas.** En sidecar es un worktree más del repositorio de ops, y hoy
  `ops lines status` lista todos los worktrees y cuenta la distancia a la rama base (`engine/planning/lines.js:178-190`,
  `:217-232`): saldría como una línea sin planning y con miles de commits. Se filtra.
- **`ops.config.local.json` suma una clave,** la ruta del worktree. Hoy su contrato dice que de ahí se lee sólo
  `writableOutsideRoots` (`paths.js:11-15`); la ruta no es una autorización, así que entra, y su validador y esa frase
  se actualizan.

## 7. Quién escribe qué

Es la tabla que implementan el guard y `sync`: lo que no está acá, no se escribe.

| Archivo | Lo crea | Lo edita después | Lo borra o lo mueve |
|---|---|---|---|
| `backlog/<hito>.md` | quien lo planifica (`owner`) | su `owner`, **o quien lo tiene reclamado, mientras dure el reclamo** | su `owner`, **o quien lo tiene reclamado** (archivar) |
| `claims/<hito>.md` | quien toma el hito (`owner`) | su `owner` (al cambiar de máquina) | su `owner` (soltar), **o quien lidera, si está viejo** |
| `done/<slug>.md` | quien tiene el hito (`owner`), **o quien revisa la tarea en Review (`reviewer`)** | su `owner`, que escribe `status: consolidated` cuando su sync ve la entrada en el `done/` de ops | su `owner` (archivar, ya consolidado) |
| `inbox/…/<entrada>.md` | quien la anota | quien la anotó | quien la anotó, **o quien lidera el alcance, o quien edita el hito al que la promueve** |
| `human/<nombre>.md` | quien la abre | quien la abrió, **o la persona o el rol de `for:`, sólo `status`** | quien la abrió |
| `people/<yo>/…` | yo | yo | yo |
| cualquiera de una persona que se fue | — | — | **quien lidera, con `ops offboard`** |

- **El dueño está escrito en el archivo,** en un campo `owner` con la clave de la persona: en el frontmatter del hito, en
  el reclamo —que ya tiene `owner` (`template/planning/claims/README.md`)— y en la entrada de `done/`. `check` lo exige.
  El guard lo lee en local; deducirlo de `git log` en cada escritura sería caro. En inbox y `human/` lo dice el prefijo
  del nombre del archivo, o la carpeta en `people/`. «Sólo `status`» lo comprueba `sync` comparando el archivo con el del
  último sync, no el guard, que sólo ve la ruta.
- **El cierre de quien revisa.** Cerrar lo hace a menudo otra sesión que la que construyó —el revisor de
  `autobuild --role review` «la juzga y la cierra» (`autobuild.js:771`), y hoy soltar el reclamo ya lo admite
  (`engine/cli/claims.js:140-141`, caso 412)—. Con dos personas, quien revisa crea la entrada de `done/` de una tarea en
  Review con `owner` de quien tiene el hito y `reviewer` propio, y la publica como excepción declarada. La comprobación
  de integridad es que `owner` sea quien tiene el hito, no quien escribió el archivo.
- **Las excepciones en negrita** son las únicas escrituras sobre lo ajeno, y se declaran de a una (R27). Soltar un
  reclamo viejo es la de quien lidera: hoy la salida es borrarlo a mano (`engine/cli/claims.js:97`, `:161`) y el aviso de
  reclamo viejo ya existe (`engine/planning/claims.js:149`); sin ella, alguien de vacaciones bloquea su hito hasta una
  baja.
- **Un escritor por hito a la vez:** mientras un hito está reclamado, lo edita sólo quien lo reclamó —suma lo que descubre,
  reordena, lo archiva al terminar—, y quien lo planificó no lo toca hasta que el reclamo se suelte. Sin reclamo, lo edita
  quien lo planificó. Es lo que evita el choque, y es una restricción de trabajo: quien quiere sumar algo a un hito ajeno
  lo anota en el inbox del alcance y lo promueve quien edita el hito en ese momento.
- **Se reclama el hito, no la tarea.** Quien toma un hito de su equipo o de lo global publica `claims/<hito>.md` y desde
  ahí sus tareas son suyas: las toma, las cierra y las reordena sin publicar un reclamo por cada una. Un hito personal no
  se reclama: la carpeta ya dice de quién es. `ops claim` en modo de tareas recibe hitos o tareas:
  - un hito libre, o varios (`ops claim h1 h2 h3`): los reclama en un solo commit, que sale en el momento;
  - una tarea de un hito propio o ya reclamado por quien la pide: la reserva en `people/<yo>/claims/<slug>.md`, con el
    runner, sin publicar en el momento;
  - una tarea de un hito de equipo o global libre: reclama el hito entero, reserva la tarea y lo dice;
  - una tarea o un hito reclamados por otra persona: se niega y dice quién lo tiene.
  Con más de 3 hitos reclamados a la vez, `ops` avisa: reclamar es comprometerse, no reservar. El costo: un hito de
  equipo lo trabaja una sola persona, y si tiene que repartirse, su dueño lo parte en hitos, uno por persona (R17). Así,
  de quién es un release se publica cuando se toma, y una sola vez.
- **La reserva de una tarea sigue existiendo, dentro de la carpeta de la persona.** Hoy lo único que impide que dos
  runners tomen la misma tarea es el reclamo por tarea: la cola arma «ocupada» sólo con `claims/`
  (`engine/planning/state.js:58-61`), el `wip/` de otro runner no cuenta (`:54-56`) y el invariante «un runner, una
  tarea» lee los reclamos (`engine/cli/claims.js:61-66`). Por eso la reserva no pasa a `wip/`: pasa a
  `people/<yo>/claims/`, que leen igual la cola y ese invariante. Los runners de una máquina comparten el worktree y la
  ven al instante; sale del árbol con la publicación siguiente.
- **Un hito se trabaja desde una sola máquina a la vez.** El reclamo del hito dice desde cuál (`machine`), y reservar
  una de sus tareas desde otra se niega hasta que la persona lo mueve (`ops claim <hito> --here`), que reescribe el
  reclamo y sale en el momento. Así dos máquinas de la misma persona no toman la misma tarea entre publicaciones.

**Reglas:**

1. **Un archivo por cosa:** un hito, un reclamo, una entrada de `done/`, una entrada de inbox, una acción humana.
2. **Cerrar una tarea no edita su hito.** Hoy `ops done` la saca del hito y borra el archivo cuando se vacía
   (`done.js:104-106`); en un hito de equipo, dos personas cerrando tareas escribirían el mismo archivo. En modo de tareas
   la tarea cerrada es la que tiene `done/<slug>.md` —la cola ya la filtra así (`state.js:66`)— y el hito lo limpia y lo
   archiva quien lo edita en ese momento (arriba). Mientras tanto la tarea está en el hito y en `done/`, y hoy eso es un error de `check` («está en
   BACKLOG y DONE», `engine/planning/contracts.js:237`) que frenaría `planning-drift` y todo sync: en modo de tareas pasa a
   aviso, «cerrada, pendiente de archivar». **Las dos son quitas** (fase 1).
3. **Los nombres son únicos** en todo el árbol y contra el `done/` de ops (sección 5): reusar un slug ya consolidado haría
   nacer la tarea hecha (`state.js:66`).
4. **El estado va adentro del archivo** (R28).
5. **No hay listas a mano:** `INBOX.md`, `HUMAN_ACTIONS.md`, tableros e índices los genera `ops` al leer y no se
   commitean.

**Lo hecho se lee de los dos lados.** Cerrar una tarea toca los dos almacenes, y eso se resuelve leyendo la unión, no
escribiendo en los dos:

- Hecho es estar en cualquiera de los dos `done/`, el de ops o el del árbol, **activo o archivado**: leer también
  `archive/` hace que archivar no cambie nada para una máquina que todavía no bajó el merge de ops. Así lo leen la cola (`state.js:17` y `:66`),
  las dependencias (`state.js:85`, `contracts.js:108`), `check` y el guard `planning-drift`, que corre `check` en cada
  `Stop` (`engine/hooks/run.js:36-52`).
- **El cierre de la épica pasa a la consolidación.** Hoy `ops done` reescribe el frontmatter de `roadmap/<épica>` a
  cerrada cuando todas sus historias están hechas (`done.js:118-124`), y `check` da error si una épica cerrada no tiene su
  evidencia en `done/` (`contracts.js:91-94`). En modo de tareas `ops done` no toca `roadmap/` —otra quita—: la épica se
  cierra en el mismo PR que lleva su evidencia a ops.
- **La consolidación no borra, marca.** (1) Quien edita el hito lo archiva, así ninguna máquina vuelve a ofrecer sus
  tareas; (2) quien lo cerró abre el PR que lleva las entradas de `done/` y el cierre de la épica a ops, lo revisa quien
  lidera el alcance, y se mergea con squash —un commit en el `main` de ops por hito cerrado, no uno por tarea; con
  sesenta personas, unos pocos PR por día—; (3) cada dueño escribe `status: consolidated` en sus entradas del árbol cuando
  su sync ve la entrada en el `done/` de ops, sin excepción a la tabla; (4) las archiva después. El estado lo dice el
  contenido, no la presencia (R28), y el archivo sigue contando como hecho (arriba): con sesenta máquinas nadie puede
  comprobar cuál ya bajó el merge.

**Lo que todavía puede chocar, y cómo se resuelve:**

- **Dos personas reclaman el mismo hito:** el hito cuenta como tomado recién cuando el reclamo se publica. El segundo
  encuentra el del primero al integrar —ese conflicto significa algo, como hoy (`claims.js:3-7`)—, suelta el suyo y dice
  quién la tiene, antes de construir nada.
- **Dos personas crean el mismo slug el mismo día,** en hitos distintos y sin publicar: git no choca mientras los hitos
  sean archivos distintos, pero el cierre de una marcaría hecha la otra (`state.js:66`). `sync`, después de integrar,
  comprueba los nombres propios que va a publicar contra todo el árbol: si uno ya existe, no publica ese hito, lo dice,
  y la persona lo renombra. Todavía no lo vio nadie, así que renombrarlo no rompe R25.
- **Una acción humana editada por su dueño mientras otro cambia su `status`:** `sync` no la resuelve solo. Deja el cambio
  local sin commitear, integra el resto y lo dice; la persona lo junta a mano.
- **La misma persona editando el mismo archivo desde dos máquinas:** el paso 5 de la sección 8 baja lo propio que llegó
  de la otra máquina igual que lo ajeno, así que lo de una máquina no revierte en silencio lo de la otra. Si el archivo
  cambió en las dos, `sync` no elige: deja la versión local sin publicar, publica el resto y lo dice; la persona lo
  junta a mano.

## 8. El permiso y `ops tasks sync`

Son la misma frontera: `sync` es lo único que publica en el árbol, y lo hace por dentro del motor, donde los guards de
commit y de push no lo ven (el de push lee el texto del comando, `engine/hooks/push.js:32`). Por eso todo lo que esos
guards cuidan, `sync` lo comprueba él mismo.

**El permiso:**

- **La clave `tasks` es la autorización de R10** para una sola pareja, repositorio y rama —`"tasks": { "repo": "…",
  "branch": "tasks" }`—, y sólo a través de `sync`. La ruta local no va acá (sección 4).
- **Por qué la pareja y no un nombre de rama:** hoy un push a `tasks` lo alcanza `allowPush`, porque no es rama viva
  (`push.js:52-60`), pero en el repositorio propio `tasks` pasa a ser `main`, y `pushToLiveBranches` es una lista de
  nombres que vale para todos los repositorios (`push.js:192`): nombrar `main` abriría el `main` de todos. Y como las
  ramas vivas salen del `HEAD` del remoto (`push.js:45-55`), en el repositorio propio un push manual a `main` lo frena
  el guard: el único camino es `sync`, que es lo que se quiere.
- **La clave está protegida:** si un agente pudiera editarla, decidiría a dónde se empuja. Lo hace desde la fase 1a la
  confirmación de las llaves que aflojan (`engine/hooks/config-keys.js`), no `keysOf`, que sigue mirando sólo
  `runner.*`: cambiar `repo` o `branch` frena. Lo que faltaba lo dicen el caso 586 (prender el modo con `tasks: {}` no se
  confirma) y el 590 (`sync` la lee de `HEAD`, porque una escritura por shell que ningún guard ve la cambiaría en disco).
- **La decisión de destino es una función pura** que usan el guard de push y `sync`. Hoy no existe: está mezclada con el
  bloqueo dentro de `publish()` (`push.js:181-222`) y hay que separarla, que es decidir y actuar por separado (R23).
- **No `.ops-approval`:** es para una operación puntual, se coteja sin consumirse y `check` avisa mientras exista
  (`engine/hooks/approval.js:15-21`).

**Los subagentes.** Hoy el guard frena todo push de un subagente leyendo `git push` en el comando y `agent_id` en la
entrada del hook (`push.js:32`, `:184`; mensaje en `:119-121`). En `autobuild` reclama un subagente
(`automatization/workflows/autobuild.js:769`, `:1158-1159`) y cierra otro (`:2530-2537`), y el CLI no sabe quién lo lanzó:
`agent_id` llega sólo al hook (`engine/hooks/confirm.js:45-52`). Lo decidido (sección 14):

- **`ops claim` y `ops done` publican lo que no puede esperar, también desde un subagente:** el reclamo de un hito, y el
  cierre de una tarea que otra persona espera (abajo). Llevan todo lo propio pendiente en el mismo commit, van al destino
  de la clave y pasan las comprobaciones de `sync`. Lo demás —el `wip/` de una tarea, un cierre que nadie espera— no
  publica. No es una excepción dentro del guard de push, que nunca los vio: es un canal nuevo, y se declara como tal.
- **`ops tasks sync` completo no lo corre un subagente:** lo frena un guard que ve el comando en el texto y el
  `agent_id` en la entrada. Tampoco `tasks consolidate`, `release` ni `offboard`, que publican igual todo lo propio
  pendiente; `ops review`, que publica lo que otra persona espera, pasa como `done` (caso 629, decisión 3). **Ese freno es de forma** (R10: decirlo es parte de la regla): frena la invocación habitual,
  no un `bash script.sh` que lo llame adentro, igual que los otros guards que leen texto
  (`engine/hooks/secrets-shell.js:8-9`). Lo que no se puede leer en un comando lo sostienen esta regla y el review.

**Qué hace `ops tasks sync`, en orden:**

1. **Se niega** si el remoto real del worktree (URL) o su rama no son los de la clave `tasks`, o si la rama trae el aviso
   de que se movió (sección 12).
2. **Comprueba lo que va a commitear, no el árbol entero:** `check` sobre las rutas propias que cambiaron, sin un slug
   repetido, y el escaneo de secretos por contenido (sección 10). Si falla algo propio, no lo publica y lo dice; si lo que
   disparó el commit es un reclamo o algo que otro espera, eso sale solo y lo que falló queda pendiente. Lo roto de otro
   se avisa y no frena: si frenara, una sola máquina dejaría sin publicar a las sesenta. Después de integrar comprueba
   además los nombres propios contra todo el árbol (sección 7).
3. **Commitea sin tocar los archivos del árbol:** lo que la tabla de la sección 7 le permite a esta persona —lo propio y
   las excepciones—, con un índice aparte (`GIT_INDEX_FILE`), en **un** commit, con el mensaje de más abajo. Firma con
   `-S` cuando `commit.gpgsign` lo pide, porque `commit-tree` no lo respeta solo (sección 14).
4. **Integra sin tocar los archivos del árbol:** fetch, y el rebase de los commits locales —pueden ser varios, si hubo
   syncs sin red— sobre el remoto con comandos internos de git (`merge-tree`, `commit-tree`, `update-ref`), no con
   `pull --rebase`. Un `pull --rebase --autostash` reescribe el árbol mientras otras sesiones de la misma máquina escriben
   en él, que es lo que R26 prohíbe.
5. **Después actualiza las rutas que cambiaron en el remoto,** ajenas o propias —lo propio puede llegar de otra máquina de
   la misma persona—, índice y archivos juntos, para que `git status` del árbol no muestre al revés lo que llegó.
   «Modificada en esta máquina» se mide contra el árbol del último sync, antes de mover la referencia: una ruta así no se
   pisa, se dice y espera (sección 7).
6. **Resuelve los conflictos esperados:** el reclamo duplicado, soltando el propio, y el nombre duplicado, reteniendo lo
   propio (sección 7).
7. **Empuja sin los hooks de git de la instancia** (`git push --no-verify`), y reintenta si el push se rechaza por llegar
   al mismo tiempo que otro. `commit-tree` no corre hooks; el push sí correría el `pre-push`, porque `core.hooksPath` se
   comparte entre los worktrees de un repositorio (`engine/cli/lines.js:178-179` lo dice para las líneas).

**Un candado por worktree,** con otro archivo que el de máquina: ése es uno solo, `cauce-verify.lock` en el temporal del
sistema, para el gate de verify (`engine/hooks/machine-lock.js:20`), y reusarlo pondría cada `sync` detrás de una suite
entera. Se toma la parte de adquirir y liberar por pid muerto (`:38-50`) y no la de bloquear (`:52-56`), que es la
salida de un guard: un `sync` despegado no tiene a quién bloquear. Si el candado está tomado, `sync` espera hasta un
tope y sale diciéndolo; corre con `GIT_TERMINAL_PROMPT=0` y un tope de tiempo, para que un `sync` colgado en una
pregunta de credenciales no retenga el candado. Sin el candado, 20 de 30 sesiones de un mismo worktree murieron en el
banco (sección 2).

**Cuándo publica: un commit al cierre del día, más lo que no puede esperar.** Integrar —traer lo de los demás— no
commitea y corre cuantas veces haga falta. Publicar sí es un commit, y pasa sólo en tres momentos:

| Commit | Cuándo | Qué lleva |
|---|---|---|
| **Reclamo** | Al decidir qué se va a hacer | Todos los hitos que se toman, en un solo commit (`ops claim h1 h2 h3`) |
| **Algo que otro espera** | En el momento | Una tarea cerrada de la que depende una tarea abierta de otra persona, una tarea que pasa a Review (caso 601), o una acción humana para otra persona marcada `urgent: true` porque la bloquea |
| **Cierre del día** | En el primer fin de sesión o de turno después de la hora de cierre, si hay algo propio pendiente | Todo lo pendiente: cierres, reservas, notas, inbox, acciones humanas para uno mismo y las que son para otra persona sin `urgent` |

- **Cada commit se lleva todo lo propio pendiente,** no sólo lo que lo disparó: lo inmediato adelanta, no suma.
- **Reclamar varias veces en el día se puede y no es lo ideal:** lo esperado es reclamar junto lo que se va a hacer.
- **Quién espera se busca en todo el árbol,** no en la vista de quien cierra: una tarea de otro equipo o del hito
  personal de otra persona con `(depende: slug)` también cuenta. Una dependencia declarada después del cierre no la ve
  nadie hasta el cierre del día de quien cerró; quien la declara ve la tarea como pendiente y a quién preguntar.
- **Una acción humana `urgent` sale aunque nadie corra un comando:** las escribe el agente como archivos
  (`automatization/shared/human.js`), y quien trabaja sin agente, a mano con la misma forma: `ops human` sólo las
  lista (caso 611). Así que el fin de turno revisa lo pendiente y, si hay una
  `urgent` para otra persona o rol, publica en ese momento. `ops context` muestra cuántas `urgent` puso cada persona en
  la semana, para que se vea si alguien las usa de más.
- **La hora de cierre** va en la clave `tasks` (por defecto 17:00, hora local de cada máquina; el día de cada persona es
  el suyo). La dispara el primer fin de sesión o de turno después de esa hora: no hay temporizador del sistema, que
  correría sin las credenciales ni la firma de la sesión y no recupera lo que perdió con la máquina apagada.
- **Lo que el cierre no alcanza sale en el primer sync siguiente:** quien cerró la última sesión antes de la hora de
  cierre, o trabajó después, publica en el primer sync del día siguiente lo que tenga de un día anterior, y cuenta en el
  día en que sale. **No hay garantía de tiempo:** quien se va de vacaciones con algo pendiente lo publica a la vuelta,
  y mientras tanto existe sólo en su máquina. `ops context` avisa al abrir una sesión cuántos días tiene sin publicar.
- **Sin nada propio pendiente, no hay commit:** el cierre no hace commits vacíos.
- **Sin tope que frene:** lo que otro espera no puede quedar retenido, así que con más de 3 commits en el día `ops` sólo
  avisa, para que se vea quién dispara de más y por qué.
- **El mensaje dice qué publica, no qué comando lo hizo:** `claim <hito>… (<persona>)` y `publish <persona>: <n> done, …`,
  con `(someone waits)` cuando es inmediato. Así el `git log` del árbol se lee sin abrir el diff.
- **Fuera de esos momentos, el fin de sesión y el fin de turno sólo integran.** Lo propio queda en la máquina hasta el
  cierre: es el costo, notas e inbox que nadie más ve todavía y que se pierden si se pierde la máquina antes de
  publicar.
- **A pedido,** `ops tasks sync --now` publica en cualquier momento y cuenta como un commit más del día; es también la
  forma de quien edita a mano sin agente.

Cómo se dispara:

- **Al cerrar la sesión,** en el evento de fin de sesión de cada runner: `SessionEnd` en Claude Code —documentado en su
  referencia de hooks—, en Codex, que ya lo instala (`automatization/runners/codex/hooks.json:24`), y en Gemini CLI,
  cuya referencia oficial lo documenta como «cuando el CLI sale o se limpia la sesión»; el adaptador de Cauce lo suma
  desde el caso 615. Integra, y publica si pasó la hora de cierre o hay algo de un día
  anterior. **El hook despega `sync` y vuelve:** Claude Code cancela un hook de fin de sesión a los 1.500 ms
  y Gemini no deja salir mientras corre (sección 2, medido). Despega con un `spawn` de node y `detached: true`, no con
  `setsid(1)`: es de util-linux y no existe en macOS ni en Windows, y en Linux el hijo queda igual líder de su propia
  sesión, con pid = pgid = sid (caso 615). Corre al cerrar la terminal y con `SIGTERM`; con `SIGKILL`
  no, y lo cubre el sync siguiente. Dos fines de sesión a la vez en un worktree los ordena el candado.
- **Al fin de turno, en segundo plano,** donde no hay fin de sesión —`Stop` en Antigravity
  (`automatization/runners/antigravity/hooks.json:26`)— y como respaldo en los demás salvo Codex, que sólo tiene
  `SessionEnd` (sección 14), sólo si pasaron 30 minutos desde el último, salvo una `urgent` pendiente, que no espera
  —una vez por contenido: la que no puede salir no vuelve a saltear la espera hasta que cambia (caso 611)—.
  Igual que el fin de sesión: integra, y publica si pasó la hora de cierre o hay algo de un día anterior.
- **No corre como guard:** ningún guard escribe en el repositorio (`approval.js:15-16`, R26), y el error de un guard de
  `stop` no frena (`run.js:366-372`): un `sync` fallido se perdería. Es un hook aparte que lo lanza y deja el último
  error donde `ops context` lo muestra.

**Sin red:** reclamar no sale —el hito no se toma hasta publicar—, y `ops claim` lo dice; cerrar sí, y la entrada de
`done/` se publica en el próximo push, con las dependencias de otros esperando hasta entonces. Al listar, `ops` muestra lo
local y desde cuándo.

**Leer lo de otros:**

- `ops` integra antes de listar, con el mismo `sync` sin commit propio. Integrar también hace `fetch` del `main` de ops
  —sin tocar el checkout de la persona, que es suyo— y avisa si el local está atrás, con qué falta: una épica nueva que
  citan las tareas del árbol, o entradas de `done/` consolidadas.
- **Los guards no integran nunca:** leen lo local en cada escritura, y la red ahí sería lo que R26 prohíbe.
- `autobuild` integra a lo sumo una vez cada 10 minutos, no en cada `ops context` de cada fase.
- **El cierre del día espera un rato al azar antes de empujar:** muchas sesiones cierran poco después de la misma hora, y
  contra GitHub una rama acepta del orden de 0,4 actualizaciones por segundo (sección 2). La espera va de 0 a 5 segundos
  por persona del registro —5 minutos para sesenta, el doble de lo que el techo pide— con un tope de 10 minutos: más
  personas que eso ya están en la señal de repartir el árbol (sección 12). La espera se calcula por persona, no por
  máquina; dos máquinas de una persona suman poco, porque cada una publica sólo lo suyo. Lo que sale en el momento no
  espera, y `ops` dice cuando está en cola.

**El historial no se compacta:** reescribir una rama que todos ya bajaron es lo que R8 prohíbe, y el guard `destructive`
frena el `--force`. Si un día pesa demasiado, se archiva el repositorio y se arranca uno nuevo con el árbol vivo, como
acto humano coordinado.

## 9. Qué ve cada persona

`ops context` ofrece lo suyo, después lo de sus equipos y después lo global; dentro de cada alcance, por el `order` de sus
hitos, como hoy (`backlog.js:17-18`). Al final muestra cuánto espera en el equipo y en lo global, y lo que más tiempo
lleva esperando; `--hito` elige explícitamente. Quien lidera prioriza con el `order` de los hitos de `global/`, que sólo
crea quien lidera (sección 5), y pidiendo en el inbox de un equipo lo que tiene que subir; no mueve hitos ajenos. Por qué así y no un archivo único de prioridades: sección 14.

## 10. Lo que hace cumplir las reglas

El único lugar donde se explican las piezas; las demás secciones y la fase 2 sólo las nombran:

- **`check` sobre el árbol:** un archivo por cosa, `owner` presente (si el registro local no lo conoce, aviso), la clave
  de persona en los alcances compartidos, slugs únicos contra el árbol y el `done/` de ops, ausencia de agregados, y la
  tarea cerrada pendiente de archivar como aviso. En `sync`, sólo sobre lo propio que cambió (sección 8). **Lo ajeno es
  aviso, también fuera de `sync`:** `planning-drift` corre `check` en el `Stop` y frena una vez por sesión si falla
  (`run.js:36-58`), así que un archivo roto de una persona frenaría las sesiones de las sesenta. En modo de tareas, `check` y
  `planning-drift` frenan sólo por lo propio, y lo ajeno roto lo muestran con su dueño.
- **Lo que viene de ops y todavía no bajó es aviso:** una tarea que cita un criterio de una épica que el `main` local de
  ops no tiene da «cita X, que no existe en epic-N» (`contracts.js:232-235`); en modo de tareas, si la épica está en el
  `origin` de ops, es un aviso que dice que falta bajarlo.
- **Un guard por ruta y dueño,** con su variante de shell (R27), que aplica la tabla de la sección 7.
- **Un guard que frena el commit y el push a mano** dentro del árbol, y `ops tasks sync` desde un subagente, con el límite
  dicho en la sección 8.
- **El escaneo de secretos por contenido, que hay que construir.** El que hay hoy decide por el nombre del archivo —«otro
  formato pasa igual» (`engine/hooks/files.js:51-52`)— y en el motor no hay patrones de token: sobre el texto libre de
  `done/` y de `notes/`, que se publican para toda la organización, no protege nada. El nuevo busca formatos conocidos de
  credenciales (prefijos de tokens de proveedores, claves privadas) en lo que `sync` va a commitear, sin dependencias. Es
  una protección contra el error de pegar una clave, no contra quien quiera filtrarla.
- **El modelo de amenaza, dicho:** la identidad la declara cada uno y la tabla de la sección 7 la cumple sólo el cliente.
  Nada del lado del servidor impide que alguien con permiso de escritura escriba lo ajeno o se presente como otro. Un
  workflow del repositorio de tareas puede correr `check` y cruzar el autor de cada commit con el registro y las rutas
  que tocó, con `concurrency` que cancele el anterior; es opcional, y sin él la protección es contra el error, no contra
  la mala fe.
- **El CI de la empresa:** el workflow que siembra Cauce (`template/.github/workflows/ci.yml:10-12`, que `init` copia y
  `upgrade` no toca) corre sólo con push a `main`. Y un sync no dispara ningún workflow de la instancia, tenga o no
  filtro de rama, porque la rama del árbol no trae `.github/` —en sidecar es huérfana, en embebido es otro repositorio—:
  un push a una rama así no corrió el `on: push` de `main` (caso 630, medido el 2026-12-03). Lo que sí correría
  con cada push —unas 140 veces por día con sesenta personas— es un workflow que viva en la propia rama del árbol, que
  es donde va el de cotejo de autores. Eso está documentado y no medido: según GitHub, un push incluye los workflows que
  no están en la rama por defecto. La guía lo dice, y por eso `check` no avisa de nada.

## 11. Las quitas (R29)

Lo que el modo de tareas deja de hacer, cada una con su prueba en la fase donde se construye:

| Quita | Cómo se prueba |
|---|---|
| `ops done` deja de editar el hito | aserción de que el hito queda igual después de `ops done`, vista en rojo; mutación que devuelve la edición |
| `ops done` deja de cerrar la épica en `roadmap/` | lo mismo sobre `roadmap/<épica>` |
| «está en BACKLOG y DONE» pasa de error a aviso | la salida de `check` antes y después, lado a lado, con y sin modo de tareas |
| `owner` pasa del email a la clave de persona | la salida de cada consumidor antes y después (sección 3) |
| el reclamo publicado pasa de la tarea al hito, y la reserva de la tarea a `people/<yo>/claims/`: el validador (`task === slug`, `engine/planning/claims.js:113-121`), el invariante de un runner con una tarea (`engine/cli/claims.js:61-66`), «ocupada» en la cola (`engine/planning/state.js:58-61`) y el aviso de reclamo viejo por rama `task/<slug>` (`claims.js:131-149`) | la salida de `ops claim`, `ops release`, `ops context` y `check` antes y después, con y sin modo de tareas; aserción de que dos runners de una persona no reciben la misma tarea, vista en rojo devolviendo la reserva a `wip/` |
| `check` y `planning-drift` dejan de frenar por lo ajeno | una sesión con un archivo ajeno roto: antes frena, después avisa; y uno propio roto sigue frenando |
| `teamwork.md` deja de recomendar una instancia por equipo | el texto de antes y el de después, lado a lado |

Sin modo de tareas, la salida de cada comando tiene que ser la de hoy: esa comparación va en cada caso.

## 12. Ciclo de vida

**Migración a repositorio propio** (sidecar), cuando el clon de ops pese de más o el equipo lo pida:

1. `ops tasks move <repo>` comprueba que el repositorio nuevo no tenga ramas `tasks/*`, empuja `tasks:main`, cambia la
   clave y commitea en la rama vieja un archivo que dice a dónde se movió (R28: el estado lo dice el contenido).
2. `sync` se niega si el remoto o la rama del worktree no coinciden con la clave, y también si la rama trae ese aviso: una
   máquina sin migrar no puede partir el árbol en dos sin enterarse.
3. Cada máquina corre `ops tasks repoint`, que vuelve a apuntar su worktree y se lleva al repositorio nuevo los commits
   locales que hayan quedado sin empujar.

**Salir del modo de tareas:** `ops tasks leave` lleva el árbol vivo a `planning/` de ops por PR —con la unión de `done/`
ya consolidada— y, con el merge, saca la clave. Un `upgrade` con el modo prendido no toca el árbol de tareas: es de la
empresa.

**Bajas de personas:** `ops offboard <person>` reasigna sus hitos, reclamos, entradas de inbox y acciones humanas, y
archiva su carpeta. Lo hace quien lidera, con la persona fuera.

**Un reclamo viejo** es el de un hito sin ninguna publicación de su dueño en 5 días laborales que toque sus tareas: un
cierre, o una reserva de tarea renovada. El cierre del día renueva la fecha de las reservas en las que trabajó una
sesión de ese día (`seen:`), así que trabajar una tarea larga sin cerrarla no se lee como abandono. `ops context` lo avisa a quien lidera,
que puede soltarlo (sección 7).

**Archivado:** al cerrar un hito, se consolida como dice la sección 7; lo personal sin tocar en 4 semanas se archiva.
Archiva sólo el dueño, y `ops` lee sólo lo activo.

**Lo que hace cada instancia al adoptarlo:** revisar sus propias reglas de ramas para sumar `tasks`; no agregar
`.github/` a la rama del árbol salvo el workflow de cotejo, que corre con cada push (caso 630); migrar sus claves propias a slugs con «(antes: …)» mientras la tarea esté viva (R25); llevar sus
scripts y guards propios al árbol de tareas —los que escriben, por `ops tasks sync`; los que leen, sin integrar—; y
cargar su registro de personas.

## 13. Qué construir, por fases

**Fase 0 — medir.** Hecha el 2026-11-23 (sección 2 y anexo).

**Fase 1 — lo mínimo para un piloto.** Todo lo que hace seguro al primer equipo: un piloto con reclamos que no se
publican, con trabajo que se queda sin publicar, con un hito que nadie puede soltar, o con la clave sin proteger, es
justo lo que el plan existe para evitar. Son tres tandas, cada una con sus casos:

*1a — leer el árbol.* Se construye en otro orden que el de la lista: el registro primero (caso 566), porque la vista
decide qué carpetas leer según la persona y sus equipos; la vista después (caso 567); y el cambio de `owner` va con los
comandos que escriben (caso 568), que son los únicos que lo usan.

1. **La vista compuesta** (sección 6), como caso propio, con el filtro de `ops lines`, la clave nueva de
   `ops.config.local.json` y la unión de `done/` que lee también `archive/`. La clave `tasks` entra ya acá, validada y
   clasificada como llave que afloja, porque es lo que prende la vista; prenderla sin destino y la función de destino
   siguen en el punto 4. `check` sobre los archivos del árbol pasa al punto 5, donde se parte lo propio de lo
   ajeno.
2. El registro `organization/people.json` con `leads` y `roles`, la resolución de la persona y el cambio de significado
   de `owner`.
3. Que `context`, `claim`, `release`, `done`, `human`, `inbox`, `lines` y `autobuild`, y los workflows que escriben inbox y
   acciones humanas (`automatization/shared/inbox.js:19`, `shared/human.js`, usados por `flow`, `onboard` y
   `autobuild`), usen la vista compuesta, con la reserva de tarea en `people/<yo>/claims/`. Se partió al construir: los
   comandos del CLI sobre los hitos propios (caso 568) y los workflows que escriben inbox y acciones humanas (caso
   569). Las tareas de un hito de equipo o global no se toman hasta el punto 7, porque sin el reclamo del hito dos
   personas reservarían tareas del mismo sin verse; el `owner` de lo que vive en ops sigue siendo el email.

*1b — publicar.*

4. La clave `tasks` (repositorio, rama y hora de cierre), el modo opt-in, **prenderlo también se confirma** (caso 586;
   la protección de `repo` y `branch` la da desde la 1a la confirmación de las llaves que aflojan, no `keysOf`) y **la
   función pura de destino** compartida por el guard de push y `sync` (caso 587).
5. El árbol de tareas: su creación según el modo, con commit inicial y su `.gitignore`, y la comprobación de ramas
   `tasks/*` en el remoto y en cada clon; la ruta por máquina reconocida como raíz por el guard de límites; y las reglas
   de `check` de la sección 10, con lo ajeno como aviso. Del guard ya está la carpeta de la persona (caso 570), y sin el árbol
   montado o con una entrada del registro que no sirve para armar rutas no abre nada.
6. `ops tasks sync` completo, con los siete pasos de la sección 8 —comprobación del remoto, `check` sobre lo propio,
   **escaneo de secretos por contenido**, índice aparte, firma, integración por plumbing, actualización de lo que llegó
   (ajeno y propio), nombres únicos, reclamo duplicado y push sin hooks—, el `fetch` de ops, y el candado por worktree.
7. `ops claim` con hitos, tareas y `--here`, y `ops done` con quién espera buscado en todo el árbol y el cierre de quien
   revisa, los dos también desde un subagente. El cierre de quien revisa es a mano (caso 601): `ops review` publica la
   reserva en Review con la rama y el PR, y quien revisa cierra con `ops done --reviewer`. Desde otra máquina lo hace
   `autobuild --role review --task <tarea>` (caso 605): `ops review-take` trae de `origin` sólo la rama de la reserva,
   arma el árbol `<repo>-<tarea>` en ese commit y deja el WIP de quien revisa en Review; con hallazgos, la corrida se
   detiene sin escribir nada ajeno y los hallazgos van al PR.

*1c — cuándo y quién suelta.* **Completa** el 2026-12-01 con los casos 618, 619 y 624, salvo `teamwork.md` del punto
12, que es de la fase 5.

8. Cuándo publica (sección 8): el cierre del día disparado por el fin de sesión o de turno, con su espera al azar; lo de
   un día anterior en el primer sync; las `urgent` en el fin de turno; el aviso de más de 3; y el mensaje que dice qué
   publica. Y la mitad que le queda a «quién espera» (caso 593): `ops done` decide si alguien espera antes de integrar,
   así que una tarea que otra persona publicó y esta máquina no trajo no lo hace publicar, y ese cierre sale recién con
   lo próximo que se publique. Se decide acá si se integra antes de decidir o si alcanza con el cierre del día.
   **Hecho** el mensaje que dice qué publica, con su sufijo, en el caso 612: lo que otra persona espera sale con
   `(someone waits)`, lo pedido a mano sin sufijo, y `publishOwn` ya escribe `(day close)` con `reason: 'closing'`.
   **Hecho** el aviso de más de 3 en el caso 613: desde el cuarto commit del día, el comando que publicó lo dice con el
   desglose por clase, y quien lidera lo ve en `ops context` como `PACE`. Lo cuenta cada máquina sobre lo publicado, por
   la clave del mensaje y con su día local. **Hecho** el cierre del día y lo de un día anterior en el caso 610:
   `ops tasks sync` sin `--now` publica con `reason: 'closing'` en el primer sync pasada la hora que tenga algo propio
   pendiente, y lo pendiente desde un día anterior en cualquier sync; con `--background` espera al azar fuera del
   candado, y `ops context` dice `LOCAL` lo que lleva más de un día sin salir. **Hecho** el disparo, que es el punto 9
   (caso 615). **Hechas** las `urgent` en el caso 611: una propia sin publicar hace lanzar el fin de turno aunque no
   pasaron 30 minutos, una vez por contenido, y cualquier `sync` la publica sin la espera al azar, con `(someone
   waits)`; `check` valida `for` y `urgent`, quien la recibe la ve `(para vos, urgente)` y `ops context` dice `URGENT`
   cuántas puso cada persona en 7 días. **Hecha** la mitad de «quién espera» en el caso 614: `ops done` integra
   antes de decidir, con la espera corta de la lectura, y sin red decide sobre lo local y lo dice.
9. Los disparos de fin de sesión y de fin de turno: sumar `SessionEnd` al adaptador de Gemini, y el hook que despega
   `sync`. Con ellos se mide la firma desde el proceso despegado, que puede no tener agente de gpg ni pinentry (caso 598).
   **Hecho** en el caso 615: `automatization/hooks/tasks-sync.sh` llama a `engine/hooks/sync-launch.js`, que lanza
   `ops tasks sync --background` despegado y vuelve. Claude Code y Gemini lo instalan en `SessionEnd` —el de Claude Code
   tampoco estaba— y en su fin de turno; Codex, en `SessionEnd`; Antigravity, en el `Stop` de su puente. Lo que devolvió
   queda en `<git-dir>/cauce-sync.background`, y `ops context` dice `SYNC` si el cierre no salió. La firma se midió:
   firma con la frase en la caché de gpg-agent y con ssh-agent, y sin caché `pinentry-curses` falla sin terminal.
10. La consolidación de `done/` y del cierre de épicas en ops por PR, con `status: consolidated` escrito por cada dueño:
    sin ella, en el piloto ninguna épica se cierra. **Hecha** la consolidación en el caso 616: `ops tasks consolidate
    <ops-root> <hito>` archiva el hito, lo publica en el árbol y arma `consolidate/<persona>/<hito>` sobre el `main` de
    ops con las entradas y el cierre de cada épica que completa, sin empujar. **Hecho** `status: consolidated` en el
    caso 617: lo que integra el árbol marca y archiva en `archive/<fecha>/done/` las entradas propias que el `main` de
    ops traído tiene con el mismo `owner`, y `check` avisa de una marcada que ops ya no tiene.
11. El reclamo viejo y soltarlo por quien lidera, y `ops offboard`: sin ellos, alguien de vacaciones bloquea su hito.
    Y lo que falta de «un hito se trabaja desde una sola máquina a la vez» (sección 7), que hoy niega sólo la reserva
    (caso 602): decidir qué pasa con las reservas que la máquina de antes conserva después de un `--here` —`context`
    le sigue mostrando la suya y `--here` no las lista—, y si `release <hito>`, `done`, `worktree` y el guard de límites
    miran la máquina. Hoy no la miran, así que desde la otra todavía se cierra una tarea ya reservada o se edita el hito.
    **Hecho** en el caso 620, salvo el guard de límites, que se decidió que no (sección 14). Desde la máquina de antes
    se niegan `done`, `worktree`, `review` y `release <hito>`, y sólo se suelta la reserva. `context` no la ofrece y
    dice qué hacer, y `--here` lista las reservas publicadas que quedaron en la otra. **Hecho** el reclamo viejo en el
    caso 618: está viejo sin publicaciones de su dueño sobre sus tareas en más de 5 días laborales, quien lidera el
    alcance o lo global lo ve en `ops context` como `STALE` y lo suelta con `ops release`, el cierre del día renueva
    `seen:`, y las reservas que quedan de un hito que su dueño ya no tiene dejan de ocupar. **Hecho** `ops offboard` en
    el caso 619: la baja se declara con `left` en el registro, y quien lidera pasa lo de esa persona a otra, suelta sus
    reclamos y archiva su carpeta en un commit.
12. Las quitas de la sección 11: **hechas**, salvo `teamwork.md`, que es de la fase 5. Lo midió el contraste de los casos
    de la 1c, el 2026-11-29:
    - `done` no edita el hito (`engine/cli/done.js:163`, caso 568);
    - `done` no cierra la épica (`done.js:181`, casos 568 y 600; `test/planning/tree-writes.test.js:155-176`);
    - «está en BACKLOG y DONE» es aviso en el árbol, «cerrada, pendiente de archivar» (`engine/planning/tree-check.js:91`,
      caso 589);
    - `owner` es la clave: las entradas de `done/` salen con `owner: ana` (casos 566 y 568);
    - el reclamo publicado es del hito y la reserva vive en `people/<yo>/claims/` (casos 592 y 602);
    - `check` y `planning-drift` frenan sólo por lo propio: la misma regla da aviso a otra persona y error al dueño
      (`engine/cli/validate.js:299-302`, caso 589).

Y archivar lo personal sin tocar en 4 semanas (sección 12, «Archivado», y el intervalo de la sección 14), que ninguna
fase construía, entra en esta tanda sin número propio: caso 624. **Hecho**: el cierre del día archiva lo que se archiva
solo, y `ops context` avisa lo que no.

Con lo de arriba, `ops context` muestra lo que `sync` dejó sin integrar en esta máquina —lo modificado en local que
llegó cambiado, una carpeta que llegó donde hay un archivo, lo que el índice perdió— mientras siga así, y no sólo en la
salida de ese `sync` (caso 590). **Hecho** en el caso 621, que además impide que el publish siguiente pise lo retenido.
Y `ops context` integra antes de listar, con `autobuild` a lo sumo cada 10 minutos (sección 8, «Leer lo de otros»):
caso 622. **Hecho**: integra si la última vez fue hace más de 60 segundos, o del intervalo que diga `--sync-every`, que
`autobuild` dicta en 10 minutos; si no puede, lista lo local y lo dice en una línea `ÁRBOL`, y una línea `OPS` nombra lo
que el `main` local de ops no tiene. Ni los guards ni `check` integran.

**Fase 2 — los guards.** Va antes de que el modo lo use alguien fuera del piloto. Las piezas de la sección 10 que no
entraron en la fase 1:

13. El guard por ruta y dueño, con su variante de shell. Con él se revisa la apertura del árbol de una revisión
    (caso 605). Con la tarea cerrada en cualquier `done/` el árbol se cierra, aunque la reserva siga en Review (caso
    627). Que `review-take` reuse un árbol suelto lo dice el reflog de la rama de la reserva y no el WIP, que se escribe a
    mano (caso 628). Cada escritura con un WIP de revisión había pasado de 26,6 a 39,7 ms, y lo bajó el 625.
14. El que frena commit y push a mano y `ops tasks sync` desde un subagente.
15. Que los guards lean sin integrar. El aviso de `check` sobre workflows sin filtro se descartó: un sync no los
    dispara (caso 630).

**Fase 3 — escala.**

16. Las líneas por persona: declaración en el árbol, rama `line/<person>-<line>` y la comprobación de que no choque
    (caso 633). `ops review-take --line`, y la revisión entre máquinas dentro de una línea (caso 634).
17. El orden entre alcances en `ops context`, con el resumen de lo que espera (sección 9; caso 635). Que quien
    construyó vea que otra persona le cerró la tarea ya estaba: `context` lo dice con `STALE … La cerró <quien>…` y
    `check` le pide soltar la reserva (caso 605), medido el 2026-12-03.

**Fase 4 — ciclo de vida.**

18. `ops tasks move`, `ops tasks repoint` y `ops tasks leave`, cuando haya una instancia que lo necesite: el
    2026-12-03 se decidió esperar, porque ninguna lo pide. Los árboles `<repo>-<tarea>` que deja `ops review-take`
    los borra `ops done --reviewer` en la máquina donde están, si están limpios (caso 636).
19. La migración de una instancia existente a modo de tareas: `ops tasks migrate` y el aviso de `check` (caso 637) para los hitos; el inbox y las acciones humanas, en el caso 638.

**Fase 5 — documentación.** La reescritura de `teamwork.md` (la reversión, con la tabla de tamaños y la alternativa
descartada de la sección 1) y una guía del modo, con el CI y el modelo de amenaza. La guía dice que `sync` empuja sin
los hooks de la instancia, así que un control de la empresa sobre el árbol va en un workflow del repositorio y no en un
hook local (caso 598). Que ese workflow, en la rama del árbol, corre con cada push, y es el único que lo hace
(caso 630). Y dice cuándo envejece un reclamo de hito: cuando su dueño no publica nada de sus tareas —un
cierre, o una reserva con `seen:` renovado— en más de 5 días laborales, de lunes a viernes y sin feriados. Quien lidera
el equipo del hito, o lo global, lo ve en `ops context` como `STALE` y lo suelta con `ops release <planning> <hito>`,
que lo publica en el momento como `release <hito> of <dueño> (<quien lidera>)`; antes, la negativa le dice desde cuándo
puede. Quien lo tiene ve en su `context` cuándo envejece (`AGE`). El cierre del día renueva `seen:` en las reservas cuyo
`wip/` de esta máquina apunta a esa tarea, con el día en que se modificó el plan, así que una fase larga que no
reescribe el plan no renueva. Las reservas que el dueño dejó en un hito que ya no tiene no ocupan la tarea; `check` se
lo avisa y las suelta él con `ops release` (casos 592 y 618). Dice que pasar un hito de equipo o
global a otra máquina es `ops claim <hito> --here`, y que el hito personal trabajado desde dos máquinas de la misma
persona no lleva `machine`: las dos pueden reservar la misma tarea entre publicaciones, y `sync` lo ve recién al
integrar, como un archivo que cambió en las dos (caso 602). Dice que `ops done` publica en el momento sólo el cierre
que otra persona espera, también desde un subagente, y que antes de decidirlo integra; sin red decide sobre lo que tiene
la máquina y lo dice. Dice que lo que nadie espera sale con el cierre del día: el primer `ops tasks sync` pasada la hora
de `tasks.closing` (17:00 si falta) que tenga algo propio pendiente, o cualquier sync si lleva pendiente desde un día
anterior, y que el disparo de fin de sesión lo lanza con `--background`, que espera al azar antes de publicar; a mano,
publica en el momento. Que `ops context` dice `LOCAL` lo que lleva más de un día sin publicar, y a qué hora sale un
cierre que está esperando; `ÁRBOL local`, con la hora y la causa, cuando lista sin haber podido integrar; y `OPS`, la
épica o las entradas de `done/` que el `main` local de ops no tiene, con qué traerlas (casos 610, 622 y 614).
Dice quién lanza el cierre: un hook que no es un guard, `automatization/hooks/tasks-sync.sh`, en Claude Code y Gemini al
fin de sesión y, como mucho cada 30 minutos, al de turno; en Codex sólo al fin de sesión, y en Antigravity en su `Stop`.
Lanza `ops tasks sync --background` despegado, vuelve siempre con 0 y sin la clave `tasks` no hace nada; su salida va a
`<git-dir>/cauce-sync.log`. Si el cierre no salió, `ops context` lo dice en una línea `SYNC` mientras quede algo propio
sin publicar —con qué hacer, si fue la firma u otro rechazo—, hasta que algo propio salga o, si fue un error al ver qué
publicaría, hasta el próximo sync que lo vea: «SYNC   el cierre de las 17:42 (fin de sesión) no se publicó porque no se
pudo firmar (…): sin terminal, gpg no pudo pedir la frase…; corré ops tasks sync --now en una terminal». Sin terminal
firma con la frase en la caché de gpg-agent o con la clave en ssh-agent. Y en Codex, después del `upgrade`, el hook
nuevo se vuelve a confiar con `/hooks` (caso 615).
Y dice que el árbol no se commitea —tampoco con `pull`, `merge` o lo que deje un commit— ni se empuja a mano desde una
sesión: lo frena el guard `tree-publish`, que no lo destraba `allowPush` ni una orden en el chat y manda a `ops tasks
sync --now`; que desde un subagente se frenan `ops tasks sync`, `tasks consolidate`, `release` y `offboard`, y pasan
`claim`, `done` y `review`; y que es un freno de forma, que no ve un script que los corra adentro (caso 629). Si `sync`
se niega por un commit a mano que ya está delante, la negativa nombra el commit, quién lo hizo y el `git reset --soft`
que lo deshace sin perder archivos. Dice que lo que `sync` retuvo vive por worktree, en
`<git-dir>/cauce-sync.kept`, así que volver a montar el árbol sobre lo que quedó modificado lo suelta, y el próximo
`--now` publicaría lo local; y que un commit a mano sobre una ruta retenida frena todo lo propio hasta que se tome la
otra versión y se commitee, se junten las dos, se commiteen y se corra `--resolve`, o se deshaga el commit (caso 621);
las dos primeras commitean a mano, así que desde una sesión con el guard la salida es deshacerlo (caso 629).
Dice cómo revisa otra persona: quien construyó empuja la rama y abre el PR con la autorización de siempre, corre `ops
review <planning> <tarea> --pr <url>` (con `--branch` si la
rama no es `task/<tarea>`), y quien revisa lee el PR y cierra con
`ops done <planning> <tarea> --fields <archivo> --reviewer`; la reserva la suelta después su dueño, con `ops release`.
Con `autobuild`, quien revisa corre `/autobuild --role review --task <tarea>`: sin `--task` no toma ninguna reserva
ajena, y la corrida corre `ops review-take <planning> <tarea>`, que trae de `origin` sólo la rama de la reserva —con
un fork, `review-take` no la encuentra, y se revisa a mano y se cierra con `ops done --reviewer`— y arma el árbol
`<repo>-<tarea>` en ese commit. Verify y QA rehacen ahí la evidencia, y si aprueba cierra con `ops done --reviewer`; con
hallazgos se detiene, y los hallazgos los deja la persona en el PR (caso 605). Con la guía se corrige lo
que el molde dice del modo ops y en el de tareas deja de valer: «No commitea.» sobre `ops done`
(`template/planning/PROTOCOL.md`, paso 13) y «un subagente no publica con ningún permiso» (`template/AGENTS.md`), que en
el árbol tienen el canal de R10. Y se suma lo que el molde no dice: `ops review`, y los campos `phase`, `branch` y `pr`
de la reserva en `template/planning/claims/README.md` (caso 601); y `ops review-take` y `--role review --task` en
`delivery/teamwork.md` y en el paso 12 de `template/planning/PROTOCOL.md`, que hoy los dicen sólo la ayuda del CLI y la
parada `review-not-ready` (caso 605). Dice cómo se consolida: con todas las tareas del hito cerradas, quien lo tiene
corre `ops tasks consolidate <ops-root> <hito>`, que publica lo que falte, archiva el hito y arma
`consolidate/<persona>/<hito>` sobre el `main` de ops; **el push y el PR los hace la persona**, con el comando que
imprime y contra el `main` de ese mismo remoto. El PR lo revisa quien lidera el alcance y se mergea con squash. Si la
épica tiene historias en hitos de otras personas, la cierra quien consolide la última, y cuando el comando avisa de otra
rama `consolidate/*` con la misma épica, el último en mergear actualiza su rama y vuelve a correrlo antes del merge
(caso 616). Después del merge no hay que hacer nada: el próximo `ops tasks sync` de cada dueño —o cualquier comando que
integre el árbol— marca `status: consolidated` y archiva lo que ops ya tiene, y sale con la publicación siguiente. Una
corrección a una entrada hecha después de consolidarla no llega sola a ops, ni lo que se cambie en el PR vuelve al
árbol: el sync que la archiva avisa una vez que los textos difieren, y la corrección se lleva a ops con un PR a mano
(caso 617). Dice qué significa el final de cada mensaje del árbol: `(someone waits)`, que salió en el momento porque
otra persona lo esperaba; `(day close)`, el cierre del día; sin sufijo, lo pedido a mano, y `claim <hito>…
(<persona>)`, un reclamo. Soltar un hito sale `publish <persona>: 1 claim`, sin sufijo, y cuenta como pedido a mano
(caso 612). Y dice que desde el cuarto commit del día en el árbol el comando que publicó avisa, con cuántos fueron de
cada clase, y no frena nada; que quien lidera ve en `ops context` una línea `PACE` por cada persona de su alcance que
pasó de 3 en un día de los últimos 7; y que se cuenta sobre lo publicado, por la persona que dice el mensaje y con el
día local de la máquina que cuenta, así que dos máquinas de una persona suman, quien lidera agrupa por su propio día,
y un commit escrito a mano con la forma del motor cuenta igual (caso 613). Y dice cómo se pide algo a otra persona: una
acción humana en el `human/` del equipo o en `global/human/`, con el prefijo propio y `for:` con la clave de la persona
o el rol, que sale con el cierre del día; con `urgent: true`, sólo si la bloquea, sale en el momento —el fin de turno la
lanza aunque no pasaron 30 minutos, y cualquier `ops tasks sync` la publica sin la espera al azar, junto con todo lo
propio pendiente—. Quien la recibe la ve en `ops context` como `HUMAN  <tarea>: … (para vos, urgente)`, también si
`for` es un rol suyo, y todos ven una línea `URGENT` por persona con cuántas `urgent` agregó al árbol en los últimos 7
días, contadas de los últimos 2000 commits de la rama: es el freno de que el agente las marque por su cuenta. `check`
frena una `urgent` en la carpeta personal, sin `for` o para uno mismo, y avisa de un `for` que el registro no conoce.
`ops human` lista las del árbol sin decir para quién son; quien trabaja sin agente las escribe a mano con la misma
forma (caso 611). Dice que el primer `ops tasks sync` del día pasada la hora de cierre, nunca `--now`, mueve a
`archive/<fecha>/people/<persona>/` lo de la carpeta propia cuyo último commit tiene más de 28 días —el inbox, las
notas, las acciones humanas resueltas y los hitos sin tareas abiertas— y lo publica con el cierre; que lo modificado en
disco no se archiva; que un hito abierto o una acción pendiente sólo se avisan en `ops context`, como `HITO` u `OLD`,
con la lista que dejó el último cierre; y que retomar algo archivado es moverlo de vuelta a mano (caso 624). Y dice cómo
se da de baja a una persona: se le agrega `left: "AAAA-MM-DD"` en `organization/people.json` por PR en ops —la clave
queda reservada—, y después de bajar ese merge, quien lidera uno de sus equipos o lo global corre `ops offboard
<ops-root> <persona> --to <persona>`. Pasa a `--to` sus hitos personales —con `owner` nuevo—, su inbox y sus acciones
humanas abiertas, con los mismos nombres; suelta sus reclamos sin esperar la edad; reasigna las acciones con `for:` a
ella, sin `urgent` si quedan para quien las abrió; archiva su carpeta, y lo publica en el momento como `offboard
<persona> → <to> (<quien lidera>)`. Se niega sin `left` en el registro local, si quien lo corre no lidera, si algo choca
con lo de `--to` o si hay cambios sin publicar en lo que toca. Los hitos de equipo que esa persona creó se quedan, y los
edita quien los reclame. Lo que dejó cerrado sin consolidar va a `consolidate/<quien lidera>/offboard-<persona>` sobre
el `main` de ops, sin empujar: el push y el PR los hace quien lidera, y después del merge lo marca el sync de quien
lidera. De lo de quien se fue, quien lidera sólo borra o mueve: editarlo o crearle algo no sale (caso 619).

## 14. Decisiones

**Tomadas** (las razones viven en la sección que se nombra):

- **2026-11-23 — Las líneas son por persona:** declaración en `people/<person>/lines/<line>.json` y rama
  `line/<person>-<line>`. Hasta el caso 633 se declaraban en el `ops.config.json` compartido y su rama era
  `line/<línea>`, así que dos personas en la misma línea compartían rama. Sin modo de tareas, todo sigue como antes.
- **2026-11-23 — Los comandos van en el grupo `ops tasks`:** `sync`, `move`, `repoint` y `leave`. Lo separa de
  `ops integration sync`, que ya existe.
- **2026-11-23 — El candado de `sync`** usa el mecanismo del de máquina con un archivo propio por worktree (sección 8).
- **2026-11-23 — Un commit al cierre del día, más el reclamo y lo que otro espera** (sección 8): se reclama el hito y no
  la tarea, varios en un solo commit; lo que espera otra persona sale en el momento; todo lo demás, al cierre; sin tope
  que frene, con aviso desde el cuarto. Reemplaza la versión de dos ventanas y tope de cuatro del mismo día. Medido en el
  banco (sección 2): 139 a 145 commits para sesenta personas, mediana 2 por persona. Lo que cuesta: un hito de equipo lo
  trabaja una sola persona a la vez, y lo propio pasa sin publicar hasta el primer fin de sesión después del cierre, o
  hasta el primer sync siguiente.
- **2026-11-23 — Sin temporizador del sistema** (sección 8). El cierre lo dispara el primer fin de sesión o de turno
  después de la hora de cierre. Un temporizador (cron, launchd) corría sin las credenciales ni la firma de la sesión, no
  recuperaba lo perdido con la máquina apagada y pedía instalación, desinstalación y una entrada por instancia. Lo que
  se pierde es la garantía de tiempo: quien se va con algo pendiente lo publica a la vuelta, y `ops` lo avisa.
- **2026-11-23 — La reserva de una tarea vive en `people/<yo>/claims/`, y un hito se trabaja desde una máquina a la
  vez** (sección 7). Moverla a `wip/`, que es local, dejaba a dos runners de la misma persona tomar la misma tarea.
- **2026-11-23 — Quien revisa cierra con `reviewer`** (sección 7): es una excepción declarada a la tabla, porque cerrar
  lo hace a menudo otra persona que la que construyó.
- **2026-11-23 — `ops claim` y `ops done` publican desde un subagente lo que no puede esperar** (sección 8): el reclamo de
  un hito y el cierre que otra persona espera. Sin esto, `autobuild` —que no empuja nunca por diseño (`autobuild.js:23`,
  `:582`, `:586`) y reclama y cierra desde subagentes (`:1158-1159`, `:2530-2537`)— dejaría su reclamo local hasta el
  cierre del día, y otra corrida podría tomar el mismo hito. Mutaciones que tienen que ponerse rojas cuando se construya:
  publicar el archivo de otra persona, publicar un cierre que nadie espera, y `sync` completo desde un subagente.
- **2026-11-23 — El orden entre alcances es fijo: lo personal, después el equipo, después lo global** (sección 9). Con un
  escritor por archivo, un orden numérico entre alcances obligaría a editar hitos de otros; lo personal ya es un
  compromiso; es la forma en que Cauce ya acota la cola por quién trabaja (`line:`, `--hito`) y en que la instancia de
  origen ya toma sólo las líneas de quien está en la sesión. Descartado un archivo único de prioridades escrito por quien
  lidera: cada cambio de prioridad sería un commit de una sola persona para sesenta, y ordenar entre equipos a ese nivel
  es lo que ya hace el roadmap del tracker.
- **2026-11-23 — `sync` firma cuando la configuración lo pide.** Comprobado: con `commit.gpgsign=true` y un `gpg.program`
  que siempre falla, `git commit-tree` salió con exit 0 sin intentar firmar; sólo firma con `-S` (`git commit-tree -h`).
- **2026-11-23 — Una acción humana para otra persona sale en el momento sólo si la bloquea** (`urgent: true`, secciones
  5 y 8); el resto viaja en el cierre del día. Con la tasa de la instancia de referencia (6,35 por día) y todas
  publicadas en el momento, la mediana subía a 8 o 9 commits por persona (sección 2).
- **2026-11-23 — El fin de sesión despega `sync` y vuelve** (sección 8). Reemplaza la decisión de primer plano del
  mismo día: Claude Code cancela el hook a los 1.500 ms y Gemini bloquea la salida hasta 60 s (medido, sección 2), y
  contra GitHub un sync puede tardar más.
- **2026-11-23 — En modo embebido, el árbol es un repositorio propio desde el primer día** (sección 4).
- **2026-11-23 — Codex en modo de tareas pide `-s danger-full-access`,** como ya lo pide para commitear en una línea: con
  `workspace-write` deja `.git` de sólo lectura aunque esté en `writable_roots` (`teamwork.md:281`), y ni `ops claim` ni
  `ops done` podrían publicar. Sin eso, quien usa Codex sincroniza a pedido desde su terminal y su agente no reclama;
  `automation doctor . codex` lo avisa.
- **2026-11-23 — Gemini sincroniza en `SessionEnd`,** que su referencia oficial documenta; el adaptador lo suma.
- **2026-11-23 — Intervalos iniciales:** 30 minutos en el fin de turno (integra; publica pasado el cierre, lo de un día
  anterior o una `urgent`), 10 minutos para que `autobuild` integre (reclamar ya publica y detecta el choque), 5 días
  laborales para un reclamo viejo, de 0 a 5 segundos por persona de espera al azar en el cierre con tope de 10 minutos,
  y 4
  semanas sin tocar para archivar lo personal (un ciclo mensual, como el aprendizaje de los cargos).

- **2026-11-27 — Una tarea en Review se ve desde otra máquina por su reserva y por el PR del producto** (caso 601).
  Pasar a Review publica en el momento: la reserva gana `phase: review`, la rama y el enlace al PR. El código viaja como
  hoy, con el push de `task/<slug>` que autoriza la persona (R10), y quien revisa lee el PR y cierra con `reviewer`. Que
  `sync` o `autobuild` empujaran la rama solos abriría un push automático al repositorio del producto. Lo que cuesta: sin
  PR, la revisión entre personas no se puede y queda local.
- **2026-11-27 — Una máquina es un id generado la primera vez y guardado en `ops.config.local.json`, no
  `os.hostname()`** (caso 602). Ese archivo ya es por máquina y no se versiona; dos portátiles se llaman igual a menudo,
  y el nombre se publicaría a toda la organización. Lo crea y lo lee sólo `engine/config/machine.js`, y es el mismo id
  para el reclamo de un hito (`machine`, sección 7) y para `notes/<máquina>.md` (sección 5). Lo que cuesta: borrar el
  archivo local vuelve a la máquina otra, y sus reclamos le piden `ops claim <hito> --here`.
- **2026-11-29 — El cierre del día espera al azar sólo en el sync despegado** (caso 610). Un `ops tasks sync` a mano
  publica sin esperar: la ráfaga que la espera reparte es la de los fines de sesión.
- **2026-11-29 — El mensaje distingue el cierre del día** (casos 612 y 613): `publish <persona>: … (day close)`,
  `… (someone waits)`, sin sufijo lo pedido a mano y `claim <hito>… (<persona>)`. Sin eso no se ve quién dispara a
  pedido, y el historial no se compacta.
- **2026-11-29 — El aviso de más de 3 commits lo ve también quien lidera, en su `context`** (caso 613).
- **2026-11-29 — `ops done` integra antes de decidir quién espera** (caso 614). Cuesta una integración por cierre; sin
  ella, quien espera podía esperar hasta el cierre del día de quien cerró.
- **2026-11-29 — Codex sincroniza sólo en `SessionEnd`** hasta comprobar si tiene un evento de fin de turno (caso 615).
  Y el hook despega con `spawn` de node y `detached: true`, no con `setsid(1)`, que no existe en macOS ni en Windows:
  en Linux da pid = pgid = sid, comprobado con Node 24.18.
- **2026-11-29 — `ops tasks consolidate` arma la rama de ops y no empuja ni abre el PR** (caso 616): publicar en ops es
  de la persona (R10).
- **2026-11-29 — Una épica repartida en varios PR de consolidación se resuelve con un aviso y la guía** (caso 616), no
  con `check` en el CI del molde, que bajaría a todas las instancias.
- **2026-11-29 — El nombre reusado del 604 es aviso, y no error, cuando la entrada de ops tiene `owner` igual a quien
  tiene el hito** (caso 616). Una máquina del dueño que bajó ops sin integrar el árbol frenaba cada sesión.
- **2026-11-29 — En un hito compartido, quien lo tiene consolida todas las entradas de sus tareas, también las de quien
  lo tuvo antes, cada una con su `owner`** (caso 616). Sin eso, un hito que cambió de manos no lo consolidaba nadie. La
  entrada ajena viaja sólo si su `owner` tuvo el hito según lo publicado de `claims/<hito>.md` y su nombre no está en
  otro hito vivo del árbol.
- **2026-11-29 — Quien lidera un equipo suelta los reclamos viejos de su equipo; quien lidera lo global, los de lo
  global y los de cualquier equipo** (caso 618).
- **2026-11-29 — Una baja se declara con `left` en `organization/people.json`, por PR** (caso 619). Borrar la entrada
  dejaría sus archivos sin dueño conocido y liberaría la clave.
- **2026-11-29 — `ops offboard` pasa lo de quien se va a una persona, con `--to` obligatorio** (caso 619).
- **2026-11-29 — `ops offboard` consolida lo que quien se fue dejó cerrado sin consolidar** (caso 619). Es la única
  escritura de `done/` ajeno de su excepción.
- **2026-11-29 — Después de un `--here`, las reservas de la máquina de antes se listan y desde ella sólo se sueltan**
  (caso 620). La lista sale incompleta con reservas sin publicar; lo que impide dos personas en una tarea es negar
  `done`, `worktree` y `release <hito>` desde la máquina que no trabaja el hito.
- **2026-11-29 — El guard de límites no mira la máquina** (caso 620): `done` y `worktree` negados alcanzan, y leer el
  árbol en cada escritura cuesta.
- **2026-11-29 — Una ruta que `sync` retuvo se resuelve con `ops tasks sync --resolve <ruta>`, y se libera sola cuando
  el disco queda igual a lo publicado** (caso 621).
- **2026-11-29 — `ops context` integra si la última integración tiene más de 60 segundos, y bajo `autobuild` más de 10
  minutos** (caso 622), que `autobuild` dicta con una bandera.
- **2026-11-29 — Lo personal que se archiva solo es el inbox, las notas, las acciones humanas resueltas y los hitos sin
  tareas abiertas; lo abierto sólo se avisa** (caso 624). Archivar un hito abierto lo sacaría de la cola sin que nadie
  lo decidiera.
- **2026-11-29 — Las notas de una máquina que ya no existe las archiva cualquier máquina de la persona** (caso 624).
- **2026-11-30 — Mientras no exista el cierre del día, el aviso de más de 3 dice que lo propio sale con lo próximo que
  se publique** (caso 613; decidido por quien coordina). Prometer el cierre del día sería falso hasta el 610, que
  cambia la frase. Cumplida el mismo día: con el 610, el aviso nombra el cierre del día y el primer `ops tasks sync`
  pasada la hora de cierre, o `--now`.
- **2026-11-30 — Soltar un hito sale `publish <persona>: 1 claim`, sin sufijo, y cuenta como pedido a mano** (casos 612
  y 613; decidido por quien coordina). Ninguna forma de §8 lo cubre; la clase se calcula al leer, así que se puede
  cambiar sin tocar el historial.
- **2026-11-30 — El conteo de commits del día usa el día local de la máquina que cuenta** (caso 613; decidido por quien
  coordina), como pide «el día de cada persona es el suyo». El resto del motor fecha con `TODAY()`, en la zona del
  proyecto o UTC, y las dos nociones conviven: no se comparan en ningún lado.
- **2026-11-30 — `--sync-every` acepta de 0 a 10 minutos** (caso 622; decidido por quien coordina). Más que el
  intervalo de `autobuild` ya no sería un intervalo sino una forma de apagar la integración (R27), y sale como error de
  uso.
- **2026-11-30 — El consejo de `ops claim` para una reserva del árbol cambia junto con el de `ops done`** (caso 610;
  decidido por quien coordina): los dos nombran el cierre del día con el mismo texto.
- **2026-11-30 — La integración de lectura espera la red 15 segundos, y no los 120 de `sync`** (casos 622 y 614;
  decidido por quien coordina). Es 2,5 veces el p95 de una publicación entera bajo la ráfaga (sección 2, punto 1 del
  anexo); un corte por tiempo se nombra «no respondió en 15 s» y no «sin red».
- **2026-11-30 — Mientras nada dispare el cierre solo, `done`, `claim` y el aviso de más de 3 dicen que lo hace el
  primer `ops tasks sync` pasada la hora de cierre** (caso 610), y «desde mañana» si esta máquina ya cerró hoy. Lo
  cambia el disparo de fin de sesión (caso 615). Cumplida el mismo día: con el 615, los tres textos suman quién lanza
  ese sync en cada runner.
- **2026-11-30 — Un cierre de un día anterior publicado antes de la hora no cuenta como el cierre de hoy** (caso 610):
  el de la tarde sale igual. Cuesta dos commits `(day close)` ese día.
- **2026-11-30 — Lo que devolvió el sync despegado va en `<git-dir>/cauce-sync.background`, aparte de
  `cauce-sync.last`** (caso 615). `stamp` reescribe `cauce-sync.last` entero con el candado tomado y el lanzador escribe
  sin candado; y un lanzamiento que tocara `tried` movería el intervalo con que `context` integra (caso 622).
- **2026-11-30 — `context` dice `SYNC` sólo para lo que hay que hacer** (caso 615): un cierre despegado que no salió,
  mientras quede algo propio sin publicar y ninguna publicación propia posterior lo haya dejado viejo, y el aviso de más
  de 3 de un cierre publicado hoy. Un error al ver qué publicaría lo borra además el próximo sync que sí lo vea. Lo
  que no integró lo dice `ÁRBOL`.
- **2026-11-30 — Sólo el sync que intentó publicar, o no pudo ver qué publicaría, escribe su resultado** (caso 615).
  Con `-p`, el fin de turno y el de sesión lanzan dos syncs con unos 290 ms de diferencia, y el que no hizo nada
  pisaba al que publicó. El doble lanzamiento se acepta: lo ordena el candado y cuesta una vuelta de red.
- **2026-11-30 — El texto de una firma fallida sale de lo medido** (caso 615): nombra la caché de gpg-agent y ssh-agent
  sólo cuando gpg no pudo pedir la frase, y no nombra el pinentry gráfico, que no se midió.
- **2026-11-30 — Antigravity no lanza el sync con la entrada vacía** (caso 615): es la sonda de `install` y `doctor`, y
  lanzar ahí publicaba el cierre del día al instalar.
- **2026-11-30 — La `urgent` que salta los 30 minutos del fin de turno la conecta el 611** (caso 615; decidido por quien
  coordina): el lanzador deja el punto, y su prueba se movió allá.
- **2026-11-30 — Lo que dispara una `urgent` se decide con una función pura sobre filas** (caso 611):
  `urgentPending(rows, me)` recibe `{ path, text }` y la usan lo que `sync` publicaría y el fin de turno. El fin de
  turno compara el contenido en disco con el de `origin/<rama>`, así que un commit local sin empujar sigue pendiente.
- **2026-11-30 — Una `urgent` saltea los 30 minutos una vez por contenido** (caso 611, revisiones 1 y 2): lo intentado
  se guarda por ruta y blob en `<git-dir>/cauce-sync.background` (`urgentTried`), no por `mtime`, que integrar también
  mueve; lo que ya salió se olvida en el turno que saltea y al terminar el sync. Sin eso, una que no puede salir hacía
  lanzar un sync en cada turno.
- **2026-11-30 — Una `urgent` no espera al azar y, pasada la hora de cierre, cierra el día** (caso 611): lleva todo lo
  propio pendiente, así que equivale al cierre, que sale con `(someone waits)` y no con `(day close)`. En el desglose
  del 613 cuenta como `waits`.
- **2026-11-30 — `URGENT` lo ve todo el que tenga el árbol, no sólo quien lidera** (caso 611; sección 8, «para que se
  vea»). Cuenta los archivos que nacen con `urgent: true` en los últimos 2000 commits de la rama, por la clave del
  nombre y no por el autor; no reusa `published` del 613, que lee asuntos de commit y no archivos.
- **2026-11-30 — `humanForm` recibe el modo de tareas explícito** (caso 611): deducirlo de la ruta confundiría una
  instancia bajo `…/people/planning`. Lo dictan `autobuild` y `flow`, que escribe acciones humanas en el árbol desde el
  569. Y un `urgent` que no es `true` ni `false` es error, para que no quede ambiguo.
- **2026-12-01 — El 611 se cierra sin una sesión real que escriba una `urgent` con el texto dictado** (decidido por la
  persona: «Cerrar sin ella»). El texto lo miden el arnés de `autobuild` y de `flow`.
- **2026-12-01 — El cierre del día renueva `seen:` y archiva lo personal en un paso aparte, `upkeep`** (casos 618 y 624;
  decidido por quien coordina). Corre dentro de la integración y antes de ver qué se publica, en cada `ops tasks sync`
  sin `--now` pasada la hora, sin mirar si había algo pendiente ni por qué publica; archivar, una vez por día. Lo que
  escribe queda como algo propio pendiente y sale con esa misma vuelta. Colgado de la publicación de cierre, no corría
  en un día sin nada pendiente (610 y 615) ni en uno cerrado por una `urgent` (611).
- **2026-12-01 — `seen:` toma el día en que se modificó el `wip/` de la tarea, no el del cierre** (caso 618): un plan de
  ayer que recién ve el cierre de hoy no se corre hacia adelante.
- **2026-12-01 — El último cambio de lo personal sale de un solo `git log` de `HEAD`, y cuenta sólo lo que `HEAD`
  tiene** (caso 624): una ruta borrada hace meses y recreada hoy es nueva.
- **2026-12-01 — De lo de una persona que se fue, quien lidera sólo borra, y nunca un hito compartido** (caso 619).
  Mover y marcar `consolidated` son ese borrado más una copia que `publishable` reconoce; una acción de otra persona
  dirigida a quien se fue cambia sólo `for` y `urgent`. Con la fila abierta a cualquier escritura, quien lidera podía
  editar el hito que otra persona activa tiene reclamado.
- **2026-12-01 — Lo cerrado sin consolidar de quien se fue lo arma `ops offboard` con las piezas de `ops tasks
  consolidate`, sin un `--for` público, y lo marca el sync de quien lidera** (caso 619; el marcado lo confirmó quien
  coordina como parte de la decisión 3). `consolidate` es por hito y se niega con lo de otra persona.
- **2026-12-01 — Soltar el reclamo viejo y la baja comparten la tabla de `publishable` y quién lidera, no el código de
  suelta** (casos 618 y 619): una mira la edad y la otra `left`, y cada una sale en su propio commit.
- **2026-12-01 — `ops release <hito>` busca el reclamo en el árbol, no en la vista** (caso 618): quien lidera lo global
  no lee los hitos de los equipos que no son suyos. Un reclamo propio de un hito que la vista ya no lee se suelta desde
  su máquina, y uno sin `machine`, de antes del 602, desde la actual (decidido por quien coordina).

**Abiertas, con lo que las cierra:**

- **Los intervalos** que la fase 0 no midió —30 minutos de fin de turno, 10 de `autobuild`, 5 días para un reclamo
  viejo— se confirman en el piloto. La espera del cierre (5 s por persona) quedó medida (sección 2).
- **El reclamo bajo concurrencia y la tasa real de `urgent`:** la fase 0 midió 10 reclamos sueltos y supuso las
  `urgent`; se miden en el piloto (sección 2).
- **Si el hook de fin de sesión de Codex corre fuera de su sandbox:** se comprueba cuando haya un Codex con sesión
  iniciada; mientras tanto rige la decisión de `danger-full-access`.

## Anexo — Las mediciones de la fase 0 (2026-11-23)

Tres modelos, en el orden en que se midieron; el vigente es el último. La hipótesis del primero era unos 14 commits por
persona y por día —4 sync de fin de sesión más el reclamo y el cierre de unas 5 tareas— y un p95 de 3 reintentos y 10
segundos por push.

**Resultado de la parte local (2026-11-23).** Banco: un remoto local, 20 clones, 60 personas en 6 equipos de 80 tareas,
cada persona con 5 reclamos y cierres y 4 sincronizaciones de sesión, más notas e inbox propios y acciones humanas
resueltas por otro. El script imita `sync` como lo describía entonces la sección 8 y comprueba al final del día, sobre el remoto,
que nadie cerró una tarea reclamada por otro, que no se perdió ni duplicó ninguna nota y que no quedaron marcas de
conflicto. Esas comprobaciones se vieron en rojo con dos mutaciones —actualizar el árbol con `reset --hard` perdió 50
notas; ignorar el conflicto del reclamo dejó 2 a 5 tareas cerradas por otro y 12 a 14 archivos con marcas— y en verde
sin ellas.

| Corrida | Commits al remoto | Conflictos fuera de `claims/` | Reclamos duplicados | Reintentos p50 / p95 / máx | Sync p50 / p95 | Integridad |
|---|---|---|---|---|---|---|
| Tareas, ritmo ×60 de una jornada | 871 | 0 | 0 | 0 / 1 / 3 | 94 / 296 ms | sin pérdidas |
| Hoy, ritmo ×60 | 1.141 | 0 | 0 | 0 / 2 / 7 | 75 / 215 ms | sin pérdidas |
| Tareas, estrés ×480 (3 corridas) | 835-837 | 0 | 17-18 | 3 / 30-34 / 592-689 | 358-490 / 3.350-4.239 ms | sin pérdidas |
| Hoy, estrés ×480 (3 corridas) | 1.093-1.109 | 41-52, todos en el archivo del hito | 16-24 | 7-8 / 37-43 / 112-115 | 1.171-1.505 / 6.163-6.767 ms | sin pérdidas |

Lo que dice, y lo que no:

- **La hipótesis no se refuta en local.** Al ritmo de una jornada, el modelo de tareas no tuvo ningún conflicto fuera de
  `claims/`, un p95 de 1 reintento y de 296 ms. El número de commits (871 para 60 personas) coincide con los ~850
  estimados.
- **Al ritmo de una jornada, el modelo de hoy tampoco choca.** Los conflictos aparecen sólo bajo ráfagas (estrés ×480), y
  ahí son todos en el archivo del hito que `ops done` edita al cerrar: 41 a 52 por corrida, contra 0 del modelo de
  tareas. Lo que el modo de tareas evita con certeza es ese choque en ráfagas, el historial de lo personal en `main` y
  la falta de alcances; no un conflicto que hoy ocurra a diario.
- **La baja de commits es modesta: 24 %.** Los reclamos y cierres publicados en el momento son 10 de los 14 sync de cada
  persona, y cada uno es un commit. La promesa de «pocos commits» la cumple lo personal, que deja de commitearse por
  cambio, no la coordinación.
- **Bajo ráfagas, los reintentos no son 3.** Con el estrés ×480 el p95 fue de 30 a 34 y el máximo de unos 600; 22 a 31
  sync habrían llegado a 50 reintentos. Un `sync` real no puede rendirse dejando commits sin rebasar ni dar por ganado un
  reclamo perdido: la imitación lo hizo en su primera versión y perdió notas y cerró tareas ajenas. Las dos reglas ya
  están en la sección 8 (pasos 4 y 6); la medición muestra que son las que sostienen la integridad.
- **Lo que no mide:** la latencia y los límites de GitHub (eso es la tanda siguiente), varias sesiones escribiendo en el
  mismo worktree a la vez, y el trabajo sin red.
- **La referencia de la instancia de origen** (30 días al 2026-11-23): 1.709 commits, 4 autores, 15 merges, ninguno con
  resolución a mano (`git show --remerge-diff` vacío en los 15).

**Resultado contra GitHub (2026-11-23).** El mismo banco del modelo de tareas, 20 clones y 60 personas al ritmo ×60,
contra un repositorio privado creado para esto y borrado al terminar. Además, una sonda de 20 push seguidos desde un
solo clon, cada uno seguido de un `ls-remote`.

| Corrida | Commits al remoto | Conflictos fuera de `claims/` | Reclamos duplicados | Reintentos p50 / p95 / p99 / máx | Sync p50 / p95 / máx | Integridad |
|---|---|---|---|---|---|---|
| Tareas, ritmo ×60, GitHub | 817 | 0 | 27 | 2 / 45 / 82 / 164 | 7,5 / 98,6 / 348,6 s | sin pérdidas |
| Tareas, ritmo ×60, local (de arriba) | 871 | 0 | 0 | 0 / 1 / — / 3 | 0,09 / 0,3 / 0,5 s | sin pérdidas |

La sonda: un push tarda 1,4 a 1,7 s (p50 1,5 s) y un `ls-remote` unos 0,6 s; en los 20, la lectura después del push
devolvió el commit recién empujado.

- **A ritmo ×60, GitHub la refuta.** El p95 de 45 reintentos y de 98 segundos pasa de lejos los 3 reintentos y 10
  segundos de la sección. La jornada comprimida, que en local tomó 6 minutos, tardó 28; 538 de 1.143 sync pasaron de 10
  s, y 45 llegaron a 50 reintentos (no se rindieron: la imitación no tiene tope).
- **La causa medida es el techo de una sola rama, no una lectura vieja.** Un ciclo de integrar y empujar cuesta unos
  2 a 3 s contra GitHub, así que la rama acepta del orden de 0,35 a 0,5 actualizaciones por segundo; la corrida sostuvo
  0,48 (817 en 1.700 s). El ritmo ×60 pedía unas 2,4 por segundo: cinco veces el techo. La sonda descarta que el
  servidor devuelva una referencia vieja después del push.
- **Los reclamos duplicados suben con la espera:** 27 contra 0 en local. Cuanto más largo el ciclo, más ancha la
  ventana en que dos personas eligen la misma tarea. Ninguno terminó cerrado por otra persona.
- **La integridad aguantó igual:** cero notas perdidas o duplicadas, cero tareas cerradas por otro, cero marcas.
- **Al ritmo real, la cuenta da holgura, pero es una estimación, no una medición.** ~870 commits en una jornada de 8
  horas son 0,03 por segundo, del orden del 7 % del techo. Lo que no tiene esa holgura son las ráfagas: sesenta personas
  sincronizando en el mismo minuto (al empezar el día, al cerrar sesiones a la misma hora) son 1 por segundo, el doble
  del techo, y forman una cola de uno a dos minutos. Confirmarlo pide una corrida al ritmo real o una ráfaga de 60
  personas aisladas, y queda para cuando `sync` exista (fase 1).
- **Lo que cambia en el plan:**
  - Los disparadores en lote (fin de turno, fin de sesión, autobuild) llevan una espera al azar antes de empujar, para
    no sumarse a una ráfaga. (Después la espera quedó sólo para el cierre del día.)
  - El reclamo cuesta al menos un push, unos 1,5 s. Bajo cola puede tardar decenas de segundos, así que `ops claim` dice
    que está esperando en vez de quedarse callado.
  - El techo de una rama es la señal de escala que faltaba: del orden de 0,4 actualizaciones por segundo. Cuando una
    organización se acerca a él en sus ráfagas, lo que corresponde es repartir el árbol (un repositorio por grupo de
    equipos), no afinar los reintentos.

**El presupuesto de commits (2026-11-23).** Los 14 commits por persona y por día del modelo de arriba salían de publicar
cada reclamo y cada cierre de tarea. Se volvió a medir con una primera versión de las reglas —se reclama el hito, el cierre viaja
en la ventana, dos ventanas por día, en el momento sólo lo que otro espera, tope de cuatro—, en el mismo banco local
con sesenta personas: 6 equipos de 10 hitos de 8 tareas, dos de cada tres personas con un hito ya suyo de un día
anterior, cada una con 9 sesiones y unas 5 tareas cerradas, un 15 % de cierres que otro espera y un 10 % de sesiones que
dejan algo para otra persona.

| Corrida | Commits al remoto | Por persona mín / p50 / p95 / máx | Más de 4 | Reclamos duplicados | Integridad |
|---|---|---|---|---|---|
| Reglas sin tope (3 corridas) | 185-189 | 2 / 3 / 5 / 5-6 | 5-6 personas | 6-11 | sin pérdidas |
| Reglas con tope de 4 (3 corridas) | 182 | 2 / 3 / 4 / 4 | 0 | 6-7 | sin pérdidas |
| Modelo de arriba | 871 | 14 de media | — | 0 | sin pérdidas |

- **Con el tope, nadie pasa de 4,** la mediana es 3 y el total baja de 871 a 182: un 79 % menos. Las tres corridas dieron
  lo mismo.
- **La ventana del cierre no puede adelantarse.** Una primera versión dejaba que un push de las dos horas anteriores
  cumpliera cualquier ventana: al final del día quedaron entre 8 y 15 personas con notas sin publicar (14 a 25 notas que
  el remoto no tenía). Por eso la holgura valía sólo para la del mediodía, que después se quitó.
- **La comprobación nueva** —que nadie cierre una tarea de un hito cuyo reclamo es de otra persona— se vio en rojo con una
  mutación que sigue trabajando el hito después de perder el reclamo: 12 tareas cerradas por quien no lo tenía, en dos
  corridas. Sin la mutación, 0.

**El modelo vigente: sólo el cierre del día (2026-11-23).** Se quitó la ventana del mediodía y el tope que frenaba: el
reclamo y lo que otro espera salen en el momento y todo lo demás al cierre (sección 8). Mismo banco; una acción humana
para uno mismo en el 10 % de las sesiones, que espera al cierre.

| Corrida | Commits al remoto | Por persona mín / p50 / p95 / máx | Personas con 1 / 2 / 3 / 4 / 5 | Integridad |
|---|---|---|---|---|
| Cierre del día (3 corridas) | 139-145 | 1 / 2 / 4-5 / 5 | 12-14 / 19-27 / 11-16 / 4-10 / 1-3 | sin pérdidas |

- **La mediana es 2, no 1.** Con los supuestos del banco, lo inmediato pesa: unos 90 commits de 140 son reclamos (unos 27)
  y cierres o acciones humanas que otra persona espera. Sólo un 20 a 23 % de las personas hizo un único commit.
- **Entre 7 y 11 personas pasan de 3,** y ahí actuaría el aviso; 1 a 3 llegan a 5.
- **Lo que mueve el número son dos supuestos que no salen de datos reales:** que el 15 % de los cierres tenga a alguien
  esperando y que el 10 % de las sesiones deje algo para otra persona. Con la mitad de cada uno (7,5 % y 5 %), tres
  corridas dieron 107 a 115 commits, mediana 2, 26 a 29 personas con un solo commit y 0 o 1 con 5.
- **Lo que no mide:** si 5 tareas y 9 sesiones por día son el ritmo real, y cuánto molesta esperar al cierre. Contra
  GitHub, 140 commits por día son unos 0,005 por segundo, muy por debajo del techo de la rama; el cierre del día a la
  misma hora para todos es la ráfaga que la espera al azar tiene que repartir.

**Lo que faltaba (2026-11-23).** Bancos nuevos: `run2.js` imita `sync` sobre lo propio, con varias máquinas por persona,
varias sesiones por worktree y una máquina sin red la primera mitad del día; comprueba sobre el remoto que cada línea
de nota y cada archivo de inbox escritos en cualquier máquina estén. La ráfaga corre en el banco del modelo de tareas.

| Corrida | Resultado | Integridad |
|---|---|---|
| Dos máquinas por persona, 10 personas (3 corridas) | 18-23 archivos retenidos y juntados | 0 de 294 líneas, 0 de 106 archivos perdidos |
| Mutación: paso 5 sólo lo ajeno (2 corridas) | — | 149-152 líneas y 48-51 archivos perdidos |
| Tres sesiones en un worktree (2 corridas) | — | 0 de 430 líneas, 0 de 170 archivos |
| Mutación: sin candado (2 corridas) | 20 de 30 sesiones mueren (`FETCH_HEAD`) | — |
| Una máquina sin red media jornada (2 corridas) | 10 intentos sin red, todo publicado al volver | 0 perdidos |
| Dos máquinas × dos sesiones, una sin red | 26 retenidos, 22 intentos sin red | 0 de 589 líneas, 0 de 211 archivos |
| Ráfaga de cierre, GitHub, espera 0-300 s | último a los 293 s; por publicación p50 2,5 s, p95 6,0 s, máx 7,1 s; reintentos máx 2 | sin pérdidas |
| Ráfaga de cierre, GitHub, sin espera | último a los 141 s; por publicación p50 21 s, p95 100 s, máx 129 s; reintentos máx 54 | sin pérdidas |
| Reclamos fuera de la ráfaga, GitHub (10) | 2,1 a 2,4 s | — |
| Tasas de la instancia de referencia, acciones humanas para otra persona (2 corridas) | mediana 8-9 commits por persona, máx 12-15 | sin pérdidas |
| Tasas de la instancia de referencia, acciones humanas para uno mismo (2 corridas) | mediana 1, máx 4 | sin pérdidas |
| Tasas de la instancia, `urgent` en 1 de cada 10 acciones humanas (2 corridas) | 135-145 commits; mediana 2, máx 5-6 | sin pérdidas |
| Tasas de la instancia, `urgent` en 3 de cada 10 (1 corrida válida) | 205 commits; mediana 3, máx 7 | sin pérdidas |

Una corrida más de la última fila se descartó: el temporal del sistema se llenó a mitad de camino y 17 de 20 procesos
murieron con «No queda espacio en el dispositivo».

En las corridas con las tasas de la instancia, faltaban al final del día entre 35 y 60 notas: eran exactamente lo escrito
después del cierre, que la sección 8 publica en el primer sync del día siguiente. Con ese sync agregado, 0 perdidas.
