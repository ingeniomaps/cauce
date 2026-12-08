---
caso: 678
titulo: una tarea full no dice qué cruza, y el carril caro se gana por tema
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 678 — una tarea full no dice qué cruza, y el carril caro se gana por tema

**🟢 resuelto en 0.125.0** · detectado en 0.125.0

## Resumen

OPS-006 decide el carril por la superficie del cambio: `full` es para lo que cruza contratos, datos, autenticación o
permisos, o tiene un borde sin decidir. La línea de la tarea dice `[full]` y nada más, así que nada distingue el `full`
que cruza un contrato del que se ganó por el tema —«es de pagos»—. En otra instancia que lo midió, 69 de 152 tareas
estaban en `full`, casi todas por tema, y cada una pagó crítica, revisión y QA completas.

## Reproducción

Un hito con `- [ ] **migrar-pagos** [full] — … (service: .) (cast: …)`, sin motivo: `ops check` lo da por válido sin
decir nada.

## Causa raíz

El carril se escribe sin su porqué, y el porqué es justamente lo que OPS-006 dice que lo decide.

## Fix propuesto

Un campo opcional en la línea, `(superficie: contrato|datos|autenticación|permisos|borde)`, los cinco valores de
OPS-006. `check` avisa —no frena— una tarea en cola `[full]` que no lo trae o que nombra otra cosa. El clasificador de
`autobuild` lo escribe cuando pone `full`, y `PROTOCOL.md` y el ejemplo de `BACKLOG.md` del molde lo documentan.
OPS-006 no cambia: lo que decide el carril sigue siendo la superficie, ahora escrita.

Decisión de la persona (2026-12-08): el campo aparte y no `[full: …]`, porque el tag lo leen el parser, el recorrido,
el clasificador y `done/`; y sólo las tareas en cola, para no llenar de avisos lo cerrado.

## Tradeoffs

- Baja a todas las instancias con `upgrade`: sus tareas `full` en cola empiezan a avisar hasta que digan qué cruzan.
- Es una lista de cinco palabras: un `full` legítimo que no encaje en ninguna se escribe con la más cercana o se avisa.

## Relacionados

OPS-006 (carril por superficie), 561 (superficies críticas declaradas).

## Cierre

**Fix propuesto:** se hizo como se decidió, con estos agregados de la revisión:

- la clave también se lee con mayúscula (`(Superficie: …)`) y el valor sin tilde (`autenticacion`);
- el aviso dice «una de las cinco superficies» y «una sola», y el pedido al clasificador dice «una de estas cinco»
  para no confundirse con las superficies críticas que el mismo pedido nombra;
- el árbol de tareas también avisa (`tree-check.js`): con árbol la cola vive ahí, y sin esto en modo equipo el aviso
  no salía nunca;
- en la línea agrupada de otra persona, el titular es lo que la frena si lo hay: el aviso nuevo, leído antes, dejaba
  un error real escondido en «y N más».

**Tradeoffs:** se cumplen. Las tareas `full` en cola de cada instancia avisan hasta decir qué cruzan, y en el árbol
cada persona ve también el de las demás, agrupado por dueño como los otros avisos ajenos.

**Lo que el enunciado no preveía:**

- El clasificador sólo corre sobre tareas sin carril o sin reparto, así que un `full` ya clasificado no recibe su
  superficie por esa vía: queda el aviso de `check` hasta que alguien la escriba. Es coherente con no tocar las
  tareas ya clasificadas.
- `unverifiableAcceptance` tiene el mismo hueco que tenía éste con el árbol de tareas: corre sólo sobre la cola de
  ops. Es anterior y no lo empeora este caso; queda anotado.
- `dead-code` reescribe el archivo mientras mide si un export se usa y después lo restaura. Una copia de
  `contracts.js` tomada en ese momento parecía un cambio ajeno.
- El campo queda en la descripción a propósito. La primera versión lo sacaba, como `(service: …)`. Pero la descripción
  es lo que llega a las fases de `autobuild` por `ops context`, y sin ella la superficie que `check` exige no la vería
  ningún agente: el contraste lo encontró y se volvió atrás.

