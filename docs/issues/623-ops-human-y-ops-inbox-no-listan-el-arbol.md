---
caso: 623
titulo: ops human, ops inbox y el inbox de context --json leen sólo el planning de ops, no los alcances del árbol
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 623 — `ops human` dice «no hay acciones humanas» con una acción abierta en el árbol, y `ops inbox` tampoco lo mira

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: el punto 3 de la fase 1a del plan
(`docs/plans/large-teams.md:597-602`) pide que `human` e `inbox` usen la vista compuesta. Se partió en el 568 (los
comandos sobre los hitos propios) y el 569 (los workflows que escriben inbox y acciones humanas), y estos dos listados
no habían quedado en ninguno. No perdía nada, porque `context` ya mostraba las acciones humanas del árbol (`HUMAN`),
pero es el comando con que alguien busca qué tiene pendiente. Desde este cierre los dos listados y el `inbox` de
`context --json` leen todos los alcances de la vista, y el 611 tiene dónde mostrar una `for:` a quien la recibe.

## Resumen

En modo de tareas, una acción humana o una entrada de inbox vive en `people/<yo>/`, `teams/<t>/` o `global/` del árbol
(§5 y §6). `ops human` y `ops inbox` leen sólo `planning/human/`, `HUMAN_ACTIONS.md` e `inbox/` de ops.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `ana`
escribe `teams/pagos/human/ana.permiso.md` y la publica con `--now`. `beto` integra.

## Síntoma

```
$ ana: ops human
= no hay acciones humanas registradas
(exit 0)
…
$ beto: ops human
= no hay acciones humanas registradas
(exit 0)
$ beto: ops context (HUMAN/urgent)
HUMAN  cobrar: Darle a ana acceso a la cuenta de pagos. Se desbloquea con el acceso.
(exit 0)
```

`context` la ve en la vista y `human` no.

Con el inbox pasa lo mismo, y alcanza a un tercer lector. Con una idea en `people/ana/inbox/ideas/` del árbol y otra,
`de-ops`, en ops:

```
$ ana: ops inbox
Deuda (0)
Ideas (1)
  - **de-ops** — Una idea en ops.
    inbox/ideas/de-ops.md
Propuestas (0)
Lecciones (0)
(exit 0)
$ ana: ops tree (INBOX)
…
INBOX  0 deuda · 2 ideas · 0 propuestas · 0 lecciones
context --json inbox: {"deuda":[],"ideas":["de-ops"],"propuestas":[],"lecciones":[]}
```

`ops tree` cuenta las dos, `ops inbox` lista una, y el `inbox` de `context --json` trae sólo `de-ops`. Ese campo lo
leen los recorridos que escriben en el INBOX para no repetir un nombre, así que un workflow puede crear en el árbol una
entrada con el nombre de otra que ya existe ahí.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/planning.js:413-414` (`inbox`): `P.inboxSections(planningRoot(dir))`.
- `engine/cli/planning.js:427-428` (`human`): `HA.read(planningRoot(dir))`.
- `engine/cli/planning.js:246` (`context --json`, campo `inbox`): `P.inboxHeads(root)`, del planning de ops.
- Los lectores de la vista existen y los usa `context`: `V.human` y `V.inbox` (`engine/planning/view.js:205-215`), que
  recorren `scopes(view)` (`:126-137`).

## Fix propuesto

- `human` lee `V.human(V.of(root))`, e `inbox` lee las secciones de cada alcance de `scopes(view)`. Cada fila dice de
  qué alcance salió: una columna «Alcance» en texto y `scope` en `--json`, sólo con árbol.
- La columna «Dónde» sigue siendo la ruta del archivo, ahora relativa a la raíz del árbol cuando es de ahí.
- El campo `inbox` de `context --json` junta los nombres de todos los alcances, para que la deduplicación de los
  workflows mire el árbol.
- Lo del 611 (`for:` y `urgent`) se suma a esta misma salida cuando llegue, y no es de este caso.

Sin la clave `tasks`, la salida de los dos comandos, en texto y en `--json`, es byte por byte la de hoy.

**Mutaciones declaradas (R29):** volver a leer sólo `planningRoot` pone roja «`ops human` lista la acción de
`teams/pagos/human/`», y su par en `inbox`. Dejar `P.inboxHeads(root)` en `context` pone roja «el `inbox` de context
--json trae la idea del árbol». Agregar la columna también sin árbol pone roja «sin la clave, la salida es la de antes», que
compara contra un fixture tomado con `HEAD`.

## Tradeoffs

- **`--json` gana un campo** sólo con árbol. Quien lo lea hoy, sin árbol, no ve diferencia.
- **Retroceso posible**: ninguno sin la clave, comprobado byte por byte. Con la clave, las acciones de ops siguen
  saliendo, ahora junto a las del árbol.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`, reproduciendo el 611: la `urgent` publicada no
