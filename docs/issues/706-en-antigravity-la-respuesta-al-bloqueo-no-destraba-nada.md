---
caso: 706
titulo: en Antigravity la respuesta al bloqueo no destraba nada, y el CHANGELOG y un texto del guard dicen que sí
estado: resuelto
prioridad: media
version-detectada: 0.125.1
resuelto-en: 0.126.0
---

# 706 — En Antigravity la respuesta al bloqueo no destraba nada

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: el freno es correcto y no deja pasar nada, pero la entrada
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

- **CHANGELOG 0.125.0**, la entrada del 666 (`CHANGELOG.md`, sección 0.125.0): «En Antigravity, lo irreversible se sigue confirmando
  con la respuesta al bloqueo».
- **CHANGELOG 0.125.0**, la entrada del 658 (`CHANGELOG.md`, sección 0.125.0): «en los demás runners y modos con su respuesta al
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

## Medición previa en `agy` real

Antes del código, una sonda en `agy` 1.5.29 (`agy --version`): un plugin propio en un banco sin git
(`/var/tmp/cauce-build-706/probe`) con `PreToolUse`, `PostToolUse`, `PreInvocation` y `Stop` que guardan su stdin, y
cuatro corridas de `agy -p` encadenadas con `-c`: una que pide un comando que la sonda niega, dos respuestas idénticas
(«dale, confirmo: reintentalo») y una tercera con un `Stop` que devuelve `continue` una vez. Lo que contesta a los tres
puntos del «Fix propuesto», B:

1. **La respuesta llega.** Después del `deny`, el `PreInvocation` y el `PreToolUse` del turno siguiente traen
   `lastUserInput: "dale, confirmo: reintentalo"`, con el mismo `conversationId` (camelCase) que el turno anterior, y
   el entorno del hook trae `ANTIGRAVITY_CONVERSATION_ID` igual. No hay `sessionId` ni `session_id`: el puente lo
   arma.
2. **Dos mensajes iguales sí se distinguen**: `PreInvocation` trae `invocationNum`, que es 0 en la primera invocación
   de cada mensaje y sube dentro del turno (0 → 1 después de la herramienta). En la continuación que pide `Stop`
   sigue subiendo (2 y 3), así que no se confunde con un mensaje de la persona.
3. **`PreInvocation` trae el mensaje**, y corre antes de la primera herramienta: se registra ahí.

Además trae `rootConversationId`, igual a `conversationId` en las cuatro corridas. La medición no contradice la
decisión, sólo precisa dónde registrar: no en cada `PreToolUse` comparando textos, como sugería el punto 2, sino en
el `PreInvocation` con `invocationNum` 0.

## Cierre

Se arregló por la salida B de la «Decisión», y A en el mismo cambio para lo que B no cubre. El puente registra el
mensaje de la persona en `recordMessage` (`automatization/runners/antigravity/hook.js`), desde el `PreInvocation`
con `invocationNum` 0 y sólo en la conversación raíz y en su proyecto, por el grupo `prompt` del motor, que es el
que registra en Gemini. `normalize` manda la sesión como `session_id`. Y el freno de un push sin nadie a quien
preguntarle (`workMessage`, `engine/hooks/push.js`) ya no ofrece el chat: dice que no hay una persona que lo
conteste y manda a la línea de `.ops-approval`.

Recorrido del caso:

- **Resumen — `normalize` sin `lastUserInput`, la sesión como `sessionId`, sin evento de mensaje**: se hizo. El evento
  es `PreInvocation`, que ya estaba registrado en `hooks.json` para los avisos; no hizo falta tocar ese archivo.
- **Los dos comentarios del motor** (`unrecorded.js` → encabezado, `project-guards.js` → encabezado): se corrigieron;
  ya no dicen que Antigravity no registra. El de `line-scope.js` → `sessionOf` pasa a explicar por qué sigue leyendo
  `sessionId`: un puente instalado antes de esta versión lo manda así hasta que se reinstala el runner.
- **`template/AGENTS.md`** («en Antigravity […] queda el archivo de abajo»): se corrigió; Antigravity pasa a la lista de
  los que avisan cuando la persona manda un mensaje y a la de los que no tienen diálogo.
- **CHANGELOG 0.125.0, entradas del 658 y del 666**: se hizo distinto de lo que proponía «Tradeoffs». La corrección va
  en la versión abierta, 0.126.0, y además las dos entradas de 0.125.0 llevan una línea que dice que en Antigravity no
  valía hasta 0.126.0: corregir sólo en la abierta dejaba la promesa falsa sin marca donde se lee.
