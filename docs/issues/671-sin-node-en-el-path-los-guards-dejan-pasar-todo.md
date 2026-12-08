---
caso: 671
titulo: sin node en el PATH los guards dejan pasar todo
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 671 — Sin `node` en el PATH, `run-hook.sh` sale con 127 y los guards dejan pasar todo

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: una sesión abierta sin el gestor de versiones cargado queda sin ningún guard, y nada lo avisa más que una línea de error que el runner trata como no bloqueante.

## Resumen

`automatization/hooks/run-hook.sh` termina con `exec node -e '…'`. Si `node` no está en el PATH del proceso que
corre el hook, bash no llega a arrancar nada: el `exec` falla y el shim sale con **127**. Claude Code sólo frena con 2
(documentado en su guía de hooks: un código distinto de 0 y de 2 es un error que no bloquea), así que cada guard deja
pasar la llamada sin juzgarla.

El caso 557 cerró el hueco del motor que no carga y anotó en sus Tradeoffs que «sin node en la máquina el shim sale con
127, y ahora frena». **Eso no es cierto**: el atajador que convierte el error en 2 vive dentro de node, y sin node no
corre. El shim ya frena cuando falta el motor (`runner` vacío → exit 2); falta lo mismo cuando falta node.

Medido en los tres runners (ver Tradeoffs): Gemini ya frena con 127; Claude Code y Codex lo dejan pasar.

El caso real es frecuente: node instalado con nvm, cargado desde un `~/.bashrc` que corta lo no interactivo, y el runner
abierto desde un lanzador o un proceso sin ese entorno.

## Reproducción

Desde la raíz del repo, con un PATH que no tiene node, y un payload que el guard `git-add` frena:

```bash
P=$(mktemp -d)/payload.json
printf '%s\n' '{"tool_name":"Bash","tool_input":{"command":"git add -A"}}' > "$P"
for g in git-add verify pre-shell planning-drift stop chat; do
  env PATH=/usr/bin:/bin bash automatization/hooks/run-hook.sh $g < "$P"; echo "$g exit=$?"
done
bash automatization/hooks/run-hook.sh git-add < "$P"; echo "con node: git-add exit=$?"
```

## Síntoma

Corrido el 2026-12-08 sobre 0.125.0 (sin publicar):

```
automatization/hooks/run-hook.sh: línea 41: exec: node: no encontrado
git-add exit=127
automatization/hooks/run-hook.sh: línea 41: exec: node: no encontrado
verify exit=127
automatization/hooks/run-hook.sh: línea 41: exec: node: no encontrado
pre-shell exit=127
automatization/hooks/run-hook.sh: línea 41: exec: node: no encontrado
planning-drift exit=127
automatization/hooks/run-hook.sh: línea 41: exec: node: no encontrado
stop exit=127
automatization/hooks/run-hook.sh: línea 41: exec: node: no encontrado
chat exit=127
BLOQUEADO: 'git add -A/--all/.' está prohibido. Stagea rutas explícitas.
con node: git-add exit=2
```

El mismo payload que con node sale 2 sin node sale 127: el `git add -A` pasa.

En la sesión donde apareció, los tres PreToolUse de este repositorio devolvían 127 en cada llamada a Bash.

## Causa raíz

`automatization/hooks/run-hook.sh:41`: `exec node -e '…'` sin comprobar antes que `node` exista. El bloque de
`runner` vacío (líneas 27-32) cubre el motor ausente; nada cubre el intérprete ausente.

Aparte, y sólo en este repositorio: `.claude/settings.json` invoca `node $CLAUDE_PROJECT_DIR/.claude/hooks/gh-identity.js`
directo, sin pasar por el shim, y sin node sale igual con 127 (reproducido con el mismo PATH).

## Fix propuesto

