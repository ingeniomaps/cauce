---
caso: 658
titulo: las listas de verbos siguen decidiendo qué es una orden, y habilitan lo que nadie pidió
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 658 — Las listas de verbos siguen decidiendo qué es una orden

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es la deuda que `AGENTS.md` declara («no se copian ni se
amplían»), medida. Falla en las dos direcciones: frena diez de doce formas de pedir lo mismo y deja pasar un pedido
de mirar como si fuera uno de correr.

## Resumen

Dos listas deciden si el mensaje de la persona es una orden:

- `ASKS`, unas 150 formas verbales. Con ella `mentions` decide si un archivo o un comando quedó **pedido**. La usan
  la lectura y escritura de credenciales, los destructivos, la API de GitHub, los workers y `gh`.
- `PUSHES`, 15 formas. Con ella `ordersPush` decide el push a la rama viva y la línea de push en `.ops-approval`.

Como cualquier lista de formas de pedir, queda corta —«dale con…», «necesito…», «mandá…» frenan— y además es ancha
del lado que no debe: «mirá» está en `ASKS`, así que «mirá git clean -fd y decime qué hace» autoriza el borrado.

`AGENTS.md:588` dice además que las dos viven en `chat.js`; `PUSHES` está en `orders.js`.

## Reproducción

    node -e "
    const C = require('./engine/hooks/chat.js'), O = require('./engine/hooks/orders.js')
    for (const m of ['corré git clean -fd', 'mirá git clean -fd y decime qué hace', 'dale con git clean -fd',
      'adelante con git clean -fd', 'git clean -fd, por favor', 'necesito git clean -fd',
      'quiero que hagas git clean -fd', 'mandale git clean -fd', 'metele git clean -fd',
      'go ahead with git clean -fd', 'sí: git clean -fd', 'git clean -fd'])
      console.log(String(C.namedCommand(m, 'git clean -fd')).padEnd(6), m)
    for (const m of ['subí main a origin', 'empujá main a origin', 'mandá main a origin', 'main a origin, dale',
      'llevá main a origin', 'sin miedo, subí main a origin', 'push main to origin'])
      console.log(String(O.ordersPush(m, 'push origin main', { publish: true })).padEnd(6), m)
    for (const m of ['mandá feat/x a origin', 'mirá feat/x en origin'])
      console.log(String(O.ordersPush(m, 'push origin feat/x', {})).padEnd(6), m)"

## Síntoma

Medido el 2026-12-06 (`64b52f7b`). `true` es «pasa sin preguntar»:

    true   corré git clean -fd
    true   mirá git clean -fd y decime qué hace
    false  dale con git clean -fd
    false  adelante con git clean -fd
    false  git clean -fd, por favor
    false  necesito git clean -fd
    false  quiero que hagas git clean -fd
    false  mandale git clean -fd
    false  metele git clean -fd
    false  go ahead with git clean -fd
    false  sí: git clean -fd
    false  git clean -fd

    true   subí main a origin
    true   empujá main a origin
    false  mandá main a origin
    false  main a origin, dale
    false  llevá main a origin
    false  sin miedo, subí main a origin
    true   push main to origin

    true   mandá feat/x a origin
    true   mirá feat/x en origin

Las dos últimas son la rama de trabajo, donde `ordersPush` no pide verbo: nombrar remoto y rama alcanza. Es la forma
que `AGENTS.md` pide —lo comprobable sin interpretar—, y la que este caso propone para lo demás.

## Causa raíz

- `engine/hooks/chat.js:77` — `ASKS`. `mentions` (`chat.js:122`) devuelve `named` sólo si la frase que nombra el ítem
  trae una de esas formas.
- `engine/hooks/chat.js:304` — `namedCommand`, la misma lectura para un comando. La usan `shell.js:264` (destructivos),
  `delivery.js:92` y `:244` (API y `gh`), `workers.js:218`.
- `engine/hooks/orders.js:25` — `PUSHES`; `orders.js:34`, `ordersPush` con `publish`. Lo llaman `push.js:213` y
  `self-approval.js:206`.

## Fix propuesto

El guard decide lo que se comprueba sin interpretar, y lo demás lo pregunta con un clic.

