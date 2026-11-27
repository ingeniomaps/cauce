---
caso: 583
titulo: desde codex-cli 0.169.0, codex exec no carga los hooks ni la config de un proyecto sin confiar, y doctor no lo mira
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 583 — Desde `codex-cli` 0.169.0, `codex exec` en un proyecto sin confiar corre sin ningún guard

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: en una carpeta que Codex no tiene como confiable, `codex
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

## Cierre

`automation doctor` de Codex comprueba también la confianza del proyecto: `projectTrustProblems`
(`engine/automation/registration.js`) busca en el `config.toml` de Codex una tabla `[projects."<ruta>"]` con
`trust_level = "trusted"` para lo que Codex acepta, y si no está da error con la salida, `codex exec --trust`. El
manifiesto de Codex declara esa salida (`hookTrust.project`), el README del adaptador lo explica y el CHANGELOG lo
cuenta. El `AGENTS.md` que el adaptador instala en la instancia lo dice también.

Lo que Codex acepta se midió con el binario (`codex-cli` 0.169.0) y un `CODEX_HOME` propio, sin credenciales: el hook
de `UserPromptSubmit` corre antes de la llamada al modelo, que sale sin autenticar y vuelve con 401, así que no costó
nada ni tocó `~/.codex`. Vale la carpeta donde vive `.codex/` o la raíz git que la contiene, y en un worktree también
el repo principal; siempre por la ruta real. No valen una carpeta de más arriba ni la ruta de un enlace, y con dos
entradas basta una confiada. `codex exec --trust` escribe la raíz git, o la carpeta si no hay git, y en un worktree el
principal. La TUI, al aceptar «Trust this folder?», escribe la misma tabla: lo midió el contraste del cierre con un home
propio y una clave falsa, y `doctor` dejó de dar el error del proyecto.

Contra el caso:

- **Fix, que `doctor` mire la confianza del proyecto**: se hizo distinto. El caso decía «la carpeta de la instancia, o
  una de arriba», y medirlo mostró que una de arriba no cuenta: aceptarla habría sido un falso «operativo». Se acepta lo
  que Codex acepta, que es más angosto y también incluye el principal de un worktree.
- **Fix, el README**: se hizo, con lo medido y, aparte, lo que sale sólo de las notas de la release.
- **Tradeoff, leer una forma que no es contrato**: se paga. Otra forma de escribir la tabla da el error, que es la
  dirección segura. Lo que pedía comprobar, una instancia confiada desde la TUI, se midió: la TUI y `codex exec --trust`
  escriben la misma tabla, y es la que `doctor` lee.
- **Tradeoff, si `--trust` guarda también la confianza de los hooks**: no la guarda. Medido el 2026-11-27 con el
  `~/.codex` real y sin `--dangerously-bypass-hook-trust` (`583/real-home-nobypass.sh` y `.out` del scratchpad):
  `--trust` agregó sólo la tabla `[projects."<banco>/inst"]` con `trust_level = "trusted"`, nada en `hooks.state`; un hook del proyecto
  que anota cada `UserPromptSubmit` no corrió ni en esa sesión ni en la siguiente; y `doctor` pasó de dos errores a uno,
  los hooks sin confiar (cinco: los cuatro de Cauce y el de la sonda). Que el hook no corriera se lee como sin confiar
  por el control de `583/real.sh`, donde el mismo hook corre después de `--trust` con los hooks anotados. `config.toml` se restauró idéntico por `cmp`. Por eso `doctor` sigue pidiendo las dos
  cosas por separado (casos 434 y este).
- **Sin reproducir, `--trust`**: se midió, en el home propio.
- **Sin reproducir, la TUI**: se midió que confiar la carpeta desde la TUI escribe la tabla del proyecto (arriba). No
  se midió si `/hooks` confía los de un proyecto sin confiar, y ya no decide nada: `doctor` mira la confianza del
  proyecto aparte.
- **Sin reproducir, los `writable_roots`**: no se midió; el README lo marca como lo que dicen las notas de la release.

Línea de base: `583/baseline.js` del scratchpad con el motor de `HEAD` (`be2f960d`). Con los hooks confiados y el
proyecto sin confiar, `registrationProblems` devolvía `[]`, y `doctor` daba «adaptador operativo».

Lo corrido:

- `test/wiring/registration.test.js`: la prueba de los hooks pide ahora también el proyecto, y una prueba nueva cubre
  lo medido: la carpeta, la raíz git, la de arriba, `untrusted`, una tabla vacía seguida de otra, las líneas
  comentadas, el enlace por la ruta real y por la suya, el worktree con `commondir` relativo y absoluto, un `.git` sin
  `gitdir:` o con el principal borrado, dos entradas en conflicto, `hooks.json` ausente y un `config.toml` ilegible.
  Contra el motor de `HEAD` fallan tres pruebas, contando `instance.test.js`; pasa también con un temporal que es un
  enlace.
- Dieciséis mutaciones en una copia de `ops copy`, todas rojas (`583/mutate.py`, `mutate.out`).
- De punta a punta con el binario (`583/real.sh`), repetido sobre el código final:

```
1. hooks anotados, proyecto sin confiar    HEAD: «adaptador operativo» · árbol: «no es un proyecto confiado»
2. codex exec sin --trust                   el hook del proyecto no corre
3. codex exec --trust                       corre, y escribe [projects."…/inst"] trust_level = "trusted"
4. doctor                                   calla, con los dos motores
5. codex exec otra vez, sin --trust         corre
6. un worktree de la instancia              doctor da el error; --trust escribe el principal; doctor deja de darlo
```

Los hooks del paso 1 tienen sus entradas en `hooks.state`, con un hash inventado, y los hace correr
`--dangerously-bypass-hook-trust`: lo medido es que ni así corren sin el proyecto confiado. En el paso 6, `doctor`
sigue con otros dos errores, con los dos motores: el bloque del sandbox (anotado abajo) y `hooks.json` divergente, que
sale de la sonda, que le agrega un hook.

- Con el `~/.codex` real y autenticado (2026-11-27, `583/real-home-doctor.sh` y `.out` del scratchpad), una instancia
  nueva en `/var/tmp`, y `config.toml` restaurado al salir, idéntico por `cmp`:

```
antes de confiar   motor anterior: 1 error, los hooks sin confiar (434)
                   árbol: 2 errores, «no es un proyecto confiado» y los hooks sin confiar
