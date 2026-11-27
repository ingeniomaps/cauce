---
caso: 592
titulo: ops claim no reclama hitos de equipo ni globales del árbol de tareas
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 592 — `ops claim` no reclama hitos del árbol: las tareas de un equipo o de lo global no se pueden tomar

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es el punto 7 de la fase 1b del plan de equipos grandes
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

**La receta del banco**, que usan también el 593, el 600 y el 601. Se corre con `bash` desde la raíz del checkout de
Cauce, y arma en `/var/tmp/cauce-b592` una instancia con la clave `tasks` apuntando a un repositorio bare local, el árbol
montado con `git worktree add --orphan -b tasks`, un registro con `ana` y `beto` en el equipo `pagos`, y cuatro hitos:
`people/ana/backlog/propio.md` (`sumar`, `restar`, `dividir`, `multiplicar`), `teams/pagos/backlog/ana.cobros.md`
(`cobrar`, `reembolsar`), `global/backlog/ana.release.md` (`etiquetar`) y `people/beto/backlog/suyo.md`
(`facturar (depende: sumar)`). La dependencia se escribe `(depende:`, que es lo único que reconoce el parser
(`engine/planning/parser.js:236`): con `(depends:` beto recibe `TASK facturar` y no `WAIT`.

```bash
# Banco de los casos 592, 593, 600 y 601: instancia con la clave `tasks`, árbol de tareas montado como worktree huérfano
# y remoto bare local. Se corre desde la raíz del checkout de Cauce con bash.
set -euo pipefail
CAUCE=$PWD
B=/var/tmp/cauce-b592
case "$B" in /var/tmp/cauce-b592) ;; *) echo "ruta inesperada: $B"; exit 9;; esac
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
g -C "$T" add people teams global .gitignore
g -C "$T" commit -qm "tree init"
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

Con `CAUCE_OWNER=ana@example.com CAUCE_RUNNER=r1`, motor de `feat/large-teams` en `56245dc6`, repetido sobre esta
receta el 2026-11-27:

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
$ ops claim planning sumar
✓ sumar tomada por ana
  reservada en tu carpeta del árbol de tareas: la ven tus runners de esta máquina, y publicarla todavía no se puede
  export CAUCE_RUNNER=r1
  plan: planning/wip/r1.md                                                              (exit 0)
$ CAUCE_RUNNER=r5 ops claim planning multiplicar potenciar
✓ multiplicar tomada por ana                                                            (exit 0)
$ ls ../acme-ops-tasks/people/ana/claims/
multiplicar.md
sumar.md
```

El segundo argumento, `potenciar`, se ignora sin decirlo.

Y lo que `check` ve de esas reservas: `CAUCE_RUNNER=r2 ops claim planning restar`, y `people/ana/claims/restar.md`
editado a mano para declarar `task: otra` (`sed -i 's/^task: restar$/task: otra/'`):

```
$ ops check planning
✓ planning válido: 1 épica(s), 0 tarea(s) en cola, 0 terminada(s)
```

`check` no lee el árbol (eso es el punto 5 de la fase 1b), así que hoy ninguna reserva del árbol se valida.

Sin la clave `tasks` (misma instancia, la clave borrada y la tarea en `planning/BACKLOG.md`), la línea de base que el
arreglo tiene que conservar:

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
