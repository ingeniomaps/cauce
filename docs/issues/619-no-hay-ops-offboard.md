---
caso: 619
titulo: no hay ops offboard, y lo de una persona que se fue no lo puede tocar nadie
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 619 — `ops offboard` no existe: los hitos, el inbox y las acciones humanas de quien se va quedan a su nombre para siempre

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: es la segunda parte del punto 11 de la fase 1c
(`docs/plans/large-teams.md:648`; §7, `:255`; §12, `:562-563`). No es alta porque en un piloto la primera baja tarda en
llegar, y el 618 ya suelta los reclamos viejos. Lo que queda sin él es lo personal: los hitos, el inbox, las acciones
humanas y las `for:` dirigidas a esa persona.

## Resumen

§12: «`ops offboard <person>` reasigna sus hitos, reclamos, entradas de inbox y acciones humanas, y archiva su carpeta.
Lo hace quien lidera, con la persona fuera». En la tabla de §7 es la única fila de escritura sobre «cualquiera de una
persona que se fue». Hoy el comando no existe, y `publishable` clasifica `foreign` todo lo de otra persona, así que
hacerlo a mano tampoco se publica.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

```
$ ops offboard ana
Uso:
  ops init [destino] …
  …
Comando desconocido: offboard
(exit 2)
```

