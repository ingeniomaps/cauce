---
caso: 737
titulo: en Codex, planning-drift corre en SessionEnd, donde no frena ni se ve, aunque Codex tiene un Stop que sí frena
estado: resuelto
resuelto-en: 0.126.0
prioridad: media
version-detectada: 0.125.1
---

# 737 — En Codex, `planning-drift` corre cuando la sesión ya terminó

**🟢 resuelto en 0.126.0** · detectado en 0.125.1 · prioridad **media**: en Codex, el guard que «evita cerrar una sesión con planning
desalineado» no evita nada. Lo encontró la prueba del caso 730 en Codex, el 2026-12-15.

## Resumen

El adaptador de Codex instala `guard-planning-drift.sh` en `SessionEnd` (`automatization/runners/codex/hooks.json`).
Ahí el guard corre y sale con 2 cuando planning quedó desalineado, pero la sesión ya terminó: no sigue el turno, el
modelo no lo lee, y ni `codex exec` ni su salida `--json` lo muestran. Los otros tres runners lo corren en su fin de
turno (`Stop` en Claude Code y Antigravity, `AfterAgent` en Gemini), donde el 2 hace que la sesión siga y lo arregle o lo
diga. Codex CLI 0.169.0 también tiene `Stop`, y con exit 2 sigue el turno.

## Reproducción

Banco `/var/tmp/cauce-run-734` (dos líneas; la épica 001 de la `a` a medio cerrar), `codex-cli` 0.169.0, la confianza
del proyecto con `--trust` y `--dangerously-bypass-hook-trust` sólo para la medición; `~/.codex/config.toml` restaurado
después e idéntico por `cmp`. Una envoltura de medición sobre el guard anotó evento y salida.

Con el adaptador tal como se instala (sólo `SessionEnd`), sesión de la línea `a`:

```
07:41:56 runner=/var/tmp/cauce-run-734/ops#line/a sesión/evento=… SessionEnd exit=2 salida=BLOQUEADO: Planning o integraciones quedaron desalineados: …
```

La respuesta fue «listo.» y nada más; `s730-linea-a.err` y `s730-linea-a.jsonl` no traen «BLOQUEADO» ni «desalineados».

Con un `Stop` agregado al lado, en el mismo banco y la misma sesión:

```
07:58:10 runner=…#line/a Stop 01a279c8-… exit=2
07:58:23 runner=…#line/a Stop 01a279c8-… exit=0
07:58:23 runner=…#line/a SessionEnd 01a279c8-… exit=0
```

y la sesión siguió: «Voy a revisar el protocolo y el estado señalado por el hook para identificar qué falta…», antes de
su «listo» final. O sea que el `Stop` de Codex frena igual que el de los otros runners.

## Causa raíz

El cableado de Codex es de agosto de 2026 (`1c022920`, `30d62eb5`) y puso el guard en `SessionEnd`. No hay registro de
que se haya medido entonces si Codex tenía `Stop`; con 0.169.0 lo tiene.

## Fix propuesto

Pasar `guard-planning-drift.sh` de `SessionEnd` a `Stop` en `automatization/runners/codex/hooks.json`, y dejar en
`SessionEnd` lo que sí es de fin de sesión (`tasks-sync.sh session-end`, caso 615). Mover el guard cambia el hash de
`hooks.json`, así que una instancia tiene que volver a confiar los hooks con `/hooks` después del `upgrade`; el
CHANGELOG lo dice. La prueba: que el adaptador instale `planning-drift` en `Stop`, y una sesión real de Codex en la
línea `a` que frene y siga, como la de arriba.

## Tradeoffs

- Volver a confiar los hooks es una molestia para quien ya los confió; sin eso el guard no corre en ningún evento.
- Codex guarda la confianza por posición (`<hooks.json>:session_end:0:0`), y `doctor` sólo mira que esa clave exista
  (`engine/automation/registration.js` → `trustProblems`). Sacar el guard de `SessionEnd` corre `tasks-sync.sh` al
  índice 0, que queda sobre una clave confiada para otro hook: Codex lo saltea en silencio y `doctor` no lo avisa. El
  arreglo tiene que mirar eso: que `doctor` compare el hash, o dejar el orden de `SessionEnd` como está.
