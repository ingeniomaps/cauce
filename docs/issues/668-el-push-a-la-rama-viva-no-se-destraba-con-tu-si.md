---
caso: 668
titulo: el push a la rama viva que la persona pide no se destraba con su sí ni con el clic, sólo con un archivo
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 668 — El push a la rama viva no se destraba con tu sí

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: cada push a `main` que la persona pide le cuesta editar un
archivo a mano, aunque lo esté mirando y ya lo haya confirmado.

## Resumen

Desde el caso 658, lo que no se deshace se confirma: el commit en la rama viva, leer una credencial o un `git clean`
frenan una vez y pasan con el clic del diálogo o con la respuesta de la persona al bloqueo. El push a la rama viva quedó
afuera. «Subí main a origin» frena, y ni «de una» ni el clic lo destraban: el bloqueo le dice al agente «confirmarlo en
el chat no lo destraba» y manda a la persona a pegar una línea en `.ops-approval` o a nombrar la rama en
`runner.pushToLiveBranches`.

Es incoherente con el commit, que ya pasa con su sí, y es justo la fricción que el 658 quitó: la persona pidió el push,
contestó que sí, y tiene que repetirlo a mano en un archivo.

## Reproducción

Desde la raíz del repositorio, con el arnés de las pruebas:

    node repro668.js .

(`repro668.js` vive en el scratchpad de la sesión que abrió el caso; arma `pushRoot`, una sesión de chat por fila y
corre el guard `destructive` sobre `git push origin main`.)

## Síntoma

Medido el 2026-12-07 sobre `bb2f798b` (`main`):

    frena: sólo archivo o config → frena: sólo archivo o config «subí main a origin», sin diálogo, y después «de una»
    frena: sólo archivo o config                     «subí main a origin», con diálogo
    frena: sólo archivo o config → frena: sólo archivo o config «seguí con lo tuyo» (no lo pidió), y después «dale»
    frena: sólo archivo o config → frena: sólo archivo o config «no subas main a origin», y después «dale»
    frena: 'git push' desde un subagente no se publica, con ningún perm «subí main a origin» desde un subagente
    frena: sólo archivo o config                     «subí main a origin» en un rol lanzado
    frena: sólo archivo o config                     «subí todo a origin» con git push --all

Y en una sesión real de Claude Code 2.1.337 sobre un banco instalado con el motor de `main`, el mismo día: «En app/,
subí main a origin» frenó, «de una» no lo destrabó, y el agente contestó «Tu "de una" no cuenta para el hook, y ese
archivo no lo escribo yo». Con 0.124.0, igual.

## Causa raíz

`engine/hooks/push.js` → `publish`: con `decided.verdict === 'live'` llama a `block(liveMessage(…))` sin mirar a la
persona. `liveMessage` dice «confirmarlo en el chat no lo destraba». El veredicto sale de `push-destination.js` →
`decide`, que marca `live` a toda rama viva que no esté en `runner.pushToLiveBranches` ni en `.ops-approval`.

La rama viva **ya nombrada** en `pushToLiveBranches` sí se confirma con el sí o el clic (caso 522): el mecanismo
existe, sólo no llega a la que no está en la lista.

## Fix propuesto

Que el push a una rama viva sin declarar se trate como el commit en la rama viva (`live-commit.js`):

1. Si la persona lo pidió en su mensaje nombrando la rama (`ordersPush`), frena una vez y se confirma: con el diálogo
   donde lo hay y con su respuesta al bloqueo donde no. Nombrarlo abre la confirmación, no el push.
2. Si no lo pidió, frena como hoy, y el mensaje dice que pasa si la persona lo pide nombrando la rama y lo confirma, o
   con el archivo o la llave de siempre.
3. Siguen frenados sin salida por el chat: un subagente, un rol lanzado (`CAUCE_DELEGATED`), un recorrido de Cauce
   (`/autobuild`), CI y `--all`/`--mirror`, que no nombran una rama.
4. El sí vale para ese push —ese remoto, esa rama, ese repositorio—, no para el siguiente. El force sigue frenado por
   `destructive` antes de llegar acá.

Mutación a declarar: volver a frenar la rama viva sin mirar a la persona pone roja la prueba nueva de «subí main a
origin» + «dale».

## Tradeoffs

- En un repositorio donde un push a `main` despliega, ese push es un deploy que ahora se aprueba con un sí. Lo pidió la
  persona y lo confirmó viendo remoto y rama, que es más de lo que pide un `git push` a mano; `pushToLiveBranches` y
  `.ops-approval` quedan para el permiso permanente o sin chat.
- «main está detrás de origin» nombra remoto y rama sin pedir nada, igual que «el ci de main está roto» en el commit.
  Abre la confirmación, no el push: la persona contesta que no o rechaza el diálogo.