aparecía en `ops human` de ninguna de las dos máquinas.

## Relacionados

- 568 y 569, entre los que esto quedó afuera.
- 611, la `urgent` que quien la recibe tiene que poder listar.
- 567, la vista compuesta.

## Cierre

Se construyó el Fix propuesto con cinco cosas que el caso no preveía (abajo). Es motor puro, sin modelo: `ops human` y
`ops inbox` leen la vista compuesta (`V.human` y el nuevo `V.inboxSections`), cada fila dice de qué alcance salió, y el
`inbox` de `context --json` junta los nombres de todos los alcances. Sin la clave `tasks`, la salida es la de antes,
byte por byte. Se cerró después del contraste del cierre (`contraste-623.md`), de aplicar sus correcciones —entre
ellas, el banco de dos máquinas que el caso pedía y que había quedado en «Sin probar»— y de `npm run ci` sobre el código
final (`623-npm-ci.txt`).

- `engine/cli/inbox-human.js`, nuevo, 59 líneas: `inbox` (`:25-40`) y `human` (`:44-57`), mudados de `planning.js`;
  `warnUnread` (`:13-17`) y `treeRoot` y `rootLine` (`:20-21`).
- `engine/planning/view.js:217-232`: `shownFile`, que da la ruta de una fila del árbol relativa a su raíz y deja la de
  ops como estaba, e `inboxSections`, que sin árbol es `P.inboxSections(root)` y con árbol junta las entradas de cada
  alcance de `scopes(view)` con su `scope` y los `heads` sin repetir.
- `engine/cli/planning.js`: `context` toma `inbox: V.inboxSections(view).heads` (`:249`); `inbox`, `human` y el
  `require` de `human-actions` se fueron. Quedó en 470 líneas.
- `engine/cli/ops.js:12` y `:304-305`: despacha `inbox` y `human` a `inbox-human.js`.
- Pruebas: seis nuevas en `test/planning/view.test.js` (`:234-310`), sobre el fixture `seeded()`, con la salida sin la
  clave pegada como constantes tomadas con el motor de `32656791`. `test/tools/coverage-baseline.json`, el piso de
  `inbox-human.js` en 100/100/100, que es lo que mide.

Contra el caso:

- **Prioridad**, media: no se movió. Con esto, `human` e `inbox` del punto 3 de la fase 1a usan la vista compuesta, que
  era lo que quedó fuera del 568 y del 569. El plan no nombra este hueco, así que no se tocó. Lo del 611 (`for:` y
  `urgent`) se suma a esta misma salida cuando llegue.
- **Resumen**: hecho. Una acción humana o una entrada de inbox en `people/<yo>/`, `teams/<t>/` o `global/` sale en los
  dos listados.
