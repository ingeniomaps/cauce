---
caso: 581
titulo: con plansDirectory, el plan del modo plan cae fuera de las raíces y el límite de escritura lo frena
estado: aplazado
prioridad: baja
version-detectada: 0.124.0
reabrir-si: una instancia reporta el freno de un plan del modo plan escrito en la carpeta de plansDirectory
---

# 581 — Un plan en `plansDirectory` frena como escritura fuera de las raíces

**⏸ aplazado** · detectado en 0.124.0 · prioridad **baja**: muerde sólo a quien declara `plansDirectory` en los ajustes
de Claude Code y abre la sesión en una carpeta que no es raíz declarada, como el workspace de un sidecar. No se conoce
ninguna instancia que lo use. Tiene salida hoy: declarar esa carpeta en `writableOutsideRoots`, o apuntar
`plansDirectory` adentro de la raíz ops. Sube a **media** si una instancia reporta el freno.

**Aplazado por la persona el 2026-11-26**, al revisarlo. Es real: la reproducción de abajo frena por el guard
instalado. Pero no se conoce ninguna instancia que use `plansDirectory`, tiene salida hoy, y construirlo es una
lectura nueva de los ajustes de Claude Code dentro de un guard, que baja a todas las instancias. `plansDirectory`
vale desde cualquier archivo de ajustes —usuario, proyecto, local y política— (**documentado**,
code.claude.com/docs/en/settings-reference, leído el 2026-11-26), así que el fix tiene que leer las cuatro capas.

Se descartó la alternativa más chica, eximir cualquier `.md` escrito con `permission_mode: "plan"`. En el binario 2.1.332
lo único que se encontró sobre el modo plan es una instrucción al modelo («you MUST NOT make any edits…»), no un freno
del runner. Eximir por modo plan dependería de que el modelo obedezca, y no se buscó más que eso: si alguien muestra
que el runner lo impone, esa alternativa vuelve a estar abierta.

## Resumen

El límite de escritura exime el plan del modo plan sólo en `plans/` de la carpeta de Claude Code
(`engine/hooks/files.js:329`, `runnerOwn`; desde el caso 572 también bajo `CLAUDE_CONFIG_DIR`). Claude Code permite
mudarlo con `plansDirectory`, «relative to the project root» (**documentado**, code.claude.com/docs/en/settings-reference,
leído el 2026-11-26 con Claude Code 2.1.332 instalado). El guard no lee ese ajuste, así que el plan que Claude escribe
ahí se frena.

## Reproducción

En un banco sidecar con el adaptador de Claude instalado, una escritura en modo plan a `<workspace>/plans/un-plan.md`
—donde caería con `"plansDirectory": "./plans"` y la sesión abierta en el workspace— y otra dentro de la raíz ops:

```bash
B=$PWD/$(node engine/cli/ops.js bench sidecar --force); W=$(dirname $B); cd $B
node tools/ops.js automation install . claude >/dev/null
for f in "$W/plans/un-plan.md" "$B/plans/un-plan.md"; do
  printf '{"hook_event_name":"PreToolUse","session_id":"s9","tool_name":"Write","tool_input":{"file_path":"%s","content":"# plan"},"cwd":"%s","permission_mode":"plan"}' "$f" "$W" \
    | bash automatization/hooks/run-hook.sh pre-files; echo "exit=$?"
done
```

## Síntoma

Corrido el 2026-11-26 sobre `feat/large-teams` con el arreglo del 572 en el árbol:

```
BLOQUEADO: <workspace>/plans/un-plan.md está, fuera de las raíces declaradas en ops.config.json. …
exit=2
exit=0
```

No se corrió una sesión real de Claude Code con `plansDirectory` puesto: que escriba el plan ahí es lo que dice la
documentación, no algo medido.

## Causa raíz

`engine/hooks/files.js:329`: `runnerOwn` compara contra `plans/` de la carpeta de Claude Code y nada más.

## Fix propuesto

Que `runnerOwn` lea `plansDirectory` de los ajustes que Claude Code aplica —los del proyecto, `.claude/settings.json` y
`.claude/settings.local.json` de la carpeta donde se abrió la sesión (`CLAUDE_PROJECT_DIR`), y los del usuario, en su
carpeta de Claude—, con la misma regla de la documentación: relativo a la raíz del
proyecto, y descartado si sale de ella. Un `.md` bajo esa carpeta es del runner.

## Tradeoffs

- Es una lectura de configuración nueva dentro de un guard: un ajuste mal escrito no puede abrir nada fuera del
  proyecto, y la prueba lo mira con `"../plans"`.
- Qué archivos de ajustes lee Claude Code y en qué orden manda cada uno está en la documentación; antes de construir
  se contrasta, y la prueba real es una sesión en modo plan con el ajuste puesto.

## Contexto de descubrimiento

Al construir el 572, que pedía decidir `plansDirectory` con una sonda: se hizo la sonda de arriba y se separó porque
pide leer otra superficie.

## Relacionados

- 572: la carpeta de Claude Code bajo `CLAUDE_CONFIG_DIR`.
- 269: el plan del modo plan exento del límite.