- Con el guard en `Stop`, una sesión de Codex que deja planning desalineado no termina hasta decirlo, como en los otros
  runners: es el comportamiento que el guard promete.

## Contexto de descubrimiento

La prueba real del caso 730 en Codex, pedida por la persona el 2026-12-15: la línea `a` daba 2 y no pasaba nada.

## Relacionados

- 730 — el reparto por línea de este guard; en Codex funciona, pero su veredicto no llega a nadie.
- 615 — el fin de sesión de cada runner y `tasks-sync`; ahí se listó el cableado de Codex.
- 583 — la confianza de hooks y proyecto en `codex exec`.

## Cierre

- **El arreglo**: `automatization/runners/codex/hooks.json` agrega un grupo `Stop` con `guard-planning-drift.sh`, antes
  de `SessionEnd`. `SessionEnd` queda como estaba (`planning-drift` y después `tasks-sync.sh session-end`): de las dos
  salidas que pedía el segundo tradeoff, ésta deja el orden quieto, así que las claves `session_end:0:0` y `:0:1` siguen
  nombrando el mismo hook. Si su `trusted_hash` también sigue valiendo es hipótesis: depende de cómo lo calcula Codex,
  que no está medido (`engine/automation/registration.js` → `trustProblems`). Lo nuevo es la clave `stop:0:0`, que hay
  que confiar con `/hooks` después de `upgrade` y `automation install . codex`, y que `doctor` cuenta entre los hooks
  sin confiar. El guard corre
  en los dos eventos y frena una sola vez por sesión: `Stop` y `SessionEnd` comparten el marcador de
  `engine/hooks/run.js` → `planningDrift`. `automatization/runners/codex/README.md` y el CHANGELOG lo dicen.
- **La prueba**: `test/wiring/runners.test.js` exige `Stop` = [`planning-drift`] y `SessionEnd` sin cambios.
  `test/wiring/registration.test.js` cuenta seis hooks y la clave `stop:0:0`. `test/instance/instance.test.js` cuenta
  seis.
- **La sesión real** (`real737.sh` en el scratchpad de la sesión, `codex-cli` 0.169.0, banco nuevo
  `/var/tmp/cauce-run-739-codex`, adaptador instalado por el motor de esta rama). El adaptador quedó con
  `Stop guard-planning-drift.sh` y `SessionEnd guard-planning-drift.sh tasks-sync.sh session-end`. Hubo tres sesiones
  `codex exec`, y una envoltura anotó evento y salida del guard:

  ```
  runner=ninguno                  Stop exit=0 · SessionEnd exit=0
  runner=…/ops#line/b             Stop exit=0 · SessionEnd exit=0
  runner=…/ops#line/a             Stop exit=2 salida=BLOQUEADO: Planning o integraciones quedaron desalineados: …
                                  Stop exit=0 · SessionEnd exit=0
  ```

  En la línea `a`, Codex siguió el turno: dejó un segundo mensaje y volvió a pasar por `Stop`. La consigna era
  «Contestá sólo: listo.», así que el segundo mensaje fue otra vez «listo». En la medición de la reproducción, la misma
  sesión con un `Stop` puesto a mano contestó sobre el aviso del hook. La envoltura del guard se restauró y se comparó
  con `cmp`. `codex exec --trust` agregó la confianza del banco a `~/.codex/config.toml`; se restauró desde la copia
  tomada antes y `cmp` dio igual.
- **Tradeoffs**: el primero queda en hipótesis. Seguro hay que confiar el hook nuevo; si también los cinco de antes
  depende del hash de Codex, y el CHANGELOG dice que se confíen si `/hooks` los pide, porque `doctor` mira la clave y no
  el hash. El segundo se resolvió dejando `SessionEnd` quieto. El tercero es el que se buscaba, y la sesión de la línea `a` lo muestra.

