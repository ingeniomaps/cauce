---
caso: 614
titulo: ops done decide quién espera sin integrar, y una dependencia que esta máquina no trajo no lo hace publicar
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 614 — `ops done` busca quién espera en el árbol de la última integración: lo que otra persona publicó después no cuenta

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: es la mitad que le quedó al 593 y que el plan pone en el punto
8 de la fase 1c (`docs/plans/large-teams.md:627-629`: «Se decide acá si se integra antes de decidir o si alcanza con el
cierre del día»). No es alta por dos cosas: afecta sólo la ventana entre la última integración de quien cierra y su
cierre, y un 1 % de los cierres tiene a alguien esperando (§2, punto 4). Pero cuando pasa, quien espera espera hasta el
cierre del día, que es justo lo que la fila «Algo que otro espera» de §8 existe para evitar.

## Resumen

`ops done` en el árbol decide si alguien espera con lo que hay en disco, y sólo después, si decide que sí, integra y
publica. Una tarea de otra persona con `(depende: <mi tarea>)`, publicada después de mi última integración, da un falso
«nadie la espera». El cierre queda local, y ni el `ops tasks sync` siguiente, que sí trae esa tarea, lo publica.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

1. `beto`, en la máquina 2, publica `people/beto/backlog/suyo.md` con `facturar (depende: sumar)` (`--now`).
2. `ana`, en la máquina 1, sin integrar desde antes, toma `sumar` y la cierra.
3. `ana` integra, y `beto` integra y mira su cola.

## Síntoma

```
$ beto: ops tasks sync --now (publica facturar, que depende de sumar)
✓ publicado en el árbol de tareas: 782300dc, 1 ruta(s)
(exit 0)
$ ana (sin integrar desde antes): ops done sumar
✓ ../acme-ops-tasks/done/sumar.md
✓ ../acme-ops-tasks/people/ana/claims/sumar.md (reclamo soltado)
Queda en el árbol de tareas de esta máquina: nadie la espera, y sale con lo próximo que publiques (ops tasks sync --now lo adelanta).
…
bare tasks se movió: false
$ ana: ops tasks sync
✓ árbol de tareas integrado: f68c9fa8..782300dc, 1 ruta(s) al día
(exit 0)
$ beto: ops context --hito suyo (WAIT)
TASK   (sin tarea disponible)
WAIT   facturar: espera a sumar (ana)
```

`facturar` ya estaba publicada. `done` dijo «nadie la espera», y después de integrar `ana` tiene la tarea en disco y
el cierre sigue sin salir. `beto` sigue esperando.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/done.js:98-100` (`publishClosed`): `V.of(root)` y `DP.treeTasks(view)` leen el disco, y `waitersOf`
  decide con eso. La integración llega recién dentro de `TP.publishOwn` (`:106`), y sólo si ya se decidió que alguien
  espera.
- `engine/cli/tasks-sync.js:378-388`: `ops tasks sync` sin `--now` integra y no vuelve a mirar si algún cierre propio
  sin publicar tiene ahora a alguien esperando.
- Lo anotó el 593 en su `## Cierre` («La decisión "alguien espera" se toma antes de integrar»), y el plan lo puso en el
  punto 8.

## Fix propuesto

Lo decidido, la opción **A** (abajo):

- `publishClosed` integra antes de decidir: `S.integrate(instance)`, con la espera corta del candado. Después lee la
  vista y decide.
- Si integrar no se puede (sin red, candado tomado, origen distinto), decide sobre lo local, como hoy, y lo dice: «no se
  pudo integrar (sin red): se buscó quién espera en el árbol de esta máquina». Así un falso «nadie la espera» deja de
  ser mudo.
- Si alguien espera, `publishOwn` integra otra vez, como ya hace. El segundo `fetch` cuesta, y se acepta antes que pasar
  un resultado de integración entre dos tomas del candado.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `publishClosed` no integra antes de decidir | «una dependencia publicada desde la otra máquina, sin integrar, hace publicar el cierre» (la reproducción de arriba) |
| sin red, el aviso no dice que se decidió sobre lo local | «sin red, done dice que buscó en el árbol de esta máquina» |
| integrar rompe el `done` sin red | «sin red, el cierre queda escrito y exit 0», del 593, que tiene que seguir verde |

## Decisiones

1. **Decidido el 2026-11-29: `ops done` integra antes de decidir quién espera (opción A).** Es la fila del plan que
   existe para lo que otro espera; el costo cae sobre quien cierra y no sobre quien espera, y sin red degrada a lo de
   hoy. Con la opción B, quien espera podía esperar hasta el cierre del día de quien cerró, que puede ser al otro día.
   - Costo: una integración por cierre en el árbol. Contra GitHub, un ciclo de integrar **y empujar** cuesta 2 a 3 s
     (§2, anexo). Integrar sin empujar debería costar menos, pero es una hipótesis: no se midió. Hoy un `done` local
     que nadie espera tarda 519-535 ms, según la medición del `## Cierre` del 593.
   - No se propone una tercera forma (que `sync` vuelva a mirar los cierres propios sin publicar después de cada
     integración): cubriría la dependencia declarada **después** del cierre, y eso cambia un costo que el plan ya
     decidió (§8, `:430-431`).

## Tradeoffs

- **Latencia de `done` en el árbol**: de medio segundo a unos segundos contra GitHub, a lo sumo los 2 a 3 s de un ciclo
  entero. Se mide en el piloto. Si molesta, se
  integra sólo cuando la última integración tiene más de N minutos, con el mismo estado que el 622.
- **El candado**: integrar en `done` toma el candado del worktree. Si otro sync lo tiene, se espera hasta
  `CAUCE_SYNC_WAIT_MS`, y eso no se suma: `publishOwn` ya espera lo mismo.
- **Retroceso posible**: `done-waits.test.js` (11 pruebas, del 593) tiene que seguir verde, y la salida de un `done` que
  nadie espera, con y sin red, va lado a lado con la de `HEAD`.

## Contexto de descubrimiento

Anotado en el `## Cierre` del 593 («Anotado, sin arreglar») y puesto en el punto 8 de la 1c del plan. Reproducido en la
redacción de los casos de la 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 593, del que es la mitad pendiente.
- 622, que hace que `context` integre antes de listar: achica la ventana, y con la opción A comparten cómo se integra
  sin frenar.
- 610, el cierre del día, que es el techo de la espera si se elige B.
