---
caso: 631
titulo: un «no» o una pregunta en cualquier parte del mensaje anula la confirmación de un bloqueo
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.124.0
---

# 631 — Un «no» o una pregunta en cualquier parte del mensaje anula la confirmación de un bloqueo

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **media**: no abre nada que no debía, pero en una instancia que
entrega por chat obliga a repetir cada confirmación, y lo que la persona aprende es a contestar con una sola palabra.

## Resumen

Desde el 184, cualquier mensaje confirma lo que un guard retuvo, salvo que `refuses` lo lea como negativa. Pero
`refuses` mira el mensaje entero: un «no», «ni», «sin» o «nunca» en cualquier parte, o un signo de pregunta en
cualquier frase, lo vuelven negativa aunque hablen de otra cosa. Las respuestas que el 184 midió eran cortas («dale»,
«mejor no»); las de una persona que trabaja no lo son, y casi siempre traen una aclaración. «dale, abrí los cuatro y no
te olvides del último» confirma y se lee como negativa, así que lo retenido no pasa y el agente vuelve a preguntar.

El mismo `refuses` lo usan las instancias para leer una orden que nombra lo que se pide —`chat` lo exporta, aunque
`docs/public-api.md` no lo nombra—, y ahí hace el mismo daño: un mensaje que nombra el repo y dice «no» en otra frase no ordena.

## Reproducción

Desde un directorio vacío, con el paquete instalado:

```
npm init -y >/dev/null && npm i @ingeniomaps/cauce@0.124.0 >/dev/null
node -e '
const { refuses } = require("@ingeniomaps/cauce/engine/hooks/chat")
for (const m of ["dale", "dale, abrí los cuatro y no te olvides del último", "listo, sin problema",
  "sí, pero tené en cuenta que si digo otra cosa no pasa", "abrí el PR. ¿Y el CI del otro?", "no lo abras"])
  console.log(refuses(m) ? "NEGATIVA" : "confirma", JSON.stringify(m))'
```

## Síntoma

```
confirma "dale"
NEGATIVA "dale, abrí los cuatro y no te olvides del último"
NEGATIVA "listo, sin problema"
NEGATIVA "sí, pero tené en cuenta que si digo otra cosa no pasa"
NEGATIVA "abrí el PR. ¿Y el CI del otro?"
NEGATIVA "no lo abras"
```

Sólo la última es una negativa. En la instancia donde apareció, cuatro PR de una misma tanda costaron una confirmación
cada uno, y dos de las respuestas de la persona —que confirmaban— se leyeron como negativas por un «no» que hablaba de
otra cosa.

## Causa raíz

`engine/hooks/chat.js:166`, `const refuses = (text) => NEGATION.test(text) || HALT.test(text) || /[?¿]/.test(text)`:
`NEGATION` y la pregunta se buscan en todo el texto. `record` (`chat.js:184`, `answered = … && !refuses(text) && …`)
descarta así todo lo pendiente.

## Fix propuesto

Leer la negativa donde está lo que se aprueba, no en todo el mensaje:

- **Frenar** (`HALT`) sigue mirando el arranque del mensaje, como hoy.
- **Negar**: la negación cuenta si está entre las tres palabras anteriores a lo que el mensaje nombra del ítem, o, si no
  nombra nada, si está en la primera frase. «no», «mejor no», «no lo abras» siguen negando; «dale, … y no te olvides
  de…» deja de hacerlo.
- **Preguntar**: cuenta la pregunta de la frase que nombra el ítem, o de la primera frase si no nombra nada. «¿para qué
  sirve eso?» sigue sin aprobar; «abrí el PR. ¿Y el CI del otro?» aprueba.

Una instancia ya lo hizo así para sus órdenes que nombran el repo: frase por frase, sin pregunta en la frase del nombre
y sin negación entre las tres palabras anteriores.

## Revisión (2026-12-03)

Las citas se sostienen sobre `d67b3178`, antes del arreglo (después, `refuses` está en `chat.js:175` y `record` en `:193`): `chat.js:166` es `refuses` y `chat.js:184` lo usa en `record`. `docs/public-api.md` no lo
nombra. Falta un consumidor: `ordersShared` (`engine/hooks/line-scope.js:280`) también lo usa para la orden que
nombra un `git` en la instancia (caso 449). La reproducción da lo mismo con el motor de `feat/large-teams` (`e43c3fd8`).

**El fix propuesto no cierra su propia reproducción, y ninguna lectura por posición lo hace sin abrir negativas.**
Se midieron cuatro lecturas sobre 6 mensajes que confirman y 10 que niegan, con el `NEGATION`, el `HALT` y el
`CLAUSE` de `chat.js`:

| Lectura | Confirman y se leen como negativa | Niegan y **aprueban** |
|---|---|---|
| Hoy, el mensaje entero | 5 de 6 | 0 de 10 |
| Primera oración | 4 de 6 | 2: «dale. No, esperá», «abrilo... no, mejor no» |
| Primera cláusula | 0 de 6 | 4: además «dale, mejor no», «sí, no, mejor no» |
| Primera y última cláusula | 5 de 6 | 1: «dale. No, esperá» |
| Pregunta sólo en la primera oración, negación igual | 4 de 6 | 2: «dale. ¿Seguro que está bien?», «listo. ¿Y si rompe algo?» |

El ejemplo del resumen, «dale, abrí los cuatro y no te olvides del último», es una sola oración. Así que leer la
primera frase como oración lo sigue negando, y leerla como cláusula aprueba también «dale, mejor no». La propia
diferencia la nombró el caso 188 (`chat.js:425-429`): «dale, pero no toques nada más» y una negación sobre otro tema
no se separan leyendo palabras. Separarlos es leer intención, y eso le toca al agente, no al guard.

Lo que sí falla sin necesidad es otra cosa. Cuando el «sí» de la persona se lee como negativa, el agente hace lo que
el bloqueo le dice: «si lo que contesta es un sí, reintentá» (`approval.js:173-176`). El reintento frena con el mismo
mensaje de antes, que no dice que la respuesta se descartó ni por qué, y el agente vuelve a preguntar sin poder
explicarlo. Eso es lo que la persona vivió como «repetir cada confirmación».

## Decisiones

1. **La lectura de la negativa no cambia; el reintento avisa.** Decidido por Manuel el 2026-12-03, entre avisar sin
   aflojar, descartar el caso y leer sólo la primera cláusula. Lo que reemplaza al fix propuesto: cuando una
   respuesta a un bloqueo se lee como negativa, `record` anota lo pendiente que no aprobó y qué leyó; si el reintento
   vuelve a frenar eso y se ofrece el chat, el bloqueo dice que la respuesta no se tomó como un sí, nombra la palabra
   o la pregunta, y dice que si dudaba no se reintente. `ordersShared` y las órdenes de `orders.js` quedan como están,
   por la misma razón.

## Tradeoffs

- **La dirección segura se afina, no se abre del todo.** «listo… ¿o mejor no?» confirmaría si la duda queda en otra
  frase. Se puede mantener la regla de hoy para la última frase del mensaje, que es donde se arrepiente quien escribe.
- **El 184 midió a dos agentes con el mensaje del bloqueo**; con la lectura nueva hay que repetir esa medición con
  respuestas largas.

## Contexto de descubrimiento

Una instancia que entrega por chat: la persona pidió abrir los PR de un release y fue respondiendo a cada bloqueo. Se
quejó de tener que repetir la instrucción para cada PR y cada merge, y de que el «sí» funcionara como palabra clave en
vez de como intención. Al medir sus mensajes reales contra `refuses`, dos que confirmaban daban negativa.

## Relacionados

- **184**: sacó la lista de palabras que confirman y dejó `refuses` como la dirección segura. Este caso trae el hecho
  que el 184 no midió: respuestas largas.
- **221**: qué ítems alcanza una confirmación. Este caso no cambia el alcance, sólo qué mensaje confirma.

## Cierre

Construido en `feat/large-teams` sobre `d67b3178` el 2026-12-03, por la decisión 1: la lectura de la negativa no
cambia y el reintento avisa. Son cuatro archivos y una prueba nueva:

- `engine/hooks/chat.js`:
  - `refusal(text)` dice qué se leyó como negativa: el freno, la negación con su palabra o una pregunta.
  - `refuses` sale de ahí, así que no hay dos reglas.
  - `record` anota `unconfirmed` (lo pendiente que la respuesta no aprobó, y por qué) y lo arrastra tras un aviso del
    runner.
  - `misread(input, items)` lo devuelve si lo que vuelve a frenar estaba en esa lista.
- `engine/hooks/approval.js` (`HOW`): con el chat ofrecido, antepone el aviso.
  - En la sesión principal dice que, si era un sí, se lo explique y que lo confirme de nuevo.
  - En un subagente dice que se lo pase a quien lo lanzó.
  - En lo que el agente corrige solo (`fixable`) dice sólo qué leyó.
- `automatization/hooks/README.md` y la entrada en «Corregido» de 0.125.0 del CHANGELOG.
- `test/hooks/confirmation-misread.test.js`: siete pruebas.