Probado en una copia del shim el 2026-12-08, contra la reproducción de arriba (no está en el repo; queda para la rama).
**La lista de lo que no frena pasa a vivir una sola vez, en shell**, y el atajador en JavaScript recibe la decisión ya
tomada en vez de tener su propia copia:

```bash
# Lo que no puede frenar por un defecto propio: `CANNOT_STOP` de `run.js`, y una prueba compara las dos listas.
quiet_groups="prompt prompt-notice stop chat rules-notice planning-drift"
stops=0
for name in "$@"; do
  case " $quiet_groups " in *" $name "*) ;; *) stops=1 ;; esac
done

# Sin node el `exec` de abajo sale con 127, que Claude Code y Codex dejan pasar (caso 671).
if ! command -v node >/dev/null 2>&1; then
  if [ "$stops" = 1 ]; then
    echo "BLOQUEADO [$*]: no hay node en el PATH de esta sesión, y los guards de Cauce lo necesitan." >&2
  else
    echo "Aviso [$*]: no hay node en el PATH de esta sesión; este guard no corrió." >&2
  fi
  echo "  Poné node en el PATH del proceso que abre el runner. Desde Claude Code, lo que se corre con «!» no pasa por" >&2
  echo "  los guards, así que sirve para arreglarlo sin salir de la sesión." >&2
  [ "$stops" = 1 ] && exit 2 || exit 1
fi

exec env CAUCE_HOOK_STOPS="$stops" node -e '
const names = process.argv.slice(2)
process.on("uncaughtException", (error) => {
  const said = String(error && error.message).split("\n")[0]
  const stops = process.env.CAUCE_HOOK_STOPS !== "0"
  …el resto igual…
```

`env` hace `exec` de node, así que la señal del runner le sigue llegando a node (lo que cuidaba el 557).

Lo que devolvió la copia con el fix, con el mismo payload `git add -A`:

```
== sin node
git-add exit=2 :: BLOQUEADO [git-add]: no hay node en el PATH de esta sesión, y los guards de Cauce lo necesitan.
verify exit=2 :: BLOQUEADO [verify]: no hay node en el PATH de esta sesión, y los guards de Cauce lo necesitan.
pre-shell exit=2 :: BLOQUEADO [pre-shell]: no hay node en el PATH de esta sesión, y los guards de Cauce lo necesitan.
planning-drift exit=1 :: Aviso [planning-drift]: no hay node en el PATH de esta sesión; este guard no corrió.
stop exit=1 :: Aviso [stop]: no hay node en el PATH de esta sesión; este guard no corrió.
chat exit=1 :: Aviso [chat]: no hay node en el PATH de esta sesión; este guard no corrió.
== con node
BLOQUEADO: 'git add -A/--all/.' está prohibido. Stagea rutas explícitas.
git-add exit=2
git-add ls exit=0
== motor que no carga (reproducción del 557)
pre-shell exit=2 :: BLOQUEADO [pre-shell]: el motor de hooks falló sin decidir (Cannot fin…
pre-files exit=2 :: BLOQUEADO [pre-files]: el motor de hooks falló sin decidir (Cannot fin…
planning-drift exit=1 :: Aviso [planning-drift]: el motor de hooks falló sin decidir (Cannot fi…
stop exit=1 :: Aviso [stop]: el motor de hooks falló sin decidir (Cannot find module…
chat exit=1 :: Aviso [chat]: el motor de hooks falló sin decidir (Cannot find module…
```

Con varios grupos sin node: `prompt prompt-notice` sale 1, `stop pre-shell` sale 2 (basta uno que frene).

- **La prueba de `test/hooks/registry.test.js`** («lo que el shim deja pasar con el motor roto…») busca hoy la lista con
  `/const quiet = new Set\(\[([^\]]+)\]\)/`, que con el fix ya no existe y la pone en rojo. Pasa a leer
  `/^quiet_groups="([^"]+)"$/m` y partir por espacios. Comprobado contra la copia: la lista leída es igual a
  `CANNOT_STOP` y no queda otra en el JavaScript. Conviene sumarle una aserción de ausencia de `new Set([` en el shim,
  para que una segunda copia no vuelva sin que nada lo diga.
