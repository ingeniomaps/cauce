---
caso: 737
titulo: en Codex, planning-drift corre en SessionEnd, donde no frena ni se ve, aunque Codex tiene un Stop que sí frena
estado: abierto
prioridad: media
version-detectada: 0.125.1
---

# 737 — En Codex, `planning-drift` corre cuando la sesión ya terminó

**🔴 abierto** · detectado en 0.125.1 · prioridad **media**: en Codex, el guard que «evita cerrar una sesión con planning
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
