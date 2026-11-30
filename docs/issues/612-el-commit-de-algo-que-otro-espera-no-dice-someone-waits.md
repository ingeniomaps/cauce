---
caso: 612
titulo: el commit de algo que otra persona espera no dice (someone waits)
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 612 — `publish <persona>: …` sale igual cuando alguien espera y cuando no, y el historial del árbol no se puede releer

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: es «el mensaje que dice qué publica» del punto 8
de la fase 1c (`docs/plans/large-teams.md:625-627`; §8, `:446-447`). No frena nada, y tiene que estar antes del piloto
por una sola razón: el historial del árbol no se compacta nunca (§8, `:489-491`), así que un formato a medias se queda
para siempre en el `git log`. Es la razón por la que el 598 adoptó el formato entero menos el sufijo (su decisión 1).

## Resumen

§8 dice que el mensaje lleva `(someone waits)` cuando el commit es inmediato porque otra persona espera. Hoy un cierre
esperado sale como `publish ana: 1 done`, igual que un `--now` a pedido. El 598 lo dejó así a propósito y el 593 no lo
adelantó: el sufijo lo suma esta fase.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `beto`
publica `people/beto/backlog/suyo.md` con `facturar (depende: sumar)`. `ana` integra, toma `sumar` y la cierra.

## Síntoma

```
$ ana: ops done sumar (beto espera)
✓ ../acme-ops-tasks/done/sumar.md
✓ ../acme-ops-tasks/people/ana/claims/sumar.md (reclamo soltado)
✓ facturar (beto) espera sumar: se publicó en el momento
✓ publicado en el árbol de tareas: 4c7e55db, 1 ruta(s)
…
último commit del bare: publish ana: 1 done
```

Y uno a pedido, en la misma corrida: `publish ana: 1 note`. Los dos tienen la misma forma.

## Causa raíz

`engine/cli/tasks-publish.js:220-230` (`message`): `reason` sólo cambia el mensaje cuando es `claim` y hay un reclamo
creado (`:223`). `waits` y `now` caen en el mismo `publish ${me}: …` (`:229`). La prueba que lo fija es
`test/cli/tasks-publish.test.js:211-229`, «cada reason da su mensaje»: con `waits` espera `publish ana: 1 claim`.

## Fix propuesto

- `reason: 'waits'` suma ` (someone waits)` al final: `publish ana: 1 done (someone waits)`. Lo usan:
  - el `done` que alguien espera (593);
  - el cierre de quien revisa (601);
  - **el paso a Review** (`engine/cli/review.js:78`, `reason: 'waits'`, caso 601);
  - la `urgent` (611).
- `reason: 'closing'` (610) suma ` (day close)` (decisión 1). `now` queda sin sufijo. `claim` queda
  `claim <hito>… (<persona>)`.
- Lo cambian, con su prueba:
  - la de las razones, `tasks-publish.test.js:221-223`;
  - las de `done-waits.test.js:63` y `:108`, que hoy esperan `publish ana: 1 done` de un cierre esperado;
  - la de `test/cli/done-reviewer.test.js:68`, que compara exacto `'publish ana: 1 reservation'` del paso a Review.
    La de `:156` usa un regex anclado al principio y no se rompe.

**Mutaciones declaradas (R29):** quitar el sufijo pone roja «un cierre que beto espera sale con (someone waits)», y
ponérselo también a `now` pone roja «un --now a pedido sale sin sufijo». Quitar ` (day close)` pone
roja «el cierre del día sale con (day close)».

Nadie lee los mensajes del árbol para decidir algo. El 613, el conteo de commits por persona, los va a leer, y por eso
la forma tiene que quedar fija antes que él.

## Decisiones

1. **Decidido el 2026-11-29: el cierre del día lleva ` (day close)`, y lo pedido a mano queda sin sufijo.** Así cada
   forma de §8 tiene un mensaje propio, y el 613 puede decir cuántos commits de una persona fueron a pedido, que es la
   señal de quién dispara de más. El historial no se compacta, así que se fijó antes de construir:
   - `publish ana: 3 notes, 1 done (day close)`: el cierre del día;
   - `publish ana: 1 done (someone waits)`: alguien espera;
   - `publish ana: 1 note`: a pedido;
   - `claim ana.cobros (ana)`: un reclamo.

## Tradeoffs

- **Commits ya publicados** en un árbol de prueba quedan sin sufijo. No hay instancias con el modo prendido fuera de los
  bancos, así que no hay historial que corregir.
