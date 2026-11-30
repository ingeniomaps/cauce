---
caso: 613
titulo: nadie avisa cuando una persona pasa de 3 commits en el día en el árbol de tareas
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 613 — Con cinco commits propios en el día, `ops` no dice nada: el aviso de más de 3 no existe

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: es «el aviso de más de 3» del punto 8 de la fase
1c (`docs/plans/large-teams.md:625-627`; §8, `:444-445`). No frena nada a propósito: es la señal con la que el piloto ve
quién dispara de más y por qué (§2, «una mediana de más de 3 commits por persona» refuta la hipótesis).

## Resumen

§8: «Sin tope que frene: lo que otro espera no puede quedar retenido, así que con más de 3 commits en el día `ops`
sólo avisa, para que se vea quién dispara de más y por qué». §14 lo repite: «sin tope que frene, con aviso desde el
cuarto». Hoy nadie cuenta.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `ana`
cierra una tarea que `beto` espera (1 commit) y después hace cuatro `ops tasks sync --now`, cada uno con una nota
cambiada.

## Síntoma

```
$ ana: cuarto ops tasks sync --now del día
✓ publicado en el árbol de tareas: 50699a4e, 1 ruta(s)
(exit 0)
commits de ana en el bare hoy: 5
publish ana: 1 note
publish ana: 1 note
publish ana: 1 note
publish ana: 1 note
publish ana: 1 done
```

El quinto commit del día sale sin aviso.

## Causa raíz

No hay conteo. Lo más parecido es `MANY = 3` en `engine/cli/claims-tree.js:22`, que avisa de más de 3 **hitos
reclamados a la vez** (`warnTooMany`, `:120-126`). Es otra cosa, del 592.

## Fix propuesto

- **Contar sobre lo publicado, no sobre lo local.** Después de una publicación que salió, `publishOwn` cuenta los
  commits de la rama del árbol desde la medianoche local cuyo mensaje es de esta persona:
  - `publish <persona>: …`;
  - `claim … (<persona>)`;
  - las formas nuevas del 618 y el 619 con `(<persona>)`.

  El autor de git no sirve, porque es el email de la máquina y no la clave (§3). El mensaje lo escribe el motor, así
  que su forma es contrato: depende del 612.
- **Desde el cuarto, la salida del comando que publicó lo dice**: «⚠ es tu 4.º commit del día en el árbol (2 reclamos,
  1 cierre esperado, 1 a pedido): si no esperaba nadie, lo propio sale en el cierre del día». Lo dicen `claim`, `done`,
  `--now` y el registro del sync despegado del 615, que `context` muestra.
- **El desglose sale del mensaje**, con el formato que decidió el 612: cada commit cae en una de cuatro clases, reclamo,
  alguien espera (`(someone waits)`), cierre del día (`(day close)`) y a pedido (sin sufijo).
- **Quien lidera lo ve en su `context`** (decisión 2): una línea por persona del alcance que pasó de 3 en un día de los
  últimos 7, leída del mismo `git log` que el conteo de `urgent` del 611.
- **Lo cuenta cada máquina sobre la rama integrada**, así que dos máquinas de la misma persona suman. Es lo que pide
  §8, que habla de la persona.

**Mutaciones declaradas (R29):** contar desde el quinto en vez del cuarto pone roja «el cuarto commit del día avisa y
el tercero no». Quitar la línea de quien lidera pone roja «carla ve que ana pasó de 3; beto no». Contar por autor de git en vez de por clave pone roja «los commits de beto no cuentan para ana».

## Decisiones

1. **Decidido el 2026-11-29: el cierre del día y lo pedido a mano se distinguen en el mensaje**, con ` (day close)`. Es
   la decisión 1 del 612, tomada junto con ésta: sin ella el desglose no puede separar lo pedido a mano.
2. **Decidido el 2026-11-29: lo ven también quienes lideran, en su `context`.** El plan dice «para que se vea quién
   dispara de más», y el aviso a la propia persona se ve sólo desde adentro. Va junto al conteo de `urgent` del 611 y
   lee el mismo `git log`, así que cuesta lo mismo.

