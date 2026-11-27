---
caso: 584
titulo: un guard del proyecto recibe la edición de Codex como un parche, sin file_path, y el contrato no dice cómo leer el archivo
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 584 — Un guard del proyecto no ve el archivo que edita un `apply_patch` de Codex

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: un guard de `guards.pre-files` escrito como uno de Claude
Code lee `tool_input.file_path`. En Codex, la edición llega como `apply_patch` con sólo `command`, el parche entero, así
que el guard no ve ningún archivo y deja pasar. Los guards de Cauce sí lo ven, porque `filesOf` lee el parche. El de
la empresa no tiene cómo, salvo que parsee el parche por su cuenta. Es media porque el 583 hoy tapa todo en
`codex exec`; con el proyecto confiado, esto es lo siguiente que falla.

## Resumen

`engine/hooks/project-guards.js` corre los guards del proyecto con la entrada del runner tal como llega, y su encabezado
(línea 11) dice que va «ya normalizada en Antigravity», o sea que en los demás no. Para una edición de Codex eso es
`{"tool_name":"apply_patch","tool_input":{"command":"*** Begin Patch\n*** Update File: <ruta>…"}}`. El encabezado
documenta qué partes del motor son API (`chat`, `approval`, caso 556), y no nombra cómo saber qué archivos toca una
llamada.

## Reproducción

Medido el 2026-11-26 con `codex-cli` 0.169.0. Un hook en `~/.codex/hooks.json` (creado para la prueba y borrado al
terminar) que guarda lo que recibe, en una carpeta con `a.txt`:

```
codex exec --dangerously-bypass-hook-trust -s workspace-write "Con apply_patch, cambiá la palabra uno por dos en a.txt. Nada más."
```

## Síntoma

```
PreToolUse Bash ['command'] {'command': 'cat a.txt'}
PreToolUse apply_patch ['command'] {'command': '*** Begin Patch\n*** Update File: /var/tmp/codex-hook-edit/plain/a.txt\n@@\n-uno\n+dos\n*** End Patch'}
```

`tool_input` trae una sola clave, `command`. El guard de la sonda del 575, que filtra por
`(input.tool_input || {}).file_path`, recibiría `''` y saldría en 0.

No reproducido por la entrada de un hook del proyecto, porque en `codex exec` sin confiar esa capa no carga (583). La
forma de la entrada es la del hook de usuario, que es el mismo evento.

## Causa raíz

- `engine/hooks/project-guards.js:96`: `spawnSync(file, [], { input: JSON.stringify(input), … })` pasa la entrada
  cruda.
- `engine/hooks/input.js:117-140`: `patchOf` y `filesOf` ya resuelven el sobre de Codex para los guards de Cauce, y no
  son API.

## Fix propuesto

Hay dos formas, y elegir entre ellas cambia el contrato de los guards del proyecto. Se pregunta antes de construir.

- **Declarar `input.filesOf` como API**, en el encabezado y en `docs/public-api.md`, como `chat` y `approval`. El guard
  pregunta qué archivos toca la llamada en vez de leer un campo.
- **Normalizar la entrada para los guards del proyecto**, agregando `tool_input.file_path` (o una lista) cuando la
  llamada es un parche, como ya pasa con Antigravity. Un guard escrito para Claude Code anda sin cambios. Lo malo es que
  un parche que toca varios archivos no entra en un solo `file_path`.

## Tradeoffs

- La primera no arregla los guards ya escritos; la segunda sí, para el caso de un archivo.
- Normalizar cambia lo que recibe un guard que ya parsea el parche: no lo rompe, y le suma un campo.

## Contexto de descubrimiento

La misma corrida que el 583: la sesión real de Codex del cierre del 575. Al buscar por qué no frenaba, el hook de
usuario mostró la forma de la entrada.

## Relacionados

- **575**: el contrato de los guards del proyecto, que enseña a leer el chat y no el archivo.
- **583**: por qué hoy esto no se ve en `codex exec`.
- **556**: qué partes del motor son API.
