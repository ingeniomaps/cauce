---
caso: 689
titulo: un valor con espacio esconde el push al árbol de tareas
estado: resuelto
prioridad: media
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 689 — Un valor con espacio esconde el push al árbol de tareas

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: en sidecar, con `allowPush`, `git push -o 'a b' origin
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

## Cierre

- **Que `tree-publish` no una el argv:** se hizo con la primera salida. `destinationsOf` acepta las palabras que el
  shell ya leyó: no las vuelve a partir ni busca redirecciones en ellas, porque `steps` ya sacó las reales y una entre
  comillas es una palabra (`git push origin '2>&1' tasks` también pasaba). `tree-publish` le pasa `call.args`.
- **Tradeoffs:** el primero se cumplió como dice, `publish` sigue con texto crudo; el segundo se acepta.

Lo que el enunciado no preveía:

- **`git push -o ci --all origin`** tomaba `ci` como remoto, por otro camino: `tree-publish` buscaba el remoto de
  `--all` como la primera palabra sin guion, sin saltar el valor de `-o`. Ahora lo da `destinationsOf`, que sí lo
  salta, en un campo propio, `pushedTo`. Por la entrada real del hook no llegaba a publicar: con el motor anterior
  `tree-publish` lo dejaba pasar y lo frenaba `destructive`, que frena todo `--all`. Pero `tree-publish` es la defensa
  del árbol, y ahora frena él, nombrando el árbol.
- **Ese campo no puede llamarse `remote`.** La primera versión lo puso ahí, y `publish` leyó un destino con `remote`
  como una rama con nombre: el bloqueo de `git push --all otro` decía «la rama viva —undefined de acme-ops—». Se vio
  por la entrada real, no en la suite, antes de commitear, y ahora una aserción de `push-live.test.js` lo fija.
- **Dos formas anteriores siguen leyendo mal el remoto**: `--recurse-submodules check origin tasks` y `-uo ci origin
  tasks`. Pasan con los dos motores, y git real publica `tasks`. Son otra causa —una bandera con valor que `VALUED` no
  tiene, y banderas cortas juntas— y salen como el caso 690.

Probado:

- **Por la entrada real del hook** (`run.js pre-shell`, con la instancia sidecar de `test/support/tree-bench`,
  `allowPush` y `tasks` viva, corrido dentro del mismo proceso porque el banco se borra al salir), motor anterior
  contra final: `-o 'a b' origin tasks` pasaba con exit 0 y ahora frena nombrando el árbol; `origin tasks` y
  `-o ci --all otro` frenan igual que antes y con el mismo mensaje; `origin main` pasa en los dos.
- **Rojo y mutaciones:** la prueba de `tree-publish.test.js` falla con el motor anterior. En una copia verde, cinco
  mutaciones ponen roja una prueba: volver a unir el argv, buscar redirecciones en las palabras ya leídas, no devolver
  el remoto de `--all`, usar siempre `origin` y devolverlo como `remote`. Dos sobrevivieron primero, y la prueba sumó
  `git push -o ci --all otro`, que tiene que pasar.
- **`npm run ci`**, con todo stageado y sin configuración global de git: exit 0.

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: la sonda del 687 y `run.js` con el motor anterior, `-o 'a b' origin tasks` exit 0.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: la prueba de `tree-publish.test.js`, roja con el motor de `1afce95e` y verde con el nuevo.
4. hecho: cinco mutaciones en una copia verde, las cinco rojas; dos sobrevivieron primero y la prueba sumó su forma.
5. hecho: cambia cómo `tree-publish` lee el push; la salida de antes y la de después por `run.js`, lado a lado, sobre
   cinco comandos, y la aserción del mensaje de `--all`.
6. hecho: `run.js pre-shell` sobre la instancia sidecar, con los dos motores.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió con cada motor; se repitió después del último cambio.
9. no aplica: no coordina runners, raíces ni ramas; la prueba cubre dos remotos, `origin` y `otro`.
10. hecho: `destinationsOf` lo llaman `publish`, que sigue con texto, y `tree-publish`; el campo nuevo de `--all` no
    lo lee `publish` ni `push-destination.js`, y la aserción del mensaje lo fija.
11. hecho: una pasada independiente y el contraste de esta lista, sin nada que impida entregar; pidió precisar el orden de los guards en este
    cierre y el comentario de la aserción, y se hizo. Lo anterior que encontró es el caso 690.
12. hecho: cinco comentarios, uno por uno: el de `destinationsOf` dice qué acepta y por qué, el del campo aparte por
    qué no es `remote`, el de `tree-publish.js` qué remoto usa un `--all` sin remoto, el de `push-live.test.js` qué
    cuida su aserción, y el de `tree-publish.test.js` nombra el caso. La forma `{ every }` que enumera
    `push-destination.js` suma `pushedTo`.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre el fix y los dos tradeoffs.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
