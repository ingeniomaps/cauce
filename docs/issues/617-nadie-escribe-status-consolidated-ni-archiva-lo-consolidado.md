---
caso: 617
titulo: nadie escribe status consolidated en el done del árbol ni archiva lo que ya está en ops
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 617 — Una entrada del árbol que ya llegó a ops sigue igual para siempre: ni `status: consolidated` ni `archive/`

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es la segunda mitad del punto 10 de la fase 1c
(`docs/plans/large-teams.md:632-633`; §7, `:322-328`, pasos 3 y 4). No es alta porque la unión de `done/` ya lee los dos
lados (567), así que nada se lee mal mientras tanto. Lo que cuesta es que `done/` del árbol crece sin fin. Además, el
619 (`ops offboard`) y `ops tasks leave` de la fase 4 necesitan saber qué ya se consolidó.

## Resumen

§7: «cada dueño escribe `status: consolidated` en sus entradas del árbol cuando su sync ve la entrada en el `done/` de
ops, sin excepción a la tabla», y «las archiva después». Hoy, después de mergear en ops una entrada del árbol, el sync
de su dueño trae el `main` de ops, dice que el local está atrás, y no marca ni archiva nada.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

1. `ana` cierra `sumar` en su hito personal y la publica con `--now`.
2. La máquina 2 copia la entrada a `planning/done/sumar.md` de ops y la empuja a `main`, como un PR de consolidación
   mergeado.
3. `ana`, en la máquina 1, corre `ops tasks sync`.

## Síntoma

```
$ ana: ops tasks sync (después del merge en ops)
✓ el árbol de tareas ya estaba al día
  ! el main local de ops está 1 commit(s) atrás de origin/main: traelos cuando puedas (sync no toca tu checkout)
(exit 0)
done/sumar.md del árbol tiene status: consolidated: false
archive/ en el árbol: false
el main local de ops tiene planning/done/sumar.md: false
origin/main de ops (traído por sync) la tiene: true
```

