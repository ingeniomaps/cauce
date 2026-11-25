---
caso: 569
titulo: autobuild y flow escriben la tarea, el inbox y las acciones humanas sólo contra el planning de ops
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.124.0
---

# 569 — `autobuild` y `flow` le dictan al agente rutas de ops para lo que vive en el árbol

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **alta**: es la parte de los workflows del punto 3 de la fase 1a del
plan de equipos grandes (`docs/plans/large-teams.md`, sección 5). Subió de media al medirlo: desde el 568, `autobuild`
puede tomar una tarea de un hito propio y escribiría el archivo de su hito contra ops.

## Resumen

Los workflows arman las rutas al cargar, con el `planning/` de ops: el archivo de la tarea que se clasifica o se parte
(`queueFile`, `automatization/workflows/autobuild.js:41`), la entrada de `done/` que se nombra al cerrar (`doneFile`),
las acciones humanas (`humanWhere(P)`, `automatization/shared/human.js:4`, en `autobuild.js:44-45` y `flow.js:40`) y el
inbox (`inboxWhere(P, …)`, `automatization/shared/inbox.js:19`). En modo de tareas, la tarea de un hito propio vive en
`people/<yo>/backlog/`, su entrada de `done/` en la raíz del árbol, y lo que la persona anota en `people/<yo>/`.

## Medición

- `autobuild`: 16 usos de `HUMAN`, 3 de `inboxWhere(P`, `queueFile()` en 6 escrituras de la cola y `doneFile` en el
  cierre. El preámbulo `BASE`, que nombra `HUMAN`, se arma una vez al cargar.
- `flow`: 5 usos de `HUMAN`, 4 de `humanForm(P)`, 3 de `inboxWhere(P`.
- `onboard`: 4 de `HUMAN` y 1 de `inboxWhere(P`. **Queda afuera**: arma la instancia antes de que haya árbol, y lo que
  anota —credenciales, cuentas, decisiones de la empresa— es de la instancia y no de una persona.
- Un workflow no lee archivos: lo que sabe del motor le llega por un agente que corre `ops context --json` y copia sus
  campos en un esquema. Un campo que el esquema no declara no llega.

## Reproducción

Con la instancia del 568 y una tarea `limpiar` en `people/ana/backlog/propio.md`, el motor de HEAD (`2ca9f7ea`):

```
$ CAUCE_OWNER=ana@example.com ops context planning --json   # task y writeTo
{"task":{"slug":"limpiar","file":"backlog/propio.md"}}
```

`task.file` es relativo a una carpeta que no nombra, no dice dónde va su cierre ni dónde anota la persona, y
`autobuild` arma `${P}/backlog/propio.md`, que no existe en ops.

## Causa raíz

`automatization/workflows/autobuild.js:41` y `:44-45`, `automatization/workflows/flow.js:40`: rutas fijas contra `P`;
`engine/cli/planning.js` (`context`) no emite dónde escribir.

## Fix propuesto

- `ops context --json`, sólo en modo de tareas, suma `task.base` y `task.doneFile` para la tarea de un hito propio, y
  `writeTo`, la carpeta de la persona. Sin la clave el JSON no cambia.
- `autobuild` los declara en su esquema y los usa: la cola contra `base`, el cierre contra `doneFile`, el inbox y las
  acciones humanas contra `writeTo`, con el preámbulo rehecho en cada lectura de `context`; el texto del cierre dice
  que en el árbol la tarea queda en su hito.
- `flow` copia `writeTo` del mismo `context` que ya lee, y lo usa para acciones humanas e inbox.
- Que el agente pueda escribir ahí es el caso 570.
- La prueba con agentes: un `autobuild` real en un banco con la clave sobre una tarea propia.

## Tradeoffs

- Cambia lo que se le dicta a un agente en dos workflows: se prueba con una corrida real, y cuesta.
- Las protecciones que nombran rutas de ops («no toques done/ ni la cola») no nombran el hito propio del árbol: el
  guard no frena editarlo, porque está en la carpeta de la persona.

