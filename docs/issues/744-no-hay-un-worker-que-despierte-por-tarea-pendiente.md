---
caso: 744
titulo: no hay un worker que despierte una función por tarea pendiente
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.126.0
---

# 744 — No hay un worker que despierte una función por tarea pendiente

**🟢 resuelto en 0.127.0** · detectado en 0.126.0 · prioridad **media**: `ops work` despierta a quien construye y a
quien revisa de esta máquina, retoma lo cortado y lleva lo devuelto a quien construye en la misma vuelta.

## Resumen

Una fase del plan de cargos autónomos (`docs/plans/autonomous-roles.md`, sección 7) que no se construye en la primera
tanda: lo decidió quien aprueba el 2026-12-15.

## Fix propuesto

La sección 7, fase 2, del plan: `ops work` al prender la máquina, que retoma el WIP, arma la cola y lanza con `runs
start` y `runs finish`. Sale cuando apagar a mitad de una tarea y volver a prender la continúa sin repetir trabajo, y
una tarea devuelta por quien revisa despierta a quien programa en la misma vuelta.

## Lo que trae del 727

Piezas del Fix propuesto del 727 que el 742 y el 743 no construyeron:

- `wakeOn` en la función (`task`, `returned`): qué la despierta.
- Los eventos `returned`, `blocked` y `guard-stopped` del registro, y `limit-reached` como parada de `PROTOCOL.md`
  emitida por el worker (`autobuild-stops.test.js` exige que cada parada de la lista la emita un recorrido).
- Mostrar lo vencido de `RECURRING.md` para promoción humana, sin promoverlo.
- Un equipo sin quien lo lidere: el reclamo viejo de una máquina que no vuelve lo suelta quien lidera, así que el worker
  lo necesita. Que `check` lo exija sería un error nuevo sobre un `people.json` que hoy pasa (`docs/public-api.md` §3);
  se decide acá si va como aviso.

## Diseño (decidido el 2026-12-16)

Quien aprueba eligió las cuatro salidas recomendadas:

- **El lanzador** es un comando de la instancia: `work.launch` en `ops.config.json`, una lista con el programa y sus
  argumentos. `ops work` le agrega el pedido al final —`/autobuild --role build` o `/autobuild --role review`— y lee de
  su salida el JSON del runner, que pasa a `ops runs finish --usage`. Sin la clave dice qué falta y no lanza. Cambiarla
  cambia lo que corre sin nadie mirando, así que `config-keys` la cuenta entre las que aflojan.
- **Las fases**: sólo `takes: Ready` (construye, `--role build`) y `takes: Review` (revisa, `--role review`), las dos que
  `autobuild` ya separa en sesiones (caso 430). Una función que toma otra fase se saltea diciendo por qué.
- **Un equipo sin quien lo lidere** es un aviso de `check`, no un error, y sólo si la instancia declara funciones: un
  `people.json` que hoy pasa sigue pasando.
- **La prueba real**: entre cuatro y seis corridas de `autobuild` sobre un banco, a unos USD 8 cada una.

Cómo corre, en orden:

1. Una sola vez por máquina: un candado en `planning/.work-lock` cuyo contenido dice si corre (R28); un pid que ya no
   vive es un encendido que se cortó, y no frena.
2. Cierra con su reserva las corridas que un encendido anterior dejó en `started` en esta máquina, como `runs finish`
   cierra un runner que murió.
3. Muestra lo vencido de `RECURRING.md`, sin promoverlo.
4. Por vuelta, lee `ops context` con el id de runner `work-<máquina>`, el mismo para las dos funciones: es el que deja
   a quien revisa tomar el WIP en Review y a quien construye retomar lo devuelto.
   - WIP en Review → la función que toma Review.
   - WIP en otra fase, o una tarea disponible → la que toma Ready. «Trae lo nuevo» lo hace el `context` de cada
     vuelta, que integra el árbol de tareas.
   - Sin WIP ni tarea, termina.
