---
caso: 611
titulo: una acción humana urgent para otra persona no existe, ni sale sola en el fin de turno
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 611 — Nadie lee `for:` ni `urgent:` de una acción humana, y una que bloquea a otra persona espera al cierre del día

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: es «las `urgent` en el fin de turno» del punto 8 de la fase
1c del plan de equipos grandes (`docs/plans/large-teams.md:625-627`; §5, `:209-212`; §8, `:424` y `:432-435`). No es
alta porque, con el 610, una acción para otra persona sale a más tardar en el cierre del día. Lo que cuesta es esa
espera, que puede ser de horas para quien está bloqueado.

## Resumen

§5 y §8 dicen que una acción humana para otra persona va en `human/` de un alcance compartido, con `for:` (la clave de
una persona o un rol del registro), y que `urgent: true` la saca en el momento: «el fin de turno revisa lo pendiente y,
si hay una `urgent` para otra persona o rol, publica en ese momento». Además, `ops context` muestra cuántas `urgent`
puso cada persona en la semana. Hoy no existe nada de eso:

- el lector de acciones humanas no conoce los dos campos, y `check` tampoco;
- el formato que se le dicta al agente no los nombra;
- nada publica una `urgent`;
- quien la recibe no ve que es para él ni que es urgente.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610). `ana`
escribe `teams/pagos/human/ana.permiso.md` con este frontmatter:

```
task: cobrar
status: pendiente
origin: manual
for: beto
urgent: true
```

y una línea de cuerpo.

## Síntoma

```
$ ana: ops tasks sync
✓ el árbol de tareas ya estaba al día
(exit 0)
bare tasks se movió: false
$ ana: ops check (líneas de human/)
(ninguna)
(exit 0)
$ ana: ops tasks sync --now
✓ publicado en el árbol de tareas: 786b45e8, 1 ruta(s)
(exit 0)
$ beto: ops context (HUMAN/urgent)
HUMAN  cobrar: Darle a ana acceso a la cuenta de pagos. Se desbloquea con el acceso.
(exit 0)
```

