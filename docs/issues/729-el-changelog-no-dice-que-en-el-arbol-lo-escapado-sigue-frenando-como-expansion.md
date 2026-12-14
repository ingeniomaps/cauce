---
caso: 729
titulo: el CHANGELOG no dice que en el árbol de tareas lo escapado sigue frenando como expansión
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 729 — El CHANGELOG no dice que en el árbol de tareas lo escapado sigue frenando como expansión

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: es documentación. Con la clave `tasks`, `git push origin \{a,b\}`,
`git push origin 'feat/$x'` y `git push origin \$x` frenan como algo que el shell expande; sin la clave pasan. Esa diferencia la
decidió el caso 698 a propósito, y frena de más, que es la dirección segura. Lo que falla es que las entradas de 0.125.0 de
los casos 692 y 698 se leen como generales y no la nombran.

## Resumen

El CHANGELOG de 0.125.0 dice en la entrada del 692 que «el origen de un refspec, las comillas simples y un escape no
cuentan», y en la del 698 que «una llave o un paréntesis escapados no se leen como expansión». Las dos valen para el guard de
push. No valen para `tree-publish`, que con la clave `tasks` sigue tratando esos tres nombres como una expansión que puede ser
la rama del árbol, y los frena.

No es un defecto del guard. El cierre del 698 lo decidió: «**El árbol (`'$B'`):** se decidió que no. Leerlo pide que `steps`
conserve de dónde vino cada `$`, y eso cambia las palabras que leen todos los guards; y la medición de abajo no encontró a
nadie que lo necesite». Y su punto 10: «`tree-publish` le pasa las palabras ya leídas y ese camino no lo usa, que es la parte
del árbol que se decidió no tocar». El cierre del 692 ya lo había anotado: «Lo escapado —`\{a,b\}`, y en el árbol `'$B'`,
cuyo argv ya perdió las comillas— frena de más». La decisión cubre el camino entero de `tree-publish`, no sólo `'$B'`: las
llaves escapadas pasan por el mismo.

Lo que no tiene base es la lectura general de las dos entradas, que no dicen la excepción. Y el CHANGELOG viaja en el paquete
(`files` de `package.json`), así que es lo que lee quien actualiza.

## Reproducción

Banco `/var/tmp/cauce-case-703`, el mismo del caso 728 (sidecar, 0.125.1 de npm, `allowPush: true`, clave `tasks` con su
árbol creado por `ops tasks init`, `app` en `feat/x`). Cada comando por `guard-shell.sh` con un JSON de `PreToolUse` con `cwd`
y `session_id` propio. Después se saca la clave `tasks` de `ops.config.json` y se repite; al terminar se restaura.

## Síntoma

Con la clave `tasks`:

    rc=2 :: git push origin \{a,b\} :: BLOQUEADO: 'git push' nombra la rama o el remoto con algo que el shell expande, y puede ser tasks del árbol de tareas. Escribí la rama tal cual —`git push origin <rama>`— y reintentá; si es tasks, lo …
    rc=2 :: git push origin 'feat/$x' :: (el mismo mensaje)
    rc=2 :: git push origin \$x :: (el mismo mensaje)
    rc=2 :: git push origin {a,b} :: (el mismo mensaje)
    rc=0 :: git push origin feat/x ::

Sin la clave `tasks`:

    rc=0 :: git push origin \{a,b\} ::
    rc=0 :: git push origin 'feat/$x' ::
    rc=0 :: git push origin \$x ::
    rc=2 :: git push origin {a,b} :: BLOQUEADO: 'git push' publica cambios en origin {a,b}, que expande el shell y puede ser la rama viva …

## Causa raíz

