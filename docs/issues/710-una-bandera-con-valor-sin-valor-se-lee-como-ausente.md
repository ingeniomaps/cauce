---
caso: 710
titulo: una bandera con valor que llega sin valor se lee como ausente, y ops copy --commit copia el árbol vivo
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 710 — Una bandera con valor que llega sin valor se lee como ausente

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: ningún recorrido dicta hoy una de estas banderas con un
valor que pueda venir vacío (`autobuild` arma `--line` sólo si hay línea), así que lo sufre quien la tipea. Sube a
**media** el día que un recorrido o un cargo dicte `--commit`, `--line`, `--task`, `--period` o `--service` desde una
variable. `autobuild` dicta `--service` sólo si la tarea declara un servicio, y entre comillas
(`automatization/workflows/autobuild.js:1896`).

## Resumen

`ops copy <repo> --commit` sin valor, o con `--commit "$SHA"` y la variable vacía, hace en silencio una copia del
**árbol vivo**, con lo no commiteado adentro, y sale con exit 0. Lo que pidió era lo que graba un commit, y no hay
error por la ref que falta. El CHANGELOG 0.125.0 (caso 651) promete que `--commit` «copia lo que ese commit graba, sin
tocar el índice ni el árbol».

No es propio de `copy`. Si una bandera con valor llega sin valor, el parser la guarda como `''`. Si llega con `""`,
pasa lo mismo. Y `cli.value()` no distingue `''` de una bandera ausente. Cada comando que lee el valor por su verdad
cae en su conducta por defecto, y lo hace sin avisar. Medido abajo: además de `--commit`, pasa con `--line`, que
resuelve el runner principal, y con `--task`, `--hito` y otras.

Y el mismo parser hace lo contrario cuando lo que sigue es otra bandera: se la come como valor. `ops governed planning
--service --json .env.production` toma `--json` por el servicio. Sale con exit 0, en texto y no en JSON, y nombra una
lectura inventada, `<raíz>/--json/.env.production`. Con `copy --commit --max-mb 50` el error es visible (exit 2), pero
confuso. Las dos formas tienen la misma causa y el mismo arreglo.

## Reproducción

Banco con el paquete publicado (`npm install @ingeniomaps/cauce@0.125.1`, fuera de `/tmp` y de `$HOME`), y
`TMPDIR` dentro del banco para que las copias no caigan en `/tmp`:

    git init -b main app && cd app && echo a > a.txt && git add a.txt && git commit -m inicio
    ops init --runner claude --no-install
    echo s > staged.txt && git add staged.txt && echo w > wip.txt
    cd ops
    ops copy .. --commit HEAD       # control
    ops copy .. --commit            # sin valor, al final
    ops copy .. --commit "$SHA"     # SHA sin definir
    ops copy .. --commit --max-mb 50

Para `--line`, el banco de dos máquinas del caso 709, después de `review-take $P2 restar --line pagos`.

Para `governed`, una instancia embebida nueva (`ops init --mode embedded --runner claude --no-install` dentro de un repo
`emb` con un commit):

    ops governed ops/planning --json .env.production                  # control
    ops governed ops/planning --service app --json .env.production    # control con servicio
    ops governed ops/planning --service --json .env.production
    ops governed ops/planning .env.production --json --service

## Síntoma

    $ ops copy .. --commit HEAD
    /var/tmp/cauce-case-710/tmp/cauce-copy-app-Bn36iv
    1 archivo(s) de 162840655809, 0.0 MB. Es lo que ese commit graba: nada del árbol ni de lo ignorado, y sin el `.git`. …
    exit=0
    contenido: a.txt

    $ ops copy .. --commit
    /var/tmp/cauce-case-710/tmp/cauce-copy-app-FieNPZ
    124 archivo(s), 0.3 MB. No vino lo que git ignora —dependencias, `.env`, cachés—: … Tampoco el `.git`: …
    exit=0
    contenido: a.txt ops staged.txt wip.txt

    $ ops copy .. --commit "$SHA"   # SHA sin definir
    /var/tmp/cauce-case-710/tmp/cauce-copy-app-vQk08t
    124 archivo(s), 0.3 MB. …
    exit=0
    contenido: a.txt ops staged.txt wip.txt

    $ ops copy .. --commit --max-mb 50
    --max-mb no nombra un commit de /var/tmp/cauce-case-710/app.
    exit=2