- **Una prueba nueva** corre el shim con `PATH` sin node y pide 2 en un grupo que frena y 1 en uno de `CANNOT_STOP`. La
  mutación declarada: quitar el bloque `command -v node` la pone roja (vuelve el 127).
- **`gh-identity.js`** de este repo pasa a invocarse por un envoltorio que haga lo mismo, o se declara que no lo hace. Es
  de este repo y no baja a las instancias.
- **El 557** afirmaba en sus Tradeoffs y en su Cierre que sin node el shim frenaba. Se anotó la corrección ahí,
  apuntando a este caso.

## Tradeoffs

- **Sin node, la sesión queda parada.** Cada herramienta con guard frena, incluido el comando que arreglaría el PATH.
  Es la dirección de R27 y la que el 557 ya eligió para el motor ausente; el costo se paga con un mensaje que diga cómo
  salir. Lo que corre con `!` en Claude Code no pasa por hooks, así que ésa es la salida
  que el mensaje nombra. Verificado el 2026-12-08 con el guard `git-add` instalado y funcionando: la persona corrió
  `! git -C <repo> add -A --dry-run` y salió `add 'docs/issues/671-…md'`, sin `BLOQUEADO`, mientras el mismo `git add -A`
  pedido por el agente sale 2.
- **La lista de lo que no frena no se multiplica**: con el fix vive en `quiet_groups` y en `CANNOT_STOP`, igual que hoy
  vive en el `new Set` y en `CANNOT_STOP`. Escribirla como un `case` aparte la habría dejado en tres lugares, con uno
  que la prueba no ve.
- **Otros runners.** Codex (`automatization/runners/codex/hooks.json`) y Gemini (`automatization/runners/gemini/settings.json`)
  invocan los mismos shims. Antigravity carga el motor en su proceso y no pasa por el shim.
  - **Gemini CLI 0.63.0, verificado el 2026-12-08**: un banco por código, con un hook `BeforeTool` sobre
    `run_shell_command` que sólo registra y sale con N, y `gemini -p` pidiendo `touch marker.txt`. Con **127** y con
    **2** el hook corrió, el archivo no se creó y Gemini contestó `Tool execution blocked: HOOK-N dice: …`. Con **1** el
    hook corrió y el archivo se creó. O sea que en Gemini el 127 ya frena hoy: el defecto es de Claude Code (y quizás
    Codex), y el arreglo no cambia nada ahí, porque el 2 frena y el 1 deja pasar igual.
  - **Codex CLI 0.169.0, verificado el 2026-12-08**, con el mismo hook en `.codex/hooks.json` (`PreToolUse`, matcher
    `Bash`) y `codex exec -s workspace-write --trust --dangerously-bypass-hook-trust`. Con **127** el hook corrió, Codex
    registró `hook: PreToolUse Failed` y el archivo **se creó**. Con **2**, `hook: PreToolUse Blocked` y `Command blocked
    by PreToolUse hook: HOOK-2 dice: …`, sin archivo. Con **1**, `Failed` y el archivo se creó. Codex tiene el mismo
    hueco que Claude Code, y el arreglo lo cierra. Su documentación (learn.chatgpt.com/docs/hooks, adonde redirige
    developers.openai.com/codex/hooks, sin versión) sólo asocia el bloqueo al exit 2. Confiar la carpeta por invocación
    con `-c projects."<ruta>".trust_level="trusted"` no alcanzó (`Untrusted project-local configuration is disabled` y
    el hook no corrió); `--trust` lo guarda en `$HOME/.codex/config.toml`, que se respaldó antes y se restauró después
    (`cmp` idéntico).
- **Quien tiene node no cambia nada**: es una comprobación más antes del `exec`.

## Contexto de descubrimiento

