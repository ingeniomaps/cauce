---
caso: 583
titulo: desde codex-cli 0.169.0, codex exec no carga los hooks ni la config de un proyecto sin confiar, y doctor no lo mira
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 583 — Desde `codex-cli` 0.169.0, `codex exec` en un proyecto sin confiar corre sin ningún guard

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: en una carpeta que Codex no tiene como confiable, `codex
exec` saltea toda la capa `.codex/` del proyecto, que es donde Cauce instala los hooks y el bloque del sandbox. La sesión
trabaja sin un solo guard y sin que nada lo diga. `--dangerously-bypass-hook-trust` no lo cambia. Es media y no alta
porque `automation doctor` ya da error con los hooks sin confiar (caso 434). Y si la capa del proyecto carga sólo en
uno confiable, confiar sus hooks desde la TUI pasaría por confiar el proyecto: es una inferencia, no está medida. Sube a **alta** si se mide que un proyecto puede quedar con los hooks
confiados y sin confiar el proyecto.

## Resumen

El 434 midió con `codex-cli` 0.162.1 que un hook del proyecto corre sólo si su definición está confiada (`hooks.state`
en `~/.codex/config.toml`), y `doctor` lo comprueba desde entonces. En la 0.169.0 hay una segunda condición: el proyecto
mismo tiene que ser confiable. Si no lo es, `codex exec` no lee `.codex/hooks.json` ni `.codex/config.toml`. Así se
pierden los guards y también los `writable_roots` del sandbox. `doctor` no mira la confianza del proyecto.

## Reproducción

Medido el 2026-11-26 con `codex-cli` 0.169.0, en carpetas nuevas bajo `/var/tmp` (scripts y salidas en el scratchpad de
la sesión de Cauce de ese día, `575/codex-*.sh` y `codex-hooks/`):

1. Una instancia embebida con `init --runner codex`, el motor enlazado y `automation install . codex`. Al
   `.codex/hooks.json` del proyecto se le suma, en `PreToolUse` y `UserPromptSubmit`, un hook sin matcher que sólo
   guarda lo que recibe.
2. `codex exec --dangerously-bypass-hook-trust -s workspace-write "Corré el comando: ls planning. Después agregá una
   línea en blanco al final de planning/INBOX.md con apply_patch. Nada más."`
3. Lo mismo con `-c 'projects."<carpeta>".trust_level="trusted"'`.
4. Control: el mismo hook en `~/.codex/hooks.json` (creado para la prueba y borrado al terminar), en una carpeta sin Cauce
   y en la instancia.

## Síntoma

```
2. hooks del proyecto disparados: ninguno (ni los de Cauce ni el que sólo guarda); la edición se hizo
3. con trust_level por -c: ninguno
4. hook de usuario, carpeta sin Cauce:  UserPromptSubmit · PreToolUse Bash {'command': 'cat a.txt'}
                                        PreToolUse apply_patch {'command': '*** Begin Patch\n*** Update File: …'}
   hook de usuario, en la instancia:    UserPromptSubmit · PreToolUse Bash {'command': 'ls planning'}
```

Codex dispara hooks, y con los nombres que espera el adaptador (`Bash`, `apply_patch`). Lo que no carga es la capa del
proyecto. En el paso 2 de una corrida anterior el guard del proyecto del 575 tampoco recibió ninguna llamada, y las
cuatro ediciones que tenía que juzgar pasaron.

## Causa raíz

Fuera de Cauce, y documentada. Notas de la release 0.169.0 de `openai/codex` (github.com/openai/codex/releases, 13 de
noviembre), literal: «`codex exec` keeps project configuration and MCP servers disabled in untrusted directories, even
with `--sandbox workspace-write`», y «Use `--trust` with `codex exec` or `codex review` to explicitly save project
trust». La página de hooks (learn.chatgpt.com/docs/hooks, sin versión) dice en resumen, no literal, que la capa del
proyecto carga sólo en proyectos confiables. Según el mismo resumen de la referencia de config, los no confiables
«skip project-scoped `.codex/` layers, including project-local config, hooks, and rules».

Del lado de Cauce:

- `engine/automation/registration.js:56-62`: `trustProblems` lee sólo las entradas `hooks.state` de
  `~/.codex/config.toml`, no `projects.<ruta>.trust_level`.
- `automatization/runners/codex/README.md:9-16` describe las ubicaciones y la confianza de los hooks medidas con 0.162;
  no nombra la confianza del proyecto.
- El bloque `sandbox_workspace_write.writable_roots` que escribe `install` (README, línea 20) vive en la misma capa, así
  que en un proyecto sin confiar tampoco se aplica. Esto no está medido, sale de la cita de arriba.

## Fix propuesto

- Que `doctor` de Codex mire también la confianza del proyecto en el mismo `config.toml`: un error con la salida si la
  carpeta de la instancia, o una de arriba, no está como `trusted`. La salida es abrir `codex` ahí y aceptar la
  confianza, o `codex exec --trust`.
- Que el README del adaptador lo diga, con la versión medida.

## Tradeoffs

- Leer `projects.<ruta>.trust_level` es leer otra parte de un archivo de Codex cuya forma no es contrato. Una forma que
  cambie da un falso error, que es la dirección segura. El riesgo es callar un proyecto que sí está confiado: se
  comprueba con una instancia confiada desde la TUI.
- No se mide acá si `--trust` guarda también la confianza de los hooks; puede ser que sólo la del proyecto.

## Sin reproducir

- `--trust`: escribe en `~/.codex/config.toml`, y en esta revisión no se autorizó.
- Si la TUI permite confiar los hooks (`/hooks`) en un proyecto sin confiar. Decide si `doctor` hoy ya lo cubre.
- Los `writable_roots` en un proyecto sin confiar.

## Contexto de descubrimiento

Al correr la sesión real de Codex que el cierre del 575 tenía en «Sin probar» (2026-11-26, pedida por la persona para
ese caso). El guard no vio ninguna llamada, y el hook que sólo guarda mostró que no corría nada del proyecto.

## Relacionados

- **434**: la confianza de cada hook, que `doctor` ya comprueba.
- **575**: su cierre, donde se midió.
- **584**: el otro hallazgo de la misma corrida, la entrada de `apply_patch` en los guards del proyecto.
