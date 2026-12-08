---
caso: 667
titulo: un hito no dice cuánto tardó cada tarea ni dónde esperó
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 667 — Un hito no dice cuánto tardó cada tarea ni dónde esperó

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: es una lectura para quien lidera un equipo. No frena ni
rompe nada, y sin ella el ritmo de un hito se nota cuando una persona se queja, no cuando el proceso lo muestra.

## Resumen

En el modo de tareas cada tarea deja su rastro en el árbol publicado: la reserva, el paso a Review con `ops review` y
el cierre, con dueño y revisor. Nada lo junta. Para saber cuánto tardó una tarea de punta a punta, cuánto esperó
revisión o quién revisa más lento hay que leer el `git log` del árbol a mano.

Una instancia con equipos lo construyó con su propio registro de sesiones, y lo usó: una tarea pasó de media hora a
casi una hora y media, y lo notó la persona antes que el proceso.

## Reproducción

Con el motor de `HEAD`:

    node engine/cli/ops.js metrics <planning> <hito>

## Síntoma

    Uso:
      ops init [destino] [--name <nombre>] …
    exit=2

No hay comando, y `ops context` y `ops release` no dan tiempos.

## Causa raíz

Lo que hace falta ya se publica y no se lee. En un banco de dos máquinas (el de `test/support/tasks-bench.js`), una
tarea reservada, pasada a Review y cerrada por otra persona deja en la rama del árbol:

    --- 21:14:18 publish beto: 1 done (someone waits)          A done/cobrar.md
    --- 21:14:17 publish ana: 1 reservation (someone waits)    M people/ana/claims/cobrar.md   (phase: review)
    --- 21:14:17 claim ana.cobros (ana)                        A people/ana/claims/cobrar.md

y la entrada de `done/` trae `owner: ana` y `reviewer: beto`. Las fechas de esos commits son las de cada
publicación, no las de cada paso, y no se pueden leer como tales: la reserva sale en el momento sólo si va en el commit
que crea `claims/<hito>.md`; el cierre que nadie espera queda en la máquina hasta un sync (`publishClosed` de
`done.js`), o sale con lo próximo que alguien publique; un `ops review` que falla sin red se reintenta más tarde y su
commit dice esa hora; y un commit rebasado en un sync cambia de fecha. Cuatro revisiones independientes fueron
encontrando estos caminos, uno por vez, sobre una lectura por fecha de commit que cada vez sumaba una regla. La cuarta
mostró dos que git no puede distinguir: el reintento y el paso que viaja en la publicación de otro.

Lo que falta, entonces, no es leer: es que la hora de cada paso quede escrita cuando se da.

Lo que **no** se publica son las vueltas de Review. Pedir cambios es un comentario en el PR, y la reserva sigue en
`phase: review`; correr `ops review` de nuevo con el mismo PR no publica nada («ya estaba publicada»).

## Fix propuesto

Cada paso escribe su hora, en UTC, en el archivo que ya escribe:

- `ops claim` pone `taken` en la reserva del árbol;
- `ops review` pone `submitted` la primera vez que la pasa a Review;
- `ops done` —el de la dueña y el de quien revisa— copia las dos en la entrada de `done/`, con `closed`, la del cierre.
  La reserva se suelta después del cierre, así que la entrada es donde quedan.

Y `ops metrics <planning> <hito> [--json]`, de sólo lectura y del modo de tareas, lee esos campos en la rama publicada
del árbol (`origin/<rama>`, hasta el último sync, sin red): la entrada de `done/` si la tarea se cerró, y si no la
reserva de quien tiene el hito.

- **Por tarea:** dueño, revisor, y las horas de construcción (reserva → Review), de espera de revisión (Review →
  cierre) y de punta a punta (reserva → cierre). Una abierta dice en qué paso está y cuánto lleva.
- **Por persona:** como dueña, tareas cerradas y mediana de punta a punta; como revisora, cerradas y mediana de
  espera.
- **Vueltas de Review:** se dice que el árbol no las registra, en vez de dar un cero.

## Tradeoffs

- **Horas de reloj, no de sesión:** cuentan noches y fines de semana. La instancia medía minutos de sesión con su
  propio lanzador, que Cauce no tiene. Sirve para comparar tareas de un hito entre sí, no como esfuerzo.
- **Las vueltas de Review quedan afuera.** Medirlas pide un evento nuevo en el árbol, que es una decisión de producto;
  se dice en la salida y no se inventa.
- **Campos nuevos en el árbol de cada instancia.** Sólo se agregan: lo escrito antes sigue valiendo, y `ops metrics`
  lo muestra «sin hora». `closed`, `taken` y `submitted` los escribe el motor; pasados en `--fields`, se rechazan como
  cualquier campo que no se juzga.
- **Un borde del cambio de motor queda sin aviso:** la tarea que pasó a Review con un motor anterior y cierra su dueña
  sin `--reviewer` sale con «—» en construcción y espera, sin el pie, porque la entrada no dice que pasó por Review.
  Marcarlo pediría que el cierre de la dueña copie también la fase, que es otro cambio; se va solo cuando las tareas en
  Review de antes del `upgrade` se cierran.
