---
caso: 752
titulo: un retrabajo cortado antes del commit no se retoma
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.127.0
---

# 752 — Un retrabajo cortado antes del commit no se retoma

**🟢 resuelto en 0.127.0** · detectado en 0.127.0 · prioridad **media**: al retomar una construcción sin pasos
pendientes, Verify y QA saben que lo sin commitear es de la tarea y juzgan el árbol; el retrabajo cortado antes del
commit se commitea y pasa a revisión.

## Resumen

Quien revisa devuelve la tarea y `handBack` agrega al plan el paso «Corregir los hallazgos de ## Bloqueos». Quien
construye corrige, tilda el paso y, antes de que llegue Commit, la corrida se corta. Al retomar, el WIP no tiene pasos
pendientes, así que `autobuild` se saltea Build (`reusedBuild`) y va directo a Verify. Verify ve `HEAD` roto y el arreglo
sin commitear, y para con `verify-failed`. La tarea queda en Build, con el arreglo hecho y nadie que lo commitee: la
destraba una persona.

`ops work` hace su parte. Cierra la corrida cortada, despierta a quien construye por `returned` (caso 744), anota
`blocked` y sale con 1. Lo que no se retoma es la corrida del runner.

## Reproducción

Con el banco del 744: una instancia sidecar con `ops work`, quien construye y quien revisa en la misma máquina, y el
lanzador real de Claude Code 2.1.348.

1. Construir una tarea con quien revisa apartado y plantar un defecto que una prueba ve, en un commit propio encima del de
   la tarea.
2. `ops work`. La revisión devuelve (`returned` en `planning/.run-log`) y quien construye arranca el retrabajo.
3. Un minuto después de que arranca, matar el grupo entero del worker (`kill -TERM -<pgid>`, después `-KILL`).
4. `ops work` otra vez, con `wakeOn: ["returned"]` o sin `wakeOn`.

## Síntoma

Pasó dos veces, la segunda con el defecto commiteado con la misma identidad que usa quien construye, para que un autor
ajeno no explicara la parada. Lo que quedó después del corte:

```
$ git -C app status --short
 M src/math.js
$ grep -n "Corregir" ops/planning/wip/work-maq-banco-744.md
4. [x] Corregir los hallazgos de ## Bloqueos
```

El encendido siguiente lanzó la sesión, y el workflow corrió `contract-digest`, `planning-context`, `verify` y
`planning-block`, sin Build. Verify devolvió:

```
"passed": false … "En el árbol de trabajo hay un cambio sin commitear en src/math.js que lo revierte a `a - b`, y con
ese cambio salen 10/10 (exit 0). Ese arreglo no está en ningún commit, así que el hash que quedaría como evidencia de
la tarea entrega un sub roto. Hasta que el arreglo se commitee, quien construye debe tratarlo como un defecto"
```

Y el runner terminó preguntando: «No sé de quién es el arreglo: `git status` no lo dice. ¿Lo commiteo y relanzo?».

## Causa raíz

- `automatization/workflows/autobuild.js` → `resumed`: un WIP con `pending === 0` y `complete > 0` se toma como
  construido. Para el retrabajo eso es cierto (el paso de los hallazgos está tildado y el arreglo está en disco), pero
  el commit todavía no se hizo.
- `reusedBuild` dice que «lo que sigue revisa lo que ya estaba en disco», y el prompt de Verify (`VERIFY_ASK`) no dice si
  se juzga el árbol o `HEAD`. Verify leyó el paso que pedía «un commit nuevo», vio el arreglo sin commitear y lo trató
  como un defecto. **Hipótesis**: sin Build en la misma corrida, nada le dice que el arreglo es de esta tarea. En la
  devolución sin corte del 744, con Build en la misma corrida, Verify aceptó el arreglo sin commitear y Commit lo
  commiteó.

## Fix propuesto

Que la corrida que retoma sepa que el árbol trae trabajo de la tarea sin commitear. Dos formas:

- Que Build tilde el paso de los hallazgos sólo después del commit, o que Commit lo tilde. Así un corte entre el arreglo
  y el commit deja el paso pendiente, y la corrida siguiente vuelve a pasar por Build, que encuentra el arreglo en disco.
- O que, al retomar con el árbol sucio en el servicio de la tarea, Verify reciba que ese diff es de esta tarea y se juzga
  el árbol, como en la vuelta sin corte.

La primera no le pide nada a un modelo.

## Tradeoffs

