---
caso: 778
titulo: el tope de tokens es obligatorio y una instancia no puede correr sin límite
estado: resuelto
prioridad: media
version-detectada: 0.128.0
resuelto-en: 0.128.1
---

# 778 — El tope de tokens es obligatorio y una instancia no puede correr sin límite

**🟢 resuelto en 0.128.1** · detectado en 0.128.0 · prioridad **media**: se puede esquivar con un número enorme, pero el límite lo impone
Cauce y no quien usa la instancia.

## Resumen

Una cuenta sin `dailyTokens` invalida la declaración entera y ninguna función corre. Cuánto gastar es decisión del proyecto:
Cauce tendría que ofrecer el tope, no exigirlo, y sin él correr libre y registrar el gasto. Las veinte vueltas de `ops work`
tampoco se pueden cambiar.

## Reproducción

Con las funciones ya declaradas, quitar `dailyTokens` de `organization/accounts/<cuenta>.json`:

```bash
node tools/ops.js runs start . --function <función> --task <tarea>
```

## Síntoma

Reproducido el 2026-12-29 con el motor de `main`, ya con el 776 y el 777:

```
la declaración de funciones no se puede usar:
  organization/accounts/<cuenta>.json: dailyTokens tiene que ser un número mayor que 0
exit 2
```

`check` sale con 1 por lo mismo. Con `dailyTokens` en 1000000000000 y sin `runsPerDay` lanza, y `ops runs` muestra «… de
400000000000 tokens», un tope que nadie eligió.

## Causa raíz

- `engine/planning/staffing.js` → `errors` exige `dailyTokens` mayor que 0 y `share` entre 0 y 1. `runsPerDay` y
  `reserveTokens` sí son optativos.
- `engine/cli/runs.js` → `declared` y `list` calculan siempre `dailyTokens * share`, y `start` siempre compara contra eso y
  exige una reserva.
- `engine/cli/work.js` → `ROUNDS = 20` es una constante, sin llave en la configuración.

## Fix propuesto

1. **`dailyTokens` optativo.** Sin él no hay tope: `runs start` no compara ni exige reserva, y el registro sigue igual.
   `runsPerDay`, si está, sigue frenando.
2. **`share` va con `dailyTokens`: los dos o ninguno.** Uno solo se rechaza, y un valor mal escrito también. Así un nombre de
   campo mal tipeado no deja la cuenta sin tope en silencio, y quitar el tope no prende una función que estaba apagada con
   `share` en 0.
3. **`ops runs` dice «sin tope»** en vez de «de N», y su `--json` y el de `runs start` devuelven `budget: null`.
4. **Una corrida que muere sin dejar su gasto, y sin reserva, se anota con `tokens: null`, no con 0.** Con 0, la mediana baja a
   0, y si después se pone un tope la función deja de reservar.
5. **Las vueltas por encendido, en `work.rounds`** de `ops.config.json`: un entero mayor que 0, con 20 por defecto. Va en el
   schema, en `validateWork` y en `config-keys.js`.

Lo demás que toca: `autonomous.md`, `public-api.md` (el `--json` de `runs start`), los §4, §5 y §7 del plan, la prueba «check
rechaza una cuenta sin tope diario», que afirma lo contrario, y dos textos de `ops work` que dicen que una corrida «se cerró con
su reserva».

**Probado en una copia, puntos 1 a 4:** lanza sin tope; cada campo suelto y los mal escritos se rechazan; y al poner un tope
después de varias corridas muertas, reserva la mediana real. `runs.test.js` y `work.test.js` siguen en verde, y en
`staffing.test.js` se pone roja sólo la prueba nombrada arriba. Hacer los dos campos optativos y nada más dejaba la reserva en 0
en ese último caso. El punto 5 no se probó.

## Decisión pendiente

1. **Si se puede correr sin tope.** Recomendado: sí. Hoy ya se consigue con un número enorme, que esconde que no hay tope.
2. **Si las vueltas se configuran.** Recomendado: sí, con un entero y sin opción «sin límite».

## Tradeoffs

- Sin tope, las funciones pueden agotar la cuota de la persona. Es la decisión de quien no lo declara, y `ops runs` lo dice.
- **Sin tope de tokens, las vueltas son lo único que para una tarea que va y viene entre construcción y revisión**: cada vuelta
  cambia de fase, así que «no avanzó» no la ve. Lo muestra «una cola que nunca se vacía para a las 20 vueltas»
  (`work.test.js`). Por eso el número se puede subir y no apagar.
- Hoy nadie queda sin tope por olvido; con el cambio, quien borra los dos campos corre libre. Ni el 742 ni el 743 dicen que se
  haya exigido por eso.
- Ningún guard mira `organization/accounts/`: un agente ya puede subir el tope, y podría quitarlo. No empeora, y frenarlo es
  de la fase 5 (747).
- `budget: null` en el `--json` cambia lo que lee un lanzador propio, pero sólo en una cuenta que quitó el tope.

## Contexto de descubrimiento

