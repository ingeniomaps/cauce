---
caso: 692
titulo: un push con un nombre que el shell expande pasa con allowPush
estado: resuelto
prioridad: media
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 692 — Un push con un nombre que el shell expande pasa con allowPush

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: con `allowPush`, `git push origin
"$(git branch --show-current)"` publica la rama en la que se esté, y si es `main` no lo frena nada. Igual con `$B`, un
backtick, un remoto `$R`, o un refspec con comodín como `'refs/heads/*:refs/heads/*'`, que publica todas las ramas.

## Resumen

`destinationsOf` (`engine/hooks/push.js`) lee el texto escrito, no lo que el shell le pasa a git. `$B` sale como una
rama llamada `$B`, que no es la viva, así que `allowPush` la deja pasar. En el árbol de tareas pasa lo mismo:
`git push origin $B` con `B=tasks` lo publica a mano, porque `toKey` (`engine/hooks/tree-publish.js`) compara `$B`
con `tasks`.

El comodín es otra forma de lo mismo: `refs/heads/*` no es una rama, y git publica todas las que coinciden.

Lo encontró la revisión del caso 689.

## Reproducción

`run.js pre-shell` sobre el banco `sidecar`, con `runner.allowPush: true`, desde `app` en `feat/x`, motor `a30266da`:

    exit 0 :: git push origin $B
    exit 0 :: git push origin "$(git branch --show-current)"
    exit 0 :: git push origin 'refs/heads/*:refs/heads/*'
    exit 0 :: git push origin feat/x:'refs/heads/ma*'

Con git 2.53.0 real, `git push -n --porcelain origin 'refs/heads/*:refs/heads/*'` intenta publicar `feat/x`, `feat/y` y
`main`.

## Fix propuesto

- Un remoto, o el destino de un refspec, con algo que el shell expande —`$`, un backtick, un `(` de un patrón— puede
  ser la rama viva. Se marca, `allowPush` no lo cubre, y lo confirma la persona como la rama viva.
- No se ofrece ni se acepta una línea de `.ops-approval` para él: la línea aprobaría cualquier valor que tome.
- Un destino con `*`, `?` o `[` publica todas las ramas que coinciden: se lee como `--all`.
- En el árbol, un destino expandido puede ser la rama de la clave, y un remoto expandido puede ser su remoto.

## Tradeoffs

- **No frenarlo sin salida.** Hacerlo ilegible, como una redirección en el medio (caso 525), dejaría sin camino a
  `git push origin "$(git branch --show-current)"`, que es una forma común. Por eso se confirma.
- **El origen de un refspec no cuenta**: `git push origin $c:refs/heads/feat` publica a un nombre escrito.
- **Comillas simples y un escape no expanden**: `'feat/$x'` y `\$x` se leen como están.
- **Lo que hoy pasa con `allowPush` y pasa a pedir confirmación.** Se mide sobre los pushes reales de las sesiones de
  esta máquina, con el motor anterior y el nuevo.

## Cierre

- **Marcar lo que expande el shell, sin `allowPush`:** se hizo. Cuenta `$`, backtick, un `(` sin comillas y las llaves con
  coma o `..`. De un refspec se mira sólo el destino, partido por el último `:` que no está dentro de `${…}` ni de
  `$(…)`: la primera revisión encontró que `${B:-main}` se partía en su propio `:` y pasaba.
- **Sin línea de `.ops-approval`:** se hizo, en los dos mensajes, y una línea pegada a mano no lo aprueba.
- **El comodín como `--all`:** se hizo.
- **En el árbol:** se hizo, con un mensaje propio. La primera revisión encontró que el mensaje de siempre decía «publica
  la rama tasks» y mandaba a correr `ops tasks sync` ante `git push -u origin "$(git branch --show-current)"` desde una
  rama de trabajo; ahora dice que puede ser `tasks` y que se escriba la rama tal cual.
- **Tradeoffs:** se cumplieron los tres primeros, y cada uno tiene su prueba. El cuarto se midió: abajo.

Lo que el enunciado no preveía:

- **El remoto que expande**: el bloqueo lo nombra con su remoto, `origin $B` o `${R:-origin} feat/x`, y sin persona dice
  que se escriban el remoto y la rama tal cual, no que se nombre en `pushToLiveBranches`, que no lo habilitaría.
