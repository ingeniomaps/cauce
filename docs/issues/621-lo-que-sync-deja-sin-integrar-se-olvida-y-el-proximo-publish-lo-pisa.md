---
caso: 621
titulo: lo que sync deja sin integrar se olvida en el sync siguiente, no se ve, y el próximo publish lo pisa
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 621 — Una ruta que llegó cambiada de otra máquina y se retuvo se publica igual en el próximo `--now`, y pisa la otra versión

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: saca de la punta del árbol el trabajo que la misma persona
publicó desde otra máquina. Queda en el historial, y nada lo señala después del primer sync, que sí lo dijo. Nadie lo
va a ir a buscar al `git log`, y para quien lee el árbol es trabajo perdido, que es lo que refuta el plan (§2: «ningún
trabajo perdido, también con la misma persona en dos máquinas»). Es
además el párrafo de `ops context` que sigue a la 1c (`docs/plans/large-teams.md:641-643`), que vino del 590 («si se
acumula, `ops` lo tiene que mostrar»). Va antes que el 610, porque el cierre del día haría solo lo que hoy hace un
`--now` a mano.

## Resumen

§7: «Si el archivo cambió en las dos [máquinas], `sync` no elige: deja la versión local sin publicar, publica el resto y
lo dice; la persona lo junta a mano». El 590 lo hace **en la corrida que lo encuentra**: la ruta sale en `kept`, el
índice queda con lo publicado y el disco con lo local. El 598 la deja afuera del commit **de esa misma corrida**. Nada
lo guarda, así que en el sync siguiente:

- `integrate` da «al día», y la ruta retenida ya no se nombra en ningún lado;
- `ops context` no la mostró nunca;
- el próximo `--now` la ve como un cambio local más y **publica la versión de esta máquina**, que saca la de la otra de la punta de `tasks`.

Lo mismo vale para la otra forma de `kept` que el 590 lista, una carpeta que llegó donde había un archivo. Lo que el
índice perdió (`staged`) no se reprodujo en esta corrida: queda como «no reproducido», y el fix lo trata igual sólo en
`context`. Lo apartado por un sync que murió (`leftovers`) es otra cosa, porque ya se nombra en cada sync y nunca se
publica (abajo). Lo único que le falta es aparecer en `context`.

## Reproducción

Banco de dos máquinas de `ana`, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

1. La máquina 1 suma la tarea `local` a `people/ana/backlog/propio.md`, sin publicar.
2. La máquina 2 suma la tarea `remoto` al mismo hito y la publica con `--now`.
3. La máquina 1 corre `ops tasks sync`, `ops context`, otro `ops tasks sync` y `ops tasks sync --now`.

## Síntoma

```
$ ana en m1: ops tasks sync
✓ árbol de tareas integrado: 4e148ffd..e539bc31, 0 ruta(s) al día
  ! llegaron y no quedaron así en disco (lo publicado está en el índice; juntalas a mano):
    people/ana/backlog/propio.md (modificada en esta máquina)
(exit 0)
$ ana en m1: ops context (todo)
TASK   sumar [lite]  service: api  hito: propio
ACEPT  anda.
WIP    idle
CLAIM  libre — tomala con `ops claim <planning> sumar`
RULES  planning/rules/system/…
(exit 0)
$ ana en m1: segundo ops tasks sync
✓ el árbol de tareas ya estaba al día
(exit 0)
git status del árbol en m1: " M people/ana/backlog/propio.md\n"
$ ana en m1: ops tasks sync --now
✓ publicado en el árbol de tareas: 86c93235, 1 ruta(s)
(exit 0)
el bare tiene la tarea de m2 (remoto): false; la de m1 (local): true
```

La tarea `remoto`, que la máquina 2 había publicado, ya no está en la punta de `tasks`. El `--now` no dijo nada. En el
historial sigue: `git log -p` la muestra agregada por un commit y quitada por el siguiente, y los dos salen con el
mismo mensaje, `publish ana: 1 milestone`. `ops check` en la máquina 1 da verde.

Un `leftover`, en cambio, no se pierde. Con un `.cauce-sync-x` apartado a mano en `people/ana/notes/`:

```
$ sync 1
✓ el árbol de tareas ya estaba al día
  ! quedaron apartados de un sync anterior: people/ana/notes/.cauce-sync-x; miralos y borralos a mano
$ sync 2
… la misma línea …
$ sync --now
✓ no había nada propio que publicar
  ! quedaron sin publicar:
    people/ana/notes/.cauce-sync-x (la apartó un sync que se cortó y es lo que tenías en disco: miralo y borralo a mano)
bare lo tiene: false
```