2026-12-08, sesión de Claude Code en este repositorio abierta sin nvm en el entorno (node instalado bajo `$HOME/.nvm`,
cargado sólo en shells interactivos). Cada llamada a Bash mostraba un error de PreToolUse y seguía. Se arregló la
máquina enlazando node en `$HOME/.local/bin`; el defecto del shim sigue.

## Relacionados

- 557 — el shim frena cuando el motor no carga; su Tradeoff afirmaba que sin node también frenaba, y no.
- 467 — por qué `stop` y `prompt` no frenan por un defecto propio.

## Cierre

Construido en `fix/hooks-without-node`, un worktree sobre `2b27f5b0` (`origin/main`), el 2026-12-08. La evidencia está en
el scratchpad de la sesión, en `ev671/`: `repro.sh` (la reproducción, con un PATH sin node y con node), `before.out` (el
shim de `2b27f5b0`), `after.out` (el shim final, `sha256` `2245c028c0a7…` en `shim.sha`), `sidebyside.diff`, `mutate.sh`
y `mutate.out` (seis mutaciones en una copia de `ops copy`, rehechas sobre el shim final), `smoke.out`, `ci.out` y
`runners.out` (las mediciones en Gemini, Codex y Claude Code, cuyos bancos quedaron en `bench671/`),
`runners-claude.md` (la salida de Claude Code, las versiones, la prueba de `!` y la del enlace, copiadas de la sesión
porque los bancos no las guardaron), `reviews.md` (las revisiones y el contraste), `runners-real.out` (las sesiones
reales de los tres runners sin node, con el shim del worktree y con el de la base) y `bash32.out` y `bash32-node.out`
(el shim bajo bash 3.2.57).

- **Fix, frenar sin node.** Hecho: `run-hook.sh` comprueba `command -v node` antes del `exec`, y sin node sale con 2 y
  `BLOQUEADO [<grupos>]: no hay node en el PATH…`, con cómo salir. `after.out`: los ocho casos sin node salen 2 o 1.
- **Fix, el mensaje dice cómo salir.** Hecho distinto del boceto, que sólo decía que `!` servía «sin salir de la
  sesión»: el contraste del cierre marcó que eso prometía más de lo medido. Ahora dice que se enlace node en un
  directorio que ya esté en el PATH del runner, que un `export` no alcanza, y que `!` no pasa por los guards. Es lo que
  funcionó en la sesión del descubrimiento: tras el enlace en `$HOME/.local/bin` los hooks siguientes corrieron sin
  reiniciar (`runners-claude.md`).
- **Fix, la exención de lo que no puede frenar.** Hecho: sale 1 con `Aviso […]`; un grupo que frena entre varios basta
  para frenar (`stop pre-shell` sale 2).
- **Fix, la lista en un solo lugar.** Hecho distinto del boceto del primer borrador, que la copiaba en un `case`: vive en
  `quiet_groups` y el atajador en JavaScript recibe la decisión por `CAUCE_HOOK_STOPS`.
- **Fix, cómo llega la decisión a node.** Hecho distinto del boceto de arriba: `export CAUCE_HOOK_STOPS` y `exec node`,
  no `exec env … node`. La primera revisión mostró que `env` era un binario externo nuevo, y que sin él en el PATH el
  shim volvía a salir con 127; no se alcanza con un PATH real —el wrapper ya necesita `bash` y `dirname`, que viven al
  lado—, pero lo agregaba este cambio, así que se sacó.
- **Fix, `registry.test.js`.** Hecho: lee `quiet_groups`, la compara con `CANNOT_STOP` y afirma que no quede `new Set([`
  en el shim. Prueba nueva: «run-hook.sh sin node frena lo que frena y avisa en lo que no puede frenar».
