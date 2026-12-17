---
caso: 743
titulo: no hay un tope de consumo ni un registro de las corridas de un cargo que trabaja solo
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.126.0
---

# 743 — No hay un tope de consumo ni un registro de las corridas de un cargo que trabaja solo

**🟢 resuelto en 0.127.0** · detectado en 0.126.0 · prioridad **media**: era la fase 1 del plan de cargos autónomos; ahora una corrida que no cabe en el tope no se lanza, y queda escrito.

## Resumen

Una corrida de un cargo lanzada por un lanzador no deja rastro en Cauce, y nada la frena antes de lanzar si la cuenta
ya gastó lo suyo. La parada `budget-low` existía para esto y ningún recorrido la emitió nunca: está deprecada.

## Reproducción

```
$ git grep -n "budget-low" -- engine template/planning/PROTOCOL.md
engine/planning/stops.js:34:  'budget-low': 'milestone-too-long',
template/planning/PROTOCOL.md:220:`verify-failed`) y `budget-low` (usá `milestone-too-long`). La lista las nombraba y ningún recorrido las emitía;
```

## Fix propuesto

Lo que dicen las secciones 5, 6 y 7 (fase 1) del plan:
- `ops runs start <ops-root> --function <f> [--task <t>]` reserva o rechaza;
- `ops runs finish <ops-root> <id> --exit <n> [--phase] [--stop] --usage <archivo>` anota los tokens;
- `ops runs <ops-root> [--json]` muestra lo gastado hoy;
- todo va al registro local `planning/.run-log`, que se suma al `.gitignore` del molde.

La reserva es la mediana de las corridas terminadas de la función, o su `reserveTokens`.

**Sale** cuando, con un tope bajo a propósito, la segunda corrida queda rechazada con `limit-reached` y el registro lo
muestra.

**Mutación declarada:** con la comprobación de la reserva quitada, la prueba de la segunda corrida con tope bajo la
deja lanzar en vez de rechazarla.

## Tradeoffs

- La reserva es una estimación: la primera corrida de una función usa un número declarado a mano.
- Una corrida que ya empezó termina aunque se pase. Cortarla deja un WIP a medias.
- Los tokens con caché cuentan igual que los demás: el cupo de un plan no distingue públicamente cuánto pesa cada
  uno, y contar de más es la dirección segura.

## Relacionados

- 742 — el modelo que lee.
- 744 — el worker que lo va a llamar.

## Cierre

- **`ops runs`** (`engine/cli/runs.js`), con el contrato de la sección 5 del plan:
  - `start` reserva la mediana de las últimas cinco corridas cerradas de la función, o su `reserveTokens`, contra
    `dailyTokens × share` de la cuenta y contra `runsPerDay`. Si no cabe, escribe `limit-reached` y sale 1.
  - `finish` lee los cuatro campos de `usage` del JSON del runner y escribe `finished` o `interrupted`.
  - Sin subcomando, lo gastado hoy, y `--json`.
- **El registro** es `planning/.run-log`. Está en `template/gitignore`, que `upgrade` suma a una instancia que ya
  existe (comprobado en el banco), y en la lista de rastros de `engine/core/trails.js`, que avisa si git no lo ignora.
- **La revisión encontró tres defectos que impedían entregar**, corregidos con su prueba:
  - `--function constructor` tiraba una excepción y salía 1, que un lanzador lee como tope alcanzado; ahora sale 2;
  - un runner que muere sin JSON no se podía cerrar y su reserva pesaba todo el día; ahora `finish` con exit distinto
    de 0 y sin `--usage` lo cierra con la reserva y `estimated: true`;
  - un `tokens` de texto en el registro se concatenaba.

  También entraron: el listado se niega con una declaración rota en vez de imprimir `NaN`, un `usage` sin entrada ni
  salida se rechaza, y lo gastado cae en el día en que la corrida terminó.
- **Lo que no se cambió**: `declared()` confía en que `valid()` ya frenó una máquina o una cuenta sin declarar. Si
  alguien quita esa llamada, lo que sigue tira una excepción y sale 1, que se lee como tope alcanzado. Hoy no se
  alcanza, y un guard que ningún camino ejercita no se agregó.