Tildar después del commit cambia qué significa un paso tildado en el WIP: hoy significa «hecho en disco». Lo leen el
resumen de `ops context` (`complete`, `pending`) y `mark` de `ops work`, que mide el avance con esos números.

## Contexto de descubrimiento

Lo encontraron las pruebas reales que faltaban del 744 (2026-12-16). Al primer corte el defecto plantado tenía otro
autor, y la parada podía venir de ahí; el segundo lo descartó.

## Relacionados

- **744**: `ops work`, que acá hizo su parte.
- **753**: la misma tarea, después de que la persona commiteó el arreglo.
- **154**: el `resumed` que se saltea Build sobre lo que ya está en disco.

## Cierre

En `0074944c` y `e4961722`, con la segunda forma del «Fix propuesto»: al retomar una construcción sin pasos
pendientes, `RESUMED_TREE` les dice a Verify y a QA que lo que está sin commitear en el repositorio de la tarea es su
trabajo, que lo commitea la fase Commit que sigue, y que juzgan el árbol con los commits de la tarea y no sólo el
último. No va a quien revisa, que juzga commits, ni con `commitPerTask` apagado: ahí no hay commit de la tarea que
juzgar, y la frase sería falsa, porque Commit no commitea. `e4961722` sacó «se cortó antes del commit»: el aviso llega a todo retomo sin pasos pendientes, también
cuando el trabajo ya está commiteado, como en el 753 o en un corte entre Commit y Done, y ahí esa frase era falsa (lo
marcó la quinta revisión).

**La primera forma quedó descartada**, aunque «no le pide nada a un modelo»: tildar el paso de los hallazgos después
del commit cambia qué quiere decir un paso tildado, y lo leen `ops context` (`complete`, `pending`) y `mark` de `ops
work`, que mide el avance con esos números. Es lo que anotaba «Tradeoffs».

**La prueba real**, en `/var/tmp/cauce-bench-752`, con Claude Code 2.1.351 y `ops work`. Su consumo está en el cierre
del 755, que comparte el banco, salvo el hito `cinco`, que va abajo.

- **Hito `dos`**, con el motor de `0074944c` salvo la condición de `commitPerTask`:
  1. Con quien revisa apartado, quien construye hizo `op-sub` (`af0c3a2`). Encima planté `086a6d1`, con la misma
     identidad y el pie `Task: op-sub`, que cambia `a - b` por `a + b`: 3 pruebas en verde y 1 en rojo.
  2. Con quien construye apartado, la revisión devolvió la tarea, con «Devuelta sobre: af0c3a2; 086a6d1 (no es un
     hallazgo…)» y el paso «Corregir los hallazgos de ## Bloqueos» sin tildar.
  3. **El estado del corte lo armé a mano**, el mismo que muestra el Síntoma: el arreglo en el árbol sin commitear (`git
     status`: ` M src/math.js`) y el paso tildado.
  4. Con las dos funciones, `ops work`. La sesión de quien construye corrió `contract-digest`, `planning-context`,
     `verify`, `commit`, `handoff`, otro `planning-context` y `planning-block`, sin Build. Verify recibió el aviso,
     contestó `passed: true` con `npm test` en el árbol (4 en verde) y usó `HEAD` como línea base en rojo («actual 8 y
     esperado 2»). Commit hizo `cc8af9a` y dejó el WIP en Review, y la revisión cerró `op-sub` con los tres commits.
- **Hito `cinco`, el control: el mismo estado, retomado con el motor de antes y con el de después.** Pedido por el
  contraste del cierre, porque el antes del hito `dos` venía de otro banco.
  1. `op-sq` (`e46ab07`), el defecto plantado `f3c40c5` (`a * a` por `a + a`), y la devolución con «Devuelta sobre:
     e46ab07; f3c40c5». El estado del corte, armado a mano, quedó guardado: el WIP y `src/math.js`.
  2. **Antes**: con el enlace del motor apuntando a `git archive 79364f57` y su workflow instalado (sin
     `RESUMED_TREE`), `ops work` paró en `verify-failed`: «El verde del árbol de trabajo (exit 0) sale de una
     modificación sin commitear de src/math.js… Esa modificación no es evidencia de la entrega: no está en ningún
     commit». 993.801 tokens.
  3. **Después**: restauré el mismo WIP, comprobé con `cmp` que `src/math.js` era el mismo, y volví al motor final, ya
     con `e4961722`. Verify recibió el aviso y contestó `passed: true` (8 en verde). Commit hizo `be75f23`, y la
     revisión cerró `op-sq` con los tres commits. 1.532.650 y 3.596.989 tokens.

