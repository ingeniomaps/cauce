---
caso: 614
titulo: ops done decide quién espera sin integrar, y una dependencia que esta máquina no trajo no lo hace publicar
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 614 — `ops done` busca quién espera en el árbol de la última integración: lo que otra persona publicó después no cuenta

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es la mitad que le quedó al 593 y que el plan
pone en el punto 8 de la fase 1c (`docs/plans/large-teams.md:627-629`: «Se decide acá si se integra antes de decidir o
si alcanza con el cierre del día»). No es alta por dos cosas: afecta sólo la ventana entre la última integración de
quien cierra y su cierre, y un 1 % de los cierres tiene a alguien esperando (§2, punto 4). Pero cuando pasa, quien
espera espera hasta el cierre del día, que es justo lo que la fila «Algo que otro espera» de §8 existe para evitar.

## Resumen

`ops done` en el árbol decide si alguien espera con lo que hay en disco, y sólo después, si decide que sí, integra y
publica. Una tarea de otra persona con `(depende: <mi tarea>)`, publicada después de mi última integración, da un falso
«nadie la espera». El cierre queda local, y ni el `ops tasks sync` siguiente, que sí trae esa tarea, lo publica.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

1. `beto`, en la máquina 2, publica `people/beto/backlog/suyo.md` con `facturar (depende: sumar)` (`--now`).
2. `ana`, en la máquina 1, sin integrar desde antes, toma `sumar` y la cierra.
3. `ana` integra, y `beto` integra y mira su cola.

## Síntoma

```
$ beto: ops tasks sync --now (publica facturar, que depende de sumar)
✓ publicado en el árbol de tareas: 782300dc, 1 ruta(s)
(exit 0)
$ ana (sin integrar desde antes): ops done sumar
✓ ../acme-ops-tasks/done/sumar.md
✓ ../acme-ops-tasks/people/ana/claims/sumar.md (reclamo soltado)
Queda en el árbol de tareas de esta máquina: nadie la espera, y sale con lo próximo que publiques (ops tasks sync --now lo adelanta).
…
bare tasks se movió: false
$ ana: ops tasks sync
✓ árbol de tareas integrado: f68c9fa8..782300dc, 1 ruta(s) al día
(exit 0)
$ beto: ops context --hito suyo (WAIT)
TASK   (sin tarea disponible)
WAIT   facturar: espera a sumar (ana)
```

`facturar` ya estaba publicada. `done` dijo «nadie la espera», y después de integrar `ana` tiene la tarea en disco y
el cierre sigue sin salir. `beto` sigue esperando.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/done.js:98-100` (`publishClosed`): `V.of(root)` y `DP.treeTasks(view)` leen el disco, y `waitersOf`
  decide con eso. La integración llega recién dentro de `TP.publishOwn` (`:106`), y sólo si ya se decidió que alguien
  espera.
- `engine/cli/tasks-sync.js:378-388`: `ops tasks sync` sin `--now` integra y no vuelve a mirar si algún cierre propio
  sin publicar tiene ahora a alguien esperando.
- Lo anotó el 593 en su `## Cierre` («La decisión "alguien espera" se toma antes de integrar»), y el plan lo puso en el
  punto 8.

## Fix propuesto

Lo decidido, la opción **A** (abajo):

- `publishClosed` integra antes de decidir: `S.integrate(instance)`, con la espera corta del candado. Después lee la
  vista y decide.
- Si integrar no se puede (sin red, candado tomado, origen distinto), decide sobre lo local, como hoy, y lo dice: «no se
  pudo integrar (sin red): se buscó quién espera en el árbol de esta máquina». Así un falso «nadie la espera» deja de
  ser mudo.
- Si alguien espera, `publishOwn` integra otra vez, como ya hace. El segundo `fetch` cuesta, y se acepta antes que pasar
  un resultado de integración entre dos tomas del candado.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `publishClosed` no integra antes de decidir | «una dependencia publicada desde la otra máquina, sin integrar, hace publicar el cierre» (la reproducción de arriba) |
| sin red, el aviso no dice que se decidió sobre lo local | «sin red, done dice que buscó en el árbol de esta máquina» |
| integrar rompe el `done` sin red | «sin red, el cierre queda escrito y exit 0», del 593, que tiene que seguir verde |

## Decisiones

