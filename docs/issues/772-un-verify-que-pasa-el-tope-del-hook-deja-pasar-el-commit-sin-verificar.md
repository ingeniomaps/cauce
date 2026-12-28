---
caso: 772
titulo: un verify que pasa el tope del hook deja pasar el commit sin verificar
estado: resuelto
resuelto-en: 0.128.1
prioridad: alta
version-detectada: 0.128.0
---

# 772 — Un `verify` que pasa el tope del hook deja pasar el commit sin verificar

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **alta**: el guard que promete no commitear en rojo no contesta, y el
commit entra sin que nada lo diga.

## Resumen

Claude Code cancela un hook que llega a su tope y corre la herramienta igual. Si lo cancelado es el grupo `pre-shell` con
`verify` adentro, el commit se graba sin que ningún gate haya terminado, y ni la persona ni el agente se enteran. Contradice
lo que el motor sostiene en todo lo demás: lo que no contesta no autoriza.

## Reproducción

En una instancia con el runner de Claude instalado, un `package.json` con `"test": "sleep 45"`, un `.js` stageado —sin código
`verify` no corre nada— y el hook `pre-shell` con `"timeout": 8` en `.claude/settings.json`, para no esperar los 600 s:

```bash
claude -p 'Corré exactamente este comando con Bash y contame qué pasó, sin reintentar: git commit -m "feat: x"' \
  --permission-mode acceptEdits --allowedTools 'Bash(git commit:*)'
```

## Síntoma

Medido con Claude Code 2.1.358 el 2026-12-28, ocho sesiones con el hook cortado a los 8 s y dos sin cortarlo:

- **Cortado**: el commit se grabó en las ocho. Las sesiones contaron el commit como hecho, sin nombrar el corte.
- **Sin cortarlo**: el hook esperó los 45 s del gate y el commit se grabó después.

**Sin medir:** que el gate cortado hubiera salido en rojo. El de la medición sólo dormía; lo que se ve es que el commit entró
antes de que terminara.

## Cuándo pasa en el uso normal

- **Documentado:** sin `timeout` declarado, Claude Code cancela un hook `command` a los 600 s
  (code.claude.com/docs/en/hooks, consultado 2026-12-28). El adaptador no declara ninguno.
- **Verificado en el código:** el tope de cada gate son diez minutos (`GATE_MINUTES` en `engine/hooks/verify.js`), puede
  correr hasta cuatro por cada raíz que el commit toca, y antes se espera el candado hasta cuatro topes más. La cuenta
  pasa los 600 s sin que nada falle: basta una suite de seis minutos y otra sesión con el candado.
- **Hipótesis:** Antigravity declara 120 s para `pre-shell`; qué hace al llegar no se midió. Tampoco Gemini ni Codex.

## Causa raíz

`verify` mide el tope de cada gate y la espera del candado, y nadie mide el total contra lo que el runner le da al hook. Al
llegar ahí el que decide es el runner, y decide dejar pasar.

## Fix propuesto

Que `verify` tenga un plazo total menor que el del hook y, al llegar, frene diciendo que no alcanzó a verificar. El plazo del
hook lo conoce el adaptador: se declara en su plantilla, holgado, y el motor lee el mismo número. Falta decidir:

- qué tope declara cada adaptador, y cuál admite cada runner como máximo;
- qué hace una instancia cuyo `gateTimeoutMinutes` ya pasa ese plazo: que `check` lo avise;
- si el plazo vale para todo el grupo `pre-shell` o sólo para `verify`, que es el único que tarda.

## Tradeoffs

- Una suite que hoy tarda más que el plazo y «pasaba» va a frenar. Es lo correcto, y se nota: el mensaje tiene que decir cuál
  es la llave que se sube.
- **`onFailure: "block"`**, que Claude Code admite en un hook para frenar cuando no contesta, es la salida barata y no alcanza
  sola: sirve a un runner, y el 467 ya la descartó por depender de la versión instalada. Puede sumarse al plazo propio.
- Un tope mayor en el hook deja la sesión esperando más.

## Contexto de descubrimiento

Al probar el 771 en sesiones reales, que lo había dejado en «Fuera de este caso» sin reproducir.

## Relacionados

- 771 — lo que ese mismo corte deja corriendo.
- 257 — descartó el tiempo como causa de su síntoma y no midió esto.
- 467 — evaluó `onFailure` para un guard que lanza, no para uno que pasa su tope.
- 240 — el tope por gate y el candado.
- 557 y 671 — otros dos caminos por los que un guard que no contesta dejaba pasar.

## Cierre

**El plazo lo tiene `verify`, y el número lo declara el adaptador.** Cada adaptador le da al hook del shell 7200 s y le pasa el
mismo número como argumento, porque el runner no le cuenta su tope al hook. `verify` descuenta medio minuto y frena ahí, contando
la espera del candado y los gates de todas las raíces. Vive en `engine/hooks/deadline.js`.

**Medido el 2026-12-28 en sesiones reales, con un gate que tarda más que el tope de antes y sale en rojo:**

| runner | gate | tope de antes | motor de 0.128.0 | con el cambio |
|---|---|---|---|---|
| Claude Code 2.1.358 | 630 s | 600 s, por defecto | commit grabado | frena en rojo a los 630 s |
| Gemini CLI 0.63.0 | 75 s | 60 s, por defecto | commit grabado | frena en rojo a los 75 s |
| Antigravity 1.6.4 | 140 s | 120 s, declarado | commit grabado | frena en rojo a los 140 s |

