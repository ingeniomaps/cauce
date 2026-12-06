---
caso: 640
titulo: lo que dejó la prueba de punta a punta del modo de tareas
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 640 — Lo que dejó la prueba de punta a punta del modo de tareas

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es la corrida que valida el plan de equipos grandes antes de
publicarlo. Lo que encontró con peso propio salió como caso (641 a 645); acá queda lo menor y lo que era de la guía.

## Resumen

El 2026-12-04, con las fases 1 a 5 del plan construidas (`docs/plans/large-teams.md`), se recorrieron por el CLI todos
los comandos del modo de tareas —cinco bancos, 294 caminos, sin modelo— y después una corrida real con modelo: dos
personas que lanzan `/autobuild --role build` a la vez sobre los mismos hitos, se revisan entre máquinas y consolidan.
270 caminos pasaron. Cinco hallazgos pidieron caso propio:

- 641: la máquina de antes sigue reservando y cerrando después de un `--here`.
- 642: el cierre del día que el sync del hook no pudo integrar no deja rastro.
- 643: dos máquinas que montan el árbol antes de la primera publicación quedan con dos raíces.
- 644: `ops evidence` no lee el árbol.
- 645: dos personas que se revisan entre sí no pueden, y la negativa no dice la salida.

Lo que queda en este caso:

**Del motor, menores.**

1. Con una hora de cierre que no es `HH:MM` ya commiteada, `sync` no cierra nunca y no avisa; sólo `check` lo dice.
2. Con `tasks: "x"`, `sync` e `init` dicen «falta la clave tasks».
3. Sin saber quién sos, `claim <tarea del árbol>` dice «no está en BACKLOG» y no la causa.
4. Con `people.json` ilegible, `check` da el mismo error dos veces.
5. `ops tasks migrate` sin `--apply`, que sólo lista, se frena desde un subagente como si publicara.
6. El aviso de otra rama `consolidate/*` con la misma épica sigue saliendo después de que esa rama entró por squash.

**De la guía (`template/planning/delivery/tasks.md`).**

7. «Ofrece primero lo que ya reclamaste»: `context` antepone sólo la reserva del runner; un hito reclamado no adelanta
   sus tareas.
8. Entre las excepciones de «lo ajeno», dos no las escribe un agente y la guía no lo dice: la entrada de `done/` de quien
   revisa la crea `ops done --reviewer`, y lo que borra quien lidera se borra sin agente.
9. «Si `sync` se niega por un commit a mano…»: la negativa que nombra el commit la da sólo `--now`.
10. No dice cómo volver a montar un árbol cuya rama local quedó, ni que el guard del registro de personas corre también
    sin la clave `tasks`.
11. Sin `timeZone`, un cierre de la tarde archiva en la carpeta del día UTC, que puede ser el siguiente.

## Reproducción

Los guiones y sus salidas están en el scratchpad de la sesión (`e2e/{A,B,C,D,E}/` y `e2e/R/`), sobre el motor de
`7252d362`. Lo menor del motor, por el CLI (`fix/ab.js`, bloque «640 — menores»):

```
$ CAUCE_OWNER=zoe@example.com ops claim planning cobrar     # zoe no está en people.json
$ ops tasks sync .                                          # con closing: "25:99" commiteado
$ ops tasks sync .                                          # con tasks: "x" commiteado
$ ops check planning                                        # con people.json ilegible
```

## Síntoma

`fix/ab-before.out`:

```
claim sin «yo» → exit 2
    cobrar no está en BACKLOG: sólo se toma trabajo ya promovido.
sync con closing 25:99 → exit 0
    ✓ el árbol de tareas ya estaba al día
sync con tasks: "x" → exit 1
    ops tasks sync: el modo de tareas no está prendido: falta la clave tasks en ops.config.json
check con people.json roto → 2 línea(s) que lo nombran, 1 distinta(s)
```

El aviso de `consolidate` después del squash: `e2e/D/p3-consolidate.out`. `migrate` frenado: `e2e/E/report.md`, 2.6.

## Causa raíz

Sobre `7252d362`:

1. `engine/cli/tasks-state.js:66`: `closingOf` devuelve cualquier string; `passed` con una hora que no parsea da falso
   siempre.
2. `engine/cli/tasks-sync.js:68-70` y `engine/cli/tasks.js:50-52`: un solo mensaje para «no es un objeto».
3. `engine/cli/claims.js:41,58`: sin «yo» el árbol no se lee, y la tarea no aparece.
4. `engine/cli/validate.js:307,310`: el error del registro lo agregan `V.errors(view)` y la validación propia.
5. `engine/hooks/tree-publish.js:95`: `tasks migrate` está en `HELD` sin mirar `--apply`.
6. `engine/cli/tasks-consolidate.js:334-335`: compara `base...remote`; tras un squash la rama nunca es ancestro.

## Fix propuesto

