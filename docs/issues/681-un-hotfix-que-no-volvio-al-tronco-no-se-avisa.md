---
caso: 681
titulo: un hotfix que no volvió al tronco no se avisa
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 681 — Un hotfix que no volvió al tronco no se avisa

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: el molde dice que un hotfix no termina hasta volver al
tronco y que una release no puede omitirlo, y nada lo comprueba. Lo que se pierde es un arreglo que ya está en
producción.

## Resumen

Un hotfix parte de lo desplegado, se integra en la rama de producción y tiene que volver a la de integración. Si no
vuelve, el tronco sigue construyendo sin el arreglo y la release siguiente lo deshace. `check` no mira las ramas
`hotfix/*` de ningún repositorio de la instancia.

## Reproducción

En el banco `sidecar`, con `runner.liveBranches: ["develop"]` en `ops.config.json` y, en `../app`, un `develop`
cortado de `master`, un `hotfix/pago-doble` con un commit, mergeado a `master` y no a `develop`:

    node engine/cli/ops.js check planning

## Síntoma

    ✓ planning válido: 0 épica(s), 1 tarea(s) en cola, 0 terminada(s)

`exit=0`, sin ninguna línea sobre el hotfix. Medido el 2026-12-07.

## Causa raíz

No hay código que lo cause: `grep -rni hotfix engine` no devuelve nada. Sólo prosa en el molde:
`template/planning/delivery/branches.md`, «Hotfix» («No termina hasta que ese retorno queda integrado»), y
`template/planning/delivery/release.md`, «Bugfix y hotfix» («El pipeline debe impedir una release que omita un hotfix
ya desplegado»).

## Fix propuesto

Un aviso de `check`, por cada repositorio de las raíces declaradas: cada rama `hotfix/*`, local o de un remoto, que
no esté en alguna de las ramas vivas que existen en ese repositorio. Las ramas vivas son las que ya decide
`liveBranches` de `engine/hooks/push.js` (caso 533): `main`, `master`, la rama por defecto de cada remoto y
`runner.liveBranches`. Una rama viva cuenta si la tiene su copia local o la de cualquier remoto, para que un `develop`
local atrasado no avise lo que el remoto ya tiene.

«Está» se mide por contenido y no sólo por historia, porque un hotfix vuelve de tres formas: un merge (la punta es
ancestro), un cherry-pick (`git cherry` lo da por equivalente, o con `-x` el tronco nombra el commit) y un squash (el
merge del hotfix sobre la rama no cambia su árbol, contado desde la etiqueta o desde donde se separan). Lo que el
hotfix trae se cuenta desde la etiqueta de la que se cortó, la más nueva de su historia sin contar la punta: el molde
lo corta de lo desplegado, que puede ser una rama `release/*` con su cambio de versión, y eso no vuelve nunca al
tronco. El aviso nombra el repositorio, la rama y a qué ramas vivas no llegó, y dice cómo traerla. Si el hotfix no
tiene etiqueta, o todas las ramas que lo esperan la tienen, con un `git merge`. Si a alguna le falta, con
`git cherry-pick -x --no-merges <etiqueta>..<rama> ^HEAD` en cada una: un merge traería también la versión de la
release, `--no-merges` deja los commits sin sus merges —también los que entraron por un PR al hotfix— y `^HEAD`
saca lo que la rama ya tiene, como lo que el hotfix trajo al ponerse al día con ella. Entre una copia local y una
remota, el consejo nombra la que contiene a la otra. Si divergieron nombra la primera, y el consejo de pick no
converge: ahí se trae a mano.

## Tradeoffs

- **Avisa también el hotfix en curso**, que todavía no se mergeó en ningún lado. Es cierto —no volvió— y dura lo que
  dura el hotfix.
- **Falso aviso**: un hotfix que volvió por squash, o por un pick sin `-x` con el conflicto resuelto a mano, y cuyas
  líneas el tronco cambió después; uno con su propio commit de versión que volvió sin él; y uno que mergeó un commit de
  su rama de release que no va al tronco. El merge choca y no hay forma barata de distinguirlo de uno que no volvió. La
  salida es borrar la rama, que ya cumplió.
- **Una rama viva que no debe llevar el hotfix** —una de producción vieja que ya no se despliega— avisa siempre. La
  salida es sacarla de `runner.liveBranches`; `main`, `master` y la rama por defecto del remoto son vivas siempre, y
  ahí la salida es borrar el hotfix.
