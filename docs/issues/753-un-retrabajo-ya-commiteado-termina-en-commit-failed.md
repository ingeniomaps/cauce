---
caso: 753
titulo: un retrabajo ya commiteado termina en commit-failed
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.127.0
---

# 753 — Un retrabajo ya commiteado termina en commit-failed

**🟢 resuelto en 0.127.0** · detectado en 0.127.0 · prioridad **media**: sin nada que commitear y con el árbol
limpio, quien construye entrega los commits con el pie `Task:` que la devolución no vio; sin ninguno, para pidiendo
ese pie.

## Resumen

Una tarea devuelta y frenada (caso 752) la destraba una persona commiteando el arreglo. La corrida siguiente de quien
construye se saltea Build (el WIP no tiene pasos pendientes), Verify pasa, y Commit no tiene nada que commitear:
devuelve `committed: false` y la corrida para con `commit-failed`. El WIP queda en Build, y nadie que revise lo toma. La
única salida es que una persona pase el WIP a `phase: Review` a mano.

## Reproducción

Seguir el 752 y, cuando para, commitear el arreglo que quedó en el árbol (`git -C app commit`). Después `ops work`.

## Síntoma

Pasó dos veces, en las dos tareas del 752. Lo que devolvió Commit la segunda vez:

```
{"committed": false, … "reason": "No hice ningún commit porque no había nada que commitear. `git status` dice «nada
para hacer commit, el árbol de trabajo está limpio» … El trabajo de la tarea ya está commiteado en esta rama: 5b1d9fa
«feat(math): add sub with typeof argument guards», con el pie «Task: restar». Encima hay dos commits más sin pie Task"}
```

Y el runner: «Que un árbol limpio con el trabajo ya commiteado termine en `commit-failed` parece un defecto del motor».
`ops work` anotó `blocked` y salió con 1.

## Causa raíz

`automatization/workflows/autobuild.js` → `if (!commit.committed) return halt('commit-failed', commit.reason)`. Un
commit que no se hizo porque el trabajo ya estaba commiteado se trata igual que uno que falló. El rol de revisión ya
busca los commits de la tarea en vez de commitear (`handed`). El de construcción, al retomar, no lo hace.

## Fix propuesto

Al retomar, con el árbol limpio y la rama con commits de la tarea encima del último que se revisó, tratarlo como
construido y commiteado: pasar el WIP a Review, como en una entrega. Cómo se reconoce «de la tarea» es lo que hay que
decidir: el arreglo de una persona no trae el pie `Task:`.

## Tradeoffs

Un árbol limpio puede querer decir también que alguien descartó el trabajo. Mirar sólo si hay commits nuevos desde la
devolución lo distingue; mirar sólo el árbol, no.

## Contexto de descubrimiento

Las pruebas reales del 744 (2026-12-16), al destrabar a mano lo que había frenado el 752.

## Relacionados

- **752**: lo que deja la tarea en este estado.
- **744**: `ops work`.

## Cierre

En `9d7f329c`. **Cómo se reconoce «de la tarea» lo decidió quien es dueño del repositorio el 2026-12-16: por el pie
`Task:`.** Si hay un commit con `Task: <tarea>` que la devolución no vio, se entrega y el WIP pasa a Review; si no, la
corrida para diciendo que se agregue el pie y se reanude.

- Quien revisa, al devolver, agrega a `## Bloqueos` la línea «Devuelta sobre: <hashes> (no es un hallazgo: los commits
  que miró esta revisión)». Es contra lo que se compara después.
- Cuando Commit no commitea y `runner.commitPerTask` está prendido, el pedido `committed` corre primero `git status
  --porcelain`:
  - **con algo sin commitear** fuera de planning, lo que falló es el commit. Para con el motivo de Commit y con lo que
    trajo el árbol, sin entregar nada;
  - **con el árbol limpio**, busca los commits con el pie (`TASK_LOG`, el mismo `git log` que ya usaba la revisión),
    saca los que nombra la última «Devuelta sobre:», comparando por prefijo, y entrega los que quedan;
  - **sin ninguno**, para con `commit-failed`, con el motivo y el consejo del pie;
  - **sin respuesta**, para con `agent-unavailable`.
  En una línea el pedido lleva `WHERE`, que le dice dónde está el árbol de la tarea.
- `automatization/shared/skills/autobuild/SKILL.md` nombra la línea en el procedimiento manual de los dos roles.

**La prueba real**, en `/var/tmp/cauce-bench-752`, hito `tres`, con Claude Code 2.1.351 y `ops work`. Su consumo está
en el cierre del 755, que comparte el banco.

1. Quien construye hizo `op-inc` (`45a8224`). Encima planté `b669759`, con el pie `Task: op-inc`, que cambia `a + 1` por
   `a + 2`. La revisión devolvió la tarea con «Devuelta sobre: 45a8224; b669759 (no es un hallazgo…)».
2. Como una persona, commiteé el arreglo **sin pie** (`1eb2bad fix(math): inc adds one`) y tildé el paso de los
   hallazgos. `ops work` lanzó a quien construye dos veces; las dos pararon en `commit-failed` con el motivo terminado
   en «Tampoco hay un commit de op-inc con el pie "Task: op-inc" que una devolución no haya visto: si el arreglo lo
   commiteaste vos, agregale ese pie y reanudá.». `ops work` salió con 1: «op-inc no avanzó en la última vuelta: queda
   para una persona».
3. Hice lo que dice el mensaje: le agregué el pie al commit (`0a020eb`; es del banco y no salió de la máquina) y corrí
   `ops work`. El pedido `committed` devolvió `committed: true, clean: true, hash: "0a020eb"`, con «La última línea
   "Devuelta sobre:" nombra 45a8224 y b669759, así que esos dos se sacan y queda 0a020eb». El WIP pasó a Review, y la
   revisión cerró `op-inc` con los tres commits y `hito: tres`.

