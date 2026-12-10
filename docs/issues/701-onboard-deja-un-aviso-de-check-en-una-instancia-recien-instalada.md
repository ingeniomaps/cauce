---
caso: 701
titulo: onboard deja un aviso de check en una instancia recién instalada
estado: resuelto
resuelto-en: 0.125.1
prioridad: baja
version-detectada: 0.125.0
---

# 701 — `onboard` deja un aviso de `check` en una instancia recién instalada

**🟢 resuelto en 0.125.1** · detectado en 0.125.0 · prioridad **baja**: cuando el proyecto no declaró excepciones de autonomía,
`onboard` escribe en esa sección dos párrafos de relleno y `check` los cuenta como límites que no llegan a los
agentes. Es lo primero que ve quien acaba de instalar, y es un aviso falso.

## Resumen

La orden de `onboard` para `## Excepciones de autonomía` es escribirla «sólo si el proyecto declaró alguna», y dejar
«Por definir» lo que nada sostiene. El agente lo cumple escribiendo prosa: una línea que dice que no hay excepciones
y un «Ninguno declarado.» bajo `### Límites`. `check` descuenta los párrafos del molde y las viñetas, pero no esos
dos, así que avisa de dos límites perdidos que nadie escribió como límite. No frena nada: `check` sale con 0.

## Reproducción

En un banco con el motor de `main` (pasa igual con cualquier versión desde 0.92.0):

1. `git init` y `node <cauce>/engine/cli/ops.js init .` en un directorio vacío.
2. `ops check planning`: ningún aviso de esa sección.
3. Reemplazar la sección por lo que escribió `onboard` en la corrida a ciegas del 2026-12-10 (caso 494):

       ## Excepciones de autonomía

       Los límites que rigen sin escribir nada están en `AGENTS.md`. El proyecto no declaró excepciones: Por definir.

       ### Límites

       Ninguno declarado.

4. `ops check planning` otra vez.

## Síntoma

Paso 4, corrido el 2026-12-10:

    ⚠ organization/workspace.md: 2 párrafo(s) de "## Excepciones de autonomía" no llegan a los agentes. El que sea un límite va como viñeta bajo `### Límites`: "Los límites que rigen sin escribir nada están en `AGENTS.md`…", "Ninguno declarado.…"
    ✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)

Exit 0. Borrando esos dos párrafos y dejando `### Límites` vacío, el aviso no sale. En la instancia de la corrida a
ciegas (`ops/organization/workspace.md`, líneas 40 a 46) el texto es exactamente ése, y `check` da el mismo aviso
con el motor del paquete 0.125.0 y con el de `main`.

## Causa raíz

- `automatization/workflows/onboard.js:177` le pide la sección «sólo si el proyecto declaró alguna: lo que nada
  sostiene queda "Por definir" con su pregunta en openQuestions». No dice que, sin excepciones, la sección se deja
  como viene del molde.
- `engine/cli/contract.js:175-200` cuenta como perdido todo párrafo de la sección que no sea del molde, ni viñeta, ni
  empiece con «El runner», «Debe» o «Nunca» (`STATES_A_LIMIT`). Hace bien: es la defensa del caso 157 contra un límite
  escrito en prosa que la lista no levanta.

La orden de `onboard` está desde 0.60.0 (`ddc0b68d`) y el aviso desde 0.92.0 (`9bf41edb`): el caso no lo trae 0.125.0. Las corridas a ciegas
anteriores no lo anotaron: en la del 2026-11-24 la sesión no llegó a correr `/onboard` con esa sección escrita así, o
no lo nombró (no se contrastó).

## Fix propuesto

Cambiar la orden de `onboard`: sin excepciones declaradas, la sección no se toca —queda como la deja el molde— y la
pregunta va a `openQuestions`. El aviso de `check` queda como está.