La `urgent` no sale sola. `check` no dice nada de los dos campos. `beto` la ve, después de un `--now` a mano, como
cualquier otra acción humana de su equipo, sin que diga que es para él. Que `ops human` no la liste en ninguna de las
dos máquinas es otro defecto, el 623.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/planning/human-actions.js:42-46`: el lector arma `task`, `status` y `origin`, y nada más.
- `automatization/shared/human.js:4` y `:8-13`: `humanWhere` es `${planning}/human/`, y `humanForm` dicta «un
  frontmatter de tres campos». Una acción para otra persona no tiene forma de escribirse.
- `engine/planning/publishable.js:90-93`: `for` se lee sólo para la excepción «sólo `status`» de quien la recibe.
- Ningún hook ni comando publica por una `urgent`: lo que publica es `claim`, `done` cuando alguien espera, y `--now`
  (casos 592, 593 y 598).

## Fix propuesto

Lo decidido (§14, 2026-11-23, «Una acción humana para otra persona sale en el momento sólo si la bloquea»):

1. **Los dos campos se leen y se validan.** `human-actions.js` lee `for` y `urgent`. `tree-check.js` comprueba lo
   siguiente:
   - `for` es la clave de una persona o un rol del registro; si no lo conoce, es aviso, como un `owner` desconocido
     (§3);
   - `urgent: true` sólo vale con `for` de otra persona o rol, y en `teams/` o `global/`;
   - una `urgent` en `people/<yo>/` o para uno mismo es error de quien la escribió, porque no bloquea a nadie y
     dispararía un commit.
2. **El fin de turno y el fin de sesión la publican en el momento.** El hook del 615 mira si hay una `urgent` propia sin
   publicar, y si la hay publica sin esperar los 30 minutos ni la espera al azar, con `reason: 'waits'` (y el sufijo del
   612). La función que decide va junto a la de `due` del 610: `urgentPending(tree, me)`. **`due` también la mira**,
   así que un `ops tasks sync` a mano publica una `urgent` pendiente aunque no sea la hora de cierre.
3. **Quien la recibe ve que es para él:** `HUMAN  cobrar: … (para vos, urgente)`. Lo mismo si `for` es un rol suyo,
   con el nombre del rol.
4. **`ops context` muestra cuántas `urgent` puso cada persona en los últimos 7 días**, contadas del `git log` del árbol:
   archivos `*/human/<persona>.*.md` agregados con `urgent: true`. Una línea por persona con más de cero, en el resumen
   del final (§8, `:434-435`).
5. **El formato que se le dicta al agente**, en modo de tareas, dice dónde va una acción para otra persona (el `human/`
   del equipo o lo global, con el prefijo propio) y los dos campos, y que `urgent` es sólo para lo que bloquea.

Sin la clave `tasks`, `humanForm` dicta lo de hoy y el lector ignora campos que no existen.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| el hook no mira las `urgent` | «una `urgent` para beto sale en el primer fin de turno, aunque no hayan pasado 30 minutos» |
| `due` no mira las `urgent` | «un `ops tasks sync` a mano antes del cierre publica la `urgent` pendiente» |
| la `urgent` espera al azar | la misma, midiendo que sale antes de la espera |
| una `urgent` para uno mismo publica | «una `urgent` sin `for` ajeno es error y no dispara nada» |
| `HUMAN` no la marca | «beto ve (para vos, urgente)» |
| el conteo semanal cuenta a todas las personas como una | «dos `urgent` de ana y una de carla dan dos líneas» |
| `humanForm` del árbol no nombra `for` | la de `autobuild-tree.test.js` que mira el prompt con árbol |

## Decisiones

Ninguna queda para la persona:

- **El agente puede marcar `urgent` por su cuenta. Lo decidió el plan:** §8 dice que las escribe el agente (`:432-433`),
  y la decisión del 2026-11-23 pone el conteo semanal como freno.

- **Se decidió acá:** el conteo sale del `git log` del árbol y no de un campo de fecha en el archivo. El commit ya tiene la
fecha, y un campo más sería algo que el agente tendría que escribir bien.

**Un hueco del plan, anotado:** §8 dice que las acciones humanas las escribe el agente «y `ops human` a mano»
(`:432-433`). Pero `ops human` sólo lista (`engine/cli/planning.js:427-436`), así que una persona sin agente no tiene
comando para escribir una `urgent`: la escribe como archivo, con la forma del paso 5. Este caso no suma un comando que
escriba. Se corrige la frase del plan.

**Se puede partir al construir**, si conviene:

- (a) leer y validar los campos, el `para vos` y `humanForm`, que no dependen del 615;
- (b) publicar en el fin de turno y el conteo semanal, que sí dependen.

Hoy son cinco condiciones, en el umbral de R17.

## Tradeoffs

- **Commits de más**: cada `urgent` es un commit. §2 (punto 4) midió la mediana de 2 por persona con 1 de cada 10
  urgentes, y 205 por día con 3 de cada 10, por encima del tope. La tasa real se mide en el piloto (§14, abiertas).
- **Un rol en `for`**: la acción le llega a quien tenga el rol en su registro local, que puede estar atrás (§3, «un
  `owner` que el registro no conoce es aviso»).
- **Retroceso posible**: el lector de acciones humanas lo usan `check`, `context` y el guard `planning-drift`. Un campo
  más no cambia lo que ya leían, y se comprueba con `human-actions.test.js` en verde y la salida de `check` sin la clave
  lado a lado.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 615, el disparo de fin de turno, del que depende; 610, la función que decide publicar, al lado de la cual vive ésta.
- 612, el sufijo `(someone waits)` que también lleva este commit.
- 613 (cierre del 2026-11-30): el conteo semanal de `urgent` puede reusar `published` de `engine/cli/tasks-pace.js:45`,
  que lee y clasifica los commits publicados de los últimos días; hoy no se exporta, y hay que exportarlo.
- 623, `ops human` no lista el árbol: quien recibe una `urgent` la tiene que poder listar.
- 569, los workflows que escriben acciones humanas en el alcance de la persona.
- 610 (construido el 2026-11-30, todavía `abierto`): `due` es pura y vive en `engine/cli/tasks-state.js:70`,
  `due({ now, closing, closedOn, pendingSince })`; la llama `closing()` (`engine/cli/tasks-closing.js:28`), que publica
  con `reason: 'closing'`. Lo pendiente que mira sale de `outgoing` (`engine/cli/tasks-publish.js:386`), y con un commit
  local que no puede salir el cierre no se intenta. Una `urgent` que `due` mire entra por ahí, y publica con `waits`.
- 615 (construido el 2026-11-30, todavía `abierto`): el lanzador deja el punto donde entra la `urgent`,
  `urgentPending` en `engine/hooks/sync-launch.js:24`, que hoy devuelve que no hay ninguna. Con una pendiente, el fin de
  turno lanza aunque no hayan pasado 30 minutos. La prueba de la tabla del 615 «con una `urgent` pendiente, el fin de
  turno lanza aunque no pasaron 30 minutos» se movió acá, junto a la de `test/cli/tasks-launch.test.js:122`.
