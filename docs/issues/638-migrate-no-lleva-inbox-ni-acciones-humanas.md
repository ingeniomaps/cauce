---
caso: 638
titulo: ops tasks migrate no lleva el inbox ni las acciones humanas de ops
estado: resuelto
resuelto-en: 0.125.0
prioridad: media
version-detectada: 0.125.0
---

# 638 — `ops tasks migrate` no lleva el inbox ni las acciones humanas de ops

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **media**: después de migrar los hitos (caso 637), las entradas de
inbox y las acciones humanas de ops siguen donde estaban. Se leen igual, pero nadie del árbol las ve en su alcance.

## Resumen

El 637 se partió por R17: llevar los hitos al árbol y llevar el inbox y las acciones humanas se entregan por separado,
y juntos pasaban las cinco condiciones. Esta es la segunda mitad. La decisión de Manuel del 2026-12-03 sobre el 637
(«`ops tasks migrate` + aviso») ya incluía estas dos cosas, así que no hace falta decidir de nuevo si se migran. Lo que
queda por decidir es la forma.

Hoy ops tiene dos formas de cada cosa:
- **Inbox:** `INBOX.md`, con viñetas por sección, y `inbox/<sección>/<nombre>.md`, con una entrada por archivo
  (`template/planning/inbox/README.md`).
- **Acciones humanas:** `HUMAN_ACTIONS.md` y `human/<nombre>.md`, con frontmatter `task` y `status`
  (`template/planning/human/README.md`).

En el árbol, cada alcance tiene `inbox/<sección>/` y `human/`, y en los compartidos el archivo lleva el prefijo de
quien lo crea (`engine/planning/publishable.js:83-88`, `shared`). Además, una acción humana del árbol dice para quién
es (`for:`), y ops no lo tiene.

## Reproducción

`f4/probe638.sh` del scratchpad, con el motor de la rama al construir el 637. Arranca en el banco de `f4/probe637.sh`
(`/var/tmp/cauce-mig`), con la cola de ops ya migrada a `teams/nucleo`. Después suma una entrada en
`inbox/deuda/reintento.md` y una acción humana pendiente en `human/clave.md`, y vuelve a migrar:

```
=== migrate --apply
= el planning/ de ops no tiene hitos en cola: no hay nada que migrar
exit=0
=== ops
…/ops/planning/human:          README.md  clave.md
…/ops/planning/inbox/deuda:    reintento.md
=== árbol
(nada de inbox ni human en el árbol)
=== ops inbox y ops human
Deuda (1)
  - **reintento** — El reintento del cobro no tiene tope.
| tarea-medida | pending |  | Pedir la clave del proveedor. | human/clave.md | ops |
```

`migrate` no las mira, y `check` tampoco avisa: su aviso cuenta sólo hitos. La entrada y la acción quedan en ops.
`ops inbox` y `ops human` las siguen mostrando, la acción con alcance `ops`, pero ninguna sale al árbol.

## Fix propuesto

1. `migrate` suma al plan:
   - las entradas de `inbox/<sección>/*.md`;
   - las viñetas con nombre de `INBOX.md`, pasadas a un archivo por entrada;
   - las acciones humanas de `human/*.md`.

   Todo va al mismo alcance que los hitos, con el prefijo en los compartidos, y sale en la misma publicación.
2. `HUMAN_ACTIONS.md` y la prosa de `INBOX.md` se quedan en ops, porque son agregados y la prosa es de la instancia.
3. A una acción humana sin `for:` se le pone el de quien migra, y se dice.

## Decisiones

- **Decidido** (Manuel, 2026-12-03), como se recomendaba: una acción humana migrada sin `for:` lleva el de quien
  migra, y la salida lo dice.

## Tradeoffs

- Pasar una viñeta de `INBOX.md` a un archivo cambia de dónde se lee, pero no lo que dice: se prueba poniendo
  `ops inbox` lado a lado antes y después (R29).

## Contexto de descubrimiento

Se partió del 637 al construirlo, el 2026-12-03.

## Relacionados

- 637: la migración de los hitos.

## Cierre

Construido en `feat/large-teams` sobre `92ac4942` el 2026-12-04.

- `ops tasks migrate` (`engine/cli/tasks-migrate.js`, plan puro en `engine/planning/migrate.js`) suma al plan las
  entradas de `inbox/<sección>/`, las viñetas con nombre de las secciones de `INBOX.md` (cada una a su archivo, con sus
  líneas de continuación) y las acciones pendientes de `human/`. Van al mismo alcance que los hitos, con el prefijo en
  los compartidos, y salen en la misma publicación. Ops se toca recién después de publicar.
- `check` cuenta entradas de inbox y acciones pendientes en su aviso (`unmigrated` en `engine/cli/validate.js`).
- `P.sectionsNamed` (`engine/planning/parser.js`) da las secciones que nombra un `## …`; la usan `inboxSections` y el
  plan, para que los dos lean las mismas secciones. Con dos nombres en el título (`## Deuda e ideas`), `inboxSections`
  cuenta la entrada en las dos, como antes, y el plan la lleva a la primera, porque en el árbol es un archivo.
