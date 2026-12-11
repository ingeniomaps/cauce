---
caso: 713
titulo: autobuild y flow dictan la acción para otra persona en el human/ del equipo propio, donde quien la recibe no la ve
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 713 — `autobuild` y `flow` dictan la acción para otra persona en el `human/` del equipo propio, donde quien la recibe no la ve

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: muerde en el camino principal de un pedido entre equipos.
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
