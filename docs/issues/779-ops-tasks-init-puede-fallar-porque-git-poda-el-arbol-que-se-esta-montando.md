---
caso: 779
titulo: ops tasks init puede fallar porque git poda el árbol que se está montando
estado: resuelto
prioridad: baja
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 779 — `ops tasks init` puede fallar porque git poda el árbol que se está montando

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **baja**: pasa muy de vez en cuando, no pierde nada y volver a correr el
comando lo resuelve. Pide git 2.54 o más nuevo. Sube a media si le pasa a una instancia o si vuelve a poner en rojo el CI.

## Resumen

Al montar un árbol de tareas que ya existe en el remoto, en sidecar, el motor baja la rama con `git fetch` y enseguida corre
`git worktree add`. Ese `fetch` deja a git haciendo mantenimiento por detrás, y desde git 2.54 ese mantenimiento también borra
los worktrees que ve incompletos. Si mira justo cuando el nuevo se está creando, lo borra y el montaje falla.

## Reproducción

La ventana es de microsegundos: sin ensancharla no salió en 5.446 intentos con git 2.56.1. Con `strace` se frena
`git worktree add` entre que crea su carpeta y escribe `locked`, y ahí se corre lo mismo que lanza `fetch`. En un contenedor
`node:22-alpine`, con `apk add git strace` (git 2.56.1):

```sh
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@e GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@e
mkdir /w; cd /w
git init -q -b main o; git -C o commit -q --allow-empty -m a; git -C o branch tasks
git clone -q o c; git -C c branch -q tasks origin/tasks
strace -qq -o /dev/null -e trace=mkdir -e inject=mkdir:delay_exit=700000:when=2 \
  git -C c worktree add -q ../w1 tasks &
sleep 0.35; git -C c maintenance run --auto --quiet --detach; wait
```

## Síntoma

En el PR #1163, el 2026-12-29, corrida 52571044368, `suite (current, 3/3)`, en `test/cli/done-reviewer.test.js`:

```
no se pudo montar tasks en …/m2/acme-ops-tasks: fatal: could not open '.git/worktrees/acme-ops-tasks/locked' for writing: No such file or directory; la rama que se bajó se borró
```

El mismo mensaje salió con `ops tasks init` en el contenedor, con el freno puesto: exit 1. Sin el freno, el segundo intento
montó el árbol: exit 0.

El comando de «Reproducción», según la configuración del clon, tres veces cada una:

| Configuración | Fallidos |
|---|---|
| por defecto | 3 de 3 |
| `maintenance.strategy=gc`, la de antes de 2.54 | 0 de 3 |
| `maintenance.worktree-prune.auto=0` | 0 de 3 |

## Causa raíz

- `engine/cli/tasks.js:134`, en `sidecar`: el `fetch` lanza `git maintenance run --auto --quiet --detach` (visto con
  `GIT_TRACE=1`) y vuelve sin esperarlo.
- `engine/cli/tasks.js:136`: el `worktree add` arranca con ese proceso todavía vivo.
- En embebido la instancia es el repositorio del producto, y la integración automática la trae antes de cada comando
  (`engine/cli/tasks-sync.js:216`). `ops review-take` y `ops worktree` montan su árbol ahí después: con `GIT_TRACE`, unos
  280 y 180 ms más tarde. En sidecar pasa lo mismo si el repositorio del servicio es el propio ops: el árbol de tareas
  comparte su `.git` (`engine/cli/tasks-sync.js:213`), y fueron 96 ms.
- En git 2.56.1, `builtin/worktree.c` crea la carpeta y después escribe `locked`, que es lo que la protege. En el medio,
  `should_prune_worktree` (`worktree.c`) la da por sobrante, porque le falta `gitdir`, sin mirar el plazo de tres meses.
- Las notas de git 2.54.0 dicen que `git maintenance` pasa a usar la estrategia `geometric` por defecto, y ésa incluye
  `worktree-prune`.

**Hipótesis:** que en el CI haya sido exactamente este cruce. El mensaje y la versión de git coinciden, pero esa corrida no
dejó traza de los procesos.

## Fix propuesto

1. Que ese `fetch` no lance el mantenimiento: `git -c maintenance.auto=false fetch …`. Comprobado con git 2.56.1: con la opción
   no lo lanza, y a secas sí.
2. Lo mismo en `ops review-take`, que también trae la rama (`tasks-sync.js` → `fetch`) y monta un árbol después
   (`review-take.js:122`), y en la integración automática cuando la pide un comando que monta, que cubre a `ops worktree`.
3. Pruebas que miren que el mantenimiento no queda corriendo, y no que esperen el cruce.

## Tradeoffs

- Ese `fetch` deja de disparar la limpieza automática. La siguen disparando los demás comandos de git en el mismo repositorio.
- No cubre un mantenimiento que haya lanzado otro comando justo antes, de la persona o de otra sesión. Todo lo que
  corre `git worktree add` queda expuesto a eso, también las líneas de trabajo. Reintentar una vez los cubriría a todos, y
  se decide al construir.

