---
caso: 610
titulo: ops tasks sync sin --now nunca publica, así que no hay cierre del día
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 610 — `ops tasks sync` sin `--now` sólo integra: el cierre del día no existe y lo propio que nadie espera no sale nunca solo

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el corazón del punto 8 de la fase 1c del plan
de equipos grandes (`docs/plans/large-teams.md:625-629`, §8 «Cuándo publica», `:418-452`). Sin él, lo que nadie espera
—notas, inbox, reservas, cierres, acciones humanas para uno mismo— queda en la máquina hasta que alguien escriba `ops
tasks sync --now`, y el piloto mide un modelo que no es el del plan.

## Resumen

El plan publica en tres momentos: el reclamo (592), lo que otro espera (593, 601) y **el cierre del día**, «en el primer
fin de sesión o de turno después de la hora de cierre, si hay algo propio pendiente», más «lo de un día anterior en el
primer sync siguiente», con una espera al azar antes de empujar. Hoy la tercera no existe: `ops tasks sync` sin `--now`
integra y vuelve, aunque haya pasado la hora de cierre. La clave `tasks.closing` se valida y no la lee nadie. Tampoco
hay registro de desde cuándo está pendiente cada cosa, así que «de un día anterior» no se puede decidir, y `ops context`
no avisa cuántos días lleva algo sin publicar.

Este caso entrega **qué decide publicar y cuándo**; quién lo dispara al cerrar la sesión o el turno es el 615. Las
`urgent`, el sufijo del mensaje y el aviso de más de 3 son el 611, el 612 y el 613.

## Reproducción

**La base común de los casos 610 a 624.** Es un banco de dos máquinas con `machines(label, 'sidecar', { people })` de
`test/support/tasks-bench.js`, bajo `/var/tmp`, con el motor de `HEAD` `a3ff0210` y git 2.53.0. Lo arma así:

- un registro con `ana`, `beto` y `carla`, los tres en el equipo `pagos`, y `leads: { pagos: ['carla'] }`;
- en el árbol, publicados, `people/ana/backlog/propio.md` con `sumar` y `restar`, y
  `teams/pagos/backlog/ana.cobros.md` (`owner: ana`) con `cobrar` y `reembolsar`;
- la máquina 2 integra una vez al armarlo;
- cada comando corre como `node engine/cli/ops.js …`, con `CAUCE_OWNER=<email>` y `CAUCE_RUNNER=<id>` de la persona.

Cada caso dice qué agrega a esta base. El banco se borra al terminar.

Acá, en la máquina 1, con `ana`:

1. `tasks.closing` pasa a `"00:01"` en `ops.config.json` y se commitea (sync lee la clave de `HEAD`, caso 586).
2. Se escriben `people/ana/notes/m1.md` y `people/ana/inbox/ideas/una.md`, sin publicar.
3. `ops tasks sync <ops>`, sin `--now`.

## Síntoma

```
$ ana: ops tasks sync (pasada la hora de cierre, 00:01)
✓ el árbol de tareas ya estaba al día
(exit 0)
bare tasks antes: "hitos\nseed\ntasks: init"
bare tasks después: "hitos\nseed\ntasks: init"
git status del árbol: "?? people/ana/inbox/\n?? people/ana/notes/"
$ ana: ops context (líneas que hablan de publicar)
(ninguna)
(exit 0)
```

Pasada la hora de cierre y con dos cosas propias pendientes, el bare no se mueve y `context` no dice nada. El banco se
borró al terminar (la ruta resuelta era `/var/tmp/cauce-test-<pid>-<sufijo>/p-closing1`).

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/tasks-sync.js:378-388` (`sync`): sin `--now` llama a `integrate` y a `report`, y nada más. Publicar está
  sólo detrás de `--now` (`:379-382`).
- `engine/config/validate.js:372-389`: `tasks.closing` se valida como `HH:MM`. `grep -rn closing engine/cli` no da
  ningún lector.
- `engine/cli/tasks-publish.js:34`: `REASONS` es `claim`, `waits` y `now`; no hay razón de cierre del día.
- No hay estado de «pendiente desde»: `integrate` devuelve lo que llegó y lo que se quedó (`tasks-sync.js:13-18`), no
  lo propio sin publicar ni desde cuándo.
- `engine/cli/done.js:92` (`LATER`) le promete a quien cierra «sale con lo próximo que publiques (ops tasks sync --now
  lo adelanta)». Es cierto, porque hoy sólo `--now`, un reclamo o un cierre esperado publican. El 593 lo escribió así a
  propósito hasta que existiera este caso (su `## Cierre`, Fix 2).

## Fix propuesto