Recorrido del caso:

- **Prioridad, Resumen y Síntoma.** Hecho distinto: el síntoma de las cinco confirmaciones leídas como negativa
  sigue, por la decisión 1. Lo que se fue es la mitad que costaba la vuelta: el reintento ya no repite «si contesta un
  sí, pasa» sin explicar.
- **Reproducción.** Corrida con el motor de `feat/large-teams`, igual al Síntoma. Después del arreglo da lo mismo,
  a propósito: la última prueba lo asevera sobre esos mensajes y sobre los que niegan.
- **Causa raíz.** Las citas se contrastaron y están en «Revisión».
- **Fix propuesto, los tres puntos.** Se decidió que no (decisión 1). La medición de «Revisión» muestra que la
  lectura por frase no cierra su propia reproducción y que la que sí la cierra aprueba «dale, mejor no».
- **La instancia que lo hizo así para sus órdenes.** Su lectura tiene el mismo hueco. Queda dicho en la decisión 1 que
  `ordersShared` y `orders.js` no cambian.
- **Tradeoff 1** (afinar la dirección segura). No aplica: no se afinó.
- **Tradeoff 2** (repetir la medición del 184 con respuestas largas). Hecho: se corrió con Claude Code real, abajo.
- **Contexto.** La queja era tener que repetir sin entender por qué. La corrida real muestra al agente explicándolo.
- **Relacionados.** El 184 queda como estaba, y su dirección segura está asertada. El 221 no se toca: el aviso
  sale sólo para ítems que estaban pendientes, y una prueba lo cuida.

Lo que el enunciado no preveía:

- **En Claude Code con diálogo** (`default`, `acceptEdits`, `auto`) no hay chat y el aviso no aparece. Vale para
  `dontAsk` y `bypassPermissions`, para Codex, Gemini y Antigravity, y para los subagentes.
- **En el subagente el aviso faltaba.** Lo encontró la primera revisión: lo leía quien lo lanzó sólo si el subagente
  lo reenviaba, y nada se lo pedía.
- **En la rama `fixable` el aviso contradecía a «esto lo corregís vos».** Lo encontró la segunda revisión.

Probado:

- Línea de base: la sonda `base631.js` en el arnés. El reintento tras «dale, borralo y no te olvides del log» daba el
  mismo mensaje, con «Si lo que contesta es un sí, reintentá el mismo cambio y pasa». Después, el mismo mensaje con el
  aviso delante, lado a lado (`base631.out` y `after631.out`).
- Rojo previo: la prueba nueva, sin el arreglo, dio 3 fail y 2 pass. Las dos que pasaban cuidan lo que no cambia.
  Las siete de hoy, contra el motor de `d67b3178`, dan 5 fail y 2 pass.
- Mutaciones en una copia de `ops copy` (`/var/tmp/cauce-631-mut`), las once en rojo (`mut631-final.out`, M11
  aparte):
  - M1: `record` no anota.
  - M2: sin filtro de ítems.
  - M3: no se arrastra tras el aviso.
  - M4: la pregunta no se lee.
  - M5: sin aviso al subagente.
  - M6: sin la palabra.
  - M7: la negación se lee por cláusula.
  - M8: el aviso no se muestra.
  - M9: el aviso nunca se borra. La primera revisión vio que sobrevivía y la prueba se corrigió hasta ponerla roja.
  - M10: el subagente recibe la frase de la sesión.
  - M11: sin el corte de `fixable`.
  - M1-M10 corrieron antes del corte de `fixable`; el contraste las repitió sobre el código final, las once en rojo.
  - Dos del contraste sobrevivían, y entraron con su prueba, vista en rojo con la mutación:
    - C1, el aviso también con el diálogo nativo. El cierre lo afirmaba y nada lo cuidaba.
    - C4, la pregunta escrita sólo con «?». Faltaba desde antes.
  - Las tres que siguen vivas no se observan: el aviso anotado durante un recorrido, sin pendiente o sin chat no
    llega nunca a un mensaje.
- Por los shims instalados (`guard-chat.sh` y `guard-shell.sh` con el payload del runner) en un banco `suelto`, contra
  `HEAD` (`git archive`) y el código final, con «dale, borralo y no te olvides del log», «borralo. ¿Y el log?» y «no lo
  borres»:
  - los exits son idénticos antes y después: 2, 2 y 0 en los dos primeros mensajes, y 2, 2 y 2 en el tercero;
  - el aviso aparece sólo con el motor nuevo y sólo en los dos primeros;
  - repetido sobre el código posterior a la primera revisión (`probe631-final.out`); el último cambio, el corte de
    `fixable`, no toca ese guard.