- **Reproducción y Síntoma**: se repitieron sin modelo, con `623-probe.js` en `/var/tmp`, el CLI y git reales, con el
  motor de `32656791` y no de `a3ff0210`, en sidecar, embebido y sin la clave (`623-baseline.txt`, 08:33). Se repitió
  además en el banco de dos máquinas de `tasks-bench`, en sidecar y embebido, con `32656791` y con el final: ana
  escribe en `people/ana/` y `teams/pagos/` y publica con `--now`, y beto integra (`contraste-623-two-machines.txt`).
  Las cuatro rutas llegan a beto. Con `32656791`, `human`, `inbox` y el `inbox` de `context` dicen vacío en las dos
  máquinas; con el final, ana ve lo propio y lo del equipo, y beto sólo lo del equipo. El sync no cambia lo que se lee.
  La sonda de una máquina pone en ops una acción y una idea, y en el árbol `teams/pagos/human/ana.permiso.md`,
  `people/ana/inbox/ideas/de-arbol.md`, la misma idea `de-ops` en `global/` y una idea de beto. Dio lo del caso: `human`
  lista sólo la de ops, `inbox` una idea contra `3 ideas` de `ops tree`, y el `inbox` de `context` sólo `de-ops`. Con
  el código final (`623-close-probe.txt`, 08:58, repetida al cerrar e idéntica a `623-after2.txt`):

```
                         32656791                          final (sidecar y embebido)
ops human                tarea-ops                          tarea-ops (ops) y cobrar (teams/pagos), con «Alcance»
                                                            y la línea con la raíz del árbol
ops inbox                1 idea: de-ops                     3 ideas, cada una con su alcance; la de beto no sale
context --json inbox     ["de-ops"]                         ["de-ops","de-arbol"]
ops tree                 3 ideas                            3 ideas
sin la clave tasks       —                                  idéntico a 32656791 (diff vacío)
```

- **Causa raíz**: las citas, abiertas. En `a3ff0210` coinciden: `planning.js:413-414`, `:427-428` y `:246`. En
  `32656791` son `:432-433` (`inbox`), `:446-447` (`human`; el informe del constructor decía `:445-446`) y `:250`.
  `view.js:205-215` y `:126-137` coinciden.
- **Fix propuesto**, paso por paso:
  1. *`human` lee `V.human(V.of(root))` e `inbox` las secciones de cada alcance, y cada fila dice de cuál salió*:
     hecho. Columna «Alcance» al final de la tabla de `human`, `(<alcance>)` después de la ruta en `inbox`, y `scope` en
     `--json`, sólo con la clave. Lo de otras personas no sale, porque la vista no lo lee (prueba con lo de beto). M1,
     M2, M4 y M4b.
  2. *«Dónde» sigue siendo la ruta, relativa a la raíz del árbol cuando es de ahí*: hecho (`shownFile`). M6.
  3. *El `inbox` de `context --json` junta los nombres de todos los alcances*: hecho. La forma no cambia —cuatro listas
     de nombres, el esquema `INBOX_HEADS` sigue valiendo— y ahora deduplica (abajo). M3 y M5. Lo que el caso decía de
     la deduplicación de los workflows se midió corriendo el `inboxAsk` real de `automatization/shared/inbox.js` con el
     `inbox` de `context --json` del banco: con `32656791`, «Por nombre, en Ideas ya están de-ops»; ahora, «… de-ops,
     de-arbol» (`623-dedup.txt`).
  4. *Lo del 611 no es de este caso*: no se hizo, es del 611.
  - *«Sin la clave, byte por byte la de hoy»*: hecho. La prueba «sin la clave tasks, human, inbox y el inbox de context
    salen como antes del caso 623» compara contra el fixture tomado con `32656791` y afirma stderr vacío; M4, M4b, M7 y
    N4 la ponen en rojo. La sección `off` de la sonda final, contra la de la línea de base: diff vacío. La revisión 2
    comparó además stdout y stderr juntos contra `32656791` en cinco estados (`623-review-probe-2.txt`).
- **Mutaciones declaradas**: las tres del caso, rojas (M1 a M4, `623-mutations.txt`, y otra vez después de mudar el
  código, `623-mutations2.txt`). La prueba de `inbox` es «ops inbox lista la idea del árbol con su alcance, y la de otra
  persona no».
