---
caso: 687
titulo: un comentario al final de un push se lee como otra rama
estado: resuelto
prioridad: baja
version-detectada: 0.125.0
resuelto-en: 0.125.0
---

# 687 — Un comentario al final de un push se lee como otra rama

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: un `git push origin feat/x # ok` frena
pidiendo aprobar tres ramas —`feat/x`, `#` y `ok`—, y pegar la de verdad no alcanza. El shell no le pasa a git nada
de lo que sigue a un `#` suelto, así que el push publica una sola rama.

## Resumen

`destinationsOf` (`engine/hooks/push.js`) parte en palabras todo lo que va entre `git push` y el fin del comando, y
cada palabra posicional después del remoto es un refspec. Un comentario de shell no se distinguía: `#` y cada palabra
del comentario salían como ramas, cada una con su línea de aprobación.

## Reproducción

Con el hook por su entrada real, sobre el banco `sidecar`, en la rama `feat/x` del producto:

1. `git push origin feat/x # ok` por `run.js pre-shell` → sale 2 y ofrece tres líneas:
   `push origin feat/x @ <app>`, `push origin # @ <app>` y `push origin ok @ <app>`.
2. Pegada sólo la primera en `.ops-approval`, la misma llamada vuelve a salir 2, pidiendo las otras dos.
3. Sin el comentario, el bloqueo ofrece una sola línea.

Salió al cerrar el caso 676, donde quedó anotado.

## Fix propuesto

Que la lectura de los refspecs no lea lo que sigue a un comentario, como el shell. Acotado a `push.js`: el léxico
general de comandos no se toca sin un freno real que lo pida.

## Tradeoffs

- **Un `#` pegado a una palabra no abre comentario** (`feat/x#1`), igual que en el shell.
- **El corte es conservador.** Sólo corta si antes del `#` no hay comillas, `$`, backticks ni barras invertidas. Si
  los hay, lee el comando entero como antes: el comentario sale como ramas y el push frena, aunque el shell no lo
  pasaría a git. Lo que se pierde es comodidad en un comando raro; lo que se evita es esconder la rama que se publica.

## Cierre

- **No leer el comentario:** se hizo, y en la tercera forma. Las dos primeras leían el comando como el shell y las
  dos dejaban publicar `main` con la orden de otra rama, cosa que el motor anterior frenaba:
  - cortar en la palabra que empieza con `#`: `push.js` parte por espacios, así que `-o "ci.skip #now" origin main`
    abría una palabra `#now"` y la lectura cortaba antes del remoto (primera revisión);
  - cortar donde la expresión `QUOTED` de `quoting.js` ve un comentario: no modela `$'it\'s #x'` ni `${v/ #/y}`, y
    bash lee las dos como un solo argumento (segunda revisión).

  La forma final no lee como el shell: corta en el primer `#` precedido de un espacio o un tab sólo si entre `git push`
  y el `#` no hay comillas, `$`, backticks ni barras. Era la misma espiral del 676, y salió igual: achicando lo que se interpreta. Y corta en
  `publish`, sobre el texto crudo, no en `destinationsOf`: la tercera revisión mostró que `tree-publish.js` también la
  llama, con el argv ya leído y unido, sin comillas, y ahí `git push -o '#ci' origin tasks` pasaba con `allowPush`.
  También pasó de `\s` a `[ \t]`: un espacio duro o un `\r` no separan palabras en bash.
- **No tocar el léxico general:** se cumplió; el cambio queda en `push.js` y `quoting.js` vuelve a estar como antes.
- **Tradeoffs:** los dos se aceptan como están escritos.

Lo que el enunciado no preveía:

- **Un valor entre comillas con espacios se lee partido.** `-o "ci.skip #now"` se parte en `"ci.skip` y `#now"`, y el
  bloqueo ofrece `push #now origin` y `push #now main`. Ya pasaba antes de este caso, frena, que es la dirección
  segura, y no lo destraba la orden de otra rama: la prueba lo asercia. Leerlo bien es partir el comando como el
  shell, que es el léxico general que no se toca sin un freno real; queda anotado.
- **`tree-publish` deja pasar un valor con espacio**, `git push -o 'a b' origin tasks`, con el motor anterior y con
  éste: al unir el argv, `b` se lee como el remoto. Es anterior a este caso y sale como el caso 689.
