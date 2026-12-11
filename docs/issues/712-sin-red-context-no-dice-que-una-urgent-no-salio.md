---
caso: 712
titulo: sin red, ops context no dice en SYNC que una acción humana urgent no salió
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 712 — Sin red, `ops context` no dice en `SYNC` que una acción humana `urgent` no salió

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: la `urgent` no se pierde. Sale con el próximo sync que tenga
red, y la línea `ÁRBOL` ya dice «sin red». Lo que falta es el aviso que la guía promete: quien la escribió no sabe que la
otra persona sigue sin recibirla. Sube a media si aparece una instancia donde la `urgent` quede horas sin salir sin que
nadie lo note.

## Resumen

Una acción humana `urgent: true` para otra persona sale en el próximo sync, sin esperar la hora de cierre (caso 611). Si
el sync que lanza el hook no tiene red, no integra, y el registro del sync despegado guarda sólo
`{ finished: { outcome: 'offline' } }`, sin `result`. `ops context` arma las líneas `SYNC` desde `result`, así que no dice
nada de la `urgent`. Cuando lo que falla es el push, en cambio, sí sale la línea `SYNC`.

La guía promete el aviso en tres lugares:

- `template/planning/delivery/tasks.md:169`: «Si el sync que lanzó el hook no salió, `ops context` lo dice en una línea
  `SYNC` con la causa y qué hacer».
- `tasks.md:205`, la tabla de `context`: `SYNC` dice «una `urgent` que no salió».
- El cierre del 611 (`docs/issues/611-…md:200-201`): «Lo que no puede salir —sin red, un commit retenido, un push
  rechazado, `check`— espera igual, y `context` lo dice en `SYNC`».

## Reproducción

Banco con el paquete publicado, fuera de `/tmp` y de `$HOME`: una instancia sidecar con `tasks: {repo: <bare>, branch:
"tasks", closing: "23:59"}` y `ana` y `beto` en el equipo `pagos`. Se arma igual que en el 707.

```bash
B=/var/tmp/cauce-case-712; mkdir -p $B && cd $B
npm init -y >/dev/null && npm install @ingeniomaps/cauce@0.125.1
# ops.git bare, m1/acme-ops con ops init --mode sidecar, la clave tasks, people.json, push y ops tasks init (707)
export CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1
T=$B/m1/acme-ops-tasks; mkdir -p $T/teams/pagos/human
printf -- '---\ntask: cobrar\nstatus: pendiente\norigin: manual\nfor: beto\nurgent: true\n---\n\nDar el permiso de la cuenta de cobros.\n' \
  > $T/teams/pagos/human/ana.permiso.md
cd m1/acme-ops
node tools/ops.js check planning
mv $B/ops.git $B/ops.git.off                         # sin red, antes de la hora de cierre
node tools/ops.js tasks sync . --background          # lo que lanza el fin de turno
cat "$(git -C $T rev-parse --absolute-git-dir)/cauce-sync.background"
node tools/ops.js context planning
# control: con red y un pre-receive que rechaza el push
mv $B/ops.git.off $B/ops.git; printf '#!/bin/sh\nexit 1\n' > $B/ops.git/hooks/pre-receive; chmod +x $B/ops.git/hooks/pre-receive
printf '\nCon el contenido cambiado.\n' >> $T/teams/pagos/human/ana.permiso.md
node tools/ops.js tasks sync . --background
node tools/ops.js context planning | grep -E '^(SYNC|ÁRBOL)'
```

## Síntoma

Corrido el 2026-12-11 a las 12:02, con el cierre a las 23:59:

    $ ops check planning
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
    $ ops tasks sync . --background          (sin red)
    ops tasks sync: sin red: no se pudo traer tasks de origin: fatal: '/var/tmp/cauce-case-712/ops.git' does not appear to be a git repository
    exit=1
    $ cat <git-dir>/cauce-sync.background
    {
      "finished": {
        "at": 1797008539367,
        "event": "",
        "outcome": "offline"
      }
    }
    $ ops context planning
    ÁRBOL  local, sin integrar todavía en esta máquina (sin red)
    TASK   (sin tarea disponible)
    HUMAN  cobrar: Dar el permiso de la cuenta de cobros.
    RULES  planning/rules/system/code-shape.md, …
    exit=0

`context --json` no trae `backgroundSync`. Trae `local: {"paths":1,"since":"2026-12-11","days":0,"waiting":""}`, y con
`days: 0` no sale la línea `LOCAL`. Ninguna línea dice que hay una `urgent` sin salir.

