---
caso: 622
titulo: ops context no integra antes de listar, y autobuild no integra nunca
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 622 — `ops context` lista el árbol de la última integración, y nada integra salvo `sync`, `claim` y lo que publica

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: §8 «Leer lo de otros»
(`docs/plans/large-teams.md:475-481`) pide que `ops` integre antes de listar y que `autobuild` integre a lo sumo cada 10
minutos. El 590 lo mandó a la 1c («ni que `ops` integre antes de listar, ni la frecuencia de `autobuild` (puntos 8 y
9)», 590:34-36), y **el texto de la 1c no lo nombra** (`:623-643`). Es la marca de R15 que apunta a nada. No es alta
porque no pierde trabajo: un reclamo que choca lo resuelve la integración del propio `claim` (592). Lo que cuesta es una
cola vieja, que ofrece lo que otros ya tomaron y no muestra lo nuevo, y es lo que alimenta el falso negativo del 614.

## Resumen

Hoy integran sólo `ops tasks sync`, `ops claim --here` y lo que publica (`publishOwn`). `ops context`, `ops tree` y lo que
`autobuild` lee en cada fase muestran lo que la máquina trajo la última vez que alguien corrió uno de ésos. §8 dice,
además, que integrar avisa si el `main` local de ops está atrás «con qué falta: una épica nueva que citan las tareas del
árbol, o entradas de `done/` consolidadas». Hoy dice sólo cuántos commits.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `beto`
publica un hito de equipo nuevo, `teams/pagos/backlog/beto.nuevo.md`. `ana` mira sin integrar, integra y vuelve a
mirar.

## Síntoma

```
$ beto: ops tasks sync --now
✓ publicado en el árbol de tareas: 87842a9a, 1 ruta(s)
(exit 0)
ana: ops context --json, hitos del árbol que ofrece: "sumar"
ana: ops tree nombra beto.nuevo: false
$ ana: ops tasks sync
✓ árbol de tareas integrado: 48724f49..87842a9a, 1 ruta(s) al día
(exit 0)
ana: ops tree nombra beto.nuevo después de integrar: true
```

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/planning.js:106` (`context`): no llama a `integrate`. Los únicos que lo llaman son
  `engine/cli/claims-tree.js:203` (`--here`) y `engine/cli/tasks-publish.js:323` (`publishOwn`).
- `automatization/workflows/autobuild.js`: no corre `ops tasks sync`. La única mención es el texto del prompt de cierre
  (`:2752`).
- `engine/cli/tasks-sync.js:369-374` (`report`): del `main` de ops dice cuántos commits está atrás, y no qué falta.

## Fix propuesto

1. **`ops context` integra antes de listar**, con `integrate` del 590, si el árbol está montado y la clave existe.
   Para no frenar a quien lista:
   - toma el candado con una espera corta (unos segundos, no los 60 de `sync`);
   - si está ocupado, sin red o con el origen distinto, lista lo local y lo dice: «ÁRBOL  local, integrado por última
     vez a las 10:42 (sin red)». Es el «muestra lo local y desde cuándo» de §8 «Sin red».
2. **La frecuencia** sale del estado de la última integración, en el mismo `<git-dir>` que el 615 y el 610
   (`cauce-sync.last`). `context` no integra si la última fue hace menos de 60 segundos (decisión 1). Bajo `autobuild`, que lo dice con
   `--sync-every 10m` (abajo), el intervalo es de 10 minutos (§14,
   «Intervalos iniciales»), así que integra a lo sumo cada 10 minutos y no en cada `context` de cada fase.
3. **Lo que falta de ops se nombra.** Después del `fetch`, `integrate` compara el `origin/<main>` traído con el árbol:
   - las épicas que citan las tareas del árbol y el `main` local no tiene;
   - las entradas de `done/` consolidadas que el local no tiene.

   `context` lo dice en una línea: «OPS    tu main de ops no tiene epic-007 (la citan 3 tareas): traelo».
4. **Los guards no integran nunca** (§8, `:480`). `check` tampoco, porque lo corre `planning-drift` en cada `Stop`.

Sin la clave `tasks`, `context` no integra nada y su salida es la de hoy, lado a lado.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `context` no integra | la reproducción de arriba: ana ve `beto.nuevo` sin correr sync |
| integra siempre, sin mirar la última | «dos context seguidos bajo autobuild hacen un solo fetch» |
| sin red, `context` falla | «sin red, context lista lo local, dice desde cuándo y sale con 0» |
| con el candado tomado, espera 60 s | «con el candado tomado, context vuelve en menos de 5 s» |
| `check` integra | «check no hace fetch» (un remoto que cuenta los `fetch`) |
| no nombra la épica que falta | «una tarea que cita epic-007, que el main local no tiene, la nombra en OPS» |

## Decisiones

1. **Decidido el 2026-11-29: `context` integra si la última integración tiene más de 60 segundos, y bajo `autobuild`
   más de 10 minutos.** El plan dice «integra antes de listar» sin intervalo, y 10 minutos sólo para `autobuild`.
   Contra GitHub, integrar cuesta del orden de segundos (§2), y con 60 s quien lista dos veces seguidas no paga dos
   `fetch`. Las dos cifras se confirman en el piloto, como los demás intervalos.

**Se decidió acá, como construcción: `autobuild` lo dice con una bandera.** Dicta `--sync-every 10m` en cada `context`,
igual que ya dicta `--runner-id` (`automatization/workflows/autobuild.js:841-858`, caso 606; en `5dc8d7be` el bloque va
de `:841` a `:863`, con `runnerFlag` en `:863`). Una variable de entorno no serviría: `autobuild` no exporta ninguna
`CAUCE_*` a sus agentes, y un prefijo `VAR=` delante del comando no pasa un permiso `Bash(node:*)`, que es la razón que
ese mismo comentario da para la bandera. La bandera sólo cambia el intervalo y no apaga la integración, así que no es un
escape (R27).

## Tradeoffs

- **Latencia de `context`**: del orden de un `fetch` contra GitHub cuando toca integrar. Bajo `autobuild`, una vez cada
  10 minutos.
- **`context` escribe en el árbol**: integrar es el paso 5 del 590, que actualiza lo que llegó. Hasta hoy `context` no
  escribía nada, y una sesión que listaba no cambiaba el disco. Es lo que el plan pide, y la carrera con otra sesión la
  cuida el mecanismo de apartar del 590.
- **Retroceso posible**: `context` lo leen todos los recorridos (`autobuild` lee su `--json`). Su salida sin la clave y
  con un árbol al día tiene que ser la de hoy salvo la línea `ÁRBOL` u `OPS`, y `autobuild-tree.test.js` sigue verde.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`. Se encontró al buscar a dónde había mandado el 590