5. Cada corrida: `runs start` (si sale con 1, para con `limit-reached`), lanza con `CAUCE_RUNNER` en el entorno, y
   `runs finish` con el exit, el usage y la fase en que quedó.
6. Una revisión que deja el WIP en Build anota `returned`, y la vuelta siguiente despierta a quien construye si su
   `wakeOn` incluye `returned`. Una vuelta que deja la tarea, la fase y los pasos como estaban anota `blocked` y para:
   repetirla gastaría lo mismo para dejar lo mismo.
7. Un tope de 20 vueltas por encendido.

`guard-stopped` no entra: un guard frena dentro de la corrida del runner y el worker no lo ve; lo puede ver el 747, que
pone frenos en la herramienta.

**Mutación declarada**: sin anotar `returned` ni elegir la función por la fase del WIP, la prueba de la tarea devuelta
se pone roja; sin cerrar las corridas huérfanas, la del encendido que retoma se pone roja.

## Relacionados

- 727 — el pedido.
- `docs/plans/autonomous-roles.md` — el plan.
- 752, 753 y 754 — lo que las pruebas reales encontraron en `autobuild`, del que `ops work` depende.

## Cierre

`ops work` (`engine/cli/work.js`) en siete commits:

- `6260c2e7`: el comando, la clave `work.launch`, `wakeOn`, `limit-reached` y el aviso de equipo sin líder.
- `2e74f62b`: lanza donde está instalado el runner.
- `629d240c`: cuenta los tokens de los subagentes.
- `d0510000` y `e71ace1e`: los hallazgos de las dos revisiones.
- `995fd095` y `951a8075`: los del contraste, la prueba del tope y lo que deja afuera `usage`.

El diseño es el de arriba, con dos cosas que el enunciado no preveía y que salieron de correrlo de verdad.

- **El runner se lanza desde la carpeta donde está instalado.** En sidecar el wiring de Claude vive en la carpeta que
  contiene a `ops/` y al producto (`installRoot`). Lanzado desde la raíz ops, no encuentra `/autobuild`. Lo mostró el
  primer intento en el banco, antes de gastar una corrida.
- **El `usage` de `claude -p` deja afuera a los subagentes.** En la tarea `multiplicar-lista`, `usage` daba 227.594
  tokens y la sesión entera 3.333.902. En las seis corridas con JSON guardado, `usage` contó entre la cuarta y la
  cuadragésima octava parte de lo gastado. Además quedó unos 147 mil por debajo de la sesión principal sola: qué deja
  afuera, aparte de los subagentes, no está establecido. `modelUsage` sí suma todo: en las seis coincidió exacto con
  los transcriptos de la sesión más sus subagentes, contando cada mensaje una vez. Ahora `runs finish` cuenta
  `modelUsage` cuando viene, y `usage` si no. Corregirlo es parte de este caso, porque el worker es el que usa el tope.

**Lo que trae del 727**, ítem por ítem:

- `wakeOn` (`task`, `returned`): hecho. `check` lo valida en `staffing.js`. Una devolución de un encendido anterior
  despierta por `returned` hasta que un retrabajo **terminado** la consume.
- `returned` y `blocked`: hechos, en `planning/.run-log`, con máquina y cuenta. Los dos se emitieron en el banco.
- `guard-stopped`: va al 747. Un guard frena dentro de la corrida del runner y `ops work` sólo ve el exit y el JSON. El
  747 lo lleva en su «Lo que trae del 727», escrito en este mismo cambio.
- `limit-reached` como parada de `PROTOCOL.md`: hecho. Está en la familia Cola, y `autobuild-stops.test.js` ahora lee
  también `work.js`. `budget-low` sigue deprecada con `milestone-too-long` de reemplazo; cambiarle el reemplazo no le
  tocaba a este caso.
- Lo vencido de `RECURRING.md`: se muestra en `due` y no se promueve. También en el banco, con una fila vencida.
- Un equipo sin quien lo lidere: es un aviso de `check`, sólo con funciones declaradas. Quien lidera `global` cubre a
  todos.

