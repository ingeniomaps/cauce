---
caso: 730
titulo: pedido — el check de stop frena a una línea por lo que otra línea de la misma persona tiene a medias
estado: resuelto
resuelto-en: 0.126.0
prioridad: media
version-detectada: 0.125.1
---

# 730 — Pedido: el check de `stop` frena a una línea por lo que otra línea de la misma persona tiene a medias

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: no es un defecto, es un pedido. `check` hace lo que
declara —juzga el planning entero—; lo que falta es que reparta por línea lo que ya reparte por persona. Hoy la
instancia que lo pide lo cubre con un guard propio de `stop` (ver «Qué hace hoy la instancia»).

## Resumen

Con una sola instancia y varias líneas de la misma persona trabajando a la vez (caso 394), `planning-drift` corre
`check` sobre todo el planning y frena el fin de turno de **cualquier** sesión por un error de **cualquier** línea. Un
estado a medio escribir de la línea A —una épica que todavía no se cerró, una tarea nueva sin su historia en la épica,
todo sin commitear y en curso— frena a la sesión de la línea B, y a la principal, que no tocaron nada de eso y no
pueden ni deben arreglarlo: hacerlo pisaría el trabajo en curso de la otra sesión.

El árbol de tareas ya resolvió esto **entre personas**: lo de otra persona sale como un aviso por dueño y no frena. El
pedido es lo mismo **entre líneas de una persona**.

## Qué hay hoy en Cauce

- `engine/hooks/run.js` → `hookGroups.stop` es `['planning-drift']`, que frena con cualquier error de `check`.
- `engine/planning/contracts.js` emite los errores de estructura sin mirar el dueño: `«<épica>: active sin historias
  pendientes; debe cerrar»` y `«BACKLOG <slug>: no existe en epic-<n>»` salen igual sea de la línea que corre `check`
  o de otra.
- `engine/planning/tree-check.js` (cabecera) ya reparte por dueño en el árbol de tareas: «lo de quien corre `check` va
  a errores y frena; lo de otra persona sale como un solo aviso por dueño», con la razón escrita: «un archivo roto de
  una persona frenaría las sesiones de todas». Es exactamente este problema, un nivel más arriba.
- `engine/planning/lines.js` ya sabe de qué línea es un hito (`line:` en el frontmatter de `backlog/<hito>.md`) y qué
  línea lleva la sesión (`sessionLine`); `engine/hooks/line-scope.js` ya usa ese dato para frenar escrituras fuera de
  la línea. El dato para repartir existe; `check` no lo usa.

## Reproducción

1. Una instancia con dos líneas declaradas en `ops.config.json` → `lines` (`a` y `b`), y una épica con
   `owner: <persona>/a` en estado `active` con una sola historia pendiente.
2. Desde la sesión de la línea `a`, cerrar esa historia (entra en `done/`) sin cerrar todavía la épica: es el paso
   intermedio normal de un cierre en dos commits.
3. En otra sesión, la de la línea `b` o la principal, terminar un turno cualquiera.
4. `planning-drift` frena el turno de esa sesión con `«roadmap/epic-<n>-…: active sin historias pendientes; debe
   cerrar»`, que es de la línea `a`.

## Síntoma

Lo que recibió la sesión principal, que en ese turno sólo había leído archivos:

```text
✗ roadmap/epic-<n>-….md: active sin historias pendientes; debe cerrar
✗ BACKLOG <slug>: no existe en epic-<n>

2 error(es), 99 advertencia(s)
```

Los dos eran del release abierto de otra línea, con su planning sin commitear en el mismo checkout.

## Causa raíz

No es un defecto: `contracts.js` no recibe ni la línea de la sesión ni la del dueño del hallazgo, y `planning-drift`
no distingue de quién es un error. El reparto existe sólo en `tree-check.js`, y por persona.

## Fix propuesto

Repartir los errores de `check` como ya hace `tree-check.js`, sumando la línea al dueño:

- El dueño de un hallazgo sale de lo que ya está escrito: `owner: <persona>/<línea>` de la épica o de la tarea, o
  `line:` del hito. **Corregido al revisarlo (2026-12-14):** en el formato de Cauce no hay `owner:` en la épica ni en
  la tarea; ese campo es una convención de la instancia que lo pidió. Lo que Cauce tiene escrito es el `line:` del
  hito y la sección `## Hitos` de la épica, con la que `promote` arma los hitos de cada línea.