## Tradeoffs

- **Leer el `git log` del día** después de cada publicación: decenas de commits con sesenta personas (§2, 139 a 145
  por día). Cuesta un `git log --since` local, sin red.
- **La medianoche local**: dos personas en zonas distintas cuentan días distintos sobre la misma rama. Es lo que pide
  «el día de cada persona es el suyo» (§8, `:436-437`).
- **Retroceso**: ninguno. Agrega una línea a una salida, y sólo desde el cuarto commit.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 612, la forma del mensaje que este conteo lee.
- 610 y 615: el commit del cierre del día cuenta como uno más.
- 611, el conteo semanal de `urgent`, que lee el mismo `git log`.

## Cierre

Se construyó junto con el 612, en un solo diff stageado sobre `18739c83` en `feat/large-teams`: este conteo lee la forma
del mensaje que fija el 612, y por eso los dos casos se midieron y revisaron juntos. Es motor puro, sin modelo. Se cerró
después del contraste del cierre (`contraste-612-613.md`), de aplicar sus ocho correcciones y de `npm run ci` sobre el
código final (`612-613-npm-ci.txt`). Lo del diff que es de este caso:

- `engine/cli/tasks-pace.js`, nuevo, 106 líneas, salvo `SUFFIX` (`:16`), que es del 612: `classify` (`:31`), que saca
  persona y clase del mensaje; `published` (`:45`), que lee `refs/remotes/origin/<rama>` con `--max-count=2000` (`READ`,
  `:22`) y filtra por fecha; `today` (`:68`); `warning` (`:72`); `ledBy` (`:79`) y `crowded` (`:87`), la vista de quien
  lidera; y `lines` (`:103`).
- `engine/cli/tasks-publish.js`: `publishOwn` da `pace` sólo si salió un commit (`:406-408`), y `report` imprime el
  aviso (`:424-425`). Por `report` lo dicen `done`, `done --reviewer`, `review` y `--now`.
- `engine/cli/claims-tree.js`: `publish` devuelve `pace` (`:80`) y `warnPace` (`:130-133`) avisa por stderr al reclamar
  un hito (`:168`), al soltarlo (`:212`) y con `--here` (`:276`). `engine/cli/claims.js:156-158`, al reclamar una tarea
  que reclama su hito.
- `engine/cli/tasks-consolidate.js:371-372`: el aviso en la salida de `consolidate`.
- `engine/cli/planning.js:264-266` y `:274`: `context` suma `pace` al informe y una línea `PACE` por persona para quien
  lidera. Quedó en 475 líneas.
- Pruebas: `test/cli/tasks-pace.test.js`, nuevo, con cinco (`:65`, `:84`, `:113`, `:140` y `:149`), y
  `test/cli/tasks-pace-paths.test.js`, nuevo, con dos (`:36` y `:54`). `test/support/english-words.txt` suma `backdated`
  y `led`, y `test/tools/coverage-baseline.json`, el piso de `tasks-pace.js` en 100/92/95.

Contra el caso:

- **Prioridad**, baja: no se movió. La señal con la que el piloto ve quién dispara de más ya existe, para la persona y
  para quien lidera.
- **Resumen**: hecho. Desde el cuarto commit del día, el comando que publicó lo dice, y no frena: sale con exit 0.
- **Reproducción y Síntoma**: repetidos sin modelo, con `probe-612-613.js` en `/var/tmp`, el CLI y git reales, con el
  motor de `18739c83` y no de `a3ff0210`, en sidecar, embebido y sin la clave (`613-baseline-*.txt`, 09:32). La mezcla
  no es la del caso —dos commits que alguien espera, un `done` y un `review`, y tres `--now`, no uno y cuatro—, y da lo
  mismo: ana llega a 5 en el día sin un aviso, y el `context` de carla, que lidera pagos, no dice nada. Con el código
  final (`612-613-close-probe-*.txt`, 10:40):

