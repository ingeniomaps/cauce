---
caso: 694
titulo: un --all sin remoto supone origin
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 694 — Un --all sin remoto supone origin

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: en sidecar, con `remote.pushDefault` apuntando al
repositorio del árbol de tareas, `git push --all` lo publica y `tree-publish` no lo ve.

## Resumen

Sin remoto escrito, el destino `every` de `destinationsOf` (`engine/hooks/push.js`) no lleva `pushedTo`, y
`tree-publish.js` le pone `origin`. git publica al remoto que resuelve para la rama actual, que puede ser otro:
`branch.<rama>.pushRemote` o `remote.pushDefault`.

El guard `destructive` frena el `--all` igual, porque publica todas las ramas. Con `--all` en `pushToLiveBranches` no
hay nada que habilite todas las ramas, así que el hueco sólo queda abierto si `destructive` está apagado.

Lo encontró la revisión del caso 689.

## Reproducción

La prueba nueva de `test/hooks/tree-publish.test.js` (instancia sidecar, `origin` a otro repositorio, `tree` al del
árbol, `remote.pushDefault=tree`), motor `a30266da`:

    ✖ en sidecar, un --all sin remoto frena si git lo publica al árbol

Con git 2.53.0 real, en un repositorio con `remote.pushDefault=tree`, `git for-each-ref
--format='%(push:remotename)' refs/heads/master` devuelve `tree`.

## Fix propuesto

Sin remoto escrito, `pushedTo` es lo que git resuelve como remoto de publicación de la rama actual:
`%(push:remotename)`. Lo resuelve aunque la rama no tenga upstream, a diferencia de `@{push}`.

## Tradeoffs

- **Una llamada a git más por push**, sólo cuando hay `--all` o `--mirror` sin remoto.

## Cierre

- **`%(push:remotename)` sin remoto escrito:** se hizo, y se consulta sólo con `--all` o `--mirror` (lo señaló la primera
  revisión).
- **Tradeoff:** se cumplió así.

Lo que el enunciado no preveía: el comentario de `tree-publish.js` que decía que `--all` sin remoto publica a `origin`
se corrigió: lo hace sólo si git no resuelve otro.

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
- **Con git real:** con `remote.pushDefault=tree`, `%(push:remotename)` devuelve `tree` en una rama sin upstream.

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `a30266da` sobre el banco `sidecar`, con la salida de la reproducción.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: `en sidecar, un --all sin remoto frena si git lo publica al árbol`, roja con el motor anterior y verde con el nuevo.
4. hecho: la mutación que vuelve a `origin`, roja en una copia verde.
5. hecho: cambia a qué remoto va `--all` sin remoto escrito: la prueba lo ve frenar cuando git lo resuelve al árbol, roja con el motor anterior. Ninguna prueba ejercita uno que resuelva a `origin` y pase; `--all` frena igual en `destructive`.
6. hecho: `run.js pre-shell` sobre el banco `sidecar` y sobre la instancia del árbol, con los dos motores, y git real.
7. no aplica: no depende de un modelo ni de un sistema externo; git se corrió en local.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas; la prueba usa dos remotos, `origin` y `tree`.
10. hecho: `destinationsOf` lo llaman `publish` y `tree-publish`, y cada uno tiene su prueba; `decide` lo llama además
    `tasks-sync.js` con el canal `sync`, que sale antes de mirar `expands`.
11. hecho: tres pasadas independientes. La primera encontró `${B:-main}` y el freno sin salida en sidecar, que se
    arreglaron; la segunda, sin nada que impida entregar, el remoto mal nombrado y el prefijo de entorno entre comillas,
    que se arreglaron; la tercera, sin nada que impida entregar. Lo que anotaron va arriba, y el contraste de esta lista.
12. hecho: el comentario de `pushedTo` en `push.js` y el de `tree-publish.js`.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`. La corrida
    anterior había fallado por un comentario que citaba `pushRemote`, y el contraste lo encontró.
14. hecho: este cierre recorre el punto del fix y el tradeoff.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
