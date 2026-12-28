---
caso: 771
titulo: un verify cortado deja el gate corriendo sin tope, su copia en el temporal, y el siguiente arranca encima
estado: resuelto
resuelto-en: 0.128.1
prioridad: media
version-detectada: 0.128.0
---

# 771 — Un `verify` cortado deja el gate corriendo sin tope, su copia en el temporal, y el siguiente arranca encima

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **media**: viaja a las instancias y anula lo que el 240 garantiza, pero hace
falta que algo corte al guard. Sube a alta si se mide que un runner lo corta en el uso normal.

## Resumen

Cuando una señal mata a `verify` mientras corre un gate, pasan tres cosas:

1. El gate sigue vivo, huérfano y sin el tope de `gateTimeoutMinutes`, que lo medía el proceso que murió.
2. El candado queda a nombre de un pid muerto, así que el `verify` siguiente lo toma y corre su gate a la vez: dos suites
   juntas, que es lo que el 240 cerró.
3. La copia del índice, `ops-verify-*`, queda en el temporal y nada la barre.

## Reproducción

Desde un directorio vacío, con `CAUCE` apuntando a un checkout del motor. `a.js` queda distinto del índice para que
`verify` arme su copia:

```bash
mkdir repo tmp && git init -q repo
printf '{"name":"x","scripts":{"test":"sleep 8"}}' > repo/package.json
echo 2 > repo/a.js; git -C repo add package.json a.js; echo 3 > repo/a.js
cat > hook.js <<'JS'
const R = process.env.CAUCE
const I = require(R + '/engine/hooks/input'), V = require(R + '/engine/hooks/verify')
I.readInput().then((i) => V.verify(i)).catch((e) => { console.error(e.message); process.exitCode = 2 })
JS
printf '{"tool_name":"Bash","tool_input":{"command":"git commit -m x"},"cwd":"%s/repo","session_id":"s"}' $PWD > in.json
export TMPDIR=$PWD/tmp CAUCE_VERIFY_LOCK=$PWD/lock CLAUDE_PROJECT_DIR=$PWD/repo
(cd repo; exec setsid node ../hook.js < ../in.json) & p=$!
sleep 3; kill -TERM $p
(cd repo; exec setsid node ../hook.js < ../in.json) &
sleep 3; pgrep -x sleep | xargs -I{} readlink /proc/{}/cwd | grep ops-verify; ls tmp
```

## Síntoma

Con el primero ya cortado y el segundo lanzado, los dos gates corren, cada uno en su copia:

```
tmp/ops-verify-ZK1c93
tmp/ops-verify-HvPovu
```

(Se recortó la ruta del banco.)

Cortando uno solo, con cada señal:

```
verify TERM: gate huérfano vivo=1 quedan=[ops-verify-ur08x6] candado=[1]
verify INT:  gate huérfano vivo=1 quedan=[ops-verify-pRd5xC] candado=[1]
verify KILL: gate huérfano vivo=1 quedan=[ops-verify-h055i0] candado=[1]
```

La señal al grupo de `verify` deja la copia igual: el gate va en un grupo propio. En una máquina de desarrollo había dos
restos reales, de 83 MB y de menos de 1 MB.

**Sin reproducir:** que un runner lo corte. Se cortó con `kill`. Los caminos posibles:

- **Documentado:** Claude Code cancela un hook `command` a los 600 s si no declara `timeout`
  (code.claude.com/docs/en/hooks, consultado 2026-12-24). La página no dice con qué señal ni qué pasa con los hijos. El
  tope de un gate son otros diez minutos, y a eso se suma lo que se esperó el candado.
- **Verificado en el código, no corriendo:** el adaptador de Antigravity declara 120 s para `pre-shell`
  (`automatization/runners/antigravity/hooks.json:7`), por debajo del tope del gate. Qué hace ese runner al llegar es
  hipótesis.
- **Hipótesis:** interrumpir el turno, cerrar la sesión, o la falta de memoria.

## Causa raíz

- `engine/hooks/shell.js:411` lanza el gate con `detached: true`, y el corte del grupo (`:421`) lo hace el propio `verify`
  después de `spawnSync`. Muerto él, no queda quién corte.
- `spawnSync` (`:413`) bloquea a Node, así que un manejador de señales en `verify` tampoco correría hasta que el gate
  termine.
- `engine/hooks/machine-lock.js:48` da por libre el candado de un pid muerto. Es correcto para lo que mira: no sabe que el
  gate de ese pid sigue.
- `engine/hooks/verify.js:113` arma la copia y la borra en un `finally` (`:300`), que no corre si una señal mata al proceso.