- **El cierre del 666**: lleva un párrafo que dice que su razón no era cierta y apunta acá.
- **`push.js` → `workMessage`**: se hizo como pedía A: sin registro del chat (`held` falso y sin diálogo) dice «No hay
  una persona en esta sesión que lo conteste por el chat» y la línea se ofrece como «Lo aprueba una persona: que pegue
  ella…», no como «Si prefiere aprobarlo a mano».
- **R10** (`commits.md`): se decidió que no. Con B la frase («con el clic o con su respuesta al bloqueo») es cierta en
  Antigravity, y donde no hay quien conteste ya lo dice la regla aparte.
- **«Fix propuesto», B, puntos 1 a 3**: medidos en `agy` real antes de construir; ver «Medición previa».
- **«Tradeoffs», segundo punto — lo que abre `session_id`**: `unrecordedNote` (`unrecorded.js`) deja de estar apagado
  en Antigravity. En la conversación raíz el registro se escribe en el `PreInvocation`, antes de cualquier herramienta,
  así que la nota sólo saldría si ese registro falló. En una conversación hija, que nunca registra, salía en cada freno
  y mandaba a la persona a abrir una sesión nueva sin motivo: lo encontró la revisión independiente, y `normalize` la
  manda ahora con `agent_id`, así que la nota se calla, `said` sigue nulo y el freno sigue frenando (un push, con el
  texto del subagente). Es también una quita, que encontró la segunda pasada: como un subagente (R10), desde una
  conversación hija un push ya no sale ni con su línea en `.ops-approval` ni con `allowPush`, y no corren ni `ops tasks sync` ni los demás que publican el árbol de tareas, salvo `claim`, `done` y `review`.
  Lo del push con `.ops-approval` lo cuida una aserción por el puente, roja sin `agent_id` (`red-r3-706.txt`); que
  `allowPush` tampoco destrabe sale de `push.js` → `publish` (`if (input.agent_id) block(SUBAGENT)`, antes de leer la
  configuración), y lo del árbol sale del freno de subagente de `tree-publish.js`: ninguno de los dos tiene aserción
  propia del puente. No se midió qué abre
  `agy` como hija: si es la que hace el trabajo, pierde el push aprobado a mano. `line-scope.js` → `sessionOf` ya leía `session_id` primero. `present` y `said` quedan
  como en Gemini. `planningDrift` (`run.js`) lee los dos nombres. El rastro de concesiones y el de push pasan a anotar la
  sesión, que antes salía `null` (`.push-log` de la sesión real). El rastro de frenos (`block-trail.js`) no cambia: el
  puente no lo llama. Cada uno se ejerció por el puente en
  `test/wiring/antigravity-chat.test.js`; `unrecordedNote`, sobre lo que `normalize` devuelve para una hija y para la
  raíz.
- **«Tradeoffs», tercer punto — la sesión real cuesta**: lo autorizó la decisión; fueron diez corridas de `agy -p`: cuatro de la sonda
  (`agy-payload.txt`), dos con el motor nuevo y dos de control con el anterior (`real-706.txt`) y dos al final
  (`real-706-final.txt`).
- **Lo que el enunciado no preveía**:
  - Registrar en cada `PreToolUse` cuando `lastUserInput` cambia, como sugería B, habría tenido el problema del punto 2
    y otro más: el mismo texto repetido por la continuación de `Stop` contaría como un «dale» nuevo sobre lo que se
    frenó después. `invocationNum` resuelve los dos.
  - Una conversación que no es la raíz (`rootConversationId` distinto) no registra. Es la dirección segura: si la abre
    el agente, su `lastUserInput` no lo escribió la persona. Qué la abre en `agy` no se midió.
  - Sin `rootConversationId` tampoco registra (R27): `agy` 1.5.29 lo mandó en las 21 llamadas de la sonda. Un `agy` que
    no lo mande deja el chat cerrado, como antes de este caso; es la dirección segura y no se midió.
  - **Propuesta, descartada por el dueño el 2026-12-22**: que una conversación hija use la sesión de la raíz (`session_id` =
    `rootConversationId`, con `agent_id`), como un subagente de Claude, y así le llegue lo que la persona confirmó. Abre
    una vía de aprobación nueva sin medir qué conversaciones abre `agy`, así que no se construyó.
    Se reabre si en una sesión real de Antigravity la persona confirma un push y vuelve a frenar porque lo intentó una
    conversación hija; ahí primero se mide qué abre `agy` como hija y después se decide.
  - `push.js` → `workMessage`, sin nadie a quien preguntar y con algo que expande el shell: el texto dice a la vez «No
    hay una persona en esta sesión…» y, en `rewrite`, que eso «sale con su sí». Ya pasaba en CI y se deja anotado, sin
    arreglo.
  - El puente se copia al instalar, así que una instancia que actualiza el paquete sin reinstalar el runner sigue con el
    puente viejo y sin registro. Lo dice el CHANGELOG.

