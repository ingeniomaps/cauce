---
caso: 593
titulo: ops done no busca quién espera en el árbol ni publica lo que otra persona espera
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 593 — `ops done` no ve quién espera un cierre y no lo publica, ni siquiera desde la sesión principal

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el punto 7 de la fase 1b del plan de equipos grandes
(`docs/plans/large-teams.md`, §13), del lado del cierre. Sin él, una tarea de otra persona que depende de la mía espera
hasta mi cierre del día, que puede ser mañana (§8, «No hay garantía de tiempo»).

## Resumen

§8 pide que el cierre de una tarea de la que depende una tarea abierta de otra persona se publique en el momento,
también desde un subagente, y que quién espera se busque en todo el árbol, no en la vista de quien cierra. Hoy `ops done`
en el árbol escribe la entrada y dice «publicarlo todavía no se puede»; la vista de quien cierra no incluye las carpetas
de las demás personas, así que aunque publicara no sabría si alguien espera; y quien espera ve la dependencia sin saber a
quién preguntar.

## Reproducción

La receta del banco del 592, sin agregados: `people/beto/backlog/suyo.md` tiene `facturar … (depende: sumar)` y `sumar`
es de `people/ana/backlog/propio.md`. Motor de `feat/large-teams` en `56245dc6`, repetido sobre esa receta el
2026-11-27. Como `ana`, con la tarea tomada antes (`CAUCE_RUNNER=r1 ops claim planning sumar`):

```
$ CAUCE_RUNNER=r1 ops done planning sumar --fields ../campos.txt
✓ ../acme-ops-tasks/done/sumar.md
✓ ../acme-ops-tasks/people/ana/claims/sumar.md (reclamo soltado)
Queda en el árbol de tareas de esta máquina: publicarlo todavía no se puede.
✓ planning válido: 1 épica(s), 0 tarea(s) en cola, 0 terminada(s)
(exit 0)
$ git -C ../acme-ops-tasks status --short
?? done/
```

Lo que la vista de `ana` sabe de quién depende de `sumar` (el snapshot que leen `claim`, `done` y `context`; `V.backlog`
de `engine/planning/view.js`, impreso como `<alcance>:<hito>[<tareas>]`):

```
people/ana:propio[sumar,restar,dividir,multiplicar]
teams/pagos:ana.cobros[cobrar,reembolsar]
global:ana.release[etiquetar]
```

`facturar`, de `beto`, no está: `V.scopes` lee sólo la carpeta propia, los equipos propios y lo global. Y lo que ve
`beto` antes del cierre:

```
$ CAUCE_OWNER=beto@example.com ops context planning
TASK   (sin tarea disponible)
TREE   3 tarea(s) de hitos compartidos del árbol: se toman reclamando el hito, y esta versión todavía no lo hace
WAIT   facturar: espera a sumar
```

Sin a quién preguntar: la reserva de `ana` vive en `people/ana/claims/`, que la vista de `beto` no lee.

_Nota del cierre (2026-11-28): la línea `TREE` de arriba ya no sale. Desde el 592, `beto` recibe `TASK cobrar [lite]
service: api hito: ana.cobros` en su lugar. `WAIT facturar: espera a sumar`, sin dueño, sigue igual con `HEAD`
`d0722a83`. La salida se dejó como se midió; la de hoy está en el `## Cierre`._

Línea de base sin la clave `tasks` (la misma tarea en `planning/BACKLOG.md`):

```
$ ops done planning sumar --fields campos.txt
✓ done/sumar.md
✓ BACKLOG.md
✓ roadmap/epic-001-sumas.md (cerrada)
✓ claims/sumar.md (reclamo soltado)
Commitealo con el estado de planning, en su rama de trabajo.
```

## Síntoma

Lo que otra persona espera queda en la máquina de quien cerró hasta su cierre del día, y nadie lo sabe.

## Causa raíz

- `engine/cli/done.js:155-158`: en el árbol imprime «publicarlo todavía no se puede» y no publica (no hay `sync`).
- `engine/planning/view.js:83-94` (`scopes`): la vista es la de la persona; no hay un lector del árbol entero.
- `engine/planning/state.js:110-115` (`waiting`): el dueño de la dependencia sale de `others`, que son los reclamos que
  esta máquina lee (`view.js:121-126`), así que la reserva de otra persona nunca aparece.
- Desde un subagente: el CLI no sabe quién lo lanzó (`agent_id` llega sólo al hook, `engine/hooks/confirm.js:45-56`), y
  el guard de push frena todo `git push` de un subagente leyendo el comando (`engine/hooks/push.js:31-32`, `:184`,
  mensaje en `:119-121`). `autobuild` cierra desde un agente (`automatization/workflows/autobuild.js:2539-2551`) y les
  prohíbe empujar a todos (`autobuild.js:23`, `:587`, `:591`).

_Nota del cierre: estas citas son de `56245dc6` y se dejan así. Dónde quedó cada una en `d0722a83` está en el
`## Cierre`._

## Fix propuesto

Lo que el plan decidió (§8, «Los subagentes» y la tabla «Cuándo publica»; §14, decisión del 2026-11-23 «`ops claim` y
`ops done` publican desde un subagente lo que no puede esperar»):