## Fix propuesto

Que `run` lance el gate por un proceso chico que lo supervisa: arranca el comando, mira si su padre cambió, y si el padre
murió borra la copia y mata a su propio grupo. Como el grupo es el del supervisor, el corte por tope de hoy sigue igual.
Cubre SIGKILL, que ningún manejador ve, y al morir el gate el candado vuelve a decir la verdad.

Probado en chico, con un supervisor de Node que mira cada 250 ms:

```
corrida sana, gate con exit 3:  exit 3, su salida llega, no queda nada
SIGTERM al que lanza:           huérfanos 0, no queda nada
SIGKILL al que lanza:           huérfanos 0, no queda nada
```

Falta decidir al construir: si el supervisor va para todo `run` o sólo para los que llevan tope (`timeoutMs`), que son los
gates; lo segundo toca menos.

**Lo que no alcanza solo:** barrer los `ops-verify-*` viejos al arrancar. Limpia el disco y deja el gate huérfano, que es lo
caro.

## Tradeoffs

- **Un proceso de Node más por gate.** Cuánto suma no se midió.
- **La copia se borra con el supervisor vivo.** Si matan también al supervisor —falta de memoria—, queda como hoy.
- **Entre que muere `verify` y el supervisor lo nota** hay hasta 250 ms en los que otro `verify` puede tomar el candado.
- **`status`, `signal` y la salida de `run` tienen que llegar iguales**: `failure` en `verify.js` los lee para decir qué
  pasó. El prototipo cuidó el código de salida, y no la señal: hoy un gate muerto por una señal da `signal`, y con él daría
  1.
- **Windows no tiene grupos** ni reasigna el padre del mismo modo: ahí queda como está. macOS, sin probar.
- **`.claude/hooks/tests.js`** usa el mismo `run` y recibe el arreglo; su `cauce-push-*` (`:176`) sigue quedando.

## Fuera de este caso

Según la misma página, un hook `PreToolUse` que llega a su tope no frena la herramienta. Con la espera del candado más el
gate por encima de 600 s, el commit pasaría sin verificar. El 257 descartó el tiempo como causa de *su* síntoma y no midió
esto. No se reprodujo: hace falta una sesión real con un gate de más de diez minutos. Si se confirma, es un caso propio.

## Contexto de descubrimiento

Al revisar el 770, que anotaba los restos de `ops-verify-*` sin reproducirlos.

## Relacionados

- 240 — el tope, el candado y el corte del grupo: lo que este camino saltea.
- 770 — el mismo descuido en las pruebas de este repositorio.
- 257 — la hipótesis del runner que corta el hook por tiempo.
- 550 — la memoria libre antes de arrancar un gate.

## Cierre

`run` lanza todo lo que lleva tope —los gates— por `engine/hooks/gate-supervisor.js`, que mira cada 250 ms si quien lo lanzó
sigue siendo su padre. Si no, mata el gate con su grupo y borra la copia.

**La prueba corrida.** La reproducción de arriba, contra el motor de 0.128.0 y contra éste, con TERM, INT y KILL:

| | motor anterior | con el arreglo |
|---|---|---|
| gates vivos 1,5 s después del corte | 1 en las tres | 0 en las tres |
| gates a la vez con el segundo `verify` | 2 | 1 |
| `ops-verify-*` en el temporal | queda | no queda |

Y con Claude Code 2.1.358, en una instancia instalada desde el paquete, el hook con `"timeout": 8` y un gate de 45 s: el runner
corta de verdad, manda la señal a todo el árbol, y con el motor anterior la copia queda; con éste no queda nada.

**Los tres puntos del resumen**: hechos, y son las tres filas de la tabla.

**Lo que el enunciado no preveía:**

- El runner corta también al supervisor. La primera versión limpiaba con `kill` y en la sesión real dejaba la copia: el
  supervisor moría antes. Ahora atiende TERM, INT y HUP.
- La señal puede llegarle al gate antes que a nadie. Un final que no es verde espera una vuelta antes de decidir: 15 de 15
  copias quedaban con 2 ms entre señales, y ahora 0 de 15. Cuesta 250 ms en un gate en rojo.
- Una señal entre lanzar el gate y atenderla lo dejaba huérfano: de 2 a 7 de 56, y ahora 0 de 56.
- **Se cierra un verde falso.** Un gate que ignoraba SIGTERM retenía el commit más allá del tope y, si salía con 0, contaba como
  verde. Ahora se lo mata a los cinco segundos y es rojo.

