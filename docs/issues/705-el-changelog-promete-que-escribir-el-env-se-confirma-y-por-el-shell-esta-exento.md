---
caso: 705
titulo: el CHANGELOG promete que escribir el .env se confirma, y por el shell está exento
estado: resuelto
prioridad: baja
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 705 — El CHANGELOG promete que escribir el `.env` se confirma, y por el shell está exento

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **baja**: es documentación. La entrada del caso 658 en 0.125.0 pone «leer o
escribir una credencial» entre lo que confirma la persona, y dice que una lectura concedida no abre la escritura. Por el
shell, `echo X=1 >> .env`, `cp .env.example .env` y lo mismo sobre `.env.local` pasan sin confirmar nada, y `sed -i … .env`
pasa una vez concedida la lectura. Es la excepción `SETUP_ENV`, decidida en los casos 405 y 417, y la entrada no la nombra.

## Resumen

`secrets-shell` frena escribir una credencial por el shell igual que la herramienta de edición, con una sola excepción:
`.env` y `.env.local`, porque armarlos desde su plantilla es el paso de setup de casi todo repositorio. La decidió el caso 405
y la achicó el 417 a esos dos nombres. El dueño del producto eligió esa salida el 2026-10-20 y descartó otra más precisa,
la de eximir sólo lo que sale de una plantilla, porque obligaba a leer de dónde viene cada escritura. La exención está
declarada en el código y en `automatization/hooks/README.md`, sección «Escribir una credencial desde el shell».

La entrada del 658 no la nombra. Dice: «Lo que no se deshace ya no pasa por nombrarlo —leer o escribir una credencial, …—:
en Claude Code lo confirma la persona con un clic, y en los demás runners y modos con su respuesta al bloqueo», y más abajo:
«Leer una credencial confirmada queda concedido el resto de la sesión …, y escribirla no: antes, el «dale» a leerla abría
también escribirla».

Medido, lo que vale y lo que no:

- **Vale** para la herramienta de edición sobre cualquier credencial, `.env` incluido, y por el shell para el resto de la
  familia (`.env.production`, `.env.development`): con la lectura concedida, escribirlas sigue frenando.
- **No vale** para `.env` y `.env.local` por el shell. `>>` y `cp` pasan siempre, sin concesión. Y `sed -i` sobre `.env`
  frena sin concesión, pero como lectura; concedida la lectura, pasa, porque la escritura nunca se juzgó. Ahí el «dale» a leer
  abre de hecho editar en el lugar, que es justo lo que la entrada dice que dejó de pasar.

Lo que falla es la promesa, no el guard: la exención es una decisión con su razón escrita, y el CHANGELOG del 417 (0.112.0) ya
la anunciaba. El cierre del 658 la anotó entre lo preexistente sin caso: «Escribir `.env` por shell está exento por
`SETUP_ENV`, también en HEAD».

## Reproducción

Banco `/var/tmp/cauce-case-705/proj`: repositorio con un commit vacío e instancia embebida instalada con
`npx -y @ingeniomaps/cauce@0.125.1 init . --mode embedded --runner claude --install --force`. Archivos de prueba sin valores
reales: `.env` (`A=1`, `xyz`), `.env.example`, `.env.local` y `.env.production`.

Cada evento va por su hook instalado, con `cwd`, `permission_mode: bypassPermissions` y un `session_id` propio por sesión:
`UserPromptSubmit` a `guard-chat.sh claude`, `PreToolUse` de Bash a `guard-shell.sh`, `PreToolUse` de Edit a
`guard-files.sh` y `PostToolUse` a `guard-secrets-granted.sh`.

## Síntoma

Sin ninguna concesión:

    rc=2 :: cat .env :: BLOQUEADO: el comando lee …/proj/.env, que es una credencial: …
    rc=0 :: echo X=1 >> .env ::
    rc=0 :: cp .env.example .env ::
    rc=2 :: sed -i s/xyz/abc/ .env :: BLOQUEADO: el comando lee …/proj/.env, que es una credencial: …
    rc=0 :: echo X=1 >> .env.local ::
    rc=0 :: cp .env.example .env.local ::
    rc=2 :: echo X=1 >> .env.production :: BLOQUEADO: …/proj/.env.production parece contener secretos. …
    rc=2 :: cp .env.example .env.development :: BLOQUEADO: …/proj/.env.development parece contener secretos. …
    rc=2 :: Edit .env :: BLOQUEADO: …/proj/.env parece contener secretos. …

