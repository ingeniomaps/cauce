---
caso: 602
titulo: un hito reclamado no dice desde qué máquina se trabaja, y no hay --here para cambiarla
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 602 — El reclamo de un hito no lleva `machine`, así que nada impide trabajarlo desde dos máquinas a la vez

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: es parte del punto 7 de la fase 1b del plan de equipos grandes
(`docs/plans/large-teams.md`, §7, §13 y la decisión de §14 «un hito se trabaja desde una máquina a la vez»), pero se
entrega después del 592 sin dejarlo sin sentido, y lo que cuida afecta sólo a quien trabaja el mismo hito desde dos
máquinas propias: no pierde trabajo de otra persona. Sube a alta si el piloto empieza con gente que trabaja desde dos
máquinas.

Partido del 592 (R17), junto con qué identifica a una máquina (decidido, ver «Decisiones»), que comparte con `notes/<máquina>.md`.

## Resumen

§7 dice que «un hito se trabaja desde una sola máquina a la vez»: el reclamo de un hito compartido (`claims/<hito>.md`,
que construye el 592) lleva desde qué máquina se hizo, reservar una tarea de ese hito desde otra máquina se niega, y
`ops claim <hito> --here` lo pasa a la máquina actual y lo publica en el momento. Hoy no hay reclamo de hito (592), ni
campo `machine`, ni `--here`, ni un identificador de máquina en ningún lado.

## Reproducción

Desde la raíz del checkout de Cauce, motor de `feat/large-teams` en `56245dc6`:

```
$ grep -rn "machine" engine/config/paths.js engine/planning/view.js engine/cli/claims.js; echo "exit=$?"
exit=1
$ grep -rln "'--here'\|\"--here\"" engine/; echo "exit=$?"
exit=1
```

Ni la configuración local, ni la vista, ni `ops claim` nombran una máquina, y ningún comando del motor lee `--here`.

Y la reserva que escribe hoy `ops claim` sobre la receta del banco del 592 (`people/ana/claims/<slug>.md`) lleva `task`, `owner`, `runner`, `started` y
`service`, y nada más:

```
---
task: restar
owner: ana
runner: r2
started: 2026-11-27
service: api
---
```

## Síntoma

Dos máquinas de la misma persona pueden reservar tareas del mismo hito reclamado entre dos publicaciones, y ninguna
salida lo dice: las reservas son archivos distintos (`people/<yo>/claims/<slug>.md`), así que ni siquiera chocan al
integrar.

## Causa raíz

No hay código: el reclamo de hito no existe todavía (592), y `ops.config.local.json`, que es el único archivo por
máquina que el motor lee (`engine/config/paths.js:12-16`), no guarda ningún id.

## Fix propuesto

Sobre el reclamo de hito del 592:

1. **`machine` en `claims/<hito>.md`**, escrito por `ops claim` al reclamar, con el id de máquina generado y guardado en
   `ops.config.local.json` (decisión 1).
2. **Reservar una tarea de un hito reclamado desde otra máquina se niega** con exit 1, diciendo desde qué máquina está y
   cómo pasarlo (`ops claim <hito> --here`).
3. **`ops claim <hito> --here`**: reescribe `machine` y publica en el momento por el 598 (`publishOwn`, `atomic`,
   `reason: 'claim'`). En `publishable`, editar la fila `machine` de un `claims/<hito>.md` con `owner` mío es propio.
4. La negativa del 592 a una tarea o un hito reclamados por otra persona suma desde qué máquina.

**Prueba y mutación declarada (R29):**

| Se rompe | Se pone roja |
|---|---|
| se quita la comparación de `machine` | «reservar una tarea de un hito reclamado desde otra máquina se niega, y con `--here` se toma» |
| `--here` reescribe `machine` sin publicar | «después de `--here`, el reclamo con la máquina nueva está en la rama `tasks` del bare» |

Las dos máquinas se simulan con dos ids en dos `ops.config.local.json` sobre dos checkouts del mismo remoto: con una
sola, «la mía» y «la primera» dan lo mismo.

**Sin la clave `tasks`**, la salida de `claim` es la de hoy; `--here` sin modo de tareas se niega con exit 2.

## Decisiones

1. **Decidido el 2026-11-27: lo que identifica a una máquina es un id generado la primera vez y guardado en
   `ops.config.local.json`, no `os.hostname()`.** Ese archivo ya es por máquina y no se versiona
   (`engine/config/paths.js:12-16`); dos portátiles se llaman igual a menudo, y el nombre se publicaría a toda la
   organización. El mismo id sirve para `notes/<máquina>.md` (§5), así que se decide una vez para los dos.
2. **Decidido el 2026-11-27: el hito personal trabajado desde dos máquinas de la misma persona se acepta en el piloto y
   se dice en la guía.** Un hito personal no se reclama (§7), así que no tiene `machine`, y las dos máquinas de una
   persona pueden reservar la misma tarea entre publicaciones; `sync` lo ve recién al integrar, como «el mismo archivo
   cambió en las dos» (§7). Si pasa, se extiende `machine` a lo personal.

## Tradeoffs

- **Un id generado se pierde con el archivo local**: si alguien borra `ops.config.local.json`, su máquina pasa a ser
  otra y sus reclamos le piden `--here`. Es una molestia, no una pérdida, y el mensaje lo dice.
- **Cada `--here` es un commit más.** El banco del plan (§2) midió 139 a 145 por día para sesenta personas con este
  modelo, así que no cambia la cuenta.
- **Retroceso posible en el 592**: la negativa por máquina corre en el mismo camino que la reserva de una tarea de un
  hito reclamado por mí. Se comprueba con las pruebas del 592 en verde y con una sola máquina, donde nada cambia.

## Contexto de descubrimiento

Escritura de los casos de la fase 1b, 2026-11-27, y su contraste independiente: el 592 tenía unas ocho condiciones que se
entregan por separado, y ésta era la que se entregaba después sin dejar a las demás sin sentido.

## Relacionados

- 592, del que se partió: el reclamo de hito sobre el que esto escribe `machine`.
- 598, `publishOwn`, que publica el `--here`.
- 566, el registro de personas; 567 y 568, la vista y la reserva de lo personal.
