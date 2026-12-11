---
caso: 717
titulo: el CHANGELOG de 0.125.0 da un peso de reglas, un alcance de check y una promesa de superficie crítica que no son los medidos
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 717 — El CHANGELOG de 0.125.0 da números y alcances que no son los medidos

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: es documentación, y el motor hace lo que el caso de cada
entrada decidió. Lo lee quien actualiza para decidir. El peso de las reglas es el dato con el que una empresa mide
cuánto le cuesta cada agente (caso 141), y por eso entra.

## Resumen

Cuatro frases de la sección 0.125.0 del CHANGELOG no coinciden con lo que se mide en el paquete publicado:

| # | Entrada | Dice | Medido en 0.125.1 |
|---|---|---|---|
| 1 | 562 y 563 (`CHANGELOG.md:116-120`) | «El bloque de reglas pasa a pesar 48,0 KB por agente» | 49,8 KB |
| 2 | La clave `tasks` (`CHANGELOG.md:166-167`) | «el bloque de reglas pasa de 48,1 a 48,4 KB por agente» | de 46,5 (0.124.0) a 49,8 KB |
| 3 | 638 (`CHANGELOG.md:93-97`) | «… `HUMAN_ACTIONS.md` y las acciones resueltas se quedan en ops. `check` las cuenta en su aviso mientras queden» | `check` no cuenta nada de eso: cuenta lo que `migrate` llevaría |
| 4 | 653 (`CHANGELOG.md:302-303`) | «Sobre una superficie crítica corrige igual» | Corrige sólo si la revisión es `con-condiciones` y el hallazgo no es una decisión |

Las dos primeras no son errores de cuenta. Cada entrada midió el peso el día que se escribió, y después entraron tres
cambios más a las reglas que cargan los agentes. Ninguna entrada de 0.125.x da el número final.

## Reproducción

Banco con el paquete publicado, siguiendo el README (`B=/var/tmp/cauce-case-717`):

    git init -b main $B/app && cd $B/app && echo a > a.txt && git add a.txt && git commit -m inicio
    node <paquete 0.125.1>/engine/cli/ops.js init --runner claude --no-install
    cd ops && npm install
    node tools/ops.js automation install . claude
    cat planning/rules/system/{process,runs,code-shape,commits,conduct}.md | wc -c

Para ver de dónde sale cada número de las entradas, el mismo conteo en cada commit que tocó esos cinco archivos:

    git log --format=%h v0.124.0..v0.125.0 -- template/planning/rules/system/{process,runs,code-shape,commits,conduct}.md
    # por commit: suma de git cat-file -s <commit>:template/planning/rules/system/<archivo>.md

La frase 3 se reprodujo en el banco del caso 715. La 4, con el arnés de `autobuild` (`test/support/autobuild-harness.js`,
sin modelo), con una superficie crítica declarada y un hallazgo `preExisting` bloqueante.

## Síntoma

**Frases 1 y 2.**

    $ node tools/ops.js automation install . claude
      claude: el bloque de reglas carga 5 archivo(s), 49.8 KB en cada agente (0.0 KB propias) (las más grandes: conduct.md, runs.md)
    $ cat planning/rules/system/{process,runs,code-shape,commits,conduct}.md | wc -c
    50970

Commit por commit (bytes, y KB como los calcula `engine/automation/rules.js:88`):

    v0.124.0  47583  46.5
    b15810a4  49158  48.0   feat(rules): routed units, reports written back, guarded steps first   ← entrada 562/563
    68bb5cb8  49234  48.1   docs(template): say what unblocks a guarded step in R10
    b0031e9c  49542  48.4   docs(rules): name the tasks key as a third push channel in R10        ← entrada de la clave tasks
    e43c3fd8  49860  48.7   fix(hooks): stop hand commits and pushes in the task tree
    0da4403a  50845  49.7   feat(rules): add five rules an instance wrote after paying for them   (662, sin número en su entrada)
    90d9bfdc  50970  49.8   fix(hooks): let the person confirm a push to the live branch
    v0.125.0  50970  49.8

**Frase 3.** En el banco del 715, después de `migrate --apply` y su commit, con una fila pendiente en `HUMAN_ACTIONS.md`
todavía en ops:

    $ ops check planning
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)

La prueba de punta a punta midió lo mismo con prosa, una viñeta sin nombre en `INBOX.md` y una acción resuelta: siguen
en ops y el aviso no cuenta ninguna. Es lo que decidió el 638 («el aviso cuenta las dos cosas y se apaga al migrar»), y
lo hace `unmigrated` (`engine/cli/validate.js:359-374`). Pero en la entrada «las» viene justo después de la lista de lo que
se queda, y gramaticalmente se refiere a eso.