Lo decidido por el plan (§8 y §14, decisiones del 2026-11-23 «Un commit al cierre del día…», «Sin temporizador del
sistema» e «Intervalos iniciales»). Nada de esto se reabre.

1. **La decisión es una función pura**, `due({ now, closing, closedOn, pendingSince })`. Publica si hay algo propio
   pendiente y se cumple una de dos:
   - pasó la hora de cierre de hoy, en hora local, y esta máquina no hizo todavía su publicación de cierre de hoy
     (`closedOn` distinto de hoy). Así publica sólo el **primer** sync después del cierre;
   - algo pendiente es de un día anterior (`pendingSince` antes de hoy). Es lo de quien trabajó después del cierre o
     cerró la sesión antes.

   `closing` sale de `tasks.closing`, y si falta, `17:00` (§8). **`closedOn` se marca sólo cuando la publicación de
   cierre sale.** Si el primer sync después del cierre no tenía nada pendiente, no se marca, y lo que se escriba
   después sale en el sync siguiente del mismo día. Es lo que pide el plan: el cierre corre «si hay algo propio
   pendiente» (`:425`).
2. **«Pendiente desde» es un estado escrito** (R28): `<git-dir>/cauce-sync.pending`, por máquina y no versionado, con
   cada ruta propia sin publicar y el primer día en que un sync la vio así. Lo actualiza cada `integrate`, y lo que se
   publica sale de ahí. La fecha es la menor entre la de ese registro y el `mtime` del archivo: si la sesión de ayer
   murió con `SIGKILL` antes de cualquier sync, el `mtime` sigue diciendo que es de ayer. Un commit local sin empujar
   cuenta con su fecha. `closedOn` va en el mismo archivo.
3. **`ops tasks sync` sin `--now`** integra y, si `due` lo pide, publica con `reason: 'closing'`, que es la cuarta
   razón de `REASONS`. El mensaje es el de siempre, `publish <persona>: <n> done, …`. Es la misma función que llama el
   hook del 615, y también la que corre una persona a mano.
4. **La espera al azar** va antes de tomar el candado del worktree, sólo con `closing` y sólo en el sync despegado del
   615, con `--background` (decisión 1): uniforme entre 0 y
   `min(5 s × personas del registro, 600 s)` (§8, `:482-487`). Si la espera fuera dentro del candado, las demás
   sesiones de la máquina quedarían en `busy` hasta 60 s. Lo que sale en el momento no espera (`claim`, `waits`,
   `now`). La espera queda escrita en el mismo estado (`waiting until`), y `context` dice «el cierre del día sale a
   las HH:MM:SS» mientras dura. Es el «`ops` dice cuando está en cola» de §8.
5. **Sin nada propio pendiente, no hay commit.** Ya es así: `attempts` no commitea sin filas
   (`tasks-publish.js:341`). Pasa a ser una aserción, para que la publicación automática no lo rompa.
6. **`ops context` avisa al abrir sesión** cuántos días hay algo sin publicar, si es más de uno, y desde cuándo:
   «LOCAL  3 ruta(s) sin publicar desde 2026-11-27 (2 días)». Es la línea de §8 «`ops context` avisa…» (`:442`) y la de
   «Sin red» (`:471-473`, «muestra lo local y desde cuándo»).
7. **El texto de `LATER`** (`done.js:92`) pasa a nombrar el cierre: «sale en tu cierre del día (17:00) o con lo
   próximo que publiques». El consejo de `claim` es otra constante con un texto paralelo (`TREE_ADVICE`,
   `engine/cli/claims.js:179`, caso 592), y se cambia aparte, a mano.

**Sin la clave `tasks`**, nada cambia: `sync` se niega como hoy, y `context` y `done` dan la salida de antes. La
comparación va lado a lado.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `due` ignora la hora de cierre y publica siempre | «antes del cierre y sin nada de un día anterior, sync no publica» |
| `due` no publica nunca | «pasado el cierre, el primer sync publica lo pendiente, y el segundo del mismo día no» |
| `closedOn` no se escribe | la misma, en su segunda mitad |
| `closedOn` se marca sin haber publicado | «pasado el cierre y sin nada, lo que se escribe después sale en el sync siguiente del día» |
| `pendingSince` se ignora | «con algo de ayer, el sync de la mañana publica» |
| se usa sólo el registro y no el `mtime` | «lo escrito ayer sin ningún sync que lo viera sale a la mañana» |
| la espera se hace con el candado tomado | «mientras el cierre espera, otro sync de la máquina integra sin quedar en busy» |
| la espera se aplica al sync a mano | «un `ops tasks sync` a mano pasado el cierre publica sin esperar» |
| la espera se aplica a `claim` o `waits` | «un reclamo no espera aunque sea pasado el cierre» |
| la espera no tiene tope | prueba pura de `wait`: 200 personas dan como máximo 600 s |
| commit vacío | «pasado el cierre y sin nada propio, el bare no se mueve» |
| `context` no lee el estado | «con algo de hace dos días, context dice LOCAL … (2 días)» |

