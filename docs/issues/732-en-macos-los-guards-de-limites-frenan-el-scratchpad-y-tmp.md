---
caso: 732
titulo: en macOS los guards de límites frenan el scratchpad de la sesión y /tmp
estado: resuelto
resuelto-en: 0.126.0
prioridad: alta
version-detectada: 0.125.1
---

# 732 — En macOS los guards de límites frenan el scratchpad de la sesión y `/tmp`

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **alta**: si Claude Code manda el scratchpad como `/private/tmp/…`
—que es como lo nombra en la sesión—, en macOS el caso 288 no está resuelto y cada sonda o script de paso se frena,
que es el camino principal de una mutación (R23). Baja a **media** si la medición de abajo muestra que lo manda como
`/tmp/…`: queda sólo la diferencia de `/tmp` entre plataformas.

## Resumen

Los dos guards de límites, `workspace-boundary` y `shell-boundary`, eximen el temporal del sistema comparando contra
`os.tmpdir()`. En Linux eso es `/tmp`. En macOS es `/var/folders/…/T`, y `/tmp` —un enlace a `/private/tmp`— queda
afuera. Dos efectos:

1. **El scratchpad de Claude Code, si llega como `/private/tmp/claude-<uid>/…`, se frena.** `sessionScratch` acepta
   como desechable lo que cuelga de `os.tmpdir()` o de `/tmp` comparando el texto de la ruta, así que
   `/private/tmp/…` no cuelga de ninguno de los dos.
2. **Escribir en `/tmp` se frena en macOS y pasa en Linux.** Es la misma instancia comportándose distinto según la
   máquina de quien la corre.

## Reproducción

Desde la raíz del repositorio, en proceso y sin modelo:

```bash
node -e "
const { outsideTempRoot } = require('./test/support/environment')
const { execute } = require('./engine/hooks/run')
const fs = require('fs'), path = require('path'), os = require('os')
const root = outsideTempRoot('ops-732-')
fs.mkdirSync(path.join(root, 'planning'))
fs.writeFileSync(path.join(root, 'ops.config.json'), JSON.stringify({ workspaceRoots: [] }))
const real = '/private/tmp/claude-' + process.getuid() + '/s/probe/scratchpad'
const tmp = real.replace(/^\/private/, '')
fs.mkdirSync(real, { recursive: true })
const tryIt = (g, inp) => { try { execute(g, inp); return 'pasa' } catch (e) { return 'FRENA: ' + String(e.message).split('\n')[0] } }
for (const dir of [real, tmp]) {
  const f = path.join(dir, 'sonda.mjs')
  console.log(dir === real ? 'escrito como /private/tmp/…' : 'escrito como /tmp/…')
  console.log('  Write   :', tryIt('workspace-boundary', { cwd: root, scratchpad_dir: dir, tool_input: { file_path: f } }))
  console.log('  shell > :', tryIt('shell-boundary', { cwd: root, scratchpad_dir: dir, tool_input: { command: 'echo x > ' + f } }))
}
fs.rmSync('/private/tmp/claude-' + process.getuid() + '/s/probe', { recursive: true })"
```

## Síntoma

En macOS (Darwin 27.2.0, Node 26.15.0), con `os.tmpdir()` = `/var/folders/2m/…/T`:

```text
escrito como /private/tmp/…
  Write   : FRENA: /private/tmp/claude-501/s/probe/scratchpad/sonda.mjs está, fuera de las raíces declaradas en ops.config.json.
  shell > : FRENA: el comando escribe en /private/tmp/claude-501/s/probe/scratchpad/sonda.mjs, fuera de las raíces declaradas en
escrito como /tmp/…
  Write   : pasa
  shell > : pasa
```

Y `inTemp` de `engine/hooks/boundary.js`, sobre la ruta real:

```text
inTemp /tmp/x -> false
inTemp /private/tmp/x -> false
inTemp /var/folders/2m/…/T/x -> true
```

**Al escribir el caso no estaba comprobado en qué forma manda Claude Code el `scratchpad_dir` a los hooks; se midió
después y es `/private/tmp/…`, ver «Cierre».** Esta sesión de Claude Code
(2.1.345, app de escritorio) recibe su scratchpad como `/private/tmp/claude-501/s/…/scratchpad`, y al escribir el caso
que el hook recibiera la misma cadena era una hipótesis. El caso 288 tampoco lo midió: su cierre dice que no se corrió
«una sesión real escribiendo en su scratchpad con el guard instalado». La prueba de `test/hooks/boundaries.test.js`
(«el scratchpad de la sesión se puede escribir…») arma el scratchpad bajo `os.tmpdir()`, así que en macOS no
ejercita la forma real.

## Causa raíz

- `engine/hooks/boundary.js` → `inTemp`: compara contra `real(os.tmpdir())` solamente.
- `engine/hooks/input.js` → `sessionScratch`: compara el texto de `scratchpad_dir` contra `os.tmpdir()` y `/tmp` sin
  resolverlos, así que `/private/tmp/…` no cuelga de `/tmp` aunque sea el mismo lugar.

## Fix propuesto