La tercera frena, pero por una razón confusa: tomó la bandera siguiente como ref.

Con `--line` al final, sobre el banco del 709:

    $ ops context $P2 --line pagos          $ ops context $P2 --line
    TASK   restar [lite] …                  TASK   (sin tarea disponible)
    WIP    Review · 1✓/0○                   exit=0
    LINE   pagos

    $ ops done $P2 restar --fields campos.txt --reviewer --line
    ⚠ wip/b1-line-pagos.md: restar ya está en done/. … Dejá el WIP en status: IDLE; …
    ⚠ el árbol de la revisión de restar sigue en …/m2/api-restar, …
    status: ACTIVE

Con `governed` (`$B` es `/var/tmp/cauce-case-710`):

    $ ops governed ops/planning --service app --json .env.production
    {"governed":[],"pending":[],"guarded":[{"file":".env.production","guard":"secrets","reason":"$B/emb/.env.production parece …"},
     {"file":".env.production","guard":"secrets","reason":"$B/emb/app/.env.production parece contener secretos. …"}]}
    exit=0

    $ ops governed ops/planning --service --json .env.production
    ! un guard de archivos va a frenar .env.production (secrets): $B/emb/.env.production parece contener secretos. …
    ! un guard de archivos va a frenar .env.production (secrets): $B/emb/--json/.env.production parece contener secretos. …
    ✓ nada de esto pide aprobación de gobernanza
    exit=0

    $ ops governed ops/planning .env.production --json --service
    {"governed":[],"pending":[],"guarded":[{"file":".env.production","guard":"secrets","reason":"$B/emb/.env.production parece …"}]}
    exit=0

La segunda no trae JSON, aunque lo pidió, y la lectura de `app` no está. La tercera, con `--service` al final, da la
lectura sin servicio, como si no se hubiera pedido ninguno.

### Alcance: las 32 banderas con valor de `args.js:8-12`

`args.js:92` guarda `''` para todas, y `:97` devuelve el valor por defecto para `''`. Lo que cambia es qué hace cada
consumidor con eso. Columna «cómo»: **medido** quiere decir corrido en esta revisión con la bandera al final;
**leído**, que sale del fuente citado y no se corrió.

| Conducta con el valor vacío | Banderas | Cómo |
|---|---|---|
| **Hace otra cosa en silencio, con exit 0** | `copy --commit`: copia el árbol vivo | medido |
| | `--line` en `context` y en `done`: resuelve el runner principal | medido |
| | `--line` en `claim`, `release`, `worktree` y `review-take`: la misma `sessionLine` (`claims.js:74`, `:242`; `worktree.js:51`; `review-take.js:165`) | leído |
| | `evidence --task`: toma la entrada más reciente de `done/` (`evidence.js:29-32`). En un planning vacío dio «DONE no tiene ninguna entrada», que es la rama sin `--task` | medido |
| | `context --hito`: no filtra. `--hito nope` sí da exit 2 | medido |
| | `learn --period`: toma la última propuesta del cargo (`learning-seal.js:134-136`) | leído |
| | `review --branch`: usa la rama derivada del slug (`review.js:52`) | leído |
| | `recurring --promote`: lista en vez de promover (`planning.js:420-421`) | leído |
| | `governed --service`: lee sin servicio y deja afuera la lectura del servicio, que es la que un guard va a frenar | medido |
| **Cae en un valor por defecto inocuo** | `copy --max-mb`, `init --mode`, `context --sync-every`, `check --closed` | medido |
| | `copy --sweep --older-than`, con las 6 h por defecto | medido en la prueba de punta a punta |
| | `init --name`, `--runner` e `--integration`; `review-read --session` y `--label` | leído |
| **Falla a la vista** | `review --pr`, `offboard --to`, `--runner-id`, `tasks sync --resolve`, `review-read --service` | medido |
| | `done --fields` (`done.js:72-73`), `tasks migrate --to` (`tasks-migrate.js:107-108`) | leído |
| **Vacío a propósito** | `evaluate --record`: vacío es «hoy» (`catalog.js:219-220`), y así lo dictan `agent-eval.js:313` y `flow-eval.js:230`. La ayuda lo anuncia como `[--record [AAAA-MM-DD]]` (`ops.js:233`) | leído |