Las pruebas de `due` y de la espera son puras, con la fecha como argumento. Las del banco usan `closing: "00:00"`
(siempre pasado) y `"23:59"` (siempre futuro), y se saltean dentro del minuto de medianoche para no fallar por la hora.
No hace falta una variable que cambie el reloj, y así no queda una que alguien use para adelantar el cierre.

**Lo que este caso no mide sin el 615:** el disparo real desde el fin de sesión. Hasta entonces el cierre corre cuando
una persona escribe `ops tasks sync`, y eso ya se prueba en el banco.

## Decisiones

1. **Decidido el 2026-11-29: la espera al azar es sólo del sync despegado del 615, y el `sync` a mano publica sin
   esperar.** La ráfaga que la espera reparte es la de los fines de sesión, que llegan juntos; un sync a mano es una
   persona sola, que si no esperaría hasta 300 s en primer plano con sesenta personas. El plan decía «el cierre del día
   espera» sin distinguir quién lo corre (`:482`). El lanzador del 615 se lo dice al `sync` con `--background`.

Se decidieron acá, porque no cambian el producto más allá de lo que el plan decidió:

2. **Un `ops tasks sync` a mano, sin `--now`, también publica si toca.** Es la misma función que el hook, y sería raro
   que el comando que la persona escribe hiciera menos que el que corre solo.
3. **«Pendiente desde» por máquina, y no por persona.** Cada máquina publica sólo lo suyo (§8, `:486`); una fecha por
   persona pediría leer las otras máquinas.
4. **Una ruta que no se publica por un rechazo propio** (`check`, un secreto, el 621) no vuelve a disparar la
   publicación en cada sync: `due` mira lo que se puede publicar, no lo que quedó afuera. Si no, una entrada con un
   secreto haría un intento con integración completa en cada fin de turno.

## Tradeoffs

- **Publicar solo agranda lo que se pierde por el 621.** Hoy, después de una ruta retenida, el próximo `--now` publica
  la versión local y pisa la de la otra máquina (lo mide el 621). Con este caso, ese `--now` lo hace el cierre del día
  sin que nadie lo escriba. **El 621 va antes.**
- **La ráfaga del cierre** la reparte la espera al azar. Está medida contra GitHub (§2, punto 1: 293 s, p95 de 6,0 s
  por publicación); con el motor real se vuelve a medir en el piloto.
- **La hora local y el cambio de horario**: un día de 23 o 25 horas corre el cierre una hora. Es aceptable, porque el
  plan pide «hora local de cada máquina».
- **El registro y el `mtime`**: un `touch`, o un checkout que reescribe el archivo, cambia el `mtime`. Lo peor que hace
  es adelantar una publicación a la mañana siguiente.
- **Retroceso posible en el 593 y el 592**: `LATER` lo leen `done` y `claim`, y sus pruebas aseveran el texto
  (`test/cli/done-waits.test.js`, `test/cli/claims-tree.test.js`). Cambian junto, y la salida de antes y la de después
  van lado a lado.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c del plan de equipos grandes, 2026-11-29, sobre `feat/large-teams` en `a3ff0210`.

## Relacionados

- 598, `publishOwn` y `--now`: este caso suma la razón `closing`, con el canal de siempre.
- 590, `integrate`: este caso le suma el registro de lo pendiente.
- 615, el hook que lo dispara; 611, las `urgent`; 612, el mensaje; 613, el aviso de más de 3.
- 612 y 613 (cierre del 2026-11-30): el cierre del día publica con `publishOwn(…, { reason: 'closing' })`, que ya
  escribe ` (day close)`, y cambia el texto del aviso de más de 3 en `warning` (`engine/cli/tasks-pace.js:72`): de
  «salir con lo próximo que se publique» al cierre del día.
- 621, lo retenido que el próximo publish pisa: va antes.
- 618, el reclamo viejo: el cierre del día es quien renueva `seen:` en las reservas.
- 593, el texto de «nadie la espera».
- 624, el archivado de lo personal, que corre en este mismo cierre del día.

## Cierre

Se construyó junto con el 622 y el 614, en un solo diff sin commitear sobre `5dc8d7be` en `feat/large-teams`: los tres
leen y escriben el mismo estado por máquina (`engine/cli/tasks-state.js`) y llaman a `integrate` con opciones nuevas, y
por eso se midieron y revisaron juntos. Es motor puro, sin modelo. Se cerró después del contraste del cierre, de aplicar
sus correcciones y de `npm run ci` sobre el código final. Lo del diff que es de este caso:

- `engine/cli/tasks-state.js` (nuevo), la parte de `cauce-sync.pending`: `read`, `write`, `refresh` y `settle`; `passed`
  (`:63`), `due` (`:70`), `jitter` (`:77`), `local` y `lines` (las líneas `LOCAL`) y `nextClosing` (`:143`). La parte de
  `cauce-sync.last` es del 622.
- `engine/cli/tasks-closing.js` (nuevo): `closing` (`:28`) integra, refresca lo pendiente con el candado tomado, decide
  con `due`, espera al azar sólo con `--background` y publica con `reason: 'closing'`; `print` y `marked` dicen el
  resultado.
- `engine/cli/tasks-publish.js`: `select` devuelve también `touched`; `outgoing` (`:386`) calcula en seco lo que
  `publishOwn` publicaría; `publishOwn` recibe `closes`, llama a `ST.settle` (`:438`) y suma `closedToday` al `pace`
  (`:442-443`).
- `engine/cli/tasks-sync.js`: `integrate` recibe `then`, y su cuerpo pasó a `locked` sin cambios de lógica; `sync` sin
  `--now` delega en `closing` (`:490`), y `--background` con `--now` o `--resolve` sale con USAGE (`:472-473`); `report`
  recibe el texto de lo marcado.
- `engine/cli/args.js` y `ops.js`: `--background` en `tasks`. `engine/cli/planning.js`: `local` en el JSON y las líneas
  `LOCAL` (`:282` y `:291`).
- Textos: `later` en `done.js:96-99` (antes `LATER`), `treeAdvice` en `claims.js:187` (antes `TREE_ADVICE`) y
  `warning` en `tasks-pace.js:72-76`.
- Pruebas: `test/cli/tasks-closing.test.js`, nueva, con 21; los textos de `done-waits.test.js` y `claims-tree.test.js`;
  una nueva en `tasks-mark.test.js:68`; `machines()` de `test/support/tasks-bench.js` fija `closing: '23:59'`, igual que
  el banco de subcarpeta de `tasks-consolidate.test.js`, y la regex de `tasks-sync.test.js` nombra `closing`.

Contra el caso:

- **Prioridad**, alta: no se movió. Lo que la sostenía —lo que nadie espera no sale nunca solo— queda a medias: sale con
  el primer `ops tasks sync` pasada la hora de cierre, y lo que lo dispara solo al cerrar la sesión es el 615.
- **Resumen**, sus cuatro daños: el cierre existe; `tasks.closing` lo lee `closingOf` (`tasks-state.js:58`), con `17:00`
  si falta; hay registro de desde cuándo está pendiente cada ruta; y `context` lo avisa con `LOCAL`.
- **Reproducción y Síntoma**: repetidos sin modelo con `repro.js` del constructor, el CLI y git reales en bancos de
  `/var/tmp`, en sidecar y embebido. Con el motor de `5dc8d7be` (`610-baseline-*.txt`, 11:19) dio lo del caso. Con el
  código final (`610-close-*.txt`, 12:48), igual a la sonda de la revisión 1 salvo los hashes, lado a lado:

```
                         5dc8d7be                                     final (sidecar y embebido)
ops tasks sync, 00:01    ✓ el árbol de tareas ya estaba al día         ✓ … ya estaba al día
                                                                       · cierre del día (pasó la hora de cierre):
                                                                       ✓ publicado en el árbol de tareas: …, 2 ruta(s)
bare tasks, el último    hitos                                         publish ana: 1 inbox entry, 1 note (day close)
git status del árbol     ?? people/ana/inbox/ y ?? people/ana/notes/   limpio
sin la clave tasks       —                                             idéntico a 5dc8d7be (diff vacío)
```

  `context` no dice nada en los dos: lo pendiente es de hoy, y `LOCAL` aparece con más de un día.
- **Causa raíz**: las citas, abiertas en `5dc8d7be` (el caso cita `a3ff0210`). `sync` es `tasks-sync.js:459-478`, no
  `:378-388`; `tasks.closing` se valida en `engine/config/validate.js:380-388`; `REASONS` ya traía `closing`, que sumó
  el 612 (`tasks-publish.js:36`); «sin filas no commitea» es `:359` y no `:341`; `LATER` sí es `done.js:92`; y
  `TREE_ADVICE` es `claims.js:184`, no `:179`.