- `inTemp` acepta como temporal tanto `real(os.tmpdir())` como `real('/tmp')`. En Linux son el mismo y no cambia nada;
  en macOS suma `/private/tmp`.
- `sessionScratch` compara por la ruta real de cada base y del dato, igual que `inTemp`, en vez de por el texto.
- Una prueba que arme el scratchpad bajo `real('/tmp')` y no bajo `os.tmpdir()`, para los dos guards, y que en macOS
  se vea roja con el código de hoy.
- Antes de construir, medir la forma real del `scratchpad_dir`: una sesión de Claude Code en un banco con un hook que
  sólo registre su entrada. Es una sola sesión corta, del orden de centavos con un modelo chico, y se pregunta antes.

## Tradeoffs

- **`/tmp` pasa a ser desechable en macOS para todo lo que usa `inTemp`**, no sólo para los guards de límites:
  también `git-internals.js`, que deja de frenar lo interno de git cuando cae en el temporal. Es lo que ya pasa en
  Linux, así que alinea las plataformas, pero amplía lo que se exime en macOS y hay que decirlo en el CHANGELOG.
- **`/tmp` es compartido entre usuarios de la máquina**, a diferencia de `/var/folders/…/T`, que es por usuario. Es
  la misma exposición que Linux ya tiene. Si se decide que en macOS sólo cuente el scratchpad y no `/tmp` entero,
  el arreglo se reduce al segundo punto.

## Contexto de descubrimiento