Sin medir: `--case`, `--reason`, `--hash`, `--fixture`, `--payload`, `--rules`, `--files`. Ninguna sale con un valor por
defecto que cambie de sujeto, según su lectura.

**Cuando lo que sigue es otra bandera**, `args.js:92` la toma como valor y la saltea, así que esa bandera tampoco entra
en `flags`. Medidas dos:

| Comando | Qué pasa | Cómo |
|---|---|---|
| `copy .. --commit --max-mb 50` | exit 2, «--max-mb no nombra un commit», y `--max-mb` no se aplica | medido |
| `governed planning --service --json .env.production` | exit 0, salida en texto, y una lectura `<raíz>/--json/.env.production` que no existe | medido |

Las demás banderas con valor seguidas de otra bandera no se recorrieron. Por la línea del parser, todas consumen la
siguiente igual.

## Causa raíz

- `engine/cli/args.js:92`: `values[value] = argv[index + 1] || ''`. Al final de la línea no hay siguiente, y se
  guarda `''`. Si el siguiente es otra bandera, se lo toma como valor.
- `engine/cli/args.js:97`: `value: (flag, fallback = '') => values[flag] || fallback`. Así `''` es lo mismo que no
  haberla pasado.
- `engine/cli/copy.js:106-110`: `ref` vacío no entra en la verificación de `:107`, así que nunca llega al `fail` de
  `:108` y cae en `files = sha ? … : listed(repo)`, que es la copia viva.
- `engine/cli/governed.js:83`: `cli.value('--service', '')`. Con `--json` como valor, `readings()` y `serviceDirs` (`:84`,
  `:90`) arman `<raíz>/--json/<archivo>`. Y `:104` pregunta `cli.has('--json')`, que da falso porque el parser saltó ese
  token, así que la salida sale en texto.

## Fix propuesto

1. **En el parser, cerrado por defecto (R27).** Una bandera de `VALUED_FLAGS` sin siguiente, con siguiente vacío o con
   siguiente que empieza con `--` falla con «`--commit` necesita un valor», exit 2. Esto cubre también `governed`:
   `--service --json …` y `… --json --service` pasan a dar «`--service` necesita un valor», exit 2, y la lectura
   inventada desaparece sin tocar `governed.js`. Visto en el fuente, no corrido. Las que admiten ir sin valor se
   declaran de a una con su razón. Hoy sería sólo `--record`. Una prueba recorre `VALUED_FLAGS` y falla si alguna no
   está clasificada.
2. **En `copy`, además**: `if (cli.has('--commit') && !ref) return fail(…)`. Así la promesa del CHANGELOG no depende
   de que el parser siga siendo el mismo.

## Tradeoffs

- Un valor que de verdad empieza con `--`, como `--reason "--algo"`, pasaría a fallar. Hoy ningún valor documentado
  tiene esa forma. Si hiciera falta, se escribe `--reason=--algo`, cosa que hoy tampoco se acepta. Esa forma es una
  decisión aparte y no se toma acá.
- `--record` seguido de otra bandera (`evaluate x --record --json`) hoy toma `--json` como día. El punto 1 tiene que
  decidir si una bandera opcional deja de consumir la siguiente cuando ésta empieza con `--`. Los dos recorridos que la
  dictan la ponen al final, así que no les cambia nada.
- Quién depende del parser: las pruebas de `parse()` en `test/instance/ops.test.js:126-148`, las de
  `test/tools/copy.test.js` y los dos recorridos que dictan `--record`. Un grep de `'--commit']` y `'--line']` en `test/` no
  encontró ninguna prueba que pase una de ellas al final de la línea. No se buscó con más forma que ésa.
- Lo que hoy pasa en silencio por un valor por defecto inocuo (`--max-mb`, `--mode`…) pasa a fallar. Es más ruido, y
  es la dirección segura: quien escribió la bandera quería un valor.

