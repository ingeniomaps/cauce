---
caso: 624
titulo: lo personal sin tocar en 4 semanas no se archiva, y ninguna fase del plan lo construye
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 624 — Un hito, una idea o una nota personal sin tocar desde hace dos meses siguen activos, y ninguna fase del plan lo construye

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: §12 lo pide (`docs/plans/large-teams.md:570-571`: «lo personal
sin tocar en 4 semanas se archiva. Archiva sólo el dueño, y `ops` lee sólo lo activo»), y §14 fijó el intervalo
(«Intervalos iniciales», `:806-810`: «4 semanas sin tocar para archivar lo personal (un ciclo mensual…)»). Pero ninguna
fase de §13 lo construye: es una decisión sin unidad de trabajo, la marca de R15 que no apunta a nada. Es baja porque no
pierde ni rompe nada. Lo que cuesta es ruido: lo viejo se sigue ofreciendo y se sigue leyendo en cada `context` y en
cada `check`, y con sesenta personas el árbol crece con lo que nadie mira.

## Resumen

Hoy nada archiva lo personal. Un hito personal cuyo último cambio es de hace dos meses se ofrece como `TASK`, igual
que uno de hoy. `ops tasks sync`, con y sin `--now`, no mueve nada a `archive/`, y `check` no lo menciona. Lo único que
se archiva en el árbol es lo que alguien mueve a mano: `publishable` cuenta el movimiento a `archive/<fecha>/` como la
ruta original (`engine/planning/publishable.js:103-106`, `:147-151`).

## Reproducción

La base común del 610. `ana` publica en su carpeta un hito `people/ana/backlog/viejo.md` con la tarea `olvidada`, una
entrada de inbox y una nota, en un commit con fecha de autor y de committer del 2026-10-01. Después corre `context`,
`tree`, `ops tasks sync`, `ops tasks sync --now` y `check`.

## Síntoma

```
último commit que tocó people/ana: 2026-10-01
$ ana: ops context --hito viejo
TASK   olvidada [lite]  service: api  hito: viejo
(exit 0)
$ ana: ops tree (INBOX)
  Hito viejo — viejo
      ☐ olvidada [lite]
$ ana: ops tasks sync
✓ el árbol de tareas ya estaba al día
(exit 0)
$ ana: ops tasks sync --now
✓ no había nada propio que publicar
(exit 0)
archive/ en el árbol: false
```

Cincuenta y nueve días sin tocar, y todo sigue activo. `check` dio un error sobre la entrada de inbox, pero es por la
forma del fixture de la sonda (le faltaba el nombre en negrita), no por la edad.

## Causa raíz

No hay código que lo haga. `grep -rn "4 semanas\|weeks\|untouched" engine` no da nada del árbol: el único `untouched`
es de `engine/automation/session-load.js:63`, otra cosa. La vista lee `backlog/`, `inbox/`, `human/` y `claims/` de la
carpeta propia sin mirar su edad (`engine/planning/view.js:126-137`, `scopes`), y `archive/` lo lee sólo para `done/`
(567).

## Fix propuesto

Con lo decidido (abajo):

1. **Una función pura** `stalePersonal(files, today)` devuelve las rutas de `people/<yo>/` cuyo último cambio tiene más
   de 28 días. El último cambio es el del último commit del árbol que tocó esa ruta, leído con `git log -1` del árbol
   local, sin red. No se usa el `mtime`, que un checkout reescribe.
2. **La corre el cierre del día del 610**, sólo sobre lo propio y sólo en el sync que publica. Mueve a
   `archive/<hoy>/people/<yo>/…`, en la misma publicación, el inbox, las notas (también las de una máquina que ya no
   escribe, decisión 2), las acciones humanas resueltas y los hitos sin tareas abiertas (decisión 1). Archiva sólo el
   dueño, porque la carpeta es suya.
3. **Lo que tiene trabajo abierto no se archiva solo**: `context` lo avisa una vez por día. «HITO   viejo: sin tocar
   desde 2026-10-01 (59 días), con 1 tarea abierta: archivalo o retomalo».
