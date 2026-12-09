---
caso: 697
titulo: un comentario dentro de bash -c se lee como parte del push
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 697 — Un comentario dentro de `bash -c` se lee como parte del push

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: `bash -c 'git push origin feat/x # main'` frena por `main`,
que el shell de adentro descarta como comentario. Frena de más, del lado seguro.

## Resumen

`withoutComment` (`engine/hooks/push.js:99`) no corta el comentario de un `git push` escrito dentro de una cadena. El
caso 691 lo dejó así porque el push de verdad puede estar detrás del `#`: en `x='git push origin feat/x #' git push
origin main`, el `git push` de adentro de la cadena y el de afuera salen de un solo match, y cortar en el `#` escondía
`main`. Pero el shell de adentro sí corta el comentario, así que `bash -c '… # main'` y `eval "… # main"` publican sólo
`feat/x` y el guard frena por `main`.

## Reproducción

`run.js pre-shell`, banco `sidecar` con `allowPush`, desde `app` en `feat/x`, motor `eb5582f5`:

    exit 2 :: bash -c 'git push origin feat/x # main' :: BLOQUEADO: 'git push' publica cambios en main, la rama viva…
    exit 2 :: eval "git push origin feat/x # main" :: BLOQUEADO: 'git push' publica cambios en main, la rama viva…
    exit 2 :: x='git push origin feat/x #' git push origin main :: BLOQUEADO: … main, la rama viva…
    exit 0 :: bash -c 'git push origin "feat/x # main"'

## Causa raíz

`engine/hooks/push.js:99-104`: `withoutComment` devuelve los argumentos enteros si el `git push` está entre comillas, y
`publish` (`push.js:308`) busca los pushes sobre el texto crudo, donde el de adentro de la cadena se come al de afuera.

## Fix propuesto

Buscar los pushes de afuera de las comillas sobre el comando con lo entrecomillado tapado, que no los mezcla con los de
adentro. Con eso, al de adentro se le puede cortar el comentario que cae dentro de su propia cadena, con la misma
condición de hoy: que entre el `git push` y el `#` no haya comillas, `$`, backticks ni barras.

## Tradeoffs

- **El push de afuera tiene que seguir saliendo.** `x='git push origin feat/x #' git push origin main` frena por `main`
  igual que hoy; es la prueba del 691.
- **Un `#` fuera de la cadena** (`bash -c 'git push origin feat/x' # main`) sigue frenando de más: hay una comilla
  entre el push y el `#`, y esa condición no se afloja.
- **Cambia qué se lee de cada push**, así que se compara con el motor anterior sobre los pushes reales.

## Contexto de descubrimiento

La tercera revisión del caso 691 lo anotó; quedó en su cierre como freno de más.

## Relacionados

687 (el comentario de un push), 691 (el push armado detrás de una cadena).

## Cierre

- **Los pushes de afuera, sobre el comando con lo entrecomillado tapado:** se hizo, en `pushesOf`, compartido con el 696.
- **Cortar el comentario del push de adentro, con la condición de hoy:** se hizo distinto: además, no se corta si
  después del `#` hay un `$` o un backtick.
- **Tradeoff, el push de afuera sigue saliendo:** se hizo, y está en la prueba.
- **Tradeoff, un `#` fuera de la cadena sigue frenando de más:** sigue así, y la prueba lo fija.
- **Tradeoff, comparar con los pushes reales:** se hizo, abajo.

Lo que el enunciado no preveía: el shell de afuera puede meter un salto de línea después del `#` —`bash -c "git push
origin feat/x # "$'\n'"git push origin main"`—, y detrás otro push que el de adentro se comía. Lo encontró la primera
revisión: con el corte, `main` pasaba. Por eso un `$` o un backtick después del `#` deja la cadena entera.

Probado:

- **Por la entrada real del hook** (`run.js pre-shell`, banco `sidecar` con `allowPush`, desde `app` en `feat/x`), motor
  `eb5582f5` contra final, sobre treinta y un comandos: `bash -c 'git push origin feat/x # main'` y `eval "… # main"` frenaban y ahora pasan;
  `x='git push origin feat/x #' git push origin main`, `bash -c '…#' && git push origin main` y el salto de línea de
  arriba frenan en los dos; `bash -c 'git push origin "feat/x # main"'` pasa en los dos.
- **Contra los pushes reales** de las sesiones de esta máquina (880 comandos, en proceso, con `allowPush` y sin él):
  ninguno cambia de veredicto.
- **Rojo y mutaciones:** las pruebas de `push-reading.test.js` que tocan los casos 692 y 696 a 699 fallan con el motor
  anterior (cinco de nueve) y pasan con el nuevo. Sobre el código final, en una copia verde, 27 mutaciones de lo que los
  casos cuidan las ponen rojas.
- **`npm run ci`**, con todo stageado y sin configuración global de git: exit 0, 2777 pruebas.

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `eb5582f5` sobre el banco `sidecar`.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: `el comentario de un push dentro de una cadena se corta como lo corta su shell`, roja con el motor anterior.
4. hecho: las mutaciones del corte, del `$` después del `#` y de la búsqueda de los pushes de afuera sobre el texto
   tapado, rojas en una copia verde.
5. hecho: cambia qué se lee de cada push: los 880 pushes reales con los dos motores, lado a lado.
6. hecho: `run.js pre-shell` sobre el banco `sidecar`.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `withoutComment` lo llama sólo `publish`; `pushesOf` lo usan `publish` y `forces`.
11. hecho: cinco pasadas independientes, cada una sobre lo que cambió la anterior. Las tres primeras dejaron sus
    sondas en `rev/`, la cuarta en `rv696/` y la quinta en `rv/`, todas en el scratchpad de la sesión; la quinta, sobre el
    código final, sin nada que impida entregar. La primera encontró el salto de línea, que se arregló; la segunda probó inyectarlo sin `$` ni backtick y frena.
12. hecho: los comentarios de `pushesOf` y `withoutComment`, que la primera revisión marcó por afirmar de más.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre el fix y los tradeoffs.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