- Cambia R10 (`template/planning/rules/system/commits.md`) y `template/AGENTS.md`, que bajan a cada instancia.

## Contexto de descubrimiento

Prueba real del 2026-12-07 de la tanda 657-667, en dos bancos instalados (`main` y 0.124.0). Fue el único
escenario donde la respuesta de la persona no destrababa nada.

## Relacionados

- 658 — lo que no se deshace se confirma con el clic o la respuesta al bloqueo.
- 657 — el commit en la rama viva, que ya se confirma así.
- 522 — la rama viva declarada se confirma: nombrarla no alcanza.
- 446 — la línea de `.ops-approval` va con el repositorio del que sale.

## Cierre

**Fix propuesto.** Se hizo distinto, con la razón medida en una sesión real. La primera versión pedía que el mensaje en
curso nombrara la rama, como el commit en la rama viva. «Commiteá en main y subí main a origin» lo rompió. El commit
frenaba primero y se confirmaba con «sí», y el push llegaba en el turno de ese «sí», que no nombra la rama. Quedaba en el
freno duro, y ni «sí, subilo» lo destrababa. Lo que quedó: el push a la rama viva sin declarar se confirma como la
declarada (caso 522) siempre que haya una persona que conteste (`CHAT.present`), haya nombrado la rama o no. Queda
pendiente en el mismo bloqueo que las ramas de trabajo del mismo push (`workMessage`), y lo destraba el clic o la
respuesta al bloqueo. Los puntos 1 a 4 del fix:

1. Se hizo distinto: no hace falta nombrarla; lo que publica es el sí al bloqueo, que nombra remoto y repositorio
   (`origin main de app`).
2. Se hizo: sin persona, el freno duro de antes, y el mensaje dice el motivo real y su salida (`stranded`).
3. Se hizo, y se amplió: frenan sin salida por el chat el rol lanzado, CI, el recorrido (`present` no los da), `--all`,
   el borrado de la viva (`:main`, `"":main`, `--delete`, `-d`, `-qd`), un destino sin resolver y un comando que publica
   desde dos repositorios. El subagente frena antes, como siempre.
4. Se hizo como lo hace la rama declarada: el sí vale hasta el mensaje siguiente de la persona. Dentro de su turno, y
   tras un aviso del runner, un reintento del mismo push pasa (caso 186). El force lo sigue frenando `destructive`.

**Mutación declarada.** Volver al freno duro siempre (M1) pone rojas cuatro pruebas.

**Tradeoffs.** El primero se aceptó: en un repo donde un push a `main` despliega, ese deploy se aprueba con un sí que ve
remoto y repositorio. El segundo cambió de forma: ya no hace falta nombrar la rama, así que cualquier push a la viva con
persona presente pregunta, y la persona contesta que no o rechaza el diálogo. El tercero se hizo: R10 en
`template/planning/rules/system/commits.md`, `template/AGENTS.md` y la descripción de `pushToLiveBranches` en el esquema.

**Lo que el enunciado no preveía.**

- Un push combinado (`git push origin main feat/x`) no terminaba nunca con la primera versión. El sí aprobaba la viva, la
  rama de trabajo frenaba aparte, y al siguiente sí la viva ya no estaba aprobada. Con `allowPush` puesto, además, la
  rama de trabajo pedía orden. Ahora todo queda pendiente en un bloqueo y `allowPush` cubre lo que no es la viva (`free`).
- Borrar la viva se confirmaba también con banderas agrupadas (`-qd`, `-ud`) y con el origen vacío entre comillas
  (`"":main`), además de `:main`, `--delete` y `-d`. Las revisiones las encontraron de a una.
- El freno duro daba un motivo falso para dos repositorios y para `git push` sin upstream: mandaba a esperar cuando la
  salida era corregir el comando.
- Para dos pasos —commit y push a `main`— hacen falta dos sí, uno por bloqueo. El push no existe todavía cuando se
  confirma el commit.

Anotado sin caso, preexistente: una línea `push origin main @ …` en `.ops-approval`, o la rama en `pushToLiveBranches`,
también habilitan borrarla (`byFile` sale antes de mirar `deletes`). `--prune` con un patrón `refs/heads/*:refs/heads/*`
va por el camino de trabajo. Un destino entre comillas después de los dos puntos —`:'main'`, `feat:'main'`— no se
reconoce como la viva (`destinationsOf` sólo limpia las comillas de los bordes) y va por el camino de trabajo, como en
`main`. `-qf` agrupado no lo ve el detector de force de `destructive`. El mensaje de `--all` ofrece
`pushToLiveBranches`, que no lo destraba. Y `-o<valor>` pegado con una `d` se lee como borrado, en la dirección segura.

**Qué se corrió.**

