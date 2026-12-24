---
caso: 759
titulo: una instancia sin árbol de tareas no tiene cómo crear el id de máquina que piden `ops work` y la declaración de funciones
estado: resuelto
resuelto-en: 0.128.0
prioridad: media
version-detectada: 0.127.0
---

# 759 — Una instancia sin árbol de tareas no tiene cómo crear el id de máquina que piden `ops work` y la declaración de funciones

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **media**

## Resumen

Para declarar dónde corre una función hace falta `organization/machines/<id>.json`, con el id que genera
`engine/config/machine.js` y guarda `ops.config.local.json`. Ese id lo crea sólo un reclamo de hito, y ese reclamo sólo
existe con árbol de tareas. Sin árbol, ningún comando lo crea ni lo imprime, y `ops work` responde «lo genera el primer
reclamo», que en esa instancia no va a pasar nunca.

## Reproducción

```bash
B=$(mktemp -d) && cd "$B" && git init -q
node $HOME/Code/personal/cauce/engine/cli/ops.js init .
node $HOME/Code/personal/cauce/engine/cli/ops.js work . ; echo "exit $?"
cat ops.config.local.json
```

## Síntoma

Corrido el 2026-12-21 sobre `main` en `c51efcb9` (0.127.0):

```
esta máquina todavía no tiene id: lo genera el primer reclamo.
exit 2
cat: ops.config.local.json: No such file or directory
```

`ops help` no lista ningún comando que cree o muestre el id. La sesión que preparó el piloto del 745 en una instancia
real lo obtuvo llamando a mano a `machine(cwd, { create: true })` de `engine/config/machine.js`.

## Causa raíz

- `engine/config/machine.js:32`, `machine(instance, { create })`: crea el id sólo si se lo piden.
- El único que lo pide es `engine/cli/claims-tree.js:137` (`machineHere`), que usan el reclamo de hito y el traspaso.
- `engine/cli/claims.js:37`: sin árbol (`!view.tree`) el reclamo va a `claimTask`, que no pasa por ahí.
- `engine/cli/work.js:104` y `engine/cli/runs.js:73` sólo leen el id, y el mensaje promete que lo crea un reclamo.
- `docs/plans/autonomous-roles.md` §4 dice que la máquina se nombra con ese id, pero no cómo se obtiene.

## Fix propuesto

Que exista una forma documentada de crearlo y leerlo antes de declarar. Hay dos formas:

- **Un comando**, por ejemplo `ops machine <ops-root>`, que imprime el id y lo crea si falta, con `machine(…, { create:
  true })`, que ya tiene candado. Los mensajes de `work` y `runs start` pasan a nombrar ese comando.
- **Que `ops work` lo cree** al arrancar y diga qué archivo declarar. Tiene una desventaja: la primera corrida siempre
  falla, porque todavía no hay ninguna función en esa máquina.

Recomiendo el comando: es el paso previo a escribir la declaración, y una lectura no debería tener efectos.

## Tradeoffs

- Un comando más en `ops help`.
- El id se publica igual que hoy (va en el nombre del archivo declarado). No es el hostname, así que no expone nada
  nuevo (caso 602).

## Contexto de descubrimiento

Lo encontró la sesión de la primera instancia real que preparó el piloto de cargos autónomos (745), al tener que
nombrar `organization/machines/<id>.json`. La instancia trabaja sin árbol de tareas.

## Relacionados

- 602: de dónde sale el id.
- 744: `ops work`.
- 745: el piloto donde apareció.

## Cierre

Se hizo lo que el caso recomendaba: un comando. `ops machine <ops-root> [--json]` imprime el id de esta máquina, lo crea
y lo guarda en `ops.config.local.json` si falta, y dice qué archivo lo declara. Usa `machine(…, { create: true })` de
`engine/config/machine.js`, que ya tenía el candado (`engine/cli/machine.js`). `ops work` y `ops runs start` dejaron de
decir «lo genera el primer reclamo» y nombran `ops machine <raíz>`.

Recorrido del caso:

- **Fix propuesto, el comando:** hecho, con `--json` (`id`, `created`), registrado en `args.js` y en `ops help`, y
  documentado en `docs/public-api.md` y en el plan (§4).
- **Fix propuesto, la otra forma (que `ops work` lo cree):** se decidió que no, con la recomendación aceptada el
  2026-12-21: la primera corrida fallaría siempre, y una lectura no debería escribir.
- **Tradeoffs, un comando más:** sí, uno.
- **Tradeoffs, el id no expone nada nuevo:** no cambió qué se publica; el id sigue siendo el del 602.
- **Lo que el caso no preveía:**
  - La primera revisión encontró que `ops machine` escribía `ops.config.local.json` en cualquier carpeta, incluida la
    raíz de un repo de producto. Ahora se niega si falta `ops.config.json`, como `upgrade`.
  - El mensaje `unsaved` de `engine/config/machine.js` hablaba sólo del reclamo de hito; ahora nombra también la
    declaración de funciones.
  - Al cambiar el encabezado de `engine/config/machine.js` desapareció un par del trinquete del markdown
    (`docs/plans/large-teams.md` ↔ ese archivo), y se retiró de `prose-duplicates-baseline.json`.
  - **`created` mentía con dos a la vez.** El contraste corrió 15 rondas de dos `ops machine --json` simultáneos, y en
    7 los dos dijeron `created: true`. Las cinco rondas que yo había corrido no lo mostraron. La causa era calcularlo
    como «no había id al leer». Ahora `machine()` devuelve `created: true` sólo desde la rama que escribe bajo el
    candado, y `ops machine` usa eso. La prueba nueva corre seis pares, y se vio roja con el código anterior
    (`[{"created":true},{"created":true}]` con el mismo id). `test/cli/claims-machine.test.js` se ajustó al contrato
    nuevo: la segunda llamada devuelve `{ id }`, sin `created`.