- **El consejo de pick hacia una rama viva trae también lo que el hotfix mergeó de otra**: `^HEAD` saca sólo lo que la
  rama donde se corre ya tiene. Si eso no va ahí, choca a la vista y se saltea con `git cherry-pick --skip`. En zsh con
  `EXTENDED_GLOB` el `^` se lee como glob y el pick no corre; ahí va entre comillas.
- **El punto de corte es una etiqueta.** Sin ninguna en la historia del hotfix se cuenta desde donde se separa de la
  rama viva, y con una etiqueta puesta en un commit intermedio del propio hotfix los anteriores no cuentan.
- **No ve** un hotfix que no se llame `hotfix/*`, uno de un remoto con `/` en el nombre, ni un repositorio fuera de
  las raíces declaradas, ni lo que el remoto tiene y nadie trajo con `fetch`. Tampoco un hotfix que volvió y después
  se revirtió: el commit sigue en la historia.
- **Costo**: `check` corre en cada `Stop` por `planning-drift`. Un hotfix ya mergeado cuesta un `describe` y un
  `merge-base` por copia de cada rama viva. Uno sin volver suma `cherry`, un `log --grep` por cada commit sin
  equivalente y hasta dos `merge-tree`.
- **git ≥ 2.40**, por `merge-tree --merge-base`, según sus notas de versión. Con 2.38 y 2.39 avisa en falso el squash
  de un hotfix cortado de una release; antes de 2.38 no hay `merge-tree --write-tree` y avisa en falso todo squash.

## Contexto de descubrimiento

Auditoría de una instancia que lo comprueba por su cuenta en su `check`, contra una sola rama de integración.

## Relacionados

- 533: las ramas vivas que este aviso recorre.
- 665: el otro punto de la misma auditoría sobre entrega.

## Cierre

**Fix propuesto.** Se hizo distinto en el consejo y en lo que cuenta como «trae», por la revisión independiente.
- **Qué se hizo:** `engine/cli/hotfix-return.js`, que `check` llama por cada repositorio de `reposFor` (`engine/cli/validate.js`). Recorre las ramas vivas de `liveBranches` y cuenta cualquier copia, local o remota, de la rama viva y del hotfix.
- **Lo que «trae» el hotfix:** se mide desde la etiqueta de la que se cortó, y no desde donde se separa de la rama viva. La primera pasada midió que, en la topología `release/*` del propio molde, el cambio de versión lo hacía avisar para siempre.
- **El consejo:** pasó de `cherry-pick -x <punta>`, que no traía un hotfix de dos commits, a `git merge`, o al pick por rango `--no-merges … ^HEAD` cuando la etiqueta no está en la rama. Cada forma intermedia la frenó una pasada siguiente: el merge con que el hotfix se pone al día, y después `--first-parent`, que dejaba afuera un PR al hotfix.

**Tradeoffs.**
- **El hotfix en curso:** avisa. Está cubierto por la primera prueba, antes de mergearlo en develop.
- **Los falsos avisos:** quedan declarados, y la revisión sumó dos: el commit de versión propio y el merge de un commit de la release.
- **La rama viva que no debe llevarlo:** para `main`, `master` y la del remoto la salida es borrar el hotfix.
- **Lo que no ve:** sumó el remoto con `/` y el hotfix revertido, sondeados por la primera pasada.
- **Costo, medido** en un clon de este repositorio, de 4584 commits:
  - sin ramas `hotfix/*`, 0,04 s;
  - con 8 ya mergeadas, 0,24 s; antes del atajo, la primera revisión midió 7,7 s con 10;
  - con 5 sin volver, 2,7 s.
- **git:** 2.53.0 acá. El límite de versión sale de las notas de git, citadas por la revisión, sin probar una versión vieja.

**Lo que anotó la revisión y no se tocó.**
- **Copias local y remota divergidas:** avisa una vez y nombra la local, con prueba propia; el pick no converge y queda en el Fix. La sumó el contraste del cierre: era la única rama sin cubrir, y la puerta pasaba sólo por la tolerancia de una rama.
- **El `^` en zsh con `EXTENDED_GLOB` y en cmd.exe:** frena sin aplicar nada; queda en Tradeoffs.
- **Una excepción dentro del aviso** caería en el `catch` de la config de `check` como «JSON inválido». El único camino era `stdout` nulo, y ahora se lee con `String(… || '')`.

