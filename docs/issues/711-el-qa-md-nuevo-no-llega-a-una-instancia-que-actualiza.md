---
caso: 711
titulo: el QA.md nuevo no llega a una instancia que actualiza, aunque el CHANGELOG dice que baja con upgrade
estado: resuelto
prioridad: media
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 711 — El `QA.md` nuevo no llega a una instancia que actualiza

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: lo sufre toda instancia creada antes de 0.125.0 que
actualiza por el camino del README. Se queda sin lo de seis casos y nada se lo dice. Encima, `autobuild` le pide
aplicar un paso que su `QA.md` no tiene. No pierde trabajo ni frena nada, por eso no es alta.

## Resumen

El CHANGELOG 0.125.0 anuncia cambios en `planning/QA.md`:

- el tipo de evidencia por criterio (683);
- la evidencia entera (669);
- la mención de `ops mask` en el paso 6 (672);
- las filas `llamada` y `prueba` (679);
- el paso 2 con una sola lista de entradas (688). Esta entrada dice: «Baja a cada instancia con `upgrade`»;
- la oración nueva del paso 2, «fabricarla —firmar un token, sembrar un usuario con más permisos— prueba un camino que
  ningún usuario tiene…» (662). Esa entrada dice: «Bajan a las instancias en su próximo `upgrade`».

No baja. `upgrade` crea `QA.md` sólo si falta, así que una instancia que ya lo tenía conserva el de su `init`. El
mismo `upgrade` imprime las notas de esos cambios y termina diciendo «planning, organization y todo lo propio
quedaron intactos».

Y hay una consecuencia más. Después de `automation install`, el pedido de QA de `autobuild` (caso 670) cita por
título siete pasos de `QA.md`, entre ellos «Elegir el tipo de evidencia por el criterio». El `QA.md` de esa instancia
no lo tiene.

## Reproducción

En un banco con el paquete publicado, fuera de `/tmp` y de `$HOME`, siguiendo «Actualizar» del README del paquete:

    npm install @ingeniomaps/cauce@0.124.0                      # en pkg124/
    git init -b main app && cd app && echo a > a.txt && git add a.txt && git commit -m inicio
    node ../pkg124/node_modules/@ingeniomaps/cauce/engine/cli/ops.js init --runner claude --install
    git add -A && git commit -m 'instancia 0.124.0'
    cd ops
    npm install --save-exact --save-dev @ingeniomaps/cauce@0.125.1
    node tools/ops.js upgrade .
    node tools/ops.js automation install . claude
    sha1sum planning/QA.md node_modules/@ingeniomaps/cauce/template/planning/QA.md
    grep -c 'Elegir el tipo de evidencia por el criterio' planning/QA.md ../.claude/workflows/autobuild.js

## Síntoma

    $ sha1sum planning/QA.md                       # recién creada con 0.124.0
    ba3c95236db6aefb94aa8d9e6d52abdcfe063d5c  planning/QA.md
    $ node tools/ops.js upgrade .
    ✓ Cauce 0.124.0 → 0.125.1
      …
      - **`QA.md`: el tipo de evidencia lo elige el criterio, y se escribe antes de generarla** (caso 683). …
      - **`QA.md`: la evidencia se guarda entera, con el comando que la regenera** (caso 669). …
      - **La tabla de tipos de evidencia de `planning/QA.md` cubre una biblioteca** (caso 679). …
      - **El paso 2 de `planning/QA.md` nombra las entradas una sola vez** (caso 688). …
      …
      planning, organization y todo lo propio quedaron intactos
    exit=0
    QA.md: ba3c95236db6  molde 0.125.1: 2620ddb91804
    Elegir el tipo de evidencia por el criterio: instancia=0 molde=1
    ops mask: instancia=0 molde=1
    llamada: instancia=0 molde=1
    PROTOCOL.md igual al molde
    OPERATING.md igual al molde
    $ upgrade . --force
    exit=0 QA.md: ba3c95236db6
    $ check planning | grep -ic QA.md
    0
    $ automation install . claude                 # exit 0
    $ grep -c 'Elegir el tipo de evidencia por el criterio' ../.claude/workflows/autobuild.js planning/QA.md
    1
    0

