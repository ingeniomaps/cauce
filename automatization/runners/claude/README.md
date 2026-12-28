# Claude Code

Adaptador nativo mediante `PreToolUse`, `UserPromptSubmit`, `Stop` y `SessionEnd`. Instalar con:

```bash
node tools/ops.js automation install . claude
```

El instalador fusiona la sección `hooks` en `.claude/settings.json` y conserva otras claves. Las reglas
`permissions.deny` `Read(...)` que Cauce sumaba hasta 0.80.0 las retira al reinstalar —las declara
`config.retired` en `manifest.json`— y deja las que el proyecto haya escrito: leer una credencial lo frenan
ahora los guards, y lo que la persona pide en el chat pasa (caso 104). Si ya
existe una versión distinta de un archivo, se detiene sin sobrescribirla para no destruir
personalizaciones del proyecto. También crea `CLAUDE.md` cuando no existe y conserva uno existente.

**Una sesión abierta en una subcarpeta.** Claude Code lee `.claude/settings.json` sólo de la carpeta donde se abre la
sesión —medido con 2.1.325—, así que abierta en una subcarpeta del proyecto no cargaba ningún guard. `install` suma
los mismos hooks al `.claude/settings.local.json` de la raíz git, que sí se lee desde cualquier subcarpeta, con la
ruta absoluta de la instalación, y corren sólo en una sesión abierta debajo de ella: en la instalación misma ya
corren los de `settings.json`, y lo de afuera —la raíz de un monorepo, otra instancia— no es suyo. Lo que la persona
tenga en ese archivo queda; el archivo es de la máquina y va al `.gitignore`. Se escribe sólo si la raíz git es la
carpeta de instalación o la de la instancia —un repositorio de más arriba no es del proyecto—, y no si contiene el
home o si el archivo está versionado. `uninstall` saca sólo las entradas de esa instalación. Un repo de producto
con git propio sigue afuera.

En `.claude/workflows/` deja los cinco recorridos que anuncia —`/onboard`, `/flow`, `/autobuild`,
`/integration-sync` e `/integration-promote`— y cuatro del ciclo de aprendizaje que se invocan igual pero no
figuran en la lista de recorridos: `/agent-eval`, `/flow-eval`, `/agent-propose` y `/agent-promote`. El catálogo de
cargos llega como skills en `.claude/skills/`.

`manifest.json` declara destinos y capacidades. Comprueba todo con
`node tools/ops.js automation doctor . claude`.
Además dice cuántos caracteres de instrucciones carga una sesión abierta en la carpeta del runner, partidos en
los del usuario, los del proyecto y los de Cauce, contra el piso del aviso de Claude Code. Informa, no frena.

En `.claude/agents/` deja dos agentes que `autobuild` usa para lo que no es juzgar. No son cargos ni están
para pedirles trabajo.

`cauce-clerk` corre un comando del CLI y devuelve su salida: leer la cola, reclamar, soltar. Sólo tiene Bash y
no carga las instrucciones del proyecto (`omitClaudeMd`), porque en eso no hay nada que una regla cambie.

`cauce-scribe` escribe en planning lo que el recorrido ya decidió —el WIP, la entrada de `done/`, la compuerta
del hito— y commitea ese estado. Tiene pocas herramientas —archivos, shell y los skills del proyecto— y
**sí carga las instrucciones y las reglas del
proyecto**: lo que redacta sigue lo que la empresa escribió, y eso gana sobre lo que el recorrido dicte.