1. **Quién espera, en todo el árbol.** Un lector del árbol entero —todas las carpetas `backlog/` de `people/*`,
   `teams/*` y `global/`, activas, sin `archive/`— que devuelva las tareas abiertas con `(depende: <slug>)`. Espera
   alguien cuando una de ellas es de un hito que no es mío: personal de otra persona, o compartido y reclamado por otra.
   Una tarea de un hito compartido sin reclamar no cuenta (decisión 1).
2. **`ops done` publica en el momento** si alguien espera, con todo lo propio pendiente en el mismo commit y el mensaje
   `publish <persona>: <n> done, …` (§8); si nadie espera, no publica y lo dice («sale en tu cierre del día»). También
   desde un subagente y con `CAUCE_DELEGATED=1`. Publicar es `publishOwn` del 598, con `reason: 'waits'` y sin `atomic`
   —un cierre que no sale queda como commit local para el próximo `sync`—, sobre el integrar del 590: no se diseña acá,
   se llama la misma función que usa el reclamo del 592, y pasa las comprobaciones de `sync` (§8, paso 2). El sufijo
   `(someone waits)` que §8 pone al mensaje no lo adelanta este caso: lo suma la 1c (punto 8), como decidió el 598
   el 2026-11-27.
3. **Quien espera ve a quién preguntar.** `WAIT` de `context` nombra al dueño del hito de la dependencia, con el mismo
   lector: `facturar: espera a sumar (ana)`. Es la otra mitad del mismo párrafo de §8 («quien la declara ve la tarea como
   pendiente y a quién preguntar»).
4. **Mensajes que cambian:** `done.js:156` deja de decir «todavía no se puede»; el prompt de cierre de `autobuild`
   (`autobuild.js:2551-2554`) no cambia de texto y sí de efecto, porque el comando que el agente corre ahora puede
   publicar.

**Las quitas de §11 de `ops done` ya están hechas por el 568**, medidas acá: después de `ops done sumar` el hito
`people/ana/backlog/propio.md` quedó igual (`diff` sin salida contra la copia de antes) y la épica siguió
`status: active`. Con un hueco, que sale como caso propio: el 600 (`ops done` cierra la épica de ops cuando la tarea del
árbol cita una épica cuyas historias ya están consolidadas).

**Sin la clave `tasks`, la salida de `ops done` y de `context` es la de hoy**, lado a lado con la línea de base de arriba.

**Pruebas y mutaciones declaradas (R29).** Las tres primeras son las que §14 pide que se pongan rojas:

| Se rompe | Se pone roja |
|---|---|
| la publicación incluye una ruta de otra persona (un cambio en `people/beto/` sin commitear en el banco) | «el commit de un cierre lleva sólo lo propio»: el árbol del commit en el bare no tiene esa ruta |
| se publica siempre, espere alguien o no | «un cierre que nadie espera no llega al bare»: la rama `tasks` del bare no se movió |
| `ops tasks sync` completo corre desde un subagente | la del guard que lo frena, que es de la fase 2 (punto 14): no se puede poner roja en este caso, y se dice así |
| el lector mira sólo la vista de quien cierra | «una tarea de otra persona en su hito personal con `(depende: sumar)` hace publicar el cierre» |
| la publicación se saltea con `CAUCE_DELEGATED=1` | «con `CAUCE_DELEGATED=1` el cierre que otro espera llega al bare» |
| `WAIT` deja de nombrar al dueño | «quien espera ve a quién preguntar» |

La quita del aviso «publicarlo todavía no se puede» lleva su aserción de ausencia, vista en rojo devolviéndolo.

**Lo que no se mide sin un agente real:** que el agente de cierre de `autobuild` publique un cierre esperado. Pide
`claude -p '/autobuild'` en un banco instalado, unos USD 7 por corrida; se pregunta antes de correrla.

### Decisiones

1. **Decidido el 2026-11-27: una tarea de un hito compartido sin reclamar no cuenta como «otra persona espera».** §8 dice
   «una tarea abierta de otra persona», y una sin reclamar todavía no es de nadie. Quien la reclame después verá la
   dependencia pendiente y a quién preguntar (punto 3), y contarla agrega commits que nadie lee. Si en el piloto aparece
   gente esperando así, se cambia.
2. **Decidido el 2026-11-27: hasta la fase 2, un subagente puede correr `ops tasks sync` completo sin freno, y se dice en
   la guía del piloto**; no se adelanta la fase 2 (punto 14), que es la del guard que lo frena. Mientras tanto el límite lo
   sostiene la regla (R10).

## Tradeoffs

- **Leer el árbol entero en cada `ops done`**: con sesenta personas son cientos de archivos de hito. Se lee una vez por
  cierre y no por tarea; se mide con el banco del plan (§2) antes de cerrar, y si pasa de un segundo se acota a los
  `backlog/` con `(depende:` por un `grep` de git sobre el árbol.
- **Retroceso posible en lo personal**: el 568 dejó `done` andando en el árbol; sumarle la publicación toca el final del
  comando. Se comprueba con `tree-writes.test.js` en verde y la salida de `done` sobre un cierre que nadie espera, igual
  a la de hoy salvo la línea de publicar.
