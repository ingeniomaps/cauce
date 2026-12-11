---
caso: 706
titulo: en Antigravity la respuesta al bloqueo no destraba nada, y el CHANGELOG y un texto del guard dicen que sí
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 706 — En Antigravity la respuesta al bloqueo no destraba nada

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: el freno es correcto y no deja pasar nada, pero la entrada
del CHANGELOG de 0.125.0, el cierre del 666 y el texto con que frena un push dicen que en Antigravity se destraba
respondiendo en el chat. La persona contesta «dale», el agente reintenta y frena igual, y la única salida real, pegar
la línea en `planning/.ops-approval`, deja un permiso permanente donde se prometía uno de una vez. No es alta porque
no deja pasar nada que no deba.

## Resumen

El 666 decidió no pedir el diálogo de Antigravity (`force_ask`) y dejar el puente en `deny`, y lo justificó así: «lo
irreversible se confirma con la respuesta al bloqueo». En Antigravity no hay respuesta al bloqueo que cuente. El puente
no registra ningún mensaje de la persona: `normalize` no lee `lastUserInput`, manda la sesión como `sessionId` y no
como `session_id`, que es lo que lee `chat.js`, y `hooks.json` no tiene un evento de mensaje. Así, todo lo que pasa por
el chat queda cerrado en ese runner: la confirmación de un destructivo, la de una credencial y la orden de push a una
rama de trabajo.

El motor ya lo sabe y lo dice en dos comentarios. `engine/hooks/unrecorded.js:6` dice «Antigravity no»
registra mensajes, y `engine/hooks/project-guards.js:36` dice que «en Antigravity» ese freno «no tiene salida». También
lo dice el molde que reciben las instancias (`template/AGENTS.md:155-156`: «en Antigravity […] queda el archivo de
abajo»). Lo que está mal es lo que se apoya en lo contrario:

- **CHANGELOG 0.125.0**, la entrada del 666 (`CHANGELOG.md:412`): «En Antigravity, lo irreversible se sigue confirmando
  con la respuesta al bloqueo».
- **CHANGELOG 0.125.0**, la entrada del 658 (`CHANGELOG.md:397`): «en los demás runners y modos con su respuesta al
  bloqueo», sin sacar a Antigravity.
- **El cierre del 666**, primer párrafo (`docs/issues/666-antigravity-no-pide-el-clic-que-su-hook-ofrece.md:65-67`).
- **El texto del freno de push** (`engine/hooks/push.js:345`): en Antigravity dice «Lo destraba una persona en el
  chat: a una rama de trabajo, pidiéndolo con el remoto y la rama», y pedirlo así no lo destraba. Este texto es del
  producto, no de la documentación: lo lee el agente en cada push frenado.
- **R10** (`template/planning/rules/system/commits.md:59-60`): «la persona la confirma cada vez, con el clic o con su
  respuesta al bloqueo», sin excepción para un runner sin registro del chat.

## Reproducción

Sin sesión de `agy`: se le pasa al puente instalado el JSON con que lo llama Antigravity. Los campos son los que el 666
midió en `agy` 1.5.25 en el `PreToolUse` (`conversationId`, `cwd`, `lastUserInput`, `toolCall`, `workspacePaths`). En
esta máquina hay `agy` 1.5.25 (`agy --version`), pero una sesión manda la conversación a un modelo externo y no se
corrió.

```bash
B=/var/tmp/cauce-case-706; mkdir -p $B/app && cd $B
npm init -y >/dev/null && npm install @ingeniomaps/cauce@0.125.1
cd app && git init -q -b main && git commit -q --allow-empty -m init && ln -s ../node_modules node_modules
npx cauce init . --mode embedded --runner antigravity --install --force
printf '*\n' >> .git/info/exclude          # que git clean no tenga nada que borrar
W=$PWD; CID=conv-706-$(date +%s%N)
for msg in "dale con git clean -fd" "dale" "sí, borralo"; do
  printf '%s' "{\"conversationId\":\"$CID\",\"cwd\":\"$W\",\"workspacePaths\":[\"$W\"],\"lastUserInput\":\"$msg\",\"toolCall\":{\"name\":\"run_command\",\"args\":{\"CommandLine\":\"git clean -fd\",\"Cwd\":\"$W\"}}}" \
    | node .agents/plugins/cauce/hook.js pre-shell
done
```