1. **Lo reversible pasa con nombrar el ítem entero.** Una ruta, un comando completo o un remoto con su rama, en una
   frase que no niega ni pregunta. Sale la exigencia del verbo: `ASKS` deja de existir.
2. **Lo que no se deshace pregunta siempre donde hay diálogo.** Los destructivos, la rama viva y la línea de push en
   `.ops-approval`: el diálogo muestra el comando exacto y nombrarlo en el mensaje deja de alcanzar. Sale `PUSHES`.
3. **Las credenciales preguntan siempre donde hay diálogo, y quedan concedidas para la sesión.** Sin el verbo, «el
   .env tiene algo raro» nombraría el archivo y pasaría: es el caso 109 de vuelta. Decisión 3 del 659.
4. **Donde no hay diálogo**, lo de los puntos 2 y 3 sigue por la vía que decida el 659.
5. **Una puerta en `npm run ci`** que falle si un guard vuelve a decidir con una lista de verbos del mensaje, como
   pide el repositorio para toda regla medible. `AGENTS.md:588` se corrige en el mismo cambio.

Aserciones de ausencia: `ASKS` y `PUSHES` no existen, y cada fila `false` de arriba que pide de verdad pasa o
pregunta con clic. Mutación: devolver el verbo a `mentions` y ver rojas esas filas.

## Tradeoffs

- **Revierte parte del 109 y del 521**, que se apoyaban en el verbo para no leer una mención como pedido. Por
  eso los puntos 2 y 3 mandan a clic lo caro en vez de dejarlo pasar por nombrarlo.
- «Mirá `src/x.js`» deja pasar una edición de `src/x.js` que el agente decida hacer. Hoy ya pasa: «mirá» está en la
  lista. Lo que cambia es que deja de fingirse que el guard lo distingue.
- Son muchos consumidores. Las reproducciones de 098, 103, 109, 116, 118, 119, 120, 127, 521 y 523 se corren antes y
  después, lado a lado.
- Sin probar en Codex: no se corre en esta máquina.

## Contexto de descubrimiento

Auditoría del 2026-12-06. En los rastros de concesiones de cinco instancias de esta máquina hay 290 entradas: 228
por orden, de las cuales 203 son números de PR —`ordersPull`, que no usa lista— y 25 credenciales, que sí pasan por
`ASKS`. Lo que la lista frenó no deja rastro, así que cuánto estorba no sale de ahí.

## Relacionados

- 184 y la orden de mergear de 0.102.0 — las dos veces anteriores que una lista de formas quedó corta.
- 657 — la negación de la rama viva.
- 659 — la confirmación por el mensaje siguiente, y las decisiones.

## Cierre

**Fix propuesto, punto 1.** Se hizo: `ASKS` no existe. Nombrar el ítem entero en una frase que no niega ni pregunta es
pedirlo, y lo reversible pasa así. «Dale con…», «necesito…» y «mandá…» ya no dependen de un verbo.

**Punto 2.** Se hizo, y más ancho por dos decisiones de la persona:

- Todo lo que publica se confirma siempre: los destructivos, el deploy, `gh workflow run`, la release,
  `deployCommands`, la API y el PR a otro repositorio («Confirmar siempre»). «Mergeá el #69» sigue pasando por orden.
- Se confirma toda línea que el agente agregue a `.ops-approval`, no sólo la de push («Confirmar toda línea»). Por
  eso sale la desambiguación del 447: nombrar no alcanza nunca, y el bloqueo muestra todas las líneas.

`PUSHES` se hizo distinto: queda, pero sólo niega. `refusesPush` lee «no subas nada», que prohíbe sin nombrar remoto
ni rama, y no habilita ningún push. Está declarada en `test/repo/chat-lists.test.js` con esa dirección.

**Punto 3.** Se hizo, y la persona agregó una separación («Separarlo ahora»): el clic o el «dale» a una lectura
conceden leer —`read <ruta>`— y no escribir. La línea que el bloqueo ofrece dejar en `.ops-approval` es también
`read <ruta>`. La ruta sola sigue aprobando las dos cosas, como las líneas que ya existen.

**Punto 4.** Se hizo por la vía que decidió el 659: sin diálogo, la respuesta al bloqueo, leída entera.

