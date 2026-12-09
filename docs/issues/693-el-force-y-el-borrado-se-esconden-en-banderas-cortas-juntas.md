---
caso: 693
titulo: el force y el borrado se esconden en banderas cortas juntas
estado: resuelto
prioridad: media
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 693 — El force y el borrado se esconden en banderas cortas juntas

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: con `allowPush`, `git push -qf origin feat/x` reescribe
historia publicada sin que nada lo frene. `git push -f origin feat/x` frena siempre, porque R8 no deja forzar.

## Resumen

- **El force.** `shell.js` (la expresión `force`, antes de `publish`) busca `-f` como palabra suelta. `-qf` y `-fq` son
  el mismo force, junto con `-q`.
- **El borrado.** `destinationsOf` (`engine/hooks/push.js`) marca un borrado con `/^-[a-z]*d[a-z]*$/i`, que no admite
  dígitos: `-4d` es `-4 -d` y borra, y no se marca. El borrado de la rama viva no se confirma por el chat; sin la marca,
  se confirma como un push.

El del force estaba anotado en el caso 668. El del borrado lo encontró la revisión del 690.

## Reproducción

`run.js pre-shell` sobre el banco `sidecar`, con `runner.allowPush: true`, desde `app` en `feat/x`, motor `a30266da`:

    exit 0 :: git push -qf origin feat/x
    exit 0 :: git push -fq origin feat/x
    exit 2 :: git push --force-w origin feat/x :: BLOQUEADO: 'git push --force' reescribe historia ya publicada…

Con git 2.53.0 real, `git push -qf origin main` sobre una rama reescrita sale con exit 0 y el remoto queda en el commit
nuevo. `git push -n --porcelain -4d origin feat/x` dice `[deleted]`.

## Fix propuesto

- El force se reconoce como una `f` dentro de un grupo de banderas cortas.
- El borrado admite dígitos en el grupo.

## Tradeoffs

- **La `f` en un grupo es siempre force**: entre las cortas de `git push` (git 2.53.0, `git push -h`) ninguna otra
  lleva una `f`, y `-o` lleva su valor en la palabra que sigue o en el resto de la suya. `-of` es `-o f`: un valor `f`.
  Leerlo como force frena un push que no forzaba, que es la dirección segura.

## Cierre

- **La `f` en un grupo de cortas:** se hizo.
- **Dígitos en el borrado:** se hizo; y el borrado ahora se busca sólo entre las opciones, no entre los nombres.
- **Tradeoff:** se comprobó con `git push -h` de git 2.53.0: las cortas son `-v -q -d -n -f -u -o -4 -6`, y sólo `-f`
  tiene una `f`.

Lo que el enunciado no preveía: `-od` se marca como borrado, aunque es `-o d`, y ya pasaba con el motor anterior; sólo
cambia el mensaje cuando el destino es la rama viva, que frena igual. Y `"$(date +%H:%M)"` se frena como force en los dos motores, por el `+%` (anterior,
anotado por la primera revisión).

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
- **Con git real:** `git push -qf origin main` sobre una rama reescrita sale con exit 0 y el remoto queda en el commit
  nuevo; `git push -n --porcelain -4d origin feat/x` dice `[deleted]`.

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `a30266da` sobre el banco `sidecar`, con la salida de la reproducción.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: `el force y el borrado se ven dentro de banderas cortas juntas`, roja con el motor anterior y verde con el nuevo.
4. hecho: las mutaciones de la expresión del force y de los dígitos del borrado, rojas en una copia verde.
5. hecho: no aplica la quita; se compararon igual los 880 pushes reales y ninguno frena ahora como force.
6. hecho: `run.js pre-shell` sobre el banco `sidecar` y sobre la instancia del árbol, con los dos motores, y git real.
7. no aplica: no depende de un modelo ni de un sistema externo; git se corrió en local.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `destinationsOf` lo llaman `publish` y `tree-publish`, y cada uno tiene su prueba; `decide` lo llama además
    `tasks-sync.js` con el canal `sync`, que sale antes de mirar `expands`.
11. hecho: tres pasadas independientes. La primera encontró `${B:-main}` y el freno sin salida en sidecar, que se
    arreglaron; la segunda, sin nada que impida entregar, el remoto mal nombrado y el prefijo de entorno entre comillas,
    que se arreglaron; la tercera, sin nada que impida entregar. Lo que anotaron va arriba, y el contraste de esta lista.
12. hecho: el comentario del force en `shell.js` nombra el caso.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`. La corrida
    anterior había fallado por un comentario que citaba `pushRemote`, y el contraste lo encontró.
14. hecho: este cierre recorre los dos puntos del fix y el tradeoff.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
