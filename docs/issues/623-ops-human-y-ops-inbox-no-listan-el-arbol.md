---
caso: 623
titulo: ops human, ops inbox y el inbox de context --json leen sólo el planning de ops, no los alcances del árbol
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 623 — `ops human` dice «no hay acciones humanas» con una acción abierta en el árbol, y `ops inbox` tampoco lo mira

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: el punto 3 de la fase 1a del plan
(`docs/plans/large-teams.md:597-602`) pide que `human` e `inbox` usen la vista compuesta. Se partió en el 568 (los
comandos sobre los hitos propios) y el 569 (los workflows que escriben inbox y acciones humanas), y estos dos listados
no quedaron en ninguno. No pierde nada, porque `context` sí muestra las acciones humanas del árbol (`HUMAN`). Pero es el
comando con que alguien busca qué tiene pendiente, y el 611 lo necesita para que quien recibe una `for:` la encuentre.

## Resumen

En modo de tareas, una acción humana o una entrada de inbox vive en `people/<yo>/`, `teams/<t>/` o `global/` del árbol
(§5 y §6). `ops human` y `ops inbox` leen sólo `planning/human/`, `HUMAN_ACTIONS.md` e `inbox/` de ops.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `ana`
escribe `teams/pagos/human/ana.permiso.md` y la publica con `--now`. `beto` integra.

## Síntoma

```
$ ana: ops human
= no hay acciones humanas registradas
(exit 0)
…
$ beto: ops human
= no hay acciones humanas registradas
(exit 0)
$ beto: ops context (HUMAN/urgent)
HUMAN  cobrar: Darle a ana acceso a la cuenta de pagos. Se desbloquea con el acceso.
(exit 0)
```

`context` la ve en la vista y `human` no.

Con el inbox pasa lo mismo, y alcanza a un tercer lector. Con una idea en `people/ana/inbox/ideas/` del árbol y otra,
`de-ops`, en ops:

```
$ ana: ops inbox
Deuda (0)
Ideas (1)
  - **de-ops** — Una idea en ops.
    inbox/ideas/de-ops.md
Propuestas (0)
Lecciones (0)
(exit 0)
$ ana: ops tree (INBOX)
…
INBOX  0 deuda · 2 ideas · 0 propuestas · 0 lecciones
context --json inbox: {"deuda":[],"ideas":["de-ops"],"propuestas":[],"lecciones":[]}
```

`ops tree` cuenta las dos, `ops inbox` lista una, y el `inbox` de `context --json` trae sólo `de-ops`. Ese campo lo
leen los recorridos que escriben en el INBOX para no repetir un nombre, así que un workflow puede crear en el árbol una
entrada con el nombre de otra que ya existe ahí.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/planning.js:413-414` (`inbox`): `P.inboxSections(planningRoot(dir))`.
- `engine/cli/planning.js:427-428` (`human`): `HA.read(planningRoot(dir))`.
- `engine/cli/planning.js:246` (`context --json`, campo `inbox`): `P.inboxHeads(root)`, del planning de ops.
- Los lectores de la vista existen y los usa `context`: `V.human` y `V.inbox` (`engine/planning/view.js:205-215`), que
  recorren `scopes(view)` (`:126-137`).

## Fix propuesto

- `human` lee `V.human(V.of(root))`, e `inbox` lee las secciones de cada alcance de `scopes(view)`. Cada fila dice de
  qué alcance salió: una columna «Alcance» en texto y `scope` en `--json`, sólo con árbol.
- La columna «Dónde» sigue siendo la ruta del archivo, ahora relativa a la raíz del árbol cuando es de ahí.
- El campo `inbox` de `context --json` junta los nombres de todos los alcances, para que la deduplicación de los
  workflows mire el árbol.
- Lo del 611 (`for:` y `urgent`) se suma a esta misma salida cuando llegue, y no es de este caso.

Sin la clave `tasks`, la salida de los dos comandos, en texto y en `--json`, es byte por byte la de hoy.

**Mutaciones declaradas (R29):** volver a leer sólo `planningRoot` pone roja «`ops human` lista la acción de
`teams/pagos/human/`», y su par en `inbox`. Dejar `P.inboxHeads(root)` en `context` pone roja «el `inbox` de context
--json trae la idea del árbol». Agregar la columna también sin árbol pone roja «sin la clave, la salida es la de antes», que
compara contra un fixture tomado con `HEAD`.

## Tradeoffs

- **`--json` gana un campo** sólo con árbol. Quien lo lea hoy, sin árbol, no ve diferencia.
- **Retroceso posible**: ninguno sin la clave, comprobado byte por byte. Con la clave, las acciones de ops siguen
  saliendo, ahora junto a las del árbol.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`, reproduciendo el 611: la `urgent` publicada no
aparecía en `ops human` de ninguna de las dos máquinas.

## Relacionados

- 568 y 569, entre los que esto quedó afuera.
- 611, la `urgent` que quien la recibe tiene que poder listar.
- 567, la vista compuesta.