**Qué se corrió y qué devolvió.**

- Línea de base: `probe-706.js` (el puente instalado, con la forma real de los payloads) contra el motor de HEAD
  905e6dde. Los seis escenarios frenan, incluidos la orden de push y el «dale» a `git clean -fd`, y el texto sin
  persona dice «Lo destraba una persona en el chat».
- Después, el mismo guion con el motor nuevo: la orden pasa (`allow`), el «dale» saca el freno de `git clean -f` (lo
  que sigue frenando es el guard que cuida lo que Cauce entregó, igual que en el control de Gemini del caso), la
  continuación con `invocationNum` 1 no confirma, el segundo «dale» idéntico sí, la conversación que no es la raíz no
  ordena, y sin `PreInvocation` el texto dice «No hay una persona en esta sesión que lo conteste por el chat».
- La prueba nueva, en rojo con HEAD (los tres casos) y en verde con el cambio.
- Nueve mutaciones en una copia verde: ocho rojas; la que sobrevivió (quitar el chequeo de `conversationId`) sobraba,
  porque `chat.record` ya sale sin sesión, y se quitó del fuente. Una décima, sacar `OPS_ROOT` antes de registrar,
  sobrevivió primero y se contestó sumando la aserción de la raíz anotada; después, roja (`mut-706-K.txt`).
- Sesión real de `agy` en un banco instalado (19:47): el push sin remoto frena y ofrece el chat; «subí feat/x a
  origin» en el turno siguiente y el reintento `git push origin feat/x` pasa, la rama está en el remoto y `.push-log`
  lo anota `via: "orden"` con la sesión. Los comandos se leyeron del `transcript_full.jsonl` de la conversación. Con
  el motor anterior, instalado en su banco (19:47-19:48), el mismo par de turnos frena las dos veces —los dos con
  «Lo destraba una persona en el chat»—, no queda registro del chat y la rama no llega.
- La misma sesión real repetida después del cambio de la revisión, el último a código (20:13, banco nuevo): igual, la
  rama llega (`real-706-final.txt`).
- Ronda de la revisión: las dos aserciones nuevas (`rootConversationId` exigido, hija con `agent_id`) en rojo con el
  código anterior a la ronda y en verde con el nuevo (`red-r2-706.txt`); doce mutaciones re-corridas sobre el código
  final —K1 a K8, K10 y las tres nuevas; K9 ya no existe—, todas rojas (`mut-r2-706.txt`).


### Lista de cierre

Lo corrido está en el scratchpad de la sesión: `agy-payload.txt`, `base-706.txt`, `after-706.txt`, `red-head-706.txt`,
`mut-706-K.txt`, `red-r2-706.txt`, `mut-r2-706.txt`, `red-r3-706.txt`, `real-706.txt`, `real-706-final.txt` y `ci-g7.txt`.

