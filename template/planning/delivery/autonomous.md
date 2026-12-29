# Cargos que trabajan solos (experimental)

> **Experimental.** Se mide en un piloto hasta el 2027-01-07 y puede cambiar o retirarse en una minor. No lo uses para
> trabajo que nadie vaya a mirar.

`ops work` lanza un runner por vos mientras haya tareas que tomar y quede presupuesto: una función construye, otra
revisa. Corre cuando lo ejecutás y termina solo; no queda nada encendido. Para trabajar en el chat no hace falta nada de
esto.

## Declarar quién trabaja, dónde y con cuánto

Tres carpetas de `organization/`, un JSON por cosa. `check` valida que se refieran entre sí, y con un error en
cualquiera `ops work` no lanza ninguna función.

El nombre de la máquina es su id. Lo muestra, y lo crea si falta, `node tools/ops.js machine .`.

`organization/accounts/ana-plan.json` — con qué cuenta se paga. No lleva credenciales:

```json
{ "runner": "claude", "kind": "plan", "dailyTokens": 40000000, "share": 0.4, "owner": "ana" }
```

`organization/machines/<id>.json`, con `mode` en `intermittent` u `on`:

```json
{ "mode": "intermittent", "account": "ana-plan", "owner": "ana" }
```

`organization/functions/construir.json`:

```json
{
  "role": "backend-engineer", "level": 3, "takes": "Ready", "leaves": ["Review"],
  "machine": "<id>", "wakeOn": ["task", "returned"],
  "limit": { "runsPerDay": 8, "reserveTokens": 4000000 }
}
```

- **`share`** es la parte de `dailyTokens` que pueden usar las funciones; el resto queda para la persona.
- **`dailyTokens`** cuenta también las lecturas de caché, que son la mayor parte. Las corridas medidas gastaron
  hasta 4,6 millones de tokens cada una; los números del ejemplo dejan lugar para unas cuatro corridas por día, y
  son provisorios.
- **`reserveTokens`** es lo que se aparta antes de la primera corrida. Si pasa `dailyTokens` × `share`, la función no se
  lanza nunca, y `check` lo avisa.
- **`owner`** es opcional y tiene que estar en `organization/people.json`.
- **`role`** es un cargo del catálogo o tuyo.
- **`takes`** es la fase que toma. `ops work` lanza por ahora sólo `Ready`, que construye, y `Review`, que revisa: una
  función de cada una por máquina.
- **`wakeOn`**: `task`, una tarea en su fase; `returned`, una que quien revisa devolvió. Sin declararlo, las dos.
- **`level`** dice cuánto decide: 1 observa, 2 propone, 3 ejecuta, 4 cierra. Hoy es una declaración: **ninguna
  herramienta lo hace cumplir**.

## Decir cómo se lanza el runner

En `ops.config.json`, el programa y sus argumentos:

```json
{ "work": { "launch": ["claude", "-p", "{prompt}", "--output-format", "json"] } }
```

- `{prompt}` es donde va el pedido, a lo sumo una vez y nunca como programa. Va antes de una bandera que acepta varios
  valores, como `--allowedTools`: detrás, el pedido se lee como un valor más. Sin `{prompt}`, va al final.
- La salida tiene que ser un JSON con `usage`: de ahí sale lo gastado.
- Los permisos del runner los ponés vos en ese comando. Una sesión sin nadie delante no puede contestar un diálogo.
- Claude Code corta a los diez minutos el trabajo en segundo plano de `-p`, y una construcción suele tardar más.
  `ops work` le da dos horas. Para otro número, exportá `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` antes de correrlo, en
  milisegundos; con 0 no hay límite, y un recorrido colgado no termina.

## Correrlo y mirar el gasto

```bash
node tools/ops.js work .      # trabaja hasta vaciar la cola, llegar al tope o dejar de avanzar
node tools/ops.js runs .      # lo gastado hoy, por cuenta y por función
```

- Corre uno por máquina, y como mucho 20 vueltas por encendido. Sale con 1 cuando alguien tiene que mirar algo.
- Una construcción que termina sin dejar la tarea en revisión se anota `interrupted`, aunque el runner salga bien. Si
  avanzó, la vuelta siguiente la retoma; si no, `ops work` para y queda para una persona. Si dejó una acción humana
  y ningún WIP, la tarea espera a que se resuelva.
- Si la máquina se apagó a mitad de una corrida, el `ops work` siguiente la cierra y le cuenta su reserva.
- Con un lanzador propio en vez de `ops work`, `ops runs start` pide permiso para gastar y `ops runs finish` anota lo
  gastado, con `--undelivered` si la construcción no quedó en revisión. El tiempo de espera de arriba lo ponés vos.

## Lo que no hace

- **El tope es una estimación.** El cupo real de un plan no se puede leer: se suma lo que devolvió cada corrida. Antes de
  lanzar se reserva la mediana de las últimas cinco, o `limit.reserveTokens`; si no cabe, para con `limit-reached`.
  Si no cabe ni en un día sin gasto, el mensaje y `ops runs` dicen a cuánto subir el tope: nadie lo sube solo.
- **No frena por su cuenta lo que aprueba una persona**: un push, un merge o un deploy los frenan los guards y los
  permisos que le diste al runner, igual que en cualquier sesión.
- **El registro es de cada máquina**: `planning/.run-log` no se versiona, así que dos máquinas con la misma cuenta no ven
  el gasto de la otra.
