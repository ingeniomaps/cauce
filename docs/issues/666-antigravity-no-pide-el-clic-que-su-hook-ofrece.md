---
caso: 666
titulo: en Antigravity un bloqueo no pide el clic que su hook ofrece, y la persona confirma escribiendo
estado: abierto
prioridad: media
version-detectada: 0.125.0
---

# 666 — Antigravity no pide el clic que su hook ofrece

**🔴 abierto** · detectado en 0.125.0 · prioridad **media**: es la mitad que el 659 dejó para medir. Con el 658, lo
irreversible se confirma con un clic donde hay diálogo, y Antigravity queda del lado de escribir aunque su hook pueda
pedir el diálogo.

## Resumen

Desde el 658, una credencial, una prueba borrada, una migración destructiva o un destructivo del shell no pasan por
nombrarlos: en Claude Code los confirma la persona con un clic (`permissionDecision: "ask"`), y en los demás runners
con su respuesta al bloqueo. El puente de Antigravity responde sólo `allow` o `deny`, así que ahí la persona tiene que
contestar con un mensaje.

La documentación de Antigravity describe `decision: "force_ask"`: «Always prompts you for approval, ignoring cached
permissions» (`antigravity.google/docs/hooks`, leída el 2026-12-06 por un extractor y no abierta en la página).

## Reproducción

    grep -n "decision:" automatization/runners/antigravity/hook.js

## Síntoma

Medido el 2026-12-06 en el árbol de `fix/approve-by-click`: el puente devuelve `deny` (`hook.js:158`), `continue` o
`stop` (`:163`, `:268`) y `allow` (`:255`, `:270`, `:272`). Ninguna rama devuelve `force_ask`, y `CF.native`
(`engine/hooks/confirm.js`) sólo reconoce el diálogo de Claude Code.

## Causa raíz

- `automatization/runners/antigravity/hook.js` → la respuesta del puente: un bloqueo es siempre `deny`.
- `engine/hooks/confirm.js` → `native`: exige el `permission_mode` y el `prompt_id` de Claude Code.

## Fix propuesto

1. **Medir antes de construir**, en `agy` real: que `force_ask` abra el diálogo, que la aprobación deje correr la
   herramienta, y qué llega después para conceder lo que corrió (el `secrets-granted` del 658 corre sólo en Claude
   Code). Si no se puede medir, el caso se cierra con eso dicho.
2. Si funciona, el puente traduce el pedido de diálogo de los guards (`error.ask`) a `force_ask`, y `CF.native`
   reconoce la sesión de Antigravity.

## Tradeoffs

- Un `force_ask` que el runner ignore en silencio dejaría pasar lo frenado: la medición del punto 1 es la que lo
  descarta, y sin ella no se construye.
- Cuesta una sesión real de `agy`.

## Contexto de descubrimiento

Punto 3 del «Fix propuesto» del 659, que la tanda del 658 al 661 no construyó: pedía medir antes, y no entraba en la
misma revisión.

## Relacionados

- 658, 659 — la confirmación con un clic y la decisión de los runners sin diálogo.
