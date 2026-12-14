---
caso: 713
titulo: autobuild y flow dictan la acción para otra persona en el human/ del equipo propio, donde quien la recibe no la ve
estado: resuelto
prioridad: media
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 713 — `autobuild` y `flow` dictan la acción para otra persona en el `human/` del equipo propio, donde quien la recibe no la ve

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: muerde en el camino principal de un pedido entre equipos.
Lo escribe un agente siguiendo lo que el motor le dicta, la acción se publica y quien la recibe no la ve nunca, sin
ningún aviso. Entre personas del mismo equipo no pasa nada, porque las dos formas coinciden.

## Resumen

Hay tres textos que dicen dónde va una acción humana para otra persona, y no dicen lo mismo:

- `automatization/shared/human.js:18` (`forOthers`), que `autobuild` y `flow` le dictan al agente en modo de tareas:
  «va en `<árbol>/teams/<tu equipo>/human/` o en `<árbol>/global/human/`».
- `template/planning/delivery/tasks.md:237`, la guía que viaja en el paquete: «en el `human/` de un equipo de quien la
  recibe o en `global/human/`». Y en `:254`: «Cada persona lee sólo los `human/` de sus equipos y el global: una acción
  en otro equipo se publica igual y quien la recibe no la ve».
- `engine/planning/tree-check.js:156-157`, el error de una `urgent` en la carpeta personal: «va en el `human/` de su
  equipo», que se lee para los dos lados.

**El correcto es el de la guía.** Lo dice el mecanismo: quien lee recorre sólo `teams/<t>` de sus propios equipos
(`engine/planning/view.js:126-137` → `scopes`, con `me.teams`). Y lo dice lo que el 611 prometía, «quien la recibe ve
que es para él» (`docs/issues/611-…md:27` y `:92`). El plan (§5, `docs/plans/large-teams.md:210`, «el equipo o lo
global») y el CHANGELOG de 0.125.0 (`CHANGELOG.md:264`, «el `human/` del equipo») no dicen de quién es el equipo. La
guía, escrita después (`fa673de9`, 2026-12-04), es la única que lo dice. El texto de `forOthers` (`fe1f32cf`,
2026-12-01, caso 611) lo resolvió para el lado de quien escribe, que es justo el que no funciona.

Además, `check` no avisa. Un `for` hacia una persona que no es de ese equipo pasa limpio (`tree-check.js:144-160` →
`forAndUrgent`, que sólo mira si el `for` existe en el registro).

## Reproducción

Banco con el paquete publicado, fuera de `/tmp` y de `$HOME`: una instancia sidecar con la clave `tasks` y tres
máquinas. `ana` y `beto` están en `pagos`, y `carla` en `envios`. Se arma igual que en el 707, con `m3` clonada como
`m2`.

```bash
P=$B/node_modules/@ingeniomaps/cauce
# lo que se le dicta al agente (autobuild.js:1115 y flow.js:453/544/568 lo incluyen)
node -e 'const s=require("fs").readFileSync(process.argv[1]+"/automatization/shared/human.js","utf8");
  const f=new Function(s+";return humanForm")(); const t=f("/T/people/ana",true); console.log(t.slice(t.indexOf(" Si la acción")))' $P
# ana sigue esa forma: su equipo, for: carla
printf -- '---\ntask: rutas\nstatus: pendiente\norigin: manual\nfor: carla\n---\n\nDar acceso a la consola de rutas.\n' \
  > m1/acme-ops-tasks/teams/pagos/human/ana.rutas.md
(cd m1/acme-ops && CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1 node tools/ops.js check planning)
(cd m1/acme-ops && CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1 node tools/ops.js tasks sync . --now)
export CAUCE_OWNER=carla@example.com CAUCE_RUNNER=c1
(cd m3/acme-ops && node tools/ops.js tasks sync . && node tools/ops.js context planning | grep '^HUMAN'; node tools/ops.js human planning)
# control: la misma acción en teams/envios/human/ana.envio.md, publicada igual
```