El sync ya tiene en `refs/remotes/origin/main` lo que necesita para decidir, y no lo usa.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/tasks-sync.js:326-330`: `integrate` hace `fetch` del `main` de ops sólo para contar cuánto está atrás el
  local (`behind`). No mira qué trae.
- No hay código que escriba `status: consolidated`. `grep -rn consolidated engine` da `tree-check.js` (el mapa
  `consolidated` del 604, que es otra cosa) y el ciclo de aprendizaje de los cargos.
- `engine/planning/parser.js:258`: `DONE_FIELDS` no tiene `status`. Un campo así se lee como parte del anterior.
- `publishable` ya permite las dos escrituras que hacen falta, así que no hay que tocar la tabla:
  - editar la entrada propia ya publicada es `own` (`engine/planning/publishable.js:48-53`);
  - moverla a `archive/<fecha>/` vale lo que valdría la ruta original (`:103-106`, `:147-151`).

## Fix propuesto

1. **`status` entra a `DONE_FIELDS`** (`engine/planning/parser.js:258`). Sin eso, el fix no anda: un campo que no
   está en esa lista no corta al anterior. Escrito después de `owner:`, el parser lee `{"owner":"ana status:
   consolidated"}`. La entrada marcada deja de ser `own` (`publishable.js:52`) y no se publica, y la regla de reusado
   del 604 pierde a su dueño. Es la misma trampa que el 598 resolvió con `reviewer`.
2. **Después de integrar**, para cada entrada `done/<slug>.md` del árbol con `owner` propio y sin `status`, si
   `refs/remotes/origin/<main>:planning/done/<slug>.md` existe **y su `owner` es el propio**, `sync` hace dos cosas. Que
   exista no alcanza: un slug que ops ya tenía de otra persona marcaría una entrada que no es ésa. El `owner` lo deja
   escrito el 616.
   - escribe `  status: consolidated` como campo de la entrada, indentado como los demás (`done-entry`);
   - la mueve a `archive/<hoy>/done/<slug>.md`.

   Lo hace con el mecanismo de `tasks-disk` de apartar y escribir con `wx`, que ya cuida a otra sesión que escriba la
   misma ruta (590).
3. **Se lee el `origin/<main>` traído**, no el checkout. `sync` no toca el checkout de la persona (§8, `:477-479`), y el
   local puede estar atrás días. «Cuando su sync ve la entrada» es lo que el sync trajo.
4. **Sale con la publicación siguiente**: el cierre del día del 610, u otra antes. Marcar no es algo que otro espere.
5. **Lo de otras personas no se toca**: cada dueño marca lo suyo, sin excepción a la tabla (§7, `:326`). Una entrada
   cerrada por quien revisa tiene `owner` de quien tiene el hito (601), y la marca ese dueño.
6. **`check`** acepta `status: consolidated` en una entrada del árbol. Avisa si una entrada lo dice y ops no la tiene,
   que puede pasar si un PR se revirtió, y nombra el slug.

Sin la clave `tasks`, `integrate` no corre y nada cambia.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `status` fuera de `DONE_FIELDS` | «la entrada marcada conserva `owner: ana` y sale como propia» |
| marca con una entrada de ops de otro `owner` | «con `planning/done/sumar.md` de beto en ops, la de ana queda sin marcar» |
| marca sin que ops tenga la entrada | «una entrada que ops no tiene queda sin marcar y en `done/`» |
| marca la entrada de otra persona | «la entrada con `owner: beto` queda igual en la máquina de ana» |
| lee el checkout en vez de `origin/<main>` | la reproducción de arriba: con el local atrás, la entrada se marca igual |
| archiva sin marcar | «el archivo en `archive/<fecha>/done/` dice `status: consolidated`» |
| deja la copia en `done/` además de la de `archive/` | «después del sync, `done/sumar.md` no existe y `archive/<fecha>/done/sumar.md` sí» (ausencia, R29) |
| la tarea deja de contar como hecha | «después de archivar, `context` no ofrece `sumar` y `check` no la da por reusada» |

## Decisiones

Se decidió acá, porque no cambia el producto: **marcar y archivar van en el mismo paso.** §7 dice «las archiva
después», sin plazo, y la unión lee `archive/` igual que `done/` (567). Dejarlas un tiempo en `done/` con la marca no
cuida nada que la marca no cuide ya, y obligaría a una segunda pasada con su propio disparo. El archivo archivado lleva
la marca, así que el estado sigue escrito en el contenido (R28).

## Tradeoffs

- **`sync` escribe más en el árbol**: además de lo que llega, una edición y un movimiento propios. Es la misma clase de
  escritura del paso 5 del 590 (R26: no es una puerta), y queda sin publicar hasta el próximo publish.
- **Una entrada que ops revierte** queda archivada y marcada. La unión la sigue contando como hecha, que es lo que el
  plan quiere (§7, `:314-317`), y `check` lo avisa (paso 5).
- **Retroceso posible**: `V.doneSources` y `dependents.js` leen `archive/`. Se comprueba con la cola y `WAIT` lado a lado
  antes y después de archivar (`done-waits.test.js` y `tree-writes.test.js` en verde).

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 616, que lleva la entrada a ops; sin él no hay nada que marcar.
- 610, la publicación que lleva la marca.
- 567, la unión de `done/` que lee `archive/`.
- 619, `ops offboard`, que necesita saber qué de una persona ya está consolidado.

## Cierre

Se construyó el Fix propuesto con tres cosas que el caso no preveía —`classify` de `publishable`, la marca en todo lo
que integra y el aviso de texto distinto— y con la decisión (a) de la revisión 2 (abajo). Es motor puro, sin modelo:
`integrate`, ya integrado y con el candado tomado, marca `status: consolidated` y archiva en `archive/<hoy>/done/` las
entradas propias que el `origin/<main>` de ops traído tiene con `owner` propio. Se cerró después del contraste del
cierre (`contraste-617.md`), de aplicar sus correcciones —la última, una prueba que contesta la mutación X3, que
sobrevivía— y de `npm run ci` sobre el código final (`617-npm-ci-2.txt`).

- `engine/cli/tasks-mark.js`, nuevo, 109 líneas. `mark` (`:79-107`) elige las entradas y las marca; `read` (`:37-50`)
  lee de una vez con `cat-file --batch` el texto de ops y el publicado en el árbol; `differs` (`:54-63`) nombra qué
  difiere; `lines` (`:66-73`) arma lo que se imprime; `opsDone` (`:27-33`) da los slugs de `planning/done/` en
  `origin/<main>` para `check`.
- `engine/cli/tasks-sync.js`: `integrate` llama a `mark` (`:345-347`), imprime lo marcado por stderr salvo con
  `announce: false` (`:351`) y lo devuelve en `consolidated` (`:353`); `report` lo imprime en `ops tasks sync` con
  «salen con lo próximo que publiques» (`:412-414`); en embebido, un `main` de ops que origin ya no tiene pone
  `ops.error` (`:217`). 480 líneas.
- `engine/cli/tasks-disk.js:150-176`: `relocate`, que aparta, compara con lo leído, escribe el destino con `wx` y
  devuelve lo apartado si algo falla.
- `engine/planning/parser.js:256-259`: `status` entra a `DONE_FIELDS`, y se exporta `doneField`.
- `engine/planning/publishable.js:137-139` y `:155`: `consolidated(text)` y la regla de mover en `classify`.
- `engine/planning/tree-check.js:212-226` y `engine/cli/validate.js:300-306`: el aviso de `check`.
- Pruebas: `test/cli/tasks-mark.test.js` (nueva, 16: nueve fijas, cinco variantes de texto y dos de los comandos que
  publican), una más en `test/cli/tasks-disk.test.js` y otra en `test/planning/publishable.test.js`.
  `test/support/english-words.txt` suma `reverted`, `specs` y `synced`; `test/tools/coverage-baseline.json`, el piso de
  `tasks-mark.js` en 97/75/93 (mide 100/82,61/95,83 en la cadena de ci).

Contra el caso:

- **Prioridad**, media: no se movió. Es la segunda mitad del punto 10 de la 1c, y con ella el punto queda hecho; el plan
  lo dice así desde este cierre. `done/` del árbol deja de crecer: lo consolidado pasa a `archive/`. El 619 y `ops tasks
  leave` (fase 4) tienen ahora la marca escrita para leer; leerla es de ellos.
- **Resumen**: hecho. Después del merge en ops, el sync de su dueño marca y archiva.
- **Reproducción y Síntoma**: se repitieron sin modelo con `617-probe.js` en `/var/tmp`, con el motor de `091839cb` y no
  de `a3ff0210`, por el camino real —`consolidate`, push de la rama, merge a `main` desde m2 y `ops tasks sync` de ana
  en m1—, en sidecar y embebido (`617-baseline-*.txt`, 05:53). Dan lo del caso: «ya estaba al día», «1 commit(s) atrás»,
  `done/` del árbol con `contar` y `sumar`, sin `archive/*/done`, el `main` local sin la entrada y `origin/main` con
  ella. Con el código final (`617-close-probe-*.txt`, 07:56), lado a lado con la base (`617-sidebyside-*.diff`):

```
                              091839cb                         final
ops tasks sync de ana         «ya estaba al día»               + «2 entrada(s) … marcadas … y archivadas en
                                                                 archive/2026-11-30/ (contar, sumar)»
done/ del árbol (m1)          contar.md, sumar.md              vacío
archive/<hoy>/done (m1)       —                                contar.md y sumar.md, con owner: ana y status
ops tasks sync --now          «no había nada propio»           publica 4 rutas; origin y m2 las reciben
context de beto               restar                           igual
ops revirtió sumar: check     sin aviso                        ⚠ archive/…/sumar.md: dice status: consolidated…
sin la clave tasks            sync exit 1, check exit 0        igual
```

  Las dos salidas del cierre son iguales a las de la revisión 3 (`617-after-r3-*.txt`) salvo los SHA.
- **Causa raíz**: las citas, abiertas. En `a3ff0210` el `behind` de `integrate` está en `tasks-sync.js:328-331` y su
  `fetch`, en `:210`, no en `:326-330`; en `091839cb`, `:340-343` y `:213`. `parser.js:258` y `publishable.js:48-53`,
  `:103-106` y `:147-151` coinciden con `091839cb`. Lo que la causa raíz decía de `publishable` resultó incompleto: ver
  «Lo que el enunciado no preveía».
- **Fix propuesto**, paso por paso:
  1. *`status` en `DONE_FIELDS`*: hecho (`parser.js:259`). M1 pone rojas tres pruebas.
  2. *Marcar y archivar después de integrar*: hecho, con `owner` propio en ops y la entrada propia sin `status` —esta
     última la cuida la prueba «una entrada que ya dice status: consolidated en done/ queda como está, sin otra línea de
     status» (`tasks-mark.test.js:252-267`), con X3: una entrada que ya trae la marca no la produjo este paso (se
     escribió a mano o quedó de una corrida cortada), así que no se toca, y dejarla quieta no pierde nada—, y con
     `relocate` en vez de `one`: el mismo apartar, comparar y `wx`. Se hizo además con una condición que el caso no
     pedía: el disco tiene que estar igual a `HEAD` del árbol (decisión 4 del constructor). Si no, no marca y sale como
     `left` con «en disco no está como en el árbol publicado: se marca cuando lo esté», porque marcar publicaría una
     edición local dentro del movimiento, o media si estaba retenida (621). M12.
  3. *Se lee `origin/<main>`*: hecho (`tasks-mark.js:84`). M5 pone rojas doce pruebas sobre el código final. Sin el
     `main` de ops traído en esta vuelta, `offline` u `ops.error`, no se marca (`tasks-sync.js:346`).
  4. *Sale con la publicación siguiente*: hecho, y en más comandos de lo que el caso preveía: como marca `integrate`,
     con `--now`, `claim`, `done` o `review` sale en esa misma publicación. El cierre del día del 610 no existe todavía
     (el 610 sigue abierto), así que hoy sale con la próxima publicación explícita.
  5. *Lo ajeno no se toca*: hecho; `mark` filtra por `owner === me` (`tasks-mark.js:80`). M4. La entrada cerrada por
     quien revisa (601) tiene el `owner` de quien tiene el hito y la marca ese dueño; no tiene prueba propia («Sin
     probar»).
  6. *`check`*: hecho. Acepta `status: consolidated` (es un campo más) y avisa la entrada, activa o archivada, que lo
     dice y que ops no tiene, nombrando el slug y la ruta. Hecho distinto: mira el checkout **y** `origin/<main>`, leído
     local y sólo si el checkout no la tiene; con el checkout solo avisaba de cada entrada marcada mientras la persona
     no hiciera `pull` (decisión 6 del constructor). M10 y M11.
  - *«Sin la clave `tasks`, nada cambia»*: hecho, sin prueba propia: `integrate` se niega antes, con las pruebas del
    590, y la sonda lo corre (fila de la tabla).
- **Pruebas y mutaciones declaradas**: las ocho filas tienen su prueba y su mutación, M1 a M8, rojas
  (`617-mutations*.txt`). Los nombres cambiaron: las filas 2 y 3 son una sola prueba, «sin la entrada en ops, o con la
  de beto en planning/done/sumar.md, la de ana queda sin marcar y en done/»; las filas 5, 6 y 7 las asierta «después del
  merge, el sync de ana marca y archiva lo que ops tiene, con el main local atrás, en los dos modos», con la ausencia de
  `done/sumar.md` (M7). La fila 8 es «después de archivar, context no ofrece sumar y check no la da por reusada».
- **Decisión** (marcar y archivar en el mismo paso): se construyó tal cual; el archivo archivado lleva la marca.
- **Tradeoff 1**, `sync` escribe más en el árbol: se hizo, y más que eso: escribe cualquier comando que integre (abajo).
  No es una puerta.
- **Tradeoff 2**, una entrada que ops revierte: se comprobó. La sonda revierte `sumar` en ops y `check` de ana da el
  aviso, que es aviso y no error; el exit 1 de esa salida lo pone la épica cerrada sin evidencia, que trae el revert y
  también sale con `091839cb`. Que lo archivado sigue contando como hecho lo asierta «después de archivar, context no
  ofrece sumar…».
- **Tradeoff 3**, el retroceso de `V.doneSources` y `dependents.js`: se comprobó. `context` de beto (`restar`, que
  depende de `sumar`) idéntico antes y después de archivar, en los dos modos (`617-sidebyside-*.diff`);
  `done-waits.test.js` y `tree-writes.test.js`, 17 de 17 sobre el código final (`617-close-waits.txt`, 07:59); y el
  retroceso de las suites de 568, 590, 593, 598, 601, 604, 609, 616, 621, `view`, `done-waits` y `tree-writes`, 206 de
  206 (`617-regression.txt`, 06:03, antes de las revisiones; la cadena de ci las volvió a correr enteras).
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 616 no vuelve a llevar lo que ops ya tiene con `owner` propio (`tasks-consolidate.js:157`), así
  que lo marcado no viaja dos veces, y `consolidate` integra, así que también marca; el 610 sigue abierto (paso 4); la
  unión del 567 lee `archive/` (Tradeoff 3); el 619 queda con la marca para leer.

Lo que el enunciado no preveía:

- **`classify` de `publishable` sí hacía falta tocarlo**, aunque el caso decía que no. `publishable.js:103-106` juzga la
  copia archivada con `before = null`, así que entra por la regla de quien tiene el hito en `done()`: con el hito vivo
  en manos de otra persona, la copia salía `foreign` y el borrado del original `own`, y se publicaba medio movimiento.
  Se cerró en la regla de mover de `classify` (`:155`), sin fila nueva en la tabla: la copia igual al original más la
  marca, y sólo en `done/`. Prueba «archivar la entrada marcada consolidated vale lo que el original, aunque el hito lo
  tenga otra persona», con M9 y M9b. La revisión 1 leyó que no deja colar nada ajeno.
- **Marcar en `integrate`, no sólo en `ops tasks sync`.** El caso y §7 ponen la marca en «su sync», e `integrate` es el
  sync: marca `ops tasks sync`, todo `publishOwn` (`--now`, `claim`, `release`, `--here`, `done`, `review`,
  `done-review`) y `consolidate`. Lo marcado puede salir dentro de un commit que se llama `claim <hito> (<persona>)`,
  que ya pasaba con cualquier cambio propio pendiente.
- **La comparación de texto, que se agregó y se sacó, y la decisión (a).** La revisión 1 observó que una corrección
  posterior a la consolidación se archivaba como consolidada sin haber llegado a ops, y se agregó exigir texto igual al
  de ops. La revisión 2 encontró que eso dejaba la entrada en `done/` para siempre (B1): `consolidate` no vuelve a
  llevar lo que ops ya tiene, así que el consejo «volvé a correr consolidate» no servía, y con el texto cambiado en ops
  el aviso afirmaba algo falso (`617-review-2-probe-c.js`, tres variantes). Lo decidió quien coordina, el 2026-11-30, la
  opción (a): coincide con §7 («cuando su sync ve la entrada en el `done/` de ops»), así que no cambia el plan y no es
  una decisión de la persona. Se marca con sólo el `owner`, y cuando el texto difiere se avisa una vez, campo por campo,
  sin decir cuál lado es más nuevo y mandando a un PR a mano si la corrección importa. Pruebas «con otro texto en ops
  (…), se archiva igual y se avisa una vez», con las variantes `tree`, `ops`, `trailing`, `para` y `upper`, rojas contra
  la versión de la revisión 1 (`617-r2-red.txt`); M16 (vuelve a negarse) y M19 (marca sin avisar).
- **El aviso en todos los comandos** (revisión 3, C1). Al marcar en `integrate`, el aviso sólo lo imprimía `ops tasks
  sync`, y con `--now`, `claim` o `consolidate` la entrada se archivaba sin que nadie se enterara. Ahora `integrate`
  imprime por stderr, salvo `ops tasks sync`, que lo lleva a su informe; el texto sale de un solo lugar, `lines()`. Va
  por stderr para no ensuciar un `--json`, y no se repite porque la segunda pasada de `mark` ya no encuentra nada
  (revisión 4). Pruebas «now nombra lo que marcó…» y «claim nombra…», con M20. La ronda final cambió el final de la
  línea: «salen con lo próximo que publiques» sólo en `ops tasks sync`, porque en los comandos que publican ya salieron
  (M23 y M24).
- **«Blancos» sólo después de normalizar** (revisión 3, C2). «sólo cambian espacios o saltos de línea» salía con un
  párrafo agregado; ahora sale sólo si los textos son iguales tras `replace(/\s+/g, ' ')`, y si no, «difiere fuera de
  los campos». Los nombres de campo, sin distinguir mayúsculas. Variantes `para` y `upper`, rojas contra la versión de
  la revisión 2 (`617-r3-red.txt`); M21 y M22.
- **`own.missing` en embebido** (revisión 1). Si origin ya no tiene el `main` de ops, `refs/remotes/origin/main` queda
  viejo y `mark` lo tomaba por recién traído. Ahora pone `ops.error` (`tasks-sync.js:217`), como ya pasaba en sidecar.
  Es una quita: en embebido, la línea «! no se pudo traer main de ops: origin no tiene main» reemplaza a «! el main
  local de ops está 1 commit(s) atrás de origin/main…», que con `091839cb` era falsa porque origin ya no tiene `main`.
  Lado a lado, con `contraste-617-main-gone.js` sobre `091839cb` y sobre el código final
  (`contraste-617-main-gone-head.txt` y `contraste-617-main-gone-final.txt`): las dos con exit 0 y `done/sumar.md` en
  `done/`. Prueba «en embebido, con el main de ops borrado en origin…», con M17.
- **`cat-file --batch` salta todo objeto por su tamaño** (revisión 1). Un `tree` también trae cuerpo, y saltar sólo la
  cabecera corría la lectura de las entradas siguientes; lo que no es blob vale como ausente. Prueba «una ruta de ops
  que es una carpeta no corre la lectura de las entradas que siguen», con M18.

Anotado, sin arreglar. Ninguno impide entregar.

- **Una corrección del árbol posterior a la consolidación no llega sola a ops**, y al revés, lo que se cambie en el PR
  de ops no vuelve al árbol. Es el costo de la decisión (a): el aviso lo dice una vez y la salida es un PR a mano. Va a
  la guía de la fase 5 desde este cierre.
- **Los `left` se ven sólo en `ops tasks sync`** (revisiones 1 y 4): `exists`, `raced` y `unpublished`. No se pierden:
  la entrada se queda en `done/` y se vuelve a intentar y a decir en cada sync. La línea «no se marcó (en disco no está
  como…)» se repite mientras dure la edición local.
- **`ops claim … --json 2>&1`** vería una línea de más antes del JSON. Nadie lo invoca así en `engine/`,
  `automatization/`, `agents/roles` ni `template/` (revisión 4), ni en el resto del repositorio: el contraste buscó
  `claim…--json…2>&1` en `.js`, `.md`, `.sh` y `.yml` y sólo aparece en este caso, y las llamadas programáticas a
  `claim` (`ops.js:314` y `line-scope.js:51`) no capturan stderr.
- **Dos máquinas de la misma persona** pueden archivar la misma entrada en días distintos si la segunda no integró la
  primera: quedan dos copias archivadas. La unión la cuenta una vez. No se midió.
- **CRLF**: con `core.autocrlf` el disco no coincide nunca con el blob y la entrada queda `unpublished` en cada sync.
  Entra en el pendiente de Windows.
- **Lo que ya pasaba antes del diff** (revisiones 1 a 4): el aviso de `tree-check.js:91` nombra `done/<slug>.md` aunque
  la entrada ya esté archivada, y con este caso ese estado es más frecuente; `consolidate` lee `view` antes de integrar;
  y la entrada de ops se busca por nombre de archivo, así que una guardada con otro nombre no se marca, que es el lado
  seguro.
- **Las negativas de `opsDone` y `read` cuando git falla** no tienen prueba: es el 82,61 % de ramas de `tasks-mark.js`.

Lo corrido (scratchpad de la sesión, archivos `617-*`). El plan es de las 05:54:05 (`617-plan.md`), después de la línea
de base (05:53) y antes del primer cambio al código (`parser.js`, 05:54:15). El último cambio al código es de las
07:48:03 (`tasks-sync.js`, la ronda final de texto) y el último a las pruebas, de las 07:48:25.

- **El rojo**: contra `091839cb` con las pruebas nuevas, 5 rojas y las demás verdes (`617-red-head.txt`, 05:59); las dos
  negativas que pasan contra el motor viejo tienen su rojo en M2, M3 y M4. Las de cada ronda, rojas contra la anterior:
  3 de 3 (`617-r1-red.txt`), 3 de 3 (`617-r2-red.txt`) y 4 de 4 (`617-r3-red.txt`); las aserciones de la ronda final,
  con M23 contra la versión de la revisión 4.
- **Las mutaciones**, M1 a M24, rojas al final en copias de `ops copy` verificadas en verde antes de mutar: 16 sobre la
  primera versión (`617-mutations.txt`), 19 sobre la de la revisión 1, 20 sobre la de la 2 y 23 sobre la de la 3; las
  cinco que tocó el cambio de texto, otra vez (`617-mutations-r3b.txt`), y M20, M23 y M24 sobre el código final
  (`617-mutations-r4.txt`, 07:50). M14 sobrevivió en una corrida previa cuya salida no se guardó (`617-mutations.txt` ya
  trae la M14 nueva, roja), y la comprobación previa que cuidaba se sacó, porque `wx` ya la cubría; M2 y M3
  sobrevivieron la de la revisión 1 y se contestaron con una aserción más (`617-mutations-r1-m2m3.txt`). Al cerrar, M5
  (12 rojas) y M7 (7 rojas) sobre el código final, en una copia 43 de 43 en verde antes de mutar y después de restaurar
  (`617-close-copy-green.txt` y `617-close-mutations.txt`, 07:55-07:58), ya borrada. El contraste del cierre corrió
  cinco más sobre el código final (`contraste-617-mutations.txt`): X1, X2, X4 y X5 rojas, y X3 —sin el filtro `!status`
  de `mark`, `tasks-mark.js:81`— sobrevivía con 43 de 43 en verde. Se contestó con la prueba de
  `tasks-mark.test.js:252-267`: en una copia en verde, 44 de 44 (`617-copy-green-x3.txt`, 08:19), X3 la pone en rojo
  (`617-mutation-x3.txt`, 08:20).
- **Las sondas sin modelo**, en bancos de `/var/tmp` que se borran solos: la del caso en cada ronda
  (`617-after*-*.txt`); la A de la revisión 1, la B en los dos modos, la C en tres variantes y la D en cuatro variantes
  por `sync`, `--now` y `consolidate` (`617-r2-probe-*.txt` y `617-r3-probe-*.txt`, 12 combinaciones de la D, todas con
  exit 0, una línea de lo marcado, un aviso y `done/` vacío). Al cerrar, la del caso sobre el código final, en los dos
  modos (`617-close-probe-*.txt`, 07:56).
- **Cuatro revisiones independientes** de subagentes que no construyeron: la 1 (06:33) aprobó con observaciones, la 2
  (06:51) y la 3 (07:11) con un bloqueante o dos cada una, y la 4 (07:47:28) aprobó sin nada que impida entregar. La
  ronda final de texto es posterior a la revisión 4 y la revisó quien cierra (`tasks-mark.js:65-73` y
  `tasks-sync.js:348-351` y `:413`).
- **El retroceso**, 206 de 206 (`617-regression.txt`, 06:03); `test/cli/tasks-*.test.js` y `test/repo/*.test.js`, 290 de
  290 (`617-r4-tasks-repo.txt`, 07:51); `done-waits` y `tree-writes`, 17 de 17 (07:59).
- **La cadena de `npm run ci` a mano**, sin `npm`, con lo nuevo stageado: `check`, `automation`, `integration`,
  `dead-code` y `coverage.sh`. La primera cayó por el piso faltante de `tasks-mark.js` (`617-ci-first.txt`) y la de la
  revisión 3, por un identificador que la puerta de idioma leyó como español (`617-ci-r3-first.txt`); la última, sobre
  el código final, exit 0, 2356 de 2356 y «177 archivo(s) en su piso o por encima» (`617-ci-r4.txt`, 07:53:59).
- **`npm run ci`** sobre el código de antes del arreglo de X3, con los cambios del caso, el CHANGELOG y el plan
  (`617-npm-ci.txt`, terminó 08:08:47): 2356 de 2356 y «177 archivo(s) en su piso o por encima»; el archivo no trae el
  exit de npm.
- **El contraste del cierre** (`contraste-617.md`, 08:07-08:20), de un subagente que no cerró. Rehízo las pruebas del
  caso con `issues` (54 de 54), el rojo contra `091839cb` con las pruebas finales (15 rojas y 28 verdes; las únicas
  verdes de `tasks-mark` son las dos negativas), cinco mutaciones (X1 a X5) y la sonda D en cuatro combinaciones, y
  corrió el `main` de ops borrado lado a lado. Trajo seis correcciones, y se aplicaron todas: cinco al cierre y al
  CHANGELOG, y X3 con una prueba nueva.
- **`npm run ci`** después de esa prueba, sobre el código final (`617-npm-ci-2.txt`, 08:23:55): 2357 de 2357 y «177
  archivo(s) en su piso o por encima»; exit 0 según quien lo corrió, porque el archivo no trae el exit de npm.

**Sin probar:** lo que sigue.

- Una entrada cerrada por quien revisa (601), con `reviewer`, marcada por el dueño del hito.
- Dos máquinas de la misma persona que archivan la misma entrada en días distintos.
- `left` con `exists`, `raced` o un padre symlink por el camino de `integrate`: lo cubre la prueba de `relocate`, no una
  de `mark`.
- Las negativas de `opsDone` y `read` cuando git falla, y `integrate` sin red u ocupado con una entrada para marcar.
- La marca dentro de `release`, `--here`, `done`, `review` y `done-review`: se probaron `sync`, `--now`, `claim` y
  `consolidate`.
- Un PR real con squash en ops: la sonda lo simula empujando la rama a `main`.
- Una instancia real con la clave `tasks`, y Windows.

### Lista de cierre

1. hecho: `617-baseline-sidecar.txt` y `617-baseline-embedded.txt` (05:53), con el motor de `091839cb`: «ya estaba al
   día», «1 commit(s) atrás» y `done/` del árbol con `contar` y `sumar`, antes del primer cambio al código (05:54:15).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo, 5 contra `091839cb` (`617-red-head.txt`) y las de cada ronda contra la anterior (`617-r1-red.txt`,
   `617-r2-red.txt` y `617-r3-red.txt`, y M23 para la ronda final); las negativas, por M2, M3 y M4. En verde, 44 de 44
   en la copia de X3 (`617-copy-green-x3.txt`) y 2357 de 2357 en `npm run ci` (`617-npm-ci-2.txt`).
4. hecho: las ocho declaradas, M1 a M8, y 17 más (M9 a M24 y M9b), rojas sobre su versión; M20, M23 y M24 sobre el
   código final, M5 y M7 otra vez al cerrar (`617-close-mutations.txt`), y X1, X2, X4 y X5 del contraste. M14 sobrevivió
   en una corrida previa cuya salida no se guardó y lo que mutaba sobraba y se quitó; M2 y M3 sobrevivieron una vuelta y
   sumaron una aserción; X3 del contraste (sin el filtro `!status`, `tasks-mark.js:81`) sobrevivía con 43 de 43 y se
   contestó con la prueba de `tasks-mark.test.js:252-267`, que X3 pone en rojo (`617-mutation-x3.txt`). Ninguna
   sobrevive.
5. hecho: lo que se quita es la entrada en `done/` del árbol; la aserción de ausencia («después del sync,
   `done/sumar.md` no existe») está en la primera prueba de `tasks-mark.test.js`, roja contra `091839cb` y con M7 sobre
   el código final. Lo que cambia de salida —`ops tasks sync`, `--now` y `check`— va lado a lado en
   `617-sidebyside-*.diff` y en la tabla de «Reproducción»; sin la clave, idéntico. La otra quita, la línea «1 commit(s)
   atrás» que en embebido sin `main` en origin pasa a «no se pudo traer main de ops: origin no tiene main», va lado a
   lado en `contraste-617-main-gone-head.txt` y `contraste-617-main-gone-final.txt`.
6. hecho: bancos de dos máquinas sobre un bare, con `git` y el CLI reales, sin dobles, en sidecar y embebido, sobre el
   código final (07:56). Lo viejo se fue: `done/` del árbol pasó de `contar` y `sumar` a vacío, en m1, en origin y en
   m2. Lo nuevo aparece: el archivado con la marca y la línea del sync.
7. no aplica: el cambio es motor puro, sin modelo ni runner; `integrate`, `check` y `classify` son el CLI y git.
8. hecho: corrieron sidecar y embebido; con la clave y sin ella; `sync`, `--now`, `claim` y `consolidate` como el que
   marca; ops con la entrada, sin ella, con la de otro `owner` y revertida; la entrada ajena, la cambiada en disco y la
   corregida en el árbol o en ops; el `main` de ops borrado en origin; una carpeta donde va una entrada. No corrió lo de
   «Sin probar». Son posteriores al último cambio al código (07:48:03) las mutaciones de la ronda final, el retroceso de
   `tasks-*` y `repo`, la cadena de ci y todo lo corrido al cerrar; son anteriores la línea de base y el rojo contra
   `091839cb`, que miden el motor de antes, y las sondas A a D (hasta 07:36), sobre la versión de la revisión 3: la
   ronda final cambió sólo el final de una línea, que asierten las pruebas de `now`, `claim` y `sync`.
9. hecho: dos de cada cosa. Dos máquinas y dos personas (ana y beto) en el banco, dos modos, dos motores (`091839cb` y
   el final), dos dueños de la entrada en ops, y cuatro comandos como el que marca. Dos máquinas de la misma persona no
   corrieron («Sin probar»).
10. hecho: los dependientes. `DONE_FIELDS` lo leen `readDone` y `doneField` del parser; `publishable` tiene su propio
    `doneField` y no cambia; lo único que cambia es una continuación de prosa que empiece con sangría y `status:`, que
    ahora corta el campo anterior, y no hay ninguna en el molde ni en las pruebas (revisión 1). `classify` lo usa sólo
    el publish del árbol. Los lectores de `archive/` (`V.doneSources`, `dependents.js`, la cola, `WAIT`, `unique`,
    `reused` y el «ops ya tiene todo» de `consolidate`) siguen verdes. Los `--json` que integran imprimen en stdout y la
    marca va por stderr; ningún hook importa `tasks-sync` (revisión 4).
11. hecho: cuatro revisiones independientes. La 1 trajo cinco observaciones, de las que se corrigieron tres; la 2, el
    bloqueante B1, que llevó a la decisión (a); la 3, C1 y C2. Cada corrección la revisó la siguiente, y la 4 (07:47:28)
    aprobó sin nada que impida entregar. La ronda final de texto (07:47:53-07:48:25) es posterior y la revisó quien
    cierra, igual que la prueba de X3 (08:18:48), que no toca código. Lo anotado está en «Anotado».
12. hecho: la pasada de quien construyó sacó el comentario de `validate.js`, que repetía el de `unconsolidated`, dejó el
    de `integrate` en el porqué y sumó `consolidated` al encabezado de `tasks-sync.js`; el comentario nuevo de la ronda
    final (`tasks-sync.js:348-350`) lo revisó quien cierra. La puerta de comentarios pasó en la cadena de ci.
13. hecho: `npm run ci` sobre el código final, con lo nuevo stageado y después de la prueba de X3 (08:18:48): 2357 de
    2357 y 177 archivos en su piso (`617-npm-ci-2.txt`, 08:23:55; exit 0 según quien lo corrió, el archivo no lo trae).
    Antes de esa prueba pasaron la cadena a mano, con lo nuevo stageado (exit 0, 2356 de 2356 y 177 archivos en su piso,
    `617-ci-r4.txt`, 07:53:59), y `npm run ci` (`617-npm-ci.txt`, 08:08:47, 2356 de 2356 y 177 en su piso; la salida no
    trae el exit de npm).
14. hecho: el cierre recorre el caso entero: Prioridad, Resumen, Reproducción y Síntoma, las citas de Causa raíz, los
    seis pasos del Fix y la clave, la tabla de mutaciones, la Decisión, los tres Tradeoffs, Contexto y Relacionados. Lo
    que no se hizo dice dónde queda, en «Anotado» y en «Sin probar».
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