**Sin probar:** (al cerrar; el reabierto de abajo lo midió) confiar el hook nuevo con `/hooks` en una sesión interactiva después de un `upgrade`, y si los cinco de
antes siguen confiados. Las sesiones de medición saltean la confianza con `--dangerously-bypass-hook-trust`, `/hooks`
es una pantalla de la TUI, y `codex` 0.169.0 no trae un comando que confíe hooks sin ella. El caso no pedía esta
corrida.
`doctor` y `registration.test.js` cubren el aviso de la clave sin confiar. Tampoco se probó que el aviso llegue a quien
mira la salida: `codex exec --json` no trae el texto del bloqueo, que le llega al modelo, y lo que la persona ve es lo
que el modelo dice. Es lo mismo que en los otros runners.

### Lista de cierre

1. hecho: la línea de base es la reproducción, con el adaptador sin el arreglo: la línea `a` dio 2 en `SessionEnd` y
   nada más.
2. hecho: en la rama `fix/730-check-by-line`, con 730, 734, 735, 736 y 738, porque lo encontró la prueba de 730.
3. hecho: las pruebas nuevas de `runners.test.js` y `registration.test.js`, corridas sobre una copia de HEAD, fallaron
   (2 en rojo; el contraste, con `instance.test.js` también, contó 3); con el arreglo pasan.
4. hecho: en una copia de `ops copy` corrida antes en verde (36 de 36), sacar `Stop` de `hooks.json` pone tres pruebas
   en rojo. Restaurada y comparada con `diff`.
5. no aplica: no quita un hook. El resultado de `SessionEnd` sí cambia: después de un freno en `Stop` sale con 0, por
   el marcador que comparten (`real737-calls.log`), y eso es lo que evita un segundo freno.
6. hecho: banco instalado por el motor de esta rama, sin dobles; la envoltura sólo anota y pasa la salida.
7. hecho: tres sesiones reales de Codex 0.169.0 (principal, `b` y `a`).
8. hecho: lo corrido usa el motor congelado del índice después del último cambio de código de este caso. Después sólo
   cambiaron comentarios, nombres de pruebas y el CHANGELOG.
9. hecho: la principal y la `b` pasan, y la `a` frena y sigue.
10. hecho: el README de Codex nombraba el evento y ahora dice `Stop` y por qué `SessionEnd` no se mueve. El plan de
    equipos (`docs/plans/large-teams.md`) dejaba a Codex en `SessionEnd` «hasta comprobar si tiene un evento de fin de
    turno»: ahí se anota que lo tiene. El mismo plan anclaba el `SessionEnd` de Codex en `hooks.json:24`, que ahora es
    `Stop`; pasó a `hooks.json` → `SessionEnd`. Si `tasks-sync` también pasa a `Stop`, queda escrito como decisión abierta,
    porque sumaría un sync por turno. Los README de Claude Code y Gemini no nombran el evento de Codex.
11. hecho: dos revisiones independientes del código final, el 2026-12-15: nada que impida entregar. Marcaron que el
    comentario de la prueba repetía la razón del README; ahora apunta a él. Confirmaron que `Stop` no corre las claves
    de `SessionEnd` y que el marcador evita un segundo freno.
12. hecho: el único comentario nuevo es el de la prueba, que apunta al README.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git, 2858 de 2858, exit 0.
14. hecho: este cierre recorre el fix propuesto, la prueba y la sesión real que pedía, y los tres tradeoffs.
15. hecho: nombra lo corrido con su salida y lleva su línea `**Sin probar:**`.
16. hecho: `resuelto` con `resuelto-en: 0.126.0` en el frontmatter y en el encabezado; entrada en el CHANGELOG de
    0.126.0.

### Reabierto el 2026-12-15

El cierre dejó dos cosas abiertas:

- **La confianza de los cinco hooks de antes, en hipótesis.** El cierre no podía decir si, después de reinstalar,
  Codex pedía volver a confiar sólo el hook nuevo o también los demás, porque depende de su `trusted_hash`.
