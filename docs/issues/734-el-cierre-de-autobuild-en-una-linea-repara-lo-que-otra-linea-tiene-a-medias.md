---
caso: 734
titulo: el cierre de autobuild en una línea juzga y repara lo que otra línea tiene a medias
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 734 — El cierre de `autobuild` en una línea corre `check` sobre todo el planning

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: es el mismo problema que el caso 730 resolvió para el fin
de turno, en otro consumidor. Lo encontró el contraste del cierre del 730.

## Resumen

Al cerrar, `autobuild` corre `node tools/ops.js check <planning> --json` sin `--by-line`
(`automatization/workflows/autobuild.js`, `readCheck`). Con varias líneas, lo que otra línea tiene a medias en el
mismo planning —la épica con todo hecho y todavía `active`, la tarea nueva sin su historia— lo pone en rojo, y el rojo
lanza `closing-repair`, un agente que «repara estado derivado». Puede tocar la épica de la otra línea, que es justo
pisar el trabajo en curso de otra sesión; si no repara, registra una acción humana por algo que no es de esta corrida.

## Reproducción

Pendiente de correr con agentes: un `autobuild` de la línea `b` sobre el banco del 730 (`/var/tmp/cauce-run-730`, con
la épica de la línea `a` a medio cerrar). Cuesta una corrida real, del orden de USD 7; se pregunta antes. Sin modelo se
ve en el texto: el comando que se le dicta al agente de Closing no lleva `--by-line`.

## Causa raíz

`automatization/workflows/autobuild.js` → `checkedBy` y el pedido de `closing-repair`: `check` juzga todo.

## Fix propuesto

Que el cierre corra `check --by-line` con la línea de la corrida (`ON_LINE`), como el fin de turno desde el 730: lo
de otra línea deja de poner en rojo el cierre, y `closing-repair` sólo ve lo de su línea. La aserción con el arnés es
el texto del comando; la prueba real, una corrida de la línea `b` que cierra en verde sin tocar la épica de la `a`.

## Tradeoffs

- Cambia lo que se le dicta a un agente: se prueba con una corrida real, y cuesta.
- Lo de otra línea que de verdad esté roto deja de verse en el cierre de esta corrida; lo ve la sesión de esa línea,
  que frena por él (caso 730).

## Contexto de descubrimiento

Contraste del cierre del caso 730, 2026-12-14, al buscar los demás consumidores de `check`.

## Relacionados

- 730, el reparto por línea en el fin de turno.
