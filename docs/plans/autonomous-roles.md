# Plan: cargos que trabajan solos por tarea, con tope y aprobación humana

Estado: **en construcción**. Sale del pedido del caso 727. Las decisiones de diseño de la sección 2 las tomó quien
aprueba entre el 2026-12-05 y el 2026-12-15. Las fases 0, 1 y 2 están construidas y salieron en 0.127.0 (casos
742, 743 y 744). La 3, el piloto, se mide al menos hasta el 2027-01-07 (745); las demás tienen su caso, del 746 al 750.

## 1. Para qué

Que una empresa declare sus cargos como su estructura —equipos, funciones, máquinas y cuentas— y que esas funciones
tomen lo pendiente, se revisen entre sí y frenen lo que no cumple, sin que una persona abra cada sesión. Con tres
condiciones que no se negocian:

1. **Un tope de consumo** que no agote el plan de IA ni le quite cuota a la persona dueña de la cuenta.
2. **Lo importante lo decide una persona**: release, precios, pagos, presupuestos, permisos y lo que sale hacia
   afuera.
3. **Para cualquier empresa**: Cauce pone el molde, el contrato y la coordinación; el lanzador lo escribe cada
   instancia a su necesidad.

Se apoya en el plan de equipos grandes (`docs/plans/large-teams.md`), y no lo duplica. Ya existen ahí:
- personas, equipos, líderes y roles (`organization/people.json`, §3);
- el reclamo con máquina (§7);
- el reclamo viejo que suelta quien lidera.

## 2. Decisiones

| Decisión | Qué se eligió | Fecha |
|---|---|---|
| Alcance de la primera tanda | Este plan y las fases 0 y 1. Las demás esperan a que la 1 esté medida | 2026-12-15 |
| Cómo se cuenta el tope | Con los tokens que devuelve cada corrida, contra un tope diario declarado por cuenta, con reserva antes de lanzar. Es una estimación y lo dice | 2026-12-15 |
| Quién lanza | Cauce fija el contrato y la instancia trae su lanzador. El de referencia (fase 4) va después del piloto | 2026-12-15 |
| Cuenta | Una por persona, y única de la máquina donde corre | 2026-12-05 al 13 |
| Cuándo despierta | Por tarea pendiente, no por hora, en dos modos de máquina | ídem |
| Prioridad | La persona primero en la cuota; las funciones usan sólo la parte declarada | ídem |
| Cola | En el orden del backlog salvo prioridad explícita, bajo el tope por función y por día | ídem |
| Interrupción | Se retoma desde donde quedó, verificando en disco lo marcado como hecho | ídem |
| Nivel | Un perfil de herramientas; lo que pide aprobación humana no está en ningún nivel | ídem |

## 3. Lo que se mide antes y lo que lo desmiente (R20)

La fase 1 existe para medir antes de que nada despierte solo. Su hipótesis: **la reserva por mediana deja afuera la
corrida que no cabe antes de lanzarla**. Lo que la desmiente es que, con un tope bajo a propósito, la segunda corrida
se lance igual, o que el registro no muestre por qué no se lanzó. La fase 3 (piloto) mide lo demás: si el tope
estimado protege de verdad la cuota de la persona.

El dato que lo condiciona, **verificado** el 2026-12-15 con Claude Code 2.1.348: `claude -p --output-format json`
devuelve `usage` con `input_tokens`, `output_tokens`, `cache_read_input_tokens` y `cache_creation_input_tokens`,
además de `total_cost_usd`, `num_turns` y `subtype`. El cupo restante del plan no se puede leer desde la CLI: eso dice
el pedido del 727, comprobado en 2.1.316 y 2.1.332, y queda como dato de la instancia.

## 4. El modelo

