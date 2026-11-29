---
caso: 607
titulo: review-noted publica en el INBOX que no se vio un rojo que Build o QA sí vieron
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 607 — Lo que Review anota de una mutación que no pudo correr llega al INBOX como trabajo pendiente, y Build o QA ya la habían corrido

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: no rompe ninguna entrega ni frena una corrida,
pero deja en el INBOX una propuesta cuyo hecho es falso. Pasó en las tres corridas reales medidas en las que
`review-noted` escribió algo, y la sesión final la repite y ofrece rehacer lo que ya estaba hecho. Sube a alta si una de
esas propuestas se promueve, o si una instancia la reporta.

## Resumen

Cuando el revisor no puede correr una mutación, por ejemplo porque el permiso le frena la copia temporal, lo anota:
«no comprobé el rojo previo». `autobuild` vuelca lo anotado al INBOX como propuesta en la fase Review, y eso pasa antes
de Verify y de QA. El revisor tampoco recibe el rojo que Build declaró. Así, la propuesta sale aunque Build ya haya
visto la prueba en rojo con una mutación (592 y 593), o aunque QA la corra minutos después (605). Queda publicada en la
carpeta de la persona, y se lee sola.

## Reproducción

No hay reproducción sin modelo: lo que se escribe depende de lo que anote el revisor. Se midió en tres corridas reales
de `autobuild`, del 2026-11-28, cada una en un banco desechable armado con `ops bench sidecar` y la receta de dos
personas del 601 (`test/support/tasks-bench.js`, `machines(label, 'sidecar')`), con `claude -p '/autobuild …'`:

1. **Caso 592, corrida 3** (`/autobuild`, recorrido entero, USD 7,98). Build declaró en `redFirst` el rojo de la
   mutación: `r2`, «mutación return '200'», con `AssertionError … '200' !== 200 (npm test ex…`. Después Review anotó y
   `review-noted` escribió `people/ana/inbox/propuestas/rojo-previo-cobrar-sin-ver.md`. El cierre del 592 no lo nombra:
   salió al escribir este caso, leyendo el journal de esa corrida.
2. **Caso 593** (`/autobuild`, recorrido entero, USD 8,86). El informe de la corrida dice: «la entrada de INBOX
   `mutacion-sumar-sin-correr` (de review-noted) dice que la mutación no se corrió. Según la sesión, el build sí la
   corrió: `ops copy` → Write `a - b` → `npm --prefix <copia> test` exit 1». El cierre del 593 la anota como «Una
   entrada de INBOX falsa del agente».
3. **Caso 605, corrida 2** (`/autobuild --role review --task sumar`, desde otra máquina, USD 4,31). Ahí Build no
   viaja: la evidencia se rehace en esta sesión. `review-noted` escribió `sumar-rojo-previo-sin-comprobar`, y QA corrió
   la mutación después y la vio en rojo.

En la corrida 2 del 601 (`--role review` en la misma máquina) **no pasó**: su journal no tiene `review-noted` y su
transcripto de review no escribe nada bajo `inbox/`. Tampoco en la de review del 606. En esas dos el revisor no dejó
nada anotado. De las cinco corridas con revisor guardadas, `review-noted` escribió en tres, y en las tres pasó esto.

El orden de las fases, en los journals de las tres:

```
592 corrida 3   build → review → review-noted → verify → qa → done
593             build → review → review-read → review-noted → verify → qa → done
605 corrida 2   review → review-read → review-noted → verify → qa → done
```

## Síntoma

Lo que el revisor le pasó a `review-noted`, citado del prompt que recibió (transcripto de la sesión):

```
593: Lo anotado: ["No se corrió una mutación (romper sumar y ver la prueba en rojo), porque el entorno pidió
     aprobación para crear la copia temporal. La aceptación tampoco declara ninguna mutación. …"]
605: Lo anotado: ["No comprobé en esta revisión el rojo previo de la prueba, porque el sandbox no me dejó correr la
     mutación (`a + b` cambiada por `a - b` en una copia temporal). …"]
```

Y lo que quedó publicado. En el 605:

```
- **sumar-rojo-previo-sin-comprobar** — La revisión de sumar no vio en rojo `assert.equal(sumar(2,3),5)` porque el
  sandbox no dejó correr la mutación (`a + b` → `a - b` en una copia temporal); se resuelve corriendo esa mutación en
  una copia y registrando el rojo. (autobuild · sumar · …)
```

El `qa:` de `done/sumar.md` de esa misma corrida dice: «Mutación en una copia hecha con ops copy: cambiar a + b por
a - b hizo que node --test test/sumas.test.js saliera con exit 1 (AssertionError: -1 !== 5)». La sesión final repitió
la propuesta como «nadie vio la prueba fallar» y ofreció correr la mutación.

## Causa raíz

