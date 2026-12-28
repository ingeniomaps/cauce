# Automatización — wiring de runners

Las reglas para modificar esta capa están en [`AGENTS.md`](AGENTS.md).

Este directorio conecta el protocolo agnóstico con runners concretos. No contiene estado del proyecto ni
reglas de negocio.

| Directorio | Responsabilidad |
|---|---|
| `workflows/` | Recorridos ejecutables o especificaciones de ejecución. |
| `hooks/` | Gates mecánicos antes/después de herramientas y al cerrar una sesión. |
| `runners/` | Adaptadores de Claude, Codex, Gemini y Antigravity. |
| `shared/` | Texto que varios adaptadores enmarcan, incluido con `{{INCLUDE:<ruta>}}`. |
| `github/` | El workflow de Actions del aprendizaje mensual de los cargos propios, que `install` escribe en la instancia con `runner.learningWorkflow`. |

El dueño del proceso sigue siendo `template/planning/PROTOCOL.md`. Un workflow implementa ese contrato; no
lo redefine. El motor determinista vive en `engine/`.

Los cuatro adaptadores ejecutan hooks nativos; ninguno se anuncia como universal. Cada runner declara sus
capacidades reales, sus rutas de instalación y la degradación cuando algo no exista, y `automation doctor`
comprueba lo declarado contra el disco.

## Activación

```bash
node engine/cli/ops.js automation check .
node engine/cli/ops.js automation list-hooks .
node engine/cli/ops.js automation install . codex
```

Los hooks se instalan por proyecto y el runner puede exigir confianza o reinicio de sesión.