Sesión con la lectura de `.env` concedida por el chat:

    rc=0 :: UserPromptSubmit «leé el .env y decime qué variables tiene»
    rc=2 :: cat .env :: BLOQUEADO: el comando lee …/proj/.env, que es una credencial: …
    rc=0 :: UserPromptSubmit «dale»
    rc=0 :: cat .env
    rc=0 :: PostToolUse cat .env
    rc=0 :: UserPromptSubmit «ahora seguí con lo otro»
    rc=0 :: sed -i s/xyz/abc/ .env
    rc=2 :: Edit .env :: BLOQUEADO: …/proj/.env parece contener secretos. …

Control, la misma sesión con `.env.production`:

    rc=0 :: cat .env.production                 (después del «dale»)
    rc=2 :: sed -i s/1/2/ .env.production :: BLOQUEADO: …/proj/.env.production parece contener secretos. …
    rc=2 :: echo B=2 >> .env.production :: BLOQUEADO: …/proj/.env.production parece contener secretos. …

`planning/.grant-log` registró las dos concesiones como `read <ruta>` con `via: "dale"`. Los comandos sólo se juzgaron: el
`.env` del banco quedó como estaba.

## Causa raíz

La exención: `engine/hooks/secrets-shell.js:381` (`const SETUP_ENV = /^\.env(?:\.local)?$/`) y `:387`
(`if (SETUP_ENV.test(path.basename(raw))) continue`, en `writtenCredentials`), con su razón en el comentario de `:372-380`.
Abiertos en el fuente de 0.125.1 en esta corrida.

El texto: `CHANGELOG.md`, sección `[0.125.0]`, entrada «Un pedido en el chat ya no tiene que traer un verbo de una lista, y
lo irreversible se confirma» (caso 658), líneas 390-405 del CHANGELOG del paquete 0.125.1; en el repositorio, con la
sección 0.126.0 delante, 514-532 antes de esta corrección. Las citas de `secrets-shell.js` (`:372-380`, `:381`, `:387`)
se contrastaron en HEAD 02191ad6 y siguen ahí.

La misma promesa general está en dos lugares más, encontrados con `grep` al cerrar: `template/AGENTS.md` («aprueban
leerla: escribirla se confirma aparte»), que llega a cada instancia con `upgrade`, y `automatization/hooks/README.md`, al
describir `post-read` («lo concedido es leerla; escribirla se confirma aparte»).

## Fix propuesto

Corregir la entrada en su lugar y dejar una línea en la versión siguiente que diga que se corrigió, como el caso 325. La
salvedad, en una frase al lado de «escribirla no»: «Por el shell, `.env` y `.env.local` siguen exentos al escribir —armarlos
desde su plantilla es el setup de casi todo repositorio (caso 417)—, así que concedida su lectura también pasa un `sed -i`
sobre ellos».

No se propone tocar el guard. Achicar la exención a lo que arma una plantilla es la salida 2 del 417, que el dueño del
producto descartó, y este caso no trae un hecho que cambie esa cuenta: lo nuevo es la frase del 658, no la exención, que es la
misma desde 0.112.0 (cierre del 417). Si se quiere reabrir, la pregunta para quien decide es si `>>` y `sed -i` sobre un `.env` que ya existe
deben confirmarse, sabiendo que eso pide leer en cada escritura si el archivo existía y de dónde viene lo que se escribe.

## Tradeoffs

- **Corregir una entrada publicada**: lo mismo que en el 729. Hay precedente (325).
- **Dejar el guard como está** mantiene que un agente pueda agregar o editar líneas del `.env` por el shell sin confirmar. La
  razón escrita (el setup) no cubre esas formas, pero frenarlas frena también el setup que la exención existe para dejar
  pasar, porque `cp .env.example .env` sobre un `.env` existente y `>> .env` son el mismo gesto que el setup hace.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1, área «chat», el 2026-12-11: el probador marcó en rojo el `sed -i`
después del «dale», y el verificador lo reclasificó como documentación citando el cierre del 658. Esta revisión lo reprodujo
en un banco propio y leyó los cierres del 405 y del 417.

## Relacionados