- Lo de la línea de la sesión, y lo que no tiene dueño legible, sigue siendo error y frena.
- Lo de otra línea sale como un aviso por línea, nombrando el dueño, igual que el de otra persona.
- `check` corrido a mano, o en CI, sigue juzgando todo como error: el reparto es sólo para el `stop` de una sesión con
  línea conocida, que es donde el error ajeno no tiene quien lo arregle.

## Tradeoffs

- Un error de otra línea que **sí** está roto, no a medias, pasa a ser un aviso para las demás sesiones: lo sostiene
  que la sesión dueña lo sigue viendo como error, y que el CI no reparte.
- Si la sesión no declaró su línea, es la principal (`lines.js`, cabecera): para ella todo lo de una línea sería
  ajeno. Hay que decidir si la principal también reparte o sigue viendo todo como error. **Decidido por la persona el 2026-12-14: la
  principal también reparte**, y sin aviso al pasar (lo de otra línea no la frena; lo frena a la sesión de esa línea).

## Qué hace hoy la instancia

Un guard propio de `stop` que envuelve `planning-drift`, lee el dueño de cada error contra la línea de la sesión y
reclasifica como aviso lo de otra línea. Se retira cuando Cauce lo traiga.

## Contexto de descubrimiento

Pasó dos veces en una instancia con varias líneas de una persona: el día del upgrade a 0.125.1, a la sesión principal
que hacía el upgrade, y otra vez en una sesión principal que sólo leía, por el mismo release de otra línea en su paso
de cierre. Es el camino principal de trabajar en paralelo, no un borde: todo cierre que se hace en más de un commit
deja ese estado intermedio a la vista de las demás sesiones.

## Relacionados

- 394 — una línea no necesita carpeta de sesión propia: de ahí sale que haya un solo checkout de la instancia.
- 422 — la sesión de una línea escribe en el checkout de la principal: el mismo reparto, del lado de las escrituras.
- 347 — el checkpoint y las acciones humanas son un archivo por instancia y dos líneas chocan.
- 589 — el reparto por dueño de `tree-check.js`.
- 737 — en Codex, este guard corre en `SessionEnd`, donde su veredicto no llega a nadie.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **Repartir los errores de `check` como `tree-check.js`, sumando la línea al dueño**: se hizo, en
  `engine/planning/line-findings.js`. `check --by-line [--line <línea>]` reparte; `planning-drift` lo corre con la línea
  de la sesión (`lineOf` de `engine/hooks/line-scope.js`: `CAUCE_RUNNER` o lo anotado por la sesión), y sin línea es
  la principal.
- **El dueño, de lo que ya está escrito**: se hizo distinto. El caso suponía un `owner: <persona>/<línea>` en la épica
  y la tarea que Cauce no tiene; el dueño sale del `line:` del hito (para una tarea y para los errores de su archivo) y,
  para una épica, de su sección `## Hitos` y de los hitos de la cola que la citan. Un error se atribuye por su forma
  (`roadmap/<épica>:`, `BACKLOG <tarea>:`, `<tarea>: está en BACKLOG y DONE`, `backlog/<hito>.md`).
- **Lo de la línea de la sesión, y lo sin dueño, sigue frenando**: se hizo. También frena a todas lo que nombra una
  línea que no está declarada o está mal escrita (`line: A`): no tiene sesión que lo arregle. Lo agregó la revisión
  independiente, que encontró que eso no frenaba a nadie, incluido el error que avisa que la línea está mal escrita.
- **Lo de otra línea sale como un aviso por línea**: se hizo en la salida de `check --by-line`. En el fin de turno no
  se muestra: `planning-drift` no habla cuando deja pasar, y la persona decidió no abrir ese canal (abajo).
- **`check` a mano o en CI juzga todo**: se hizo; el reparto sólo corre con `--by-line`.
- **Tradeoffs**: el error de otra línea que de verdad está roto pasa a ser asunto de su sesión, que frena por él, y el
  CI no reparte. La decisión de la principal la tomó la persona: reparte. Al recomendarla le dije que la principal
  recibiría el aviso en cada turno; no era cierto —un guard de Cauce no habla al dejar pasar—, se lo dije antes de
  seguir y eligió seguir sin aviso, como el reparto entre personas del árbol de tareas.

Lo corrido:

- **Línea de base**, con el motor de `main` (`9095b003`), en un banco sidecar con las líneas `a` y `b`, una épica de la
  línea `a` con su historia cerrada y todavía `active`, y una tarea de su hito sin historia: las tres sesiones —la
  principal, la de `b` y la de `a`— frenaban con los dos errores.
- **Prueba real**, por los hooks instalados en un banco en `/var/tmp/cauce-run-730` con el motor final congelado: por
  cada sesión, el pedido `/autobuild <línea>` al shim de `UserPromptSubmit` —así `line-scope` anota la línea por su
  camino real— y después el `Stop` a `guard-planning-drift.sh`. La principal y la `b` salen con 0; la `a`, con 2 y sus
  dos errores. Con un hito `line: A` sumado, la principal sale con 2 por ese error y lo de la línea `a` le llega como
  aviso. Una primera corrida de esta prueba usó un motor congelado al que le faltaban los arreglos de la revisión; se
  repitió comprobando antes que el motor congelado era igual al árbol de trabajo.
- **Sin `--by-line`**, `check` y `check --json` sobre el mismo banco salen idénticos con el motor de `main` y el final.
- `test/planning/line-findings.test.js`: el reparto (principal, línea propia, otra línea, épica de varias líneas, épica
  sin `## Hitos`, tarea que no está en la cola), la línea sin declarar o mal escrita, la tarea repetida en dos líneas,
  `check` con y sin `--by-line` y con una línea de sesión que no existe, y `planning-drift` con tres sesiones y con la
  línea dicha por `CAUCE_RUNNER`. El contraste del cierre corrió las pruebas de CLI y de `planning-drift` sobre `main`
  con sólo el módulo nuevo agregado: salen en rojo (2 de 4), y en verde con el código final.
- Mutaciones en una copia, sobre el código final: 16, las 16 rojas. Una sobrevivía —una tarea que no está en la cola
  quedaba atribuida a la principal— y sumó su caso.

Lo que el enunciado no preveía:

- Que el `owner:` de la épica no existe en Cauce (arriba).
- Durante el trabajo, `engine/planning/line-findings.js` volvió solo, a las 20:53:21 del 2026-12-14, a la versión que
  estaba stageada, sin los arreglos de la revisión, mientras corría una puerta lanzada antes de esos arreglos. No se
  encontró qué lo hizo; se restauró desde la copia de mutaciones, se detuvo esa puerta y la corrida siguiente comprobó
  con la huella del archivo que no volvió a cambiar.

Le tocaba a otro y salió como caso propio: **el cierre de `autobuild`** corre `check` sin `--by-line`, así que en una
línea lo que otra tiene a medias lo pone en rojo y lanza un agente que repara estado derivado y puede tocar la épica
ajena. Es el mismo problema en otro consumidor, y como cambia lo que se le dicta a un agente se prueba con una corrida
real paga: caso 734. Lo encontró el contraste del cierre.

Queda anotado, sin peso para un caso propio:

- Una épica sin `## Hitos` cuyo hito ya se vació —`ops done` lo borra al cerrar su última tarea— no dice de qué línea
  es, y frena a todas. Con la sección, que es como `promote` reparte entre líneas, sí se atribuye.
- Las entradas de `done/` y los reclamos de `claims/` no dicen de qué línea son, así que lo suyo a medias sigue
  frenando a todas las sesiones.
- En modo de tareas, lo propio del árbol lo juzga `tree-check.js` por persona y no por línea: dos líneas de la misma
  persona en el árbol se siguen frenando entre sí por lo del árbol. Lo de `planning/` de ops sí se reparte.

**Sin probar:** nada de lo que el caso cambia. Codex se probó el 2026-12-15 (abajo).

Pruebas agregadas el 2026-12-14, a pedido de la persona, en sesiones reales sobre el banco `/var/tmp/cauce-run-734`
(dos líneas; la épica 001 de la `a` a medio cerrar), con el motor de esta rama instalado:

- **Claude Code**, `claude -p` con `--debug hooks` (USD 1,22 las cuatro): la principal y la `b` por `CAUCE_RUNNER`
  terminan con `Hooks: Stop [… guard-planning-drift.sh] finished with status 0`; la `a` por `CAUCE_RUNNER`, con status 2
  y después 0 —frena una vez por sesión—, y la `a` anotada por el pedido `/autobuild a` (con `Workflow` deshabilitado,
  para que no corra) igual, con `{"root":"/var/tmp/cauce-run-734/ops","line":"a"}` en su registro. Las dos de la `a`
  contestaron que los errores no eran de su sesión y no tocaron nada.
