---
caso: 727
titulo: pedido — cargos que despiertan solos por tarea pendiente, con tope de consumo y aprobación humana de lo importante
estado: resuelto
resuelto-en: 0.127.0
prioridad: media
version-detectada: 0.125.1
---

# 727 — Pedido: cargos que despiertan solos por tarea pendiente, con tope de consumo y aprobación humana de lo importante

**🟢 resuelto en 0.127.0** · detectado en 0.125.1 · prioridad **media**: se partió en el plan `docs/plans/autonomous-roles.md` y en un caso por fase, del 742 al 750. Las fases 0 y 1 salen en 0.127.0 y las demás siguen abiertas en sus casos.

## Resumen

Que una empresa active sus cargos organizados como su estructura —departamentos, equipos, cargos— y que trabajen
solos durante el día: tomen lo pendiente, se revisen entre sí y frenen lo que no cumple. Con tres condiciones:

1. **Tope de consumo** que no agote el plan de IA ni le quite cuota a la persona dueña de la cuenta.
2. **Lo importante lo decide un humano**: release, precios, pagos, presupuestos, permisos y lo que sale hacia afuera.
3. **Para cualquier empresa**: Cauce pone el molde y coordina; la instancia declara qué cargos, con qué nivel, con
   qué herramienta, en qué máquina y con qué cuenta. Las funciones y el lanzador los escribe cada empresa a su
   necesidad, y Cauce los coordina igual.

Lo que falta en Cauce, en una línea cada uno: declarar funciones, niveles, máquinas y cuentas; un worker que despierte
por tarea pendiente; un tope de consumo; un registro de eventos; un panel.

## Qué hay hoy en Cauce

Recorrido sobre el fuente de 0.125.1.

**Ya existe y se reutiliza:**

- **Personas, equipos, líderes y roles**: `organization/people.json`, leído por `engine/planning/people.js:3-6` («dice
  de qué equipos es, quién lidera cada alcance y quién cumple cada rol»). El plan de equipos grandes lo define en
  `docs/plans/large-teams.md` §3.
- **Reclamo con máquina**: «Un hito se trabaja desde una sola máquina a la vez. El reclamo del hito dice desde cuál
  (`machine`)» (`docs/plans/large-teams.md` §7).
- **Reclamo viejo**: más de 5 días laborales sin publicación del dueño (`engine/planning/claim-age.js:3-4`), y lo
  suelta quien lidera (`large-teams.md` §7, tabla «Quién escribe qué»).
- **Fases con revisión por otra sesión**: `autobuild` recorre Plan → Critique → WIP → Build → Review → Verify → QA →
  Done (`automatization/workflows/autobuild.js:5`) y tiene `--role build` y `--role review` (`autobuild.js:667`).
- **Recuperación tras interrupción**: `wip/<runner>.md` y el gate de arranque 3 de `template/planning/PROTOCOL.md`
  («verificar los pasos `[x]` en disco y continuar»).
- **53 cargos** en `agents/roles/system/`, con precedencia de los propios en `agents/roles/<slug>`.

**No existe:**

```console
$ grep -rIl -i -E 'max_budget|maxBudget|daily ?tokens|budget' engine automatization --include=*.js
engine/planning/stops.js
engine/core/files.js
```

Las dos coincidencias no son un tope de consumo: `engine/core/files.js:38` es un límite de saltos de enlaces
simbólicos, y `engine/planning/stops.js:34` mapea la parada `budget-low` a `milestone-too-long`.
`template/planning/PROTOCOL.md:220` dice por qué se deprecó: «La lista las nombraba y ningún recorrido las emitía».

Tampoco hay nada que lance un rol sin interfaz por sí mismo: los únicos `claude -p` del motor son comentarios sobre
cómo se comporta un hook cuando no hay diálogo (`engine/hooks/confirm.js:10`, `:36`, `:71`).

## Qué hace hoy una instancia en su lugar

Una instancia sidecar de un equipo de dos personas:

- **Lanzador propio de unas 900 líneas**: lanza en segundo plano con `claude -p --permission-mode acceptEdits
  --allowedTools … --disallowedTools …`, una lista por función, y registra cada lanzamiento.
- **Funciones del ciclo, no cargos**: programador, devolución, crítica, revisor, QA, revisión de seguridad y revisión
  de código. La crítica sólo edita el WIP; el revisor no edita código; QA no reclama; la función que no cierra su
  carril no libera la tarea ni escribe evidencia.