```
                           18739c83              final (sidecar y embebido)
ana, 4.º commit (--now)    sin aviso             ⚠ es tu 4.º commit del día en el árbol de tareas (2 que alguien
                                                 esperaba, 2 a pedido): no frena nada, y si nadie lo esperaba, …
ana, 5.º commit (--now)    sin aviso             ⚠ es tu 5.º commit … (2 que alguien esperaba, 3 a pedido) …
carla: ops context         sin línea             PACE   ana: 5 commits … el 2026-11-30 (…): pasó de 3
carla: context --json      sin pace              "pace":[{"day":"2026-11-30","person":"ana","count":5,…}]
beto: ops context          —                     idéntico a 18739c83
sin la clave tasks         —                     idéntico a 18739c83 (diff vacío)
```

- **Causa raíz**: las citas, abiertas. `claims-tree.js:22` (`MANY = 3`) y `:120-126` (`warnTooMany`) coinciden en
  `a3ff0210` y en `18739c83`; ahora son `:23` y `:121-127`. El plan, `:444-445`, `:436-437` y `:625-627`, coincide.
- **Fix propuesto**, paso por paso:
  - *Contar sobre lo publicado*: hecho. Se lee `refs/remotes/origin/<rama>` y no la rama local; la prueba de carla deja
    4 commits suyos sin publicar y no aparecen, y la mutación «contar lo local» la pone roja. La persona sale del
    mensaje: `publish <clave>: …` y `claim … (<clave>)`. Cualquier otro `… (<clave>)` cuenta como `other`, que es donde
    caerían las formas del 618 y el 619, que no están construidas: para contar, tienen que terminar en ` (<clave>)`.
    La clave tiene que cumplir `PE.KEY`, así que `(someone waits)` y `(day close)` no se leen como una persona.
  - *Desde el cuarto, la salida del comando que publicó lo dice*: hecho, con otro texto (abajo, decisión de quien
    coordina). Avisan `claim` de tarea y de hito, `done`, `--now`, `release`, `--here` y `consolidate`, cada uno con su
    prueba; `review` y `done --reviewer`, por el mismo `report` que `done`, sin prueba propia. El registro del sync
    despegado del 615 no existe, así que no hay dónde avisar: es del 615, y quedó escrito en sus Relacionados.
  - *El desglose sale del mensaje*: hecho, con una clase más que las cuatro del caso: `other` («otro»), para que una
    forma nueva no se esconda en otra clase. Los rótulos son «reclamo», «que alguien esperaba», «cierre del día», «a
    pedido» y «otro».
  - *Quien lidera lo ve en su `context`*: hecho. Una línea `PACE` por persona y día con más de 3 en los últimos 7, el
    día más nuevo primero, y `pace` en `--json`; con `leads.global`, todas las personas, y si no, las de sus equipos.
    Quien no lidera no recibe la clave `pace`. No lee «el mismo `git log` que el conteo de `urgent` del 611», porque el
    611 no está construido. `published` es lo que el 611 puede reusar, y hoy no se exporta; está escrito en sus
    Relacionados.
  - *Cada máquina cuenta sobre la rama integrada, y dos máquinas de una persona suman*: hecho; prueba de `:84`.
- **Mutaciones declaradas**: las tres, rojas (613-a, 613-b y 613-c, `612-613-mutations-2.txt`, 09:41, y otra vez en
  `612-613-r1-mutations.txt`, 10:20). 613-c no cuenta por autor de git sino sin filtrar por clave, que en el banco es lo
  mismo: todos los commits tienen el mismo autor (`WHO`). Al cerrar, 613-a y 613-c otra vez, sobre el código final.
- **Decisión 1**: hecha en el 612; acá, el desglose separa `closing` de `now`.
- **Decisión 2**: hecha (arriba).
- **Tradeoff 1**, leer el `git log` en cada publicación: medido. Sobre un árbol sintético de 100.000 commits,
  `--max-count=2000` tarda 0,00 s y `--since` de 7 días 0,03 s, en tres corridas (`612-613-r1-cost.txt`); la revisión 2
  midió 0,019 s sobre el historial de este repositorio. Es local, sin red.
