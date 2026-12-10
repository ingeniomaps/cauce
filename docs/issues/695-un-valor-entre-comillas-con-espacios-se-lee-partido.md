---
caso: 695
titulo: un valor entre comillas con espacios se lee partido
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 695 — Un valor entre comillas con espacios se lee partido

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: `git push -o "ci.skip now" origin feat/x`, pedido por la
persona como «subí feat/x a origin», frena y pide aprobar `push now origin` y `push now feat/x`.

## Resumen

`destinationsOf` (`engine/hooks/push.js`) parte el texto crudo por espacios. Un valor entre comillas con espacios
queda en dos palabras: `-o` salta `"ci.skip` y `now"` sale como el remoto. Sin `allowPush` frena y ofrece ítems sin
sentido: es un freno falso. Con `allowPush` pasa, leyendo `now` como el remoto, y no publica nada que no debía: git
recibe `feat/x`, y una rama viva sigue apareciendo como palabra y frena (`-o "ci.skip now" origin main` frenaba
nombrando `now main`).

Es la mitad del caso 689 que quedó afuera: ahí se arregló el argv ya leído de `tree-publish`; el texto crudo de
`publish` se sigue partiendo por espacios.

## Reproducción

La prueba nueva de `test/hooks/push-reading.test.js`, con la orden «subí feat/x a origin», motor `a30266da`:

    ✖ un valor entre comillas con espacios es una sola palabra

## Fix propuesto

Partir el texto como el shell: una cadena entre comillas, con lo que tenga pegado, es una sola palabra, y se le sacan
las comillas con `shellWord` de `engine/hooks/quoting.js`.

## Tradeoffs

- **Cambia cómo se lee cada push.** Se compara contra el motor anterior sobre los pushes reales de las sesiones de esta
  máquina.

## Cierre

- **Partir como el shell:** se hizo, con `WORD` y `shellWord`.
- **Tradeoff:** se midió: abajo.

Lo que el enunciado no preveía: `-o "merge_request.title=merge into main"` frenaba con el motor anterior y ahora pasa
(tercera revisión).

Probado:

- **El enunciado, contrastado al revisarlo:** con `allowPush`, `-o "ci.skip now" origin feat/x` pasa con los dos
  motores, y `-o "ci.skip now" origin main` frena en los dos, nombrando `now main` antes y `origin main` ahora.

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

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `a30266da` sobre el banco `sidecar`, con la salida de la reproducción.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: `un valor entre comillas con espacios es una sola palabra`, roja con el motor anterior y verde con el nuevo.
4. hecho: la mutación que vuelve a partir por espacios, y la que no deja junto un `$(…)`, rojas en una copia verde.
5. hecho: cambia cómo se parte cada push: los 880 pushes reales con los dos motores, lado a lado.
6. hecho: `run.js pre-shell` sobre el banco `sidecar` y sobre la instancia del árbol, con los dos motores, y git real.
7. no aplica: no depende de un modelo ni de un sistema externo; git se corrió en local.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `destinationsOf` lo llaman `publish` y `tree-publish`, y cada uno tiene su prueba; `decide` lo llama además
    `tasks-sync.js` con el canal `sync`, que sale antes de mirar `expands`.
11. hecho: tres pasadas independientes. La primera encontró `${B:-main}` y el freno sin salida en sidecar, que se
    arreglaron; la segunda, sin nada que impida entregar, el remoto mal nombrado y el prefijo de entorno entre comillas,
    que se arreglaron; la tercera, sin nada que impida entregar. Lo que anotaron va arriba, y el contraste de esta lista.
12. hecho: el comentario de `WORD`.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`. La corrida
    anterior había fallado por un comentario que citaba `pushRemote`, y el contraste lo encontró.
14. hecho: este cierre recorre el punto del fix y el tradeoff.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