- **Retroceso**: ninguno fuera del texto. Se comprueba con las tres pruebas de arriba, cambiadas y vistas en rojo antes
  de cambiar `message`.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 598, decisión 1: el formato y por qué el sufijo esperó a esta fase.
- 593 y 601, que publican con `waits`; 611, la `urgent`, que también.
- 613, que cuenta los commits leyendo este formato.

## Cierre

Se construyó junto con el 613, en un solo diff stageado sobre `18739c83` en `feat/large-teams`: el conteo del 613 lee la
forma del mensaje que fija éste, y por eso los dos casos se midieron y revisaron juntos. Es motor puro, sin modelo. Se
cerró después del contraste del cierre (`contraste-612-613.md`), de aplicar sus ocho correcciones y de `npm run ci`
sobre el código final (`612-613-npm-ci.txt`). Lo del diff que es de este caso:

- `engine/cli/tasks-pace.js:16`: `SUFFIX`, la única fuente de los sufijos —`waits` da ` (someone waits)` y `closing`,
  ` (day close)`—. Vive en el módulo del 613 y no en `tasks-publish.js` porque la forma la escribe un lado y la lee el
  otro, y en `tasks-publish.js` armaba un `require` circular (informe del constructor).
- `engine/cli/tasks-publish.js`: `REASONS` suma `closing` (`:36`); `message` agrega `PACE.SUFFIX[reason]` al final
  (`:246`), y su comentario dice que la forma es contrato porque `tasks-pace.js` la lee; el encabezado de `publishOwn`
  (`:381-384`) nombra `closing`.
- Pruebas: `test/cli/publish-reason.test.js`, nuevo, con tres (`:46`, `:61` y `:74`), y las cuatro aserciones que
  cambian: `tasks-publish.test.js:223`, `done-waits.test.js:63` y `:108` y `done-reviewer.test.js:68`.

`done.js`, `done-review.js` y `review.js` no se tocaron: ya publicaban con `reason: 'waits'`, así que su mensaje cambia
solo.

Contra el caso:

- **Prioridad**, baja: no se movió. La razón que daba —que el historial no se compacta y un formato a medias se queda en
  el `git log`— se cumple a medias: las cuatro formas de la decisión 1 existen en el motor, pero ` (day close)` no lo
  escribe todavía ningún llamador, porque disparar el cierre del día es del 610. Y soltar un hito sigue saliendo
  `publish <persona>: 1 claim`, sin sufijo (abajo, «Lo que el enunciado no preveía»).
- **Resumen**: hecho. Un cierre esperado sale `publish ana: 1 done (someone waits)` y un `--now`, `publish ana: 1 note`.
- **Reproducción y Síntoma**: repetidos sin modelo, con `probe-612-613.js` en `/var/tmp`, el CLI y git reales, con el
  motor de `18739c83` y no de `a3ff0210`, en sidecar, embebido y sin la clave (`612-baseline-*.txt`, 09:32). Dio lo del
  caso: el cierre que beto espera, el paso a Review y el `--now` salen `publish ana: 1 done`, `… 1 reservation` y
  `… 1 note`, con la misma forma. Con el código final (`612-613-close-probe-*.txt`, 10:40), lado a lado:

```
                              18739c83                            final (sidecar y embebido)
ops done sumar (beto espera)  publish ana: 1 done                 publish ana: 1 done (someone waits)
ops review dividir            publish ana: 1 reservation          publish ana: 1 reservation (someone waits)
ops tasks sync --now          publish ana: 1 note                 publish ana: 1 note
sin la clave tasks            —                                   idéntico a 18739c83 (diff vacío)
```

- **Causa raíz**: las citas, abiertas. En `a3ff0210`, `message` es `:220-229`, el `claim` está en `:223` y el `publish`
  en `:228`, no en `:229`. En `18739c83` son `:236-245`, `:239` y `:244`, y en el código final `:238-247`, `:241` y
  `:246`. `review.js:78` es `:81` desde antes de este diff. `tasks-publish.test.js:211-229` coincide.