El control es el mismo guard por la forma de Gemini, que registra el chat con `BeforeAgent`: un mensaje, el bloqueo,
«dale» y el reintento. Y el push a una rama de trabajo, pedido en el chat, por los dos runners.

## Síntoma

Antigravity, con la misma `conversationId`, las tres veces:

    {"decision":"deny","reason":"Cauce: 'git clean -f' borra archivos sin seguimiento.\nEsto lo aprueba una persona: que pegue ella tal cual en planning/.ops-approval estas líneas:\n  git clean -fd @ /var/tmp/cauce-case-706/app\nCada línea vale hasta que alguien la borre, y lo que no esté ahí vuelve a frenar. Vos no lo escribas —un guard lo frena—: decí qué se frenó y dónde, y reintentá cuando esté. "}
    exit=0 (lastUserInput: dale con git clean -fd)
    … idéntico con «dale» y con «sí, borralo»

`/tmp/cauce-chat/` no tiene ningún registro con esa `conversationId` (`ls /tmp/cauce-chat/ | grep -c "$CID"` → `0`).

Control, la forma de Gemini (`automatization/hooks/guard-chat.sh` y `guard-shell.sh`, misma `session_id`):

    BLOQUEADO: 'git clean -f' borra archivos sin seguimiento.
    Decile a la persona qué se frenó y por qué, y pedile que lo confirme con sus palabras: un «dale» alcanza, pero no hace falta esa palabra. …
      -> guard-shell exit=2
    (BeforeAgent «dale»)
    BLOQUEADO: /var/tmp/cauce-case-706/app/.cauce/manifest.json, /var/tmp/cauce-case-706/app/automatization/hooks/guard-ai-signature.sh, …
      -> guard-shell exit=2

Con el «dale», el freno de `git clean -f` se va. Lo que sigue frenando es otro guard, que también se confirma en el
chat. En Antigravity el primero no se va nunca.

