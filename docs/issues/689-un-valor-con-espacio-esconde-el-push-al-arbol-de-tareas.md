---
caso: 689
titulo: un valor con espacio esconde el push al árbol de tareas
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 689 — Un valor con espacio esconde el push al árbol de tareas

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: en sidecar, con `allowPush`, `git push -o 'a b' origin
tasks` publica la rama del árbol de tareas a mano, que es lo que `tree-publish` existe para frenar. Sin el `-o` frena.

## Resumen

`tree-publish.js` recibe el argv ya leído (`call.args`, sin comillas) y lo vuelve a unir con espacios para pasárselo a
`destinationsOf` (`engine/hooks/tree-publish.js:122`), que lo parte otra vez por espacios. Un valor con un espacio
adentro sale en dos palabras: `-o` salta la primera (`a`), y la segunda (`b`) se lee como el remoto. Con el remoto
equivocado, `toKey` no reconoce el destino como el árbol y el guard deja pasar el push. Lo que queda frenando es
`allowPush`, y con la clave puesta no hay nada.

## Reproducción

Con `execute('tree-publish', …)` sobre `sidecar(true, …)` de `test/support/tree-bench`, remoto `origin`, y
`runner.allowPush: true` con `pushToLiveBranches: ['tasks', 'main']` (sonda de la revisión del caso 687):

    BLOCK git push origin tasks
    PASS  git push -o 'a b' origin tasks
    PASS  git push -o 'a #b' origin tasks

El motor de `6e4a94d0` da lo mismo: es anterior al 687, que lo encontró. `-o a\ #b` y `--push-option='a b'` son el
mismo defecto: `destinationsOf('--push-option=a b origin tasks')` da el remoto `b`.

## Fix propuesto

Que `tree-publish` no una el argv para volver a partirlo. Dos salidas: que `destinationsOf` acepte las palabras ya
leídas, o que `tree-publish` arme sus destinos desde `call.args` directamente. La primera deja una sola lectura de
refspecs, que es lo que el 687 tuvo que cuidar en dos lugares.

## Tradeoffs

- **`destinationsOf` hoy recibe texto** y lo parte por espacios; aceptar palabras cambia a sus dos llamadores, y
  `publish` sigue recibiendo texto crudo.
- **Un `-o` con espacio es raro** en un push al árbol, que se publica con `ops tasks sync`. Lo que pesa es que el guard
  existe para que el push a mano no pase con `allowPush`, y acá pasa.