| Concepto | Qué es | Dónde se declara |
|---|---|---|
| Equipo | Grupo que entrega algo, con quien lo lidera | `organization/people.json` (ya existe) |
| Cargo | Lo que sabe: un contrato `SKILL.md` | El catálogo, o `agents/roles/<slug>` (ya existe) |
| Función | Lo que hace en el ciclo: qué fase toma, a cuáles deja, con qué nivel y qué tope | `organization/functions/<función>.json` |
| Máquina | Dónde corre una función, y en qué modo | `organization/machines/<máquina>.json` |
| Cuenta | De qué plan o crédito gasta una máquina, con su tope | `organization/accounts/<cuenta>.json` |

Las tres carpetas nuevas van en `organization/`, que es del proyecto. No van en `automatization/`, que es del
toolkit: ahí `upgrade` pasaría por encima. Y ningún archivo se llama `team.json` ni va en `teams/` de la raíz, que
Cauce retiró. Un archivo por cosa, como pide `large-teams.md` §7, regla 1: dos personas que declaran funciones
distintas no chocan.

**La máquina** se nombra con el id que ya genera `engine/config/machine.js` y guarda `ops.config.local.json`. Es el
mismo que el reclamo publica, así que declararla no publica nada nuevo. No es el `hostname`. `ops machine` lo
muestra, y lo crea si la máquina todavía no tiene (caso 759).

```json
// organization/machines/<id>.json
{ "mode": "intermittent", "account": "ana-plan", "owner": "ana" }
```

```json
// organization/accounts/<cuenta>.json — sin credenciales
{ "runner": "claude", "kind": "plan", "dailyTokens": 40000000, "share": 0.4, "owner": "ana" }
```

```json
// organization/functions/<función>.json
{ "role": "software-architect", "level": 2, "takes": "Review", "leaves": ["QA", "Build"],
  "machine": "<id>", "limit": { "runsPerDay": 8, "reserveTokens": 4000000 } }
```

`runner` y `kind` de la cuenta quedan libres: los lee el lanzador, no Cauce. `share` es la parte del tope diario que pueden usar las funciones; el resto es de la persona. Una cuenta sin `dailyTokens` ni `share` no tiene tope (caso 778). `reserveTokens` es lo
que se aparta antes de la primera corrida de una función, cuando todavía no hay mediana.

**Los niveles**, fijos en Cauce:

| Nivel | Puede |
|---|---|
| 1 · Observa | Leer |
| 2 · Propone | Leer, y escribir sólo en planning: inbox, WIP, propuestas |
| 3 · Ejecuta | Código en rama, pruebas, tareas internas |
| 4 · Cierra | Liberar la tarea y escribir evidencia en `done/` |

Lo que pide aprobación humana —release, precios, pagos, presupuestos, permisos, publicar hacia afuera, activar un
cargo, borrar datos— no está en ningún nivel: no hay herramienta para hacerlo, sólo para proponerlo. Los frenos en la
herramienta son la fase 5.

| Lo hacen solos (reversible e interno) | Propuesta y aprobación humana |
|---|---|
| Investigar, analizar, redactar | Release a producción |
| Crear y mover tareas, épicas candidatas | Precios y descuentos |
| Código en rama, pruebas, PR | Publicar hacia afuera: campañas, correos, redes |
| Borradores de campaña y propuestas comerciales | Pagar, comprar, firmar, subir presupuestos o topes |
| Conciliaciones, reportes, alertas | Activar un cargo, cambiar permisos, borrar datos |

## 5. El contrato con el lanzador

Es API pública desde que se publica (`docs/public-api.md`): cambiarlo después rompe los lanzadores de las
instancias. Por eso es chico.

**Antes de lanzar**, el lanzador o el worker corre `ops runs start <ops-root> --function <f> [--task <t>]`. Hace tres
cosas:
1. Mira el tope de la cuenta y de la función con lo que ya se gastó hoy.
2. Si la reserva no cabe, escribe `limit-reached` en el registro y sale con 1: no se lanza.
3. Si cabe, escribe `started` y devuelve el id de la corrida; con `--json`, `{ run, reserve, used, budget }`.

