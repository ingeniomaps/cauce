---
caso: 592
titulo: ops claim no reclama hitos de equipo ni globales del árbol de tareas
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.125.0
---

# 592 — `ops claim` no reclama hitos del árbol: las tareas de un equipo o de lo global no se pueden tomar

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **alta**: es el punto 7 de la fase 1b del plan de equipos grandes
(`docs/plans/large-teams.md`, §13), del lado del reclamo. Sin él, el piloto sólo trabaja hitos personales, y un hito de
equipo es justo lo que el modo existe para repartir.

**Partido (R17).** `machine` y `--here` («un hito se trabaja desde una sola máquina a la vez»), con la decisión de qué
identifica a una máquina, salieron como el **602**: se entregan después de éste sin dejarlo sin sentido. Lo que queda
(sin partir: reclamar el hito, reclamar varios en un commit, que `context` ofrezca sus tareas, las quitas de §11 y
publicar el reclamo son un solo resultado —«una tarea de un hito compartido se puede tomar»—; tachar cualquiera deja a
las otras sin efecto, porque un reclamo sin publicar no lo ve nadie y una cola que no lo lee lo ignora. El aviso de más
de 3 hitos es una línea sobre el mismo lector).

## Resumen

Desde el 568, `ops claim` reserva las tareas de un hito personal en `people/<yo>/claims/`. Lo que el plan pide en §7
(«Se reclama el hito, no la tarea», «La reserva de una tarea…», «Un hito se trabaja desde una sola máquina a la vez») no
existe todavía: no se puede reclamar un hito (`claims/<hito>.md` en la raíz del árbol), una tarea de un hito de equipo
o global se niega y no hay aviso con más de 3 hitos (que el reclamo no diga desde qué máquina se hizo, y `--here`, son el
602). Y
lo que leen la cola, el invariante «un runner, una tarea» y `check` sólo conoce reclamos de tarea (las quitas de §11).

## Reproducción

**La receta del banco**, que usan también el 593 y el 601 (el 600 corrió con una copia propia). Se corre con `bash`
desde la raíz del checkout de Cauce, y arma en `/var/tmp/cauce-b592` una instancia con la clave `tasks` apuntando a un
repositorio bare local, el árbol montado con `git worktree add --orphan -b tasks`, un registro con `ana` y `beto` en el
equipo `pagos`, y cuatro hitos: `people/ana/backlog/propio.md` (`sumar`, `restar`, `dividir`, `multiplicar`),
`teams/pagos/backlog/ana.cobros.md` (`cobrar`, `reembolsar`), `global/backlog/ana.release.md` (`etiquetar`) y
`people/beto/backlog/suyo.md` (`facturar (depende: sumar)`). La dependencia se escribe `(depende:`, que es lo único que
reconoce el parser (`engine/planning/parser.js:236`): con `(depends:` beto recibe `TASK facturar` y no `WAIT`.

**Corregida al construir, el 2026-11-28.** La receta de antes se niega entera con el motor nuevo, por dos cosas que
llegaron después de escribirla: el 589 exige `owner` en un hito compartido, y sin él el hito no tiene dueño legible; y
el 598 juzga cada commit local que saldría en el push, y el `tree init` de la receta, sin publicar, trae hitos de ana
y de beto a la vez: no es de nadie, así que ningún reclamo salía. Por eso suma `owner: ana` en los dos hitos compartidos
y `push -u` del árbol inicial. El 593 y el 601 citan la receta y la van a
correr con estas dos líneas cuando se construyan.

```bash
# Banco de los casos 592, 593, 600 y 601: instancia con la clave `tasks`, árbol de tareas montado como worktree huérfano
# y remoto bare local. Se corre desde la raíz del checkout de Cauce con bash.
set -euo pipefail
CAUCE=${CAUCE:-$PWD}
B=${B:-/var/tmp/cauce-b592}
case "$B" in /var/tmp/cauce-b592*) ;; *) echo "ruta inesperada: $B"; exit 9;; esac
rm -rf -- "$B"
mkdir -p "$B"
OPS=$B/acme-ops
mkdir -p "$OPS/tools"
cp -r "$CAUCE/template/planning" "$OPS/planning"
cp -r "$CAUCE/template/integrations" "$OPS/integrations"
cp -r "$CAUCE/template/organization" "$OPS/organization"
cat > "$OPS/ops.config.json" <<J
{"\$schema":".ops/engine/schemas/ops-config.schema.json","project":"Demo","mode":"embedded",
 "workspaceRoots":[{"name":"main","path":"."}],
 "runner":{"maxTaskHours":4,"humanCheckpointBetweenMilestones":true,"commitPerTask":true,"allowPush":false},
 "tasks":{"repo":"$B/remote.git","branch":"tasks"}}
J
cat > "$OPS/organization/people.json" <<'J'
{"people":{"ana":{"ids":["ana@example.com"],"teams":["pagos"]},"beto":{"ids":["beto@example.com"],"teams":["pagos"]}}}
J
cat > "$OPS/planning/roadmap/epic-001-sumas.md" <<'M'
---
epic: 001
title: Sumas
status: active
service: api
---

# Épica 001 — Sumas

## Resultado

Se puede sumar.

## Criterios

- **C1** — Cuando se llama a sum con 2 y 3, la API devuelve 5.

## Contexto relevante

- api/sum.js es el único punto.

## Historias

- [ ] **sumar** (→ C1) — Exportar sum. _Aceptación: sum(2, 3) da 5._ (service: api)

## Riesgos y decisiones humanas

- Ninguno
M
g() { git -c user.email=t@e -c user.name=t "$@"; }
g -C "$OPS" init -q -b main
printf '%s\n' planning/.verify-log planning/.push-log planning/.grant-log planning/.ops-approval > "$OPS/.gitignore"
g -C "$OPS" add .gitignore planning integrations organization ops.config.json
g -C "$OPS" commit -qm init
git init -q --bare "$B/remote.git"
g -C "$OPS" remote add origin "$B/remote.git"
T=$B/acme-ops-tasks
g -C "$OPS" worktree add -q --orphan -b tasks "$T"
mkdir -p "$T/people/ana/backlog" "$T/people/beto/backlog" "$T/teams/pagos/backlog" "$T/global/backlog"
cat > "$T/people/ana/backlog/propio.md" <<'M'
---
order: 1
---

## Hito propio — Sumas

- [ ] **sumar** [lite] — Exportar sum. _Aceptación: sum(2, 3) da 5._ (epic: 001) (service: api)
- [ ] **restar** [lite] — Exportar resta. _Aceptación: resta(3, 2) da 1._ (service: api)
- [ ] **dividir** [lite] — Exportar división. _Aceptación: div(6, 3) da 2._ (service: api)
- [ ] **multiplicar** [lite] — Exportar producto. _Aceptación: mul(2, 3) da 6._ (service: api)
M
cat > "$T/teams/pagos/backlog/ana.cobros.md" <<'M'
---
order: 1
---

## Hito ana.cobros — Cobros

- [ ] **cobrar** [lite] — Cobra. _Aceptación: devuelve 200._ (service: api)
- [ ] **reembolsar** [lite] — Reembolsa. _Aceptación: devuelve 201._ (service: api)
M
cat > "$T/global/backlog/ana.release.md" <<'M'
---
order: 1
---

## Hito ana.release — Release

- [ ] **etiquetar** [lite] — Etiqueta. _Aceptación: hay tag._ (service: api)
M
cat > "$T/people/beto/backlog/suyo.md" <<'M'
---
order: 1
---

## Hito suyo — De beto

- [ ] **facturar** [lite] — Factura. _Aceptación: devuelve 202._ (depende: sumar) (service: api)
M
printf 'scratch/\n' > "$T/.gitignore"
# Lo que la receta necesita desde el 589 y el 598: el hito compartido con su owner, y el árbol inicial publicado.
sed -i '/^order: 1$/a owner: ana' "$T/teams/pagos/backlog/ana.cobros.md" "$T/global/backlog/ana.release.md"
g -C "$T" add people teams global .gitignore
g -C "$T" commit -qm "tree init"
g -C "$T" push -q -u origin tasks
cat > "$B/campos.txt" <<'F'
done: api/sum.js exporta sum; npm test → exit 0, 1 passed
qa: sum(2, 3) devolvió 5 por el camino del consumidor
tests: C1 → api/sum.test.js › «suma dos números» — 2 + 3
commit: n/a — prueba sin repositorio
review: n/a — prueba sin revisor
critique: n/a — lite no corre crítica
F
echo "$B"
```

Los comandos de abajo corren desde `/var/tmp/cauce-b592/acme-ops`, con
`ops() { node <checkout-de-cauce>/engine/cli/ops.js "$@"; }`. Lo que cada caso agrega a la receta lo dice el caso.