- **Un cierre esperado sin red** no sale: queda para el próximo `sync` (§8, «Sin red»), y `done` lo dice. No es un
  error: la entrada ya está escrita y vale localmente.
- **Una dependencia declarada después del cierre** no la ve nadie hasta el cierre del día de quien cerró (§8): es el
  costo decidido.

## Contexto de descubrimiento

Redacción de los casos de la fase 1b del plan de equipos grandes, 2026-11-27, sobre `feat/large-teams`. La reproducción
se rehízo sobre la receta del 592 después del contraste independiente; el banco se borró al terminar.

## Relacionados

- 566, 567, 568 (el `done` en el árbol que éste extiende), 569, 570, 571.
- 598 (`publishOwn`, sin `atomic`, `reason: 'waits'`), sobre el integrar del 590: la publicación es suya.
- 592, `ops claim` con hitos: comparte el canal de publicación desde un subagente.
- 600, el hueco de la quita de la épica; 601, el cierre de quien revisa, que publica por este mismo canal.

## Cierre

Se hizo con un lector nuevo del árbol entero y el canal de publicación del 598, sin diseñar otro:

- `engine/planning/dependents.js` (54 líneas), nuevo. `treeTasks(view)` (`:30`) lee los hitos de `people/*`, `teams/*`
  y `global/`, sin `archive/` y sólo por carpetas reales en cada nivel (`real`, `:17`). Devuelve cada tarea con el
  dueño de su hito: la persona de la carpeta, quien reclamó el hito compartido, o `''`. Además `waitersOf` (`:49`) y
  `ownerOf` (`:52`).
- `engine/cli/done.js`: `publishClosed` (`:70`), llamada en `:193` sólo con árbol. Si alguien espera llama a
  `TP.publishOwn` con `reason: 'waits'` y sin `atomic`, y el aviso sale del desenlace. El encabezado (`:3-5`) ya no dice
  «No commitea» a secas.
- `engine/cli/planning.js:144-149` (`context`): un `WAIT` sin dueño toma el del hito de la dependencia, salvo que sea
  yo. El árbol entero se lee sólo si hay un `WAIT` sin dueño.
- `engine/cli/tasks-publish.js`: exporta `report`, y el `refused` de la carrera agotada lleva `race: true` (`:344`).
- `automatization/workflows/autobuild.js:2584-2586`: una línea más en el prompt de cierre, sólo con árbol.
- Pruebas: `test/cli/done-waits.test.js` nuevo, 11 pruebas, con dos máquinas y dos personas sobre el mismo bare; dos
  aserciones más en `test/workflows/autobuild-tree.test.js`. El piso de `dependents.js` es 100/88/100 y mide
  100/91,67/100 en la suite entera.

Contra el caso:

- **Resumen, `done` escribe y dice «publicarlo todavía no se puede»**: se hizo. Publica si alguien espera, y si no lo
  dice (Fix 2).
- **Resumen, la vista de quien cierra no ve a las demás personas**: se hizo con el lector del árbol entero (Fix 1).
- **Resumen, quien espera no sabe a quién preguntar**: se hizo (Fix 3).
- **Reproducción**: se repitió con la misma receta y `HEAD` `d0722a83` congelado con `git archive`
  (`593-base-tree.txt`), y reproduce: el bare no se mueve, queda `?? done/`, la vista de `ana` no tiene `facturar` y
  `beto` ve `WAIT facturar: espera a sumar` sin dueño antes y después de que `ana` tome `sumar`. Cambian dos cosas que
  no tocan el defecto. La línea `TREE` ya no sale, y en su lugar `beto` recibe `TASK cobrar` (corregido con una nota en
  la sección). Y `done` suma el aviso del 589, «cerrada, pendiente de archivar». La línea de base sin la clave coincide
  con la del caso, más un aviso de `check` sobre review.
- **Causa raíz**: las cuatro se cerraron con el Fix. Las citas son de `56245dc6`, y en `HEAD` `d0722a83` quedaron así,
  abiertas en esta corrida:
  - `done.js:155-158` pasó a `:158-161`, y el diff lo reemplaza por `:193-194`.
  - `view.js:83-94` (`scopes`) pasó a `:125-138`.
  - `state.js:110-115` (`waiting`) pasó a `:117-126`.
  - `others` no está en `view.js:121-126`: está en `state.js:65-74`.
  - `push.js:31-32` pasó a `:32-33`, `:184` a `:185` y `:119-121` a `:120-122`.
  - `confirm.js:45-56` sigue en pie.
  - `autobuild.js:2539-2551` pasó a `:2570-2591`. `:23` sigue en pie, y `:587` y `:591` pasaron a `:592` y `:596`.
- **Fix 1, quién espera en todo el árbol**: se hizo. Una tarea de un hito compartido sin reclamar no cuenta (decisión
  1). Se suma una cosa que el caso no pedía: no se sigue un symlink en ningún nivel (abajo).