El control, con el push rechazado:

    $ ops tasks sync . --background
    ✓ el árbol de tareas ya estaba al día
    ⚠ lo que otra persona espera no salió: origin rechazó el push: [remote rejected] (pre-receive hook declined); el commit 3e6cc352 queda local y lo lleva el sync siguiente
    $ ops context planning | grep -E '^(SYNC|ÁRBOL)'
    SYNC   lo que otra persona espera de las 12:02 no se publicó: origin rechazó el push: [remote rejected] (pre-receive hook declined); corré ops tasks sync --now

La prueba del paquete (área `tareas-ciclo`, caso 611, camino «ausencia») dio lo mismo con un doble de git sin red,
lanzado por `sync-launch.js turn-end`. Su verificación lo repitió en un banco nuevo con `mv ops.git`.

## Causa raíz

Abierto en `f0ef7a5a`:

- `engine/cli/tasks-closing.js:76` → `decide`: si la integración no salió (`outcome` no es `current` ni `integrated`),
  vuelve `{ integrated, upkept }` sin llegar a `ST.due`, que es lo que decide la causa `urgent` (`:77-78`).
- `engine/cli/tasks-closing.js:44-45` → `closing`: `missed` es lo único que se anota de un sync que no integró, y vale
  sólo si ya pasó la hora de cierre (caso 642). Una `urgent` antes de esa hora no entra.
- `engine/cli/tasks-state.js:253-255` → `settleBackground`: sin `published`, sin `error` y sin `missed`, guarda sólo
  `finished`.
- `engine/cli/tasks-state.js:278` → `backgroundLines`: la línea «no se publicó» exige `result.closing`. Sin `result`, no
  sale nada (`:271`). La llama `context` en `engine/cli/planning.js:286-287`.

Lo que hace falta para saberlo ya está a mano y no pide red. `tasks-closing.js:47` llama a `ST.urgentWaiting(treeDir,
tree.me)` (`tasks-state.js:110-125`) para podar `urgentTried`. Esa función compara las `urgent` propias en disco con
`refs/remotes/origin/<rama>`, y devuelve las que el remoto no tiene.

## Fix propuesto

En `closing`, usar lo que ya devuelve `urgentWaiting`. Si el sync no integró, no hubo `error` y hay alguna `urgent`
esperando, se anota un `result` como el de `missed`, pero con `urgent: true`. `settleBackground` lo guarda, y
`backgroundLines` ya sabe decirlo («lo que otra persona espera»).

Probado en el banco sobre una copia del motor publicado. El cambio: `closed.urgentMissed = !closed.error && !ok &&
waiting.length > 0` en `closing`, y `if (missed || urgentMissed)` con `urgent: !missed` en `settleBackground`. Sin red,
con la `urgent` pendiente:

    $ ops tasks sync . --background     (motor con el cambio)
    ops tasks sync: sin red: no se pudo traer tasks de origin: fatal: …
    exit=1
    $ ops context planning | grep -E '^(SYNC|ÁRBOL)'
    ÁRBOL  local, integrado por última vez a las 12:02 (sin red)
    SYNC   lo que otra persona espera de las 12:02 no se publicó: sin red; corré ops tasks sync --now

**Ese cambio solo no alcanza.** Después se pasó la acción a `status: resuelta`, ya sin `urgent` pendiente, y se volvió
a correr sin red. La línea siguió:

    SYNC   lo que otra persona espera de las 12:02 no se publicó: sin red; corré ops tasks sync --now

Un sync que no integró y no anota nada deja el `result` anterior (`tasks-state.js:253-255` borra el viejo sólo si
integró y el anterior era `error`). Así que el fix también tiene que borrar un `result` con `urgent: true` cuando un sync
sin integrar ya no encuentra ninguna `urgent` esperando. Con `missed` no hace falta: el cierre que no salió sigue sin
salir mientras haya algo propio sin publicar, que es lo que `backgroundLines` ya mira (caso 642).

## Tradeoffs

- `urgentWaiting` ya corre en cada sync despegado. El cambio no suma lecturas ni llamadas a git.
- Si un mismo sync tiene `missed` y una `urgent` esperando, la línea dice «el cierre» y no la `urgent`. Es lo que ya
  pasa con el push rechazado (un solo `result`). Si hace falta decir las dos, `backgroundLines` tiene que devolver dos
  líneas.
- `test/cli/tasks-launch.test.js:291` arma `settle` con `missed: true`. Se suma el caso de `urgent` sin red, y el del
  `result` viejo que se borra.