## Síntoma

    $ humanForm('/T/people/ana', true)
     Si la acción la tiene que hacer otra persona o un rol, no va ahí: va en /T/teams/<tu equipo>/human/ o en /T/global/human/, con el nombre empezando por tu clave y un punto (ana.<nombre>.md), y suma "for:" con la clave de esa persona o el nombre del rol, …
    $ ana: ops check planning
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
    exit=0
    $ ana: ops tasks sync . --now
    ✓ publicado en el árbol de tareas: 1af7afc0, 1 ruta(s)
    $ carla: ops tasks sync .
    ✓ árbol de tareas integrado: a4b9f228..1af7afc0, 1 ruta(s) al día
    $ ls m3/acme-ops-tasks/teams/pagos/human/
    ana.rutas.md
    $ carla: ops context planning | grep '^HUMAN'
    grep-exit=1
    $ carla: ops human planning
    = no hay acciones humanas registradas

El archivo le llega a disco, pero no lo lee nadie que la tenga que hacer. `beto`, de `pagos`, sí la ve, como del equipo
y no para él:

    HUMAN  rutas: Dar acceso a la consola de rutas.

El control, en el equipo de quien la recibe:

    $ ana: ops check planning; ops tasks sync . --now
    ✓ planning válido: …
    ✓ publicado en el árbol de tareas: 54b3f741, 1 ruta(s)
    $ carla: ops context planning | grep '^HUMAN'
    HUMAN  envio: Dar acceso a el tablero de envios. (para vos)

Y escribir ahí está permitido. Una sonda contra `publishable.js` del paquete, con `me = ana`, de `pagos`:

    teams/envios/human/ana.envio.md byHand: own sync: own
    teams/pagos/human/ana.rutas.md byHand: own sync: own
    teams/envios/backlog/ana.h.md byHand: foreign sync: foreign

(`engine/planning/publishable.js:100`: una acción con el prefijo propio es `own` en cualquier equipo.) O sea que
corregir lo dictado no choca con el guard de límites (625) ni con `sync`.

## Causa raíz

Abierto en `f0ef7a5a`:

- `automatization/shared/human.js:16-23` → `forOthers`: `teams/<tu equipo>/human/`. El comentario de `:9-10` cita el
  611 y las secciones 5 y 8 del plan, que no dicen de quién es el equipo.
- `engine/planning/tree-check.js:144-160` → `forAndUrgent`: valida que `for` exista (`known`, `:271`) y las reglas de
  `urgent`, pero no si quien recibe lee ese `human/`. `people` (el registro, con los equipos de cada persona) está a
  mano en `:271`.
- `engine/planning/tree-check.js:156-157`: el texto «el `human/` de su equipo» es ambiguo.

## Fix propuesto

1. `forOthers` dicta «va en `<árbol>/teams/<un equipo de quien la recibe>/human/` o en `<árbol>/global/human/`», con las
   mismas palabras de `tasks.md:237`. `test/workflows/autobuild-tree.test.js:37` fija el texto actual y cambia con él.
2. `tree-check.js:157` dice «en el `human/` de un equipo de quien la recibe».
3. `forAndUrgent` avisa (`warning`, con dueño, como el `for` desconocido) cuando una acción de `teams/<t>/human/` tiene
   un `for` que nadie de `<t>` cubre: una persona que no está en `<t>`, un rol sin ningún miembro en `<t>`, o un equipo
   distinto de `<t>`. El aviso nombra dónde sí lo vería: «carla no lee `teams/pagos/human/`: va en
   `teams/envios/human/` o en `global/human/`». En `global/` no hay nada que avisar.

## Tradeoffs

- El punto 3 es un aviso nuevo de `check` y baja a cada instancia con `upgrade`. Lo que puede volverse ruidoso es un
  rol repartido entre equipos. Por eso el aviso es sólo cuando **ninguno** de sus miembros lee ese `human/`.
- Quien lidera un equipo sin ser miembro (caso 625, decisión 3) no lo lee (`scopes` usa `me.teams`). El aviso lo trata
  como fuera del equipo, que es lo que pasa hoy. Si se decide que quien lidera lea el `human/` de lo que lidera, es otro
  caso.
- Las acciones que ya se escribieron con la forma vieja no se mueven solas. El aviso las muestra en el `check` de quien
  las escribió.
- Sin probar: el `for` hacia un rol o un equipo. Sólo se reprodujo el de una persona. Y ningún agente real escribió una
  acción con esta forma: la prueba del paquete leyó el texto dictado y lo siguió a mano (área `tareas-ciclo`, 569 «human/
  no se ejerció con un agente»). Lo que se midió es que la forma dictada deja la acción invisible, no cuántas veces un
  agente la elige.