Con `CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1` y el motor de `HEAD` (`eb7f659c`, antes de este arreglo), sobre la
receta corregida, el 2026-11-28:

```
$ ops claim planning cobrar
cobrar es de un hito compartido del árbol de tareas (teams/pagos): tomarla, prepararla y cerrarla pide reclamar el
hito entero, y esta versión todavía no lo hace.                                         (exit 1)
$ ops claim planning etiquetar
etiquetar es de un hito compartido del árbol de tareas (global): … todavía no lo hace.  (exit 1)
$ ops claim planning ana.cobros
ana.cobros no está en BACKLOG: sólo se toma trabajo ya promovido.                       (exit 2)
$ ops claim planning ana.cobros ana.release
ana.cobros no está en BACKLOG: sólo se toma trabajo ya promovido.                       (exit 2)
$ ops claim planning propio
propio no está en BACKLOG: sólo se toma trabajo ya promovido.                           (exit 2)
$ ops context planning
TASK   sumar [lite]  service: api  hito: propio
…
TREE   3 tarea(s) de hitos compartidos del árbol: se toman reclamando el hito, y esta versión todavía no lo hace
CLAIM  libre — tomala con `ops claim <planning> sumar`
$ ops claim planning sumar
✓ sumar tomada por ana
  reservada en tu carpeta del árbol de tareas: la ven tus runners de esta máquina, y publicarla todavía no se puede
  export CAUCE_RUNNER=r1
  plan: planning/wip/r1.md                                                              (exit 0)
$ CAUCE_RUNNER=r5 ops claim planning multiplicar potenciar
✓ multiplicar tomada por ana                                                            (exit 0)
$ ls ../acme-ops-tasks/people/ana/claims/ ../acme-ops-tasks/claims/
ls: cannot access '../acme-ops-tasks/claims/': No such file or directory
../acme-ops-tasks/people/ana/claims/:
multiplicar.md
sumar.md
--- remoto bare, rama tasks:
tree init
```

El segundo argumento, `potenciar`, se ignora sin decirlo, y en el remoto no hay ningún reclamo.

Y lo que `check` ve de esas reservas: `CAUCE_RUNNER=r2 ops claim planning restar`, y `people/ana/claims/restar.md`
editado a mano para declarar `task: otra` (`sed -i 's/^task: restar$/task: otra/'`):

```
$ ops check planning
✓ planning válido: 1 épica(s), 0 tarea(s) en cola, 0 terminada(s)
```

Cuando se escribió el caso, `check` no leía el árbol (el punto 5 de la fase 1b, que es el 589). Hoy lo lee, y esta
salida sigue igual: el 589 decidió no validar `people/<p>/claims/`, porque el dueño es la carpeta (su cierre, «Regla
2»).

Sin la clave `tasks` (misma instancia, la clave borrada y la tarea en `planning/BACKLOG.md`), la línea de base que el
arreglo tiene que conservar, medida con el motor de `56245dc6` al escribir el caso:

```
$ ops claim planning sumar
✓ sumar tomada por ana@example.com
  commiteá claims/sumar.md: sin remoto, el reclamo vale sólo en esta copia
  export CAUCE_RUNNER=r1
  plan: planning/wip/r1.md                                                              (exit 0)
$ ops claim planning de-ops
de-ops no está en BACKLOG: sólo se toma trabajo ya promovido.                           (exit 2)
```

## Síntoma

Las tareas de un hito de equipo o global se cuentan en `context` («TREE 3 tarea(s) de hitos compartidos del árbol: se
toman reclamando el hito, y esta versión todavía no lo hace») y ningún comando las toma.

## Causa raíz

- El freno es deliberado, del 567/568: `V.shared` y `V.NOT_YET` (`engine/planning/view.js:145-149`), aplicados en
  `claim` (`engine/cli/claims.js:27`), `worktree` (`engine/cli/worktree.js:59`), `done` (`engine/cli/done.js:73`) y
  `context` (`engine/cli/planning.js:99`, `:124`, por `V.offerable`, `view.js:162-167`).
- No hay lector de reclamos de hito: `V.claims` (`view.js:121-126`) lee `planning/claims/` de ops y
  `people/<yo>/claims/`, nada de `claims/` en la raíz del árbol.
- `claim` recibe un solo slug (`engine/cli/ops.js:280`, `CLM.claim(arg[1], arg[2], cli)`): lo que sigue se descarta.
- En un hito compartido el dueño saldría del email: `const me = V.ownerOf(milestone) || CL.owner(root)`
  (`claims.js:56`), y `ownerOf` devuelve `''` fuera de `people/` (`view.js:158`).
- Lo que §11 nombra como quita, contrastado hoy (las líneas del plan se movieron):
  - el validador `task === slug`: `engine/planning/claims.js:113-115`, dentro de `validate` (`:106-124`), que `check`
    llama sólo con los reclamos de ops (`engine/cli/validate.js:199-200`);
  - el invariante «un runner, una tarea»: `engine/cli/claims.js:61-71` (`holding`, sobre `state.claims`);
  - «ocupada» en la cola: `engine/planning/state.js:62-65` (`mine` y `others`, armados sólo con reclamos de tarea);
  - el aviso de reclamo viejo por la rama `task/<slug>`: `engine/planning/claims.js:133-150`, alimentado con
    `CL.branchOf(claim.slug)` en `engine/cli/validate.js:204-209`.

## Fix propuesto

Lo que el plan decidió (§7 y §14, decisiones del 2026-11-23 «Un commit al cierre del día, más el reclamo…» y «La
reserva de una tarea vive en `people/<yo>/claims/`, y un hito se trabaja desde una máquina a la vez»), medido contra
lo de hoy:

1. **El reclamo de hito.** `claims/<hito>.md` en la raíz del árbol, con `milestone`, `owner` (la clave del registro,
   caso 566) y `started`; `machine` lo suma el 602. Un lector propio (`V.milestoneClaims`), separado de los reclamos de tarea: si
   entraran en `state.claims`, `runners` los listaría sin runner y el aviso de 3 días los marcaría por una rama
   `task/<hito>` que no existe.
2. **`ops claim` en modo de tareas recibe hitos o tareas** (§7):
   - uno o varios hitos libres de equipo o global (`ops claim h1 h2 h3`): los escribe y los publica en **un** commit;
   - una tarea de un hito propio o ya reclamado por quien la pide: la reserva en `people/<yo>/claims/<slug>.md`, sin
     publicar (como hoy para lo personal);
   - una tarea de un hito de equipo o global libre: reclama el hito, reserva la tarea y lo dice;
   - una tarea o un hito reclamados por otra persona: se niega con exit 1 y dice quién lo tiene y desde cuándo (desde
     qué máquina, con el 602);
   - un hito personal: se niega diciendo que no se reclama, que sus tareas se toman directo;
   - varias tareas, o tareas y hitos mezclados: se niega con exit 2 (el invariante es una tarea por runner).
   El dueño de la reserva y de lo que se cierre en un hito reclamado es quien lo reclamó: `ownerOf` deja de devolver
   `''` para un hito compartido reclamado por mí.
3. **`machine` y `--here`** son el 602.
4. **Más de 3 hitos reclamados a la vez:** aviso, nunca freno («reclamar es comprometerse, no reservar»).
5. **`context` ofrece** las tareas de los hitos compartidos reclamados por mí y las de los libres (en el orden de
   `V.scopes`: lo propio, el equipo, lo global; el orden fino entre alcances es la fase 3, punto 17), y no las de un
   hito reclamado por otro: ésas salen como tomadas, con su dueño. `worktree` las prepara igual que las de un hito
   personal. `V.NOT_YET` desaparece, y con él la línea `TREE … esta versión todavía no lo hace`.
6. **Las quitas de §11 del reclamo**, cada una con su prueba:
   - `state.js:62-65`: `others` suma las tareas de los hitos reclamados por otra persona, con el dueño del reclamo;
   - `claims.js:61-71`: el invariante sigue leyendo sólo reservas de tarea, de ops y de `people/<yo>/claims/`;
   - `claims.js:113-115`: el validador de tarea no recibe reclamos de hito; los de hito tienen el suyo (`milestone`
     igual al nombre del archivo, `owner`, fecha; `machine` con el 602). Cablearlo en `check` es del punto 5 (`check` sobre el
     árbol), que es otro caso de esta tanda;
   - `claims.js:133-150`: los reclamos de hito no pasan por el aviso de 3 días por rama. El reclamo viejo de hito (5
     días laborales sin publicación del dueño, §12) es el punto 11 de la fase 1c, que todavía no tiene caso: hasta
     entonces un reclamo de hito no envejece en ninguna salida, y eso se dice en la guía del piloto.