- **Tradeoff 1**, `--json` gana un campo sólo con árbol: se cumplió, y con algo más: `inbox --json` suma `tree` con la
  raíz del árbol. `human --json` sigue siendo una lista y no la nombra (Anotado).
- **Tradeoff 2**, ningún retroceso sin la clave: comprobado arriba. Con la clave, las de ops siguen saliendo, ahora
  junto a las del árbol (`623-after2.txt`).
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 567 da la vista que ahora leen; el 568 y el 569 quedan con este hueco cerrado; el 611 sigue
  abierto y suma `for:` a esta salida.

Lo que el enunciado no preveía:

- **El aviso por stderr con el árbol sin leer** (revisión 1). Con la clave y el árbol sin montar, sin registro o con
  la persona fuera de él, lo listado es sólo ops, y con ops vacío `human` decía «= no hay acciones humanas
  registradas» e `inbox` «= el INBOX está vacío», que podían ser falsos. Ahora `warnUnread` escribe por stderr cada
  error de `V.errors(view)` y «sólo se leyó ops: lo del árbol no está en esta lista». Prueba «con la clave y el árbol
  sin leer, human e inbox avisan por stderr que sólo se leyó ops», con N1 y N5; N4 (el aviso también sin errores) pone
  roja la de «sin la clave».
- **La línea con la raíz del árbol** (revisión 1). Lo de ops es relativo a `planning/` y lo del árbol a su raíz, y la
  salida no nombraba ninguna: quien promueve y tiene que borrar el archivo no podía abrir una ruta del árbol. `inbox` y
  `human` de texto cierran con «Las rutas que no son de ops son relativas a la raíz del árbol, <dir>», sólo con el
  árbol leído, e `inbox --json` suma `tree`. Prueba «con el árbol leído, inbox y human nombran su raíz una vez», con
  N2 y N3.
- **`inbox-human.js` partido por R7.** `planning.js` quedaba en 500 líneas con la ronda 1, y el aviso y la raíz lo
  pasaban. `inbox` y `human` son los listados de lo que espera a una persona, una responsabilidad aparte; se mudaron y
  `planning.js` bajó a 470. La revisión 2 buscó usos de `PL.inbox` y `PL.human` fuera de `ops.js` en `engine/`,
  `automatization/`, `test/` y `template/` y no encontró ninguno.
- **El `inbox` de `context` deduplica con la clave aunque no haya árbol leído.** Con la clave y el árbol sin montar,
  `context --json` pasa de `["dup","dup"]` a `["dup"]`; sin la clave sigue repitiendo. Es inocuo para `inboxAsk`, que
  sólo enumera nombres, y el comentario de `inboxSections` lo dice. La revisión 2 lo midió en los dos lados.
  `ops inbox`, en cambio, lista cada archivo aunque dos alcances repitan el nombre, porque al promover hay que borrar
  los dos.
- **El `sort` estable en vez del filtro doble.** `human` ordena las pendientes primero con
  `sort((one, other) => one.resolved - other.resolved)`; `resolved` es siempre booleano (`human-actions.js:47` y
  `parser.js:353`) y el sort de V8 es estable, así que el orden es el mismo: pendientes primero y, dentro de cada grupo,
  el de los alcances. Es un cambio de cómo se hace: lo sostiene «ops human imprime la tabla entera… con las pendientes
  primero» de `human-files`, que `sort(() => 0)` (M8) pone en rojo —también repetida en `inbox-human.js` en el
  contraste (`contraste-623-mutations.txt`)—, y la revisión 1 lo vio en su sonda (ops pendiente, ana pendiente, ops
  resuelta, ana resuelta).

Anotado, sin arreglar. Ninguno impide entregar.

- **`human --json` no nombra la raíz del árbol** (revisión 2). Es a propósito: un campo más rompería la lista para
  quien ya la lee. Quien lee ese JSON la saca de `inbox --json` o del texto.
