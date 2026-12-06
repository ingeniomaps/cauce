# Gemini CLI

Adaptador conservado para Gemini Code Assist Enterprise/Standard, Google Cloud y autenticación mediante
API keys. Para cuentas individuales y proyectos Google nuevos usa el runner `antigravity`.

Adaptador mediante configuración de proyecto, `GEMINI.md`, checkpointing y comandos personalizados. Instalar con:

```bash
node tools/ops.js automation install . gemini
```

Instala `.gemini/settings.json`, el contexto raíz `GEMINI.md` y los comandos `/cauce:onboard`,
`/cauce:flow`, `/cauce:autobuild`, `/cauce:integration-sync` y `/cauce:integration-promote`, más el
catálogo de cargos como skills en `.agents/skills/`, la carpeta que Gemini CLI lee como alias de
`.gemini/skills/` y que comparte con Codex: con los dos instalados hay un solo puntero por cargo. Una
instalación anterior a 0.107.0 los tenía en `.gemini/skills/`; reinstalar quita los que generó Cauce.

Antes vivían bajo `/ops:` y eran tres: el arranque y el recorrido de equipo le llegaban sólo como prosa,
así que alguien que venía de otro runner los buscaba en la lista y no estaban. Si actualizás una
instalación vieja, `.gemini/commands/ops/` queda huérfano y se borra a mano.

Gemini CLI tiene hooks nativos y el adaptador los usa: `BeforeTool`, `BeforeAgent`, `AfterAgent` y `SessionEnd` en
`.gemini/settings.json`, declarados en `manifest.json`. Sólo corren si la carpeta está marcada como
confiable —`GEMINI.md` explica qué avisa Gemini cuando no lo está—. `read_file` pasa por
`guard-secrets-read.sh`, que frena leer una credencial; un `cat` por `run_shell_command` lo frena
`secrets-shell`, en el grupo de shell.
`BeforeAgent` registra el mensaje de la persona, para que lo que pidió en el chat pase sin aprobarlo a
mano; Gemini no le pasa a cada herramienta de qué mensaje viene, así que ahí vale el último.

Comprueba la instalación con `node tools/ops.js automation doctor . gemini`.