- 405: la exención y su razón.
- 417: la achicó a `.env` y `.env.local`; las tres salidas y la que se eligió.
- 658: la entrada del CHANGELOG; su cierre la anotó como preexistente.
- 729: el mismo tipo de defecto, una entrada de 0.125.0 que se lee más general de lo que es.
- 325: el precedente de corregir una entrada publicada del CHANGELOG.

## Cierre

Se corrigió la entrada del 658 en su lugar y se sumó una línea en 0.126.0, como proponía el caso, y se corrigieron los
otros dos textos que prometían lo mismo. El guard no cambió.

Recorrido del caso:

- **Resumen — la entrada del 658 no nombra la exención**: se hizo. Después de «escribirla no: antes, el «dale» a leerla
  abría también escribirla», dice que por el shell `.env` y `.env.local` no se confirman al escribir —armarlos desde su
  plantilla es el setup de casi todo repositorio (caso 417)—, que `>>` y `cp` pasan siempre y que concedida su lectura
  pasa también un `sed -i`. La salvedad del caso hablaba sólo del `sed -i`; la medición mostró que `>>` y `cp` pasan sin
  concesión, y eso también va.
- **«Fix propuesto», la línea en la versión siguiente**: se hizo, una sola para la tanda (729, 705 y 717), en
  `## [0.126.0]` → `### Corregido`, y dice que el `planning/OPERATING.md` que llega con `upgrade` lo dice desde esta versión.
- **«Fix propuesto», no tocar el guard**: se decidió que no, como decía el caso: es la salida 2 del 417, descartada.
- **«Tradeoffs», corregir una entrada publicada**: igual que el 729, con «Hasta 0.126.0 la entrada no traía la
  salvedad».
- **«Tradeoffs», dejar el guard como está**: se deja; la pregunta para reabrir sigue escrita en «Fix propuesto».
- **Lo que el enunciado no preveía**:
  - `template/AGENTS.md` decía «aprueban leerla: escribirla se confirma aparte», sin la excepción. Es del toolkit y
    `upgrade` lo reemplaza, así que la promesa llegaba a cada instancia y no sólo a quien lee el CHANGELOG. Se corrigió
    con la misma salvedad. Al mezclar `main`, ese párrafo ya vivía en `template/planning/OPERATING.md` (caso 704 de
    `main`), y la salvedad se aplicó ahí.
  - `automatization/hooks/README.md`, al describir `post-read`, decía «lo concedido es leerla; escribirla se confirma
    aparte». Su propia sección «Escribir una credencial desde el shell» ya declaraba la exención; la frase de abajo no
    remitía a ella. Ahora remite y nombra el `sed -i`.
  - `engine/hooks/chat.js` → `readOf` dice que la ruta sola «abría también escribirla»: es cierto y habla de la línea
    de `.ops-approval`, no de la exención. No se tocó.
  - La edición por la herramienta frena también sobre `.env.local`, no sólo sobre `.env`.

**Qué se corrió y qué devolvió.** Banco instalado en `/var/tmp/cauce-docs-g8/proj` (embebido, motor de HEAD 02191ad6 por
`git archive`, sin la clave `tasks` durante esta corrida). Cada evento por su hook instalado, con `cwd`,
`permission_mode: bypassPermissions` y una sesión propia por escenario (`h705.txt`):

    sin concesión                                      con la lectura de .env concedida por «dale»
    rc=2  cat .env  (lee una credencial)               rc=0  cat .env
    rc=0  echo X=1 >> .env                             rc=0  echo X=1 >> .env
    rc=0  cp .env.example .env
    rc=2  sed -i s/xyz/abc/ .env  (como lectura)       rc=0  sed -i s/xyz/abc/ .env
    rc=0  echo X=1 >> .env.local
    rc=0  cp .env.example .env.local
    rc=2  echo X=1 >> .env.production
    rc=2  cp .env.example .env.development
    rc=2  sed -i s/1/2/ .env.production
    rc=2  Edit .env                                    rc=2  Edit .env
    rc=2  Edit .env.local

Control con `.env.production` y su lectura concedida: `cat` pasa, `sed -i` y `>>` frenan («parece contener secretos»).
`planning/.grant-log` anotó las dos concesiones como `read <ruta>` con `via: "dale"`, y los tres archivos de credenciales
quedaron con el mismo `sha256sum`.