- **Coordinación manual**: una sesión que coordina abre, sigue y cierra las sesiones de cada función; nada despierta
  solo.
- **Cuota medida a mano**: la CLI no expone el cupo semanal (comprobado en Claude Code 2.1.316 y 2.1.332).
- **Costo medido**: una sesión vacía arranca en 63–75 mil tokens después de recortar instrucciones por rol;
  programar una tarea real costó 114 mil.

**Dato externo que condiciona el tope**: con la sesión iniciada con un plan de Claude, `claude -p` y el Agent SDK
salen de los mismos límites de la suscripción; el crédito aparte anunciado para junio de 2026 se pausó. Los planes
Max, Ultra y Team traen créditos mensuales de API desde el 2026-10-07, pero sólo con una API key de la organización de
Console vinculada (artículo de ayuda de Anthropic 15036540, actualizado el 2026-10-30). Por eso la persona y sus
cargos compiten por la misma cuota, y el cupo no se puede leer: hay que contarlo por fuera.

## Fix propuesto

### Modelo

| Concepto | Qué es | Dónde se declara |
|---|---|---|
| Departamento | Una profesión: Tecnología, Marketing, Comercial, Finanzas | Campo del equipo en `people.json` |
| Equipo | Grupo que entrega algo, con un humano que lo lidera | `people.json` (ya existe: `teams`, `leads`) |
| Cargo | Lo que sabe: un contrato `SKILL.md` | Catálogo o `agents/roles/<slug>` (ya existe) |
| Función | Lo que hace en el ciclo: qué fase toma, a cuál deja, con qué nivel | Nuevo, de la instancia |
| Nivel | Perfil de herramientas que aplica el lanzador | Escalones por defecto en Cauce; la instancia ajusta |
| Máquina | Dónde corre una función; modo `encendida` o `intermitente` | Nuevo, de la instancia |
| Cuenta | De qué plan o crédito gasta una máquina, con su tope; una por máquina | Nuevo, sin credenciales |
| Derechos de decisión | Quién aprueba qué | `people.json` → `roles` (ya existe) más una tabla de acciones |

La distinción cargo / función es la que permite que cada empresa tenga sus propios roles: la instancia de arriba
llama «programador» y «revisor» a funciones que se apoyan en cargos del catálogo.

Escalones de nivel por defecto:

| Nivel | Puede |
|---|---|
| 1 · Observa | Leer |
| 2 · Propone | Leer y escribir sólo en planning: inbox, WIP, propuestas |
| 3 · Ejecuta | Código en rama, pruebas, tareas internas |
| 4 · Cierra | Liberar la tarea y escribir evidencia en `done/` |

Lo que pide aprobación humana no entra en ningún escalón: no hay herramienta para hacerlo, sólo para proponerlo.

| Lo hacen solos (reversible e interno) | Propuesta y aprobación humana |
|---|---|
| Investigar, analizar, redactar | Release a producción |
| Crear y mover tareas, épicas candidatas | Precios y descuentos |
| Código en rama, pruebas, PR | Publicar hacia afuera: campañas, correos, redes |
| Borradores de campaña y propuestas comerciales | Pagar, comprar, firmar, subir presupuestos o topes |
| Conciliaciones, reportes, alertas | Activar un cargo, cambiar permisos, borrar datos |

Forma posible de lo nuevo (no definitiva; un archivo por cosa, como pide `large-teams.md` §7 regla 1). Ningún archivo
nuevo se llama `team.json` ni va en `teams/` de la raíz, que Cauce retiró (`engine/cli/instance.js:164-183`):

```text
organization/
├── people.json                       ya existe: personas, equipos (+ departamento), leads, roles
├── machines/<máquina>.json           modo, cuenta, funciones alojadas, persona dueña
├── accounts/<cuenta>.json            runner, tipo (plan | créditos), tope diario, parte para cargos
└── approvals.md                      qué acción pide qué rol de people.json
automatization/
├── functions/<función>.json          cargo, nivel, fase que toma y a cuáles deja, despertar, tope
└── launcher.js                       opcional: el lanzador de la instancia; si falta, el de Cauce
```