- **El orden.** `automatization/workflows/autobuild.js:2407-2410` escribe lo anotado con `label: 'review-noted'`,
  todavía en la fase Review. Verify empieza en `:2414` y QA en `:2577`. El orden ya estaba antes de 0.125.0 (en `HEAD`
  `dfdfb67c`, `:2332` contra `:2499`). Lo que se vuelca sale de `review.concerns` sin filtro por fase
  (`:2396-2398`). El filtro de `:2390` (`proposes === false`, caso 262) saca lo que se miró y dio bien, no lo que no
  se pudo mirar.
- **Lo que el revisor no recibe.** El prompt de Review (`:2154-2176`) lleva la aceptación, las condiciones de la
  crítica, el diff y el commit, pero no `build.redFirst`, y no dice que Verify y QA corren después. `build.redFirst` lo
  usan `:2013`, `:2117`, `:2500`, `:2542` y el cierre (`:2641`), y ninguno es Review. Así que el revisor no tiene
  manera de saber que el rojo ya se vio, ni de que se va a ver.

## Fix propuesto

**A preguntar** (cambia lo que una instancia recibe en su INBOX, y baja con el paquete): cambiar el orden, o acotar lo
que `review-noted` puede afirmar.

- **A, cambiar el orden.** Lo anotado se escribe después de QA, y quien lo escribe recibe `build.redFirst`, lo que
  Verify corrió y la evidencia de QA. Con eso descarta la nota que esos hechos contestan. Cubre las tres corridas: en
  el 592 y el 593 el rojo estaba en `redFirst`, y en el 605 en QA. El costo: lo anotado tiene que escribirse también
  en cada parada entre Review y QA (`verify-failed`, `qa-failed`, `handBack`), o se pierde en las corridas que paran
  ahí.
- **B, acotar lo que se afirma.** Review recibe `build.redFirst` y el aviso de que Verify y QA corren después, y lo que
  no pudo correr no lo anota como propuesta. La nota que pase igual sale rotulada «visto hasta Review». No mueve
  nada, pero depende de que el modelo lo cumpla, y en el 605 no hay `redFirst` (la evidencia no viaja entre máquinas).
  Ahí el aviso de QA es lo único que lo evita.

**Recomendación: A.** Es la única que se apoya en hechos que el motor ya tiene en el momento de escribir, y no en lo
que el revisor decida anotar. Suma B en una sola frase, «el rojo previo lo comprueban Build y QA», porque es barata y
corta la nota en el origen.

Mutaciones a declarar con A (R29): escribir lo anotado otra vez antes de Verify pone roja una prueba de
`test/workflows/autobuild*.test.js` que asercia `review-noted` después de `qa` en los pedidos del arnés. Sacar
`build.redFirst` y la evidencia de QA del prompt de `review-noted` pone roja la que los busca ahí. Y no escribir lo
anotado en una parada entre Review y QA pone roja la que lo pide en `qa-failed`.

## Tradeoffs

- **Las paradas intermedias** (A): hoy lo anotado se escribe aunque la corrida pare en Verify o en QA. Movido, cada
  salida entre Review y QA tiene que escribirlo, o esas notas se pierden. Es una quita disfrazada (R29): se compara la
  salida de antes y la de después sobre una corrida que para en `qa-failed`.
- **El juicio de quien escribe** (A): descartar «lo que los hechos contestan» lo hace un agente, no un filtro. Por la
  regla de los guards no se resuelve con una lista de palabras. Una nota legítima sobre otra cosa podría caer, así que
  el prompt dice qué se descarta: sólo lo que afirma que algo no corrió y los hechos muestran que corrió.
- **La prueba real**: cuesta una corrida de `autobuild` con revisor (unos USD 5 a 9). Que el revisor anote una
  mutación que no pudo correr no se provoca a voluntad: pasó en 3 de las 5 corridas con revisor medidas. Lo que no
  depende del modelo (el orden de las fases, qué recibe cada prompt) se prueba con el arnés, sin modelo.
- **Lo que ya quedó publicado** en los INBOX de las instancias no se corrige solo. Se dice en el CHANGELOG.

## Contexto de descubrimiento

Cierre del caso 605, 2026-11-28, en la corrida 2 (lo inesperado (a) de su informe). El 593 ya lo había anotado como
menor, y la corrida 3 del 592 salió al buscar si había pasado antes.

## Relacionados

- 262 (lo que Review deja anotado y dio bien no va al INBOX) y 101 (el tope y la forma de lo que se vuelca): la misma
  salida, otro filtro.
- 593 y 605: donde se vio. 592: donde pasó sin que nadie lo anotara.
- 605 (la evidencia de Build no viaja entre máquinas), que deja a QA como única fuente del rojo en la revisión cruzada.

## Cierre