4. **`ops` lee sólo lo activo**: lo de `archive/` no entra a la cola ni al inbox. Ya es así para todo salvo `done/`, y
   se agrega una aserción para que no cambie.

Sin la clave `tasks`, nada de esto corre.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `stalePersonal` cuenta desde el `mtime` | «un archivo con commit de hace 30 días y `mtime` de hoy se archiva» |
| el umbral pasa de 28 a 0 | «lo tocado hace 10 días no se archiva» |
| archiva un hito con tareas abiertas | «viejo, con olvidada abierta, queda en `backlog/` y `context` lo avisa» |
| archiva lo de otra persona | «la carpeta de beto queda igual en la máquina de ana» |
| lo archivado se sigue ofreciendo | «después de archivar, `context` no ofrece nada de ese hito y `ops inbox` no lista la idea» (ausencia, R29) |
| corre fuera del cierre del día | «un `--now` no archiva nada» |

## Decisiones

1. **Decidido el 2026-11-29: se archivan solos el inbox, las notas, las acciones humanas resueltas y los hitos sin
   tareas abiertas; un hito con trabajo abierto, o una acción humana pendiente, sólo se avisan.** Archivar un hito con
   tareas abiertas lo sacaría de la cola sin que nadie lo decidiera, porque `ops` lee sólo lo activo. Es más angosto
   que la frase del plan («lo personal se archiva»), que se precisa.
2. **Decidido el 2026-11-29: las notas de una máquina que ya no existe las archiva cualquier máquina de la persona.**
   Una máquina borrada no vuelve a escribir su nota, la carpeta es de la persona, y la nota no tiene otro dueño.

Se decidió acá: el último cambio se lee del `git log` del árbol, y archivar corre en el cierre del día y no en cada sync.

## Tradeoffs

- **Un `git log` por ruta propia** en cada cierre del día. Son decenas de archivos por persona, y se puede hacer con un
  solo `git log --name-only --since`.
- **Retomar algo archivado** es moverlo de vuelta a mano. Para lo que se avisa, como un hito abierto, el caso no lo
  mueve, y lo que se archiva solo no tenía trabajo pendiente.
- **Retroceso posible**: la vista y la cola. Sin nada de más de 28 días, la salida de `context`, `tree` y `check` es la
  de hoy, lado a lado.

## Contexto de descubrimiento

Anotado como hueco del plan en la redacción de los casos de la 1c, 2026-11-29, y medido en un banco sobre `a3ff0210`
después del contraste independiente, que lo pidió como caso.

## Relacionados

- 610, el cierre del día que lo corre.
- 617, el archivado de lo consolidado: el otro camino a `archive/`.
- 567, la vista que lee `archive/` sólo para `done/`.
- 610 (construido el 2026-11-30, todavía `abierto`): la publicación de cierre es `publishOwn(instance, { reason:
  'closing', closes })` desde `closing()` (`engine/cli/tasks-closing.js:28`), y corre sólo si `due` ve algo propio
  pendiente (`engine/cli/tasks-state.js:71`). Lo que se archiva es justo lo que nadie toca hace semanas, así que en una
  máquina sin nada nuevo que publicar no hay cierre y el archivado del fix 2 no corre: tiene que contar como pendiente,
  o correr aunque no haya otra cosa.
- 615 (construido el 2026-11-30, todavía `abierto`): el cierre del día ya no espera a que alguien escriba `ops tasks
  sync`. Con la clave `tasks`, el fin de sesión y, como mucho cada 30 minutos, el de turno lanzan `ops tasks sync
  --background` despegado (`engine/hooks/sync-launch.js:28`); Codex sólo en el de sesión, y Antigravity sólo en el de
  turno. El archivado del fix 2 corre entonces sin que nadie lo pida, pero sólo cuando ese sync publica: sigue el hueco
  de arriba, una máquina sin nada nuevo no cierra.
