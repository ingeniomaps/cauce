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

**Sin probar:** confiar el hook nuevo con `/hooks` en una sesión interactiva después de un `upgrade`, y si los cinco de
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