Se construyó la recomendación del caso: A, con la frase de B. La persona eligió las dos el 2026-11-29, y el mismo día
decidió cerrar sin la corrida real, porque el disparo no se provoca a voluntad y lo que no depende del modelo está
probado sin él (punto 7). Lo que cambia es cuándo se escribe lo anotado y qué recibe quien lo escribe; el filtro de lo
que se vuelca no se tocó. Se cerró después de dos revisiones independientes, del contraste del cierre
(`contraste-607.md`) y de aplicar sus correcciones: tres mutaciones que sobrevivían ganaron su prueba y se sacó un
comentario repetido. Después corrió `npm run ci` sobre el código final.

- `automatization/workflows/autobuild.js:1032-1034`: `unwritten`, lo que Review dejó anotado y todavía no se escribió.
  `halt` lo escribe antes de `commitBlocked` (`:1035`), así que entra en el commit de la parada.
- `autobuild.js:2444-2450`: Review ya no escribe. Arma `unwritten`, que se pone en `null` antes de escribir, y el
  pedido de `review-noted` suma `ranAfterReview()`. Después del bloque de QA, `:2644` lo escribe.
- `autobuild.js:2133-2160`: `verified` y `qa` se declaran antes de Review, para que una parada de Verify no caiga en la
  TDZ. `gatesSeen` guarda la última pasada de Verify que contestó y `tried` marca a qué fase se le preguntó.
  `ranAfterReview()` dice el rojo que Build declaró, o en la revisión cruzada que «la evidencia de Build no viaja desde
  otra máquina»; los comandos de Verify con su exit code y si pasó; y lo que vio QA con sus mutaciones. Lo que no corrió
  lo nombra, en tres formas: «no llegó a correr», «se le preguntó y no devolvió resultado» o «QA no corre en el carril
  <carril>». Termina con el descarte: «Descartá sólo la nota que afirma que algo no corrió o no se vio —una prueba en
  rojo, una mutación, un gate— y estos hechos muestran que sí; las demás van todas, aunque hablen de lo mismo».
- `autobuild.js:2516-2522` y `:2575`: las dos pasadas de Verify pasan por `askVerify`, con el mismo pedido, schema y
  label que antes. `:2624` marca que a QA se le preguntó.
- `autobuild.js:2193-2194`, B: el primer pedido de Review suma «El rojo previo lo comprueban Build y QA.». La pasada
  extra y la re-revisión no la llevan.
- Pruebas: `test/workflows/autobuild-review-noted.test.js`, nueva, con 13. En `autobuild-review.test.js`,
  `autobuild-refs.test.js` y `autobuild-review-verify.test.js`, la clave `Review|review-noted` pasa a `QA|review-noted`.
  En «lo que no bloquea se anota y no manda a tocar código» (`autobuild-review.test.js:135-136`), las escrituras en
  Review bajan de 1 a 0, y la prueba pide además `QA|review-noted`.

Contra el caso:

- **Prioridad**, media: no se movió. La condición de escalada es que una de esas propuestas se promueva o que una
  instancia la reporte. Con el arreglo, la nota llega a quien escribe junto a los hechos que la contestan, pero el
  descarte sigue siendo del agente (N3, en «Anotado»). Lo que ya quedó publicado en los INBOX tampoco cambia.
- **Resumen**: se hizo, en sus dos daños. El orden: lo anotado se escribe después de QA, o en la parada que llegue
  antes. Lo que el revisor no recibía: quien escribe lo anotado recibe `build.redFirst`, Verify y QA, y el revisor
  recibe la frase de B.
- **Reproducción**: las tres corridas no se repitieron con agentes (punto 7). Se repitió su mecanismo sin modelo, con
  el arnés y `607-probe.js`: una nota «no comprobé el rojo previo» en Review, en el camino feliz, en `verify-failed` y
  en `qa-failed`. Contra `HEAD` `5d4f4ca3` (`607-baseline-probe.txt`, repetida idéntica byte a byte en
  `-rerun`), contra el árbol (`607-after-probe.txt`, 12:33) y sobre el código final, en una copia bajo `/var/tmp`
  (`607-close-probe.txt`, 12:58, idéntica a la de las 12:33 salvo la ruta):

