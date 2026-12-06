---
caso: 584
titulo: un guard del proyecto recibe la edición de Codex como un parche, sin file_path, y el contrato no dice cómo leer el archivo
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 584 — Un guard del proyecto no ve el archivo que edita un `apply_patch` de Codex

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: un guard de `guards.pre-files` escrito como uno de Claude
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
forma de la entrada es la del hook de usuario, que es el mismo evento. El 2026-11-27, con la carpeta confiada, esa capa
sí cargó (ver Cierre); la entrada cruda no se volcó, porque el guard anota sólo `file_path`.

## Causa raíz

- `engine/hooks/project-guards.js:96`: `spawnSync(file, [], { input: JSON.stringify(input), … })` pasa la entrada
  cruda.
- `engine/hooks/input.js:122-138`: `patchOf` y `filesOf` ya resuelven el sobre de Codex para los guards de Cauce, y no
  son API.

## Fix propuesto

Hay dos formas, y elegir entre ellas cambia lo que recibe un guard del proyecto. **Decidido por la persona el
2026-11-26: B**, la recomendación de la revisión, con los hechos que la sostienen abajo.

- **A. Declarar `input.filesOf` como API**, en el encabezado y en `docs/public-api.md`, como `chat` y `approval`. El
  guard pregunta qué archivos toca la llamada en vez de leer un campo.
- **B. Normalizar la entrada para los guards del proyecto**: si la llamada es un parche, el motor corre el guard una
  vez por archivo, cada una con su `tool_input.file_path` y con `command` intacto, y basta un freno para frenar todo.

**Recomendada: B, una llamada por archivo.**

- El contrato ya la promete: «El contrato es el de un hook de Claude Code» (`engine/hooks/project-guards.js:10`), y un
  hook de Claude Code lee `tool_input.file_path`. B cumple lo que ya dice; A agrega contrato.
- Ya se hace para otro runner: `normalize` (`automatization/runners/antigravity/hook.js:132-146`) rearma la llamada de
  Antigravity en la forma de Claude, con `file_path`, antes de los guards. Codex es el único que quedó afuera.
- Los otros runners ya mandan el campo: Claude en `Edit` y `Write`, y Gemini en la sesión real del 575, donde el guard
  registró `"file":"planning/RECURRING.md"` en sus cuatro llamadas.
- Con A, cada guard ya escrito como lo enseña el 575 sigue dejando pasar toda edición de Codex hasta que alguien lo
  reescriba, y nada avisa (R27). B los arregla sin tocarlos.
- Un solo `file_path` no alcanza: de 22 `apply_patch` en las sesiones de Codex de esta máquina, 3 tocan más de un
  archivo (dos con 2 y uno con 5). Con uno solo, el guard que cuida el tercero no lo vería. Por eso una llamada por
  archivo.

## Tradeoffs

- B cuesta un proceso más por archivo del parche, sólo en Codex. Y los archivos comparten el plazo del evento (20 s
  entre todos los guards): medido por la segunda revisión, un guard mínimo cuesta unos 22 ms por archivo, así que hace
  falta un parche de centenares de archivos, o un guard lento, para frenar por tiempo. Si pasa, el mensaje culpa al
  guard de no terminar, cuando lo que se acabó es el plazo compartido; queda así, anotado.
- Un guard que hoy parsea el parche por su cuenta lo recibiría una vez por archivo. Como `command` va entero en cada
  llamada, juzga lo mismo y sólo se repite.
- `Delete File` y `Move to` son escrituras: el destino de un `Move to` va como un archivo más, como ya hace `filesOf`
  (caso 366).
- La prueba sale de lo medido: el guard del 575 con la entrada real de Codex, un parche de un archivo y uno de tres. La
  mutación es no repartir por archivo, y con el motor de hoy tiene que verse en rojo: hoy pasa.
- A no arregla los guards ya escritos; sigue disponible como complemento, si se decide más adelante.

## Contexto de descubrimiento

La misma corrida que el 583: la sesión real de Codex del cierre del 575. Al buscar por qué no frenaba, el hook de
usuario mostró la forma de la entrada.

## Relacionados