- `ops --help` nombra `ops tasks migrate`, que faltaba desde el 637 (lo vio el contraste).

Recorrido del caso:

- **Resumen y Reproducción.** Reproducido con el motor de HEAD antes del cambio (`f4/base638.out`): `migrate` decía
  «no hay nada que migrar» y el árbol no tenía nada de inbox ni human. Que `check` no avisaba lo confirmó el contraste
  con el motor de `92ac4942` (`f4/contrast638/base638b.out`); `base638.out` no traía esa salida. La sonda del caso usaba
  `status: pending`, que no es un estado válido; la de después (`f4/probe638b.sh`) usa `pendiente`.
- **Fix, punto 1.** Hecho: archivos de inbox, viñetas con nombre de `INBOX.md` y acciones de `human/`, al mismo alcance,
  con prefijo y en la misma publicación. Se hizo distinto en dos cosas:
  - las acciones **resueltas** se quedan en ops: ya no bloquean a nadie y `ops archive` las guarda con el resto. La
    salida las cuenta.
  - un archivo de `inbox/` **sin entrada con nombre** se queda en ops y la salida lo cuenta, como la viñeta sin nombre
    de `INBOX.md` (2.ª revisión: frenaba la migración entera). Con dos o más entradas con nombre se niega.
- **Fix, punto 2.** Hecho: `HUMAN_ACTIONS.md`, la prosa de `INBOX.md` y sus viñetas sin nombre se quedan; la salida
  cuenta las viñetas.
- **Fix, punto 3 y la decisión de `for:`.** Hecho: sin `for:`, lleva el de quien migra, y la salida dice «con for:
  <yo> (no decía para quién)».
- **Tradeoff (R29).** `ops inbox` lado a lado antes y después en `f4/probe638b.final.out`: las mismas dos entradas con
  el mismo texto; cambian sólo la ruta y el alcance (`ops` → `teams/nucleo`). La prueba de `--apply` compara las
  entradas de `ops inbox` antes y después, y las de la otra máquina.
- **`check` tampoco avisa** (Reproducción): hecho, el aviso cuenta las dos cosas y se apaga al migrar.

Lo que el enunciado no preveía:

- **Extraer la sección del parser cambiaba el conteo** (lo encontró el contraste, después de que la 1.ª revisión lo diera
  por equivalente): con `## Deuda e ideas`, el motor de `92ac4942` contaba la entrada en las dos secciones y la primera
  extracción, en una. Se restauró, y la comparación lado a lado con el motor anterior en seis títulos da lo mismo
  (`f4/inbox-section-sides.out`); la cuida una prueba de `inbox-entries.test.js` (M32).

- **`INBOX.md` con CRLF o BOM** (1.ª revisión, con sonda): las viñetas no se reconocían, `migrate` no llevaba nada y el
  aviso de `check` no se apagaba nunca. Ahora se lee sin `\r` ni BOM, y lo que queda vuelve con ellos (3.ª revisión: con
  fines mezclados vuelve todo en CRLF; anotado en el comentario).
- **Una acción humana con BOM** se publicaba sin el `for:` que la salida prometía (1.ª revisión). Ahora se quita el BOM
  antes.
- **Una acción `<yo>.md` en un alcance compartido** quedaba sin prefijo y el árbol rechazaba la publicación entera. Ahora
  va como `<yo>.<yo>.md`.
- **Una acción con `for:` de otra persona llevada a `people/<yo>`** no la ve esa persona: la salida lo dice.
- **Opinables anotados, sin aplicar:**
  - una acción en CRLF sin `for:` llega con fines mezclados (`for:` en LF); `HA.parse` la lee bien;
  - con `for:` vacío el archivo queda con dos claves `for`; gana la de quien migra;
  - sacar viñetas puede dejar líneas en blanco dobles en `INBOX.md`, y una continuación sangrada después de una línea
    en blanco queda suelta, sin perder texto;
  - con dos secciones `## Deuda`, `check` cuenta sólo la última y `migrate` lleva las dos (de más, no de menos; el
    conteo de `inboxSections` ya era así);
  - un `INBOX.md` cuyo título `# …` nombra una sección (`# Ideas sueltas`) con una viñeta antes del primer `##` deja el
    aviso prendido: `inboxSections` cuenta ese preámbulo como sección y el plan no lo lleva. Con el molde no pasa, y
    arreglarlo es del parser (toca `ops inbox` y `tree`): ya pasaba antes;
  - un archivo de `inbox/` con BOM se lee como «sin entrada con nombre» y se queda en ops (`parser.js`, ya pasaba);
  - por el arreglo que comparten dos secciones de un mismo título, `ops inbox` muestra un archivo de `inbox/ideas/`
    también bajo `deuda`; y una sección posterior con el mismo nombre (`## Deuda vieja`) pisa a la anterior, y ahí
    `check` no avisa aunque `migrate` lleve la entrada. Las dos cosas son iguales en el motor de `92ac4942` (4.ª
    revisión, 13.616 casos sin diferencia) y conservarlas era la condición de la equivalencia.