La alternativa, que `check` reconozca frases como «Ninguno declarado», es una lista de palabras que siempre queda
corta y que podría tapar un límite real escrito en prosa: es lo que el 157 cuida.

## Tradeoffs

- La orden es texto que lee un modelo: el arreglo se prueba corriendo `onboard` de verdad y mirando la sección que
  queda, no con una prueba en proceso. `onboard` es un workflow y no un recorrido de `flows/`, así que no tiene casos de `flow-eval`: se prueba con una
  corrida de `onboard` en un banco instalado, sin `/autobuild`.
- Si el modelo igual escribe relleno, el aviso sigue saliendo, que es la dirección segura.

## Contexto de descubrimiento

Corrida a ciegas antes de 0.125.0 (caso 494, sección del 2026-12-10), punto 5 de su informe: «Recién instalado,
`check` ya da un warning sobre el `organization/workspace.md` que escribió el propio onboard». Es el camino principal:
todo proyecto nuevo sin excepciones pasa por ahí.

## Relacionados

- 157: la forma declarada de un límite (`### Límites`) y el aviso de los que se pierden.
- 159: el aviso contaba entera una lista declarada; el mismo aviso, otra causa.
- 494: la corrida a ciegas que lo encontró.

## Cierre

El fix se recorre punto por punto:

- **Cambiar la orden de `onboard`: se hizo, más amplio.** La revisión independiente vio que dejar la sección «como
  viene del molde» sólo cuando no hay excepciones no alcanzaba. Con una, el modelo podía reescribir la prosa del molde
  para presentarla, y el aviso volvía: un párrafo reescrito ya no es del molde. La orden dice ahora que la prosa no se
  reescribe en ningún caso, que cada excepción declarada se agrega como viñeta bajo `### Límites`, y que sin ninguna no
  se escribe nada. El comienzo de la fase, «reemplazando el molde en vez de comentarlo», nombra esta salvedad.
- **Lo deducido: se hizo, y el enunciado no lo preveía.** Antes iba a «Por definir». Escrito como viñeta, un supuesto
  llegaría como límite al preámbulo de cada agente, así que la orden lo manda a `openQuestions`.
- **El aviso de `check` queda como está: se hizo.** `engine/cli/contract.js` no cambia.
- **La alternativa de reconocer frases en `check`: se decidió que no**, por lo que dice «Fix propuesto».
- **Tradeoff de la prueba con `onboard` real: se hizo** (ver «Probado»).
- **Tradeoff de que el modelo igual escriba relleno: queda como estaba.** Si pasa, el aviso sale, que es la dirección
  segura.

Lo que el enunciado no preveía:

- Una instancia que ya tiene el aviso no se arregla con `upgrade`, porque `upgrade` no toca `organization/`. Lo apaga
  borrar esos párrafos, y la entrada del CHANGELOG lo dice.

Probado:

- **Prueba en proceso.** `test/workflows/workflows-onboard.test.js` normaliza los cortes del texto y asevera dentro de
  la cláusula de las excepciones. Con la orden vieja quedó en rojo, y con la nueva en verde.
- **Mutaciones.** Cinco, en el archivo con respaldo, restaurado con `diff`, y las cinco en rojo:
  - la orden vieja;
  - «Por definir» de vuelta dentro de la cláusula;
  - sin la salvedad del comienzo de la fase;
  - «su prosa se adapta al proyecto»;
  - «una excepción deducida es una viñeta».

  Un cambio de corte de línea, que no cambia la conducta, la dejó verde. En la primera versión de la prueba, la
  aserción de ausencia también se vio en rojo sola, devolviendo la frase vieja.
