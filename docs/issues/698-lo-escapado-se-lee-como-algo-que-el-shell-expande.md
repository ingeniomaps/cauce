---
caso: 698
titulo: lo escapado se lee como algo que el shell expande
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 698 — Lo escapado se lee como algo que el shell expande

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: `git push origin \{a,b\}` publica una rama llamada
`{a,b}` y el guard la trata como una expansión de llaves que puede ser la rama viva. Frena de más.

## Resumen

`expanded` (`engine/hooks/push.js:121`) saca las comillas simples y los escapes antes de buscar `$` y backticks, pero
mira las llaves y los paréntesis sobre `unquoted(…)`, que deja los escapes a la vista. `\{a,b\}` sigue pareciendo
`{a,b}`. En el árbol de tareas, `'$B'` frena igual: `tree-publish` recibe las palabras ya leídas, sin comillas, y ahí
`$B` no se distingue de una variable.

## Reproducción

`run.js pre-shell`, banco `sidecar` con `allowPush`, desde `app` en `feat/x`, motor `eb5582f5`:

    exit 2 :: git push origin \{a,b\} :: BLOQUEADO: 'git push' publica cambios en origin {a,b}, que expande el shell…
    exit 2 :: git push origin {a,b} :: BLOQUEADO: 'git push' publica cambios en origin {a,b}, que expande el shell…
    exit 0 :: git push origin feat/\$B

## Causa raíz

`engine/hooks/push.js:121-124`: `PATTERN.test(unquoted(destination))`, con los escapes adentro. Para el árbol,
`engine/hooks/tree-publish.js:123` lee `call.args`, que `steps` (`engine/hooks/shell-changes.js:308`) ya pasó por
`shellWords`.

## Fix propuesto

Sacar también los escapes antes de buscar llaves y paréntesis, como ya se hace con `$`. El árbol se decide aparte:
leer ahí el `'$B'` pide que `steps` conserve de dónde vino cada `$`, y eso cambia las palabras que leen todos los
guards.

## Tradeoffs

- **Una llave sin escapar sigue frenando**: `{a,b}` es la expansión y publica dos ramas.
- **Nadie nombra así una rama**, así que el valor es poco. Se mide cuántos de los pushes reales llevan una llave o un `$`
  escapados.

## Contexto de descubrimiento

Las revisiones del caso 692 lo anotaron en su cierre.

## Relacionados

692 (los nombres que expande el shell).

## Cierre

- **Sacar los escapes antes de buscar llaves y paréntesis:** se hizo, en `expanded`.
- **El árbol (`'$B'`):** se decidió que no. Leerlo pide que `steps` conserve de dónde vino cada `$`, y eso cambia las
  palabras que leen todos los guards; y la medición de abajo no encontró a nadie que lo necesite.
- **Tradeoff, una llave sin escapar sigue frenando:** se hizo, y la prueba lo fija.
- **Tradeoff, medir cuántos pushes reales lo llevan:** se midió: de los 296 pushes fuera de comillas del corpus,
  ninguno publica una rama con un `$`, una llave o un paréntesis escapados o entre comillas simples. Los catorce que
  coinciden con el patrón son código o texto de un heredoc.

Lo que el enunciado no preveía: nada.

Probado:

- **Por la entrada real del hook** (`run.js pre-shell`, banco `sidecar` con `allowPush`, desde `app` en `feat/x`), motor
  `eb5582f5` contra final, sobre treinta y un comandos: `git push origin \{a,b\}` frenaba y ahora pasa; `{a,b}` frena en los dos; `feat/\$B` pasa en los
  dos.
- **Contra los pushes reales** de las sesiones de esta máquina (880 comandos, en proceso, con `allowPush` y sin él):
  ninguno cambia de veredicto.
- **Rojo y mutaciones:** las pruebas de `push-reading.test.js` que tocan los casos 692 y 696 a 699 fallan con el motor
  anterior (cinco de nueve) y pasan con el nuevo. Sobre el código final, en una copia verde, 27 mutaciones de lo que los
  casos cuidan las ponen rojas.
- **`npm run ci`**, con todo stageado y sin configuración global de git: exit 0, 2777 pruebas.

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `eb5582f5` sobre el banco `sidecar`.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: `una llave escapada no es una expansión`, roja con el motor anterior y verde.
4. hecho: la mutación que deja los escapes antes de buscar llaves, roja en una copia verde.
5. hecho: deja de frenar un nombre literal: `doesNotThrow` sobre `\{a,b\}`, rojo con el motor anterior.
6. hecho: `run.js pre-shell` sobre el banco `sidecar`.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `expanded` lo alcanza sólo `publish`, por `destinationsOf` sobre el texto crudo; `tree-publish` le pasa las
    palabras ya leídas y ese camino no lo usa, que es la parte del árbol que se decidió no tocar.
11. hecho: cinco pasadas independientes, cada una sobre lo que cambió la anterior. Las tres primeras dejaron sus
    sondas en `rev/`, la cuarta en `rv696/` y la quinta en `rv/`, todas en el scratchpad de la sesión; la quinta, sobre el
    código final, sin nada que impida entregar. La segunda comprobó `\{feat/x,main\}`, `\$\(echo\ main\)` y `@\(main\|x\)`: literales, pasan con razón.
12. hecho: el comentario de `expanded`.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre el fix, la parte del árbol y los tradeoffs.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