- **La línea de la raíz sale aunque todas las filas sean de ops** (revisión 2). Es inocua y no afirma nada falso.
- **`tree` en `inbox --json` es un string entre listas**: un consumidor que recorra `Object.values()` y saltee sólo
  `skipped` lo encontraría. En el repositorio nadie lee `inbox --json` con la clave (`inbox-entries.test.js:129` corre
  sin ella, y el product-manager usa el texto, `SKILL.md:18`), y nace con la clave, cuando el formato ya cambia por
  `scope`.
- **Preexistente** (revisiones 1 y 2): `P.inboxFiles` sigue un `.md` enlazado, así que un symlink en
  `people/<yo>/inbox/` que apunta a la carpeta de otra persona se lista con su texto; `V.inbox`, el conteo de
  `ops tree`, ya lo contaba antes. Lo pone la propia persona y el arreglo iría en `inboxFiles`. Y un
  `people/<yo>/INBOX.md` se lista, que es correcto: `check` ya lo rechaza.

Lo corrido (scratchpad de la sesión, archivos `623-*`). La línea de base es de las 08:33:16 y el plan de las 08:34:40
(`623-plan.md`, que se declara escrito antes del primer cambio). El último cambio al código del motor es de las
08:49:31 (`view.js`), el último a las pruebas de las 08:49:47 y el piso de cobertura de las 08:52:37.

- **El rojo**: contra `32656791` con las pruebas de la ronda 1, 3 rojas y 8 verdes (`623-tests-red-head-full.txt`,
  08:35); la de «sin la clave» pasa contra el motor viejo, como corresponde, y su rojo lo dan M4, M4b y M7. Las dos de
  la ronda 2, rojas contra la versión de la ronda 1 (`623-fix2-red-prev.txt`, 08:49:56). En verde, 13 de 13
  (`623-fix2-green.txt`).
- **Las mutaciones**, en copias de `ops copy` verificadas en verde antes de mutar: M1 a M8 y M4b sobre la versión de la
  ronda 1 (`623-mutations.txt`; la salida de M8 está al final, sin rótulo), N1 a N5 y M1 a M4 otra vez sobre el código
  final (`623-mutations2.txt`, 08:50:59). Ninguna sobrevivió. Al cerrar, dos más sobre el código final en
  `/var/tmp/cauce-623-close-copy`, 13 de 13 en verde antes de mutar (`623-close-mutations.txt`, 08:59): X1 (`inbox`
  vuelve a `inboxSections(planningRoot(dir))`, ya en `inbox-human.js`) pone roja la de `inbox`, y X2 (`heads` sin
  deduplicar) la de `context`; restaurada, exit 0. La copia se borró. El contraste repitió sobre el código final M8 en
  `inbox-human.js`, M6 y una variante de M7 (`scope: 'ops'` también sin árbol), las tres rojas, en una copia 19 de 19
  en verde antes de mutar y después de restaurar (`contraste-623-mutations.txt`, 09:06).
- **La sonda sin modelo**, en bancos de `/var/tmp`: la línea de base, la de la ronda 1 (`623-after.txt`), la de la ronda
  2 (`623-after2.txt`, 08:52:55) y la de cierre (`623-close-probe.txt`, 08:58:53), idéntica a la de la ronda 2 salvo la
  ruta del banco, y con la sección `off` idéntica a la línea de base.
- **El retroceso**, 209 de 209 sobre 19 archivos de prueba de la vista, el árbol, `human`, el inbox, `autobuild` y los
  workflows que deduplican (`623-regression.txt`, 08:37, sobre la ronda 1); después de la ronda 2, `test/repo/*`,
  `test/cli/*` y las afectadas, 507 de 513 con las 6 rojas de `coverage-floors` por el piso faltante de `inbox-human.js`
  (`623-fix2-affected.txt`, 08:52:15), que se registró a las 08:52:37.
- **Dos revisiones independientes** de subagentes que no construyeron: la 1 (`623-review-1.md`, 08:48) aprobó con tres
  observaciones —el «está vacío» falso, las rutas sin raíz y el comentario de `inboxSections`— y las tres se corrigieron
  en la ronda 2; la 2 (`623-review-2.md`, 08:57:41, después del último cambio) aprobó sin nada que impida entregar.