«que `ops` integre antes de listar» y ver que la 1c del plan no lo tenía.

## Relacionados

- 590, el borde con la 1c que dejó esto acá.
- 614, `done` que decide sin integrar: con la opción A comparten cómo se integra sin frenar.
- 615, el estado de la última integración y el lanzador.
- 621, lo que `context` tiene que mostrar de lo que la integración dejó afuera.

## Cierre

Se construyó junto con el 610 y el 614, en un solo diff sin commitear sobre `5dc8d7be` en `feat/large-teams`: la
integración de lectura de este caso es la misma que usa `done` en el 614, y el estado de la última integración vive en
el mismo módulo que lo pendiente del 610 (`engine/cli/tasks-state.js`). Por eso se midieron y revisaron juntos. El motor
es puro, sin modelo; la parte de `autobuild` es un texto que ejecuta un agente, y se corrió una vez de verdad (punto 7).
Se cerró después del contraste del cierre, de aplicar sus correcciones y de `npm run ci` sobre el código final. Lo del
diff que es de este caso:

- `engine/cli/tasks-fresh.js` (nuevo): `interval` (`:27`), `freshen` (`:37`), `lines` (la línea `ÁRBOL`, `:50`),
  `missing` (`:63`) y `opsLines` (`:85`); el candado se espera 2 s (`SHORT_WAIT_MS`), la red 15 s (`READ_NETWORK_MS`),
  el intervalo por defecto es de 60 s y el más largo, de 10 m.
- `engine/cli/tasks-state.js`, la parte de `cauce-sync.last`: `lastOf`, `stamp` y `failureOf` (`:121-139`), con
  `integrated`, `tried` y `failure`.
- `engine/cli/tasks-sync.js`: `integrate` recibe `wait` y `network`, y sella `cauce-sync.last` con el candado tomado;
  `fetch` recibe `limit`.
- `engine/cli/planning.js`: `context` integra al empezar (`:116`), suma `treeSync` y `opsMissing` al JSON y las líneas
  `ÁRBOL` y `OPS` (`:291`); un `--sync-every` que no sirve sale con USAGE. `args.js` y `ops.js`: `--sync-every`.