- **Fix propuesto**, paso por paso:
  1. *`due` pura*: hecho, `due({ now, closing, closedOn, pendingSince })` devuelve `hour`, `earlier` o vacío, con su
     prueba pura (`tasks-closing.test.js:66`). `closedOn` se marca sólo si salió algo, y además sólo si la publicación
     fue pasada la hora de cierre (revisión 1, abajo).
  2. *El estado escrito*: hecho distinto en dos cosas. Lo pendiente no lo refresca cada `integrate` sino cada `ops tasks
     sync` sin `--now`, desde `then` de `integrate` con el candado tomado: `context`, `claim` y `done` integran sin
     refrescarlo. Y lo que registra es lo que `publishOwn` publicaría (`outgoing`), no toda ruta propia sin publicar,
     así que lo rechazado o retenido no cuenta (decisión 4). La fecha es la menor entre el registro, el `mtime` y la del
     commit local que trae la ruta (`:163` y `:175`). `closedOn` y `waiting` van en el mismo archivo.
  3. *`sync` sin `--now` publica si `due` lo pide*: hecho, con ` (day close)` del 612 (`:103`).
  4. *La espera al azar*: hecho, sólo con `--background`, uniforme hasta `min(5 s × personas, 600 s)` (`:81`). Va fuera
     de los dos candados —entre el de la integración y el de `publishOwn`—, no antes de ambos, y otro sync integra
     mientras tanto (`:228`). Queda en `waiting`, y `context` dice «LOCAL  el cierre del día sale a las HH:MM:SS». Al
     despertar, si la causa era la hora y otro sync de la máquina ya cerró hoy, no publica. `claim` y `waits` no esperan
     (`:214`), y el sync a mano tampoco (`:203`).
  5. *Sin nada propio, sin commit*: hecho como aserción, «publishOwn con closing y nada propio no commitea» (`:139`).
  6. *`LOCAL` en `context`*: hecho, con más de un día (`:256`), también con un commit local bloqueado (`:330`).
  7. *El texto de `LATER`*: hecho distinto. Dice «sale con tu cierre del día —el primer ops tasks sync desde las 17:00—
     o con lo próximo que publiques (ops tasks sync --now lo adelanta)», y «desde mañana a las 17:00» si esta máquina ya
     cerró hoy (`nextClosing`). El texto del caso prometía un disparo que no existe hasta el 615 (revisión 1, N2) y era
     falso si hoy ya se había cerrado (revisión 2, T1). El consejo de `claim` se cambió en esta tanda, con el mismo
     texto (decisión de quien coordina, abajo).
- **Sin la clave `tasks`**: comprobado. `probe-nokey.js` corre `context`, `context --json`, `tasks sync`, `claim` y
  `done` en sidecar y embebido, y da lo mismo que `5dc8d7be` (`nokey-baseline.txt` contra `nokey-close.txt`, 12:48).
- **Mutaciones declaradas**: las doce, rojas (`mutations.txt`, 11:41; las que tocaban código movido, otra vez en
  `mutations-2.txt`, 12:21). M11, el commit vacío, no la pone roja la prueba que nombra la tabla, porque sin nada
  pendiente `due` no llama a `publishOwn`; la pone roja la de `:139`, que es el paso 5. Al cerrar, M2 y M8 sobre el
  código final, rojas (`close-mutations.txt`, 12:50).
- **Las horas `00:00` y `23:59` del banco**: hecho, y esas pruebas se saltean en el minuto de medianoche (`:55-56`).
- **«Lo que este caso no mide sin el 615»**: sigue sin medirse; es del 615.
- **Decisión 1**: hecha como se decidió el 2026-11-29. **Decisiones 2 a 4**: hechas. La 4 la cuidan la prueba del commit
  bloqueado (`:330`, rojas con N4a y N4b) y la del secreto (`:190`), que desde el contraste del cierre mira además que
  no hubo intento de cierre (`:199-200`): antes, contar como pendiente lo rechazado (`610-D4`) la dejaba verde, porque
  sin filas igual no hay commit; ahora la pone roja.
- **Tradeoff 1**, el 621 va antes: está `resuelto`, y `outgoing` usa el mismo `select` que deja lo retenido en `left`
  (lo leyó la revisión 1).
- **Tradeoff 2**, la ráfaga contra GitHub: no se midió; queda para el piloto, como decía.
- **Tradeoff 3**, hora local y cambio de horario: `due` y `dayOf` usan la hora local y `local` redondea los días de 23
  o 25 h (leído por la revisión 1); no hay prueba de cambio de horario (anotado).
- **Tradeoff 4**, un `touch` o un checkout que cambia el `mtime`: no se probó. Lo peor sigue siendo adelantar una
  publicación a la mañana siguiente.
