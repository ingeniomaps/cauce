# automatization/ — reglas del wiring de agentes

Este archivo gobierna cualquier cambio dentro de `automatization/` del toolkit. Las reglas del repositorio están en
`../AGENTS.md`; la especificación del proceso, en `../template/planning/PROTOCOL.md`. Este directorio
implementa y conecta ese proceso con runners concretos: no redefine producto, prioridades ni estado.

Una instancia no recibe este archivo sino `../template/automatization/AGENTS.md`, que es otro documento: su
`automatization/` tiene sólo `hooks/`, y los runners, los workflows y `shared/` le llegan con el paquete. Lo que
cambia acá no se copia allá; lo que una instancia tiene que saber se escribe allá.

## Mapa y fuentes de verdad

| Ruta | Responsabilidad | Fuente canónica |
|---|---|---|
| `hooks/` | Entradas ejecutables estables para los guards. | La lógica vive una sola vez en `engine/hooks/run.js`, que llega con la dependencia. |
| `workflows/` | Recorridos portables de build e integraciones. | Las fases y gates pertenecen a `../template/planning/PROTOCOL.md`. |
| `runners/` | Wiring, capacidades e instalación por herramienta. | Cada adaptador declara su contrato en `manifest.json`. |
| `shared/` | Texto que más de un adaptador enmarca en su formato. | Se incluye con `{{INCLUDE:<ruta>}}`, resuelto al instalar. |
| `github/` | El workflow de Actions del aprendizaje mensual de una instancia. | Lo instala `engine/automation/learning-workflow.js`, con `runner.learningWorkflow` en `true`. |

Los archivos instalados bajo `.claude/`, `.codex/`, `.gemini/` o `.agents/` son destinos materializados.
Nunca se convierten en una segunda fuente de verdad: se cambia primero `automatization/` y se reinstala con
`ops automation install` o el alias de `make` correspondiente.

## Invariantes de cambio

- Mantén el proceso agnóstico al runner. Si una fase cambia, actualiza `template/planning/PROTOCOL.md` y su workflow
  en el mismo cambio; un adaptador solo traduce eventos, rutas y formatos.
- Mantén los guards deterministas y sin red. Un wrapper `guard-*.sh` solo delega al motor compartido; no
  copies lógica de seguridad entre runners.
- Declara capacidades reales. No anuncies hooks, workflows, instrucciones o checkpointing que la herramienta
  no ejecute de forma nativa; documenta cualquier degradación.
- Conserva configuraciones existentes al instalar. No sobrescribas archivos divergentes ni preferencias,
  permisos, secretos o autenticación del usuario.
- Las integraciones son generales. Los workflows reciben `provider`; Jira es un adaptador, no una dependencia
  del núcleo ni del workflow base.
- Toda acción remota, publicación, deploy, escritura en un proveedor o uso de credenciales sigue necesitando
  la autorización de R10 (`../template/planning/rules/system/commits.md`).

## Contrato de un runner

Cada `runners/<nombre>/` debe incluir `README.md` y `manifest.json`, y proporcionar archivos fuente válidos
para todos sus destinos. El manifest declara el ejecutable, `config`, `instructions`, `artifacts`,
`capabilities`, y —cuando apliquen— `roleSkills` (dónde van los cargos), `strayCopy` (una copia fuera del
proyecto que sobra, y cómo se quita), `addDir` (el flag que suma la carpeta de instalación a una sesión abierta en
otra) y `commands` (los recorridos y con qué prefijo se los invoca).

Al añadir o cambiar un runner:

1. Usa las rutas y el protocolo vigentes documentados oficialmente por la herramienta.
2. Traduce su entrada y salida al motor compartido cuando sus eventos tengan otro schema.
3. Añádelo al registro del CLI, a los aliases de instalación/doctor y a la documentación general.
4. Prueba una operación permitida y al menos un bloqueo real; no basta validar que el JSON parsea.

Antigravity (`agy`) es el runner Google recomendado para cuentas individuales y proyectos nuevos. Gemini CLI
se mantiene como adaptador separado para Enterprise, Google Cloud y API keys mientras continúe soportado. No
mezcles sus rutas: Antigravity usa personalizaciones de workspace en `.agents/`; Gemini usa `.gemini/`.

## Verificación obligatoria

Antes de cerrar un cambio en este directorio ejecuta:

```bash
node engine/cli/ops.js automation check .
node --test test/hooks/*.test.js test/wiring/runners.test.js test/wiring/runners-contract.test.js test/workflows/workflows.test.js
```

Si
cambia instalación o materialización, valida `ops init` en un directorio temporal, instala el runner y ejecuta
`automation doctor`. No autentiques una cuenta ni llames servicios externos para probar el wiring.

## Límites

No edites `planning/BACKLOG.md`, `planning/wip/` ni `planning/done/` desde hooks o instaladores. No hagas que `ops init` active
un runner silenciosamente. No agregues lógica de negocio, nombres de servicios de un proyecto, tokens, rutas
personales ni modelos concretos a esta capa reusable.