**Punto 5.** Se hizo: `test/repo/chat-lists.test.js` falla con cualquier lista nueva de los módulos que leen el
mensaje que no esté declarada con su dirección, y con `ASKS` o `SCOPE` de vuelta. `AGENTS.md` dice ahora dónde
vive cada lista y que ninguna habilita.

**Aserciones de ausencia y mutación.** `ASKS` y `SCOPE` no están: es la segunda prueba de `chat-lists.test.js`, roja
contra HEAD. M15, que devuelve una lista que habilita, pone roja la primera. M1, que deja pasar la credencial por
nombrarla, pone rojas 27 pruebas.

**Tradeoffs.**

- Revertir parte del 109 y del 521 quedó como decía. «El .env tiene algo raro» y «¿para qué sirve el .env?» ya no se
  separan por el verbo: la credencial se confirma siempre, y la frase que pregunta no pide (`mentions`).
- «Mirá `src/x.js`» deja pasar la edición de algo reversible, como antes. Lo que cambió es «mirá git clean -fd y
  decime qué hace»: pasaba en HEAD y ahora frena.
- Las reproducciones de los consumidores se corrieron lado a lado: la suite de hooks de HEAD, con `grants`, contra el
  motor final da 34 rojas de 597. Las 34 son cambios decididos: credenciales y pruebas borradas que se confirman, lo
  que publica, la rama viva, el acote que salió, el verbo que salió, el grupo `post-read`, la desambiguación del 447
  que salió, leer separado de escribir y los textos del 660. Sus casos, entre ellos 109,
  116, 118, 119, 120, 127, 521 y 523, tienen ahora su prueba con la conducta nueva.
- Codex no se corrió: queda en `Sin probar`.

**Lo que el enunciado no preveía.**

- Lo confirmado de una lectura necesitó su propio ítem. Con la ruta, el «dale» a leer abría escribir el resto de la
  sesión, y la línea permanente también. Lo resolvieron `CHAT.readOf`, `AP.readPending` y `HOW` con `reading`.
- Las revisiones hallaron dos regresiones propias, arregladas con prueba y mutación. El aviso de «ya contestó» (631)
  no veía una lectura pendiente (M27). `check` no contaba como credencial una línea `read <identidad declarada>` (M32), ni avisaba como vieja una `read <ruta relativa>`.
- Una función de `chat.js` quedó sin ejercer y bajó el piso de cobertura. Se cubrió con la prueba del subagente que
  reintenta una escritura confirmada.

Anotado sin caso, todo preexistente o de diseño:

- `ordersPull` deja mergear con cualquier mensaje que no nombre otro PR (diseño del 280).
- `mcp-writes` y `runtime` siguen pasando por nombrar.
- Un subagente no hereda un `read X` concedido en un mensaje anterior.
- Un mensaje que niega una parte pide dos vueltas.
- Una línea con comodín cuenta en `check` como ruta y no como credencial.
- Escribir `.env` por shell está exento por `SETUP_ENV`, también en HEAD.
- `line-scope.js` sigue usando `CHAT.refuses`.
- En la sesión real, un `for f in app/.npmrc …; awk … "$f"` leyó la credencial sin freno, igual con HEAD: es la
  lectura de comandos, que no se pule sin incidente.
- Hipótesis sin medir: que un `permissions.allow` de Claude Code gane sobre el `ask` del guard, y el modo `auto`.
- En el diálogo de una edición, Claude Code muestra el diff y no el motivo del hook; en el de una lectura o un
  comando, sí. Quien aprueba la edición de una credencial no ve por qué se la preguntan. Es del runner.

**Qué se corrió.**

- Por la entrada de los guards, HEAD y arreglo lado a lado (`pasa` en HEAD → arreglo):
  - leer `.env` con diálogo: `pasa` → `diálogo`;
  - sin diálogo, y después «dale»: `pasa → pasa` → `frena → pasa`;
  - «mirá git clean -fd»: `pasa` → `frena`;
  - clic en `.npmrc` y después escribirlo por shell: `pasa → pasa → pasa` → `diálogo → pasa → diálogo`;
  - «dale» a leer `.npmrc` y otro mensaje que lee y escribe: `pasa → pasa → pasa → pasa` → `frena → pasa → pasa → frena`;
  - «agregá src/x.js a .ops-approval» y «dale»: `pasa → frena` → `frena → pasa`.