- 611 (construido el 2026-11-30, todavía `abierto`): una `urgent` publicada pasada la hora de cierre deja el día cerrado
  (`closes`, `engine/cli/tasks-closing.js:81`, no mira la causa) y sale con `reason: 'waits'`, no `'closing'`. Si el
  archivado del fix 2 se cuelga del `reason` del cierre, ese día no corre y no vuelve a intentarse hasta el siguiente:
  tiene que colgarse de `closes`.

## Cierre

Se construyó junto con el 618 y el 619, en un solo diff sin commitear sobre `6b93841c` en `feat/large-teams` (el 618
dice qué está stageado y por qué no se partió). Con el 618 comparte el paso del cierre del día, `upkeep`, que renueva
`seen:` y archiva. La parte de este caso:

- `engine/planning/personal-age.js` (nuevo, puro): `daysBetween` (`:16`), `stalePersonal` (`:20`, más de 28 días) y
  `fate` (`:28`, qué se archiva y qué se avisa).
- `engine/cli/tasks-upkeep.js` (nuevo): `lastChanges` (`:50`), `archive` (`:64`), `upkeep` (`:90`), `untouched`
  (`:105`), `lines` (`:110`) y `report` (`:121`). `decide` lo llama en `engine/cli/tasks-closing.js:59`, y `print` dice
  lo archivado.
- `engine/cli/tasks-age.js:55-57`: `context` suma `untouched`, y `lines` (`:60`) da las líneas `HITO` y `OLD`.
- Pruebas: `test/planning/personal-age.test.js` (2) y `test/cli/tasks-upkeep.test.js` (4, con el CLI real; la primera
  en sidecar y embebido).

Contra el caso:

- **Prioridad**, baja: no pierde ni rompe nada, y lo que cuesta es ruido. Sigue siendo cierto, y el ruido se fue: lo
  viejo que se archiva solo sale de `context`, `ops inbox` y `ops tree`.
- **Resumen**: lo que el caso dice que no pasa, pasa. El hito viejo con trabajo abierto ya no se ofrece en silencio:
  `context` lo avisa. El cierre del día mueve a `archive/` lo que se archiva solo, y `ops inbox` deja de listarlo.
- **Reproducción y Síntoma**: la sonda del constructor (`probe.js`), con la hora de cierre ya pasada. Contra el motor de
  `HEAD` (`baseline-624-sidecar.txt`, 07:51): `context --hito viejo` ofrece `TASK olvidada`, `sync --now` y `sync` no
  publican nada, `archive/` no existe, y `ops inbox` lista `idea-vieja`. Con el código final
  (`cierre-618-probe-final-sidecar.txt`, 09:40): `--now` no archiva; `sync` dice `· 3 ruta(s) tuyas sin tocar en 4
  semanas, archivadas` y publica `publish ana: 2 milestones, 2 inbox entries, 2 notes (day close)`; `context` dice
  `HITO   viejo: sin tocar desde 2026-10-01 (61 días), con 1 tarea abierta: archivalo o retomalo`; y `ops inbox` ya no
  lista la idea. Igual en embebido.
- **Causa raíz**: no había código, y la cita de `view.js:126-137` sigue valiendo. La vista no se tocó: lo archivado
  deja de leerse porque se mueve, no porque la vista cambie.