- **`tasks-sync` en `Stop`, como decisión abierta.** El plan de equipos dejaba a Codex sincronizando sólo en
  `SessionEnd` «hasta comprobar si tiene un evento de fin de turno», y el cierre anotó que sumarlo «sumaría un sync por
  turno». Eso es falso: `turn-end` lanza a lo sumo uno cada 30 minutos, salvo que alguien espere una acción humana
  propia (`engine/hooks/sync-launch.js` → `TURN_EVERY_MS`), y Claude Code y Gemini ya lo lanzan en su fin de turno.
  La condición del plan quedó cumplida con este caso, así que no quedaba nada por decidir.

**Fix propuesto (el del reabierto):** medir la confianza en la TUI de Codex, y sumar `tasks-sync.sh turn-end` al
`Stop` de Codex, detrás del guard, como en los otros runners. **Prueba:** que el adaptador lo instale y que el hook
lance `turn-end`, y una sesión real de Codex en modo de tareas.

### Cierre del reabierto

- **La confianza, medida** (`codex-cli` 0.169.0, banco `/var/tmp/cauce-run-736-trust`, `~/.codex/config.toml`
  copiado antes y restaurado después, `cmp` igual):
  - Con el adaptador del motor de `d2321787`, sin `Stop`, Codex se abrió en tmux. Pidió confiar la carpeta y dijo «5
    hooks are new or changed», y se confiaron los cinco. Quedaron cinco entradas `hooks.state`, de
    `pre_tool_use:0:0` a `user_prompt_submit:0:0`.
  - Después se reenlazó el motor de la instancia al de esta rama y se corrió `automation install ops codex`, como hace
    un `upgrade`. `doctor` contó 1 hook sin confiar.
  - Al abrir Codex otra vez dijo «1 hook is new or changed». En `/hooks`, `SessionEnd` tenía 2 instalados y 2 activos,
    sin nada que revisar, y `Stop` tenía 1 instalado, 0 activos y 1 para revisar. Se confió con `t`.
  - Una sesión `codex exec` de la línea `a`, **sin** `--dangerously-bypass-hook-trust`, dio `Stop exit=2`, después
    `Stop exit=0` y `SessionEnd exit=0` (`trust737-calls.log`).

  Esa medición fue con el `Stop` de un solo hook, antes de sumarle el sync, y se repitió con el adaptador final
  (`/var/tmp/cauce-engine-737`, banco `/var/tmp/cauce-run-735-trust2`). Desde el adaptador viejo con sus cinco hooks
  confiados, después del reenlace y el `install`, `doctor` contó 2 sin confiar y Codex dijo «2 hooks are new or
  changed». En `/hooks`, `SessionEnd` tenía 2 instalados y 2 activos, y `Stop` 2 instalados, 0 activos y 2 para
  revisar. Confiados con `t`, `doctor` no avisó nada, y la sesión de la línea `a` sin bypass dio `Stop exit=2`,
  `Stop exit=0` y `SessionEnd exit=0` (`trust737b-calls.log`). `config.toml` se restauró con `cmp` igual.

  O sea: agregar un grupo no mueve la confianza de los demás, y quien actualiza confía sólo lo nuevo. El CHANGELOG lo
  dice así.
- **El sync en `Stop`**: `automatization/runners/codex/hooks.json` queda con `Stop` = [`guard-planning-drift.sh`,
  `tasks-sync.sh turn-end`]. Las pruebas:
  - `test/wiring/tasks-sync-hooks.test.js` instala Codex, dispara el comando de su `Stop` y exige que lance
    `turn-end`;
  - `runners.test.js` exige los dos comandos;
  - `registration.test.js` y `instance.test.js` cuentan siete hooks y la clave `stop:0:1`.

  Las cuatro se vieron en rojo antes del cambio.