## Contexto de descubrimiento

Al acotar el 568, 2026-11-24: los comandos del CLI se prueban sin modelo; esto no.

## Relacionados

- 568, los comandos del CLI sobre el mismo árbol.
- 570, el guard que deja escribir en la carpeta de la persona.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **`context --json` dice dónde escribir**: se hizo. Sólo en modo de tareas: `task.base` y `task.doneFile` para la
  tarea de un hito propio, y `writeTo`, la carpeta de la persona; sin el árbol montado o con una entrada del registro
  que no sirve para armar rutas, no hay `writeTo` (lo encontró la revisión, ver el 570).
- **`autobuild` lo usa**: se hizo. La cola contra `base`, el cierre contra `doneFile`, el inbox y las acciones humanas
  contra `writeTo`, con `HUMAN`, `HUMAN_FORM` y `BASE` rehechos en cada lectura de `context`; los tres campos están en
  su esquema, y el texto del cierre dice que en el árbol la tarea queda en su hito.
- **`flow` lo usa**: se hizo, con `writeTo` en el esquema del contrato.
- **`onboard`**: se decidió que no, con la razón de la medición: arma la instancia antes de que haya árbol, y lo que
  anota es de la instancia.
- **La prueba con agentes**: se hizo (abajo).
- **Tradeoffs**: las protecciones que nombran rutas de ops siguen sin nombrar el hito propio; queda anotado abajo.

Lo corrido:

- **La corrida real**, `claude -p "/autobuild"` en un banco instalado en `/var/tmp/cauce-run-569` (fuera de `/tmp`, para
  que el guard mida), con la clave `tasks`, el registro, `CAUCE_OWNER=ana@example.com` y una tarea sin carril en
  `people/ana/backlog/sumas.md`, con el motor congelado. USD 7,51. `autobuild` clasificó la tarea escribiendo
  `[lite]` y su elenco en el hito del árbol; anotó dos propuestas en `ops-tasks/people/ana/inbox/propuestas/`; el commit
  del producto salió en `feat/sumar`; `ops done` escribió `ops-tasks/done/sumar.md` con `owner: ana` y soltó la
  reserva del árbol. En `ops/planning` no quedó nada nuevo (sólo el manifiesto de la instalación). De los 23 agentes,
  13 recibieron `registrá los bloqueos externos en …/ops-tasks/people/ana/human/` y ninguno la ruta de ops; el de
  Classify, `Clasificá en …/ops-tasks/people/ana/backlog/sumas.md`, y el de Review, `Registrá en
  …/ops-tasks/people/ana/inbox/propuestas/`.
- **Lo que la corrida encontró**: terminó en `queue-unavailable` al buscar la siguiente tarea, porque `queued` contaba
  la tarea cerrada que queda en su hito (por diseño desde el 568). `context` cuenta ahora sólo lo pendiente de los
  hitos del árbol; con el motor nuevo, sobre el estado real que dejó la corrida, `queued` da 0.
- **Después de la corrida** cambió sólo el motor (`queued`, la vista con el árbol sin montar y la entrada insegura):
  el `autobuild` renderizado del repo es idéntico byte a byte al que corrió, y `flow` y los compartidos también. Lo del motor se volvió a correr sobre el mismo banco, sin modelo: `context` → `claim` → `done` → `context`
  sobre una tarea nueva, y el guard por el shim instalado.
- `test/workflows/autobuild-tree.test.js` y la prueba nueva de `flow.test.js`, con el arnés, que ahora guarda el
  esquema de cada llamada; `test/hooks/tree-boundary.test.js` para los campos de `context`, con dos personas.