En una cuenta sin tope no compara ni pide reserva: `budget` es `null`, y el máximo de corridas por día de la función
sigue frenando (caso 778).

Una declaración que `check` rechaza no lanza ninguna función, aunque el error sea de otra: el tope sale de ella, y
frenar todo hace que se corrija en vez de convivir. La función de otra máquina, o una máquina sin id, sale con 2.

**Después**, `ops runs finish <ops-root> <id> --exit <n> [--phase <fase>] [--stop <motivo>] --usage <archivo>`.
`--usage` es el JSON que devolvió el runner; de Claude se suman los cuatro campos de cada modelo de `modelUsage`, que
incluye a los subagentes, o los de `usage` si no viene (`usage` los deja afuera: en las corridas reales del caso 744
contó entre la cuarta y la cuadragésima octava parte de lo gastado). Escribe `finished`, o
`interrupted` si el exit no es 0 o viene `--undelivered` —salió bien y no entregó la tarea (caso 776)—, con los tokens.
El motivo sale del vocabulario de paradas de `PROTOCOL.md`. Un
runner que murió sin dejar JSON —matado, sin memoria, la máquina apagada— se cierra con exit distinto de 0 y sin
`--usage`: queda `interrupted` con la reserva como lo gastado —`null` si no la había— y `estimated: true`.
Sin eso su reserva pesaría hasta el fin del día. Un JSON sin `input_tokens` ni `output_tokens` se rechaza: valdría 0, y con la mediana en 0 la reserva
dejaría de frenar.

**La reserva** es la mediana de los tokens de las últimas corridas terminadas de esa función, o `reserveTokens` si
todavía no hay ninguna. Una corrida que ya empezó termina aunque se pase: cortarla a mitad deja un WIP a medias, que
es peor que pasarse una vez. Una reserva mayor que el tope entero no cabe ningún día: `runs start` y `ops runs` lo dicen
con el número que hace falta, y el tope lo sube una persona (caso 777).

`ops runs <ops-root> [--json]` muestra lo gastado hoy por cuenta y por función contra su tope, y las últimas paradas.

## 6. El registro

`planning/.run-log`, un JSON por línea, local a la máquina y fuera de git, como `.verify-log` y `.push-log`: lo que
corrió en una máquina se pregunta en esa máquina. Cada línea lleva `at`, `day`, `event`, `function`, `machine`,
`account` y `task`. `started` suma `run` y `reserve`; `finished` e `interrupted`, `run`, `tokens`, `exit`, `phase`,
`stop` y, si se estimó, `estimated`; `limit-reached`, `reserve` y `reason`. `day` es el de la zona de la instancia y el
de cuando terminó la corrida: lo gastado pesa sobre el día en que se gastó. Los eventos son `started`, `finished`,
`interrupted` y `limit-reached`; la fase 2 suma `returned` y `blocked`. `guard-stopped` queda para la fase 5: un
guard frena dentro de la corrida y el worker no lo ve.

## 7. Qué construir, por fases

**Fase 0 — El modelo (caso 742).** Las tres carpetas y lo que `check` valida:
- cada función en una sola máquina, y la máquina existe;
- cada máquina con una cuenta que existe;
- cada cargo referido existe en el catálogo o en `agents/roles/`;
- el nivel está entre 1 y 4;
- la fase que toma y las que deja son fases del ciclo;
- `share` está entre 0 y 1, y los topes son números positivos; `dailyTokens` y `share` van los dos o ninguno (caso 778);
- el dueño de una máquina o una cuenta está en `people.json`.

Sale cuando una declaración de ejemplo pasa `check` —la de una empresa real llega con el piloto (745)— y `check` rechaza una función en una máquina que no existe, una
función con nivel 5 y una cuenta con `share` 1,5.

