---
caso: 690
titulo: una bandera con valor que push no conoce corre el remoto
estado: resuelto
prioridad: media
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 690 — Una bandera con valor que push no conoce corre el remoto

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: en sidecar, con `allowPush`, `git push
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

## Cierre

- **`--recurse-submodules` en `VALUED`:** se hizo.
- **Partir las banderas cortas juntas:** se hizo más chico. `-o` es la única corta de `git push` que lleva valor, así
  que no hace falta partir la palabra: alcanza con saltar la siguiente cuando la **primera** `o` es la última letra
  (`-uo`, `-quo`). Si la `o` no es la última, su valor es el resto de la palabra y no hay nada que saltar. La primera
  versión miraba la última `o`, y `-ouo origin tasks` —valor `uo`, remoto `origin`— salteaba `origin` y dejaba pasar
  el push al árbol; se vio antes de las pruebas y la prueba lo fija.
- **Contrastar `VALUED` contra `git push -h`:** se hizo, con git 2.53.0. Las otras que toman valor ya estaban;
  `--force-with-lease` y `--signed` lo aceptan sólo con `=`, en la misma palabra. El comentario de `VALUED` lo dice.
- **Tradeoffs:** el primero se cumplió y una prueba de `push.test.js` lo fija. El segundo, a medias y a propósito: las
  cortas no necesitan lista, porque es una sola; las largas sí son una lista, `LONG`, y no hay prueba que la contraste
  con `git push -h`, porque la versión de git del CI no es la de esta máquina y la prueba fallaría por eso. El
  comentario dice de qué versión sale. Se contrastó a mano con la del CI: el runner `ubuntu-26.04` trae git 2.56.1, y
  su `git push -h`, impreso desde un workflow del sandbox (corrida 48353284967), tiene las mismas opciones que 2.53.0.

Lo que el enunciado no preveía:

- **Que `-ouo` lleve a la regla de la primera `o`**, arriba.
- **Los nombres largos abreviados** (lo encontró la revisión). git acepta cualquier prefijo que nombre una sola opción:
  `--recurse check`, `--push ci` y `--rep ci` saltan su valor, `--al` y `--mir` publican todas las ramas y `--del`
  borra. El guard buscaba los nombres exactos. Con el motor anterior `--al origin` y `--mir origin` pasaban por la
  entrada real con exit 0 y `allowPush`, publicando el árbol con todo lo demás. Ahora `longOption` resuelve el prefijo
  contra las opciones largas de `git push -h` antes de leer, y un prefijo ambiguo (`--re`) queda como está, porque git
  lo rechaza sin publicar. Las formas `no-` y la comprobación del nombre exacto se probaron y se quitaron: sus
  mutaciones sobrevivían porque no cambiaban ningún resultado.
- **Una opción abreviada después de `--`** se resuelve igual: `git push origin -- --rep tasks` frenaba con el motor
  anterior y pasa con éste, porque `--rep` pasa a `--repo` y salta `tasks`. Para que git publique hace falta una rama
  llamada `--rep`; sin ella aborta entero. Es un comando armado, y se anota por el corte del punto 11. La raíz es
  anterior: `destinationsOf` no deja de leer opciones después de `--`, y `origin -- --repo tasks` ya pasaba.
- **`-4d` no se marca como borrado**: la detección de `push.js` no admite dígitos en un grupo de cortas. Ya pasaba, y
  en el árbol frena igual por remoto y rama; queda anotado.

Probado:

- **Con git real** (2.53.0, un remoto local con `receive.advertisePushOptions` y `push -n --porcelain`): `-uo ci origin
  tasks`, `-ouo origin tasks` y `--recurse-submodules check origin tasks` empujan `tasks`; con `-ou ci origin tasks`
  el remoto es `ci` y `origin` falla como refspec.
- **Por la entrada real del hook** (`run.js pre-shell`, la instancia sidecar de `test/support/tree-bench` con
  `allowPush`, dentro del mismo proceso), motor `79331583` contra final: `--recurse-submodules check origin tasks` y
  `-uo ci origin tasks`, `--recurse check origin tasks`, `--push ci origin tasks`, `--al origin` y `--mir origin`
  pasaban con exit 0 y ahora frenan nombrando el árbol; `-ouo origin tasks` frena en los dos; `-ou ci origin tasks`,
  `--re ci origin tasks` y `origin main` pasan en los dos.
- **Con git real**, además: `--al` y `--mir` publican todas las ramas, `--del` borra, y `--re` da «opción ambigua».
- **Rojo y mutaciones:** las pruebas nuevas de `tree-publish.test.js` y `push.test.js` fallan con el motor anterior. En
  una copia verde, seis mutaciones las ponen rojas: sacar `--recurse-submodules`, no saltar en las cortas, mirar la
  última `o`, quitar el ancla final de la expresión, no resolver abreviaturas y tomar el primero de un prefijo
  ambiguo. Las pruebas nuevas de `push-live.test.js` (`--del main`) y de las abreviaturas también fallan con el motor
  anterior.
- **`npm run ci`**, con todo stageado y sin configuración global de git: exit 0.

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: `run.js` con el motor `79331583`, las dos formas con exit 0.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: las tres pruebas nuevas (`tree-publish`, `push` y `push-live`), rojas con el motor anterior y verdes con el
   nuevo.
4. hecho: seis mutaciones en una copia verde, las seis rojas; dos más sobrevivían porque lo mutado sobraba, y se quitó.
5. hecho: cambia qué palabra se lee como remoto; la salida de antes y la de después por `run.js`, lado a lado, sobre
   diez comandos.
6. hecho: `run.js pre-shell` sobre la instancia sidecar con los dos motores, y git real para la lectura de cada forma.
7. no aplica: no depende de un modelo ni de un sistema externo; git se corrió en local.
8. hecho: «Probado» dice qué corrió con cada motor, después del último cambio al código.
9. no aplica: no coordina runners, raíces ni ramas; las pruebas cubren los remotos `origin` y `ci`.
10. hecho: `destinationsOf` lo llaman `publish` y `tree-publish`, y cada uno tiene su prueba; `VALUED` no se exporta.
    `longOption` también cambia la detección de un borrado, y la prueba de `push-live.test.js` lo cubre.
11. hecho: dos pasadas independientes. La primera, sin nada que impida entregar, encontró las abreviaturas, que
    entraron acá; la segunda, sin nada que impida entregar, encontró la abreviatura después de `--`, que se anota. Y
    el contraste de esta lista.
12. hecho: tres comentarios en `push.js`: de dónde sale `VALUED`, por qué basta con la primera `o`, y de dónde sale
    `LONG` y qué pasa con un prefijo ambiguo; los de las pruebas nombran el caso.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre los tres puntos del fix y los dos tradeoffs.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