```
                 HEAD                                                final
camino feliz     review → Review|review-noted → verify → qa → done   review → verify → qa → QA|review-noted → done
verify-failed    review → Review|review-noted → verify → block       review → verify → Verify|review-noted → block
qa-failed        review → Review|review-noted → verify → qa → block  review → verify → qa → QA|review-noted → block
recibe redFirst, Verify y QA     false, false, false                 true, true, true (QA false en verify-failed)
Review dice la frase de B        false                               true
```

  Lo que recibe, sobre el código final. En el camino feliz: «Build declaró en rojo [{"test":"TestAltaDuplicada",
  "failure":"want error, got nil"}]; Verify corrió [{"cmd":"go test ./...","exitCode":0}] y pasó; QA pasó: alta rechaza
  el duplicado contra la API real». En `verify-failed`, «… y no pasó (rojo: TestAltaDuplicada); QA no llegó a correr».
  En `qa-failed`, «QA no pasó: el alta acepta el duplicado contra la API real».

  Las tres corridas, una por una:
  1. 592, corrida 3: el rojo de la mutación estaba en `redFirst`, y ahora llega en el pedido (primera fila).
  2. 593: el `redFirst` sólo traía el rojo de ausencia, y la mutación de Build quedó en una `note` de `discovered`, que
     no viaja. El rojo llega por las `mutations` de QA, que la vio en rojo (`-1 !== 5`, journal de la corrida; lo
     cubre «lo que QA corrió de las mutaciones de Build llega a quien escribe lo anotado»).
  3. 605, corrida 2, cruzada: `redFirst` no viaja, y el pedido lo dice; el rojo llega por QA. La prueba «en la
     revisión cruzada, lo anotado dice que la evidencia de Build no viaja y se escribe al parar en QA» cubre esa forma.
  Que el agente, con esos hechos, no publique la nota es lo que no se corrió («Sin probar»).
- **Síntoma**: el texto que el revisor anotó llega igual a quien escribe. La prueba «lo anotado se escribe después de
  QA…» exige que la nota esté en el pedido: el recorrido no la filtra, la descarta el agente.
- **Causa raíz**: las citas, abiertas en el código final.
  - `autobuild.js:2407-2410` (escritura en Review) es hoy el armado de `unwritten`, en `:2444-2450`. La escritura pasó
    a `:2644`, después de QA, y a `halt` (`:1034`).
  - Verify `:2414` es `:2454` y QA `:2577` es `:2623` (`phase('QA')`). En `HEAD` eran `:2416` y `:2579`.
  - El filtro del 262 (`:2390`) es `:2425`, sin cambio. Lo que se vuelca (`:2396-2398`) es `:2431-2434`, sin cambio.
  - El prompt de Review (`:2154-2176`) es `:2191-2211`, y lleva la frase de B.
  - Los usos de `build.redFirst` (`:2013`, `:2117`, `:2500`, `:2542`, `:2641`) son hoy `:2019`, `:2114`, `:2123`,
    `:2546`, `:2588`, `:2591` y `:2689`. El nuevo, `:2143`, es el de `ranAfterReview()`. Review sigue sin recibirlo:
    recibe la frase.
- **Fix propuesto**: A se hizo, con dos diferencias.
  - Las paradas no se enumeraron. Todas las salidas entre Review y QA pasan por `halt`, y ahí se escribe (R27), así
    que una parada nueva nace escribiendo. La revisión 1 lo comprobó: entre Review y QA no hay `stop(`, `continue` ni
    `throw`, y `handBack` termina en `halt` en sus dos ramas.
  - En el carril `directo` QA no corre, y el pedido lo dice: «QA no corre en el carril directo», y si Build declaró
    mutaciones, que quedan sin correr. El caso no lo preveía (abajo).
  - B, en su frase sola, como recomendaba el caso. No se agregó el rótulo «visto hasta Review», porque A escribe
    después de QA.
- **Mutaciones declaradas** (R29): se hicieron las tres, y se repitieron sobre el código final, en una copia en verde
  (361 de 361) bajo `/var/tmp` (`607-close-mutations.txt`, 12:59).
  - Escribir otra vez antes de Verify (M1) pone rojas 14 pruebas, entre ellas «lo anotado se escribe después de QA…».
  - Sacar los hechos del pedido (M2) pone rojas 9, entre ellas la misma.
  - No escribir en `halt` (M3) pone rojas 7, entre ellas «una corrida que para en qa-failed escribe igual lo
    anotado…».
  Las demás son M4-M9 y M2b (`607-mutations.txt`, 12:31) y M10-M14 (`607-mutations-r1.txt`, 12:44), todas rojas sobre
  sus versiones: sacar la escritura después de QA, la frase de B, la rama de la cruzada, la limpieza de `unwritten`, el
  descarte; escribir después del commit de la parada; leer el `qa` sintético del carril mecánico; y las tres de
  `gatesSeen` y `tried`. La de R2-2, sacar la condición `unrun.length`, pone roja la prueba del carril directo, 11 de
  12; la rehizo el contraste del cierre sobre el código final (`contraste-607-mutations.txt`, 13:08), y coincide con
  lo que informó quien construyó. El contraste sumó X1, armar `unwritten` sin nada anotado, roja (2 pruebas), y X5,
  sin `exitCode` en los comandos de Verify, roja (3). Y encontró tres que sobreviven en `ranAfterReview()`, el hecho
  con el que el agente decide qué descartar: X2 («Verify no pasó» se lee «pasó», `:2148`), X3 («QA no pasó» se lee
  «pasó», `:2154`) y X4 («Build no declaró ningún rojo» cambiado por «Build declaró en rojo []», `:2144`). Ninguna
  aserción mira esas frases. Las contestó quien construyó con dos aserciones y un caso nuevo en
  `autobuild-review-noted.test.js`: `/y no pasó \(TestAltaDuplicada en rojo\)/` en `verify-failed`, `/QA no pasó: el
  alta acepta el duplicado/` en `qa-failed`, y «sin rojo declarado, lo anotado dice que Build no declaró ninguno», con
  `redFirst: []`. En una copia de `ops copy` con 362 de 362 en verde antes de mutar, X2, X3 y X4 ponen roja cada una
  su prueba, y al restaurar quedan 0 fallas (`607-mutations-x.txt`, 13:14). Ninguna sobrevive.