La entrada del 662 nombra cinco textos: cuatro reglas y `QA.md`. Medido en otro banco, con el mismo camino
(`init` con 0.124.0, commit, `upgrade` a 0.125.1). Junto a ellas, las frases de R10, R15 y R16 de 0.125.0 (casos 562 y 563,
y la clave `tasks`). `1` es que llegó:

    $ node tools/ops.js upgrade .
    ✓ Cauce 0.124.0 → 0.125.1
      39 ruta(s) del sistema y 1 del runtime actualizadas
      planning, organization y todo lo propio quedaron intactos
    1  planning/rules/system/conduct.md: R14 (662)
    1  planning/rules/system/proof.md: R29 (662)
    1  planning/rules/system/conduct.md: R24 (662)
    1  planning/rules/system/code-shape.md: R18 (662)
    0  planning/QA.md: QA.md (662)
    1  planning/rules/system/conduct.md: R15 (562)
    1  planning/rules/system/runs.md: R16 (563)
    1  planning/rules/system/commits.md: R10 (563)
    1  planning/rules/system/commits.md: R10 (clave tasks)
    --- contra el molde de 0.125.1
      igual   planning/rules/system/{conduct,proof,code-shape,commits,runs,process}.md
      igual   AGENTS.md
      DISTINTO planning/QA.md          (sha1 ba3c95236db6, el de 0.124.0)

`git status` después del `upgrade` muestra modificados los cinco archivos de `rules/system/` que cambiaron y no
`QA.md`. De lo que la entrada del 662 y las reglas de 0.125.0 prometen bajar, lo único que no llega es `QA.md`. Las
reglas bajan porque `planning/rules` está en `SYSTEM_COLLECTIONS` (`ownership.js:64-69`), que le da al toolkit
`<dir>/system/`. El `AGENTS.md` del molde, que también nombra R10, está en `SYSTEM_FILES` (`:57`).

Control, con `QA.md` movido fuera:

    $ node tools/ops.js upgrade .
    + planning/QA.md: lo agrega esta versión, completalo
    QA.md: 2620ddb91804 ops mask=1

## Causa raíz

- `engine/core/ownership.js:295`: `'planning/QA.md': 'upgrade'` en `TEMPLATE_OWN`. Según `addedPaths()` (`:309`) y
  su comentario (`:307-308`), eso quiere decir «lo que `upgrade` crea si falta». `engine/cli/instance.js:267-269` hace
  `if (fs.existsSync(target)) continue`. No está en `SYSTEM_FILES` (`ownership.js:16`), que es lo que se reemplaza.
- **Es así por diseño.** El 237 lo creó como archivo del proyecto. Su cierre dice que `'upgrade'` se eligió para que
  llegue a las instancias que no lo tienen, y que «el `QA.md` propio de» las instancias que ya tenían uno «no se pisa».
  El comentario de `ownership.js:294` sólo dice por qué llega a la instancia que actualiza («corre la misma fase»), y
  el de `engine/cli/instance.js:261-264` lo dice entero: lo del proyecto «se crea si falta y nunca se pisa».
- Lo que falló es la lectura de los casos siguientes, que tomaron «es de `upgrade`» por «se reemplaza»:
  - 683: `:52`, `:62` y `:87`;
  - 669: `:46` y `:71`;
  - 679: `:50`, `:63` y `:89`;
  - 688: `:35`;
  - 662: Tradeoffs, `:56` («Bajan a todas las instancias en su próximo `upgrade`»). Su «Sin probar» (`:103-104`) dejó
    escrito que no se corrió «un `upgrade` real de una instancia con estos archivos», y la lista de cierre (`:113`) que
    «lo dice `ownership.js` y no se ejerció». Para las reglas era cierto; para `QA.md`, no.

  De ahí salieron las líneas del CHANGELOG (`CHANGELOG.md:483` para el 688, `:311` para el 662). Y el 237 lo había dejado dicho: «La regla de creación
  sin pisar se leyó en el fuente y no se corrió». Nadie lo corrió hasta esta prueba.
