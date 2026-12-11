---
caso: 704
titulo: el CHANGELOG no dice que en el árbol de tareas lo escapado sigue frenando como expansión
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 704 — El CHANGELOG no dice que en el árbol de tareas lo escapado sigue frenando como expansión

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: es documentación. Con la clave `tasks`, `git push origin \{a,b\}`,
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

Banco `/var/tmp/cauce-case-703`, el mismo del caso 703 (sidecar, 0.125.1 de npm, `allowPush: true`, clave `tasks` con su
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
475-476).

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
- 703: la otra diferencia entre lo que `tree-publish` lee y lo que lee el guard de push.
- 325: el precedente de corregir una entrada publicada del CHANGELOG.