**Frase 4.** Las cuatro combinaciones, sobre una superficie crítica:

    verdict=con-condiciones decision=false -> review-fix=true  result="review-failed"
    verdict=con-condiciones decision=true  -> review-fix=false result={"done":["T-1"], …}
    verdict=bloqueado       decision=false -> review-fix=false result="review-blocked"
    verdict=bloqueado       decision=true  -> review-fix=false result="review-blocked"

En la corrida real del grupo de sesiones, el revisor devolvió `bloqueado` con `decision: true` sobre una superficie
crítica, y la corrida paró en `review-blocked` sin corregir.

## Causa raíz

- Frases 1 y 2: cada una se escribió con el peso de su commit (tabla de arriba). `e43c3fd8`, `0da4403a` y `90d9bfdc`
  sumaron 1,4 KB después, y sus entradas no dan número. El mensaje del commit del 662 sí lo dice («from 48.7 to 49.7
  KB»), y no pasó a la entrada. El motor mide bien: `engine/automation/rules.js:88` y `:115`.
- Frase 3: antecedente ambiguo de «las». El aviso cuenta las entradas con nombre y las acciones de `human/` pendientes
  (`validate.js:361-362`), que es lo que `migrate` lleva.
- Frase 4: la entrada resume la línea de `automatization/workflows/autobuild.js:754` (`inherited` es falso con superficie
  crítica) y calla dos salidas que van antes. `:756` saca de `fixes` lo que es `decision`, y eso es por diseño: va a la
  fila humana. Y `:2376-2384` para en `review-blocked` con cualquier `bloqueado`. El caso 653 lo escribió en Tradeoffs
  (`docs/issues/653-review-manda-a-corregir-lo-que-ya-estaba.md:60`, «`bloqueado` sigue parando, también si todo lo que nombra ya estaba»), y la entrada no.

## Fix propuesto

Corregir las cuatro en su lugar y dejar una línea en la versión siguiente que diga que se corrigieron, como el caso 325 con
0.103.5 y como proponen el 704 y el 705.

1. 562/563: «El bloque de reglas crece 1,5 KB por agente».
2. La clave `tasks`: «el bloque de reglas crece 0,3 KB por agente». Y una línea al final de la sección: «Con todo
   0.125.0, el bloque de reglas pasa de 46,5 a 49,8 KB por agente».
3. 638: «… se quedan en ops, y `migrate` lo dice. `check` avisa mientras quede algo que `migrate` llevaría».
4. 653: «Sobre una superficie crítica corrige igual, salvo que quien revisa lo marque como decisión, que va a la fila
   humana, o bloquee la revisión, que para como siempre».

No hay mutación que declarar: no cambia código. Lo que prueba el cierre es la salida de arriba contrastada con el texto
nuevo, frase por frase.

## Tradeoffs

- Los deltas de la frase 1 y la 2 dejan de envejecer cuando entra otro cambio en la misma versión. El total de la línea
  final sí envejece, y por eso va al final y se mide al cerrar la versión.
- Quién depende: ninguna prueba lee esos números del CHANGELOG. `test/wiring/rules.test.js` mide el peso contra su propia
  ventana. `issues.test.js` mira que la entrada nombre el caso, y la corrección no cambia el número de caso.
- La frase 4 no reabre el 653. Si se quiere que una superficie crítica corrija aunque la revisión venga `bloqueado`, es
  otra decisión, y pide cambiar `:2376`.

## Contexto de descubrimiento

Prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11). El peso salió del grupo de instancia. La frase del 638,
del grupo de tareas y personas. La del 653, del grupo de sesiones, que la dejó como documentación después de contrastar el
diario de la corrida. Las cuatro se midieron de nuevo para este caso: el peso en un banco propio y por commit, la 3 en el
banco del 715, y la 4 con el arnés.

## Relacionados

- 704 y 705: otras dos entradas de 0.125.0 que prometen de más. La línea de «se corrigieron» puede ser una sola para los
  tres.
- 715: lo que `migrate` no dice de `HUMAN_ACTIONS.md`. Su arreglo es lo que hace verdadera la frase 3 corregida.
- 711: la entrada del 662 («Bajan a las instancias en su próximo `upgrade`») falla por `QA.md`. Va allá y no acá, porque
  su arreglo es de código.
- 562, 563, 638 y 653: los casos de cada entrada. 141: por qué el peso es un dato que se lee.