- **Fix 2, `done` publica en el momento si alguien espera**: se hizo, con `publishOwn`, `reason: 'waits'` y sin
  `atomic`, la misma función del reclamo del 592. El commit lleva todo lo propio pendiente: en la medición de tiempo,
  el primer cierre esperado salió como `publish ana: 7 done, 3 reservations`, y en la corrida de `autobuild` como
  `publish ana: 1 done, 1 milestone, 2 inbox entries`. Pasa las comprobaciones de `sync`, y lo muestra la sonda
  `secret`: un secreto en la entrada la deja afuera, y lo demás sale. Desde un subagente y con `CAUCE_DELEGATED=1`,
  también (M5 y la corrida real). El sufijo `(someone waits)` no se adelantó: lo suma la 1c, punto 8.
  - **Se hizo distinto el texto cuando nadie espera.** El caso decía «sale en tu cierre del día», y el cierre del día
    no existe todavía (1c, punto 8): prometerlo nombraría un mecanismo ausente. Dice «Queda en el árbol de tareas de
    esta máquina: nadie la espera, y sale con lo próximo que publiques (ops tasks sync --now lo adelanta).», el mismo
    consejo que ya da `claim` para la reserva. Lo decidió quien construyó, y cambia cuando llegue la 1c.
  - **El aviso cuando no sale depende de por qué**, que es la corrección de la primera revisión. Sin red, con el
    candado tomado o con la carrera agotada, nombra el commit local y dice que sale con lo próximo. Ante un rechazo dice
    sólo la razón. Si la entrada quedó afuera, lo dice con su causa y no promete nada.
- **Fix 3, `WAIT` nombra al dueño del hito de la dependencia**: se hizo. En el banco real: `WAIT facturar: espera a
  sumar (ana)` (M6). Para un hito compartido nombra a quien lo reclamó, y a nadie si no lo reclamó nadie: el `owner:`
  del frontmatter es quien lo creó, no quien lo tiene. Si la dependencia es mía, el texto queda como antes: lo sostiene una aserción que se sumó después del contraste
  del cierre (X2, abajo).
- **Fix 4, mensajes que cambian**: el caso cita `done.js:156` y `autobuild.js:2551-2554`, de `56245dc6`; en el diff
  quedan en `done.js:193-194` y `autobuild.js:2584-2586`. El de `done.js` se fue, con su aserción de ausencia (abajo). **El prompt de cierre
  de `autobuild` se hizo distinto**: el caso decía que no cambiaba de texto, y la primera revisión notó que el aviso de
  `done` le sugiere `ops tasks sync --now` al agente. Ahora lleva una línea, sólo con árbol: «En el árbol de tareas, ops
  done publica solo el cierre que otra persona espera; si avisa que no se publicó o sugiere ops tasks sync --now, no lo
  corras ni lo arregles desde acá: decilo.». Sin árbol el prompt es el de antes. `autobuild-tree.test.js` prueba las dos
  cosas: M15 quita la línea y pone roja la de árbol, y X1 del contraste del cierre (`planning.base ?` cambiado por
  `true ?`) pone roja «sin árbol, dicta el planning de siempre».
- **Las quitas de §11 de `ops done`, ya hechas por el 568**: medidas en el contraste del cierre con el código final
  (`contraste-593-quitas.txt`). Sobre la receta del 592, `ana` hace `claim` y `done sumar`, y el cierre se publica
  (`publish ana: 1 done`). El `diff` del hito `people/ana/backlog/propio.md` antes y después sale vacío, el de
  `epic-001-sumas.md` también, y la épica sigue `status: active`. Los dos árboles quedan limpios. El hueco de la épica es
  del 600, resuelto.
- **Sin la clave `tasks`**: se hizo. `593-base-nokey.txt` (`HEAD`) y `593-after-nokey.txt` (09:57) dan `diff` vacío.
  Como eso es anterior al último cambio al código (10:21), se repitió en este cierre con el motor final, y
  `593-after-nokey-cierre.txt` (11:07) también da `diff` vacío contra la línea de base.
- **Tabla de mutaciones**, las seis filas, sobre el código final (`593-mutations.txt`, 10:28, después del último cambio
  al código de 10:21 y de la prueba final de 10:24), cada una en una copia de `ops copy` en verde antes (13 de 13):
  - M1, la publicación incluye una ruta ajena: roja «el commit de un cierre lleva sólo lo propio».
  - M2, se publica siempre: rojas «un cierre que nadie espera no llega al bare y lo dice» y la del compartido sin
    reclamar.
  - M3, `ops tasks sync` completo desde un subagente: **no se puede poner roja en este caso**, como declaraba la tabla.
    El guard que lo frena es de la fase 2 (punto 14), y mientras tanto lo dice la guía del piloto (decisión 2).
  - M4, el lector mira sólo la vista de quien cierra: 7 rojas, entre ellas «un cierre que beto espera en su hito
    personal sale en el momento y beto lo recibe, en los dos modos».
  - M5, la publicación se saltea con `CAUCE_DELEGATED=1`: roja «con `CAUCE_DELEGATED=1` el cierre que otro espera llega
    al bare».
  - M6, `WAIT` deja de nombrar al dueño: roja «quien espera ve a quién preguntar».
- **La aserción de ausencia de «publicarlo todavía no se puede»**: M7 devuelve el aviso y pone rojas dos pruebas, la de
  publicar y la de nadie espera.