- **Tradeoff 2**, la medianoche local: hecho así, con una consecuencia que el caso no preveía (abajo).
- **Tradeoff 3**, ningún retroceso: comprobado en la sonda. Sin la clave, diff vacío; el `context` de beto, que no
  lidera, idéntico. Con la clave, lo único que cambia hasta el tercer commit es que quien lidera recibe `pace: []` en
  `--json` (Anotado).
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 612 da la forma que esto lee; el commit del cierre del día del 610 va a contar como `closing`; el
  615 y el 611, abajo.

Lo que el enunciado no preveía:

- **`--since` cortaba el recorrido** (revisión 1, C1). git deja de recorrer en el primer commit más viejo que el corte,
  así que uno con la fecha de committer atrasada escondía los de hoy que quedaban detrás: la revisión lo reprodujo con
  `count: 2` sobre 4. Ahora se lee por cantidad, `--max-count=2000`, y la ventana la decide el filtro `at >= since`.
  `--since-as-filter` se descartó: entró en git 2.37 y el motor pide 2.31. Prueba de `:140`, roja contra la ronda 0
  (`612-613-r1-red-v1.txt`); la ponen roja volver a `--since` y quitar el filtro. Con más de 2000 commits en un día se
  pierde lo primero de ese día, y el comentario de `READ` lo dice (ronda 2).
- **El aviso por cada camino** (revisión 1, C2). `release`, `--here`, `claim <hito>` y `consolidate` avisaban sin
  prueba, y quitarles el aviso sobrevivía. `tasks-pace-paths.test.js` los lleva a ana de 3 a 7 y a 4.
- **El alcance de quien lidera** (revisión 1, C3). Quitar el filtro de alcance o el de `global` sobrevivía, porque en el
  banco todos eran de pagos. La prueba de `:113` suma a dani, de ventas, que carla no ve y eva, con `leads.global`, sí.
- **La rama que lee `crowded`.** La ronda 1 la cambió a la de la clave, y la revisión 2 mostró que da lo mismo que
  `symbolic-ref HEAD` por construcción: el árbol monta sólo con HEAD en la rama de la clave
  (`engine/planning/view.js:63-64`). La mutación sobrevivía y lo que sobraba se quitó (ronda 2, `tasks-pace.js:91`).
- **Decidido el 2026-11-30 por quien coordina:**
  - el aviso dice «si nadie lo esperaba, lo propio puede quedar en esta máquina y salir con lo próximo que se publique»
    y no «sale en el cierre del día», porque el cierre del día no existe; cuando lo traiga el 610, esa frase de
    `warning` cambia, y lo dicen los Relacionados del 610;
  - soltar un hito, que sale `publish <persona>: 1 claim`, cuenta como «a pedido» (612);
  - el conteo usa el día local de la máquina que cuenta, como pide el caso y §8.

Anotado, sin arreglar. Ninguno impide entregar.

- **El conteo se puede forjar** con un mensaje escrito a mano: un commit `publish beto: …` hecho por ana infla el de
  beto, uno sin la forma no cuenta. El efecto es sólo un aviso, entre compañeros del mismo árbol (revisión 1).
- **Quien lidera agrupa por su propio día local**, no por el de cada persona: con zonas distintas, a ana pueden avisarle
  con 4 en su día mientras carla ve 3 y 1. Y el resto del motor fecha con `TODAY()`, que usa la zona del proyecto o UTC
  (303): no se comparan en ningún lado, pero las fechas de `PACE` pueden no coincidir con las de `done/`.
- **`pace: []` en `--json`** para quien lidera aunque nadie pase de 3. Es aditivo: `autobuild` hace `JSON.parse` y el
  `CONTEXT` de agent-propose es otro esquema (revisión 1).