- **Tradeoff 5**, retroceso en el 593 y el 592: las aserciones de texto de `done-waits.test.js` y `claims-tree.test.js`
  cambian junto, ancladas a la frase entera, y la sonda del 614 muestra el consejo de `claim` de antes y el de después.
  Las regex de ausencia pasaron a nombrar la frase nueva: con la vieja habrían pasado siempre.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 612 tiene ahora quien escribe ` (day close)`; el 613 cambia de frase (abajo); el 615, el 611 y el
  618 suman una línea con lo que reciben; el 593 queda con su texto nuevo; el 624 corre en este cierre.

Lo que el enunciado no preveía:

- **Un cierre de un día anterior hecho a la mañana no es el cierre de hoy** (revisión 1, B2). Marcaba `closedOn` y
  callaba el de la tarde, y desde ahí lo de cada día salía al día siguiente. Ahora `closing` le pasa a `publishOwn` el
  día que cierra sólo si ya pasó la hora (`closes`), y la tarde publica igual (`:312`). Cuesta dos commits `(day close)`
  ese día, que cuenta el aviso del 613.
- **La hora por defecto ponía la suite a depender de la hora** (revisión 1, B1): tres pruebas existentes fallaban
  pasadas las 17:00 locales, que en CI es de 17:00 a 23:59 UTC. El banco fija `23:59`, y las suites del árbol dieron 274
  de 274 en la hora local, en `Europe/Berlin` y en `Asia/Kolkata` (`tz-runs-2.txt`, 12:17).
- **Lo marcado del 617 sale con el cierre** (N3): el `sync` que publica el cierre ya no dice «salen con lo próximo que
  publiques» de lo que acaba de salir (`tasks-mark.test.js:68`).
- **Un commit local que no puede salir** (N4): las rutas propias siguen contando para `LOCAL`, y el cierre no se
  intenta (`:330`). **Una falla al calcular lo que saldría** (N5) se dice por stderr, y `sync` sale con 0 (`:349`).
- **El aviso de más de 3 del 613 cambia de frase**: «salir con el cierre del día —el primer ops tasks sync desde la hora
  de cierre— o con ops tasks sync --now», con «desde mañana» si ya cerró hoy (`:273` y `:283`). Deja sin efecto la
  decisión del 2026-11-30 del 613 («mientras no exista el cierre del día…»), y el plan lo anota.
- **Decidido el 2026-11-30 por quien coordina:** el consejo de `claim` se cambia en esta tanda, junto con el de `done`.

Anotado, sin arreglar. Ninguno impide entregar.

- **La carrera de `waiting`** (revisión 1, N1): se escribe fuera del candado, leyendo y reescribiendo el estado. Cruzada
  con un `settle` de otro proceso puede pisar `closedOn`, y el sync despegado publicaría un segundo `(day close)`, que
  sólo hace commit si hay algo nuevo. La ventana es de microsegundos y ninguna prueba la ejerce.
- **Una corrida de la suite que cruce las 23:59→00:00** todavía puede publicar un cierre o un `earlier`: es el mismo
  salto de medianoche que acepta el diseño. **No hay prueba de cambio de horario.**
- **Hasta el 615 nada dispara el cierre solo**, y los textos de `done`, `claim` y el aviso lo dicen nombrando el primer
  `ops tasks sync`. Cambiarlos le toca al 615, y sus Relacionados lo dicen.
- **La pasada de comentarios de quien cierra** encontró la misma razón —hasta el 615 nada corre el cierre solo— en dos
  comentarios. **Corregido** el 2026-11-30 a las 15:07 por quien coordina: `done.js:95` quedó en una línea, sin la
  razón, que vive sólo en `tasks-state.js:141-142`. Es un cambio de comentario, y lo cubre el `npm run ci` del punto 13.
- **El texto de `done` dentro de `autobuild`**: el prompt de cierre (`automatization/workflows/autobuild.js:2773-2775`)
  le dice al agente que, si `done` sugiere `ops tasks sync --now`, no lo corra; el texto nuevo nombra además «el primer
  ops tasks sync», sin `--now`. La corrida real del 622 no lo muestra: su `done` tenía a alguien esperando, así que el
  agente leyó «se publicó en el momento» y no este texto (no corrió `sync` ni `--now`). Que un agente no corra `sync`
  al leer «nadie la espera» sigue siendo hipótesis.

