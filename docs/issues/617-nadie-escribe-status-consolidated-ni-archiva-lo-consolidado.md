---
caso: 617
titulo: nadie escribe status consolidated en el done del árbol ni archiva lo que ya está en ops
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 617 — Una entrada del árbol que ya llegó a ops sigue igual para siempre: ni `status: consolidated` ni `archive/`

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: es la segunda mitad del punto 10 de la fase 1c
(`docs/plans/large-teams.md:632-633`; §7, `:322-328`, pasos 3 y 4). No es alta porque la unión de `done/` ya lee los dos
lados (567), así que nada se lee mal mientras tanto. Lo que cuesta es que `done/` del árbol crece sin fin. Además, el
619 (`ops offboard`) y `ops tasks leave` de la fase 4 necesitan saber qué ya se consolidó.

## Resumen

§7: «cada dueño escribe `status: consolidated` en sus entradas del árbol cuando su sync ve la entrada en el `done/` de
ops, sin excepción a la tabla», y «las archiva después». Hoy, después de mergear en ops una entrada del árbol, el sync
de su dueño trae el `main` de ops, dice que el local está atrás, y no marca ni archiva nada.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

1. `ana` cierra `sumar` en su hito personal y la publica con `--now`.
2. La máquina 2 copia la entrada a `planning/done/sumar.md` de ops y la empuja a `main`, como un PR de consolidación
   mergeado.
3. `ana`, en la máquina 1, corre `ops tasks sync`.

## Síntoma

```
$ ana: ops tasks sync (después del merge en ops)
✓ el árbol de tareas ya estaba al día
  ! el main local de ops está 1 commit(s) atrás de origin/main: traelos cuando puedas (sync no toca tu checkout)
(exit 0)
done/sumar.md del árbol tiene status: consolidated: false
archive/ en el árbol: false
el main local de ops tiene planning/done/sumar.md: false
origin/main de ops (traído por sync) la tiene: true
```

El sync ya tiene en `refs/remotes/origin/main` lo que necesita para decidir, y no lo usa.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/tasks-sync.js:326-330`: `integrate` hace `fetch` del `main` de ops sólo para contar cuánto está atrás el
  local (`behind`). No mira qué trae.
- No hay código que escriba `status: consolidated`. `grep -rn consolidated engine` da `tree-check.js` (el mapa
  `consolidated` del 604, que es otra cosa) y el ciclo de aprendizaje de los cargos.
- `engine/planning/parser.js:258`: `DONE_FIELDS` no tiene `status`. Un campo así se lee como parte del anterior.
- `publishable` ya permite las dos escrituras que hacen falta, así que no hay que tocar la tabla:
  - editar la entrada propia ya publicada es `own` (`engine/planning/publishable.js:48-53`);
  - moverla a `archive/<fecha>/` vale lo que valdría la ruta original (`:103-106`, `:147-151`).

## Fix propuesto

1. **`status` entra a `DONE_FIELDS`** (`engine/planning/parser.js:258`). Sin eso, el fix no anda: un campo que no
   está en esa lista no corta al anterior. Escrito después de `owner:`, el parser lee `{"owner":"ana status:
   consolidated"}`. La entrada marcada deja de ser `own` (`publishable.js:52`) y no se publica, y la regla de reusado
   del 604 pierde a su dueño. Es la misma trampa que el 598 resolvió con `reviewer`.
2. **Después de integrar**, para cada entrada `done/<slug>.md` del árbol con `owner` propio y sin `status`, si
   `refs/remotes/origin/<main>:planning/done/<slug>.md` existe **y su `owner` es el propio**, `sync` hace dos cosas. Que
   exista no alcanza: un slug que ops ya tenía de otra persona marcaría una entrada que no es ésa. El `owner` lo deja
   escrito el 616.
   - escribe `  status: consolidated` como campo de la entrada, indentado como los demás (`done-entry`);
   - la mueve a `archive/<hoy>/done/<slug>.md`.

   Lo hace con el mecanismo de `tasks-disk` de apartar y escribir con `wx`, que ya cuida a otra sesión que escriba la
   misma ruta (590).
3. **Se lee el `origin/<main>` traído**, no el checkout. `sync` no toca el checkout de la persona (§8, `:477-479`), y el
   local puede estar atrás días. «Cuando su sync ve la entrada» es lo que el sync trajo.
4. **Sale con la publicación siguiente**: el cierre del día del 610, u otra antes. Marcar no es algo que otro espere.
5. **Lo de otras personas no se toca**: cada dueño marca lo suyo, sin excepción a la tabla (§7, `:326`). Una entrada
   cerrada por quien revisa tiene `owner` de quien tiene el hito (601), y la marca ese dueño.
6. **`check`** acepta `status: consolidated` en una entrada del árbol. Avisa si una entrada lo dice y ops no la tiene,
   que puede pasar si un PR se revirtió, y nombra el slug.

Sin la clave `tasks`, `integrate` no corre y nada cambia.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `status` fuera de `DONE_FIELDS` | «la entrada marcada conserva `owner: ana` y sale como propia» |
| marca con una entrada de ops de otro `owner` | «con `planning/done/sumar.md` de beto en ops, la de ana queda sin marcar» |
| marca sin que ops tenga la entrada | «una entrada que ops no tiene queda sin marcar y en `done/`» |
| marca la entrada de otra persona | «la entrada con `owner: beto` queda igual en la máquina de ana» |
| lee el checkout en vez de `origin/<main>` | la reproducción de arriba: con el local atrás, la entrada se marca igual |
| archiva sin marcar | «el archivo en `archive/<fecha>/done/` dice `status: consolidated`» |
| deja la copia en `done/` además de la de `archive/` | «después del sync, `done/sumar.md` no existe y `archive/<fecha>/done/sumar.md` sí» (ausencia, R29) |
| la tarea deja de contar como hecha | «después de archivar, `context` no ofrece `sumar` y `check` no la da por reusada» |

## Decisiones

Se decidió acá, porque no cambia el producto: **marcar y archivar van en el mismo paso.** §7 dice «las archiva
después», sin plazo, y la unión lee `archive/` igual que `done/` (567). Dejarlas un tiempo en `done/` con la marca no
cuida nada que la marca no cuide ya, y obligaría a una segunda pasada con su propio disparo. El archivo archivado lleva
la marca, así que el estado sigue escrito en el contenido (R28).

## Tradeoffs

- **`sync` escribe más en el árbol**: además de lo que llega, una edición y un movimiento propios. Es la misma clase de
  escritura del paso 5 del 590 (R26: no es una puerta), y queda sin publicar hasta el próximo publish.
- **Una entrada que ops revierte** queda archivada y marcada. La unión la sigue contando como hecha, que es lo que el
  plan quiere (§7, `:314-317`), y `check` lo avisa (paso 5).
- **Retroceso posible**: `V.doneSources` y `dependents.js` leen `archive/`. Se comprueba con la cola y `WAIT` lado a lado
  antes y después de archivar (`done-waits.test.js` y `tree-writes.test.js` en verde).

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 616, que lleva la entrada a ops; sin él no hay nada que marcar.
- 610, la publicación que lleva la marca.
- 567, la unión de `done/` que lee `archive/`.
- 619, `ops offboard`, que necesita saber qué de una persona ya está consolidado.