- **Tradeoff, las paradas intermedias**: se hizo, y es la quita. Antes y después en `verify-failed` y `qa-failed`, en
  la tabla de arriba: en `HEAD` lo anotado se escribía en Review y la corrida paraba después; en el final se escribe en
  la fase que para, antes de `planning-block`. Las dos salidas lo escriben. `607-sides-before.txt` y `-after.txt`
  (12:33, repetidos idénticos sobre el código final en el contraste) comparan además el pedido sin la clave `tasks`,
  en una línea y en la revisión cruzada. Cambian sólo el
  orden, el pedido de `review-noted` y la frase de B. Las devoluciones de `--role review` por Verify o por QA
  (`verify-return`, `qa-return`) y la de hallazgos (`review-findings`) también escriben, y lo cubren sus pruebas.
- **Tradeoff, el juicio de quien escribe**: se hizo como decía el caso. El descarte lo decide el agente, con una
  instrucción y sin lista de palabras, y sólo cubre la nota que afirma que algo no corrió cuando los hechos muestran que
  sí. La revisión 1 leyó los bordes. Una mutación que sobrevivió no se descarta, porque QA trae su `red`. Un gate que
  Verify no corrió no aparece en los comandos, así que tampoco se descarta. El riesgo que queda es N3, en «Anotado».
- **Tradeoff, la prueba real**: no se corrió, por la decisión del punto 7.
- **Tradeoff, lo ya publicado**: se dice en el CHANGELOG, en la entrada de 0.125.0.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 262: su filtro (`isRecord`) no cambió.
  - 101: el tope y la forma no cambiaron, y su prueba, «lo anotado entra al INBOX con tope…», sigue en verde con la
    clave nueva.
  - 593 y 605: sus cierres anotaban este defecto, y ahora dicen que lo ataja el 607, sin probarlo con modelo.
  - 592: su cierre no lo nombraba, y no se tocó.
  - 605, la evidencia que no viaja: la cruzada lo dice en el pedido, y QA queda como la fuente del rojo.

Lo que el enunciado no preveía:

- **En el 593 el rojo no estaba en `redFirst`** (contraste del cierre, sobre el journal de la corrida). El «Fix
  propuesto» dice que en el 592 y el 593 el rojo estaba en `redFirst`. Vale para el 592 (`r2`, «mutación return
  '200'»). En el 593, `redFirst` sólo trae `r1`, el rojo de ausencia (`Cannot find module '../src/sumas.js'`), y la
  mutación de Build quedó como `kind: note` en `discovered`. El rojo que contesta la nota es el de QA, en sus
  `mutations` con `red: true`. A lo cubre igual, porque el pedido lleva lo que vio QA.

- **El carril directo** (C1, revisión 1). En `directo`, Review corre y QA no, y `qa` era el objeto sintético del carril
  mecánico, así que el pedido decía «QA pasó: carril mecánico…». Una nota verdadera, «QA no corrió la mutación
  declarada», quedaba frente a un hecho que parecía contestarla. Ahora dice «QA no corre en el carril directo», y con
  mutaciones declaradas, «: las mutaciones que Build declaró quedan sin correr» (R2-2). La sonda de la revisión sobre el
  código final (`607-close-sondas-r1.txt`, 13:00) da «Verify corrió [{"cmd":"go test ./...","exitCode":0}] y pasó; QA
  no corre en el carril directo», sin la frase de las mutaciones.
- **«No llegó a correr» falso** (N2, revisión 1). Si la segunda pasada de Verify, la que sigue a `missing-tests`,
  devolvía `null`, el pedido decía que Verify no había corrido, y lo mismo QA. Ahora `gatesSeen` dice lo que contestó
  la primera, «y la pasada siguiente no devolvió resultado», y `tried` separa «a Verify se le preguntó y no devolvió
  resultado» de «no llegó a correr». La redacción «se le preguntó» es R2-1, de la revisión 2: «corrió» afirmaba de
  más. Sobre el código final (`607-close-sondas-r1.txt`): con Verify en `null`, «a Verify se le preguntó y no devolvió
  resultado; QA no llegó a correr»; con QA en `null`, «… y pasó; a QA se le preguntó y no devolvió resultado».