- `automatization/workflows/autobuild.js`: `SYNC_EVERY = ' --sync-every 10m'` (`:866`) en los cuatro `context` que
  dicta (`:975`, `:1061`, `:1887` y `:3031`), después de `${P}` para no partir `--line X --runner-id` ni
  `--runner-root X --json`.
- Pruebas: `test/cli/context-sync.test.js`, nueva, con 9; las regex de `workflows-build.test.js`, `autobuild.test.js` y
  `autobuild-line.test.js`; y `hang()` en `test/support/tasks-bench.js`, el remoto colgado.

Contra el caso:

- **Prioridad**, media: no se movió. La cola vieja que la sostenía se achica a lo sumo al intervalo: 60 s a mano, 10 m
  bajo `autobuild`.
- **Resumen**: `context` integra antes de listar, y con él `done` (614) y el cierre del día (610). `ops tree` no
  integra (anotado). Lo que `autobuild` lee en cada fase es `context --json` con `--sync-every 10m`: integra a lo sumo
  cada 10 minutos, y una corrida real lo mostró: la primera lectura integró y las siguientes no repitieron (abajo). Lo
  que falta de ops lo nombra
  `context` en las líneas `OPS`; `sync` sigue diciendo sólo cuántos commits (abajo).
- **Reproducción y Síntoma**: repetidos sin modelo con `repro.js`, en sidecar y embebido. Con el motor de `5dc8d7be`
  (`622-baseline-*.txt`, 11:19) dio lo del caso; con el código final (`622-close-*.txt`, 12:48), igual a la de la
  revisión 1 salvo los hashes:

```
                                                       5dc8d7be   final (sidecar y embebido)
ana: ops tree nombra beto.nuevo, antes de nada         false      false
ana: ops tree nombra beto.nuevo después de context     false      true
ana: ops tasks sync después                            integra    ✓ el árbol de tareas ya estaba al día
sin la clave tasks                                     —          idéntico a 5dc8d7be (diff vacío)
```

- **Causa raíz**: las citas, abiertas en `5dc8d7be` (el caso cita `a3ff0210`). `context` es `planning.js:107`, no
  `:106`; `integrate` lo llaman `claims-tree.js:219` y `tasks-publish.js:341`, no `:203` y `:323`, y también
  `tasks-consolidate.js:352`, que el caso no nombra; la mención de `autobuild` es `:2772`, no `:2752`; y lo que `report`
  dice del `main` de ops es `tasks-sync.js:417-418`, no `:369-374`.
- **Fix propuesto**, paso por paso:
  1. *`context` integra antes de listar, con una espera corta*: hecho, 2 s de candado. Si no se pudo, lista lo local y
     lo dice: «ÁRBOL  local, integrado por última vez a las HH:MM (sin red)», con la fecha si fue otro día y «sin
     integrar todavía en esta máquina» si nunca. La causa dice «sin red», «no respondió en 15 s» u «otro ops tasks sync
     tiene el candado», y con el origen distinto, el motivo de `integrate` (sin prueba propia, abajo). Pruebas en
     `context-sync.test.js:89`, `:107` y `:156`.
  2. *La frecuencia, con `cauce-sync.last`*: hecho distinto en una cosa. El intervalo se mide contra el último intento y
     no contra la última integración que salió: sin red no se reintenta en cada `context`, y el fallo se sigue diciendo
     mientras dure el intervalo. 60 s por defecto; `autobuild` dicta `--sync-every 10m` (`:61` y `:147`).
  3. *Lo que falta de ops*: hecho distinto. Lo calcula `context` y no `integrate`, comparando `refs/heads/<main>` con
     `refs/remotes/origin/<main>` que trajo el último `fetch`: «OPS    tu main de ops no tiene epic-007 (la citan 3
     tareas): traelo», y otra línea con las entradas de `done/` consolidadas que faltan (`:127`). El reporte de `sync`
     sigue diciendo sólo cuántos commits faltan.
  4. *Los guards y `check` no integran*: hecho. «check no hace fetch» (`:120`) cuenta los pedidos al remoto; ningún
     guard llama a `freshen` ni a `integrate` (`grep -rn "freshen\|integrate(" engine/hooks engine/cli/validate.js`, sin
     resultados, al cerrar).
- **Sin la clave `tasks`**: comprobado, `probe-nokey.js` da lo mismo que `5dc8d7be` en `context` y `context --json`,
  sidecar y embebido (`nokey-close.txt`, 12:48).