**El banco real** estaba en `/var/tmp/cauce-bench-744`, fuera del árbol: una instancia sidecar con `automation install
claude` y el motor congelado en un `git archive` de cada commit. El producto era un módulo chico. El lanzador, con
Claude Code 2.1.348:

```
env -u CLAUDE_PROJECT_DIR -u CLAUDECODE CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 claude -p \
  --permission-mode acceptEdits --strict-mcp-config --allowedTools … --output-format json
```

Hubo diez lanzamientos sobre tres tareas:

1. **Apagar a mitad y volver a prender** (`sumar-lista`).
   - En el primer encendido la señal fue al grupo equivocado (el pid de `setsid` no era el líder) y mató sólo al
     runner, con la construcción por la mitad: WIP en Build, tres pasos tildados, nada entregado. El worker cerró esa
     corrida (`2ce1c6`, exit 143) y lanzó otra, que se mató a los segundos junto con el worker matando el grupo real.
     Quedó `67ff40` en `started` y el candado en `running` con un pid muerto: el estado de un apagado.
   - El segundo encendido cerró la huérfana con su reserva (`estimated: true`). Retomó la construcción sin rehacer el
     plan, con los tres pasos ya tildados, y la entregó en 2 minutos (commit `5891b75`).
   - La revisión la aprobó y el worker paró en el checkpoint del hito.
   - Un dato de paso: el runner matado con SIGTERM igual imprimió su JSON, y esa corrida cerró con tokens reales.
2. **Lo devuelto despierta a quien construye en la misma vuelta** (`multiplicar-lista`).
   - Se construyó con la función que revisa apartada. Antes de la revisión se plantó en la rama de la tarea un defecto
     que una prueba ve: el acumulador de `product` en 0 (commit `a07280e`).
   - Al volver quien revisa, un solo encendido hizo revisión, construcción y revisión:
     - la revisión dejó el WIP en Build y quedó `returned`;
     - quien construye corrigió en la misma vuelta (`b8a1762`);
     - la segunda revisión aprobó.
   - Costó USD 4,77 la construcción, y 1,66, 2,31 y 4,39 el ciclo.
3. **El camino entero sobre el motor con los arreglos de la primera revisión** (`maximo-lista`, motor de `d0510000`).
   Construcción y revisión en un encendido, `trouble: false`, USD 4,84 y 4,27.

Las seis corridas con JSON guardado costaron USD 22,24. Las cuatro primeras se lanzaron antes del `tee` que guarda el
JSON, así que se midió su consumo en tokens y no en dólares: 2,12 M, 0,15 M, 1,66 M y 3,71 M, sumando las sesiones y sus
subagentes. Al terminar no quedaron procesos huérfanos.

**Las pruebas reales que faltaban**, pedidas después del cierre, en un banco nuevo
(`/var/tmp/cauce-bench-744b`) con el motor congelado en `8432247f`. Fueron 37 corridas y USD 122,39:

- `limit-reached`:
  - Sin gastar nada, con una cuenta de 100 tokens diarios, y `ops work` salió con 1 sin lanzar.
  - A mitad de un encendido, con el tope calculado para que entrara una construcción y no la revisión. La construcción
    de `op-mul` terminó, y la revisión se negó: «gastó 34258008 de 31920000 tokens hoy, y revisor reserva 2373939».
- `blocked`: el mismo lanzador con `--model modelo-que-no-existe`. El runner terminó a los 2 segundos con exit 1, y el
  worker anotó `interrupted` y `blocked` y salió con 1.
- Lo vencido de `RECURRING.md`: una fila de enero apareció en `due` en cada encendido y nunca llegó al BACKLOG.
- Una tarea vaga («el módulo queda mejor»): `autobuild` escribió la acción humana, y el worker paró en
  `planning frenado: blocked-on-human`. No anota `blocked`, porque la vuelta sí movió algo: una acción humana.