Y lo que quien lidera intenta publicar a mano sobre lo de otra persona queda afuera, igual que el reclamo del 618:
`claims/ana.cobros.md (es de ana: no se publica desde esta máquina)`.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/ops.js`: no hay `offboard` en el despacho, y la ayuda no lo nombra.
- `engine/planning/publishable.js:107-109`: en `people/`, sólo la carpeta propia es `own`. `:64-95` (`shared`): en
  `teams/` y `global/`, lo que lleva el prefijo de otra persona es `foreign`, salvo las excepciones de inbox y de
  `status`.
- `engine/planning/people.js`: el registro no tiene cómo decir que una persona se fue. `errors` valida `people`, `leads`
  y `roles` (`:34-89`).

## Fix propuesto

Con lo decidido (abajo):

1. **La baja se declara en el registro**: `people.<clave>.left: "AAAA-MM-DD"`, por PR en ops, como todo cambio del
   registro (§3). Así queda revisada, y deja la clave reservada: la persona sigue en el registro, y su clave no se
   reusa.
2. **`ops offboard <ops-root> <persona> --to <persona>`**, que corre quien lidera un equipo de esa persona o lo global.
   Se niega si el registro local no dice `left`, o si quien lo corre no lidera. Integra, y en un commit hace esto:
   - sus hitos personales pasan a `people/<to>/backlog/`, con el mismo nombre de archivo; si ya existe uno igual, se
     niega y lo nombra (R25: los slugs de las tareas no cambian);
   - sus reclamos de hito se sueltan, como el `release` del 618, sin esperar a que estén viejos;
   - sus entradas de inbox y sus acciones humanas abiertas en `teams/` y `global/` pasan al prefijo de `--to`, y las de
     su carpeta van a la carpeta de `--to`;
   - las acciones humanas con `for: <persona>` pasan a `for: <to>`;
   - lo cerrado y consolidado (617) se queda en `archive/`. Lo cerrado sin consolidar lo consolida quien corre el
     comando, con el 616 y `--for <persona>`;
   - su carpeta, `people/<persona>/`, pasa entera a `archive/<hoy>/people/<persona>/`.
3. **La excepción de `publishable`**, `exception:offboard`: una ruta de una persona con `left` en el registro, escrita
   por quien lidera uno de sus equipos o lo global. Es la fila de §7, declarada sola (R27).
4. **Sale en el momento**, con el mensaje `offboard <persona> → <to> (<quien lidera>)`: lo que se reasigna es trabajo que
   otros esperan.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| no exige `left` en el registro | «sin `left`, offboard se niega y no escribe nada» |
| no exige liderar | «beto, que no lidera, no puede» |
| pisa un hito de `--to` con el mismo nombre | «con `people/beto/backlog/propio.md` ya existente, se niega y lo nombra» |
| cambia un slug al mover | «después de mover, `context` de beto ofrece las mismas tareas con los mismos slugs» |
| deja una `for:` a la persona que se fue | «la acción con `for: ana` queda `for: beto`» |
| la excepción abre lo de alguien sin `left` | la prueba de `publishable` sobre una ruta de `beto` |
| deja `people/<persona>/` en su lugar | «después, `people/ana/` no existe y `archive/<hoy>/people/ana/` sí» (ausencia) |

## Decisiones

1. **Decidido el 2026-11-29: la baja se declara con `left` en `people.json`, por PR.** Queda revisada como todo cambio
   del registro. Borrar la entrada dejaría sus archivos con un `owner` que el registro no conoce, que es aviso y no
   habilita nada (§3), y liberaría la clave para otra persona.
2. **Decidido el 2026-11-29: lo suyo va a una persona, con `--to <persona>` obligatorio.** Lo personal no tiene un
   alcance compartido de destino. Quien recibe sabe que recibió, y quien lidera puede repartirlo después con un hito de
   equipo.
3. **Decidido el 2026-11-29: el mismo comando consolida lo que esa persona dejó cerrado sin consolidar**, con el 616 y
   `--for <persona>`. Esa es la única escritura de `done/` ajeno de la excepción. Sus entradas tienen `owner` de quien
   se fue, y nadie más escribe `status: consolidated` sobre ellas (617).

El caso tiene seis condiciones, una más que el umbral de R17. **Sin partir:** todas son un solo resultado, que lo de
una persona que se fue quede de alguien, y ninguna se entrega por separado. Una baja que mueve los hitos y deja las
`for:` apuntando a nadie no se puede usar.

## Tradeoffs

- **Sólo del lado del cliente**, como toda la tabla (§10).
- **Un registro local atrás**: si la máquina de quien lidera no bajó el PR con `left`, el comando se niega y dice que
  hay que bajar `main` de ops. No se lee el `origin` de ops para habilitar una escritura sobre lo ajeno.
- **Retroceso posible**: `people.js` lo leen todos los comandos con árbol. Un campo nuevo opcional no cambia lo que ya
  leían, y se comprueba con `people.test.js` en verde y con `check` sin `left` lado a lado.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 618, el reclamo viejo y el rol de quien lidera.
- 616 y 617, consolidar y marcar, que la baja usa para lo cerrado.
- 611, las `for:` (construido el 2026-11-30, todavía `abierto`). `check` valida ahora `for` contra las personas y los
  roles del registro (`engine/planning/tree-check.js:143`), y una `urgent: true` cuyo `for` es quien la escribió es
  error. Reasignar a `--to` las acciones de quien se va puede producir justo eso —una `urgent` de la persona que se va
  para `--to`, que pasa al prefijo de `--to` con `for: <to>`—, así que el paso 2 tiene que decidir qué hace con ella:
  sacarle `urgent`, o dejarla a nombre de quien lidera. Lo mismo con `for: <persona>` → `for: <to>` en una de `--to`.
- 566, el registro de personas.

## Cierre

Se construyó junto con el 618 y el 624, en un solo diff sin commitear sobre `6b93841c` en `feat/large-teams` (el 618
dice qué está stageado y por qué no se partió). Con el 618 comparte la tabla de `publishable` y quién lidera en
`people.js`. No comparten código de suelta: `release` borra un reclamo viejo uno por hito, y la baja borra todos los de
quien se fue sin mirar la edad, en su propio commit. La parte de este caso:

- `engine/planning/people.js`: `left` validado como AAAA-MM-DD (`:53`), `leadsAny` (`:131`) y `departed` (`:136`).
- `engine/planning/offboard.js` (nuevo, puro): `retarget` (`:16`) y `plan` (`:28`), que arma lo que se escribe, lo que
  se borra y con qué choca.
- `engine/cli/offboard.js` (nuevo): `allowed` (`:29`), `headFiles` (`:50`), `apply` (`:61`), `unconsolidated` (`:92`),
  `toOps` (`:100`), `run` (`:130`, con la negativa por cambios locales en `:147-152`) y `offboard` (`:164`).
  `engine/cli/ops.js:188` y `:318`, y `engine/cli/args.js:12` y `:47`: el comando y `--to`.
-  `engine/planning/publishable.js`: `exception:offboard` (`offboard`, `:144`), `sameBut` (`:161`) y `reassigned`
  (`:164`), y la cuarta pasada de `classify` (`:215`).
- `engine/cli/tasks-consolidate.js:428-430`: exporta las piezas que arman la rama de ops.
- `engine/cli/tasks-mark.js`: `ownersOf` (`:79`), para que quien lidera marque lo de quien se fue.
- `engine/cli/tasks-pace.js`: `classify` cuenta el asunto de la baja como `other`.
- Pruebas: `test/cli/offboard.test.js` (9, con el CLI real; la baja y el marcado, en sidecar y embebido),
  `test/planning/offboard-plan.test.js` (1) y `test/planning/publishable-leads.test.js:52-109` (6).

Contra el caso:

- **Prioridad**, media. La sostenía que lo personal de quien se va queda a su nombre para siempre. Ya no: la baja lo
  pasa a una persona en un commit. Con este caso y el 618, el punto 11 de la 1c queda hecho.
- **Resumen**: el comando existe, y la fila de §7 tiene su excepción. Lo de quien se fue lo mueve quien lidera.
- **Reproducción y Síntoma**: contra el motor de `HEAD` (`baseline-sidecar.txt`, 07:42), `ops offboard ana` da
  `Comando desconocido: offboard` con exit 2, en los dos modos. Con el código final
  (`cierre-618-probe-final-sidecar.txt`, 09:40):
  - sin `left`, se niega: «organization/people.json de esta máquina no dice people.ana.left: la baja se declara ahí, por
    PR en ops, y se corre después de bajar ese merge a esta máquina. No se escribió nada»;
  - beto, que no lidera, también se niega;
  - carla publica `✓ baja de ana publicada … 1 hito(s), 2 entrada(s) de inbox y 1 acción(es) humana(s) pasan a beto; 1
    reclamo(s) soltados; 1 acción(es) con for: ana pasan a for: beto; 3 ruta(s) de people/ana/ archivadas`, con el
    asunto `offboard ana → beto (carla)` en origin;
  - `beto.pedido` queda `for: beto` sin `urgent`, beto recibe `TASK sumar`, `check` de carla sale en 0 y la rama
    `consolidate/carla/offboard-ana` queda armada;
  - correrlo otra vez dice `= no quedaba nada de ana en el árbol de tareas que mover` y que la rama `ya estaba armada
    así`.

  Igual en embebido.
- **Causa raíz**: las tres citas son de `a3ff0210`. `publishable.js` sigue clasificando `foreign` lo de otra persona;
  la excepción se suma después de la tabla (`publishable`, `:118-119`), sólo si la tabla dijo `foreign`.
- **Fix propuesto**, paso por paso:
  1. *La baja en el registro*: hecho. `left` es opcional, y la clave sigue reservada.
  2. *`ops offboard <ops-root> <persona> --to <persona>`*: hecho. Se niega sin `left` en el registro local, si quien lo
     corre no lidera un equipo de esa persona ni lo global, si `--to` no es otra persona que siga, si algo choca con lo
     de `--to` y si hay cambios locales sin publicar en lo que toca. Integra, y en un commit:
     - los hitos personales pasan a `people/<to>/backlog/` con el mismo nombre, y una colisión se niega y se nombra. Se
       hizo además lo que el caso no decía: el `owner: <se fue>` del frontmatter pasa a `owner: <to>`, porque
       `tree-check.js` exige que sea la carpeta (revisión 1, N2), y sólo en el frontmatter (revisión 2, M1);
     - sus reclamos de hito se sueltan, sin esperar la edad;
     - el inbox y las acciones humanas abiertas de `teams/` y `global/` pasan al prefijo de `--to`, y las de su carpeta,
       a la de `--to`;
     - las acciones con `for: <persona>` pasan a `for: <to>`. Lo que el 611 dejó para decidir se decidió así: si la
       acción queda dirigida a quien la abrió, pierde `urgent` (`retarget`), porque una `urgent` para uno mismo es error
       de `check`;
     - lo consolidado se queda en `archive/`. Lo cerrado sin consolidar: hecho distinto. No hay `--for` en `ops tasks
       consolidate`: su `run()` es por hito y se niega con lo de otra persona, y lo de quien se fue vive en hitos que la
       baja mueve abiertos. `offboard` usa las piezas del 616 para armar `consolidate/<quien lidera>/offboard-<persona>`
       con las entradas de `done/` que ops no tiene, sin empujar. Después del merge, el `integrate` de quien lidera las
       marca `status: consolidated` y las archiva, como las propias (`ownersOf`). Que ese marcado es de quien lidera lo
       cubre la decisión 3; lo confirmó quien coordina el 2026-12-01;
     - `people/<persona>/` pasa entera a `archive/<hoy>/people/<persona>/`, y la carpeta vacía se barre.
  3. *`exception:offboard`*: hecho distinto, más angosta que el texto del caso (revisión 1, B1). De lo de quien se fue,
     quien lidera **sólo borra**, y nunca un hito de `teams/*/backlog` o `global/backlog`, que edita quien lo reclame.
     Mover y marcar son ese borrado más una copia que `classify` reconoce: la tercera pasada, la de `archive/`, y la
     cuarta, la copia a otra persona con el mismo texto salvo `for`, `urgent` y `owner`. Una acción de otra persona
     dirigida a quien se fue puede cambiar sólo `for` y `urgent`. Con el texto del caso, cualquier escritura de quien
     lidera sobre lo de quien se fue salía en cada sync, también editar el hito que beto tiene reclamado.
  4. *Sale en el momento*: hecho, con el asunto del caso.
- **Tabla de pruebas y mutaciones**, fila por fila. Todas rojas en copias verdes antes de mutar (`mutations.txt`,
  `mutations-r1.txt`):
  - *No exige `left`*: 619-1, roja en `offboard.test.js:58`. La repetí al cerrar.
  - *No exige liderar*: 619-2, roja en `:68`.
  - *Pisa un hito de `--to`*: 619-3, roja en `:109`.
  - *Cambia un slug*: 619-4, roja en `:119`. Se reescribió en la tercera vuelta porque el texto mutado cambió, y la
    nueva también dio rojo.
  - *Deja la `for:`*: 619-5, roja en `:119`.
  - *La excepción abre lo de alguien sin `left`*: 619-6, roja en `publishable-leads.test.js:92`.
  - *Deja `people/<persona>/`*: 619-7, roja en `:119`, la aserción de ausencia. La repetí al cerrar.
  - Las que no estaban: 619-8 (pisa un cambio local, `:81`), 619-9 (quien lidera no marca, `:157`), 619-10, R1-B1a,
    R1-B1b, R1-N2 y R2-M1, todas rojas. La 619-10 (marca lo de alguien sin `left`) sobrevivió la primera vez: la prueba
    miraba sólo origin, y la entrada quedaba movida en el disco de quien lidera. Con la aserción sobre el disco y `git
    status` limpio (`:173`), roja.
- **Decisiones**:
  1. *La baja con `left`, por PR*: se hizo así.
  2. *`--to` obligatorio*: se hizo así; sin él, error de uso.
  3. *El mismo comando consolida lo cerrado sin consolidar*: hecho distinto en la forma (arriba, sin `--for`). Lo único
     de `done/` ajeno que sale es el borrado y la copia a `archive/` con la marca.
  - *Sin partir*: no se partió, y las seis condiciones salieron juntas.
- **Tradeoffs**:
  1. *Sólo del lado del cliente*: se hizo así.
  2. *Un registro local atrás*: se hizo así. Sin `left` local se niega, y la salida dice que hay que bajar el merge; no
     se lee el `origin` de ops para habilitar.
  3. *Retroceso*: medido. `people.test.js` sigue en verde (2475 de 2475), y `offboard.test.js:190` afirma que sin
     `left` el registro se lee como siempre. `check` con un registro sin `left`, con la clave y sin ella, da lo de
     `HEAD`, lado a lado (`cierre-624-fresh-*.txt` y `cierre-618-notasks-*.txt`).
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 618: `covers` y `leadsAny` en `people.js`; `leadsAny` reemplazó tres copias de «lidera uno de estos equipos o lo
    global», en `publishable.js`, `engine/cli/offboard.js` y `tasks-mark.js`.
  - 616 y 617: las piezas de `tasks-consolidate.js` y el marcado de `tasks-mark.js`.
  - 611: decidido arriba, y `check` de beto sale en 0 después de la baja.
  - 566: el registro suma `left`.

Lo que el enunciado no preveía:

- **El marcado de lo de quien se fue** (segunda vuelta): sin él, la entrada consolidada en ops quedaba en el `done/` del
  árbol para siempre, porque nadie más escribe `status: consolidated` sobre ella.
- **El `owner` del hito movido** (N2, M1), arriba.
- **Reintentar** no mueve nada que ya se movió y vuelve a armar la rama: es como se reintenta la mitad que no salió.
- **Si la publicación no sale**, el disco vuelve a como estaba: leído en `apply` (`engine/cli/offboard.js:80-85`),
  y lo mide `offboard.test.js:91`: con el push rechazado, el disco queda como estaba y no hay commit local; la mutación
  C-619, `apply` sin restaurar, la pone roja (`mutations-contraste.txt`).

Anotado, sin arreglar. Ninguno impide entregar:

- **La cuarta pasada acepta la copia a cualquier persona**, no sólo a `--to` (revisión 1, N1): `publishable` no conoce
  `--to`. Con B1 queda acotada a mover lo de quien se fue con el mismo texto.
- **El asunto `offboard …` lleva también lo propio pendiente de quien lo corre** (N6), como `claim`. Y si `publishOwn`
  lanza una excepción después de commitear, el disco se restaura y el commit local queda.
- **Quien lidera puede borrar a secas un `done/` sin consolidar de quien se fue** (revisión 2): lo permite la fila de §7
  («lo borra o lo mueve»), y sigue en la historia.
- **Los hitos de equipo que creó quien se fue** se quedan: los edita quien los reclame.
- **Los caminos de error de red de `engine/cli/offboard.js`** no tienen prueba, salvo el push rechazado (`:91`); su
  piso de ramas quedó en 55.
- **El registro local habilita** (P1, previo), como dice el 618.

Lo corrido: la cadena de construcción, revisiones y cierre es la del 618, con sus horas. De este caso:

- **La línea de base**, de 07:42 a 07:43: `probe.js` con el motor de `HEAD`, en sidecar y embebido, `Comando
  desconocido: offboard` (`baseline-*.txt`).
- **Rojo y verde**: las pruebas nuevas, rojas contra `HEAD` (`red-baseline.txt`, 08:02); las del marcado, contra la
  copia anterior a la segunda vuelta; las de B1 y N2, contra la de la revisión 1 (`red-review1.txt`, 09:04); la de M1,
  contra la de la revisión 2. En verde, 2475 de 2475 en `ci5-5.txt` (09:32).
- **Mutaciones**: 619-1 a 619-10, R1-B1a, R1-B1b, R1-N2 y R2-M1, rojas (`mutations.txt`, `mutations-r1.txt`,
  `mutations-r2.txt`); al cerrar, 619-1 y 619-7, rojas sobre el código final (`cierre-618-624-619-mutations.txt`, de
  09:36 a 09:37).
- **La quinta vuelta**, después del contraste y sin cambiar el motor (`618-624-619-builder-report.md`): dos pruebas
  nuevas, `tasks-upkeep.test.js:124` (una ruta vieja modificada en disco no se archiva) y `offboard.test.js:91` (si
  el push se rechaza, el disco queda como estaba y no hay commit local). Verdes en una copia de `ops copy`
  (`contraste-green-copy.txt`, 10:08) y rojas con C-624 (sin el filtro `dirty`) y C-619 (`apply` sin restaurar)
  (`mutations-contraste.txt`); 34 de 34 local y con `TZ=Asia/Kolkata` (`tz-c-*.txt`, 10:09); `test/repo` 173 de 173
  (`repo-c.txt`). Después, `npm run ci` de 10:12 a 10:14 (`618-624-619-npm-ci-2.txt`): exit 0 según quien coordina,
  2477 de 2477 y 189 archivos en su piso.
- **Al cerrar**: la sonda final (09:40), igual a la de la tercera vuelta salvo la ruta del banco, también la baja y su
  reintento.

**Sin probar:** la mitad de ops después del push: el PR de `consolidate/carla/offboard-ana` contra un remoto real; en
la prueba el merge se simula moviendo `main`. Los errores de red dentro de `ops offboard`. macOS y Windows.

### Lista de cierre

1. hecho: `probe.js` con el motor de `HEAD` por `git archive`, sidecar y embebido (`baseline-*.txt`, 07:42), y las
   pruebas nuevas rojas contra `HEAD` (`red-baseline.txt`); el plan es el «Fix propuesto» con las decisiones de
   construcción.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: rojas contra `HEAD` y cada prueba nueva de una vuelta contra la versión anterior a esa vuelta; en verde, 2475
   de 2475 en `ci5-5.txt`.
4. hecho: 619-1 a 619-10, R1-B1a, R1-B1b, R1-N2 y R2-M1, rojas en copias verdes antes de mutar, con 619-10 cerrada por
   una aserción nueva; al cerrar, 619-1 y 619-7 otra vez, rojas.
5. hecho: la baja quita `people/<persona>/` y la `for:` vieja. `offboard.test.js:119` lo afirma por ausencia, y 619-7 y
   619-5 lo ponen rojo; el marcado sin `left`, por ausencia en origin y en disco (`:173`, 619-10). Sin la clave y con un
   registro sin `left`, la salida es la de `HEAD`, lado a lado.
6. hecho: `probe.js` y `offboard.test.js` con el CLI y git reales en dos máquinas; lo viejo se fue: el comando ya no es
   desconocido, y lo de ana deja de estar a su nombre.
7. no aplica: ningún paso depende de un modelo, ni de un runner.
8. hecho: corrieron sin `left`, sin liderar, `--to` inválido, una colisión, un cambio local, la baja entera y su
   reintento en sidecar y embebido, el marcado con y sin `left`, las nueve escrituras de B1 y `TZ=Asia/Kolkata`; no, el
   PR de ops ni los errores de red (Sin probar), y la publicación que falla y restaura el disco corrió en
   `offboard.test.js:91`. La sonda y las mutaciones de cierre son posteriores al último cambio de conducta (09:25:58);
   la quita de un comentario a las 09:48:46 es posterior, y después de ella corrieron `npm run ci` y el contraste.
9. hecho: dos máquinas (la de ana y la de carla y beto), dos modos, dos personas que podrían recibir (beto y una sin
   `left`), y quien lidera el equipo contra quien no lidera.
10. hecho: `people.js` lo leen todos los comandos con árbol, y sin `left` se lee como siempre (`:190`);
    `tasks-consolidate` sólo exporta; `tasks-mark` se ejerció con y sin `left`; `leadsAny` reemplazó las tres copias.
    El plan, el CHANGELOG y el 618 se corrigieron.
11. hecho: dos revisiones independientes (09:02, no aprobar por B1; 09:23, B1 y N2 corregidos, con M1); la cuarta
    vuelta, con M1, la revisó quien coordina leyendo `engine/planning/offboard.js:44-54` (la sustitución del `owner` en
    el frontmatter) y `engine/cli/claims-tree.js:240-275` (`releaseUnseen`, con M2, M3 y la rama `now`), sin encontrar
    nada; esa lectura no tiene salida escrita.
12. hecho: la pasada de quien cierra sobre los comentarios del diff entero; de este caso, sin hallazgos.
13. hecho: `npm run ci` sobre el código final, de quien coordina, de 10:12 a 10:14 del 2026-12-01
    (`618-624-619-npm-ci-2.txt`): exit 0 (visto por quien coordina en su terminal; el archivo no lo guarda), 2477 de
    2477 y 189 archivos en su piso. Corrió después de la quita del comentario y de las dos pruebas del contraste; el de
    09:48 a 09:52 (`618-624-619-npm-ci.txt`, 2475 de 2475) era anterior a ellas.
14. hecho: el cierre recorre Prioridad, Resumen, Reproducción y Síntoma, Causa raíz, los cuatro pasos del Fix, la
    tabla, las tres Decisiones con «sin partir», los tres Tradeoffs, Contexto y Relacionados, con la pregunta del 611.
15. hecho: nombra lo corrido con su salida y su hora, lo que el enunciado no preveía, lo anotado y la línea `**Sin
    probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre, de aplicar sus correcciones y de `npm run ci`; la entrada del CHANGELOG está en «Agregado» de 0.125.0.