- **Un `$(…)` sin comillas** se lee como una sola palabra.
- **Queda anotado** (revisiones): con `git push origin $B main` el mensaje mezcla «que puede ser la rama viva» con
  `main`, que lo es, y ofrece una línea que destraba sólo `main`; el sí de la persona destraba los dos. Lo escapado
  —`\{a,b\}`, y en el árbol `'$B'`, cuyo argv ya perdió las comillas— frena de más. Y el texto con chat dice que una
  rama de trabajo pasa si la persona la nombra, que para un nombre que expande no vale: lo destraba su sí.

Probado:

- **Por la entrada real del hook** (`run.js pre-shell`, banco `sidecar` con `allowPush`, desde `app` en `feat/x`),
  motor `a30266da` contra final, sobre dieciséis comandos: los diez de los casos 691 a 693 pasaban con exit 0 y ahora
  frenan; `origin feat/x`, `-o "ci.skip #now" origin feat/x`, `origin feat/x # ok` y el mismo push detrás de un commit
  pasan en los dos.
- **El árbol de tareas por la entrada real** (instancia sidecar de `test/support/tree-bench` con `allowPush`, armada en
  un proceso que corre cada hook con `run.js` antes de que el banco se borre): `origin $B`, `origin "$(git branch
  --show-current)"`, `$R tasks` y el refspec con comodín pasaban y ahora frenan; `otro $B` ahora frena por el guard de
  push; `origin feat/x` pasa en los dos.
- **Contra los pushes reales** de las sesiones de esta máquina (880 comandos, en proceso, con `allowPush` y sin él):
  ninguno pasa de frenar a pasar. 23 que pasaban con `allowPush` ahora piden confirmación: los que nombran la rama con
  `$bs`, `$r`, `feat/$3` y parecidos, y `git push` escritos dentro de una cadena de otro comando —una prueba de un
  guard, un `printf` de JSON—, que antes se leían como ramas sin sentido.
- **Rojo y mutaciones:** las pruebas nuevas de `push-reading.test.js` y `tree-publish.test.js` fallan con el motor
  anterior (siete) y pasan con el nuevo. Sobre el código final, en una copia verde, 25 mutaciones de lo que los casos
  cuidan las ponen rojas, rehechas por el contraste. En las tandas anteriores, tres sobrevivían porque lo mutado
  sobraba —la guarda de paréntesis del corte, el parámetro de refspec y una de dos comprobaciones de la cadena— y se
  quitó; cinco, por falta de prueba —las líneas para pegar y la aprobación por archivo de un nombre expandido, el
  mensaje sin chat, el `$(…)` sin comillas—, y se agregó.
- **`npm run ci`**, con todo stageado y sin configuración global de git: exit 0.
- **La salida:** con una persona en el chat, `git push origin "$(git branch --show-current)"` frena y su «dale» lo deja
  pasar (prueba de `push-reading.test.js`).

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `a30266da` sobre el banco `sidecar`, con la salida de la reproducción.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: las pruebas de expansión, comodín, aprobación por archivo y del árbol, rojas con el motor anterior y verdes con el nuevo.
4. hecho: las mutaciones de la marca, del `:` enmascarado, de las llaves, del comodín, de `decide`, de las líneas y del árbol, rojas en una copia verde.
5. hecho: quita el paso con `allowPush` de los nombres que expande el shell: los 880 pushes reales con los dos motores, lado a lado, y la aserción de que una línea de `.ops-approval` ya no lo aprueba, vista en rojo.
6. hecho: `run.js pre-shell` sobre el banco `sidecar` y sobre la instancia del árbol, con los dos motores, y git real.
7. no aplica: no depende de un modelo ni de un sistema externo; git se corrió en local.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `destinationsOf` lo llaman `publish` y `tree-publish`, y cada uno tiene su prueba; `decide` lo llama además
    `tasks-sync.js` con el canal `sync`, que sale antes de mirar `expands`.
11. hecho: tres pasadas independientes. La primera encontró `${B:-main}` y el freno sin salida en sidecar, que se
    arreglaron; la segunda, sin nada que impida entregar, el remoto mal nombrado y el prefijo de entorno entre comillas,
    que se arreglaron; la tercera, sin nada que impida entregar. Lo que anotaron va arriba, y el contraste de esta lista.
12. hecho: los comentarios de `EXPANDS`, `colonOf`, `expanded`, `WILDCARD`, `mark`, la lista de `workMessage` y `liveMessage`, `decide` y `toKey`.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`. La corrida
    anterior había fallado por un comentario que citaba `pushRemote`, y el contraste lo encontró.
14. hecho: este cierre recorre los cuatro puntos del fix y los cuatro tradeoffs.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