- **Lo que no se mide sin un agente real**: se corrió, autorizado por la persona por unos USD 7, y costó más.
  - El motor se congeló con `git stash create` (`6c160f9b`, sin diferencias con el índice ni con el árbol, comprobado
    en este cierre) y `git archive`. El banco fue sidecar, con dos máquinas: `m1` con `ana` y `m2` con `beto`.
  - **El intento 0 no vale.** Se lanzó con el directorio de trabajo en `m1/ops`, donde `/autobuild` no existía. Costó
    USD 0,59 y no cambió nada: los tres árboles limpios y el bare igual.
  - La corrida real, con el directorio en `m1`, costó USD 8,86 y duró de 10:40:28 a 10:54:45. Fueron 27 agentes, exit
    0. **En total, USD 9,45, unos USD 2,45 por encima de lo autorizado.**
  - Antes, en `m2`: `WAIT facturar: espera a sumar (ana)`. La corrida pasó todas las fases, de Triage a Closing.
  - El agente de cierre corrió `ops done` una vez, e imprimió «✓ facturar (beto) espera sumar: se publicó en el momento»
    y «✓ publicado en el árbol de tareas: 2e9a33c9, 4 ruta(s)».
  - El bare tiene un solo commit nuevo, `2e9a33c9 publish ana: 1 done, 1 milestone, 2 inbox entries`, sin nada de
    `people/beto/`. `main` no se movió.
  - Ningún agente corrió `git push` ni `ops tasks sync`: `grep` sobre los 114 Bash de los 27 agentes y de la sesión.
  - En `m2`, `ops tasks sync` trajo `a39edd55..2e9a33c9`, y `context` dio `TASK facturar` con `waiting: []`.
- **Decisión 1, una tarea de un hito compartido sin reclamar no cuenta**: se hizo (M8, prueba «una tarea de un hito
  compartido sin reclamar no espera; reclamado por beto, sí»).
- **Decisión 2, hasta la fase 2 un subagente puede correr `ops tasks sync` completo sin freno, y se dice en la guía del
  piloto**: se hizo. La fase 5 del plan lo dice ahora, junto con que `ops done` publica sólo lo que otra persona espera
  (`docs/plans/large-teams.md:665-668`).
- **Tradeoff, leer el árbol entero en cada `done`**: medido. El banco tenía 60 personas × 20 hitos × 6 tareas, 300
  entradas en `done/` y 2000 archivadas, en total 3505 archivos y 7229 tareas. La primera medición (`593-time.txt`,
  09:57) era anterior al `lstat` por nivel de `dependents.js` (10:21), y el contraste del cierre la repitió con el
  código final (`contraste-593-time.txt`):
  - `treeTasks` en proceso: de 42 a 60 ms en 7 corridas.
  - `done` cuando nadie espera: de 453-464 ms con `HEAD` a 519-535 ms.
  - `done` que publica: de 991 a 1157 ms.
  - `context` con `WAIT`: de 218-237 ms con `HEAD` a 270-277 ms.

  La lectura del árbol cuesta 42-60 ms, lejos del segundo, así que **no se aplicó el `git grep`**. El `done` que publica
  ronda el segundo, y eso lo cuesta `publishOwn` (integrar, `check` de lo propio, commit y push), que el `git grep` no
  acorta.
- **Tradeoff, retroceso en lo personal**: comprobado. Las pruebas de `tree-writes.test.js` pasan dentro de `npm run ci`.
  En el banco real, el cierre de `restar`, que nadie espera, deja el bare quieto, y lado a lado con `HEAD` cambia sólo
  la línea de publicar (`593-real-sidecar-{head,new}.txt`).
- **Tradeoff, un cierre esperado sin red no sale y `done` lo dice**: se hizo (prueba «sin red el cierre esperado queda
  como commit local, lo dice, y sale con lo próximo que se publique», M10). La primera revisión comprobó además que un
  `done` repetido con red lo publica.
- **Tradeoff, una dependencia declarada después del cierre**: no aplica, es el costo decidido y no deja nada que
  construir. Hay un pariente que el caso no preveía, y está anotado abajo: una que ya existe en el remoto y esta máquina
  no trajo.
- **Contexto de descubrimiento**: no aplica, es historia.
- **Relacionados**:
  - 568: `done` en el árbol, extendido sin cambiar su escritura.
  - 598 y 590: `publishOwn` sin `atomic` y con `reason: 'waits'`, sobre su integrar. Se sumó `race: true` al `refused`
    de la carrera. Nadie más lo lee (lo buscó la segunda revisión en `engine/`).
  - 592: el mismo canal, desde un subagente.
  - 600: resuelto, sin cambio acá.
  - 601: sigue abierto. Publicará por `publishClosed` o lo que salga de él.

Lo que el enunciado no preveía:

- **Dos avisos falsos de la primera versión** (`593-review-1.md`).
  - Con la entrada frenada por un secreto, decía «el commit X queda local» de un commit que ya había salido, y callaba
    lo que quedó afuera.
  - Ante un rechazo que se repite, prometía que salía con lo próximo.

  Se corrigieron con el aviso por desenlace (Fix 2), y las pruebas nuevas se vieron rojas contra la versión anterior
  (`593-red-v1.txt`, 3 de 11) y con M12 y M13. En la segunda revisión, las sondas `secret`, `blocked` y `hook` (un
  `pre-receive` que rechaza) dicen sólo lo cierto.
