---
caso: 624
titulo: lo personal sin tocar en 4 semanas no se archiva, y ninguna fase del plan lo construye
estado: abierto
prioridad: baja
version-detectada: 0.125.0
---

# 624 — Un hito, una idea o una nota personal sin tocar desde hace dos meses siguen activos, y ninguna fase del plan lo construye

**🔴 abierto** · detectado en 0.125.0 · prioridad **baja**: §12 lo pide (`docs/plans/large-teams.md:570-571`: «lo personal
sin tocar en 4 semanas se archiva. Archiva sólo el dueño, y `ops` lee sólo lo activo»), y §14 fijó el intervalo
(«Intervalos iniciales», `:806-810`: «4 semanas sin tocar para archivar lo personal (un ciclo mensual…)»). Pero ninguna
fase de §13 lo construye: es una decisión sin unidad de trabajo, la marca de R15 que no apunta a nada. Es baja porque no
pierde ni rompe nada. Lo que cuesta es ruido: lo viejo se sigue ofreciendo y se sigue leyendo en cada `context` y en
cada `check`, y con sesenta personas el árbol crece con lo que nadie mira.

## Resumen

Hoy nada archiva lo personal. Un hito personal cuyo último cambio es de hace dos meses se ofrece como `TASK`, igual
que uno de hoy. `ops tasks sync`, con y sin `--now`, no mueve nada a `archive/`, y `check` no lo menciona. Lo único que
se archiva en el árbol es lo que alguien mueve a mano: `publishable` cuenta el movimiento a `archive/<fecha>/` como la
ruta original (`engine/planning/publishable.js:103-106`, `:147-151`).

## Reproducción

La base común del 610. `ana` publica en su carpeta un hito `people/ana/backlog/viejo.md` con la tarea `olvidada`, una
entrada de inbox y una nota, en un commit con fecha de autor y de committer del 2026-10-01. Después corre `context`,
`tree`, `ops tasks sync`, `ops tasks sync --now` y `check`.

## Síntoma

```
último commit que tocó people/ana: 2026-10-01
$ ana: ops context --hito viejo
TASK   olvidada [lite]  service: api  hito: viejo
(exit 0)
$ ana: ops tree (INBOX)
  Hito viejo — viejo
      ☐ olvidada [lite]
$ ana: ops tasks sync
✓ el árbol de tareas ya estaba al día
(exit 0)
$ ana: ops tasks sync --now
✓ no había nada propio que publicar
(exit 0)
archive/ en el árbol: false
```

Cincuenta y nueve días sin tocar, y todo sigue activo. `check` dio un error sobre la entrada de inbox, pero es por la
forma del fixture de la sonda (le faltaba el nombre en negrita), no por la edad.

## Causa raíz

No hay código que lo haga. `grep -rn "4 semanas\|weeks\|untouched" engine` no da nada del árbol: el único `untouched`
es de `engine/automation/session-load.js:63`, otra cosa. La vista lee `backlog/`, `inbox/`, `human/` y `claims/` de la
carpeta propia sin mirar su edad (`engine/planning/view.js:126-137`, `scopes`), y `archive/` lo lee sólo para `done/`
(567).

## Fix propuesto

Con lo decidido (abajo):

1. **Una función pura** `stalePersonal(files, today)` devuelve las rutas de `people/<yo>/` cuyo último cambio tiene más
   de 28 días. El último cambio es el del último commit del árbol que tocó esa ruta, leído con `git log -1` del árbol
   local, sin red. No se usa el `mtime`, que un checkout reescribe.
2. **La corre el cierre del día del 610**, sólo sobre lo propio y sólo en el sync que publica. Mueve a
   `archive/<hoy>/people/<yo>/…`, en la misma publicación, el inbox, las notas (también las de una máquina que ya no
   escribe, decisión 2), las acciones humanas resueltas y los hitos sin tareas abiertas (decisión 1). Archiva sólo el
   dueño, porque la carpeta es suya.
3. **Lo que tiene trabajo abierto no se archiva solo**: `context` lo avisa una vez por día. «HITO   viejo: sin tocar
   desde 2026-10-01 (59 días), con 1 tarea abierta: archivalo o retomalo».
4. **`ops` lee sólo lo activo**: lo de `archive/` no entra a la cola ni al inbox. Ya es así para todo salvo `done/`, y
   se agrega una aserción para que no cambie.