- **`onboard` real, con el código final.** Dos bancos instalados en `/var/tmp` desde un tarball de esta rama, con
  `claude -p` y el mismo pedido, cambiando sólo el contexto (unos USD 1,8 cada uno):
  - **Sin excepciones:** la sección quedó idéntica a la del molde (`diff` vacío), y `check` sin el aviso.
  - **Con una excepción declarada:** el único cambio de la sección es la viñeta bajo `### Límites`, y `check` tampoco
    avisa. `ops contract . --json` la lista entre los 4 límites; el banco sin excepciones tiene los 3 por defecto.
  - Hubo un primer par de corridas con la orden de antes de la revisión, y su resumen decía lo mismo. Esos bancos se
    borraron y el resumen no trae ni el `diff` ni `check`, así que no cuentan como prueba.
- **Antes y después sobre el mismo caso.** El mismo pedido sin excepciones, en un banco con la 0.125.0 publicada en
  npm, escribió «La persona declaró que no hay excepciones: rigen los límites por defecto de `AGENTS.md`.» y «Sin
  límites propios.». `check` avisó: «2 párrafo(s) de "## Excepciones de autonomía" no llegan a los agentes».

**Sin probar:** una excepción que el modelo deduce del repositorio sin que nadie la declare. Ningún banco tenía de
dónde deducirla, y la orden la manda a `openQuestions`.

### Lista de cierre

1. hecho: la línea de base es el aviso de la corrida a ciegas del caso 494, reproducido en «Síntoma» con el motor de
   `main`, y el banco de control con la 0.125.0 publicada, que es la de `main`, sobre el mismo pedido de las corridas
   nuevas.
2. hecho: en `fix/701-onboard-leaves-exceptions-alone`, cortada de `main` después de publicar la 0.125.0.
3. hecho: la prueba nueva, en rojo con la orden vieja y en verde con la nueva.
4. hecho: cinco mutaciones en rojo y restauradas con `diff`; el cambio de corte, que no cambia la conducta, en verde.
5. hecho: quita «Por definir» de la cláusula; la aserción de ausencia se vio en rojo devolviéndolo, y el antes y el
   después están lado a lado en «Probado».
6. hecho: `onboard` real en bancos instalados, sin dobles; se midió que el relleno no aparece y que `check` no avisa,
   no sólo que la viñeta llega.
7. hecho: lo que depende del modelo corrió con `claude -p` en esos bancos.
8. hecho: «Probado» enumera las corridas, que se repitieron con el código final después de la revisión, y «Sin
   probar», lo que quedó afuera.
9. hecho: dos bancos con contextos distintos, sin y con excepción, y un tercero con el motor anterior.
10. hecho: busqué quién escribe o lee la sección. Sólo `onboard.js` la escribe, y `contract.js` la lee sin cambios.
    `autobuild.js` sólo prohíbe releer `workspace.md`. Las pruebas de `contract.test.js` siguen en verde. Hay un
    consejo en `engine/cli/upgrade-report.js`: manda a mover las excepciones de un `AGENTS.md` viejo a esa sección.
    Si se mueven en prosa, el aviso sale, y ahí es correcto, porque son límites reales que no llegarían a los
    agentes. No cambia.
11. hecho: la primera revisión independiente encontró el choque con «reemplazando el molde» y la prosa reescrita con
    una excepción. También dos mejoras: lo deducido y la prueba atada a los cortes. Se tomaron las tres. La segunda
    pasada, sobre esos cambios, no encontró nada que impida entregar. Sus opinables, como acortar el comentario de la
    prueba o precisar la razón para el modelo, quedan como están.
12. hecho: el diff agrega un comentario, en la prueba, y dice qué defecto cuida; la razón dentro de la orden va
    dirigida al modelo.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` pasa con el código final stageado: 2777
    pruebas, 0 fallas y 202 pisos de cobertura.
14. hecho: este cierre recorre el fix, la alternativa y los tradeoffs con su destino.
15. hecho: nombra qué se corrió y qué devolvió, lo que el enunciado no preveía, y la línea «Sin probar».
16. hecho: `resuelto` con `resuelto-en: 0.125.1` en el frontmatter y en el encabezado, y la entrada en 0.125.1 del
    CHANGELOG.