La conducta: `tree-publish` le pasa a `destinationsOf` las palabras ya leídas por `steps`, sin comillas ni escapes
(`engine/hooks/tree-publish.js:123`, `destinationsOf(call.args, call.dir)`), y en ese modo `destinationsOf` busca `$`, backtick
y llaves sobre el texto ya desescapado (`engine/hooks/push.js:209`,
`expands.push(parsed ? EXPANDS.test(destination) || BRACES.test(destination) : expanded(raw[at]))`). El guard de push pasa por
la otra rama, `expanded` (`push.js:176-180`), que saca comillas simples y escapes antes de buscar. Abiertos en el fuente de
0.125.1 en esta corrida.

El texto: `CHANGELOG.md`, sección `[0.125.0]`, entradas «Un push con un nombre que el shell expande ya no pasa con
`allowPush`» (caso 692, líneas 456-460) y «Una llave o un paréntesis escapados no se leen como expansión» (caso 698, líneas
475-476). Esas líneas son las del CHANGELOG del paquete 0.125.1; en el repositorio, con la sección 0.126.0 delante, eran
582-587 y 601-602 antes de esta corrección. Las citas del motor se contrastaron en HEAD 02191ad6: `tree-publish.js:123`,
`push.js:176-180` y `:209` siguen ahí.

## Fix propuesto

Corregir las dos entradas en su lugar y dejar una línea en la versión siguiente que diga que se corrigieron, como hizo el
caso 325 con la de 0.103.5: quien actualiza desde antes lee la entrada corregida, y quien ya la leyó ve la línea nueva.

Para la del 692, algo como: «El origen de un refspec, las comillas simples y un escape no cuentan para el guard de push. Con
la clave `tasks`, el guard del árbol los sigue frenando como expansión: lee las palabras sin sus comillas y no distingue
`'$B'` de `$B` (caso 698)». La del 698 lleva la misma salvedad en una frase.

Si se quiere que deje de frenar de más, es reabrir la decisión del 698 y no este caso: pide que `steps` conserve de dónde vino
cada `$`, y eso toca lo que leen todos los guards.

## Tradeoffs

- **Corregir una entrada publicada** cambia lo que dice una versión que ya salió. Hay precedente (325) y la alternativa, sólo
  una línea en la versión nueva, deja la entrada vieja diciendo algo que no vale a quien la lea al actualizar desde antes.
- **El mensaje del bloqueo no tiene salida para un nombre literal.** Ante `'feat/$x'` dice «Escribí la rama tal cual», y el
  agente ya la escribió tal cual. Se queda como está: el cierre del 698 midió 0 de 296 pushes reales con un nombre así.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1, área «push», el 2026-12-11: el probador lo marcó como defecto, y el
verificador lo reclasificó como documentación citando el cierre del 698. Esta revisión lo reprodujo en un banco propio y leyó
los cierres del 692 y del 698.

## Relacionados

- 698: la decisión de no tocar el árbol, con su medición.
- 692: los nombres que expande el shell; su cierre ya lo anotaba.
- 689: por qué `tree-publish` lee `call.args`.
- 728: la otra diferencia entre lo que `tree-publish` lee y lo que lee el guard de push.
- 325: el precedente de corregir una entrada publicada del CHANGELOG.

## Cierre

Se corrigieron las dos entradas de 0.125.0 en su lugar y se sumó una línea en 0.126.0, como proponía el caso. El motor
no cambió. Antes de escribir se volvió a medir en HEAD 02191ad6 (0.126.0 sin publicar), porque 0.126.0 tocó la lectura
de comandos (casos 703 y 718): el texto nuevo dice lo que hace este motor.

Recorrido del caso:

- **Resumen — la entrada del 692 se lee general**: se hizo. Ahora dice que el origen de un refspec, las comillas simples
  y un escape no cuentan «para el guard de push», y que con la clave `tasks` el del árbol sigue frenando como expansión
  un `$` entre comillas simples o escapado y una llave entre comillas o escapada, porque lee las palabras ya sin
  comillas, como decidió el 698. Y que el origen de un refspec tampoco cuenta ahí, que la medición mostró.
- **Resumen — la entrada del 698**: se hizo. Dice que con la clave `tasks` la llave escapada sigue frenando y el
  paréntesis escapado no.