- **Cada hora es del reloj de quien da el paso.** Si dos máquinas tienen el reloj corrido, la espera entre una persona
  y otra se corre lo mismo.
- **El primer paso a Review es el que cuenta:** volver a correr `ops review` con otro PR no mueve `submitted`. Soltar
  la tarea y reservarla de nuevo sí, porque es otra reserva.
- **Una tarea soltada** antes de cerrarse vuelve a «sin reservar».
- **Sólo cuenta la reserva de quien tiene el hito:** la vieja de otra persona —la que quedó cuando quien lidera soltó
  su reclamo— no cuenta.
- **Lo que no salió del disco** no cuenta: lee lo publicado, que es lo que ve el resto del equipo.
- **Costo:** un `git ls-tree` de la rama publicada y dos `cat-file --batch`: uno para el reclamo del hito y las
  entradas, y otro para las reservas de quien lo tiene.

## Contexto de descubrimiento

Ítem 24 de la auditoría de lo que una instancia con equipos tiene y Cauce no (2026-12-06).

## Cierre

**Fix propuesto.** Se hizo distinto de como se empezó, por las revisiones.
- **Qué se hizo:** `ops claim`, `ops review` y `ops done` escriben la hora de su paso (`NOW()` de `engine/cli/io.js`): `taken` y `submitted` en la reserva, y la entrada de `done/` las copia con `closed` (`steps` de `engine/planning/close.js`, usado por `done.js` y `done-review.js`). `ops metrics` (`engine/cli/metrics.js`) lee esos campos en la rama publicada con un `ls-tree` y un `cat-file`.
- **Lo que se descartó:** la primera versión leía la hora de la fecha del commit que publicó cada paso, con reglas para lo que no salía en el momento. Cuatro revisiones encontraron un camino nuevo cada una; la cuarta, dos que git no puede distinguir: el reintento de un `ops review` que falló sin red y el cierre que viaja con lo que publica otro paso. La persona eligió escribir la hora en cada paso, en vez de declararlo (2026-12-08).
- **Por tarea, por persona y vueltas de Review:** como dice el Fix. Las vueltas salen «el árbol no las registra».

**Tradeoffs.** Cada uno, como está escrito arriba:
- **Horas de reloj:** dichas en `tasks.md` y en la salida.
- **Vueltas de Review:** fuera, y la salida lo dice.
- **Campos nuevos en el árbol:** sólo se agregan. Pasados en `--fields` se rechazan los tres, con prueba.
- **Borde del cambio de motor:** lo midió la séptima revisión (`oldreview-own`) y quedó declarado en el caso y en `tasks.md`.
- **Reloj corrido entre máquinas:** declarado, sin probar.
- **Primer paso a Review:** con prueba, también para la reserva que ya estaba en Review con el motor anterior.
- **Soltada antes de cerrar:** con prueba.
- **Sólo la reserva de quien tiene el hito:** con prueba.
- **Lo que no salió del disco:** se lee la rama publicada.
- **Costo:** un `ls-tree` y dos `cat-file --batch`.

**Lo que anotó la revisión y no se tocó.**
- **`DONE_FIELDS` suma `taken`, `submitted` y `closed`:** un renglón de prosa de una entrada que empiece con esos nombres se cortaría. Es el mismo riesgo que ya tenían `review:` y `done:`, y en el repositorio no hay ninguno.
- **La reserva reutilizada del caso 618** conserva su `taken` original: es la misma reserva.

**Lo que el enunciado no preveía.**
- **La premisa de la Causa raíz era falsa:** decía que cada paso ya se publicaba en el momento con su commit. Cuatro revisiones la fueron desmintiendo hasta que el diseño cambió.
- **El dueño de una tarea cerrada sale de la entrada,** no de quien tiene el hito hoy. La mutación N16 sobrevivió hasta sumar la tarea que ana cerró antes de que el hito pasara a beto.
- **La prueba necesita un reloj quieto.** Es `fakeClock` en `test/support/fakes.js`, un `--require` por `NODE_OPTIONS`, porque el motor toma la hora del reloj y no hay otra forma de separar pasos por horas.

