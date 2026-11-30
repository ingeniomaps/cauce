---
caso: 610
titulo: ops tasks sync sin --now nunca publica, así que no hay cierre del día
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 610 — `ops tasks sync` sin `--now` sólo integra: el cierre del día no existe y lo propio que nadie espera no sale nunca solo

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es el corazón del punto 8 de la fase 1c del plan de equipos
grandes (`docs/plans/large-teams.md:625-629`, §8 «Cuándo publica», `:418-452`). Sin él, lo que nadie espera —notas,
inbox, reservas, cierres, acciones humanas para uno mismo— queda en la máquina hasta que alguien escriba
`ops tasks sync --now`, y el piloto mide un modelo que no es el del plan.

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
