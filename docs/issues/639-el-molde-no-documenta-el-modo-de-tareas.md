---
caso: 639
titulo: el molde no documenta el modo de tareas, y lo que dice de equipos grandes lo contradice
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 639 — El molde no documenta el modo de tareas, y lo que dice de equipos grandes lo contradice

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la fase 5 del plan de equipos grandes
(`docs/plans/large-teams.md`, sección 13). Sin ella, una instancia que prende la clave `tasks` no tiene dónde leer
cómo se trabaja, y el molde le dice lo contrario de lo que el modo hace.

## Resumen

Las fases 1 a 4 construyeron el modo de tareas (casos 566 a 638). Lo que una persona tiene que saber para usarlo
quedó en tres lugares que una instancia no lee: el plan, los cierres de los casos y la ayuda del CLI. Y el molde, que sí
viaja a cada instancia con `upgrade`, dice cosas que en el modo de tareas dejan de valer:

- `template/planning/delivery/teamwork.md`, «Cuando el equipo crece o se achica», recomienda para más de 20 personas
  «una instancia por equipo o por dominio» y abre con «No se escala por archivo: se escala por instancia». El plan
  decidió lo contrario (sección 1) y pidió que la reescritura diga que es una reversión y por qué.
- El mismo archivo dice que un reclamo viejo se suelta «borrando el archivo de `claims/` a mano»; en el modo de
  tareas lo suelta quien lidera con `ops release` (caso 618).
- `template/planning/PROTOCOL.md`, paso 13, dice de `ops done` «No commitea.»; en el árbol publica en el momento el
  cierre que otra persona espera (sección 8 del plan).
- `template/AGENTS.md` dice «un subagente no publica con ningún permiso»; en el árbol `claim`, `done` y `review` publican
  también desde un subagente (R10, caso 629).
- `template/planning/claims/README.md` no nombra `ops review` ni los campos `phase`, `branch` y `pr` de la reserva
  (caso 601), ni dónde vive la reserva en el modo de tareas.
- `ops review-take` y `/autobuild --role review --task` los dicen sólo la ayuda del CLI y la parada
  `review-not-ready` (caso 605); `teamwork.md` y el paso 12 de `PROTOCOL.md` no los nombran.

## Reproducción

Línea de base guardada en el scratchpad de la sesión (`f5/base/`, copias de los cinco archivos en `113ff782`).

```
$ grep -n "se escala por instancia\|una instancia por equipo" template/planning/delivery/teamwork.md
300:**No se escala por archivo: se escala por instancia.** Los umbrales no son leyes; son el momento de mirar.
307:| 20+ | una instancia por equipo o por dominio | la coordinación pasa a ser entre instancias, que es `multi-repo.md` |
$ grep -rln "ops tasks\|people.json\|review-take\|offboard" template/planning template/AGENTS.md
template/planning/rules/system/commits.md
$ grep -n "No$" template/planning/PROTOCOL.md
104:    critique, y decisions si hubo alguna—, y acept, fecha y lane los lee del disco; si algo está mal no escribe nada. No
$ grep -n "un subagente no publica con ningún permiso" template/AGENTS.md
306:`runner.pushToLiveBranches`, y un subagente no publica con ningún permiso. Sin la llave, pasa el push
$ grep -n "a mano" template/planning/delivery/teamwork.md | grep -i claims
311:soltarlo es borrar el archivo de `claims/` a mano — `ops release` se niega a
```

Del modo de tareas, el molde nombra sólo el canal de R10 (`rules/system/commits.md`): ni `people.json`, ni
`ops review-take`, ni `ops offboard`, ni cómo se prende.

## Fix propuesto

1. **Una guía del modo**, `template/planning/delivery/tasks.md`, con lo que la sección 13 del plan enumera para la
   fase 5: prenderlo (la clave, el registro de personas, `init`, `migrate`), las carpetas y quién escribe qué, reclamar
   y reservar, cuándo se publica (en el momento, el cierre del día, el hook), lo que muestra `context`, la revisión por
   otra persona, pedirle algo a otra persona, los reclamos viejos, dos máquinas, lo que no se hace a mano, consolidar,
   el archivo personal, la baja de una persona, el ritmo de commits, el CI y el modelo de amenaza.