**Las pruebas:** `test/workflows/autobuild-roles.test.js`, «al retomar una construcción sin pasos pendientes, Verify y
QA juzgan el árbol». El aviso llega a Verify al retomar con `--role build` y sin rol, y a QA. No llega a una
construcción nueva, ni a quien revisa, ni con `commitPerTask` apagado; en ese último caso la prueba comprueba además
que Verify corrió.

**Mutaciones**, en copias de `ops copy` o en el árbol con respaldo y `diff`. Todas en rojo, y el contraste las repitió:

- sin el aviso en Verify;
- sin el aviso en QA;
- el aviso también para quien revisa;
- sin la condición de `commitPerTask`.

**Sin probar:** tres cosas, que cuida la prueba.

- El corte mismo, matando el grupo del worker. El estado lo armé a mano, porque el caso ya había mostrado dos veces qué
  deja ese corte, y lo que se arregla es lo que pasa después.
- El aviso en QA en real: el carril de las tareas del banco es `lite`, y con `--role build` QA no corre.
- El retomo sin rol en real: `ops work` siempre lanza con rol.

### Lista de cierre

1. hecho: el defecto se vio dos veces en el banco del 744, que es el Síntoma, y otra vez en el control del hito
   `cinco`, con el motor de `79364f57`. La prueba se vio en rojo con ese motor, sin el aviso.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: rojo antes y verde después.
4. hecho: las cuatro mutaciones de arriba, en rojo.
5. hecho: el aviso se agrega «para que» Verify deje de tratar el arreglo como ajeno, así que es una quita, y se prueba
   con la salida de antes y la de después sobre el mismo caso: el control del hito `cinco`, mismo estado, `verify-failed`
   con el motor de antes y `passed` con el de después. La ausencia del aviso donde no corresponde la cuidan las
   aserciones `doesNotMatch` de la prueba.
6. hecho: cuatro corridas del hito `dos` y seis del `cinco` (una, interrumpida por el límite de uso antes de
   construir), sin dobles.
7. hecho: Claude Code 2.1.351 con `autobuild` en sus dos roles, lanzado por `ops work`. QA y el retomo sin rol no
   corrieron en real (en «Sin probar»).
8. hecho: el después del control corrió con el motor de `e4961722`, el último cambio de este caso.
9. no aplica: el cambio es el texto de un pedido; no coordina runners, raíces ni ramas.
10. hecho: dependían de lo cambiado:
    - `VERIFY_ASK` y el pedido de QA, que llevan el aviso, y `reusedBuild`, que no cambió;
    - la invariante vieja, que Verify desconfiara de lo sin commitear al retomar. Ahora el aviso dice que es de la
      tarea en todo retomo sin pasos pendientes con `commitPerTask` prendido: el del 154 (corte después de Build y antes
      de Commit), el del retrabajo y el del 753. Es una premisa, y nada la comprueba: con commit por tarea lo de las
      tareas anteriores ya está commiteado, pero una edición a mano de una persona en el mismo árbol el aviso la
      presenta como trabajo de la tarea. Lo anoto y no abro caso: antes de este cambio, al retomar, Verify tampoco la
      separaba, y la revisión juzga lo commiteado.
11. hecho: cinco revisiones independientes, ninguna con nada que impida entregar. La primera marcó la frase falsa con
    `commitPerTask` apagado; la quinta, que revisó esa condición, marcó la frase «antes del commit», corregida en
    `e4961722`.
12. hecho: el comentario de `RESUMED_TREE` dice por qué existe y por qué no va a quien revisa ni sin commit por tarea
    («no hay commit que juzgar», la misma razón de arriba); el de la prueba dice qué caminos cubre, salvo el de
    `commitPerTask` apagado, que la prueba cubre sin nombrarlo.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 CAUCE_SKIP_READ_TRACE=1 npm run ci` con todo stageado,
    después del último commit de código (`81d26485`): 2946 en verde y cobertura en su piso.
14. hecho: Resumen, Reproducción, Síntoma y Contexto de descubrimiento siguen valiendo. La hipótesis de la Causa la
    sostiene el control, con una corrida de cada lado: sin el aviso, Verify trató el arreglo como ajeno; con el aviso,
    lo aceptó. Del «Fix propuesto» se hizo la segunda forma. Relacionados: el 744; el 753, arreglado en `9d7f329c` y
    cerrado en esta misma tanda; el 154.
15. hecho: nombra lo corrido con su consumo y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`, y la entrada en «Corregido» del CHANGELOG de 0.127.0.