7. **Publicar.** El reclamo sale en el momento con todo lo propio pendiente, también desde un subagente y también con
   `CAUCE_DELEGATED=1` (hoy esa variable sólo apaga el consejo, `claims.js:112`). Publicar es el 598 (`publishOwn`, con
   `atomic` y `reason: 'claim'`), sobre el integrar del 590: acá no se diseña, se llama. Lo que este caso necesita de él
   es que devuelva si el reclamo salió, si lo ganó otra persona al integrar (§8 paso 6) o si no hubo red, y que
   `publishable` cuente como propias las filas de `claims/<hito>.md` con `owner` mío: crearla, y borrarla al soltar
   (decisión 2). **Sin red, si no sale, no queda** (decisión 1): `claim` deshace el reclamo y la reserva y sale con exit 1
   diciéndolo, y `autobuild` para con ese mensaje (`autobuild.js:1185-1200`).
   **Soltar un hito propio** (`ops release <hito>`) entra en este caso y sale en el momento, por el mismo canal que el
   reclamo (decisión 2).
8. **Mensajes que dependen de esto y cambian:** `TREE_ADVICE` (`claims.js:127-128`, «publicarla todavía no se
   puede»), `V.NOT_YET` y la línea `TREE` de `context`, y los prompts de `autobuild` que no cambian de texto pero
   cambian de efecto: el `claim` del clerk (`automatization/workflows/autobuild.js:1171-1176`) pasa a reclamar el hito
   entero cuando la tarea es de un equipo, y una negativa por «la tiene otra persona» cae en la parada de
   `autobuild.js:1185-1200`, que ya distingue la carrera perdida.
9. **El guard de límites deja escribir el hito reclamado** (sumado al construir, por la corrida real 1). El guard del
   570 abría sólo `people/<yo>/`, así que frenaba a la persona editando el archivo del hito que tenía reclamado, y eso
   es lo que Classify y el `refine` hacen sobre la tarea. Ahora `claimedMilestones` (`engine/hooks/input.js:386-395`)
   suma a las raíces escribibles el archivo de cada hito compartido cuyo `claims/<hito>.md` es mío según la vista
   (`V.backlog(...).mine`), con la misma comparación por `landing` que la carpeta propia, y `beyond`
   (`engine/hooks/boundary.js:59`) lo exime por igualdad exacta de ruta. Abre ese archivo y nada más: `claims/` de la
   raíz sigue cerrado, así que el agente no puede fabricarse el reclamo. No reusa `publishable` del 598, que contesta
   otra pregunta: da `own` también a un hito de mi prefijo sin reclamar, al inbox y a las acciones humanas.

**Sin la clave `tasks`, la salida de cada comando es la de hoy**: `claim`, `release`, `runners`, `context` y `check`
lado a lado contra el motor de `56245dc6`, incluido que `ops claim a b` siga ignorando `b` (cambiarlo ahí es otra
decisión).

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `others` no suma los hitos reclamados por otro | «un hito reclamado por beto: ana no recibe `cobrar` de `context` y `claim cobrar` dice que lo tiene beto» |
| `claim <tarea>` de un hito libre no escribe `claims/<hito>.md` | «tomar una tarea de un hito libre reclama el hito y reserva la tarea» |
| el umbral pasa de `> 3` a `>= 3` | «con 3 hitos no avisa, con 4 sí» |
| `V.claims` deja de leer `people/<yo>/claims/` (la reserva vuelve a `wip/`) | «dos runners de una persona no reciben la misma tarea de un hito reclamado» (la aserción de §11, vista en rojo así) |
| los reclamos de hito entran en `state.claims` | aserción de ausencia: `runners` no lista un hito y `check` no avisa «la rama de la tarea no tiene commits» sobre él |
| la publicación se saltea con `CAUCE_DELEGATED=1` | «con `CAUCE_DELEGATED=1` el reclamo llega a la rama `tasks` del bare» |
| `ops claim h1 h2` reclama sólo `h1` | «varios hitos salen en un solo commit, con los dos archivos» |
| sin red, el reclamo queda escrito | «sin red, `claim` sale con 1 y no quedan `claims/<hito>.md` ni la reserva» |
| `ops release <hito>` no publica el borrado | «soltar un hito propio lo saca de la rama `tasks` del bare» |

La quita de `V.NOT_YET` lleva su aserción de ausencia: la cadena «esta versión todavía no lo hace» no sale de ningún
comando con un hito compartido, vista en rojo devolviendo el freno.

**Lo que no se mide sin un agente real:** que el clerk de `autobuild` reclame un hito de equipo y que una segunda corrida
no lo tome. Pide `claude -p '/autobuild'` en un banco instalado, unos USD 7 por corrida (lo que costaron las corridas reales
anteriores de `autobuild`), y dos corridas para la concurrencia. Se pregunta antes de correrla.

### Decisiones

1. **Decidido el 2026-11-27: sin red, si no sale, no queda.** `claim` deshace el reclamo y la reserva y sale con exit 1
   diciéndolo, y `autobuild` para con ese mensaje (`autobuild.js:1185-1200`). El plan dice que «el hito no se toma hasta
   publicar, y `ops claim` lo dice» (§8, «Sin red»), y no dice qué pasa con el archivo: si quedara escrito, la vista local
   lo leería como mío y ofrecería sus tareas, y se trabajaría un hito que nadie publicó. Es lo que el 598 llama `atomic`
   en `publishOwn`: «sale o no queda».
2. **Decidido el 2026-11-27: soltar un hito propio (`ops release <hito>`) entra acá y sale en el momento**, por el mismo
   canal que el reclamo, porque es lo que otro está esperando para tomarlo. La tabla de §7 deja soltarlo a su `owner`, y
   §13 no lo ponía en ningún punto: sin él, soltar era borrar a mano y correr `ops tasks sync --now`. El borrado de
   `claims/<hito>.md` es una fila propia de `publishable` en el 598.

Las que siguen las tomó quien construyó, el 2026-11-28, y fijan producto: la revisión independiente las juzgó opinables
y ninguna la frenó, y no las decidió la persona. Cada una se revierte sin tocar las demás.

3. **El id de un hito del árbol es el nombre de su archivo** (`V.idOf`, `engine/planning/view.js:219`): en uno
   compartido, `ana.cobros` por `teams/pagos/backlog/ana.cobros.md`, con el prefijo de quien lo creó (plan, §5). Es lo
   que nombra `claims/<hito>.md`, lo que recibe `ops claim` y lo que dicen los mensajes. `context --hito` sigue
   comparando con el slug del encabezado (`## Hito ana.cobros — …`); en los hitos del banco y de las pruebas los dos
   coinciden, y un hito cuyo encabezado diga otra cosa se nombra distinto en cada comando.
4. **`ops release <hito>` se niega con tareas reservadas sin cerrar** (`engine/cli/claims-tree.js:147-155`), con exit 1:
   soltarlo dejaría una reserva a mi nombre en un hito que ya no tengo, y otra persona podría reclamarlo y tomarla.
5. **`ops done` sobre una tarea de un hito compartido libre se niega** (`V.UNCLAIMED`, `engine/cli/done.js:75`), con
   exit 1: lo cierra quien lo reclamó, así que primero se toma. `ops worktree`, en cambio, deja preparar la tarea de un
   hito libre y niega sólo la de un hito ajeno (`engine/cli/worktree.js:59`).
6. **Los exit codes**, con la regla de siempre: 2 es un uso mal escrito, 1 una negativa.
   - `claim` con árbol: un nombre que no es hito ni tarea, hitos y tareas mezclados, o dos tareas, dan 2; el hito
     personal, el de otra persona, el de otra línea, la carrera perdida y la falta de red dan 1; lo que ya era mío da 0.
   - `release <hito>`: el personal da 1, como en `claim`; uno que no reclamó nadie da 2, como `release <tarea>` libre
     de hoy; el de otra persona, una tarea de un hito ajeno y la falta de red dan 1.
   - Sin árbol, `claim` sigue tomando sólo el primer argumento, como pide «Sin la clave `tasks`».
7. **Si el reclamo se pierde, en disco queda el de quien lo ganó**: `undo` lo devuelve a lo que dice `HEAD` después de
   integrar, o lo borra si no hay (`engine/cli/claims-tree.js:64-71`).

## Tradeoffs

- **Un hito de equipo lo trabaja una sola persona** (§14): es el costo decidido, no un efecto del arreglo.
- **Retroceso posible en lo personal**: el 568 dejó la reserva, la cola y el invariante andando para hitos personales;
  sumar `others` por hito y un segundo lector toca esas mismas funciones. Se comprueba con `tree-writes.test.js` entero
  en verde y con la salida de `claim`/`context`/`runners` sobre un hito personal antes y después, igual byte a byte salvo
  `TREE_ADVICE`.
- **Retroceso posible sin modo de tareas**: el lector nuevo y el cambio de `others` corren también sin la clave. Se
  comprueba con la comparación lado a lado de arriba.