Lo corrido (scratchpad de la sesión: `evidencia-610-622-614.md`, `610-622-614-*` y los archivos que se nombran). La
línea de base es de las 11:19 y los planes (`610-plan.md`, `622-plan.md`, `614-plan.md`) de las 11:25:57. La primera
prueba nueva nació a las 11:27:12, y de los archivos nuevos del motor el más viejo que conserva su hora de creación es
`tasks-closing.js`, de las 11:31:26 (`tasks-state.js` se recreó a las 12:40:35); la hora del primer cambio a un archivo
existente no quedó registrada. El último cambio de conducta al código es de las 12:40:35 (`tasks-state.js`, el renombre
de la revisión 2) y el último a las pruebas, de las 12:36:00. Después, a las 15:07:13, quien coordina cambió dos
comentarios —`done.js:95` y `tasks-fresh.js:19`— y nada más: el diff contra el motor de la corrida real del 622
(`82ab6e61`) son esos dos comentarios.

- **El rojo**: contra `5dc8d7be`, `tasks-closing.test.js` dio 11 rojas de 15 (`red-head-tasks-closing.txt`, 11:29). Las
  cuatro verdes son guardas de ausencia —el secreto, el reclamo que no espera, `--background` con `--now` y el commit
  vacío—. M9 pone roja la del reclamo y M11 la del commit vacío; la de `--background` con `--now` la puso roja el
  contraste del cierre (`610-BG`), y la del secreto, con la aserción que sumó quien construyó después del contraste, la
  pone roja `610-D4`. Las de la revisión 1, rojas contra la versión anterior (`rev1-red-B1.txt` y `rev1-red-new.txt`,
  12:18), y las de la revisión 2, 4 de 4 rojas (`rev2-red.txt`, 12:36).
- **Las mutaciones**, en copias de `ops copy` vistas en verde antes de mutar: 21 de 21 rojas (`mutations.txt`, sobre 38
  de 38 verdes) y 14 de 14 después de la revisión 1 (`mutations-2.txt`, sobre 77 de 77). Al cerrar, en una copia nueva
  en `/var/tmp` con el código final, 34 de 34 en verde, M2 y M8 rojas, y otra vez 34 de 34 (`close-copy-green.txt` y
  `close-mutations.txt`, 12:49-12:50). La copia se borró después de leer la ruta resuelta.
- **La sonda sin modelo**: la línea de base, la de después (11:38), la de la revisión 1 (12:22) y la de cierre (12:48),
  esta última sobre el código final.
- **Dos revisiones independientes**, de subagentes que no construyeron: la 1 (`610-622-614-review-1.md`, 12:03) aprobó
  con correcciones —B1, B2 y B3 impedían entregar o empeoraban—; la 2 (`610-622-614-review-2.md`, 12:34) aprobó, con T1
  y T2 de texto. Esa última ronda la revisó quien coordina.
- **La cadena de `npm run ci` a mano**, sin `npm` y con lo nuevo stageado (`ci-chain.sh`): sobre el código de las 12:40,
  todos los pasos con 0, 2408 de 2408 y «182 archivo(s) en su piso o por encima» (`ci-chain-rev2b.txt`, 12:43-12:46).
  Antes, 2407 de 2407 en la hora local y con `TZ=Asia/Kolkata` (`ci-chain-rev1-*.txt`, 12:25 y 12:27).
- **El contraste del cierre** (`contraste-610-622-614.md`, 15:10-15:25), de un subagente que no construyó ni cerró:
  rehízo el rojo contra `5dc8d7be` con las pruebas finales, seis mutaciones, la recuenta de la corrida real, las anclas
  y las horas. Encontró dos mutaciones que sobrevivían (`610-D4` y `614-I`), un comentario que afirmaba sin medir
  (`tasks-fresh.js:17`) y textos imprecisos en los cierres, el CHANGELOG y el plan. Quien construyó sumó las dos
  pruebas y corrigió el comentario a las 15:19 (`610-622-614-builder-report.md`, «Contraste de los cierres»): en una
  copia verde antes de mutar (`contraste-copy-green.txt`, 2 de 2), `A1-D4` y `A2-614i` quedaron rojas
  (`mutations-3.txt`), y las afectadas y `test/repo` dieron 46 de 46 y 173 de 173 (`contraste-after.txt`). Los textos
  se corrigieron en el cierre.
- **`npm run ci`** sobre el código final, de 15:22 a 15:24: exit 0, 2409 de 2409 y 182 archivos en su piso
  (`610-622-614-npm-ci-2.txt`).

**Sin probar:** el disparo desde el fin de sesión (615); `ops tasks sync --background` despegado de verdad, con su
espera real (la prueba corre `closing()` en el mismo proceso con `sleep` inyectado); la ráfaga y la latencia contra
GitHub; el cambio de horario; la carrera de `waiting`; y un agente de `autobuild` leyendo el texto nuevo de `done`.

### Lista de cierre