2. **`teamwork.md`:** la tabla de tamaños pasa a recomendar, desde 20, una instancia con el árbol de tareas, diciendo
   que es una reversión, por qué y qué alternativa se descartó; el reclamo viejo dice las dos mecánicas; y la revisión
   por otra persona nombra `review-take` y `--role review --task`.
3. **El molde que dice lo contrario:** `PROTOCOL.md` (pasos 12 y 13), `template/AGENTS.md` (el subagente) y
   `claims/README.md` (la reserva en el árbol, `ops review` y sus campos), cada uno con la variante del modo de tareas.
4. **La guía se registra** donde el molde lista lo suyo: el mapa de `delivery/README.md` y la lista de archivos del
   molde de `engine/core/ownership.js`, para que `upgrade` la actualice.

## Tradeoffs

- Todo esto baja a cada instancia con `upgrade`, también a las que no prenden el modo. Lo que se cambia en los archivos
  que ya existían va como variante —«con el árbol de tareas, …»—, y lo de siempre queda dicho igual: se prueba con el
  texto de antes y el de después lado a lado (R29, sección 11 del plan).
- Una guía larga que repite mecanismos envejece con cada cambio del motor. La guía dice qué hace cada comando y no cómo:
  el cómo está en el encabezado de cada archivo del motor.
- Cada afirmación de mecanismo de la guía se contrasta contra el código (R14, R24), no contra el plan.

## Contexto de descubrimiento

La fase 5 del plan, tomada el 2026-12-04 después de cerrar la fase 4.

## Relacionados

- 598, 601, 605, 610-624, 629, 630, 633: los casos cuyo enunciado o cierre dejó algo «para la guía».

## Cierre

Construido en `feat/large-teams` sobre `113ff782` el 2026-12-04.

- **Fix, punto 1.** Hecho: `template/planning/delivery/tasks.md`, con las secciones que la fase 5 del plan enumera.
  Se hizo distinto en una cosa: la guía no describe «dos máquinas» como sección propia; va dentro de «Tomar trabajo»
  (`--here`, el hito personal sin máquina) y de «Lo que no se hace a mano» (lo retenido por worktree). Cada afirmación
  de mecanismo se contrastó contra el código y no contra el plan (`f5/contrast-docs.md`): 19 imprecisas, ninguna falsa;
  entre ellas, que en sidecar el árbol «pasa a un repositorio propio» (el código no lo admite: `view.js:64-69`), la línea
  `KEPT` que faltaba, `SYNC` que refleja sólo el sync del hook, y que una acción para otra persona en un equipo que no es
  el suyo se publica y no la ve.
- **Fix, punto 2.** Hecho: la fila «20+» de `teamwork.md` recomienda la misma instancia con el árbol, y un párrafo dice
  que es una reversión, los dos costos de la recomendación vieja y la alternativa descartada (que la cola leyera entre
  instancias). El reclamo viejo dice las dos mecánicas, y la revisión entre máquinas nombra `ops review`,
  `review-take` y `--role review --task`. Además, el reparto por tarea remite a «Tomar trabajo» de la guía.
- **Fix, punto 3.** Hecho: `PROTOCOL.md` pasos 12 y 13, `template/AGENTS.md` (el subagente), `claims/README.md` (la
  reserva en el árbol, `ops review` y sus tres campos). La 2.ª revisión encontró tres pasajes más de `AGENTS.md` que el
  caso no nombraba —el reclamo que se commitea y empuja, la rama de trabajo del estado de planning y la deuda del punto
  4 de la definición de terminado— y la 3.ª, el punto 5 (`planning/done/`): los cuatro llevan su variante.
- **Fix, punto 4.** Hecho: fila nueva en el mapa de `delivery/README.md` y `planning/delivery/tasks.md` en la lista de
  `engine/core/ownership.js`.
- **Tradeoff, lado a lado (R29).** `f5/sidebyside639.out`: contra la base, lo único que se quita es la frase «No se
  escala por archivo: se escala por instancia», la fila «20+» vieja y seis finales de oración que siguen con la variante
  del árbol —uno en `teamwork.md`, uno en `PROTOCOL.md` (donde además «El estado de planning» pasa a «Sin el árbol, el
  estado de planning») y cuatro en `AGENTS.md`—; el resto del texto de antes queda igual. Regenerado sobre la versión
  final. `delivery/README.md` y `claims/README.md` no pierden ninguna línea.