- **Symlinks en el árbol.** El lector protegía sólo `people/<x>` y `teams/<x>`, y seguía `people/dani/backlog`
  apuntando afuera. Ahora mira cada nivel con `lstat` (prueba «el lector no sigue un symlink en ningún nivel», M14;
  sondas `symlink` y `symlink2`).
- **El prompt de cierre de `autobuild`**: Fix 4.

Anotado, sin arreglar. Ninguno impide entregar.

- **La decisión «alguien espera» se toma antes de integrar.** `waitersOf` lee el disco y el `done` de antes del fetch.
  Una tarea que `beto` publicó y esta máquina no trajo da un falso negativo, y ese cierre sale recién con lo próximo
  que se publique. Va al plan, en el punto 8 de la 1c, junto al cierre del día que lo acota
  (`docs/plans/large-teams.md:623-625`).
- **Exit 0 en `busy`, `refused` y `offline`**, con el aviso por `stderr`. Lo decidió quien construyó: la entrada ya
  vale en esta máquina. `busy` espera hasta `CAUCE_SYNC_WAIT_MS` (60 s por defecto) dentro de `done`.
- **No publicado y con la entrada afuera, el aviso calla la causa** (sin red, el candado, `origin`). Habla sólo de la
  entrada. Es incompleto, no falso.
- **`busy` y la carrera no tienen prueba propia en `done-waits`.** Es una línea sobre campos que ya cubre
  `tasks-publish`.
- **Un archivo de hito que es él mismo un symlink se lee**, y lo dice el comentario (`dependents.js:15-16`). Lo peor
  que hace es un falso «alguien espera», que adelanta la publicación de lo propio y no publica nada ajeno.
- **Un segundo `done` sobre una tarea ya cerrada** vuelve a publicar si alguien espera, y empuja el commit local que
  haya. La revisión lo corrió, y no tiene prueba propia.
- **El molde dice lo contrario en dos lugares**: `template/planning/PROTOCOL.md:104-105` («No commitea.» sobre `ops
  done`) y `template/AGENTS.md:306` («un subagente no publica con ningún permiso»). Los dos describen el modo ops, y
  tocar `template/` baja a todas las instancias. Van a la fase 5 del plan, que documenta el modo
  (`docs/plans/large-teams.md:668-670`).
- **Ya pasaba antes del diff**: con un commit local delante, `ops tasks sync` sin `--now` dice «✓ el árbol de tareas ya
  estaba al día» y no lo nombra (es del 590 y el 598). Y `context` nombra sólo la primera dependencia sin cerrar: con
  `(depende: x, dividir)` y `x` inexistente dice «espera a x».
- **De la corrida de `autobuild`**, menores:
  - Una entrada de INBOX falsa del agente, `mutacion-sumar-sin-correr`: según la sesión, el build sí corrió la mutación
    (exit 1 en la copia). Lo ataja el 607: quien escribe lo anotado recibe ahora el rojo (en este caso,
    el de QA); que el agente descarte la nota no se probó con modelo.
  - El `rm -rf` de la copia de mutación pidió permiso y la dejó en el temporal, igual que la (d) del 592.
  - El journal trae dos `launched` al principio.
  - El checkpoint se commiteó en una rama nueva `work/planning` de ops.
- **Opinable, de la pasada de comentarios**: «El árbol entero se lee sólo si hace falta» (`planning.js:145`) dice casi
  lo mismo que la condición de la línea siguiente.

Lo corrido (scratchpad de la sesión, archivos `593-*`, `rev593/` y `593-autobuild/`):

- **La línea de base**, `593-base-tree.txt` y `593-base-nokey.txt`, con el motor de `HEAD` `d0722a83` copiado con `git
  archive`. Es el defecto: «publicarlo todavía no se puede», el bare quieto, `?? done/`, y `WAIT` sin dueño.
- **El rojo**: las 8 pruebas de la primera versión contra `HEAD`, 8 de 8 rojas (`593-red-head.txt`); las 3 nuevas de
  `done-waits` y la de `autobuild-tree` contra la versión anterior (`593-red-v1.txt`, 10:24).
- **El banco real sin modelo**, `593-real-{sidecar,embedded}-new.txt` (10:28, después del último cambio al código).
  Dos máquinas con `ops init` y `tasks init` reales, `git` y el CLI reales, contra el mismo guion con `HEAD`
  (`-head.txt`). Sidecar y embebido dan la misma salida (`diff` vacío). Recortado, de lo que cambia:

```
WAIT   facturar: espera a sumar (ana)                       (HEAD: sin «(ana)»)
$ ana: ops done planning sumar
✓ facturar (beto) espera sumar: se publicó en el momento   (HEAD: «publicarlo todavía no se puede»)
✓ publicado en el árbol de tareas: <sha>, 1 ruta(s)
bare tasks: se movió: publish ana: 1 done                   (HEAD: no se movió, y ?? done/)
$ beto, después del sync: TASK   facturar [lite]           (HEAD: TASK (sin tarea disponible), WAIT …)
$ ana: ops done planning restar
Queda en el árbol de tareas de esta máquina: nadie la espera, y sale con lo próximo que publiques (…)
```