## Contexto de descubrimiento

Prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11), área de comandos, al probar `ops copy --commit`
del caso 651. El alcance por bandera se midió para este caso. El grupo de guards encontró lo de `governed --service`
al probar el caso 650, y se reprodujo para este caso en un banco propio, con la salida de arriba.

## Relacionados

- 651: `ops copy --sweep` y `--commit <ref>`.
- 650: `governed --service`. Que `--service nope` dé dos lecturas, una bajo un servicio que no existe, lo corrió a
  propósito su cierre («el servicio sin declarar», punto 8), y no entra acá.
- 709: la indicación de `review-take` sin `--line`. Es otro defecto, que lleva al mismo lugar: `done` sin línea
  resuelve el runner principal.
- 689: otro caso de valores que se leen distinto de como se escribieron.

## Cierre

- **Fix 1, en el parser y cerrado por defecto:** se hizo. En `engine/cli/args.js`, una bandera de `VALUED_FLAGS` sin
  siguiente, con siguiente vacío o con uno que empieza con `--` queda en `missing()`, y la que sigue cuenta como
  bandera y no como valor. `ops.js` falla con «`<comando>`: `<bandera>` necesita un valor.», exit 2, después de los
  rechazos propios de `--runner-id` y `--runner-root`, que explican mejor qué falta. Las que pueden ir sin valor se
  declaran en `OPTIONAL_VALUE`, con su razón: hoy sólo `--record`.
- **La prueba que recorre `VALUED_FLAGS`:** se hizo, en `test/instance/ops.test.js`: cada bandera, al final, vacía y
  seguida de `--json`, falta salvo las declaradas, y cada declarada es una bandera con valor.
- **`governed` sin tocar `governed.js`:** se hizo así, y ahora se corrió: `--service --json …` y `… --json --service`
  dan «governed: --service necesita un valor.», exit 2, sin salida.
- **Fix 2, `copy` se niega por su cuenta:** se hizo, en `engine/cli/copy.js`, con su prueba sin el CLI delante (un
  proceso que llama a `copy` con el resultado de `parse`).
- **Tradeoff, un valor que empieza con `--`:** se decidió aceptar que falle, como el caso proponía; la entrada del
  CHANGELOG lo dice. `--reason=--algo` sigue sin aceptarse y no se toca acá.
- **Tradeoff, `--record` seguido de otra bandera:** se decidió que una bandera opcional no se come la siguiente si
  empieza con `--`. `evaluate <cargo> --record --json` daba «fecha inválida: --json» y ahora da la ruta de hoy. Los dos
  recorridos que la dictan la ponen al final y siguen dando la ruta de hoy (corrido abajo).
- **Tradeoff, quién depende del parser:** se recorrió. Las pruebas de `parse()` de `test/instance/ops.test.js` siguen
  verdes sin cambios; las de `test/tools/copy.test.js` también, y suman los casos nuevos; `agent-eval.js` y
  `flow-eval.js` dictan `--record` al final. Además se buscaron los lugares del motor y de los recorridos que dictan
  una bandera con valor desde una variable: los que podrían llegar vacíos (`--rules`, `--closed`, `--service`,
  `--line`, `--branch`, `--period`) ya la omiten cuando no hay valor.
- **Tradeoff, lo que caía en un valor por defecto inocuo pasa a fallar:** se aceptó. `copy --max-mb` y
  `check --closed` sin valor ahora dan exit 2.

Lo que el enunciado no preveía: nada más que lo de `--record --json`, que el caso nombraba como decisión.

Probado:

- **Línea de base**, con el motor anterior (una copia de `f4bfb0cb` hecha con `ops copy`) sobre un repositorio con un
  archivo stageado y otro sin trackear: `copy . --commit` y `copy . --commit ""` salían con 0 y copiaban el árbol vivo
  (`a.txt ops staged.txt wip.txt`); `copy . --commit --max-mb 50` daba «--max-mb no nombra un commit»;
  `governed ops/planning --service --json .env.production` salía con 0, en texto, con la lectura
  `<raíz>/--json/.env.production`; `… --json --service` daba el JSON sin servicio; `context --line`,
  `check --closed` y `copy --max-mb` salían con 0; `evidence --task` daba «DONE no tiene ninguna entrada»; y
  `evaluate accounting-specialist --record --json`, «fecha inválida: --json».