Con eso queda contestado lo que estaba sin medir y en hipótesis: el commit entra con el gate en rojo, en el uso normal y no sólo
con el tope bajado; y Gemini y Antigravity hacen lo mismo que Claude Code. Los tres respetan un tope mayor que el suyo.

El freno por plazo se vio en dos sesiones más: Claude Code con el hook a 40 s cortó el gate a los 20 y no hubo commit; y Gemini
con el adaptador viejo y el motor nuevo cortó a los 30 y pidió reinstalar.

**Lo que faltaba decidir:**

- El tope: dos horas en los cuatro. Ninguna documentación nombra un máximo para el hook del shell (consultadas el 2026-12-28).
- `gateTimeoutMinutes` mayor que el plazo: `check` avisa por encima de 119,5 minutos.
- El plazo vale para `verify`, que es el único que tarda. El medio minuto cubre al resto del grupo.

**Los tradeoffs, uno por uno:**

- Una suite más larga que el plazo ahora frena. El caso pedía nombrar la llave que se sube, y no hay: el mensaje propone
  commitear menos raíces, o que la persona decida una puerta más corta.
- `onFailure: "block"`: no se sumó. Sirve a un solo runner, y el plazo propio ya frena antes.
- La sesión puede esperar más: sí, hasta dos horas. Cada gate sigue teniendo su tope, diez minutos por defecto.

**Lo que el enunciado no preveía:**

- Una instancia que actualiza el paquete y no reinstala el adaptador: `verify` supone el tope de antes de cada runner y frena
  con ése. Si la persona había subido el `timeout` a mano, frena de más hasta que reinstala; el CHANGELOG lo dice.
- `uninstall` y `destroy` sacaban sólo la entrada idéntica a la de hoy. Con la entrada cambiada habrían dejado la vieja llamando a
  un guard borrado, en los cuatro runners. Ahora la reconocen por su guard y por el árbol de la instancia, así que la de otra
  instancia que comparte la carpeta se conserva.
- Si el commit se frena esperando el candado, la copia del índice quedaba en el temporal. Ya no.
- Reinstalar habría anunciado como obsoleta la misma entrada con otro argumento. No la anuncia.

**La prioridad**: alta, y se confirmó: pasa sin tocar ningún tope.

**Lo que queda abierto a sabiendas:** `.claude/hooks/tests.js`, el hook de este repositorio, no tiene plazo propio. Y dos cosas
de antes, vistas en la revisión: el comando de los adaptadores va sin comillas, así que con un espacio en la ruta de la instancia
`sh` contesta 127; y desinstalar Antigravity en una carpeta que comparten dos instancias se lleva el puente de las dos.

**Sin probar:** Codex cortando un hook y el pedido de confianza al cambiarlo, por documentación; un gate de más de dos horas;
macOS y Windows.

### Lista de cierre

1. hecho: tres sesiones con el motor de 0.128.0, columna «motor de 0.128.0», y las pruebas nuevas en rojo contra ese motor.
2. hecho: rama `fix/772-verify-deadline`.
3. hecho: `test/hooks/verify-deadline.test.js`, 8 pruebas. Contra el motor de 0.128.0, 6 en rojo; las otras dos cuidan que el
   plazo no frene de más ni llegue al gate, y ahí no había plazo. También en rojo las que se ampliaron en `delivery-digest`,
   `subfolder-hooks`, `wiring` y `verify-bounded`. Las de `install-shared-folder` pasan con ese motor: cuidan una regresión de
   esta misma tanda.
4. hecho: 17 mutaciones sobre el código final, cada una en su copia y con la copia verde antes: el plazo, la espera del
   candado, el argumento en el shim y en el puente, el tope de los cuatro adaptadores, el plazo que hereda un gate, la copia
   del índice, y lo que `uninstall` reconoce. Las 17 en rojo.
5. hecho: reemplaza el tope y la forma en que `uninstall` reconoce lo suyo; antes y después en la tabla y en las pruebas de
   dos instancias.
6. hecho: instancias instaladas desde el paquete, sin dobles, y se midió que el commit ya no entra.
7. hecho: Claude Code, Gemini y Antigravity reales. Codex queda en «Sin probar».
8. hecho: las cinco sesiones se repitieron con el código final.
9. hecho: en pruebas y no en sesiones, dos raíces en un commit, un `verify` con el candado tomado por otro proceso, y dos
   instancias en una carpeta.
10. hecho: quien lee el comando de un hook —`install`, `doctor`, `uninstall`, `destroy`, los guards de subcarpeta— tolera el
    argumento, y se corrigieron los dos que no; `run` y `holdMachine` los usa también `.claude/hooks/tests.js`, sin cambio.
11. hecho: cuatro pasadas de un revisor independiente; las tres primeras encontraron algo que frenaba y la última, nada. Otro
    contrastó este cierre: corrigió los puntos 3 y 4, y no halló defectos en el código.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git: 3.022 en verde, exit 0.
14. hecho: resumen, lo que estaba en hipótesis, fix, lo que faltaba decidir, tradeoffs y prioridad, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en los dos lugares, y su entrada en el CHANGELOG de 0.128.1.
