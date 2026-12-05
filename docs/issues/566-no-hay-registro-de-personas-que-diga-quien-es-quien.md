---
caso: 566
titulo: no hay registro de personas que diga quién es quién, de qué equipo es y qué lidera
estado: resuelto
resuelto-en: 0.125.0
prioridad: alta
version-detectada: 0.124.0
---

# 566 — El árbol de tareas no tiene a quién preguntarle quién es «yo»

**🟢 resuelto en 0.125.0** · detectado en 0.124.0 · prioridad **alta**: es la fase 1a del plan de equipos grandes
(`docs/plans/large-teams.md`, sección 3, punto 2 de la fase 1), y la vista compuesta (caso 567) la necesita para saber
qué carpetas leer.

## Resumen

Hoy «yo» es un texto: `CAUCE_OWNER` o `git config user.email` (`engine/planning/claims.js:39-43`). Con un árbol de
tareas compartido hace falta más: la clave estable de la persona —la que va en `people/<clave>/`—, sus equipos, qué
alcances lidera y qué roles cumple. No hay dónde leerlo.

## Reproducción

En cualquier instancia, `organization/people.json` no lo lee nadie: un registro con dos personas que comparten email,
o una clave con mayúsculas y puntos, pasa `ops check` en verde.

## Síntoma

```
$ ops check planning     # con organization/people.json = {"people":{"Ana.P":{}}}
✓ planning válido: 0 épica(s), 0 tarea(s) en cola, 0 terminada(s)
```

## Causa raíz

No existe: el motor no tiene registro de personas. `engine/planning/claims.js:39-43` devuelve el texto de la identidad
y ningún consumidor lo traduce a nada.

## Fix propuesto

- `engine/planning/people.js`: lee `organization/people.json` (`people` con `ids`, `github` y `teams`; `leads` por
  alcance, con `global`; `roles`), valida, resuelve un valor de identidad a la clave y describe a la persona.
- La clave: minúsculas, sin puntos ni espacios —el punto separa a la persona del nombre en
  `teams/<t>/backlog/<persona>.<hito>.md`—. Un valor que apunta a dos personas es error: la misma máquina sería una u
  otra según el orden del archivo. Sin distinguir mayúsculas, como un email o un login.
- `ops check` valida el registro si existe; sin él no dice nada (nadie lo exige fuera del modo de tareas).

El cambio de significado de `owner` (del email a la clave) **no** va acá: sólo rige en modo de tareas y lo usan los
comandos que escriben en el árbol, así que va con ellos (caso 568).

## Tradeoffs

- Un archivo más que mantener a mano, por PR en ops. Una persona nueva publica antes de que todas las máquinas bajen el
  merge: que el registro local no la conozca es aviso en el árbol, no error (plan, sección 3).
- La identidad sigue siendo declarada: el registro traduce, no autentica (plan, sección 10).

## Contexto de descubrimiento

Construcción de la fase 1a del plan de equipos grandes, 2026-11-24. Se adelanta a la vista compuesta, que el plan
ponía primera, porque la vista decide qué carpetas leer según la persona y sus equipos.

## Relacionados

- 567, la vista compuesta, que lo consume.
- 568, los comandos sobre la vista, que cambian el significado de `owner`.

## Cierre

Lo que el caso pedía, ítem por ítem:

- **`engine/planning/people.js`** (leer, validar, resolver, describir): se hizo. `resolve` compara la clave, el login y
  cada `ids` sin distinguir mayúsculas; `person` devuelve equipos, lo que lidera (con `global`) y sus roles.
- **La forma de la clave y el valor repetido como error**: se hizo. También frenan un equipo llamado `global`, un rol con
  el nombre de una persona, `leads` y `roles` que nombran a alguien que no está, y —lo agregó la primera revisión
  independiente— `leads` o `roles` que no son listas: con un texto en vez de una lista, la persona quedaba sin liderar
  nada sin que nadie lo dijera.
- **`check` lo valida si existe y calla si no**: se hizo, en `engine/cli/validate.js`.
- **El cambio de `owner`**: se decidió que no va acá, con la razón del Fix propuesto; está en el 568, que existe.
- **Tradeoffs**: el aviso por un `owner` que el registro local no conoce rige dentro del árbol, y se construye con el
  `check` sobre el árbol (fase 1b, punto 5 del plan); la identidad declarada queda dicha en el plan, sección 10.

Lo corrido:

- Antes y después, con el motor de HEAD y el nuevo sobre la misma instancia con `{"people":{"Ana.P":{}}}`:
  `✓ planning válido` antes; `✗ organization/people.json: la clave «Ana.P» tiene que ir en minúsculas, sin puntos ni
  espacios` después.
- `test/planning/people.test.js`, 4 pruebas, verdes. Se escribieron después del módulo, así que su rojo es el de las
  mutaciones.
- Mutaciones en una copia (`ops copy`), las cuatro rojas: sin el control del valor repetido, sin el `toLowerCase`, sin
  la llamada desde `check` y sin el control de listas.
- El contraste del cierre (2026-11-27, `contraste-566-568.md` del scratchpad) rehízo la reproducción con el motor
  anterior (`d2a6c5a6`) y con el actual, y las cuatro mutaciones sobre el código actual: las cuatro rojas, también
  después de que `people.js` sumara `matches` en el 569. `people.test.js` contra `d2a6c5a6` da 1 de 1 en rojo, porque
  el módulo no existe.

Lo que el enunciado no preveía: la puerta de idioma leyó `strings` como español (se llama `listOf`).

**Sin probar:** nada.

### Lista de cierre

1. hecho: `check` en verde con un registro roto, con el motor de HEAD, pegado arriba.
2. hecho: rama `feat/large-teams`.
3. hecho: de otra forma que la pedida, sin rojo previo, porque las pruebas se escribieron después del módulo; el rojo
   que muestra que miran lo que nombran es el de las mutaciones del punto 4, y el de `check` está en el punto 1. Contra
   el motor anterior (`d2a6c5a6`), `people.test.js` cae al cargar, que es rojo por ausencia del módulo.
4. hecho: cuatro mutaciones en una copia, las cuatro rojas.
5. no aplica: agrega una validación sobre un archivo que nadie tenía; no quita ni reemplaza nada.
6. hecho: `ops check` real sobre una instancia, sin dobles, con la salida de antes y la de después.
7. no aplica: no depende de un modelo, un runner ni un sistema externo.
8. hecho: las pruebas y la reproducción corrieron con el código final.
9. hecho: tres identidades de la misma persona (dos ids y el login) y dos personas con el mismo nombre, en
   `people.test.js`; y un id repetido entre dos personas, rojo en `check`.
10. hecho: en HEAD ningún consumidor leía `organization/people.json`, que no existe en el molde; ahora lo leen
    `validate.js` y la vista del 567.
11. hecho: cuatro pasadas de revisión independiente sobre el diff de la tanda (566 y 567), cada una sobre lo que
    cambió la anterior; la cuarta, sin nada que impida entregar. Después sólo se movió un comentario ajeno que la
    cuarta señaló.
12. hecho: pasada de comentarios sobre el diff; la puerta de comentarios pasa.
13. hecho: `npm run ci` con los archivos nuevos stageados, 2011 de 2011 al cerrar; y sobre el árbol final del 2026-11-27, terminado a las 15:06 UTC después del último cambio de código, 2060 de 2060, exit 0 (`ci-final-1127.txt` y `.rc` del scratchpad).
14. hecho: este cierre recorre el Fix propuesto, los Tradeoffs y lo que agregó la revisión.
15. hecho: nombra lo corrido con su salida y lo no previsto, y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.125.0.