El piloto (745): el tope inicial quedó muy por debajo de lo que cuesta una construcción, y quien usa la instancia pidió correr
sin límite.

## Relacionados

- 742 — la declaración, que hoy exige los dos campos.
- 743 — el tope y la reserva.
- 744 — las veinte vueltas.
- 745 — el piloto, que va a fijar los topes por defecto.
- 747 — los frenos en la herramienta.
- 777 — la reserva que pasa el tope; sin tope no ocurre.

## Cierre

**Una cuenta sin `dailyTokens` ni `share` corre sin tope y anota lo gastado, y las vueltas de `ops work` se cambian con
`work.rounds`.** Las cuentas con tope siguen igual.

**Medido el 2026-12-29** en una instancia nueva con el paquete de esta rama instalado:

```
$ ops runs start . --function construir --json
{"run":"2026-12-29-b48aed","reserve":null,"used":0,"budget":null}      exit 0
$ ops runs .
p  0 tokens, sin tope
  construir: 1 corridas, 0 tokens
```

- Antes, la misma cuenta daba un error por `dailyTokens` y otro por `share`: exit 2 en `runs start` y 1 en `check`.
- Al cerrar esa corrida con `--exit 137` y sin gasto, el registro dice `"tokens":null`.
- Con sólo `dailyTokens`, `check` sale con 1; con sólo `share`, `runs start` sale con 2. Cada mensaje dice cómo quedar
  sin tope.
- Con `rounds` en 5, `check` pasa y `ops work` corre. Si un agente lo sube a 50, el guard frena con «afloja … work rounds 50».

**Las dos decisiones** se tomaron el 2026-12-29 como estaban recomendadas: se puede correr sin tope, y las vueltas se
configuran sin opción de «sin límite».

**El fix, parte por parte:** los cinco puntos, hechos. `autonomous.md`, `public-api.md`, el plan, la prueba que afirmaba lo
contrario y los dos textos de `ops work`, también. La parte del tope se calcula ahora en un solo lugar, `staffing.js` →
`budgetOf`.

**Lo que el enunciado no preveía:**
- `reserve` también puede ser `null` en el `--json` de `runs start`. Está en `public-api.md` y en el CHANGELOG.
- Subir `rounds` afloja un freno, así que el guard lo pregunta, también si se escribe antes que `launch`.
- Lo que gastó una corrida que murió sin reserva no se sabe y no suma en `ops runs`. La guía lo dice.

**Los tradeoffs, uno por uno:** sin tope se puede agotar la cuota, y la guía, el CHANGELOG y `ops runs` lo dicen; las vueltas se
suben y no se apagan, aunque nada impide un número enorme; quien borra los dos campos corre libre, y uno solo se rechaza; que un
agente edite `organization/accounts/` sigue sin guard, y le toca al 747; y `budget: null` está anunciado para un lanzador propio.

**Probado después del cierre, el mismo 2026-12-29**, con sesiones reales de Claude Code en una cuenta sin `dailyTokens` ni
`share`: cuatro corridas de `ops work` (la tabla está en el 776). Ninguna se frenó por gasto, y `ops runs` mostró
`5792454 tokens, sin tope`.

**Sin probar:** una sesión real de otro runner en una cuenta sin tope.

### Lista de cierre

1. hecho: la salida de «Síntoma», y la prueba «check rechaza una cuenta sin tope diario» en rojo con el cambio puesto.
2. hecho: rama `feat/778-optional-token-limit`.
3. hecho: pruebas nuevas en `runs.test.js`, `work.test.js`, `staffing.test.js`, `view.test.js` y `ops-config-keys.test.js`.
4. hecho: diecinueve mutaciones, cada una en su copia y con el control en verde; las diecinueve en rojo.
5. hecho: quita una exigencia; la salida de antes y la de después, arriba, y la mutación que la devuelve, en rojo.
6. hecho: los comandos de arriba, en la instancia instalada, y el guard por su entrada real.
7. no aplica: no depende de un runner.
8. hecho: corrieron `check`, `runs start`, `runs finish`, `runs`, `work` con la cola vacía y el guard. Las vueltas y la cola con
   trabajo, sólo en las pruebas, con el lanzador falso. Después de la instancia cambió la conducta sólo del guard, cuando
   `rounds` se escribe antes que `launch`: se repitió por su entrada real con el código final, y frena por las dos cosas.
9. hecho: dos funciones en la misma cuenta sin tope, construcción y revisión, en `work.test.js`.
10. hecho: se buscó quién lee `budget`, `reserve` y `tokens` en `engine/`, `automatization/` y `template/`; todos aceptan `null`.
11. hecho: revisión independiente en dos pasadas. La primera, sin nada que impidiera entregar y con cuatro hallazgos menores,
    corregidos; la segunda, sobre esos arreglos y este cierre.
12. hecho: pasada sobre el diff entero.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git: 3.048 en verde, exit 0.
14. hecho: salida, decisiones, fix y tradeoffs, arriba.
15. hecho: arriba, con su línea «Sin probar».
16. hecho: estado en los dos lugares, y su entrada en el CHANGELOG de 0.128.1.