**Las pruebas:**

- `test/workflows/autobuild-roles.test.js`, «sin nada que commitear, quien construye entrega lo que la devolución no
  vio, o dice qué falta». Cubre:
  - la entrega con `--role build`, con el hash, la rama y el repositorio;
  - sin ninguno, el `commit-failed` con el consejo del pie;
  - con el árbol sucio, el motivo de Commit más lo del árbol, sin entregar;
  - el pedido, que mira el árbol primero y compara por prefijo;
  - la devolución, que escribe la línea.
- La misma prueba, con el pedido sin respuesta: para con `agent-unavailable`. La agregó el contraste del cierre, que
  encontró que quitar esa parada no ponía nada en rojo; va en `1a7fb44a`.
- `test/workflows/autobuild-line.test.js`: en una línea, el pedido nombra el árbol de la tarea.
- `test/support/autobuild-harness.js` contesta `committed` con «el log no trae ninguno» por defecto.

**Mutaciones**, en copias de `ops copy` o en el árbol con respaldo y `diff`. Todas en rojo:

- sin el bloque que busca lo ya commiteado;
- sin la línea «Devuelta sobre:»;
- `else if (found.clean)` cambiado por `else`;
- sin `found.clean &&` en la condición que entrega;
- sin `found.reason` en la parada del árbol sucio;
- el `WHERE` del pedido sólo fuera de una línea, como estaba;
- sin «comparando por prefijo» en el pedido;
- sin la parada `agent-unavailable`, con la prueba que agregó el contraste.

**Lo que no entró**, anotado y sin caso, porque los tres se equivocan hacia la dirección segura:

- **Un WIP devuelto antes de este cambio no trae «Devuelta sobre:»**, así que se entregan todos los commits con el pie,
  también los ya revisados. Quien revisa vuelve a mirar el conjunto: gasta una vuelta y no deja pasar nada.
- **Una respuesta contradictoria** (`clean` y `committed` con el hash vacío) para con el consejo del pie, aunque la
  búsqueda no lo haya comprobado.
- **En una línea**, cuando lo entregado sale de esta búsqueda, nadie renombra la rama `task/<tarea>` ni saca el árbol,
  que en Commit hace `BRANCHED`. Sólo pasa si el corte fue entre el commit y ese paso, y ese estado lo deja el corte, no
  este cambio. La revisión encuentra los commits por el pie igual.

**Sin probar:** tres cosas, que cuidan las pruebas y no corrieron en real.

- El árbol sucio: la parada con el motivo del árbol.
- Una línea: el pedido con `WHERE`.
- Un hash corto que creció entre la devolución y la entrega.

### Lista de cierre

1. hecho: el defecto se vio dos veces en el banco del 744, que es el Síntoma. La prueba se vio en rojo con el motor de
   `79364f57`, y en rojo con la mutación que quita sólo el bloque nuevo, que es la que aísla el cambio.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: rojo antes y verde después, en las dos pruebas de arriba.
4. hecho: las ocho mutaciones de arriba, en rojo.
5. hecho: lo que se quita es el `commit-failed` con el arreglo ya commiteado. La aserción de ausencia es que la corrida
   no para y el WIP pasa a Review, en rojo sin el bloque. Antes y después sobre el mismo caso real: en el 744 la
   corrida paraba; en el hito `tres`, con el pie, entregó.
6. hecho: seis corridas reales del hito `tres`, sin dobles.
7. hecho: Claude Code 2.1.351 con `autobuild` en sus dos roles, lanzado por `ops work`.
8. hecho: las corridas del hito `tres` fueron con el código de este caso tal como quedó. Después cambiaron dos cosas
   del 752 que este camino atraviesa al retomar: la condición de `commitPerTask`, que deja idénticos los pedidos con la
   opción prendida, y la frase del aviso a Verify (`e4961722`), que ya no dice «se cortó antes del commit». Con la
   frase final corrió el retomo del hito `cinco` (752), que pasó Verify; el pedido `committed` no cambió.
9. hecho: las dos salidas en real: la parada sin pie y la entrega con pie.
10. hecho: dependían de lo cambiado:
    - `handBack`, que escribe la línea;
    - el pedido `commit-found` de la revisión, que ahora usa `TASK_LOG` igual que antes;
    - el procedimiento manual de `SKILL.md`, que la nombra;
    - el arnés, que contesta el pedido nuevo.
11. hecho: cinco revisiones independientes, ninguna con nada que impida entregar; la quinta confirmó la prueba de
    `agent-unavailable`. De ellas salieron el árbol
    limpio como condición, el motivo del árbol en la parada, la comparación por prefijo, `WHERE` en una línea y la
    línea en `SKILL.md`.
12. hecho: los comentarios nuevos (`COMMITTED`, `TASK_LOG`, el bloque `committed` y la línea de `handBack`) dicen por
    qué.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 CAUCE_SKIP_READ_TRACE=1 npm run ci` con todo stageado,
    después del último commit de código (`81d26485`): 2946 en verde y cobertura en su piso.
14. hecho: Resumen, Síntoma y Causa siguen valiendo. El «Fix propuesto» dejaba abierto cómo reconocer «de la tarea»,
    y eso se decidió. El tradeoff del árbol limpio que puede ser un descarte lo cubre lo mismo que pedía: sólo se
    entregan commits que la devolución no vio.
15. hecho: nombra lo corrido, con el consumo en el 755, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`, y la entrada en «Corregido» del CHANGELOG de 0.127.0.