- **La cadena de `npm run ci` a mano**, sin `npm`, con lo nuevo stageado: `check`, `automation`, `integration`,
  `dead-code` y `coverage.sh`. La de la ronda 1, exit 0, 2361 de 2361 y 177 archivos en su piso (`623-ci.txt`); la del
  código final, exit 0, 2363 de 2363 y «178 archivo(s) en su piso o por encima», con `inbox-human.js` en 100/100/100
  (`623-ci2.txt`, 08:55:13).
- **`npm run ci`** sobre el código final, con el caso y el CHANGELOG escritos (`623-npm-ci.txt`, 09:05:55): 2363 de 2363
  y «178 archivo(s) en su piso o por encima», con la cadena hasta el final de `coverage`; exit 0 según quien lo corrió,
  porque el archivo no trae el exit de npm.
- **El contraste del cierre** (`contraste-623.md`), de un subagente que no cerró. Rehízo el rojo contra `32656791` con
  las pruebas finales (5 rojas y 8 verdes, `contraste-623-red-head.txt`), M8, M6 y M7 sobre el código final y el banco
  de dos máquinas, y simuló el estado `resuelto` con `issues.test.js` en una copia (11 de 11). Trajo nueve
  correcciones, y se aplicaron todas.
- **Después de pasar el estado a `resuelto`**: `issues`, `language` y `foreign-names`, en verde.

**Sin probar:** `npm run ci` entero después de pasar el estado a `resuelto` (corrieron las pruebas de repo), y una
instancia real con la clave `tasks`.

### Lista de cierre

1. hecho: `623-baseline.txt` (08:33:16), con el motor de `32656791` exportado a `/var/tmp`, en sidecar, embebido y sin
   la clave: `human` sólo con `tarea-ops`, `inbox` con una idea contra 3 de `ops tree`, `context` con `["de-ops"]`. El
   plan es posterior (08:34:40). La hora del primer cambio al código no quedó registrada; la acota
   `623-fixture-head.json` (08:35:05), tomado con el código de `32656791` antes de tocarlo, según el informe del
   constructor: es una cota sacada de un mtime, no una medición.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo, 3 contra `32656791` (`623-tests-red-head-full.txt`) y 2 contra la ronda 1 (`623-fix2-red-prev.txt`);
   la de «sin la clave», por M4, M4b, M7 y N4. En verde, 13 de 13 (`623-fix2-green.txt`) y 2363 de 2363 en la cadena
   de ci (`623-ci2.txt`).
4. hecho: las tres declaradas (M1 a M4) y M4b, M5 a M8 y N1 a N5, rojas (`623-mutations.txt` y `623-mutations2.txt`);
   M1 a M4 repetidas después de mudar el código; X1 y X2 sobre el código final al cerrar (`623-close-mutations.txt`).
   Ninguna sobrevive. M5 a M7 se corrieron sobre la ronda 1 y la ronda 2 no tocó su código salvo un comentario; en el
   contraste, M8 repetida en `inbox-human.js`, y M6 y una variante de M7, sobre el código final, rojas
   (`contraste-623-mutations.txt`).
5. hecho: lo que se reemplaza es la fuente de los tres listados, el filtro doble de `human` y el lugar de `inbox` y
   `human`. Sin la clave, la salida de antes y la de después lado a lado: la sección `off` de `623-close-probe.txt`
   contra `623-baseline.txt`, diff vacío, y stdout más stderr contra `32656791` en cinco estados
   (`623-review-probe-2.txt`). La aserción de ausencia —sin columna, sin `scope`, sin línea de raíz, stderr vacío— está
   en «sin la clave tasks…», roja con M4, M4b, M7 y N4. Lo que cambia con la clave sin árbol leído, `["dup","dup"]` a
   `["dup"]`, está declarado arriba.
