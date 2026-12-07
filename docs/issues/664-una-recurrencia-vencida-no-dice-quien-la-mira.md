---
caso: 664
titulo: una recurrencia vencida no dice quién la mira
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 664 — Una recurrencia vencida no dice quién la mira

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: es un pedido de una instancia, que lo resolvió con una
columna propia que el motor no leía.

## Resumen

`RECURRING.md` declara qué vuelve, cada cuánto y qué tarea se promueve, pero no a quién le toca mirarla cuando
vence. El aviso sale en `check`, en `context` y en `ops recurring` sin nombrar a nadie, así que es de todos.

## Reproducción

En un banco `suelto`, una fila vencida con una quinta celda:

    | deps | mensual | 2026-01-01 | Actualizar. _Aceptación: verde._ (service: .) | quien lidera backend |

    node tools/ops.js recurring planning
    node tools/ops.js context planning

## Síntoma

Con el motor de `HEAD` la fila se lee, vence y se avisa, y la quinta celda no aparece en ningún lado:

    DUE  deps             vencida hace 340 día(s)  (nunca corrió)

## Causa raíz

`engine/planning/recurring.js`, `read`: arma cada fila con las cuatro primeras celdas y descarta el resto.

## Fix propuesto

Una quinta columna opcional, «Quién», con el rol que la mira. Viaja al aviso de `check`, a la línea `DUE` de
`context`, a la de `ops recurring` y a su `--json`. Sin la celda, las líneas quedan como eran. No va a la tarea que
se promueve: quién la construye lo decide quien la toma.

## Tradeoffs

- **Es texto libre**: no se comprueba contra ninguna lista de personas o roles.
- **La tabla del molde gana una columna**, y sólo la reciben las instancias nuevas: en una existente, la tabla de
  cuatro sigue valiendo y la quinta se agrega a mano.

## Contexto de descubrimiento

Auditoría de una instancia sidecar, 2026-12-06.

## Cierre

**Fix propuesto.** Se hizo: `read` guarda la quinta celda como `owner`, `status` la pasa, y `watcher` la agrega al
aviso de `check`, a la línea `DUE` de `context` y a cada fila de `ops recurring`, vencida o no; el `--json` de
`context` y el de `ops recurring` la traen como `owner`. No va a
la tarea promovida. La tabla del molde gana la columna, y una de sus filas de ejemplo comentadas la llena con un rol.

**Tradeoffs.** Texto libre: así quedó. La tabla de cuatro columnas sigue valiendo: la revisión la corrió con el
motor nuevo, con y sin quinta celda en alguna fila, `check` sin errores; `upgrade` no reescribe el archivo, porque
`upgrade` en `ownership.js` sólo lo crea si falta, y el CHANGELOG lo dice.

**Lo que anotó la revisión y no se tocó.** Son de cómo `P.tableRows` ya partía las celdas, no de este cambio: una
sexta celda se descarta sin aviso, como antes la quinta; un `|` sin escapar dentro de la tarea corre las celdas y lo
que sobra sale como quien la mira, aunque `check` rechaza esa fila con dos errores; y una fila sin `|` de cierre
pierde su última celda. Un enlace markdown en la celda sale literal.

**Lo que el enunciado no preveía.** Tres pruebas que ya existían reemplazaban el separador de cuatro columnas y
seguían pasando porque está contenido en el de cinco; ahora buscan el de cinco.

**Qué se corrió.**

- En un banco `suelto` con una fila vencida y la quinta celda: `ops recurring`, `context` y `check` la nombran
  —«DUE  deps … — la mira quien lidera backend»—, y `--promote` emite la misma línea de tarea que antes.
- La prueba nueva, roja con el motor de `HEAD` en una copia y verde con el arreglo.
- Seis mutaciones en una copia, las seis rojas: no leer la celda, quitarla del aviso de `check`, de `context`, de
  `ops recurring` y de `status`, y agregar «la mira» sin celda. La revisión corrió además leer otra celda, roja.
  Tomar la última celda en vez de la quinta sobrevivía, y nombrar sólo a las vencidas en `ops recurring` también:
  el contraste del cierre lo marcó, la prueba sumó una fila al día con seis celdas, y las dos quedaron rojas.
- El contraste corrió `context --json` con la celda: trae `owner`.
- La prueba de las filas de ejemplo del molde ganó una aserción: con un separador que no está en el molde la fila
  no entraba a la tabla y la prueba seguía verde; ahora se pone roja.
- La revisión, con `init` sidecar: la fila del INBOX sale con la celda vacía y sin sufijo; celda vacía, sólo
  espacios, fila de cuatro y fila sin cierre dan `owner ""`; y ningún regex fuera de las pruebas lee la línea `DUE`.

**Sin probar:** nada. `onboard` no lee recurrencias: sólo las leen `planning.js`, `validate.js` e `instance.js`, y
este último sólo para la fecha del molde.

### Lista de cierre

1. hecho: la fila con quinta celda en un banco con el motor de `HEAD`, la celda sin aparecer.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: la prueba nueva roja con el motor de `HEAD` y verde con el arreglo.
4. hecho: ocho mutaciones en una copia, las ocho rojas; dos sobrevivían hasta que la prueba sumó una fila al día con seis celdas.
5. no aplica: agrega una celda opcional; que sin ella el aviso no cambie lo asercia la prueba, roja con la mutación que pone el sufijo siempre.
6. hecho: banco `suelto` y una instancia de `init`, sin dobles.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: corrieron la celda llena, vacía, con espacios, ausente, fila sin cierre, fila de seis, fila al día, tabla de cuatro, `upgrade` y `context --json`; `onboard` no lee recurrencias.
9. no aplica: no coordina nada.
10. hecho: lectores de las filas y de los avisos recorridos —`validate`, `planning`, `instance`, `lines`, el árbol de tareas, `autobuild`—; ninguno se rompe con el sufijo. Las tres pruebas que dependían del separador se corrigieron.
11. hecho: tres pasadas independientes —la revisión, el contraste del cierre y una pasada sobre lo que cambió después—, la última sin nada que impida entregar; sus menores se aplicaron: una aserción que la prueba de las filas de ejemplo no tenía, el CHANGELOG y el comentario de `watcher`.
12. hecho: pasada de comentarios: dos, el de `watcher` y el de la prueba, reescritos los dos porque repetían el código o el molde.
13. hecho: `npm run ci` con lo nuevo stageado sobre la versión final, 2634 de 2634, exit 0.
14. hecho: recorre el Fix y los dos Tradeoffs.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