- Sin probar: el camino real del hook (`sync-launch.js turn-end`) con el cambio. El banco llamó a `--background`
  directo, que es lo que el lanzador corre. Se repite al construir.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1 (2026-12-11), área `tareas-ciclo`, caso 611, camino
«ausencia». Se cortó la red con una `urgent` pendiente y se miró lo que decía `context`. Para este caso se reprodujo de
nuevo en un banco propio, con el mismo paquete.

## Relacionados

- 611: la `urgent`. Su cierre promete el aviso sin red, y anota que «sin red, se intenta una vez por contenido».
- 642: el cierre del día que no se integró. Es la misma forma (`missed`), y sólo cubre lo que pasó la hora.
- 615: el registro del sync despegado (`cauce-sync.background`) y la línea `SYNC`.
## Cierre

- **Fix, usar lo que ya devuelve `urgentWaiting`:** se hizo. `closing` (`engine/cli/tasks-closing.js`) calcula
  `urgentWaiting` una sola vez, antes de `settleBackground`, y pasa el conteo en `closed.urgentWaiting`. La misma lista
  sigue yendo a `pruneTried`. `settleBackground` (`engine/cli/tasks-state.js`) anota un `result` como el de `missed`,
  con `urgent: true`, cuando el sync no integró, no hubo `error` y hay alguna `urgent` esperando. `backgroundLines` no
  cambió: ya sabía decir «lo que otra persona espera».
- **Fix, borrar el `result` viejo cuando ya no espera ninguna:** se hizo, y un poco más amplio que lo propuesto. Un sync
  que no anota nada borra un `result` con `urgent: true` si `urgentWaiting` es 0, haya integrado o no. Con red pasaba lo
  mismo: una `urgent` rechazada que después se resolvía dejaba su línea hasta la próxima publicación propia. Sin el
  conteo (`settleBackground` llamado desde otro lado), no se sabe si espera, y no se borra nada. El `result` de una
  `urgent` que sí salió no se borra: ver «Revisión independiente».
- **Tradeoff, sin lecturas nuevas:** se cumplió. `urgentWaiting` ya corría en cada sync despegado, y sigue corriendo
  una sola vez.
- **Tradeoff, `missed` y una `urgent` a la vez:** se dejó como dice el caso. Hay un solo `result`, con `urgent: false`,
  y la línea nombra el cierre. Lo fija `tasks-launch.test.js`.
- **Tradeoff, `tasks-launch.test.js:291`:** se sumaron los dos casos que pide: la `urgent` sin red y el `result` viejo
  que se borra. También el caso sin conteo, que no borra.
- **Sin probar del caso, el camino del hook:** se corrió. `sync-launch.js turn-end` sin red deja el registro con
  `result.urgent: true` y `event: turn-end`, y `context` dice «SYNC   lo que otra persona espera de las HH:MM (fin de
  turno) no se publicó: sin red; corré ops tasks sync --now».
- **La guía** (`tasks.md:169` y `:205`) y el cierre del 611 prometían esto. No cambian: ahora es cierto.

Lo que el enunciado no preveía: el borrado del aviso viejo tampoco existía con red, y se cubrió con la misma condición.

Probado:

- **Línea de base** (`base-712.txt` del scratchpad), con el motor de `1bec2843` en `/var/tmp/cauce-build-712`: una
  `urgent` de `ana` para `beto`, el remoto movido (sin red) antes de las 23:59. Por `tasks sync --background` y por
  `sync-launch.js turn-end`, el registro guarda sólo `finished` y `context` da sólo «ÁRBOL  local, sin integrar todavía
  en esta máquina (sin red)». El control, con el push rechazado, sí da la línea `SYNC`. Al final, las dos pruebas nuevas
  en rojo contra ese motor.
- **Después** (`real-712.txt`), y **repetido después del último cambio al código** (`real-712-final.txt`, 2026-12-11
  15:30 a 15:31, idéntico normalizando hashes y horas): sin red, por los dos caminos, el registro trae `result` con `outcome:
  offline`, `reason: sin red` y `urgent: true`, y `context` da la línea `SYNC`. Con la acción ya `resuelta` y todavía sin
  red, el registro queda con `result: null` y no sale `SYNC`. El control con el push rechazado da lo mismo que antes.
- **Rojo y verde:** «sin red, una urgent despegada que no salió se dice en context, y deja de decirse cuando ya no
  espera» (`test/cli/tasks-urgent.test.js`, con el remoto renombrado y `closing` en proceso). Con el motor anterior da
  «actual: ''». También «el registro del sync despegado guarda qué devolvió…» (`test/cli/tasks-launch.test.js`), con los
  casos nuevos de `settleBackground`. Las dos, verdes con el nuevo.