- **Las sondas**: `593-probes-after.txt` (10:28) con el código final, y las de las dos revisiones (`rev593/probe.js`).
- **Las mutaciones**: M1 a M15 en `593-mutations.txt` (10:28). Todas rojas salvo M3, declarada imposible. X1 a X4,
  del contraste del cierre, en `contraste-593-mutations.txt`; X2 y X4 sobrevivían, y con las dos aserciones nuevas dan
  rojo (`593-mutations-x.txt`, punto 4).
- **Sin la clave**, repetido en este cierre: `593-after-nokey-cierre.txt`, idéntico a la línea de base. El banco se
  borró después de leer la ruta resuelta.
- **La corrida real de `autobuild`**: arriba, con su costo.
- **Dos revisiones independientes**, de subagentes que no construyeron. La primera (`593-review-1.md`, 10:19): «aprobar
  con correcciones», y se aplicaron. La segunda (`593-review-2.md`, 10:35, sobre lo que cambió después): «aprobar».
  Después no cambió código del motor: lo último es de 10:21, y la prueba de 10:24. La prueba cambió otra vez a las
  11:25 (punto 4).
- **El contraste del cierre** (`contraste-593.md`, de un subagente que no construyó): rehízo el banco real, sin la
  clave, la medición de tiempo, las quitas de §11 y las mutaciones, y dejó nueve correcciones, aplicadas en este
  cierre.
- **`npm run ci`**: en el punto 13.

**Sin probar:** lo que sigue.

- Red real y credenciales. Todo el transporte corrió contra remotos bare locales.
- Codex, Gemini y Antigravity. Sólo se corrió Claude Code.
- La última línea del prompt de cierre con un agente que reciba el aviso de «no se publicó». En la corrida real el
  cierre salió bien, así que el agente nunca vio ese aviso.
- `busy` y la carrera agotada desde `done`, en prueba propia: los cubren `tasks-publish` y la lectura de la segunda
  revisión.
- Windows y `autocrlf`.

### Lista de cierre

1. hecho: `593-base-tree.txt` y `593-base-nokey.txt` con el motor de `HEAD` `d0722a83` congelado con `git archive`
   sobre la receta del 592. Reproduce: «publicarlo todavía no se puede», el bare quieto, `?? done/`, la vista de `ana`
   sin `facturar` y `WAIT` sin dueño.
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: rojo en `593-red-head.txt` (8 de 8 contra `HEAD`) y `593-red-v1.txt` (3 de 11 en `done-waits` y 1 de 2 en
   `autobuild-tree`, contra la versión anterior). El verde es el punto 13.
4. hecho: M1 a M15 sobre el código final, en una copia de `ops copy` en verde antes (13 de 13), con la salida en
   `593-mutations.txt` (10:28, después del código de 10:21 y de la prueba de 10:24). Todas rojas salvo M3, que el caso ya
   declaraba imposible porque su guard es de la fase 2. **El contraste del cierre encontró dos que sobrevivían**
   (`contraste-593-mutations.txt`): X2, que quita `owner !== self.me.key` en `planning.js:149` y hace que `WAIT` nombre
   al dueño aunque sea yo, y X4, que saca `PE.GLOBAL` de los alcances del lector. Las dos daban 0 rojas. Se sumaron dos
   aserciones a `done-waits.test.js`: un `WAIT` sobre una dependencia de un hito propio, que queda sin dueño, y un hito
   en `global/backlog/` en la prueba del lector, reclamado por `beto`. Con la prueba nueva, en una copia de `ops copy` en
   verde antes (11 de 11), X2 pone roja «quien espera ve a quién preguntar» y X4 la del lector, y M9 y M11 siguen rojas
   (`593-mutations-x.txt`, 11:27). El contraste sumó además X1 y X3, rojas. Ninguna sobrevive.
5. hecho: lo que se quita o reemplaza.
   - «publicarlo todavía no se puede»: aserción de ausencia, roja con M7.
   - La promesa «sale con lo próximo» en el rechazo y con la entrada afuera: rojas con M12 y M13.
   - Sin la clave, lado a lado con `HEAD`: `diff` vacío, también con el motor final (`593-after-nokey-cierre.txt`).
   - El prompt de cierre sin árbol: aserción de ausencia en `autobuild-tree.test.js`, roja con X1 del contraste.
   - Con árbol, `HEAD` y el motor nuevo lado a lado en `593-real-*-{head,new}.txt`.
6. hecho: banco de dos máquinas sin dobles, con `git`, `ops init`, `tasks init` y el CLI reales, en sidecar y embebido,
   repetido a las 10:28, después del último cambio al código. Lo viejo se fue: con `HEAD`, el bare quieto y `?? done/`;
   con el nuevo, `publish ana: 1 done` en el bare y el árbol limpio.
7. hecho: lo que el caso pedía correr con agente se corrió, una vez, con Claude Code: `claude -p '/autobuild --max 1'`
   con el motor congelado igual al índice. El cierre esperado se publicó desde el agente de cierre, sin `git push` ni
   `ops tasks sync`. Costó USD 9,45 contra unos USD 7 autorizados, contando el intento 0, que no vale. Otros runners y
   red real están en «Sin probar».
