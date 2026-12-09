---
caso: 690
titulo: una bandera con valor que push no conoce corre el remoto
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 690 — Una bandera con valor que push no conoce corre el remoto

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: en sidecar, con `allowPush`, `git push
--recurse-submodules check origin tasks` y `git push -uo ci origin tasks` publican a mano la rama del árbol de tareas.
`git push -u origin tasks` frena.

## Resumen

`destinationsOf` (`engine/hooks/push.js`) salta el valor de una bandera sólo si la bandera está en `VALUED`, y sólo si
viene sola. Dos formas se le escapan:

- **`--recurse-submodules`** lleva su valor en la palabra siguiente y no está en `VALUED`: `check` se lee como el
  remoto, y `tasks` como una rama de `check`.
- **Banderas cortas juntas**: `-uo` es `-u -o`, y la `o` toma la palabra siguiente. Se salta como una sola bandera sin
  valor, y `ci` sale como el remoto.

Con el remoto equivocado, `tree-publish` no reconoce el árbol y deja pasar el push. Lo encontró la revisión del caso
689, y es otra causa: ahí el argv se volvía a partir; acá se lee entero y bien partido.

## Reproducción

`run.js pre-shell` sobre la instancia sidecar de `test/support/tree-bench`, con `runner.allowPush: true` y
`pushToLiveBranches: ['tasks', 'main']`, dentro del mismo proceso que la arma (el banco se borra al salir):

    motor 1afce95e y motor con el 689:
    exit 0 :: git push --recurse-submodules check origin tasks
    exit 0 :: git push -uo ci origin tasks
    exit 2 :: git push -u origin tasks :: BLOQUEADO: 'git push' publica la rama tasks del árbol de tareas…

La revisión lo confirmó con git 2.53.0 real: las dos formas publican `tasks`.

## Fix propuesto

- Agregar `--recurse-submodules` a `VALUED` (su forma con `=` ya viaja en la misma palabra).
- Partir las banderas cortas juntas: si una letra de `-xyz` toma valor (`-o`), lo que sigue en la palabra es el valor,
  y si no queda nada, el valor es la palabra siguiente.
- Antes, contrastar `VALUED` contra `git push -h` de la versión de git de la máquina, para no agregar de a una.

## Tradeoffs

- **También lo usa `publish`**: con la orden de otra rama, `-uo ci origin main` ofrece `push ci origin` y `push ci main`
  y frena, que es la dirección segura. Arreglarlo cambia esos ítems por `push origin main`.
- **Las letras cortas con valor** se leen de una lista, y la lista se queda corta igual que `VALUED`: la prueba tendría
  que contrastarla contra `git push -h`.