```json
{ "role": "software-architect", "level": 2, "takes": "Review", "leaves": ["QA", "Build"],
  "wakeOn": ["task", "returned"], "tools": { "allow": ["Agent"], "deny": [] },
  "limit": { "runsPerDay": 8, "turnsPerRun": 80 } }
```

`check` valida: cada función en una sola máquina, cada máquina con cuenta, cada cargo referido existente, cada equipo
con quien lo lidere, y ningún nivel con una acción de la columna humana.

### Fases

**Fase 0 — Modelo y contrato.** Los esquemas de arriba y el contrato entre Cauce y el lanzador de una instancia:
entrada (función, tarea, máquina, cuenta) y salida (exit code, fase en que dejó el WIP, tokens consumidos, motivo de
parada del vocabulario de `PROTOCOL.md`). Sale cuando la declaración de una instancia real pasa `check` y `check`
rechaza una función en dos máquinas y un nivel con una acción humana.

**Fase 1 — Registro y tope.** Antes de que nada despierte solo:
- registro de eventos local por máquina (JSONL fuera de git): `started`, `finished`, `interrupted`, `returned`,
  `blocked`, `limit-reached`, `guard-stopped`, con función, tarea, cuenta, tokens y motivo;
- contador por función y por cuenta, alimentado por los tokens que devuelve el lanzador;
- reserva por corrida: antes de lanzar se aparta un estimado (por defecto la mediana de las últimas corridas de esa
  función); si no cabe, no se lanza, y la corrida en curso termina aunque se pase;
- prioridad humana: las funciones usan como máximo la parte declarada del tope diario de la cuenta.

Sale cuando, con un tope bajo a propósito, la segunda corrida queda rechazada con `limit-reached` y el registro lo
muestra. Es lo que `budget-low` nombraba y nunca emitió.

**Fase 2 — Worker intermitente (`ops work`).** Al prender la máquina:
1. trae lo nuevo de la instancia;
2. retoma el WIP activo de cada función de esta máquina, verificando en disco los pasos marcados;
3. muestra lo vencido de `RECURRING.md` para promoción humana, sin promoverlo;
4. arma la cola: tareas promovidas cuya fase siguiente toma una función de esta máquina, en el orden del backlog salvo
   prioridad explícita;
5. por cada tarea comprueba el tope, reclama con la máquina, llama al lanzador, registra y deja la tarea en la fase
   siguiente;
6. sigue hasta vaciar la cola o llegar al tope.

La tarea reclamada por una máquina que no vuelve usa el reclamo viejo que ya existe (`claim-age.js`) y la regla de
quien lidera. Sale cuando apagar a mitad de una tarea y volver a prender la continúa sin repetir trabajo, y una tarea
devuelta por el revisor despierta al programador en la misma vuelta.

**Fase 3 — Piloto en una instancia real.** Dos semanas con el lanzador de esa instancia adaptado al contrato, en modo
intermitente. Se mide: tokens por tarea cerrada y por función, parte de la cuota diaria que usaron las funciones,
devoluciones por tarea, interrupciones retomadas bien y mal, reclamos huérfanos, horas humanas por tarea, paradas por
guard y por tope. Sale con una decisión fechada de seguir, ajustar o parar, y con los topes por defecto.

**Fase 4 — Lanzador de referencia.** Para la instancia sin lanzador propio: aplica el perfil de herramientas del
nivel, pasa el contrato del cargo y `ops context`, y registra tokens. Puede ser `autobuild --role` extendido o una
pieza aparte. Incluye funciones por defecto que mapean `flows/system/product-development` a fases, y adaptadores para
los runners que expongan herramientas permitidas y consumo. Sale cuando una instancia nueva cierra una tarea sin
código propio.

**Fase 5 — Frenos en la herramienta.** Por cada acción de la columna humana, un mecanismo que la impide: la función no
tiene la credencial o un guard bloquea la herramienta. Una cola de aprobaciones donde la propuesta espera con su
evidencia al rol de `people.json` que aprueba. Y un caso adversarial por acción, calibrado: rompiendo el freno a
propósito, el caso se pone rojo por eso. Base: los guards de escritura por MCP y de acciones destructivas.

**Fase 6 — Máquina siempre encendida (`ops work --watch`).** Consulta la instancia cada pocos minutos y despierta
cuando entra una tarea o vuelve una devolución. La máquina es dedicada y nunca un ambiente con acceso a producción.
Opcional por instancia: una tarea que espera a una máquina intermitente la toma la encendida pasado un plazo. Falta
verificar cómo se sostiene iniciada la sesión de un plan sin nadie delante.

