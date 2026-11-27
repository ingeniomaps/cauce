---
caso: 593
titulo: ops done no busca quién espera en el árbol ni publica lo que otra persona espera
estado: abierto
prioridad: alta
version-detectada: 0.125.0
---

# 593 — `ops done` no ve quién espera un cierre y no lo publica, ni siquiera desde la sesión principal

**🔴 abierto** · detectado en 0.125.0 · prioridad **alta**: es el punto 7 de la fase 1b del plan de equipos grandes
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