- El retrabajo cortado de `e71ace1e`, dos veces:
  - la revisión devolvió y quien construye arrancó el retrabajo;
  - se mató el grupo del worker un minuto después;
  - el encendido siguiente, con `wakeOn: ["returned"]`, cerró la huérfana y despertó a quien construye por `returned`.
  La corrida del runner no lo entregó: eso es el 752, y lo que pasa después de que una persona commitea el arreglo es el
  753. Los dos son de `autobuild`.
- El tope de vueltas: un encendido de 20 vueltas, 10 tareas construidas y revisadas en dos hitos, paró con «20 vueltas
  en un encendido» y exit 1. Para llegar hubo que apagar el checkpoint entre hitos del banco: con él prendido, la
  revisión cierra el hito después de cada tarea aunque le queden otras, y el worker para ahí. Eso es el 754, y en una
  instancia con el molde frena a `ops work` después de cada tarea de un hito con más de una.
- En las 37 corridas el registro anotó exacto la suma de `modelUsage` del JSON.

**Las pruebas** son `test/cli/work.test.js`, 18 casos con un lanzador falso que sigue un guion y escribe en el planning
lo que dejaría la corrida real. Más casos en `runs.test.js` (`modelUsage`), `staffing.test.js` (`wakeOn`, el aviso con y
sin líder global), `view.test.js` (la clave `work`), `ops-config-keys.test.js` (`work` afloja) y `autobuild-stops.test.js`.

**Las mutaciones**, en el árbol con respaldo y `diff` al restaurar, se pusieron en rojo:

- No anotar `returned`, o elegir la función sin mirar la fase del WIP: rojo la de la tarea devuelta (la declarada).
- No cerrar las huérfanas: rojo la del encendido que retoma (la declarada).
- No parar cuando una vuelta no mueve nada.
- No mostrar lo vencido de `RECURRING.md`.
- Lanzar desde la raíz ops y no desde `installRoot`.
- No preferir `modelUsage`.
- Sacar `work.js` de la prueba de paradas.
- Ignorar `ran.error`.
- Aceptar cualquier JSON como usage.
- Que la devolución no se recuerde entre encendidos.
- Que un retrabajo cortado la consuma.
- Que uno terminado no la consuma.
- Subir el tope de vueltas: rojo la de las 20 vueltas, que agregó el contraste.
- Ignorar el `boot_id`.
- Quitar el exit 1.
- Volver a `fail()` dentro del loop.
- No mirar el exit de `runs finish`.
- Sin el líder global, o sin el filtro por equipo.

Dos sobrevivieron, y se contestaron:

- La del líder global sobrevivía porque las aserciones miraban sólo stdout y el aviso sale por stderr. Se corrigió la
  prueba, que era hueca también en el caso de `leads.pagos`.
- La de `ops context` sin JSON, con exit 0 en vez de 1, sobrevive. No hay entrada alcanzable que lo provoque: se probaron
  un backlog ilegible, un WIP malformado y un reclamo ilegible, y `context` devolvió JSON igual. Su único fallo es una
  línea que no existe, y `ops work` no le pasa ninguna. La rama queda como defensa, porque sin ella un `context` que se
  cae tiraría la excepción por encima del informe.

**Lo que queda a sabiendas**, con su marca `shortcut:` en el código:

- Leer y escribir el candado no es atómico. Lo reabre el 748, que arranca solo.
- Una corrida viva de otro lanzador de la misma función se cierra como huérfana. Lo reabre el piloto (745), si una
  instancia usa los dos.
- Anotado sin marca: el lanzamiento no tiene timeout. Un runner colgado deja el candado puesto. Lo mide el piloto.
- Anotado sin marca: la reserva es la mediana de las últimas cinco corridas, y mezcla las que se contaron con `usage`
  antes de `629d240c`. Se corrige sola a la quinta corrida.

**Sin probar:** tres cosas, que no corrieron en real.

- Los exits de `context` y de `runs start` ilegibles: ninguna entrada real los provoca (se probaron cuatro). Los cuidan
  sus pruebas.
