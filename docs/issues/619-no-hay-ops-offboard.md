---
caso: 619
titulo: no hay ops offboard, y lo de una persona que se fue no lo puede tocar nadie
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 619 — `ops offboard` no existe: los hitos, el inbox y las acciones humanas de quien se va quedan a su nombre para siempre

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: es la segunda parte del punto 11 de la fase 1c
(`docs/plans/large-teams.md:648`; §7, `:255`; §12, `:562-563`). No es alta porque en un piloto la primera baja tarda en
llegar, y el 618 ya suelta los reclamos viejos. Lo que queda sin él es lo personal: los hitos, el inbox, las acciones
humanas y las `for:` dirigidas a esa persona.

## Resumen

§12: «`ops offboard <person>` reasigna sus hitos, reclamos, entradas de inbox y acciones humanas, y archiva su carpeta.
Lo hace quien lidera, con la persona fuera». En la tabla de §7 es la única fila de escritura sobre «cualquiera de una
persona que se fue». Hoy el comando no existe, y `publishable` clasifica `foreign` todo lo de otra persona, así que
hacerlo a mano tampoco se publica.

## Reproducción

Banco de dos máquinas, receta de `test/support/tasks-bench.js`, `HEAD` `a3ff0210` (la base común del 610):

```
$ ops offboard ana
Uso:
  ops init [destino] …
  …
Comando desconocido: offboard
(exit 2)
```

Y lo que quien lidera intenta publicar a mano sobre lo de otra persona queda afuera, igual que el reclamo del 618:
`claims/ana.cobros.md (es de ana: no se publica desde esta máquina)`.

## Causa raíz

Abierto en `HEAD` `a3ff0210`:

- `engine/cli/ops.js`: no hay `offboard` en el despacho, y la ayuda no lo nombra.
- `engine/planning/publishable.js:107-109`: en `people/`, sólo la carpeta propia es `own`. `:64-95` (`shared`): en
  `teams/` y `global/`, lo que lleva el prefijo de otra persona es `foreign`, salvo las excepciones de inbox y de
  `status`.
- `engine/planning/people.js`: el registro no tiene cómo decir que una persona se fue. `errors` valida `people`, `leads`
  y `roles` (`:34-89`).

## Fix propuesto

Con lo decidido (abajo):

1. **La baja se declara en el registro**: `people.<clave>.left: "AAAA-MM-DD"`, por PR en ops, como todo cambio del
   registro (§3). Así queda revisada, y deja la clave reservada: la persona sigue en el registro, y su clave no se
   reusa.
2. **`ops offboard <ops-root> <persona> --to <persona>`**, que corre quien lidera un equipo de esa persona o lo global.
   Se niega si el registro local no dice `left`, o si quien lo corre no lidera. Integra, y en un commit hace esto:
   - sus hitos personales pasan a `people/<to>/backlog/`, con el mismo nombre de archivo; si ya existe uno igual, se
     niega y lo nombra (R25: los slugs de las tareas no cambian);
   - sus reclamos de hito se sueltan, como el `release` del 618, sin esperar a que estén viejos;
   - sus entradas de inbox y sus acciones humanas abiertas en `teams/` y `global/` pasan al prefijo de `--to`, y las de
     su carpeta van a la carpeta de `--to`;
   - las acciones humanas con `for: <persona>` pasan a `for: <to>`;
   - lo cerrado y consolidado (617) se queda en `archive/`. Lo cerrado sin consolidar lo consolida quien corre el
     comando, con el 616 y `--for <persona>`;
   - su carpeta, `people/<persona>/`, pasa entera a `archive/<hoy>/people/<persona>/`.
3. **La excepción de `publishable`**, `exception:offboard`: una ruta de una persona con `left` en el registro, escrita
   por quien lidera uno de sus equipos o lo global. Es la fila de §7, declarada sola (R27).
4. **Sale en el momento**, con el mensaje `offboard <persona> → <to> (<quien lidera>)`: lo que se reasigna es trabajo que
   otros esperan.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| no exige `left` en el registro | «sin `left`, offboard se niega y no escribe nada» |
| no exige liderar | «beto, que no lidera, no puede» |
| pisa un hito de `--to` con el mismo nombre | «con `people/beto/backlog/propio.md` ya existente, se niega y lo nombra» |
| cambia un slug al mover | «después de mover, `context` de beto ofrece las mismas tareas con los mismos slugs» |
| deja una `for:` a la persona que se fue | «la acción con `for: ana` queda `for: beto`» |
| la excepción abre lo de alguien sin `left` | la prueba de `publishable` sobre una ruta de `beto` |
| deja `people/<persona>/` en su lugar | «después, `people/ana/` no existe y `archive/<hoy>/people/ana/` sí» (ausencia) |

## Decisiones

1. **Decidido el 2026-11-29: la baja se declara con `left` en `people.json`, por PR.** Queda revisada como todo cambio
   del registro. Borrar la entrada dejaría sus archivos con un `owner` que el registro no conoce, que es aviso y no
   habilita nada (§3), y liberaría la clave para otra persona.
2. **Decidido el 2026-11-29: lo suyo va a una persona, con `--to <persona>` obligatorio.** Lo personal no tiene un
   alcance compartido de destino. Quien recibe sabe que recibió, y quien lidera puede repartirlo después con un hito de
   equipo.
3. **Decidido el 2026-11-29: el mismo comando consolida lo que esa persona dejó cerrado sin consolidar**, con el 616 y
   `--for <persona>`. Esa es la única escritura de `done/` ajeno de la excepción. Sus entradas tienen `owner` de quien
   se fue, y nadie más escribe `status: consolidated` sobre ellas (617).

El caso tiene seis condiciones, una más que el umbral de R17. **Sin partir:** todas son un solo resultado, que lo de
una persona que se fue quede de alguien, y ninguna se entrega por separado. Una baja que mueve los hitos y deja las
`for:` apuntando a nadie no se puede usar.

## Tradeoffs

- **Sólo del lado del cliente**, como toda la tabla (§10).
- **Un registro local atrás**: si la máquina de quien lidera no bajó el PR con `left`, el comando se niega y dice que
  hay que bajar `main` de ops. No se lee el `origin` de ops para habilitar una escritura sobre lo ajeno.
- **Retroceso posible**: `people.js` lo leen todos los comandos con árbol. Un campo nuevo opcional no cambia lo que ya
  leían, y se comprueba con `people.test.js` en verde y con `check` sin `left` lado a lado.

## Contexto de descubrimiento

Redacción de los casos de la fase 1c, 2026-11-29, sobre `a3ff0210`.

## Relacionados

- 618, el reclamo viejo y el rol de quien lidera.
- 616 y 617, consolidar y marcar, que la baja usa para lo cerrado.
- 611, las `for:` (construido el 2026-11-30, todavía `abierto`). `check` valida ahora `for` contra las personas y los
  roles del registro (`engine/planning/tree-check.js:143`), y una `urgent: true` cuyo `for` es quien la escribió es
  error. Reasignar a `--to` las acciones de quien se va puede producir justo eso —una `urgent` de la persona que se va
  para `--to`, que pasa al prefijo de `--to` con `for: <to>`—, así que el paso 2 tiene que decidir qué hace con ella:
  sacarle `urgent`, o dejarla a nombre de quien lidera. Lo mismo con `for: <persona>` → `for: <to>` en una de `--to`.
- 566, el registro de personas.