- **Después**, el mismo guion con el árbol final: todos esos dan «`<comando>`: `<bandera>` necesita un valor.», exit 2, y
  no queda ninguna copia; `copy . --commit HEAD` sigue copiando sólo `a.txt`; `evaluate … --record` y
  `--record --json` dan `…/results/2026-12-11.md`, y `--record 2026-01-02`, `…/2026-01-02.md`.
- **En el banco instalado** (`/var/tmp/cauce-build-703/app`, por `ops/tools/ops.js`, que resuelve el motor por
  `node_modules`), con el enlace en la copia vieja y en la nueva: `copy . --commit` y `--commit "$SIN_DEFINIR"` pasaban
  de copiar el árbol vivo con exit 0 a exit 2; `governed … --service --json`, `context --line` y `check --closed`, de
  exit 0 o 1 a exit 2 con el nombre de la bandera.
- **Rojo y mutaciones:** las pruebas nuevas, puestas en la copia del motor anterior, dan dos en rojo, y verdes con el
  nuevo. Las cinco mutaciones se volvieron a correr sobre el código final, en una copia verde (16 de 16), restauradas
  con respaldo y `cmp`, con la salida en `mut-710-1.txt` a `mut-710-5.txt` del scratchpad, todas en rojo: que la
  bandera siguiente vuelva a ser valor (2 rojas); que `ops.js` no mire `missing()` (2); que `copy` pierda su guarda
  (1); dejar `OPTIONAL_VALUE` vacío (1); y contar un `''` dado como valor (2). Al escribir la cuarta se vio que habría sobrevivido,
  porque la prueba calculaba lo esperado desde la misma lista, y antes de correrla se le sumó que `--record` a secas
  no falte.
- **`npm run ci`**: con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`: exit 0, cobertura por archivo con los 202
  en su piso. La primera corrida falló en dos pruebas ajenas al arreglo: `language.test.js`, roja ya en `f4bfb0cb` porque
  la prosa de los casos 707 y 712 usa `rel` y `missed`, que se declararon en `test/support/english-words.txt`; y
  `comments.test.js`, por un comentario de prueba de este caso copiado en otra, que se reescribió.

**Sin probar:** `--line` en `claim`, `release`, `worktree`, `review-take` y `done`, `learn --period`, `review --branch` y
`recurring --promote` no se corrieron uno por uno: los frena el parser antes de llegar al comando, igual que a
`context --line`, y la prueba recorre las 32 banderas.

### Lista de cierre

1. hecho: el guion de la reproducción con el motor anterior, guardado fuera del árbol, con las salidas de arriba.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: dos pruebas rojas con el motor anterior y verdes con el nuevo.
4. hecho: cinco mutaciones, vueltas a correr sobre el código final en una copia verde, todas en rojo
   (`mut-710-N.txt`); la que habría sobrevivido sumó antes su aserción.
5. hecho: quita la lectura de un vacío como ausente: aserciones de ausencia (no queda copia, no hay salida de
   `governed`) vistas en rojo con el motor anterior, y las salidas de antes y después lado a lado.
6. hecho: el CLI de una instancia instalada, con el motor viejo y el nuevo, sin dobles.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código, y «Sin probar» lo que no.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: las pruebas de `parse()`, las de `copy`, los dos recorridos de `--record` y los dictados desde una variable.
11. hecho: revisión independiente sin nada que impida entregar; sus tres ajustes de comentarios se aplicaron.
12. hecho: los comentarios de `OPTIONAL_VALUE`, de la bandera siguiente, de `missing()`, del orden en `ops.js` y de la
    guarda de `copy`, uno por uno; los de las pruebas repetían esas razones y quedaron en el número del caso.
13. hecho: `npm run ci` exit 0 con todo stageado y sin configuración global de git (la segunda corrida; la primera, ver «Probado»).
14. hecho: este cierre recorre los dos puntos del fix y los cuatro tradeoffs.
15. hecho: lo corrido, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
