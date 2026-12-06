---
caso: 572
titulo: el motor busca lo de Claude Code en ~/.claude y no en CLAUDE_CONFIG_DIR
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.124.0
---

# 572 — El motor ignora `CLAUDE_CONFIG_DIR`: `review-read`, el límite de escritura y la cuenta de lo que carga una sesión miran `~/.claude`

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **baja**: muerde sólo a quien corre Claude Code con
`CLAUDE_CONFIG_DIR` y sin enlaces hacia `~/.claude`, y no se conoce ninguna máquina así: la única que usa la variable
tiene `projects` y `CLAUDE.md` enlazados con `~/.claude`. Sube a **media** si una instancia reporta un `review-read` con
`found: false` y la variable puesta, porque ahí la comprobación de lo que leyó el revisor de `/autobuild` se apaga y lo
dice igual que un revisor que no corrió.

## Resumen

Claude Code guarda su estado en `$CLAUDE_CONFIG_DIR` cuando la variable está definida, y el motor arma esa ruta con
`os.homedir()/.claude` fijo en tres lugares. `grep -rn CLAUDE_CONFIG_DIR engine/` no devuelve nada.

1. `ops review-read` no encuentra la transcripción del revisor y sale con `found: false` (reproducido abajo).
2. El límite de escritura deja pasar el plan del modo plan sólo bajo `~/.claude/plans/`.
3. La línea de `automation doctor` que cuenta lo que carga una sesión lee el `CLAUDE.md` y las reglas del usuario de
   `~/.claude`.

## Reproducción

Una transcripción mínima con la forma que `review-read` reconoce (`journal.jsonl` con `label: review` y su
`agent-<id>.jsonl` con un `Read` de `a.ts`), puesta una vez bajo `CLAUDE_CONFIG_DIR` y otra bajo `~/.claude`. Con el
motor en `$E`:

```bash
R=$(mktemp -d); mkdir -p $R/repo $R/home-vacio; printf 'x\n' > $R/repo/a.ts
mk() { W="$1/projects/-repo/s1/subagents/workflows/wf1"; mkdir -p "$W"
  printf '{"label":"review","agentId":"r1"}\n' > "$W/journal.jsonl"
  printf '%s\n' '{"message":{"content":[{"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"'"$R"'/repo/a.ts"}}]}}' \
    '{"message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"x"}]}}' > "$W/agent-r1.jsonl"; }
mk $R/config-dir; mk $R/home-con-claude/.claude
HOME=$R/home-vacio CLAUDE_CONFIG_DIR=$R/config-dir node $E/engine/cli/ops.js review-read $R/repo --files a.ts --session s1; echo exit=$?
HOME=$R/home-con-claude node $E/engine/cli/ops.js review-read $R/repo --files a.ts --session s1; echo exit=$?
```

## Síntoma

Corrido el 2026-11-25 desde `feat/large-teams` (`1f6c6d35`), y repetido el 2026-11-26 sobre `57f9cfac` con la misma
salida:

```
{"found":false,"why":"no hay transcripción de review para la sesión s1"}
exit=1
{"found":true,"read":{"a.ts":"read"},"unread":[]}
exit=0
```

La misma transcripción: bajo `CLAUDE_CONFIG_DIR` no se encuentra; bajo `~/.claude`, sí.

Los puntos 2 y 3 no se reprodujeron corriendo; están leídos en el fuente. Que Claude Code lee el `CLAUDE.md` del
usuario desde `CLAUDE_CONFIG_DIR` está **verificado** en la sesión que revisó este caso: cargó
`$HOME/.claude-<perfil>/CLAUDE.md` como instrucciones globales del usuario. Que el plan del modo plan también se mude
ahí está **verificado** en el binario de Claude Code 2.1.332, leído el 2026-11-26: la carpeta base es
`rt=_(()=>(_Re()??i(O(),".claude")).normalize("NFC"))`, con `function _Re(){return process.env.CLAUDE_CONFIG_DIR}`, y
el plan por defecto es `function Se(){return Re(rt(),"plans")}`. Es código minificado leído, no una corrida. La documentación
(**documentado**, code.claude.com/docs/en/settings y settings-reference, leídas el 2026-11-26, Claude Code 2.1.332
instalado) no lo resuelve: dice que con la variable «Claude Code then stores your settings, session history, and
plugins there», sin nombrar los planes, y que `plansDirectory` sin poner usa `~/.claude/plans`.

La misma página trae algo que el caso no preveía: **`plansDirectory`**, un ajuste que manda el plan a una carpeta
relativa a la raíz del proyecto. `RUNNER_PLANS` tampoco lo lee. Si esa carpeta cae fuera de las raíces que el límite
de escritura abre, el plan se frena igual que con la variable. Es **hipótesis**: no se corrió. En el binario, `pr()` elige entre `Se()` y otra ruta según dos condiciones que no se
siguieron.

## Causa raíz