`tasks-sync.js:320-321` lo recalcula en cada sync, y `tasks-publish.js:155` lo deja afuera siempre.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/tasks-sync.js:280-283`: `kept` es parte de lo que devuelve **una** llamada a `integrate`. No se escribe en
  ningún lado. Lo mismo `staged`. Los `leftovers` no hace falta guardarlos, porque se recalculan cada vez.
- `engine/cli/tasks-publish.js:146` y `:169`: `select` deja afuera sólo lo de `integrated.kept`, el de la integración
  de esa misma vuelta. En la vuelta siguiente la ruta no está en `kept`: su base es el `HEAD` nuevo, que ya tiene la
  versión de la otra máquina, y el disco difiere, así que es un cambio propio más.
- `engine/cli/tasks-sync.js:357-360` (`report`): se imprime una vez, en la salida de ese sync.
- `ops context` (`engine/cli/planning.js:106`) no lee nada del sync.

## Fix propuesto

1. **Lo retenido queda escrito** (R28) en `<git-dir>/cauce-sync.kept`, por máquina: por cada ruta, el `code` y el `why`
   del 590, la fecha y el blob publicado contra el que divergió. `integrate` suma lo nuevo y saca lo resuelto. Una ruta
   está resuelta en dos casos:
   - el disco quedó igual a lo publicado: la persona tomó la otra versión;
   - la persona lo declara con `ops tasks sync --resolve <ruta>`, después de juntar las dos.

   Los `staged` van al mismo archivo, con su propio `code`. Los `leftovers` no, porque ya se recalculan.
2. **`publishOwn` no publica una ruta retenida** mientras siga en el archivo, aunque esa vuelta no la haya traído. La
   deja en `left` con `code: 'kept'` y un `why` que dice qué hacer: «llegó cambiada de otra máquina el 2026-11-29:
   juntala y corré ops tasks sync --resolve people/ana/backlog/propio.md». Lo demás sale.
3. **`ops context` la muestra mientras siga**: `KEPT   people/ana/backlog/propio.md (modificada en esta máquina, desde
   2026-11-29): juntala a mano`. También los `leftovers` y los `staged`, con el `git cat-file -p` que ya da el 590.
4. **`--resolve <ruta>`** saca la ruta del archivo y no publica nada. Lo junto sale con lo próximo que se publique.

Sin la clave `tasks`, nada de esto corre.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| lo retenido no se escribe | «después de una ruta retenida, un segundo sync y un --now no la publican, y la punta de `tasks` conserva la versión de m2» (la reproducción de arriba) |
| `select` mira sólo el `kept` de la vuelta | la misma |
| `context` no lee el archivo | «context nombra la ruta retenida en un sync posterior» |
| tomar lo publicado no la libera | «con el disco igual a lo publicado, la ruta sale del archivo» |
| `--resolve` publica | «--resolve no mueve el bare» |
| `--resolve` no la libera | «después de --resolve, --now publica lo junto» |
| un `leftover` no se muestra en `context` | «un `.cauce-sync-*` apartado sale en context hasta que se borra» |

La primera fila es la aserción de ausencia de R29: lo que desaparece hoy es la versión de la otra máquina, y lo que se
asevera es que siga en la punta de `tasks`.

## Decisiones

1. **Decidido el 2026-11-29: una ruta retenida se resuelve con `ops tasks sync --resolve <ruta>`, y se libera sola
   cuando el disco queda igual a lo publicado.** La otra forma, darla por resuelta cuando el disco cambia otra vez,
   la cerraría un agente que sigue editando el archivo sin saber nada. La liberación automática no puede perder nada:
   es la versión que ya está en el remoto.

## Tradeoffs

- **Una ruta retenida que nadie junta** no se publica nunca. El 610 no la vuelve a intentar (su decisión 4), y
  `context` la muestra todos los días. Es la dirección segura: no publicar antes que pisar.
- **El archivo de estado es por máquina** y vive en el git-dir. Un `git worktree remove` y volver a montar lo pierde, y
  con él las retenciones. Lo que queda en disco sigue modificado, y un `--now` lo publicaría. Se avisa en la guía.
- **Retroceso posible**: `select` y `integrate` son el centro del 590 y el 598. `tasks-sync.test.js`,
  `tasks-disk.test.js` y `tasks-publish.test.js` tienen que seguir verdes, y la salida de un sync sin nada retenido es
  la de hoy, lado a lado.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`. La sonda era para el párrafo de `ops context`. El
`--now` del final se agregó para ver qué pasaba con lo retenido, y fue el que lo pisó.

## Relacionados

- 590, `kept` y `report`; su Tradeoff 2 mandó a la 1c la otra mitad.
- 598, `select`, que la deja afuera sólo en la vuelta que la trae.
- 610, el cierre del día, que haría solo el `--now` de la reproducción: va después de éste.
- 602, dos máquinas de la misma persona.