**Fase 7 — Panel (`ops board`).** Página local de sólo lectura sobre planning y el registro: organigrama con el estado
de cada función, qué tarea tiene y desde cuándo, consumo contra tope, devoluciones y frenos con su motivo, y lo que
espera a un humano (inbox por promover, aprobaciones, acciones humanas, reclamos huérfanos).

**Fase 8 — Otros departamentos.** Uno por vez, con un recorrido con *exit gates* cada uno: campaña, propuesta y
precio, cierre de mes. Los cargos ya están en el catálogo (growth-marketer, content-specialist, sales-representative,
customer-success-manager, financial-controller, accounting-specialist, treasury-analyst). Integraciones nuevas con
escritura apagada por defecto.

**Fase 9 — Con disparador.**

| Mejora | Disparador |
|---|---|
| Ver quién está activo en toda la empresa: un servicio que guarde sólo lo efímero | Más de dos máquinas activas a la vez |
| Unidades de negocio | Una empresa con más de un producto o país con resultado propio |
| Oficina animada sobre el registro | Pedido explícito |

```text
F0 ──► F1 ──► F2 ──► F3 piloto ──┬──► F4 ──┐
                                 ├──► F5 ──┼──► F8 ──► F9
                                 ├──► F6   │
                                 └──► F7 ──┘
```

## Tradeoffs

- **Compite por cuota con la persona.** Con un plan, cargos y persona gastan del mismo cupo, que no se puede leer. El
  tope es una estimación; si es generoso, la persona se queda sin cuota a media tarde. La fase 3 existe para medirlo.
- **Un contrato de lanzador es API pública** (`docs/public-api.md`): cambiarlo después rompe los lanzadores de las
  instancias.
- **Se superpone con el plan de equipos grandes**: personas, equipos, líderes, máquina en el reclamo y reclamo viejo
  ya están ahí. Este pedido supone ese modelo y no lo duplica; si ese plan cambia, éste se ajusta.
- **La declaración de máquinas y cuentas versionada** dice qué máquina corre qué. No lleva credenciales ni rutas
  locales, pero sí nombres de máquinas.
- **Más superficie de guards**: los frenos de la fase 5 son guards nuevos, cada uno con su costo en falsos positivos.

## Contexto de descubrimiento

Una sesión fuera de Cauce estudió cómo hacer que los cargos de una empresa operen solos. Se revisaron productos y
orquestadores existentes y se descartó usar uno como base: su presupuesto cuenta sólo dólares y con suscripción
registra cero, y traía una segunda fuente de verdad junto a `planning/`. Se tomaron tres ideas: la reserva por
corrida, las etapas de revisión que excluyen al ejecutor y el reclamo atómico. Después se recorrió una instancia
sidecar que ya hace a mano buena parte de esto. Las decisiones de diseño (2026-12-05 al 2026-12-13) las tomó quien
aprueba:
- una cuenta por persona, y única de la máquina donde corre;
- despertar por tarea y no por hora, en dos modos de máquina;
- cola con prioridad bajo tope por función y por día;
- retomar desde donde quedó;
- la persona primero en la cuota;
- un nivel es un perfil de herramientas;
- lo importante, siempre humano.

## Relacionados

- `docs/plans/large-teams.md`: el modelo de personas, equipos, reclamos con máquina y reclamos viejos que este pedido
  supone.
- `budget-low` deprecada (`engine/planning/stops.js:34`, `template/planning/PROTOCOL.md:220`): la fase 1 le daría
  quien la emita, o un nombre nuevo.

## Cierre

**Se partió, y no se construyó entero** (R17): son nueve fases con vidas distintas, y la persona decidió el 2026-12-15
el alcance de la primera tanda. Tres decisiones, escritas en la sección 2 del plan:
- el plan y las fases 0 y 1, y el resto espera a que la 1 esté medida;
- el tope se cuenta con los tokens que devuelve el lanzador, contra un tope diario por cuenta, con reserva;
- Cauce fija el contrato y la instancia trae su lanzador, y el de referencia va después del piloto.

**En qué se partió**, cada pieza con su unidad:

| Del Fix del 727 | Lo lleva |
|---|---|
| Fase 0: modelo y `check` | 742, resuelto en 0.127.0 |
| Fase 1: registro, contador, reserva y prioridad humana | 743, resuelto en 0.127.0 |
| Fase 2: `ops work` | 744 |
| Fase 3: piloto | 745 |
| Fase 4: lanzador de referencia | 746 |
| Fase 5: frenos y aprobaciones | 747 |
| Fase 6: `ops work --watch` | 748 |
| Fase 7: `ops board` | 749 |
| Fase 8: otros departamentos | 750 |
| Fase 9: con disparador | El plan, §7, con su tabla de disparadores; sin caso hasta que uno ocurra |

**Lo que cambió respecto del Fix, y por qué:**
- Las funciones van en `organization/functions/` y no en `automatization/`: `organization/` es del proyecto y
  `upgrade` no la toca.
- La máquina no lista sus funciones; cada función nombra su máquina. Así el hecho vive en un solo lugar, y «una
  función en dos máquinas» no se puede escribir: `check` rechaza una lista.
- El contrato no recibe la máquina ni la cuenta: Cauce las deduce de la declaración y del id de la máquina.
- La salida de la fase 0 pedía que pasara `check` la declaración de una instancia real. Las instancias de otros
  proyectos no se tocan desde esta sesión, así que el 742 la probó con una de ejemplo, y la real va con el piloto
  (745).
- «`check` rechaza un nivel con una acción humana» no tiene sentido mientras un nivel sea un número sin herramientas:
  ninguno puede llevarla. Va al 747, con los frenos.

**Lo que el 742 y el 743 no construyeron** va en la sección «Lo que trae del 727» de cada caso:
- 744: `wakeOn`, los eventos `returned`, `blocked` y `guard-stopped`, `RECURRING.md` y el equipo sin quien lo lidere;
- 745: horas humanas por tarea y la declaración real;
- 746: `tools`, `turnsPerRun`, ajustar los niveles, `launcher.js` y los adaptadores de runner;
- 747: `approvals.md`, el nivel con acción humana y la base de guards que ya existe;
- 749: el organigrama;
- 748: la toma pasado un plazo y el candado de `ops runs`;
- 750: el departamento en `people.json`.

**Los Tradeoffs** quedaron en el plan, §8: la cuota compartida (medirla es del 745), el contrato como API pública
(declarado en `docs/public-api.md`), la superposición con equipos grandes (el plan se apoya en él y se ajusta si cambia), las
máquinas versionadas (el id ya es público por el reclamo) y los guards nuevos (747).

**Sin probar:** todo lo que viene después de la fase 1, que vive en sus casos.

### Lista de cierre

1. hecho: la línea de base de lo construido está en el 742 y el 743. La de este caso es su propio «Qué hay hoy».
2. hecho: en la rama `fix/cases-740-to-727`.
3. hecho: en el 742 y el 743, rojo antes y verde después.
4. hecho: en el 742 y el 743, una mutación declarada cada uno, en rojo.
5. no aplica: no quita nada.
6. hecho: en el 742 y el 743, un banco instalado.
7. hecho: en el 743, corridas reales de `claude -p`.
8. hecho: en el 743, la prueba real repetida después del último cambio.
9. hecho: en el 742 y el 743, dos de cada uno.
10. hecho: cada pieza del Fix tiene su unidad, en la tabla de arriba y en «Lo que trae del 727».
11. hecho: revisión independiente del código del 742 y el 743, y un subagente de contraste sobre los tres cierres. El
    contraste encontró siete cosas que corregir y todas se corrigieron: la forma de `finish` en el CHANGELOG, la cuenta
    de pruebas del 743, este Tradeoff, la declaración real, los adaptadores de runner, las horas humanas y la cola de la
    fase 2. También entraron sus opinables: la prueba del día, `--usage` opcional en la ayuda y en `docs/public-api.md`,
    la tabla de lo que hacen solos y los detalles del 747 y el 749.
12. hecho: en el 742 y el 743.
13. hecho: `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 npm run ci` con todo stageado, exit 0.
14. hecho: recorre el Fix entero, el modelo, las fases 0 a 9, la forma propuesta y los cinco Tradeoffs, con dónde
    quedó cada uno.
15. hecho: nombra lo corrido y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.127.0`; la entrada del CHANGELOG es la del 742 y el 743.