## Contexto de descubrimiento

El CI del caso 778, que no toca nada de esto: una sola prueba en rojo, y el resto de la suite en verde con el mismo commit.

## Relacionados

- 073: el mismo mantenimiento por detrás, que ahí escribía en un banco mientras se lo borraba.
- 775: otra prueba que fallaba según cómo cayeran dos procesos.

## Cierre

**`ops tasks init`, `ops review-take` y `ops worktree` ya no dejan a git podando mientras crean su worktree: el `fetch` o el
`commit` que hacen antes, en ese mismo repositorio, va con `maintenance.auto=false`.**

**Medido el 2026-12-29** con `ops tasks init` real, git 2.56.1 y Node 26, en un contenedor de `node:22-alpine` con el Node
de Alpine. `git worktree add` va frenado como en «Reproducción», y el mantenimiento corre dentro de la ventana sólo si el
`fetch` del motor lo lanzó:

| Motor | Resultado, tres veces |
|---|---|
| el de `main` | «could not open '.git/worktrees/acme-ops-tasks/locked'», exit 1, las tres |
| el de esta rama | «✓ árbol de tareas montado», exit 0, las tres |

**El fix, parte por parte:**
- Punto 1: hecho, en `tasks.js` → `sidecar`, con la opción en `QUIET`.
- Punto 2: hecho. `ops review-take` y `ops worktree` le pasan la opción a la integración automática, y el primero también al
  `fetch` de la rama.
- Punto 3: hecho. Las pruebas miran con `GIT_TRACE` que el proceso no se lance.

**Los tradeoffs, uno por uno:**
- La limpieza automática la siguen disparando los comandos que no montan nada: `ops context`, `claim`, `done` y `tasks sync`
  integran como antes.
- Reintentar `git worktree add`: se decidió que no. Lo que queda es el mantenimiento que lance otro comando justo antes —un
  `ops claim` seguido de `ops worktree`, por ejemplo—. No se vio nunca, no pierde nada, y volver a correr el comando lo
  resuelve.

**La prioridad quedó en baja:** ninguna instancia lo sufrió y el CI no volvió a fallar por esto.

**Lo que el enunciado no preveía:**
- La integración automática lanzaba el mantenimiento antes de que `ops review-take` y `ops worktree` montaran su árbol: en
  embebido con el árbol de tareas montado, y en sidecar si la tarea es del propio repositorio de ops.
  Los dos los encontró la revisión.
- Cuando dos máquinas crean el árbol a la vez, la que pierde acaba de hacer un `commit` y vuelve a montar: ese `commit` también
  lo lanzaba.

**Que no quede otro camino** se buscó corriendo 23 archivos de pruebas con cada `git` del motor trazado, y contando cuándo un
mismo proceso lanza mantenimiento y después crea un worktree en ese repositorio: 139 veces en `main`, 0 en esta rama.

**Sin probar:** el cruce en `ops review-take` y `ops worktree` con git 2.54 o más nuevo; ahí se probó que
el proceso no se lanza. Tampoco macOS.

### Lista de cierre

1. hecho: la salida de «Síntoma», y las pruebas nuevas en rojo antes de cada arreglo.
2. hecho: rama `fix/779-worktree-add-race`.
3. hecho: tres pruebas nuevas, en `tasks-init.test.js` y `review-take.test.js`, y una aserción en la de dos máquinas que crean el
   árbol a la vez; en rojo y después en verde.
4. hecho: ocho mutaciones, cada una en su copia, las ocho en rojo y el control en verde: sin la opción en cada uno de los cinco
   lugares que la pasan, sin ella en cada `fetch` de la integración, y `gc.auto=0` en su lugar.
5. hecho: quita un proceso; las pruebas son de ausencia y se vieron en rojo, y el antes y el después están arriba.
6. hecho: la tabla de arriba, con git real y sin dobles del motor.
7. no aplica: no depende de un modelo ni de un runner.
8. hecho: corrió `ops tasks init` en sidecar con la rama ya en el remoto. `ops review-take` y `ops worktree`, en
   los dos modos, sólo en sus pruebas. `init` en embebido clona, sin worktree.
9. hecho: dos máquinas de una misma instancia, que es donde pasa.
10. hecho: `fetch` de `tasks-sync.js` cambió de firma, y sus tres llamadas se corrigieron. `integrate`, `freshen` y `current`
   ganaron una opción con default.
11. hecho: tres pasadas de un subagente. Las dos primeras encontraron los caminos de «Lo que el enunciado no preveía»; la
   tercera, sobre el código final, ningún otro, y rehízo las mutaciones y la tabla. Después sólo cambió la forma: dos opciones
   juntas en un objeto y un comentario.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git: 3.051 pruebas en verde.
14. hecho: fix y tradeoffs, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en los dos lugares, y su entrada en el CHANGELOG de 0.128.1.
