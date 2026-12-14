---
caso: 730
titulo: pedido — el check de stop frena a una línea por lo que otra línea de la misma persona tiene a medias
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 730 — Pedido: el check de `stop` frena a una línea por lo que otra línea de la misma persona tiene a medias

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: no es un defecto, es un pedido. `check` hace lo que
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
  `line:` del hito.
- Lo de la línea de la sesión, y lo que no tiene dueño legible, sigue siendo error y frena.
- Lo de otra línea sale como un aviso por línea, nombrando el dueño, igual que el de otra persona.
- `check` corrido a mano, o en CI, sigue juzgando todo como error: el reparto es sólo para el `stop` de una sesión con
  línea conocida, que es donde el error ajeno no tiene quien lo arregle.

## Tradeoffs

- Un error de otra línea que **sí** está roto, no a medias, pasa a ser un aviso para las demás sesiones: lo sostiene
  que la sesión dueña lo sigue viendo como error, y que el CI no reparte.
- Si la sesión no declaró su línea, es la principal (`lines.js`, cabecera): para ella todo lo de una línea sería
  ajeno. Hay que decidir si la principal también reparte o sigue viendo todo como error.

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