- **`budget-low`** sigue deprecada. `limit-reached` es un evento del registro; como parada de `PROTOCOL.md` entra con el
  worker (744), que es quien para por él.
- **Los Tradeoffs.** La reserva es una estimación y la primera corrida usa un número a mano: se mantiene. La corrida
  en curso termina aunque se pase: se mantiene. Los tokens de caché cuentan igual: se mantiene, y el banco mostró el
  peso, porque una llamada trivial son 35.542 tokens y casi todos son de caché. Dos `start` a la vez pueden reservar sobre el
  mismo saldo: la revisión no lo reprodujo en 120 intentos, queda en el plan y el candado lo lleva el 748. La reserva
  de una corrida que cruza la medianoche deja de contar a las 00:00: queda en el plan.

**Probado en un banco instalado**, con Claude Code 2.1.348 de verdad:
- con 30.000 tokens para las funciones, la primera corrida se lanzó y `claude -p` devolvió 35.542 tokens;
- `finish` los anotó, y la segunda corrida salió 1 con `limit-reached`, que el registro muestra;
- con más tope, un `claude -p` matado a los 2 segundos (exit 124, sin JSON) quedó cerrado como `interrupted` con la
  reserva estimada.

**Sin probar:** otro runner que no sea Claude, cuyo JSON no tenga `usage` (los adaptadores del 746). Y una corrida
real que cruza la medianoche: el día en que cae lo gastado lo fija una prueba con un `started` de otro día, y la
reserva que deja de contar a las 00:00 está escrita en el plan, §8.

### Lista de cierre

1. hecho: la línea de base es la reproducción del caso: `budget-low` nombrada y nunca emitida, y ningún comando.
   Las 10 pruebas iniciales fallaron las 10 antes del código.
2. hecho: en la rama `fix/cases-740-to-727`.
3. hecho: 10 de 10 en rojo antes del código. La revisión agregó 4 pruebas (runner muerto, usage vacío, tokens de texto
   y listado roto) y metió `constructor` y `toString` en la prueba de la función no declarada: las cinco dieron rojo
   contra la versión anterior de `runs.js`. El contraste agregó la del día en que cae lo gastado, roja sin
   `day: TODAY()` en `finish`. La del rastro en `trails.js` dio rojo sin `RUNS` en la lista. Son 15, todas verdes.
4. hecho: la mutación declarada, sin la comprobación de la reserva, da 3 en rojo (la segunda corrida, la corrida en
   curso y el listado), en una copia de `ops copy` corrida antes en verde (10 de 10). El contraste la repitió con el
   código final y dio el mismo rojo. La que sobrevivía —`finish` sin `day: TODAY()`— la mata ahora su prueba.
5. no aplica: no quita nada; `budget-low` sigue como estaba.
6. hecho: banco instalado en `/var/tmp`, sin dobles, con `init`, el paquete enlazado y el CLI.
7. hecho: dos corridas reales de `claude -p --output-format json` en el banco, y una matada con `timeout -s KILL`.
8. hecho: la prueba real se repitió completa después del último cambio de código, con los mismos resultados y la
   corrida matada además.
9. hecho: dos corridas reales con tope (35.542 y 35.582 tokens), dos rechazos (por tope de cuenta en el banco y por
   `runsPerDay` en la suite) y dos cierres (con JSON y sin él).
10. hecho: dependían `template/gitignore`, la lista de rastros de `trails.js` y su prueba, el despacho y la ayuda de
    `ops.js`, las banderas de `args.js`, `docs/public-api.md` y el CHANGELOG.
11. hecho: revisión independiente; sus hallazgos están arriba, y los que no se arreglaron quedan escritos en el plan y
    en el 748.
12. hecho: cada comentario de `runs.js` dice un porqué: por qué cinco corridas, por qué la caché cuenta, por qué se
    cierra con la reserva, por qué el día de cuando terminó y por qué una declaración rota frena todo.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, exit 0, 2908 en verde.
14. hecho: recorre el Fix (los tres subcomandos y el registro), la salida del caso, la mutación y los tres Tradeoffs.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`; entrada en «Agregado» de 0.127.0, compartida con el 742.