Sin la clave `tasks`, nada de esto corre.

**Pruebas y mutaciones declaradas (R29):**

| Se rompe | Se pone roja |
|---|---|
| `stalePersonal` cuenta desde el `mtime` | «un archivo con commit de hace 30 días y `mtime` de hoy se archiva» |
| el umbral pasa de 28 a 0 | «lo tocado hace 10 días no se archiva» |
| archiva un hito con tareas abiertas | «viejo, con olvidada abierta, queda en `backlog/` y `context` lo avisa» |
| archiva lo de otra persona | «la carpeta de beto queda igual en la máquina de ana» |
| lo archivado se sigue ofreciendo | «después de archivar, `context` no ofrece nada de ese hito y `ops inbox` no lista la idea» (ausencia, R29) |
| corre fuera del cierre del día | «un `--now` no archiva nada» |

## Decisiones

1. **Decidido el 2026-11-29: se archivan solos el inbox, las notas, las acciones humanas resueltas y los hitos sin
   tareas abiertas; un hito con trabajo abierto, o una acción humana pendiente, sólo se avisan.** Archivar un hito con
   tareas abiertas lo sacaría de la cola sin que nadie lo decidiera, porque `ops` lee sólo lo activo. Es más angosto
   que la frase del plan («lo personal se archiva»), que se precisa.
2. **Decidido el 2026-11-29: las notas de una máquina que ya no existe las archiva cualquier máquina de la persona.**
   Una máquina borrada no vuelve a escribir su nota, la carpeta es de la persona, y la nota no tiene otro dueño.

Se decidió acá: el último cambio se lee del `git log` del árbol, y archivar corre en el cierre del día y no en cada sync.

## Tradeoffs

- **Un `git log` por ruta propia** en cada cierre del día. Son decenas de archivos por persona, y se puede hacer con un
  solo `git log --name-only --since`.
- **Retomar algo archivado** es moverlo de vuelta a mano. Para lo que se avisa, como un hito abierto, el caso no lo
  mueve, y lo que se archiva solo no tenía trabajo pendiente.
- **Retroceso posible**: la vista y la cola. Sin nada de más de 28 días, la salida de `context`, `tree` y `check` es la
  de hoy, lado a lado.

## Contexto de descubrimiento

Anotado como hueco del plan en la redacción de los casos de la 1c, 2026-11-29, y medido en un banco sobre `a3ff0210`
después del contraste independiente, que lo pidió como caso.

## Relacionados

- 610, el cierre del día que lo corre.
- 617, el archivado de lo consolidado: el otro camino a `archive/`.
- 567, la vista que lee `archive/` sólo para `done/`.
- 610 (construido el 2026-11-30, todavía `abierto`): la publicación de cierre es `publishOwn(instance, { reason:
  'closing', closes })` desde `closing()` (`engine/cli/tasks-closing.js:28`), y corre sólo si `due` ve algo propio
  pendiente (`engine/cli/tasks-state.js:71`). Lo que se archiva es justo lo que nadie toca hace semanas, así que en una
  máquina sin nada nuevo que publicar no hay cierre y el archivado del fix 2 no corre: tiene que contar como pendiente,
  o correr aunque no haya otra cosa.
- 615 (construido el 2026-11-30, todavía `abierto`): el cierre del día ya no espera a que alguien escriba `ops tasks
  sync`. Con la clave `tasks`, el fin de sesión y, como mucho cada 30 minutos, el de turno lanzan `ops tasks sync
  --background` despegado (`engine/hooks/sync-launch.js:28`); Codex sólo en el de sesión, y Antigravity sólo en el de
  turno. El archivado del fix 2 corre entonces sin que nadie lo pida, pero sólo cuando ese sync publica: sigue el hueco
  de arriba, una máquina sin nada nuevo no cierra.
- 611 (construido el 2026-11-30, todavía `abierto`): una `urgent` publicada pasada la hora de cierre deja el día cerrado
  (`closes`, `engine/cli/tasks-closing.js:81`, no mira la causa) y sale con `reason: 'waits'`, no `'closing'`. Si el
  archivado del fix 2 se cuelga del `reason` del cierre, ese día no corre y no vuelve a intentarse hasta el siguiente:
  tiene que colgarse de `closes`.
