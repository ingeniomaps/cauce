---
caso: 676
titulo: review-read no contrasta las reglas que el revisor declara haber leído
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 676 — review-read no contrasta las reglas que el revisor declara haber leído

**🟢 resuelto en 0.125.0** · detectado en 0.125.0

## Resumen

En `/autobuild`, quien revisa declara en `rules` contra qué reglas revisó (caso 105), y esa lista llega tal cual a la
entrada de `done/`. Desde el caso 549, `ops review-read` contrasta con la transcripción los archivos del diff que dice
haber abierto, pero no las reglas: un revisor que nombra tres reglas sin abrir ninguna deja en `done/` la misma línea
que uno que las leyó enteras.

## Reproducción

`engine/cli/review-read.js` → `reviewRead` lee sólo `--files`; `contrast` no recibe reglas. Con una transcripción cuyo
revisor no abrió ninguna regla, `review-read` no dice nada de ellas, y `autobuild.js` arma `reviewFact` con
`· reglas: <lo declarado>` sin contraste.

## Síntoma

Una revisión «sin hallazgos» que no cargó las reglas se lee igual que una que las aplicó. En otra instancia que mide
esto sobre la transcripción, más de la mitad de los revisores devolvía «sin hallazgos» sin haberlas cargado.

## Causa raíz

El contraste del 549 se escribió para el diff, y `rules` quedó como declaración sin comprobar.

## Fix propuesto

`review-read --rules <a,b>`: las reglas que el revisor declaró, relativas a la carpeta desde donde se corre (la
instancia). Devuelve `rules_unread` con las que la transcripción no muestra leídas **enteras**: un Read sin `offset` ni
`limit`, o un `cat` de la ruta o de un glob que la incluye. Un `sed`, un `head` o un hunk no alcanzan, porque una regla
leída a medias es justo lo que se quiere ver. `autobuild` le pasa `review.rules` y anota en el hecho de revisión las
que no aparecen leídas, igual que los archivos del diff. No frena: lo mismo que el 549.

## Tradeoffs

- La forma del `.jsonl` no es API documentada: hereda el riesgo del 549, y una forma desconocida sale «no se encontró».
- Una regla leída por otra vía (un `grep`, un `awk`) cuenta como no leída: el hecho lo dice y no frena nada.

## Relacionados

549 (contraste del diff), 105 (el revisor nombra sus reglas), 656 (raíz resuelta por el motor).

## Cierre

**Fix propuesto:** se hizo, con tres agregados de la revisión:

- un Read desde la línea 1, sin `limit`, cuenta como entero;
- un `cat` que sigue en una tubería no cuenta, sea cual sea el comando que sigue;
- la regla se compara sin su `#ancla` y vuelve con su nombre original.

Las reglas se resuelven contra la carpeta donde se corre el comando, que en `autobuild` es la instancia.

**Tradeoffs:** se cumplen los dos.

- Una forma desconocida del `.jsonl` sigue saliendo «no se encontró».
- Una regla leída por una vía que no se reconoce sale como no leída, y sólo se anota. Las vías que no se reconocen:
  - una variable de shell;
  - un `cd` previo;
  - una ruta con espacios;
  - un Read con ventana que en realidad cubría todo.

**Lo que el enunciado no preveía:**

- En la transcripción real de la corrida del caso 656, el revisor declaró seis reglas y abrió entera una sola,
  `proof.md`. Es el defecto tal cual, sobre datos reales.
- El cambio de `path.join` a `path.resolve` hace que una ruta absoluta en `--files` ahora coincida; antes no coincidía
  nunca. Es una mejora, y en `autobuild` `--files` siempre trae rutas relativas del diff. La prueba lo fija para las
  reglas (un `cat` de una regla declarada absoluta); para `--files`, no.
- Si el clerk de `autobuild` omite `rules_unread`, que el esquema no exige, el hecho de revisión no dice nada de las
  reglas, igual que cuando se leyeron todas: a diferencia del diff, el positivo no se escribe.
- `--rules` no estaba declarada como bandera con valor en `args.js`, y sin eso `cli.value` devolvía vacío.

**Qué se corrió:**