**Lo que el enunciado no preveía.**
- **Las cinco pasadas:** el consejo fue lo que más se movió, cada arreglo trajo un borde nuevo y la quinta no halló nada que impida entregar.
- **Picks idénticos al original:** un cherry-pick sobre el mismo padre, en el mismo segundo, da el mismo commit. Así, las pruebas de «volvió por pick» eran ancestros disfrazados hasta que develop tuvo un commit propio.
- **`ops copy` no lleva `.git`,** así que las mutaciones corren las pruebas, que arman sus propios repositorios.

**Qué se corrió.**
- **Línea de base:** el banco `sidecar` con `develop` vivo y un hotfix mergeado a `master`; `check` sin ninguna línea del hotfix (`base666.txt` guarda sólo esa salida, no el exit ni el armado).
- **La prueba, en rojo y en verde:** con el cableado quitado de `check` (el motor anterior) se pone roja la de `check`; las del módulo no cargan sin él. Con el arreglo, 13 de 13. El contraste lo rehízo en una copia: sin el cableado, 1 roja; con `warnings()` vacío, 8 de 12.
- **Mutaciones en una copia.** `mut666*.txt` registra 24 rojas distintas, y la del consejo de copias divergidas (sin `|| missing[0]`) suma la 25. Con el arreglo final van las del consejo (`--first-parent`, sin `^HEAD`, con merges, siempre merge, pick sólo si faltan todas) y la de copias divergidas; las demás corrieron sobre versiones anteriores, que no tocaron esas líneas. Los scripts de cada mutación no se guardaron: lo contrastable son los nombres rojos. Sobreviven tres, equivalentes, y el contraste las volvió a correr sobre el código final:
  - el atajo por ancestro y el rango del `log --grep`, que sólo ahorran tiempo;
  - mirar sólo la primera copia de la rama viva para elegir el consejo, donde los dos consejos traen el hotfix.
- **Banco real, con la versión final:**
  - **GitFlow sin etiqueta:** avisa con `git merge`; seguido, calla.
  - **Antes, con versiones previas:** calla con pick `-x` y con squash.
  - **Hotfix cortado de `v1.1` con una rama propia mergeada:** avisa a `master, develop` con el pick por rango; seguido en las dos, calla. Trae `cobro` y `parte`, y `VERSION` queda `1.2-dev`.
- **Las sondas de las cinco revisiones** contra git real: `review13/informe-666*.md`, con sus scripts.

**Sin probar:** git anterior a 2.40, zsh, fish y cmd.exe, un repositorio con miles de ramas, y una sesión de agente topándose con el aviso.

### Lista de cierre

1. hecho: el banco `sidecar` con el hotfix fuera de `develop`; `check` calla. Se guardó sólo su salida.
2. hecho: rama `feat/instance-audit-defects`.
3. hecho: la prueba de `check` roja sin el cableado, verde con él; 13 de 13.
4. hecho: 25 mutaciones rojas en una copia, tres de ellas después de sumar su caso (P5, P2 y el consejo de copias divergidas); tres equivalentes, dichas y vueltas a correr sobre el código final.
5. no aplica: agrega un aviso, no quita ni reemplaza nada.
6. hecho: banco real con git real y la versión final, en GitFlow y en la topología de release, siguiendo el consejo hasta que se va.
7. no aplica: no depende de un modelo ni de un runner; el sistema externo es git, y corrió real.
8. hecho: corrieron merge, pick con y sin `-x`, squash, pick editado, release con etiqueta, hotfix al día con main, copia remota adelantada y atrasada, dos ramas vivas, sin etiqueta; no corrieron git viejo ni otros shells. El banco se repitió después del último cambio.
9. hecho: dos ramas vivas que faltan, dos copias de la rama viva y dos del hotfix.
10. hecho: lo llaman `check` y quienes lo llaman (`done`, `done-review`, `planning-drift`); el aviso no cambia su código de salida, y el costo queda medido.
11. hecho: cinco pasadas de revisión independiente; la quinta, sobre la versión final del código, sin nada que impida entregar. Después cambiaron sólo comentarios (un tiempo verbal y una línea partida) y se sumó la prueba de copias divergidas, que no toca el código.
12. hecho: pasada de comentarios sobre el diff. Se quitaron dos de la prueba que repetían el código y uno que repetía el nombre de una función, y se corrigió el tiempo verbal de otro.
13. hecho: `npm run ci` con la prueba de copias divergidas y todo stageado: 2649/2649, exit 0, y `hotfix-return.js` al 100 % de ramas. Antes había frenado en una línea de comentario de 121 caracteres.
14. hecho: recorre el Fix, los Tradeoffs y lo que la revisión agregó.
15. hecho: nombra lo corrido con su salida y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en «Agregado» de 0.125.0.