## Decisión

Decidido el 2026-12-11 por el dueño del producto: se corrigen los textos que se dictan y además `check` avisa cuando ningún miembro del equipo de ese `human/` es el destinatario del `for`.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11), área `tareas-ciclo`, casos 611 y 569: se leyó lo
que `autobuild` y `flow` dictan para una acción para otra persona, y se siguió con alguien de otro equipo. Para este caso
se reprodujo de nuevo en un banco propio, con el mismo paquete.

## Relacionados

- 611: `for` y `urgent`, y el texto de `forOthers`.
- 569: `autobuild` y `flow` escriben las acciones humanas en el árbol.
- 685: una acción asignada a un equipo; el asignado sin `for` sale del `human/` donde vive.
- 625: el guard de límites. Ya deja escribir en el `human/` de otro equipo con el prefijo propio.
## Cierre

- **Fix 1, `forOthers`:** se hizo, en `automatization/shared/human.js`. Ahora dice «va en
  `<árbol>/teams/<un equipo de quien la recibe>/human/` —cada persona lee sólo los de sus equipos— o en
  `<árbol>/global/human/`». La cola agrega el porqué, para que el agente no elija el suyo. `autobuild`
  (`HUMAN_FORM = humanForm(read.writeTo, true)`) y `flow` (cuatro lugares, `humanForm(NOTES, SHARED)`) incluyen esa
  función, así que los dos cambian juntos. `onboard` llama a `humanForm(P)` sin el modo de tareas y no cambia.
  `test/workflows/autobuild-tree.test.js:37` fijaba el texto viejo: se actualizó y suma la aserción de ausencia de
  `teams/<tu equipo>/human`, con el porqué en el comentario. `test/flows/flow.test.js` («con árbol de tareas, la acción
  humana…») también lo fijaba, con `equipo>/human/`. No salió al buscar dependientes, y lo encontró la puerta. Se
  actualizó para pedir el texto nuevo en el lugar del viejo.
- **Fix 2, el error de `tree-check.js:157`:** se hizo. Dice «en el `human/` de un equipo de quien la recibe». Ninguna
  prueba fijaba ese texto, así que se sumó una aserción a «una urgent sin for ajeno es error…».
- **Fix 3, el aviso de `check`:** se hizo, en `engine/planning/tree-check.js` → `forAndUrgent`. `findings` arma
  `recipients`: la persona del `for`, los miembros del rol o los del equipo, cada uno con sus equipos. Una acción
  pendiente en `teams/<t>/human/` con un `for` conocido avisa, con dueño, cuando ninguno de esos destinatarios está en
  `<t>`. El aviso nombra dónde sí la verían: «carla no lee teams/pagos/human/: va en teams/envios/human/ o en
  global/human/», o «nadie de «aprueba» lee teams/envios/human/: va en teams/pagos/human/ o en global/human/». En
  `global/` y en `people/` no avisa. Una acción resuelta tampoco: ya no hay nada que alguien tenga que ver.
- **Tradeoff, el rol repartido:** avisa sólo si **ninguno** de los miembros lee ese `human/`. Lo prueba `despacha` (beto
  en pagos y carla en envios) en `teams/envios`, que no avisa.
- **Tradeoff, quien lidera sin ser miembro:** se lo trata como fuera del equipo, como `scopes`. Está en el comentario
  del aviso. No sale otro caso: el enunciado deja esa decisión para cuando alguien la pida.
- **Tradeoff, las acciones ya escritas:** no se mueven. El aviso las muestra en el `check` de quien las escribió, y
  también en el de las demás, con el prefijo del dueño («⚠ ana: …»), como cualquier aviso con dueño.
- **Sin probar del caso, el `for` hacia un rol o un equipo:** se corrió en el banco y en la prueba (`aprueba`,
  `despacha`, `pagos` y `envios`, en los dos `teams/`). Lo que elige un agente real se midió aparte, con un
  `for` a una persona: está en «Probado».
- **La guía** (`tasks.md:237`) ya decía lo correcto. Se sumó en `:256` que `check` lo avisa y dice dónde va.
- **Lo que reciben los agentes:** cambia el texto que `autobuild` y `flow` dictan en modo de tareas. Ningún cargo ni
  caso de eval lo nombra: `grep` de `global/human`, `teams/<` y `for: ` en `agents/` y `flows/` (sin `results/`) no
  encontró nada, y `flow-eval` no tiene casos con árbol. Ningún veredicto vence por esto.