**Probado:**

- **Línea de base:** `test/cli/machine-command.test.js` tiene seis pruebas. Cuatro estaban en rojo contra el motor
  anterior («Comando desconocido: machine» y el mensaje de `work`). Las otras dos se escribieron después, por las
  revisiones: la de negarse fuera de una instancia se vio roja por mutación, y la de la carrera, contra el código
  anterior al arreglo.
- **Banco real** `/var/tmp/cauce-bench-759r`, instancia sidecar de `init` sin árbol de tareas:
  - con el motor de `main` (`c51efcb9`), `ops work .` da exit 2: «lo genera el primer reclamo»;
  - con el nuevo, `ops machine .` crea `ebcd3c1dd7e8` y lo guarda;
  - con ese id se declararon máquina, cuenta y función, `check` dio exit 0 y `ops work` lanzó un runner real (ver el
    760);
  - `ops machine` sobre la carpeta de arriba, que no es instancia, da exit 2 sin escribir nada.
- **Dos a la vez:** en las 15 rondas del contraste, y en las cinco mías, los dos procesos devolvieron siempre el mismo
  id, el que quedó guardado. `created` fallaba en casi la mitad, y quedó arreglado (arriba).
- **Mutaciones**, sobre el código final, en una copia hecha con `ops copy` que corría en verde antes de mutar
  (`mut3.py` en el scratchpad), con respaldo y `diff`: sin `create`; `created` fijo; la ruta a declarar recortada; el
  mensaje viejo en `work` y en `runs start`; sin negarse fuera de una instancia; `created` también para el que esperó
  el candado; y sin `created` para el que escribe. Las ocho dan rojo y se restauraron.

**Sin probar:** dos máquinas distintas que comparten la carpeta de la instancia por red. El candado es un archivo
local, y no se midió sobre un sistema de archivos compartido.

### Lista de cierre

1. hecho: línea de base: las cuatro pruebas de `machine-command.test.js` en rojo contra el motor anterior, y
   `ops work` del motor de `main` en el banco, con su salida.
2. hecho: rama `fix/cases-759-762`.
3. hecho: las seis pruebas de `machine-command.test.js`: cuatro en rojo en la línea de base, la de fuera de una
   instancia por mutación, y la de la carrera contra el código anterior al arreglo. Las seis están en verde.
4. hecho: ocho mutaciones de lo que el caso cuida, en una copia en verde y sobre el código final; todas rojas y
   restauradas con `diff`. Ninguna sobrevivió.
5. hecho: quita el mensaje «lo genera el primer reclamo». La prueba afirma su ausencia en `work` y en `runs start`, y la
   mutación que lo devuelve la pone roja.
6. hecho: banco con instancia real de `init`, sin dobles. Lo viejo («lo genera el primer reclamo», exit 2, y ningún
   `ops.config.local.json`) se fue, y lo nuevo crea el id y deja que `ops work` lance.
7. hecho: el id se usó con un `claude` real lanzado por `ops work`, después del último cambio al código.
8. hecho: «Probado» enumera el banco, la concurrencia y las mutaciones; lo que no corrió está en «Sin probar».
9. hecho: dos `ops machine` a la vez: 20 rondas a mano, que encontraron el defecto de `created`, y la prueba de seis
   pares, que lo cuida.
10. hecho: quien llama a `machine()` (`claims-tree.js`, `planning/view.js`, `runs.js`, `work.js`) no cambió de firma;
    no queda «primer reclamo» en `engine/` ni en `docs/`; se actualizaron `public-api.md`, el plan y el baseline del
    markdown.
11. hecho: tres pasadas independientes. La primera pidió negarse fuera de una instancia, y lo del 760; la segunda
    encontró dos líneas de más de 120 y separar mensajes; la tercera aprobó sin bloqueos, y sus dos notas de texto
    se aplicaron. El contraste encontró el defecto de `created`; su arreglo tuvo una cuarta pasada, que aprobó: la
    prueba de la carrera dio verde 12 de 12 veces, y roja 5 de 5 con el cálculo anterior.
12. hecho: los comentarios nuevos de `engine/cli/machine.js` y el encabezado de `engine/config/machine.js`, uno por
    uno; el que contaba historia se sacó en la segunda pasada.
13. hecho: `npm run ci` con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 CAUCE_SKIP_READ_TRACE=1`.
14. hecho: este cierre recorre el fix, sus dos formas, los dos tradeoffs y lo que no se preveía.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y entrada en el CHANGELOG.