- **La TDZ**: con `verified` y `qa` declarados en su fase, una parada en Verify que escribiera lo anotado leía `qa`
  antes de declararlo. Se declaran antes de Review.

Anotado, sin arreglar. Ninguno impide entregar.

- **N1**: un corte duro o una excepción entre Review y QA pierde lo anotado, que en `HEAD` ya estaba en disco, aunque
  sin commitear. Al retomar, Review vuelve a correr y lo regenera; se pierde sólo si nadie retoma.
- **N3**: el descarte es del modelo. Una nota genérica sobre el rojo de una prueba, frente a un `redFirst` de otra,
  podría caer. Nada más lo ataja.
- **N5**: el pedido de `review-noted` crece con `verified.details`, `qa.evidence` y las mutaciones con su `output`, y
  no tiene tope propio.
- **Lo descartado no deja rastro**: `review-noted` no tiene schema, así que la nota que el agente tira no aparece en
  `done/` ni en el log. Darle uno cambia lo que devuelve la fase y el conteo de escrituras que miden varias pruebas: es
  otra decisión.
- **Las fixtures de la prueba nueva** repiten las de `autobuild-roles` y `autobuild-tree`. Son datos, no dobles (R18).
- **Preexistente**: con `--role review`, una devolución por `verify-return` o `qa-return` escribe lo anotado y la
  re-revisión lo vuelve a anotar, así que queda dos veces en el INBOX. Sin `commitPerTask`, lo escrito en una parada
  queda sin commitear. Las dos pasaban igual en `HEAD`.

Lo corrido (scratchpad de la sesión, archivos `607-*`, `contraste-607-*` y `r1/`). El último cambio al motor es de las
12:53:35 (`autobuild.js`, R2-1 y R2-2). El último a las pruebas es de las 13:14:43 (`autobuild-review-noted.test.js`:
las aserciones de X2, X3 y X4 y los comentarios del punto 12). Las pruebas cuyas claves cambiaron son de las 12:30:45.

- **La línea de base**: `test/workflows` en `HEAD`, 349 de 349 (`607-baseline-workflows.txt`, 12:28), la sonda contra
  `HEAD` dos veces, idénticas, y el plan (`607-plan.md`, 12:28), antes del primer cambio.
- **El rojo**: las 9 primeras pruebas nuevas contra `HEAD`, 7 rojas, cada una por su aserción
  (`607-red-at-head.txt`, 12:29). Las 2 verdes son invariantes, «una sola vez» y «sin nada anotado, nada». La primera la
  cuida M7 y la segunda X1 (`contraste-607-mutations.txt`). Las 3 de la revisión 1, rojas contra la versión anterior
  (`607-r1-red.txt`, 12:43). Las 3 que cambió la revisión 2, rojas contra la versión anterior (`607-r2-red.txt`,
  12:53). Y la prueba final contra `HEAD`, en el contraste del cierre: 10 de 12 rojas, todas por `AssertionError`, con
  las mismas 2 invariantes en verde (`contraste-607-red-head.txt`, 13:07).
- **Las mutaciones**: arriba, en «Mutaciones declaradas».
- **Las sondas sin modelo**: la reproducción y el lado a lado, arriba. Al cerrar, sobre el código final, `607-probe.js`
  en la copia (`607-close-probe.txt`, 12:58) y `r1/direct.js` y `r1/n2.js` (`607-close-sondas-r1.txt`, 13:00). La copia
  se borró después de resolver su ruta (`/var/tmp/cauce-607-close`, 12:59).
- **Dos revisiones independientes**, de subagentes que no construyeron: `607-review-1.md` (12:40), aprobar con
  correcciones (C1, y N2 y N4 corregidos), y `607-review-2.md` (12:52), aprobar, con R2-1 y R2-2 de redacción.
- **La cadena de ci a mano**, sin `npm`, con todo stageado: `607-ci.txt` (12:36), 2285 de 2285; `607-ci-r1.txt`
  (12:51), 2288 de 2288; y `607-ci-r2.txt` (12:57), después del último cambio al código: `check`, `automation check`,
  `integration check` y `dead-code` con exit 0, y `coverage.sh` con 2288 de 2288, 174 archivos en su piso, exit 0.
- **El contraste del cierre** (`contraste-607.md`, 13:07-13:10), de un subagente que no cerró: rehízo el rojo contra
  `HEAD`, las mutaciones, la sonda y el lado a lado sobre el código final, y trajo once correcciones, aplicadas.
- **`npm run ci`** sobre el código final (`607-npm-ci.txt`, 13:21): exit 0, 2289 de 2289, 174 archivos en su piso.

**Sin probar:** lo que sigue.

- Que un agente real, con los hechos en el pedido, descarte la nota falsa y deje pasar las demás: pide una corrida de
  `autobuild` con revisor (unos USD 5 a 9) en la que el revisor anote, y eso pasó en 3 de 5 corridas medidas. La
  persona decidió cerrar sin ella (punto 7).
