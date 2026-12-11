---
caso: 705
titulo: el CHANGELOG promete que escribir el .env se confirma, y por el shell está exento
estado: abierto
prioridad: baja
version-detectada: 0.125.1
---

# 705 — El CHANGELOG promete que escribir el `.env` se confirma, y por el shell está exento

**🔴 abierto** · detectado en 0.125.1 · prioridad **baja**: es documentación. La entrada del caso 658 en 0.125.0 pone «leer o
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
lo irreversible se confirma» (caso 658), líneas 390-405.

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

- **Corregir una entrada publicada**: lo mismo que en el 704. Hay precedente (325).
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
- 704: el mismo tipo de defecto, una entrada de 0.125.0 que se lee más general de lo que es.
- 325: el precedente de corregir una entrada publicada del CHANGELOG.
