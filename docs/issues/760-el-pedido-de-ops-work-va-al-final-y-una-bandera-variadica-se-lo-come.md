---
caso: 760
titulo: `ops work` agrega el pedido al final de `work.launch`, y si el lanzador termina en una bandera que acepta varios valores el runner no recibe el pedido
estado: resuelto
resuelto-en: 0.128.0
prioridad: media
version-detectada: 0.127.0
---

# 760 — `ops work` agrega el pedido al final de `work.launch`, y si el lanzador termina en una bandera que acepta varios valores el runner no recibe el pedido

**🟢 resuelto en 0.128.0** · detectado en 0.127.0 · prioridad **media**

## Resumen

`ops work` lanza `work.launch` agregándole `/autobuild --role <rol>` como último argumento. En `claude` (2.1.353)
`--allowedTools` y `--disallowedTools` aceptan varios valores. Si una de ellas cierra la lista, el pedido se lee como
un valor más de esa bandera. Hoy `claude` lo detecta y sale con exit 1 sin correr nada. Ni el schema de `work.launch`,
ni `check`, ni el caso 744 lo advierten.

## Reproducción

```bash
D=$(mktemp -d) && cd "$D"
claude --help | grep -E "allowedTools|disallowedTools"
env -u CLAUDE_PROJECT_DIR -u CLAUDECODE claude -p --strict-mcp-config --setting-sources project \
  --max-budget-usd 0.05 --allowedTools Read "Contestá sólo OK" </dev/null; echo "exit $?"
```

## Síntoma

Corrido el 2026-12-21 con Claude Code 2.1.353:

```
  --allowedTools, --allowed-tools <tools...>
  --disallowedTools, --disallowed-tools <tools...>
"Contestá sólo OK" was read as a value of --allowedTools, not as a prompt · put a prompt before --allowedTools, or after -- on its own
Claude Code stopped before granting tools · for a tool list, use one value, such as --allowedTools "Read,Grep"
exit 1
```

Con otra bandera al final (`--output-format text`), el mismo pedido sí se lee como pedido y la corrida arranca.

Sin probar: qué hace `ops work` con esa salida dentro de una vuelta real. Por el cierre del 744, un runner que sale con
exit 1 a los 2 segundos queda como `blocked`. O sea que el error se vería como una parada y no como un lanzador mal
escrito.

## Causa raíz

- `engine/cli/work.js:190`: `spawnSync(launch[0], [...launch.slice(1), `/autobuild --role ${role}`], …)`. El pedido
  va siempre último, sin separador.
- El contrato de `work.launch` (744) no dice dónde va el pedido, y no hay forma de ubicarlo.

## Fix propuesto

Hay dos opciones:

- **Un marcador en la lista**: si `work.launch` trae `{prompt}`, se reemplaza ahí. Si no lo trae, se agrega al final
  como hoy, para no romper los lanzadores ya escritos.
- **Avisar en `check`** cuando el último elemento de `work.launch` es una bandera de las que aceptan varios valores en
  el runner declarado. Necesita conocer las banderas de cada runner, y esa lista se desactualiza.

Recomiendo el marcador, y documentar en el schema y en el plan que el pedido va último si no se usa.

## Tradeoffs

- El marcador agrega una forma más al contrato de 742 y 744, y los lanzadores ya escritos siguen igual.
- `--` antes del pedido no sirve como arreglo general: no todos los runners lo aceptan.

## Contexto de descubrimiento

Lo encontró la sesión que adaptó el lanzador de la primera instancia real para el piloto del 745. Lo evitó cerrando la
lista con `--output-format json`.

## Relacionados

- 744: `ops work` y `work.launch`.
- 742 y 743: el contrato del lanzador.
- 745: el piloto.

## Cierre

Se hizo el marcador. Si `work.launch` trae un elemento que es exactamente `{prompt}`, `ops work` pone ahí el pedido; si
no lo trae, lo sigue agregando al final (`engine/cli/work.js`, `launchOne`). `check` (`engine/config/validate.js`) y
`ops work` rechazan un `{prompt}` repetido o puesto en lugar del programa. Está documentado en el schema de
`ops.config.json`, en `docs/public-api.md`, en el plan y en el CHANGELOG.

Recorrido del caso:

- **Fix propuesto, el marcador:** hecho, con el mismo comportamiento de antes cuando falta.
- **Fix propuesto, el aviso de `check` por la última bandera:** se decidió que no, con la recomendación aceptada el
  2026-12-21: depende de conocer las banderas de cada runner, y esa lista se desactualiza.
- **Fix propuesto, documentar en el schema y en el plan que el pedido va último si no se usa:** hecho. El schema lo
  pidió la primera revisión, porque había quedado sin tocar.
- **Tradeoffs, los lanzadores ya escritos siguen igual:** probado, con la prueba «sin {prompt} el pedido sigue yendo
  al final» y con el motor de `main` en el banco.
- **Tradeoffs, `--` no sirve como arreglo general:** no se usó.
- **Síntoma, lo que hace `ops work` con un runner que sale con exit 1:** se midió en el banco. La corrida queda
  `interrupted` y se cobra la reserva entera (50.000 tokens estimados), y `ops work` para con «no avanzó en la última
  vuelta».
- **Lo que el caso no preveía:** la prueba real mostró que el marcador no alcanza si va justo detrás de los valores de
  una bandera que acepta varios. Con `--allowedTools Read {prompt} --disallowedTools …`, Claude Code 2.1.353 también
  lo leyó como una herramienta, y salió con exit 1. Por eso la documentación dice que `{prompt}` va antes de esas
  banderas. Con `--disallowedTools` al final, el motor anterior hizo que el pedido se leyera como tres reglas de permiso
  («Permission deny rule "/autobuild" matches no known tool») y la corrida salió con exit 1.