- **El aviso contaba dos veces** la entrada bajo un título de dos secciones (4.ª revisión). Ahora cuenta cada entrada
  una vez (M34).

Lo que se corrió: `f4/probe638b.final3.out`, sobre el código final (idéntico a las corridas anteriores y a la
repetición del contraste, `f4/contrast638/final638b.out`), en el banco `/var/tmp/cauce-mig` (remoto real, por la CLI, sobre el código
final): lista sin escribir, `--apply` publica tres archivos (`banco.reintento.md`, `banco.cache.md` y
`banco.clave.md` con `for: banco`), ops queda sin ellos, la resuelta se queda, `ops inbox` y `ops human` los muestran en
`teams/nucleo` y el aviso de `check` se va. El `check exit=1` del banco son errores que arma la sonda del 637 (`lines`
en la config y un `done/vieja.md` incompleto), iguales antes y después.

**Sin probar:** macOS, Windows y otros runners; `global` sólo por la regla de alcance que ya probó el 637; un
`INBOX.md` con fines de línea mezclados más allá de la sonda de la 3.ª revisión.

### Lista de cierre

1. hecho: línea de base `f4/base638.out` con el motor de `92ac4942`, el rojo del caso reproducido, y la de `check` en
   `f4/contrast638/base638b.out`; las cinco primeras pruebas en rojo antes del código (`f4/red638.out`).
2. hecho: en la rama `feat/large-teams`, la que está en uso.
3. hecho: `test/cli/tasks-migrate-notes.test.js`: las cinco primeras, rojas antes de su código y verdes después. Las dos
   que se sumaron después del código («sin --apply…» y «CRLF y BOM…») se vieron rojas por mutación (M8, M9, M21, M22,
   M25 y M28), y la línea de la ayuda, quitándola.
4. hecho: M1 a M33 en una copia de `ops copy`, verde antes de mutar, todas rojas (`f4/mut638-final2.out`); después
   del último cambio de código, M8, M31 y M34 sobre la versión final, al pie del mismo archivo. M20, M29 y M30
   sobrevivieron primero y sumaron su prueba.
5. hecho: la ausencia en ops está aserciada: archivos y viñeta los ven en rojo M3 y M10; el aviso de `check` apagado
   después de migrar, M31 (que cuente también las resueltas). `ops inbox` antes y después lado a lado en la prueba y en
   `f4/probe638b.final3.out`, y el conteo del parser contra el motor anterior en `f4/inbox-section-sides.out`.
6. hecho: `f4/probe638b.final3.out`, sobre el código final, banco con remoto real y por la CLI: lo viejo (todo en ops,
   alcance `ops`) se fue y lo nuevo aparece en `teams/nucleo`.
7. no aplica: no depende de un modelo ni de un runner; el caso no pide una sesión.
8. hecho: con `--apply` y sin él; `people/<yo>` y `teams/<t>`; archivo de inbox, viñeta de `INBOX.md`, acción con y
   sin `for:`, resuelta, inválida, doble, sin nombre, repetida y ya en el árbol; CRLF y BOM. Lo no corrido, en «Sin
   probar».
9. hecho: dos máquinas y dos personas: ana migra en m1 y beto, en m2, sincroniza y ve las mismas entradas y la acción
   en `teams/pagos`.
10. hecho: quien lee `inboxSections` (`ops inbox`, `tree`, `check`, la vista): la primera extracción cambiaba el conteo
    con dos secciones en el título, lo vio el contraste y se restauró (ver arriba); quien lee la salida de `migrate`
    (las pruebas del 637, ajustadas), quien importa `slugs` y la ayuda de `ops`.
11. hecho: cinco pasadas de subagentes que no construyeron (`f4/rev638/review1.md` a `review5.md`), cada una sobre lo
    que cambió la anterior, más el contraste del cierre (`f4/contrast638/report.md`). La 1.ª halló la línea larga y el
    CRLF (impedían entregar), el BOM y el archivo sin nombre; la 2.ª, el verbo del aviso; la 3.ª, otra línea larga y el
    singular sin prueba; el contraste, el conteo del parser con dos secciones; la 4.ª, sobre esa restauración, el conteo
    doble del aviso; la 5.ª, sobre ese arreglo y la ayuda, no encontró nada que impida entregar.
12. hecho: pasada de comentarios sobre el diff entero; se quitó uno que repetía el nombre y se rehízo el encabezado de
    `tasks-migrate.js`.
13. hecho: `npm run ci` sobre el código final, con el archivo nuevo stageado (`f4/ci638b.log`, 2563 de 2563).
14. hecho: el cierre recorre Resumen, Reproducción, los tres puntos del Fix, la decisión y el Tradeoff. Relacionados no
    pide nada.
15. hecho: nombra lo corrido y su salida, lo que el enunciado no preveía y la línea `**Sin probar:**`.
16. hecho: `resuelto` en el frontmatter y el encabezado, `resuelto-en: 0.125.0` y la entrada en 0.125.0 del CHANGELOG.
