---
caso: 717
titulo: el CHANGELOG de 0.125.0 da un peso de reglas, un alcance de check y una promesa de superficie crítica que no son los medidos
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 717 — El CHANGELOG de 0.125.0 da números y alcances que no son los medidos

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: es documentación, y el motor hace lo que el caso de cada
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

Contraste en HEAD 02191ad6, al cerrar. Las líneas del CHANGELOG de la tabla son las del paquete 0.125.1; en el
repositorio, con la sección 0.126.0 delante, eran 240-243, 290, 216-220 y 425-426 antes de esta corrección. Las del
motor siguen: `rules.js:88` y `:115`, `validate.js:359-374` y `:361-362`, `autobuild.js:754` y `:756`; el `if` de
`bloqueado` está en `:2377-2384`. Y `68bb5cb8` es del caso 563 (`Refs: case 563`), así que la entrada 562/563 cubre
dos commits: crece 1,6 KB (de 46,5 a 48,1), no 1,5.

## Fix propuesto

Corregir las cuatro en su lugar y dejar una línea en la versión siguiente que diga que se corrigieron, como el caso 325 con
0.103.5 y como proponen el 729 y el 705.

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

- 729 y 705: otras dos entradas de 0.125.0 que prometen de más. La línea de «se corrigieron» puede ser una sola para los
  tres.
- 715: lo que `migrate` no dice de `HUMAN_ACTIONS.md`. Su arreglo es lo que hace verdadera la frase 3 corregida.
- 711: la entrada del 662 («Bajan a las instancias en su próximo `upgrade`») falla por `QA.md`. Va allá y no acá, porque
  su arreglo es de código.
- 562, 563, 638 y 653: los casos de cada entrada. 141: por qué el peso es un dato que se lee.

## Cierre

Se corrigieron las cuatro frases en su lugar y se sumó una línea en 0.126.0, una sola para la tanda (729, 705 y 717). El
motor no cambió. Todo se volvió a medir en HEAD 02191ad6, porque 0.126.0 tocó lo que dice `migrate` (caso 715).

Recorrido del caso:

- **Frase 1, 562/563**: se hizo distinto. Dice «crece 1,6 KB por agente», no 1,5: el contraste mostró que `68bb5cb8`
  también es del 563, y la entrada de la clave `tasks` ya arrancaba en 48,1. Lleva «Hasta 0.126.0 decía «pasa a pesar
  48,0 KB», el peso a mitad de la versión».
- **Frase 2, la clave `tasks`**: se hizo: «crece 0,3 KB por agente», con lo que decía.
- **La línea del total**: se hizo distinto. «Con todo 0.125.0 pasa de 46,5 a 49,8 KB» va en la entrada 562/563, la
  primera que habla del peso, y no al final de la sección: ahí quedaba después de «Cargos» y «Recorridos», donde nadie
  que busque el peso de las reglas la lee. La línea de 0.126.0 lo repite.
- **Frase 3, 638**: se hizo distinto de la redacción propuesta, porque 0.126.0 cambió lo que `migrate` dice. Ahora: lo que
  se queda en ops lo nombra `migrate`, salvo la prosa —las filas de `HUMAN_ACTIONS.md`, recién desde 0.126.0 (caso
  715)—, y el aviso de `check` cuenta lo que `migrate` llevaría, mientras quede, y no lo que se queda.
- **Frase 4, 653**: se hizo: «Sobre una superficie crítica corrige igual, salvo que quien revisa lo marque como decisión,
  que va a una acción humana, o bloquee la revisión, que para como siempre».
- **«Tradeoffs», quién depende**: se comprobó con `grep`: ninguna prueba ni otro texto lee esos números del CHANGELOG.
  La guía de tareas (`template/planning/delivery/tasks.md`) ya decía lo correcto de `check` desde el 715. El comentario
  de `autobuild.js:753` («Sobre una superficie crítica sí corrige») encabeza `inherited`, que sólo decide lo que ya
  estaba, y las dos salidas que la entrada callaba están dichas en sus comentarios de `:745-746` y `:2374-2376`: no se
  tocó.
- **«Tradeoffs», la frase 4 no reabre el 653**: se mantiene.
- **Lo que el enunciado no preveía**:
  - Una prueba que fije los números no vale: describen dos versiones cerradas (`v0.124.0` y `v0.125.0`), que ningún
    cambio futuro mueve, y `test/wiring/rules.test.js` ya mide el peso actual contra su ventana.
  - `migrate` en 0.125.0 ya nombraba las viñetas sin nombre y las acciones resueltas (`git show
    v0.125.0:engine/cli/tasks-migrate.js`, `stays`); sólo las filas de `HUMAN_ACTIONS.md` son de 0.126.0. La entrada lo
    distingue.

**Qué se corrió y qué devolvió.**

- Frases 1 y 2 (`w717.txt`): `automation install . claude` en el banco instalado dice «el bloque de reglas carga 5
  archivo(s), 49.8 KB en cada agente», y `cat` de los cinco archivos da 50970 bytes. Por commit, con `git cat-file -s` y
  KB como `rules.js` → `KB`: v0.124.0 47583 (46,5); `b15810a4` 49158 (48,0); `68bb5cb8` 49234 (48,1); `b0031e9c` 49542
  (48,4); `e43c3fd8` 49860 (48,7); `0da4403a` 50845 (49,7); `90d9bfdc` 50970 (49,8); v0.125.0, v0.125.1 y HEAD 50970
  (49,8): 0.126.0 no tocó las reglas. 562/563 suma 1651 bytes (1,6 KB); la clave `tasks`, 308 (0,3 KB).