- **`--here` cuenta como «reclamo»**, porque su mensaje es un `claim`.
- **La vista de quien lidera es la del último integrar**: `context` no hace fetch (622).
- **Una prueba que cruce la medianoche** mientras corre puede fallar: las fechas de las pruebas salen de `Date.now()`.
- **Más de 2000 commits en un día** pierden lo primero de ese día (arriba).
- **Un hook de verify frenó una llamada de la revisión 2**, cuando armaba las sondas `since` y `scope` en `/var/tmp`:
  falló una prueba de tiempo ajena al diff con diez mutantes corriendo. Que fuera la carga es hipótesis: no se volvió a
  correr sola. Lo que esas sondas medían lo miden hoy las pruebas de `:140` y `:113`.

Lo corrido (scratchpad de la sesión, archivos `613-*` y `612-613-*`). La línea de base se corrió a las 09:31:48-52 y se
guardó a las 09:32:09; el plan (`613-plan.md`) es de ese mismo segundo y se declara escrito antes del primer cambio. La
hora del primer cambio al código no quedó registrada: el `mtime` más viejo de un archivo del motor cambiado es 09:33:17,
y es el de su último cambio. El último cambio al código es de las 10:36:20 (`tasks-pace.js`, ronda 2) y el último a las
pruebas, de las 10:47:24 (`publish-reason.test.js`, sólo el comentario de `:72-73`); el último a `tasks-pace.test.js`,
de las 10:23:08, los ajustes que pidió la puerta en la ronda 1.

- **El rojo**: contra `18739c83`, el archivo entero falla porque el módulo no existe (`613-red-head-full-file.txt`), y
  sin el `import` las tres de integración fallan cada una por su aserción (`613-red-head-per-test.txt`, 09:36:33). La de
  `:140`, roja contra la ronda 0 (`612-613-r1-red-v1.txt`, 10:15). Las dos de `tasks-pace-paths.test.js` dan verde
  contra la ronda 0, porque el código ya estaba bien: su rojo son las cuatro mutaciones de C2.
- **Las mutaciones**, en copias de `ops copy` vistas en verde antes de mutar: las tres declaradas y seis extra (09:41,
  `612-613-mutations-2.txt` y `612-613-mutations-extra.txt`); después de la ronda 1, 21 en una copia nueva, 10 de 10 en
  verde antes (10:20, `612-613-r1-mutations.txt`): las 6 declaradas de los dos casos, volver a `--since`, quitar el
  filtro de fecha, las 4 de C2, las 2 de C3 y 7 extra. Ninguna sobrevivió. Esas 21 corrieron antes de los ajustes de
  las 10:23 a `tasks-pace.test.js`, que sólo tocaron dos comentarios y un nombre. La revisión 2 repitió 8 de ellas y
  vio sobrevivir la de la rama, que se quitó. Al cerrar, en una copia nueva en `/var/tmp` con el código final, 10 de 10
  en verde antes de mutar: 613-a (contar desde el quinto) pone rojas cinco, entre ellas la de `:65`, y 613-c (sin
  filtrar por clave) la de `:84`; restaurada, 10 de 10 (`612-613-close-mutations.txt`, 10:40:05). La copia se borró.
- **La sonda sin modelo**: la línea de base, la de la ronda 0 (09:44), la de la ronda 1 (10:19) y la de cierre
  (`612-613-close-probe-*.txt`, 10:40:15 a 10:40:18), idéntica a la de la ronda 1 salvo los hashes, y sin la clave
  idéntica a la línea de base. Los bancos los borró la propia sonda, y se comprobó que no quedaron.
- **El retroceso**: 254 de 254 sobre 19 archivos (`612-613-regression-v1.txt`, 09:37, ronda 0).
- **Dos revisiones independientes**, de subagentes que no construyeron. La 1 (`612-613-review-1.md`, 10:13) aprobó con
  C1, C2 y C3, corregidas en la ronda 1. La 2 (`612-613-review-2.md`, 10:35:53) aprobó con R1, la rama de `crowded`,
  quitada en la ronda 2 (10:36:20) junto con la salvedad de `READ`; esa ronda la revisó quien coordina.