1. **Decidido el 2026-11-29: `ops done` integra antes de decidir quién espera (opción A).** Es la fila del plan que
   existe para lo que otro espera; el costo cae sobre quien cierra y no sobre quien espera, y sin red degrada a lo de
   hoy. Con la opción B, quien espera podía esperar hasta el cierre del día de quien cerró, que puede ser al otro día.
   - Costo: una integración por cierre en el árbol. Contra GitHub, un ciclo de integrar **y empujar** cuesta 2 a 3 s
     (§2, anexo). Integrar sin empujar debería costar menos, pero es una hipótesis: no se midió. Hoy un `done` local
     que nadie espera tarda 519-535 ms, según la medición del `## Cierre` del 593.
   - No se propone una tercera forma (que `sync` vuelva a mirar los cierres propios sin publicar después de cada
     integración): cubriría la dependencia declarada **después** del cierre, y eso cambia un costo que el plan ya
     decidió (§8, `:430-431`).

## Tradeoffs

- **Latencia de `done` en el árbol**: de medio segundo a unos segundos contra GitHub, a lo sumo los 2 a 3 s de un ciclo
  entero. Se mide en el piloto. Si molesta, se
  integra sólo cuando la última integración tiene más de N minutos, con el mismo estado que el 622.
- **El candado**: integrar en `done` toma el candado del worktree. Si otro sync lo tiene, se espera hasta
  `CAUCE_SYNC_WAIT_MS`, y eso no se suma: `publishOwn` ya espera lo mismo.
- **Retroceso posible**: `done-waits.test.js` (11 pruebas, del 593) tiene que seguir verde, y la salida de un `done` que
  nadie espera, con y sin red, va lado a lado con la de `HEAD`.

## Contexto de descubrimiento

Anotado en el `## Cierre` del 593 («Anotado, sin arreglar») y puesto en el punto 8 de la 1c del plan. Reproducido en la
redacción de los casos de la 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 593, del que es la mitad pendiente.
- 622, que hace que `context` integre antes de listar: achica la ventana, y con la opción A comparten cómo se integra
  sin frenar.
- 610, el cierre del día, que es el techo de la espera si se elige B.

## Cierre

Se construyó junto con el 610 y el 622, en un solo diff sin commitear sobre `5dc8d7be` en `feat/large-teams`: la
integración que `done` hace antes de decidir es la misma que la de `context` del 622 (`freshen`, en
`engine/cli/tasks-fresh.js`), y el texto de lo que nadie espera es el del 610. Por eso se midieron y revisaron juntos.
Es motor puro, sin modelo. Se cerró después del contraste del cierre, de aplicar sus correcciones y de `npm run ci`
sobre el código final. Lo del diff que es de este caso:

- `engine/cli/done.js`: `publishClosed` llama a `F.freshen(instance)` antes de leer la vista (`:109`), sin intervalo
  —lo cuida `done-fresh.test.js:105-112`, sumada después del contraste del cierre— y con la espera corta del 622, y si
  no pudo integrar lo dice por stderr (`:110-112`). El texto de lo que nadie espera (`later`, `:96-99`) es del 610.
- Pruebas: `test/cli/done-fresh.test.js`, nueva, con 4 (`:47`, `:64`, `:77` y `:92`).

Contra el caso:

- **Prioridad**, media: no se movió. La ventana que la sostenía —entre la última integración de quien cierra y su
  cierre— queda en lo que tarda la integración de `done`, salvo sin red, que lo dice.
- **Resumen**: un `done` cuya dependencia otra persona publicó después de la última integración ya no dice «nadie la
  espera»: integra y publica en el momento. Que el `sync` siguiente no lo publique sigue igual por diseño —la tercera
  forma se descartó (decisión 1)—, y lo que quedó local sale con el cierre del día del 610.
- **Reproducción y Síntoma**: repetidos sin modelo con `repro.js`, en sidecar y embebido. Con el motor de `5dc8d7be`
  (`614-baseline-*.txt`, 11:19) dio lo del caso; con el código final (`614-close-*.txt`, 12:48), igual a la de la
  revisión 1 salvo los hashes, lado a lado:

```
                                 5dc8d7be                                 final (sidecar y embebido)
ana: ops done sumar              «Queda …: nadie la espera, …»            ✓ facturar (beto) espera sumar: se publicó
                                                                          en el momento
el bare tiene done/sumar.md      false, también después de su sync        true
beto: ops context --hito suyo    WAIT   facturar: espera a sumar (ana)    TASK   facturar [lite] …
```

- **Causa raíz**: las citas coinciden en `5dc8d7be` (`done.js:98-100` y `:106`). La de `tasks-sync.js:378-388` es
  `:459-478`.
- **Fix propuesto**, paso por paso:
  - *`publishClosed` integra antes de decidir, con la espera corta*: hecho, con `freshen`: 2 s de candado y 15 s de red,
    los del 622. La prueba de `:47` es la reproducción, en los dos modos, y mira el mensaje `publish ana: 1 done
    (someone waits)` en el bare.
  - *Si no se puede integrar, decide sobre lo local y lo dice*: hecho. «⚠ no se pudo integrar (sin red): se buscó quién
    espera en el árbol de esta máquina», y en vez de «sin red», «otro ops tasks sync tiene el candado» (`:77`) o «no
    respondió en 15 s» (`:92`) cuando es eso.
  - *Si alguien espera, `publishOwn` integra otra vez*: hecho, sin cambios.
