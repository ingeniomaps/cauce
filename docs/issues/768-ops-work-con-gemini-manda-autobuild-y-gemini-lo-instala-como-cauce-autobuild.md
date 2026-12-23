---
caso: 768
titulo: `ops work` con Gemini manda `/autobuild`, y Gemini lo instala como `/cauce:autobuild`, así que el comando no se expande
estado: resuelto
resuelto-en: 0.128.0
prioridad: media
version-detectada: 0.127.0
---

# 768 — `ops work` con Gemini manda `/autobuild`, y Gemini lo instala como `/cauce:autobuild`, así que el comando no se expande

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 (motor en `849f43d8`, sin publicar) · prioridad **media**: con Gemini, la vuelta de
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

## Cierre

Se hizo la primera alternativa del caso, con la recomendación aceptada el 2026-12-23: la instalación de Gemini pone el
mismo `autobuild.toml` también en `.gemini/commands/autobuild.toml`, así que `/autobuild` resuelve. `ops work` y su
pedido, que son API pública, no cambian.

Recorrido del caso:

- **Fix propuesto, que `ops work` arme el nombre según el runner:** se decidió que no. La instancia no declara su runner,
  y detectarlo cambiaba el pedido de la API pública y quedaba ambiguo con dos runners instalados.
- **Alternativa, instalar el `.toml` sin prefijo:** hecho (`automatization/runners/gemini/manifest.json`). Del mismo
  origen, así que no hay dos copias que mantener: `render` sólo reemplaza `{{OPS_DIR}}`, que no depende de dónde queda
  el archivo, y la prueba compara los dos contenidos.
- **Alternativa, «pisa un comando propio del proyecto»:** no lo pisa. `install` ya frenaba ante un archivo ajeno en un
  destino suyo, pero lo trataba como uno de Cauce editado y ofrecía `--force`, que lo borra. Lo encontró la primera
  revisión, y se arregló acá porque este cambio pone un destino en la carpeta del proyecto. `install` y `doctor`
  distinguen ahora, por el registro de entregas, el editado del que no tiene entrada (`engine/automation/occupied.js`).
- **Alternativa, documentar que el lanzador lo envuelva:** descartada en el propio caso, porque no hay cómo.
- **Tradeoff, el pedido es API pública:** no cambia.
- **Tradeoff, Antigravity:** no se tocó: con `/autobuild` su modelo elige el skill, y no instalar uno que se expanda
  fue una decisión (abajo).
- **Prioridad, «sube a alta si una corrida termina sin seguir `autobuild`»:** el arreglo saca la dependencia de que el
  modelo busque el `.toml`, que era la condición.
- **Lo que no se preveía:** el mensaje de `install` y `doctor` para un archivo del proyecto en un destino de Cauce,
  que afecta a cualquier runner y no sólo a este alias. La segunda revisión anotó el límite: una instalación anterior
  al registro (antes de 0.5.1) o que lo perdió llama «del proyecto» a un archivo de Cauce que difiere, y `install`
  sigue nombrando `--force`.

**Probado:**

- **Línea de base:** la prueba nueva, en rojo con el manifiesto anterior (`ENOENT` del alias), y las aserciones del
  mensaje, en rojo con el `install` anterior.
- **Banco real con Gemini 0.63.0** (2026-12-23), una sidecar en `/var/tmp` instalada desde una copia fija del árbol,
  con el pedido exacto de `ops work`, `gemini -p "/autobuild --role build"`, cortado a los 40 s:

  | instalación | primer mensaje que recibe el modelo |
  |---|---|
  | con el alias | «Lee ops/AGENTS.md y ops/planning/PROTOCOL.md completos. Ejecuta el ciclo de autobuild…», con «El pedido de quien lanzó el comando: --role build» |
  | el mismo banco sin el alias (control) | «/autobuild --role build» |

  Antes, con el comando mínimo del caso: con el `.toml` en las dos rutas, `/hola --role build` y
  `/cauce:hola --role build` se expanden con sus argumentos.
- **Mutaciones**, en copias que corrían en verde, con respaldo y `diff`: sin el alias, el alias desde otro origen,
  `install` que trata todo como de Cauce, `doctor` que trata todo como de Cauce, y `doctor` que trata todo como del
  proyecto. Las cinco en rojo.
- **Revisiones independientes:** dos. La primera aprobó con correcciones (el mensaje, arreglado; el listado «se invocan
  como» y `contract`, en «Sin probar»). La segunda aprobó lo que cambió, y sus tres menores se hicieron: el comentario de
  `occupied.js` acotado, y dos casos de prueba (`doctor` con un archivo de Cauce editado, y el freno mixto).