- Que el revisor, con la frase de B, deje de anotar el rojo previo: depende del modelo.
- Un corte duro entre Review y QA (N1): no se corrió.
- Codex, Gemini y Antigravity, que no ejecutan `autobuild.js`.
- Windows.

### Lista de cierre

1. hecho: `607-baseline-workflows.txt` (12:28), 349 de 349 en `HEAD` `5d4f4ca3`, y `607-baseline-probe.txt`, con el
   arnés contra `HEAD`: `Review|review-noted` antes de Verify en las tres formas y ningún hecho en el pedido. Repetida
   idéntica byte a byte (`607-baseline-probe-rerun.txt`).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo, 7 de 9 contra `HEAD` (`607-red-at-head.txt`, 12:29), las pruebas nuevas de cada revisión contra la
   versión anterior (`607-r1-red.txt`, 12:43, y `607-r2-red.txt`, 12:53), y la prueba final contra `HEAD`, 10 de 12
   (`contraste-607-red-head.txt`, 13:07). Las 2 verdes son invariantes, y las cuidan M7 y X1. En verde sobre el código
   final, 361 de 361 en `test/workflows` en la copia (12:58) y 2288 de 2288 en la cadena de ci (`607-ci-r2.txt`, 12:57);
   con las pruebas de X2, X3 y X4, 362 de 362 en la copia (`607-mutations-x.txt`, 13:14) y 2289 de 2289 en
   `npm run ci` (`607-npm-ci.txt`, 13:21).
4. hecho: las tres declaradas, M1, M2 y M3, rojas sobre el código final
   (`607-close-mutations.txt`, 12:59, y otra vez en el contraste), en copias con 361 de 361 en verde antes de mutar y 0
   fallas al restaurar; M2b y M4-M14, rojas sobre sus versiones (`607-mutations.txt` y `607-mutations-r1.txt`); y R2-2,
   X1 y X5, rojas sobre el código final (`contraste-607-mutations.txt`). X2, X3 y X4 sobrevivían
   (`contraste-607-mutations.txt`, 13:08); con dos aserciones y un caso nuevo, cada una pone roja su prueba en una copia
   con 362 de 362 en verde antes de mutar y 0 fallas al restaurar (`607-mutations-x.txt`, 13:14). Ninguna sobrevive.
5. hecho: lo que se quita es la escritura de lo anotado en Review, antes de Verify. La aserción de ausencia es la de
   `autobuild-review.test.js:135`, «ninguna escritura en Review», junto a «se escribió antes de Verify» y «se escribió
   antes de QA» en la prueba nueva. Devolver lo quitado (M1) pone rojas 14 pruebas. Lo que el cambio de lugar podía
   perder, las paradas, tiene su lado a lado en «Reproducción» (`verify-failed` y `qa-failed`) y en `607-sides-*`, y su
   mutación (M3).
6. hecho: el arnés ejecuta el recorrido real de `autobuild.js`, con las respuestas de los agentes fijadas; no hay
   banco que mida esto sin modelo. Sobre el código final (`607-close-probe.txt`, 12:58), lo viejo se fue:
   `Review|review-noted` no aparece en ninguna de las tres formas, y el pedido pasó de no tener ningún hecho a tenerlos.
7. hecho: la corrida real de `autobuild` con revisor (unos USD 5 a 9) no se corrió. La persona decidió el 2026-11-29
   cerrar sin ella, porque que el revisor anote una mutación que no pudo correr no se provoca a voluntad (3 de 5
   corridas medidas), y una corrida en la que no anote no prueba nada. Lo que no depende del modelo se ejerció sin él:
   el orden de las fases, qué recibe cada pedido y la escritura en cada parada, con el arnés, la sonda y las
   mutaciones. Lo que sólo prueba una sesión real, que el agente descarte la nota falsa, está en «Sin probar».
8. hecho: corrieron el camino feliz, `verify-failed`, `qa-failed`, `commit-failed`, las devoluciones de `--role review`
   por Verify y por QA, `review-findings` en la cruzada, el carril directo con y sin mutaciones declaradas, Verify en
   `null` en la primera y en la segunda pasada, QA en `null`, y sin nada anotado. Sin la clave `tasks`, en una línea y
   en la cruzada, en el lado a lado. No corrió lo de «Sin probar». Son posteriores al último cambio al código (12:53:46)
   el ci (12:57), la sonda, las mutaciones y las sondas de la revisión al cerrar (12:58-13:00), y todo el contraste
   (13:07-13:10). Son posteriores al último cambio a las pruebas (13:14:43) las mutaciones X2-X4 (13:14) y `npm run ci`
   (13:21). Son anteriores la línea de base y el rojo contra `HEAD`, que miden el motor de antes. El lado a lado de las
   12:33, anterior a C1, N2, R2-1 y R2-2, lo repitió el contraste sobre el código final y dio idéntico byte a byte
   (`contraste-607-sides-{before,after}.txt`). El contraste sumó un volcado completo de 8 escenarios, cada pedido entero
   y su resultado (`contraste-607-full-{before,after}.txt`): sin `tasks` con y sin nota, sin nota en `verify-failed`, en
   una línea, en la cruzada, `verify-failed`, `qa-failed` y el carril directo. Sacando la frase de B, el texto de
   `ranAfterReview()` y la fase y la posición de `review-noted`, todos los demás pedidos y todos los resultados son
   idénticos entre `HEAD` y el final: 0 líneas de diferencia (`contraste-607-full-normalized.diff`).