- **Mutaciones declaradas**: las tres, rojas (`mutations.txt`, 11:41); la tercera puso rojo también el «sin red» del 593
  en `done-waits.test.js`. Al cerrar, O1 y O2 sobre el código final, rojas (`close-mutations.txt`, 12:50).
- **Decisión 1**, la opción A: hecha como se decidió el 2026-11-29.
- **Tradeoff 1**, latencia de `done`: contra GitHub no se midió (queda para el piloto). En el banco, con el candado
  tomado `done` vuelve en menos de 10 s, y con el remoto colgado, en unos 16 s y no en los 120 de `sync` (revisión 1,
  B3; `rev2-green.txt`).
- **Tradeoff 2**, el candado: hecho distinto. El Tradeoff dice que se espera hasta `CAUCE_SYNC_WAIT_MS`, y el Fix, la
  espera corta; se siguió el Fix, 2 s. Si alguien espera, `publishOwn` sí espera lo de siempre.
- **Tradeoff 3**, retroceso: `done-waits.test.js` sigue con sus 11 pruebas en verde dentro de la cadena de ci, con el
  texto del 610. La salida de un `done` que nadie espera, con y sin red, lado a lado con `5dc8d7be`
  (`probe-614-nowait.js`, `614-nowait-*.txt`, 12:57, igual en sidecar y embebido):

```
5dc8d7be, con red y sin red, exit 0:
  Queda …: nadie la espera, y sale con lo próximo que publiques (ops tasks sync --now lo adelanta).
final, con red, exit 0:
  Queda …: nadie la espera, y sale con tu cierre del día —el primer ops tasks sync desde las 23:59— o con lo
  próximo que publiques (ops tasks sync --now lo adelanta).
final, sin red, exit 0: la misma línea, y por stderr
  ⚠ no se pudo integrar (sin red): se buscó quién espera en el árbol de esta máquina
```

- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**: el 593 queda con su mitad cerrada; el 622 comparte `freshen`; el 610 es el techo de lo que quedó
  local.

Lo que el enunciado no preveía:

- **La lectura heredaba el tope de red de `sync`** (revisión 1, B3): antes de este diff un `done` que nadie esperaba no
  tocaba la red, y con él esperaba hasta 120 s un remoto colgado. Quedó en el tope de lectura del 622, 15 s, y lo cuida
  `:92`.
- **Decidido el 2026-11-30 por quien coordina:** el tope de red de la lectura es de 15 s, para `context` y para `done`.

Anotado, sin arreglar. Ninguno impide entregar.

- **El `publishOwn` de un `done` que alguien espera** sigue con el tope de red de 120 s de antes: es la publicación, no
  la lectura, y no la tocó este caso.
- **La latencia de `done` contra GitHub** no se midió; queda para el piloto. Hoy un `done` local que nadie espera hace
  una integración que antes no hacía.

Lo corrido (scratchpad de la sesión: `evidencia-610-622-614.md`, `610-622-614-*` y los archivos que se nombran). Las
horas de la línea de base, el plan (`614-plan.md`, 11:25:57), el primer y el último cambio son las del 610; la prueba de
este caso nació a las 11:40:34.

- **La corrida real de `autobuild` del 622** (`622-autobuild/report.md`, motor `82ab6e61`, Claude Code) corrió este
  `done` desde un subagente: integró —la marca de la última integración pasó a la hora del `done`— y vio a beto, y
  publicó `publish ana: 1 done, 1 milestone (someone waits)`; beto, después de integrar, tiene `facturar` disponible. El
  agente no corrió `sync` ni `--now`. **El hueco:** `done` no tenía nada nuevo que traer, porque la primera `context` de
  la corrida ya había traído lo de beto ocho minutos antes. Esa corrida no distingue este `done` de uno que no
  integre; que `done` traiga algo que `context` no trajo lo cubren sólo las pruebas (`:47` y `:105-112`).

- **El rojo**: contra `5dc8d7be`, `done-fresh.test.js` dio 3 de 3 rojas (`red-head-done-fresh.txt`, 11:29). La del
  remoto colgado, roja contra la versión anterior a la revisión 1 —31 s— (`rev1-red-new.txt`, 12:18), y su texto nuevo,
  rojo antes de la revisión 2 (`rev2-red.txt`).
- **Las mutaciones**: O1 a O3 rojas en una copia de `ops copy` vista en verde antes (`mutations.txt`), y R1-B3 roja
  (`mutations-2.txt`). Al cerrar, O1 y O2 sobre el código final, en una copia nueva en `/var/tmp` con 34 de 34 en verde
  antes y después; la copia se borró.
