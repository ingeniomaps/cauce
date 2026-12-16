---
caso: 753
titulo: un retrabajo ya commiteado termina en commit-failed
estado: abierto
prioridad: media
version-detectada: 0.127.0
---

# 753 — Un retrabajo ya commiteado termina en commit-failed

**🔴 abierto** · detectado en 0.127.0 · prioridad **media**: cuando el arreglo de una devolución ya está commiteado,
`/autobuild --role build` para con `commit-failed` en vez de pasar la tarea a revisión.

## Resumen

Una tarea devuelta y frenada (caso 752) la destraba una persona commiteando el arreglo. La corrida siguiente de quien
construye se saltea Build (el WIP no tiene pasos pendientes), Verify pasa, y Commit no tiene nada que commitear:
devuelve `committed: false` y la corrida para con `commit-failed`. El WIP queda en Build, y nadie que revise lo toma. La
única salida es que una persona pase el WIP a `phase: Review` a mano.

## Reproducción

Seguir el 752 y, cuando para, commitear el arreglo que quedó en el árbol (`git -C app commit`). Después `ops work`.

## Síntoma

Pasó dos veces, en las dos tareas del 752. Lo que devolvió Commit la segunda vez:

```
{"committed": false, … "reason": "No hice ningún commit porque no había nada que commitear. `git status` dice «nada
para hacer commit, el árbol de trabajo está limpio» … El trabajo de la tarea ya está commiteado en esta rama: 5b1d9fa
«feat(math): add sub with typeof argument guards», con el pie «Task: restar». Encima hay dos commits más sin pie Task"}
```

Y el runner: «Que un árbol limpio con el trabajo ya commiteado termine en `commit-failed` parece un defecto del motor».
`ops work` anotó `blocked` y salió con 1.

## Causa raíz

`automatization/workflows/autobuild.js` → `if (!commit.committed) return halt('commit-failed', commit.reason)`. Un
commit que no se hizo porque el trabajo ya estaba commiteado se trata igual que uno que falló. El rol de revisión ya
busca los commits de la tarea en vez de commitear (`handed`). El de construcción, al retomar, no lo hace.

## Fix propuesto

Al retomar, con el árbol limpio y la rama con commits de la tarea encima del último que se revisó, tratarlo como
construido y commiteado: pasar el WIP a Review, como en una entrega. Cómo se reconoce «de la tarea» es lo que hay que
decidir: el arreglo de una persona no trae el pie `Task:`.

## Tradeoffs

Un árbol limpio puede querer decir también que alguien descartó el trabajo. Mirar sólo si hay commits nuevos desde la
devolución lo distingue; mirar sólo el árbol, no.

## Contexto de descubrimiento

Las pruebas reales del 744 (2026-12-16), al destrabar a mano lo que había frenado el 752.

## Relacionados

- **752**: lo que deja la tarea en este estado.
- **744**: `ops work`.