- **Fix propuesto**, paso por paso:
  1. *Una función pura*: hecho distinto en dónde vive la lectura. `stalePersonal(files, today)` es pura y recibe la
     fecha de cada ruta. La fecha la lee `lastChanges` con un solo `git log --name-only` de `HEAD`, sin red, no con un
     `git log -1` por ruta. Y sólo cuenta lo que `HEAD` tiene: `ls-tree -r HEAD` filtra el log (revisión 1, B2, abajo).
     No usa el `mtime`.
  2. *La corre el cierre del día*: hecho distinto. No corre «sólo en el sync que publica», sino en el primer `ops tasks
     sync` sin `--now` del día pasada la hora de cierre, haya o no otra cosa pendiente (el hueco, abajo). El día queda
     en `<git-dir>/cauce-sync.upkeep` (R28). Mueve a `archive/<hoy>/people/<yo>/…` el inbox, las notas, las acciones
     humanas resueltas y los hitos sin tareas abiertas, y sólo de la carpeta propia. Lo modificado en disco no es viejo
     y no se archiva.
  3. *Lo abierto sólo se avisa*: hecho distinto. La lista se calcula una vez por día, en el cierre, y `context` la
     muestra cada vez hasta el cierre siguiente (N7, anotado). La línea `HITO` es la del caso; una acción humana
     pendiente sale como `OLD    <ruta>: pendiente y sin tocar desde <fecha> (N días): resolvela o archivala`.
  4. *`ops` lee sólo lo activo*: hecho, con la aserción de ausencia que el caso pedía (`tasks-upkeep.test.js:100-101`):
     después de archivar, `ops inbox` no lista la idea y `ops tree` no muestra el hito.

  «Sin la clave `tasks`, nada de esto corre»: medido con `notasks.js`, idéntico a `HEAD` (09:37; el 618 dice qué
  comandos).
- **Tabla de pruebas y mutaciones**, fila por fila. Todas rojas en copias verdes antes de mutar (`mutations.txt`,
  `mutations-r1.txt`):
  - *Desde el `mtime`*: 624-1, roja en `tasks-upkeep.test.js:57`, que checkea lo viejo hoy (su `mtime` es de hoy y el
    commit, de enero) y exige que se archive.
  - *Umbral 0*: 624-2, roja en `personal-age.test.js:12` y en `:57`, donde lo de hace 10 días queda.
  - *Archiva un hito abierto*: 624-3, roja en `personal-age.test.js:17` y `tasks-upkeep.test.js:86`.
  - *Archiva lo de otra persona*: 624-4, roja en `:57`, donde la idea de beto queda.
  - *Lo archivado se sigue ofreciendo*: 624-5, roja en `:86` (la vista suma `archive/*/people/<yo>`). La repetí al
    cerrar.
  - *Corre fuera del cierre*: 624-6, `--now` archiva, roja en `:57`.
  - La que no estaba: R1-B2, roja en `:107`. La repetí al cerrar.
- **Decisiones**:
  1. *Lo que se archiva solo y lo que sólo se avisa*: se hizo así (`fate`).
  2. *Las notas de una máquina que ya no existe las archiva cualquier máquina de la persona*: se hizo así; la prueba
     archiva `notes/0123456789ab.md`, de un id que no es el de la máquina.
  - *El `git log` del árbol, y en el cierre y no en cada sync*: se hizo así, una vez por día.
- **Tradeoffs**:
  1. *Un `git log` por ruta*: no hizo falta. Es un solo `git log --name-only` y un `ls-tree` por cierre del día, sin
     `--since`, porque `ls-tree` ya acota lo que cuenta. No se midió el costo con un historial largo.
  2. *Retomar algo archivado es moverlo a mano*: se hizo así; nada lo deshace solo.
  3. *Retroceso*: medido. Con la clave y nada de más de 28 días, `context`, `context --json`, `tree`, `check`, dos
     `ops tasks sync` pasada la hora y `context` otra vez, con el motor de `HEAD` y con el final, en sidecar y embebido,
     dan lo mismo salvo los milisegundos de `treeSync.at` (`cierre-624-fresh.js`, `cierre-624-fresh-*.txt`, 09:39).
     `archive/` no aparece.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 610, 615 y 611: el hueco, abajo.
  - 617: el otro camino a `archive/`. Los dos escriben en `archive/<fecha>/`, en rutas distintas (`done/` y
    `people/`), y `publishable` reconoce los dos movimientos con la misma pasada.
  - 567: la vista sigue leyendo `archive/` sólo para `done/`.