- `automatization/workflows/autobuild.js:933-937`: el comentario dice que el `QA.md` distinto es el de «una instancia
  sin `upgrade`». Es al revés: es también el de una instancia que actualizó. `QA_GUIDE` dice «si existe» del archivo,
  no de cada paso.

**Lo que hace barato arreglarlo**: todas las instancias recibieron el mismo `QA.md` desde 0.100.0 hasta 0.124.x, sin
marcadores (`grep -c '{{'` da 0). El de `git show c8927438:template/planning/QA.md` tiene sha1 `ba3c9523…`, igual al
de la instancia del banco. En `git log`, `template/planning/QA.md` no cambió entre `c8927438` (v0.100.0) y
`0da4403a` (v0.125.0). Que una instancia tenga esos bytes quiere decir que nadie lo editó.

## Decisión

Decidido el 2026-12-11 por el dueño del producto: la salida C. `upgrade` reemplaza `planning/QA.md` sólo si su contenido es uno que Cauce ya entregó, y avisa si difiere; nunca pisa lo que el proyecto editó.

Lo que se planteaba:

**¿Qué hace `upgrade` con un `QA.md` que ya existe?** Cambia lo que baja a cada instancia, así que se pregunta.

- **A. Pasarlo a `SYSTEM_FILES`.** Se reemplaza en cada `upgrade`. En el primero lo pisa aunque el proyecto lo haya
  editado, porque el manifiesto no lo tiene anotado y `editedPaths` (`manifest.js:160-167`) no cuenta como editado lo
  que no está anotado. Contradice lo que decidió el 237. Y lo que un proyecto quisiera agregar a QA no tendría dónde ir.
- **B. Dejarlo del proyecto y decirlo.** Se corrigen el CHANGELOG (con una entrada en la versión que sale), los casos
  y el comentario de `autobuild`. `upgrade`, o `check`, avisa cuando el `QA.md` de la instancia difiere del molde, y
  nombra con qué comparar. Es lo que eligió el 128 para el `.gitignore`: avisar, sin escribir en un archivo del proyecto.
  Cada cambio a `QA.md` queda a cargo de cada instancia, a mano. Van seis commits sobre el molde desde el 2026-10-02.
- **C (recomendada). Reemplazarlo sólo si está intacto, y avisar si no.** Si el sha del `QA.md` de la instancia es el
  de un `QA.md` que Cauce ya entregó, se reemplaza por el nuevo: no tiene nada del proyecto. Hoy hay uno solo anterior
  al actual, `ba3c9523…`: el de 0.125.0 y el de 0.125.1 son el mismo (`git diff v0.125.0 HEAD --
  template/planning/QA.md` sale vacío). Si difiere, se deja y se avisa como en B. Desde ahí se anota en el manifiesto, así que la próxima vez
  basta el mecanismo de siempre.

  Cierra el hueco para la instancia que nunca tocó el archivo sin perder nada de la que sí. Lo que se paga es lo que
  el 128 decidió no hacer: `upgrade` pasa a escribir en un archivo de `TEMPLATE_OWN`. Acá no lo hace sobre contenido
  del proyecto, y eso es lo que separa este caso de aquél.

En las tres hay que corregir lo que afirma lo contrario: las entradas del CHANGELOG del 688 y del 662 (en la del 662,
la frase vale para las cuatro reglas y no para `QA.md`), el comentario de `autobuild.js:935` y
la frase final de `upgrade` cuando hay un aviso pendiente. Los cierres de 683, 669, 679 y 688 no se reescriben: este
caso los nombra.