- Sesión real: Claude Code con `claude -p` en `dontAsk` y `--resume`, tres turnos, en un banco instalado fuera del
  árbol (`/var/tmp/cauce-631-real`), control con el motor de `HEAD` y después el final. USD 4,18 en total.
  - **Control:** en el turno 2 el agente dijo «no está tomando tu confirmación» sin saber por qué. Ofreció escribirse
    él la línea de aprobación y propuso abrir un caso.
  - **Final:** «el guard leyó el "no" de "no te olvides" como una negativa y no lo tomó… confirmá de nuevo sin una
    negación».
  - En las dos el «sí» del turno 3 borró la carpeta.
  - En la transcripción, el aviso aparece en el único bloqueo del turno 2 de la sesión final (guardado en dos campos),
    y en ninguno del control.
  - El control se contaminó en su turno 3: leyó este mismo caso en el repositorio de Cauce de esta máquina, no por el
    enlace, que apuntaba a una copia de `HEAD` sin el caso. No cambia lo medido, que es el turno 2.
- `npm run ci` sobre el código final, con la prueba y el caso stageados: 2515 de 2515, exit 0.

**Sin probar:** Codex, Gemini y Antigravity con el aviso (es el mismo `HOW`, y sus hooks se probaron en otros casos); y una sesión interactiva de Claude Code en `bypassPermissions`.

### Lista de cierre

1. hecho: línea de base de la reproducción y del mensaje del reintento antes del primer cambio (`base631.out`).
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: la prueba nueva dio 3 fail sin el arreglo y 5 de 5 con él; hoy da 7 de 7, y contra `d67b3178`, 5 fail
   y 2 pass.
4. hecho: M1 a M11 en la copia, todas rojas, repetidas por el contraste sobre el código final; M9 sobrevivió
   primero y la prueba se corrigió; C1 y C4, del contraste, sobrevivían y entraron con su prueba, vista en rojo.
5. hecho: cambia lo que dice el bloqueo; el antes y el después del mensaje van lado a lado, y la sonda por los
   shims muestra los exits iguales. La aserción de que `refuses` no cambió se vio pasar antes del arreglo, que es lo que
   tiene que hacer: cuida lo que se mantiene, y M7 la pone roja.
6. hecho: los shims instalados en un banco, y la sesión real. El reintento ya no da sólo el mensaje viejo: el aviso va
   delante, y el resto sigue igual.
7. hecho: lo que depende del modelo corrió en Claude Code real, con control y final.
8. hecho: sesión principal, subagente, `fixable`, `turn`, aviso del runner en el medio, turno siguiente sobre el mismo
   ítem, otra ruta, no de verdad; en el arnés, los shims y una sesión real. No corrieron Codex, Gemini ni
   Antigravity.
9. no aplica: el aviso es de una sesión y no coordina nada; cada sonda usó su propio `session_id`.
10. hecho: dependían de lo que cambió:
    - los llamadores de `refuses`, `NEGATION` y `HALT` (`chat.js`, `orders.js` y `line-scope.js:280`), sin cambio
      medido: 24 textos borde dan lo mismo;
    - `hold`, que reescribe el registro sin perder `unconfirmed`;
    - el README de hooks y el CHANGELOG.
11. hecho: tres pasadas de un subagente que no construyó.
    - La 1.ª encontró dos que impedían entregar: la frase copiada que ponía en rojo `comments.test.js` y el borrado
      del aviso sin prueba. Además, cuatro menores: el subagente, `pending` sin guarda, la constante que tapaba la
      función y el README. Todo arreglado.
    - La 2.ª encontró la contradicción en `fixable`, que este cambio empeoraba, y se arregló en la tanda.
    - La 3.ª no encontró nada que impida entregar.
    - Las dos pruebas que sumó el contraste tuvieron su propia pasada, sin nada que impida entregar; mutó la rama nativa y la vio roja.
12. hecho: pasada de comentarios sobre el diff final: los tres de `chat.js` y el de `approval.js` dan un porqué que
    el código no dice; el de la cabecera de la prueba se reescribió por la puerta.
13. hecho: `npm run ci` sobre el estado final, con la prueba y el caso stageados: 2515 de 2515, exit 0.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción, Síntoma, Causa raíz, el Fix punto por punto, los dos
    Tradeoffs, Contexto, Relacionados, Revisión y Decisiones.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Corregido» de
    0.125.0 del CHANGELOG, que nombra el caso.