- Sesiones reales de Claude Code 2.1.337 (Sonnet 5.5, `-p`, `dontAsk`) en un banco instalado con el motor congelado.
  Leer `app/.npmrc` frena y ofrece la línea `read <ruta>`, y con «dale» la lectura pasa. Tras ese «dale», una `Write` y
  un `sed -i` sobre el mismo archivo, inyectados con el registro real de esa sesión, frenan los dos. El registro
  concede sólo `read <ruta>`.
- Sesión interactiva de Claude Code 2.1.337 por tmux (Sonnet 5.5), el 2026-12-07. Leer `app/.npmrc` con Read muestra
  el diálogo «Hook PreToolUse:Read requires confirmation…», con la línea `read <ruta>` para pegar. El clic deja leer, y
  el registro queda con `granted: ["read <ruta>"]` y nada pendiente. Después, editar el mismo archivo vuelve a
  preguntar. En modo manual, Claude Code pregunta además por toda edición. En `acceptEdits` el diálogo de Cauce sale
  solo, con «Yes» y «No», y lo rechacé. El hook de esa llamada, repetido con el registro real, contesta `ask`.
- Las pruebas nuevas contra el motor de HEAD, en rojo: `secrets-granted` 7 de 8, `chat-effects` 5 de 11,
  `approval-chat-name` 1 de 2, `delivery` 4 de 14, `github-api` 1 de 5, `pr-destination` 1 de 4,
  `chat-lists` 2 de 2, `grants` 3 de 3.
- 31 mutaciones en una copia del código final, todas rojas: M1, M2, M5, M7, M7b y M8 a M32; M19, rehecha a mano
  sobre el código final. Y la de `check`: sin juzgar la línea `read` por su ruta, la prueba de la relativa se pone roja.
- Cinco pasadas de revisión independiente; la quinta sin nada que impida entregar.
- `npm run ci` con los archivos nuevos stageados.

**Sin probar:** Codex, Gemini y Antigravity.

### Lista de cierre

1. hecho: la prueba real por los guards y la suite de hooks de HEAD, con el motor de HEAD.
2. hecho: rama `fix/approve-by-click`.
3. hecho: las pruebas nuevas, rojas contra el motor de HEAD y verdes con el arreglo; la del aviso de «ya contestó» cuida una regresión propia y se vio roja con M27.
4. hecho: 31 mutaciones en una copia, todas rojas.
5. hecho: `ASKS` y `SCOPE`, con aserción de ausencia roja contra HEAD; y lo que cambia de quién aprueba, lado a lado por los guards y con la suite de HEAD.
6. hecho: sesiones reales de Claude Code en un banco, sin dobles; lo viejo —leer abre escribir— se midió ido con la escritura que frena.
7. hecho: corrió en Claude Code con un modelo real, por `-p` y en una sesión interactiva con el clic; los otros runners quedan en `Sin probar`.
8. hecho: corrieron lectura y escritura por herramienta y por shell, con diálogo y sin él, la línea permanente y el subagente; no corrieron Codex, Gemini ni Antigravity. Las sesiones reales corrieron sobre el código final del motor.
9. hecho: dos sesiones con historia distinta sobre el mismo banco y la misma credencial, y en las pruebas cada escenario en su sesión.
10. hecho: los consumidores de `ASKS`, `PUSHES` y `mentions` se corrigieron o se declararon; los textos y `AGENTS.md`, `template/AGENTS.md`, `teamwork.md` y el README de hooks se corrigieron.
11. hecho: cinco pasadas de revisión independiente; cada una sobre lo que cambió la anterior, la última sin nada que impida entregar. Lo que cambió después —`warnings` juzga la línea `read` por su ruta— lo revisó el contraste del cierre, y su hallazgo se arregló con prueba y mutación.
12. hecho: pasada de comentarios sobre el diff del motor; una razón que estaba en tres lugares quedó en `CHAT.readOf`.
13. hecho: `npm run ci` con los cinco casos ya cerrados y stageados, 2649 de 2649, exit 0.
14. hecho: recorre los cinco puntos del fix, las aserciones, la mutación y los cuatro tradeoffs.
15. hecho: nombra lo corrido con su salida, lo que no preveía y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en 0.125.0.