- Frase 3 (`f3.txt`), con el banco de tareas de las pruebas armado desde el motor de HEAD: antes de migrar, `check`
  avisa «1 entrada(s) de inbox y 1 acción(es) humana(s) pendiente(s)», no la fila de `HUMAN_ACTIONS.md`, la prosa, la
  viñeta sin nombre ni la acción resuelta. `migrate --apply` lleva dos elementos y nombra «1 viñeta(s) sin nombre», «1
  acción(es) resuelta(s)» y «1 fila(s) pendiente(s) de HUMAN_ACTIONS.md» que quedan en ops. Después del commit, `check`
  sale «✓ planning válido» sin aviso, con las cuatro cosas todavía en ops.
- Frase 4 (`f4.txt`), con el arnés de `autobuild` del motor de HEAD, superficie crítica declarada y un bloqueante
  `preExisting`: `con-condiciones` sin decisión → corrige (`review-fix`); `con-condiciones` con decisión → no corrige,
  pasa por `review-human` con el hallazgo y termina; `bloqueado`, con o sin decisión → `review-blocked`. Control sin
  superficie crítica: no corrige.

Antes y después del texto: «pasa a pesar 48,0 KB» y «de 48,1 a 48,4 KB» contra 49,8 medido; «`check` las cuenta en su
aviso» contra el aviso de `f3.txt`, que cuenta otra cosa y se calla con todo eso en ops; «corrige igual» contra tres de
las cuatro combinaciones que no corrigen. Cada texto nuevo dice el número o la salida de la medición.

**Sin probar:** nada de lo que las frases nuevas afirman. La corrida real del grupo de sesiones que dio la frase 4 no se
repitió con el motor de HEAD: el arnés no llama al modelo, y la línea que decide (`:2377`) es la misma.

### Revisión independiente

Un subagente contrastó la lista contra la evidencia el 2026-12-14, sobre `bf885bdb`. Los archivos de salida que cita este cierre ya no estaban, así que rehízo lo barato en un banco instalado desde un `git archive`, por los hooks instalados y con el arnés de `autobuild`. Confirmó cada punto marcado y las afirmaciones de mecanismo de la entrada corregida. Encontró dos cosas que impedían cerrar la tanda y se arreglaron antes de cambiar el estado: la entrada corregida del 638 dejaba un inciso pegado a «la prosa» que se leía como su excepción, y la rama estaba en rojo por `finding`, que el caso 722 usa en prosa sin estar en `test/support/english-words.txt`.

Para anotar, sin impedir: la frase 4 tiene una cuarta salida que la entrada no nombra. Un hallazgo `preExisting` con `verified: false` sobre una superficie crítica tampoco manda a corregir: va a una acción humana, como cualquier hallazgo sin verificar (caso 206). Y «una revisión bloqueada para» se cambió a «se detiene», porque «para» se leía como preposición.

### Lista de cierre

Lo corrido está en el scratchpad de la sesión: `w717.txt`, `f3.txt`, `f4.txt`, `docs-717.txt` y `ci-g8.txt`.

1. hecho: línea de base, las cuatro frases medidas en HEAD 02191ad6 antes de tocar el texto (`w717.txt`, `f3.txt`, `f4.txt`).
2. hecho: rama `fix/0.125-e2e-cases`, la de la tanda.
3. no aplica: el cambio es de texto; los números describen versiones cerradas y no hay prueba que valga (ver «Lo que el enunciado no preveía»); la conducta de las frases 3 y 4 ya la fijan `test/cli/tasks-migrate-notes.test.js` (sin aviso con la prosa, la viñeta y la resuelta en ops) y `test/workflows/autobuild-impact.test.js` (superficie crítica corrige).
4. no aplica: sin código ni prueba nuevos no hay mutación que correr.
5. hecho: lo que se quita son cuatro afirmaciones; antes y después lado a lado contra lo medido, en este cierre y en `docs-717.txt`.
6. hecho: banco instalado para el peso, el banco de tareas de las pruebas para `check` y `migrate`, y el arnés sin modelo para `autobuild`, todos con el motor de HEAD; se midió que lo que decían los textos viejos no es lo que pasa.
7. hecho: lo de `autobuild` depende de un modelo sólo en lo que el revisor devuelve; el arnés fija esas respuestas y mide la decisión, que es lo que la frase afirma. La corrida real no se repitió (Sin probar).
8. hecho: corrieron el peso en el banco y por commit, `check` antes y después de `migrate`, `migrate` con y sin `--apply`, y las cuatro combinaciones más el control. No hubo cambio de código.
9. hecho: frase 4, dos veredictos por dos valores de `decision` más el control sin superficie crítica; frase 3, `check` antes y después.
10. hecho: buscado con `grep` «48,0», «48,4», «cuenta en su aviso» y «corrige igual» fuera de `docs/issues/`: sólo el CHANGELOG y el comentario de `autobuild.js:753`, declarado arriba.
11. hecho: revisión independiente de un subagente sobre `bf885bdb`; los dos hallazgos que impedían cerrar se arreglaron y lo demás está anotado arriba.
12. no aplica: el caso no agrega ni toca comentarios de código.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado (`ci-g8.txt`).
14. hecho: el «Cierre» recorre las cuatro frases, el fix y los tradeoffs con sus destinos, también lo que no dejó diff.
15. hecho: dice qué se corrió y qué devolvió, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.126.0`, y la entrada de 0.126.0 nombra el caso.