- **Gemini CLI 0.63.0**, `gemini -p`: la `a` frena en `AfterAgent` con los dos `✗`; la principal y la `b` pasan, y que el
  hook corrió en esas dos lo dice una envoltura de medición puesta en el banco, que anotó `exit=0` para cada sesión.
- **Antigravity 1.5.29**, `agy -p`: su `Stop` corre el motor en proceso desde `hook.js`. Con un registro agregado ahí
  en el banco, la principal y la `b` pasan sin avisos; la `a` dejó la marca de freno de su sesión y contestó dos
  veces, que es el freno seguido del segundo fin de turno.
- **Codex CLI 0.169.0**, el 2026-12-15, a pedido de la persona: `codex exec` en el mismo banco, con la confianza del
  proyecto y `--dangerously-bypass-hook-trust` sólo para la medición, y `~/.codex/config.toml` restaurado después y
  comparado con `cmp`. Codex corre el guard en `SessionEnd`, y una envoltura de medición en el banco anotó su salida: la
  principal y la `b` salen con 0, y la `a` con 2 y los dos `✗` de su épica. En Codex ese 2 no frena nada ni se ve:
  la sesión ya terminó, y ni `codex exec` ni su `--json` lo muestran. Eso no es de este caso: es el 737.

### Lista de cierre

1. hecho: la línea de base con el motor de `main`, guardada antes del primer cambio: las tres sesiones frenaban.
2. hecho: rama `fix/730-check-by-line`, cortada de `main`.
3. hecho: las pruebas de CLI y de `planning-drift` salen en rojo sobre `main` con sólo el módulo nuevo agregado (2 de
   4) y en verde con el código final; las unitarias se escribieron con el módulo y su rojo es el de las mutaciones.
4. hecho: 16 mutaciones en una copia corrida antes en verde, las 16 rojas; la que sobrevivió sumó su caso.
5. hecho: quita el freno de lo ajeno en el fin de turno; la aserción de ausencia es que la principal y la otra línea
   pasan, roja si `planning-drift` deja de pasar `--by-line`; y `check` sin `--by-line`, lado a lado con `main`, igual.
6. hecho: los hooks instalados en un banco real, sin dobles, con la línea anotada por el pedido real.
7. hecho: el guard no depende de un modelo; corrió por los shims instalados de Claude Code, con la entrada que manda
   ese runner, y después en sesiones reales de Gemini, Antigravity y Codex (las pruebas agregadas, arriba).
8. hecho: la prueba real y la comparación corrieron con el motor final, comprobado igual al árbol de trabajo; la
   primera corrida, con un motor que no lo era, se repitió. Corrieron la línea anotada por el pedido y la dicha por
   `CAUCE_RUNNER` (ésta en la prueba); los otros tres runners, con la dicha por `CAUCE_RUNNER`.
9. hecho: dos líneas y la principal, una épica de dos líneas y una tarea repetida en dos; los cuatro runners.
10. hecho: dependían `planning-drift` (corregido), la ayuda del CLI (corregida) y la guía de líneas
    (`template/planning/delivery/teamwork.md`, con un párrafo nuevo); `lines-join.js` corre `check` sin `--by-line` y
    juzga todo, como antes; el cierre de `autobuild` salió como caso 734; los demás que corren `check` —`onboard`,
    `flow`, las integraciones, el `Makefile` del molde y `ci.yml`— no son de una línea y juzgan todo, que es lo
    correcto. Faltó uno que sí corre en una línea: `ops done` (y `done --review`) corre `check` sin `--by-line` y sale
    con 1 por lo de otra línea; lo encontró el contraste de 734 el 2026-12-15 y es el caso 738.
11. hecho: dos pasadas de revisión independiente; la primera encontró la línea sin declarar, la tarea repetida y los
    errores de estructura de un hito, y la segunda, sin nada que impida entregar.
12. hecho: pasada de comentarios; la puerta encontró el encabezado de la prueba repitiendo el del módulo, y el contraste
    la misma razón en `validate.js` y `run.js`: los dos quedaron citando el caso en una línea.
13. hecho: `npm run ci` con los archivos nuevos stageados, 2851 de 2851, exit 0.
14. hecho: este cierre recorre el Fix propuesto, los Tradeoffs, lo que agregaron las revisiones y el consumidor que
    salió como caso 734.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.126.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.126.0.