- **Un reclamo de hito no envejece** hasta el punto 11 de la fase 1c: alguien de vacaciones bloquea su hito y nada lo
  avisa. Es el hueco que el plan ya nombra (§13, «sin ellos, alguien de vacaciones bloquea su hito»).
- **Más commits por persona**: cada `claim` de hito es uno (y cada `--here`, con el 602). El banco del plan (§2) midió 139 a 145 por
  día para sesenta personas con este modelo, así que no cambia la cuenta.

Lo que queda abierto después de construirlo, anotado por la revisión y las corridas:

- **Archivar el hito reclamado con `mv` sigue frenado.** El guard abre el archivo del hito por igualdad exacta de ruta,
  así que `cp` hacia él pasa y `mv` desde él frena, porque el destino no está abierto. Es la dirección segura y la
  revisión la dejó como opinable; archivar lo hace hoy un comando o la persona.
- **Dos runners de la misma persona en el mismo hito.** Comparten el reclamo y cada uno toma una tarea distinta (la
  reserva de `people/<yo>/claims/` es la que separa), y la ventana entre leer la vista y escribir con `wx` es local y
  chica. No se corrió con dos agentes: está en «Sin probar».
- **El cierre de una tarea de un hito reclamado no se publica solo.** `done` escribe `done/<slug>.md` y suelta la
  reserva en el árbol local, y eso sale con el próximo `ops tasks sync --now` o con lo que publique después: así quedó
  en la corrida real 3 hasta un `--now` a mano. Publicar lo que otra persona espera es del 593, y el disparo de fin de
  sesión, de la fase 1c.
- **El mensaje después de 3 vueltas de carrera.** `push()` trata `incorrect old value provided` y `cannot lock ref` como
  carrera y vuelve a integrar hasta `PUSH_ATTEMPTS = 3` (`engine/cli/tasks-publish.js:32`, `:293-296`). Si el remoto
  rechazara así por otra causa, tras tres vueltas el mensaje diría que otra máquina publicó antes tres veces seguidas, y
  taparía el rechazo real. `cannot lock ref` no se pudo provocar en local, así que esa rama es hipótesis.

## Contexto de descubrimiento

Redacción de los casos de la fase 1b del plan de equipos grandes, 2026-11-27, sobre `feat/large-teams`. El contraste
independiente de la tanda mostró que el banco no se podía rehacer —vivía en un script de la sesión, con `(depends:` y
sin `dividir` ni `multiplicar`—, y la receta de arriba es la corregida, corrida entera sobre el mismo motor. Los bancos
se borraron al terminar.

## Relacionados

- 566 (registro y `owner` como clave), 567 (vista compuesta), 568 (reserva de lo personal, que este caso extiende), 569,
  570 (guard de la carpeta propia) y 571.
- 598 (`publishOwn`, `atomic`, `reason: 'claim'`, y las filas de `claims/<hito>.md` en `publishable`), sobre el integrar
  del 590: la publicación del reclamo es suya.
- 602, partido de éste: `machine`, `--here` y qué identifica a una máquina.
- 593, `ops done` con quién espera: comparte el canal de publicación desde un subagente.
- 600, `ops done` cierra la épica desde el árbol; 601, el cierre de quien revisa, que necesita saber quién tiene el
  hito (el `owner` del reclamo de éste).
- Los puntos 4 (clave `tasks` y destino) y 5 (`check` sobre el árbol) de la fase 1b, en sus casos de esta tanda.

## Cierre

Se hizo el reclamo de hitos del árbol en un archivo nuevo y en lo que ya leía la cola:

- `engine/cli/claims-tree.js` (169 líneas): `classify` (`:26`), `writeClaims` con `wx` (`:41`), `undo` (`:64`),
  `publish` sobre `publishOwn` del 598 con `atomic` y `reason: 'claim'` (`:74`), `warnTooMany` (`:101`),
  `claimMilestones` (`:110`) y `releaseMilestone` (`:139`).
- `engine/planning/claims.js`: `readMilestones` (`:129`), `milestoneContent` (`:139`) y `validateMilestones` (`:145`).
- `engine/planning/view.js`: `backlog()` marca cada hito compartido con `held`, `mine`, `ownBase` y `treeDir` (`:142`),
  `milestoneClaims` (`:157`), `idOf`, `workable`, `heldByOther`, `HELD` y `UNCLAIMED` (`:219-226`); `claimsHome`,
  `doneHome` y `ownerOf` cubren el hito compartido. Se quitaron `NOT_YET` y `offerable`.
- `engine/planning/state.js:66-71` (`others`), `engine/cli/claims.js` (`claim` con varios nombres, `claimTask`,
  `occupied`, `TREE_ADVICE` y `release`), `engine/cli/done.js:73-78`, `engine/cli/worktree.js:59`,
  `engine/cli/planning.js` (`context`), `engine/planning/tree-check.js:142` (`root()`), `engine/hooks/input.js:386-395`
  y `engine/hooks/boundary.js:59` (el guard), `engine/cli/tasks-publish.js:293-296` (la carrera simultánea),
  `automatization/workflows/autobuild.js` (`taken` y `queue-unavailable`) y `engine/cli/ops.js` (`arg.slice(2)` y el
  uso).
- Pruebas: `test/cli/claims-tree.test.js` nuevo, con 16; ampliadas `tree-writes`, `view`, `tree-check`, `tree-boundary`
  y `autobuild-claim`; fixtures con `milestone` y `started` en `tree-check`, `secret-scan` y `tasks-publish`. Piso de
  `claims-tree.js` 97/79/97, que mide 100/82,22/100.

Contra el caso:

- **Resumen, no se puede reclamar un hito**: se hizo. `claims/<hito>.md` en la raíz del árbol, con `milestone`, `owner`
  y `started`, publicado en el momento (Fix, paso 1).
- **Resumen, una tarea de equipo o global se niega**: se hizo. Se toma, y tomarla reclama su hito (Fix, paso 2).
- **Resumen, sin aviso con más de 3 hitos**: se hizo (Fix, paso 4).
- **Resumen, `machine` y `--here`**: le tocan al 602, partido de éste. `milestoneContent` escribe `machine` sólo si se
  la pasan y `readMilestones` ya la lee, así que el 602 la suma sin migrar los reclamos que haya.
- **Resumen, la cola, el invariante y `check` sólo conocen reclamos de tarea**: se hizo (Fix, paso 6).
- **Prioridad, el punto 7 de la fase 1b**: se hizo del lado del reclamo. Un hito de equipo se reparte: ana lo reclama,
  beto lo ve tomado y se le niega (prueba real y corridas 2 y 4).
- **Partido (R17)**: se respetó. Nada de `machine` ni `--here` entró acá.
- **Reproducción, la receta**: se hizo distinto. Se corrigió, y la razón está en la sección: el 589 exige `owner` en lo
  compartido y el 598 juzga el `tree init` sin publicar como un commit que no es de nadie. Con la receta vieja y el
  motor nuevo, la reproducción se niega entera; lo verificó también la revisión.
- **Reproducción, `potenciar` ignorado**: con árbol, se hizo: `ops claim planning multiplicar potenciar` sale con 2 y
  «potenciar no está en BACKLOG». Sin árbol se decidió que no, como el caso pedía: `restar potenciar` sigue tomando
  `restar` (`notasks-tree.txt`, idéntico a `HEAD`).
- **Reproducción, lo que `check` ve de las reservas**: se decidió que no, en otro caso. El caso esperaba que lo cubriera
  el punto 5 de la fase 1b, y el 589, que lo construyó, decidió no validar `people/<p>/claims/` porque el dueño es la
  carpeta (su cierre, «Regla 2»). La reserva con `task: otra` sigue pasando `check` antes y después.
- **Causa raíz**: las cuatro líneas se cerraron con el Fix. Las citas son de `56245dc6`, el motor sobre el que se
  escribió el caso, y se dejan así; dónde quedó cada cosa está arriba.
- **Fix, paso 1, el reclamo y su lector**: se hizo. `V.milestoneClaims` lee `claims/` aparte de `V.claims`, y los
  reclamos de hito no entran en `state.claims` (mutación 5).
- **Fix, paso 2, `ops claim` con hitos o tareas**: se hizo, uno por uno.
  - Varios hitos libres en un commit: `claim ana.cobros ana.release` deja `claim ana.release (ana)` y
    `claim ana.cobros (ana)` en el bare (`repro-tree.txt`); en la prueba real, `claim ana.envios ana.release (ana)` es
    un solo commit.
  - Una tarea de un hito propio o reclamado se reserva en `people/<yo>/claims/` sin publicar: `restar` sale con
    `TREE_ADVICE`, y la reserva espera al próximo `sync`.
  - Una tarea de un hito libre reclama el hito, reserva y lo dice: `✓ cobrar tomada por ana` /
    `hito ana.cobros reclamado entero y publicado`. La reserva sale en el mismo commit, porque `publishOwn` lleva todo
    lo propio.
  - Lo que tiene otra persona se niega con exit 1, quién y desde cuándo: «cobrar es del hito ana.cobros (teams/pagos),
    que tiene ana desde 2026-11-28».
  - El hito personal se niega: «propio es un hito personal: no se reclama, porque la carpeta ya dice de quién es».
  - Varias tareas, o hitos y tareas mezclados: exit 2 (prueba «un hito personal no se reclama; …»).
  - `ownerOf` deja de devolver `''` para un hito compartido reclamado por mí: devuelve `held.owner` con `workable`.