**El hueco del cierre del día** (610, 611 y 615). El caso lo vio desde su lado: lo que se archiva es justo lo que nadie
toca, así que en una máquina sin nada nuevo no había cierre y el archivado no corría; y una `urgent` pasada la hora
publica con `waits`. Lo resolvió el mismo paso que en el 618: `upkeep` corre dentro del `then` de `integrate`, antes de
ver qué se publica, en cada sync sin `--now` pasada la hora, sin mirar `due` ni `reason`; archivar, una vez por día. Lo
archivado queda como algo propio pendiente, así que la misma vuelta publica el cierre, con `(day close)` o, si lo
dispara una `urgent`, con `(someone waits)`. La sonda lo muestra: el `sync` que archiva no tenía otra cosa propia
pendiente y publicó. Lo decidió quien coordina el 2026-12-01; el 618 dice las pruebas y las mutaciones del hueco.

Lo que el enunciado no preveía:

- **Un archivo nuevo con el nombre de uno borrado** (revisión 1, B2). El `git log` devolvía también las rutas borradas,
  con el día del borrado, y `archive` sólo pedía que existieran en disco. Una nota recreada hoy con el nombre de una
  archivada hace un mes se archivaba en el mismo cierre. Es el caso natural del propio 624: la nota de una máquina que
  vuelve a escribir. Ahora cuenta sólo lo que está en `HEAD`. Lo mide `tasks-upkeep.test.js:107`, con la reproducción
  de la revisión, roja contra la versión anterior.
- **Lo modificado en disco no se archiva**, y así no pisa lo que `sync` retuvo (621), que difiere del disco. Lo
  leyeron las revisiones; el contraste mostró que ninguna prueba lo cuidaba, y lo mide desde la quinta vuelta
  `tasks-upkeep.test.js:124`, roja con C-624.

Anotado, sin arreglar. Ninguno impide entregar:

- **Los avisos `HITO` y `OLD` se recalculan una vez por día** (revisión 1, N7): después de archivar o retomar a mano,
  el aviso sigue hasta el cierre siguiente.

Lo corrido: la cadena de construcción, revisiones y cierre es la del 618, con sus horas. De este caso:

- **La línea de base**, a las 07:51: `probe.js` con el motor de `HEAD`, en sidecar y embebido
  (`baseline-624-*.txt`).
- **Rojo y verde**: las pruebas nuevas de este caso, rojas contra `HEAD` por módulo ausente o por lo que no archiva
  (`red-baseline.txt`, 08:02); la de B2, roja contra la versión de la revisión 1 (`red-review1.txt`, 09:04); en verde,
  2475 de 2475 en `ci5-5.txt` (09:32), con la hora local y, en `ci4-*.txt`, con `TZ=Asia/Kolkata`.
- **Mutaciones**: 624-1 a 624-6 y R1-B2, rojas (`mutations.txt`, `mutations-r1.txt`); al cerrar, 624-5 y R1-B2, rojas
  sobre el código final (`cierre-618-624-619-mutations.txt`, de 09:36 a 09:37).
- **La quinta vuelta**, después del contraste y sin cambiar el motor (`618-624-619-builder-report.md`): dos pruebas
  nuevas, `tasks-upkeep.test.js:124` (una ruta vieja modificada en disco no se archiva) y `offboard.test.js:91` (si
  el push se rechaza, el disco queda como estaba y no hay commit local). Verdes en una copia de `ops copy`
  (`contraste-green-copy.txt`, 10:08) y rojas con C-624 (sin el filtro `dirty`) y C-619 (`apply` sin restaurar)
  (`mutations-contraste.txt`); 34 de 34 local y con `TZ=Asia/Kolkata` (`tz-c-*.txt`, 10:09); `test/repo` 173 de 173
  (`repo-c.txt`). Después, `npm run ci` de 10:12 a 10:14 (`618-624-619-npm-ci-2.txt`): exit 0 según quien coordina,
  2477 de 2477 y 189 archivos en su piso.
- **Al cerrar**: la sonda final (09:40), igual a la de la tercera vuelta salvo la ruta del banco; `notasks.js` (09:37) y
  `cierre-624-fresh.js` (09:39), lado a lado con `HEAD`.