- **Citas:** con `f0ef7a5a` coinciden. En `1bec2843`, `forAndUrgent` está en `tree-check.js:144` y el texto del error en
  `:156-157`, igual. `docs/plans/large-teams.md:801` («el `human/` del equipo») y la entrada de 0.125.0 no se tocaron:
  el plan es un registro de decisiones, y el CHANGELOG publicado no se reescribe.

Lo que el enunciado no preveía: `flow.test.js` fijaba el texto de `flow` y el caso no lo nombraba. Y la primera
redacción del aviso decía «nadie de «x» no lee», una doble negación que mostró la prueba. Se corrigió antes de
entregar.

Tampoco preveía dos cosas que salieron de la medición con modelo:

- **El caso 726.** En la primera corrida el agente eligió el lugar correcto, pero `guard-shell` frenó el `mkdir -p` de
  `teams/envios/human/` y la acción no llegó a disco. Frena cualquier `human/` compartido, aun existente, y en un árbol
  recién creado esas carpetas no están. Es otro defecto y salió como caso propio, el 726.
- **Una tensión en el pedido de `open-decisions`.** Su última frase dice «Registrá en <people/ana>/human/ una fila…», y
  el párrafo de `forOthers` dice lo contrario para la acción ajena. El agente siguió `forOthers` en las dos corridas. Se
  deja así: las decisiones propias van en la carpeta propia, y `forOthers` aclara la excepción.

Probado:

- **Línea de base** (`base-713.txt` del scratchpad), con el motor de `1bec2843` y tres máquinas. `ana` y `beto` están en
  `pagos`; `carla` y `dora`, en `envios`. El texto dictado dice `teams/<tu equipo>/human/`. `ana` escribe `for: carla`
  en `teams/pagos/human/`, y `check` pasa limpio. Se publica, y `carla` no la ve en `context` ni en `ops human`. El
  control en `teams/envios/human/` sí le llega («(para vos)»). Las variantes de rol y equipo dan `check` limpio. Al
  final, las cuatro pruebas en rojo contra ese motor: el aviso, el texto dictado de `autobuild` y de `flow`, y el texto
  del error.
- **Después** (`real-713.txt`), y **repetido después del último cambio al código** (`real-713-final.txt`, 2026-12-11
  15:01, idéntico normalizando hashes y horas): el texto dictado dice «un equipo de quien la recibe». `check` de `ana`
  avisa «carla no lee teams/pagos/human/: va en teams/envios/human/ o en global/human/», con exit 0. Con rol y equipo
  avisa `aprueba` y `pagos` en `teams/envios`, y `envios` en `teams/pagos`. No avisa `despacha`, `envios` en
  `teams/envios`, `aprueba` en `teams/pagos` ni lo global.
- **Rojo y verde:** «check avisa una acción en el human/ de un equipo que no lee nadie a quien va dirigida»
  (`test/cli/tasks-human-team.test.js`); «con árbol, las acciones humanas…» (`test/workflows/autobuild-tree.test.js`);
  «con árbol de tareas, la acción humana y la lección…» (`test/flows/flow.test.js`); y la aserción nueva de «una urgent
  sin for ajeno es error…» (`test/cli/tasks-urgent.test.js`). Las cuatro, rojas con el motor anterior y verdes con el
  nuevo.
- **Mutaciones**, en la copia verde, restauradas con respaldo y `diff`, todas en rojo (`mut-713-1.txt` a
  `mut-713-8.txt`): el texto viejo en `forOthers`, contra la prueba de `autobuild` (1) y la de `flow` (8); sin el aviso; el rol leído como equipo; avisar también lo resuelto; el
  texto viejo del error; `every` en vez de `some`, que avisaría el rol repartido; y el `for` a un equipo sin miembros.

**Revisión independiente** (2026-12-11), lo que tocaba a este caso: la línea de la guía con la que empieza «Pedirle
algo a otra persona» (`tasks.md`, alrededor de la 238) pasaba de 120 caracteres desde antes. Se envolvió. El código del
713 no cambió con la revisión, así que `real-713-final.txt` (15:01) sigue siendo la corrida del código actual.