1. hecho: `610-baseline-*.txt` (11:19), con el motor de `5dc8d7be` sacado con `git archive` a `/var/tmp`; el plan es de
   las 11:25:57, anterior a la primera prueba nueva (11:27:12) y a `tasks-closing.js` (11:31:26); la hora del primer
   cambio a un archivo existente no quedó registrada.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo contra `5dc8d7be` (`red-head-tasks-closing.txt`), y las de cada revisión contra la versión anterior
   (`rev1-red-*.txt`, `rev2-red.txt`); en verde, 2408 de 2408 en la cadena de ci y 34 de 34 en la copia de cierre.
4. hecho: las doce declaradas, rojas, más las de la revisión 1 (B2, N2, N3, N4, N5), rojas; M11 la pone roja `:139` y
   no la prueba que nombra la tabla (arriba). Al cerrar, M2 y M8 sobre el código final, y en el contraste `610-B2` y
   `610-BG`, rojas. `610-D4` sobrevivía en el contraste: la prueba del secreto no miraba que no hubo intento de cierre.
   Quien construyó sumó la aserción (`:199-200`) y la vio roja con D4 (`mutations-3.txt`). Ninguna sobrevive.
5. hecho: lo que se reemplaza es `sync` sin `--now` que sólo integraba y el texto de `LATER` y de `TREE_ADVICE`. Lado a
   lado, en la sonda (tabla de arriba) y en la del 614 para `claim`; las aserciones de ausencia son las regex nuevas
   de `done-waits` y `claims-tree`, y la de `:91`, que antes del cierre no publica, roja con M1.
6. hecho: la sonda en bancos de `/var/tmp`, sin dobles, con el CLI y git reales, en sidecar y embebido, sobre el código
   final: lo viejo se fue —el bare ya no queda quieto pasada la hora— y sin la clave nada cambió.
7. no aplica: el caso no pide una corrida con modelo; el cierre del día es el CLI y git. Su disparo desde un runner es
   del 615. La corrida real del 622 no ejerció el texto de «nadie la espera» (anotado).
8. hecho: corrieron `sync` antes y después de la hora, con algo de ayer, con `mtime` viejo, con un commit local, con un
   secreto, con un commit bloqueado, `--background` por `closing()` y la negativa por el CLI, `claim` y `done` sin
   esperar, y `context` con `LOCAL`. No corrió `--background` despegado de verdad. La sonda, la copia de cierre y la
   cadena de ci son posteriores al último cambio de conducta; lo cambiado después —dos comentarios a las 15:07, y una
   aserción y un comentario a las 15:19— lo cubren `mutations-3.txt` y `npm run ci` de 15:22.
9. hecho: dos máquinas, dos modos, dos personas, dos motores (`5dc8d7be` y el final) y tres husos horarios.
10. hecho: dependían del texto viejo `done-waits`, `claims-tree` y la prueba del aviso del 613, corregidas; de la hora
    por defecto, tres pruebas existentes (B1), corregidas en el banco; del cuerpo de `integrate`, `claims-tree.js:219`,
    `tasks-publish.js:342` y `tasks-consolidate.js:352`, que no cambian de conducta. El prompt de `autobuild` que lee el
    texto de `done` sigue nombrando `--now` (anotado). La decisión del 613, el plan y el CHANGELOG se corrigieron en
    este cierre; el 615, el 611, el 618 y el 624 suman su línea, y el 619 sólo cambió su cita del plan.
11. hecho: dos revisiones independientes; la 1 (12:03) aprobó con correcciones, que se hicieron con prueba roja y
    mutación; la 2 (12:34) aprobó, y su ronda de texto la revisó quien coordina. Ninguna dejó nada que impida entregar.
12. hecho: la pasada de quien construyó (sacó uno que repetía `tasks-kept.js`) y la de quien cierra sobre los 111
    renglones de comentario que agrega el diff (`git diff HEAD -- engine automatization test | grep -cE '^\+\s*//'`: 87
    en `engine`, 2 en `automatization` y 22 en `test`); encontró una razón escrita dos veces, que quien coordina dejó en
    un solo lugar a las 15:07 (`comments`, `repo` y `language`, 23 de 23, confirmado por el contraste del cierre).
13. hecho: `npm run ci` sobre el código final, después de las correcciones del contraste, de 15:22 a 15:24: exit 0, 2409
    de 2409 y 182 archivos en su piso (`610-622-614-npm-ci-2.txt`). Antes, a las 15:11-15:13, 2408 de 2408
    (`610-622-614-npm-ci.txt`), y la cadena a mano, 2408 de 2408 (`ci-chain-rev2b.txt`).
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, las citas, los siete pasos del Fix, la línea
    sin la clave, las doce mutaciones, las horas del banco, la nota del 615, las cuatro decisiones, los cinco Tradeoffs,
    Contexto y Relacionados.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