- **Fix propuesto**, paso por paso:
  - *`waits` suma ` (someone waits)`*: hecho, para el `done` esperado (593), el paso a Review (601) y el cierre de quien
    revisa (601). La prueba de `:46` mira los dos primeros en sidecar y embebido. El cierre de quien revisa lo
    cubre la aserción de `done-reviewer.test.js:68`, que es el paso a Review, y no tiene prueba propia del sufijo: pasa
    por el mismo `message` con `waits` (`done-review.js:113`). La `urgent` (611) no existe; el 611 ya dice que su commit
    lleva este sufijo (`611:89` y `:152`).
  - *`closing` suma ` (day close)`*: hecho en `publishOwn`, sin llamador. La prueba de `:74` llama a
    `publishOwn(at.one, { reason: 'closing' })` en un banco real y mira el commit del bare. Que el cierre del día
    publique con `closing` es del 610, y quedó escrito en sus Relacionados.
  - *`now` sin sufijo y `claim` igual*: hecho; la prueba de `:61` lo mira, `claim ana.cobros (ana)` incluido.
  - *Las pruebas que cambian*: hecho, y son cuatro aserciones, no tres pruebas: el caso nombraba la de las razones
    (`tasks-publish.test.js:223`), las dos de `done-waits.test.js` y la de `done-reviewer.test.js:68`. La de
    `done-reviewer.test.js:156`, con el regex anclado, siguió verde, como decía el caso.
- **Mutaciones declaradas**: las tres, rojas (612-a, 612-b y 612-c, `612-613-mutations-2.txt`, 09:41, y otra vez en
  `612-613-r1-mutations.txt`, 10:20). Al cerrar, 612-a y 612-b otra vez, sobre el código final (abajo).
- **«Nadie lee los mensajes del árbol para decidir algo»**: comprobado por la revisión 1. `holdersOf` (616) lee
  contenido, el `%h %s` del 617 sólo se muestra, `publishable` decide por ruta, `tasks-kept` (621) no lee mensajes, y un
  grep de `%s`, `publish` y `claim` en `engine/` no encontró otro parser. El único lector nuevo es el 613.
- **Decisión 1**: hecha tal como se decidió el 2026-11-29, salvo que ` (day close)` espera al 610.
- **Tradeoff 1**, commits ya publicados sin sufijo: sigue sin haber instancias con el modo prendido fuera de los bancos.
  No se midió más que eso; es lo que dice el caso.
- **Tradeoff 2**, retroceso sólo en el texto: comprobado. Las cuatro aserciones cambiadas fallan con el motor de
  `18739c83` y el valor viejo como `actual` (`612-adjusted-red-head.txt`, 09:38: 52 pruebas, 4 rojas, `publish ana: 1
  claim`, `… 1 done`, `… 1 reservation` y `… 2 done`). Corrieron contra el motor de antes y no antes de cambiar
  `message`, que es lo mismo que el caso pedía. Sin la clave, la sonda da diff vacío contra la línea de base.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 598 queda con su sufijo puesto; el 593 y el 601 publican con él; el 611 lo va a usar; el 613 lo
  lee.

Lo que el enunciado no preveía:

- **`SUFFIX` en el módulo del 613.** La forma del mensaje la escribe `tasks-publish.js` y la lee `tasks-pace.js`, y
  tenerla en un solo lugar es lo que evita que las dos copias diverjan (R11).
- **Soltar un hito no tiene forma propia.** `ops release <hito>` publica `publish ana: 1 claim`, sin sufijo, porque el
  reclamo borrado no entra en `claimed`. Ninguna de las cuatro formas de la decisión 1 lo cubre. **Decidido el
  2026-11-30 por quien coordina:** queda así y cuenta como «a pedido» en el 613. La clase se calcula al leer, así que
  se puede cambiar después sin tocar el historial; el mensaje, en cambio, queda escrito.

Anotado, sin arreglar. Ninguno impide entregar.

- **Lo que queda del cierre del día es del 610**: llamar a `publishOwn` con `reason: 'closing'`. Su línea 26 le asignaba
  el sufijo entero al 612, y la mitad de ` (day close)` que queda —publicar con `closing`— es del 610; ahora sus
  Relacionados lo dicen.
- **Un mensaje escrito a mano con la forma del motor** se lee igual que uno del motor. Lo que eso le hace al conteo
  está en el 613.

Lo corrido (scratchpad de la sesión, archivos `612-*` y `612-613-*`). La línea de base se corrió a las 09:31:48-52 y se
guardó a las 09:32:09; el plan (`612-plan.md`) es de ese mismo segundo y se declara escrito antes del primer cambio. La
hora del primer cambio al código no quedó registrada: el `mtime` más viejo de un archivo del motor cambiado es 09:33:17
(`tasks-publish.js`), y es el de su último cambio. El último cambio al código es de las 10:36:20 (`tasks-pace.js`, la
ronda 2), y el último a las pruebas, de las 10:47:24 (`publish-reason.test.js`, sólo el comentario de `:72-73`).