- **Mutaciones declaradas**: las seis, rojas (`mutations.txt`, 11:41); la del candado tardó 61 s, la espera vieja. Al
  cerrar, N1 y N2 sobre el código final, rojas (`close-mutations.txt`, 12:50).
- **Decisión 1**: hecha como se decidió el 2026-11-29. **La bandera de `autobuild`**: hecha; su texto lo cuida `:147`.
- **Tradeoff 1**, latencia: contra GitHub no se midió (queda para el piloto). En el banco, con el candado tomado
  `context` vuelve en menos de 5 s, y con el remoto colgado sale en unos 16 s (`rev2-green.txt`), cuando antes de la
  revisión 1 tardaba 120,3 s (`rev1/probe-b-default.out`).
- **Tradeoff 2**, `context` escribe en el árbol: es `integrate`, con el mecanismo de apartar del 590. Lo que marca el
  617 lo dice por stderr, como cualquier comando que integra, así que `context --json` no se ensucia (revisión 1).
- **Tradeoff 3**, retroceso: `autobuild-tree.test.js` y las pruebas de `autobuild` siguen verdes dentro de la cadena de
  ci (2408 de 2408); sin la clave, la salida es la de antes.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 614 usa el mismo `freshen`, sin intervalo; el 615 suma una línea con el estado que recibe; el 621
  no cambia: `context` integra y después muestra lo retenido como antes.

Lo que el enunciado no preveía:

- **La lectura heredaba el tope de red de `sync`, 120 s** (revisión 1, B3): con un remoto colgado, `context` tardaba
  120,3 s, y bajo `autobuild` eso es un `context` así cada 10 minutos. `integrate` recibe ahora `network`, y la lectura
  usa un tope propio. Primero fue de 5 s; la revisión 2 (T2) mostró que un remoto sano pero lento, de 6 s, se cortaba y
  se nombraba «sin red», y que el comentario citaba 2-3 s contra un p95 de 6,0 s del plan (§2, anexo, punto 1). Quedó en
  15 s, y el corte se nombra «no respondió en 15 s».
- **Decidido el 2026-11-30 por quien coordina:** `--sync-every` acepta de 0 a 10 m, y más es un error de uso: un
  intervalo mayor que el de `autobuild` ya no sería un intervalo sino una forma de apagar la integración (R27). Y el
  tope de red de la lectura es de 15 s.
- **Un `fetch` cortado por tiempo deja hijos de git huérfanos**: `spawnSync` mata a `git` y no a sus hijos. Pasaba igual
  con el tope de 120 s; ahora el corte llega antes y más seguido (revisión 2). Al cerrar se vieron dos `upload-pack` de
  las pruebas del remoto colgado, que terminaron solos a los 30 s, cuando termina su `sleep`.

Anotado, sin arreglar. Ninguno impide entregar.

- **`ops tree`, `ops human` e `ops inbox` no integran**: el caso pide sólo `context`.
- **La latencia contra GitHub** de `context` cuando toca integrar no se midió; queda para el piloto, con los intervalos.
- **Los hijos huérfanos de git** al cortar por tiempo, que ya pasaban antes de este diff.
- **El comentario de `READ_NETWORK_MS`** (`tasks-fresh.js:19-20`) dice que un `context` de 120 s «se come el tope de la
  herramienta que lo corre». Para Claude Code está documentado —su herramienta Bash corta a los 120 000 ms por defecto—;
  para los otros runners no se comprobó. **Corregido** el 2026-11-30 a las 15:07 por quien coordina: el comentario
  habla ahora de la herramienta Bash de Claude Code. Su línea 17 decía además «y traer sólo cuesta menos», que la
  decisión 1 del 614 marca como hipótesis no medida (R14); lo marcó el contraste del cierre, y quien construyó lo
  corrigió a las 15:19: «traer sin empujar no se midió aparte», y el tope se justifica como 2,5 veces ese p95
  (`tasks-fresh.js:16-19`).
- **De la corrida real, conducta de los agentes y no de este diff**:
  - el agente de Build mutó en el árbol de trabajo del producto y no en una copia, contra R23; lo revirtió, y el commit
    trae el código sin la mutación;
  - volvió a aparecer el `; echo "EXIT:$?"` denegado: seis lecturas de `context` y el `done` corrieron al segundo
    intento, sin el `echo` (44 denegados en total);
  - el agente `human-checkpoint` invocó `/commit` porque la sesión del banco carga el CLAUDE.md global de la máquina.