- **Tradeoff, la guía no repite el cómo.** Hecho: dice qué hace cada comando; el cómo se queda en el encabezado de cada
  archivo del motor.
- **Tradeoff, contra el código.** Hecho: `f5/contrast-docs.md` y las tres revisiones siguientes citan `archivo:línea`.

Lo que el enunciado no preveía:

- **Una inconsistencia del motor, anotada sin caso:** en sidecar, `ops tasks init` acepta cualquier remoto de la
  instancia como `tasks.repo` (`engine/cli/tasks.js:63-69`), pero `sync` exige que sea su `origin`
  (`engine/cli/tasks-sync.js:325-334`); `engine/planning/view.js:64-69` sólo admite el árbol como worktree del
  repositorio de la instancia. Leído en el código, no reproducido en un banco. Con `repo` en otro remoto, `init` monta el árbol y después `sync` se niega diciendo por qué.
  No pierde nada y la negativa es clara; la guía dice que `repo` es el `origin`.
- **Opinables de la 4.ª revisión, sin aplicar** (`f5/review3.md`): en `AGENTS.md`, «con `ops tasks consolidate`» se
  puede leer como que el comando abre el PR, y «la cola vive en el árbol» no dice «la que no quede en ops»; en
  `teamwork.md`, «un commit al día» vale si hay algo pendiente, y «árbol» nombra un worktree en la fila «2 a 8» y el árbol
  de tareas en la «20+»; la lista de negativas de `ops offboard` no es exhaustiva; un `pull` en fast-forward no deja commit
  y el guard lo frena igual, y `tasks.md` no dice que `--abort`, `--quit` y `--skip` pasan; en `teamwork.md`, «la pasa a
  Review» concuerda con «la rama» y «árbol suelto» queda junto a «el árbol de tareas»; y el párrafo de `AGENTS.md` que
  dice que no se suelta el reclamo de otro no nombra la excepción de quien lidera. Los de `AGENTS.md` y `teamwork.md`
  los aclara `tasks.md`; los dos de `tasks.md` (las negativas de `offboard` y el `pull` que no deja commit) quedan como
  imprecisión menor. Ninguno dice algo falso.
- **Opinables de la 2.ª revisión, sin aplicar:** detalles del plan que la guía no repite (que `PACE` se agrupa por el día
  de quien lidera, que `URGENT` mira los últimos 2000 commits, cuánto dura la línea `SYNC`, que `HITO` y `OLD` salen de la
  lista del último cierre, que consolidar marca con cualquier comando que integre, que `ops human` no dice para quién es
  cada acción, y dónde se monta el árbol en embedded), y el corte irregular de algunas líneas largas, que en markdown no
  tiene puerta.
- **`engine/hooks/push.js:10`** dice «Un subagente no publica, con ningún permiso»: es del guard de push, que no ve el
  canal del árbol, y sigue siendo cierto para él.

Lo que se corrió:

- `f5/upgrade639.out`: `ops upgrade` sobre un banco (`ops bench suelto`) sin `tasks.md` lo instala igual al molde, y
  `check` sale 0. Ahí `teamwork.md` y `claims/README.md` salieron «editado localmente», porque los reemplacé a mano por la
  base: esa mitad no mide nada y la cubre el lado a lado.
- `f5/upgrade-from-0124.out` (lo corrió el contraste del cierre): una instancia sidecar armada con el motor de
  `v0.124.0`, sin `tasks.md`, más `ops upgrade` con el motor de esta rama. Los seis archivos del molde quedan iguales byte
  a byte al molde, `tasks.md` incluido, y `check` sale 0.
