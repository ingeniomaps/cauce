---
name: autobuild
description: Ejecuta el siguiente hito aprobado siguiendo el protocolo Cauce.
---

Lee completos `{{OPS_DIR}}AGENTS.md`, `{{OPS_DIR}}planning/PROTOCOL.md` y `{{OPS_DIR}}planning/wip/`. Si un checkpoint
te frena —el de tu línea en `{{OPS_DIR}}planning/checkpoints/` o `{{OPS_DIR}}planning/AWAITING_REVIEW.md`, que frena a todas; `ops context`
dice cuál—, detente y explica la acción humana pendiente. Toma solamente la primera tarea
aprobada, persiste el estado en WIP y ejecuta en orden las fases que pide su carril —el de la tarea, en la tabla de
«Lanes» de `PROTOCOL.md`—: una tarea `express` no se planifica ni pasa por QA, y una `full` sí. Usa los comandos
reales del servicio, registra evidencia verificable en DONE y detente en el checkpoint entre hitos. No hagas push ni
deploy.

El checkpoint es un archivo que escribís vos. Si la tarea cerró su hito —en la cola no queda ninguna con ese `hito:`— y
`{{OPS_DIR}}ops.config.json` tiene `runner.humanCheckpointBetweenMilestones` en true, escribí
`{{OPS_DIR}}planning/checkpoints/<hito>.md` con la forma de su `README.md`, en `status: pendiente`, commitealo y
comprobá con `ops context` que frena. Sin ese archivo la corrida siguiente arranca el hito que sigue sin que nadie lo
haya revisado.

Si el pedido trae `--role`, la tarea la construye una sesión y la revisa otra (paso 12 de `PROTOCOL.md`):

- `--role build`: eres quien construye. Las fases que pide su carril hasta Commit, salvo Review y QA. Deja el WIP en
  `phase: Review` y detente: no escribas en `done/`, no saques la tarea de la cola ni sueltes la reserva. Si tu WIP
  está en `phase: Build` con hallazgos en `## Bloqueos`, te la devolvió quien revisa: corrígelos antes de volver a
  entregar. Si no queda nada que commitear y la tarea tiene commits con su pie `Task:` que la devolución no vio —los
  que no nombra su línea «Devuelta sobre:»—, entrégalos; sin ninguno, detente y dilo. Si está en `phase: Review`, ya
  la entregaste: detente y dilo.
- `--role review`: eres quien revisa. Toma sólo la tarea cuyo WIP está en `phase: Review`; si no hay ninguna,
  detente y dilo. Corre Review, Verify y QA, las que pida su carril, sobre lo commiteado —todos los commits de la
  tarea, también los de una vuelta anterior— y haz Done. Si no apruebas, no corrijas —tampoco escribas la prueba que
  falte—: anota los hallazgos en `## Bloqueos` del WIP, y después la línea «Devuelta sobre: <hashes que revisaste>»;
  agrega al plan un paso sin tildar «Corregir los hallazgos de ## Bloqueos», déjalo en `phase: Build` y detente.
- Cualquier otro `--role`: detente y dilo, sin correr nada.