- El `boot_id` después de un reinicio real de la máquina: reiniciar corta la sesión que mide. Lo prueba un candado que
  trae otro `boot_id`.
- Una revisión que devuelve sin un defecto plantado: depende del modelo y no se puede forzar sin plantarlo.

### Lista de cierre

1. hecho: antes de este caso no había `ops work` (`Comando desconocido: work`, la primera corrida de las pruebas). El
   registro del banco con `usage` contaba 147 mil tokens contra 2,1 M de la sesión entera.
2. hecho: en la rama `fix/cases-741-751-744`.
3. hecho: las 8 primeras pruebas se vieron en rojo contra el CLI sin el comando, y cada prueba nueva de los arreglos en
   rojo contra el código anterior: `installRoot`, `modelUsage`, los de las dos revisiones.
4. hecho: las mutaciones enumeradas arriba, todas en rojo salvo las dos contestadas. Se corrieron en el árbol con
   respaldo y `diff` al restaurar, no en una copia de `ops copy`: ninguna apaga una defensa que pueda borrar algo.
5. hecho: no quita nada. El único reemplazo es cómo cuenta `runs finish`, de `usage` a `modelUsage`, y está lado a lado
   en el banco sobre la misma sesión: 227.594 contra 3.333.902, y el segundo igual a la suma de los transcriptos.
6. hecho: 47 lanzamientos reales en dos bancos, sin dobles. Lo viejo que se fue es el conteo sin subagentes: en
   las 43 corridas con JSON el registro anota exacto la suma de `modelUsage`.
7. hecho: el runner real es Claude Code 2.1.348 con `autobuild`, y lo que el caso pide —apagar y retomar, la devolución
   en la misma vuelta— corrió ahí.
8. hecho: corrieron construir, revisar, retomar tras un apagado, cerrar huérfanas, la devolución con su retrabajo y el
   checkpoint del hito. Y en la tanda pedida después: `limit-reached`, `blocked`, lo vencido, la tarea vaga, el
   retrabajo cortado de `e71ace1e` y el tope de vueltas, sobre el motor de `8432247f`, que es todo el código del caso.
9. hecho: dos funciones con un mismo id de runner, dos encendidos sobre la misma tarea, y tres tareas en hitos distintos.
10. hecho: dependían de lo cambiado:
    - los lanzadores que siguen el contrato de 742 y 743: `runs finish` cuenta distinto con el mismo JSON. Está en la
      API pública y en el CHANGELOG;
    - la prosa que decía «los cuatro campos de `usage`», en el plan, en `public-api.md` y en el CHANGELOG;
    - la prueba de paradas, que leía sólo `autobuild.js`;
    - `alive` de `machine-lock.js`, que se exporta en vez de copiarse.
11. hecho: dos revisiones independientes.
    - La primera dio tres defectos que impedían entregar, arreglados en `d0510000`.
    - La segunda revisó esos arreglos y dio dos más, chicos: el retrabajo cortado y el exit de `context`. Están
      arreglados en `e71ace1e`, con su prueba.
    - Lo opinable que no entró está en «Lo que queda a sabiendas».
    - Después, un subagente contrastó esta lista con el banco, los transcriptos y una copia de `ops copy`. Corrigió las
      cifras de `usage`, el relato del apagado y lo que no corrió en real, y encontró sin prueba el tope de 20 vueltas,
      que la tiene desde entonces.
12. hecho: las dos revisiones recorrieron los comentarios uno por uno. Se corrigieron el de la lectura de `context`, el
    de la reserva repetida de `runs.js` y el del falso repetido. Las puertas de comentarios copiados y de idioma
    frenaron dos commits, y se corrigieron.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, en verde después del último
    commit.
14. hecho: recorre el diseño, «Lo que trae del 727» ítem por ítem, los dos criterios de salida del Fix y lo que el
    enunciado no preveía.
15. hecho: nombra lo corrido con su costo y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`, y la entrada en el CHANGELOG de 0.127.0.