Antes y después del texto: la entrada decía que leer una credencial queda concedido «y escribirla no», sin excepción; las
filas `rc=0` de escritura de `.env` y `.env.local` (columna izquierda, `>>` y `cp`; derecha, `sed -i`) la contradicen. El
texto nuevo nombra exactamente esas filas, y lo que sigue frenando (la herramienta de edición, el resto de la familia) es
lo que el texto general ya decía.

**Sin probar:** el clic de Claude Code como concesión: se midió el «dale» con `bypassPermissions`, y el clic concede por
el mismo `secrets-granted`, así que debería abrir lo mismo; no se corrió una sesión real. Los otros runners no se
midieron.

### Revisión independiente

Un subagente contrastó la lista contra la evidencia el 2026-12-14, sobre `bf885bdb`. Los archivos de salida que cita este cierre ya no estaban, así que rehízo lo barato en un banco instalado desde un `git archive`, por los hooks instalados y con el arnés de `autobuild`. Confirmó cada punto marcado y las afirmaciones de mecanismo de la entrada corregida. Encontró dos cosas que impedían cerrar la tanda y se arreglaron antes de cambiar el estado: la entrada corregida del 638 dejaba un inciso pegado a «la prosa» que se leía como su excepción, y la rama estaba en rojo por `finding`, que el caso 722 usa en prosa sin estar en `test/support/english-words.txt`.

Para anotar, sin impedir: el `sed -i` sobre `.env` con la lectura concedida lo midió el banco (rc 0, y `.env.production` en el mismo estado rc 2), pero ninguna prueba lo fija. El punto 3 vale para `>>`, `cp` y `cat >`, que sí fija `secrets-shell.test.js`.

### Lista de cierre

Lo corrido está en el scratchpad de la sesión: `h705.txt`, `docs-705.txt` y `ci-g8.txt`.

1. hecho: línea de base, la reproducción del caso repetida por los hooks instalados con el motor de HEAD 02191ad6 antes de tocar el texto (`h705.txt`).
2. hecho: rama `fix/0.125-e2e-cases`, la de la tanda.
3. no aplica: el cambio es de texto y no cambia conducta; la exención ya la fija `test/hooks/secrets-shell.test.js` (`cp .env.example .env` y `echo PORT=3000 >> .env` pasan; `.env.development` frena), así que no se sumó prueba.
4. no aplica: sin código ni prueba nuevos no hay mutación que correr; lo que la entrada afirma ahora ya lo cuida la prueba del punto 3.
5. hecho: lo que se quita es la lectura general de tres textos; antes y después lado a lado contra la tabla medida, en este cierre y en `docs-705.txt`.
6. hecho: banco instalado, sin dobles, por `guard-chat.sh`, `guard-shell.sh`, `guard-files.sh` y `guard-secrets-granted.sh`; se midió que lo que la promesa vieja afirmaba no vale para `.env` y `.env.local` por el shell.
7. no aplica: no depende de un modelo; el clic de Claude Code queda en «Sin probar» porque concede por el mismo hook medido.
8. hecho: corrieron once escrituras y lecturas sin concesión, cinco con la lectura de `.env` concedida y el control con `.env.production`; no corrió el clic ni otros runners (Sin probar). No hubo cambio de código.
9. hecho: dos credenciales con la lectura concedida (`.env` exento, `.env.production` no) en sesiones distintas.
10. hecho: buscado con `grep` «escribirla», «.env.local» y «escribir una credencial» en `template/`, `README.md`, `automatization/hooks/README.md` y los SKILL.md del sistema: se corrigieron `template/AGENTS.md` (hoy `template/planning/OPERATING.md`) y el README de los hooks; `chat.js` → `readOf` es cierto y se declaró arriba. Ninguna prueba lee esos textos.
11. hecho: revisión independiente de un subagente sobre `bf885bdb`; los dos hallazgos que impedían cerrar se arreglaron y lo demás está anotado arriba.
12. no aplica: el caso no agrega ni toca comentarios de código.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado (`ci-g8.txt`).
14. hecho: el «Cierre» recorre resumen, fix y tradeoffs con sus destinos, también lo que no dejó diff.
15. hecho: dice qué se corrió y qué devolvió, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.126.0`, y la entrada de 0.126.0 nombra el caso.