**Probado** en el banco `/var/tmp/cauce-bench-759r`, con `claude` 2.1.353 real y `--max-budget-usd 0.30`. Qué pedido
recibió cada sesión se leyó en su transcripción:

| Motor | `work.launch` | Resultado | Pedido recibido |
|---|---|---|---|
| nuevo | `{prompt}` detrás de `--allowedTools Read` | exit 1, «was read as a value of --allowedTools» | ninguno |
| nuevo | `-p {prompt}` antes de las banderas | exit 0, 19.617 tokens | `/autobuild --role build` |
| `main` (`c51efcb9`) | la misma lista | exit 0, 19.217 tokens | `{prompt}` (literal) |
| `main` | termina en `--disallowedTools X` | exit 1, el pedido leído como reglas | ninguno |
| nuevo, motor final | `-p {prompt}` antes de las banderas | exit 0, 104.063 tokens | `/autobuild --role build` |

Los 19.617 y 19.217 son lo que imprimió `ops work` en su momento. El `.run-log` de esas corridas se borró al repetir
el banco, así que sólo el 104.063 se puede contrastar en disco. Esa última vuelta terminó en `blocked` («cobrar no
avanzó»), como se esperaba: en el banco no hay `autobuild` instalado que mueva la tarea.

Mutaciones, sobre el código final, en una copia hecha con `ops copy` que corría en verde antes de mutar (`mut3.py` en
el scratchpad), con respaldo y `diff`: ignorar el marcador, reemplazarlo y además agregar al final, quitar el tope de
marcas y el rechazo como programa en `validate`, y las dos comprobaciones de `launcher()`. Las seis dan rojo.

**Probado después, en Gemini y Antigravity** (2026-12-23), con el motor congelado en `849f43d8` en dos sidecar de un
banco en `/var/tmp`, `{prompt}` puesto antes de otra bandera:

| Runner | `work.launch` | Pedido recibido | Resultado |
|---|---|---|---|
| Gemini 0.63.0 | `gemini --output-format json -p {prompt} --allowed-tools read_file` | `/autobuild --role build` (su `chats/session-…jsonl`) | cortado por un `timeout 180` del banco, sin tokens |
| agy 1.5.31 | `agy --print-timeout 150s --output-format json -p {prompt} --add-dir demo-ops` | `<USER_REQUEST>/autobuild --role build</USER_REQUEST>` (su `conversations/….db`) | exit 0, 113.829 tokens; construyó y dejó la tarea en Review |

En Gemini, `--allowed-tools` acepta varios valores y el pedido llegó entero. Gemini no reconoció `/autobuild`: lo
instala como `/cauce:autobuild` (`.gemini/commands/cauce/`), y leyó el `.toml` a mano para seguirlo. No es del
marcador.

**Sin probar:** Codex con el marcador, que no se corre en esta máquina; lo reabre una instancia que lo use. Y un `{prompt}` dentro de un argumento (`--prompt={prompt}`) no se reemplaza: es un elemento entero a
propósito, y así lo dicen `public-api.md` y el CHANGELOG.

**Borde que cambia:** un lanzador ya escrito que tuviera un elemento literal `{prompt}` antes le pasaba ese texto al
runner, y ahora recibe ahí el pedido. Es la fila de `main` de la tabla; no se conoce ninguno así.

### Lista de cierre

1. hecho: línea de base: «con {prompt} en work.launch el pedido va ahí» en rojo contra el motor anterior (el array
   traía `{prompt}` y el pedido al final), y el banco con el motor de `main`.
2. hecho: rama `fix/cases-759-762`.
3. hecho: la prueba del marcador se vio en rojo y después en verde; las de validación y las de `launcher()`, en verde
   después de verse rojas por mutación.
4. hecho: seis mutaciones, en una copia en verde y sobre el código final; todas rojas y restauradas con `diff`.
5. hecho: no quita nada. Sin marcador, el comportamiento anterior queda probado con la lista exacta, y en el banco el
   motor de `main` y el nuevo se corrieron lado a lado sobre la misma lista.
6. hecho: banco real sin dobles; lo viejo (el literal `{prompt}`, o el pedido comido) y lo nuevo (el pedido recibido)
   se leyeron en las transcripciones.
7. hecho: `claude` 2.1.353 real, con la última versión del código (la última fila de la tabla).
8. hecho: la tabla dice qué combinación corrió con qué motor; lo que no, está en «Sin probar».
9. no aplica: el marcador no coordina nada. Las dos funciones que lanza `ops work` usan la misma lista, y la prueba de
   la vuelta build→review→build sigue en verde.
10. hecho: `work.launch` lo leen sólo `work.js` y `validate.js`; `hooks/config-keys.js` muestra la lista cuando cambia
    y no la interpreta. Se actualizaron el schema, `public-api.md`, el plan y el mensaje de `launcher()`.
11. hecho: las mismas tres pasadas que el 759. La primera marcó el schema y que el comentario afirmaba de más; la
    segunda, dos líneas largas, el mensaje «falta work.launch» con el marcador mal puesto, y una rama sin prueba, que
    ahora la tiene; la tercera aprobó.
12. hecho: los comentarios de `PROMPT`, de `launchOne`, de `validateWork` y de las pruebas, uno por uno. El que decía
    «en cualquier lugar detrás» se acotó a lo medido.
13. hecho: `npm run ci` con todo stageado y las variables del job.
14. hecho: este cierre recorre las tres partes del fix, los dos tradeoffs y lo que el síntoma dejaba sin medir.
15. hecho: lo corrido, lo que no se preveía y la línea «Sin probar».
16. hecho: resuelto en el frontmatter y en el encabezado, `resuelto-en: 0.128.0`, y entrada en el CHANGELOG.
