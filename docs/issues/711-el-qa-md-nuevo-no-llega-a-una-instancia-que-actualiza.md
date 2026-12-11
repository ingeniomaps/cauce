---
caso: 711
titulo: el QA.md nuevo no llega a una instancia que actualiza, aunque el CHANGELOG dice que baja con upgrade
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 711 — El `QA.md` nuevo no llega a una instancia que actualiza

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: lo sufre toda instancia creada antes de 0.125.0 que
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