codex exec --trust agrega una sola tabla, [projects."<banco>/inst"], y no quita nada
después            los dos motores: 1 error, los hooks sin confiar
```

  En otra instancia confiada igual (`583/real-home.sh`), corrieron después las sesiones del 584 y del 575 con
  `--dangerously-bypass-hook-trust`, porque sus hooks seguían sin confiar (434), y los hooks del proyecto dispararon.
  Ahí se leyó también la línea de la tabla nueva: `trust_level = "trusted"`.

- Seis revisiones independientes, escritas al volver en `review-1.md` del scratchpad. Encontraron:
  - la ruta del enlace aceptada, que Codex no acepta;
  - el worktree, que daba error después de seguir la salida del mensaje;
  - el `config.toml` ilegible, que se leía como sin confiar;
  - las pruebas, que dependían de un temporal sin enlace;
  - cuatro mutaciones sobrevivientes;
  - dos ramas que no se podían observar y se quitaron.

  La sexta, sobre el código final, no encontró nada que impida entregar.

Lo que el enunciado no preveía:

- Sin `</dev/null`, `codex exec` lee la entrada estándar: con una tubería abierta imprime «Reading additional input from
  stdin...», se corta por tiempo y el hook no corre (sonda del contraste). Dos corridas de la sonda salieron vacías
  por eso, y se repitió todo con la entrada cerrada.
- Fuera de un repositorio git, `codex exec` se niega a correr aunque la carpeta esté confiada, salvo con
  `--skip-git-repo-check`. El README lo dice.
- `npm run ci` encontró tres dependientes: `test/instance/instance.test.js`, que esperaba un solo error de `doctor` en
  una instalación nueva y ahora son dos; una regex de varias líneas con `\s`; y un comentario de prueba que copiaba el
  del código.

Lo anotado, sin caso:

- En un worktree, `doctor` da además que el bloque del sandbox «quedó viejo», también con el motor de `HEAD`. Es
  anterior a este cambio, y es otra pregunta: cómo se abre `.git` cuando es un archivo.
- No está medido qué acepta Codex en el worktree de un repo bare ni en un submódulo.
- Una cadena multilínea de TOML que contenga la tabla daría un falso «operativo». Es artificial.
- El aviso fijo que imprime `install` (`engine/cli/wiring.js`) sigue nombrando sólo `/hooks`; `doctor` completa lo que
  falta.
- `!trust.project` no se puede observar: hoy sólo Codex declara `hookTrust`.
- Sobrevive una mutación artificial: comparar el encabezado por prefijo en vez de entero.
- El título y el resumen dicen «desde la 0.169.0», y sólo se midió esa versión: que la 0.162.1 cargara un proyecto sin
  confiar no consta. Los textos que viajan dicen «con la 0.169.0».

**Sin probar:** nada de lo que pedía el caso. La sesión autenticada con el `config.toml` real corrió el 2026-11-27, con
permiso para escribirlo y restaurarlo.

### Lista de cierre

1. hecho: `583/baseline.js` con el motor de `HEAD`, que devolvía `[]`; y `doctor` de `HEAD` en «adaptador operativo»
   en la corrida de punta a punta.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: las pruebas rojas contra `HEAD` (tres con las de hoy, contando `instance.test.js`; `583/red.txt` es de una
   versión anterior) y verdes después.
4. hecho: dieciséis mutaciones en una copia, todas rojas; las que sobrevivieron en el camino sumaron un caso o se
   quitaron. Queda una artificial, anotada.
5. hecho: no quita nada de lo que había; el cambio de quién hace qué es `instance.test.js`, con la salida de antes y
   la de después (uno y dos errores).
6. hecho: el binario de Codex en un home propio, con el motor de `HEAD` y con el árbol lado a lado; lo viejo (el
   «operativo» sin confiar) se fue.
7. hecho: lo que depende de Codex corrió con su binario, `exec` y la TUI, en un home propio. La sesión autenticada con
   el home real corrió después, con permiso para escribir `~/.codex/config.toml` y restaurarlo.
8. hecho: corrieron la carpeta, la raíz git, la de arriba, sin git, el enlace, el worktree, el conflicto, `--trust` y
   `doctor` antes y después. La corrida de punta a punta se repitió tras cada cambio al código, la última sobre el
   final. Y `doctor` antes y después de `--trust` con el `~/.codex` real, con los dos motores.
9. hecho: dos motores, con git y sin git, repo y worktree, ruta real y enlace, y dos entradas en conflicto, en el
   binario y en la prueba.
10. hecho: dependen `instance.test.js`, que se corrigió; `wiring.test.js`, que espera el mismo código de salida; el README,
    el manifiesto y el `AGENTS.md` del adaptador, que viaja a la instancia y lo encontró el contraste, que se
    corrigieron; y el aviso fijo de `install`, declarado arriba.
11. hecho: siete revisiones y el contraste. La sexta, sobre el código final, no encontró nada que impida entregar; la
    séptima, sobre lo que cambió después del contraste —la prueba del conflicto y dos textos—, encontró una frase del
    `AGENTS.md` del adaptador que afirmaba de más, y se corrigió. Todas escritas al volver.
12. hecho: pasada de comentarios. El encabezado de `projectTrustProblems` separa lo medido de lo que dicen las notas, y
    el de la prueba que copiaba el del código se acortó.
13. hecho: `npm run ci` en verde (2055 pruebas, 0 fallos, cobertura en su piso), con los archivos stageados.
14. hecho: este cierre recorre el Fix, sus dos tradeoffs —el primero, con la comprobación que pedía— y los tres «Sin
    reproducir».
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste;
    entrada en «Corregido» del CHANGELOG de 0.125.0.