**Qué se corrió:**

- **Línea de base** (`base20.txt`): `check` sobre un banco con un `[full]` sin motivo, sin ningún aviso.
- **Rojo y verde:**
  - la del parser y el aviso, en rojo antes del código (`rojo20.txt`);
  - la de `check` de punta a punta, contra el `validate.js` de HEAD (`rojo20c.txt`);
  - la del pedido al clasificador con su aserción final, contra el `autobuild.js` de HEAD (`rojo20d.txt`);
  - la del árbol, contra el `tree-check.js` de HEAD (`rojo678c.txt`). La mitad del titular ajeno la pone en rojo la
    mutación H1.

  Cada archivo se restauró de su respaldo y se comprobó con `diff -q`.
- **Mutaciones** en una copia: 11, todas en rojo (`mut20.txt`, `mut20b.txt`, `mut20c.txt` y `mut20e.txt`). Cubren:
  - la guarda del carril;
  - la lista y la normalización de tildes;
  - el campo y la mayúscula de la clave;
  - el marcador de la descripción, en los dos sentidos;
  - la conexión con `check` y con el árbol;
  - el pedido al clasificador;
  - el titular de la línea ajena.
- **Prueba real:** `check` sobre un banco hecho con `template/`, con cuatro tareas, con el código final
  (`final20b.txt`, con su exit). Avisa el `full` sin motivo y el que dice «pagos», calla el que dice `datos` y la
  `lite`, y sale con 0. La primera, `final20.txt`, era anterior a los últimos mensajes y su banco lo recreó otra
  corrida.
- **Tres revisiones independientes y el contraste del cierre**, resumidos en `review678-informes.md` del scratchpad.
  La primera encontró la mayúscula y el árbol sin aviso; la segunda, el titular escondido. El contraste encontró la
  superficie fuera de la descripción y la prueba real vieja. Se arregló todo.
- **`npm run ci`** con todo stageado (`ci-678e.log`).

**Sin probar:** una corrida de `/autobuild` con el clasificador real escribiendo el campo; está probado el pedido
armado, no lo que un modelo escribe con él.

### Lista de cierre

1. hecho: `base20.txt`.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: `rojo20.txt`, `rojo20b.txt` y `rojo678c.txt` en rojo; las pruebas en verde.
4. hecho: 11 mutaciones en rojo (`mut20*.txt`).
5. hecho: el campo ya no se quita de la descripción, y la prueba lo fija en los dos sentidos (F5 y F5b). El titular de
   la línea ajena cambia sólo cuando un aviso estaba delante de un error. La tercera revisión registró cada titular
   antes y después sobre la suite, y cambió sólo en esa combinación.
6. hecho: `check` real sobre un banco, sin dobles, con el código final (`final20b.txt`).
7. no aplica: el caso no pide correr un runner; lo que escribe el clasificador queda en «Sin probar».
8. hecho: «Qué se corrió» enumera los caminos; la prueba real se repitió sobre el código final.
9. hecho: el árbol con dos personas, lo propio y lo ajeno, en la prueba de `tree-check`.
10. hecho: dependientes de la línea de tarea: `autobuild` lee la descripción de `ops context`, que usa el parser;
    `recurring`, `promote` y el árbol usan `taskFromLine` y el campo es aditivo; `split` se ajustó.
11. hecho: tres revisiones y el contraste; lo que cambió después, que es el campo en la descripción, tiene su
    mutación.
12. hecho: pasada de comentarios: el de `FULL_SURFACES` dice por qué existe la lista, y el de `split` por qué el
    titular es el error.
13. hecho: `npm run ci` con todo stageado (`ci-678e.log`).
14. hecho: «Cierre» recorre el fix, los tradeoffs y lo que el enunciado no preveía.
15. hecho: «Qué se corrió» y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares, y entrada en «Agregado» de 0.125.0. La persona
    aprobó el campo y lo que baja a `PROTOCOL.md` y `BACKLOG.md` del molde (2026-12-08).