- **La cadena de `npm run ci` a mano**, sin `npm`, con lo nuevo stageado: sobre la ronda 0, exit 0, 2370 de 2370 y 179
  archivos en su piso (09:49); la primera de la ronda 1 cayó por dos comentarios en minúscula y un nombre de persona
  como variable (`612-613-r1-ci.txt`), y la segunda dio exit 0, 2373 de 2373 y 179 en su piso, con `tasks-pace.js` en
  100/93,62/100 (`612-613-r1-ci-2.txt`, 10:26). Sobre el código final, `test/cli` y `test/repo`: 395 de 395
  (`612-613-r2-tests.txt`, 10:37:27).
- **El contraste del cierre** (`contraste-612-613.md`, 10:45 a 10:58), de un subagente que no construyó ni cerró.
  Rehízo el rojo contra `18739c83` con las pruebas finales (57, 8 rojas, `:61` verde, `contraste-612-613-red-head.txt`,
  y 5 de 5 rojas en `tasks-pace.test.js` con `classify` sustituido, `contraste-612-613-red-head-pace.txt`), corrió
  cuatro mutaciones más sobre el código final, todas rojas (`contraste-612-613-mutations.txt`), y `test/repo` (173 de
  173) y las pruebas de los dos casos (73 de 73) sobre el árbol final, posteriores al último cambio a las pruebas
  (`contraste-612-613-repo.txt` y `contraste-612-613-tests.txt`). Trajo ocho correcciones, y se aplicaron todas.
- **`npm run ci`** sobre el código final, con el caso y el CHANGELOG escritos (`612-613-npm-ci.txt`, 11:04): exit 0,
  2373 de 2373 y «179 archivo(s) en su piso o por encima».
- **Después de pasar el estado a `resuelto`**: `issues`, `language` y `foreign-names`, en verde.
  Las cuatro del contraste: avisar desde el tercero (5 rojas, `:65` por «el tercero no avisa»,
  `contraste-612-613-m1-detail.txt`), sin ` (day close)`, sin la línea `PACE` y quien lidera ve desde 3 (`:113`).

**Sin probar:** el aviso
de `review` y de `done --reviewer` con prueba propia (pasan por el mismo `report`); dos máquinas en zonas horarias
distintas; más de 2000 commits en un día; y una instancia real con la clave `tasks`.

### Lista de cierre

1. hecho: `613-baseline-*.txt`, corrida a las 09:31:48-52 y guardada a las 09:32:09, con el motor de `18739c83`: 5
   commits de ana sin aviso, y el `context` de carla sin nada. El plan es de las 09:32:09; la hora del primer cambio no
   quedó registrada.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: en rojo contra `18739c83`, el archivo y cada una de las tres de integración (`613-red-head-*.txt`); la de
   `:140`, contra la ronda 0; las de `tasks-pace-paths`, por las mutaciones de C2. En verde, 10 de 10 en la copia
   final y 395 de 395 en `test/cli` y `test/repo` (`612-613-r2-tests.txt`).
4. hecho: las tres declaradas, rojas dos veces, más 15 de las revisiones y extra (`612-613-r1-mutations.txt`); 613-a y
   613-c sobre el código final al cerrar (`612-613-close-mutations.txt`), y en el contraste avisar desde el tercero, sin
   la línea `PACE` y quien lidera ve desde 3, rojas (`contraste-612-613-mutations.txt`). Sobrevivieron siete en la
   revisión 1 (C2 ×4, C3 ×2 y quitar el filtro de fecha), contestadas sumando pruebas en la ronda 1 y rojas en
   `612-613-r1-mutations.txt` y en la revisión 2; y una en la revisión 2, la rama de `crowded`, contestada quitando lo
   que sobraba.