8. hecho: lo que corrió y lo que no.
   - Corrieron: sidecar y embebido; con la clave y sin ella; nadie espera, `beto` espera en su hito personal, un
     compartido sin reclamar y reclamado por `beto`; `CAUCE_DELEGATED=1`; sin red; secreto en la entrada; rechazo por
     un commit ajeno; rechazo de `origin`; `busy` (sonda de la primera revisión); symlinks en cada nivel; varias
     dependencias; un `done` repetido; el banco de tiempo; y una sesión de `autobuild`.
   - No corrieron: lo de «Sin probar».
   - Son posteriores al último cambio al código (10:21) `593-real-*-new.txt`, `593-mutations.txt`,
     `593-probes-after.txt`, `593-ci.txt`, la segunda revisión, `autobuild`, `593-after-nokey-cierre.txt` y las
     salidas `contraste-593-*`. Son anteriores `593-after-tree.txt` y `593-time.txt`, de 09:57: al primero lo reemplaza
     el banco real, y al segundo `contraste-593-time.txt`.
   - Después de todo eso cambió sólo `done-waits.test.js` (11:25), con las dos aserciones del punto 4, y lo cubren
     `593-mutations-x.txt` y `593-ci-final.txt`.
9. hecho: dos de cada cosa. Dos máquinas y dos personas sobre el mismo bare; dos modos; dos motores, `HEAD` y el nuevo;
   dos dependencias en una tarea; y un cierre esperado contra uno que nadie espera.
10. hecho: los dependientes.
    - De `done` en el árbol: `tree-writes.test.js`, verde. Su texto conserva el comienzo «Queda en el árbol…».
    - Del `refused` con `race`: `claims-tree.js` y `now()` leen sólo `outcome` y `reason` (segunda revisión).
    - De `report`: `tasks-publish.js` lo exporta sin cambiarlo.
    - De `WAIT`: `context`, y `autobuild`, que lee `waiting` del JSON.
    - Del prompt: `runners-contract` (la línea no nombra `tools/ops.js`) y `verdicts.test.js`, 1 de 1.
    - Lo que dice lo contrario y no se tocó: `template/planning/PROTOCOL.md:104-105` y `template/AGENTS.md:306`, en la
      fase 5 del plan.
    - `coverage-baseline.json` con el piso de `dependents.js`; el plan, con la línea de la guía y la del punto 8; el
      CHANGELOG.
11. hecho: dos revisiones de subagentes que no construyeron. La primera aprobó con correcciones, y se aplicaron. La
    segunda revisó lo que cambió y aprobó, a las 10:35, y después no cambió código del motor. Las dos aserciones de
    prueba del punto 4 (11:25) las pidió el contraste del cierre, que es también una lectura independiente, y no las
    volvió a leer ninguna revisión: lo que muestra que miran lo que dicen es el rojo con X2 y X4. Lo que dejó opinable
    está en «Anotado».
12. hecho: el constructor hizo la pasada en la primera vuelta: corrigió el encabezado de `done.js` y el `kept` repetido.
    Se rehízo en este cierre, uno por uno, sobre los comentarios del diff final: `autobuild.js:2584`, `done.js:3-5` y
    `:66-69`, `planning.js:144-145`, `tasks-publish.js:14-15`, `dependents.js:3-6`, `:15-16`, `:28-29` y `:47-48`,
    `done-waits.test.js:3-5`, `:29-30` y `:77` (sumado con las aserciones del punto 4), y `autobuild-tree.test.js:31`.
    Ninguno es falso. El opinable está en
    «Anotado», y la repetición de `LATER` con `TREE_ADVICE` de `claims.js` es un mensaje al usuario, no una razón.
13. hecho: `npm run ci` después de los últimos cambios, incluidas las dos aserciones del punto 4, con los archivos
    nuevos stageados: exit 0, 2214 de 2214 y 170 archivos en su piso (`593-ci-final.txt`, 11:29). La anterior, del
    constructor, dio lo mismo (`593-ci.txt`, 10:30). La de 11:29 corrió con el caso, el plan y el CHANGELOG ya
    modificados, pero antes de las correcciones de prosa que dejó el contraste del cierre. Sobre esas corrieron sólo
    `test/repo/issues.test.js` y `test/repo/language.test.js`, y el `ci` entero se repite antes del commit.
14. hecho: el cierre recorre el caso entero, cada ítem con su destino: Resumen, Reproducción, Causa raíz, los cuatro
    pasos del Fix, las quitas de §11, «Sin la clave», las seis mutaciones, la ausencia, lo que pide un agente, las dos
    decisiones, los cuatro tradeoffs, Contexto y Relacionados. Lo que manda a otra parte nombra dónde: la decisión
    antes de integrar en el punto 8 de la 1c (`docs/plans/large-teams.md:623-625`), el molde en la fase 5
    (`:668-670`), M3 en el punto 14 de la fase 2, y el 601.
15. hecho: nombra lo corrido con su salida, la corrida de `autobuild` con su costo y el intento 0, lo que el enunciado no
    preveía, lo anotado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste
    del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