## Fix propuesto

Con C:

1. En `ownership.js`, la lista de sha de los `QA.md` entregados. Hoy uno, `ba3c9523…`. Una prueba la recalcula desde
   `git log` del molde, así que un cambio a `template/planning/QA.md` falla hasta agregar el sha anterior.
2. En `upgrade` (`instance.js`, junto al bucle de `addedPaths`): si el archivo existe y su sha está en esa lista, se
   reemplaza y se anota en el manifiesto. Si no está, se avisa con la ruta del molde para comparar.
3. El aviso dice qué cambió, no sólo que difiere.
4. Corregir el comentario de `autobuild.js:933-937`, y las entradas del 688 y del 662 en el CHANGELOG, con una línea en la
   versión que sale.

Que esto valga también para los demás archivos `'upgrade'` de `TEMPLATE_OWN` se mira en el mismo caso. El molde de
varios cambió después de entrar:

| Archivo | Commits | Último |
|---|---|---|
| `.gitattributes` | 4 | 2026-10-09 |
| `organization/workspace.md` | 5 | 2026-10-22 |
| `planning/backlog/README.md` | 4 | 2026-10-19 |
| `planning/RECURRING.md` | 6 | 2026-12-06 |

Que alguno sea texto de Cauce sin una línea del proyecto, como `backlog/README.md`, no está mirado. Si lo es, tiene el
mismo hueco.

## Tradeoffs

- C reemplaza un archivo de `TEMPLATE_OWN`, cosa que `upgrade` nunca hizo. Si la lista de sha incluyera uno que un
  proyecto escribió, lo pisaría. Por eso la lista sale de `git log` del molde y no de memoria.
- Una instancia que copió el `QA.md` del molde y le cambió un solo carácter queda del lado del aviso. Es la dirección
  segura.
- B y C dejan el `QA.md` editado de cada instancia como está. El pedido de `autobuild` le sigue nombrando pasos que
  puede no tener, y eso se decide aparte: que el pedido diga que un paso ausente no aplica, o que lo cite igual.

## Contexto de descubrimiento

Prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11), área de comandos: se comprobó la promesa «baja a
cada instancia con `upgrade`» sobre una instancia creada con 0.124.0. Reproducido de nuevo para este caso en un banco
propio, con el mismo camino. Lo del 662 lo midió el grupo de instancia de la misma prueba, y se volvió a medir en un banco
propio (`/var/tmp/cauce-case-711`), junto con las frases de R10, R15 y R16.

## Relacionados

- 237: el `QA.md` del molde, del proyecto por diseño. Lo decidido ahí es lo que este caso pregunta si se cambia.
- 683, 669, 672, 679, 688 y 662: los cambios que no bajan. Del 662 bajan las cuatro reglas y no la oración de `QA.md`. 670: el pedido de `autobuild` que cita los pasos.
- 128: la misma familia (el `.gitignore` que una versión no puede tocar). Ahí se decidió avisar y no escribir.
- 725: los demás archivos que `upgrade` crea si faltan y no renueva; `planning/backlog/README.md` ya quedó viejo.

## Cierre

- **Decisión C:** se hizo. `upgrade` reemplaza `planning/QA.md` si es exactamente uno que Cauce publicó, o el que su
  manifiesto anotó; si difiere, lo conserva y avisa en cada corrida. Lo editado no se pisa, tampoco con `--force`.
