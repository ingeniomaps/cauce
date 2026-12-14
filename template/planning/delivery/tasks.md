# El árbol de tareas

> Opt-in. Sin la clave `tasks` en `ops.config.json`, nada de esto existe y la instancia trabaja como siempre.

Para un equipo que pasa de una veintena de personas trabajando con agentes. La cola, los reclamos, lo hecho, el inbox y
las acciones humanas salen de `planning/` y pasan a un árbol aparte, partido en tres alcances —lo global, cada equipo y
cada persona—, que se publica con un commit al día por persona y unos pocos más cuando otra persona espera algo.
`roadmap/`, las reglas, las ADR y lo consolidado siguen en `planning/`, por PR, como siempre. Por qué una instancia con
este árbol y no una instancia por equipo: `teamwork.md`, «Cuando el equipo crece o se achica».

## Contenido

- [Prenderlo](#prenderlo)
- [Las carpetas y quién escribe qué](#las-carpetas-y-quién-escribe-qué)
- [Tomar trabajo](#tomar-trabajo)
- [Cuándo se publica](#cuándo-se-publica)
- [Lo que muestra `ops context`](#lo-que-muestra-ops-context)
- [Revisar la tarea de otra persona](#revisar-la-tarea-de-otra-persona)
- [Pedirle algo a otra persona](#pedirle-algo-a-otra-persona)
- [Cuánto tardó cada tarea de un hito](#cuánto-tardó-cada-tarea-de-un-hito)
- [Consolidar un hito](#consolidar-un-hito)
- [Lo que no se hace a mano](#lo-que-no-se-hace-a-mano)
- [El paso del tiempo: reclamos viejos, archivo y bajas](#el-paso-del-tiempo-reclamos-viejos-archivo-y-bajas)
- [El CI y el modelo de amenaza](#el-ci-y-el-modelo-de-amenaza)

## Prenderlo

**Dónde vive.** Con la instancia al lado de los repositorios (`mode: sidecar`), el árbol es una rama huérfana del
repositorio de la instancia —`repo` es su `origin`—, y se monta como worktree en `<repo-de-la-instancia>-tasks`. Con la instancia dentro del producto (`mode: embedded`), el árbol es un repositorio
propio desde el primer día. La ruta local se cambia con `tasksPath` en `ops.config.local.json`.

**La clave.** En `ops.config.json`, por PR, como cualquier cambio de la configuración:

```json
"tasks": { "repo": "git@github.com:acme/acme-ops.git", "branch": "tasks", "closing": "17:00" }
```

`repo` y `branch` son la única pareja a la que `ops` empuja el árbol, y es la autorización de R10 para eso y nada más.
`closing` es la hora del cierre del día, en la hora local de cada máquina; sin ella, 17:00. Prender la clave o cambiar la pareja lo frena
el guard de las llaves que aflojan hasta que una persona lo confirme.

**El registro de personas.** `organization/people.json` dice quién es cada uno, de qué equipos es, quién lidera cada
alcance y quién cumple cada rol. Se cambia por PR, y lo que un agente le suma —una persona, un id, un `github`, un
equipo, un lugar en `leads` o `roles`— frena hasta que una persona lo confirme, también antes de prender la clave
`tasks`, que es cuando el registro se prepara:

```json
{
  "people": {
    "ana":  { "ids": ["ana@acme.com"], "github": "ana-acme", "teams": ["pagos"] },
    "beto": { "ids": ["beto@acme.com"], "teams": ["pagos", "envios"] }
  },
  "leads": { "pagos": ["beto"], "global": ["beto"] },
  "roles": { "seguridad": ["ana"] }
}
```

La clave de cada persona va en rutas, ramas y nombres de archivo: en minúsculas, sin puntos, y no cambia aunque cambie
el email. «Yo» es la persona cuya clave, `ids` o `github` coincide, sin distinguir mayúsculas, con `CAUCE_OWNER`, o si no con el
email de git de la máquina.

**Montarlo en cada máquina:** `node tools/ops.js tasks init <ops-root>`. Si la rama no existe en el remoto, la crea y
publica su commit inicial —sólo el `.gitignore`—, para que la máquina siguiente encuentre la misma raíz; si no lo puede
publicar, no crea nada. Si ya existe, la baja y la monta. Para volver a montar un árbol cuya rama local quedó en la
instancia, `init` se niega y se monta con `git worktree add <ruta> tasks`.

El día de `archive/` y de `started:` es el del huso que el proyecto
declara en `timeZone` de `ops.config.json`, y UTC si no declara ninguno: sin declararlo, un cierre de la tarde puede
archivar en la carpeta del día siguiente.

**Lo que ya estaba en la cola de ops** se lleva con `node tools/ops.js tasks migrate <ops-root> --to <alcance>`. Sin
`--apply` sólo lista lo que movería. Con `--apply` publica en el árbol los hitos de `BACKLOG.md` y `backlog/`, las
entradas del inbox y las acciones humanas pendientes, y recién entonces los saca de `planning/`, que commiteás vos. En
un alcance compartido les pone tu prefijo; a una acción sin `for:` le pone el tuyo. Se niega mientras una tarea de ops
esté tomada o en un WIP: lo que está en curso termina con la mecánica con que empezó. Mientras quede algo que `migrate`
llevaría, `check` lo avisa. Lo que se queda en ops a propósito lo dice `migrate`: las filas pendientes de
`HUMAN_ACTIONS.md` siguen bloqueando y se resuelven ahí, por PR.

## Las carpetas y quién escribe qué

```
claims/<hito>.md                   quién tomó un hito de un equipo o global
done/<tarea>.md                    lo cerrado; la consolidación lo marca, no lo borra
global/  y  teams/<equipo>/
  backlog/<persona>.<hito>.md
  inbox/<sección>/<persona>.<entrada>.md
  human/<persona>.<nombre>.md
people/<persona>/
  backlog/<hito>.md
  claims/<tarea>.md                la reserva de una tarea, con su runner
  inbox/<sección>/<entrada>.md
  human/<nombre>.md
  lines/<línea>.json               tus líneas de trabajo (`teamwork.md`)
  notes/<máquina>.md               visible para todos; un archivo por máquina
  scratch/                         ignorado: queda en tu máquina
archive/<fecha>/                   lo archivado
```

- **Un archivo por cosa**, y ningún agregado: `INBOX.md` y `HUMAN_ACTIONS.md` no existen en el árbol; `ops inbox` y
  `ops human` los arman al leer.
- **En lo compartido, el nombre lleva adelante la clave de quien lo creó.** Dos personas que eligen el mismo nombre no
  crean el mismo archivo. El id de un hito compartido es el nombre entero, con el prefijo.
- **Los nombres de tareas e hitos son únicos en todo el árbol** y contra el `done/` de ops: una tarea con el nombre de
  una ya consolidada nacería hecha.
- **Lo tuyo lo escribís vos; lo ajeno, nadie.** Las excepciones son pocas y tienen nombre: quien tiene reclamado un
  hito compartido lo edita mientras dure el reclamo, aunque no lo haya creado; quien revisa una tarea crea su entrada de
  `done/` a nombre de quien tiene el hito; la persona o el rol de `for:` cambia sólo el `status` de su acción humana;
  quien lidera el alcance borra una entrada del inbox o suelta un reclamo viejo; quien edita un hito borra la entrada
  del inbox que promueve a él; y en la baja de una persona, quien lidera uno de sus equipos o lo global mueve lo suyo con
  `ops offboard`. Un guard de límites lo frena al escribir, y `sync` no publica lo que no pasa. Dos de esas excepciones
  no las escribe un agente: la entrada de `done/` de quien revisa la crea `ops done --reviewer`, no un archivo a mano, y
  lo que borra quien lidera lo borra la persona, sin agente. Si confirmás por chat una escritura ajena que el guard
  frenó, queda en tu disco y `sync` no la publica.
- **Crear un hito** en un equipo es de sus miembros y de quien lo lidera; en `global/`, de quien lidera lo global. Para
  sumarle algo a un hito ajeno, se anota en el inbox del alcance, y lo promueve quien edita el hito.

## Tomar trabajo

**Se reclama el hito, no la tarea.** `ops claim <planning> <hito>` toma un hito de tu equipo o de lo global, y desde ahí
sus tareas son tuyas. Varios a la vez —`ops claim <planning> h1 h2 h3`— salen en un solo commit, y es lo esperado:
reclamar junto lo que vas a hacer. Desde el cuarto hito reclamado a la vez, `ops` avisa: reclamar es comprometerse. Un
hito de equipo lo trabaja una persona; si hay que repartirlo, quien lo tiene lo parte en hitos.

Un hito de `people/<vos>/` no se reclama: la carpeta ya dice de quién es.

**La tarea se reserva** con el mismo comando, `ops claim <planning> <tarea>`, en `people/<vos>/claims/<tarea>.md`, con
el runner: es lo que evita que dos agentes tuyos tomen la misma. Sale con la publicación siguiente, que es en el
momento sólo si al reservarla se reclamó su hito. Pedir una tarea de un hito libre
de tu equipo reclama el hito entero y lo dice; una de un hito ajeno se niega y nombra quién lo tiene.

**Sin red, reclamar no sale,** y el hito no es tuyo hasta que se publique: `ops claim` lo dice.

**Un hito se trabaja desde una máquina a la vez.** El reclamo dice desde cuál; reservar una de sus tareas desde otra se
niega hasta que lo pasás con `ops claim <planning> <hito> --here`, que sale en el momento. El hito personal no lleva
máquina: dos máquinas tuyas pueden reservar la misma tarea entre publicaciones, y `sync` lo ve recién al integrar, como
un archivo que cambió en las dos.

**Cerrar una tarea** es `ops done`, como siempre, y no edita su hito: la tarea cerrada es la que tiene `done/<tarea>.md`,
y `check` la avisa como «cerrada, pendiente de archivar» hasta que quien edita el hito la saca. Tampoco cierra la épica:
eso pasa al consolidar.

Las líneas de trabajo, con el árbol, son de una persona: `teamwork.md`, «Varios agentes en una misma máquina».

## Cuándo se publica

**Integrar no es publicar.** Traer lo de los demás no commitea y corre cuantas veces haga falta: `ops context` integra
antes de listar, como mucho una vez por minuto (`--sync-every` lo cambia), y `ops claim`, `release`, `done`, `worktree`
y `review-take` integran antes de decidir; sin red deciden con lo que tiene tu máquina y lo dicen. Publicar es un commit, y pasa en tres momentos:

| Commit | Cuándo | Qué lleva |
|---|---|---|
| Reclamo | al reclamar | los hitos que se toman, juntos |
| Algo que otra persona espera | en el momento; la `urgent`, con el próximo sync, sin esperar la hora de cierre | una tarea cerrada de la que depende una tarea abierta de otra persona, una tarea que pasa a Review, o una acción humana `urgent` para otra persona |
| Cierre del día | el primer sync pasada la hora de `closing` con algo tuyo pendiente, o cualquier sync con algo pendiente de un día anterior | todo lo demás |

Cada commit se lleva todo lo tuyo pendiente, no sólo lo que lo disparó. Sin nada pendiente no hay commit.

- **`ops done` publica en el momento sólo el cierre que otra persona espera,** también desde un subagente, y antes de
  decidirlo integra; sin red decide sobre lo que tiene tu máquina y lo dice. Quién espera se busca en todo el árbol.
- **El cierre del día lo dispara un hook, no vos.** `automatization/hooks/tasks-sync.sh` no es un guard: en Claude Code
  y Gemini corre al fin de sesión y, como mucho cada 30 minutos, al fin de turno; en Codex sólo al fin de sesión. En
  Antigravity lo lanza su propio adaptador, en el `Stop`, como fin de turno. Lanza `ops tasks sync --background` despegado, vuelve siempre con 0 y sin la clave `tasks`
  no hace nada. Su salida va a `<git-dir>/cauce-sync.log`. Con `--background`, el sync espera un rato al azar antes de
  publicar, porque muchas sesiones cierran a la misma hora. En Codex, después de un `upgrade` que cambie sus hooks, se
  vuelven a confiar con `/hooks`.
- **A mano, `ops tasks sync --now <ops-root>` publica en el momento** lo tuyo pendiente. Es la forma de quien edita sin
  agente.
- **No hay garantía de tiempo.** Lo que no salió existe sólo en tu máquina: quien se va con algo pendiente lo publica a
  la vuelta. `ops context` lo avisa.
- **Si el sync que lanzó el hook no salió,** `ops context` lo dice en una línea `SYNC` con la causa y qué hacer; un
  `ops tasks sync` a mano dice lo suyo en su salida. Sin terminal, la firma
  usa la frase en la caché de gpg-agent o la clave en ssh-agent; si no puede, la línea dice que corras
  `ops tasks sync --now` en una terminal.

**El mensaje dice qué publica:**

| Final del mensaje | Qué fue |
|---|---|
| `claim <hito>… (<persona>)` | un reclamo |
| `(someone waits)` | salió en el momento porque otra persona lo esperaba |
| `(day close)` | el cierre del día |
| `release <hito> of <dueño> (<quien lidera>)` | quien lidera soltó un reclamo viejo |
| `offboard <persona> → <a> (<quien lidera>)` | la baja de una persona |
| `migrate <n> file(s) from ops (<persona>)` | lo que trajo `ops tasks migrate` |
| sin sufijo | lo pedido a mano; también soltar un hito tuyo, `publish <persona>: 1 claim` |

`claim <hito>… (<persona>)` lo deja también `ops claim <planning> <hito> --here`.

**El ritmo.** Desde el cuarto commit del día en el árbol, el comando que publicó avisa con cuántos fueron de cada clase,
y no frena nada. Quien lidera ve en `ops context` una línea `PACE` por persona de su alcance y por día de los últimos 7 en
que pasó de 3. Se cuenta sobre lo publicado, por la persona que dice el mensaje y con el día local de la máquina que
cuenta: dos máquinas de una persona suman, quien lidera agrupa por su propio día, y un commit escrito a mano con la
forma del motor cuenta igual.

## Lo que muestra `ops context`

Ofrece primero la tarea que este runner ya reservó; después, de lo libre, la cola que quede en ops, lo tuyo, lo de tus
equipos y lo global, cada alcance por el `order` de sus hitos. Reclamar un hito no adelanta sus tareas: salen cuando
llega su alcance. Además:

| Línea | Qué dice |
|---|---|
| `WAITING` | por alcance, cuántos hitos y tareas no reclamó nadie, y el que más tiempo lleva esperando |
| `LOCAL` | lo tuyo que lleva más de un día sin publicar, y a qué hora sale un cierre que está esperando |
| `ÁRBOL local` | que lista sin haber podido integrar, con la hora y la causa |
| `OPS` | la épica que citan tareas del árbol o las entradas de `done/` que tu `main` de ops todavía no tiene, con la indicación de traer lo que falta |
| `SYNC` | lo que pasó con el último sync que lanzó el hook: que no salió, que no pudo ver qué publicaría, una `urgent` que no salió, o que ese día ya van más de 3 commits |
| `KEPT` | lo que `sync` retuvo en esta máquina, desde cuándo, y `ops tasks sync --resolve <ruta>` para soltarlo |
| `AGE` | cuándo envejece cada hito que tenés reclamado |
| `STALE` | para quien lidera: los reclamos viejos de su alcance, que puede soltar |
| `HUMAN` | las acciones pendientes de tus alcances; `(para vos)` o `(para vos, como <rol>)` las tuyas, con `, urgente` si tienen `urgent: true` |
| `URGENT` | por persona, cuántas `urgent` agregó al árbol en los últimos 7 días |
| `PACE` | para quien lidera: quién pasó de 3 commits en un día |
| `HITO`, `OLD` | lo de tu carpeta que lleva mucho sin tocarse y el archivo no se lleva (abajo) |

## Revisar la tarea de otra persona

Quien construyó empuja la rama y abre el PR con la autorización de siempre, y la pasa a Review con
`ops review <planning> <tarea> --pr <url>` —con `--branch` si la rama no es `task/<tarea>`—, que sale en el momento. La
reserva lleva entonces `phase: review`, la rama y el PR.

Quien revisa lee el PR y, si aprueba, cierra con `ops done <planning> <tarea> --fields <archivo> --reviewer`: la entrada
de `done/` sale a nombre de quien tiene el hito, con su clave en `reviewer`. La reserva la suelta después su dueño, con
`ops release`.

Con `autobuild`, quien revisa corre `/autobuild --role review --task <tarea>`; sin `--task` no toma ninguna reserva
ajena. La corrida trae de `origin` sólo la rama de la reserva con `ops review-take <planning> <tarea>` y arma el árbol
`<repo>-<tarea>` en ese commit. Ahí rehace la evidencia —Verify y QA— y, si aprueba, cierra con `ops done --reviewer`,
que retira ese árbol si sigue limpio en el commit revisado; si no, lo deja y dice cómo retirarlo. Con hallazgos se
detiene, y los hallazgos los deja la persona en el PR. Con un fork, `review-take` no encuentra la rama: se revisa a
mano y se cierra igual con `ops done --reviewer`.

Cuando dos personas se revisan entre sí, cada una tiene su tarea construida esperando en `phase: Review`, y el runner
que la lleva no toma otra: `review-take` se niega con «este runner ya tiene …». Se revisa con otro id —la sesión de
revisión se abre con `CAUCE_RUNNER=<otro id>`—, y la tarea propia queda donde estaba.

## Pedirle algo a otra persona

Una acción humana en el `human/` de un equipo de quien la recibe o en `global/human/`, con tu prefijo y `for:` con la
clave de la persona o de un rol del registro. En `people/<otro>/` no se escribe.

`for:` también puede nombrar un equipo, y entonces es de cualquiera que esté en él. Sin `for`, la que vive en el `human/`
de un equipo es de ese equipo, y la de `global/human/` no es de nadie en particular. Por eso el registro no deja que un
equipo se llame igual que un rol o que una persona.

```markdown
---
task: cobrar
status: pendiente
for: beto
---

Dar de alta la cuenta del proveedor de cobros.
```

Cada persona lee sólo los `human/` de sus equipos y el global: una acción en otro equipo se publica igual y quien la
recibe no la ve. `check` lo avisa cuando nadie a quien va dirigida lee ese `human/`, y dice dónde va.

Sale con el cierre del día. Con `urgent: true` —sólo si de verdad la bloquea— no espera la hora de cierre: el fin de
turno lanza el sync aunque no hayan pasado 30 minutos (en Codex, que no tiene fin de turno, sale al fin de sesión o con
un sync a mano), y cualquier `ops tasks sync` la publica sin la espera al azar, junto con todo lo
tuyo pendiente. Quien la recibe la ve en `ops context` como `HUMAN`, y todos ven la línea `URGENT` de quien las pone:
es el freno a que un agente las marque por su cuenta. `check` frena una `urgent` en tu carpeta, sin `for` o para vos
mismo, y avisa de un `for` que el registro no conoce. Quien trabaja sin agente la escribe a mano con la misma forma.
`ops human` lista las de los `human/` que leés, resueltas incluidas, sin su `for`; cuáles de las pendientes son tuyas
lo dice `ops context`.

## Cuánto tardó cada tarea de un hito

`ops metrics <planning> <hito>` lee lo que el árbol publicó de cada tarea y da, por tarea, las horas de construcción
(reserva → Review), de espera de revisión (Review → cierre) y de punta a punta, con dueño y revisor; y por persona, la
mediana de punta a punta de lo que cerró y la de espera de lo que revisó. Una tarea abierta dice en qué paso está y
cuánto lleva. Con `--json` sale lo mismo para otra herramienta.

Son horas de reloj, con noches y fines de semana: sirven para ver qué tarea o qué revisión se demoró frente a las demás
del hito, no como esfuerzo. Cuenta lo publicado hasta tu último sync. Cada hora la escribe quien da el paso, con el
reloj de su máquina: `ops claim` pone `taken` en la reserva, `ops review` pone `submitted` la primera vez que la pasa a
Review, y `ops done` copia las dos en la entrada de `done/` junto con `closed`, la del cierre. Por eso no importa cuándo
se publicó cada paso. Una reserva o una entrada escrita antes de esos campos, o una tarea cerrada sin reservarla, dice
«sin hora». La excepción es la que pasó a Review con un motor anterior y cerró su dueña sin revisor: la entrada no
dice que pasó por Review, así que sale con «—» y sin aviso. Una tarea soltada antes de cerrarse vuelve a «sin
reservar». Las vueltas de Review no se miden, porque pedir cambios es un
comentario en el PR y el árbol no lo registra. Se corre antes de consolidar: consolidar archiva el hito.

## Consolidar un hito

Con todas sus tareas cerradas, quien tiene el hito corre `ops tasks consolidate <ops-root> <hito>`: publica lo que
falte, archiva el hito y arma la rama `consolidate/<persona>/<hito>` sobre el `main` de ops, con las entradas de `done/`
y el cierre de la épica. **El push y el PR los hacés vos**, con el comando que imprime y contra el `main` de ese mismo
remoto. El PR lo revisa quien lidera el alcance y se mergea con squash.

Si la épica tiene historias en hitos de otras personas, la cierra quien consolide la última. Si el comando avisa de otra
rama `consolidate/*` con la misma épica, el último en mergear actualiza su rama y lo vuelve a correr antes del merge.

Después del merge no hay que hacer nada: el próximo sync de cada dueño marca `status: consolidated` en sus entradas del
árbol y archiva lo que ops ya tiene. Una corrección hecha en el árbol después de consolidar no llega sola a ops, ni lo
que se cambie en el PR vuelve al árbol: el sync que la archiva avisa una vez que los textos difieren, y la corrección se
lleva a ops con un PR a mano.

## Lo que no se hace a mano

**El árbol no se commitea ni se empuja a mano** desde una sesión, tampoco con `pull`, `merge`, `rebase`, `cherry-pick`,
`revert` ni `am`, que dejan un commit: lo frena el guard `tree-publish`, que no destraban `allowPush` ni una orden en el chat. La salida es
`ops tasks sync --now`. Desde un subagente se frenan además `ops tasks init`, `tasks sync`, `tasks consolidate`, `tasks migrate --apply`,
`release` y `offboard`; `claim`, `done` y `review` pasan. Es un freno de forma: no ve un script que los corra adentro.

Si `ops tasks sync --now` se niega por un commit a mano que ya está delante, la negativa nombra el commit, quién lo
hizo y el `git reset --soft` que lo deshace sin perder archivos. Sin `--now`, con ese commit delante el cierre del día
no sale y `sync` no lo dice.

**Lo que `sync` retiene** —un archivo que cambió en tu máquina y en el remoto a la vez— queda sin publicar y se dice;
vive por worktree, en `<git-dir>/cauce-sync.kept`, así que volver a montar el árbol sobre lo que quedó modificado lo
suelta y el próximo `--now` publicaría lo local. Un commit a mano sobre una ruta retenida frena todo lo tuyo hasta que
se resuelve: quedarse con la otra versión y commitearla, juntar las dos, commitearlas y correr
`ops tasks sync --resolve <ruta>`, o deshacer el commit. Las dos primeras commitean a mano, así que desde una sesión con
el guard la salida es deshacerlo.

`sync` empuja **sin los hooks de git de la instancia**. Un control de la empresa sobre el árbol no va en un hook local:
va en un workflow (abajo).

## El paso del tiempo: reclamos viejos, archivo y bajas

**Un reclamo de hito envejece** cuando su dueño no publica nada de sus tareas —un cierre, o una reserva con `seen:`
renovado— en más de 5 días laborales, de lunes a viernes y sin feriados. Quien lo tiene ve en su `context` cuándo
envejece (`AGE`). Quien lidera el equipo del hito, o lo global, lo ve como `STALE` y lo suelta con
`ops release <planning> <hito>`, que sale en el momento como `release <hito> of <dueño> (<quien lidera>)`; antes de que
envejezca, la negativa le dice desde cuándo puede. El cierre del día renueva `seen:` en las reservas que un `wip/` de
esa máquina apunta, con el día en que se modificó el plan: una fase larga que no reescribe el plan no renueva. Las
reservas que quedaron en un hito que ya no tenés no ocupan la tarea; `check` lo avisa y las soltás con `ops release`.

**Tu carpeta se archiva sola.** El primer sync del día pasada la hora de cierre, nunca `--now`, mueve a
`archive/<fecha>/people/<vos>/` lo de tu carpeta cuyo último commit tiene más de 28 días —el inbox, las notas, las
acciones humanas resueltas y los hitos sin tareas abiertas— y lo publica con el cierre. Lo modificado en disco no se
archiva. Un hito abierto o una acción pendiente no se archivan: `ops context` los avisa como `HITO` u `OLD`. Retomar algo
archivado es moverlo de vuelta a mano.

**La baja de una persona.** Se le agrega `"left": "AAAA-MM-DD"` en `people.json` por PR —la clave queda reservada—, y
después de bajar ese merge, quien lidera uno de sus equipos o lo global corre `ops offboard <ops-root> <persona> --to
<persona>`. Pasa a `--to` sus hitos personales, con `owner` nuevo y `from: <persona>` en el frontmatter, su inbox y sus
acciones humanas abiertas, con los mismos nombres —en un alcance compartido, con el prefijo de `--to`—; suelta sus
reclamos sin esperar la edad; reasigna las acciones con `for:` a ella —y les quita `urgent` si quedan dirigidas a quien
las abrió—; archiva su carpeta, y lo publica en el momento. De lo de quien se fue, quien lidera sólo borra o mueve:
editarlo o crearle algo no sale. `ops offboard` se niega sin `left` en el registro local, si quien lo corre no lidera,
si algo choca con lo de `--to` o si hay cambios sin publicar en lo que toca. Los hitos de equipo que creó se quedan, y
los edita quien los reclame. Lo que dejó cerrado sin consolidar va a `consolidate/<quien lidera>/offboard-<persona>`
sobre el `main` de ops, sin empujar: el push y el PR los hace quien lidera, y después del merge sus entradas del árbol
las marca `consolidated` el sync de quien lidera.

Lo que cerró quien se fue en un hito que pasó, `check` y `consolidate` lo cuentan como cerrado por una dueña anterior
del hito, porque el hito dice `from`: se ve «cerrada, pendiente de archivar», y `consolidate` lo lleva a ops con el
`owner` de quien lo cerró, o lo saltea si ops ya lo tiene. Un hito que pasó con una baja de antes de 0.126.0 no lo dice:
agregale `from: <persona>` al frontmatter, con la clave de alguien que tenga `left` en `people.json`; otro nombre ahí lo
avisa `check`.

## El CI y el modelo de amenaza

**Lo que el árbol protege es contra el error, no contra la mala fe.** La identidad la declara cada máquina y la tabla
de quién escribe qué la cumplen el guard y `sync`, del lado del cliente. Nada del lado del servidor impide que alguien
con permiso de escritura en el repositorio escriba lo ajeno o se presente como otro. Antes de publicar, `sync` corre
`check` sobre lo tuyo que cambió y busca formatos conocidos de credenciales en lo que va a commitear: es la protección
contra pegar una clave en una nota, no contra quien la quiera filtrar.

**El CI de la instancia no corre con el árbol.** El workflow que siembra Cauce corre con push a `main`, y un push a la
rama del árbol no dispara el `on: push` de `main`: la rama no trae `.github/`. Si la empresa quiere un control del lado
del servidor, va en un workflow que viva **en la propia rama del árbol** —un `.github/workflows/` commiteado ahí por una
persona—, que corre con cada push. Que GitHub lo corre está documentado y no medido por Cauce: su referencia de
eventos dice que un `push` corre los workflows de la rama empujada. Con sesenta personas son unos 140 pushes por día, medidos
por Cauce en un banco local, así que conviene `concurrency` con `cancel-in-progress`. Ese archivo no lo publica `sync`,
que sólo lleva lo que la tabla de arriba permite: lo commitea y lo empuja una persona, fuera de una sesión con el guard.
Puede correr `check` y cruzar el autor de cada commit con `people.json` y las rutas que tocó.
Es opcional: sin él, la protección es la de arriba.