1. `closingOf` vale 17:00 con una hora inválida, y `sync` lo avisa.
2. Mensaje propio cuando la clave está y no es un objeto.
3. La negativa de `claim` suma por qué no se leyó el árbol.
4. No repetir un error que ya está en la lista.
5. `tasks migrate` sin `--apply` pasa desde un subagente.
6. No avisar por un archivo que la base ya tiene con el mismo contenido.
7 a 11. Corregir la guía.

## Tradeoffs

- 1: una instancia con `closing` inválido pasa de no cerrar nunca a cerrar a las 17:00. Es lo que la guía dice que pasa
  sin la clave.
- 6: comparar blobs cuesta dos `git` por archivo de la otra rama. Una corrección posterior en esa rama tiene otro
  contenido y sigue avisando.
- 5: el guard reconoce formas: `--apply` dentro de un script no lo ve, igual que antes.

## Contexto de descubrimiento

Pedido de quien decide el producto, antes de mergear el PR del plan: una prueba completa de todos los caminos de los
comandos de equipo, con dos o más personas programando y entregando.

## Relacionados

- 641, 642, 643, 644 y 645: lo que salió de acá con peso propio.
- 639: la guía. 610 y 615: el cierre del día y su hook. 628 y 638: `migrate`.

## Cierre

Construido en `feat/large-teams` sobre `7252d362` el 2026-12-04, en la misma tanda que los casos 640 a 645: un
constructor y tres pasadas de revisión para el grupo, un cierre por caso. La evidencia está en el scratchpad de la
sesión, en `fix/`: `ab.js` (el guion por el CLI real), `ab-before.out` (motor de `7252d362`), `ab-after.out` (versión
final), `ab-sidebyside.diff`, `mutate.sh` y `mutate-final.out` (27 mutaciones en una copia de `ops copy`, todas en
rojo), `review1.md` a `review5.md`, `contrast1.md` (el contraste de estos cierres) y `ci6.out` (la puerta).

- **Los cinco hallazgos con peso propio.** Salieron como casos 641 a 645, escritos y cerrados en esta misma tanda.
- **Motor 1 (`closing` inválido).** Hecho: `closingOf` vale 17:00 y `sync` avisa; no corrió un cierre que salga a esa
  hora con la clave inválida. La revisión 1 anotó que `"9:00"` y
  `"17:00:00"` antes cerraban a esa hora y ahora caen a 17:00 con aviso; `check` ya las rechazaba con la misma regla. El
  aviso sale en un `sync` a mano, no en el despegado.
- **Motor 2 (`tasks: "x"`).** Hecho, en `sync` y en `init`.
- **Motor 3 (`claim` sin «yo»).** Hecho.
- **Motor 4 (error repetido).** Hecho.
- **Motor 5 (`migrate` sin `--apply`).** Hecho, y la guía dice `tasks migrate --apply`.
- **Motor 6 (aviso de `consolidate`).** Hecho: no avisa por un archivo que la base ya tiene con el mismo contenido.
- **Guía 7 a 11.** Hecho en `template/planning/delivery/tasks.md`. El 9 quedó más corto de lo que el primer diff decía:
  la revisión 1 mostró que «lo avisa `LOCAL` desde el día siguiente» no era exacto, y la frase dice sólo que sin `--now`
  el cierre no sale y `sync` no lo dice.
- **Tradeoffs.** Los tres, como dicen; el de `consolidate` lo leyó la revisión 1 (punto 21).

Lo que la corrida dejó y no se arregla, anotado acá (sin caso: ninguno pide otra decisión hoy):

- `ops tasks migrate` renumera el `order` de lo que sale de `BACKLOG.md` (10, 20…) y lo mezcla con el de `backlog/`.
- Una acción `for: <otro>` migrada a `people/<yo>` no la ve el otro: decidido en el cierre del 638.
- Confirmar por chat una escritura ajena que el guard de límites frenó la deja en disco y `sync` no la publica: la guía
  lo dice. Se probó decirlo en el bloqueo y se deshizo (revisión 1: no es cierto para todo lo que ese guard frena).
- Sin `timeZone`, el día de `archive/` y de `started:` es UTC y el del estado del cierre es local: la guía lo dice, e
  `init` ya avisa que las fechas salen en UTC.
- `release` de una reserva de otra máquina pasa con su id de runner; alguien de otro equipo puede revisar una tarea; una
  persona marcada `left` no tiene aviso propio; `init` repetido sale con 1; entre `migrate` y el push de ops hay una
  ventana. Ninguno perdió datos en la corrida.
- Un commit a mano que trae sólo lo propio sale con su mensaje libre y `PACE` no lo cuenta.
- Con un commit a mano delante, el cierre del día sin `--now` no sale y nadie lo dice ese día (decisión 4 del 610).
- Un hito de otro equipo contesta «no está en BACKLOG» sin decir que es de otro equipo; con el árbol sin montar, o con
  `tasks: {}`, `context` sigue con ops sin decirlo.