5. hecho: el caso agrega, y lo que reemplaza es `--since` por `--max-count` (ronda 1) y el flujo del final de
   `claimTask`, que vuelve antes si no publicó. Lo de antes y lo de después lado a lado, en la sonda: sin la clave,
   diff vacío; con ella, sólo las líneas nuevas, y el `context` de beto idéntico. La aserción de ausencia que se vio
   roja es la de beto sin `pace` (`:113`), con «quien no lidera ve todo»; la de «el tercero no avisa» (`:65`) la pone
   roja avisar desde el tercero (`count < MANY` en `warning`), corrida en el contraste: 5 rojas, `:65` por `sidecar: el
   tercero no avisa` (`contraste-612-613-m1-detail.txt`).
6. hecho: la sonda en bancos de `/var/tmp` con `ops init`, la clave `tasks`, el CLI y git reales, sin dobles, en sidecar
   y embebido, sobre el código final (10:40). Lo viejo se fue —el 4.º y el 5.º commit ya no salen mudos, y el `context`
   de carla ya no calla— y lo nuevo aparece.
7. no aplica: el cambio es motor puro, sin modelo ni runner.
8. hecho: corrieron sidecar, embebido y sin la clave; `done`, `review`, `--now`, `claim` de tarea y de hito, `release`,
   `--here` y `consolidate`; texto y `--json`; carla, eva y beto. No corrió `done --reviewer` con el aviso, ni dos zonas
   horarias. La sonda y las mutaciones de cierre son posteriores al último cambio al código y anteriores al de las
   pruebas (10:47:24, un comentario del 612); las del contraste, `test/repo`, las pruebas de los dos casos y `npm run
   ci` (11:04), posteriores a todo. La cadena a mano y el retroceso de 254 son de las rondas 0 y 1.
9. hecho: dos máquinas de ana que suman y dos personas que no se mezclan (`:84`), dos líderes con alcances distintos y
   dos equipos (`:113`), dos modos y dos motores (`18739c83` y el final).
10. hecho: quien lee mensajes del árbol, buscado por la revisión 1: sólo esto. `context --json` gana `pace` sólo
    para quien lidera; `autobuild` lo parsea y no lo lee, y ningún workflow lee las líneas `PACE`. Sin la clave,
    `publishOwn` se niega antes de contar. Lo que les toca al 610, al 611 y al 615 está en sus Relacionados. Las citas
    al plan que corrió el agregado al punto 8 se corrigieron (615), y también las que ya estaban viejas (618, 619 y
    624).
11. hecho: dos revisiones independientes. La 1 (10:13) aprobó con C1 a C3, corregidas en la ronda 1; la 2 (10:35:53)
    revisó la ronda 1 y aprobó con R1, aplicada en la ronda 2, que revisó quien coordina. Lo que anotaron está en
    «Anotado».
12. hecho: la pasada de quien construyó (rondas 0 y 1) y la de quien cierra sobre el diff final: el encabezado de
    `tasks-pace.js`, los de `READ`, `classify`, `published`, `today`, `warning`, `ledBy` y `crowded`, el de la lectura,
    el de `warnPace`, el de `context`, el de `publishOwn` y los de las dos pruebas nuevas. El de `context` y el de
    `crowded` hablan de lo mismo desde dos lados —quién lo ve y qué devuelve—, y no se copian. La puerta de comentarios
    pasó sobre el árbol final en `test/repo` (`contraste-612-613-repo.txt`, 173 de 173) y en `npm run ci` (11:04).
13. hecho: `npm run ci` sobre el código final, con lo nuevo stageado y el caso y el CHANGELOG escritos: exit 0, 2373 de
    2373 y 179 archivos en su piso (`612-613-npm-ci.txt`, 11:04). Antes, la cadena a mano sobre la ronda 1 (exit 0,
    2373 de 2373, 179 en su piso).
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, las citas de Causa raíz, los cinco pasos del
    Fix, las mutaciones, las dos decisiones, los tres Tradeoffs, Contexto y Relacionados. Lo que les toca a otros está
    escrito en sus Relacionados: al 610, el texto del aviso; al 615, el aviso en su registro; al 611, exportar y reusar
    `published`. Las tres decisiones de quien coordina están además en la sección 14 del plan.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