9. hecho: dos de cada cosa. Dos motores (`HEAD` y el final), tres formas de parar y dos de terminar, dos fuentes del
   rojo (`redFirst` y QA), la cruzada y la misma máquina, dos carriles (con QA y directo) y las dos pasadas de Verify.
   Dos sesiones reales no corrieron: «Sin probar».
10. hecho: los dependientes. `grep -rn review-noted`: fuera de las pruebas, lo nombran sólo los casos 262 y 605, que
    son historia. Ni `PROTOCOL.md` ni la documentación dependen de la fase. Las siete aserciones con la clave vieja
    —dos en `autobuild-refs`, dos en `-review-verify` y tres en `-review` (contraste del cierre)— pasaron a
    `QA|review-noted` y miden lo mismo, y la de `autobuild-review.test.js:135` se endureció (revisión 1). El cierre
    sigue corriendo `ops done` y `check --closed` después de la escritura nueva. Los cierres del 593 y el 605 dicen
    ahora que lo ataja el 607.
11. hecho: dos revisiones de subagentes que no construyeron. La 1 trajo C1, que impedía entregar, y N2 y N4, corregidos
    y revisados por la 2, que aprobó. Las correcciones de redacción de la revisión 2, R2-1 y R2-2 (12:53:35 y
    12:53:46, contra 12:52:42 de la revisión), son posteriores a las dos revisiones: las revisó quien cierra, leyendo
    las líneas del diff (`autobuild.js:2150`, `:2153` y `:2156`, y sus pruebas) y con las sondas de la revisión sobre
    el código final (`607-close-sondas-r1.txt`). Las pruebas que se sumaron después del contraste, para X2, X3 y X4, y
    los comentarios del punto 12 los revisó quien coordina.
12. hecho: la pasada de quien construyó, sobre los tres comentarios nuevos del motor y la cabecera de la
    prueba. Sacó del de `halt` el «después de QA», que repetía el de `review-noted`, y la puerta de comentarios encontró
    otra copia en una prueba nueva, que se quitó (`comments.test.js`, 5 de 5). Quien cierra releyó los cinco comentarios
    del diff final (`:1030-1031`, `:2133-2134`, `:2137-2138`, `:2151` y `:2441-2442`): ninguno es falso ni repite otro.
    El contraste encontró sin repasar los comentarios de la prueba nueva fuera de la cabecera. Quien construyó sacó el
    que repetía la razón de `autobuild.js:2151`; el de B dice ahora «La frase de la salida B, que la decisión suma a
    A.»; y los otros tres quedan, cada uno con su razón: la cabecera, «una parada después de QA» y las devoluciones.
13. hecho: `npm run ci` sobre el código final, a las 13:21: exit 0, 2289 de 2289, 174 archivos en su piso
    (`607-npm-ci.txt`). Antes, la cadena corrida a mano,
    sin `npm`, con los cinco pasos, con lo stageado y después del último cambio al código: `check`, `automation check`,
    `integration check` y `dead-code` con exit 0, y `coverage.sh` con 2288 de 2288, 174 archivos en su piso, exit 0
    (`607-ci-r2.txt`, 12:57). Después cambiaron sólo el caso, el 593, el 605 y el CHANGELOG, y sobre eso corrieron
    `test/repo/*.test.js`, 173 de 173 (`contraste-607-repo-tests.txt`, 13:10), y otra vez `issues.test.js`,
    `language.test.js` y `foreign-names.test.js` después de las correcciones del contraste. El `npm run ci` corrió
    después del último cambio a las pruebas (13:14:43); después cambiaron sólo el caso, y sobre eso corrieron otra vez
    esas tres.
14. hecho: el cierre recorre el caso entero, cada ítem con su destino: Prioridad, Resumen, Reproducción y sus tres
    corridas, Síntoma, las citas de Causa raíz, el Fix con A, B y sus diferencias, las tres mutaciones declaradas, los
    cuatro Tradeoffs, Contexto y Relacionados. Lo que no se hace dice dónde queda: en «Anotado» y en «Sin probar».
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea
    `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Corregido» de 0.125.0.