- **Fix, `gh-identity.js` de este repo.** Se decidió que no: en `.claude/settings.json` comparte el matcher `Bash` con
  `guard-git-add.sh` y `guard-verify.sh`, que pasan por el shim, y en Claude Code basta un hook que salga 2 para frenar
  aunque otro del mismo matcher salga 127. Medido con `claude -p` 2.1.339 (`runners.out`, `cc-mix`): los dos hooks
  corrieron, el archivo no se creó y la respuesta nombra el bloqueo de `h2.sh` (`runners-claude.md`).
- **Fix, el 557.** Hecho: su Tradeoff y su Cierre llevan la corrección, con fecha y apuntando a este caso.
- **Tradeoff, la sesión queda parada.** Es así, en la dirección de R27, y el mensaje nombra la salida por `!`.
- **Tradeoff, la lista no se multiplica.** Hecho: sigue en dos lugares, comparados por la prueba.
- **Tradeoff, otros runners.** Hecho: medido en los tres (`runners.out`). Gemini 0.63.0 ya frenaba con 127; Codex 0.169.0
  y Claude Code 2.1.339 lo dejaban pasar. Antigravity no pasa por el shim.
- **Tradeoff, quien tiene node.** `after.out`, con node: el payload que frena sale 2 y `ls` sale 0, como antes.
- **Lo que el enunciado no preveía.** Que Gemini ya frenara con 127; que Codex no lea el `.codex/` de una carpeta sin
  confiar ni con la confianza pasada por `-c`, y que `--trust` la guarde en `$HOME/.codex/config.toml` (se respaldó y se
  restauró, `cmp` idéntico); y que el 557 hubiera cerrado afirmando lo contrario de lo que pasaba, que es la forma que
  el punto 6 de la lista evita: se midió que lo nuevo aparecía con el motor roto, no el camino sin node.
- **Anotado de la revisión, sin arreglar.** La pertenencia a `quiet_groups` es por subcadena: un único argumento con
  espacio que junte dos grupos seguidos de la lista (`"stop chat"`) contaría como silencioso sin node o con el motor
  roto, y el `Set` de antes no lo hacía. Ningún wrapper pasa nombres con espacios —cada grupo va como palabra suelta—, y
  con el motor sano `run.js` lo frena con `Hook desconocido`; es un comando armado que nadie escribiría.
- **Anotado de la revisión del mensaje, sin arreglar.** En Codex y Gemini el mensaje no dice desde dónde hacer el enlace
  si todo el shell queda frenado (lo obvio es otra terminal; si tienen un equivalente a `!` que saltee los hooks no está
  medido, y por eso no se nombra). Y «como ~/.local/bin» es un ejemplo, no la afirmación de que ese directorio esté en
  el PATH de cualquier máquina.

Lo que se corrió: `repro.sh` antes y después (`sidebyside.diff`); la prueba nueva, en rojo con el shim de `2b27f5b0`
(`127 !== 2`) y en verde con el nuevo; `mutate.out`: quitar el chequeo de node, sacar `stop` de la lista, volver a poner
la lista en JavaScript, no pasarle la decisión a node, salir 2 en lo silencioso y quitar el `exec` ponen la prueba en
rojo; `hooks-smoke.sh` en verde.

Después del cierre, lo que había quedado sin probar se corrió:

- **Sesiones reales sin node.** Gemini 0.63.0, Codex 0.169.0 y Claude Code 2.1.339 abiertos con `PATH=/usr/bin:/bin` y el
  `guard-shell.sh` real como hook (`runners-real.out`). Con el shim del worktree, los tres frenan el `touch` y la
  respuesta del modelo cita el `BLOQUEADO [pre-shell]: no hay node…` y la salida por el enlace. Con el shim de
  `2b27f5b0`, Codex (`hook: PreToolUse Failed`) y Claude Code dejan pasar y crean el archivo; Gemini frena con el texto
  crudo de bash, `exec: node: no encontrado`.