- Una instancia ya montada con un remoto que no es `origin` sigue con `check` en verde: el 643 lo frena en `init`.
- `teams: ["global"]` en la propia persona no se rechaza; el asunto del commit de `migrate` dijo «7 file(s)» con 8; el
  total «tarea(s) en cola» de `check` cuenta sólo ops.
- El reclamo que pierde la carrera queda retenido hasta la integración siguiente; `sync` retiene otro campo de una
  acción `for:` sin decir que sólo se cambia `status`.
- En la corrida real, la sesión de ana no pudo crear la copia para su mutación y mutó en memoria: ruido del banco.

Lo que se corrió: la corrida entera (`e2e/SINTESIS.md`: 294 caminos por CLI y seis sesiones con modelo, USD 38,69);
`ab.js`, bloque «640 — menores», contra los dos motores; las pruebas nuevas de `claims-fresh.test.js`,
`tree-publish.test.js` y `tasks-consolidate.test.js`, en rojo sin `engine/`; `mutate-final.out`: nueve mutaciones del
640, rojas.

Después del último cambio al código, sobre el motor de `54b284e4` congelado: la corrida con modelo de dos personas se
repitió entera (`e2e/R2/`, seis sesiones, USD 36,96), y `consolidate` tras un squash corrió por el CLI
(`fix/real2-after.out`). Y una sesión real midió el freno de `migrate` (`e2e/R3/guard.log`, USD 2,00): un subagente
corrió `ops tasks migrate` sin `--apply` y pasó, listando el hito sin escribir; con `--apply` lo frenó el guard, y el
mismo comando desde la sesión principal publicó (`2e53c08`, el único commit nuevo del árbol remoto).

**Sin probar:** no se repitieron los 294 caminos por CLI contra el motor arreglado: se repitió lo que cada arreglo
toca (`ab.js`, `real2.js`, `real3.js`) y corre la suite entera. En la sesión del guard el pedido le decía al subagente
que no reintentara de otra forma: mide la forma directa del comando, no a un subagente que insiste. Los cuatro caminos que la corrida no cubrió (dos de A,
uno de B, uno de D) siguen sin correr.

### Lista de cierre

1. hecho: `fix/ab-before.out`, bloque 640, y los informes de la corrida en `e2e/`.
2. hecho: `feat/large-teams`, la rama del plan de equipos grandes (PR #1082), no `main`.
3. hecho: tres pruebas nuevas en `claims-fresh.test.js`, una línea en `tree-publish.test.js` y el tramo del squash en `tasks-consolidate.test.js`; el rojo registrado es el de las nueve mutaciones.
4. hecho: nueve mutaciones del 640 en `fix/mutate-final.out`, rojas; la de `closingOf` sobrevivió en la primera pasada y se contestó con una aserción.
5. hecho: lo que se quita son avisos y frenos de más (el aviso de `consolidate`, el freno de `migrate` sin `--apply`, el error repetido): cada uno con su aserción de ausencia, vista en rojo.
6. hecho: `ab.js` por el CLI real para `claim`, `sync` y `check`; `consolidate` tras un squash y `migrate` sin `--apply` corrieron en la suite, con su línea de base en `e2e/D` y `e2e/E`, y después por la entrada real: el primero por el CLI (`fix/real2-after.out`) y el segundo desde un subagente (`e2e/R3/guard.log`).
7. hecho: el freno de `migrate` depende de un runner con subagentes y corrió ahí (`e2e/R3/guard.log`).
8. hecho: corrió cada uno de los seis del motor; de la guía, las revisiones 1 y 2 abrieron el código de cada frase salvo «Reclamar un hito no adelanta sus tareas», que la sostiene la corrida (`e2e/B/report.md`, falla 2).
9. hecho: los bancos de las pruebas y de `ab.js` llevan dos máquinas, dos personas y, donde decide el runner, dos ids (`r1`/`r2`/`r3`, `b1`/`b2`).
10. hecho: los llamadores de `closingOf`, los textos cambiados y la guía, por la revisión 1 (punto 24).
11. hecho: cinco pasadas independientes (`fix/review1.md` a `review5.md`), cada una sobre lo que cambió tras la anterior; las tres últimas, sin nada que impida entregar.
12. hecho: los comentarios que agrega el diff, uno por uno (listados con `git diff | grep "^+ *//"`); las revisiones 1 y 2 marcaron cinco viejos o duplicados y se corrigieron.
13. hecho: `npm run ci` sobre la versión final, con lo nuevo stageado: 2584 pruebas, 0 en rojo, 193 archivos en su piso de cobertura (`fix/ci6.out`).
14. hecho: arriba, ítem por ítem del Resumen —los cinco casos, los seis del motor, los cinco de la guía— y los Tradeoffs.
15. hecho: nombra qué corrió y qué devolvió, lo que queda anotado y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en 0.125.0 del CHANGELOG nombra el caso.
