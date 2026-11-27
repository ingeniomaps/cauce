---
caso: 601
titulo: quien revisa no puede cerrar una tarea del árbol que construyó otra persona
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 601 — El cierre de quien revisa no existe en el árbol, y la revisión sólo se ve desde la máquina de quien construyó

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es parte del punto 7 de la fase 1b del plan de equipos
grandes (`docs/plans/large-teams.md`, §13), y una decisión tomada (§14, «Quien revisa cierra con `reviewer`»). Sin él,
`autobuild --role review` entre dos personas no cierra nada.

## Resumen

§7 («El cierre de quien revisa») dice que quien revisa crea la entrada de `done/` de una tarea en Review con `owner` de
quien tiene el hito y `reviewer` propio, y la publica como excepción declarada. Hoy `ops done` sólo cierra lo que está en
la vista de quien lo corre, así que la tarea del hito personal de otra persona no existe para quien revisa; y la marca de
que una tarea está en Review vive en el `wip/` de quien construyó, que es local (§6: `wip/` queda local).

## Reproducción

La receta del banco del 592, sin agregados (`dividir` está en `people/ana/backlog/propio.md`), desde
`/var/tmp/cauce-b592/acme-ops`. Motor de `feat/large-teams` en `56245dc6`, repetido sobre esa receta el 2026-11-27.
`ana` reserva `dividir` de su hito personal, y `beto`, en la misma máquina y el mismo árbol, intenta cerrarla, soltarla
y tomarla:

```
$ CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r3 ops claim planning dividir
✓ dividir tomada por ana
$ CAUCE_OWNER=beto@example.com CAUCE_RUNNER=r3 ops done planning dividir --fields ../campos.txt
dividir no está en la cola ni en done/: no hay qué cerrar.                (exit 2)
$ CAUCE_OWNER=beto@example.com CAUCE_RUNNER=r3 ops release planning dividir
dividir no está tomada por nadie.                                         (exit 2)
$ CAUCE_OWNER=beto@example.com CAUCE_RUNNER=r3 ops claim planning dividir
dividir no está en BACKLOG: sólo se toma trabajo ya promovido.            (exit 2)
```

Y lo que `check` dice de una reserva que quedó sobre una tarea ya cerrada: `ana` cierra `dividir`
(`CAUCE_RUNNER=r3 ops done planning dividir --fields ../campos.txt`, que suelta su reserva), y se vuelve a escribir a
mano `people/ana/claims/dividir.md` (`task: dividir`, `owner: ana`, `runner: r3`), que es lo que quedaría si quien
cierra fuera otra persona:

```
$ CAUCE_OWNER=ana@example.com ops check planning
✓ planning válido: 1 épica(s), 0 tarea(s) en cola, 0 terminada(s)
(exit 0)
```

Con un hito de equipo pasa antes: `ops done` se niega con «es de un hito compartido del árbol de tareas … esta versión
todavía no lo hace» (`tree-writes.test.js:176-186`), lo que resuelve el 592.

## Síntoma

Quien revisa la tarea de otra persona no la ve, ni para cerrarla ni para soltar su reserva.

## Causa raíz

- `engine/cli/done.js:68-72`: la tarea se busca en `state.milestones`, que es la vista de quien corre (`V.scopes`,
  `engine/planning/view.js:83-94`: sólo `people/<yo>/`, sus equipos y lo global).
- `engine/cli/done.js:104`: el `owner` de la entrada es `V.ownerOf(milestone)`, la carpeta del hito; no hay campo
  `reviewer` (no está en el vocabulario de la entrada que el 568 amplió con `owner`).
- `engine/cli/claims.js:153-157`: soltar una reserva de una tarea ya en DONE lo admite cualquiera (caso 412), pero sólo
  sobre las reservas que la vista lee (`view.js:121-126`), que no incluyen las de otra persona.
- La revisión: `autobuild --role review` toma la tarea que dejó en `phase: Review` el WIP de la misma sesión
  (`automatization/workflows/autobuild.js:1089-1106`: «Quien revisa usa el mismo id que quien construyó»), y ese WIP está
  en `planning/wip/` de la máquina de quien construyó.

## Fix propuesto

Lo decidido (§7 y §14):

1. **`ops done --reviewer`**, explícito (decisión 2), busca la tarea en el árbol entero, con el lector del
   593, y escribe `done/<slug>.md` con `owner` = quien tiene el hito (la carpeta de un hito personal, o el `owner` del
   reclamo de un hito compartido, caso 592) y `reviewer` = la clave de quien revisa. La comprobación de integridad es que
   `owner` sea quien tiene el hito, no quien escribió el archivo (§7).
2. **La reserva ajena** (`people/<otro>/claims/<slug>.md`) no la toca quien revisa: no está en la tabla de §7 como
   excepción, y la tarea deja de ofrecerse por estar en `done/`. La suelta su dueño. Mientras tanto **nada lo dice**:
   `check` lee sólo las reservas de ops (`engine/cli/validate.js:199`, `CL.read(root)`), así que el aviso «ya está en
   DONE» (`engine/planning/claims.js:136-137`) no corre sobre las del árbol —medido arriba: `✓ planning válido`—; lo
   avisará `check` cuando lea el árbol (589). La reserva tampoco bloquea al runner, porque `holding` excluye lo cerrado
   (`engine/cli/claims.js:66-67`).