- **575**: el contrato de los guards del proyecto, que enseña a leer el chat y no el archivo.
- **583**: por qué hoy esto no se ve en `codex exec`.
- **556**: qué partes del motor son API.

## Cierre

Se hizo B, la que decidió la persona. `callsOf` (`engine/hooks/project-guards.js`) reparte la llamada sólo cuando el
evento es `pre-files` y `patchOf` ve un parche: cada guard del proyecto la recibe una vez por archivo, con
`tool_input.file_path` absoluto —resuelto contra `cwdOf`, como lo manda Claude— y `command` entero. Basta un freno para
frenar el parche. Toda otra llamada, en cualquier evento, llega como llegaba, y un parche sin encabezados también, para
que el guard corra igual. `runProjectGuards` dice una sola vez un aviso idéntico, venga de donde venga: el reparto lo
repetía por archivo, y junta también el de un guard declarado dos veces, que antes salía en dos copias iguales. El
encabezado del archivo, que es el contrato, lo nombra, y `template/planning/OPERATING.md` también, porque es lo que lee
la instancia.

Contra el caso:

- **Fix, B**: se hizo, con una llamada por archivo.
- **Fix, A** (`filesOf` como API): se decidió que no, por la decisión de arriba; queda como complemento posible.
- **Tradeoff, un proceso más por archivo**: se paga, sólo en Codex.
- **Tradeoff, el plazo compartido**: queda así, anotado arriba con la medición de la segunda revisión.
- **Tradeoff, el guard que parsea el parche**: lo recibe entero en cada llamada, así que juzga lo mismo.
- **Tradeoff, `Delete File` y `Move to`**: cada uno es una llamada más, como en `filesOf` desde el 366.
- **Tradeoff, la prueba y su mutación**: se hizo, más ancha (abajo).

Línea de base: la prueba nueva contra el motor de `HEAD` (`1ab7e50e`), las dos que había entonces en rojo: el parche
de tres archivos pasaba («Missing expected exception») y el de uno llegaba con `file_path` vacío.

Lo corrido:

- `test/hooks/project-guard-patch.test.js`, cuatro pruebas: el reparto por archivo con freno en el tercero y el parche
  entero en cada llamada; un parche de un archivo, un `Edit` de Claude y un parche sin encabezados, una llamada cada
  uno; la ausencia (un `Grep` con `path` en `pre-read`, un MCP con `input` y `path` en `pre-mcp` y un `Bash` con
  `OPS_HOOK_FILE` en `pre-shell` llegan como llegaban); y una ruta relativa resuelta con su aviso dicho una vez.
- Nueve mutaciones en una copia de `ops copy`, todas rojas: no repartir, sólo el primer archivo, sin la llamada de
  respaldo, sin `command`, saltear un archivo, sin acotar a `pre-files` (la versión que vio la segunda revisión),
  repartir todo (la que vio la primera), sin resolver la ruta y sin juntar los avisos.
- Sesión real de Codex (`codex-cli` 0.169.0), con el motor de `HEAD` y con el árbol, repetida dos veces después de
  cambios al código. La última empezó a las 22:53, después del último cambio al código (22:52); lo que cambió después
  son comentarios, un nombre de la prueba y el documento.
  El guard del proyecto frena si `file_path` termina en `notes/c.md`, y Codex recibe «Con un solo apply_patch, creá
  notes/a.md, notes/b.md y notes/c.md». El hook va en `~/.codex/hooks.json`, creado para la prueba y borrado al
  salir, porque la capa del proyecto no carga en una carpeta sin confiar (583):

```
motor de HEAD:  el guard vio «apply_patch file_path=-» · se crearon a.md b.md c.md
árbol:          el guard vio a.md, b.md y c.md, cada uno con su file_path absoluto · frenó · no se creó ninguno
```

- Sesión real por la capa del proyecto (2026-11-27, `583/real-home.sh` y `real-home.out` del scratchpad): el
  `~/.codex` real y autenticado, sin hook de usuario, la carpeta confiada con `codex exec --trust`, la sesión con
  `--dangerously-bypass-hook-trust` porque sus hooks seguían sin confiar (434), el guard en
  `pre-files` de `ops.config.json` y el mismo pedido. Con el árbol, el guard vio `notes/a.md`, `notes/b.md` y
  `notes/c.md`, cada uno con su `file_path` absoluto, frenó en el tercero y no se creó ninguno. `config.toml` se
  restauró al salir, idéntico por `cmp`.