Lo corrido (scratchpad de la sesión: `evidencia-610-622-614.md`, `610-622-614-*` y los archivos que se nombran). Las
horas de la línea de base, el plan (`622-plan.md`, 11:25:57), el primer y el último cambio son las del 610. El archivo
nuevo de este caso nació a las 11:33:31 (`tasks-fresh.js`) y su prueba a las 11:40:34.

- **La corrida real de `autobuild`**, autorizada por la persona el 2026-11-30 y corrida una vez con Claude Code
  (`622-autobuild/report.md`, de 14:52:18 a 15:04:24, USD 8,19, por encima de los USD 7 autorizados). El motor fue el
  diff de este caso tal como estaba a las 14:51 (`git stash create`, `82ab6e61`), en un banco sidecar de dos máquinas en
  `/var/tmp`: ana con `sumar` en la máquina 1, sin integrar lo de beto, y beto con `facturar (depende: sumar)`
  publicada. Llegó a Done (`{"done":["sumar"]}`). De las 13 invocaciones de `context`, las 12 que dicta `autobuild`
  llevan `--sync-every 10m`, y ninguna se negó por la bandera. La primera lectura integró y trajo lo de beto
  (`treeSync.outcome: "integrated"`, el reflog del árbol pasa de `c865e38` a `53a5af3`), y las cinco siguientes dijeron
  `recent`: la única integración posterior fue la del `done` (614). Ningún agente corrió `ops tasks sync`, `--now` ni
  `git push`. La única `context` sin bandera la intentó la sesión principal después del workflow, el permiso la frenó
  por la composición, y no es un comando que dicte `autobuild`.

- **El rojo**: contra `5dc8d7be`, `context-sync.test.js` dio 6 rojas de 7 (`red-head-context-sync.txt`, 11:29); la
  verde es «check no hace fetch», de ausencia, que pone roja N5. La del remoto colgado, roja contra la versión anterior
  a la revisión 1 —31 s— (`rev1-red-new.txt`, 12:18), y su texto nuevo, rojo antes de la revisión 2 (`rev2-red.txt`).
- **Las mutaciones**: N1 a N6 rojas en una copia de `ops copy` vista en verde antes (`mutations.txt`); R1-B3, sin el
  tope de la lectura, roja (`mutations-2.txt`). Al cerrar, N1 y N2 sobre el código final, en una copia nueva en
  `/var/tmp` con 34 de 34 en verde antes y después (`close-copy-green.txt` y `close-mutations.txt`); la copia se borró.
- **La sonda sin modelo**: la línea de base, la de después (11:38), la de la revisión 1 (12:22) y la de cierre (12:48).
- **Las sondas de la revisión 1 y la 2** con un remoto colgado y uno lento (`rev1/probe-b*.out`): 120,3 s antes, 5,23 s
  con el tope de 5 s, y el segundo `context` en 0,18 s, sin volver a intentar.
- **Dos revisiones independientes**: la 1 (12:03) aprobó con correcciones y marcó B3 como empeorado por el diff; la 2
  (12:34) aprobó con T2. La ronda de T2 la revisó quien coordina, leyendo `tasks-state.js:136-146` y
  `tasks-fresh.js:14-20`.
- **La cadena de `npm run ci` a mano** sobre el código de las 12:40: 2408 de 2408 y 182 archivos en su piso
  (`ci-chain-rev2b.txt`, 12:43-12:46).
- **El contraste del cierre** (`contraste-610-622-614.md`, 15:10-15:25), de un subagente que no construyó ni cerró:
  rehízo el rojo contra `5dc8d7be` con las pruebas finales, seis mutaciones, la recuenta de la corrida real, las anclas
  y las horas. Encontró dos mutaciones que sobrevivían (`610-D4` y `614-I`), un comentario que afirmaba sin medir
  (`tasks-fresh.js:17`) y textos imprecisos en los cierres, el CHANGELOG y el plan. Quien construyó sumó las dos
  pruebas y corrigió el comentario a las 15:19 (`610-622-614-builder-report.md`, «Contraste de los cierres»): en una
  copia verde antes de mutar (`contraste-copy-green.txt`, 2 de 2), `A1-D4` y `A2-614i` quedaron rojas
  (`mutations-3.txt`), y las afectadas y `test/repo` dieron 46 de 46 y 173 de 173 (`contraste-after.txt`). Los textos
  se corrigieron en el cierre.