- **«Fix propuesto», la línea en la versión siguiente**: se hizo, una sola para los tres casos de la tanda (729, 705 y
  717), en `## [0.126.0]` → `### Corregido`.
- **«Fix propuesto», reabrir el 698**: se decidió que no, como decía el caso: es otra decisión y toca lo que leen todos
  los guards.
- **«Tradeoffs», corregir una entrada publicada**: se hizo como en el 706 de esta rama: la entrada dice lo que vale y
  desde cuándo la corrección («Hasta 0.126.0 la entrada no traía la salvedad»).
- **«Tradeoffs», el mensaje sin salida para un nombre literal**: se deja como está, como decía el caso.
- **Otros lugares con la misma promesa**: `grep` de «expande», «escapad» y «comillas simples» en `template/`, `README.md`
  y `automatization/hooks/README.md`: ninguno la repite. Sólo el CHANGELOG.
- **Lo que el enunciado no preveía**:
  - El paréntesis escapado **no** frena en el árbol: `tree-publish` mira sólo `$`, backtick y llaves (`BRACES`), no
    `PATTERN`. La entrada del 698 lo nombra para que no se lea que frena todo lo escapado.
  - Una llave entre comillas, simples o dobles (`'{a,b}'`, `"{a,b}"`), también frena en el árbol y pasa en el de push.
  - El origen de un refspec (`$c:refs/heads/feat/y`) pasa en los dos, así que esa parte de la entrada del 692 sí era
    general.
  - Ninguna prueba fijaba que el árbol frena lo escapado. Se sumaron cuatro comandos a la lista del 692 en
    `test/hooks/tree-publish.test.js` y una aserción de que `\(a\)` pasa, para que lo que el CHANGELOG afirma tenga quien
    lo sostenga.

**Qué se corrió y qué devolvió.** Banco instalado en `/var/tmp/cauce-docs-g8/proj` con el motor de HEAD por `git
archive`, `allowPush: true`, clave `tasks` con su árbol creado por `ops tasks init` contra un remoto local, en la rama
`feat/x`. Cada comando por `guard-shell.sh` con un `PreToolUse` con `cwd` y `session_id` propio, con la clave y sin ella
(`h704.txt`):

    con la clave tasks                         sin la clave tasks
    rc=2  git push origin \{a,b\}              rc=0
    rc=2  git push origin 'feat/$x'            rc=0
    rc=2  git push origin \$x                  rc=0
    rc=0  git push origin \(a\)                rc=0
    rc=2  git push origin '{a,b}'              rc=0
    rc=2  git push origin "{a,b}"              rc=0
    rc=0  git push origin $c:refs/heads/feat/y rc=0
    rc=2  git push origin {a,b}                rc=2
    rc=2  git push origin $x                   rc=2
    rc=0  git push origin feat/x               rc=0

Los `rc=2` con la clave dicen «nombra la rama o el remoto con algo que el shell expande, y puede ser tasks del árbol de
tareas». Antes y después del texto: la entrada del 692 decía «El origen de un refspec, las comillas simples y un escape no
cuentan», y la tabla muestra que con la clave las dos últimas frenan; el texto nuevo nombra exactamente las filas con
`rc=2` de la izquierda que la derecha deja pasar. La del 698 decía que una llave escapada no se lee como expansión, y la
primera fila la contradice con la clave; el texto nuevo lo dice, y dice que `\(a\)` pasa (cuarta fila).

La prueba sumada, verde sobre el árbol (`green-g8-tree.txt`). En una copia del repositorio (`/var/tmp/cauce-docs-g8/mut`),
en verde antes de mutar, con `push.js` respaldado y restaurado con `diff` vacío (`mut-g8.txt`): M1, el árbol deja de ver
expansión (`parsed ? false`), roja también con la lista del 692 reducida a los cuatro comandos nuevos; M2, el árbol lee el
paréntesis como expansión (`BRACES` → `PATTERN`), roja en la aserción nueva de `\(a\)` (línea 114).

