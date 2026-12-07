---
caso: 661
titulo: el acote de una concesión por tarea no lo usó nadie, y reconoce una sola forma de decirlo
estado: resuelto
resuelto-en: 0.125.0
prioridad: baja
version-detectada: 0.125.0
---

# 661 — El acote por tarea no lo usó nadie

**🟢 resuelto en 0.125.0** · detectado en 0.125.0 · prioridad **baja**: no rompe nada. Es una lista de frases más, con cero usos
medidos, que se propone quitar.

## Resumen

Una concesión puede acotarse a una tarea: «leé .env mientras dure la tarea t-014» vale hasta que el WIP cambie de
tarea. Lo reconoce `SCOPE`, una lista de seis arranques. Dicho de otra manera, el acote se pierde en silencio y la
concesión vale la sesión entera, que es más de lo que la persona pidió.

En 290 concesiones reales no aparece una sola acotada.

## Reproducción

`mentions` no se exporta, así que la sonda copia la expresión de `chat.js:98`:

    node -e "
    const S = /(?:mientras dure|mientras siga|durante|s[oó]lo para|solo para|only for)\\s+(?:la\\s+|the\\s+)?(?:tarea|task)\\s+([\\p{L}\\p{N}][\\p{L}\\p{N}._-]*)/iu
    for (const m of ['leé .env mientras dure la tarea t-014', 'leé .env hasta que termine la tarea t-014',
      'leé .env únicamente en la tarea t-014', 'read .env just for task t-014'])
      console.log(String((m.match(S) || [])[1] || '(sesión entera)').padEnd(17), m)"

Y el conteo, sobre los rastros de cada instancia:

    cat <instancia>/planning/.grant-log | node -e "
    const rows = require('fs').readFileSync(0, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    console.log(rows.length, rows.filter((r) => r.scope).length)"

## Síntoma

Medido el 2026-12-06 (`64b52f7b`):

    t-014             leé .env mientras dure la tarea t-014
    (sesión entera)   leé .env hasta que termine la tarea t-014
    (sesión entera)   leé .env únicamente en la tarea t-014
    (sesión entera)   read .env just for task t-014

Y sobre los rastros de cinco instancias de esta máquina: 290 entradas, 0 con `scope`.

## Causa raíz

- `engine/hooks/chat.js:98` — `SCOPE`.
- `engine/hooks/chat.js:145`, `:154` — `mentions` lo extrae; `:324-331` — `scopeAlive` lo compara con la tarea del WIP.
- `engine/hooks/chat.js:206-207`, `:356-357`, `:373`, `:408`, `:418` — lo arrastran el registro y el rastro.

## Fix propuesto

Quitarlo: `SCOPE`, `scopes`, `scopeAlive` y el campo del registro. El rastro conserva `scope: null` para no cambiar
la forma de `.grant-log`, o lo pierde si nada lo lee: se comprueba al construir.

Aserción de ausencia: «mientras dure la tarea t-014» concede igual que sin la frase, y el registro no trae `scopes`.

Si las credenciales pasan a clic con concesión por sesión (decisión 3 del 659), el acote queda además sin a quién
servirle.

## Tradeoffs

- **Quitarlo ensancha**: quien sí lo dijera hoy recibe una concesión por tarea y mañana una por sesión. El conteo
  dice que nadie lo dijo, en cinco instancias; no dice nada de las que no están en esta máquina.
- El caso que lo creó (429 lo afinó) se relee antes de construir, para no revertir una decisión sin nombrarla.

## Contexto de descubrimiento

Auditoría del 2026-12-06. La primera lectura fue que `SCOPE` fallaba del lado permisivo; es al revés de como se dijo:
sólo angosta, y lo que falla es que no angosta casi nunca.

## Relacionados

- 116, 117, 127 — lo concedido y su rastro.
- 659 — las decisiones de la tanda.

## Cierre

**Fix propuesto.** Se hizo: `SCOPE`, `scopes`, `scopeAlive` y el campo del registro salieron de `chat.js`, que no
menciona `scope` en ninguna forma. El rastro pierde el campo en vez de guardarlo en `null`: lo único que lo leía era
`chat.js`. Ningún otro archivo del motor lee el acote de una concesión; los `scope` que quedan en `engine/` son el
alcance de una línea de trabajo, otra cosa.

**Aserción de ausencia.** Se hizo, en `test/planning/grants.test.js`: «mientras dure la tarea t-014» concede igual
que sin la frase, y cerrar la tarea no la caduca. La entrada del rastro trae exactamente `grantedAt`, `item`, `via` y
`session`. Las tres pruebas, rojas contra el motor de HEAD. `test/repo/chat-lists.test.js` falla si `SCOPE`,
`scopes` o `scopeAlive` vuelven. M20, que devuelve el acote, pone rojas 2 pruebas.

**Decisión 3 del 659.** Se cumplió: las credenciales se confirman y quedan concedidas la sesión, así que el acote no
tenía a quién servirle.

**Tradeoffs.**

- Quitarlo ensancha para quien sí lo dijera. Se sostiene el dato del caso: 0 de 290 entradas con `scope` en cinco
  instancias. Las de otras máquinas no se midieron.
- Se releyó el caso que lo creó, el 127, punto 1: «el alcance se lee del mensaje». Su razón era poder acotar una
  concesión; la medición dice que nadie lo hizo, y esta decisión lo revierte con ese dato. El 429 sólo lo afinó: el
  acote resolvía la tarea por el id de la línea, y eso sale con él.

**Lo que el enunciado no preveía.** Nada más: el rastro no tenía otro lector.

**Qué se corrió.** La reproducción del caso ya no tiene qué correr, porque la expresión no existe. En su lugar, las
pruebas de `grants.test.js` contra el motor de HEAD (3 de 3 rojas) y con el arreglo (verdes). M20 en una copia.
`npm run ci`.

**Sin probar:** instancias fuera de esta máquina que hubieran usado el acote.

### Lista de cierre

1. hecho: el síntoma del caso, medido sobre `64b52f7b`, y las pruebas nuevas contra el motor de HEAD.
2. hecho: rama `fix/approve-by-click`.
3. hecho: `grants.test.js`, 3 de 3 rojas contra HEAD y verdes con el arreglo.
4. hecho: M20 en una copia, roja.
5. hecho: aserción de ausencia en `grants.test.js` y en `chat-lists.test.js`, rojas contra HEAD.
6. hecho: las pruebas corren el guard real y `check` por su CLI, sin dobles; la frase ya no acota.
7. no aplica: no depende de un modelo ni de un runner; es la lectura del registro.
8. hecho: corrieron la concesión con la frase y sin ella, con la tarea abierta y cerrada, y el rastro; no corrieron instancias ajenas.
9. no aplica: no coordina runners, raíces ni ramas.
10. hecho: el rastro era el único lector y su forma se probó; el 127 y el 429 se releyeron.
11. hecho: cinco pasadas de revisión independiente sobre la tanda; la última sin nada que impida entregar.
12. hecho: pasada de comentarios sobre el diff del motor (ver el 658).
13. hecho: `npm run ci` con los archivos nuevos stageados.
14. hecho: recorre el fix, la aserción, la nota de la decisión 3 y los dos tradeoffs.
15. hecho: nombra lo corrido, lo que no preveía y lleva `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.125.0` en los dos lugares; entrada en 0.125.0.