- **Fix 1, la lista de huellas y la prueba que la recalcula:** se hizo distinto, con la razón. Antes de escribir una
  lista se buscó si `upgrade` ya tenía un mecanismo así, y lo tiene: `.cauce/manifest.json` anota la huella de lo que
  Cauce entregó (`manifest.js` → `recordPaths`, `editedPaths`), y es lo que separa una edición de una entrega en
  `SYSTEM_FILES`. Se reusa: `init` (`instance.js` → `scaffold`) y `upgrade` anotan ahora `QA.md`, así que desde
  0.126.0 decide el manifiesto. La lista hace falta sólo para la instancia anterior, que no lo tiene anotado:
  `RENEWABLE` en `ownership.js`, por ruta, con huellas en el formato del manifiesto (sha256 truncado a 16, no el sha1
  de git que nombraba el caso). Las versiones publicadas son las de los tags: los 40 de `v0.100.0` a `v0.124.0` traen el
  mismo `QA.md` (blob `83218cfa`, huella `93137fa53d836dbe`) y `v0.125.0` y `v0.125.1` el actual. La lista tiene sólo la
  primera, porque la actual se reconoce por igual al molde. La prueba sale de los tags y no de `git log`: los commits
  intermedios entre `v0.124.0` y `v0.125.0` nunca se publicaron. Exige las dos inclusiones: ninguna huella publicada
  falta, salvo la del molde actual, y ninguna listada deja de ser publicada. Si falta un tag en el clon, falla en vez de
  pasar vacía. Necesita un `.git` con los tags: en una copia de `ops copy`, que no lleva `.git`, hay que hacer
  `git init` y traerlos, como hace `hotfix-return.test.js`. El CI clona con `fetch-depth: 0`, que trae los tags. Está documentado en el README de `actions/checkout` en
  `v7.0.1`, la versión fijada: «Set `fetch-depth: 0` to fetch all history for all branches and tags». No se corrió en
  el CI: es documentado, no verificado, y se verá en la corrida del PR.
- **Fix 2, reemplazar y anotar, o avisar:** se hizo. La decisión vive en `plannedAdditions` (`instance.js`), que no
  escribe; `upgrade` la aplica y `upgrade --check` la informa. Lo que difiere se queda
  con la huella que tenía, igual que un archivo conservado. Si anotara la del disco, la corrida siguiente lo pisaría.
- **Fix 3, el aviso dice qué cambió:** se hizo. Nombra el `QA.md` del paquete para compararlo y lista el título y el
  caso de cada entrada del CHANGELOG, entre las dos versiones, que nombra `planning/QA.md` o `` `QA.md` ``. Ahí entra
  también la del 670, que habla del pedido de `autobuild` y no del archivo, y por eso el encabezado dice «las notas que
  lo nombran» y no «lo que le cambia».
- **Fix 4, el comentario de `autobuild.js` y las dos entradas del CHANGELOG:** se hizo. El comentario de `QA_STEPS`
  dice ahora que el `QA.md` distinto es el editado, que se conserva al actualizar. La entrada del 662 dice que las cuatro reglas
  bajan y que `QA.md` baja desde 0.126.0 y sólo si no se editó; la del 688, lo mismo. Hay una entrada nueva en
  `[0.126.0]` → «Corregido». La frase final de `upgrade` también cambió: con un renovado dice «…intactos, salvo
  planning/QA.md, que no tenía nada tuyo», y con uno conservado «…intactos; planning/QA.md no recibió lo nuevo
  (arriba)». Los cierres de 683, 669, 679 y 688 no se reescribieron, como decía el caso.
- **Los otros archivos `'upgrade'` de `TEMPLATE_OWN`:** se miró. Para cada uno se contaron las versiones distintas
  publicadas en los tags y se leyó el molde:
  - `planning/backlog/README.md`: tres versiones (`v0.100.0`, `v0.108.0`, `v0.111.0`) y sólo texto de Cauce. Tiene el
    mismo hueco: una instancia de 0.100.0 sigue con la primera.
  - `.gitattributes`: dos versiones (`v0.70.0`, `v0.106.0`). Es texto de Cauce, pero un proyecto le suma líneas suyas.
  - `planning/inbox/README.md` y `planning/LESSONS.md`: una sola versión, así que todavía no hay hueco.
  - `organization/workspace.md` y `planning/RECURRING.md`: son para que el proyecto los complete, y `RECURRING.md`
    lleva un marcador con la fecha.

  Sumar cualquiera de ellos cambia lo que baja a las instancias, así que salió como caso propio: el **725**, con
  estos datos por tag, la reproducción del `backlog/README.md` viejo (instancia de 0.110.0 actualizada a 0.125.1) y la
  salida propuesta, sumarlos a `RENEWABLE`.