- **`flow` real** (decidido por la persona el 2026-11-24): `claude -p "/flow banco-569: quiero una página para
  exportar las ventas a CSV"` en el mismo banco, con un recorrido propio de una etapa cuyo gate pide cliente y fecha
  comprometida. USD 2,90. El gate no se cumplió y la acción humana quedó en
  `ops-tasks/people/ana/human/encuadre-exportar-ventas-csv.md`, con su frontmatter de tres campos; en
  `ops/planning/human/` no quedó nada, y `context` la lee como pendiente. La ruta de `ana` va en los prompts de los
  dos agentes que podían registrar una acción (el informe parcial y el de acciones humanas), y la de ops en ninguno;
  el que pidió la fila dijo `Registrá en …/ops-tasks/people/ana/human/ una fila`. Los
  informes del recorrido fueron a `ops/planning/reports/`, que es lo durable que el plan deja en ops.
- Mutaciones en una copia, sobre el código final: 14, las 14 rojas (dónde lee cada ruta de `autobuild` y `flow`, los
  campos de los dos esquemas, el texto del cierre, los tres campos de `context`, `origin` en la cola y `queued`). Sobrevivieron primero los campos del esquema —el arnés no aplica
  esquemas—, y se les sumó su caso.

Lo que el enunciado no preveía: que `autobuild` iba a escribir la cola del árbol contra ops (por eso subió de
prioridad), que el guard frenaba todo el árbol (el 570), y el `queued` que encontró la corrida real.

Queda anotado, sin peso para un caso propio: el aviso a Build («no toques `done/` ni la cola») nombra las rutas de
ops, y la partición reescribe dependencias sólo en la cola de ops (`autobuild.js`, Decompose); los dos importan cuando
la tarea es del árbol y se resuelven con el reclamo de hito de la fase 1b, que es cuando el árbol tiene más de una cola
por persona. Y el checkpoint entre hitos sigue en `planning/checkpoints/` de ops.

**Sin probar:** nada.

### Lista de cierre

1. hecho: la reproducción con el motor de HEAD, pegada en «Reproducción», y el guard frenando el árbol (570).
2. hecho: rama `feat/large-teams`.
3. hecho: de otra forma que la pedida, sin rojo previo, porque las pruebas se escribieron con el código; el rojo que
   muestra que miran lo que nombran es el de las mutaciones.
4. hecho: 14 mutaciones en una copia sobre el código final, las 14 rojas; las de los esquemas sobrevivían y sumaron su
   caso.
5. hecho: sin la clave, el JSON de `context` no cambia (afirmado en `tree-boundary.test.js`) y los prompts tampoco (las
   390 pruebas de workflows y recorridos siguen verdes, y `autobuild-tree.test.js` afirma el camino sin árbol).
6. hecho: la corrida real y el motor final re-ejercido sobre el mismo banco, sin dobles.
7. hecho: el modelo corrió con `autobuild` (USD 7,51) y con `flow` (USD 2,90).
8. hecho: la corrida real fue anterior a los últimos cambios del motor; el workflow que corrió es idéntico byte a byte
   al final, y lo del motor se repitió sobre el banco real con el motor final.
9. hecho: dos personas con su `writeTo` cada una, y dos workflows (`autobuild`, `flow`), con y sin árbol.
10. hecho: dependían `readContext` y todas sus lecturas (diez), las consultas que no pasan por él (sólo leen estado),
    `queued` en `autobuild` (`queue-unavailable` y la partición), y el arnés de pruebas.
11. hecho: dos pasadas de revisión independiente; la segunda, sin nada que impida entregar. Su sugerencia de acotar el
    apagado del árbol se tomó con su prueba.
12. hecho: pasada de comentarios; la puerta encontró la misma razón escrita en seis lugares y quedó en uno.
13. hecho: `npm run ci` con los archivos nuevos stageados, 2023 de 2023, exit 0.
14. hecho: este cierre recorre el Fix propuesto, la medición, los Tradeoffs y lo que agregaron la corrida y las
    revisiones.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.125.0.