- **`npm run ci`** sobre el código final, de 15:22 a 15:24: exit 0, 2409 de 2409 y 182 archivos en su piso
  (`610-622-614-npm-ci-2.txt`).

**Sin probar:** `autobuild` en embebido y con otro runner (la corrida real fue una, sidecar y Claude Code); un
`context` bajo `autobuild` pasados los 10 minutos, que en la corrida no ocurrió sin que `done` integrara antes; la
latencia de `context` contra GitHub; la
línea `ÁRBOL` con el origen distinto del de la clave, que no tiene prueba propia; y `ops tree` sin integrar, fuera de
alcance.

### Lista de cierre

1. hecho: `622-baseline-*.txt` (11:19), con el motor de `5dc8d7be`; el plan es de las 11:25:57, anterior al archivo
   nuevo del motor (11:33:31) y a la prueba (11:40:34).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: rojo contra `5dc8d7be` (`red-head-context-sync.txt`) y antes de cada revisión (`rev1-red-new.txt`,
   `rev2-red.txt`); verde, 2408 de 2408 en la cadena de ci y 34 de 34 en la copia de cierre.
4. hecho: las seis declaradas, rojas, más R1-B3; al cerrar, N1 y N2 sobre el código final. Ninguna sobrevive.
5. hecho: lo que se reemplaza es el `context` que listaba sin integrar. Lado a lado en la sonda (tabla de arriba); la
   aserción de ausencia es la de `:48`, que ana ve `beto.nuevo` sin correr `sync`, roja con N1. Sin la clave, diff
   vacío.
6. hecho: la sonda en bancos de `/var/tmp`, sin dobles, con el CLI y git reales, en sidecar y embebido, sobre el código
   final: lo viejo —`context` que lista lo de la última integración— se fue.
7. hecho: el caso enumera, desde el título y el Resumen, que `autobuild` no integra nunca, y el arreglo es un texto
   que un agente ejecuta. La corrida real que autorizó la persona (`622-autobuild/report.md`, USD 8,19) llegó a Done: 12
   `context` con `--sync-every 10m`, ninguna negada por la bandera; la primera lectura integró y trajo lo de beto; y
   el agente de cierre no corrió `sync` ni `--now`.
8. hecho: corrieron `context` con y sin intervalo, con `--sync-every` válido e inválido, sin red, con el candado tomado,
   con el remoto colgado, con lo que le falta a ops, `check`, y `autobuild` real en sidecar con Claude Code. No corrió
   el origen distinto. La sonda, la copia de cierre, la cadena de ci y la corrida real son posteriores al último cambio
   de conducta y a las pruebas; los comentarios de las 15:07 y de las 15:19 los cubre `npm run ci` de 15:22.
9. hecho: dos máquinas, dos modos, dos personas, dos motores y dos `context` seguidos que cuentan los `fetch`.
10. hecho: dependían del texto de los `context` de `autobuild` las regex de `workflows-build`, `autobuild` y
    `autobuild-line`, corregidas; de `integrate`, sus tres llamadores, sin cambio de conducta; de que `context` no
    escribía, `context --json` de `autobuild`, que sigue limpio en stdout. El 615 suma su línea.
11. hecho: dos revisiones independientes, la 1 aprobó con correcciones y la 2 aprobó; la ronda de texto la revisó quien
    coordina. Nada que impida entregar.
12. hecho: la pasada de quien construyó y la de quien cierra sobre el diff final; encontró el alcance del comentario
    de `READ_NETWORK_MS`, que quien coordina acotó a Claude Code a las 15:07 (`comments`, `repo` y `language`, 23 de
    23, confirmado por el contraste del cierre). El contraste encontró además «y traer sólo cuesta menos», afirmado sin
    medir, que quien construyó corrigió a las 15:19 (anotado); `test/repo` dio 173 de 173 después
    (`contraste-after.txt`).
13. hecho: `npm run ci` sobre el código final, después de las correcciones del contraste, de 15:22 a 15:24: exit 0, 2409
    de 2409 y 182 archivos en su piso (`610-622-614-npm-ci-2.txt`). Antes, a las 15:11-15:13, 2408 de 2408
    (`610-622-614-npm-ci.txt`), y la cadena a mano, 2408 de 2408 (`ci-chain-rev2b.txt`).
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, las citas, los cuatro pasos del Fix, la línea
    sin la clave, las seis mutaciones, la decisión y la bandera, los tres Tradeoffs, Contexto y Relacionados.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