**Qué se corrió.** La evidencia está en el scratchpad de la sesión.
- **Línea de base:** antes del cambio, `ops metrics` era comando desconocido, con exit 2 (Síntoma). Sin el cableado, 4 de 5 pruebas en rojo (`m667/rojo-previo.txt`).
- **Rojo contra la lectura anterior:** con `metrics.js` por fecha de commit, 8 de 10 en rojo (`m667/rojo-previo2.txt`). Ahí están los tres caminos de la cuarta revisión: viajar con otro paso, el reintento sin red y la reserva que viaja con otro reclamo o con `--here`.
- **Verde:** 11 de 11 en `test/cli/metrics.test.js`. La undécima, la del hito personal, se sumó después del rojo contra la lectura anterior; la ponen roja N23 y N24. Las suites de reservas, Review, cierre y parser dieron 413 de 413 antes de los últimos cambios a `review.js` y `parser.js`; `npm run ci` las cubre después.
- **Mutaciones en una copia:** 24 rojas (`mut667f.txt`, N1 a N24), cada una restaurada y comprobada con `diff`. N1 a N19 corrieron sobre una versión anterior a los arreglos de la quinta y la sexta revisión. El contraste del cierre volvió a correr sobre el código final N2, N3, N11 a N14, N16, N22 y N24, más una que apaga la reserva sin hora (`untimed: Boolean(text)`): todas rojas (`contraste667/informe.md`). Tres pidieron cambios antes de dar rojo:
  - N7 no se aplicaba, por un texto repetido, y se repitió con uno único;
  - N16 sobrevivió hasta sumar la tarea cerrada antes del traspaso;
  - N24 sobrevivió hasta sumar la ausencia de «sin hora» en un cierre sin revisor.
- **Contraste del cierre (`contraste667/informe.md`):** corrigió los puntos 4, 5, 11 y 16, el costo, la prueba de `--fields` y el CHANGELOG.
- **Banco real con el reloj de verdad (`m667/real.txt`):** dos máquinas, git real, y los commits fechados en 2025. La entrada trae `taken: 2026-12-08T06:16:29Z`, `submitted` y `closed` de hoy, y `metrics` da esas horas, no las del commit.
- **Siete pasadas de revisión independiente** (`review667*/informe.md`, con sus sondas contra git real). La séptima no encontró nada que impida entregar.
- **`npm run ci`:** 2660 de 2660, exit 0 (`ci-39.log`), y `metrics.js` al 96,59 % de ramas. Antes frenó `dead-code`, por un `require` que quedó sin uso.

**Sin probar:** dos máquinas con el reloj corrido; una instancia real que haga `upgrade` con tareas en Review, simulada
sólo quitando los campos en el banco; y leer las métricas después de consolidar: `check` pasa, pero el hito ya no está
en la cola.

### Lista de cierre

1. hecho: antes, comando desconocido con exit 2; sin el cableado, 4 de 5 pruebas en rojo (`m667/rojo-previo.txt`).
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: en rojo contra el motor sin el comando y contra la lectura por fecha de commit (8 de 10, antes de sumar la undécima); en verde, 11 de 11.
4. hecho: 24 mutaciones rojas en una copia; las que tocan lo que cambió después las volvió a correr el contraste sobre el código final, rojas. N16 y N24 dieron rojo después de sumar su caso, y N7 se repitió con un texto único.
5. hecho: la lectura por fecha de commit nunca se publicó, así que no se quita nada que alguien usara; igual, la salida de antes y la de después sobre los mismos escenarios están en `rojo-previo2.txt`. Las aserciones de ausencia se vieron en rojo: «sin hora» donde hay hora (`metrics.test.js:86`, con `untimed: Boolean(text)` del contraste; `:154`, con N24) y `taken` en una reserva de ops (`claims.test.js:170`, con N22).
6. hecho: banco de dos máquinas con git real y el reloj de verdad; la hora del commit, fijada en 2025, no se toma.
7. no aplica: no depende de un modelo ni de un runner; el sistema externo es git, y corrió real.
8. hecho: corrieron el cierre de quien revisa, el de la dueña, el que viaja con otro paso, el reintento sin red, el reclamo de otro hito, `--here`, el hito personal, la reserva vieja de otra persona, el traspaso del hito y las entradas de antes de los campos. No corrieron el reloj corrido ni la consolidación. El banco real se repitió con la versión final.
9. hecho: dos máquinas y dos personas, la dueña y quien revisa.
10. hecho: se buscó quién lee reservas y entradas de `done/`: `check`, `consolidate`, `publishable.js`, `tasks-mark`, `review-take` y `withFields`. La quinta revisión los recorrió, y las suites relacionadas pasan. El riesgo de `DONE_FIELDS` queda anotado arriba.
11. hecho: siete pasadas de revisión independiente; la séptima, sin nada que impida entregar. Después cambiaron la documentación con lo que esa pasada anotó, tres comentarios, la prueba de `--fields` con los tres campos, y una línea de código: el `require` sin uso que frenó `dead-code`, que no cambia lo que hace.
12. hecho: pasada de comentarios sobre el diff. Se recortó una razón repetida en `io.js` y en la prueba, y el encabezado de `metrics.js` suma la tarea cerrada sin reservarla.
13. hecho: `npm run ci` con todo stageado y el caso ya `resuelto`, 2660 de 2660 y exit 0 (`ci-41.log`). La corrida anterior frenó porque `**Sin probar:**` iba con una lista debajo, y la puerta la pide en la misma línea.
14. hecho: recorre el Fix, los Tradeoffs y lo que la revisión agregó.
15. hecho: nombra lo corrido con su salida, lo que el enunciado no preveía, y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