- **Fix, paso 3**: le toca al 602.
- **Fix, paso 4, más de 3 hitos**: se hizo. Avisa por stderr y no frena (`MANY = 3`, `count > MANY`; mutación 3).
- **Fix, paso 5, `context` y `worktree`**: se hizo.
  - `context` ofrece las tareas de lo reclamado por mí y de lo libre, después de lo propio (`tree-writes.test.js`:
    cerrada `sumar`, sigue `cobrar`). La de un hito libre lleva `claimsMilestone` y la línea
    `CLAIM … : reclama el hito ana.cobros entero`.
  - Lo reclamado por otra persona sale como tomado con su dueño y su hito: `TAKEN  cobrar (ana, hito ana.cobros)`.
  - `worktree` prepara la tarea de un hito propio, reclamado o libre, y niega la de uno ajeno (decisión 5).
  - `V.NOT_YET` y la línea `TREE` desaparecieron, con su aserción de ausencia (mutaciones 10 y 11).
  - Lo que el caso no decía, y la corrida real 1 destapó: `base` y `doneFile` van con toda tarea del árbol, también
    antes de reclamar el hito, porque `file` es relativo a su carpeta. Sin eso Classify buscaba
    `ops/planning/backlog/ana.cobros.md` (mutación 18).
- **Fix, paso 6, las quitas de §11**: se hizo, cada una con su prueba.
  - `others` suma las tareas de los hitos de otra persona, con su dueño y `runner: ''` (mutaciones 1 y 23).
  - El invariante sigue leyendo sólo reservas de tarea, de ops y de `people/<yo>/claims/` (mutación 4).
  - El validador de tarea no recibe reclamos de hito, y los de hito tienen el suyo. **Cablearlo en `check` se hizo
    distinto**: el caso lo dejaba para el punto 5 (el 589) y la sesión lo cableó acá, porque un validador que nadie
    llama no cuida nada. `root()` valida cada `claims/<hito>.md` a nombre de su `owner`: error para el dueño, aviso para
    los demás, y sin `owner` error para todos (mutaciones 13 y 14). En la prueba real, `started: ayer` da
    `✗ claims/ana.cobros.md: started debe ser AAAA-MM-DD`, exit 1.
  - Los reclamos de hito no pasan por el aviso de 3 días por rama (mutación 5). El reclamo viejo de hito sigue siendo
    del punto 11 de la 1c, sin caso, y la guía del piloto lo dice: se sumó a la fase 5 del plan en este cambio
    (`docs/plans/large-teams.md:654-655`).
- **Fix, paso 7, publicar**: se hizo. `claim` y `release` llaman a `publishOwn` con `atomic` y `reason: 'claim'`, que el
  598 dejó con `lost`, `offline` y las filas de `claims/<hito>.md` en `publishable`: acá no se tocó nada de eso.
  - Con `CAUCE_DELEGATED=1` también publica (mutación 6), y el comentario del caso 471 en `claims.js` lo dice.
  - Sin red no queda nada, exit 1 (decisión 1, mutación 8; prueba real: «sin red, el reclamo de ana.release no salió …
    no quedó ni el reclamo ni la reserva de etiquetar», y en disco sólo los reclamos de antes).
  - `release <hito>` publica el borrado en el momento, y sin red sigue reclamado (decisión 2, mutación 9; prueba real:
    `✓ ana.release soltado y publicado`, y `claims/` del remoto sin él).
  - Lo que el caso no preveía: dos `claim` en el mismo instante. El remoto rechaza el segundo con
    `[remote rejected] (incorrect old value provided)`, que `push()` no reconocía como carrera, y el perdedor salía con
    ese texto en vez de `lost`. Lo halló la primera revisión, 4 de 4 con dos `claim` en paralelo; ahora vuelve a
    integrar y llega a `lost` con el nombre de quien ganó (mutación 15; la segunda revisión, 6 de 6).
- **Fix, paso 8, los mensajes**: se hizo.
  - `TREE_ADVICE` dice «sale con lo próximo que publiques (ops tasks sync --now lo adelanta)», y no sale si la reserva
    ya se publicó con el reclamo (mutación 12).
  - `V.NOT_YET` y la línea `TREE`, quitados (paso 5).
  - El `claim` del clerk reclamó el hito entero en las corridas 1 y 3: el mismo prompt, otro efecto.
  - Una negativa por «la tiene otra persona» **no cae en `claim-stuck`, se hizo distinto**: `claim-stuck` exige que
    `context` siga ofreciendo la tarea, y tras perder el reclamo `context` ya no la ofrece, así que la corrida 2 paró en
    Pick con `queue-unavailable`. Ese mensaje mandaba a `ops release`, y `release cobrar` contestaba «no está tomada por
    nadie»; ahora dice de qué hito es y quién lo tiene, y no manda a soltar lo ajeno (mutaciones 21, 22 y 24).
- **Fix, paso 9, el guard**: se hizo, sumado al construir por la corrida real 1 (mutaciones 19 y 20). La tercera
  revisión probó que la exención abre sólo ese archivo: frenan el symlink a la carpeta de otra persona, el directorio
  symlink, el archivo directo de otra carpeta con un `claims/` mío, nombres con `..`, `claims/`, `done/` de la raíz y
  otro hito. Que la vista decida sobre disco y `publishable` sobre `HEAD` falla hacia lo seguro: un reclamo mío sólo
  local deja editar el hito, pero `sync` deja esa edición fuera como ajena.
- **Sin la clave `tasks`**: se hizo distinto en el motor de comparación. El caso pedía `56245dc6`, y se comparó contra
  `git archive HEAD` (`eb7f659c`), que es lo que había antes de este cambio. `context` (texto y JSON), `claim` (con
  `restar potenciar`), `runners`, `release` y `check` dan 51 líneas idénticas (`notasks-head.txt` y `notasks-tree.txt`,
  01:21, después del último cambio al código).
- **Las pruebas de la tabla**, una por fila, todas en `test/cli/claims-tree.test.js` salvo donde se dice:
  - `others` sin los hitos de otro: «un hito reclamado por beto: …», y además «context ofrece la tarea de un hito
    compartido libre, …» en `view.test.js` (mutación 1).
  - `claim <tarea>` sin `claims/<hito>.md`: «tomar una tarea de un hito libre reclama el hito y reserva la tarea, en los
    dos modos» y otras siete que reclaman antes de seguir (mutación 2).
  - El umbral: «varios hitos salen en un solo commit, con los dos archivos; con 3 no avisa y con 4 sí» (mutación 3).
  - `V.claims` sin `people/<yo>/claims/`: «dos runners de una persona no reciben la misma tarea de un hito reclamado»
    (mutación 4).
  - Los reclamos de hito en `state.claims`: «un reclamo de hito no es una reserva: runners no lo lista y check no lo da
    por abandonado», la aserción de ausencia (mutación 5).
  - `CAUCE_DELEGATED=1`: «con `CAUCE_DELEGATED=1` el reclamo llega a la rama tasks del bare» (mutación 6).
  - `claim h1 h2` sólo `h1`: la de varios hitos (mutación 7).
  - Sin red: «sin red, claim sale con 1 y no quedan claims/<hito>.md ni la reserva» (mutación 8).
  - `release` sin publicar: «soltar un hito propio lo saca de la rama tasks del bare; sin red sigue reclamado»
    (mutación 9).
  - La ausencia de «esta versión todavía no lo hace»: `NOT_YET` en `claims-tree.test.js` y la de `tree-writes.test.js`,
    vistas en rojo devolviendo el freno (mutación 10, 10 pruebas en rojo).
- **Lo que no se mide sin un agente real**: se hizo, con cuatro corridas de `claude -p '/autobuild --max 1'` en un banco
  instalado, autorizadas por la persona (dos y después dos más). Costaron ≈ USD 12,19, contra los ≈ 14 que el caso
  estimaba para dos. Están en «Lo corrido».
- **Decisión 1**: se hizo (paso 7, mutación 8).
- **Decisión 2**: se hizo (paso 7, mutación 9).
- **Decisiones 3 a 7, del constructor**: se hicieron como dicen, y quedan escritas en «Decisiones» porque fijan
  producto. La persona puede revertir cualquiera.