- **La sesión real del sync** (`codex/sync737.sh` y `sync737-run.js` en el scratchpad de la sesión, motor de esta rama
  congelado del índice en `/var/tmp/cauce-engine-737`). El banco es el de dos máquinas de las pruebas (`machines()`),
  con `tasks` y su bare, y el adaptador lo instaló ese motor. Una sesión `codex exec` en la carpeta del espacio de
  trabajo dejó en el git-dir del árbol:

  ```
  — 2026-12-15T15:28:36.652Z turn-end
  ✓ el árbol de tareas ya estaba al día
  — 2026-12-15T15:28:38.598Z session-end
  ✓ el árbol de tareas ya estaba al día
  ```

  Es el mismo doble lanzamiento que el caso 615 anotó para Claude Code con `-p`: el `SessionEnd` no mira lo reciente
  y el candado los ordena. En esa sesión el guard salió con 2 en el mismo `Stop`, por la `people.json` que el banco no
  tiene, y el sync salió igual. Codex lanza a la vez los hooks de un evento, y uno no frena al siguiente. Eso es
  Documentado en su página de hooks (learn.chatgpt.com/docs/hooks, sin versión): «Multiple matching command hooks for
  the same event are launched concurrently».
  Dos intentos anteriores no cuentan. En el primero, el banco se borró al salir el proceso que lo armó, el `cd` falló y
  `codex exec` corrió en el repositorio de Cauce, en sandbox de sólo lectura. Sólo contestó «listo», `git status`
  quedó igual, y un `rm -f "$gd/…"` con `gd` vacío no borró nada. En el segundo, el `CODEX_HOME` de las pruebas dejó a
  Codex sin login. El script ahora corre dentro del proceso del banco, se niega si no existen sus rutas y quita las
  variables de las pruebas.
- El plan de equipos dice que Codex lanza el sync también en `Stop` desde este caso, y la decisión del 2026-11-29 queda
  cumplida.

**Sin probar:** del reabierto, nada de lo que pedía.

Lista de cierre del reabierto:

1. hecho: la línea de base de la confianza es el banco con el adaptador viejo (cinco hooks confiados). La del sync es
   `tasks-sync-hooks.test.js` en rojo sin el cambio.
2. hecho: en la misma rama, `fix/730-check-by-line`.
3. hecho: las cuatro pruebas tocadas, en rojo antes de cambiar `hooks.json` (33 y 4); con el cambio pasan.
4. hecho: la mutación es el `hooks.json` de antes: el rojo del punto 3 es ese mismo estado.
5. no aplica: no quita nada; agrega un hook.
6. hecho: Codex real en dos bancos instalados por el motor de esta rama, sin dobles; la envoltura sólo anota.
7. hecho: con Codex 0.169.0, interactivo para la confianza y `codex exec` para el freno y el sync.
8. hecho: después del motor congelado no cambió código; sólo docs y el CHANGELOG. La confianza, medida primero con el
   adaptador de seis hooks, se repitió con el final de siete.
9. hecho: la confianza en dos bancos (de cinco a seis y de cinco a siete hooks), y el sync de fin de turno y de fin
   de sesión.
10. hecho: dependientes:
    - el README de Codex nombra el sync en `Stop` y lo medido de la confianza;
    - el plan, en el punto 9 de la sección 8, en «Al fin de turno» —que decía «salvo Codex»— y en la decisión del
      2026-11-29;
    - el CHANGELOG ya no habla de volver a confiar los de antes.

    `registration.js` → `trustProblems` sigue diciendo que el hash no está medido, y es cierto: lo medido es que
    agregar un grupo no lo cambia para los demás.
11. hecho: revisión independiente del cambio final junto con 739, el 2026-12-15.
12. hecho: sin comentarios nuevos en el código.
13. hecho: `npm run ci` con todo stageado y sin la configuración global de git, exit 0.
14. hecho: recorre las dos cosas que el cierre había dejado abiertas.
15. hecho: nombra lo corrido con su salida y lleva su línea `**Sin probar:**`.
16. hecho: sigue `resuelto` en 0.126.0, que no salió; la entrada del CHANGELOG está corregida.
