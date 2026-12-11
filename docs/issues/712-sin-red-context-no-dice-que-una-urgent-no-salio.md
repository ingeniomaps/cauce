---
caso: 712
titulo: sin red, ops context no dice en SYNC que una acción humana urgent no salió
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 712 — Sin red, `ops context` no dice en `SYNC` que una acción humana `urgent` no salió

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: la `urgent` no se pierde. Sale con el próximo sync que tenga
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