3. **Se publica en el momento** por el canal del 593 (`publishOwn` del 598, `reason: 'waits'`: es una excepción
   declarada a la tabla de §7 y la está esperando quien construyó). La que deja pasar esa ruta es la excepción
   `done-reviewer` de `publishable` (598), y sólo con `reviewer` propio y `owner` de quien tiene el hito.
4. **`reviewer` entra al vocabulario de la entrada**, opcional y escrito sólo por el motor, como `owner` en el 568.
5. **Pasar a Review publica en el momento** (decisión 1): la reserva `people/<yo>/claims/<slug>.md` gana `phase: review`,
   la rama `task/<slug>` y el enlace al PR del producto, y eso es una fila más de «algo que otro espera» en la tabla de
   «Cuándo publica» (§8). El código viaja como hoy: quien construyó empuja `task/<slug>` y abre el PR con la autorización
   de siempre (`runner.allowPush` o la orden de la persona, R10); no hay canal de push nuevo. Quien revisa lee el PR y, al
   aprobarlo, cierra con `ops done --reviewer`.
6. **Sin `--reviewer`**, una tarea ajena se niega diciendo de quién es (decisión 2).

**Sin la clave `tasks`**, `ops done` es el de hoy, lado a lado; `--reviewer` sin modo de tareas se niega con exit 2.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `owner` sale de quien escribe en vez de quien tiene el hito | «beto cierra la tarea de ana: la entrada dice `owner: ana` y `reviewer: beto`» |
| la búsqueda vuelve a la vista de quien corre | «beto ve la tarea del hito personal de ana para cerrarla» |
| `done-reviewer` deja pasar una entrada de `done/` ajena sin `reviewer` propio | «una entrada con `reviewer` de otra persona no se publica» |
| quien revisa borra la reserva ajena | aserción de presencia (no se quita nada): `people/ana/claims/dividir.md` sigue después del cierre de beto |

### Decisiones

1. **Decidido el 2026-11-27: una tarea en Review se ve desde otra máquina por la reserva y el PR del producto.** Pasar a
   Review publica en el momento: la reserva `people/<yo>/claims/<slug>.md` gana `phase: review`, la rama y el enlace al
   PR, y es una fila más de «algo que otro espera» en la tabla de §8. El código viaja como hoy: quien construyó empuja
   `task/<slug>` y abre el PR con la autorización de siempre (`allowPush` o la orden de la persona, R10). Quien revisa lee
   el PR y, al aprobarlo, cierra con `ops done --reviewer` (excepción `done-reviewer` del 598). La razón: publicar sólo
   `phase: review` y el nombre de la rama no le da a quien revisa el commit, porque la rama del producto es local y
   `autobuild` nunca empuja (`automatization/workflows/autobuild.js:23`, «sin push», y `:591`, «Nunca hagas push»); y
   dejar la revisión entre personas fuera del modo de tareas dejaría la decisión de §14 sin uso. **No se empuja solo**:
   eso abriría un push automático al repositorio del producto, que R10 y el plan cuidan. **Costo dicho:** sin PR, la
   revisión entre personas no se puede; queda local, como hoy. Cambia §8 y el `--role review` de `autobuild`.
2. **Decidido el 2026-11-27: `--reviewer` es explícito.** Deducirlo («quien cierra no es quien tiene el hito») haría que un
   `done` equivocado sobre una tarea ajena escribiera una entrada de revisión sin que nadie lo pidiera. Sin `--reviewer`,
   una tarea ajena se niega diciendo de quién es.

## Tradeoffs

- **Escritura sobre lo ajeno**: es la única excepción que este caso agrega a la tabla de §7, y se declara sola (R27).
  El riesgo es que el staging la deje pasar sin `reviewer`; lo cubre la tercera mutación.
- **Leer el árbol entero** en el cierre: el mismo costo que el 593, con el mismo lector.
- Retroceso posible en `autobuild --role review` dentro de una misma máquina, que hoy anda: se comprueba con
  `test/workflows/autobuild-roles.test.js` en verde y, por la decisión 1, con una corrida real (unos USD 7, preguntada
  antes).
- **Sin PR no hay revisión entre personas**: es el costo de la decisión 1, dicho; la revisión queda local, como hoy.

## Contexto de descubrimiento

Redacción de los casos de la fase 1b del plan de equipos grandes, 2026-11-27. Sale del 593 porque pide otra decisión
(cómo se ve una revisión entre máquinas) y otra prueba.

## Relacionados

- 568 (`owner` en la entrada), 412 (soltar una reserva de una tarea ya cerrada), 430 (los roles de `autobuild`).
- 592 (de quién es un hito compartido, y la receta del banco), 593 (el lector del árbol y el canal de publicación), 598
  (`publishOwn` y la excepción `done-reviewer` de `publishable`), 589 (`check` sobre el árbol, que es quien va a avisar
  la reserva sobre una tarea cerrada).
- 600, de la misma tanda.