- **Línea de base** (`base676.txt`): «bandera desconocida --rules».
- **Rojo y verde:**
  - la prueba de `review-read`, en rojo (`rojo676.txt`) y después en verde;
  - la del recorrido, en rojo contra el `autobuild.js` de HEAD (`rojo676b.txt`), con el archivo restaurado desde su
    respaldo y comprobado con `diff -q`.
- **Mutaciones** en una copia hecha con `ops copy`: 19, todas en rojo (`mut676.txt`, `mut676b.txt`, `mut676c.txt`,
  `mut676d.txt`). La X1, `path.resolve` → `path.join` en `names`, sobrevivió al principio, y se sumó a la prueba una
  regla declarada absoluta y leída con `cat`. El «M1: NO APLICA» de `mut676b.txt` sale del arnés reusado y no es una de
  las 19. El contraste del cierre volvió a correr las 18 primeras sobre el código final: todas en rojo.
- **Antes y después en el modo de archivos:** la sonda de la tercera revisión
  (`review676c/cmp.js`, en el scratchpad de la sesión) compara el `review-read.js` de HEAD con el final, y la
  única diferencia es una ruta absoluta, que ahora coincide. El contraste lo repitió con los archivos reales del diff de
  la corrida del 656, y HEAD y el final dan la misma salida.
- **Prueba real:** `review-read --rules` sobre la transcripción real de la sesión `d3c4aec8…` de la corrida del 656,
  sin dobles.
  - Con el primer código (`real676.txt`): `rules_unread` trae las cinco reglas no abiertas, y sin `--rules` la salida
    es la de antes.
  - Con el código final y `proof.md#R29` (`real676b.txt`): el mismo resultado.
- **Tres revisiones independientes.** La segunda encontró que un `cat … | grep` contaba como entero y que ninguna prueba
  fijaba el ancla en `rules_unread`; las dos cosas se arreglaron. La tercera no encontró nada que impida entregar.
  - Anotado, sin arreglar: ninguna prueba fija que un `||` no descalifique una regla; la comprobó la sonda de la
    revisión.
  - Anotado, sin arreglar: `cat regla > archivo` cuenta como leída.
  - La tercera revisión es anterior al último cambio de `review-read.js`, que fue sólo su comentario de encabezado.
- **Contraste del cierre** por un subagente: encontró el punto 5 mal escrito, la X1 sobreviviente, el silencio de
  `rules_unread` y la revisión anterior al encabezado. Se corrigió todo.
- **`npm run ci`** con todo stageado: 2692 de 2692 (`ci-676e.log`, final).

**Sin probar:** una corrida nueva de `/autobuild` con un revisor real. El contraste se probó sobre la transcripción
real de una corrida anterior, y el armado del pedido, con el arnés del recorrido.

### Lista de cierre

1. hecho: `base676.txt`.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: `rojo676.txt` y `rojo676b.txt` en rojo; las dos pruebas en verde.
4. hecho: 19 mutaciones en rojo (`mut676*.txt`); la X1 sobrevivió y sumó un caso a la prueba.
5. hecho: cambia conducta en un punto, la ruta absoluta que ahora coincide. La salida de antes y la de después
   están lado a lado en `review676c/cmp.js`, y con los archivos reales del diff del 656 son iguales.
6. hecho: transcripción real de la corrida del 656, sin dobles (`real676.txt`, `real676b.txt`).
7. no aplica: el caso no pide correr un runner; la transcripción que se lee es la de un runner real.
8. hecho: «Qué se corrió» enumera los caminos, y la prueba real se repitió sobre el código final.
9. no aplica: no coordina nada entre runners, raíces ni ramas.
10. hecho: dependientes:
    - `autobuild.js`, que se actualizó;
    - el modo de archivos de `review-read`, donde sólo cambia una ruta absoluta, que ahora coincide;
    - `args.js` y la ayuda de `ops.js`.
11. hecho: tres revisiones; la tercera, sin nada que impida entregar, sobre todo salvo el comentario de encabezado y
    el caso de prueba que sumó la X1.
12. hecho: pasada de comentarios sobre el diff. Se actualizó el encabezado de `review-read.js`, que nombraba sólo el
    diff.
13. hecho: `npm run ci` con todo stageado, 2692 de 2692 (`ci-676e.log`).
14. hecho: «Cierre» recorre el fix, los tradeoffs y lo que el enunciado no preveía.
15. hecho: «Qué se corrió» y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares, y entrada en «Agregado» de 0.125.0.