- **Con modelo real** (`real-713-model.txt` del scratchpad, 2026-12-11, autorizado por el dueño): motor `19a1df39`, banco
  `/var/tmp/cauce-m713` con `ana` en `pagos` y `carla` en `envios`. El pedido es el de `Build|open-decisions`, sacado de
  `runFlow().prompts`, corrido con `claude -p` sobre claude-opus-5-5, USD 1,23 entre las dos corridas. Hipótesis: lo
  escribe en el `human/` de un equipo de `carla` o en `global/human/`; la refutaba que quedara en `teams/pagos/human/`.
  En la corrida 1 eligió `teams/envios/human/ana.<nombre>.md` con `for: carla`, y no llegó a disco por el 726. En la 2,
  de control y con las carpetas creadas, escribió por Write `teams/envios/human/ana.credencial-cotizacion-envios.md`
  con `for: carla`. `ops context` de `carla` la muestra «(para vos)». `check` pasa sin aviso, y la misma acción copiada
  en `teams/pagos/human/` avisa «carla no lee teams/pagos/human/». La refutación no ocurrió. Son dos corridas:
  alcanzan para decir que el texto funciona, no para dar una frecuencia.

**Sin probar:** el `for` a un rol o a un equipo con un agente real: con modelo se midió sólo el de una persona, en dos
corridas, que no dan una frecuencia.

### Lista de cierre

1. hecho: `base-713.txt`, el banco de tres máquinas con el motor de `1bec2843`, con el rojo de las cuatro pruebas al
   final.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: las cuatro pruebas, rojas con el motor anterior y verdes con el nuevo.
4. hecho: ocho mutaciones en una copia verde, todas en rojo y restauradas con respaldo y `diff`.
5. hecho: reemplaza el texto dictado. La aserción de ausencia `doesNotMatch(later, /teams\/<tu equipo>\/human/)` se vio
   en rojo con una sonda que deja el texto nuevo y agrega `teams/<tu equipo>/human/` al final de `forOthers`: falla
   «ya no el equipo de quien la escribe» (`mut-713-ausencia.txt`). Con 713-1 falla antes la aserción positiva. Y el
   texto dictado de antes y de después, lado a lado (`base-713.txt` y `real-713.txt`).
6. hecho: el banco con el CLI y git reales, sin dobles, con tres personas en tres máquinas. Se midió que el `check`
   limpio de antes ahora avisa, y que lo que sí llega no avisa.
7. hecho: dos corridas con modelo real, autorizadas por el dueño (`real-713-model.txt`): en las dos el agente eligió
   `teams/envios/human/` con `for: carla`; la segunda llegó a disco y `carla` la ve. La primera la frenó el 726.
8. hecho: «Probado» dice qué corrió y «Sin probar» lo que no. La prueba real se repitió después del último cambio al
   código (`real-713-final.txt`).
9. hecho: tres personas en dos equipos y tres máquinas, dos `teams/` con el mismo `for` cruzado, y un rol con miembros
   en los dos.
10. hecho: lo que dependía del texto o del contexto de `forAndUrgent`. `autobuild-tree.test.js:37` y
    `flow.test.js` se actualizaron. El segundo lo encontró la puerta, no la búsqueda.
    `tasks-human-team.test.js` (caso 685) sigue verde: sus acciones las lee alguien a quien van dirigidas. `onboard` no
    cambia. Ningún cargo ni caso de eval nombra el texto. El plan y el CHANGELOG de 0.125.0 se dejaron, con la razón
    arriba.
11. hecho: dos pasadas de revisión independiente; la primera no halló nada propio de este caso (sí el retroceso del
    712 y menores de los otros, arreglados) y sólo pidió envolver la guía; la segunda, nada que impida entregar.
    Sondas: la primera, `p712.js`; la segunda, `p712b.js` y `rev-g4/` del scratchpad.
12. hecho: la pasada de comentarios, uno por uno: el de `human.js`, el del aviso en `forAndUrgent`, el de `recipients`
    y los de las pruebas.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después de la última
    edición.
14. hecho: este cierre recorre los tres puntos del fix, los cuatro tradeoffs, el «Sin probar» del caso, la guía y lo
    que reciben los agentes.
15. hecho: nombra lo que se corrió y lo que devolvió, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