- La reproducción del caso, corrida sobre la versión final. Cada grep sigue encontrando algo, y es la variante, no el
  defecto:

  ```
  $ grep -n "se escala por instancia\|una instancia por equipo" template/planning/delivery/teamwork.md
  319:**Esto da vuelta lo que esta guía decía antes:** «no se escala por archivo: se escala por instancia», y para más de
  320:veinte personas, una instancia por equipo o por dominio. Esa recomendación tenía dos costos que no se van: la capa de la
  $ grep -n "un subagente no publica con ningún permiso" template/AGENTS.md
  308:`runner.pushToLiveBranches`, y un subagente no publica con ningún permiso —salvo `ops claim`, `ops done` y
  $ grep -n "a mano" template/planning/delivery/teamwork.md | grep -i claims
  329:soltarlo es borrar el archivo de `claims/` a mano — `ops release` se niega a
  $ grep -n "No$" template/planning/PROTOCOL.md
  107:    critique, y decisions si hubo alguna—, y acept, fecha y lane los lee del disco; si algo está mal no escribe nada. No
  $ grep -rln "ops tasks\|people.json\|review-take\|offboard" template/planning template/AGENTS.md
  template/planning/PROTOCOL.md
  template/planning/delivery/teamwork.md
  template/planning/rules/system/commits.md
  template/AGENTS.md
  template/planning/delivery/tasks.md
  template/planning/claims/README.md
  ```

  La 319 cita la recomendación vieja como lo que se da vuelta; la 308 sigue con «—salvo…»; la 329 es la mecánica sin el
  árbol, y la variante con el árbol sigue en la 331; la 107 sigue con «No commitea, salvo con el árbol de tareas»; y el
  molde ya nombra el modo en cinco archivos más.
- `f5/mut639.out`: en una copia de `ops copy`, con el molde indexado, quitar la línea de `ownership.js` pone en rojo
  «cada archivo propio del molde declara cómo llega a una instancia que ya existe». El otro rojo de la copia,
  «preserva la versión exacta», ya estaba sin mutar: pide historia de git y la copia no la tiene.
- `npm run ci` con los archivos nuevos stageados, sobre la versión final (`f5/ci639b.log`): 2563 pruebas, 0 fallas.

**Sin probar:** que una persona sin contexto entienda la guía de punta a punta; eso lo mide la corrida a ciegas antes
de la minor, que se pregunta aparte. Tampoco se reprodujo en un banco la inconsistencia entre `init` y `sync`.

### Lista de cierre

1. hecho: línea de base en `f5/base/` (los cinco archivos en `113ff782`) y la reproducción del caso pegada con su
   salida.
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: distinto, porque es documentación y la única pieza de código es el registro en `ownership.js`. Su prueba ya existía;
   el rojo se vio con la mutación M1 y el verde con el registro puesto (`f5/mut639.out`).
4. hecho: M1 en una copia de `ops copy`, roja en la prueba que cuida el registro; la copia se corrió primero sin mutar.
5. hecho: lo quitado, lado a lado contra la base en `f5/sidebyside639.out`, regenerado sobre la versión final; es texto, y ninguna prueba asercia la
   ausencia de una recomendación en prosa.
6. hecho: `upgrade` sobre un banco instala la guía (`f5/upgrade639.out`); lo viejo se fue, medido en el lado a lado.
7. no aplica: no depende de un modelo, un runner ni un sistema externo; la lectura por una sesión ciega va en «Sin
   probar», y el caso no la pide.
8. hecho: corrieron `upgrade` sobre un banco y desde una instancia de 0.124.0, la mutación, la reproducción y la puerta;
   la lectura ciega va en «Sin probar».
9. no aplica: el cambio no coordina nada entre runners, raíces ni ramas.
10. hecho: quien depende de lo tocado: `test/repo/template-docs.test.js` (cita `teamwork.md`), la lista de
    `ownership.js` y sus pruebas de `delivery`, `upgrade` y `ownership`, el mapa de `delivery/README.md` y las citas
    entre documentos («Tomar trabajo», «Cuándo se publica», «El paso del tiempo: …»), que la 2.ª revisión comprobó.
11. hecho: cuatro pasadas independientes, cada una sobre lo que cambió la anterior: el contraste contra el código
    (`f5/contrast-docs.md`), y las revisiones `f5/review1.md`, `f5/review2.md` y `f5/review3.md`; esta última, sin nada
    que impida entregar. Después de ella sólo cambió el caso.
12. hecho: el diff no agrega comentarios de código: la línea de `ownership.js` va sin comentario, como las vecinas.
13. hecho: `npm run ci` con los archivos nuevos stageados (`f5/ci639b.log`).
14. hecho: el cierre recorre Resumen, Reproducción, los cuatro puntos del Fix y los tres Tradeoffs; Relacionados no pide
    nada.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en 0.125.0 del
    CHANGELOG. El contraste del cierre está en `f5/contrast-close.md`.