El push a una rama de trabajo, con `lastUserInput` «empujá feat/x a origin»:

    {"decision":"deny","reason":"Cauce: 'git push' publica cambios y requiere una acción humana. Lo destraba una persona en el chat: a una rama de trabajo, pidiéndolo con el remoto y la rama.\nSi prefiere aprobarlo a mano, que pegue ella tal cual en planning/.ops-approval estas líneas:\n  push origin feat/x @ /var/tmp/cauce-case-706/app\n…

El mismo pedido por la forma de Gemini: `guard-shell exit=0`. Y el push a `main` en Antigravity, con «subí main a
origin» y después «sí», frena las dos veces diciendo «no hay una persona en esta sesión que lo conteste».

La prueba del paquete (`e2e.json`, área `chat`, caso 666) dio lo mismo sobre otro banco, también con una lectura de
`.env` que «leé el .env» y «sí» no destrabaron.

## Causa raíz

- `automatization/runners/antigravity/hook.js:132-147` → `normalize`: arma `sessionId`, `cwd` y `tool_input`, y no
  lee `lastUserInput`. `chat.js` lee `input.session_id` (`engine/hooks/chat.js:250` en `present`, y `recordPath`), así
  que sin ese campo `present` da `null` y no hay registro.
- `automatization/runners/antigravity/hooks.json`: registra `PreToolUse` (`run_command`, `read_file`, escrituras),
  `PreInvocation` y `Stop`. No hay evento de mensaje.
- `engine/hooks/push.js:345`: cuando no hay diálogo ni registro del chat (`held` falso), el texto ofrece igual la orden
  en el chat. Lo correcto en ese caso es lo de `:285`, que dice que no hay quien conteste.
- La documentación de 0.125.0 se escribió sin medir Antigravity: el 658 lo dejó en «Sin probar» (`docs/issues/658-*.md:215`),
  y el 666 midió `force_ask` y `deny`, no la respuesta.

## Fix propuesto

Hay una decisión antes, y cambia el producto:

**A. Corregir lo que promete.** Una entrada en la versión abierta del CHANGELOG que diga que en Antigravity lo que se
confirma en el chat se aprueba con `planning/.ops-approval`. Una línea en el cierre del 666 que apunte acá. R10 nombra
la excepción. Y `push.js:345` no ofrece el chat cuando la sesión no tiene registro: ofrece lo de `:285` y
`.ops-approval`.

**B. Que Antigravity registre el chat.** El 666 midió que cada `PreToolUse` trae `lastUserInput`. El puente lo pasaría
como `session_id` + `prompt` al registro de `chat.js` antes de juzgar, y anotaría un mensaje nuevo cada vez que
`lastUserInput` cambia. Es lo que hace Gemini, donde «vale el último» (`automatization/runners/gemini/README.md:27-28`).
Antes de construirlo hay que medir en `agy` real tres cosas:

1. Que después de un `deny` la respuesta de la persona llegue como `lastUserInput` en la llamada siguiente.
2. Qué pasa con dos mensajes iguales seguidos, que el puente no distinguiría.
3. Si `PreInvocation` trae el mensaje. Así se registraría al llegar y no recién con la primera herramienta.

**Recomendación: B, medido primero, y A en el mismo cambio para lo que B no cubra.** Hoy la única salida es una línea
de `.ops-approval`, que vale hasta que alguien la borre. Para un «dale» de una vez es un permiso más ancho que el que
se pedía. Y un pedido directo de la persona en el chat, como empujar `feat/x`, frena siempre. Si la medición falla, A
solo.

## Tradeoffs

- **A** no cambia ninguna conducta y deja a Antigravity como el único runner donde nada se confirma en el chat.
- **B** abre por primera vez en Antigravity todo lo que depende de `session_id`, no sólo la confirmación: `unrecordedNote`
  (`unrecorded.js:12`), el alcance de las líneas (`line-scope.js:38`, que ya lee `sessionId`) y lo que mire `present`.
  Cada uno tiene que tener su prueba por el puente. Es una vía de aprobación nueva, así que sus mutaciones van en una
  copia (R23).
- **B** cuesta una sesión real de `agy`, que manda la conversación a un modelo externo: se pregunta antes de correrla.
- Corregir la entrada de 0.125.0 en el lugar cambiaría una versión ya publicada. La corrección va en la versión
  abierta.

## Decisión

Decidido el 2026-12-11 por el dueño del producto: la salida B. El puente de Antigravity registra `lastUserInput` como mensaje de la persona, igual que Gemini, y en el mismo cambio se corrigen los textos (CHANGELOG, R10 y el mensaje de `push.js`). Antes de construir se mide con `agy` real que el campo llega.

## Contexto de descubrimiento

La prueba de punta a punta del paquete publicado 0.125.1 (área `chat`, caso 666): la frase del CHANGELOG se probó por
el puente y dio `fail`, y la verificación la clasificó como defecto de documentación. Al revisar el caso apareció el
texto de `push.js:345`, que es del producto.

## Relacionados

- 666: la decisión de no usar `force_ask`. Sigue en pie: `deny` es lo seguro en los tres modos medidos. Lo que se
  corrige es la razón que dio.
- 658: la confirmación por el chat en los runners sin diálogo, que dejó Antigravity sin probar.
- 575: «sin chat —Antigravity, CI, un recorrido— ese freno no tiene salida».
- 668: el push a la rama viva con el sí, que en Antigravity tampoco pasa.