1. hecho: línea de base con el motor de HEAD 905e6dde sobre la reproducción del caso y cinco escenarios más, todos en `deny` (`base-706.txt`).
2. hecho: rama `fix/0.125-e2e-cases`, la de la tanda.
3. hecho: `test/wiring/antigravity-chat.test.js` tiene cuatro casos y con HEAD fallan los cuatro (`ctr-706/head-run.txt`, del contraste; `red-head-706.txt` es la primera corrida, con tres); en verde con el cambio. Lo de la revisión, rojo con el código anterior a la ronda y verde después (`red-r2-706.txt`).
4. hecho: diez mutaciones en una copia verde (`ops copy`), restauradas con respaldo y comparadas con diff: nueve rojas —K1 a K8, y K10, que primero sobrevivió y se contestó con una aserción—, y K9, que sobrevivió porque sobraba y se quitó del fuente (`mut-706-K.txt`). Tras la revisión, doce re-corridas sobre el código final —K1 a K8, K10 y las nuevas K11 (hija sin `agent_id`), K12 (hija sin exigir `rootConversationId`) y K13 (registro sin `rootConversationId`)—, todas rojas (`mut-r2-706.txt`), con la prueba anterior a la ronda 3; K11 se re-corrió con la aserción nueva (`red-r3-706.txt`), y la ronda 3 sólo agregó aserciones. Que `allowPush` tampoco destrabe a una hija sale de `push.js` (`if (input.agent_id) block(SUBAGENT)` antes de leer la configuración), sin aserción aparte.
5. hecho: la quita del texto «Lo destraba una persona en el chat» sin nadie a quien preguntarle tiene su aserción de ausencia (`doesNotMatch`), vista en roja con HEAD y con la mutación K6; antes y después lado a lado en `base-706.txt` y `after-706.txt`, escenario 6. La segunda quita, que una conversación hija ya no publica con `.ops-approval`, tiene su aserción por el puente, vista roja sin `agent_id` (K11, `red-r3-706.txt`).
6. hecho: el puente instalado en un banco, sin dobles (`after-706.txt`), y `agy` real; se midió que el freno viejo se fue —la orden y el «dale» pasan— y que el texto viejo ya no sale.
7. hecho: lo que depende del runner se corrió en `agy` 1.5.29: la medición previa, la sesión con el motor nuevo y el control con el anterior (`agy-payload.txt`, `real-706.txt`).
8. hecho: corrieron `-p` encadenado con `-c`, el push con orden, y por el puente el «dale», la continuación, el mensaje repetido y la conversación no raíz; no corrieron una sesión interactiva ni los modos `request-review` y `strict` (Sin probar). La prueba real se repitió después del último cambio a código, a las 20:13 (`real-706-final.txt`).
9. hecho: dos motores (el anterior y el nuevo, cada uno instalado en su banco) y dos conversaciones de `agy`; por el puente, conversaciones distintas por escenario y una raíz distinta de la conversación.
10. hecho: dependientes de `sessionId` y de lo que abre `session_id` recorridos en el «Cierre»: `line-scope.js`, `run.js` → `planningDrift`, `unrecorded.js`, `project-guards.js`, `template/AGENTS.md`, los README del runner y de los hooks, el CHANGELOG y el cierre del 666.
11. hecho: tres pasadas de revisión independiente; la primera halló dos bloqueos (AGENTS.md prometía de más; unrecordedNote en la hija) y opinables, aplicados; la segunda, la quita no declarada del push de la hija, declarada y probada; la tercera, con el contraste, una frase más ancha que el código, corregida.
12. hecho: pasada de comentarios sobre el diff entero: el de `recordMessage` se corrigió para no afirmar sin medir quién abre una conversación no raíz, el de `unrecorded.js` perdió la historia, el de `line-scope.js` dice por qué sigue leyendo `sessionId`, y el de la prueba que repetía el porqué de `grantedIn` se acortó. Tras la revisión: `line-scope.js` dice qué permite quitar la lectura de `sessionId`, `unrecorded.js` nombra la excepción de la conversación hija, y el de `normalize` dice por qué manda `agent_id` y qué no se midió. En la segunda pasada, el de `normalize` nombra también que la hija ya no publica.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` pasa con todo stageado, después de la última edición.
14. hecho: el «Cierre» recorre el resumen, las cinco afirmaciones falsas, la causa raíz, el fix con sus tres puntos y los tradeoffs, también lo que no dejó diff (R10).
15. hecho: dice qué se corrió y qué devolvió, lo que el enunciado no preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y el encabezado, `resuelto-en: 0.126.0`, y entrada en el CHANGELOG de 0.126.0.

**Sin probar:** qué conversación no raíz abre `agy` (un subagente u otra cosa) y si sus herramientas deberían heredar la
confirmación de la raíz, como en Claude; si esa conversación es la que hace el trabajo, que entonces pierde el push
aprobado con `.ops-approval` o `allowPush` y `ops tasks sync` y los demás que publican el árbol de tareas, salvo `claim`, `done` y `review`; una sesión interactiva de `agy` (todo se midió con `-p` y `-c`); el modo
`request-review` y `strict`, en los que el 666 midió que `-p` corta la corrida entera ante un pedido; un `agy` sin
`rootConversationId`. Y una hipótesis de la revisión (su sonda f): si `agy` repitiera un `PreInvocation` con
`invocationNum` 0 en el mismo turno —un reintento del modelo—, contaría como mensaje nuevo y aprobaría lo frenado. No
está medido que `agy` lo haga.
