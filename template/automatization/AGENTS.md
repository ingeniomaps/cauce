# automatization/ — reglas del wiring de agentes

Lo que cambies en esta carpeta sigue estas reglas. Qué hay acá y cómo se instala lo cuenta `README.md`, y el
proceso que el runner ejecuta, `../planning/PROTOCOL.md`: esta carpeta lo conecta con tu runner y no decide
producto, prioridades ni estado.

Los adaptadores de runner y los workflows de Cauce no viven acá: viajan con el paquete y los mantiene Cauce. Los guards
de Cauce en `hooks/` delegan al motor que llega con la dependencia y `upgrade` los reemplaza; un archivo tuyo con
otro nombre se queda.

## Invariantes de cambio

- Lo que `install` escribe en las carpetas del runner —`.claude/`, `.agents/`, `.codex/`, `.gemini/`— es un destino,
  no una fuente. Se cambia la fuente —acá, en `workflows/` o en `workspace/` de la instancia— y se reinstala con
  `ops automation install`.
- Un guard propio es determinista y sin red, y se declara en `guards` de `ops.config.json`. El contrato está en
  `../planning/OPERATING.md`, «Guards propios».
- Un hook o un guard no publica, despliega, escribe en un proveedor ni usa credenciales por su cuenta: eso pide lo
  mismo que a cualquier agente, lo que dice «Autonomía» en `../AGENTS.md`.

## Verificación obligatoria

Al terminar un cambio, corré:

```bash
node tools/ops.js automation check .
```

Si agregaste un guard, probalo con una llamada que tiene que pasar y con otra que tiene que frenar: que su
configuración parsee no prueba nada. Para eso no hace falta iniciar sesión en una cuenta ni llamar a un servicio
externo.

## Límites

Un hook o un guard no edita `planning/BACKLOG.md`, `planning/wip/` ni `planning/done/`. No agregues tokens, rutas
personales ni modelos concretos a esta capa: viaja con el repositorio.