**El fix propuesto**: hecho distinto en una cosa. El gate va en su propio grupo y no en el del supervisor, para que un script que
hace `kill 0` encuentre lo de siempre. Lo que faltaba decidir: sólo lo que lleva tope. **Lo que no alcanza solo**, barrer al
arrancar: no se hizo; las copias viejas se borran a mano y el CHANGELOG lo dice.

**Los tradeoffs, uno por uno:**

- Un proceso más por gate: medido, unos 30 ms (de 1,4 a 31,9 ms por `run`).
- Si matan también al supervisor con SIGKILL, y a `verify`, queda como antes. Si matan sólo al supervisor, `run` mata el gate y
  sale en rojo.
- Los 250 ms hasta notarlo siguen.
- `status`, `signal` y salida: comparados con el motor anterior en 20 casos, 18 iguales. Los otros dos: un gate que atrapa el
  SIGTERM del tope da `signal SIGTERM` y no el código con que salió, y un programa cuya ruta atraviesa un archivo da
  `status 1` con una traza en vez de `null`. Los dos eran y son rojos.
- Windows queda como estaba, a propósito.
- `.claude/hooks/tests.js` pasa su copia: cortado con TERM en un clon, de 16 procesos y una copia a ninguno; el de `main` deja
  8 o 9 y la copia. Su `cauce-push-*` sigue quedando: es un índice, se decidió que no pesa para otro mecanismo.

**Lo que queda abierto a sabiendas:** un nieto que sobrevive al gate y retiene la salida, con `verify` muerto en ese lapso; un
gate que sale con 0 aunque le mataron al hijo; y `NODE_OPTIONS` con una ruta relativa, que ahora alcanza al supervisor. Con más
de 250 ms entre las señales de un mismo corte, la copia puede quedar.

**La limpieza de un gate cortado, decidido que no.** Al llegar al tope, un script detrás de `npm run` o `pnpm run` no alcanza a
limpiar lo suyo: ellos mueren de la señal sin pasársela. En 0.128.0 tampoco. Se probó mandarla a todo el grupo y se descartó:
`make` la entrega dos veces, un `sh` con un hijo en primer plano deja de limpiar, que hoy limpia, y con zombis en el grupo la
espera no terminaba. Hacerlo bien pide que el tope lo mida el supervisor, con los tubos abiertos, y nadie lo pidió todavía.

**La prioridad**: sigue en media. Se midió que un runner corta el hook, con el tope bajado a 8 s y no en el uso normal.

**Fuera de este caso**: se confirmó en las ocho sesiones cortadas. El commit se graba sin verificar. Sale como caso 772.

**Sin probar:** macOS; Windows; Gemini, Codex y Antigravity cortando un hook; una sesión que llegue sola a los 600 s.

### Lista de cierre

1. hecho: la reproducción contra el motor de 0.128.0, tabla de arriba, columna izquierda.
2. hecho: rama `fix/771-orphan-gate`.
3. hecho: `test/hooks/gate-supervisor.test.js`, 13 pruebas; contra el motor anterior, en rojo.
4. hecho: cada parte del supervisor y de su enganche se rompió en una copia, verde antes de mutar, y se puso roja. Una
   comprobación del pid sobrevivía porque sobraba, y se quitó. El orden entre atender la señal y lanzar no tiene prueba: es
   una ventana de milisegundos y se midió con 56 instantes.
5. hecho: el corte por tope cambia de forma; salida de antes y de después en los 20 casos comparados.
6. hecho: instancia instalada desde el paquete, y se midió que la copia vieja ya no queda.
7. hecho: Claude Code 2.1.358 real; los otros runners, en «Sin probar», y el caso no los pide.
8. hecho: la sesión real y la reproducción se repitieron después del último cambio al supervisor.
9. hecho: dos `verify` a la vez sobre el mismo candado.
10. hecho: `run` con tope lo usan `verify.js` y `.claude/hooks/tests.js`, y los dos pasan su copia; `refusal` lo usan
    `ops copy`, con su prefijo por defecto, y el barrido del 770, con el suyo.
11. hecho: tres pasadas de un revisor independiente, la última sin nada que impida entregar, y otra de quien contrastó este
    cierre. Después sólo se quitó la comprobación del pid, que esa pasada dio por correcta.
12. hecho: pasada sobre el diff entero; se corrigió el comentario de `run` que atribuía el grupo a quien no es.
13. hecho: `npm run ci` en un clon con todo stageado y sin la configuración global de git: 3.012 en verde, exit 0.
14. hecho: resumen, fix, lo que no alcanza, tradeoffs, prioridad y «Fuera de este caso», arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en los dos lugares, y su entrada en el CHANGELOG de 0.128.1.