- **Tradeoff, un hito de equipo lo trabaja una sola persona**: es el costo decidido, y así quedó: beto no toma nada de
  `ana.cobros`. Dos runners de la misma persona sí comparten el hito: en la prueba real, `context` le ofrece
  `reembolsar` a `r2` mientras `r1` tiene `cobrar`, y la muestra como tomada «desde otro runner».
- **Tradeoff, retroceso en lo personal**: comprobado. `tree-writes.test.js` entero en verde dentro de `npm run ci`, y
  `claim`/`context`/`runners`/`release`/`check` sobre un hito personal en modo de tareas, `HEAD` contra el árbol:
  cambian sólo `TREE_ADVICE` y las dos líneas `TREE` (`personal-head.txt` contra `personal-final.txt`, 01:27).
- **Tradeoff, retroceso sin modo de tareas**: comprobado, «Sin la clave `tasks`» arriba.
- **Tradeoff, un reclamo de hito no envejece**: se hizo lo que este caso podía, que es decirlo en la guía del piloto
  (paso 6). El hueco sigue hasta el punto 11 de la 1c.
- **Tradeoff, más commits por persona**: no se volvió a medir. Cada reclamo y cada soltar son un commit (los logs del
  bare), que es lo que el banco del plan supuso; los 139 a 145 por día de §2 son de ese banco, no de esta corrida.
- **Tradeoffs de lo que queda abierto**: anotados, sin arreglar, y ninguno impide entregar. Archivar con `mv` es la
  dirección segura; dos runners de la misma persona, el último texto con agente y el mensaje tras 3 vueltas están en
  «Sin probar»; el cierre que no se publica solo es del 593 y de la 1c.
- **Contexto de descubrimiento**: la receta que ese párrafo daba por corregida se volvió a corregir (Reproducción).
- **Relacionados**:
  - 598 y 590: se usó `publishOwn` tal cual, con un cambio en `push()` para la carrera simultánea.
  - 602: recibe `machine` sin migrar (Resumen).
  - 593 y 601 citan la receta vieja, sin el `owner` de los hitos compartidos ni el `push -u` del árbol inicial. Corren
    con la receta corregida de este caso cuando se construyan, y lo corrigen ahí: este cambio no los edita.
  - 600 ya está resuelto, con su copia propia de la receta (`600-recipe.sh`).
  - 566, 567, 568, 569, 570 y 571: la persona sale de la identidad que fijaron, y el guard del 570 se amplió (paso 9).
  - 589: el validador de hito se cableó en su `root()` (paso 6).

Lo corrido (scratchpad de la sesión, carpetas `592-base/`, `592-after/`, `592-mut/`, `592-mut-final/`, `592-real/` y
`592-autobuild/`):

- **La línea de base**, `592-base/repro-head-published.txt`, con el motor de `HEAD` `eb7f659c` sobre la receta
  corregida: está en la Reproducción. El freno, `potenciar` ignorado, ningún `claims/` y el bare sólo con `tree init`.
- **Después**, `592-after/repro-tree.txt`, sobre la misma receta:

```
$ ops claim planning cobrar
✓ cobrar tomada por ana
  hito ana.cobros reclamado entero y publicado en el árbol de tareas (229412b4): sus tareas son tuyas
  reservada en tu carpeta del árbol de tareas: la ven tus runners de esta máquina, y sale con lo próximo que
  publiques (ops tasks sync --now lo adelanta)
(exit 0)
$ ops claim planning ana.cobros ana.release
= ana.cobros ya era tuyo desde 2026-11-28
✓ hito ana.release reclamado entero y publicado en el árbol de tareas (e3c5d7a4): sus tareas son tuyas
(exit 0)
$ ops claim planning propio
propio es un hito personal: no se reclama, porque la carpeta ya dice de quién es. Sus tareas se toman directo, …
(exit 1)
$ ops claim planning multiplicar potenciar
potenciar no está en BACKLOG: sólo se toma trabajo ya promovido.
(exit 2)
--- remoto bare, rama tasks:
claim ana.release (ana)
claim ana.cobros (ana)
tree init
```

  La línea de la reserva en `cobrar` es la de una versión anterior: desde la corrección del paso 8 no sale cuando la
  reserva ya se publicó con el reclamo, que es lo que cuida la mutación 12.
- **La prueba real sin modelo**, `592-real/`: dos máquinas, sidecar y embebido, motor enlazado en `node_modules`, CLI
  por `tools/ops.js`, sin npm. Sidecar se repitió a las 01:21, y embebido y lo personal a las 01:27, después del último
  cambio al código (01:19:51). Embebido final (`embedded-final.txt`), recortado:

```
$ [ana r1] ops claim planning cobrar
✓ cobrar tomada por ana
  hito ana.cobros reclamado entero y publicado en el árbol de tareas (5a9dfa9b): sus tareas son tuyas
$ [beto b1] ops context planning --hito ana.cobros
TASK   (sin tarea disponible)
TAKEN  cobrar (ana, hito ana.cobros)
TAKEN  reembolsar (ana, hito ana.cobros)
$ [beto b1] ops claim planning cobrar
cobrar es del hito ana.cobros (teams/pagos), que tiene ana desde 2026-11-28: sus tareas las toma quien lo reclamó.
(exit 1)
$ [ana r2] ops claim planning ana.release ana.envios
✓ hitos ana.release, ana.envios reclamados enteros y publicados en el árbol de tareas (6dda10c9): sus tareas son tuyas
$ [ana r2] ops release planning ana.release
✓ ana.release soltado y publicado en el árbol de tareas (5a69a2b1): sus tareas quedan libres
$ [ana r1] ops runners planning
r1  cobrar  (ana, desde 2026-11-28; sin commits en su rama)
$ [ana r3] ops claim planning etiquetar
sin red, el reclamo de ana.release no salió (…): un hito no se toma hasta publicarlo, así que no quedó ni el
reclamo ni la reserva de etiquetar. Volvé a correrlo con red.
(exit 1)
--- rama tasks del remoto:
publish ana: 1 claim
claim ana.envios ana.release (ana)
claim ana.cobros (ana)
hitos
tasks: init
$ [beto b1] ops release planning cobrar
cobrar la tiene ana con el hito ana.cobros: la suelta ana.
(exit 1)
$ [ana] guard sobre teams/pagos/backlog/ana.cobros.md (reclamado por ana)
pasa
$ [ana] guard sobre global/backlog/ana.release.md (soltado)
frena: … está dentro del árbol de tareas y fuera de tu carpeta: …
```

  Contra la corrida de las 00:50 cambian sólo los hashes, las rutas del banco y las dos líneas `TAKEN`, que ahora
  nombran el hito. `context --json` da `base` `<árbol>/teams/pagos`, `file` `backlog/ana.cobros.md` y `doneFile`
  `<árbol>/done/cobrar.md`. `check` con un reclamo de `started: ayer` (`check-broken-claim.txt`) sale con 1.
- **El rojo, por vuelta**:
  - La v1 contra `HEAD` (`592-base/red-head.txt`): las 12 pruebas de entonces, 12 en rojo.
  - El cableado de `check` (`592-after/check-red.txt`): `status 0 !== 1`.
  - Las correcciones de la primera revisión (`592-after/review-red.txt`): la carrera simultánea, con «origin rechazó el
    push: [remote rejected] (incorrect old value provided)»; el mensaje de dos hitos; y el exit de `release` personal.
  - Lo que destaparon las corridas (`592-after/autobuild-red.txt`): `base` `undefined` con el hito libre (TypeError),
    el guard que frenaba a ana, `release cobrar` con «no está tomada por nadie» y `queue-unavailable` que mandaba a
    `ops release`.
  - El texto final (`592-after/text-red.txt`): el verbo en singular y `TAKEN` sin el hito.
- **Las mutaciones**, cada una en su copia de `ops copy`, en verde antes. Durante la construcción se corrieron en
  `592-mut/`, cada una sobre la versión del código de su vuelta, y m3, m7, m8 y m9 se repitieron tras las correcciones
  de la revisión. **Se repitieron las 25 sobre el código final** en `592-mut-final/` (de 01:28:19 a 01:39:50, después
  del último cambio al código, de las 01:19:51): base 79 de 79 en verde, y 25 de 25 en rojo. El archivo nombra la prueba
  que cae en cada una:

```
m1  others sin los hitos ajenos: 2 ROJAS        m14 error sin dueño para todos: 1 ROJA
m2  claim <tarea> sin claims/<hito>.md: 8 ROJAS  m15 sin la forma remote rejected: 1 ROJA
m3  > 3 pasa a >= 3: 1 ROJA                     m16 sin nombrar los otros hitos: 1 ROJA
m4  V.claims sin people/<yo>/claims/: 5 ROJAS    m17 release personal con 2: 1 ROJA
m5  reclamos de hito en state.claims: 1 ROJA    m18 base sólo con lo trabajable: 1 ROJA
m6  CAUCE_DELEGATED sin publicar: 1 ROJA        m19 el guard sin held: 1 ROJA
m7  claim h1 h2 sólo h1: 2 ROJAS                m20 held con cualquier dueño: 1 ROJA
m8  sin red el reclamo queda: 5 ROJAS           m21 sin la negativa de release: 1 ROJA
m9  release sin publicar: 1 ROJA                m22 el consejo siempre a release: 1 ROJA
m10 vuelve el freno: 10 ROJAS                   m23 taken sin milestone: 1 ROJA
m11 vuelve la línea TREE: 2 ROJAS               m24 el verbo siempre plural: 1 ROJA
m12 el consejo aunque la reserva salió: 1 ROJA  m25 TAKEN sin el hito: 1 ROJA
m13 check sin validar el hito: 1 ROJA
```

- **Las corridas reales de `autobuild`**, en `592-autobuild/`. Banco: motor congelado con `git stash create` y
  `git archive` (`44a8863c` para la 1 y la 2, `02b398d9` para la 3 y la 4), `ops bench sidecar` copiado a `/var/tmp`,
  `automation install . claude`, clave `tasks` commiteada y empujada a un bare, `people.json` con ana y beto en `pagos`,
  el hito `ana.cobros` con `owner: ana` y dos tareas lite, y `app` con `npm test`; una segunda máquina para beto. Una
  por vez, y los bancos se borraron.
  - **Corrida 1** (ana, USD 2,67): el clerk reclamó el hito entero, un solo commit `claim ana.cobros (ana)` con
    `claims/ana.cobros.md` y `people/ana/claims/cobrar.md`. Paró en Ready con `refine-not-applied`. El `refine` lo
    disparó el banco, con una aceptación ambigua, pero lo que frenó era del producto: Classify recibió
    `ops/planning/backlog/ana.cobros.md`, que no existe, y el guard frenó a ana editando su hito reclamado. Los dos se
    arreglaron (pasos 5 y 9).
  - **Corrida 2** (beto, vista vieja, USD 0,79): `context` ofreció `cobrar`, y `claim` salió con 1, «ana.cobros ya lo
    tenía ana al integrar: no quedó ni el reclamo ni la reserva de cobrar…». La relectura dio `hasTask: false` y la
    corrida paró en Pick con `queue-unavailable`. El bare no se movió. El consejo mandaba a `ops release`, y
    `release cobrar` decía «no está tomada por nadie»: arreglado (paso 8).
  - **Corrida 3** (ana, motor arreglado, USD 7,98): de Triage a Done. `context` con `base` y `doneFile` del árbol;
    `claim` reclamó y publicó el hito (`e100248 claim ana.cobros (ana)`); Classify y el `refine` escribieron en
    `ops-tasks/teams/pagos/backlog/ana.cobros.md` sin que el guard frenara; Review aprobó; Verify,
    `npm --prefix app test`, 2 de 2; QA mutó en una copia y la vio roja; commit
    `10936f7 feat(cobros): add cobrar charge function` en `work/cobros`; Done escribió `ops-tasks/done/cobrar.md` con
    `owner: ana` y soltó la reserva.
  - **Corrida 4** (beto, vista sincronizada, USD 0,75): antes, `ops tasks sync --now` en la máquina de ana publicó
    `61c813c publish ana: 1 done, 1 reservation, 1 milestone, 1 inbox entry`, y `ops tasks sync` en la de beto lo
    integró. `context` dio `TASK (sin tarea disponible)` / `TAKEN reembolsar (ana)`, y el JSON
    `taken: [{ slug: reembolsar, owner: ana, milestone: ana.cobros }]`. Sin fase Claim, y la parada: «la cola tiene 1
    tarea(s) y ninguna disponible para este runner. reembolsar son del hito ana.cobros, que tiene ana: lo suelta quien
    lo reclamó, no esta corrida.» (está en el `.jsonl` de la sesión del banco, en
    `$HOME/.claude/projects/-var-tmp-cauce-592-run-m2/`, no en `592-autobuild/run4.*`). El «son» y la línea `TAKEN`
    sin el hito se arreglaron después, sin repetir la corrida.
  - Total: ≈ USD 12,19.
- **`npm run ci`**: en el punto 13.

Lo que el enunciado no preveía:

- **La receta del caso ya no corría** (Reproducción): dos casos que llegaron después de escribirla cambiaron lo que el
  banco necesita, y nada lo avisaba hasta correrla.
- **Lo que destaparon las corridas reales**, que ninguna prueba con arnés había visto: `base` sin valor con el hito
  libre, así que Classify buscaba el hito en ops; el guard del 570 frenando a la persona en su propio hito reclamado;
  `queue-unavailable` mandando a soltar lo ajeno; y `release <tarea>` de un hito ajeno contestando «no está tomada».
  Además, sin arreglar y sin que impidan entregar:
  - el cierre de la corrida 3 quedó local hasta un `--now` a mano (Tradeoffs);
  - el texto libre de la sesión de la corrida 4 habló de un hito «cobros» y sugirió que ana lo suelte con
    `ops release`: no es el mensaje del motor, que nombra `ana.cobros` y no manda a soltar;
  - `check` avisa «cobrar está en su hito y en done/cobrar.md: cerrada, pendiente de archivar», el aviso del 589, por
    diseño;
  - la copia de QA (`/tmp/cauce-copy-app-*`) no se borró sola porque el `rm -rf` pedía aprobación;
  - el clerk agregó `; echo EXIT` al primer `claim`, el permiso lo frenó, y corrió un solo `claim`.
- **Soltar un hito sale como `publish ana: 1 claim`**, no como `claim …`: el mensaje del 598 nombra `claim` sólo cuando
  el archivo queda escrito (`engine/cli/tasks-publish.js:205-214`). Es su diseño, «dice qué publica»; se anota.
- **Tres pasadas de revisión independiente**, del mismo revisor reanudado:
  - **Primera** (v1 y el cableado), «aprobar con correcciones». La carrera simultánea sin `lost` (A1, 4 de 4; en
    `autobuild` el clerk relee y para en `claim-stuck`); la receta vieja (A2, verificado); la guía del piloto y la
    corrida de `autobuild`, por hacer (A3). Para R29, buscó `NOT_YET`, `offerable`, «todavía no lo hace», `^TREE` y
    `.shared` en `engine/`, `automatization/`, `template/`, `docs/plans` y `test/`, y quedan sólo las aserciones de
    ausencia nuevas; `autobuild` no lee `shared` ni `TREE`. Sus sondas: dos hitos con uno perdido, limpio; uno mío y uno
    perdido, nada pisado; una persona fuera del registro, no revienta. Opinables: el id por archivo contra el slug del
    encabezado en `--hito`, `release` con reservas, los exit codes, dos runners de la misma persona,
    `releaseMilestone` sin mirar `--line`, el comentario de `idOf` y el mensaje de dos hitos. Corrió 370 de 370 y 180
    de 180.
  - **Segunda**, «aprobar». La carrera, 6 de 6 con `lost` y el nombre. Un lock colgado en el remoto da
    `[remote rejected] (reference already exists)` y sale con 1 sin reintentar; un `pre-receive` que niega sale al
    primer intento; `cannot lock ref` no se pudo provocar en local. Nota: tras 3 vueltas el mensaje taparía el rechazo
    real (Tradeoffs). El `pre-receive` de la prueba mide lo que dice.
  - **Tercera** (el guard y `context`), «aprobar». Lo del paso 9; `cp` al hito pasa y `mv` desde él frena; el texto de
    `autobuild` cambió y no vence ningún eval, porque `verdicts.test.js` mide cargos y recorridos, no workflows.
    Opinable: archivar con `mv`.
  - Los dos detalles de texto finales —el verbo de `queue-unavailable` y `TAKEN` con el hito— no tuvieron revisión
    aparte (punto 11).

- Anotado por el contraste, sin arreglar: un reclamo de hito sin `owner` deja vacío al dueño en `state.js:69`, y
  `TAKEN` sale «(, hito X)» y `autobuild` escribe «que tiene : ». Sólo pasa con un reclamo que `check` ya da como error.

**Sin probar:** lo que sigue.

- `cannot lock ref` contra un remoto real, y el mensaje después de 3 vueltas de carrera.
- Red real y credenciales: todo el transporte corrió contra remotos bare locales.
- Dos runners de la misma persona con dos agentes a la vez; `claim-stuck`, que no tiene camino real; que beto tome el
  hito después de que ana lo suelte, con agente (sin agente, `release` lo saca del remoto).
- El último cambio de texto con un agente: el verbo y `TAKEN` con el hito se vieron en el arnés y en la prueba real
  sin modelo, no en una corrida de `autobuild`.