**Sin probar:** una sesión real de un runner, con el sync despegado del 615, que archive; aquí corrió `ops tasks sync`
por el CLI. El costo del `git log` con un historial largo. macOS y Windows.

### Lista de cierre

1. hecho: `probe.js` con el motor de `HEAD` por `git archive`, sidecar y embebido (`baseline-624-*.txt`, 07:51), y las
   pruebas nuevas rojas contra `HEAD` (`red-baseline.txt`); el plan es el «Fix propuesto» con el hueco resuelto.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: rojas contra `HEAD` y la de B2 contra la versión de la revisión 1; en verde, 2475 de 2475 en `ci5-5.txt`.
4. hecho: 624-1 a 624-6 y R1-B2, rojas en copias verdes antes de mutar; al cerrar, 624-5 y R1-B2 otra vez, rojas. La
   C-624 del contraste (sin el filtro `dirty` de `archive`) sobrevivía; la mata `tasks-upkeep.test.js:124`, que la
   quinta vuelta sumó sin cambiar el motor (`mutations-contraste.txt`).
5. hecho: quita lo archivado de lo que se lee. La aserción de ausencia, `tasks-upkeep.test.js:100-101`, la pone roja
   624-5. Y sin nada viejo, la salida con la clave es la de `HEAD`, lado a lado (`cierre-624-fresh-*.txt`); sin la
   clave, idéntica (`cierre-618-notasks-*.txt`).
6. hecho: `probe.js` y `tasks-upkeep.test.js` con el CLI y git reales en un banco de dos máquinas; lo viejo se fue:
   `ops inbox` ya no lista la idea, y `sync` ya no dice «al día» con lo viejo en la carpeta.
7. no aplica: ningún paso depende de un modelo. El disparo despegado que corre el sync se midió en el 615, y el
   archivado corre dentro de ese sync, ejercido con el CLI real.
8. hecho: corrieron sidecar y embebido, `--now`, el cierre, lo de otra persona, lo modificado en disco
   (`tasks-upkeep.test.js:124`), el nombre recreado, sin la clave, con la clave y nada viejo, y `TZ=Asia/Kolkata`; no,
   una sesión real (Sin probar). La sonda, las dos sondas lado a lado y las mutaciones de cierre son posteriores al
   último cambio de conducta (09:25:58); el último cambio de código, la quita de un comentario a las 09:48:46, es
   posterior, y después de ella corrieron `npm run ci` y el contraste.
9. hecho: dos máquinas en el banco (la carpeta de beto queda), dos modos, dos zonas horarias, y dos vidas de la
   misma ruta en B2 (borrada en febrero, recreada hoy).
10. hecho: lo que lee el archivo es la vista, y no se tocó; que lo retenido del 621 no se archiva porque difiere del
    disco lo mide `tasks-upkeep.test.js:124` (punto 4). El plan, el CHANGELOG y el 618 se corrigieron.
11. hecho: dos revisiones independientes, la primera con B2 y N7, y la segunda confirmó B2 corregido; la cuarta vuelta
    no tocó este caso, y la revisó quien coordina (el 618 dice qué leyó).
12. hecho: la pasada de quien cierra sobre los comentarios del diff entero; de este caso, sin hallazgos.
13. hecho: `npm run ci` sobre el código final, de quien coordina, de 10:12 a 10:14 del 2026-12-01
    (`618-624-619-npm-ci-2.txt`): exit 0 (visto por quien coordina en su terminal; el archivo no lo guarda), 2477 de
    2477 y 189 archivos en su piso. Corrió después de la quita del comentario y de las dos pruebas del contraste; el de
    09:48 a 09:52 (`618-624-619-npm-ci.txt`, 2475 de 2475) era anterior a ellas.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, Causa raíz, los cuatro pasos del Fix, la
    tabla, las Decisiones, los tres Tradeoffs, Contexto y Relacionados, con el hueco del 610, el 611 y el 615.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
