---
caso: 768
titulo: `ops work` con Gemini manda `/autobuild`, y Gemini lo instala como `/cauce:autobuild`, así que el comando no se expande
estado: abierto
prioridad: media
version-detectada: 0.127.0
---

# 768 — `ops work` con Gemini manda `/autobuild`, y Gemini lo instala como `/cauce:autobuild`, así que el comando no se expande

**🔴 abierto** · detectado en 0.127.0 (motor en `849f43d8`, sin publicar) · prioridad **media**: con Gemini, la vuelta de
`ops work` depende de que el modelo vaya a buscar el `.toml` por su cuenta. Lo hizo en la única corrida medida, pero no
es lo que el contrato promete. Sube a alta si una corrida de `ops work` con Gemini termina sin seguir `autobuild`.

## Resumen

`ops work` le pasa al runner el pedido fijo `/autobuild --role <rol>`. La instalación de Gemini pone el recorrido en
`.gemini/commands/cauce/autobuild.toml`, y Gemini nombra los comandos de una subcarpeta con su prefijo:
`/cauce:autobuild`. El pedido de `ops work` no coincide con ese nombre. Gemini no lo expande, y el modelo recibe el
texto plano «/autobuild --role build».

## Reproducción

Desde una carpeta vacía fuera de `/tmp`, con Gemini 0.63.0, el mismo mecanismo con un comando mínimo:

```bash
mkdir -p /var/tmp/ns/.gemini/commands/cauce && cd /var/tmp/ns
printf 'description = "x"\nprompt = """\nResponde exactamente con la palabra: EXPANDIDO\n"""\n' \
  > .gemini/commands/cauce/hola.toml
GEMINI_CLI_TRUST_WORKSPACE=true gemini -p "/cauce:hola"
GEMINI_CLI_TRUST_WORKSPACE=true gemini -p "/hola"
```

Y se mira el primer mensaje de usuario de cada sesión, en `$HOME/.gemini/tmp/ns/chats/session-*.jsonl`.

Con Cauce: una instancia sidecar con `automation install gemini`, y `work.launch` con
`["gemini", "--output-format", "json", "-p", "{prompt}", "--allowed-tools", "read_file"]`, y después `ops work`.

## Síntoma

Las dos invocaciones del comando mínimo imprimen `EXPANDIDO`, pero por caminos distintos:

```
/cauce:hola  → user: [{"text": "Responde exactamente con la palabra: EXPANDIDO\n"}]
/hola        → user: [{"text": "/hola"}]
               tools: ['read_file {"file_path": ".gemini/commands/cauce/hola.toml"}']
```

Con `ops work`, en la sesión de Gemini:

```
user: [{"text": "/autobuild --role build"}]
…
tools: read_file {"file_path": ".gemini/commands/cauce/autobuild.toml"}
```

El modelo encontró el `.toml` y lo siguió. Lo que lo llevó ahí fue su exploración del workspace, no el comando.

## Causa raíz

- `engine/cli/work.js:197`, `launchOne`: `const prompt = \`/autobuild --role ${role}\``, igual para todo runner.
- `automatization/runners/gemini/manifest.json:17-18`: instala `commands/cauce/autobuild.toml` en
  `.gemini/commands/cauce/autobuild.toml`. El README de ese runner ya lo nombra `/cauce:autobuild` (línea 13).
- `docs/public-api.md:61-62` promete el pedido `/autobuild --role build` o `--role review` como parte de la API.

Con Claude Code y Codex el comando se llama `/autobuild`. Con Antigravity el README lo nombra `/cauce:autobuild`, pero
en la corrida medida `/autobuild` cargó la skill. Gemini es el único donde el nombre no resuelve.

## Fix propuesto

Que `ops work` arme el nombre del comando según el runner: `/cauce:autobuild` cuando es Gemini, y `/autobuild` en el
resto. La instancia no declara su runner (`runner` en `ops.config.json` trae opciones, no un nombre), así que hay que
decidir de dónde sale. Puede salir del recorrido instalado donde corre `launchOne` (`.gemini/commands/cauce/autobuild.toml`
presente), o de un campo nuevo en `work`. Leerlo del programa de `work.launch` no sirve: puede ser un `env`, un
`timeout` o un script propio.

Alternativas:

- Instalar el `.toml` también en `.gemini/commands/autobuild.toml`, sin prefijo. Evita tocar `ops work`, pero duplica
  el recorrido y pisa un comando propio del proyecto con ese nombre.
- Dejar el pedido como está y documentar que con Gemini el `work.launch` lo envuelva. No hay cómo: el pedido entra
  entero en `{prompt}`, sin forma de cambiarlo.

## Tradeoffs

- El pedido es API pública desde el caso 744 (`docs/public-api.md`). Cambiarlo para Gemini cambia lo que recibe un
  lanzador que lo lea; hay que decirlo en el CHANGELOG y en esa línea.
- Antigravity acepta las dos formas en la corrida medida. Si su nombre oficial es `/cauce:autobuild`, conviene medir si
  `/autobuild` sigue resolviendo en versiones nuevas antes de decidir si también cambia.

## Contexto de descubrimiento

La corrida real del 760 con Gemini 0.63.0, el 2026-12-23: se medía que el marcador `{prompt}` pusiera el pedido en su
lugar. Llegó en su lugar, y la transcripción mostró que Gemini no lo había expandido. La comparación con el comando
mínimo se corrió después, con dos sesiones de Gemini.

## Relacionados

- 744 — `ops work`, y el pedido que le pasa al runner.
- 760 — el marcador `{prompt}`; su cierre registra esta corrida.
- 433 y 516 — corridas con `gemini -p "/cauce:autobuild"` escrito a mano, el nombre que sí resuelve.