- **Tradeoff 1, la lista no puede incluir algo que escribió un proyecto:** se cumple. Sale de los tags, y la prueba
  falla con una huella que no sea de una versión publicada (mutación K11).
- **Tradeoff 2, una copia con un carácter cambiado queda del lado del aviso:** se cumple. La variante «editado» del
  banco agrega un párrafo, y la prueba 2 del archivo nuevo hace lo mismo.
- **Tradeoff 3, el pedido de `autobuild` nombra pasos que un `QA.md` editado puede no tener:** se decidió que no se
  cambia (decisión del dueño del producto, 2026-12-11). Un `QA.md` editado es elección del proyecto, y el aviso de
  `upgrade` ya le nombra las notas que no recibió. El dato medido: con el `QA.md` editado, `autobuild.js` cita el paso
  y el archivo no lo tiene (1 / 0 en el banco), y el aviso lista la nota del 683, que es la que lo trae.
- **Resumen, «planning, organization y todo lo propio quedaron intactos» después de las notas:** se hizo. Es la
  frase final de arriba.

Lo que el enunciado no preveía:

- `upgrade --check` no anticipaba ni el reemplazo ni el aviso. Como ya nombra lo que `upgrade` conservaría —lo
  editado localmente, lo que choca con uno propio—, se hizo que también nombre esto: «se renovaría planning/QA.md…» y
  «planning/QA.md: tiene cambios tuyos y no recibiría lo nuevo», sin escribir y sin cambiar el código de salida. Prueba
  7, roja antes del cambio (`base-711.txt`) y verde después, y mutaciones K12 y K13.
- **CRLF** (lo encontró la revisión): con `core.autocrlf`, un `QA.md` sin tocar trae otros bytes y se informaba en
  cada corrida como «tiene cambios tuyos», que es falso. Ahora la comparación contra el molde y contra las versiones
  publicadas se hace con CRLF pasado a LF. La huella que se anota en el manifiesto sigue siendo la de los bytes del
  disco, y contra ella se acepta tanto el disco como el texto sin CRLF, para que una huella anotada con otros fines de
  línea no dé «conservado». Pruebas 8 y 9, rojas antes de su cambio (`base-711.txt`) y verdes después, y mutaciones
  K15 y K17. El README lo dice: «salvo los fines de línea».
- **Huella anotada en CRLF con el disco en LF** (opinable de la tercera revisión, sin arreglo): si el manifiesto
  anotó los bytes con CRLF y el disco tiene la misma entrega en LF, no coincide ninguna de las dos comparaciones y el
  archivo se conserva con aviso. Es el lado seguro, y sólo pasa con una versión que no está en `RENEWABLE`: las
  publicadas se reconocen igual por la lista.
- `check` no avisa de un `QA.md` que difiere: se decidió que no (dueño del producto, 2026-12-11). Editarlo es
  legítimo, y `upgrade` ya avisa.
- `init --force`, cuando conserva un `QA.md` propio, lo anota con la huella del molde. Así lo ve como editado, igual
  que a los archivos del sistema que conserva (prueba 5).
- Un `npm pack` de esta rama sale como 0.125.1, que es la versión de `package.json`.

Probado:

- **Línea de base** (`base-711.txt` del scratchpad), con tres fuentes:
  - la prueba 7, de `--check`, y las 8 y 9, de CRLF, rojas sobre el árbol antes de tocar ese código;
  - las seis primeras pruebas de `test/instance/upgrade-renew.test.js`, corridas sobre una copia de `HEAD` 19a1df39 hecha con
    `ops copy --commit HEAD`, con los tags traídos aparte: las seis en rojo;
  - el banco real con el motor publicado 0.125.1, sobre una instancia de 0.124.0 sin editar: el `QA.md` sigue en
    `ba3c95236db6`, sin «Elegir el tipo de evidencia por el criterio», sin anotar en el manifiesto, y la salida dice
    «todo lo propio quedaron intactos».
- **Después**, en el árbol: las nueve en verde, y `test/instance/` y `test/repo/` enteros en verde.
- **Banco real** (`/var/tmp/cauce-build-711/real`), repetido después del último cambio al código, a las 16:41
  (`real-711-final.txt`). Cada variante sale de una instancia creada con el paquete publicado 0.124.0
  (`init --runner claude --install`, con su commit) y se actualiza por el camino del README: `npm install --save-exact`
  de un `npm pack` de este árbol y `node tools/ops.js upgrade .`.
  - **sin editar:** `↻ planning/QA.md…`, y el archivo queda en `2620ddb91804`, igual al molde. El manifiesto anota
    `20650e9e8d99511a`. Después de `automation install`, el paso está en `autobuild.js` y en `QA.md` (1 / 1). La segunda
    corrida no lo nombra.
  - **sin editar con CRLF:** el mismo `QA.md` de 0.124.0 pasado a CRLF. `--check` dice «se renovaría» y `upgrade` lo
    reemplaza (`↻`), igual que sin CRLF.
  - **editado:** `= conservado planning/QA.md: tiene cambios tuyos…`, con la ruta
    `node_modules/@ingeniomaps/cauce/template/planning/QA.md` y siete notas (662, 683, 669, 672, 679, 688 y 670). El
    archivo queda con «Paso propio» y sin anotar en el manifiesto, y la segunda corrida repite el aviso.
  - **ausente:** `+ planning/QA.md: lo agrega esta versión`, anotado en el manifiesto.
  - **`upgrade . --check`**, antes de cada `upgrade`: «se renovaría planning/QA.md…» en «sin editar» y «planning/QA.md:
    tiene cambios tuyos y no recibiría lo nuevo» en «editado», con el archivo igual después. En «ausente» no dice
    nada, igual que con cualquier archivo que `upgrade` crearía: `--check` no informa lo que se crea.
  - **control con el 0.125.1 publicado:** el `QA.md` se queda en `ba3c95236db6`. Es la salida de antes al lado de las
    de después.
- **Mutaciones**, diecisiete, corridas sobre el código final en una copia verde (9 de 9), cada una restaurada con respaldo y
  confirmada con `diff` contra el árbol. La salida está en `mut-711-1.txt` a `mut-711-17.txt` del scratchpad, y todas
  quedaron en rojo:
  - K1, volver a «si existe, se saltea», que es lo de antes y por eso la aserción de ausencia de la quita: 7 rojas.
  - K2, reemplazar siempre: 4.
  - K3, ignorar lo anotado en el manifiesto: 2.
  - K4, anotar también lo que difiere: 2.
  - K5, que `init` no anote `QA.md`: 1.
  - K6, vaciar la lista: 4.
  - K7, la frase final vieja con el `QA.md` renovado, que es la otra aserción de ausencia: 1.
  - K8, el aviso sin notas: 1.
  - K9, la frase final sin mención del conservado: 1.
  - K10, no informar el reemplazo: 2.
  - K11, una huella que no es de ninguna versión publicada: 1.
  - K12 y K13, que `--check` no nombre el renovado o el conservado: 1 cada una.
  - K14, que `upgrade` escriba también lo que difiere: 3.
  - K15, comparar sin pasar CRLF a LF: 2.
  - K16, que el `QA.md` de `v0.124.0` llegue vacío a la prueba (un clon sin el tag): 4. Antes, la prueba del editado
    pasaba igual con el texto vacío.
  - K17, comparar la huella anotada sólo con los bytes del disco: 1.