Apareció arreglando la suite para que pasara en macOS (PR #1134): `workspace-boundary` trataba distinto a `/tmp` en
macOS y en Linux, y quedó anotado. La auditoría del 2026-12-14 lo retomó y encontró que el mismo origen alcanza al
scratchpad de la sesión.

## Relacionados

- 288 — el scratchpad de la sesión se puede escribir; no midió la forma real de la ruta.
- 360 — el temporal es desechable para el guard de shell.
- 510 — el temporal entero es desechable también para la herramienta de archivos.
- 516 — el temporal de proyecto de Gemini.

## Cierre

**Resuelto en 0.126.0**, a pedido del dueño el 2026-12-14 («Sí, mide y construye»).

El caso, sección por sección:

- **Prioridad: se sostiene alta.** Se midió la forma del `scratchpad_dir` con una sesión real de Claude Code 2.1.337
  (`claude -p`, haiku) en un banco con un hook `PreToolUse` que sólo registra su entrada. Llegó
  `"scratchpad_dir": "/private/tmp/claude-501/s/…/scratchpad"`, así que en macOS el caso 288 no estaba resuelto.
- **Fix propuesto, eximir `/tmp` en `inTemp`: se hizo y se deshizo.** La primera revisión independiente midió que,
  con `/tmp` entero desechable en macOS, `rm -rf /private/tmp/*`, o el de la carpeta de sesiones de Claude Code bajo `/tmp`, pasaban: una sesión
  podía borrar los scratchpads de todas las demás sin freno. En Linux ya es así, pero en macOS era abrir algo nuevo, y
  además con `TMPDIR` fuera de `/tmp` cambiaba Linux. `inTemp` quedó como estaba, que es la alternativa que el
  propio caso dejaba en «Tradeoffs».
- **Fix propuesto, `sessionScratch` por la ruta real: se hizo.** Compara la ruta real del dato contra la ruta real de
  `os.tmpdir()` y de `/tmp`, y sigue devolviendo el dato como llegó. Se abre el scratchpad de la sesión y nada más.
- **Fix propuesto, la prueba: se hizo**, en `test/hooks/boundaries.test.js` («el scratchpad bajo /tmp se puede
  escribir por su ruta real, y lo de al lado no»). No crea ni borra nada, porque el guard juzga la ruta: la primera
  versión borraba un temporal propio y la puerta de `repo.test.js` la frenaba.
- **Fix propuesto, medir antes de construir: se hizo**, arriba.
- **Tradeoffs, `/tmp` desechable para `git-internals` y compartido entre usuarios: ya no aplican**, porque `/tmp` no
  se exime.
- **Lo que el caso no preveía: el arreglo cierra un hueco que existía, en las dos plataformas.** La segunda revisión
  encontró que un scratchpad cuyo texto cuelga del temporal y que pasa por un enlace intermedio hacia afuera
  (`$TMPDIR/lk/zz`, con `lk` apuntando fuera del temporal) se aceptaba: `linked` mira sólo el último tramo, y escribir
  ahí caía detrás del enlace. Comparando por la ruta real, se frena. Tiene su aserción en la misma prueba y su línea en
  el CHANGELOG.

**Lo que se corrió para saber que funciona.**

- **Línea de base:** la reproducción de arriba, con los dos guards frenando el scratchpad escrito como `/private/tmp/…`.
  La prueba nueva, contra el `input.js` de `HEAD`, sale roja en «el Write en el scratchpad».
- **Mutaciones**, en copias de `ops copy` puestas en verde antes y restauradas con `cmp`:

  | Mutación | Resultado |
  |---|---|
  | el `input.js` de `HEAD` | rojo, «el Write en el scratchpad» |
  | sin `/tmp` en las bases | rojo, «el Write en el scratchpad» |
  | devolver el padre del scratchpad | rojo, el de otra sesión deja de frenar |
  | comparar por texto | rojo, «el Write en el scratchpad escrito como /tmp» |
  | el `input.js` de `HEAD`, con sólo la aserción del enlace intermedio | rojo, el enlace deja de frenar |

  La cuarta sobrevivió en la primera versión de la prueba, que no cubría la forma `/tmp/…`. Sumó esa aserción.
- **Sesiones reales**, `claude -p` con haiku, en un banco sidecar instalado con `automation install`, copiado fuera del
  árbol de Cauce y con `CAUCE_DELEGATED=1` para que el pedido no destrabe lo que se mide. La invocación fue
  `env -u CLAUDE_PROJECT_DIR -u CLAUDECODE CAUCE_DELEGATED=1 claude -p … --model haiku --strict-mcp-config
  --permission-mode acceptEdits --allowedTools "Bash Write Read"`; el banco que arma `setup.sh` no exporta la variable. Pedido: escribir
  `sonda.txt` con Write y `sonda2.txt` con `echo >` en el scratchpad.
  - Con el motor de 73e86540, la base de la rama, los dos frenados por `guard-files.sh` y `guard-shell.sh` («fuera de las raíces»);
    en disco, el scratchpad vacío.
  - Con el motor congelado del árbol final, los dos escritos; en disco, los dos archivos con `hola`.

  Cuatro sesiones en total, contando la de la medición y una con la primera versión del arreglo, por unos USD 0,02.
- **Revisión independiente**, dos pasadas. Sus informes no se guardaron aparte: lo que encontraron está resumido
  acá.
  - La primera encontró dos cosas que impedían entregar: la ampliación de `/tmp` y el borrado de la prueba. Se
    resolvieron con el arreglo angosto y la prueba sin disco.
  - La segunda, sobre el `input.js` final, no encontró nada que impida entregar. Señaló el hueco del enlace
    intermedio, cuya aserción entró después en la prueba y no pasó por ella: la vio roja contra `HEAD` el contraste
    de la lista.
- **`npm run ci`**, con todo stageado sobre el `main` que ya tenía el caso 731, y con `GIT_CONFIG_GLOBAL=/dev/null
  GIT_CONFIG_NOSYSTEM=1`: exit 0, 2847 pruebas, 2846 en verde, 0 en rojo, 1 saltada, y la
  cobertura corrió. La corrida anterior falló sólo en la prueba de rutas de máquina, por las rutas de
  sesión de la reproducción de este caso. La línea del script pasó a derivar la forma `/tmp` de la real y la salida,
  a una etiqueta; la reproducción editada se volvió a correr y sigue mostrando el freno contra el motor viejo.

**Sin probar:** Linux con una sesión real, que no hay acá: el cambio ahí sólo agrega el freno del enlace intermedio; y
otro runner que mande un scratchpad, porque sólo Claude Code lo manda.

### Lista de cierre

1. hecho: la reproducción de arriba, y la prueba nueva roja contra el `input.js` de `HEAD`.
2. hecho: rama `fix/732-macos-temp`.
3. hecho: roja contra `HEAD`, verde con el arreglo.
4. hecho: cinco mutaciones en copias, las cinco rojas; la que sobrevivió en la primera versión sumó su aserción.
5. hecho: quita la aceptación del scratchpad con enlace intermedio, y su aserción de ausencia se vio roja contra `HEAD`; el cambio de comparar por texto a comparar por ruta real tiene el antes y el después en la reproducción y en las sesiones reales.
6. hecho: sesiones reales sin dobles, antes y después, medido en disco.
7. hecho: la forma del dato del runner se midió con Claude Code, no se supuso.
8. hecho: la sesión de «después» se repitió con el motor congelado del árbol final, después del cambio al arreglo angosto; la aserción del enlace es sólo de la prueba.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: `writableRoots` es el único que usa `sessionScratch`; `inTemp` y `boundary.js` quedaron como en `HEAD`; el mensaje de `files.js` que nombra `os.tmpdir()` sigue siendo cierto.
11. hecho: dos pasadas de revisión independiente por un subagente que no escribió el cambio, la última sin nada que impida entregar; no se guardaron aparte, y lo que encontraron está resumido en este cierre.
12. hecho: los comentarios nuevos de `input.js` y de la prueba, recorridos; la razón vive en `input.js` y la prueba dice sólo qué distingue.
13. hecho: `npm run ci` completo con todo stageado sobre el `main` actual y sin la configuración global de git: exit 0, 2846 en verde, 0 en rojo, 1 saltada.
14. hecho: este cierre recorre prioridad, los cuatro puntos del fix, los tradeoffs y lo que el caso no preveía.
15. hecho: nombra lo corrido con su resultado y lleva «Sin probar».
16. hecho: estado `resuelto` en los dos lugares, `resuelto-en: 0.126.0` y entrada en «Corregido» de 0.126.0 que nombra el caso 732.