- **Mutaciones**, en la copia verde, restauradas con respaldo y `diff`, todas en rojo (`mut-712-1.txt` a
  `mut-712-4.txt`): `urgentMissed` siempre falso; sin el borrado del aviso viejo (rojo en «ya no espera ninguna»);
  `urgent: true` también con `missed`; y borrar sin conteo (`!waiting`), rojo en «sin saber si espera, no se borra».

**Revisión independiente** (2026-12-11), lo que tocaba a este caso:

- **Impedía entregar: el borrado se llevaba el aviso de una `urgent` que sí salió.** Con `outcome: published` y el `⚠`
  del commit de más del día, el sync vacío siguiente (el par fin de turno y fin de sesión del caso 615) dejaba `result:
  null` y `context` perdía `SYNC   ⚠ …`. Se acotó a la nota de «no se publicó»: `previous.outcome !== 'published'`. La
  prueba de `settle` en `tasks-launch.test.js` suma el caso. Dio roja con la versión anterior de este arreglo
  (`rev712-rojo.txt`: «el sync vacío no lo borra») y verde con el nuevo. La mutación 712-5, que quita la condición, la
  pone roja. La sonda del revisor (`p712.js`) conserva ahora la línea después del sync vacío (`rev712-sonda.txt`). El
  comentario de `settleBackground` dice la excepción.
- **Observación sin arreglo, la carrera con `busy`:** un sync que sale `busy` mientras otro está publicando la `urgent`
  no integró, ve la `urgent` todavía sin salir y escribe el aviso. La ventana es angosta, y el sync que publicó escribe
  su `result` después y lo pisa. No se arregla.
- **Opinable, sin arreglo:** una `urgent` publicada con aviso de ritmo, seguida de otra `urgent` que no sale por falta
  de red, pierde el aviso, porque hay un solo `result`. Se deja así: lo nuevo es más urgente, y el aviso es del día.
- **Repetido después del último cambio al código:** `real-712-final.txt`, 2026-12-11 15:30, idéntico a `real-712.txt`
  normalizando hashes y horas.

**Sin probar:** nada de lo que el caso nombra. El borrado del aviso con red se probó sólo en `settleBackground`, no en
un banco.

### Lista de cierre

1. hecho: `base-712.txt`, el banco con el motor de `1bec2843`, por `--background` y por el hook, con el rojo de las
   pruebas nuevas al final.
2. hecho: rama `fix/0.125-e2e-cases`.
3. hecho: las dos pruebas, rojas con el motor anterior y verdes con el nuevo.
4. hecho: cinco mutaciones en una copia verde, todas en rojo y restauradas con respaldo y `diff`.
5. hecho: no quita un comportamiento. El aviso viejo que deja de quedar se prueba por ausencia (ninguna línea `SYNC`
   después de resolver), visto en rojo con la mutación 712-2. Y el banco, antes y después lado a lado.
6. hecho: el banco con el CLI y git reales, sin dobles, por `--background` y por `sync-launch.js turn-end`. Se midió
   que el silencio se fue y que el aviso se va cuando ya no espera ninguna.
7. hecho: el camino del hook, que es el del runner, se corrió con el lanzador real despegado. No depende de un modelo.
8. hecho: «Probado» dice qué corrió. La prueba real se repitió después del último cambio al código
   (`real-712-final.txt`).
9. no aplica: no coordina entre runners ni raíces. Es el registro de una máquina sobre su propio árbol.
10. hecho: `backgroundLines`, sin cambios. `sync-launch.js` usa `urgentWaiting` y `pruneTried`, y no cambia.
    `tasks-launch.test.js` pasó con sus casos de antes. La prueba de 0.125 que dice «Si no integró, no toca el
    `result` anterior» sigue verde, porque sin conteo no se borra.
11. hecho: dos pasadas de revisión independiente; la primera halló un retroceso en 712 (borraba el aviso de ritmo de
    una urgent publicada) y cuatro menores, arreglados; la segunda, nada que impida entregar.
    Sondas: la primera, `p712.js`; la segunda, `p712b.js` y `rev-g4/` del scratchpad.
12. hecho: la pasada de comentarios, uno por uno: el de `closing`, el encabezado de `settleBackground`, el de la rama
    de `missed`/`urgentMissed` y los de las dos pruebas.
13. hecho: GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci pasa con todo stageado, después de la última
    edición.
14. hecho: este cierre recorre el fix en sus dos partes, los tres tradeoffs, el «Sin probar» del caso y las promesas de
    la guía.
15. hecho: nombra lo que se corrió y lo que devolvió, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.