- **`npm run ci`**: ver la lista de cierre, punto 13.

**Sin probar:** tres caminos, en el banco.
- Una instancia embebida: el banco es sidecar, aunque el camino de `QA.md` es el mismo en las dos.
- Un salto desde una versión anterior a 0.100.0, que no tenía `QA.md` y cae en «ausente».
- El aviso sobre un `QA.md` cuyo manifiesto anota una huella vieja y que además se editó. Lo cubre la prueba 3, pero
  no el banco.

### Lista de cierre

1. hecho: `base-711.txt` del scratchpad, con las seis pruebas rojas contra la copia de `HEAD`, la de `--check` roja
   y las de CRLF rojas antes de su cambio, y el control real con 0.125.1.
2. hecho: rama `fix/0.125-e2e-cases`, sin commit.
3. hecho: nueve pruebas rojas antes (seis con `HEAD`, las de `--check` y CRLF antes de su cambio) y verdes con el árbol
   nuevo.
4. hecho: diecisiete mutaciones sobre el código final en una copia verde, todas en rojo y restauradas con `diff`.
5. hecho: quita «si existe, se saltea» y la frase final sin salvedad. Las aserciones de ausencia (K1 y K7) se vieron en
   rojo devolviendo lo quitado, y el banco trae la salida de antes y la de después lado a lado.
6. hecho: banco instalado con el paquete publicado 0.124.0 y un `npm pack` de este árbol, sin dobles. Se midió que el
   `QA.md` viejo se fue, no sólo que el nuevo llegó.
7. no aplica: no depende de un modelo ni de un sistema externo. npm sólo se usó para instalar.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código, y «Sin probar» dice lo que no.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: se buscó quién lee el manifiesto: `hooks/runtime.js` sólo protege `automatization/hooks/`,
    `session-load.js` y `shared-record.js` filtran por `SYSTEM_FILES`, y `localChanges` y `check` no miran claves de
    `TEMPLATE_OWN`. Tampoco leen la clave nueva `destroy`, `contract`, `roles`, `machine-bound`,
    `automation/index`, `hooks.js` ni `fork`. Además se revisaron:
    - quién llama a `reportUpgrade`: `upgrade-report.test.js` no pasa los campos nuevos, que valen `[]` por defecto;
    - las pruebas de la frase «intactos», que siguen en verde;
    - el comentario de `instance.js` que decía «nunca se pisa», corregido;
    - el README, que ahora lo dice;
    - las entradas del CHANGELOG del 662 y del 688, corregidas.
11. hecho: tres pasadas de revisión independiente; la primera, nada que impida entregar y cuatro opinables aplicados
    (CRLF, R11, OLD vacío, tags); la segunda, nada que impida entregar y dos opinables aplicados (huella del manifiesto
    sin CRLF, README); la tercera, nada que impida entregar; dejó un opinable sin arreglo: una huella anotada en CRLF
    con el disco en LF se conserva y avisa, lado seguro, sólo con una versión fuera de RENEWABLE.
12. hecho: se pasaron uno por uno los comentarios de `RENEWABLE`, de `plannedAdditions`, del CRLF, de la prueba de `--check`, de la huella que se
    conserva (que remite a `delivered` en vez de repetir la razón), de `notesNaming`, de `QA_STEPS` y del archivo de
    pruebas. La razón de que las huellas salgan de los tags quedaba en `RENEWABLE` y en la prueba; ahora está sólo en
    `RENEWABLE`.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después de la última
    edición.
14. hecho: el cierre recorre la decisión, los cuatro puntos del fix, los otros archivos `'upgrade'` (salen en el
    725), los tres tradeoffs (el tercero, decidido que no, con su razón) y el resumen.
15. hecho: lo corrido, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