- `engine/cli/review-read.js:28`: el default de `located(session, label, projects = path.join(os.homedir(), '.claude',
  'projects'))`, y el único llamador (`:131`) no le pasa `projects`.
- `engine/hooks/files.js:328`: `RUNNER_PLANS = path.join(os.homedir(), '.claude', 'plans')` (caso 269).
- `engine/automation/session-load.js:73`: `path.join(home, '.claude', 'CLAUDE.md')` y `.claude/rules`, con
  `home = os.homedir()`; lo llama `engine/cli/wiring.js:288` para la línea de `doctor` (caso 532).

## Fix propuesto

Un solo lugar que resuelva la carpeta, y los tres lo usan:

```js
const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
```

Una prueba por cada uno con la carpeta sólo bajo `CLAUDE_CONFIG_DIR`, vista en rojo con el código de hoy. Mutación:
volver a `os.homedir()` en cada llamador pone roja la suya.

## Tradeoffs

- Sin la variable, la ruta es la misma de hoy.
- `RUNNER_PLANS` se calcula al cargar el módulo: con la función, una prueba que cambie la variable a mitad de proceso
  tiene que pedirla en cada llamada.
- Antes de cambiar el punto 2 se comprueba dónde escribe el plan Claude Code con la variable puesta; si no se muda,
  ese punto se retira del caso. El binario ya dice que se muda; lo que queda para el cierre es una sesión real
  corta en modo plan con la variable puesta, que se pregunta antes de correrla.
- `plansDirectory` va con el punto 2 o sale como caso propio. Leerlo exige abrir el `settings.json` del proyecto
  desde el guard, que es otra superficie; se decide al construir, con una sonda que muestre si hoy frena.

## Contexto de descubrimiento

Auditoría de una instancia contra 0.124.0 (2026-11-25), en una máquina que corre Claude Code con `CLAUDE_CONFIG_DIR`
apuntando a otra carpeta del home. No está afectada por casualidad: `projects` y `CLAUDE.md` están enlazados entre esa
carpeta y `~/.claude`. Los puntos 2 y 3 salieron al revisar el caso, buscando quién más arma esa ruta.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Fix, un solo lugar que resuelva la carpeta**: se hizo, `engine/core/claude-home.js` (`claudeHome()`). Lo usan los
  tres lugares del caso: `review-read` (`engine/cli/review-read.js`), el plan exento del límite de escritura
  (`runnerOwn`, `engine/hooks/files.js`) y la carga de una sesión (`engine/automation/session-load.js`).
- **Una prueba por cada uno, roja con el código de antes, y su mutación**: se hizo, en
  `test/wiring/claude-config-dir.test.js`, roja con el motor de `HEAD` en los tres y verde después. Las mutaciones que
  devuelven `~/.claude` en cada llamador ponen roja la suya.
- **Tradeoff, sin la variable la ruta es la de hoy**: se comprobó. `review-read` sigue encontrando la transcripción
  bajo `~/.claude`, y las pruebas que ya había siguen verdes.
- **Tradeoff, `RUNNER_PLANS` se calculaba al cargar el módulo**: se hizo. La carpeta se pide en cada llamada, y la
  prueba cambia la variable a mitad de proceso.
- **Tradeoff, comprobar antes dónde escribe el plan Claude Code con la variable**: se hizo, y el punto 2 se queda.
  Primero se leyó en el binario 2.1.332 —`rt=(_Re()??join(homedir(),".claude"))`, y el plan en `rt()/plans`—, y
  después se corrió una sesión real.
- **Tradeoff, `plansDirectory`**: le tocaba a otro y salió como el caso **581**. Una sonda mostró que frena en un
  sidecar, y arreglarlo pide leer los ajustes de Claude Code desde el guard, que es otra superficie.

En «Lo corrido» y en los scripts de `572/`, «motor de `HEAD`» es `57f9cfac`, el de antes de la tanda: cuando se
corrieron el arreglo no estaba commiteado. `review-1.md` y `ci-final.txt` están en la raíz del scratchpad.

Lo corrido:

- La reproducción del caso, con el motor de `HEAD` y con el árbol:
  - `review-read` con la transcripción sólo bajo `CLAUDE_CONFIG_DIR`: antes `{"found":false,…}` `exit=1`, ahora
    `{"found":true,"read":{"a.ts":"read"}}` `exit=0`;
  - sin la variable, igual que antes.
- La línea de `doctor` con el `CLAUDE.md` del usuario sólo bajo la variable, con cada motor (`572/doctor.sh` y
  `doctor.txt` del scratchpad): antes «0 del usuario», ahora «3.008 del usuario». El contraste del cierre lo repitió con
  `automation doctor . claude` en una instancia con el motor enlazado, con el mismo resultado.