- Codex, Gemini y Antigravity: el prompt de `autobuild` es el mismo para todos, pero sólo se corrió Claude Code.
- `releaseMilestone` no mira `--line`: un hito de otra línea se suelta desde cualquiera. No se midió con una línea.

### Lista de cierre

1. hecho: la línea de base es `592-base/repro-head-published.txt` con `HEAD` `eb7f659c` sobre la receta corregida (el
   freno, `potenciar` ignorado, el bare sin reclamos), y `592-base/repro-head.txt` sobre la vieja. La v1 de las pruebas
   corrió contra `HEAD` y cayó entera, 12 de 12 (`592-base/red-head.txt`).
2. hecho: rama `feat/large-teams`, la que está en uso.
3. hecho: el rojo por vuelta —v1 contra `HEAD`, el cableado, las correcciones de la revisión, lo de las corridas y el
   texto final— está en «Lo corrido», y el verde es el punto 13.
4. hecho: las nueve mutaciones de la tabla del caso (1 a 9), la de la ausencia del freno (10) y quince propias del
   arreglo, 25 de 25 rojas sobre el código final, cada una en su copia de `ops copy`, con la base en verde, 79 de 79
   (`592-mut-final/summary.txt`, de 01:28:19 a 01:39:50, después del último cambio al código de 01:19:51). Ninguna
   sobrevivió, ni en esa pasada ni en las de cada vuelta (`592-mut/`).
5. hecho: lo que se quita o reemplaza.
   - `V.NOT_YET` y la línea `TREE`: aserciones de ausencia en `claims-tree.test.js` y `tree-writes.test.js`, rojas
     devolviendo el freno y la línea (mutaciones 10 y 11).
   - `offerable` y la clave `shared` de `context`: la aserción `json.shared === undefined`, y la búsqueda de la primera
     revisión no encontró quién los leyera.
   - `TREE_ADVICE` cambia de texto: antes y después lado a lado en `personal-head.txt` y `personal-final.txt`.
   - El consejo de `queue-unavailable` deja de mandar a `ops release` cuando lo tomado es de hitos ajenos: aserción de
     ausencia `doesNotMatch(/se suelta con/)`, roja con la mutación 22.
   - `claim` pasa de un argumento a varios con árbol, y sin árbol la salida es idéntica (51 líneas).
6. hecho: banco de dos máquinas con git y el CLI reales, sin dobles, en sidecar y embebido, repetido después del último
   cambio al código. Lo viejo se fue: con `HEAD`, el freno y ningún reclamo en el remoto; con el árbol, los reclamos y
   el soltado en el remoto.
7. hecho: lo que el caso pedía correr con agente se corrió, cuatro corridas de `autobuild` con Claude Code, autorizadas
   por la persona. Red real, otros runners y el último texto con agente están en «Sin probar».
8. hecho: lo que corrió y lo que no.
   - Corrieron: sidecar y embebido; con la clave y sin ella; lo personal en modo de tareas; dos personas y dos máquinas;
     sin red; la carrera simultánea y la del que publicó antes; dos hitos con uno perdido; `CAUCE_DELEGATED=1`; el
     guard; `check` con un reclamo roto; y cuatro sesiones de `autobuild`.
   - No corrieron: red real, `cannot lock ref`, tres vueltas de carrera, dos agentes de la misma persona, `claim-stuck`,
     otros runners y el último texto con agente.
   - La prueba real sin modelo se repitió sobre el código final: sidecar a las 01:21, embebido y lo personal a las
     01:27. Las corridas de `autobuild` son anteriores al último cambio, que es sólo de texto, y no se repitieron.
9. hecho: dos de cada cosa: dos personas y dos máquinas; dos modos; dos motores, `HEAD` y el árbol; dos hitos en un
   commit; dos runners de ana (`r1` con `cobrar`, y `r2`, a quien `context` le ofrece `reembolsar`); y dos `claim` en
   el mismo instante.
10. hecho: los dependientes.
    - De `V.NOT_YET`, `offerable` y `shared`: `claims.js`, `worktree.js`, `done.js` y `planning.js`, cambiados; las
      pruebas viejas de `tree-writes` y `view` pasaron al comportamiento nuevo; `autobuild` no los lee.
    - De `others` y la vista: `state.js`, `context`, el guard (`input.js`, `boundary.js`) y `autobuild` (`taken`).
    - De `ops claim` con un argumento: `ops.js` (`arg.slice(2)` y el uso) y el prompt del clerk, que no cambia de texto.
    - De `push()`: `--now` del 598 reconoce también la carrera simultánea; su suite sigue en verde.
    - De `check`: `root()` sigue dando «falta owner, la clave de quien lo tomó» con el mismo texto, y suma los errores
      de `milestone` y `started`, así que los fixtures de `tree-check`, `secret-scan` y `tasks-publish` los suman.
    - `coverage-baseline.json`, con el piso de `claims-tree.js`; el plan, con la línea de la guía; el CHANGELOG.
    - 593 y 601, con la receta vieja: lo corrigen cuando se construyan (Relacionados).
11. hecho: tres revisiones de un revisor que no construyó, reanudado en cada vuelta: la primera aprobó con
    correcciones, y la segunda y la tercera aprobaron. Después de la tercera cambiaron sólo dos textos —el verbo de
    `queue-unavailable` y `TAKEN` con el hito—, que no vio ninguna revisión: los cuidan las mutaciones 24 y 25 y la
    prueba real, y el contraste del cierre los lee. Lo que las revisiones dejaron opinable está en Decisiones y
    Tradeoffs.
12. hecho: la pasada se rehízo en este cierre, uno por uno, sobre los comentarios que agrega el diff, sin cambiar
    código. Ninguno es falso. Ciertos y en su lugar:
    - `claims-tree.js:3-6`, `:19`, `:25`, `:39-40`, `:62-63`, `:73`, `:109`, `:138` y `:147-148`.
    - `claims.js:26-27`, `:79`, `:97`, `:126-127`, `:143` y `:186`; `:146-147` y `:150-153` son los de antes, movidos
      con su código a `occupied`, y `:165` reemplaza al de `TREE_ADVICE` con lo que hoy hace.
    - `done.js:73` y `:76-77`; `planning.js:141`, `:160` y `:163`; `tasks-publish.js:293`; `input.js:386-388`;
      `claims.js:126-128` y `:144` del planning; `state.js:66`; `tree-check.js:140-141`; `view.js:156`, `:218` y
      `:232-233`; `autobuild.js:1141`.
    - En las pruebas: `claims-tree.test.js:3-5`, `:25`, `:250`, `:282` y `:300`; `tree-boundary.test.js:67`;
      `tree-check.test.js:336`; `tree-writes.test.js:4`, `:215` y `:227`; `autobuild-claim.test.js:222`.
    - Corregidos después de la pasada, sólo comentarios, porque decían menos o más de lo que el código hace:
      `view.js:141` nombra ahora a todos los lectores de `held` (la cola, `claim`, `done`, `release`, `worktree` y el
      guard); `engine/planning/claims.js:128-129` dice que lo que suma el 602 es escribir `machine` (`readMilestones` ya
      lo lee); `view.js:214-215` dice que el compartido se reclama entero y sólo quien lo tiene reclama o cierra sus
      tareas (`worktree` prepara también la de un hito libre, decisión 5); y `autobuild.js:113-114` dice que lo que no se
      suelta desde ahí es lo de un hito ajeno (lo de otro runner propio sigue mandando a `ops release`).
13. hecho: `npm run ci` repetido después de los cuatro comentarios del punto 12: rc=0, 2186 de 2186 y 168 archivos en
    su piso, de 01:46:03 a 01:47:49 −0500 (`592-ci-final.txt`), con los archivos nuevos stageados. Las del cierre antes
    de esos comentarios: la primera rc=1 (2185 de 2186, `language.test.js` por `refine` y `CAUCE_DELEGATED` fuera de
    comillas en el caso, corregido) y la segunda rc=0, 2186 de 2186 (01:43:06-01:44:51, `592-ci-cierre-2.txt`).
14. hecho: el cierre recorre el caso entero —Resumen, prioridad, la partición, la reproducción, la causa raíz, los nueve
    pasos del Fix, «Sin la clave», la tabla de pruebas, la ausencia, lo que pide un agente, las siete decisiones, los
    tradeoffs, el contexto y Relacionados—, cada ítem con su destino. Lo que mandaba a otra parte nombra la unidad: el
    602, el 593, el 601, el 589 y el punto 11 de la 1c, que ya está escrito en el plan.
15. hecho: nombra lo corrido con su salida, las cuatro corridas con su costo, lo que el enunciado no preveía con lo que
    halló cada revisión, lo anotado y la línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado, cambiado después del contraste del cierre y de aplicar sus correcciones; el caso está en la entrada del modo de tareas del CHANGELOG de 0.125.0.
    del CHANGELOG de 0.125.0.