**Sin probar:** el paquete publicado 0.125.1 no se volvió a medir: la reproducción del caso es de ese paquete y la de
este cierre, del motor de 0.126.0; la entrada corregida describe el segundo. Un push escrito con `$` entre comillas
dobles no se midió, y la entrada no dice nada de él.

### Revisión independiente

Un subagente contrastó la lista contra la evidencia el 2026-12-14, sobre `bf885bdb`. Los archivos de salida que cita este cierre ya no estaban, así que rehízo lo barato en un banco instalado desde un `git archive`, por los hooks instalados y con el arnés de `autobuild`. Confirmó cada punto marcado y las afirmaciones de mecanismo de la entrada corregida. Encontró dos cosas que impedían cerrar la tanda y se arreglaron antes de cambiar el estado: la entrada corregida del 638 dejaba un inciso pegado a «la prosa» que se leía como su excepción, y la rama estaba en rojo por `finding`, que el caso 722 usa en prosa sin estar en `test/support/english-words.txt`.

Para anotar, sin impedir: la entrada dice «con la clave `tasks`», y el guard del árbol frena además sólo con el árbol montado y contra su remoto. Con la clave puesta y sin `ops tasks init`, o con otro remoto, esos pushes pasan, que es la dirección segura. También frena el backtick escapado o entre comillas simples, que la entrada no nombra. La mutación M2 se pone roja en la línea 114, no en la 113.

### Lista de cierre

Lo corrido está en el scratchpad de la sesión: `h704.txt`, `base-g8-tree.txt`, `green-g8-tree.txt`, `mut-g8.txt`,
`docs-704.txt` y `ci-g8.txt`.

1. hecho: línea de base, la reproducción del caso repetida en HEAD 02191ad6 antes de tocar el texto (`h704.txt`) y la prueba del árbol en verde antes de editarla (`base-g8-tree.txt`, 8 de 8).
2. hecho: rama `fix/0.125-e2e-cases`, la de la tanda.
3. no aplica: el cambio es de texto y no hay rojo previo que mirar; las aserciones sumadas fijan conducta existente y su rojo se vio por mutación (punto 4).
4. hecho: dos mutaciones en una copia verde, restauradas con respaldo y `diff` vacío: M1 roja con sólo los comandos nuevos en la lista, M2 roja en la aserción de `\(a\)` (`mut-g8.txt`).
5. hecho: lo que se quita es la lectura general de dos frases; antes y después lado a lado contra la tabla medida, en este cierre y en `docs-704.txt`.
6. hecho: banco instalado con el motor de HEAD, sin dobles, por el hook `guard-shell.sh`; se midió que lo que el texto viejo prometía (no frenar lo escapado) no vale con la clave.
7. no aplica: no depende de un modelo ni de un runner; el hook es el de Claude Code llamado directo.
8. hecho: corrieron los diez comandos de la tabla con la clave y sin ella; no corrió un `$` entre comillas dobles (Sin probar). No hubo cambio de código después de la medición.
9. hecho: las dos configuraciones, con la clave `tasks` y sin ella, sobre el mismo banco, restaurada con `diff`.
10. hecho: buscado en `template/`, `README.md` y `automatization/hooks/README.md` con `grep`; sólo el CHANGELOG lo afirmaba. Ninguna prueba lee esas entradas.
11. hecho: revisión independiente de un subagente sobre `bf885bdb`; los dos hallazgos que impedían cerrar se arreglaron y lo demás está anotado arriba.
12. hecho: pasada de comentarios: el único comentario nuevo es el de `tree-publish.test.js` («Caso 729: lee las palabras sin comillas…»); nadie más lo dice en la prueba, y el porqué del código vive en el cierre del 698, al que remite.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado (`ci-g8.txt`).
14. hecho: el «Cierre» recorre resumen, fix y tradeoffs con sus destinos, también lo que no dejó diff.
15. hecho: dice qué se corrió y qué devolvió, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.126.0`, y la entrada de 0.126.0 nombra el caso.