- **bash 3.2.57**, de la imagen oficial `bash:3.2.57` (`bash32.out`), que no trae node: sintaxis válida, 2 en lo que
  frena, 1 en lo silencioso y 2 sin argumento. Con node (`bash32-node.out`), ese mismo bash dentro de
  `node:24.18.0-alpine`: el payload que frena sale 2, `ls` sale 0, y con el motor que no carga sale 2 en lo que frena y
  1 en lo silencioso.

**Sin probar:** macOS en sí: bash 3.2 se corrió sobre Linux con musl, no con el `dirname` de BSD que trae macOS, que
es el único binario externo que el shim usa antes de node.

### Lista de cierre

1. hecho: `ev671/before.out`, el shim de `2b27f5b0`: los ocho casos sin node salen 127.
2. hecho: `fix/hooks-without-node`, en un worktree aparte, no `main`.
3. hecho: la prueba nueva en rojo con el shim de la base (`127 !== 2`) y en verde con el cambio.
4. hecho: seis mutaciones en una copia de `ops copy` (`ev671/mutate.out`), todas en rojo.
5. hecho: cambia quién decide si se frena (de JavaScript a shell); antes y después lado a lado en `sidebyside.diff`, y la
   reproducción del 557 sigue dando 2 en lo que frena y 1 en lo silencioso; aserción de ausencia de `new Set([`, vista en
   rojo devolviéndola (M3).
6. hecho: `repro.sh` sobre el shim real, sin dobles; mide que el 127 se fue, no sólo que aparece el mensaje.
7. hecho: lo que depende de los runners se midió en Gemini 0.63.0, Codex 0.169.0 y Claude Code 2.1.339: primero el
   código de salida con un hook de prueba (`runners.out`), y después el shim real en sesiones sin node, nuevo contra
   base (`runners-real.out`).
8. hecho: corrieron sin node (seis grupos sueltos y dos combinaciones), con node (frena y deja pasar) y con el motor que no
   carga, en bash 5.3 y en bash 3.2.57, y dentro de los tres runners reales sin node; no corrió macOS en sí.
9. no aplica: no coordina nada entre runners, raíces ni ramas; decide sobre una sola invocación.
10. hecho: dependían la prueba de registry (adaptada), `hooks-smoke.sh` (en verde), el Tradeoff y el Cierre del 557
    (corregidos) y `gh-identity.js` (cubierto, medido); `CANNOT_STOP` no cambia.
11. hecho: dos pasadas independientes. La primera, sobre el cambio entero, sin nada que impida entregar y dos detalles:
    `env` como dependencia nueva (se arregló con `export`) y la subcadena (anotada arriba). La segunda, sobre el cambio a
    `export`, sin nada que impida entregar; marcó un corte de línea suelto en el comentario (reacomodado) y que el cierre
    no decía «hecho distinto» ni había rehecho la evidencia (las dos cosas hechas). Después, el contraste del cierre marcó
    que el mensaje de salida prometía más de lo medido; se reescribió y se rehízo la evidencia. Una tercera pasada sobre
    ese mensaje, sin nada que impida entregar: dos detalles anotados arriba y una línea larga del CHANGELOG, reacomodada.
    Todo en `reviews.md`.
12. hecho: los cinco comentarios que agrega o reescribe el diff, uno por uno. El de la prueba nueva repetía el porqué del
    shim y se dejó apuntando allá; `comments.test.js` marcó después que copiaba doce palabras del comentario del 557, y
    se reescribió.
13. hecho: `npm run ci` sobre la versión final, con lo nuevo stageado: 2670 pruebas, 0 en rojo, 196 archivos en su piso
    de cobertura (`ev671/ci.out`).
14. hecho: arriba, por Resumen, Fix, Tradeoffs y lo no previsto.
15. hecho: nombra qué corrió y qué devolvió y la línea «Sin probar».
16. hecho: `resuelto` en el frontmatter y en el encabezado, `resuelto-en: 0.125.0`, y la entrada en 0.125.0 del
    CHANGELOG nombra el caso.