- **Con `shopt -s extglob`**, `feat@(x #|y) main` es una sola palabra y el corte esconde `main`. Es un comando armado:
  las instantáneas de shell de esta máquina tienen `extglob` apagado, y ahí es un error de sintaxis. Queda anotado.
- **Una comilla abierta antes de `git push`** no la ve la guarda, que mira desde `git push`:
  `x='git push origin feat/x #' git push origin main` frenaba con el motor anterior y pasa con éste, y bash publica
  `main`. Es un comando armado, que nadie escribe trabajando; se anota y no se arregla, por el corte del punto 11.
- **Otros guards que leen un comando entero**, como `destructive`, lo ofrecen como una sola línea con el comentario
  adentro, y desde el caso 676 esa línea destraba; no reparten el comentario en ítems.

Probado:

- **Por la entrada real del hook** sobre el banco `sidecar`: con el motor anterior, tres líneas ofrecidas y la primera
  sola no destraba (exit 2); con el final, una sola línea, y pegarla destraba (exit 0). `git push -o $'it\'s #x' origin
  main` y `git push -o a\ #b origin main` frenan (exit 2) nombrando `main`.
- **`tree-publish`**, con `allowPush` y `tasks` declarada viva: `-o '#ci' origin tasks`, `origin '#x' tasks` y
  `origin "#x" tasks` frenan con el motor anterior y con el final.
- **Contra bash:** `printf "[%s]"` con `-o a\ #b origin main` da `[-o][a #b][origin][main]`, y con
  `` -o `echo a #b` origin main `` da `[-o][a][origin][main]`: las dos publican `main`, y la prueba las cubre.
- **Rojo y mutaciones:** la prueba nueva de `push.test.js` se vio en rojo con el motor anterior. En una copia verde,
  ocho mutaciones ponen roja una prueba: quitar el corte, quitar la guarda, sacar de la guarda las comillas, el `$`, la
  barra o el backtick, volver a `\s` (espacio duro) y cortar dentro de `destinationsOf` (la de `tree-publish.test.js`).
  La barra y el backtick sobrevivieron la primera vez, y la prueba sumó `a\ #b` y `` `echo a #b` ``.
- **`npm run ci`**, con todo stageado y sin configuración global de git: exit 0.

**Sin probar:** nada.

### Lista de cierre

1. hecho: línea de base: la reproducción con el motor anterior, exit 2 con la primera línea pegada.
2. hecho: rama `fix/human-action-for-a-team`, la de la tanda.
3. hecho: la prueba nueva, roja con el motor anterior y verde con el nuevo.
4. hecho: ocho mutaciones en una copia verde, las ocho rojas; dos sobrevivieron primero y la prueba sumó sus formas.
5. hecho: quita leer el comentario como ramas; la prueba asercia que el push con comentario pasa con la orden de una
   sola rama, y el banco muestra las tres líneas de antes y la una de después.
6. hecho: hook por su entrada real sobre el banco, con los dos motores.
7. no aplica: no depende de un modelo ni de un sistema externo.
8. hecho: «Probado» dice qué corrió con cada motor.
9. no aplica: no coordina runners, raíces ni ramas; la prueba cubre las formas del comentario y de las comillas.
10. hecho: `destinationsOf` lo llaman `publish` y `tree-publish.js`; el corte va sólo en `publish`, y una prueba de
    `tree-publish` lo fija. `quoting.js` quedó como estaba.
11. hecho: cuatro pasadas independientes. La primera encontró el hueco de `-o "a #b"`, el largo de línea y puntos del
    cierre marcados antes de tiempo; la segunda, el de `$'…'` y `${…}`; la tercera, el llamador `tree-publish` y `\s`;
    la cuarta, sin nada que impida entregar, encontró la comilla abierta antes de `git push`, que se anota.
12. hecho: el comentario de `withoutComment` dice por qué el corte es conservador y por qué no va sobre un argv; el
    de `push.test.js` que repetía el del código se redujo al número del caso, el que queda dentro de la prueba dice
    qué cuidan las formas con comillas, y el de `tree-publish.test.js` dice qué tiene de distinto ese guard.
13. hecho: `npm run ci` exit 0 con todo stageado y `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1`.
14. hecho: este cierre recorre el fix, el léxico y los dos tradeoffs.
15. hecho: lo corrido y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, y la entrada en el CHANGELOG.
