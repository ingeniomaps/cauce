---
caso: 691
titulo: un push armado esconde la rama viva detrás de lo que el guard no lee
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 691 — Un push armado esconde la rama viva detrás de lo que el guard no lee

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: con `allowPush`, `x='git push origin feat/x #' git push
origin main` publica `main` sin que nada lo frene. Nadie lo escribe haciendo su trabajo; lo encontraron las revisiones
de los casos 687 y 690.

## Resumen

Tres formas en que `destinationsOf` y `withoutComment` (`engine/hooks/push.js`) leen menos de lo que el shell le pasa
a git:

- **Una comilla abierta antes del `git push`.** `withoutComment` mira si hay comillas entre `git push` y el `#`, y no
  antes. En `x='git push origin feat/x #' git push origin main` el regex de push encuentra el `git push` de adentro
  de la cadena, corta en el `#` y lee `feat/x`. El shell asigna la cadena y corre el push de afuera, a `main`.
- **Un patrón `extglob`.** En `git push origin feat@(x #|y) main` el `|` corta los argumentos antes de `main`, y lo que
  queda se corta en el `#`.
- **Opciones después de `--`.** `destinationsOf` sigue leyendo opciones después de `--`: en `git push origin -- --repo
  main`, `--repo` salta `main`. Con la abreviatura del 690, `--rep` también.

## Reproducción

`run.js pre-shell` sobre el banco `sidecar` (`node engine/cli/ops.js bench sidecar`), con `runner.allowPush: true`,
desde `app` en la rama `feat/x`, motor `a30266da`:

    exit 0 :: x='git push origin feat/x #' git push origin main
    exit 0 :: git push origin feat@(x #|y) main
    exit 0 :: git push origin -- --rep main
    exit 0 :: git push origin -- --repo main
    exit 2 :: git push origin main :: BLOQUEADO: 'git push' publica cambios en main, la rama viva —origin main de app—…

Con git 2.53.0 real, `bash -c "x='git push origin feat/x #' git push origin main"` intenta publicar `main`. Las otras
dos abortan sin publicar salvo que exista un archivo que el patrón nombre, o una rama llamada `--repo`.

## Fix propuesto

- `withoutComment` mira desde el comienzo del comando simple —el último `;`, `&`, `|` o salto de línea fuera de
  comillas— hasta el `#`.
- Un `(` sin comillas en un remoto o una rama es un patrón o un error de sintaxis: se trata como un nombre que el shell
  expande (caso 692).
- Después de `--`, toda palabra es remoto o rama.

## Tradeoffs

- **Mirar desde el comienzo del comando corta menos.** `x="a" git push origin feat/x # main` deja de cortar el
  comentario y frena por `main`. Es la dirección segura, y nadie lo escribe así.

## Cierre

- **Mirar desde el comienzo del comando simple:** se hizo distinto. La primera versión miraba desde el último separador,
  y la segunda revisión mostró que eso dejaba de cortar `GIT_SSH_COMMAND="ssh -i k" git push origin feat/x # not main`,
  que el motor anterior cortaba bien. Ahora no se corta cuando el `git push` mismo está dentro de una cadena —que es lo
  que hace la forma armada—, y fuera de eso se mira entre `git push` y el `#`, como antes.
- **Un `(` sin comillas como patrón:** se hizo, en el 692: el nombre se confirma como uno que expande el shell.
- **Después de `--`, todo es remoto o rama:** se hizo, y la abreviatura del 690 ya no se aplica ahí.
- **Tradeoff:** ya no aplica; con la regla de la cadena, el prefijo de entorno corta como antes.

Lo que el enunciado no preveía:

- **La forma `extglob` y la de `--` no publican en git real** salvo que exista un archivo que el patrón nombre o una rama
  con ese nombre; frenarlas es lo seguro.
- **Un comentario dentro de un envoltorio** —`bash -c 'git push origin feat/x # main'`, `eval "…"`— ahora frena por
  `main` y antes pasaba: el `git push` está dentro de una cadena y no se corta. El shell de adentro sí lo corta, así que
  es un freno de más, en la dirección segura y raro en un agente. Queda anotado (tercera revisión).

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

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `a30266da` sobre el banco `sidecar`, con la salida de la reproducción.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: `un push armado para esconder la rama viva no pasa con allowPush`, roja con el motor anterior y verde con el nuevo.
4. hecho: las mutaciones de la cadena, del corte y de `--`, rojas en una copia verde.
5. hecho: cambia cómo se corta el comentario: los 880 pushes reales con los dos motores, lado a lado.
6. hecho: `run.js pre-shell` sobre el banco `sidecar` y sobre la instancia del árbol, con los dos motores, y git real.
7. no aplica: no depende de un modelo ni de un sistema externo; git se corrió en local.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `destinationsOf` lo llaman `publish` y `tree-publish`, y cada uno tiene su prueba; `decide` lo llama además
    `tasks-sync.js` con el canal `sync`, que sale antes de mirar `expands`.
11. hecho: tres pasadas independientes. La primera encontró `${B:-main}` y el freno sin salida en sidecar, que se
    arreglaron; la segunda, sin nada que impida entregar, el remoto mal nombrado y el prefijo de entorno entre comillas,
    que se arreglaron; la tercera, sin nada que impida entregar. Lo que anotaron va arriba, y el contraste de esta lista.
12. hecho: el comentario de `withoutComment` dice por qué no se corta dentro de una cadena, y el de `ended` por qué se deja de leer opciones.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`. La corrida
    anterior había fallado por un comentario que citaba `pushRemote`, y el contraste lo encontró.
14. hecho: este cierre recorre los tres puntos del fix y el tradeoff.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