6. hecho: la sonda en bancos de `/var/tmp` con `ops init`, la clave `tasks`, `tasks init`, git y el CLI reales, sin
   dobles, en sidecar y embebido, sobre el código final (08:58:53). Lo viejo se fue: `human` ya no lista sólo lo de ops
   e `inbox` ya no lista una idea de tres; lo nuevo aparece: `cobrar` con `teams/pagos` y las tres ideas.
7. no aplica: el cambio es motor puro, sin modelo ni runner; `human`, `inbox` y `context` son el CLI.
8. hecho: corrieron sidecar, embebido y sin la clave; texto y `--json`; lo de ops, lo propio, un equipo propio, global y
   lo de otra persona; el mismo nombre en dos alcances; el árbol sin montar, la persona fuera del registro y ops vacío
   (pruebas y `623-review-probe-2.txt`). Corrió el banco de dos máquinas (sidecar y embebido, `32656791` y el final,
   `contraste-623-two-machines.txt`), posterior al último cambio al código. También lo son la sonda de la ronda 2 y la
   de cierre, la cadena de ci, `npm run ci`, la revisión 2, X1 y X2, y las mutaciones del contraste; N1 a N5 y M1 a M4
   de la ronda 2 son posteriores al último cambio al motor y a las pruebas, anteriores sólo al piso de cobertura. El
   retroceso de 209 pruebas es de la ronda 1, y la cadena de ci lo volvió a correr entero.
9. hecho: dos modos, dos personas (lo de beto no sale en la vista de ana), dos motores (`32656791` y el final), dos
   alcances con el mismo nombre y dos formas de árbol sin leer. Dos máquinas: ana publica y beto integra; cada una ve
   su vista y la otra no ve lo personal (`contraste-623-two-machines.txt`).
10. hecho: `PL.inbox` y `PL.human` no tienen otro uso fuera de `ops.js` (revisión 2); `planning.js` dejó de importar
    `human-actions`, que ya no usa. El `inbox` de `context` lo leen `autobuild.js` y `flow.js` vía `inboxAsk`, medido
    con `623-dedup.txt`, y su esquema no cambia. El product-manager lee `ops inbox` en texto (`SKILL.md:18`): sin la
    clave, idéntico; con ella, suma el alcance y la línea de la raíz, y el `SKILL.md` no cambia. `inbox-entries.test.js`
    y `human-files.test.js` siguen verdes en la cadena de ci.
11. hecho: dos revisiones independientes. La 1 (08:48) aprobó con tres observaciones, corregidas en la ronda 2; la 2
    (08:57:41), posterior al último cambio, revisó lo que cambió y aprobó sin nada que impida entregar. Lo que anotó
    está en «Anotado».
12. hecho: la pasada de quien construyó, sobre la ronda 1 (`623-builder-report.md`), y la de quien cierra sobre el diff
    final: el encabezado de `inbox-human.js`, `warnUnread`, `treeRoot`, `human`, `shownFile`, `inboxSections`, el de
    `context` y los dos de la prueba. Ninguno repite al nombre de al lado ni una razón escrita en otro lado; el de
    `treeRoot` y el de `shownFile` hablan de la misma raíz para dos cosas distintas (abrir la ruta y calcularla). La
    puerta de comentarios pasó en la cadena de ci.
13. hecho: `npm run ci` sobre el código final, con lo nuevo stageado y el caso y el CHANGELOG escritos: 2363 de 2363 y
    178 archivos en su piso (`623-npm-ci.txt`, 09:05:55; exit 0 según quien lo corrió, el archivo no lo trae). Antes,
    la cadena a mano (exit 0, 2363 de 2363 y 178 en su piso, `623-ci2.txt`, 08:55:13).
14. hecho: el cierre recorre el caso entero: Prioridad, Resumen, Reproducción y Síntoma, las citas de Causa raíz, los
    cuatro puntos del Fix y la clave, las mutaciones declaradas, los dos Tradeoffs, Contexto y Relacionados. Lo que no
    se hizo dice dónde queda, en «Anotado» y en «Sin probar».
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Corregido» de 0.125.0.
