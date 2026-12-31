---
caso: 781
titulo: la revisión aprueba y no puede cerrar la tarea si el runner no permite mktemp
estado: resuelto
prioridad: media
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 781 — La revisión aprueba y no puede cerrar la tarea si el runner no permite `mktemp`

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **media**: gasta una revisión entera y la tarea queda sin cerrar, pero sólo
con permisos acotados, y se evita agregando uno. Sube a alta si le pasa al piloto (745).

## Resumen

Para cerrar una tarea, `/autobuild` le pide a un agente que cree un directorio con `mktemp -d`. Es el único paso del
cierre que no usa `node` ni las herramientas de archivos. Quien lanza `ops work` con los permisos que parecen alcanzar
—`node`, `git` y el gestor de paquetes— llega al final con Review, Verify y QA aprobados, y ahí para. Ningún documento
dice que ese permiso hace falta, y el motivo de la parada no lo nombra.

## Reproducción

En una instancia sidecar con el adaptador de Claude, una tarea en `phase: Review` con su commit, y este `work.launch`:

```json
["claude", "-p", "{prompt}", "--permission-mode", "acceptEdits", "--output-format", "json", "--allowedTools",
 "Bash(node:*)", "Bash(git:*)", "Bash(npm:*)", "Read", "Write", "Edit", "Glob", "Grep", "Workflow", "Agent"]
```

```bash
node tools/ops.js work .
```

## Síntoma

El 2026-12-30, con Claude Code 2.1.358, sobre un banco propio. Review, Verify y QA aprobaron. El agente que cierra corrió
`mktemp -d` dos veces, una dentro de un comando con lecturas y otra solo:

```
This Bash command contains multiple operations. The following part requires approval: mktemp -d
This command requires approval
```

No escribió nada y lo dijo. El recorrido paró con otro motivo:

```
planning-check-failed: estadisticas: se dio por cerrada y no tiene entrada en done/ con ese slug, y sigue en la cola. Si
la entrada quedó con otro nombre, la viñeta lleva el mismo slug que la cola (R25)
```

La tarea siguió en `phase: Review` y `ops work` salió con 1: `estadisticas no avanzó en la última vuelta: queda para una
persona`. Costó USD 5,91.

La misma tarea, con `Bash(mktemp:*)` agregado, se cerró: `done/` con su entrada y el hito en `awaiting-review`. Costó
USD 5,32.

## Causa raíz

- `automatization/workflows/autobuild.js:2952` dicta `mktemp -d` para guardar los campos que después lee
  `ops done --fields`. Entró con el caso 757, para que una corrida no encontrara el archivo de otra.
- `automatization/workflows/autobuild.js:2951` no usa lo que devuelve ese agente: el `await scribe(…)` descarta la respuesta.
  Por eso la parada sale de la comprobación siguiente, que sólo ve que falta la entrada.
- `template/planning/delivery/autonomous.md:66` dice que los permisos los pone quien lanza, y no cuáles hacen falta.

## Fix propuesto

1. **Que el directorio lo cree el motor.** Un comando de `ops`, por ejemplo `ops done <planning> <tarea> --draft`, crea el
   directorio nuevo y devuelve la ruta del archivo de campos. El agente la escribe con su herramienta y sigue igual. El
   cierre queda dependiendo sólo de `node`, que ya hace falta para todo lo demás, y se conserva lo que arregló el 757.
2. **Que la documentación diga qué permisos hacen falta**, en `autonomous.md`, donde está el ejemplo de `work.launch`. Los de
   la corrida que cerró sirven de base: `node`, `git`, los comandos de prueba del proyecto y las herramientas de la lista
   de arriba.
3. **Que la parada diga lo que pasó.** Si el agente que cierra no pudo, el detalle de `planning-check-failed` lleva lo que
   contestó, en vez de sólo sugerir que el slug cambió.

El primero lo arregla. El segundo sirve para cualquier otro permiso, y el tercero, para la próxima vez que ese paso falle.

Se descartó documentar `Bash(mktemp:*)` y nada más: deja un permiso extra que cada instancia tiene que acordarse de poner,
y quien no lo pone se entera después de pagar la revisión.

## Tradeoffs

- Una bandera nueva que mantener.
- El directorio tiene que seguir siendo nuevo en cada cierre: si el motor lo arma con un nombre fijo, vuelve el 757.
- El archivo sigue en el temporal del sistema, fuera de la carpeta de trabajo. Con `acceptEdits`, `Write` pudo escribir ahí
  en la corrida que cerró. Con otro modo de permisos o en otro runner **no está medido**.