- **El rojo**: contra `18739c83`, la prueba de `:46` y la de `:74` rojas y la de `:61` verde a propósito, porque cuida
  que lo viejo no cambie (`612-613-red-head.txt`, 09:35:40). Su rojo es 612-b. Las cuatro aserciones cambiadas, rojas
  con el valor viejo (`612-adjusted-red-head.txt`, 09:38:24).
- **Las mutaciones**, en copias de `ops copy` vistas en verde antes de mutar: las tres declaradas (09:41) y otra vez
  después de la ronda 1 (10:20), rojas. Al cerrar, en una copia nueva en `/var/tmp` con el código final, 10 de 10 en
  verde antes de mutar: 612-a (sin ` (someone waits)`) pone roja la de `:46` y siete del 613, y 612-b (sufijo también a
  `now`) la de `:61` y cinco del 613; restaurada, 10 de 10 (`612-613-close-mutations.txt`, 10:40:05). La copia se borró.
- **La sonda sin modelo**: la línea de base, la de la ronda 0 (`612-613-probe-after-*.txt`, 09:44), la de la ronda 1
  (10:19) y la de cierre (`612-613-close-probe-*.txt`, 10:40:15 a 10:40:18), idéntica a la de la ronda 1 salvo los
  hashes de los commits, y sin la clave idéntica a la línea de base. Los bancos los borró la propia sonda, y se
  comprobó que no quedaron.
- **El retroceso**: 254 de 254 sobre 19 archivos (590, 592, 593, 598, 601, 602, 616, 617, 621 y los nuevos;
  `612-613-regression-v1.txt`, 09:37, sobre la ronda 0).
- **Dos revisiones independientes**, de subagentes que no construyeron. La 1 (`612-613-review-1.md`, 10:13) aprobó con
  correcciones del 613 (C1 a C3), ninguna de este caso, y comprobó que nadie más lee los mensajes. La 2
  (`612-613-review-2.md`, 10:35:53) aprobó con una corrección del 613. La ronda 2 la revisó quien coordina.
- **La cadena de `npm run ci` a mano**, sin `npm`, con lo nuevo stageado: sobre la ronda 0, exit 0, 2370 de 2370 y 179
  archivos en su piso (`612-613-ci-final.txt`, 09:49); sobre la ronda 1, exit 0, 2373 de 2373 y 179 en su piso
  (`612-613-r1-ci-2.txt`, 10:26). Sobre el código final, `node --test test/cli/*.test.js test/repo/*.test.js`: 395 de
  395 (`612-613-r2-tests.txt`, 10:37:27).
- **El contraste del cierre** (`contraste-612-613.md`, 10:45 a 10:58), de un subagente que no construyó ni cerró.
  Rehízo el rojo contra `18739c83` con las pruebas finales (57, 8 rojas, `:61` verde, `contraste-612-613-red-head.txt`,
  y 5 de 5 rojas en `tasks-pace.test.js` con `classify` sustituido, `contraste-612-613-red-head-pace.txt`), corrió
  cuatro mutaciones más sobre el código final, todas rojas (`contraste-612-613-mutations.txt`), y `test/repo` (173 de
  173) y las pruebas de los dos casos (73 de 73) sobre el árbol final, posteriores al último cambio a las pruebas
  (`contraste-612-613-repo.txt` y `contraste-612-613-tests.txt`). Trajo ocho correcciones, y se aplicaron todas.
- **`npm run ci`** sobre el código final, con el caso y el CHANGELOG escritos (`612-613-npm-ci.txt`, 11:04): exit 0,
  2373 de 2373 y «179 archivo(s) en su piso o por encima».
- **Después de pasar el estado a `resuelto`**: `issues`, `language` y `foreign-names`, en verde.

**Sin probar:** el cierre del día publicando de verdad con `closing`, que es del
610; el sufijo en el cierre de quien revisa con una prueba propia (lo cubre el mismo `message`); y una instancia real
con la clave `tasks`.

### Lista de cierre