- **La sesión real** (`572/session.sh`, salidas en `session-head.txt` y `session-arbol.txt`): dos sesiones de Claude
  Code (`claude -p --model haiku --permission-mode plan`), una con cada motor, cada una en su propio banco sidecar
  fuera del árbol de Cauce, armado con la misma receta y con el adaptador instalado. `CLAUDE_CONFIG_DIR` apuntaba a un
  perfil desechable fuera de las raíces, con las credenciales como enlace a las de `~/.claude`, sin leerlas.
  - Las dos apuntaron el plan a `<perfil>/plans/`.
  - Con el motor de `HEAD`, `guard-files.sh` lo frenó: «BLOQUEADO: <perfil>/plans/… está, fuera de las raíces», y no
    quedó plan escrito.
  - Con el árbol, «File created successfully», y el plan quedó en `<perfil>/plans/`.
  - La línea «hooks instalados: 0» de la sonda es un `grep` mal apuntado: el `settings.json` registra `guard-files.sh`
    y no `run-hook`. Que el hook corrió en la sesión con el árbol lo muestra `572/hook-probe.sh` (`hook-probe.txt`).
    El `guard-files.sh` instalado, con el mismo payload, da `exit=0` para el plan y `BLOQUEADO`, `exit=2`, para
    `<perfil>/settings.json`. Con `HEAD` frena los dos.
  - `~/.claude/plans` no existe después de las dos sesiones (`ls`, mirado al cerrar); la sesión no lo midió.
  - La versión es la instalada al cerrar, 2.1.332 (`version.txt`); la sesión no la imprimió.
- Seis mutaciones en copias, todas rojas: una por llamador, la clasificación del usuario apagada, sin la ruta real de
  la carpeta, y sin `~/.claude`.
- Cuatro revisiones independientes. La primera encontró que, con la variable en el entorno, dos pruebas que ya había
  se ponían rojas; `test/support/environment.js` la borra ahora.

Lo que el enunciado no preveía, anotado:

- Esa máquina enlaza el `CLAUDE.md` del perfil con el de `~/.claude`, así que su ruta real cae en `~/.claude`. Lo de
  `~/.claude` se sigue contando como del usuario aunque la variable mande a otra carpeta. Hay prueba para eso, y otra
  para la carpeta entera enlazada.
- Una variable vacía cuenta como ausente. El binario, con `??`, la tomaría tal cual; el comentario lo dice y no se
  imita.
- Medir esto en sesión real tiene dos trampas, y las dos dieron un verde falso:
  - un banco dentro del repositorio de Cauce no recibe `.claude/settings.json` en la carpeta donde se abre la sesión,
    así que no corre ningún hook;
  - lanzar la sesión desde otra de Claude hereda `CLAUDE_PROJECT_DIR` y `CLAUDECODE`.

  La corrida que vale es la del banco fuera del árbol y sin esas variables.

**Sin probar:** nada que el caso pida. El costo de las dos sesiones no se midió: fueron con `haiku` y un pedido de una
línea.

### Lista de cierre

1. hecho: la reproducción con el motor de `HEAD` (`found:false`), pegada en «Síntoma» y repetida en el antes y
   después, más la línea de `doctor` en «0 del usuario» (`572/doctor.txt`).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: `claude-config-dir.test.js` contra el motor de antes (`57f9cfac`): fallan 4 de sus 5 casos, los de los tres
   llamadores. El quinto, el `CLAUDE.md` enlazado a `~/.claude`, pasa también con el motor viejo porque es de no
   regresión. Contra el actual, 5 de 5.
4. hecho: seis mutaciones en copias, todas rojas.
5. hecho: cambia de dónde se lee. Antes y después lado a lado en `review-read`, en `doctor` y en la sesión real; sin
   la variable, la salida es la misma.
6. hecho: la sesión real de Claude Code con el guard instalado, sin dobles, midiendo que el freno viejo se fue.
7. hecho: lo que depende del runner —dónde escribe el plan— corrió en Claude Code, en modo plan; la versión instalada
   al cerrar es 2.1.332.
8. hecho: corrieron `review-read`, el límite de escritura en sesión real y la carga de `doctor`, con la variable y sin
   ella, sobre la versión final del código.
9. hecho: dos motores, cada uno en un banco con la misma receta, y en la sonda del hook los dos sobre el mismo banco.
   El perfil enlazado —el `CLAUDE.md` y la carpeta entera— está en las pruebas, no en la sesión.
10. hecho: dependían los tres llamadores y las pruebas que aíslan con `HOME`. Las tres se corrigieron, y el entorno de
    pruebas borra la variable.
11. hecho: cuatro revisiones independientes; las dos últimas, sin nada que impida entregar. Sus hallazgos están en
    `review-1.md` del scratchpad; los de la tercera y la cuarta se escribieron tarde, al contrastar.
12. hecho: pasada de comentarios sobre el diff entero.
13. hecho: `npm run ci` en verde, con los archivos nuevos stageados.
14. hecho: este cierre recorre el Fix, la prueba, los cuatro tradeoffs y lo que agregaron la revisión y la sesión.
15. hecho: nombra lo corrido con su salida, lo no previsto y su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en «Corregido» del
    CHANGELOG de 0.125.0.