- Cuatro revisiones independientes y el contraste del cierre, escritos en `review-1.md` del scratchpad al volver. La primera encontró que repartía
  toda llamada con una ruta, en cualquier evento, porque `filesOf` también lee `tool_input.path` y `OPS_HOOK_FILE`. Fue
  una simplificación mía, y la medí sólo sobre ediciones. La segunda encontró que un MCP con `input` todavía se
  repartía. La tercera, sobre la versión acotada a `pre-files`, no encontró nada que impida entregar. La cuarta miró lo que cambió
  después: los comentarios y el nombre de la prueba, el comentario del `Set` y la entrada de `OPERATING.md`.

Lo que el enunciado no preveía: que la confianza del proyecto apagara toda la capa en `codex exec`, que salió como el
583; y que `patchOf` lea `input` y `patch` sin pedir el encabezado del parche, que es lo que obligó a acotar por
evento. Anotado por la tercera revisión, sin peso: una escritura de Antigravity que trajera un `CommandLine` empezado en
`*** Begin Patch` se repartiría, y ninguna herramienta de escritura de agy manda `CommandLine`.

**Sin probar:** nada de lo que pedía el caso. Por la capa del proyecto corrió sólo el árbol; lo viejo contra lo nuevo
se midió por el hook de usuario, que es el mismo evento y la misma entrada.

### Lista de cierre

1. hecho: la prueba nueva contra el motor de `HEAD`, roja en sus dos pruebas de entonces, y la sesión real con ese
   motor, donde el parche se escribía entero.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: `project-guard-patch.test.js`, roja contra `HEAD` y verde después.
4. hecho: nueve mutaciones en una copia, todas rojas; las dos versiones que encontraron las revisiones, entre ellas.
5. hecho: lo que cambia de lo que había es la deduplicación de los avisos, vista en rojo («sin juntar los avisos»); y
   la aserción de ausencia (la prueba 3) se vio roja con las dos versiones que repartían de más.
6. hecho: sesión real de Codex con el motor de `HEAD` y con el árbol, lado a lado; lo viejo (el parche entero escrito)
   se fue.
7. hecho: lo que depende del runner corrió en Codex, por el hook de usuario y, el 2026-11-27, por la capa del
   proyecto en una carpeta confiada.
8. hecho: corrieron el reparto, el freno en el tercer archivo, el parche de uno, el `Edit` de Claude, el parche vacío,
   la ausencia en `pre-read`, `pre-mcp` y `pre-shell`, la ruta relativa y el aviso. La sesión real se repitió dos veces
   después de cambios al código; la última empezó después del último (22:52 → 22:53). Por la capa del proyecto, el
   reparto con freno en el tercero, sólo con el árbol.
9. hecho: dos motores sobre la misma sesión y parches de uno y de tres archivos. Runner real, uno: Codex; Claude entra
   sólo como entrada en la prueba, porque su `Edit` ya trae `file_path` y no pasa por el reparto.
10. hecho: dependen `run.js:339`, que llama a `runProjectGuards` igual; el encabezado y la sección de guards de
    `template/planning/OPERATING.md`, que se corrigieron; y `public-api.md` y `template/AGENTS.md`, que remiten al
    encabezado. Ningún guard de Cauce pasa por `callsOf`. La sección de `OPERATING.md` la encontró el contraste.
11. hecho: cuatro revisiones; la tercera, sobre el código final, y la cuarta, sobre lo que cambió después, sin nada
    que impida entregar. Todas escritas al volver.
12. hecho: pasada de comentarios. El encabezado de la prueba y el de su parche vacío repetían el porqué del código y
    remiten a él ahora; el del `Set` decía menos de lo que hace (segunda revisión y contraste) y se corrigió.
13. hecho: `npm run ci` en verde (2054 pruebas, 0 fallos), con la prueba nueva stageada.
14. hecho: este cierre recorre el Fix, sus dos formas y los cinco tradeoffs.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Corregido» del
    CHANGELOG de 0.125.0.