- **Las sondas sin modelo**: la de la reproducción (línea de base, 11:38, 12:22 y 12:48) y la de un `done` que nadie
  espera con y sin red, contra `5dc8d7be` sacado con `git archive` a `/var/tmp` y contra el código final (12:57). La
  copia de `5dc8d7be` se borró después de leer la ruta, y los bancos los borró la sonda.
- **Dos revisiones independientes**: la 1 (12:03) aprobó con correcciones, y B3 tocaba a este caso; la 2 (12:34) aprobó,
  con T2. La ronda de T2 la revisó quien coordina.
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

**Sin probar:** bajo un runner real, un `done` que trae lo que `context` no trajo (sólo `:47` y `:105-112`, sin modelo);
la latencia de `done` contra GitHub; y una dependencia publicada mientras `done` integra, que el diseño deja para el
cierre del día.

### Lista de cierre

1. hecho: `614-baseline-*.txt` (11:19), con el motor de `5dc8d7be`; el plan es de las 11:25:57, anterior a la prueba
   (11:40:34) y a `tasks-closing.js` (11:31:26); la hora del primer cambio a `done.js` no quedó registrada.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: rojo contra `5dc8d7be` (`red-head-done-fresh.txt`, 3 de 3) y antes de cada revisión; verde, 2408 de 2408 en
   la cadena de ci y 34 de 34 en la copia de cierre.
4. hecho: las tres declaradas, rojas, más R1-B3; al cerrar, O1 y O2 sobre el código final. `614-I` sobrevivía en el
   contraste: con `F.freshen(instance, { every: 600000 })` las cuatro de `done-fresh.test.js` seguían verdes, y en una
   sonda volvía el falso «nadie la espera» si `context --sync-every 10m` corría antes de que beto publicara. Quien
   construyó sumó esa prueba (`:105-112`) y la vio roja con la mutación (`mutations-3.txt`). Ninguna sobrevive.
5. hecho: lo que se reemplaza es la decisión sobre el árbol sin integrar. Lado a lado en las dos sondas (tablas de
   arriba). La aserción de ausencia es la de `:47`, que no diga «nadie la espera» ni el aviso de lo local, roja con O1.
6. hecho: las dos sondas en bancos de `/var/tmp`, sin dobles, con el CLI y git reales, en sidecar y embebido, sobre el
   código final: el falso «nadie la espera» se fue, y beto ve `facturar` disponible.
7. hecho: el caso no pide una corrida con modelo, y la del 622 la corrió igual: `done` desde un subagente de
   `autobuild` integró, vio a beto y publicó en el momento. No ejerció que `done` traiga algo que `context` no trajo
   (arriba, y en `Sin probar`).
8. hecho: corrieron la dependencia publicada sin integrar en los dos modos, sin red, con el candado tomado, con el
   remoto colgado, un `done` que nadie espera con y sin red, y `done` desde `autobuild` real. La sonda de la
   reproducción, la de 12:57, la copia de cierre, la cadena de ci y la corrida real son posteriores al último cambio de
   conducta; lo cambiado después —el comentario de `done.js:95` a las 15:07 y la prueba `:105-112` a las 15:19— lo
   cubren `mutations-3.txt` y `npm run ci` de 15:22.
9. hecho: dos máquinas, dos modos, dos personas (ana cierra, beto espera) y dos motores.
10. hecho: dependía de que `done` no tocara la red el «sin red» del 593 (`done-waits.test.js`), que sigue verde; del
    texto, las aserciones de `done-waits`, que cambian con el 610; del prompt de cierre de `autobuild`, que sigue
    nombrando `--now` (anotado en el 610).
11. hecho: dos revisiones independientes, la 1 aprobó con correcciones y la 2 aprobó; la ronda de texto la revisó quien
    coordina. Nada que impida entregar.
12. hecho: la pasada de quien construyó y la de quien cierra sobre el comentario de `publishClosed` (`done.js:107-108`):
    dice lo que el código no, y no repite otro. No se tocó código.
13. hecho: `npm run ci` sobre el código final, después de las correcciones del contraste, de 15:22 a 15:24: exit 0, 2409
    de 2409 y 182 archivos en su piso (`610-622-614-npm-ci-2.txt`). Antes, a las 15:11-15:13, 2408 de 2408
    (`610-622-614-npm-ci.txt`), y la cadena a mano, 2408 de 2408 (`ci-chain-rev2b.txt`).
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, las citas, los tres pasos del Fix, las tres
    mutaciones, la decisión con su costo, los tres Tradeoffs, Contexto y Relacionados.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