- El recorrido instalado y el motor tienen que ser de la misma versión, y `adapter-stale` ya lo exige.

**Para cerrarlo hace falta una sesión real**: la reproducción de arriba, con esos permisos y sin `mktemp`, que termine con la
tarea en `done/`.

## Contexto de descubrimiento

La primera de las dos revisiones reales del caso 780. No se midió con qué permisos lanza el piloto.

## Relacionados

- 757 — de ahí viene el `mktemp -d`.
- 780 — donde apareció, y otro paso que dependía de un permiso que nadie había nombrado.
- 538 — el cierre pasó a un solo comando, `ops done`.
- 745 — el piloto, al que le puede pasar.

## Cierre

**Qué se corrió:** la reproducción, el 2026-12-30, con Claude Code 2.1.358, en un banco propio cuya app usa bun. Permisos:
`node`, `git`, `bun` y las herramientas de la lista, sin `mktemp`. Terminó en siete minutos con la tarea en `done/` y el hito
en `awaiting-review`. El agente que cierra pidió la ruta con `ops done --draft`, escribió ahí y cerró; en la sesión no hay
ningún `mktemp`. Costó USD 5,97. `ops work` salió con 1 porque el banco le da una sola vuelta, igual que en el 780.

El antes está en «Síntoma»: aprobada y sin cerrar.

**El fix, parte por parte:**
- Punto 1: hecho, en `engine/cli/done.js`. `--draft` crea el directorio y devuelve la ruta, y no se combina con `--fields`.
- Punto 2: hecho, en `autonomous.md`.
- Punto 3: hecho. `planning-check-failed` agrega lo que contestó quien cerraba.

**Los tradeoffs, uno por uno:**
- La bandera está en la ayuda y en el README.
- El directorio es nuevo en cada llamada. Con un nombre fijo, la prueba se pone roja.
- El archivo sigue en el temporal del sistema. Otro modo de permisos y otro runner siguen sin medirse.
- Un recorrido de otra versión que el motor lo frena `adapter-stale`, como antes.

**Lo que el enunciado no preveía:** el agente pidió primero `--draft` dentro de un comando con lecturas, el runner lo rechazó,
y lo repitió solo. Le pasa a cualquier comando compuesto con permisos acotados.

**Lo que esa corrida no hizo**, y no toca al cierre: no corrió la mutación que declaraba la tarea del banco, porque un guard
frenó la escritura en la copia, y lo dejó dicho; y no borró las dos copias que usó QA.

**Lo que se deja así:** el directorio queda en el temporal después de cerrar, como pasaba con `mktemp`.

**Sin probar:** los otros runners, otro modo de permisos y la parada nueva en un recorrido real —la cubre su prueba—. No se
midió con qué permisos lanza el piloto.

### Lista de cierre

1. hecho: la corrida de «Síntoma», y las pruebas nuevas en rojo contra el motor de antes.
2. hecho: rama `fix/781-close-without-mktemp`.
3. hecho: `done-draft.test.js`, `autobuild-queue.test.js` y `autobuild-closing.test.js`, en rojo y después en verde.
4. hecho: cuatro mutaciones en una copia —directorio fijo, `--fields` aceptado, vuelve `mktemp`, la parada sin la respuesta—,
   las cuatro en rojo y el control en verde.
5. hecho: una prueba falla si el recorrido vuelve a nombrar `mktemp`.
6. hecho: la corrida de arriba, sin dobles.
7. hecho: Claude Code, con los permisos que pedía el caso.
8. hecho: después de la corrida cambiaron el `Makefile` del molde, qué línea muestra Verify cuando frena y el
   `yarn.lock` que deja `init`; nada de eso interviene en el cierre.
9. hecho: dos llamadas seguidas dan dos carpetas distintas.
10. hecho: el conteo de `runners-contract.test.js` se clasificó.
11. hecho: el mismo revisor independiente en dos pasadas, la segunda sobre lo que cambió y sobre estos cierres, sin nada en
    el código que impida entregar.
12. hecho: los comentarios que agrega el diff, uno por uno.
13. hecho: `check`, `automation:check`, `integration:check`, `dead-code` y `coverage` en verde, con todo stageado y sin la
    configuración global de git: 3.078 pruebas.
14. hecho: fix y tradeoffs, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en sus dos lugares, `resuelto-en: 0.128.1` y la entrada del CHANGELOG.