1. hecho: `612-baseline-*.txt`, corrida a las 09:31:48-52 y guardada a las 09:32:09, con el motor de `18739c83`: el
   cierre esperado, el paso a Review y el `--now` con la misma forma. El plan es de las 09:32:09; la hora del primer
   cambio no quedó registrada (arriba).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo contra `18739c83`, las de `:46` y `:74` (`612-613-red-head.txt`) y las cuatro aserciones cambiadas
   (`612-adjusted-red-head.txt`); la de `:61`, por 612-b. En verde, 10 de 10 en la copia final y 395 de 395 en
   `test/cli` y `test/repo` (`612-613-r2-tests.txt`).
4. hecho: las tres declaradas, rojas dos veces (`612-613-mutations-2.txt` y `612-613-r1-mutations.txt`), y 612-a y 612-b
   sobre el código final al cerrar (`612-613-close-mutations.txt`). Ninguna sobrevive.
5. hecho: lo que se reemplaza es el mensaje de `waits`. La salida de antes y la de después lado a lado, en la sonda
   (tabla de arriba). La aserción de ausencia son las cuatro comparaciones exactas, que dejan de aceptar la forma sin
   sufijo y se vieron rojas con el motor de antes; y la de `:61`, que `now` no gane sufijo, roja con 612-b.
6. hecho: la sonda en bancos de `/var/tmp` con `ops init`, la clave `tasks`, el CLI y git reales, sin dobles, en
   sidecar y embebido, sobre el código final (10:40). Lo viejo se fue —`publish ana: 1 done` ya no sale de un cierre
   esperado— y lo nuevo aparece.
7. no aplica: el cambio es motor puro, sin modelo ni runner.
8. hecho: corrieron sidecar, embebido y sin la clave; `done` esperado, `review`, `--now` y `claim` por el CLI;
   `closing` por `publishOwn` directo; el cierre de quien revisa, sin prueba propia del sufijo. La sonda y las
   mutaciones de cierre son posteriores al último cambio al código y anteriores al de las pruebas (10:47:24, un
   comentario); las del contraste, `test/repo`, las pruebas de los dos casos y `npm run ci` (11:04), posteriores a
   todo. La cadena a mano y el retroceso de 254 son de las rondas 0 y 1.
9. hecho: dos modos, dos máquinas (ana publica y beto recibe en el banco de `tasks-bench`), dos personas y dos motores
   (`18739c83` y el final).
10. hecho: quien lee mensajes del árbol, buscado por la revisión 1 (arriba): sólo el 613. Las pruebas que comparaban el
    mensaje exacto son las cuatro cambiadas; la de `done-reviewer.test.js:156` sigue. Al 610 le queda publicar con
    `closing`, escrito en sus Relacionados. Las citas al plan que corrió el agregado al punto 8 se corrigieron: el 615
    (`:635-636`); y las que ya estaban viejas, el 618 (`:643` y `:699-700`), el 619 (`:643`) y el 624 (`:793-797`).
11. hecho: dos revisiones independientes. La 1 (10:13) aprobó con correcciones del 613; la 2 (10:35:53) aprobó con una
    corrección del 613 (R1), y la ronda 2 que la aplicó la revisó quien coordina. Ninguna halló nada de este caso que
    impida entregar.
12. hecho: la pasada de quien construyó (rondas 0 y 1, `612-613-builder-report.md`) y la de quien cierra sobre el diff
    final: el comentario de `SUFFIX`, el de `message`, el encabezado de `publishOwn` y los tres de
    `publish-reason.test.js`. Ninguno repite al nombre de al lado ni una razón escrita en otro lado. El de `:72` decía
    «el caso 610, que todavía no existe», y el caso existe: quien coordina lo corrigió a «que todavía no está
    construido» a las 10:47:24. La puerta de comentarios pasó sobre el árbol final en `test/repo`
    (`contraste-612-613-repo.txt`, 173 de 173) y en `npm run ci` (11:04).
13. hecho: `npm run ci` sobre el código final, con lo nuevo stageado y el caso y el CHANGELOG escritos: exit 0, 2373 de
    2373 y 179 archivos en su piso (`612-613-npm-ci.txt`, 11:04). Antes, la cadena a mano sobre la ronda 1 (exit 0,
    2373 de 2373, 179 en su piso).
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, las citas de Causa raíz, los cuatro pasos del
    Fix, las mutaciones, la nota sobre quién lee los mensajes, la decisión, los dos Tradeoffs, Contexto y Relacionados.
    Lo que le toca al 610 —publicar con `reason: 'closing'` y cambiar el texto del aviso— está en sus Relacionados.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