**Fase 1 — Registro y tope (caso 743).** `ops runs start`, `finish` y el listado, con el registro de la sección 6.
Sale cuando, con un tope bajo a propósito, la segunda corrida queda rechazada con `limit-reached` y el registro lo
muestra. Es lo que `budget-low` nombraba y nunca emitió. `limit-reached` es un evento del registro; como parada del
vocabulario de `PROTOCOL.md` entra con la fase 2, que es la que para por él, porque `autobuild-stops.test.js` exige
que cada parada de la lista la emita algún recorrido. `budget-low` sigue deprecada.

**Fase 2 — Worker intermitente, `ops work` (caso 744).** Al prender la máquina:
1. trae lo nuevo;
2. retoma el WIP de sus funciones;
3. arma la cola con las tareas cuya fase siguiente toma una función de esta máquina, en el orden del backlog salvo
   prioridad explícita;
4. por cada una, `runs start`, reclama, lanza, `runs finish`, y la deja en la fase siguiente;
5. sigue hasta vaciar la cola o llegar al tope.

Sale cuando apagar a mitad de una tarea y volver a prender la continúa sin repetir trabajo, y una tarea devuelta por
quien revisa despierta a quien programa en la misma vuelta. Construida en 0.127.0 para las funciones que toman `Ready`
y `Review`, con el lanzador en `work.launch` de `ops.config.json`; el diseño, en el caso 744. El pedido va donde
la lista diga `{prompt}`, que se pone antes de las banderas que aceptan varios valores, o al final (caso 760).

**Fase 3 — Piloto (caso 745).** Dos semanas en una instancia real, con su lanzador adaptado al contrato. Mide tokens
por tarea cerrada, la parte de la cuota que usaron las funciones, devoluciones, interrupciones y paradas. Sale con una
decisión fechada y los topes por defecto.

**Fase 4 — Lanzador de referencia (caso 746)**, para la instancia sin lanzador propio.

**Fase 5 — Frenos en la herramienta (caso 747)**: cada acción de la columna humana con un mecanismo que la impide, y
una cola de aprobaciones.

**Fase 6 — Máquina siempre encendida, `ops work --watch` (caso 748).**

**Fase 7 — Panel, `ops board` (caso 749)**, de sólo lectura.

**Fase 8 — Otros departamentos (caso 750)**, uno por vez.

**Fase 9 — Con disparador**, sin caso hasta que el disparador ocurra:

| Mejora | Disparador |
|---|---|
| Ver quién está activo en toda la empresa | Más de dos máquinas activas a la vez |
| Unidades de negocio | Una empresa con más de un producto o país con resultado propio |
| Oficina animada sobre el registro | Pedido explícito |

## 8. Tradeoffs

- **Compite por cuota con la persona.** El tope es una estimación, porque el cupo no se puede leer. Si es generoso,
  la persona se queda sin cuota a media tarde; la fase 3 existe para medirlo.
- **El contrato es API pública**, y por eso entra chico.
- **Se apoya en el plan de equipos grandes**: personas, equipos, líderes y reclamo con máquina vienen de ahí. Si ese
  plan cambia, éste se ajusta.
- **Las máquinas y las cuentas versionadas** dicen qué máquina corre qué. No llevan credenciales ni rutas, y el id de
  la máquina ya es público por el reclamo.
- **Más superficie de guards** en la fase 5, cada uno con su costo en falsos positivos.
- **Dos `start` a la vez pueden reservar sobre el mismo saldo**: leen el registro y escriben sin candado. Con el worker
  secuencial de la fase 2 no pasa —40 `start` en paralelo dieron exactamente el tope en tres tandas—; se reabre con
  `--watch` (748) o con dos lanzadores en la misma máquina.
- **La reserva de una corrida que cruza la medianoche deja de contar a las 00:00**, porque el día nuevo empieza sin
  ella; lo gastado sí cae en el día en que terminó.