- **Tres huecos de «Sin probar», cerrados después del cierre** (2026-12-23):
  - **Antigravity:** la corrida real del 760 (agy 1.5.31, el pedido exacto de `ops work`) ya lo mide. En su
    `conversations/6ea1d085-….db`, el paso 0 es `/autobuild --role build` y la primera llamada a una herramienta es `read_file` de
    `.agents/plugins/cauce/skills/autobuild/SKILL.md`. Después se midió con agy 1.6.3 en un banco instalado desde
    una copia fija del motor, y no es una expansión: con `--disable-slash-commands` el modelo abre igual primero el
    `SKILL.md`. agy expande `/cauce:autobuild` —el paso 0 trae el skill entero, 4760 bytes de `step_payload` contra 1844,
    y el modelo va
    directo a `AGENTS.md`— y no `/autobuild`. Un skill fuera del plugin, en `.agents/skills/autobuild/`, hace que
    `/autobuild` se expanda, pero esa carpeta la leen también Gemini y Codex, que recibirían un skill de más. Se
    decidió no instalarlo (2026-12-23): con `/autobuild` el modelo eligió el skill en las tres corridas medidas (la del
    760 con 1.5.31, y la normal y la de control con 1.6.3).
  - **El listado de `install`:** el manifiesto de Gemini declara `commands.aliases`, y la línea «y también» lo suma:
    «gemini: y también /autobuild». La prueba de esa línea (`open-session.test.js`) afirmaba que Gemini no sumaba nada,
    y se corrigió; `runners-contract.test.js` exige que cada alias tenga su archivo en la raíz de `commands/`.
  - **`contract`:** `staleArtifacts` cuenta también el destino que falta, así que `staleAdapter` lo nombra y
    `/autobuild` en Claude frena con `adapter-stale` en vez de correr sin un archivo suyo. La revisión buscó artefactos
    que falten tras un `install` correcto y no hay: `install` escribe todos.
  
  Las pruebas se vieron en rojo con el código anterior, y tres mutaciones dan rojo: sin los alias en el listado, sin
  el archivo del alias en el manifiesto, y `staleArtifacts` sin `nuevo`. La revisión independiente aprobó con
  correcciones: dos líneas largas y la comparación exacta del destino del alias, que la mutación mostró floja (pasaba
  con el `cauce/autobuild.toml`).

**Sin probar:** lo que sigue, cada uno con qué lo reabre.

- Que agy siga eligiendo el skill: con `/autobuild` lo decide su modelo, en tres de tres corridas, y no una expansión.
  Lo reabre una corrida de `ops work` con agy que no cargue el recorrido; la salida medida es el skill en
  `.agents/skills/autobuild/`, con el costo de que Gemini y Codex lo vean.
- En un clon sin `install`, `staleAdapter` nombra los workflows de Claude, que no viajan; no frena nada, porque el freno
  vive en uno de ellos. Lo reabre un clon donde eso se lea como un defecto.
- Una vuelta entera de `ops work` con Gemini: se midió la expansión, que es lo que el caso pide, y no una construcción.
  Lo reabre una vuelta de `ops work` con Gemini que no termine el recorrido.

### Lista de cierre

1. hecho: la prueba nueva en rojo con el manifiesto y el `install` anteriores, y el control sin alias en el banco real.
2. hecho: rama `fix/cases-759-762`, la de la tanda que todavía no salió, para que entre en 0.128.0.
3. hecho: `test/wiring/gemini-commands.test.js`, dos pruebas, vistas en rojo y en verde.
4. hecho: cinco mutaciones en rojo en copias en verde, restauradas con `diff`, y tres más de los huecos cerrados.
5. hecho: lo que se reemplaza es el mensaje para un archivo del proyecto; la prueba afirma que ya no dice «fueron
   editados», vista en rojo con el `install` anterior.
6. hecho: banco con Gemini real, con y sin el alias: el texto plano se fue y llega el prompt del recorrido.
7. hecho: la expansión depende del runner y se corrió con Gemini 0.63.0.
8. hecho: «Probado» enumera la base, el banco, las mutaciones y las revisiones; lo que no corrió está en «Sin probar».
   El banco real corrió antes de tocar `install` y `doctor`, y no se repite: la expansión depende sólo del manifiesto y
   del `.toml`, que no cambiaron después. El contraste reinstaló con el código final y el alias salió idéntico.
9. no aplica: no coordina nada entre runners ni raíces; la instalación es por runner.
10. hecho: los consumidores de `runner.artifacts` en `engine/automation/`, `upgrade` y `contract`, revisados por la
    primera revisión; las pruebas que esperan los mensajes viejos (`lifecycle`, `install-shared-folder`) pasan igual.
11. hecho: dos revisiones independientes; la segunda revisó lo que la primera hizo cambiar y aprobó. Una tercera
    revisó los huecos cerrados y sus correcciones se hicieron.
12. hecho: la pasada de comentarios: el de `occupied.js`, acotado por la segunda revisión, y el encabezado de la prueba.
13. hecho: `npm run ci` con todo stageado y las variables del job: exit 0, 2987 pruebas, 214 archivos en su piso.
    La primera corrida pidió el piso de `occupied.js` y subir el de ramas de `automation/index.js` (54 → 78, el mínimo
    de las dos últimas corridas). Repetido con los huecos cerrados: exit 0, 2988 pruebas, 215 archivos en su piso.
14. hecho: este cierre recorre el fix, las tres alternativas, los dos tradeoffs y la condición de la prioridad.
15. hecho: lo corrido, lo que no se preveía y «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y entrada en el CHANGELOG.
