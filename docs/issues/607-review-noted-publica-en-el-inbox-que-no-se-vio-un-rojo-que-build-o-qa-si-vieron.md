---
caso: 607
titulo: review-noted publica en el INBOX que no se vio un rojo que Build o QA sí vieron
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 607 — Lo que Review anota de una mutación que no pudo correr llega al INBOX como trabajo pendiente, y Build o QA ya la habían corrido

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: no rompe ninguna entrega ni frena una corrida, pero deja
en el INBOX una propuesta cuyo hecho es falso. Pasó en las tres corridas reales medidas en las que `review-noted`
escribió algo, y la sesión final la repite y ofrece rehacer lo que ya estaba hecho. Sube a alta si una de esas
propuestas se promueve, o si una instancia la reporta.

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