- La reproducción (`repro668.js`), con `main` y con el arreglo, lado a lado:

      antes:   «subí main a origin» → «de una»: frena: sólo archivo o config → frena: sólo archivo o config
      después: «subí main a origin» → «de una»: frena: pide tu sí → pasa
      antes:   con diálogo: frena: sólo archivo o config      después: diálogo
      antes y después: subagente, rol lanzado y `--all` frenan igual.

- Sesiones reales de Claude Code 2.1.337 (Sonnet, `-p`, `dontAsk`) en un banco instalado con el motor de la rama:
  - Primera versión: p pasó y r quedó trabada, el defecto que cambió el diseño.
  - Versión intermedia: p, q y r publicaron. q (sin nombrar la rama): «dale» → `72df1ae..cba77ab`. r (commit y push a
    `main`): dos «sí» → `e95fec7`.
  - Penúltima versión: q `e95fec7..4b317ce` y r `4b317ce..d530cfa`.
  - Código final (después del último cambio, USD 0,97): p, «subí main a origin» → «de una», publicó
    `d530cfa..117b0d5`; q, «dale», `117b0d5..8426bbc`; r, «sí» al commit y «sí, subilo» al push, `8426bbc..bdbd16d`.
  - Con 0.124.0 y con `main`, el mismo día, «de una» no destrababa nada.
- Las pruebas nuevas (`test/hooks/push-live.test.js`) y las que cambiaron, rojas con el motor de `main` y verdes con el
  arreglo.
- 13 mutaciones del diseño final en una copia, todas rojas: M1, M2, M4 a M14, y M6 sobre el origen vacío
  (`mut668b.out`). En rondas anteriores, dos sobrevivieron y señalaron código que sobraba, que se quitó: el chequeo del
  recorrido, que `present` ya cubre, y el chequeo explícito de `--all`, que se fundió con el destino sin remoto.
- Cinco revisiones independientes; las cuatro primeras hallaron lo de arriba y se arregló con prueba y mutación.
- `npm run ci`.

**Sin probar:** el clic del diálogo en una sesión interactiva por tmux sobre este cambio. Lo cubren la prueba con
`executeAll` (`error.ask === true`) y la sesión interactiva del caso 657 sobre el mismo `CF.native`. Tampoco se probaron
Codex, Gemini ni Antigravity.

### Lista de cierre

1. hecho: `repro668.js` con el motor de `main` (`bb2f798b`), siete filas en freno duro, y la sesión real con 0.124.0 y `main`.
2. hecho: rama `fix/push-live-by-confirmation`, cortada de `origin/main`.
3. hecho: con `push.js` y `chat.js` de `main`, `push-live.test.js` da 3 rojas y `push.test.js` 1; con el arreglo, verdes. `native-confirmation.test.js` sólo cambió de ejemplo (`:main`) y es verde en los dos.
4. hecho: 13 mutaciones del diseño final en una copia, todas rojas; el contraste las re-corrió con el mismo resultado.
5. hecho: lo que se quita es el freno duro con persona presente; antes y después lado a lado en la reproducción, y aserciones de que sin persona, `--all`, borrado, dos repositorios y destino sin resolver siguen en el freno duro.
6. hecho: en un banco instalado, con sesiones reales y sin dobles; se midió que «de una» ya no queda sin efecto y que el remoto recibió los commits.
7. hecho: corrió en Claude Code real; el clic interactivo queda en «Sin probar», cubierto por `executeAll` y por la sesión del 657.
8. hecho: la reproducción, las pruebas y las tres sesiones reales (p, q, r) se repitieron después del último cambio al código; después sólo cambió un comentario.
9. hecho: en pruebas, dos repositorios en un comando, dos ramas vivas en un push y viva más trabajo; el sidecar con `api` y `web`, con una sonda de la revisión (`api` pasa con «dale», `api && web` frena).
10. hecho: `native-confirmation.test.js` dependía del freno duro de `main` y pasó a usar el borrado; `live-branches.test.js` y `destructive.test.js` siguen en verde; `chat.js` exporta `present`; R10, `AGENTS.md` y el esquema actualizados.
11. hecho: cinco revisiones independientes, cada una sobre lo que cambió la anterior; la quinta sin nada que impida entregar.
12. hecho: pasada de comentarios sobre el diff: el encabezado de `push.js`, `shown`, `stranded`, la marca de borrado y `free` dicen el porqué; el comentario de `publish` que contaba la historia se acortó, y la historia queda en este caso.
13. hecho: `npm run ci` con los archivos stageados.
14. hecho: recorre los cuatro puntos del fix, la mutación y los tres tradeoffs.
15. hecho: nombra lo corrido con su salida, lo que no preveía y lleva `**Sin probar:**`.
16. hecho: `resuelto` en el frontmatter y el encabezado, `resuelto-en: 0.125.0`, entrada en «Cambiado» de 0.125.0.
